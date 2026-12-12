use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyValueItem {
    pub id: String,
    pub key: String,
    pub value: String,
    pub enabled: bool,
    #[serde(default)]
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FormDataItem {
    pub id: String,
    pub key: String,
    pub value: String,
    /// "text" or "file"
    pub field_type: String,
    pub enabled: bool,
    #[serde(default)]
    pub content_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum AuthConfig {
    None,
    Basic {
        username: String,
        password: String,
    },
    Bearer {
        token: String,
        #[serde(default = "default_bearer_prefix")]
        prefix: String,
    },
    Jwt {
        token: String,
        #[serde(default = "default_bearer_prefix")]
        prefix: String,
    },
    ApiKey {
        key: String,
        value: String,
        /// "header" or "query"
        add_to: String,
    },
    Oauth2 {
        access_token: String,
        #[serde(default = "default_bearer_prefix")]
        token_type: String,
    },
}

fn default_bearer_prefix() -> String {
    "Bearer".to_string()
}

impl Default for AuthConfig {
    fn default() -> Self {
        Self::None
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "camelCase")]
pub enum BodyConfig {
    None,
    Raw {
        content: String,
        /// "json" | "xml" | "html" | "text" | "javascript"
        language: String,
    },
    Urlencoded {
        items: Vec<KeyValueItem>,
    },
    Formdata {
        items: Vec<FormDataItem>,
    },
    Binary {
        file_path: String,
    },
}

impl Default for BodyConfig {
    fn default() -> Self {
        Self::None
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpRequestPayload {
    pub request_id: String,
    pub workspace_id: String,
    pub name: String,
    pub method: String,
    pub url: String,
    pub params: Vec<KeyValueItem>,
    #[serde(default)]
    pub path_params: Vec<KeyValueItem>,
    pub headers: Vec<KeyValueItem>,
    pub auth: AuthConfig,
    pub body: BodyConfig,
    pub timeout_ms: Option<u64>,
    pub follow_redirects: Option<bool>,
    pub max_redirects: Option<u32>,
    pub verify_tls: Option<bool>,
    pub max_response_size_mb: Option<u64>,
    #[serde(default)]
    pub environment_name: Option<String>,
    #[serde(default)]
    pub proxy_url: Option<String>,
    #[serde(default)]
    pub use_system_proxy: Option<bool>,
    #[serde(default)]
    pub custom_ca_path: Option<String>,
    #[serde(default)]
    pub client_cert_path: Option<String>,
    #[serde(default)]
    pub client_key_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResponseHeader {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResponseCookie {
    pub name: String,
    pub value: String,
    pub domain: String,
    pub path: String,
    pub expires: String,
    pub secure: bool,
    pub http_only: bool,
    pub same_site: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResponseTimeline {
    pub dns_lookup_ms: Option<u64>,
    pub tcp_connect_ms: Option<u64>,
    pub tls_handshake_ms: Option<u64>,
    pub waiting_ms: u64,
    pub content_download_ms: u64,
    pub total_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpResponsePayload {
    pub request_id: String,
    pub status: u16,
    pub status_text: String,
    pub protocol: String,
    pub headers: Vec<ResponseHeader>,
    pub cookies: Vec<ResponseCookie>,
    pub body: String,
    pub is_binary: bool,
    pub content_type: String,
    pub size_bytes: u64,
    pub truncated: bool,
    pub timeline: ResponseTimeline,
    pub timestamp: String,
    pub final_url: String,
}
