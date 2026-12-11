use crate::auth::offline_uuid;
use crate::models::{Account, AccountKind};
use chrono::Utc;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use uuid::Uuid;

pub const SUPABASE_URL: &str = "https://neogmasepssthnnfjajo.supabase.co";
pub const SUPABASE_PUBLISHABLE_KEY: &str = "sb_publishable_-aTZBpC9vQMT4FxeVXWQrA_S97T3XfZ";
const MAX_AVATAR_BYTES: usize = 2 * 1024 * 1024;

#[derive(Serialize)]
struct RegisterRequest<'a> {
    action: &'a str,
    username: &'a str,
    password: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    email: Option<&'a str>,
    mc_uuid: &'a str,
}

#[derive(Serialize)]
struct LoginRequest<'a> {
    action: &'a str,
    login: &'a str,
    password: &'a str,
}

#[derive(Serialize)]
struct RefreshRequest<'a> {
    action: &'a str,
    refresh_token: &'a str,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LinkedAccountDto {
    pub id: String,
    pub provider: String,
    pub provider_account_id: String,
    pub provider_username: String,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthResolveDto {
    pub needs_nickname: bool,
    pub suggested_username: Option<String>,
    pub user_id: Option<String>,
    pub username: Option<String>,
    pub mc_uuid: Option<String>,
    pub avatar_url: Option<String>,
    pub access_token: Option<String>,
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub linked_accounts: Vec<LinkedAccountDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RealtimeSessionDto {
    pub supabase_url: String,
    pub publishable_key: String,
    pub access_token: String,
    pub user_id: String,
    pub username: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LobbyStatusPayload {
    pub status: String,
    pub room_name: Option<String>,
    pub room_code: Option<String>,
    pub mc_version: Option<String>,
    pub engine: Option<String>,
    pub loader: Option<String>,
    pub players_count: Option<u32>,
    pub max_players: Option<u32>,
}

#[derive(Deserialize)]
struct AuthFunctionResponse {
    ok: bool,
    #[serde(default)]
    needs_nickname: bool,
    suggested_username: Option<String>,
    user_id: Option<String>,
    username: Option<String>,
    mc_uuid: Option<String>,
    avatar_url: Option<String>,
    access_token: Option<String>,
    refresh_token: Option<String>,
    #[serde(default)]
    linked_accounts: Vec<LinkedAccountDto>,
    error: Option<String>,
}

pub fn provider_key_for_account(acc: &Account) -> (&'static str, String) {
    match acc.kind {
        AccountKind::SkylineCloud => (
            "skyline",
            acc.remote_user_id
                .clone()
                .unwrap_or_else(|| acc.uuid.clone()),
        ),
        AccountKind::ElyBy => ("elyby", acc.uuid.clone()),
        AccountKind::Microsoft => ("microsoft", acc.uuid.clone()),
        AccountKind::Offline => ("offline", acc.uuid.clone()),
    }
}

pub fn account_cloud_tag(acc: &Account) -> String {
    acc.cloud_username
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&acc.username)
        .to_string()
}

pub fn account_cloud_jwt(acc: &Account) -> Option<&str> {
    if acc.kind == AccountKind::SkylineCloud {
        acc.cloud_access_token
            .as_deref()
            .or(acc.access_token.as_deref())
            .filter(|s| !s.trim().is_empty())
    } else {
        acc.cloud_access_token
            .as_deref()
            .filter(|s| !s.trim().is_empty())
    }
}

pub fn account_cloud_refresh(acc: &Account) -> Option<&str> {
    if acc.kind == AccountKind::SkylineCloud {
        acc.cloud_refresh_token
            .as_deref()
            .or(acc.client_token.as_deref())
            .filter(|s| !s.trim().is_empty())
    } else {
        acc.cloud_refresh_token
            .as_deref()
            .filter(|s| !s.trim().is_empty())
    }
}

pub fn account_has_cloud_session(acc: &Account) -> bool {
    acc.remote_user_id
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty())
        && account_cloud_jwt(acc).is_some()
}

pub fn avatars_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("avatars")
}

pub fn avatar_mime_and_ext(ext: &str) -> Option<(&'static str, &'static str)> {
    match ext.to_lowercase().as_str() {
        "png" => Some(("image/png", "png")),
        "jpg" | "jpeg" => Some(("image/jpeg", "jpg")),
        "webp" => Some(("image/webp", "webp")),
        _ => None,
    }
}

pub fn encode_image_data_url(path: &Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if meta.len() > 8 * 1024 * 1024 {
        return None;
    }
    let bytes = std::fs::read(path).ok()?;
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("png");
    let (mime, _) = avatar_mime_and_ext(ext).unwrap_or(("image/png", "png"));
    use base64::Engine;
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Some(format!("data:{mime};base64,{b64}"))
}

