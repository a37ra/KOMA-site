use chrono::{DateTime, Utc};
use koma_core::EdgeTrigger;
use std::collections::{BTreeMap, BTreeSet};
use uuid::Uuid;

use crate::db_auth;
use crate::db_reader;
use crate::models::{
    AnalyticsSummaryResponse, ChoiceStatItem, CommentDto, ContentReportDto, LibraryEntryDto,
    ProjectViewerState, SceneFunnelItem, SceneIssueReportDto, SupportTicketDto, UserPublic,
};
use crate::repo::{ChapterRecord, DbPool, ProjectRecord, RepoError};

pub async fn is_project_liked(
    pool: &DbPool,
    user_id: Uuid,
    project_id: Uuid,
) -> Result<bool, RepoError> {
    let c: i64 = match pool {
        DbPool::Sqlite(s) => sqlx::query_scalar(
            "SELECT COUNT(*) FROM project_likes WHERE user_id = ? AND project_id = ?",
        )
        .bind(user_id.to_string())
        .bind(project_id.to_string())
        .fetch_one(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_scalar(
            "SELECT COUNT(*) FROM project_likes WHERE user_id = $1 AND project_id = $2",
        )
        .bind(user_id)
        .bind(project_id)
        .fetch_one(p)
        .await?,
    };
    Ok(c > 0)
}

pub async fn toggle_project_like(
    pool: &DbPool,
    user_id: Uuid,
    project_id: Uuid,
) -> Result<(bool, i64), RepoError> {
    let liked = if is_project_liked(pool, user_id, project_id).await? {
        match pool {
            DbPool::Sqlite(s) => {
                sqlx::query("DELETE FROM project_likes WHERE user_id = ? AND project_id = ?")
                    .bind(user_id.to_string())
                    .bind(project_id.to_string())
                    .execute(s)
                    .await?;
            }
            DbPool::Postgres(p) => {
                sqlx::query("DELETE FROM project_likes WHERE user_id = $1 AND project_id = $2")
                    .bind(user_id)
                    .bind(project_id)
                    .execute(p)
                    .await?;
            }
        }
        false
    } else {
        let now_str = Utc::now().to_rfc3339();
        match pool {
            DbPool::Sqlite(s) => {
                sqlx::query(
                    "INSERT INTO project_likes (user_id, project_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
                )
                .bind(user_id.to_string())
                .bind(project_id.to_string())
                .bind(&now_str)
                .execute(s)
                .await?;
            }
            DbPool::Postgres(p) => {
                sqlx::query(
                    "INSERT INTO project_likes (user_id, project_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
                )
                .bind(user_id)
                .bind(project_id)
                .execute(p)
                .await?;
            }
        }
        db_reader::grant_achievement(pool, user_id, "patron_heart").await?;
        true
    };

    let count: i64 = match pool {
        DbPool::Sqlite(s) => {
            let cnt: i64 =
                sqlx::query_scalar("SELECT COUNT(*) FROM project_likes WHERE project_id = ?")
                    .bind(project_id.to_string())
                    .fetch_one(s)
                    .await?;
            sqlx::query("UPDATE projects SET likes_count = ? WHERE id = ?")
                .bind(cnt)
                .bind(project_id.to_string())
                .execute(s)
                .await?;
            cnt
        }
        DbPool::Postgres(p) => {
            let cnt: i64 =
                sqlx::query_scalar("SELECT COUNT(*) FROM project_likes WHERE project_id = $1")
                    .bind(project_id)
                    .fetch_one(p)
                    .await?;
            sqlx::query("UPDATE projects SET likes_count = $1 WHERE id = $2")
                .bind(cnt as i32)
                .bind(project_id)
                .execute(p)
                .await?;
            cnt
        }
    };

    Ok((liked, count))
}

pub async fn upsert_library_entry(
    pool: &DbPool,
    user_id: Uuid,
    project_id: Uuid,
    shelf: &str,
    is_favorite: bool,
) -> Result<(), RepoError> {
    let now_str = Utc::now().to_rfc3339();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO library_entries (user_id, project_id, shelf, is_favorite, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id, project_id) DO UPDATE SET shelf = excluded.shelf, is_favorite = excluded.is_favorite, updated_at = excluded.updated_at",
            )
            .bind(user_id.to_string())
            .bind(project_id.to_string())
            .bind(shelf)
            .bind(if is_favorite { 1_i64 } else { 0_i64 })
            .bind(&now_str)
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO library_entries (user_id, project_id, shelf, is_favorite, updated_at) VALUES ($1, $2, $3, $4, NOW()) ON CONFLICT (user_id, project_id) DO UPDATE SET shelf = EXCLUDED.shelf, is_favorite = EXCLUDED.is_favorite, updated_at = NOW()",
            )
            .bind(user_id)
            .bind(project_id)
            .bind(shelf)
            .bind(is_favorite)
            .execute(p)
            .await?;
        }
    }

    let shelf_count: i64 = match pool {
        DbPool::Sqlite(s) => sqlx::query_scalar(
            "SELECT COUNT(*) FROM library_entries WHERE user_id = ? AND (shelf != 'none' OR is_favorite = 1)",
        )
        .bind(user_id.to_string())
        .fetch_one(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_scalar(
            "SELECT COUNT(*) FROM library_entries WHERE user_id = $1 AND (shelf != 'none' OR is_favorite = TRUE)",
        )
        .bind(user_id)
        .fetch_one(p)
        .await?,
    };
    if shelf_count >= 3 {
        db_reader::grant_achievement(pool, user_id, "curator").await?;
    }
    Ok(())
}

