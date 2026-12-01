use axum::extract::{Path, State};
use axum::Json;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::{ensure_is_admin, AuthUser};
use crate::db_admin::{self, AdminOverviewResponse};
use crate::db_auth;
use crate::error::ApiError;
use crate::repo::UpdateProjectParams;
use crate::routes::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminMutationResponse {
    pub ok: bool,
    pub message: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReasonRequest {
    pub reason: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminVisibilityRequest {
    pub is_published: bool,
    #[serde(default)]
    pub reason: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminBanUserRequest {
    pub banned: bool,
    #[serde(default)]
    pub reason: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminRoleRequest {
    pub is_admin: bool,
    #[serde(default)]
    pub reason: String,
}

fn require_reason(raw: &str) -> Result<String, ApiError> {
    let clean = raw.trim();
    if clean.chars().count() < 3 {
        return Err(ApiError::BadRequest(
            "Укажите конкретную причину модераторского действия (минимум 3 символа).".to_string(),
        ));
    }
    Ok(clean.chars().take(500).collect())
}

pub async fn get_admin_overview(
    State(state): State<AppState>,
    AuthUser(admin): AuthUser,
) -> Result<Json<AdminOverviewResponse>, ApiError> {
    ensure_is_admin(&admin)?;
    let overview = db_admin::build_admin_overview(&*state.repo, admin.is_root)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(overview))
}

pub async fn admin_delete_project(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(admin): AuthUser,
    Json(req): Json<ReasonRequest>,
) -> Result<Json<AdminMutationResponse>, ApiError> {
    ensure_is_admin(&admin)?;
    let reason = require_reason(&req.reason)?;

    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("Произведение '{slug}' не найдено")))?;

    let pool = state.repo.db_pool();

    if let Some(author_id) = project.author_id {
        let _ = db_auth::notify_user(
            &pool,
            author_id,
            "moderation_deleted",
            &format!("Произведение «{}» удалено модерацией", project.title),
            &format!(
                "Ваше произведение «{}» было удалено администрацией KOMA (@{}). Причина: {}",
                project.title, admin.username, reason
            ),
            "/author",
        )
        .await;
    }

    state
        .repo
        .delete_project(&project.slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let _ = db_admin::record_audit_log(
        &pool,
        admin.id,
        &admin.username,
        "delete_project",
        "project",
        &project.slug,
        &project.title,
        &reason,
    )
    .await;

    Ok(Json(AdminMutationResponse {
        ok: true,
        message: format!(
            "Произведение «{}» удалено, автору отправлено уведомление с причиной.",
            project.title
        ),
    }))
}

pub async fn admin_delete_chapter(
    State(state): State<AppState>,
    Path((slug, chapter_slug)): Path<(String, String)>,
    AuthUser(admin): AuthUser,
    Json(req): Json<ReasonRequest>,
) -> Result<Json<AdminMutationResponse>, ApiError> {
    ensure_is_admin(&admin)?;
    let reason = require_reason(&req.reason)?;

    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("Произведение '{slug}' не найдено")))?;

    let chapter = state
        .repo
        .get_chapter_by_slug(project.id, &chapter_slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("Глава '{chapter_slug}' не найдена")))?;

    let deleted = state
        .repo
        .delete_chapter(project.id, &chapter.slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    if !deleted {
        return Err(ApiError::NotFound("Глава уже была удалена".to_string()));
    }

    // If 0 published chapters with artwork remain, hide project to draft automatically
    let remaining = state
        .repo
        .list_chapters(project.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let has_published_remaining = remaining.iter().any(|c| c.is_published && c.has_artwork);
    if !has_published_remaining && project.is_published {
        let _ = state
            .repo
            .update_project(
                &project.slug,
                UpdateProjectParams {
                    is_published: Some(false),
                    ..Default::default()
                },
            )
            .await;
    }

    let pool = state.repo.db_pool();
    if let Some(author_id) = project.author_id {
        let _ = db_auth::notify_user(
            &pool,
            author_id,
            "moderation_chapter_deleted",
            &format!("Глава «{}» удалена модерацией", chapter.title),
            &format!(
                "Глава #{} «{}» в произведении «{}» была удалена администрацией (@{}). Причина: {}",
                chapter.chapter_number, chapter.title, project.title, admin.username, reason
            ),
            &format!("/author/{}", project.slug),
        )
        .await;
    }

    let _ = db_admin::record_audit_log(
        &pool,
        admin.id,
        &admin.username,
        "delete_chapter",
        "chapter",
        &format!("{}/{}", project.slug, chapter.slug),
        &format!("{} - #{} {}", project.title, chapter.chapter_number, chapter.title),
        &reason,
    )
    .await;

    Ok(Json(AdminMutationResponse {
        ok: true,
        message: format!(
            "Глава #{} «{}» удалена, автору отправлено уведомление.",
            chapter.chapter_number, chapter.title
        ),
    }))
}

pub async fn admin_set_project_visibility(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(admin): AuthUser,
    Json(req): Json<AdminVisibilityRequest>,
) -> Result<Json<AdminMutationResponse>, ApiError> {
    ensure_is_admin(&admin)?;
    let reason = if !req.is_published {
        require_reason(&req.reason)?
    } else {
        req.reason.trim().to_string()
    };

    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("Произведение '{slug}' не найдено")))?;

    if req.is_published && !project.hidden_by_moderation {
        return Err(ApiError::Forbidden(
            "Модератор может возвращать в каталог только произведения, ранее скрытые модерацией, но не личные черновики автора."
                .to_string(),
        ));
    }

    state
        .repo
        .update_project(
            &project.slug,
            UpdateProjectParams {
                is_published: Some(req.is_published),
                hidden_by_moderation: Some(!req.is_published),
                ..Default::default()
            },
        )
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let pool = state.repo.db_pool();
    if let Some(author_id) = project.author_id {
        let (title, body) = if req.is_published {
            (
                format!("Произведение «{}» возвращено в каталог", project.title),
                if reason.is_empty() {
                    format!(
                        "Модерация (@{}) восстановила показ «{}» в публичном каталоге.",
                        admin.username, project.title
                    )
                } else {
                    format!(
                        "Модерация (@{}) восстановила показ «{}». Комментарий: {}",
                        admin.username, project.title, reason
                    )
                },
            )
        } else {
            (
                format!("Произведение «{}» снято с публикации", project.title),
                format!(
                    "Произведение «{}» временно переведено в черновик модерацией (@{}). Причина: {}",
                    project.title, admin.username, reason
                ),
            )
        };
        let _ = db_auth::notify_user(
            &pool,
            author_id,
            "moderation_visibility",
            &title,
            &body,
            &format!("/author/{}", project.slug),
        )
        .await;
    }

    let _ = db_admin::record_audit_log(
        &pool,
        admin.id,
        &admin.username,
        if req.is_published {
            "publish_project"
        } else {
            "hide_project"
        },
        "project",
        &project.slug,
        &project.title,
        &reason,
    )
    .await;

    Ok(Json(AdminMutationResponse {
        ok: true,
        message: if req.is_published {
            format!("Произведение «{}» опубликовано.", project.title)
        } else {
            format!("Произведение «{}» скрыто в черновики, автор уведомлён.", project.title)
        },
    }))
}