pub fn collect_avatar_data_urls(accounts: &[Account]) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for acc in accounts {
        if let Some(ref p) = acc.avatar_path {
            if let Some(data_url) = encode_image_data_url(Path::new(p)) {
                map.insert(acc.id.clone(), data_url);
            }
        }
    }
    map
}

pub fn validate_cloud_username(username: &str) -> Result<String, String> {
    let trimmed = username.trim();
    if trimmed.len() < 3 || trimmed.len() > 16 {
        return Err("Логин должен содержать от 3 до 16 символов.".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err("Логин может содержать только латинские буквы, цифры и '_'.".to_string());
    }
    Ok(trimmed.to_string())
}

fn validate_password(password: &str) -> Result<(), String> {
    if password.len() < 6 {
        return Err("Пароль должен содержать минимум 6 символов.".to_string());
    }
    Ok(())
}

fn account_from_auth_response(
    resp: AuthFunctionResponse,
    email_hint: Option<String>,
) -> Result<Account, String> {
    let user_id = resp
        .user_id
        .ok_or_else(|| "Сервер не вернул user_id.".to_string())?;
    let username = resp
        .username
        .ok_or_else(|| "Сервер не вернул username.".to_string())?;
    let mc_uuid = resp
        .mc_uuid
        .unwrap_or_else(|| offline_uuid(&username));
    let access_token = resp
        .access_token
        .ok_or_else(|| "Сервер не вернул access_token.".to_string())?;
    let refresh_token = resp
        .refresh_token
        .ok_or_else(|| "Сервер не вернул refresh_token.".to_string())?;

    Ok(Account {
        id: Uuid::new_v4().to_string(),
        kind: AccountKind::SkylineCloud,
        username: username.clone(),
        uuid: mc_uuid,
        ely_login: email_hint,
        access_token: Some(access_token.clone()),
        client_token: Some(refresh_token.clone()),
        avatar_path: None,
        avatar_url: resp.avatar_url.filter(|s| !s.trim().is_empty()),
        skin_path: None,
        skin_variant: None,
        remote_user_id: Some(user_id),
        cloud_username: Some(username.clone()),
        cloud_access_token: Some(access_token.clone()),
        cloud_refresh_token: Some(refresh_token.clone()),
        created_at: Utc::now().to_rfc3339(),
    })
}

async fn call_launcher_auth_bearer<T: Serialize>(
    client: &Client,
    jwt: &str,
    payload: &T,
) -> Result<Result<AuthFunctionResponse, u16>, String> {
    let endpoint = format!("{SUPABASE_URL}/functions/v1/launcher-auth");
    let res = client
        .post(endpoint)
        .header("apikey", SUPABASE_PUBLISHABLE_KEY)
        .header("Authorization", format!("Bearer {jwt}"))
        .json(payload)
        .send()
        .await
        .map_err(|e| format!("Не удалось подключиться к облачному серверу: {e}"))?;

    let status = res.status().as_u16();
    if status == 401 {
        return Ok(Err(status));
    }
    let text = res
        .text()
        .await
        .map_err(|e| format!("Ошибка чтения ответа сервера: {e}"))?;
    let parsed: AuthFunctionResponse = serde_json::from_str(&text)
        .map_err(|e| format!("Некорректный ответ сервера ({status}): {e}"))?;

    if !parsed.ok || !(200..300).contains(&status) {
        return Err(parsed
            .error
            .unwrap_or_else(|| format!("Ошибка профиля БД (HTTP {status}).")));
    }

    Ok(Ok(parsed))
}

async fn call_launcher_auth<T: Serialize>(
    client: &Client,
    payload: &T,
) -> Result<AuthFunctionResponse, String> {
    let endpoint = format!("{SUPABASE_URL}/functions/v1/launcher-auth");
    let res = client
        .post(endpoint)
        .header("apikey", SUPABASE_PUBLISHABLE_KEY)
        .header(
            "Authorization",
            format!("Bearer {SUPABASE_PUBLISHABLE_KEY}"),
        )
        .json(payload)
        .send()
        .await
        .map_err(|e| format!("Не удалось подключиться к облачному серверу: {e}"))?;

    let status = res.status();
    let text = res
        .text()
        .await
        .map_err(|e| format!("Ошибка чтения ответа сервера: {e}"))?;
    let parsed: AuthFunctionResponse = serde_json::from_str(&text)
        .map_err(|e| format!("Некорректный ответ сервера ({status}): {e}"))?;

    if !parsed.ok || !status.is_success() {
        return Err(parsed
            .error
            .unwrap_or_else(|| format!("Ошибка авторизации (HTTP {status}).")));
    }

    Ok(parsed)
}

pub async fn cloud_register(
    client: &Client,
    username: &str,
    password: &str,
    email: Option<&str>,
) -> Result<Account, String> {
    let clean_name = validate_cloud_username(username)?;
    validate_password(password)?;

    let clean_email = email
        .map(str::trim)
        .filter(|s| !s.is_empty());
    if let Some(em) = clean_email {
        if !em.contains('@') || !em.contains('.') {
            return Err("Введите корректный e-mail или оставьте поле пустым.".to_string());
        }
    }

    let mc_uuid = offline_uuid(&clean_name);
    let parsed = call_launcher_auth(
        client,
        &RegisterRequest {
            action: "register",
            username: &clean_name,
            password,
            email: clean_email,
            mc_uuid: &mc_uuid,
        },
    )
    .await?;

    account_from_auth_response(parsed, clean_email.map(str::to_string))
}

pub async fn cloud_login(
    client: &Client,
    data_dir: &Path,
    login: &str,
    password: &str,
) -> Result<Account, String> {
    let clean_login = login.trim();
    if clean_login.is_empty() || password.is_empty() {
        return Err("Введите логин и пароль.".to_string());
    }

    let parsed = call_launcher_auth(
        client,
        &LoginRequest {
            action: "login",
            login: clean_login,
            password,
        },
    )
    .await?;

    let email_hint = if clean_login.contains('@') {
        Some(clean_login.to_string())
    } else {
        None
    };
    let mut acc = account_from_auth_response(parsed, email_hint)?;
    let _ = sync_remote_avatar_cache(client, data_dir, &mut acc, false).await;
    Ok(acc)
}

pub async fn cloud_refresh_session(
    client: &Client,
    data_dir: &Path,
    account: &Account,
) -> Result<Account, String> {
    let Some(refresh_token) = account_cloud_refresh(account) else {
        if account.kind == AccountKind::SkylineCloud {
            return Err("Токен обновления отсутствует — войдите в аккаунт снова.".to_string());
        }
        return Ok(account.clone());
    };

    let parsed = call_launcher_auth(
        client,
        &RefreshRequest {
            action: "refresh",
            refresh_token,
        },
    )
    .await?;

    let mut updated = account.clone();
    if let Some(uid) = parsed.user_id {
        updated.remote_user_id = Some(uid);
    }
    if let Some(name) = parsed.username {
        updated.cloud_username = Some(name.clone());
        if updated.kind == AccountKind::SkylineCloud {
            updated.username = name;
        }
    }
    if updated.kind == AccountKind::SkylineCloud {
        if let Some(uuid) = parsed.mc_uuid {
            updated.uuid = uuid;
        }
        if let Some(ref at) = parsed.access_token {
            updated.access_token = Some(at.clone());
        }
        if let Some(ref rt) = parsed.refresh_token {
            updated.client_token = Some(rt.clone());
        }
    }
    if let Some(at) = parsed.access_token {
        updated.cloud_access_token = Some(at);
    }
    if let Some(rt) = parsed.refresh_token {
        updated.cloud_refresh_token = Some(rt);
    }

    let prev_url = updated.avatar_url.clone();
    updated.avatar_url = parsed.avatar_url.filter(|s| !s.trim().is_empty());
    let force_redownload = updated.avatar_url != prev_url;
    let _ = sync_remote_avatar_cache(client, data_dir, &mut updated, force_redownload).await;

    Ok(updated)
}

pub async fn cloud_oauth_resolve(
    client: &Client,
    account: &Account,
) -> Result<OAuthResolveDto, String> {
    let (provider, provider_account_id) = provider_key_for_account(account);
    let parsed = call_launcher_auth(
        client,
        &serde_json::json!({
            "action": "oauth_resolve",
            "provider": provider,
            "provider_account_id": provider_account_id,
            "provider_username": account.username,
        }),
    )
    .await?;

    Ok(OAuthResolveDto {
        needs_nickname: parsed.needs_nickname,
        suggested_username: parsed.suggested_username,
        user_id: parsed.user_id,
        username: parsed.username,
        mc_uuid: parsed.mc_uuid,
        avatar_url: parsed.avatar_url,
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token,
        linked_accounts: parsed.linked_accounts,
    })
}

pub async fn cloud_oauth_complete(
    client: &Client,
    account: &Account,
    username: &str,
) -> Result<OAuthResolveDto, String> {
    let clean_name = validate_cloud_username(username)?;
    let (provider, provider_account_id) = provider_key_for_account(account);
    let parsed = call_launcher_auth(
        client,
        &serde_json::json!({
            "action": "oauth_complete",
            "provider": provider,
            "provider_account_id": provider_account_id,
            "provider_username": account.username,
            "username": clean_name,
            "mc_uuid": account.uuid,
            "avatar_url": account.avatar_url,
        }),
    )
    .await?;

    Ok(OAuthResolveDto {
        needs_nickname: false,
        suggested_username: None,
        user_id: parsed.user_id,
        username: parsed.username,
        mc_uuid: parsed.mc_uuid,
        avatar_url: parsed.avatar_url,
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token,
        linked_accounts: parsed.linked_accounts,
    })
}

async fn call_launcher_auth_authed(
    client: &Client,
    data_dir: &Path,
    account: &mut Account,
    payload: serde_json::Value,
) -> Result<(AuthFunctionResponse, bool), String> {
    let jwt = account_cloud_jwt(account)
        .ok_or_else(|| "Требуется вход в единый профиль БД.".to_string())?
        .to_string();

    match call_launcher_auth_bearer(client, &jwt, &payload).await? {
        Ok(parsed) => Ok((parsed, false)),
        Err(_) => {
            let refreshed = cloud_refresh_session(client, data_dir, account).await?;
            *account = refreshed;
            let new_jwt = account_cloud_jwt(account)
                .ok_or_else(|| "Сессия БД истекла.".to_string())?
                .to_string();
            match call_launcher_auth_bearer(client, &new_jwt, &payload).await? {
                Ok(parsed) => Ok((parsed, true)),
                Err(code) => Err(format!("Сессия БД истекла (HTTP {code}). Войдите снова.")),
            }
        }
    }
}

pub async fn cloud_list_linked(
    client: &Client,
    data_dir: &Path,
    account: &mut Account,
) -> Result<(Vec<LinkedAccountDto>, bool), String> {
    let (parsed, refreshed) = call_launcher_auth_authed(
        client,
        data_dir,
        account,
        serde_json::json!({ "action": "list_linked" }),
    )
    .await?;
    Ok((parsed.linked_accounts, refreshed))
}

pub async fn cloud_link_provider(
    client: &Client,
    data_dir: &Path,
    primary_account: &mut Account,
    target_account: &Account,
) -> Result<(Vec<LinkedAccountDto>, bool), String> {
    let (provider, provider_account_id) = provider_key_for_account(target_account);
    let (parsed, refreshed) = call_launcher_auth_authed(
        client,
        data_dir,
        primary_account,
        serde_json::json!({
            "action": "link_provider",
            "provider": provider,
            "provider_account_id": provider_account_id,
            "provider_username": target_account.username,
        }),
    )
    .await?;
    Ok((parsed.linked_accounts, refreshed))
}

pub async fn cloud_unlink_provider(
    client: &Client,
    data_dir: &Path,
    primary_account: &mut Account,
    provider: &str,
    provider_account_id: &str,
) -> Result<(Vec<LinkedAccountDto>, bool), String> {
    let (parsed, refreshed) = call_launcher_auth_authed(
        client,
        data_dir,
        primary_account,
        serde_json::json!({
            "action": "unlink_provider",
            "provider": provider,
            "provider_account_id": provider_account_id,
        }),
    )
    .await?;
    Ok((parsed.linked_accounts, refreshed))
}

pub async fn sync_remote_avatar_cache(
    client: &Client,
    data_dir: &Path,
    account: &mut Account,
    force: bool,
) -> Result<(), String> {
    let Some(ref url) = account.avatar_url else {
        return Ok(());
    };
    if !force {
        if let Some(ref existing) = account.avatar_path {
            if Path::new(existing).is_file() {
                return Ok(());
            }
        }
    }

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Не удалось загрузить аватарку: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Ошибка загрузки аватарки: HTTP {}", resp.status()));
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_lowercase();
    let ext = if content_type.contains("jpeg") || url.contains(".jpg") || url.contains(".jpeg") {
        "jpg"
    } else if content_type.contains("webp") || url.contains(".webp") {
        "webp"
    } else {
        "png"
    };

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Ошибка чтения аватарки: {e}"))?;
    if bytes.is_empty() || bytes.len() > MAX_AVATAR_BYTES {
        return Ok(());
    }

    let dir = avatars_dir(data_dir);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Не удалось создать папку avatars: {e}"))?;
    remove_cached_avatar_files(&dir, &account.id);
    let dst = dir.join(format!("{}.{}", account.id, ext));
    std::fs::write(&dst, &bytes).map_err(|e| format!("Не удалось сохранить аватарку: {e}"))?;
    account.avatar_path = Some(dst.display().to_string());
    Ok(())
}

fn remove_cached_avatar_files(dir: &Path, account_id: &str) {
    for ext in ["png", "jpg", "jpeg", "webp"] {
        let candidate = dir.join(format!("{account_id}.{ext}"));
        let _ = std::fs::remove_file(candidate);
    }
}

/// Best-effort upload of a Minecraft skin PNG to Supabase Storage under `avatars/<user_id>/mc-skin-<username>.png`.
pub async fn upload_skin_to_supabase_best_effort(
    client: &Client,
    data_dir: &Path,
    mc_username: &str,
    png_bytes: &[u8],
) {
    let session_path = data_dir.join("cloud_session.json");
    let Ok(raw) = std::fs::read_to_string(&session_path) else {
        return;
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return;
    };
    let Some(user_id) = val.get("user").and_then(|u| u.get("id")).and_then(|v| v.as_str()) else {
        return;
    };
    let Some(access_token) = val.get("access_token").and_then(|v| v.as_str()) else {
        return;
    };
    let safe_name: String = mc_username
        .trim()
        .to_ascii_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    if safe_name.is_empty() {
        return;
    }
    let storage_url = format!(
        "{SUPABASE_URL}/storage/v1/object/avatars/{user_id}/mc-skin-{safe_name}.png"
    );
    let _ = client
        .post(&storage_url)
        .header("apikey", SUPABASE_PUBLISHABLE_KEY)
        .header("Authorization", format!("Bearer {access_token}"))
        .header("x-upsert", "true")
        .header("Content-Type", "image/png")
        .body(png_bytes.to_vec())
        .timeout(std::time::Duration::from_secs(6))
        .send()
        .await;
}

async fn upload_avatar_to_supabase(
    client: &Client,
    user_id: &str,
    jwt: &str,
    bytes: &[u8],
    mime: &str,
    ext: &str,
) -> Result<Result<String, u16>, String> {
    let object_path = format!("{user_id}/avatar.{ext}");
    let storage_url = format!("{SUPABASE_URL}/storage/v1/object/avatars/{object_path}");

    let up_res = client
        .post(&storage_url)
        .header("apikey", SUPABASE_PUBLISHABLE_KEY)
        .header("Authorization", format!("Bearer {jwt}"))
        .header("x-upsert", "true")
        .header("Content-Type", mime)
        .body(bytes.to_vec())
        .send()
        .await
        .map_err(|e| format!("Ошибка сети при загрузке аватарки в облако: {e}"))?;

    let status = up_res.status();
    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Ok(Err(status.as_u16()));
    }
    if !status.is_success() {
        let body = up_res.text().await.unwrap_or_default();
        return Err(format!("Supabase Storage вернул HTTP {status}: {body}"));
    }

    let public_url = format!(
        "{SUPABASE_URL}/storage/v1/object/public/avatars/{object_path}?v={}",
        Utc::now().timestamp()
    );
    patch_profile_avatar_url(client, user_id, jwt, Some(&public_url)).await?;
    Ok(Ok(public_url))
}

