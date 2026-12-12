# API Studio

Professional desktop-first API Development & Testing Platform built with **Tauri 2**, **Rust**, **Vue 3 + TypeScript**, **Monaco Editor**, and **SQLite**.

## Phase 1 — Core API Client (Completed)

- **Native Desktop Engine (Tauri 2 + Rust)**: Direct HTTP execution via `reqwest` (rustls-tls, HTTP/1.1 & HTTP/2, gzip/brotli/deflate) with zero browser CORS restrictions.
- **Request Cancellation & Safety**: Every in-flight request supports cancellation (`CancellationToken`), configurable timeout, redirect controls, streaming max-response-size guard, and TLS verification enabled by default.
- **HTTP Request Builder**: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`, `TRACE`; bidirectional Query & Path (`:param`) parameter sync; Bulk Edit; Auth (`None`, `Basic`, `Bearer`, `JWT`, `API Key`); Headers; Body (`None`, `Raw` with Monaco Editor, `x-www-form-urlencoded`, `Form Data` with file uploads, `Binary`).
- **Response Inspector**: Status badge, total duration, size, protocol, Monaco Pretty JSON/XML/HTML viewer, Raw & Preview modes, Headers table, parsed `Set-Cookie` table, and honest Timeline breakdown (unexposed DNS/TCP/TLS metrics are explicitly labeled `Unavailable`).
- **Local SQLite Storage & Security**: Versioned SQL migrations, Workspaces, Collections, Saved Requests, and searchable/filterable Request History. Credentials are encrypted with AES-256-GCM (master key stored in OS Keychain) and sensitive headers/tokens are redacted from history by default.
- **Developer UX**: Multi-tab workspace with drag-and-drop reorder, restore closed tab, Dark/Light themes, resizable Splitpanes, Command Palette (`Ctrl+Shift+P`), cURL generator, and keyboard shortcuts.

## Phase 2 — Collection & Environment (Completed)

- **Nested Collections & Drag-and-Drop**: Unlimited nested subfolders, inline rename, request duplication, drag-and-drop moving of requests and folders (with circular-parent protection in SQLite).
- **Environment & Variable Manager**: Workspace Global Variables, Environment Variables, and Collection Variables with Initial/Current values, Secret masking + AES-256-GCM encryption in SQLite, and active Environment switcher in TopNav.
- **5-Scope Variable Resolver (`{{var}}`)**: Priority order `Global < Collection < Environment < Data < Local` + dynamic variables (`{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`, `{{$guid}}`) + live resolved URL preview and variable status chips in RequestWorkspace.
- **Import & Export Engine**: Validation + preview before saving for **Postman Collection v2.0 & v2.1** (import & export), **Postman Environment** (import & export), and **cURL Importer** (single/multi-line shell-aware parsing).
- **Enhanced Request History**: Date range filters, active environment tracking, and one-click "Save to Collection".

## Phase 3 — Advanced API Testing (Completed)

- **Isolated JS Script Engine (`pm.*`)**: Sandboxed Web Worker execution (with timeout protection and hidden host globals) supporting `pm.environment`, `pm.collectionVariables`, `pm.globals`, `pm.variables`, `pm.request`, `pm.response`, `pm.test`, `pm.test.skip`, Chai-style `pm.expect`, and `pm.sendRequest`.
- **Scripts & Test Results UI**: Monaco JavaScript editor for Pre-request and Post-response scripts with snippet helpers, plus **Test Results** (Passed/Failed/Skipped, error message, execution time) and **Console** tabs in Response Inspector.
- **Collection Runner**: Sequential execution of entire collections, folders, or selected requests with configurable iterations, delay, stop-on-failure, **CSV/JSON data-driven testing**, and CSV/JSON result export.
- **JSON Diff & Response Comparison**: Structural and value comparison between any two JSON payloads or history responses (highlighting missing fields, added fields, type mismatches, and value changes).

## Phase 4 — Advanced Protocols (Completed)

- **GraphQL Client**: Query/Mutation & Variables Monaco editors, custom headers, schema introspection, and Documentation Explorer.
- **Native WebSocket Client**: `tokio-tungstenite` engine supporting `ws://`/`wss://` with custom handshake headers, Ping/Pong, JSON formatting, and real-time message log.
- **Native SSE Client**: Streaming `text/event-stream` client with custom headers, Event ID/Type/Retry inspection, and auto-reconnect.
- **OAuth 2.0 & JWT Tools**: Authorization Code, Authorization Code + PKCE (S256), Client Credentials, and Refresh Token flows + JWT Decoder & expiration inspector.
- **Proxy, Custom CA & mTLS**: HTTP/HTTPS/SOCKS5 proxy configuration, custom CA PEM root certificates, and client certificate/key mTLS in Settings.

## Phase 5 — Documentation & Mock Server (Completed)

- **API Documentation Generator**: Auto-generated collection docs with live updates and export to **Markdown (`.md`)**, **HTML (`.html`)**, and **OpenAPI 3.0.3 (`.json`)**.
- **OpenAPI 3.x & Swagger 2.0**: Import OpenAPI/Swagger specs into Collections & Requests (with validation & preview) and export Collections to OpenAPI 3.0.3.
- **Local Mock Server**: Native Rust `axum` local HTTP mock server on configurable port supporting custom status codes, headers, simulated delays, enable/disable per endpoint, and dynamic mock variables (`{{$guid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`).

## Phase 6 — Professional Tools (Completed)

- **API Monitoring**: SQLite-persisted monitors with configurable interval scheduling, availability percentage, average response time, and execution error logs.
- **API Flow Builder**: Visual sequential workflow builder chaining Request, Condition, Script, Variable, Delay, and Output nodes with context passing and live execution logs.
- **Developer Utilities**: Base64 Encode/Decode, URL Encode/Decode, JSON/XML Formatter, and JSON → TypeScript / PHP Array / PHP Class / SQL Schema converters.

## Phase 7 — Polish, Format Migration & E2E (Completed)

- **HAR 1.2 & Insomnia v4**: Import HAR archives & Insomnia v4 exports into Collections, and export active requests/responses to HAR 1.2 JSON.
- **Request Comparison**: Side-by-side comparison of two saved requests (Method, URL, Headers, Params, Body) inside the Diff & Comparison modal.
- **Workspace Bundle**: Portable `.apistudio.json` workspace export/import with automatic secret variable redaction.
- **End-to-End Test Suite**: Automated 10-step workflow test covering workspace, collection, request, environment, live HTTP server execution, `pm.test` assertions, and Postman/OpenAPI roundtrip.

## Development

```bash
# Install frontend dependencies
npm install

# Run frontend unit tests & typecheck
npm test
npm run typecheck

# Run Rust engine + SQLite unit & integration tests
cargo test --manifest-path src-tauri/Cargo.toml

# Launch Tauri 2 native desktop app in development mode
npm run tauri:dev

# Build production desktop bundle
npm run tauri:build
```

## Documentation

- [Architecture](docs/architecture.md)
- [Database Schema](docs/database.md)
- [Rust HTTP Engine](docs/api-engine.md)
- [Development Roadmap](docs/development-roadmap.md)
