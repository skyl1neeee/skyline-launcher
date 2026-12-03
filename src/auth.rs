use crate::models::{Account, AccountKind};
use base64::Engine;
use chrono::Utc;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub const ELY_AUTHLIB_BASE: &str = "https://account.ely.by/api/authlib-injector";
pub const AUTHLIB_INJECTOR_LATEST_URL: &str = "https://authlib-injector.yushi.moe/artifact/latest.json";

#[derive(Debug, Clone)]
pub enum AuthError {
    TwoFactorRequired,
    InvalidCredentials(String),
    Network(String),
    Other(String),
}

impl std::fmt::Display for AuthError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            AuthError::TwoFactorRequired => {
                write!(f, "Аккаунт защищён двухфакторной аутентификацией (2FA). Введите код.")
            }
            AuthError::InvalidCredentials(m) => write!(f, "Неверные данные входа: {m}"),
            AuthError::Network(m) => write!(f, "Ошибка сети: {m}"),
            AuthError::Other(m) => write!(f, "{m}"),
        }
    }
}

/// Computes the exact Minecraft Java Edition offline player UUIDv3 ("OfflinePlayer:<username>").
pub fn offline_uuid(username: &str) -> String {
    let input = format!("OfflinePlayer:{username}");
    let mut digest = md5::compute(input.as_bytes()).0;
    // RFC 4122 version 3, variant 1
    digest[6] = (digest[6] & 0x0f) | 0x30;
    digest[8] = (digest[8] & 0x3f) | 0x80;
    hex::encode(digest)
}

