use crate::engine::types::*;
use crate::security::{is_sensitive_header, redact_secret};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::Utc;
use cookie::Cookie;
use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, CONTENT_TYPE};
use reqwest::multipart::{Form, Part};
use reqwest::redirect::Policy;
use reqwest::Method;
use std::collections::HashMap;
use std::path::Path;
use std::str::FromStr;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use thiserror::Error;
use tokio_util::sync::CancellationToken;
use url::Url;

#[derive(Debug, Error)]
pub enum EngineError {
    #[error("Invalid URL: {0}")]
    InvalidUrl(String),
    #[error("Unsupported HTTP method: {0}")]
    InvalidMethod(String),
    #[error("Invalid header '{0}': {1}")]
    InvalidHeader(String, String),
    #[error("File error for '{0}': {1}")]
    FileError(String, String),
    #[error("Request cancelled by user")]
    Cancelled,
    #[error("Request timed out after {0} ms")]
    Timeout(u64),
    #[error("Network error: {0}")]
    Network(String),
    #[error("Client build error: {0}")]
    ClientBuild(String),
}

pub struct HttpEngine {
    active_requests: Mutex<HashMap<String, CancellationToken>>,
}

impl Default for HttpEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl HttpEngine {
    pub fn new() -> Self {
        Self {
            active_requests: Mutex::new(HashMap::new()),
        }
    }

    pub fn cancel(&self, request_id: &str) -> bool {
        if let Ok(mut map) = self.active_requests.lock() {
            if let Some(token) = map.remove(request_id) {
                token.cancel();
                return true;
            }
        }
        false
    }

    pub async fn execute(
        &self,
        payload: HttpRequestPayload,
    ) -> Result<HttpResponsePayload, EngineError> {
        let token = CancellationToken::new();
        {
            if let Ok(mut map) = self.active_requests.lock() {
                if let Some(prev) = map.insert(payload.request_id.clone(), token.clone()) {
                    prev.cancel();
                }
            }
        }

        let result = self.execute_inner(&payload, token.clone()).await;

        if let Ok(mut map) = self.active_requests.lock() {
            map.remove(&payload.request_id);
        }

        result
    }

    async fn execute_inner(
        &self,
        payload: &HttpRequestPayload,
        cancel_token: CancellationToken,
    ) -> Result<HttpResponsePayload, EngineError> {
        let timeout_ms = payload.timeout_ms.unwrap_or(30_000).clamp(500, 300_000);
        let follow_redirects = payload.follow_redirects.unwrap_or(true);
        let max_redirects = payload.max_redirects.unwrap_or(10) as usize;
        let verify_tls = payload.verify_tls.unwrap_or(true);
        let max_response_bytes = payload.max_response_size_mb.unwrap_or(25).clamp(1, 200) * 1024 * 1024;

        // 1. Validate & build URL (apply path params & query params & API key in query)
        let mut raw_url = payload.url.trim().to_string();
        if raw_url.is_empty() {
            return Err(EngineError::InvalidUrl("URL cannot be empty".into()));
        }
        if !raw_url.starts_with("http://") && !raw_url.starts_with("https://") {
            raw_url = format!("https://{raw_url}");
        }

        // Replace :param path parameters
        for pp in &payload.path_params {
            if pp.enabled && !pp.key.trim().is_empty() {
                let placeholder = format!(":{}", pp.key.trim());
                raw_url = raw_url.replace(&placeholder, &pp.value);
            }
        }

        let mut parsed_url =
            Url::parse(&raw_url).map_err(|e| EngineError::InvalidUrl(e.to_string()))?;

        // Append enabled query parameters (without duplicating existing ones already in the URL)
        let enabled_query: Vec<&KeyValueItem> = payload
            .params
            .iter()
            .filter(|p| p.enabled && !p.key.trim().is_empty())
            .collect();

        if !enabled_query.is_empty() {
            let mut pairs = parsed_url.query_pairs_mut();
            pairs.clear();
            for p in enabled_query {
                pairs.append_pair(p.key.trim(), &p.value);
            }
        }

        if let AuthConfig::ApiKey { key, value, add_to } = &payload.auth {
            if add_to == "query" && !key.trim().is_empty() {
                parsed_url
                    .query_pairs_mut()
                    .append_pair(key.trim(), value);
            }
        }

        // 2. Method
        let method = Method::from_str(&payload.method.trim().to_uppercase())
            .map_err(|_| EngineError::InvalidMethod(payload.method.clone()))?;

        // 3. Build reqwest client
        let redirect_policy = if follow_redirects {
            Policy::limited(max_redirects)
        } else {
            Policy::none()
        };

        let mut client_builder = reqwest::Client::builder()
            .timeout(Duration::from_millis(timeout_ms))
            .redirect(redirect_policy)
            .danger_accept_invalid_certs(!verify_tls)
            .user_agent("API-Studio/1.0.0");

        if let Some(proxy_str) = payload.proxy_url.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let proxy = reqwest::Proxy::all(proxy_str)
                .map_err(|e| EngineError::ClientBuild(format!("Invalid proxy URL: {e}")))?;
            client_builder = client_builder.proxy(proxy);
        } else if payload.use_system_proxy == Some(false) {
            client_builder = client_builder.no_proxy();
        }

