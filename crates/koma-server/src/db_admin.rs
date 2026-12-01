use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db_auth;
use crate::db_community;
use crate::models::{ContentReportDto, SupportTicketDto};
use crate::repo::{ChapterSummary, DbPool, ProjectRecord, ProjectRepository, RepoError};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminKpiStats {
    pub users_count: i64,
    pub banned_users_count: i64,
    pub admins_count: i64,
    pub projects_count: i64,
    pub published_projects_count: i64,
    pub chapters_count: i64,
    pub comments_count: i64,
    pub open_reports_count: i64,
    pub open_tickets_count: i64,
    pub active_sessions_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminUserRowDto {
    pub id: Uuid,
    pub username: String,
    pub email: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub is_admin: bool,
    #[serde(default)]
    pub is_root: bool,
    pub is_banned: bool,
    pub ban_reason: String,
    pub banned_at: Option<DateTime<Utc>>,
    pub projects_count: i64,
    pub comments_count: i64,
    pub active_sessions_count: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminProjectItemDto {
    pub project: ProjectRecord,
    pub chapters: Vec<ChapterSummary>,
    pub comments_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminCommentItemDto {
    pub id: Uuid,
    pub project_slug: String,
    pub project_title: String,
    pub chapter_slug: Option<String>,
    pub user_id: Uuid,
    pub username: String,
    pub display_name: String,
    pub body: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminAuditLogDto {
    pub id: Uuid,
    pub admin_user_id: Uuid,
    pub admin_username: String,
    pub action_type: String,
    pub target_type: String,
    pub target_id: String,
    pub target_label: String,
    pub reason: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminOverviewResponse {
    pub stats: AdminKpiStats,
    pub projects: Vec<AdminProjectItemDto>,
    pub users: Vec<AdminUserRowDto>,
    pub recent_comments: Vec<AdminCommentItemDto>,
    pub reports: Vec<ContentReportDto>,
    pub tickets: Vec<SupportTicketDto>,
    pub audit_logs: Vec<AdminAuditLogDto>,
}

#[allow(clippy::too_many_arguments)]
pub async fn record_audit_log(
    pool: &DbPool,
    admin_user_id: Uuid,
    admin_username: &str,
    action_type: &str,
    target_type: &str,
    target_id: &str,
    target_label: &str,
    reason: &str,
) -> Result<(), RepoError> {
    let id = Uuid::new_v4();
    let now = Utc::now();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO admin_audit_logs (id, admin_user_id, admin_username, action_type, target_type, target_id, target_label, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(id.to_string())
            .bind(admin_user_id.to_string())
            .bind(admin_username)
            .bind(action_type)
            .bind(target_type)
            .bind(target_id)
            .bind(target_label)
            .bind(reason)
            .bind(now.to_rfc3339())
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO admin_audit_logs (id, admin_user_id, admin_username, action_type, target_type, target_id, target_label, reason, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
            )
            .bind(id)
            .bind(admin_user_id)
            .bind(admin_username)
            .bind(action_type)
            .bind(target_type)
            .bind(target_id)
            .bind(target_label)
            .bind(reason)
            .bind(now)
            .execute(p)
            .await?;
        }
    }
    Ok(())
}

pub async fn set_user_ban_status(
    pool: &DbPool,
    target_user_id: Uuid,
    banned: bool,
    reason: &str,
) -> Result<(), RepoError> {
    let now = Utc::now();
    let clean_reason = if banned { reason.trim() } else { "" };
    match pool {
        DbPool::Sqlite(s) => {
            let banned_at_opt = if banned {
                Some(now.to_rfc3339())
            } else {
                None
            };
            sqlx::query(
                "UPDATE users SET is_banned = ?, ban_reason = ?, banned_at = ?, updated_at = ? WHERE id = ?",
            )
            .bind(if banned { 1_i64 } else { 0_i64 })
            .bind(clean_reason)
            .bind(banned_at_opt)
            .bind(now.to_rfc3339())
            .bind(target_user_id.to_string())
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            let banned_at_opt = if banned { Some(now) } else { None };
            sqlx::query(
                "UPDATE users SET is_banned = $1, ban_reason = $2, banned_at = $3, updated_at = NOW() WHERE id = $4",
            )
            .bind(banned)
            .bind(clean_reason)
            .bind(banned_at_opt)
            .bind(target_user_id)
            .execute(p)
            .await?;
        }
    }

    if banned {
        let _ = db_auth::delete_all_user_sessions(pool, target_user_id).await;
    }
    Ok(())
}

pub async fn set_user_admin_role(
    pool: &DbPool,
    target_user_id: Uuid,
    is_admin: bool,
) -> Result<(), RepoError> {
    let now_str = Utc::now().to_rfc3339();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query("UPDATE users SET is_admin = ?, updated_at = ? WHERE id = ?")
                .bind(if is_admin { 1_i64 } else { 0_i64 })
                .bind(&now_str)
                .bind(target_user_id.to_string())
                .execute(s)
                .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query("UPDATE users SET is_admin = $1, updated_at = NOW() WHERE id = $2")
                .bind(is_admin)
                .bind(target_user_id)
                .execute(p)
                .await?;
        }
    }
    Ok(())
}

pub struct DeletedCommentMeta {
    pub user_id: Uuid,
    pub username: String,
    pub project_slug: String,
    pub project_title: String,
    pub body_preview: String,
}

pub async fn delete_comment_by_admin(
    pool: &DbPool,
    comment_id: Uuid,
) -> Result<Option<DeletedCommentMeta>, RepoError> {
    #[derive(sqlx::FromRow)]
    struct CommentMetaRow {
        user_id: String,
        username: String,
        project_slug: String,
        project_title: String,
        body: String,
    }

    let meta_opt: Option<CommentMetaRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT c.user_id, u.username, p.slug AS project_slug, p.title AS project_title, c.body FROM comments c INNER JOIN users u ON u.id = c.user_id INNER JOIN projects p ON p.id = c.project_id WHERE c.id = ?",
        )
        .bind(comment_id.to_string())
        .fetch_optional(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT c.user_id::text AS user_id, u.username, p.slug AS project_slug, p.title AS project_title, c.body FROM comments c INNER JOIN users u ON u.id = c.user_id INNER JOIN projects p ON p.id = c.project_id WHERE c.id = $1",
        )
        .bind(comment_id)
        .fetch_optional(p)
        .await?,
    };

    let Some(meta) = meta_opt else {
        return Ok(None);
    };

    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query("DELETE FROM comments WHERE id = ? OR parent_id = ?")
                .bind(comment_id.to_string())
                .bind(comment_id.to_string())
                .execute(s)
                .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query("DELETE FROM comments WHERE id = $1 OR parent_id = $1")
                .bind(comment_id)
                .execute(p)
                .await?;
        }
    }

    Ok(Some(DeletedCommentMeta {
        user_id: Uuid::parse_str(&meta.user_id)?,
        username: meta.username,
        project_slug: meta.project_slug,
        project_title: meta.project_title,
        body_preview: meta.body.chars().take(120).collect(),
    }))
}

