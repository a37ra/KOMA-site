use chrono::{DateTime, Duration, Utc};
use koma_core::RenderMode;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

use crate::repo::{DbPool, RepoError};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedPostDto {
    pub id: Uuid,
    pub project_id: Uuid,
    pub project_slug: String,
    pub project_title: String,
    pub primary_format: RenderMode,
    pub age_rating: String,
    pub cover_url: Option<String>,
    pub author_id: Uuid,
    pub author_username: String,
    pub author_name: String,
    pub author_avatar_url: Option<String>,
    pub chapter_slug: String,
    pub chapter_title: String,
    pub node_id: String,
    pub author_quote: String,
    pub excerpt_text: String,
    pub preview_image_url: Option<String>,
    pub is_adult: bool,
    pub impressions_count: i64,
    pub clicks_count: i64,
    pub likes_count: i64,
    pub comments_count: i64,
    pub viewer_liked: bool,
    pub can_delete: bool,
    pub is_owner: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedPostCommentDto {
    pub id: Uuid,
    pub post_id: Uuid,
    pub user_id: Uuid,
    pub username: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub body: String,
    pub created_at: DateTime<Utc>,
}

pub struct CreateFeedPostInput {
    pub project_id: Uuid,
    pub author_id: Uuid,
    pub chapter_slug: String,
    pub chapter_title: String,
    pub node_id: String,
    pub author_quote: String,
    pub excerpt_text: String,
    pub preview_image_url: Option<String>,
    pub is_adult: bool,
}

fn parse_render_mode(raw: &str) -> RenderMode {
    serde_json::from_str::<RenderMode>(&format!("\"{raw}\"")).unwrap_or(RenderMode::VisualNovel)
}

pub async fn count_recent_project_posts(
    pool: &DbPool,
    project_id: Uuid,
) -> Result<i64, RepoError> {
    let since = Utc::now() - Duration::hours(24);
    match pool {
        DbPool::Sqlite(p) => {
            let (cnt,): (i64,) = sqlx::query_as(
                "SELECT COUNT(*) FROM feed_posts WHERE project_id = ? AND created_at >= ?",
            )
            .bind(project_id.to_string())
            .bind(since.to_rfc3339())
            .fetch_one(p)
            .await?;
            Ok(cnt)
        }
        DbPool::Postgres(p) => {
            let (cnt,): (i64,) = sqlx::query_as(
                "SELECT COUNT(*) FROM feed_posts WHERE project_id = $1 AND created_at >= $2",
            )
            .bind(project_id)
            .bind(since)
            .fetch_one(p)
            .await?;
            Ok(cnt)
        }
    }
}

pub async fn create_feed_post(
    pool: &DbPool,
    input: CreateFeedPostInput,
) -> Result<Uuid, RepoError> {
    let id = Uuid::new_v4();
    let now = Utc::now();
    match pool {
        DbPool::Sqlite(p) => {
            sqlx::query(
                "INSERT INTO feed_posts
                 (id, project_id, author_id, chapter_slug, chapter_title, node_id, author_quote, excerpt_text, preview_image_url, is_adult, impressions_count, clicks_count, likes_count, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?)",
            )
            .bind(id.to_string())
            .bind(input.project_id.to_string())
            .bind(input.author_id.to_string())
            .bind(&input.chapter_slug)
            .bind(&input.chapter_title)
            .bind(&input.node_id)
            .bind(&input.author_quote)
            .bind(&input.excerpt_text)
            .bind(&input.preview_image_url)
            .bind(if input.is_adult { 1i64 } else { 0i64 })
            .bind(now.to_rfc3339())
            .execute(p)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO feed_posts
                 (id, project_id, author_id, chapter_slug, chapter_title, node_id, author_quote, excerpt_text, preview_image_url, is_adult, impressions_count, clicks_count, likes_count, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 0, 0, 0, $11)",
            )
            .bind(id)
            .bind(input.project_id)
            .bind(input.author_id)
            .bind(&input.chapter_slug)
            .bind(&input.chapter_title)
            .bind(&input.node_id)
            .bind(&input.author_quote)
            .bind(&input.excerpt_text)
            .bind(&input.preview_image_url)
            .bind(input.is_adult)
            .bind(now)
            .execute(p)
            .await?;
        }
    }
    Ok(id)
}