pub async fn admin_ban_user(
    State(state): State<AppState>,
    Path(user_id): Path<Uuid>,
    AuthUser(admin): AuthUser,
    Json(req): Json<AdminBanUserRequest>,
) -> Result<Json<AdminMutationResponse>, ApiError> {
    ensure_is_admin(&admin)?;
    let pool = state.repo.db_pool();
    let target = db_auth::get_user_by_id(&pool, user_id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound("Пользователь не найден".to_string()))?;

    if target.id == admin.id {
        return Err(ApiError::BadRequest(
            "Нельзя заблокировать собственный аккаунт.".to_string(),
        ));
    }
    if target.is_root {
        return Err(ApiError::Forbidden(
            "Главный кураторский аккаунт защищён от блокировки.".to_string(),
        ));
    }
    if target.is_admin && !admin.is_root {
        return Err(ApiError::Forbidden(
            "Блокировать других модераторов может только главный куратор платформы.".to_string(),
        ));
    }

    let reason = if req.banned {
        require_reason(&req.reason)?
    } else {
        req.reason.trim().to_string()
    };

    db_admin::set_user_ban_status(&pool, target.id, req.banned, &reason)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let _ = db_auth::notify_user(
        &pool,
        target.id,
        "account_moderation",
        if req.banned {
            "Аккаунт заблокирован модерацией"
        } else {
            "Блокировка аккаунта снята"
        },
        &if req.banned {
            format!("Ваш аккаунт @{} был заблокирован. Причина: {}", target.username, reason)
        } else {
            format!("Доступ к аккаунту @{} восстановлен редакцией.", target.username)
        },
        "/help",
    )
    .await;

    let _ = db_admin::record_audit_log(
        &pool,
        admin.id,
        &admin.username,
        if req.banned { "ban_user" } else { "unban_user" },
        "user",
        &target.username,
        &format!("@{} ({})", target.username, target.display_name),
        &reason,
    )
    .await;

    Ok(Json(AdminMutationResponse {
        ok: true,
        message: if req.banned {
            format!(
                "Аккаунт @{} заблокирован, все его активные сессии немедленно отозваны.",
                target.username
            )
        } else {
            format!("Блокировка с аккаунта @{} снята.", target.username)
        },
    }))
}

