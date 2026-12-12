# API Studio Architecture

API Studio uses a layered, modular architecture separating the UI, state management, service bridge, native HTTP engine, security layer, and local SQLite persistence.

## Layers

1. **UI Layer (`src/app/layouts/`, `src/components/`)**
   - Vue 3 Composition API + TypeScript.
   - Monaco Editor (`src/components/editor/MonacoEditor.vue`) for IDE-grade editing and response inspection.
   - Splitpanes for resizable sidebar, request builder, and response inspector panels.
2. **State Management (`src/app/stores/`)**
   - `uiStore`: Theme, persisted `AppSettings`, modals, sidebar state, toasts.
   - `workspaceStore`: Workspaces, collections, saved requests, and paginated/filterable history.
   - `requestStore`: Multi-tab workspace, dirty tracking, URL/param bidirectional sync, execution & cancellation lifecycle.
3. **Service Bridge (`src/services/apiBridge.ts`)**
   - Detects Tauri 2 runtime via `isTauri()` and invokes Rust IPC commands (`src-tauri/src/commands/mod.rs`).
   - Provides a web fallback adapter (`fetch` + `localStorage`) for browser preview mode.
4. **Native HTTP Engine (`src-tauri/src/engine/`)**
   - Async `reqwest` client with `tokio_util::sync::CancellationToken` registry per active `request_id`.
5. **Security Layer (`src-tauri/src/security/mod.rs`)**
   - AES-256-GCM authenticated encryption backed by OS Keychain (`keyring`).
   - Automatic header & auth redaction for request history snapshots.
6. **Storage Layer (`src-tauri/src/storage/`)**
   - Bundled SQLite (`rusqlite`) with WAL mode, foreign keys, and transactional migrations from `database/migrations/`.