pub async fn count_project_bookmarks(pool: &DbPool, project_id: Uuid) -> Result<i64, RepoError> {
    let c: i64 = match pool {
        DbPool::Sqlite(s) => sqlx::query_scalar(
            "SELECT COUNT(*) FROM library_entries WHERE project_id = ? AND (shelf != 'none' OR is_favorite = 1)",
        )
        .bind(project_id.to_string())
        .fetch_one(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_scalar(
            "SELECT COUNT(*) FROM library_entries WHERE project_id = $1 AND (shelf != 'none' OR is_favorite = TRUE)",
        )
        .bind(project_id)
        .fetch_one(p)
        .await?,
    };
    Ok(c)
}

pub async fn auto_sync_shelf_on_progress(
    pool: &DbPool,
    user_id: Uuid,
    project_id: Uuid,
    is_ending: bool,
) -> Result<(), RepoError> {
    let existing: Option<TextShelfStateRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT shelf, is_favorite FROM library_entries WHERE user_id = ? AND project_id = ?",
        )
        .bind(user_id.to_string())
        .bind(project_id.to_string())
        .fetch_optional(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT shelf, CASE WHEN is_favorite THEN 1::bigint ELSE 0::bigint END AS is_favorite FROM library_entries WHERE user_id = $1 AND project_id = $2",
        )
        .bind(user_id)
        .bind(project_id)
        .fetch_optional(p)
        .await?,
    };

    let (curr_shelf, curr_fav) = existing
        .map(|r| (r.shelf, r.is_favorite != 0))
        .unwrap_or_else(|| ("none".to_string(), false));

    let next_shelf = if is_ending {
        if matches!(curr_shelf.as_str(), "none" | "reading" | "planned") {
            Some("completed")
        } else {
            None
        }
    } else if matches!(curr_shelf.as_str(), "none" | "planned") {
        Some("reading")
    } else {
        None
    };

    if let Some(target) = next_shelf {
        upsert_library_entry(pool, user_id, project_id, target, curr_fav).await?;
    }
    Ok(())
}

#[derive(sqlx::FromRow)]
struct TextShelfStateRow {
    shelf: String,
    is_favorite: i64,
}

pub async fn get_project_viewer_state(
    pool: &DbPool,
    user: Option<&UserPublic>,
    project: &ProjectRecord,
) -> Result<ProjectViewerState, RepoError> {
    let Some(u) = user else {
        return Ok(ProjectViewerState {
            liked: false,
            shelf: "none".to_string(),
            is_favorite: false,
            is_following_author: false,
            can_manage: false,
            progress: None,
            unlocked_ending_ids: Vec::new(),
        });
    };

    let liked = is_project_liked(pool, u.id, project.id).await?;

    let shelf_row: Option<TextShelfStateRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT shelf, is_favorite FROM library_entries WHERE user_id = ? AND project_id = ?",
        )
        .bind(u.id.to_string())
        .bind(project.id.to_string())
        .fetch_optional(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT shelf, CASE WHEN is_favorite THEN 1::bigint ELSE 0::bigint END AS is_favorite FROM library_entries WHERE user_id = $1 AND project_id = $2",
        )
        .bind(u.id)
        .bind(project.id)
        .fetch_optional(p)
        .await?,
    };

    let (shelf, is_favorite) = shelf_row
        .map(|r| (r.shelf, r.is_favorite != 0))
        .unwrap_or_else(|| ("none".to_string(), false));

    let is_following_author = if let Some(aid) = project.author_id {
        db_auth::is_following_author(pool, u.id, aid).await?
    } else {
        false
    };

    let can_manage = u.is_admin || project.author_id == Some(u.id);
    let progress = db_reader::get_reading_progress(pool, u.id, project.id, &project.slug).await?;
    let unlocked_ending_ids =
        db_reader::list_project_unlocked_endings(pool, u.id, project.id).await?;

    Ok(ProjectViewerState {
        liked,
        shelf,
        is_favorite,
        is_following_author,
        can_manage,
        progress,
        unlocked_ending_ids,
    })
}

#[derive(sqlx::FromRow)]
struct TextLibraryRow {
    project_id: String,
    project_slug: String,
    project_title: String,
    author_name: String,
    primary_format: String,
    age_rating: String,
    views_count: i64,
    cover_url: Option<String>,
    cover_thumbhash: Option<String>,
    shelf: String,
    is_favorite: i64,
    updated_at: String,
}