pub async fn list_feed_posts(
    pool: &DbPool,
    format_filter: Option<RenderMode>,
    viewer_id: Option<Uuid>,
    viewer_is_admin: bool,
) -> Result<Vec<FeedPostDto>, RepoError> {
    let mut posts = Vec::new();
    let mut liked_set: HashSet<Uuid> = HashSet::new();
    let mut comment_counts: HashMap<Uuid, i64> = HashMap::new();

    match pool {
        DbPool::Sqlite(p) => {
            if let Some(vid) = viewer_id {
                let rows: Vec<(String,)> =
                    sqlx::query_as("SELECT post_id FROM feed_post_likes WHERE user_id = ?")
                        .bind(vid.to_string())
                        .fetch_all(p)
                        .await?;
                for (pid,) in rows {
                    if let Ok(u) = Uuid::parse_str(&pid) {
                        liked_set.insert(u);
                    }
                }
            }
            let c_rows: Vec<(String, i64)> = sqlx::query_as(
                "SELECT post_id, COUNT(*) FROM feed_post_comments GROUP BY post_id",
            )
            .fetch_all(p)
            .await?;
            for (pid, cnt) in c_rows {
                if let Ok(u) = Uuid::parse_str(&pid) {
                    comment_counts.insert(u, cnt);
                }
            }

            #[derive(sqlx::FromRow)]
            struct Row {
                id: String,
                project_id: String,
                project_slug: String,
                project_title: String,
                primary_format: String,
                age_rating: String,
                cover_url: Option<String>,
                author_id: String,
                author_username: String,
                author_name: String,
                author_avatar_url: Option<String>,
                chapter_slug: String,
                chapter_title: String,
                node_id: String,
                author_quote: String,
                excerpt_text: String,
                preview_image_url: Option<String>,
                is_adult: i64,
                impressions_count: i64,
                clicks_count: i64,
                likes_count: i64,
                created_at: String,
            }
            let rows: Vec<Row> = sqlx::query_as(
                "SELECT fp.id, fp.project_id, p.slug AS project_slug, p.title AS project_title,
                        p.primary_format, p.age_rating, p.cover_url,
                        fp.author_id, u.username AS author_username, u.display_name AS author_name,
                        u.avatar_url AS author_avatar_url,
                        fp.chapter_slug, fp.chapter_title, fp.node_id,
                        fp.author_quote, fp.excerpt_text, fp.preview_image_url,
                        fp.is_adult, fp.impressions_count, fp.clicks_count, fp.likes_count, fp.created_at
                 FROM feed_posts fp
                 JOIN projects p ON p.id = fp.project_id
                 JOIN users u ON u.id = fp.author_id
                 WHERE p.is_published = 1 AND p.hidden_by_moderation = 0
                 ORDER BY fp.created_at DESC
                 LIMIT 80",
            )
            .fetch_all(p)
            .await?;

            for r in rows {
                let fmt = parse_render_mode(&r.primary_format);
                if let Some(f) = format_filter {
                    if fmt != f {
                        continue;
                    }
                }
                if let (Ok(id), Ok(pid), Ok(aid)) = (
                    Uuid::parse_str(&r.id),
                    Uuid::parse_str(&r.project_id),
                    Uuid::parse_str(&r.author_id),
                ) {
                    let is_owner = viewer_id == Some(aid);
                    let created_at = DateTime::parse_from_rfc3339(&r.created_at)
                        .map(|d| d.with_timezone(&Utc))
                        .unwrap_or_else(|_| Utc::now());
                    posts.push(FeedPostDto {
                        id,
                        project_id: pid,
                        project_slug: r.project_slug,
                        project_title: r.project_title,
                        primary_format: fmt,
                        age_rating: r.age_rating.clone(),
                        cover_url: r.cover_url,
                        author_id: aid,
                        author_username: r.author_username,
                        author_name: r.author_name,
                        author_avatar_url: r.author_avatar_url,
                        chapter_slug: r.chapter_slug,
                        chapter_title: r.chapter_title,
                        node_id: r.node_id,
                        author_quote: r.author_quote,
                        excerpt_text: r.excerpt_text,
                        preview_image_url: r.preview_image_url,
                        is_adult: r.is_adult != 0 || r.age_rating == "18+",
                        impressions_count: r.impressions_count,
                        clicks_count: r.clicks_count,
                        likes_count: r.likes_count,
                        comments_count: *comment_counts.get(&id).unwrap_or(&0),
                        viewer_liked: liked_set.contains(&id),
                        can_delete: is_owner || viewer_is_admin,
                        is_owner,
                        created_at,
                    });
                }
            }

            // Increment impressions for returned posts
            for post in &posts {
                let _ = sqlx::query(
                    "UPDATE feed_posts SET impressions_count = impressions_count + 1 WHERE id = ?",
                )
                .bind(post.id.to_string())
                .execute(p)
                .await;
            }
        }
        DbPool::Postgres(p) => {
            if let Some(vid) = viewer_id {
                let rows: Vec<(Uuid,)> =
                    sqlx::query_as("SELECT post_id FROM feed_post_likes WHERE user_id = $1")
                        .bind(vid)
                        .fetch_all(p)
                        .await?;
                for (pid,) in rows {
                    liked_set.insert(pid);
                }
            }
            let c_rows: Vec<(Uuid, i64)> = sqlx::query_as(
                "SELECT post_id, COUNT(*) FROM feed_post_comments GROUP BY post_id",
            )
            .fetch_all(p)
            .await?;
            for (pid, cnt) in c_rows {
                comment_counts.insert(pid, cnt);
            }

            #[derive(sqlx::FromRow)]
            struct Row {
                id: Uuid,
                project_id: Uuid,
                project_slug: String,
                project_title: String,
                primary_format: String,
                age_rating: String,
                cover_url: Option<String>,
                author_id: Uuid,
                author_username: String,
                author_name: String,
                author_avatar_url: Option<String>,
                chapter_slug: String,
                chapter_title: String,
                node_id: String,
                author_quote: String,
                excerpt_text: String,
                preview_image_url: Option<String>,
                is_adult: bool,
                impressions_count: i64,
                clicks_count: i64,
                likes_count: i64,
                created_at: DateTime<Utc>,
            }
            let rows: Vec<Row> = sqlx::query_as(
                "SELECT fp.id, fp.project_id, p.slug AS project_slug, p.title AS project_title,
                        p.primary_format, p.age_rating, p.cover_url,
                        fp.author_id, u.username AS author_username, u.display_name AS author_name,
                        u.avatar_url AS author_avatar_url,
                        fp.chapter_slug, fp.chapter_title, fp.node_id,
                        fp.author_quote, fp.excerpt_text, fp.preview_image_url,
                        fp.is_adult, fp.impressions_count, fp.clicks_count, fp.likes_count, fp.created_at
                 FROM feed_posts fp
                 JOIN projects p ON p.id = fp.project_id
                 JOIN users u ON u.id = fp.author_id
                 WHERE p.is_published = TRUE AND p.hidden_by_moderation = FALSE
                 ORDER BY fp.created_at DESC
                 LIMIT 80",
            )
            .fetch_all(p)
            .await?;

            for r in rows {
                let fmt = parse_render_mode(&r.primary_format);
                if let Some(f) = format_filter {
                    if fmt != f {
                        continue;
                    }
                }
                let is_owner = viewer_id == Some(r.author_id);
                posts.push(FeedPostDto {
                    id: r.id,
                    project_id: r.project_id,
                    project_slug: r.project_slug,
                    project_title: r.project_title,
                    primary_format: fmt,
                    age_rating: r.age_rating.clone(),
                    cover_url: r.cover_url,
                    author_id: r.author_id,
                    author_username: r.author_username,
                    author_name: r.author_name,
                    author_avatar_url: r.author_avatar_url,
                    chapter_slug: r.chapter_slug,
                    chapter_title: r.chapter_title,
                    node_id: r.node_id,
                    author_quote: r.author_quote,
                    excerpt_text: r.excerpt_text,
                    preview_image_url: r.preview_image_url,
                    is_adult: r.is_adult || r.age_rating == "18+",
                    impressions_count: r.impressions_count,
                    clicks_count: r.clicks_count,
                    likes_count: r.likes_count,
                    comments_count: *comment_counts.get(&r.id).unwrap_or(&0),
                    viewer_liked: liked_set.contains(&r.id),
                    can_delete: is_owner || viewer_is_admin,
                    is_owner,
                    created_at: r.created_at,
                });
            }

            if !posts.is_empty() {
                let ids: Vec<Uuid> = posts.iter().map(|x| x.id).collect();
                let _ = sqlx::query(
                    "UPDATE feed_posts SET impressions_count = impressions_count + 1 WHERE id = ANY($1)",
                )
                .bind(&ids)
                .execute(p)
                .await;
            }
        }
    }

    Ok(posts)
}

