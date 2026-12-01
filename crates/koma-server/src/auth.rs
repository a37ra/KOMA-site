use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::{Algorithm, Argon2, Params, Version};
use axum::extract::FromRequestParts;
use axum::http::header::{AUTHORIZATION, COOKIE};
use axum::http::request::Parts;
use axum::http::HeaderValue;
use rand_core::{OsRng, RngCore};
use sha2::{Digest, Sha256};

use crate::db_auth;
use crate::error::ApiError;
use crate::models::UserPublic;
use crate::repo::ProjectRecord;
use crate::routes::AppState;

pub const SESSION_COOKIE_NAME: &str = "koma_session";
pub const SESSION_TTL_DAYS: i64 = 30;

fn argon2_instance() -> Result<Argon2<'static>, ApiError> {
    // OWASP 2026 recommended Argon2id baseline: m=19456 KiB (19 MiB), t=2, p=1
    let params = Params::new(19_456, 2, 1, None)
        .map_err(|e| ApiError::Internal(format!("argon2 params error: {e}")))?;
    Ok(Argon2::new(Algorithm::Argon2id, Version::V0x13, params))
}

pub fn hash_password(plain: &str) -> Result<String, ApiError> {
    if plain.chars().count() < 8 {
        return Err(ApiError::BadRequest(
            "Пароль должен содержать не менее 8 символов.".to_string(),
        ));
    }
    let salt = SaltString::generate(&mut OsRng);
    let argon2 = argon2_instance()?;
    argon2
        .hash_password(plain.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| ApiError::Internal(format!("password hashing failed: {e}")))
}

pub fn verify_password(plain: &str, phc_hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(phc_hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(plain.as_bytes(), &parsed)
        .is_ok()
}

pub fn generate_session_token() -> (String, String) {
    let mut raw = [0u8; 32];
    OsRng.fill_bytes(&mut raw);
    let raw_token = format!("koma_s_{}", hex::encode(raw));
    let token_hash = hash_session_token(&raw_token);
    (raw_token, token_hash)
}

pub fn hash_session_token(raw_token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(raw_token.trim().as_bytes());
    hex::encode(hasher.finalize())
}

pub fn build_session_cookie(raw_token: &str, secure: bool) -> HeaderValue {
    let max_age = SESSION_TTL_DAYS * 86_400;
    let secure_flag = if secure { "; Secure" } else { "" };
    let cookie = format!(
        "{SESSION_COOKIE_NAME}={raw_token}; HttpOnly; SameSite=Lax; Path=/; Max-Age={max_age}{secure_flag}"
    );
    HeaderValue::from_str(&cookie).unwrap_or_else(|_| HeaderValue::from_static(""))
}

pub fn clear_session_cookie(secure: bool) -> HeaderValue {
    let secure_flag = if secure { "; Secure" } else { "" };
    let cookie =
        format!("{SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0{secure_flag}");
    HeaderValue::from_str(&cookie).unwrap_or_else(|_| HeaderValue::from_static(""))
}

pub fn extract_raw_token_from_parts(parts: &Parts) -> Option<String> {
    if let Some(auth_hdr) = parts.headers.get(AUTHORIZATION).and_then(|v| v.to_str().ok()) {
        if let Some(bearer) = auth_hdr
            .strip_prefix("Bearer ")
            .or_else(|| auth_hdr.strip_prefix("bearer "))
        {
            let trimmed = bearer.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }

    if let Some(cookie_hdr) = parts.headers.get(COOKIE).and_then(|v| v.to_str().ok()) {
        for pair in cookie_hdr.split(';') {
            let mut kv = pair.trim().splitn(2, '=');
            let k = kv.next().unwrap_or_default().trim();
            let v = kv.next().unwrap_or_default().trim();
            if k == SESSION_COOKIE_NAME && !v.is_empty() {
                return Some(v.to_string());
            }
        }
    }

    None
}

pub struct AuthUser(pub UserPublic);

pub struct OptionalAuthUser(pub Option<UserPublic>);

impl FromRequestParts<AppState> for OptionalAuthUser {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let Some(raw_token) = extract_raw_token_from_parts(parts) else {
            return Ok(OptionalAuthUser(None));
        };
        let token_hash = hash_session_token(&raw_token);
        let user = db_auth::get_user_by_session_hash(&state.repo.db_pool(), &token_hash)
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?;
        Ok(OptionalAuthUser(user))
    }
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let OptionalAuthUser(user_opt) =
            OptionalAuthUser::from_request_parts(parts, state).await?;
        let user = user_opt.ok_or_else(|| {
            ApiError::Unauthorized(
                "Требуется вход в аккаунт для выполнения этого действия.".to_string(),
            )
        })?;
        Ok(AuthUser(user))
    }
}

/// Resource-level IDOR authorization guard: only the project's author or a platform admin may mutate it.
pub fn ensure_can_manage_project(
    user: &UserPublic,
    project: &ProjectRecord,
) -> Result<(), ApiError> {
    if user.is_admin || project.author_id == Some(user.id) {
        Ok(())
    } else {
        Err(ApiError::Forbidden(
            "Доступ запрещён: вы не являетесь автором этого произведения.".to_string(),
        ))
    }
}

/// Private draft isolation guard: unpublished drafts return 404 to everyone except their author or admin.
pub fn ensure_project_accessible(
    project: &ProjectRecord,
    viewer: Option<&UserPublic>,
) -> Result<(), ApiError> {
    if project.is_published {
        return Ok(());
    }
    let can_manage = viewer
        .map(|u| u.is_admin || project.author_id == Some(u.id))
        .unwrap_or(false);
    if can_manage {
        Ok(())
    } else {
        Err(ApiError::NotFound(format!(
            "Произведение '{}' не найдено или скрыто автором.",
            project.slug
        )))
    }
}

/// Platform-level RBAC guard: only Chief Editor / Admin may curate the homepage Featured showcase.
pub fn ensure_is_admin(user: &UserPublic) -> Result<(), ApiError> {
    if user.is_admin {
        Ok(())
    } else {
        Err(ApiError::Forbidden(
            "Доступ запрещён (RBAC): управлять главной витриной может только администратор редакции."
                .to_string(),
        ))
    }
}