async fn patch_profile_avatar_url(
    client: &Client,
    user_id: &str,
    jwt: &str,
    avatar_url: Option<&str>,
) -> Result<Option<u16>, String> {
    let rest_url = format!("{SUPABASE_URL}/rest/v1/launcher_profiles?id=eq.{user_id}");
    let res = client
        .patch(rest_url)
        .header("apikey", SUPABASE_PUBLISHABLE_KEY)
        .header("Authorization", format!("Bearer {jwt}"))
        .header("Prefer", "return=minimal")
        .json(&serde_json::json!({
            "avatar_url": avatar_url,
            "updated_at": Utc::now().to_rfc3339(),
        }))
        .send()
        .await
        .map_err(|e| format!("Ошибка обновления профиля в БД: {e}"))?;

    let status = res.status();
    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Ok(Some(status.as_u16()));
    }
    if !status.is_success() {
        let body = res.text().await.unwrap_or_default();
        return Err(format!("Supabase БД вернула HTTP {status}: {body}"));
    }
    Ok(None)
}

pub async fn set_account_avatar(
    client: &Client,
    data_dir: &Path,
    account: &mut Account,
    source_path: &Path,
) -> Result<(), String> {
    let ext_raw = source_path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let (mime, norm_ext) = avatar_mime_and_ext(ext_raw).ok_or_else(|| {
        "Поддерживаются только изображения PNG, JPG или WEBP.".to_string()
    })?;

    let bytes = std::fs::read(source_path)
        .map_err(|e| format!("Не удалось прочитать файл аватарки: {e}"))?;
    if bytes.is_empty() {
        return Err("Выбранный файл пустой.".to_string());
    }
    if bytes.len() > MAX_AVATAR_BYTES {
        return Err("Размер аватарки не должен превышать 2 МБ.".to_string());
    }

    if account.kind == AccountKind::SkylineCloud {
        let user_id = account
            .remote_user_id
            .clone()
            .ok_or_else(|| "У облачного аккаунта отсутствует remote_user_id.".to_string())?;
        let jwt = account
            .access_token
            .clone()
            .unwrap_or_default();

        let public_url = match upload_avatar_to_supabase(client, &user_id, &jwt, &bytes, mime, norm_ext).await? {
            Ok(url) => url,
            Err(_) => {
                let refreshed = cloud_refresh_session(client, data_dir, account).await?;
                *account = refreshed;
                let new_jwt = account.access_token.clone().unwrap_or_default();
                match upload_avatar_to_supabase(client, &user_id, &new_jwt, &bytes, mime, norm_ext).await? {
                    Ok(url) => url,
                    Err(code) => {
                        return Err(format!(
                            "Не удалось загрузить аватарку в облако (HTTP {code}). Войдите в аккаунт повторно."
                        ));
                    }
                }
            }
        };
        account.avatar_url = Some(public_url);
    }

    let dir = avatars_dir(data_dir);
    std::fs::create_dir_all(&dir).map_err(|e| format!("Не удалось создать папку avatars: {e}"))?;
    remove_cached_avatar_files(&dir, &account.id);
    let dst = dir.join(format!("{}.{}", account.id, norm_ext));
    std::fs::write(&dst, &bytes).map_err(|e| format!("Не удалось сохранить аватарку: {e}"))?;
    account.avatar_path = Some(dst.display().to_string());
    Ok(())
}

