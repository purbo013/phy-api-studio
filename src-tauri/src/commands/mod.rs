use crate::engine::http_engine::redact_request_for_history;
use crate::engine::{
    HttpEngine, HttpRequestPayload, HttpResponsePayload, KeyValueItem, MockEndpoint,
    MockServerEngine, MockServerStatus, SseEngine, WsEngine,
};
use crate::storage::{
    AppSettings, Collection, Database, Environment, HistoryEntry, HistoryPage, HistoryQuery,
    Monitor, SaveRequestInput, SavedRequest, VariableItem, Workspace,
};
use serde::Serialize;
use std::sync::Arc;
use tauri::State;

pub struct AppState {
    pub db: Arc<Database>,
    pub http_engine: Arc<HttpEngine>,
    pub ws_engine: Arc<WsEngine>,
    pub sse_engine: Arc<SseEngine>,
    pub mock_server: Arc<MockServerEngine>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecuteRequestResult {
    pub response: HttpResponsePayload,
    pub history_entry: Option<HistoryEntry>,
}

#[tauri::command]
pub async fn execute_http_request(
    state: State<'_, AppState>,
    payload: HttpRequestPayload,
) -> Result<ExecuteRequestResult, String> {
    let settings = state.db.get_settings().unwrap_or_default();
    let mut effective_payload = payload.clone();
    if effective_payload.timeout_ms.is_none() {
        effective_payload.timeout_ms = Some(settings.request_timeout_ms);
    }
    if effective_payload.follow_redirects.is_none() {
        effective_payload.follow_redirects = Some(settings.follow_redirects);
    }
    if effective_payload.max_redirects.is_none() {
        effective_payload.max_redirects = Some(settings.max_redirects);
    }
    if effective_payload.verify_tls.is_none() {
        effective_payload.verify_tls = Some(settings.verify_tls);
    }
    if effective_payload.max_response_size_mb.is_none() {
        effective_payload.max_response_size_mb = Some(settings.max_response_size_mb);
    }
    if effective_payload.proxy_url.is_none() && !settings.proxy_url.trim().is_empty() {
        effective_payload.proxy_url = Some(settings.proxy_url.clone());
    }
    if effective_payload.use_system_proxy.is_none() {
        effective_payload.use_system_proxy = Some(settings.use_system_proxy);
    }
    if effective_payload.custom_ca_path.is_none() && !settings.custom_ca_path.trim().is_empty() {
        effective_payload.custom_ca_path = Some(settings.custom_ca_path.clone());
    }
    if effective_payload.client_cert_path.is_none() && !settings.client_cert_path.trim().is_empty() {
        effective_payload.client_cert_path = Some(settings.client_cert_path.clone());
    }
    if effective_payload.client_key_path.is_none() && !settings.client_key_path.trim().is_empty() {
        effective_payload.client_key_path = Some(settings.client_key_path.clone());
    }

    let response = state
        .http_engine
        .execute(effective_payload.clone())
        .await
        .map_err(|e| e.to_string())?;

    let history_snapshot = if settings.redact_history_secrets {
        redact_request_for_history(&effective_payload)
    } else {
        effective_payload.clone()
    };

    let req_json = serde_json::to_string(&history_snapshot).unwrap_or_else(|_| "{}".into());

    // Cap stored response body in history to 256 KB to keep SQLite fast
    let mut resp_for_history = response.clone();
    if resp_for_history.body.len() > 262_144 {
        resp_for_history.body.truncate(262_144);
        resp_for_history.truncated = true;
    }
    let resp_json = serde_json::to_string(&resp_for_history).unwrap_or_else(|_| "{}".into());

    let history_entry = state
        .db
        .add_history(
            &effective_payload.workspace_id,
            &effective_payload.name,
            &effective_payload.method,
            &response.final_url,
            &req_json,
            &resp_json,
            response.status as i64,
            response.timeline.total_ms as i64,
            response.size_bytes as i64,
            effective_payload.environment_name.as_deref().unwrap_or(""),
            settings.history_max_entries,
        )
        .ok();

    Ok(ExecuteRequestResult {
        response,
        history_entry,
    })
}

#[tauri::command]
pub fn cancel_http_request(state: State<'_, AppState>, request_id: String) -> bool {
    state.http_engine.cancel(&request_id)
}

// --- Workspaces ---

#[tauri::command]
pub fn list_workspaces(state: State<'_, AppState>) -> Result<Vec<Workspace>, String> {
    state.db.list_workspaces().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_workspace(
    state: State<'_, AppState>,
    name: String,
    description: Option<String>,
) -> Result<Workspace, String> {
    if name.trim().is_empty() {
        return Err("Workspace name cannot be empty".into());
    }
    state
        .db
        .create_workspace(name, description.unwrap_or_default())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn rename_workspace(
    state: State<'_, AppState>,
    id: String,
    name: String,
) -> Result<Workspace, String> {
    if name.trim().is_empty() {
        return Err("Workspace name cannot be empty".into());
    }
    state
        .db
        .rename_workspace(&id, name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_workspace(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let all = state.db.list_workspaces().map_err(|e| e.to_string())?;
    if all.len() <= 1 {
        return Err("Cannot delete the last remaining workspace".into());
    }
    state.db.delete_workspace(&id).map_err(|e| e.to_string())
}

// --- Collections ---

#[tauri::command]
pub fn list_collections(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<Collection>, String> {
    state
        .db
        .list_collections(&workspace_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_collection(
    state: State<'_, AppState>,
    workspace_id: String,
    parent_id: Option<String>,
    name: String,
    description: Option<String>,
) -> Result<Collection, String> {
    if name.trim().is_empty() {
        return Err("Collection name cannot be empty".into());
    }
    state
        .db
        .create_collection(workspace_id, parent_id, name, description.unwrap_or_default())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn rename_collection(
    state: State<'_, AppState>,
    id: String,
    name: String,
) -> Result<Collection, String> {
    if name.trim().is_empty() {
        return Err("Collection name cannot be empty".into());
    }
    state
        .db
        .rename_collection(&id, name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_collection(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_collection(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn move_collection(
    state: State<'_, AppState>,
    id: String,
    new_parent_id: Option<String>,
) -> Result<Collection, String> {
    state
        .db
        .move_collection(&id, new_parent_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn move_request(
    state: State<'_, AppState>,
    id: String,
    new_collection_id: Option<String>,
) -> Result<(), String> {
    state
        .db
        .move_request(&id, new_collection_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn duplicate_request(state: State<'_, AppState>, id: String) -> Result<SavedRequest, String> {
    state.db.duplicate_request(&id).map_err(|e| e.to_string())
}

// --- Environments & Variables ---

#[tauri::command]
pub fn list_environments(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<Environment>, String> {
    state
        .db
        .list_environments(&workspace_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_environment(
    state: State<'_, AppState>,
    workspace_id: String,
    name: String,
) -> Result<Environment, String> {
    if name.trim().is_empty() {
        return Err("Environment name cannot be empty".into());
    }
    state
        .db
        .create_environment(workspace_id, name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn rename_environment(
    state: State<'_, AppState>,
    id: String,
    name: String,
) -> Result<Environment, String> {
    if name.trim().is_empty() {
        return Err("Environment name cannot be empty".into());
    }
    state
        .db
        .rename_environment(&id, name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_environment(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_environment(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_variables(
    state: State<'_, AppState>,
    scope_type: String,
    scope_id: String,
) -> Result<Vec<VariableItem>, String> {
    state
        .db
        .list_variables(&scope_type, &scope_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_variables(
    state: State<'_, AppState>,
    scope_type: String,
    scope_id: String,
    variables: Vec<VariableItem>,
) -> Result<Vec<VariableItem>, String> {
    state
        .db
        .save_variables(&scope_type, &scope_id, variables)
        .map_err(|e| e.to_string())
}

// --- Saved Requests ---

#[tauri::command]
pub fn list_requests(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<SavedRequest>, String> {
    state
        .db
        .list_requests(&workspace_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_request(
    state: State<'_, AppState>,
    input: SaveRequestInput,
) -> Result<SavedRequest, String> {
    if input.name.trim().is_empty() {
        return Err("Request name cannot be empty".into());
    }
    state.db.save_request(input).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_request(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_request(&id).map_err(|e| e.to_string())
}

// --- History ---

#[tauri::command]
pub fn list_history(
    state: State<'_, AppState>,
    query: HistoryQuery,
) -> Result<HistoryPage, String> {
    state.db.list_history(query).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_history(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_history(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_history(state: State<'_, AppState>, workspace_id: String) -> Result<(), String> {
    state
        .db
        .clear_history(&workspace_id)
        .map_err(|e| e.to_string())
}

// --- Settings ---

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state.db.get_settings().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    state
        .db
        .save_settings(&settings)
        .map_err(|e| e.to_string())
}

// --- WebSocket ---

#[tauri::command]
pub async fn ws_connect(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    url: String,
    headers: Vec<KeyValueItem>,
) -> Result<(), String> {
    state
        .ws_engine
        .connect(app, connection_id, url, headers)
        .await
}

#[tauri::command]
pub fn ws_send(
    state: State<'_, AppState>,
    connection_id: String,
    message: String,
) -> Result<(), String> {
    state.ws_engine.send_text(&connection_id, message)
}

#[tauri::command]
pub fn ws_ping(state: State<'_, AppState>, connection_id: String) -> Result<(), String> {
    state.ws_engine.ping(&connection_id)
}

#[tauri::command]
pub fn ws_disconnect(state: State<'_, AppState>, connection_id: String) -> bool {
    state.ws_engine.disconnect(&connection_id)
}

// --- Server-Sent Events (SSE) ---

#[tauri::command]
pub async fn sse_connect(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    url: String,
    headers: Vec<KeyValueItem>,
) -> Result<(), String> {
    let settings = state.db.get_settings().unwrap_or_default();
    state
        .sse_engine
        .connect(app, connection_id, url, headers, settings.verify_tls)
        .await
}

#[tauri::command]
pub fn sse_stop(state: State<'_, AppState>, connection_id: String) -> bool {
    state.sse_engine.stop(&connection_id)
}

// --- Local Mock Server ---

#[tauri::command]
pub fn mock_server_status(state: State<'_, AppState>) -> MockServerStatus {
    state.mock_server.status()
}

#[tauri::command]
pub async fn mock_server_start(
    state: State<'_, AppState>,
    port: u16,
) -> Result<MockServerStatus, String> {
    state.mock_server.start(port).await
}

#[tauri::command]
pub fn mock_server_stop(state: State<'_, AppState>) -> MockServerStatus {
    state.mock_server.stop()
}

#[tauri::command]
pub fn mock_server_list_endpoints(state: State<'_, AppState>) -> Vec<MockEndpoint> {
    state.mock_server.list_endpoints()
}

#[tauri::command]
pub fn mock_server_set_endpoints(
    state: State<'_, AppState>,
    endpoints: Vec<MockEndpoint>,
) -> MockServerStatus {
    state.mock_server.set_endpoints(endpoints);
    state.mock_server.status()
}

// --- Monitors ---

#[tauri::command]
pub fn list_monitors(state: State<'_, AppState>) -> Result<Vec<Monitor>, String> {
    state.db.list_monitors().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_monitor(
    state: State<'_, AppState>,
    name: String,
    collection_id: String,
    interval_seconds: i64,
) -> Result<Monitor, String> {
    if name.trim().is_empty() {
        return Err("Monitor name cannot be empty".into());
    }
    state
        .db
        .create_monitor(name, collection_id, interval_seconds)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn toggle_monitor(
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
) -> Result<(), String> {
    state
        .db
        .toggle_monitor(&id, enabled)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_monitor(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.db.delete_monitor(&id).map_err(|e| e.to_string())
}