pub async fn list_profile_library(
    pool: &DbPool,
    user_id: Uuid,
    include_unpublished: bool,
) -> Result<Vec<LibraryEntryDto>, RepoError> {
    let rows: Vec<TextLibraryRow> = match pool {
        DbPool::Sqlite(s) => {
            let sql = if include_unpublished {
                "SELECT p.id AS project_id, p.slug AS project_slug, p.title AS project_title, p.author_name, p.primary_format, p.age_rating, p.views_count, p.cover_url, p.cover_thumbhash, l.shelf, l.is_favorite, l.updated_at FROM library_entries l INNER JOIN projects p ON p.id = l.project_id WHERE l.user_id = ? AND (l.shelf != 'none' OR l.is_favorite = 1) ORDER BY l.updated_at DESC"
            } else {
                "SELECT p.id AS project_id, p.slug AS project_slug, p.title AS project_title, p.author_name, p.primary_format, p.age_rating, p.views_count, p.cover_url, p.cover_thumbhash, l.shelf, l.is_favorite, l.updated_at FROM library_entries l INNER JOIN projects p ON p.id = l.project_id WHERE l.user_id = ? AND p.is_published = 1 AND (l.shelf != 'none' OR l.is_favorite = 1) ORDER BY l.updated_at DESC"
            };
            sqlx::query_as(sql)
                .bind(user_id.to_string())
                .fetch_all(s)
                .await?
        }
        DbPool::Postgres(p) => {
            let sql = if include_unpublished {
                "SELECT p.id::text AS project_id, p.slug AS project_slug, p.title AS project_title, p.author_name, p.primary_format, p.age_rating, p.views_count::bigint AS views_count, p.cover_url, p.cover_thumbhash, l.shelf, CASE WHEN l.is_favorite THEN 1::bigint ELSE 0::bigint END AS is_favorite, to_char(l.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS updated_at FROM library_entries l INNER JOIN projects p ON p.id = l.project_id WHERE l.user_id = $1 AND (l.shelf != 'none' OR l.is_favorite = TRUE) ORDER BY l.updated_at DESC"
            } else {
                "SELECT p.id::text AS project_id, p.slug AS project_slug, p.title AS project_title, p.author_name, p.primary_format, p.age_rating, p.views_count::bigint AS views_count, p.cover_url, p.cover_thumbhash, l.shelf, CASE WHEN l.is_favorite THEN 1::bigint ELSE 0::bigint END AS is_favorite, to_char(l.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS updated_at FROM library_entries l INNER JOIN projects p ON p.id = l.project_id WHERE l.user_id = $1 AND p.is_published = TRUE AND (l.shelf != 'none' OR l.is_favorite = TRUE) ORDER BY l.updated_at DESC"
            };
            sqlx::query_as(sql)
                .bind(user_id)
                .fetch_all(p)
                .await?
        }
    };

    let jam_badges = crate::db_incubator::load_project_jam_badges(pool)
        .await
        .unwrap_or_default();

    let mut endings_by_proj: std::collections::HashMap<Uuid, usize> =
        std::collections::HashMap::new();
    match pool {
        DbPool::Sqlite(s) => {
            let erows: Vec<(String, i64)> = sqlx::query_as(
                "SELECT project_id, COUNT(*) FROM unlocked_endings WHERE user_id = ? GROUP BY project_id",
            )
            .bind(user_id.to_string())
            .fetch_all(s)
            .await
            .unwrap_or_default();
            for (pid_str, cnt) in erows {
                if let Ok(pid) = Uuid::parse_str(&pid_str) {
                    endings_by_proj.insert(pid, cnt.max(0) as usize);
                }
            }
        }
        DbPool::Postgres(p) => {
            let erows: Vec<(Uuid, i64)> = sqlx::query_as(
                "SELECT project_id, COUNT(*)::bigint FROM unlocked_endings WHERE user_id = $1 GROUP BY project_id",
            )
            .bind(user_id)
            .fetch_all(p)
            .await
            .unwrap_or_default();
            for (pid, cnt) in erows {
                endings_by_proj.insert(pid, cnt.max(0) as usize);
            }
        }
    }

    rows.into_iter()
        .map(|r| {
            let pid = Uuid::parse_str(&r.project_id)?;
            Ok(LibraryEntryDto {
                project_id: pid,
                project_slug: r.project_slug,
                project_title: r.project_title,
                author_name: r.author_name,
                primary_format: serde_json::from_str(&format!("\"{}\"", r.primary_format))?,
                age_rating: r.age_rating,
                cover_url: r.cover_url,
                cover_thumbhash: r.cover_thumbhash,
                jam_badge: jam_badges.get(&pid).cloned(),
                is_early_reader: r.views_count <= 120,
                unlocked_endings_count: endings_by_proj.get(&pid).copied().unwrap_or(0),
                shelf: r.shelf,
                is_favorite: r.is_favorite != 0,
                updated_at: DateTime::parse_from_rfc3339(&r.updated_at)?.with_timezone(&Utc),
            })
        })
        .collect()
}

#[derive(sqlx::FromRow)]
struct TextCommentRow {
    id: String,
    project_id: String,
    user_id: String,
    username: String,
    display_name: String,
    avatar_url: Option<String>,
    chapter_slug: Option<String>,
    branch_node_id: Option<String>,
    branch_label: Option<String>,
    parent_id: Option<String>,
    body: String,
    is_spoiler: i64,
    likes_count: i64,
    dislikes_count: i64,
    created_at: String,
}

pub async fn list_comments(
    pool: &DbPool,
    project: &ProjectRecord,
    chapter_slug: Option<&str>,
    branch_node_id: Option<&str>,
    viewer_id: Option<Uuid>,
) -> Result<Vec<CommentDto>, RepoError> {
    let rows: Vec<TextCommentRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT c.id, c.project_id, c.user_id, u.username, u.display_name, u.avatar_url, c.chapter_slug, c.branch_node_id, c.branch_label, c.parent_id, c.body, c.is_spoiler, (SELECT COUNT(*) FROM comment_votes cv WHERE cv.comment_id = c.id AND cv.vote = 1) AS likes_count, (SELECT COUNT(*) FROM comment_votes cv WHERE cv.comment_id = c.id AND cv.vote = -1) AS dislikes_count, c.created_at FROM comments c INNER JOIN users u ON u.id = c.user_id WHERE c.project_id = ? ORDER BY c.created_at DESC",
        )
        .bind(project.id.to_string())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT c.id::text AS id, c.project_id::text AS project_id, c.user_id::text AS user_id, u.username, u.display_name, u.avatar_url, c.chapter_slug, c.branch_node_id, c.branch_label, c.parent_id::text AS parent_id, c.body, CASE WHEN c.is_spoiler THEN 1::bigint ELSE 0::bigint END AS is_spoiler, (SELECT COUNT(*)::bigint FROM comment_votes cv WHERE cv.comment_id = c.id AND cv.vote = 1) AS likes_count, (SELECT COUNT(*)::bigint FROM comment_votes cv WHERE cv.comment_id = c.id AND cv.vote = -1) AS dislikes_count, to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at FROM comments c INNER JOIN users u ON u.id = c.user_id WHERE c.project_id = $1 ORDER BY c.created_at DESC",
        )
        .bind(project.id)
        .fetch_all(p)
        .await?,
    };

    let mut viewer_votes = std::collections::HashMap::<String, i32>::new();
    if let Some(vid) = viewer_id {
        #[derive(sqlx::FromRow)]
        struct VotePair {
            comment_id: String,
            vote: i64,
        }
        let pairs: Vec<VotePair> = match pool {
            DbPool::Sqlite(s) => sqlx::query_as(
                "SELECT cv.comment_id, cv.vote FROM comment_votes cv INNER JOIN comments c ON c.id = cv.comment_id WHERE c.project_id = ? AND cv.user_id = ?",
            )
            .bind(project.id.to_string())
            .bind(vid.to_string())
            .fetch_all(s)
            .await?,
            DbPool::Postgres(p) => sqlx::query_as(
                "SELECT cv.comment_id::text AS comment_id, cv.vote::bigint AS vote FROM comment_votes cv INNER JOIN comments c ON c.id = cv.comment_id WHERE c.project_id = $1 AND cv.user_id = $2",
            )
            .bind(project.id)
            .bind(vid)
            .fetch_all(p)
            .await?,
        };
        for vp in pairs {
            viewer_votes.insert(vp.comment_id, vp.vote as i32);
        }
    }

    let mut out = Vec::new();
    for r in rows {
        if let Some(ch_filter) = chapter_slug {
            if r.chapter_slug.as_deref() != Some(ch_filter) {
                continue;
            }
        }
        if let Some(br_filter) = branch_node_id {
            if r.branch_node_id.as_deref() != Some(br_filter) {
                continue;
            }
        }
        let cid = Uuid::parse_str(&r.id)?;
        let uid = Uuid::parse_str(&r.user_id)?;
        let viewer_vote = viewer_votes.get(&r.id).copied().unwrap_or(0);
        out.push(CommentDto {
            id: cid,
            project_id: Uuid::parse_str(&r.project_id)?,
            user_id: uid,
            username: r.username,
            display_name: r.display_name,
            avatar_url: r.avatar_url,
            is_project_author: project.author_id == Some(uid),
            chapter_slug: r.chapter_slug,
            branch_node_id: r.branch_node_id,
            branch_label: r.branch_label,
            parent_id: r.parent_id.as_deref().map(Uuid::parse_str).transpose()?,
            body: r.body,
            is_spoiler: r.is_spoiler != 0,
            likes_count: r.likes_count,
            dislikes_count: r.dislikes_count,
            viewer_vote,
            created_at: DateTime::parse_from_rfc3339(&r.created_at)?.with_timezone(&Utc),
        });
    }
    Ok(out)
}

