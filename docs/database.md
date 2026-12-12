# Database Design

API Studio stores all local data in SQLite (`<LocalAppData>/PhyApiStudio/api_studio.db`) with `PRAGMA foreign_keys = ON` and `PRAGMA journal_mode = WAL`.

## Migrations

Versioned SQL files live in `database/migrations/` and are tracked in `schema_migrations`:

- `001_initial_schema.sql`: Creates core tables:
  - `workspaces`
  - `collections` (supports nested folders via `parent_id`)
  - `requests` (stores `auth_json_encrypted` using AES-256-GCM)
  - `environments` & `variables` (ready for Phase 2)
  - `request_history` (indexed by `workspace_id`, `created_at DESC`, `method`, `status_code`)
  - `cookies`, `credentials`, `monitors`, `test_results`, `app_settings`

## Security at Rest

- `requests.auth_json_encrypted` is encrypted using `CryptoService` (AES-256-GCM) with a 256-bit master key stored in the OS Keychain (`com.phystudio.apistudio`).
- History snapshots redact sensitive headers (`Authorization`, `X-API-Key`, `Cookie`, etc.) and auth secrets when `redactHistorySecrets` is enabled (default: `true`).
