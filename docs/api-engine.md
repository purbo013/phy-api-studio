# Rust HTTP Engine

Located in `src-tauri/src/engine/http_engine.rs`.

## Capabilities (Phase 1)

- **Methods**: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS`, `TRACE`.
- **URL & Parameters**: Path parameter substitution (`:id`), query parameter encoding, and API key query injection.
- **Authentication**: `No Auth`, `Basic Auth`, `Bearer Token`, `JWT Bearer`, `API Key` (header or query).
- **Body Types**: `None`, `Raw` (JSON, XML, HTML, JS, Text), `x-www-form-urlencoded`, `multipart/form-data` (text + local files), and `Binary` file streaming.
- **Reliability & Safety**:
  - Per-request cancellation via `CancellationToken`.
  - Configurable timeout (`500 ms` to `300,000 ms`, default `30,000 ms`).
  - Streaming response reader with configurable max size cap (`maxResponseSizeMb`) that marks `truncated: true` instead of exhausting memory.
  - TLS certificate verification is **enabled by default**; bypass requires explicit opt-in in Settings with a security warning.
- **Timing Accuracy**:
  - Measures real `waiting_ms` (TTFB), `content_download_ms`, and `total_ms`.
  - Transport-level `dns_lookup_ms`, `tcp_connect_ms`, and `tls_handshake_ms` are reported as `null` (`Unavailable` in UI) rather than fabricated estimates.
