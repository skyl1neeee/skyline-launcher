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
        skin_path: None,
        skin_variant: None,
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
        skin_path: None,
        skin_variant: None,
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

const MS_CLIENT_ID: &str = "c36a9fb6-4f2a-41ff-90bd-ae7cc92031eb";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MsDeviceCodeDto {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MsPollDto {
    /// "pending" | "authorized" | "expired"
    pub status: String,
    pub account: Option<Account>,
    pub message: Option<String>,
}

#[derive(Debug, Deserialize)]
struct MsDeviceCodeResp {
    device_code: String,
    user_code: String,
    verification_uri: String,
    expires_in: u64,
    #[serde(default = "default_interval")]
    interval: u64,
}

fn default_interval() -> u64 {
    5
}

#[derive(Debug, Deserialize)]
struct MsTokenResp {
    access_token: String,
    refresh_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct MsErrorResp {
    error: String,
    error_description: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct XblResp {
    token: String,
    display_claims: XblDisplayClaims,
}

#[derive(Debug, Deserialize)]
struct XblDisplayClaims {
    xui: Vec<XblXui>,
}

#[derive(Debug, Deserialize)]
struct XblXui {
    uhs: String,
}

#[derive(Debug, Deserialize)]
struct McLoginResp {
    access_token: String,
}

#[derive(Debug, Deserialize)]
struct McSkinResp {
    url: String,
    #[serde(default)]
    variant: String,
    #[serde(default)]
    state: String,
}

#[derive(Debug, Deserialize)]
struct McProfileResp {
    id: String,
    name: String,
    #[serde(default)]
    skins: Vec<McSkinResp>,
}

/// Starts Microsoft OAuth 2.0 Device Code Flow for Minecraft (Mojang) login.
pub async fn ms_start_device_login(client: &reqwest::Client) -> Result<MsDeviceCodeDto, String> {
    let resp = client
        .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode")
        .form(&[
            ("client_id", MS_CLIENT_ID),
            ("scope", "XboxLive.signin offline_access"),
        ])
        .send()
        .await
        .map_err(|e| format!("Не удалось подключиться к Microsoft OAuth: {e}"))?;

    if !resp.status().is_success() {
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Ошибка Microsoft OAuth: {txt}"));
    }

    let parsed: MsDeviceCodeResp = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ Microsoft devicecode: {e}"))?;

    Ok(MsDeviceCodeDto {
        device_code: parsed.device_code,
        user_code: parsed.user_code,
        verification_uri: parsed.verification_uri,
        expires_in: parsed.expires_in,
        interval: parsed.interval,
    })
}

/// Polls Microsoft OAuth token endpoint; on success, exchanges through Xbox Live -> XSTS -> Minecraft Services.
pub async fn ms_poll_device_login(
    client: &reqwest::Client,
    device_code: &str,
    skins_dir: &std::path::Path,
) -> Result<MsPollDto, String> {
    let resp = client
        .post("https://login.microsoftonline.com/consumers/oauth2/v2.0/token")
        .form(&[
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ("client_id", MS_CLIENT_ID),
            ("device_code", device_code),
        ])
        .send()
        .await
        .map_err(|e| format!("Ошибка опроса токена Microsoft: {e}"))?;

    if !resp.status().is_success() {
        let body = resp.text().await.unwrap_or_default();
        if let Ok(err) = serde_json::from_str::<MsErrorResp>(&body) {
            if err.error == "authorization_pending" || err.error == "slow_down" {
                return Ok(MsPollDto {
                    status: "pending".to_string(),
                    account: None,
                    message: None,
                });
            }
            if err.error == "expired_token" {
                return Ok(MsPollDto {
                    status: "expired".to_string(),
                    account: None,
                    message: Some("Срок действия кода истёк, запросите новый".to_string()),
                });
            }
            return Err(err.error_description.unwrap_or(err.error));
        }
        return Err(format!("Ошибка Microsoft token: {body}"));
    }

    let ms_tok: MsTokenResp = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный JSON токена Microsoft: {e}"))?;

    // 1. Xbox Live authenticate
    let xbl_resp = client
        .post("https://user.auth.xboxlive.com/user/authenticate")
        .json(&serde_json::json!({
            "Properties": {
                "AuthMethod": "RPS",
                "SiteName": "user.auth.xboxlive.com",
                "RpsTicket": format!("d={}", ms_tok.access_token)
            },
            "RelyingParty": "http://auth.xboxlive.com",
            "TokenType": "JWT"
        }))
        .send()
        .await
        .map_err(|e| format!("Ошибка Xbox Live: {e}"))?;

    if !xbl_resp.status().is_success() {
        let txt = xbl_resp.text().await.unwrap_or_default();
        return Err(format!("Xbox Live отклонил вход: {txt}"));
    }
    let xbl: XblResp = xbl_resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ XBL: {e}"))?;
    let user_hash = xbl
        .display_claims
        .xui
        .first()
        .map(|x| x.uhs.clone())
        .ok_or_else(|| "XBL не вернул user hash".to_string())?;

    // 2. XSTS authorize
    let xsts_resp = client
        .post("https://xsts.auth.xboxlive.com/xsts/authorize")
        .json(&serde_json::json!({
            "Properties": {
                "SandboxId": "RETAIL",
                "UserTokens": [xbl.token]
            },
            "RelyingParty": "rp://api.minecraftservices.com/",
            "TokenType": "JWT"
        }))
        .send()
        .await
        .map_err(|e| format!("Ошибка XSTS: {e}"))?;

    if !xsts_resp.status().is_success() {
        let txt = xsts_resp.text().await.unwrap_or_default();
        return Err(format!("XSTS отклонил вход (возможно, нет аккаунта Xbox): {txt}"));
    }
    let xsts: XblResp = xsts_resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ XSTS: {e}"))?;

    // 3. Minecraft login_with_xbox
    let mc_resp = client
        .post("https://api.minecraftservices.com/authentication/login_with_xbox")
        .json(&serde_json::json!({
            "identityToken": format!("XBL3.0 x={};{}", user_hash, xsts.token)
        }))
        .send()
        .await
        .map_err(|e| format!("Ошибка входа в Minecraft Services: {e}"))?;

    if !mc_resp.status().is_success() {
        let txt = mc_resp.text().await.unwrap_or_default();
        return Err(format!("Minecraft Services отклонил вход: {txt}"));
    }
    let mc_login: McLoginResp = mc_resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ MC login: {e}"))?;

    // 4. Minecraft profile
    let prof_resp = client
        .get("https://api.minecraftservices.com/minecraft/profile")
        .bearer_auth(&mc_login.access_token)
        .send()
        .await
        .map_err(|e| format!("Не удалось получить профиль Minecraft: {e}"))?;

    if !prof_resp.status().is_success() {
        let txt = prof_resp.text().await.unwrap_or_default();
        return Err(format!(
            "На этом аккаунте Microsoft не куплен Minecraft Java Edition: {txt}"
        ));
    }
    let prof: McProfileResp = prof_resp
        .json()
        .await
        .map_err(|e| format!("Некорректный профиль Minecraft: {e}"))?;

    let acc_id = Uuid::new_v4().to_string();
    let mut skin_path: Option<String> = None;
    let mut skin_variant: Option<String> = None;

    if let Some(active_skin) = prof
        .skins
        .iter()
        .find(|s| s.state.eq_ignore_ascii_case("ACTIVE"))
        .or_else(|| prof.skins.first())
    {
        if let Ok(resp) = client.get(&active_skin.url).send().await {
            if resp.status().is_success() {
                if let Ok(bytes) = resp.bytes().await {
                    if std::fs::create_dir_all(skins_dir).is_ok() {
                        let dest = skins_dir.join(format!("{acc_id}.png"));
                        if std::fs::write(&dest, &bytes).is_ok() {
                            skin_path = Some(dest.to_string_lossy().to_string());
                            skin_variant = Some(
                                if active_skin.variant.eq_ignore_ascii_case("SLIM") {
                                    "slim".to_string()
                                } else {
                                    "classic".to_string()
                                },
                            );
                        }
                    }
                }
            }
        }
    }

    let account = Account {
        id: acc_id,
        kind: AccountKind::Microsoft,
        username: prof.name,
        uuid: prof.id.replace('-', "").to_lowercase(),
        ely_login: None,
        access_token: Some(mc_login.access_token),
        client_token: ms_tok.refresh_token,
        avatar_path: None,
        avatar_url: None,
        skin_path,
        skin_variant,
        remote_user_id: None,
        created_at: Utc::now().to_rfc3339(),
    };

    Ok(MsPollDto {
        status: "authorized".to_string(),
        account: Some(account),
        message: None,
    })
}

/// Saves a local skin PNG to `<data_dir>/skins/<account_id>.png`, and if the account
/// is an official `AccountKind::Microsoft` account, also uploads it to Mojang/Minecraft Services.
pub async fn upload_or_save_minecraft_skin(
    client: &reqwest::Client,
    account: &mut Account,
    png_bytes: Vec<u8>,
    variant: &str,
    skins_dir: &std::path::Path,
) -> Result<(), String> {
    let norm_variant = if variant.eq_ignore_ascii_case("slim") {
        "slim"
    } else {
        "classic"
    };

    std::fs::create_dir_all(skins_dir).map_err(|e| e.to_string())?;
    let dest = skins_dir.join(format!("{}.png", account.id));
    std::fs::write(&dest, &png_bytes).map_err(|e| e.to_string())?;

    if account.kind == AccountKind::Microsoft {
        let token = account
            .access_token
            .as_deref()
            .ok_or_else(|| "Нет токена доступа Mojang/Microsoft".to_string())?;

        let part = reqwest::multipart::Part::bytes(png_bytes)
            .file_name("skin.png")
            .mime_str("image/png")
            .map_err(|e| e.to_string())?;
        let form = reqwest::multipart::Form::new()
            .text("variant", norm_variant.to_string())
            .part("file", part);

        let resp = client
            .post("https://api.minecraftservices.com/minecraft/profile/skins")
            .bearer_auth(token)
            .multipart(form)
            .send()
            .await
            .map_err(|e| format!("Не удалось загрузить скин на сервер Mojang: {e}"))?;

        if !resp.status().is_success() {
            let txt = resp.text().await.unwrap_or_default();
            return Err(format!("Mojang отклонил скин: {txt}"));
        }
    }

    account.skin_path = Some(dest.to_string_lossy().to_string());
    account.skin_variant = Some(norm_variant.to_string());
    Ok(())
}

/// Fetches the current skin PNG from Ely.by or Mojang/Microsoft for an existing account
/// and saves it to `<skins_dir>/<account_id>.png`.
pub async fn fetch_account_skin_from_network(
    client: &reqwest::Client,
    account: &mut Account,
    skins_dir: &std::path::Path,
) -> Result<bool, String> {
    let skin_url: Option<String> = match account.kind {
        AccountKind::ElyBy => Some(format!(
            "https://skinsystem.ely.by/skins/{}.png",
            account.username
        )),
        AccountKind::Microsoft => {
            if let Some(token) = account.access_token.as_deref() {
                if let Ok(resp) = client
                    .get("https://api.minecraftservices.com/minecraft/profile")
                    .bearer_auth(token)
                    .send()
                    .await
                {
                    if resp.status().is_success() {
                        if let Ok(prof) = resp.json::<McProfileResp>().await {
                            if let Some(s) = prof
                                .skins
                                .iter()
                                .find(|s| s.state.eq_ignore_ascii_case("ACTIVE"))
                                .or_else(|| prof.skins.first())
                            {
                                account.skin_variant = Some(
                                    if s.variant.eq_ignore_ascii_case("SLIM") {
                                        "slim".to_string()
                                    } else {
                                        "classic".to_string()
                                    },
                                );
                                Some(s.url.clone())
                            } else {
                                None
                            }
                        } else {
                            None
                        }
                    } else {
                        None
                    }
                } else {
                    None
                }
            } else {
                None
            }
        }
        _ => None,
    };

    let Some(url) = skin_url else {
        return Ok(false);
    };

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Не удалось скачать скин: {e}"))?;
    if !resp.status().is_success() {
        return Ok(false);
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Ошибка чтения скина: {e}"))?;
    if bytes.is_empty() {
        return Ok(false);
    }

    std::fs::create_dir_all(skins_dir).map_err(|e| e.to_string())?;
    let dest = skins_dir.join(format!("{}.png", account.id));
    std::fs::write(&dest, &bytes).map_err(|e| e.to_string())?;
    account.skin_path = Some(dest.to_string_lossy().to_string());
    if account.skin_variant.is_none() {
        account.skin_variant = Some("classic".to_string());
    }
    Ok(true)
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