pub async fn delete_feed_post(
    pool: &DbPool,
    post_id: Uuid,
    actor_id: Uuid,
    is_admin: bool,
) -> Result<bool, RepoError> {
    match pool {
        DbPool::Sqlite(p) => {
            let res = if is_admin {
                sqlx::query("DELETE FROM feed_posts WHERE id = ?")
                    .bind(post_id.to_string())
                    .execute(p)
                    .await?
            } else {
                sqlx::query("DELETE FROM feed_posts WHERE id = ? AND author_id = ?")
                    .bind(post_id.to_string())
                    .bind(actor_id.to_string())
                    .execute(p)
                    .await?
            };
            Ok(res.rows_affected() > 0)
        }
        DbPool::Postgres(p) => {
            let res = if is_admin {
                sqlx::query("DELETE FROM feed_posts WHERE id = $1")
                    .bind(post_id)
                    .execute(p)
                    .await?
            } else {
                sqlx::query("DELETE FROM feed_posts WHERE id = $1 AND author_id = $2")
                    .bind(post_id)
                    .bind(actor_id)
                    .execute(p)
                    .await?
            };
            Ok(res.rows_affected() > 0)
        }
    }
}

pub async fn toggle_feed_post_like(
    pool: &DbPool,
    post_id: Uuid,
    user_id: Uuid,
) -> Result<(bool, i64), RepoError> {
    let now = Utc::now();
    match pool {
        DbPool::Sqlite(p) => {
            let exists: Option<(String,)> = sqlx::query_as(
                "SELECT post_id FROM feed_post_likes WHERE post_id = ? AND user_id = ?",
            )
            .bind(post_id.to_string())
            .bind(user_id.to_string())
            .fetch_optional(p)
            .await?;

            let liked = if exists.is_some() {
                sqlx::query("DELETE FROM feed_post_likes WHERE post_id = ? AND user_id = ?")
                    .bind(post_id.to_string())
                    .bind(user_id.to_string())
                    .execute(p)
                    .await?;
                false
            } else {
                sqlx::query(
                    "INSERT INTO feed_post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)",
                )
                .bind(post_id.to_string())
                .bind(user_id.to_string())
                .bind(now.to_rfc3339())
                .execute(p)
                .await?;
                true
            };

            let (cnt,): (i64,) =
                sqlx::query_as("SELECT COUNT(*) FROM feed_post_likes WHERE post_id = ?")
                    .bind(post_id.to_string())
                    .fetch_one(p)
                    .await?;
            sqlx::query("UPDATE feed_posts SET likes_count = ? WHERE id = ?")
                .bind(cnt)
                .bind(post_id.to_string())
                .execute(p)
                .await?;
            Ok((liked, cnt))
        }
        DbPool::Postgres(p) => {
            let exists: Option<(Uuid,)> = sqlx::query_as(
                "SELECT post_id FROM feed_post_likes WHERE post_id = $1 AND user_id = $2",
            )
            .bind(post_id)
            .bind(user_id)
            .fetch_optional(p)
            .await?;

            let liked = if exists.is_some() {
                sqlx::query("DELETE FROM feed_post_likes WHERE post_id = $1 AND user_id = $2")
                    .bind(post_id)
                    .bind(user_id)
                    .execute(p)
                    .await?;
                false
            } else {
                sqlx::query(
                    "INSERT INTO feed_post_likes (post_id, user_id, created_at) VALUES ($1, $2, $3)",
                )
                .bind(post_id)
                .bind(user_id)
                .bind(now)
                .execute(p)
                .await?;
                true
            };

            let (cnt,): (i64,) =
                sqlx::query_as("SELECT COUNT(*) FROM feed_post_likes WHERE post_id = $1")
                    .bind(post_id)
                    .fetch_one(p)
                    .await?;
            sqlx::query("UPDATE feed_posts SET likes_count = $1 WHERE id = $2")
                .bind(cnt)
                .bind(post_id)
                .execute(p)
                .await?;
            Ok((liked, cnt))
        }
    }
}