        if let Some(ca_path) = payload.custom_ca_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let pem = tokio::fs::read(ca_path)
                .await
                .map_err(|e| EngineError::FileError(ca_path.to_string(), e.to_string()))?;
            let cert = reqwest::Certificate::from_pem(&pem)
                .map_err(|e| EngineError::ClientBuild(format!("Invalid CA PEM certificate: {e}")))?;
            client_builder = client_builder.add_root_certificate(cert);
        }

        if let Some(cert_path) = payload.client_cert_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let mut pem_bundle = tokio::fs::read(cert_path)
                .await
                .map_err(|e| EngineError::FileError(cert_path.to_string(), e.to_string()))?;
            if let Some(key_path) = payload.client_key_path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                let key_bytes = tokio::fs::read(key_path)
                    .await
                    .map_err(|e| EngineError::FileError(key_path.to_string(), e.to_string()))?;
                pem_bundle.push(b'\n');
                pem_bundle.extend_from_slice(&key_bytes);
            }
            let identity = reqwest::Identity::from_pem(&pem_bundle)
                .map_err(|e| EngineError::ClientBuild(format!("Invalid mTLS client identity PEM: {e}")))?;
            client_builder = client_builder.identity(identity);
        }

        let client = client_builder
            .build()
            .map_err(|e| EngineError::ClientBuild(e.to_string()))?;

        // 4. Headers & Auth
        let mut header_map = HeaderMap::new();
        for h in &payload.headers {
            if !h.enabled || h.key.trim().is_empty() {
                continue;
            }
            let name = HeaderName::from_str(h.key.trim())
                .map_err(|e| EngineError::InvalidHeader(h.key.clone(), e.to_string()))?;
            let val = HeaderValue::from_str(&h.value)
                .map_err(|e| EngineError::InvalidHeader(h.key.clone(), e.to_string()))?;
            header_map.append(name, val);
        }

        match &payload.auth {
            AuthConfig::None => {}
            AuthConfig::Basic { username, password } => {
                let encoded = BASE64.encode(format!("{username}:{password}"));
                let val = HeaderValue::from_str(&format!("Basic {encoded}"))
                    .map_err(|e| EngineError::InvalidHeader("Authorization".into(), e.to_string()))?;
                header_map.insert(reqwest::header::AUTHORIZATION, val);
            }
            AuthConfig::Bearer { token, prefix } | AuthConfig::Jwt { token, prefix } => {
                if !token.trim().is_empty() {
                    let p = if prefix.trim().is_empty() {
                        "Bearer"
                    } else {
                        prefix.trim()
                    };
                    let val = HeaderValue::from_str(&format!("{p} {}", token.trim()))
                        .map_err(|e| EngineError::InvalidHeader("Authorization".into(), e.to_string()))?;
                    header_map.insert(reqwest::header::AUTHORIZATION, val);
                }
            }
            AuthConfig::Oauth2 {
                access_token,
                token_type,
            } => {
                if !access_token.trim().is_empty() {
                    let p = if token_type.trim().is_empty() {
                        "Bearer"
                    } else {
                        token_type.trim()
                    };
                    let val = HeaderValue::from_str(&format!("{p} {}", access_token.trim()))
                        .map_err(|e| EngineError::InvalidHeader("Authorization".into(), e.to_string()))?;
                    header_map.insert(reqwest::header::AUTHORIZATION, val);
                }
            }
            AuthConfig::ApiKey { key, value, add_to } => {
                if add_to == "header" && !key.trim().is_empty() {
                    let name = HeaderName::from_str(key.trim())
                        .map_err(|e| EngineError::InvalidHeader(key.clone(), e.to_string()))?;
                    let val = HeaderValue::from_str(value)
                        .map_err(|e| EngineError::InvalidHeader(key.clone(), e.to_string()))?;
                    header_map.insert(name, val);
                }
            }
        }

        // 5. Build Request with Body
        let mut req_builder = client.request(method, parsed_url.clone()).headers(header_map.clone());

        match &payload.body {
            BodyConfig::None => {}
            BodyConfig::Raw { content, language } => {
                if !header_map.contains_key(CONTENT_TYPE) {
                    let default_ct = match language.as_str() {
                        "json" => "application/json",
                        "xml" => "application/xml",
                        "html" => "text/html",
                        "javascript" => "application/javascript",
                        _ => "text/plain",
                    };
                    req_builder = req_builder.header(CONTENT_TYPE, default_ct);
                }
                req_builder = req_builder.body(content.clone());
            }
            BodyConfig::Urlencoded { items } => {
                let pairs: Vec<(String, String)> = items
                    .iter()
                    .filter(|i| i.enabled && !i.key.trim().is_empty())
                    .map(|i| (i.key.clone(), i.value.clone()))
                    .collect();
                req_builder = req_builder.form(&pairs);
            }
            BodyConfig::Formdata { items } => {
                let mut form = Form::new();
                for item in items.iter().filter(|i| i.enabled && !i.key.trim().is_empty()) {
                    if item.field_type == "file" {
                        let path = Path::new(&item.value);
                        let bytes = tokio::fs::read(path).await.map_err(|e| {
                            EngineError::FileError(item.value.clone(), e.to_string())
                        })?;
                        let file_name = path
                            .file_name()
                            .and_then(|n| n.to_str())
                            .unwrap_or("file")
                            .to_string();
                        let mut part = Part::bytes(bytes).file_name(file_name);
                        if !item.content_type.trim().is_empty() {
                            part = part.mime_str(item.content_type.trim()).map_err(|e| {
                                EngineError::InvalidHeader("Content-Type".into(), e.to_string())
                            })?;
                        }
                        form = form.part(item.key.clone(), part);
                    } else {
                        form = form.text(item.key.clone(), item.value.clone());
                    }
                }
                req_builder = req_builder.multipart(form);
            }
            BodyConfig::Binary { file_path } => {
                if !file_path.trim().is_empty() {
                    let bytes = tokio::fs::read(file_path).await.map_err(|e| {
                        EngineError::FileError(file_path.clone(), e.to_string())
                    })?;
                    if !header_map.contains_key(CONTENT_TYPE) {
                        req_builder = req_builder.header(CONTENT_TYPE, "application/octet-stream");
                    }
                    req_builder = req_builder.body(bytes);
                }
            }
        }

        // 6. Execute with cancellation support & real timing
        let start = Instant::now();
        let response = tokio::select! {
            _ = cancel_token.cancelled() => {
                return Err(EngineError::Cancelled);
            }
            res = req_builder.send() => {
                match res {
                    Ok(resp) => resp,
                    Err(err) => {
                        if err.is_timeout() {
                            return Err(EngineError::Timeout(timeout_ms));
                        }
                        return Err(EngineError::Network(err.to_string()));
                    }
                }
            }
        };

        let waiting_ms = start.elapsed().as_millis() as u64;
        let status = response.status().as_u16();
        let status_text = response
            .status()
            .canonical_reason()
            .unwrap_or("")
            .to_string();
        let protocol = format!("{:?}", response.version());
        let final_url = response.url().to_string();

        let mut resp_headers = Vec::new();
        let mut resp_cookies = Vec::new();
        let mut content_type = String::new();

        for (k, v) in response.headers().iter() {
            let key_str = k.as_str().to_string();
            let val_str = v.to_str().unwrap_or("<non-utf8>").to_string();
            if key_str.eq_ignore_ascii_case("content-type") {
                content_type = val_str.clone();
            }
            if key_str.eq_ignore_ascii_case("set-cookie") {
                if let Ok(parsed_cookie) = Cookie::parse(val_str.clone()) {
                    resp_cookies.push(ResponseCookie {
                        name: parsed_cookie.name().to_string(),
                        value: parsed_cookie.value().to_string(),
                        domain: parsed_cookie.domain().unwrap_or("").to_string(),
                        path: parsed_cookie.path().unwrap_or("/").to_string(),
                        expires: parsed_cookie
                            .expires_datetime()
                            .map(|d| d.to_string())
                            .unwrap_or_default(),
                        secure: parsed_cookie.secure().unwrap_or(false),
                        http_only: parsed_cookie.http_only().unwrap_or(false),
                        same_site: parsed_cookie
                            .same_site()
                            .map(|s| format!("{s:?}"))
                            .unwrap_or_default(),
                    });
                }
            }
            resp_headers.push(ResponseHeader {
                key: key_str,
                value: val_str,
            });
        }

        // 7. Stream response body safely with size cap and cancellation
        let download_start = Instant::now();
        let mut stream = response.bytes_stream();
        let mut body_bytes = Vec::new();
        let mut total_size: u64 = 0;
        let mut truncated = false;

        loop {
            tokio::select! {
                _ = cancel_token.cancelled() => {
                    return Err(EngineError::Cancelled);
                }
                chunk = stream.next() => {
                    match chunk {
                        Some(Ok(bytes)) => {
                            total_size += bytes.len() as u64;
                            if (body_bytes.len() as u64) < max_response_bytes {
                                let remaining = (max_response_bytes - body_bytes.len() as u64) as usize;
                                if bytes.len() <= remaining {
                                    body_bytes.extend_from_slice(&bytes);
                                } else {
                                    body_bytes.extend_from_slice(&bytes[..remaining]);
                                    truncated = true;
                                    break;
                                }
                            } else {
                                truncated = true;
                                break;
                            }
                        }
                        Some(Err(err)) => {
                            if err.is_timeout() {
                                return Err(EngineError::Timeout(timeout_ms));
                            }
                            return Err(EngineError::Network(err.to_string()));
                        }
                        None => break,
                    }
                }
            }
        }

        let content_download_ms = download_start.elapsed().as_millis() as u64;
        let total_ms = start.elapsed().as_millis() as u64;

        let is_binary = is_binary_content(&content_type, &body_bytes);
        let body = if is_binary {
            BASE64.encode(&body_bytes)
        } else {
            String::from_utf8_lossy(&body_bytes).to_string()
        };

        Ok(HttpResponsePayload {
            request_id: payload.request_id.clone(),
            status,
            status_text,
            protocol,
            headers: resp_headers,
            cookies: resp_cookies,
            body,
            is_binary,
            content_type,
            size_bytes: total_size,
            truncated,
            timeline: ResponseTimeline {
                // reqwest does not expose granular DNS/TCP/TLS timings directly;
                // report None so UI explicitly displays "Unavailable" rather than fake estimates.
                dns_lookup_ms: None,
                tcp_connect_ms: None,
                tls_handshake_ms: None,
                waiting_ms,
                content_download_ms,
                total_ms,
            },
            timestamp: Utc::now().to_rfc3339(),
            final_url,
        })
    }
}