#[allow(clippy::too_many_arguments)]
pub async fn create_comment(
    pool: &DbPool,
    project: &ProjectRecord,
    user: &UserPublic,
    chapter_slug: Option<String>,
    branch_node_id: Option<String>,
    branch_label: Option<String>,
    parent_id: Option<Uuid>,
    body: String,
    is_spoiler: bool,
) -> Result<CommentDto, RepoError> {
    let id = Uuid::new_v4();
    let now = Utc::now();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO comments (id, project_id, user_id, chapter_slug, branch_node_id, branch_label, parent_id, body, is_spoiler, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(id.to_string())
            .bind(project.id.to_string())
            .bind(user.id.to_string())
            .bind(&chapter_slug)
            .bind(&branch_node_id)
            .bind(&branch_label)
            .bind(parent_id.map(|u| u.to_string()))
            .bind(&body)
            .bind(if is_spoiler { 1_i64 } else { 0_i64 })
            .bind(now.to_rfc3339())
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO comments (id, project_id, user_id, chapter_slug, branch_node_id, branch_label, parent_id, body, is_spoiler) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
            )
            .bind(id)
            .bind(project.id)
            .bind(user.id)
            .bind(&chapter_slug)
            .bind(&branch_node_id)
            .bind(&branch_label)
            .bind(parent_id)
            .bind(&body)
            .bind(is_spoiler)
            .execute(p)
            .await?;
        }
    }

    db_reader::grant_achievement(pool, user.id, "community_voice").await?;

    Ok(CommentDto {
        id,
        project_id: project.id,
        user_id: user.id,
        username: user.username.clone(),
        display_name: user.display_name.clone(),
        avatar_url: user.avatar_url.clone(),
        is_project_author: project.author_id == Some(user.id),
        chapter_slug,
        branch_node_id,
        branch_label,
        parent_id,
        body,
        is_spoiler,
        likes_count: 0,
        dislikes_count: 0,
        viewer_vote: 0,
        created_at: now,
    })
}

pub async fn toggle_comment_vote(
    pool: &DbPool,
    comment_id: Uuid,
    user_id: Uuid,
    vote: i32,
) -> Result<Option<(i64, i64, i32)>, RepoError> {
    let exists: Option<String> = match pool {
        DbPool::Sqlite(s) => sqlx::query_scalar("SELECT id FROM comments WHERE id = ?")
            .bind(comment_id.to_string())
            .fetch_optional(s)
            .await?,
        DbPool::Postgres(p) => sqlx::query_scalar("SELECT id::text FROM comments WHERE id = $1")
            .bind(comment_id)
            .fetch_optional(p)
            .await?,
    };
    if exists.is_none() {
        return Ok(None);
    }

    let prev_vote: Option<i64> = match pool {
        DbPool::Sqlite(s) => sqlx::query_scalar(
            "SELECT vote FROM comment_votes WHERE comment_id = ? AND user_id = ?",
        )
        .bind(comment_id.to_string())
        .bind(user_id.to_string())
        .fetch_optional(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_scalar(
            "SELECT vote::bigint FROM comment_votes WHERE comment_id = $1 AND user_id = $2",
        )
        .bind(comment_id)
        .bind(user_id)
        .fetch_optional(p)
        .await?,
    };

    let now_str = Utc::now().to_rfc3339();
    let next_vote = if prev_vote == Some(vote as i64) {
        match pool {
            DbPool::Sqlite(s) => {
                sqlx::query("DELETE FROM comment_votes WHERE comment_id = ? AND user_id = ?")
                    .bind(comment_id.to_string())
                    .bind(user_id.to_string())
                    .execute(s)
                    .await?;
            }
            DbPool::Postgres(p) => {
                sqlx::query("DELETE FROM comment_votes WHERE comment_id = $1 AND user_id = $2")
                    .bind(comment_id)
                    .bind(user_id)
                    .execute(p)
                    .await?;
            }
        }
        0
    } else {
        match pool {
            DbPool::Sqlite(s) => {
                sqlx::query(
                    "INSERT INTO comment_votes (comment_id, user_id, vote, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(comment_id, user_id) DO UPDATE SET vote = excluded.vote, created_at = excluded.created_at",
                )
                .bind(comment_id.to_string())
                .bind(user_id.to_string())
                .bind(vote as i64)
                .bind(&now_str)
                .execute(s)
                .await?;
            }
            DbPool::Postgres(p) => {
                sqlx::query(
                    "INSERT INTO comment_votes (comment_id, user_id, vote) VALUES ($1, $2, $3) ON CONFLICT (comment_id, user_id) DO UPDATE SET vote = EXCLUDED.vote, created_at = NOW()",
                )
                .bind(comment_id)
                .bind(user_id)
                .bind(vote as i16)
                .execute(p)
                .await?;
            }
        }
        vote
    };

    let (likes_count, dislikes_count): (i64, i64) = match pool {
        DbPool::Sqlite(s) => {
            let l: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM comment_votes WHERE comment_id = ? AND vote = 1",
            )
            .bind(comment_id.to_string())
            .fetch_one(s)
            .await?;
            let d: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM comment_votes WHERE comment_id = ? AND vote = -1",
            )
            .bind(comment_id.to_string())
            .fetch_one(s)
            .await?;
            (l, d)
        }
        DbPool::Postgres(p) => {
            let l: i64 = sqlx::query_scalar(
                "SELECT COUNT(*)::bigint FROM comment_votes WHERE comment_id = $1 AND vote = 1",
            )
            .bind(comment_id)
            .fetch_one(p)
            .await?;
            let d: i64 = sqlx::query_scalar(
                "SELECT COUNT(*)::bigint FROM comment_votes WHERE comment_id = $1 AND vote = -1",
            )
            .bind(comment_id)
            .fetch_one(p)
            .await?;
            (l, d)
        }
    };

    Ok(Some((likes_count, dislikes_count, next_vote)))
}