pub async fn increment_feed_post_click(pool: &DbPool, post_id: Uuid) -> Result<(), RepoError> {
    match pool {
        DbPool::Sqlite(p) => {
            sqlx::query("UPDATE feed_posts SET clicks_count = clicks_count + 1 WHERE id = ?")
                .bind(post_id.to_string())
                .execute(p)
                .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query("UPDATE feed_posts SET clicks_count = clicks_count + 1 WHERE id = $1")
                .bind(post_id)
                .execute(p)
                .await?;
        }
    }
    Ok(())
}

pub async fn list_feed_post_comments(
    pool: &DbPool,
    post_id: Uuid,
) -> Result<Vec<FeedPostCommentDto>, RepoError> {
    let mut out = Vec::new();
    match pool {
        DbPool::Sqlite(p) => {
            #[derive(sqlx::FromRow)]
            struct Row {
                id: String,
                post_id: String,
                user_id: String,
                username: String,
                display_name: String,
                avatar_url: Option<String>,
                body: String,
                created_at: String,
            }
            let rows: Vec<Row> = sqlx::query_as(
                "SELECT c.id, c.post_id, c.user_id, u.username, u.display_name, u.avatar_url, c.body, c.created_at
                 FROM feed_post_comments c
                 JOIN users u ON u.id = c.user_id
                 WHERE c.post_id = ?
                 ORDER BY c.created_at ASC
                 LIMIT 100",
            )
            .bind(post_id.to_string())
            .fetch_all(p)
            .await?;
            for r in rows {
                if let (Ok(id), Ok(pid), Ok(uid)) = (
                    Uuid::parse_str(&r.id),
                    Uuid::parse_str(&r.post_id),
                    Uuid::parse_str(&r.user_id),
                ) {
                    let created_at = DateTime::parse_from_rfc3339(&r.created_at)
                        .map(|d| d.with_timezone(&Utc))
                        .unwrap_or_else(|_| Utc::now());
                    out.push(FeedPostCommentDto {
                        id,
                        post_id: pid,
                        user_id: uid,
                        username: r.username,
                        display_name: r.display_name,
                        avatar_url: r.avatar_url,
                        body: r.body,
                        created_at,
                    });
                }
            }
        }
        DbPool::Postgres(p) => {
            #[derive(sqlx::FromRow)]
            struct Row {
                id: Uuid,
                post_id: Uuid,
                user_id: Uuid,
                username: String,
                display_name: String,
                avatar_url: Option<String>,
                body: String,
                created_at: DateTime<Utc>,
            }
            let rows: Vec<Row> = sqlx::query_as(
                "SELECT c.id, c.post_id, c.user_id, u.username, u.display_name, u.avatar_url, c.body, c.created_at
                 FROM feed_post_comments c
                 JOIN users u ON u.id = c.user_id
                 WHERE c.post_id = $1
                 ORDER BY c.created_at ASC
                 LIMIT 100",
            )
            .bind(post_id)
            .fetch_all(p)
            .await?;
            for r in rows {
                out.push(FeedPostCommentDto {
                    id: r.id,
                    post_id: r.post_id,
                    user_id: r.user_id,
                    username: r.username,
                    display_name: r.display_name,
                    avatar_url: r.avatar_url,
                    body: r.body,
                    created_at: r.created_at,
                });
            }
        }
    }
    Ok(out)
}

pub async fn insert_feed_post_comment(
    pool: &DbPool,
    post_id: Uuid,
    user_id: Uuid,
    body: &str,
) -> Result<Uuid, RepoError> {
    let id = Uuid::new_v4();
    let now = Utc::now();
    match pool {
        DbPool::Sqlite(p) => {
            sqlx::query(
                "INSERT INTO feed_post_comments (id, post_id, user_id, body, created_at)
                 VALUES (?, ?, ?, ?, ?)",
            )
            .bind(id.to_string())
            .bind(post_id.to_string())
            .bind(user_id.to_string())
            .bind(body)
            .bind(now.to_rfc3339())
            .execute(p)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO feed_post_comments (id, post_id, user_id, body, created_at)
                 VALUES ($1, $2, $3, $4, $5)",
            )
            .bind(id)
            .bind(post_id)
            .bind(user_id)
            .bind(body)
            .bind(now)
            .execute(p)
            .await?;
        }
    }
    Ok(id)
}
