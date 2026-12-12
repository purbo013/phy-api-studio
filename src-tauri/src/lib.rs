pub mod commands;
pub mod engine;
pub mod security;
pub mod storage;

use crate::commands::AppState;
use crate::engine::{HttpEngine, MockServerEngine, SseEngine, WsEngine};
use crate::security::CryptoService;
use crate::storage::Database;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::Manager;

/// One-time migration from legacy `%LOCALAPPDATA%/PhyApiStudio` into Tauri's `app_data_dir()`
/// (matching DbEditor's unified dev/build database path resolution).
fn migrate_legacy_app_data(app_data_dir: &Path, target_db_path: &Path) {
    if target_db_path.exists() {
        return;
    }
    let Some(local_base) = dirs::data_local_dir() else {
        return;
    };
    let legacy_dir = local_base.join("PhyApiStudio");
    if !legacy_dir.is_dir() {
        return;
    }
    if std::fs::create_dir_all(app_data_dir).is_err() {
        return;
    }
    for (from, to) in [
        ("api_studio.db", target_db_path.to_path_buf()),
        ("api_studio.db-wal", app_data_dir.join("api_studio.db-wal")),
        ("api_studio.db-shm", app_data_dir.join("api_studio.db-shm")),
        (".master.key", app_data_dir.join(".master.key")),
    ] {
        let src = legacy_dir.join(from);
        if src.is_file() && !to.exists() {
            let _ = std::fs::copy(&src, &to);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| {
                    dirs::data_local_dir()
                        .unwrap_or_else(|| PathBuf::from("."))
                        .join("PhyApiStudio")
                });

            let db_path = app_data_dir.join("api_studio.db");
            migrate_legacy_app_data(&app_data_dir, &db_path);

            let crypto = CryptoService::init_default(&app_data_dir)
                .expect("Failed to initialize API Studio encryption service");
            let db = Database::open(&db_path, crypto)
                .expect("Failed to open API Studio SQLite database");

            let state = AppState {
                db: Arc::new(db),
                http_engine: Arc::new(HttpEngine::new()),
                ws_engine: Arc::new(WsEngine::new()),
                sse_engine: Arc::new(SseEngine::new()),
                mock_server: Arc::new(MockServerEngine::new()),
            };

            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::execute_http_request,
            commands::cancel_http_request,
            commands::list_workspaces,
            commands::create_workspace,
            commands::rename_workspace,
            commands::delete_workspace,
            commands::list_collections,
            commands::create_collection,
            commands::rename_collection,
            commands::delete_collection,
            commands::move_collection,
            commands::list_requests,
            commands::save_request,
            commands::delete_request,
            commands::move_request,
            commands::duplicate_request,
            commands::list_environments,
            commands::create_environment,
            commands::rename_environment,
            commands::delete_environment,
            commands::list_variables,
            commands::save_variables,
            commands::list_history,
            commands::delete_history,
            commands::clear_history,
            commands::get_settings,
            commands::save_settings,
            commands::ws_connect,
            commands::ws_send,
            commands::ws_ping,
            commands::ws_disconnect,
            commands::sse_connect,
            commands::sse_stop,
            commands::mock_server_status,
            commands::mock_server_start,
            commands::mock_server_stop,
            commands::mock_server_list_endpoints,
            commands::mock_server_set_endpoints,
            commands::list_monitors,
            commands::create_monitor,
            commands::toggle_monitor,
            commands::delete_monitor,
        ])
        .run(tauri::generate_context!())
        .expect("Error while running API Studio");
}
