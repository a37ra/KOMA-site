use axum::extract::{Path, State};
use axum::http::header::{SET_COOKIE, USER_AGENT};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::{
    build_session_cookie, clear_session_cookie, extract_raw_token_from_parts,
    generate_session_token, hash_password, hash_session_token, verify_password, AuthUser,
    OptionalAuthUser, SESSION_TTL_DAYS,
};
use crate::db_auth;
use crate::db_community;
use crate::db_reader;
use crate::error::ApiError;
use crate::models::{
    AuthSessionResponse, NotificationDto, ProfileDetailResponse, SocialLinks, UserPublic,
};
use crate::repo::RepoError;
use crate::routes::AppState;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterRequest {
    pub username: String,
    pub email: String,
    pub password: String,
    #[serde(default)]
    pub display_name: Option<String>,
}

pub async fn register(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<RegisterRequest>,
) -> Result<Response, ApiError> {
    let uname = req.username.trim().trim_start_matches('@').to_lowercase();
    state
        .rate_limiter
        .check_key(&uname, "auth_register", 1_500)?;
    if uname.len() < 3
        || uname.len() > 24
        || !uname
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(ApiError::BadRequest(
            "Имя пользователя (@username) должно быть от 3 до 24 латинских символов, цифр, '_' или '-'."
                .to_string(),
        ));
    }

    let email = req.email.trim().to_lowercase();
    if !email.contains('@') || email.len() < 5 {
        return Err(ApiError::BadRequest(
            "Укажите корректный адрес электронной почты.".to_string(),
        ));
    }

    let pw_hash = hash_password(&req.password)?;
    let display_name = req
        .display_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| uname.clone());

    let pool = state.repo.db_pool();
    let user = db_auth::create_user(
        &pool,
        Uuid::new_v4(),
        &uname,
        &email,
        Some(&pw_hash),
        &display_name,
        "",
        None,
        None,
        &SocialLinks::default(),
        false,
    )
    .await
    .map_err(|e| match e {
        RepoError::Conflict(msg) => ApiError::Conflict(msg),
        other => ApiError::Database(other.to_string()),
    })?;

    let secure_cookie = state.public_base_url.starts_with("https://");
    issue_session_response(&pool, &headers, user, StatusCode::CREATED, secure_cookie).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginRequest {
    pub login: String,
    pub password: String,
}

pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<LoginRequest>,
) -> Result<Response, ApiError> {
    let login_key = req.login.trim().trim_start_matches('@').to_lowercase();
    state
        .rate_limiter
        .check_key(&login_key, "auth_login", 1_200)?;

    let pool = state.repo.db_pool();
    let Some((user, pw_hash_opt)) = db_auth::find_user_for_login(&pool, &req.login)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
    else {
        return Err(ApiError::Unauthorized(
            "Неверный логин или пароль.".to_string(),
        ));
    };

    if user.is_banned {
        let reason = if user.ban_reason.trim().is_empty() {
            "Нарушение правил сообщества".to_string()
        } else {
            user.ban_reason.clone()
        };
        return Err(ApiError::Forbidden(format!(
            "Ваш аккаунт заблокирован модерацией. Причина: {reason}"
        )));
    }

    let Some(pw_hash) = pw_hash_opt else {
        return Err(ApiError::Unauthorized(
            "Этот аккаунт привязан к быстрому входу (OAuth). Войдите через соцсеть.".to_string(),
        ));
    };

    let pw_ok = verify_password(&req.password, &pw_hash)
        || (req.password.trim() != req.password && verify_password(req.password.trim(), &pw_hash));
    if !pw_ok {
        return Err(ApiError::Unauthorized(
            "Неверный логин или пароль.".to_string(),
        ));
    }

    let secure_cookie = state.public_base_url.starts_with("https://");
    issue_session_response(&pool, &headers, user, StatusCode::OK, secure_cookie).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuthLoginRequest {
    #[serde(default)]
    pub provider_user_id: Option<String>,
    #[serde(default)]
    pub username: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub display_name: Option<String>,
}

pub async fn oauth_authenticate(
    State(state): State<AppState>,
    Path(provider): Path<String>,
    headers: HeaderMap,
    Json(req): Json<OAuthLoginRequest>,
) -> Result<Response, ApiError> {
    if !state.oauth_mock_mode {
        return Err(ApiError::Forbidden(
            "Локальный mock-провайдер OAuth отключён (OAUTH_MOCK_MODE=false). Настройте боевые Client ID / Secret провайдера в .env."
                .to_string(),
        ));
    }
    let prov = provider.trim().to_lowercase();
    if !matches!(prov.as_str(), "google" | "github" | "discord" | "telegram") {
        return Err(ApiError::BadRequest(format!(
            "Неподдерживаемый OAuth-провайдер: {prov}"
        )));
    }

    let uname_seed = req
        .username
        .map(|s| s.trim().trim_start_matches('@').to_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{prov}_reader"));

    let provider_uid = req
        .provider_user_id
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("{prov}:{uname_seed}"));

    let email = req
        .email
        .filter(|s| s.contains('@'))
        .unwrap_or_else(|| format!("{uname_seed}@{prov}.oauth.local"));

    let display_name = req
        .display_name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| uname_seed.clone());

    let pool = state.repo.db_pool();
    let user = db_auth::upsert_oauth_user(
        &pool,
        &prov,
        &provider_uid,
        &uname_seed,
        &email,
        &display_name,
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    if user.is_banned {
        let reason = if user.ban_reason.trim().is_empty() {
            "Нарушение правил сообщества".to_string()
        } else {
            user.ban_reason.clone()
        };
        return Err(ApiError::Forbidden(format!(
            "Ваш аккаунт заблокирован модерацией. Причина: {reason}"
        )));
    }

    let secure_cookie = state.public_base_url.starts_with("https://");
    issue_session_response(&pool, &headers, user, StatusCode::OK, secure_cookie).await
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DemoLoginRequest {
    #[serde(default)]
    pub role: Option<String>,
}

/// Passwordless showcase login strictly gated behind `DEMO_MODE=true`.
/// When `DEMO_MODE=false` in production, returns `403 Forbidden`.
pub async fn demo_login(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Option<Json<DemoLoginRequest>>,
) -> Result<Response, ApiError> {
    if !state.demo_mode {
        return Err(ApiError::Forbidden(
            "Быстрый демо-вход отключён в продакшен-режиме (DEMO_MODE=false).".to_string(),
        ));
    }

    let role = body
        .and_then(|b| b.0.role)
        .unwrap_or_else(|| "author".to_string());
    let target_username = if role == "admin" {
        "kokoma"
    } else {
        "aira_art"
    };

    let pool = state.repo.db_pool();
    let user = db_auth::get_user_by_username(&pool, target_username)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound("Демо-аккаунт не найден".to_string()))?;

    let secure_cookie = state.public_base_url.starts_with("https://");
    issue_session_response(&pool, &headers, user, StatusCode::OK, secure_cookie).await
}

pub async fn logout(
    State(state): State<AppState>,
    mut req_parts: axum::http::request::Parts,
) -> Result<Response, ApiError> {
    if let Some(raw) = extract_raw_token_from_parts(&mut req_parts) {
        let hash = hash_session_token(&raw);
        let _ = db_auth::delete_session(&state.repo.db_pool(), &hash).await;
    }
    let secure_cookie = state.public_base_url.starts_with("https://");
    let mut res = StatusCode::NO_CONTENT.into_response();
    res.headers_mut()
        .insert(SET_COOKIE, clear_session_cookie(secure_cookie));
    Ok(res)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeResponse {
    pub user: Option<UserPublic>,
    pub unread_notifications: usize,
    pub demo_mode: bool,
    pub oauth_mock_mode: bool,
    pub lan_base_url: Option<String>,
    pub current_streak: i32,
}

pub async fn me(
    State(state): State<AppState>,
    OptionalAuthUser(user): OptionalAuthUser,
) -> Result<Json<MeResponse>, ApiError> {
    let pool = state.repo.db_pool();
    let (unread_notifications, current_streak) = if let Some(ref u) = user {
        let (curr_s, _, _) = db_reader::touch_daily_streak(&pool, u.id)
            .await
            .unwrap_or((1, 1, String::new()));
        let notifs = db_auth::list_notifications(&pool, u.id)
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?;
        (notifs.iter().filter(|n| !n.is_read).count(), curr_s)
    } else {
        (0, 0)
    };
    Ok(Json(MeResponse {
        user,
        unread_notifications,
        demo_mode: state.demo_mode,
        oauth_mock_mode: state.oauth_mock_mode,
        lan_base_url: state.lan_base_url.clone(),
        current_streak,
    }))
}

pub async fn get_profile(
    State(state): State<AppState>,
    Path(username): Path<String>,
    OptionalAuthUser(viewer): OptionalAuthUser,
) -> Result<Json<ProfileDetailResponse>, ApiError> {
    let pool = state.repo.db_pool();
    let clean = username.trim().trim_start_matches('@');
    let user = db_auth::get_user_by_username(&pool, clean)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("Профиль @{clean} не найден")))?;

    let is_owner = viewer.as_ref().map(|v| v.id == user.id).unwrap_or(false);
    if is_owner {
        let _ = db_reader::touch_daily_streak(&pool, user.id).await;
    }

    let is_following = if let Some(ref v) = viewer {
        db_auth::is_following_author(&pool, v.id, user.id)
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?
    } else {
        false
    };

    let mut authored_projects = state
        .repo
        .list_projects_by_author(user.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    if !is_owner {
        authored_projects.retain(|p| p.is_published);
    }

    let library = db_community::list_profile_library(&pool, user.id, is_owner)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let all_projects = state
        .repo
        .list_projects()
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let fav_ids: std::collections::HashSet<Uuid> = library
        .iter()
        .filter(|l| l.is_favorite)
        .map(|l| l.project_id)
        .collect();
    let favorites = all_projects
        .into_iter()
        .filter(|p| fav_ids.contains(&p.id) && (p.is_published || is_owner))
        .collect();

    let (reader_stats, achievements) = db_reader::compute_reader_stats_and_milestones(&pool, user.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let story_achievements = db_reader::list_profile_story_achievements(&*state.repo, user.id, is_owner)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let showcase = db_reader::list_user_showcase(&*state.repo, user.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let tier_list = db_reader::list_user_tier_list(&*state.repo, user.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let unlocked_endings = db_reader::list_profile_unlocked_endings(&pool, user.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let bookmarks = db_reader::list_profile_bookmarks(&pool, user.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(Json(ProfileDetailResponse {
        user,
        is_following,
        authored_projects,
        showcase,
        favorites,
        library,
        reader_stats,
        achievements,
        story_achievements,
        tier_list,
        unlocked_endings,
        bookmarks,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PutShowcaseEntryInput {
    pub project_slug: String,
    #[serde(default)]
    pub personal_note: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PutShowcaseRequest {
    pub entries: Vec<PutShowcaseEntryInput>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowcaseResponse {
    pub showcase: Vec<crate::models::ShowcaseEntryDto>,
}

pub async fn put_my_showcase(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    Json(req): Json<PutShowcaseRequest>,
) -> Result<Json<ShowcaseResponse>, ApiError> {
    if req.entries.len() > 6 {
        return Err(ApiError::BadRequest(
            "В витрину любимого можно добавить до 6 произведений.".to_string(),
        ));
    }
    let pairs: Vec<(String, String)> = req
        .entries
        .into_iter()
        .map(|e| (e.project_slug, e.personal_note))
        .collect();

    let showcase = db_reader::replace_user_showcase(&*state.repo, user.id, &pairs)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(Json(ShowcaseResponse { showcase }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PutTierEntryInput {
    pub project_slug: String,
    pub tier: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PutTierListRequest {
    pub entries: Vec<PutTierEntryInput>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TierListResponse {
    pub tier_list: Vec<crate::models::TierListItemDto>,
}

pub async fn put_my_tier_list(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    Json(req): Json<PutTierListRequest>,
) -> Result<Json<TierListResponse>, ApiError> {
    if req.entries.len() > 15 {
        return Err(ApiError::BadRequest(
            "В тир-лист профиля можно добавить максимум 15 произведений.".to_string(),
        ));
    }
    let pairs: Vec<(String, String)> = req
        .entries
        .into_iter()
        .map(|e| (e.project_slug, e.tier))
        .collect();

    let tier_list = db_reader::replace_user_tier_list(&*state.repo, user.id, &pairs)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(Json(TierListResponse { tier_list }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProfileRequest {
    pub display_name: Option<String>,
    pub bio: Option<String>,
    pub avatar_url: Option<String>,
    pub banner_url: Option<String>,
    pub social_links: Option<SocialLinks>,
}

pub async fn update_my_profile(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    Json(req): Json<UpdateProfileRequest>,
) -> Result<Json<UserPublic>, ApiError> {
    let clean_social = match req.social_links {
        Some(links) => Some(crate::security::sanitize_social_links(links)?),
        None => None,
    };
    let clean_avatar =
        crate::security::sanitize_media_or_https_url(req.avatar_url, "Аватар", true)?;
    let clean_banner =
        crate::security::sanitize_media_or_https_url(req.banner_url, "Баннер", true)?;

    let updated = db_auth::update_user_profile(
        &state.repo.db_pool(),
        user.id,
        req.display_name.map(|s| s.trim().chars().take(80).collect()),
        req.bio.map(|s| s.trim().chars().take(600).collect()),
        clean_avatar,
        clean_banner,
        clean_social,
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?
    .ok_or_else(|| ApiError::NotFound("user not found".to_string()))?;

    Ok(Json(updated))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FollowResponse {
    pub is_following: bool,
    pub followers_count: i64,
}

pub async fn toggle_follow(
    State(state): State<AppState>,
    Path(username): Path<String>,
    AuthUser(viewer): AuthUser,
) -> Result<Json<FollowResponse>, ApiError> {
    let pool = state.repo.db_pool();
    let target = db_auth::get_user_by_username(&pool, username.trim_start_matches('@'))
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound("Автор не найден".to_string()))?;

    if target.id == viewer.id {
        return Err(ApiError::BadRequest(
            "Нельзя подписаться на самого себя.".to_string(),
        ));
    }

    let is_following = db_auth::toggle_follow_author(&pool, viewer.id, target.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let refreshed = db_auth::get_user_by_id(&pool, target.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(Json(FollowResponse {
        is_following,
        followers_count: refreshed.map(|u| u.followers_count).unwrap_or(0),
    }))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationsResponse {
    pub notifications: Vec<NotificationDto>,
}

pub async fn list_my_notifications(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
) -> Result<Json<NotificationsResponse>, ApiError> {
    let notifications = db_auth::list_notifications(&state.repo.db_pool(), user.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(NotificationsResponse { notifications }))
}

pub async fn mark_my_notifications_read(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
) -> Result<StatusCode, ApiError> {
    db_auth::mark_all_notifications_read(&state.repo.db_pool(), user.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangePasswordRequest {
    pub current_password: String,
    pub new_password: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecurityActionResponse {
    pub ok: bool,
    pub revoked_sessions: u64,
}

pub async fn change_my_password(
    State(state): State<AppState>,
    mut req_parts: axum::http::request::Parts,
    Json(req): Json<ChangePasswordRequest>,
) -> Result<Json<SecurityActionResponse>, ApiError> {
    use axum::extract::FromRequestParts;
    let AuthUser(viewer) = AuthUser::from_request_parts(&mut req_parts, &state).await?;
    state
        .rate_limiter
        .check(viewer.id, "change_password", 2_000)?;

    let pool = state.repo.db_pool();
    let Some((_, existing_hash)) = db_auth::find_user_for_login(&pool, &viewer.username)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
    else {
        return Err(ApiError::NotFound("Аккаунт не найден".to_string()));
    };

    if let Some(ref phc) = existing_hash {
        if !verify_password(&req.current_password, phc) {
            return Err(ApiError::Unauthorized(
                "Текущий пароль указан неверно.".to_string(),
            ));
        }
    }

    if req.new_password.chars().count() < 8 {
        return Err(ApiError::BadRequest(
            "Новый пароль должен содержать минимум 8 символов.".to_string(),
        ));
    }
    if req.new_password == req.current_password {
        return Err(ApiError::BadRequest(
            "Новый пароль должен отличаться от текущего.".to_string(),
        ));
    }

    let next_hash = hash_password(&req.new_password)?;
    db_auth::update_user_password(&pool, viewer.id, &next_hash)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let keep_hash = extract_raw_token_from_parts(&req_parts).map(|r| hash_session_token(&r));
    let revoked = db_auth::delete_other_user_sessions(&pool, viewer.id, keep_hash.as_deref())
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let _ = db_auth::notify_user(
        &pool,
        viewer.id,
        "security",
        "Пароль аккаунта успешно изменён",
        "Все остальные активные сессии на других устройствах были автоматически завершены.",
        &format!("/profile/{}", viewer.username),
    )
    .await;

    Ok(Json(SecurityActionResponse {
        ok: true,
        revoked_sessions: revoked,
    }))
}

pub async fn revoke_my_other_sessions(
    State(state): State<AppState>,
    mut req_parts: axum::http::request::Parts,
) -> Result<Json<SecurityActionResponse>, ApiError> {
    use axum::extract::FromRequestParts;
    let AuthUser(viewer) = AuthUser::from_request_parts(&mut req_parts, &state).await?;
    let keep_hash = extract_raw_token_from_parts(&req_parts).map(|r| hash_session_token(&r));
    let revoked = db_auth::delete_other_user_sessions(
        &state.repo.db_pool(),
        viewer.id,
        keep_hash.as_deref(),
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(Json(SecurityActionResponse {
        ok: true,
        revoked_sessions: revoked,
    }))
}

pub async fn delete_my_account(
    State(state): State<AppState>,
    AuthUser(viewer): AuthUser,
) -> Result<Response, ApiError> {
    if viewer.is_root {
        return Err(ApiError::Forbidden(
            "Корневой аккаунт администратора защищён от удаления.".to_string(),
        ));
    }
    let pool = state.repo.db_pool();
    db_auth::delete_user_account(&pool, viewer.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let secure_cookie = state.public_base_url.starts_with("https://");
    let mut res = StatusCode::NO_CONTENT.into_response();
    res.headers_mut()
        .insert(SET_COOKIE, clear_session_cookie(secure_cookie));
    Ok(res)
}

async fn issue_session_response(
    pool: &crate::repo::DbPool,
    headers: &HeaderMap,
    user: UserPublic,
    status: StatusCode,
    secure_cookie: bool,
) -> Result<Response, ApiError> {
    let (raw_token, token_hash) = generate_session_token();
    let ua = headers
        .get(USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("unknown");

    db_auth::create_session(pool, &token_hash, user.id, ua, SESSION_TTL_DAYS)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let mut res = (
        status,
        Json(AuthSessionResponse {
            // Session token is strictly stored in the HttpOnly cookie and never exposed to JS.
            token: String::new(),
            user,
        }),
    )
        .into_response();
    res.headers_mut()
        .insert(SET_COOKIE, build_session_cookie(&raw_token, secure_cookie));
    Ok(res)
}