pub async fn delete_comment(
    pool: &DbPool,
    comment_id: Uuid,
    project: &ProjectRecord,
    requester: &UserPublic,
) -> Result<bool, RepoError> {
    let owner_str: Option<String> = match pool {
        DbPool::Sqlite(s) => {
            sqlx::query_scalar("SELECT user_id FROM comments WHERE id = ? AND project_id = ?")
                .bind(comment_id.to_string())
                .bind(project.id.to_string())
                .fetch_optional(s)
                .await?
        }
        DbPool::Postgres(p) => {
            sqlx::query_scalar("SELECT user_id::text FROM comments WHERE id = $1 AND project_id = $2")
                .bind(comment_id)
                .bind(project.id)
                .fetch_optional(p)
                .await?
        }
    };

    let Some(owner_str) = owner_str else {
        return Ok(false);
    };
    let comment_owner = Uuid::parse_str(&owner_str)?;
    let allowed = requester.is_admin
        || requester.id == comment_owner
        || project.author_id == Some(requester.id);
    if !allowed {
        return Ok(false);
    }

    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query("DELETE FROM comments WHERE id = ?")
                .bind(comment_id.to_string())
                .execute(s)
                .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query("DELETE FROM comments WHERE id = $1")
                .bind(comment_id)
                .execute(p)
                .await?;
        }
    }
    Ok(true)
}

pub async fn create_issue_report(
    pool: &DbPool,
    project_id: Uuid,
    chapter_slug: &str,
    node_id: &str,
    reporter_user_id: Option<Uuid>,
    category: &str,
    description: &str,
) -> Result<Uuid, RepoError> {
    let id = Uuid::new_v4();
    let now_str = Utc::now().to_rfc3339();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO scene_issue_reports (id, project_id, chapter_slug, node_id, reporter_user_id, category, description, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)",
            )
            .bind(id.to_string())
            .bind(project_id.to_string())
            .bind(chapter_slug)
            .bind(node_id)
            .bind(reporter_user_id.map(|u| u.to_string()))
            .bind(category)
            .bind(description)
            .bind(&now_str)
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO scene_issue_reports (id, project_id, chapter_slug, node_id, reporter_user_id, category, description, status) VALUES ($1, $2, $3, $4, $5, $6, $7, 'open')",
            )
            .bind(id)
            .bind(project_id)
            .bind(chapter_slug)
            .bind(node_id)
            .bind(reporter_user_id)
            .bind(category)
            .bind(description)
            .execute(p)
            .await?;
        }
    }
    Ok(id)
}

#[derive(sqlx::FromRow)]
struct TextIssueRow {
    id: String,
    chapter_slug: String,
    node_id: String,
    reporter_username: Option<String>,
    category: String,
    description: String,
    status: String,
    created_at: String,
}

pub async fn list_issue_reports(
    pool: &DbPool,
    project_id: Uuid,
    project_slug: &str,
) -> Result<Vec<SceneIssueReportDto>, RepoError> {
    let rows: Vec<TextIssueRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT r.id, r.chapter_slug, r.node_id, u.username AS reporter_username, r.category, r.description, r.status, r.created_at FROM scene_issue_reports r LEFT JOIN users u ON u.id = r.reporter_user_id WHERE r.project_id = ? ORDER BY r.created_at DESC",
        )
        .bind(project_id.to_string())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT r.id::text AS id, r.chapter_slug, r.node_id, u.username AS reporter_username, r.category, r.description, r.status, to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at FROM scene_issue_reports r LEFT JOIN users u ON u.id = r.reporter_user_id WHERE r.project_id = $1 ORDER BY r.created_at DESC",
        )
        .bind(project_id)
        .fetch_all(p)
        .await?,
    };

    rows.into_iter()
        .map(|r| {
            Ok(SceneIssueReportDto {
                id: Uuid::parse_str(&r.id)?,
                project_slug: project_slug.to_string(),
                chapter_slug: r.chapter_slug,
                node_id: r.node_id,
                reporter_username: r.reporter_username,
                category: r.category,
                description: r.description,
                status: r.status,
                created_at: DateTime::parse_from_rfc3339(&r.created_at)?.with_timezone(&Utc),
            })
        })
        .collect()
}

pub async fn resolve_issue_report(
    pool: &DbPool,
    project_id: Uuid,
    report_id: Uuid,
) -> Result<(), RepoError> {
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "UPDATE scene_issue_reports SET status = 'resolved' WHERE id = ? AND project_id = ?",
            )
            .bind(report_id.to_string())
            .bind(project_id.to_string())
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "UPDATE scene_issue_reports SET status = 'resolved' WHERE id = $1 AND project_id = $2",
            )
            .bind(report_id)
            .bind(project_id)
            .execute(p)
            .await?;
        }
    }
    Ok(())
}