pub async fn admin_set_user_role(
    State(state): State<AppState>,
    Path(user_id): Path<Uuid>,
    AuthUser(admin): AuthUser,
    Json(req): Json<AdminRoleRequest>,
) -> Result<Json<AdminMutationResponse>, ApiError> {
    ensure_is_admin(&admin)?;
    if !admin.is_root {
        return Err(ApiError::Forbidden(
            "Назначать или снимать права модератора может только главный куратор платформы."
                .to_string(),
        ));
    }

    let pool = state.repo.db_pool();
    let target = db_auth::get_user_by_id(&pool, user_id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound("Пользователь не найден".to_string()))?;

    if target.is_root || target.id == admin.id {
        return Err(ApiError::Forbidden(
            "Нельзя снять права администратора с главного кураторского аккаунта."
                .to_string(),
        ));
    }

    db_admin::set_user_admin_role(&pool, target.id, req.is_admin)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let _ = db_auth::notify_user(
        &pool,
        target.id,
        "role_change",
        if req.is_admin {
            "Вам выданы права модератора KOMA"
        } else {
            "Права модератора отозваны"
        },
        if req.is_admin {
            "Главный куратор KOMA предоставил вашему аккаунту доступ к панели модерации."
        } else {
            "Главный куратор KOMA отозвал права модератора у вашего аккаунта."
        },
        "/admin",
    )
    .await;

    let _ = db_admin::record_audit_log(
        &pool,
        admin.id,
        &admin.username,
        if req.is_admin {
            "grant_admin"
        } else {
            "revoke_admin"
        },
        "user",
        &target.username,
        &format!("@{} ({})", target.username, target.display_name),
        req.reason.trim(),
    )
    .await;

    Ok(Json(AdminMutationResponse {
        ok: true,
        message: if req.is_admin {
            format!("Пользователю @{} выдана роль модератора.", target.username)
        } else {
            format!("У пользователя @{} отозвана роль модератора.", target.username)
        },
    }))
}

pub async fn admin_revoke_user_sessions(
    State(state): State<AppState>,
    Path(user_id): Path<Uuid>,
    AuthUser(admin): AuthUser,
) -> Result<Json<AdminMutationResponse>, ApiError> {
    ensure_is_admin(&admin)?;
    let pool = state.repo.db_pool();
    let target = db_auth::get_user_by_id(&pool, user_id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound("Пользователь не найден".to_string()))?;

    if target.id == admin.id {
        return Err(ApiError::BadRequest(
            "Для управления собственными сессиями используйте настройки безопасности профиля."
                .to_string(),
        ));
    }
    if target.is_root && !admin.is_root {
        return Err(ApiError::Forbidden(
            "Завершать сессии главного куратора запрещено.".to_string(),
        ));
    }
    if target.is_admin && !admin.is_root {
        return Err(ApiError::Forbidden(
            "Завершать сессии других модераторов может только главный куратор платформы."
                .to_string(),
        ));
    }

    let revoked = db_auth::delete_all_user_sessions(&pool, target.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let _ = db_admin::record_audit_log(
        &pool,
        admin.id,
        &admin.username,
        "revoke_sessions",
        "user",
        &target.username,
        &format!("@{} ({})", target.username, target.display_name),
        &format!("Отозвано сессий: {revoked}"),
    )
    .await;

    Ok(Json(AdminMutationResponse {
        ok: true,
        message: format!("Отозвано активных сессий у @{}: {revoked}", target.username),
    }))
}

pub async fn admin_delete_comment(
    State(state): State<AppState>,
    Path(comment_id): Path<Uuid>,
    AuthUser(admin): AuthUser,
    Json(req): Json<ReasonRequest>,
) -> Result<Json<AdminMutationResponse>, ApiError> {
    ensure_is_admin(&admin)?;
    let reason = require_reason(&req.reason)?;
    let pool = state.repo.db_pool();

    let meta = db_admin::delete_comment_by_admin(&pool, comment_id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound("Комментарий не найден".to_string()))?;

    let _ = db_auth::notify_user(
        &pool,
        meta.user_id,
        "moderation_comment_deleted",
        &format!("Комментарий к «{}» удалён модерацией", meta.project_title),
        &format!(
            "Ваш комментарий к произведению «{}» был удалён модерацией (@{}). Причина: {}",
            meta.project_title, admin.username, reason
        ),
        &format!("/title/{}?tab=comments", meta.project_slug),
    )
    .await;

    let _ = db_admin::record_audit_log(
        &pool,
        admin.id,
        &admin.username,
        "delete_comment",
        "comment",
        &comment_id.to_string(),
        &format!("@{} в «{}»: {}", meta.username, meta.project_title, meta.body_preview),
        &reason,
    )
    .await;

    Ok(Json(AdminMutationResponse {
        ok: true,
        message: "Комментарий удалён, автору отправлено уведомление.".to_string(),
    }))
}