fn mask_email(email: &str) -> String {
    let trimmed = email.trim();
    let Some((local, domain)) = trimmed.split_once('@') else {
        return "***".to_string();
    };
    let mut chars = local.chars();
    let first = chars.next().unwrap_or('*');
    let last_opt = chars.last();
    match last_opt {
        Some(last) if local.chars().count() > 2 => format!("{first}***{last}@{domain}"),
        _ => format!("{first}***@{domain}"),
    }
}

pub async fn build_admin_overview(
    repo: &dyn ProjectRepository,
    viewer_is_root: bool,
) -> Result<AdminOverviewResponse, RepoError> {
    let pool = repo.db_pool();
    let now = Utc::now();

    let all_projects = repo.list_projects().await?;
    let mut project_items = Vec::with_capacity(all_projects.len());
    let mut total_chapters: i64 = 0;

    for proj in all_projects {
        let chapters = repo.list_chapters(proj.id).await?;
        total_chapters += chapters.len() as i64;
        let comments_count: i64 = match &pool {
            DbPool::Sqlite(s) => {
                sqlx::query_scalar("SELECT COUNT(*) FROM comments WHERE project_id = ?")
                    .bind(proj.id.to_string())
                    .fetch_one(s)
                    .await?
            }
            DbPool::Postgres(p) => {
                sqlx::query_scalar(
                    "SELECT COUNT(*)::bigint FROM comments WHERE project_id = $1",
                )
                .bind(proj.id)
                .fetch_one(p)
                .await?
            }
        };
        project_items.push(AdminProjectItemDto {
            project: proj,
            chapters,
            comments_count,
        });
    }

    #[derive(sqlx::FromRow)]
    struct RawAdminUserRow {
        id: String,
        username: String,
        email: String,
        display_name: String,
        avatar_url: Option<String>,
        is_admin: i64,
        is_root: i64,
        is_banned: i64,
        ban_reason: String,
        banned_at: Option<String>,
        projects_count: i64,
        comments_count: i64,
        active_sessions_count: i64,
        created_at: String,
    }

    let raw_users: Vec<RawAdminUserRow> = match &pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT u.id, u.username, u.email, u.display_name, u.avatar_url, u.is_admin, COALESCE(u.is_root, 0) AS is_root, COALESCE(u.is_banned, 0) AS is_banned, COALESCE(u.ban_reason, '') AS ban_reason, u.banned_at, (SELECT COUNT(*) FROM projects p WHERE p.author_id = u.id) AS projects_count, (SELECT COUNT(*) FROM comments c WHERE c.user_id = u.id) AS comments_count, (SELECT COUNT(*) FROM auth_sessions s WHERE s.user_id = u.id AND s.expires_at > ?) AS active_sessions_count, u.created_at FROM users u ORDER BY COALESCE(u.is_root, 0) DESC, u.is_admin DESC, u.created_at DESC LIMIT 250",
        )
        .bind(now.to_rfc3339())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT u.id::text AS id, u.username, u.email, u.display_name, u.avatar_url, CASE WHEN u.is_admin THEN 1::bigint ELSE 0::bigint END AS is_admin, CASE WHEN COALESCE(u.is_root, FALSE) THEN 1::bigint ELSE 0::bigint END AS is_root, CASE WHEN COALESCE(u.is_banned, FALSE) THEN 1::bigint ELSE 0::bigint END AS is_banned, COALESCE(u.ban_reason, '') AS ban_reason, CASE WHEN u.banned_at IS NOT NULL THEN to_char(u.banned_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') ELSE NULL END AS banned_at, (SELECT COUNT(*)::bigint FROM projects p WHERE p.author_id = u.id) AS projects_count, (SELECT COUNT(*)::bigint FROM comments c WHERE c.user_id = u.id) AS comments_count, (SELECT COUNT(*)::bigint FROM auth_sessions s WHERE s.user_id = u.id AND s.expires_at > $1) AS active_sessions_count, to_char(u.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at FROM users u ORDER BY COALESCE(u.is_root, FALSE) DESC, u.is_admin DESC, u.created_at DESC LIMIT 250",
        )
        .bind(now)
        .fetch_all(p)
        .await?,
    };

    let mut users = Vec::with_capacity(raw_users.len());
    for r in raw_users {
        users.push(AdminUserRowDto {
            id: Uuid::parse_str(&r.id)?,
            username: r.username,
            email: if viewer_is_root {
                r.email
            } else {
                mask_email(&r.email)
            },
            display_name: r.display_name,
            avatar_url: r.avatar_url,
            is_admin: r.is_admin != 0,
            is_root: r.is_root != 0,
            is_banned: r.is_banned != 0,
            ban_reason: r.ban_reason,
            banned_at: r
                .banned_at
                .as_deref()
                .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                .map(|d| d.with_timezone(&Utc)),
            projects_count: r.projects_count,
            comments_count: r.comments_count,
            active_sessions_count: r.active_sessions_count,
            created_at: DateTime::parse_from_rfc3339(&r.created_at)?.with_timezone(&Utc),
        });
    }

    #[derive(sqlx::FromRow)]
    struct RawCommentRow {
        id: String,
        project_slug: String,
        project_title: String,
        chapter_slug: Option<String>,
        user_id: String,
        username: String,
        display_name: String,
        body: String,
        created_at: String,
    }

    let raw_comments: Vec<RawCommentRow> = match &pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT c.id, p.slug AS project_slug, p.title AS project_title, c.chapter_slug, c.user_id, u.username, u.display_name, c.body, c.created_at FROM comments c INNER JOIN projects p ON p.id = c.project_id INNER JOIN users u ON u.id = c.user_id ORDER BY c.created_at DESC LIMIT 60",
        )
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT c.id::text AS id, p.slug AS project_slug, p.title AS project_title, c.chapter_slug, c.user_id::text AS user_id, u.username, u.display_name, c.body, to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at FROM comments c INNER JOIN projects p ON p.id = c.project_id INNER JOIN users u ON u.id = c.user_id ORDER BY c.created_at DESC LIMIT 60",
        )
        .fetch_all(p)
        .await?,
    };

    let mut recent_comments = Vec::with_capacity(raw_comments.len());
    for r in raw_comments {
        recent_comments.push(AdminCommentItemDto {
            id: Uuid::parse_str(&r.id)?,
            project_slug: r.project_slug,
            project_title: r.project_title,
            chapter_slug: r.chapter_slug,
            user_id: Uuid::parse_str(&r.user_id)?,
            username: r.username,
            display_name: r.display_name,
            body: r.body,
            created_at: DateTime::parse_from_rfc3339(&r.created_at)?.with_timezone(&Utc),
        });
    }

    #[derive(sqlx::FromRow)]
    struct RawAuditRow {
        id: String,
        admin_user_id: String,
        admin_username: String,
        action_type: String,
        target_type: String,
        target_id: String,
        target_label: String,
        reason: String,
        created_at: String,
    }

    let raw_logs: Vec<RawAuditRow> = match &pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT id, admin_user_id, admin_username, action_type, target_type, target_id, target_label, reason, created_at FROM admin_audit_logs ORDER BY created_at DESC LIMIT 100",
        )
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT id::text AS id, admin_user_id::text AS admin_user_id, admin_username, action_type, target_type, target_id, target_label, reason, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at FROM admin_audit_logs ORDER BY created_at DESC LIMIT 100",
        )
        .fetch_all(p)
        .await?,
    };

    let mut audit_logs = Vec::with_capacity(raw_logs.len());
    for r in raw_logs {
        audit_logs.push(AdminAuditLogDto {
            id: Uuid::parse_str(&r.id)?,
            admin_user_id: Uuid::parse_str(&r.admin_user_id)?,
            admin_username: r.admin_username,
            action_type: r.action_type,
            target_type: r.target_type,
            target_id: r.target_id,
            target_label: r.target_label,
            reason: r.reason,
            created_at: DateTime::parse_from_rfc3339(&r.created_at)?.with_timezone(&Utc),
        });
    }

    let reports = db_community::list_content_reports(&pool).await?;
    let mut tickets = db_community::list_all_support_tickets(&pool).await?;
    if !viewer_is_root {
        for tk in &mut tickets {
            if !tk.contact_email.is_empty() {
                tk.contact_email = mask_email(&tk.contact_email);
            }
        }
    }

    let comments_total: i64 = match &pool {
        DbPool::Sqlite(s) => sqlx::query_scalar("SELECT COUNT(*) FROM comments")
            .fetch_one(s)
            .await?,
        DbPool::Postgres(p) => sqlx::query_scalar("SELECT COUNT(*)::bigint FROM comments")
            .fetch_one(p)
            .await?,
    };

    let active_sessions_count: i64 = match &pool {
        DbPool::Sqlite(s) => {
            sqlx::query_scalar("SELECT COUNT(*) FROM auth_sessions WHERE expires_at > ?")
                .bind(now.to_rfc3339())
                .fetch_one(s)
                .await?
        }
        DbPool::Postgres(p) => {
            sqlx::query_scalar("SELECT COUNT(*)::bigint FROM auth_sessions WHERE expires_at > $1")
                .bind(now)
                .fetch_one(p)
                .await?
        }
    };

    let stats = AdminKpiStats {
        users_count: users.len() as i64,
        banned_users_count: users.iter().filter(|u| u.is_banned).count() as i64,
        admins_count: users.iter().filter(|u| u.is_admin).count() as i64,
        projects_count: project_items.len() as i64,
        published_projects_count: project_items
            .iter()
            .filter(|p| p.project.is_published)
            .count() as i64,
        chapters_count: total_chapters,
        comments_count: comments_total,
        open_reports_count: reports.iter().filter(|r| r.status == "open").count() as i64,
        open_tickets_count: tickets.iter().filter(|t| t.status == "open").count() as i64,
        active_sessions_count,
    };

    Ok(AdminOverviewResponse {
        stats,
        projects: project_items,
        users,
        recent_comments,
        reports,
        tickets,
        audit_logs,
    })
}
