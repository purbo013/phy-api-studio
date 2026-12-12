use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderName, HeaderValue, Request, StatusCode};
use axum::response::Response;
use axum::Router;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::str::FromStr;
use std::sync::{Arc, RwLock};
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MockEndpoint {
    pub id: String,
    pub method: String,
    pub path: String,
    pub status_code: u16,
    pub headers: HashMap<String, String>,
    pub body: String,
    pub delay_ms: u64,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MockServerStatus {
    pub running: bool,
    pub port: u16,
    pub base_url: String,
    pub endpoint_count: usize,
}

struct RunningServer {
    port: u16,
    shutdown_tx: oneshot::Sender<()>,
}

pub struct MockServerEngine {
    endpoints: Arc<RwLock<Vec<MockEndpoint>>>,
    running: std::sync::Mutex<Option<RunningServer>>,
}

impl Default for MockServerEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl MockServerEngine {
    pub fn new() -> Self {
        Self {
            endpoints: Arc::new(RwLock::new(vec![MockEndpoint {
                id: Uuid::new_v4().to_string(),
                method: "GET".into(),
                path: "/api/users".into(),
                status_code: 200,
                headers: HashMap::from([("Content-Type".into(), "application/json".into())]),
                body: r#"{"success":true,"data":[{"id":1,"name":"John Doe"}]}"#.into(),
                delay_ms: 0,
                enabled: true,
            }])),
            running: std::sync::Mutex::new(None),
        }
    }

    pub fn list_endpoints(&self) -> Vec<MockEndpoint> {
        self.endpoints
            .read()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    pub fn set_endpoints(&self, next: Vec<MockEndpoint>) {
        if let Ok(mut g) = self.endpoints.write() {
            *g = next;
        }
    }

    pub fn status(&self) -> MockServerStatus {
        let count = self.endpoints.read().map(|g| g.len()).unwrap_or(0);
        if let Ok(guard) = self.running.lock() {
            if let Some(ref srv) = *guard {
                return MockServerStatus {
                    running: true,
                    port: srv.port,
                    base_url: format!("http://127.0.0.1:{}", srv.port),
                    endpoint_count: count,
                };
            }
        }
        MockServerStatus {
            running: false,
            port: 0,
            base_url: String::new(),
            endpoint_count: count,
        }
    }

    pub async fn start(&self, port: u16) -> Result<MockServerStatus, String> {
        self.stop();

        let bind_addr = format!("127.0.0.1:{port}");
        let listener = TcpListener::bind(&bind_addr)
            .await
            .map_err(|e| format!("Failed to bind mock server on {bind_addr}: {e}"))?;
        let actual_port = listener
            .local_addr()
            .map(|a: SocketAddr| a.port())
            .unwrap_or(port);

        let endpoints_state = self.endpoints.clone();
        let app = Router::new()
            .fallback(handle_mock_request)
            .with_state(endpoints_state);

        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();

        tokio::spawn(async move {
            let _ = axum::serve(listener, app)
                .with_graceful_shutdown(async {
                    let _ = shutdown_rx.await;
                })
                .await;
        });

        if let Ok(mut guard) = self.running.lock() {
            *guard = Some(RunningServer {
                port: actual_port,
                shutdown_tx,
            });
        }

        Ok(self.status())
    }

    pub fn stop(&self) -> MockServerStatus {
        if let Ok(mut guard) = self.running.lock() {
            if let Some(srv) = guard.take() {
                let _ = srv.shutdown_tx.send(());
            }
        }
        self.status()
    }
}

async fn handle_mock_request(
    State(endpoints): State<Arc<RwLock<Vec<MockEndpoint>>>>,
    req: Request<Body>,
) -> Response {
    let method = req.method().as_str().to_uppercase();
    let path = req.uri().path().to_string();

    let matched = {
        let guard = endpoints.read().ok();
        guard.and_then(|list| {
            list.iter()
                .find(|ep| {
                    ep.enabled
                        && ep.method.eq_ignore_ascii_case(&method)
                        && normalize_path(&ep.path) == normalize_path(&path)
                })
                .cloned()
        })
    };

    let Some(ep) = matched else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .header("Content-Type", "application/json")
            .body(Body::from(format!(
                r#"{{"error":"No enabled mock endpoint matched","method":"{method}","path":"{path}"}}"#
            )))
            .unwrap();
    };

    if ep.delay_ms > 0 {
        tokio::time::sleep(Duration::from_millis(ep.delay_ms.min(30_000))).await;
    }

    let rendered_body = render_mock_variables(&ep.body);
    let status = StatusCode::from_u16(ep.status_code).unwrap_or(StatusCode::OK);

    let mut header_map = HeaderMap::new();
    for (k, v) in &ep.headers {
        if let (Ok(name), Ok(val)) = (HeaderName::from_str(k.trim()), HeaderValue::from_str(v)) {
            header_map.insert(name, val);
        }
    }
    if !header_map.contains_key("content-type") {
        header_map.insert("content-type", HeaderValue::from_static("application/json"));
    }

    let mut builder = Response::builder().status(status);
    if let Some(h) = builder.headers_mut() {
        *h = header_map;
    }
    builder.body(Body::from(rendered_body)).unwrap()
}

fn normalize_path(p: &str) -> String {
    let trimmed = p.trim();
    if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        format!("/{trimmed}")
    }
}

fn render_mock_variables(input: &str) -> String {
    if !input.contains("{{") {
        return input.to_string();
    }
    input
        .replace("{{$timestamp}}", &chrono::Utc::now().timestamp().to_string())
        .replace("{{$isoTimestamp}}", &chrono::Utc::now().to_rfc3339())
        .replace("{{$guid}}", &Uuid::new_v4().to_string())
        .replace(
            "{{$randomInt}}",
            &((rand::random::<u32>() % 1000).to_string()),
        )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn mock_server_serves_endpoints_and_stops() {
        let engine = MockServerEngine::new();
        let status = engine.start(0).await.expect("start mock server");
        assert!(status.running);
        assert!(status.port > 0);

        let client = reqwest::Client::new();
        let resp = client
            .get(format!("{}/api/users", status.base_url))
            .send()
            .await
            .expect("GET mock");
        assert_eq!(resp.status(), 200);
        let body = resp.text().await.unwrap();
        assert!(body.contains("John Doe"));

        let not_found = client
            .get(format!("{}/api/missing", status.base_url))
            .send()
            .await
            .expect("GET missing");
        assert_eq!(not_found.status(), 404);

        let stopped = engine.stop();
        assert!(!stopped.running);
    }
}