fn is_binary_content(content_type: &str, bytes: &[u8]) -> bool {
    let ct = content_type.to_ascii_lowercase();
    if ct.starts_with("image/")
        || ct.starts_with("audio/")
        || ct.starts_with("video/")
        || ct.contains("application/pdf")
        || ct.contains("application/octet-stream")
        || ct.contains("application/zip")
    {
        return true;
    }
    if ct.starts_with("text/")
        || ct.contains("json")
        || ct.contains("xml")
        || ct.contains("javascript")
        || ct.contains("html")
        || ct.contains("form-urlencoded")
    {
        return false;
    }
    // Heuristic fallback: check first 512 bytes for NUL byte
    bytes.iter().take(512).any(|&b| b == 0)
}

/// Redacts sensitive headers and auth fields from a request snapshot before saving to history.
pub fn redact_request_for_history(payload: &HttpRequestPayload) -> HttpRequestPayload {
    let mut cloned = payload.clone();
    for h in &mut cloned.headers {
        if is_sensitive_header(&h.key) {
            h.value = redact_secret(&h.value);
        }
    }
    cloned.auth = match &cloned.auth {
        AuthConfig::None => AuthConfig::None,
        AuthConfig::Basic { username, password } => AuthConfig::Basic {
            username: username.clone(),
            password: redact_secret(password),
        },
        AuthConfig::Bearer { token, prefix } => AuthConfig::Bearer {
            token: redact_secret(token),
            prefix: prefix.clone(),
        },
        AuthConfig::Jwt { token, prefix } => AuthConfig::Jwt {
            token: redact_secret(token),
            prefix: prefix.clone(),
        },
        AuthConfig::ApiKey { key, value, add_to } => AuthConfig::ApiKey {
            key: key.clone(),
            value: redact_secret(value),
            add_to: add_to.clone(),
        },
        AuthConfig::Oauth2 {
            access_token,
            token_type,
        } => AuthConfig::Oauth2 {
            access_token: redact_secret(access_token),
            token_type: token_type.clone(),
        },
    };
    cloned
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        extract::{Query, Request},
        http::StatusCode,
        response::IntoResponse,
        routing::{get, post, put},
        Json, Router,
    };
    use serde_json::{json, Value};
    use std::net::SocketAddr;
    use tokio::net::TcpListener;

    async fn spawn_test_server() -> String {
        let app = Router::new()
            .route(
                "/echo",
                get(|Query(q): Query<HashMap<String, String>>, req: Request| async move {
                    let auth = req
                        .headers()
                        .get("authorization")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("")
                        .to_string();
                    let api_key = req
                        .headers()
                        .get("x-api-key")
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("")
                        .to_string();
                    (
                        StatusCode::OK,
                        [("set-cookie", "session_id=abc123; Path=/; HttpOnly; Secure")],
                        Json(json!({
                            "method": "GET",
                            "query": q,
                            "auth": auth,
                            "apiKey": api_key,
                        })),
                    )
                }),
            )
            .route(
                "/items",
                post(|Json(body): Json<Value>| async move {
                    (StatusCode::CREATED, Json(json!({ "created": body })))
                }),
            )
            .route(
                "/items/:id",
                put(|axum::extract::Path(id): axum::extract::Path<String>, Json(body): Json<Value>| async move {
                    Json(json!({ "method": "PUT", "id": id, "body": body }))
                })
                .patch(|axum::extract::Path(id): axum::extract::Path<String>, Json(body): Json<Value>| async move {
                    Json(json!({ "method": "PATCH", "id": id, "body": body }))
                })
                .delete(|axum::extract::Path(id): axum::extract::Path<String>| async move {
                    Json(json!({ "method": "DELETE", "id": id }))
                }),
            )
            .route(
                "/slow",
                get(|| async {
                    tokio::time::sleep(Duration::from_millis(1500)).await;
                    "done".into_response()
                }),
            );

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr: SocketAddr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        format!("http://{addr}")
    }

    fn base_payload(url: String, method: &str) -> HttpRequestPayload {
        HttpRequestPayload {
            request_id: uuid::Uuid::new_v4().to_string(),
            workspace_id: "ws-1".into(),
            name: "Test".into(),
            method: method.into(),
            url,
            params: vec![],
            path_params: vec![],
            headers: vec![],
            auth: AuthConfig::None,
            body: BodyConfig::None,
            timeout_ms: Some(5000),
            follow_redirects: Some(true),
            max_redirects: Some(5),
            verify_tls: Some(true),
            max_response_size_mb: Some(5),
            environment_name: None,
            proxy_url: None,
            use_system_proxy: None,
            custom_ca_path: None,
            client_cert_path: None,
            client_key_path: None,
        }
    }

    #[tokio::test]
    async fn integration_http_methods_and_auth() {
        let base_url = spawn_test_server().await;
        let engine = HttpEngine::new();

        // GET + Query + Bearer + Cookie parsing
        let mut req = base_payload(format!("{base_url}/echo"), "GET");
        req.params.push(KeyValueItem {
            id: "1".into(),
            key: "page".into(),
            value: "2".into(),
            enabled: true,
            description: String::new(),
        });
        req.auth = AuthConfig::Bearer {
            token: "tok-123".into(),
            prefix: "Bearer".into(),
        };
        let res = engine.execute(req).await.expect("GET failed");
        assert_eq!(res.status, 200);
        let parsed: Value = serde_json::from_str(&res.body).unwrap();
        assert_eq!(parsed["query"]["page"], "2");
        assert_eq!(parsed["auth"], "Bearer tok-123");
        assert_eq!(res.cookies.len(), 1);
        assert_eq!(res.cookies[0].name, "session_id");
        assert!(res.cookies[0].http_only);
        assert!(res.cookies[0].secure);

        // Basic Auth + API Key
        let mut req_basic = base_payload(format!("{base_url}/echo"), "GET");
        req_basic.auth = AuthConfig::Basic {
            username: "alice".into(),
            password: "secret".into(),
        };
        let res_basic = engine.execute(req_basic).await.expect("Basic failed");
        let parsed_basic: Value = serde_json::from_str(&res_basic.body).unwrap();
        assert!(parsed_basic["auth"].as_str().unwrap().starts_with("Basic "));

        let mut req_key = base_payload(format!("{base_url}/echo"), "GET");
        req_key.auth = AuthConfig::ApiKey {
            key: "x-api-key".into(),
            value: "my-key".into(),
            add_to: "header".into(),
        };
        let res_key = engine.execute(req_key).await.expect("API key failed");
        let parsed_key: Value = serde_json::from_str(&res_key.body).unwrap();
        assert_eq!(parsed_key["apiKey"], "my-key");

        // POST JSON
        let mut req_post = base_payload(format!("{base_url}/items"), "POST");
        req_post.body = BodyConfig::Raw {
            content: r#"{"name":"Widget"}"#.into(),
            language: "json".into(),
        };
        let res_post = engine.execute(req_post).await.expect("POST failed");
        assert_eq!(res_post.status, 201);

        // PUT with path param
        let mut req_put = base_payload(format!("{base_url}/items/:id"), "PUT");
        req_put.path_params.push(KeyValueItem {
            id: "p1".into(),
            key: "id".into(),
            value: "42".into(),
            enabled: true,
            description: String::new(),
        });
        req_put.body = BodyConfig::Raw {
            content: r#"{"updated":true}"#.into(),
            language: "json".into(),
        };
        let res_put = engine.execute(req_put).await.expect("PUT failed");
        let parsed_put: Value = serde_json::from_str(&res_put.body).unwrap();
        assert_eq!(parsed_put["id"], "42");
        assert_eq!(parsed_put["method"], "PUT");

        // PATCH
        let mut req_patch = base_payload(format!("{base_url}/items/99"), "PATCH");
        req_patch.body = BodyConfig::Raw {
            content: r#"{"patched":true}"#.into(),
            language: "json".into(),
        };
        let res_patch = engine.execute(req_patch).await.expect("PATCH failed");
        assert_eq!(res_patch.status, 200);

        // DELETE
        let req_del = base_payload(format!("{base_url}/items/99"), "DELETE");
        let res_del = engine.execute(req_del).await.expect("DELETE failed");
        assert_eq!(res_del.status, 200);
    }

    #[tokio::test]
    async fn integration_timeout_and_cancellation() {
        let base_url = spawn_test_server().await;
        let engine = std::sync::Arc::new(HttpEngine::new());

        // Timeout
        let mut req_timeout = base_payload(format!("{base_url}/slow"), "GET");
        req_timeout.timeout_ms = Some(500);
        let err = engine.execute(req_timeout).await.unwrap_err();
        assert!(matches!(err, EngineError::Timeout(_)));

        // Cancellation
        let req_cancel = base_payload(format!("{base_url}/slow"), "GET");
        let cancel_id = req_cancel.request_id.clone();
        let eng_clone = engine.clone();
        let handle = tokio::spawn(async move { eng_clone.execute(req_cancel).await });
        tokio::time::sleep(Duration::from_millis(120)).await;
        assert!(engine.cancel(&cancel_id));
        let cancel_err = handle.await.unwrap().unwrap_err();
        assert!(matches!(cancel_err, EngineError::Cancelled));
    }
}