pub async fn clear_account_avatar(
    client: &Client,
    data_dir: &Path,
    account: &mut Account,
) -> Result<(), String> {
    if account.kind == AccountKind::SkylineCloud {
        if let Some(user_id) = account.remote_user_id.clone() {
            let jwt = account.access_token.clone().unwrap_or_default();
            if let Some(_) = patch_profile_avatar_url(client, &user_id, &jwt, None).await? {
                let refreshed = cloud_refresh_session(client, data_dir, account).await?;
                *account = refreshed;
                let new_jwt = account.access_token.clone().unwrap_or_default();
                if let Some(code) = patch_profile_avatar_url(client, &user_id, &new_jwt, None).await? {
                    return Err(format!("Не удалось сбросить аватарку в облаке (HTTP {code})."));
                }
            }
        }
        account.avatar_url = None;
    }

    let dir = avatars_dir(data_dir);
    remove_cached_avatar_files(&dir, &account.id);
    if let Some(ref p) = account.avatar_path {
        let _ = std::fs::remove_file(p);
    }
    account.avatar_path = None;
    Ok(())
}

// ==========================================
// Friends & Friend Requests (Supabase Cloud)
// ==========================================

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloudFriendItem {
    pub friendship_id: String,
    pub user_id: String,
    pub username: String,
    pub mc_uuid: String,
    pub avatar_url: Option<String>,
    #[serde(default)]
    pub note: String,
    pub room_code: Option<String>,
    #[serde(default = "default_offline_status")]
    pub status: String,
    #[serde(default)]
    pub room_name: Option<String>,
    #[serde(default)]
    pub mc_version: Option<String>,
    #[serde(default)]
    pub engine: Option<String>,
    #[serde(default)]
    pub loader: Option<String>,
    #[serde(default)]
    pub players_count: u32,
    #[serde(default)]
    pub max_players: u32,
    pub created_at: String,
    pub updated_at: String,
}

