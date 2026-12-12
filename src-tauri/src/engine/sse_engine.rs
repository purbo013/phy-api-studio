use crate::engine::types::KeyValueItem;
use chrono::Utc;
use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, ACCEPT};
use serde::Serialize;
use std::collections::HashMap;
use std::str::FromStr;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SseEventPayload {
    pub connection_id: String,
    pub kind: String, // "connected" | "event" | "closed" | "error"
    pub event_id: String,
    pub event_type: String,
    pub data: String,
    pub retry_ms: Option<u64>,
    pub timestamp: String,
}

pub struct SseEngine {
    streams: Mutex<HashMap<String, CancellationToken>>,
}

impl Default for SseEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl SseEngine {
    pub fn new() -> Self {
        Self {
            streams: Mutex::new(HashMap::new()),
        }
    }

    pub fn stop(&self, connection_id: &str) -> bool {
        if let Ok(mut map) = self.streams.lock() {
            if let Some(token) = map.remove(connection_id) {
                token.cancel();
                return true;
            }
        }
        false
    }

    pub async fn connect(
        &self,
        app: AppHandle,
        connection_id: String,
        url: String,
        headers: Vec<KeyValueItem>,
        verify_tls: bool,
    ) -> Result<(), String> {
        self.stop(&connection_id);
        let token = CancellationToken::new();
        if let Ok(mut map) = self.streams.lock() {
            map.insert(connection_id.clone(), token.clone());
        }

        let mut header_map = HeaderMap::new();
        header_map.insert(ACCEPT, HeaderValue::from_static("text/event-stream"));
        for h in headers {
            if !h.enabled || h.key.trim().is_empty() {
                continue;
            }
            let name = HeaderName::from_str(h.key.trim())
                .map_err(|e| format!("Invalid header '{}': {e}", h.key))?;
            let val = HeaderValue::from_str(&h.value)
                .map_err(|e| format!("Invalid header value for '{}': {e}", h.key))?;
            header_map.append(name, val);
        }

        let client = reqwest::Client::builder()
            .danger_accept_invalid_certs(!verify_tls)
            .build()
            .map_err(|e| e.to_string())?;

        let response = client
            .get(&url)
            .headers(header_map)
            .send()
            .await
            .map_err(|e| format!("SSE connection failed: {e}"))?;

        if !response.status().is_success() {
            return Err(format!("SSE endpoint returned HTTP {}", response.status()));
        }

        let _ = app.emit(
            "sse-event",
            SseEventPayload {
                connection_id: connection_id.clone(),
                kind: "connected".into(),
                event_id: String::new(),
                event_type: "open".into(),
                data: format!("Connected to {url}"),
                retry_ms: None,
                timestamp: Utc::now().to_rfc3339(),
            },
        );

        let cid = connection_id.clone();
        tokio::spawn(async move {
            let mut stream = response.bytes_stream();
            let mut buffer = String::new();
            let mut cur_id = String::new();
            let mut cur_event = String::from("message");
            let mut cur_data: Vec<String> = Vec::new();
            let mut cur_retry: Option<u64> = None;

            loop {
                tokio::select! {
                    _ = token.cancelled() => break,
                    chunk = stream.next() => {
                        match chunk {
                            Some(Ok(bytes)) => {
                                buffer.push_str(&String::from_utf8_lossy(&bytes));
                                while let Some(pos) = buffer.find('\n') {
                                    let mut line = buffer[..pos].to_string();
                                    buffer.drain(..=pos);
                                    if line.ends_with('\r') {
                                        line.pop();
                                    }

                                    if line.is_empty() {
                                        if !cur_data.is_empty() {
                                            let _ = app.emit("sse-event", SseEventPayload {
                                                connection_id: cid.clone(),
                                                kind: "event".into(),
                                                event_id: cur_id.clone(),
                                                event_type: cur_event.clone(),
                                                data: cur_data.join("\n"),
                                                retry_ms: cur_retry,
                                                timestamp: Utc::now().to_rfc3339(),
                                            });
                                            cur_data.clear();
                                        }
                                        cur_event = String::from("message");
                                        cur_retry = None;
                                    } else if line.starts_with(':') {
                                        // SSE comment / heartbeat
                                    } else if let Some(val) = line.strip_prefix("data:") {
                                        cur_data.push(val.trim_start().to_string());
                                    } else if let Some(val) = line.strip_prefix("event:") {
                                        cur_event = val.trim().to_string();
                                    } else if let Some(val) = line.strip_prefix("id:") {
                                        cur_id = val.trim().to_string();
                                    } else if let Some(val) = line.strip_prefix("retry:") {
                                        if let Ok(ms) = val.trim().parse::<u64>() {
                                            cur_retry = Some(ms);
                                        }
                                    }
                                }
                            }
                            Some(Err(e)) => {
                                let _ = app.emit("sse-event", SseEventPayload {
                                    connection_id: cid.clone(),
                                    kind: "error".into(),
                                    event_id: String::new(),
                                    event_type: "error".into(),
                                    data: e.to_string(),
                                    retry_ms: None,
                                    timestamp: Utc::now().to_rfc3339(),
                                });
                                break;
                            }
                            None => break,
                        }
                    }
                }
            }

            let _ = app.emit(
                "sse-event",
                SseEventPayload {
                    connection_id: cid,
                    kind: "closed".into(),
                    event_id: String::new(),
                    event_type: "close".into(),
                    data: "Stream closed".into(),
                    retry_ms: None,
                    timestamp: Utc::now().to_rfc3339(),
                },
            );
        });

        Ok(())
    }
}