pub async fn record_analytics_event(
    pool: &DbPool,
    project_id: Uuid,
    chapter_slug: &str,
    session_key: &str,
    event_type: &str,
    node_id: &str,
    edge_id: Option<&str>,
    increment_view: bool,
) -> Result<(), RepoError> {
    let id = Uuid::new_v4();
    let now_str = Utc::now().to_rfc3339();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO analytics_events (id, project_id, chapter_slug, session_key, event_type, node_id, edge_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(id.to_string())
            .bind(project_id.to_string())
            .bind(chapter_slug)
            .bind(session_key)
            .bind(event_type)
            .bind(node_id)
            .bind(edge_id)
            .bind(&now_str)
            .execute(s)
            .await?;
            if increment_view {
                sqlx::query("UPDATE projects SET views_count = views_count + 1 WHERE id = ?")
                    .bind(project_id.to_string())
                    .execute(s)
                    .await?;
            }
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO analytics_events (id, project_id, chapter_slug, session_key, event_type, node_id, edge_id) VALUES ($1, $2, $3, $4, $5, $6, $7)",
            )
            .bind(id)
            .bind(project_id)
            .bind(chapter_slug)
            .bind(session_key)
            .bind(event_type)
            .bind(node_id)
            .bind(edge_id)
            .execute(p)
            .await?;
            if increment_view {
                sqlx::query("UPDATE projects SET views_count = views_count + 1 WHERE id = $1")
                    .bind(project_id)
                    .execute(p)
                    .await?;
            }
        }
    }
    Ok(())
}

#[derive(sqlx::FromRow)]
struct RawAnalyticsRow {
    session_key: String,
    event_type: String,
    node_id: String,
    edge_id: Option<String>,
}

pub async fn compute_chapter_analytics(
    pool: &DbPool,
    project: &ProjectRecord,
    chapter: &ChapterRecord,
) -> Result<AnalyticsSummaryResponse, RepoError> {
    let rows: Vec<RawAnalyticsRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT session_key, event_type, node_id, edge_id FROM analytics_events WHERE project_id = ? AND chapter_slug = ? ORDER BY created_at ASC",
        )
        .bind(project.id.to_string())
        .bind(&chapter.slug)
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT session_key, event_type, node_id, edge_id FROM analytics_events WHERE project_id = $1 AND chapter_slug = $2 ORDER BY created_at ASC",
        )
        .bind(project.id)
        .bind(&chapter.slug)
        .fetch_all(p)
        .await?,
    };

    let mut all_sessions = BTreeSet::new();
    let mut node_sessions: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
    let mut session_path: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let mut edge_picks: BTreeMap<String, usize> = BTreeMap::new();

    for r in rows {
        all_sessions.insert(r.session_key.clone());
        match r.event_type.as_str() {
            "scene_enter" => {
                node_sessions
                    .entry(r.node_id.clone())
                    .or_default()
                    .insert(r.session_key.clone());
                session_path
                    .entry(r.session_key)
                    .or_default()
                    .push(r.node_id);
            }
            "choice_pick" => {
                if let Some(eid) = r.edge_id {
                    *edge_picks.entry(eid).or_insert(0) += 1;
                }
            }
            _ => {}
        }
    }

    // For each session, the LAST scene in its path (if not an Ending) is where it dropped off
    let ending_ids: BTreeSet<&str> = chapter
        .story_graph
        .nodes
        .iter()
        .filter(|n| n.kind == koma_core::NodeKind::Ending)
        .map(|n| n.id.as_str())
        .collect();

    let mut dropoffs_at_node: BTreeMap<String, usize> = BTreeMap::new();
    for path in session_path.values() {
        if let Some(last_nid) = path.last() {
            if !ending_ids.contains(last_nid.as_str()) {
                *dropoffs_at_node.entry(last_nid.clone()).or_insert(0) += 1;
            }
        }
    }

    let scene_funnel: Vec<SceneFunnelItem> = chapter
        .story_graph
        .nodes
        .iter()
        .map(|n| {
            let entered = node_sessions.get(&n.id).map(|s| s.len()).unwrap_or(0);
            let dropoff = dropoffs_at_node.get(&n.id).copied().unwrap_or(0).min(entered);
            let continued = entered.saturating_sub(dropoff);
            let dropoff_percent = if entered > 0 {
                ((dropoff as f64 / entered as f64) * 1000.0).round() / 10.0
            } else {
                0.0
            };
            SceneFunnelItem {
                node_id: n.id.clone(),
                node_title: n.title.clone(),
                entered_sessions: entered,
                continued_sessions: continued,
                dropoff_sessions: dropoff,
                dropoff_percent,
            }
        })
        .collect();

    let mut total_by_from: BTreeMap<String, usize> = BTreeMap::new();
    for edge in &chapter.story_graph.edges {
        if matches!(edge.trigger, EdgeTrigger::Choice { .. }) {
            let picks = edge_picks.get(&edge.id).copied().unwrap_or(0);
            *total_by_from.entry(edge.from.clone()).or_insert(0) += picks;
        }
    }

    let choice_distribution: Vec<ChoiceStatItem> = chapter
        .story_graph
        .edges
        .iter()
        .filter_map(|edge| match &edge.trigger {
            EdgeTrigger::Choice { label, .. } => {
                let picks = edge_picks.get(&edge.id).copied().unwrap_or(0);
                let total = total_by_from.get(&edge.from).copied().unwrap_or(0);
                let percent = if total > 0 {
                    ((picks as f64 / total as f64) * 1000.0).round() / 10.0
                } else {
                    0.0
                };
                Some(ChoiceStatItem {
                    from_node_id: edge.from.clone(),
                    edge_id: edge.id.clone(),
                    label: label.clone(),
                    picks,
                    percent,
                })
            }
            _ => None,
        })
        .collect();

    Ok(AnalyticsSummaryResponse {
        total_sessions: all_sessions.len(),
        total_views: project.views_count,
        likes_count: project.likes_count,
        scene_funnel,
        choice_distribution,
    })
}

// ============================================================================
// Title Content Reports (Moderation Queue) & User Support Tickets
// ============================================================================

pub async fn create_content_report(
    pool: &DbPool,
    project: &ProjectRecord,
    reporter: Option<&UserPublic>,
    reason: &str,
    details: &str,
) -> Result<Uuid, RepoError> {
    let id = Uuid::new_v4();
    let now_str = Utc::now().to_rfc3339();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO content_reports (id, project_id, reporter_user_id, reason, details, status, moderator_note, created_at) VALUES (?, ?, ?, ?, ?, 'open', '', ?)",
            )
            .bind(id.to_string())
            .bind(project.id.to_string())
            .bind(reporter.map(|u| u.id.to_string()))
            .bind(reason)
            .bind(details)
            .bind(&now_str)
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO content_reports (id, project_id, reporter_user_id, reason, details, status, moderator_note) VALUES ($1, $2, $3, $4, $5, 'open', '')",
            )
            .bind(id)
            .bind(project.id)
            .bind(reporter.map(|u| u.id))
            .bind(reason)
            .bind(details)
            .execute(p)
            .await?;
        }
    }

    let sender_label = reporter
        .map(|u| format!("@{}", u.username))
        .unwrap_or_else(|| "гостя".to_string());
    let _ = db_auth::notify_all_admins(
        pool,
        "moderation_report",
        &format!("Жалоба на «{}»", project.title),
        &format!("От {sender_label}: {reason}"),
        "/author?tab=moderation",
    )
    .await;

    Ok(id)
}

