use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use rand::RngCore;
use sha2::{Digest, Sha256};
use std::path::Path;
use thiserror::Error;

const KEYRING_SERVICE: &str = "com.phystudio.apistudio";
const KEYRING_USER: &str = "master_encryption_key";
const ENC_PREFIX: &str = "enc:v1:";

#[derive(Debug, Error)]
pub enum SecurityError {
    #[error("Encryption failed: {0}")]
    EncryptionFailed(String),
    #[error("Decryption failed: {0}")]
    DecryptionFailed(String),
    #[error("Key initialization failed: {0}")]
    KeyInitFailed(String),
}

/// Manages AES-256-GCM encryption for sensitive credentials and auth payloads.
/// Uses OS Keychain when available, with an ephemeral/deterministic key option for tests.
#[derive(Clone)]
pub struct CryptoService {
    key: [u8; 32],
}

impl CryptoService {
    /// Initialize using OS Keychain; falls back to an app-data key file if OS keychain is unavailable.
    pub fn init_default(fallback_dir: &Path) -> Result<Self, SecurityError> {
        if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER) {
            match entry.get_password() {
                Ok(b64_key) => {
                    if let Ok(key) = decode_key(&b64_key) {
                        return Ok(Self { key });
                    }
                }
                Err(_) => {
                    let key = generate_random_key();
                    let encoded = BASE64.encode(key);
                    if entry.set_password(&encoded).is_ok() {
                        return Ok(Self { key });
                    }
                }
            }
        }

        // Fallback for headless/CI environments where OS keychain is unavailable
        let key_path = fallback_dir.join(".master.key");
        if key_path.exists() {
            let content = std::fs::read_to_string(&key_path)
                .map_err(|e| SecurityError::KeyInitFailed(e.to_string()))?;
            let key = decode_key(content.trim())?;
            return Ok(Self { key });
        }

        if let Some(parent) = key_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| SecurityError::KeyInitFailed(e.to_string()))?;
        }
        let key = generate_random_key();
        std::fs::write(&key_path, BASE64.encode(key))
            .map_err(|e| SecurityError::KeyInitFailed(e.to_string()))?;
        Ok(Self { key })
    }

    /// Deterministic key for unit/integration tests.
    pub fn from_passphrase(passphrase: &str) -> Self {
        let mut hasher = Sha256::new();
        hasher.update(passphrase.as_bytes());
        let result = hasher.finalize();
        let mut key = [0u8; 32];
        key.copy_from_slice(&result);
        Self { key }
    }

    pub fn encrypt(&self, plaintext: &str) -> Result<String, SecurityError> {
        if plaintext.is_empty() {
            return Ok(String::new());
        }
        let cipher = Aes256Gcm::new_from_slice(&self.key)
            .map_err(|e| SecurityError::EncryptionFailed(e.to_string()))?;

        let mut nonce_bytes = [0u8; 12];
        rand::thread_rng().fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);

        let ciphertext = cipher
            .encrypt(nonce, plaintext.as_bytes())
            .map_err(|e| SecurityError::EncryptionFailed(e.to_string()))?;

        let mut combined = Vec::with_capacity(12 + ciphertext.len());
        combined.extend_from_slice(&nonce_bytes);
        combined.extend_from_slice(&ciphertext);

        Ok(format!("{}{}", ENC_PREFIX, BASE64.encode(combined)))
    }

    pub fn decrypt(&self, stored: &str) -> Result<String, SecurityError> {
        if stored.is_empty() {
            return Ok(String::new());
        }
        let Some(encoded) = stored.strip_prefix(ENC_PREFIX) else {
            // Backward compatibility if an empty or unencrypted non-secret default is encountered
            return Ok(stored.to_string());
        };
        let combined = BASE64
            .decode(encoded)
            .map_err(|e| SecurityError::DecryptionFailed(e.to_string()))?;
        if combined.len() < 12 {
            return Err(SecurityError::DecryptionFailed(
                "Ciphertext payload too short".into(),
            ));
        }

        let (nonce_bytes, ciphertext) = combined.split_at(12);
        let cipher = Aes256Gcm::new_from_slice(&self.key)
            .map_err(|e| SecurityError::DecryptionFailed(e.to_string()))?;
        let nonce = Nonce::from_slice(nonce_bytes);

        let plaintext = cipher
            .decrypt(nonce, ciphertext)
            .map_err(|e| SecurityError::DecryptionFailed(e.to_string()))?;

        String::from_utf8(plaintext).map_err(|e| SecurityError::DecryptionFailed(e.to_string()))
    }
}

fn generate_random_key() -> [u8; 32] {
    let mut key = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut key);
    key
}

fn decode_key(b64: &str) -> Result<[u8; 32], SecurityError> {
    let bytes = BASE64
        .decode(b64)
        .map_err(|e| SecurityError::KeyInitFailed(e.to_string()))?;
    if bytes.len() != 32 {
        return Err(SecurityError::KeyInitFailed(
            "Invalid master key length".into(),
        ));
    }
    let mut key = [0u8; 32];
    key.copy_from_slice(&bytes);
    Ok(key)
}

/// Returns true if a header name typically carries sensitive credentials.
pub fn is_sensitive_header(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "authorization"
            | "proxy-authorization"
            | "cookie"
            | "set-cookie"
            | "x-api-key"
            | "api-key"
            | "x-auth-token"
            | "x-access-token"
    ) || lower.contains("secret")
        || lower.contains("token")
        || lower.contains("password")
}

/// Redacts sensitive value for safe logging and history persistence.
pub fn redact_secret(value: &str) -> String {
    if value.is_empty() {
        String::new()
    } else {
        "[REDACTED]".to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypt_decrypt_roundtrip() {
        let crypto = CryptoService::from_passphrase("test-secret-key");
        let original = r#"{"type":"bearer","token":"super-secret-token-123"}"#;
        let encrypted = crypto.encrypt(original).expect("encrypt");
        assert!(encrypted.starts_with(ENC_PREFIX));
        assert!(!encrypted.contains("super-secret-token-123"));

        let decrypted = crypto.decrypt(&encrypted).expect("decrypt");
        assert_eq!(decrypted, original);
    }

    #[test]
    fn sensitive_header_detection() {
        assert!(is_sensitive_header("Authorization"));
        assert!(is_sensitive_header("X-API-Key"));
        assert!(is_sensitive_header("Cookie"));
        assert!(is_sensitive_header("X-Custom-Secret"));
        assert!(!is_sensitive_header("Content-Type"));
        assert!(!is_sensitive_header("Accept"));
    }
}