fn default_offline_status() -> String {
    "offline".to_string()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CloudFriendsDto {
    #[serde(default)]
    pub friends: Vec<CloudFriendItem>,
    #[serde(default)]
    pub incoming: Vec<CloudFriendItem>,
    #[serde(default)]
    pub outgoing: Vec<CloudFriendItem>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloudLookupProfile {
    pub id: String,
    pub username: String,
    pub mc_uuid: String,
    pub avatar_url: Option<String>,
}

#[derive(Deserialize)]
struct FriendsApiResponse {
    ok: bool,
    error: Option<String>,
    message: Option<String>,
    #[serde(default)]
    friends: Vec<CloudFriendItem>,
    #[serde(default)]
    incoming: Vec<CloudFriendItem>,
    #[serde(default)]
    outgoing: Vec<CloudFriendItem>,
}

#[derive(Deserialize)]
struct LookupApiResponse {
    ok: bool,
    error: Option<String>,
    #[serde(default)]
    exists: bool,
    profile: Option<CloudLookupProfile>,
    #[serde(default)]
    profiles: Vec<CloudLookupProfile>,
}

async fn post_friends_raw(
    client: &Client,
    jwt: &str,
    payload: &serde_json::Value,
) -> Result<Result<(u16, String), u16>, String> {
    let url = format!("{SUPABASE_URL}/functions/v1/friends-api");
    let res = client
        .post(url)
        .header("apikey", SUPABASE_PUBLISHABLE_KEY)
        .header("Authorization", format!("Bearer {jwt}"))
        .json(payload)
        .send()
        .await
        .map_err(|e| format!("Не удалось подключиться к серверу друзей: {e}"))?;

    let status = res.status().as_u16();
    if status == 401 {
        return Ok(Err(status));
    }
    let text = res
        .text()
        .await
        .map_err(|e| format!("Ошибка чтения ответа сервера: {e}"))?;
    Ok(Ok((status, text)))
}

async fn call_friends_endpoint(
    client: &Client,
    data_dir: &Path,
    account: &mut Account,
    payload: serde_json::Value,
) -> Result<(u16, String, bool), String> {
    if !account_has_cloud_session(account) {
        return Err("Войдите в единый профиль БД или привяжите текущий аккаунт во вкладке «Аккаунты».".to_string());
    }

    let jwt = account_cloud_jwt(account).unwrap_or_default().to_string();
    match post_friends_raw(client, &jwt, &payload).await? {
        Ok((st, text)) => Ok((st, text, false)),
        Err(_) => {
            let refreshed = cloud_refresh_session(client, data_dir, account).await?;
            *account = refreshed;
            let new_jwt = account_cloud_jwt(account).unwrap_or_default().to_string();
            match post_friends_raw(client, &new_jwt, &payload).await? {
                Ok((st, text)) => Ok((st, text, true)),
                Err(code) => Err(format!(
                    "Сессия БД истекла (HTTP {code}). Войдите в аккаунт повторно."
                )),
            }
        }
    }
}

fn parse_friends_response(status: u16, text: &str) -> Result<CloudFriendsDto, String> {
    let parsed: FriendsApiResponse = serde_json::from_str(text)
        .map_err(|e| format!("Некорректный ответ сервера друзей ({status}): {e}"))?;
    if !parsed.ok || !(200..300).contains(&status) {
        return Err(parsed
            .error
            .unwrap_or_else(|| format!("Ошибка сервиса друзей (HTTP {status}).")));
    }
    Ok(CloudFriendsDto {
        friends: parsed.friends,
        incoming: parsed.incoming,
        outgoing: parsed.outgoing,
        message: parsed.message,
    })
}

pub async fn cloud_friends_list(
    client: &Client,
    data_dir: &Path,
    account: &mut Account,
) -> Result<(CloudFriendsDto, bool), String> {
    let (st, text, refreshed) = call_friends_endpoint(
        client,
        data_dir,
        account,
        serde_json::json!({ "action": "list" }),
    )
    .await?;
    Ok((parse_friends_response(st, &text)?, refreshed))
}

pub async fn cloud_friends_lookup(
    client: &Client,
    data_dir: &Path,
    account: &mut Account,
    username: &str,
) -> Result<(Option<CloudLookupProfile>, bool), String> {
    let trimmed = username.trim();
    if trimmed.is_empty() {
        return Ok((None, false));
    }
    let (st, text, refreshed) = call_friends_endpoint(
        client,
        data_dir,
        account,
        serde_json::json!({ "action": "lookup", "username": trimmed }),
    )
    .await?;
    let parsed: LookupApiResponse = serde_json::from_str(&text)
        .map_err(|e| format!("Некорректный ответ поиска ({st}): {e}"))?;
    if !parsed.ok || !(200..300).contains(&st) {
        return Err(parsed
            .error
            .unwrap_or_else(|| format!("Ошибка поиска игрока (HTTP {st}).")));
    }
    Ok((if parsed.exists { parsed.profile } else { None }, refreshed))
}

pub async fn cloud_friends_send_request(
    client: &Client,
    data_dir: &Path,
    account: &mut Account,
    target_username: &str,
    note: &str,
    room_code: Option<&str>,
) -> Result<(CloudFriendsDto, bool), String> {
    let clean_name = validate_cloud_username(target_username)?;
    let (st, text, refreshed) = call_friends_endpoint(
        client,
        data_dir,
        account,
        serde_json::json!({
            "action": "send",
            "target_username": clean_name,
            "note": note.trim(),
            "room_code": room_code.map(str::trim).filter(|s| !s.is_empty()),
        }),
    )
    .await?;
    Ok((parse_friends_response(st, &text)?, refreshed))
}

pub async fn cloud_friends_respond_request(
    client: &Client,
    data_dir: &Path,
    account: &mut Account,
    friendship_id: &str,
    accept: bool,
) -> Result<(CloudFriendsDto, bool), String> {
    let (st, text, refreshed) = call_friends_endpoint(
        client,
        data_dir,
        account,
        serde_json::json!({
            "action": "respond",
            "friendship_id": friendship_id,
            "accept": accept,
        }),
    )
    .await?;
    Ok((parse_friends_response(st, &text)?, refreshed))
}

pub async fn cloud_friends_search(
    client: &Client,
    data_dir: &Path,
    account: &mut Account,
    query: &str,
) -> Result<(Vec<CloudLookupProfile>, bool), String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Ok((Vec::new(), false));
    }
    let (st, text, refreshed) = call_friends_endpoint(
        client,
        data_dir,
        account,
        serde_json::json!({ "action": "lookup", "username": trimmed }),
    )
    .await?;
    let parsed: LookupApiResponse = serde_json::from_str(&text)
        .map_err(|e| format!("Некорректный ответ поиска ({st}): {e}"))?;
    if !parsed.ok || !(200..300).contains(&st) {
        return Err(parsed
            .error
            .unwrap_or_else(|| format!("Ошибка поиска игрока (HTTP {st}).")));
    }
    let list = if !parsed.profiles.is_empty() {
        parsed.profiles
    } else if parsed.exists {
        parsed.profile.into_iter().collect()
    } else {
        Vec::new()
    };
    Ok((list, refreshed))
}

