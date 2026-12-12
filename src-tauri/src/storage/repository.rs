use crate::security::CryptoService;
use crate::storage::migrations::run_migrations;
use crate::storage::models::*;
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;
use std::sync::Mutex;
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error)]
pub enum StorageError {
    #[error("Database error: {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("Migration error: {0}")]
    Migration(#[from] crate::storage::migrations::MigrationError),
    #[error("Security error: {0}")]
    Security(#[from] crate::security::SecurityError),
    #[error("Serialization error: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("Database lock poisoned")]
    LockPoisoned,
    #[error("Record not found: {0}")]
    NotFound(String),
}

pub struct Database {
    conn: Mutex<Connection>,
    crypto: CryptoService,
}

impl Database {
    pub fn open(db_path: &Path, crypto: CryptoService) -> Result<Self, StorageError> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent).ok();
        }
        let mut conn = Connection::open(db_path)?;
        run_migrations(&mut conn)?;
        let db = Self {
            conn: Mutex::new(conn),
            crypto,
        };
        db.ensure_default_workspace()?;
        Ok(db)
    }

    pub fn open_in_memory(crypto: CryptoService) -> Result<Self, StorageError> {
        let mut conn = Connection::open_in_memory()?;
        run_migrations(&mut conn)?;
        let db = Self {
            conn: Mutex::new(conn),
            crypto,
        };
        db.ensure_default_workspace()?;
        Ok(db)
    }

    fn ensure_default_workspace(&self) -> Result<(), StorageError> {
        let workspaces = self.list_workspaces()?;
        if workspaces.is_empty() {
            self.create_workspace(
                "My Workspace".to_string(),
                "Default API Studio workspace".to_string(),
            )?;
        }
        Ok(())
    }

    // --- Workspaces ---

    pub fn list_workspaces(&self) -> Result<Vec<Workspace>, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let mut stmt = conn.prepare(
            "SELECT id, name, description, created_at, updated_at FROM workspaces ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(Workspace {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                created_at: row.get(3)?,
                updated_at: row.get(4)?,
            })
        })?;
        let mut result = Vec::new();
        for row in rows {
            result.push(row?);
        }
        Ok(result)
    }

    pub fn create_workspace(
        &self,
        name: String,
        description: String,
    ) -> Result<Workspace, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let now = Utc::now().to_rfc3339();
        let workspace = Workspace {
            id: Uuid::new_v4().to_string(),
            name: name.trim().to_string(),
            description,
            created_at: now.clone(),
            updated_at: now,
        };
        conn.execute(
            "INSERT INTO workspaces (id, name, description, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                workspace.id,
                workspace.name,
                workspace.description,
                workspace.created_at,
                workspace.updated_at
            ],
        )?;
        Ok(workspace)
    }

    pub fn rename_workspace(&self, id: &str, name: String) -> Result<Workspace, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let now = Utc::now().to_rfc3339();
        let changed = conn.execute(
            "UPDATE workspaces SET name = ?1, updated_at = ?2 WHERE id = ?3",
            params![name.trim(), now, id],
        )?;
        if changed == 0 {
            return Err(StorageError::NotFound(format!("workspace {id}")));
        }
        let ws = conn.query_row(
            "SELECT id, name, description, created_at, updated_at FROM workspaces WHERE id = ?1",
            [id],
            |row| {
                Ok(Workspace {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    description: row.get(2)?,
                    created_at: row.get(3)?,
                    updated_at: row.get(4)?,
                })
            },
        )?;
        Ok(ws)
    }

    pub fn delete_workspace(&self, id: &str) -> Result<(), StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        conn.execute("DELETE FROM workspaces WHERE id = ?1", [id])?;
        Ok(())
    }

    // --- Collections ---

    pub fn list_collections(&self, workspace_id: &str) -> Result<Vec<Collection>, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let mut stmt = conn.prepare(
            "SELECT id, workspace_id, parent_id, name, description, sort_order, created_at, updated_at
             FROM collections
             WHERE workspace_id = ?1
             ORDER BY sort_order ASC, name ASC",
        )?;
        let rows = stmt.query_map([workspace_id], |row| {
            Ok(Collection {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                parent_id: row.get(2)?,
                name: row.get(3)?,
                description: row.get(4)?,
                sort_order: row.get(5)?,
                created_at: row.get(6)?,
                updated_at: row.get(7)?,
            })
        })?;
        let mut items = Vec::new();
        for row in rows {
            items.push(row?);
        }
        Ok(items)
    }

    pub fn create_collection(
        &self,
        workspace_id: String,
        parent_id: Option<String>,
        name: String,
        description: String,
    ) -> Result<Collection, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let now = Utc::now().to_rfc3339();
        let col = Collection {
            id: Uuid::new_v4().to_string(),
            workspace_id,
            parent_id,
            name: name.trim().to_string(),
            description,
            sort_order: 0,
            created_at: now.clone(),
            updated_at: now,
        };
        conn.execute(
            "INSERT INTO collections (id, workspace_id, parent_id, name, description, sort_order, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                col.id,
                col.workspace_id,
                col.parent_id,
                col.name,
                col.description,
                col.sort_order,
                col.created_at,
                col.updated_at
            ],
        )?;
        Ok(col)
    }

    pub fn rename_collection(&self, id: &str, name: String) -> Result<Collection, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let now = Utc::now().to_rfc3339();
        let changed = conn.execute(
            "UPDATE collections SET name = ?1, updated_at = ?2 WHERE id = ?3",
            params![name.trim(), now, id],
        )?;
        if changed == 0 {
            return Err(StorageError::NotFound(format!("collection {id}")));
        }
        let col = conn.query_row(
            "SELECT id, workspace_id, parent_id, name, description, sort_order, created_at, updated_at
             FROM collections WHERE id = ?1",
            [id],
            |row| {
                Ok(Collection {
                    id: row.get(0)?,
                    workspace_id: row.get(1)?,
                    parent_id: row.get(2)?,
                    name: row.get(3)?,
                    description: row.get(4)?,
                    sort_order: row.get(5)?,
                    created_at: row.get(6)?,
                    updated_at: row.get(7)?,
                })
            },
        )?;
        Ok(col)
    }

    pub fn delete_collection(&self, id: &str) -> Result<(), StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        conn.execute("DELETE FROM collections WHERE id = ?1", [id])?;
        Ok(())
    }

    pub fn move_collection(
        &self,
        id: &str,
        new_parent_id: Option<String>,
    ) -> Result<Collection, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        if let Some(ref target_parent) = new_parent_id {
            if target_parent == id {
                return Err(StorageError::NotFound(
                    "Cannot move a collection into itself".into(),
                ));
            }
            // Prevent circular hierarchy
            let mut cursor = Some(target_parent.clone());
            while let Some(curr) = cursor {
                let parent: Option<String> = conn
                    .query_row(
                        "SELECT parent_id FROM collections WHERE id = ?1",
                        [&curr],
                        |r| r.get(0),
                    )
                    .optional()?
                    .flatten();
                if parent.as_deref() == Some(id) {
                    return Err(StorageError::NotFound(
                        "Cannot move a collection into its own descendant".into(),
                    ));
                }
                cursor = parent;
            }
        }
        let now = Utc::now().to_rfc3339();
        let changed = conn.execute(
            "UPDATE collections SET parent_id = ?1, updated_at = ?2 WHERE id = ?3",
            params![new_parent_id, now, id],
        )?;
        if changed == 0 {
            return Err(StorageError::NotFound(format!("collection {id}")));
        }
        let col = conn.query_row(
            "SELECT id, workspace_id, parent_id, name, description, sort_order, created_at, updated_at
             FROM collections WHERE id = ?1",
            [id],
            |row| {
                Ok(Collection {
                    id: row.get(0)?,
                    workspace_id: row.get(1)?,
                    parent_id: row.get(2)?,
                    name: row.get(3)?,
                    description: row.get(4)?,
                    sort_order: row.get(5)?,
                    created_at: row.get(6)?,
                    updated_at: row.get(7)?,
                })
            },
        )?;
        Ok(col)
    }

    pub fn move_request(
        &self,
        id: &str,
        new_collection_id: Option<String>,
    ) -> Result<(), StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let now = Utc::now().to_rfc3339();
        let changed = conn.execute(
            "UPDATE requests SET collection_id = ?1, updated_at = ?2 WHERE id = ?3",
            params![new_collection_id, now, id],
        )?;
        if changed == 0 {
            return Err(StorageError::NotFound(format!("request {id}")));
        }
        Ok(())
    }

    pub fn duplicate_request(&self, id: &str) -> Result<SavedRequest, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let now = Utc::now().to_rfc3339();
        let row = conn.query_row(
            "SELECT workspace_id, collection_id, name, method, url, headers_json, params_json,
                    body_json, auth_json_encrypted, scripts_json, description, sort_order
             FROM requests WHERE id = ?1",
            [id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, Option<String>>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, String>(6)?,
                    r.get::<_, String>(7)?,
                    r.get::<_, String>(8)?,
                    r.get::<_, String>(9)?,
                    r.get::<_, String>(10)?,
                    r.get::<_, i64>(11)?,
                ))
            },
        )?;
        let new_id = Uuid::new_v4().to_string();
        let new_name = format!("{} (Copy)", row.2);
        conn.execute(
            "INSERT INTO requests
             (id, workspace_id, collection_id, name, method, url, headers_json, params_json,
              body_json, auth_json_encrypted, scripts_json, description, sort_order, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                new_id, row.0, row.1, new_name, row.3, row.4, row.5, row.6, row.7, row.8, row.9,
                row.10, row.11, now, now
            ],
        )?;
        let auth_json = if row.8.is_empty() {
            r#"{"type":"none"}"#.to_string()
        } else {
            self.crypto.decrypt(&row.8)?
        };
        Ok(SavedRequest {
            id: new_id,
            workspace_id: row.0,
            collection_id: row.1,
            name: new_name,
            method: row.3,
            url: row.4,
            headers_json: row.5,
            params_json: row.6,
            body_json: row.7,
            auth_json,
            scripts_json: row.9,
            description: row.10,
            sort_order: row.11,
            created_at: now.clone(),
            updated_at: now,
        })
    }

    // --- Environments & Variables ---

    pub fn list_environments(&self, workspace_id: &str) -> Result<Vec<Environment>, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let mut stmt = conn.prepare(
            "SELECT id, workspace_id, name, created_at, updated_at
             FROM environments WHERE workspace_id = ?1 ORDER BY name ASC",
        )?;
        let rows = stmt.query_map([workspace_id], |row| {
            Ok(Environment {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                name: row.get(2)?,
                created_at: row.get(3)?,
                updated_at: row.get(4)?,
            })
        })?;
        let mut items = Vec::new();
        for r in rows {
            items.push(r?);
        }
        Ok(items)
    }

    pub fn create_environment(
        &self,
        workspace_id: String,
        name: String,
    ) -> Result<Environment, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let now = Utc::now().to_rfc3339();
        let env = Environment {
            id: Uuid::new_v4().to_string(),
            workspace_id,
            name: name.trim().to_string(),
            created_at: now.clone(),
            updated_at: now,
        };
        conn.execute(
            "INSERT INTO environments (id, workspace_id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![env.id, env.workspace_id, env.name, env.created_at, env.updated_at],
        )?;
        Ok(env)
    }

    pub fn rename_environment(&self, id: &str, name: String) -> Result<Environment, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let now = Utc::now().to_rfc3339();
        let changed = conn.execute(
            "UPDATE environments SET name = ?1, updated_at = ?2 WHERE id = ?3",
            params![name.trim(), now, id],
        )?;
        if changed == 0 {
            return Err(StorageError::NotFound(format!("environment {id}")));
        }
        let env = conn.query_row(
            "SELECT id, workspace_id, name, created_at, updated_at FROM environments WHERE id = ?1",
            [id],
            |row| {
                Ok(Environment {
                    id: row.get(0)?,
                    workspace_id: row.get(1)?,
                    name: row.get(2)?,
                    created_at: row.get(3)?,
                    updated_at: row.get(4)?,
                })
            },
        )?;
        Ok(env)
    }

    pub fn delete_environment(&self, id: &str) -> Result<(), StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        conn.execute(
            "DELETE FROM variables WHERE scope_type = 'environment' AND scope_id = ?1",
            [id],
        )?;
        conn.execute("DELETE FROM environments WHERE id = ?1", [id])?;
        Ok(())
    }

    pub fn list_variables(
        &self,
        scope_type: &str,
        scope_id: &str,
    ) -> Result<Vec<VariableItem>, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let mut stmt = conn.prepare(
            "SELECT id, scope_type, scope_id, key, initial_value, current_value_encrypted, is_secret, enabled
             FROM variables
             WHERE scope_type = ?1 AND scope_id = ?2
             ORDER BY rowid ASC",
        )?;
        let rows = stmt.query_map(params![scope_type, scope_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, i64>(6)? != 0,
                row.get::<_, i64>(7)? != 0,
            ))
        })?;

        let mut items = Vec::new();
        for r in rows {
            let (id, st, sid, key, initial_value, current_enc, is_secret, enabled) = r?;
            let current_value = if is_secret && !current_enc.is_empty() {
                self.crypto.decrypt(&current_enc)?
            } else {
                current_enc
            };
            items.push(VariableItem {
                id,
                scope_type: st,
                scope_id: sid,
                key,
                initial_value,
                current_value,
                is_secret,
                enabled,
            });
        }
        Ok(items)
    }

    pub fn save_variables(
        &self,
        scope_type: &str,
        scope_id: &str,
        variables: Vec<VariableItem>,
    ) -> Result<Vec<VariableItem>, StorageError> {
        let mut conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let tx = conn.transaction()?;
        tx.execute(
            "DELETE FROM variables WHERE scope_type = ?1 AND scope_id = ?2",
            params![scope_type, scope_id],
        )?;

        let mut saved = Vec::with_capacity(variables.len());
        for mut v in variables {
            if v.key.trim().is_empty() {
                continue;
            }
            if v.id.is_empty() {
                v.id = Uuid::new_v4().to_string();
            }
            v.scope_type = scope_type.to_string();
            v.scope_id = scope_id.to_string();
            let stored_current = if v.is_secret && !v.current_value.is_empty() {
                self.crypto.encrypt(&v.current_value)?
            } else {
                v.current_value.clone()
            };
            let stored_initial = if v.is_secret {
                String::new()
            } else {
                v.initial_value.clone()
            };
            tx.execute(
                "INSERT INTO variables (id, scope_type, scope_id, key, initial_value, current_value_encrypted, is_secret, enabled)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    v.id,
                    v.scope_type,
                    v.scope_id,
                    v.key.trim(),
                    stored_initial,
                    stored_current,
                    if v.is_secret { 1 } else { 0 },
                    if v.enabled { 1 } else { 0 },
                ],
            )?;
            saved.push(v);
        }
        tx.commit()?;
        Ok(saved)
    }

    // --- Saved Requests ---

    pub fn list_requests(&self, workspace_id: &str) -> Result<Vec<SavedRequest>, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let mut stmt = conn.prepare(
            "SELECT id, workspace_id, collection_id, name, method, url, headers_json, params_json,
                    body_json, auth_json_encrypted, scripts_json, description, sort_order, created_at, updated_at
             FROM requests
             WHERE workspace_id = ?1
             ORDER BY sort_order ASC, updated_at DESC",
        )?;
        let rows = stmt.query_map([workspace_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, String>(6)?,
                row.get::<_, String>(7)?,
                row.get::<_, String>(8)?,
                row.get::<_, String>(9)?,
                row.get::<_, String>(10)?,
                row.get::<_, String>(11)?,
                row.get::<_, i64>(12)?,
                row.get::<_, String>(13)?,
                row.get::<_, String>(14)?,
            ))
        })?;

        let mut items = Vec::new();
        for row in rows {
            let (
                id,
                ws_id,
                collection_id,
                name,
                method,
                url,
                headers_json,
                params_json,
                body_json,
                auth_encrypted,
                scripts_json,
                description,
                sort_order,
                created_at,
                updated_at,
            ) = row?;
            let auth_json = if auth_encrypted.is_empty() {
                r#"{"type":"none"}"#.to_string()
            } else {
                self.crypto
                    .decrypt(&auth_encrypted)
                    .unwrap_or_else(|_| r#"{"type":"none"}"#.to_string())
            };
            items.push(SavedRequest {
                id,
                workspace_id: ws_id,
                collection_id,
                name,
                method,
                url,
                headers_json,
                params_json,
                body_json,
                auth_json,
                scripts_json,
                description,
                sort_order,
                created_at,
                updated_at,
            });
        }
        Ok(items)
    }

    pub fn save_request(&self, input: SaveRequestInput) -> Result<SavedRequest, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let now = Utc::now().to_rfc3339();
        let auth_encrypted = self.crypto.encrypt(&input.auth_json)?;
        let scripts_json = input
            .scripts_json
            .unwrap_or_else(|| r#"{"preRequest":"","postResponse":""}"#.to_string());
        let description = input.description.unwrap_or_default();

        if let Some(existing_id) = input.id.filter(|s| !s.is_empty()) {
            let exists: bool = conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM requests WHERE id = ?1)",
                [&existing_id],
                |row| row.get(0),
            )?;
            if exists {
                conn.execute(
                    "UPDATE requests
                     SET collection_id = ?1, name = ?2, method = ?3, url = ?4, headers_json = ?5,
                         params_json = ?6, body_json = ?7, auth_json_encrypted = ?8, scripts_json = ?9,
                         description = ?10, updated_at = ?11
                     WHERE id = ?12",
                    params![
                        input.collection_id,
                        input.name.trim(),
                        input.method.to_uppercase(),
                        input.url,
                        input.headers_json,
                        input.params_json,
                        input.body_json,
                        auth_encrypted,
                        scripts_json,
                        description,
                        now,
                        existing_id
                    ],
                )?;

                let created_at: String = conn.query_row(
                    "SELECT created_at FROM requests WHERE id = ?1",
                    [&existing_id],
                    |r| r.get(0),
                )?;

                return Ok(SavedRequest {
                    id: existing_id,
                    workspace_id: input.workspace_id,
                    collection_id: input.collection_id,
                    name: input.name.trim().to_string(),
                    method: input.method.to_uppercase(),
                    url: input.url,
                    headers_json: input.headers_json,
                    params_json: input.params_json,
                    body_json: input.body_json,
                    auth_json: input.auth_json,
                    scripts_json,
                    description,
                    sort_order: 0,
                    created_at,
                    updated_at: now,
                });
            }
        }

        let id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO requests
             (id, workspace_id, collection_id, name, method, url, headers_json, params_json,
              body_json, auth_json_encrypted, scripts_json, description, sort_order, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 0, ?13, ?14)",
            params![
                id,
                input.workspace_id,
                input.collection_id,
                input.name.trim(),
                input.method.to_uppercase(),
                input.url,
                input.headers_json,
                input.params_json,
                input.body_json,
                auth_encrypted,
                scripts_json,
                description,
                now,
                now
            ],
        )?;

        Ok(SavedRequest {
            id,
            workspace_id: input.workspace_id,
            collection_id: input.collection_id,
            name: input.name.trim().to_string(),
            method: input.method.to_uppercase(),
            url: input.url,
            headers_json: input.headers_json,
            params_json: input.params_json,
            body_json: input.body_json,
            auth_json: input.auth_json,
            scripts_json,
            description,
            sort_order: 0,
            created_at: now.clone(),
            updated_at: now,
        })
    }

    pub fn delete_request(&self, id: &str) -> Result<(), StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        conn.execute("DELETE FROM requests WHERE id = ?1", [id])?;
        Ok(())
    }

    // --- History ---

    pub fn add_history(
        &self,
        workspace_id: &str,
        request_name: &str,
        method: &str,
        url: &str,
        request_snapshot_json: &str,
        response_snapshot_json: &str,
        status_code: i64,
        duration_ms: i64,
        response_size_bytes: i64,
        environment_name: &str,
        max_entries: i64,
    ) -> Result<HistoryEntry, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let entry = HistoryEntry {
            id: Uuid::new_v4().to_string(),
            workspace_id: workspace_id.to_string(),
            request_name: request_name.to_string(),
            method: method.to_uppercase(),
            url: url.to_string(),
            request_snapshot_json: request_snapshot_json.to_string(),
            response_snapshot_json: response_snapshot_json.to_string(),
            status_code,
            duration_ms,
            response_size_bytes,
            environment_name: environment_name.to_string(),
            created_at: Utc::now().to_rfc3339(),
        };

        conn.execute(
            "INSERT INTO request_history
             (id, workspace_id, request_name, method, url, request_snapshot_json, response_snapshot_json,
              status_code, duration_ms, response_size_bytes, environment_name, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
            params![
                entry.id,
                entry.workspace_id,
                entry.request_name,
                entry.method,
                entry.url,
                entry.request_snapshot_json,
                entry.response_snapshot_json,
                entry.status_code,
                entry.duration_ms,
                entry.response_size_bytes,
                entry.environment_name,
                entry.created_at
            ],
        )?;

        // Enforce retention cap per workspace
        if max_entries > 0 {
            conn.execute(
                "DELETE FROM request_history
                 WHERE workspace_id = ?1
                   AND id NOT IN (
                       SELECT id FROM request_history
                       WHERE workspace_id = ?1
                       ORDER BY created_at DESC
                       LIMIT ?2
                   )",
                params![workspace_id, max_entries],
            )?;
        }

        Ok(entry)
    }

    pub fn list_history(&self, query: HistoryQuery) -> Result<HistoryPage, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let limit = query.limit.unwrap_or(100).clamp(1, 500);
        let offset = query.offset.unwrap_or(0).max(0);

        let mut conditions = vec!["workspace_id = ?1".to_string()];
        let mut bound_values: Vec<Box<dyn rusqlite::ToSql>> =
            vec![Box::new(query.workspace_id.clone())];

        if let Some(search) = query.search.filter(|s| !s.trim().is_empty()) {
            let idx = bound_values.len() + 1;
            let like = format!("%{}%", search.trim());
            conditions.push(format!("(url LIKE ?{idx} OR request_name LIKE ?{idx})"));
            bound_values.push(Box::new(like));
        }

        if let Some(method) = query.method.filter(|m| !m.trim().is_empty() && m != "ALL") {
            let idx = bound_values.len() + 1;
            conditions.push(format!("method = ?{idx}"));
            bound_values.push(Box::new(method.to_uppercase()));
        }

        if let Some(status_group) = query.status_group.filter(|s| !s.trim().is_empty() && s != "ALL") {
            match status_group.as_str() {
                "2xx" => conditions.push("status_code >= 200 AND status_code < 300".to_string()),
                "3xx" => conditions.push("status_code >= 300 AND status_code < 400".to_string()),
                "4xx" => conditions.push("status_code >= 400 AND status_code < 500".to_string()),
                "5xx" => conditions.push("status_code >= 500 AND status_code < 600".to_string()),
                "error" => conditions.push("status_code = 0".to_string()),
                _ => {}
            }
        }

        if let Some(date_from) = query.date_from.filter(|d| !d.trim().is_empty()) {
            let idx = bound_values.len() + 1;
            conditions.push(format!("created_at >= ?{idx}"));
            bound_values.push(Box::new(date_from));
        }

        if let Some(date_to) = query.date_to.filter(|d| !d.trim().is_empty()) {
            let idx = bound_values.len() + 1;
            conditions.push(format!("created_at <= ?{idx}"));
            bound_values.push(Box::new(date_to));
        }

        let where_clause = conditions.join(" AND ");
        let count_sql = format!("SELECT COUNT(*) FROM request_history WHERE {where_clause}");
        let param_refs: Vec<&dyn rusqlite::ToSql> =
            bound_values.iter().map(|b| b.as_ref()).collect();
        let total: i64 = conn.query_row(&count_sql, param_refs.as_slice(), |row| row.get(0))?;

        let limit_idx = bound_values.len() + 1;
        let offset_idx = bound_values.len() + 2;
        let list_sql = format!(
            "SELECT id, workspace_id, request_name, method, url, request_snapshot_json, response_snapshot_json,
                    status_code, duration_ms, response_size_bytes, environment_name, created_at
             FROM request_history
             WHERE {where_clause}
             ORDER BY created_at DESC
             LIMIT ?{limit_idx} OFFSET ?{offset_idx}"
        );
        bound_values.push(Box::new(limit));
        bound_values.push(Box::new(offset));
        let param_refs: Vec<&dyn rusqlite::ToSql> =
            bound_values.iter().map(|b| b.as_ref()).collect();

        let mut stmt = conn.prepare(&list_sql)?;
        let rows = stmt.query_map(param_refs.as_slice(), |row| {
            Ok(HistoryEntry {
                id: row.get(0)?,
                workspace_id: row.get(1)?,
                request_name: row.get(2)?,
                method: row.get(3)?,
                url: row.get(4)?,
                request_snapshot_json: row.get(5)?,
                response_snapshot_json: row.get(6)?,
                status_code: row.get(7)?,
                duration_ms: row.get(8)?,
                response_size_bytes: row.get(9)?,
                environment_name: row.get(10)?,
                created_at: row.get(11)?,
            })
        })?;

        let mut items = Vec::new();
        for row in rows {
            items.push(row?);
        }
        Ok(HistoryPage { items, total })
    }

    pub fn delete_history(&self, id: &str) -> Result<(), StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        conn.execute("DELETE FROM request_history WHERE id = ?1", [id])?;
        Ok(())
    }

    pub fn clear_history(&self, workspace_id: &str) -> Result<(), StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        conn.execute(
            "DELETE FROM request_history WHERE workspace_id = ?1",
            [workspace_id],
        )?;
        Ok(())
    }

    // --- Settings ---

    pub fn get_settings(&self) -> Result<AppSettings, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let raw: Option<String> = conn
            .query_row(
                "SELECT value_json FROM app_settings WHERE key = 'app_settings'",
                [],
                |row| row.get(0),
            )
            .optional()?;
        match raw {
            Some(json) => Ok(serde_json::from_str(&json).unwrap_or_default()),
            None => Ok(AppSettings::default()),
        }
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<AppSettings, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let json = serde_json::to_string(settings)?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO app_settings (key, value_json, updated_at) VALUES ('app_settings', ?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at",
            params![json, now],
        )?;
        Ok(settings.clone())
    }

    // --- Monitors ---

    pub fn list_monitors(&self) -> Result<Vec<Monitor>, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let mut stmt = conn.prepare(
            "SELECT id, name, collection_id, interval_seconds, enabled, created_at
             FROM monitors ORDER BY created_at DESC",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(Monitor {
                id: row.get(0)?,
                name: row.get(1)?,
                collection_id: row.get(2)?,
                interval_seconds: row.get(3)?,
                enabled: row.get::<_, i64>(4)? != 0,
                created_at: row.get(5)?,
            })
        })?;
        let mut items = Vec::new();
        for r in rows {
            items.push(r?);
        }
        Ok(items)
    }

    pub fn create_monitor(
        &self,
        name: String,
        collection_id: String,
        interval_seconds: i64,
    ) -> Result<Monitor, StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        let m = Monitor {
            id: Uuid::new_v4().to_string(),
            name: name.trim().to_string(),
            collection_id,
            interval_seconds: interval_seconds.max(5),
            enabled: true,
            created_at: Utc::now().to_rfc3339(),
        };
        conn.execute(
            "INSERT INTO monitors (id, name, collection_id, interval_seconds, enabled, created_at)
             VALUES (?1, ?2, ?3, ?4, 1, ?5)",
            params![m.id, m.name, m.collection_id, m.interval_seconds, m.created_at],
        )?;
        Ok(m)
    }

    pub fn toggle_monitor(&self, id: &str, enabled: bool) -> Result<(), StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        conn.execute(
            "UPDATE monitors SET enabled = ?1 WHERE id = ?2",
            params![if enabled { 1 } else { 0 }, id],
        )?;
        Ok(())
    }

    pub fn delete_monitor(&self, id: &str) -> Result<(), StorageError> {
        let conn = self.conn.lock().map_err(|_| StorageError::LockPoisoned)?;
        conn.execute("DELETE FROM monitors WHERE id = ?1", [id])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sqlite_migrations_and_crud_work() {
        let crypto = CryptoService::from_passphrase("unit-test-key");
        let db = Database::open_in_memory(crypto).expect("open in memory");

        let workspaces = db.list_workspaces().expect("list workspaces");
        assert_eq!(workspaces.len(), 1);
        let ws_id = workspaces[0].id.clone();

        let col = db
            .create_collection(ws_id.clone(), None, "Users API".into(), "User endpoints".into())
            .expect("create collection");
        assert_eq!(col.name, "Users API");

        let saved = db
            .save_request(SaveRequestInput {
                id: None,
                workspace_id: ws_id.clone(),
                collection_id: Some(col.id.clone()),
                name: "Get Users".into(),
                method: "get".into(),
                url: "https://httpbin.org/get".into(),
                headers_json: "[]".into(),
                params_json: "[]".into(),
                body_json: r#"{"mode":"none"}"#.into(),
                auth_json: r#"{"type":"bearer","token":"secret-xyz"}"#.into(),
                scripts_json: None,
                description: Some("Fetch users".into()),
            })
            .expect("save request");

        assert_eq!(saved.method, "GET");
        let requests = db.list_requests(&ws_id).expect("list requests");
        assert_eq!(requests.len(), 1);
        assert!(requests[0].auth_json.contains("secret-xyz"));

        // Verify auth is actually encrypted on disk/in-memory table
        let raw_auth: String = db
            .conn
            .lock()
            .unwrap()
            .query_row(
                "SELECT auth_json_encrypted FROM requests WHERE id = ?1",
                [&saved.id],
                |r| r.get(0),
            )
            .unwrap();
        assert!(raw_auth.starts_with("enc:v1:"));
        assert!(!raw_auth.contains("secret-xyz"));

        // History insert & query
        db.add_history(
            &ws_id,
            "Get Users",
            "GET",
            "https://httpbin.org/get",
            "{}",
            "{}",
            200,
            120,
            512,
            "",
            100,
        )
        .expect("add history");
        let page = db
            .list_history(HistoryQuery {
                workspace_id: ws_id.clone(),
                search: Some("httpbin".into()),
                method: Some("GET".into()),
                status_group: Some("2xx".into()),
                date_from: None,
                date_to: None,
                limit: Some(20),
                offset: Some(0),
            })
            .expect("list history");
        assert_eq!(page.total, 1);
        assert_eq!(page.items.len(), 1);
    }

    #[test]
    fn nested_collections_and_encrypted_variables_work() {
        let crypto = CryptoService::from_passphrase("unit-test-key");
        let db = Database::open_in_memory(crypto).expect("open in memory");
        let ws_id = db.list_workspaces().unwrap()[0].id.clone();

        let parent = db
            .create_collection(ws_id.clone(), None, "Parent".into(), "".into())
            .unwrap();
        let child = db
            .create_collection(ws_id.clone(), Some(parent.id.clone()), "Child".into(), "".into())
            .unwrap();

        // Moving parent into child must fail (cycle guard)
        assert!(db.move_collection(&parent.id, Some(child.id.clone())).is_err());

        // Moving child to root must succeed
        let moved = db.move_collection(&child.id, None).unwrap();
        assert!(moved.parent_id.is_none());

        // Environments & secret variable encryption
        let env = db.create_environment(ws_id.clone(), "Development".into()).unwrap();
        let saved_vars = db
            .save_variables(
                "environment",
                &env.id,
                vec![
                    VariableItem {
                        id: String::new(),
                        scope_type: "environment".into(),
                        scope_id: env.id.clone(),
                        key: "base_url".into(),
                        initial_value: "http://localhost:8000".into(),
                        current_value: "http://localhost:8000".into(),
                        is_secret: false,
                        enabled: true,
                    },
                    VariableItem {
                        id: String::new(),
                        scope_type: "environment".into(),
                        scope_id: env.id.clone(),
                        key: "api_secret".into(),
                        initial_value: "".into(),
                        current_value: "top-secret-999".into(),
                        is_secret: true,
                        enabled: true,
                    },
                ],
            )
            .unwrap();
        assert_eq!(saved_vars.len(), 2);

        // Verify secret is encrypted in SQLite
        let raw_secret: String = db
            .conn
            .lock()
            .unwrap()
            .query_row(
                "SELECT current_value_encrypted FROM variables WHERE key = 'api_secret'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(raw_secret.starts_with("enc:v1:"));
        assert!(!raw_secret.contains("top-secret-999"));

        // Verify decrypted read returns plaintext
        let loaded = db.list_variables("environment", &env.id).unwrap();
        let secret_item = loaded.iter().find(|v| v.key == "api_secret").unwrap();
        assert_eq!(secret_item.current_value, "top-secret-999");
    }
}