pub fn create_offline_account(username: &str) -> Result<Account, String> {
    let trimmed = username.trim();
    if trimmed.is_empty() {
        return Err("Введите никнейм игрока.".to_string());
    }
    if trimmed.len() < 3 || trimmed.len() > 16 {
        return Err("Никнейм должен содержать от 3 до 16 символов.".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err("Никнейм может содержать только латинские буквы, цифры и '_'.".to_string());
    }

    Ok(Account {
        id: Uuid::new_v4().to_string(),
        kind: AccountKind::Offline,
        username: trimmed.to_string(),
        uuid: offline_uuid(trimmed),
        ely_login: None,
        access_token: None,
        client_token: None,
        avatar_path: None,
        avatar_url: None,
        remote_user_id: None,
        created_at: Utc::now().to_rfc3339(),
    })
}

#[derive(Serialize)]
struct YggdrasilAgent<'a> {
    name: &'a str,
    version: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AuthenticateRequest<'a> {
    agent: YggdrasilAgent<'a>,
    username: &'a str,
    password: String,
    client_token: &'a str,
    request_user: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TokenRequest<'a> {
    access_token: &'a str,
    client_token: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    request_user: Option<bool>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct YggdrasilProfile {
    id: String,
    name: String,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct AuthenticateResponse {
    access_token: String,
    client_token: Option<String>,
    selected_profile: Option<YggdrasilProfile>,
    available_profiles: Option<Vec<YggdrasilProfile>>,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct YggdrasilErrorResponse {
    error: Option<String>,
    error_message: Option<String>,
}

#[derive(Deserialize, Debug)]
struct AuthlibLatestMeta {
    version: String,
    download_url: String,
    checksums: Option<AuthlibChecksums>,
}

#[derive(Deserialize, Debug)]
struct AuthlibChecksums {
    sha256: Option<String>,
}

pub async fn ely_authenticate(
    client: &Client,
    login: &str,
    password: &str,
    totp_code: Option<&str>,
    existing_client_token: Option<&str>,
) -> Result<Account, AuthError> {
    let login = login.trim();
    if login.is_empty() || password.is_empty() {
        return Err(AuthError::InvalidCredentials(
            "Заполните логин/email и пароль Ely.by.".to_string(),
        ));
    }

    let client_token = existing_client_token
        .map(str::to_string)
        .unwrap_or_else(|| Uuid::new_v4().simple().to_string());

    let combined_password = match totp_code.map(str::trim).filter(|c| !c.is_empty()) {
        Some(code) => format!("{password}:{code}"),
        None => password.to_string(),
    };

    let url = format!("{ELY_AUTHLIB_BASE}/authserver/authenticate");
    let body = AuthenticateRequest {
        agent: YggdrasilAgent {
            name: "Minecraft",
            version: 1,
        },
        username: login,
        password: combined_password,
        client_token: &client_token,
        request_user: true,
    };

    let resp = client
        .post(&url)
        .json(&body)
        .send()
        .await
        .map_err(|e| AuthError::Network(e.to_string()))?;

    let status = resp.status();
    let text = resp
        .text()
        .await
        .map_err(|e| AuthError::Network(e.to_string()))?;

    if !status.is_success() {
        if let Ok(err) = serde_json::from_str::<YggdrasilErrorResponse>(&text) {
            let msg = err
                .error_message
                .or(err.error)
                .unwrap_or_else(|| format!("HTTP {status}"));
            let lower = msg.to_lowercase();
            if lower.contains("two factor") || lower.contains("2fa") || lower.contains("totp") {
                return Err(AuthError::TwoFactorRequired);
            }
            return Err(AuthError::InvalidCredentials(msg));
        }
        return Err(AuthError::Other(format!("Ely.by вернул HTTP {status}: {text}")));
    }

    let parsed: AuthenticateResponse =
        serde_json::from_str(&text).map_err(|e| AuthError::Other(format!("Некорректный ответ Ely.by: {e}")))?;

    let profile = parsed
        .selected_profile
        .or_else(|| parsed.available_profiles.and_then(|mut v| v.drain(..).next()))
        .ok_or_else(|| {
            AuthError::Other("У аккаунта Ely.by отсутствует выбранный профиль Minecraft.".to_string())
        })?;

    Ok(Account {
        id: Uuid::new_v4().to_string(),
        kind: AccountKind::ElyBy,
        username: profile.name,
        uuid: profile.id.replace('-', "").to_lowercase(),
        ely_login: Some(login.to_string()),
        access_token: Some(parsed.access_token),
        client_token: Some(parsed.client_token.unwrap_or(client_token)),
        avatar_path: None,
        avatar_url: None,
        remote_user_id: None,
        created_at: Utc::now().to_rfc3339(),
    })
}

pub async fn ely_validate_or_refresh(
    client: &Client,
    account: &Account,
) -> Result<Account, AuthError> {
    if account.kind != AccountKind::ElyBy {
        return Ok(account.clone());
    }

    let access_token = account
        .access_token
        .as_deref()
        .ok_or_else(|| AuthError::InvalidCredentials("Токен отсутствует. Войдите заново.".to_string()))?;
    let client_token = account
        .client_token
        .as_deref()
        .unwrap_or("");

    let validate_url = format!("{ELY_AUTHLIB_BASE}/authserver/validate");
    let validate_resp = client
        .post(&validate_url)
        .json(&TokenRequest {
            access_token,
            client_token,
            request_user: None,
        })
        .send()
        .await
        .map_err(|e| AuthError::Network(e.to_string()))?;

    if validate_resp.status().is_success() {
        return Ok(account.clone());
    }

    // Attempt refresh
    let refresh_url = format!("{ELY_AUTHLIB_BASE}/authserver/refresh");
    let refresh_resp = client
        .post(&refresh_url)
        .json(&TokenRequest {
            access_token,
            client_token,
            request_user: Some(true),
        })
        .send()
        .await
        .map_err(|e| AuthError::Network(e.to_string()))?;

    let status = refresh_resp.status();
    let text = refresh_resp
        .text()
        .await
        .map_err(|e| AuthError::Network(e.to_string()))?;

    if !status.is_success() {
        let msg = serde_json::from_str::<YggdrasilErrorResponse>(&text)
            .ok()
            .and_then(|e| e.error_message)
            .unwrap_or_else(|| format!("HTTP {status}"));
        return Err(AuthError::InvalidCredentials(format!(
            "Сессия Ely.by истекла ({msg}). Войдите заново."
        )));
    }

    let parsed: AuthenticateResponse =
        serde_json::from_str(&text).map_err(|e| AuthError::Other(format!("Ошибка разбора refresh: {e}")))?;

    let mut updated = account.clone();
    updated.access_token = Some(parsed.access_token);
    if let Some(ct) = parsed.client_token {
        updated.client_token = Some(ct);
    }
    if let Some(p) = parsed.selected_profile {
        updated.username = p.name;
        updated.uuid = p.id.replace('-', "").to_lowercase();
    }
    Ok(updated)
}

pub async fn ely_invalidate(client: &Client, account: &Account) {
    if account.kind != AccountKind::ElyBy {
        return;
    }
    if let (Some(at), Some(ct)) = (&account.access_token, &account.client_token) {
        let url = format!("{ELY_AUTHLIB_BASE}/authserver/invalidate");
        let _ = client
            .post(&url)
            .json(&TokenRequest {
                access_token: at,
                client_token: ct,
                request_user: None,
            })
            .send()
            .await;
    }
}

/// Ensures `authlib-injector.jar` and prefetched Base64 Ely.by Yggdrasil metadata are ready.
pub async fn ensure_authlib_injector(
    client: &Client,
    data_dir: &Path,
) -> Result<(PathBuf, String), String> {
    let runtime_dir = data_dir.join("runtime");
    tokio::fs::create_dir_all(&runtime_dir)
        .await
        .map_err(|e| format!("Не удалось создать папку runtime: {e}"))?;

    let jar_path = runtime_dir.join("authlib-injector.jar");
    let meta_cache_path = runtime_dir.join("ely-yggdrasil-meta.json");

    if !jar_path.exists() {
        let meta: AuthlibLatestMeta = client
            .get(AUTHLIB_INJECTOR_LATEST_URL)
            .send()
            .await
            .map_err(|e| format!("Не удалось получить версию authlib-injector: {e}"))?
            .error_for_status()
            .map_err(|e| format!("Ошибка сервера authlib-injector: {e}"))?
            .json()
            .await
            .map_err(|e| format!("Ошибка JSON authlib-injector: {e}"))?;

        let bytes = client
            .get(&meta.download_url)
            .send()
            .await
            .map_err(|e| format!("Не удалось скачать authlib-injector v{}: {e}", meta.version))?
            .error_for_status()
            .map_err(|e| format!("Ошибка загрузки authlib-injector: {e}"))?
            .bytes()
            .await
            .map_err(|e| format!("Ошибка чтения authlib-injector: {e}"))?;

        if let Some(expected_sha256) = meta.checksums.and_then(|c| c.sha256) {
            let actual = hex::encode(Sha256::digest(&bytes));
            if !actual.eq_ignore_ascii_case(&expected_sha256) {
                return Err(format!(
                    "Хэш authlib-injector.jar не совпал (ожидался {expected_sha256}, получен {actual})"
                ));
            }
        }

        tokio::fs::write(&jar_path, &bytes)
            .await
            .map_err(|e| format!("Не удалось сохранить authlib-injector.jar: {e}"))?;
    }

    let metadata_json = match client.get(ELY_AUTHLIB_BASE).send().await {
        Ok(resp) if resp.status().is_success() => {
            let txt = resp
                .text()
                .await
                .map_err(|e| format!("Ошибка чтения метаданных Ely.by: {e}"))?;
            let _ = tokio::fs::write(&meta_cache_path, txt.as_bytes()).await;
            txt
        }
        _ => {
            if meta_cache_path.exists() {
                tokio::fs::read_to_string(&meta_cache_path)
                    .await
                    .map_err(|e| format!("Ошибка чтения кэша метаданных Ely.by: {e}"))?
            } else {
                return Err("Не удалось получить метаданные Ely.by для authlib-injector.".to_string());
            }
        }
    };

    let prefetched_b64 = base64::engine::general_purpose::STANDARD.encode(metadata_json.as_bytes());
    Ok((jar_path, prefetched_b64))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offline_uuid_matches_minecraft_standard() {
        // Known offline UUID for "Notch": md5("OfflinePlayer:Notch") -> b50ad385-829d-3141-a216-7e7d7539ba7f
        let uuid = offline_uuid("Notch");
        assert_eq!(uuid, "b50ad385829d3141a2167e7d7539ba7f");
    }

    #[test]
    fn offline_account_validation_works() {
        assert!(create_offline_account("").is_err());
        assert!(create_offline_account("ab").is_err());
        assert!(create_offline_account("Игрок").is_err());
        assert!(create_offline_account("a_very_long_minecraft_nick").is_err());
        let ok = create_offline_account("Player_01").unwrap();
        assert_eq!(ok.username, "Player_01");
        assert_eq!(ok.kind, AccountKind::Offline);
        assert_eq!(ok.uuid.len(), 32);
    }
}