pub async fn cloud_set_lobby_status(
    client: &Client,
    data_dir: &Path,
    account: &mut Account,
    payload: &LobbyStatusPayload,
) -> Result<bool, String> {
    let (st, text, refreshed) = call_friends_endpoint(
        client,
        data_dir,
        account,
        serde_json::json!({
            "action": "set_lobby_status",
            "status": payload.status,
            "room_name": payload.room_name.as_deref().unwrap_or(""),
            "room_code": payload.room_code,
            "mc_version": payload.mc_version,
            "engine": payload.engine.as_deref().unwrap_or("Java"),
            "loader": payload.loader.as_deref().unwrap_or("Vanilla"),
            "players_count": payload.players_count.unwrap_or(1),
            "max_players": payload.max_players.unwrap_or(20),
        }),
    )
    .await?;

    if !(200..300).contains(&st) {
        return Err(format!("Ошибка обновления статуса лобби (HTTP {st}): {text}"));
    }
    Ok(refreshed)
}

pub async fn cloud_friends_remove(
    client: &Client,
    data_dir: &Path,
    account: &mut Account,
    friendship_id: &str,
) -> Result<(CloudFriendsDto, bool), String> {
    let (st, text, refreshed) = call_friends_endpoint(
        client,
        data_dir,
        account,
        serde_json::json!({
            "action": "remove",
            "friendship_id": friendship_id,
        }),
    )
    .await?;
    Ok((parse_friends_response(st, &text)?, refreshed))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn username_validation_accepts_valid_names() {
        assert_eq!(validate_cloud_username("  Sky_User1 ").unwrap(), "Sky_User1");
        assert!(validate_cloud_username("ab").is_err());
        assert!(validate_cloud_username("too_long_player_name").is_err());
        assert!(validate_cloud_username("игрок").is_err());
    }

    #[test]
    fn mime_detection_handles_supported_formats() {
        assert_eq!(avatar_mime_and_ext("PNG"), Some(("image/png", "png")));
        assert_eq!(avatar_mime_and_ext("jpeg"), Some(("image/jpeg", "jpg")));
        assert_eq!(avatar_mime_and_ext("webp"), Some(("image/webp", "webp")));
        assert_eq!(avatar_mime_and_ext("gif"), None);
    }

    #[test]
    fn collect_avatar_urls_encodes_existing_file() {
        let tmp = std::env::temp_dir().join(format!("skyline_av_test_{}", Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let png_path = tmp.join("a.png");
        std::fs::write(&png_path, [137u8, 80, 78, 71, 13, 10, 26, 10]).unwrap();

        let acc = Account {
            id: "acc-1".to_string(),
            kind: AccountKind::Offline,
            username: "Steve".to_string(),
            uuid: "0".repeat(32),
            ely_login: None,
            access_token: None,
            client_token: None,
            avatar_path: Some(png_path.display().to_string()),
            avatar_url: None,
            skin_path: None,
            skin_variant: None,
            remote_user_id: None,
            cloud_username: None,
            cloud_access_token: None,
            cloud_refresh_token: None,
            created_at: "2026-01-01T00:00:00Z".to_string(),
        };

        let map = collect_avatar_data_urls(&[acc]);
        assert!(map
            .get("acc-1")
            .is_some_and(|v| v.starts_with("data:image/png;base64,")));
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn friends_response_parses_missing_and_valid_cases() {
        let err = parse_friends_response(
            404,
            r#"{"ok":false,"error":"Игрок не найден в базе данных"}"#,
        )
        .unwrap_err();
        assert!(err.contains("не найден"));

        let ok = parse_friends_response(
            200,
            r#"{"ok":true,"message":"Запрос отправлен","friends":[],"incoming":[],"outgoing":[{"friendship_id":"f1","user_id":"u2","username":"Alex99","mc_uuid":"00000000000000000000000000000000","avatar_url":null,"note":"coop","room_code":null,"created_at":"2026-01-01T00:00:00Z","updated_at":"2026-01-01T00:00:00Z"}]}"#,
        )
        .unwrap();
        assert_eq!(ok.outgoing.len(), 1);
        assert_eq!(ok.outgoing[0].username, "Alex99");
        assert_eq!(ok.message.as_deref(), Some("Запрос отправлен"));
    }

    #[test]
    fn account_cloud_session_works_for_linked_providers() {
        let mut acc = Account {
            id: "e1".to_string(),
            kind: AccountKind::ElyBy,
            username: "ElyNick".to_string(),
            uuid: "abc".repeat(10),
            ely_login: Some("ely@example.com".to_string()),
            access_token: Some("ely_game_token".to_string()),
            client_token: Some("ely_client".to_string()),
            avatar_path: None,
            avatar_url: None,
            skin_path: None,
            skin_variant: None,
            remote_user_id: None,
            cloud_username: None,
            cloud_access_token: None,
            cloud_refresh_token: None,
            created_at: "2026-01-01T00:00:00Z".to_string(),
        };
        assert!(!account_has_cloud_session(&acc));

        acc.remote_user_id = Some("uid-123".to_string());
        acc.cloud_username = Some("TagPlayer".to_string());
        acc.cloud_access_token = Some("jwt-123".to_string());
        assert!(account_has_cloud_session(&acc));
        assert_eq!(account_cloud_tag(&acc), "TagPlayer");
        assert_eq!(account_cloud_jwt(&acc), Some("jwt-123"));
    }
}