#[derive(sqlx::FromRow)]
struct TextContentReportRow {
    id: String,
    project_id: String,
    project_slug: String,
    project_title: String,
    author_username: String,
    reporter_username: Option<String>,
    reason: String,
    details: String,
    status: String,
    moderator_note: String,
    created_at: String,
}

pub async fn list_content_reports(pool: &DbPool) -> Result<Vec<ContentReportDto>, RepoError> {
    let rows: Vec<TextContentReportRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT r.id, r.project_id, p.slug AS project_slug, p.title AS project_title, p.author_username, u.username AS reporter_username, r.reason, r.details, r.status, r.moderator_note, r.created_at FROM content_reports r INNER JOIN projects p ON p.id = r.project_id LEFT JOIN users u ON u.id = r.reporter_user_id ORDER BY CASE WHEN r.status = 'open' THEN 0 ELSE 1 END ASC, r.created_at DESC LIMIT 100",
        )
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT r.id::text AS id, r.project_id::text AS project_id, p.slug AS project_slug, p.title AS project_title, p.author_username, u.username AS reporter_username, r.reason, r.details, r.status, r.moderator_note, to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at FROM content_reports r INNER JOIN projects p ON p.id = r.project_id LEFT JOIN users u ON u.id = r.reporter_user_id ORDER BY CASE WHEN r.status = 'open' THEN 0 ELSE 1 END ASC, r.created_at DESC LIMIT 100",
        )
        .fetch_all(p)
        .await?,
    };

    rows.into_iter()
        .map(|r| {
            Ok(ContentReportDto {
                id: Uuid::parse_str(&r.id)?,
                project_id: Uuid::parse_str(&r.project_id)?,
                project_slug: r.project_slug,
                project_title: r.project_title,
                author_username: r.author_username,
                reporter_username: r.reporter_username,
                reason: r.reason,
                details: r.details,
                status: r.status,
                moderator_note: r.moderator_note,
                created_at: DateTime::parse_from_rfc3339(&r.created_at)?.with_timezone(&Utc),
            })
        })
        .collect()
}

pub async fn resolve_content_report(
    pool: &DbPool,
    report_id: Uuid,
    status: &str,
    moderator_note: &str,
    hide_project: bool,
) -> Result<(), RepoError> {
    let target_status = if status == "dismissed" {
        "dismissed"
    } else {
        "resolved"
    };

    #[derive(sqlx::FromRow)]
    struct ReportMeta {
        project_id: String,
        project_title: String,
        reporter_user_id: Option<String>,
    }

    let meta: Option<ReportMeta> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT r.project_id, p.title AS project_title, r.reporter_user_id FROM content_reports r INNER JOIN projects p ON p.id = r.project_id WHERE r.id = ?",
        )
        .bind(report_id.to_string())
        .fetch_optional(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT r.project_id::text AS project_id, p.title AS project_title, r.reporter_user_id::text AS reporter_user_id FROM content_reports r INNER JOIN projects p ON p.id = r.project_id WHERE r.id = $1",
        )
        .bind(report_id)
        .fetch_optional(p)
        .await?,
    };

    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "UPDATE content_reports SET status = ?, moderator_note = ? WHERE id = ?",
            )
            .bind(target_status)
            .bind(moderator_note)
            .bind(report_id.to_string())
            .execute(s)
            .await?;
            if hide_project {
                if let Some(ref m) = meta {
                    sqlx::query("UPDATE projects SET is_published = 0, is_featured = 0, hidden_by_moderation = 1 WHERE id = ?")
                        .bind(&m.project_id)
                        .execute(s)
                        .await?;
                }
            }
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "UPDATE content_reports SET status = $1, moderator_note = $2 WHERE id = $3",
            )
            .bind(target_status)
            .bind(moderator_note)
            .bind(report_id)
            .execute(p)
            .await?;
            if hide_project {
                if let Some(ref m) = meta {
                    if let Ok(pid) = Uuid::parse_str(&m.project_id) {
                        sqlx::query("UPDATE projects SET is_published = FALSE, is_featured = FALSE, hidden_by_moderation = TRUE WHERE id = $1")
                            .bind(pid)
                            .execute(p)
                            .await?;
                    }
                }
            }
        }
    }

    if let Some(m) = meta {
        if let Some(rep_str) = m.reporter_user_id {
            if let Ok(rep_uid) = Uuid::parse_str(&rep_str) {
                let body = if !moderator_note.trim().is_empty() {
                    moderator_note.to_string()
                } else if target_status == "resolved" {
                    "Жалоба рассмотрена модератором, приняты меры.".to_string()
                } else {
                    "Жалоба проверена модератором.".to_string()
                };
                let _ = db_auth::notify_user(
                    pool,
                    rep_uid,
                    "moderation_reply",
                    &format!("Статус жалобы на «{}»", m.project_title),
                    &body,
                    "/",
                )
                .await;
            }
        }
    }

    Ok(())
}

