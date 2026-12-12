use crate::engine::types::KeyValueItem;
use chrono::Utc;
use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::{HeaderName, HeaderValue};
use tokio_tungstenite::tungstenite::Message;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WsEventPayload {
    pub connection_id: String,
    pub event_type: String, // "connected" | "message" | "pong" | "closed" | "error"
    pub data: String,
    pub timestamp: String,
}

enum WsCommand {
    SendText(String),
    Ping,
    Close,
}

pub struct WsEngine {
    connections: Mutex<HashMap<String, mpsc::UnboundedSender<WsCommand>>>,
}

impl Default for WsEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl WsEngine {
    pub fn new() -> Self {
        Self {
            connections: Mutex::new(HashMap::new()),
        }
    }

    pub async fn connect(
        &self,
        app: AppHandle,
        connection_id: String,
        url: String,
        headers: Vec<KeyValueItem>,
    ) -> Result<(), String> {
        self.disconnect(&connection_id);

        let mut request = url
            .as_str()
            .into_client_request()
            .map_err(|e| format!("Invalid WebSocket URL: {e}"))?;

        for h in headers {
            if !h.enabled || h.key.trim().is_empty() {
                continue;
            }
            let name = HeaderName::from_bytes(h.key.trim().as_bytes())
                .map_err(|e| format!("Invalid header '{}': {e}", h.key))?;
            let val = HeaderValue::from_str(&h.value)
                .map_err(|e| format!("Invalid header value for '{}': {e}", h.key))?;
            request.headers_mut().append(name, val);
        }

        let (ws_stream, _) = tokio_tungstenite::connect_async(request)
            .await
            .map_err(|e| format!("WebSocket connection failed: {e}"))?;

        let (mut write, mut read) = ws_stream.split();
        let (tx, mut rx) = mpsc::unbounded_channel::<WsCommand>();

        if let Ok(mut map) = self.connections.lock() {
            map.insert(connection_id.clone(), tx);
        }

        let _ = app.emit(
            "ws-event",
            WsEventPayload {
                connection_id: connection_id.clone(),
                event_type: "connected".into(),
                data: format!("Connected to {url}"),
                timestamp: Utc::now().to_rfc3339(),
            },
        );

        let cid_write = connection_id.clone();
        let app_clone = app.clone();

        tokio::spawn(async move {
            loop {
                tokio::select! {
                    cmd = rx.recv() => {
                        match cmd {
                            Some(WsCommand::SendText(text)) => {
                                if let Err(e) = write.send(Message::Text(text.into())).await {
                                    let _ = app_clone.emit("ws-event", WsEventPayload {
                                        connection_id: cid_write.clone(),
                                        event_type: "error".into(),
                                        data: e.to_string(),
                                        timestamp: Utc::now().to_rfc3339(),
                                    });
                                    break;
                                }
                            }
                            Some(WsCommand::Ping) => {
                                let _ = write.send(Message::Ping(vec![1, 2, 3].into())).await;
                            }
                            Some(WsCommand::Close) | None => {
                                let _ = write.send(Message::Close(None)).await;
                                break;
                            }
                        }
                    }
                    msg = read.next() => {
                        match msg {
                            Some(Ok(Message::Text(txt))) => {
                                let _ = app_clone.emit("ws-event", WsEventPayload {
                                    connection_id: cid_write.clone(),
                                    event_type: "message".into(),
                                    data: txt.to_string(),
                                    timestamp: Utc::now().to_rfc3339(),
                                });
                            }
                            Some(Ok(Message::Binary(bin))) => {
                                let _ = app_clone.emit("ws-event", WsEventPayload {
                                    connection_id: cid_write.clone(),
                                    event_type: "message".into(),
                                    data: format!("[Binary frame: {} bytes]", bin.len()),
                                    timestamp: Utc::now().to_rfc3339(),
                                });
                            }
                            Some(Ok(Message::Pong(_))) => {
                                let _ = app_clone.emit("ws-event", WsEventPayload {
                                    connection_id: cid_write.clone(),
                                    event_type: "pong".into(),
                                    data: "Pong received".into(),
                                    timestamp: Utc::now().to_rfc3339(),
                                });
                            }
                            Some(Ok(Message::Close(_))) | None => {
                                break;
                            }
                            Some(Ok(_)) => {}
                            Some(Err(e)) => {
                                let _ = app_clone.emit("ws-event", WsEventPayload {
                                    connection_id: cid_write.clone(),
                                    event_type: "error".into(),
                                    data: e.to_string(),
                                    timestamp: Utc::now().to_rfc3339(),
                                });
                                break;
                            }
                        }
                    }
                }
            }

            let _ = app_clone.emit(
                "ws-event",
                WsEventPayload {
                    connection_id: cid_write,
                    event_type: "closed".into(),
                    data: "Connection closed".into(),
                    timestamp: Utc::now().to_rfc3339(),
                },
            );
        });

        Ok(())
    }

    pub fn send_text(&self, connection_id: &str, text: String) -> Result<(), String> {
        let map = self.connections.lock().map_err(|_| "Lock poisoned")?;
        let tx = map
            .get(connection_id)
            .ok_or_else(|| "WebSocket is not connected".to_string())?;
        tx.send(WsCommand::SendText(text))
            .map_err(|e| format!("Failed to send message: {e}"))
    }

    pub fn ping(&self, connection_id: &str) -> Result<(), String> {
        let map = self.connections.lock().map_err(|_| "Lock poisoned")?;
        let tx = map
            .get(connection_id)
            .ok_or_else(|| "WebSocket is not connected".to_string())?;
        tx.send(WsCommand::Ping)
            .map_err(|e| format!("Failed to send ping: {e}"))
    }

    pub fn disconnect(&self, connection_id: &str) -> bool {
        if let Ok(mut map) = self.connections.lock() {
            if let Some(tx) = map.remove(connection_id) {
                let _ = tx.send(WsCommand::Close);
                return true;
            }
        }
        false
    }
}