pub async fn create_support_ticket(
    pool: &DbPool,
    user: Option<&UserPublic>,
    contact_email: &str,
    category: &str,
    subject: &str,
    message: &str,
) -> Result<SupportTicketDto, RepoError> {
    let id = Uuid::new_v4();
    let now = Utc::now();
    let email = if !contact_email.trim().is_empty() {
        contact_email.trim().to_string()
    } else {
        user.map(|u| u.email.clone()).unwrap_or_default()
    };

    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO support_tickets (id, user_id, contact_email, category, subject, message, status, moderator_reply, created_at) VALUES (?, ?, ?, ?, ?, ?, 'open', '', ?)",
            )
            .bind(id.to_string())
            .bind(user.map(|u| u.id.to_string()))
            .bind(&email)
            .bind(category)
            .bind(subject)
            .bind(message)
            .bind(now.to_rfc3339())
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO support_tickets (id, user_id, contact_email, category, subject, message, status, moderator_reply) VALUES ($1, $2, $3, $4, $5, $6, 'open', '')",
            )
            .bind(id)
            .bind(user.map(|u| u.id))
            .bind(&email)
            .bind(category)
            .bind(subject)
            .bind(message)
            .execute(p)
            .await?;
        }
    }

    let sender = user
        .map(|u| format!("@{}", u.username))
        .unwrap_or_else(|| email.clone());
    let _ = db_auth::notify_all_admins(
        pool,
        "support_ticket",
        &format!("Поддержка: {subject}"),
        &format!("Обращение от {sender} ({category})"),
        "/author?tab=moderation",
    )
    .await;

    Ok(SupportTicketDto {
        id,
        user_id: user.map(|u| u.id),
        username: user.map(|u| u.username.clone()),
        contact_email: email,
        category: category.to_string(),
        subject: subject.to_string(),
        message: message.to_string(),
        status: "open".to_string(),
        moderator_reply: String::new(),
        replied_by_username: None,
        created_at: now,
    })
}

#[derive(sqlx::FromRow)]
struct TextSupportRow {
    id: String,
    user_id: Option<String>,
    username: Option<String>,
    contact_email: String,
    category: String,
    subject: String,
    message: String,
    status: String,
    moderator_reply: String,
    replied_by_username: Option<String>,
    created_at: String,
}

fn map_support_rows(rows: Vec<TextSupportRow>) -> Result<Vec<SupportTicketDto>, RepoError> {
    rows.into_iter()
        .map(|r| {
            Ok(SupportTicketDto {
                id: Uuid::parse_str(&r.id)?,
                user_id: r.user_id.as_deref().map(Uuid::parse_str).transpose()?,
                username: r.username,
                contact_email: r.contact_email,
                category: r.category,
                subject: r.subject,
                message: r.message,
                status: r.status,
                moderator_reply: r.moderator_reply,
                replied_by_username: r.replied_by_username.filter(|s| !s.trim().is_empty()),
                created_at: DateTime::parse_from_rfc3339(&r.created_at)?.with_timezone(&Utc),
            })
        })
        .collect()
}

pub async fn list_user_support_tickets(
    pool: &DbPool,
    user_id: Uuid,
) -> Result<Vec<SupportTicketDto>, RepoError> {
    let rows: Vec<TextSupportRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT t.id, t.user_id, u.username, t.contact_email, t.category, t.subject, t.message, t.status, t.moderator_reply, t.replied_by_username, t.created_at FROM support_tickets t LEFT JOIN users u ON u.id = t.user_id WHERE t.user_id = ? ORDER BY t.created_at DESC LIMIT 30",
        )
        .bind(user_id.to_string())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT t.id::text AS id, t.user_id::text AS user_id, u.username, t.contact_email, t.category, t.subject, t.message, t.status, t.moderator_reply, t.replied_by_username, to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at FROM support_tickets t LEFT JOIN users u ON u.id = t.user_id WHERE t.user_id = $1 ORDER BY t.created_at DESC LIMIT 30",
        )
        .bind(user_id)
        .fetch_all(p)
        .await?,
    };
    map_support_rows(rows)
}

pub async fn list_all_support_tickets(pool: &DbPool) -> Result<Vec<SupportTicketDto>, RepoError> {
    let rows: Vec<TextSupportRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT t.id, t.user_id, u.username, t.contact_email, t.category, t.subject, t.message, t.status, t.moderator_reply, t.replied_by_username, t.created_at FROM support_tickets t LEFT JOIN users u ON u.id = t.user_id ORDER BY CASE WHEN t.status = 'open' THEN 0 ELSE 1 END ASC, t.created_at DESC LIMIT 100",
        )
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT t.id::text AS id, t.user_id::text AS user_id, u.username, t.contact_email, t.category, t.subject, t.message, t.status, t.moderator_reply, t.replied_by_username, to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at FROM support_tickets t LEFT JOIN users u ON u.id = t.user_id ORDER BY CASE WHEN t.status = 'open' THEN 0 ELSE 1 END ASC, t.created_at DESC LIMIT 100",
        )
        .fetch_all(p)
        .await?,
    };
    map_support_rows(rows)
}

pub async fn reply_support_ticket(
    pool: &DbPool,
    ticket_id: Uuid,
    reply: &str,
    close_only: bool,
    replied_by_username: &str,
) -> Result<(), RepoError> {
    let next_status = if close_only && reply.trim().is_empty() {
        "closed"
    } else {
        "answered"
    };

    #[derive(sqlx::FromRow)]
    struct TicketOwner {
        user_id: Option<String>,
        subject: String,
    }

    let owner: Option<TicketOwner> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT user_id, subject FROM support_tickets WHERE id = ?",
        )
        .bind(ticket_id.to_string())
        .fetch_optional(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT user_id::text AS user_id, subject FROM support_tickets WHERE id = $1",
        )
        .bind(ticket_id)
        .fetch_optional(p)
        .await?,
    };

    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "UPDATE support_tickets SET status = ?, moderator_reply = ?, replied_by_username = ? WHERE id = ?",
            )
            .bind(next_status)
            .bind(reply)
            .bind(replied_by_username)
            .bind(ticket_id.to_string())
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "UPDATE support_tickets SET status = $1, moderator_reply = $2, replied_by_username = $3 WHERE id = $4",
            )
            .bind(next_status)
            .bind(reply)
            .bind(replied_by_username)
            .bind(ticket_id)
            .execute(p)
            .await?;
        }
    }

    if let Some(o) = owner {
        if let Some(uid_str) = o.user_id {
            if let Ok(uid) = Uuid::parse_str(&uid_str) {
                if !reply.trim().is_empty() {
                    let _ = db_auth::notify_user(
                        pool,
                        uid,
                        "support_reply",
                        &format!("Ответ поддержки: {}", o.subject),
                        reply.trim(),
                        "/?support=1",
                    )
                    .await;
                }
            }
        }
    }

    Ok(())
}
