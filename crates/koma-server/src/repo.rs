use async_trait::async_trait;
use chrono::{DateTime, Utc};
use koma_core::{RenderMode, StoryGraph, TileSlice, ValidationReport};
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, SqlitePool};
use thiserror::Error;
use uuid::Uuid;

#[derive(Clone)]
pub enum DbPool {
    Sqlite(SqlitePool),
    Postgres(PgPool),
}

#[derive(Debug, Error)]
pub enum RepoError {
    #[error("sqlx error: {0}")]
    Sqlx(#[from] sqlx::Error),
    #[error("json serialization error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("invalid uuid: {0}")]
    Uuid(#[from] uuid::Error),
    #[error("invalid timestamp: {0}")]
    Timestamp(#[from] chrono::ParseError),
    #[error("conflict: {0}")]
    Conflict(String),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewFrameDto {
    pub image_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumbhash: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub caption: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRecord {
    pub id: Uuid,
    pub slug: String,
    pub title: String,
    pub subtitle: String,
    pub synopsis: String,
    pub author_id: Option<Uuid>,
    pub author_username: String,
    pub author_name: String,
    pub primary_format: RenderMode,
    pub theme_preset: String,
    pub release_status: String,
    pub age_rating: String,
    pub estimated_minutes: i32,
    pub tags: Vec<String>,
    pub content_warnings: Vec<String>,
    pub likes_count: i64,
    pub views_count: i64,
    pub cover_url: Option<String>,
    pub cover_thumbhash: Option<String>,
    pub is_featured: bool,
    pub is_published: bool,
    #[serde(default)]
    pub hidden_by_moderation: bool,
    #[serde(default)]
    pub preview_frames: Vec<PreviewFrameDto>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub jam_badge: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

fn default_volume_one() -> i32 {
    1
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterSummary {
    pub id: Uuid,
    pub project_id: Uuid,
    pub slug: String,
    pub title: String,
    #[serde(default = "default_volume_one")]
    pub volume_number: i32,
    pub chapter_number: i32,
    pub release_status: String,
    pub publish_at: Option<DateTime<Utc>>,
    pub preview_token: String,
    pub is_published: bool,
    #[serde(default)]
    pub page_count: usize,
    #[serde(default)]
    pub has_artwork: bool,
    pub updated_at: DateTime<Utc>,
}

pub fn inspect_story_graph_artwork(graph: &StoryGraph) -> (usize, bool) {
    let page_count = graph.nodes.len();
    let is_prose_or_vn = matches!(
        graph.render_mode,
        RenderMode::LightNovel | RenderMode::VisualNovel
    );
    let has_artwork = graph.nodes.iter().any(|n| {
        !n.sprites.is_empty()
            || n.animated_loop_url
                .as_deref()
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false)
            || n.layers.iter().any(|l| match &l.content {
                koma_core::LayerContent::TiledImage { tiles, .. } => !tiles.is_empty(),
                koma_core::LayerContent::Dialogue { text, .. } if is_prose_or_vn => {
                    let t = text.trim();
                    !t.is_empty()
                        && t != "Введите реплику..."
                        && t != "Type dialogue..."
                        && t != "Финал сюжетной ветки."
                        && t != "End of story branch."
                        && t != "Начните писать текст главы..."
                        && t != "Start writing chapter text..."
                }
                koma_core::LayerContent::PortraitQuote { text, .. } if is_prose_or_vn => {
                    !text.trim().is_empty()
                }
                koma_core::LayerContent::ChatThread { messages, .. } if is_prose_or_vn => {
                    messages.iter().any(|m| !m.text.trim().is_empty())
                }
                koma_core::LayerContent::ProseHeading { text, .. } if is_prose_or_vn => {
                    !text.trim().is_empty()
                }
                koma_core::LayerContent::SystemBox { text, .. } if is_prose_or_vn => {
                    !text.trim().is_empty()
                }
                _ => false,
            })
    });
    (page_count, has_artwork)
}

fn inspect_graph_json(raw: &str) -> (usize, bool) {
    match serde_json::from_str::<StoryGraph>(raw) {
        Ok(g) => inspect_story_graph_artwork(&g),
        Err(_) => (0, false),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterRecord {
    pub id: Uuid,
    pub project_id: Uuid,
    pub slug: String,
    pub title: String,
    #[serde(default = "default_volume_one")]
    pub volume_number: i32,
    pub chapter_number: i32,
    pub story_graph: StoryGraph,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub draft_story_graph: Option<StoryGraph>,
    pub validation_report: ValidationReport,
    pub release_status: String,
    pub publish_at: Option<DateTime<Utc>>,
    pub preview_token: String,
    pub is_published: bool,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MediaManifest {
    pub asset_id: String,
    pub total_width: u32,
    pub total_height: u32,
    pub source_bytes: u64,
    pub tile_count: usize,
    pub processing_ms: u64,
    pub tiles: Vec<TileSlice>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaAssetRecord {
    pub id: Uuid,
    pub project_id: Option<Uuid>,
    pub asset_kind: String,
    pub audio_url: Option<String>,
    pub original_filename: String,
    pub original_width: u32,
    pub original_height: u32,
    pub tile_count: u32,
    pub manifest: MediaManifest,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct CreateProjectParams {
    pub id: Uuid,
    pub slug: String,
    pub title: String,
    pub subtitle: String,
    pub synopsis: String,
    pub author_id: Option<Uuid>,
    pub author_username: String,
    pub author_name: String,
    pub primary_format: RenderMode,
    pub theme_preset: String,
    pub release_status: String,
    pub age_rating: String,
    pub estimated_minutes: i32,
    pub tags: Vec<String>,
    pub content_warnings: Vec<String>,
    pub cover_url: Option<String>,
    pub cover_thumbhash: Option<String>,
    pub is_featured: bool,
    pub is_published: bool,
}

#[derive(Debug, Clone, Default)]
pub struct UpdateProjectParams {
    pub title: Option<String>,
    pub subtitle: Option<String>,
    pub synopsis: Option<String>,
    pub author_name: Option<String>,
    pub primary_format: Option<RenderMode>,
    pub theme_preset: Option<String>,
    pub release_status: Option<String>,
    pub age_rating: Option<String>,
    pub estimated_minutes: Option<i32>,
    pub tags: Option<Vec<String>>,
    pub content_warnings: Option<Vec<String>>,
    pub cover_url: Option<String>,
    pub cover_thumbhash: Option<String>,
    pub is_published: Option<bool>,
    pub hidden_by_moderation: Option<bool>,
}

#[derive(Debug, Clone)]
pub struct UpsertChapterParams {
    pub id: Uuid,
    pub project_id: Uuid,
    pub slug: String,
    pub title: String,
    pub volume_number: i32,
    pub chapter_number: i32,
    pub story_graph: StoryGraph,
    pub validation_report: ValidationReport,
    pub release_status: String,
    pub publish_at: Option<DateTime<Utc>>,
    pub preview_token: String,
    pub is_published: bool,
}

#[async_trait]
pub trait ProjectRepository: Send + Sync {
    fn driver_name(&self) -> &'static str;
    fn db_pool(&self) -> DbPool;
    async fn migrate(&self) -> Result<(), RepoError>;
    async fn count_projects(&self) -> Result<i64, RepoError>;
    async fn list_projects(&self) -> Result<Vec<ProjectRecord>, RepoError>;
    async fn list_projects_by_author(&self, author_id: Uuid) -> Result<Vec<ProjectRecord>, RepoError>;
    async fn get_project_by_slug(&self, slug: &str) -> Result<Option<ProjectRecord>, RepoError>;
    async fn create_project(&self, params: CreateProjectParams) -> Result<ProjectRecord, RepoError>;
    async fn update_project(
        &self,
        slug: &str,
        params: UpdateProjectParams,
    ) -> Result<Option<ProjectRecord>, RepoError>;
    async fn set_featured_project(&self, slug: &str) -> Result<Option<ProjectRecord>, RepoError>;
    async fn delete_project(&self, slug: &str) -> Result<bool, RepoError>;
    async fn set_project_cover(
        &self,
        project_id: Uuid,
        cover_url: Option<String>,
        cover_thumbhash: Option<String>,
    ) -> Result<(), RepoError>;
    async fn list_chapters(&self, project_id: Uuid) -> Result<Vec<ChapterSummary>, RepoError>;
    async fn get_chapter_by_slug(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
    ) -> Result<Option<ChapterRecord>, RepoError>;
    async fn upsert_chapter(&self, params: UpsertChapterParams) -> Result<ChapterRecord, RepoError>;
    async fn update_chapter_graph(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
        graph: StoryGraph,
        report: ValidationReport,
        draft_only: bool,
    ) -> Result<Option<ChapterRecord>, RepoError>;
    async fn set_chapter_release(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
        report: ValidationReport,
        release_status: &str,
        publish_at: Option<DateTime<Utc>>,
        published: bool,
    ) -> Result<Option<ChapterRecord>, RepoError>;
    async fn update_chapter_meta(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
        new_title: Option<String>,
        move_direction: Option<i32>,
        new_volume_number: Option<i32>,
    ) -> Result<Option<ChapterSummary>, RepoError>;
    async fn delete_chapter(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
    ) -> Result<bool, RepoError>;
    async fn insert_media_asset(&self, asset: MediaAssetRecord) -> Result<(), RepoError>;
    async fn get_media_asset(&self, id: Uuid) -> Result<Option<MediaAssetRecord>, RepoError>;
    async fn list_project_media(&self, project_id: Uuid) -> Result<Vec<MediaAssetRecord>, RepoError>;
}

fn render_mode_str(mode: RenderMode) -> String {
    serde_json::to_value(mode)
        .ok()
        .and_then(|v| v.as_str().map(|s| s.to_string()))
        .unwrap_or_else(|| "hybridComic".to_string())
}

// ============================================================================
// SQLite Implementation
// ============================================================================

pub struct SqliteRepository {
    pool: SqlitePool,
}

impl SqliteRepository {
    pub fn new(pool: SqlitePool) -> Self {
        Self { pool }
    }
}

const SQLITE_PROJECT_COLS: &str = "id, slug, title, subtitle, synopsis, author_id, author_username, author_name, primary_format, theme_preset, release_status, age_rating, estimated_minutes, tags_json, content_warnings_json, likes_count, views_count, cover_url, cover_thumbhash, is_featured, is_published, COALESCE(hidden_by_moderation, 0) AS hidden_by_moderation, created_at, updated_at";

#[derive(sqlx::FromRow)]
struct SqliteProjectRow {
    id: String,
    slug: String,
    title: String,
    subtitle: String,
    synopsis: String,
    author_id: Option<String>,
    author_username: String,
    author_name: String,
    primary_format: String,
    theme_preset: String,
    release_status: String,
    age_rating: String,
    estimated_minutes: i64,
    tags_json: String,
    content_warnings_json: String,
    likes_count: i64,
    views_count: i64,
    cover_url: Option<String>,
    cover_thumbhash: Option<String>,
    is_featured: i64,
    is_published: i64,
    hidden_by_moderation: i64,
    created_at: String,
    updated_at: String,
}

impl TryFrom<SqliteProjectRow> for ProjectRecord {
    type Error = RepoError;

    fn try_from(r: SqliteProjectRow) -> Result<Self, Self::Error> {
        Ok(Self {
            id: Uuid::parse_str(&r.id)?,
            slug: r.slug,
            title: r.title,
            subtitle: r.subtitle,
            synopsis: r.synopsis,
            author_id: r.author_id.as_deref().map(Uuid::parse_str).transpose()?,
            author_username: r.author_username,
            author_name: r.author_name,
            primary_format: serde_json::from_str(&format!("\"{}\"", r.primary_format))?,
            theme_preset: r.theme_preset,
            release_status: r.release_status,
            age_rating: r.age_rating,
            estimated_minutes: r.estimated_minutes as i32,
            tags: serde_json::from_str(&r.tags_json).unwrap_or_default(),
            content_warnings: serde_json::from_str(&r.content_warnings_json).unwrap_or_default(),
            likes_count: r.likes_count,
            views_count: r.views_count,
            cover_url: r.cover_url,
            cover_thumbhash: r.cover_thumbhash,
            is_featured: r.is_featured != 0,
            is_published: r.is_published != 0,
            hidden_by_moderation: r.hidden_by_moderation != 0,
            preview_frames: Vec::new(),
            jam_badge: None,
            created_at: DateTime::parse_from_rfc3339(&r.created_at)?.with_timezone(&Utc),
            updated_at: DateTime::parse_from_rfc3339(&r.updated_at)?.with_timezone(&Utc),
        })
    }
}

#[derive(sqlx::FromRow)]
struct SqliteChapterSummaryRow {
    id: String,
    project_id: String,
    slug: String,
    title: String,
    volume_number: i64,
    chapter_number: i64,
    release_status: String,
    publish_at: Option<String>,
    preview_token: String,
    is_published: i64,
    graph_json: String,
    updated_at: String,
}

impl TryFrom<SqliteChapterSummaryRow> for ChapterSummary {
    type Error = RepoError;

    fn try_from(r: SqliteChapterSummaryRow) -> Result<Self, Self::Error> {
        let (page_count, has_artwork) = inspect_graph_json(&r.graph_json);
        Ok(Self {
            id: Uuid::parse_str(&r.id)?,
            project_id: Uuid::parse_str(&r.project_id)?,
            slug: r.slug,
            title: r.title,
            volume_number: (r.volume_number as i32).max(1),
            chapter_number: r.chapter_number as i32,
            release_status: r.release_status,
            publish_at: r
                .publish_at
                .as_deref()
                .map(DateTime::parse_from_rfc3339)
                .transpose()?
                .map(|d| d.with_timezone(&Utc)),
            preview_token: r.preview_token,
            is_published: r.is_published != 0,
            page_count,
            has_artwork,
            updated_at: DateTime::parse_from_rfc3339(&r.updated_at)?.with_timezone(&Utc),
        })
    }
}

#[derive(sqlx::FromRow)]
struct SqliteChapterRow {
    id: String,
    project_id: String,
    slug: String,
    title: String,
    volume_number: i64,
    chapter_number: i64,
    story_graph: String,
    draft_story_graph: Option<String>,
    validation_report: String,
    release_status: String,
    publish_at: Option<String>,
    preview_token: String,
    is_published: i64,
    updated_at: String,
}

impl TryFrom<SqliteChapterRow> for ChapterRecord {
    type Error = RepoError;

    fn try_from(r: SqliteChapterRow) -> Result<Self, Self::Error> {
        let draft_story_graph = match r.draft_story_graph {
            Some(s) if !s.trim().is_empty() => Some(serde_json::from_str(&s)?),
            _ => None,
        };
        Ok(Self {
            id: Uuid::parse_str(&r.id)?,
            project_id: Uuid::parse_str(&r.project_id)?,
            slug: r.slug,
            title: r.title,
            volume_number: (r.volume_number as i32).max(1),
            chapter_number: r.chapter_number as i32,
            story_graph: serde_json::from_str(&r.story_graph)?,
            draft_story_graph,
            validation_report: serde_json::from_str(&r.validation_report)?,
            release_status: r.release_status,
            publish_at: r
                .publish_at
                .as_deref()
                .map(DateTime::parse_from_rfc3339)
                .transpose()?
                .map(|d| d.with_timezone(&Utc)),
            preview_token: r.preview_token,
            is_published: r.is_published != 0,
            updated_at: DateTime::parse_from_rfc3339(&r.updated_at)?.with_timezone(&Utc),
        })
    }
}

#[derive(sqlx::FromRow)]
struct SqliteMediaRow {
    id: String,
    project_id: Option<String>,
    asset_kind: String,
    audio_url: Option<String>,
    original_filename: String,
    original_width: i64,
    original_height: i64,
    tile_count: i64,
    manifest_json: String,
    created_at: String,
}

impl TryFrom<SqliteMediaRow> for MediaAssetRecord {
    type Error = RepoError;

    fn try_from(r: SqliteMediaRow) -> Result<Self, Self::Error> {
        Ok(Self {
            id: Uuid::parse_str(&r.id)?,
            project_id: r.project_id.as_deref().map(Uuid::parse_str).transpose()?,
            asset_kind: r.asset_kind,
            audio_url: r.audio_url,
            original_filename: r.original_filename,
            original_width: r.original_width as u32,
            original_height: r.original_height as u32,
            tile_count: r.tile_count as u32,
            manifest: serde_json::from_str(&r.manifest_json)?,
            created_at: DateTime::parse_from_rfc3339(&r.created_at)?.with_timezone(&Utc),
        })
    }
}

#[async_trait]
impl ProjectRepository for SqliteRepository {
    fn driver_name(&self) -> &'static str {
        "sqlite"
    }

    fn db_pool(&self) -> DbPool {
        DbPool::Sqlite(self.pool.clone())
    }

    async fn migrate(&self) -> Result<(), RepoError> {
        sqlx::raw_sql(include_str!("../migrations/sqlite/0001_init.sql"))
            .execute(&self.pool)
            .await?;
        sqlx::raw_sql(include_str!("../migrations/sqlite/0002_platform_v3.sql"))
            .execute(&self.pool)
            .await?;
        sqlx::raw_sql(include_str!(
            "../migrations/sqlite/0003_streaks_story_achievements_tiers.sql"
        ))
        .execute(&self.pool)
        .await?;
        sqlx::raw_sql(include_str!(
            "../migrations/sqlite/0004_moderation_and_support.sql"
        ))
        .execute(&self.pool)
        .await?;
        sqlx::raw_sql(include_str!(
            "../migrations/sqlite/0005_incubator_jams_collabs.sql"
        ))
        .execute(&self.pool)
        .await?;
        sqlx::raw_sql(include_str!(
            "../migrations/sqlite/0006_retention_reactions_telegram.sql"
        ))
        .execute(&self.pool)
        .await?;
        sqlx::raw_sql(include_str!(
            "../migrations/sqlite/0007_profile_showcase.sql"
        ))
        .execute(&self.pool)
        .await?;
        sqlx::raw_sql(include_str!(
            "../migrations/sqlite/0008_admin_security_and_comment_votes.sql"
        ))
        .execute(&self.pool)
        .await?;
        sqlx::raw_sql(include_str!("../migrations/sqlite/0009_feed_posts.sql"))
            .execute(&self.pool)
            .await?;

        // Idempotent upgrades for older SQLite DBs
        for stmt in [
            "ALTER TABLE projects ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE projects ADD COLUMN author_id TEXT",
            "ALTER TABLE projects ADD COLUMN author_username TEXT NOT NULL DEFAULT 'kokoma'",
            "ALTER TABLE projects ADD COLUMN release_status TEXT NOT NULL DEFAULT 'ongoing'",
            "ALTER TABLE projects ADD COLUMN age_rating TEXT NOT NULL DEFAULT '12+'",
            "ALTER TABLE projects ADD COLUMN estimated_minutes INTEGER NOT NULL DEFAULT 15",
            "ALTER TABLE projects ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'",
            "ALTER TABLE projects ADD COLUMN content_warnings_json TEXT NOT NULL DEFAULT '[]'",
            "ALTER TABLE projects ADD COLUMN likes_count INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE projects ADD COLUMN views_count INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE chapters ADD COLUMN draft_story_graph TEXT",
            "ALTER TABLE chapters ADD COLUMN volume_number INTEGER NOT NULL DEFAULT 1",
            "ALTER TABLE chapters ADD COLUMN release_status TEXT NOT NULL DEFAULT 'published'",
            "ALTER TABLE chapters ADD COLUMN publish_at TEXT",
            "ALTER TABLE chapters ADD COLUMN preview_token TEXT NOT NULL DEFAULT ''",
            "ALTER TABLE media_assets ADD COLUMN asset_kind TEXT NOT NULL DEFAULT 'image'",
            "ALTER TABLE media_assets ADD COLUMN audio_url TEXT",
            "ALTER TABLE users ADD COLUMN is_banned INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE users ADD COLUMN ban_reason TEXT NOT NULL DEFAULT ''",
            "ALTER TABLE users ADD COLUMN banned_at TEXT",
            "ALTER TABLE users ADD COLUMN is_root INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE projects ADD COLUMN hidden_by_moderation INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE support_tickets ADD COLUMN replied_by_username TEXT",
            "UPDATE users SET is_root = 1 WHERE lower(username) = 'kokoma' AND is_admin = 1 AND NOT EXISTS (SELECT 1 FROM users WHERE is_root = 1)",
        ] {
            let _ = sqlx::query(stmt).execute(&self.pool).await;
        }
        Ok(())
    }

    async fn count_projects(&self) -> Result<i64, RepoError> {
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM projects")
            .fetch_one(&self.pool)
            .await?;
        Ok(count)
    }

    async fn list_projects(&self) -> Result<Vec<ProjectRecord>, RepoError> {
        let sql = format!(
            "SELECT {SQLITE_PROJECT_COLS} FROM projects ORDER BY is_featured DESC, created_at ASC"
        );
        let rows: Vec<SqliteProjectRow> = sqlx::query_as(&sql).fetch_all(&self.pool).await?;
        rows.into_iter().map(ProjectRecord::try_from).collect()
    }

    async fn list_projects_by_author(&self, author_id: Uuid) -> Result<Vec<ProjectRecord>, RepoError> {
        let sql = format!(
            "SELECT {SQLITE_PROJECT_COLS} FROM projects WHERE author_id = ? ORDER BY created_at DESC"
        );
        let rows: Vec<SqliteProjectRow> = sqlx::query_as(&sql)
            .bind(author_id.to_string())
            .fetch_all(&self.pool)
            .await?;
        rows.into_iter().map(ProjectRecord::try_from).collect()
    }

    async fn get_project_by_slug(&self, slug: &str) -> Result<Option<ProjectRecord>, RepoError> {
        let sql = format!("SELECT {SQLITE_PROJECT_COLS} FROM projects WHERE slug = ?");
        let row: Option<SqliteProjectRow> = sqlx::query_as(&sql)
            .bind(slug)
            .fetch_optional(&self.pool)
            .await?;
        row.map(ProjectRecord::try_from).transpose()
    }

    async fn create_project(&self, params: CreateProjectParams) -> Result<ProjectRecord, RepoError> {
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let fmt_str = render_mode_str(params.primary_format);
        let tags_json = serde_json::to_string(&params.tags)?;
        let warnings_json = serde_json::to_string(&params.content_warnings)?;

        let res = sqlx::query(
            "INSERT INTO projects (id, slug, title, subtitle, synopsis, author_id, author_username, author_name, primary_format, theme_preset, release_status, age_rating, estimated_minutes, tags_json, content_warnings_json, likes_count, views_count, cover_url, cover_thumbhash, is_featured, is_published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?)",
        )
        .bind(params.id.to_string())
        .bind(&params.slug)
        .bind(&params.title)
        .bind(&params.subtitle)
        .bind(&params.synopsis)
        .bind(params.author_id.map(|u| u.to_string()))
        .bind(&params.author_username)
        .bind(&params.author_name)
        .bind(&fmt_str)
        .bind(&params.theme_preset)
        .bind(&params.release_status)
        .bind(&params.age_rating)
        .bind(params.estimated_minutes as i64)
        .bind(&tags_json)
        .bind(&warnings_json)
        .bind(&params.cover_url)
        .bind(&params.cover_thumbhash)
        .bind(if params.is_featured { 1_i64 } else { 0_i64 })
        .bind(if params.is_published { 1_i64 } else { 0_i64 })
        .bind(&now_str)
        .bind(&now_str)
        .execute(&self.pool)
        .await;

        if let Err(sqlx::Error::Database(db_err)) = &res {
            if db_err.is_unique_violation() {
                return Err(RepoError::Conflict(format!(
                    "project with slug '{}' already exists",
                    params.slug
                )));
            }
        }
        res?;

        Ok(ProjectRecord {
            id: params.id,
            slug: params.slug,
            title: params.title,
            subtitle: params.subtitle,
            synopsis: params.synopsis,
            author_id: params.author_id,
            author_username: params.author_username,
            author_name: params.author_name,
            primary_format: params.primary_format,
            theme_preset: params.theme_preset,
            release_status: params.release_status,
            age_rating: params.age_rating,
            estimated_minutes: params.estimated_minutes,
            tags: params.tags,
            content_warnings: params.content_warnings,
            likes_count: 0,
            views_count: 0,
            cover_url: params.cover_url,
            cover_thumbhash: params.cover_thumbhash,
            is_featured: params.is_featured,
            is_published: params.is_published,
            hidden_by_moderation: false,
            preview_frames: Vec::new(),
            jam_badge: None,
            created_at: now,
            updated_at: now,
        })
    }

    async fn update_project(
        &self,
        slug: &str,
        params: UpdateProjectParams,
    ) -> Result<Option<ProjectRecord>, RepoError> {
        let Some(existing) = self.get_project_by_slug(slug).await? else {
            return Ok(None);
        };
        let title = params.title.unwrap_or(existing.title);
        let subtitle = params.subtitle.unwrap_or(existing.subtitle);
        let synopsis = params.synopsis.unwrap_or(existing.synopsis);
        let author_name = params.author_name.unwrap_or(existing.author_name);
        let primary_format = params.primary_format.unwrap_or(existing.primary_format);
        let theme_preset = params.theme_preset.unwrap_or(existing.theme_preset);
        let release_status = params.release_status.unwrap_or(existing.release_status);
        let age_rating = params.age_rating.unwrap_or(existing.age_rating);
        let estimated_minutes = params.estimated_minutes.unwrap_or(existing.estimated_minutes);
        let tags = params.tags.unwrap_or(existing.tags);
        let content_warnings = params.content_warnings.unwrap_or(existing.content_warnings);
        let cover_url = params.cover_url.or(existing.cover_url);
        let cover_thumbhash = params.cover_thumbhash.or(existing.cover_thumbhash);
        let is_published = params.is_published.unwrap_or(existing.is_published);
        let hidden_by_moderation = params
            .hidden_by_moderation
            .unwrap_or(existing.hidden_by_moderation);

        sqlx::query(
            "UPDATE projects SET title = ?, subtitle = ?, synopsis = ?, author_name = ?, primary_format = ?, theme_preset = ?, release_status = ?, age_rating = ?, estimated_minutes = ?, tags_json = ?, content_warnings_json = ?, cover_url = ?, cover_thumbhash = ?, is_published = ?, hidden_by_moderation = ?, updated_at = ? WHERE slug = ?",
        )
        .bind(&title)
        .bind(&subtitle)
        .bind(&synopsis)
        .bind(&author_name)
        .bind(render_mode_str(primary_format))
        .bind(&theme_preset)
        .bind(&release_status)
        .bind(&age_rating)
        .bind(estimated_minutes as i64)
        .bind(serde_json::to_string(&tags)?)
        .bind(serde_json::to_string(&content_warnings)?)
        .bind(&cover_url)
        .bind(&cover_thumbhash)
        .bind(if is_published { 1_i64 } else { 0_i64 })
        .bind(if hidden_by_moderation { 1_i64 } else { 0_i64 })
        .bind(Utc::now().to_rfc3339())
        .bind(slug)
        .execute(&self.pool)
        .await?;

        self.get_project_by_slug(slug).await
    }

    async fn set_featured_project(&self, slug: &str) -> Result<Option<ProjectRecord>, RepoError> {
        let Some(_) = self.get_project_by_slug(slug).await? else {
            return Ok(None);
        };
        let now = Utc::now().to_rfc3339();
        sqlx::query("UPDATE projects SET is_featured = 0")
            .execute(&self.pool)
            .await?;
        sqlx::query("UPDATE projects SET is_featured = 1, updated_at = ? WHERE slug = ?")
            .bind(&now)
            .bind(slug)
            .execute(&self.pool)
            .await?;
        self.get_project_by_slug(slug).await
    }

    async fn delete_project(&self, slug: &str) -> Result<bool, RepoError> {
        let res = sqlx::query("DELETE FROM projects WHERE slug = ?")
            .bind(slug)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    async fn set_project_cover(
        &self,
        project_id: Uuid,
        cover_url: Option<String>,
        cover_thumbhash: Option<String>,
    ) -> Result<(), RepoError> {
        sqlx::query(
            "UPDATE projects SET cover_url = ?, cover_thumbhash = ?, updated_at = ? WHERE id = ?",
        )
        .bind(cover_url)
        .bind(cover_thumbhash)
        .bind(Utc::now().to_rfc3339())
        .bind(project_id.to_string())
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn list_chapters(&self, project_id: Uuid) -> Result<Vec<ChapterSummary>, RepoError> {
        let rows: Vec<SqliteChapterSummaryRow> = sqlx::query_as(
            "SELECT id, project_id, slug, title, COALESCE(volume_number, 1) AS volume_number, chapter_number, release_status, publish_at, preview_token, is_published, COALESCE(draft_story_graph, story_graph) AS graph_json, updated_at FROM chapters WHERE project_id = ? ORDER BY COALESCE(volume_number, 1) ASC, chapter_number ASC",
        )
        .bind(project_id.to_string())
        .fetch_all(&self.pool)
        .await?;
        rows.into_iter().map(ChapterSummary::try_from).collect()
    }

    async fn get_chapter_by_slug(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
    ) -> Result<Option<ChapterRecord>, RepoError> {
        let row: Option<SqliteChapterRow> = sqlx::query_as(
            "SELECT id, project_id, slug, title, COALESCE(volume_number, 1) AS volume_number, chapter_number, story_graph, draft_story_graph, validation_report, release_status, publish_at, preview_token, is_published, updated_at FROM chapters WHERE project_id = ? AND slug = ?",
        )
        .bind(project_id.to_string())
        .bind(chapter_slug)
        .fetch_optional(&self.pool)
        .await?;
        row.map(ChapterRecord::try_from).transpose()
    }

    async fn upsert_chapter(&self, params: UpsertChapterParams) -> Result<ChapterRecord, RepoError> {
        let now_str = Utc::now().to_rfc3339();
        let graph_json = serde_json::to_string(&params.story_graph)?;
        let report_json = serde_json::to_string(&params.validation_report)?;
        let pub_at = params.publish_at.map(|d| d.to_rfc3339());
        let vol = params.volume_number.max(1);
        sqlx::query(
            "INSERT INTO chapters (id, project_id, slug, title, volume_number, chapter_number, story_graph, draft_story_graph, validation_report, release_status, publish_at, preview_token, is_published, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?) ON CONFLICT(project_id, slug) DO UPDATE SET title = excluded.title, volume_number = excluded.volume_number, chapter_number = excluded.chapter_number, story_graph = excluded.story_graph, validation_report = excluded.validation_report, release_status = excluded.release_status, publish_at = excluded.publish_at, is_published = excluded.is_published, updated_at = excluded.updated_at",
        )
        .bind(params.id.to_string())
        .bind(params.project_id.to_string())
        .bind(&params.slug)
        .bind(&params.title)
        .bind(vol as i64)
        .bind(params.chapter_number as i64)
        .bind(&graph_json)
        .bind(&report_json)
        .bind(&params.release_status)
        .bind(&pub_at)
        .bind(&params.preview_token)
        .bind(if params.is_published { 1_i64 } else { 0_i64 })
        .bind(&now_str)
        .execute(&self.pool)
        .await?;

        self.get_chapter_by_slug(params.project_id, &params.slug)
            .await?
            .ok_or_else(|| RepoError::Sqlx(sqlx::Error::RowNotFound))
    }

    async fn update_chapter_graph(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
        graph: StoryGraph,
        report: ValidationReport,
        draft_only: bool,
    ) -> Result<Option<ChapterRecord>, RepoError> {
        let now_str = Utc::now().to_rfc3339();
        let graph_json = serde_json::to_string(&graph)?;
        let report_json = serde_json::to_string(&report)?;

        let sql = if draft_only {
            "UPDATE chapters SET draft_story_graph = ?, validation_report = ?, updated_at = ? WHERE project_id = ? AND slug = ?"
        } else {
            "UPDATE chapters SET story_graph = ?, draft_story_graph = NULL, validation_report = ?, updated_at = ? WHERE project_id = ? AND slug = ?"
        };

        let res = sqlx::query(sql)
            .bind(&graph_json)
            .bind(&report_json)
            .bind(&now_str)
            .bind(project_id.to_string())
            .bind(chapter_slug)
            .execute(&self.pool)
            .await?;

        if res.rows_affected() == 0 {
            return Ok(None);
        }
        self.get_chapter_by_slug(project_id, chapter_slug).await
    }

    async fn set_chapter_release(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
        report: ValidationReport,
        release_status: &str,
        publish_at: Option<DateTime<Utc>>,
        published: bool,
    ) -> Result<Option<ChapterRecord>, RepoError> {
        let now_str = Utc::now().to_rfc3339();
        let report_json = serde_json::to_string(&report)?;
        let pub_at = publish_at.map(|d| d.to_rfc3339());
        let res = sqlx::query(
            "UPDATE chapters SET story_graph = COALESCE(draft_story_graph, story_graph), draft_story_graph = NULL, validation_report = ?, release_status = ?, publish_at = ?, is_published = ?, updated_at = ? WHERE project_id = ? AND slug = ?",
        )
        .bind(&report_json)
        .bind(release_status)
        .bind(&pub_at)
        .bind(if published { 1_i64 } else { 0_i64 })
        .bind(&now_str)
        .bind(project_id.to_string())
        .bind(chapter_slug)
        .execute(&self.pool)
        .await?;

        if res.rows_affected() == 0 {
            return Ok(None);
        }
        self.get_chapter_by_slug(project_id, chapter_slug).await
    }

    async fn update_chapter_meta(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
        new_title: Option<String>,
        move_direction: Option<i32>,
        new_volume_number: Option<i32>,
    ) -> Result<Option<ChapterSummary>, RepoError> {
        let now_str = Utc::now().to_rfc3339();
        if let Some(title) = new_title.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
            sqlx::query(
                "UPDATE chapters SET title = ?, updated_at = ? WHERE project_id = ? AND slug = ?",
            )
            .bind(&title)
            .bind(&now_str)
            .bind(project_id.to_string())
            .bind(chapter_slug)
            .execute(&self.pool)
            .await?;
        }
        if let Some(vol) = new_volume_number {
            sqlx::query(
                "UPDATE chapters SET volume_number = ?, updated_at = ? WHERE project_id = ? AND slug = ?",
            )
            .bind(vol.clamp(1, 999) as i64)
            .bind(&now_str)
            .bind(project_id.to_string())
            .bind(chapter_slug)
            .execute(&self.pool)
            .await?;
        }

        let mut chapters = self.list_chapters(project_id).await?;
        let Some(curr_idx) = chapters.iter().position(|c| c.slug == chapter_slug) else {
            return Ok(None);
        };

        if let Some(dir) = move_direction {
            let target_idx = if dir < 0 && curr_idx > 0 {
                Some(curr_idx - 1)
            } else if dir > 0 && curr_idx + 1 < chapters.len() {
                Some(curr_idx + 1)
            } else {
                None
            };
            if let Some(t_idx) = target_idx {
                chapters.swap(curr_idx, t_idx);
                for (i, ch) in chapters.iter().enumerate() {
                    sqlx::query("UPDATE chapters SET chapter_number = ? WHERE id = ?")
                        .bind((i + 1) as i64)
                        .bind(ch.id.to_string())
                        .execute(&self.pool)
                        .await?;
                }
            }
        }

        let refreshed = self.list_chapters(project_id).await?;
        Ok(refreshed.into_iter().find(|c| c.slug == chapter_slug))
    }

    async fn delete_chapter(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
    ) -> Result<bool, RepoError> {
        let res = sqlx::query("DELETE FROM chapters WHERE project_id = ? AND slug = ?")
            .bind(project_id.to_string())
            .bind(chapter_slug)
            .execute(&self.pool)
            .await?;
        if res.rows_affected() == 0 {
            return Ok(false);
        }
        let remaining = self.list_chapters(project_id).await?;
        for (i, ch) in remaining.iter().enumerate() {
            sqlx::query("UPDATE chapters SET chapter_number = ? WHERE id = ?")
                .bind((i + 1) as i64)
                .bind(ch.id.to_string())
                .execute(&self.pool)
                .await?;
        }
        Ok(true)
    }

    async fn insert_media_asset(&self, asset: MediaAssetRecord) -> Result<(), RepoError> {
        let manifest_json = serde_json::to_string(&asset.manifest)?;
        sqlx::query(
            "INSERT INTO media_assets (id, project_id, asset_kind, audio_url, original_filename, original_width, original_height, tile_count, manifest_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(asset.id.to_string())
        .bind(asset.project_id.map(|u| u.to_string()))
        .bind(&asset.asset_kind)
        .bind(&asset.audio_url)
        .bind(&asset.original_filename)
        .bind(asset.original_width as i64)
        .bind(asset.original_height as i64)
        .bind(asset.tile_count as i64)
        .bind(&manifest_json)
        .bind(asset.created_at.to_rfc3339())
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn get_media_asset(&self, id: Uuid) -> Result<Option<MediaAssetRecord>, RepoError> {
        let row: Option<SqliteMediaRow> = sqlx::query_as(
            "SELECT id, project_id, asset_kind, audio_url, original_filename, original_width, original_height, tile_count, manifest_json, created_at FROM media_assets WHERE id = ?",
        )
        .bind(id.to_string())
        .fetch_optional(&self.pool)
        .await?;
        row.map(MediaAssetRecord::try_from).transpose()
    }

    async fn list_project_media(&self, project_id: Uuid) -> Result<Vec<MediaAssetRecord>, RepoError> {
        let rows: Vec<SqliteMediaRow> = sqlx::query_as(
            "SELECT id, project_id, asset_kind, audio_url, original_filename, original_width, original_height, tile_count, manifest_json, created_at FROM media_assets WHERE project_id = ? ORDER BY created_at DESC",
        )
        .bind(project_id.to_string())
        .fetch_all(&self.pool)
        .await?;
        rows.into_iter().map(MediaAssetRecord::try_from).collect()
    }
}

// ============================================================================
// PostgreSQL Implementation
// ============================================================================

pub struct PostgresRepository {
    pool: PgPool,
}

impl PostgresRepository {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }
}

const PG_PROJECT_COLS: &str = "id, slug, title, subtitle, synopsis, author_id, author_username, author_name, primary_format, theme_preset, release_status, age_rating, estimated_minutes, tags_json, content_warnings_json, likes_count, views_count, cover_url, cover_thumbhash, is_featured, is_published, COALESCE(hidden_by_moderation, FALSE) AS hidden_by_moderation, created_at, updated_at";

#[derive(sqlx::FromRow)]
struct PgProjectRow {
    id: Uuid,
    slug: String,
    title: String,
    subtitle: String,
    synopsis: String,
    author_id: Option<Uuid>,
    author_username: String,
    author_name: String,
    primary_format: String,
    theme_preset: String,
    release_status: String,
    age_rating: String,
    estimated_minutes: i32,
    tags_json: sqlx::types::Json<Vec<String>>,
    content_warnings_json: sqlx::types::Json<Vec<String>>,
    likes_count: i32,
    views_count: i32,
    cover_url: Option<String>,
    cover_thumbhash: Option<String>,
    is_featured: bool,
    is_published: bool,
    hidden_by_moderation: bool,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl TryFrom<PgProjectRow> for ProjectRecord {
    type Error = RepoError;

    fn try_from(r: PgProjectRow) -> Result<Self, Self::Error> {
        Ok(Self {
            id: r.id,
            slug: r.slug,
            title: r.title,
            subtitle: r.subtitle,
            synopsis: r.synopsis,
            author_id: r.author_id,
            author_username: r.author_username,
            author_name: r.author_name,
            primary_format: serde_json::from_str(&format!("\"{}\"", r.primary_format))?,
            theme_preset: r.theme_preset,
            release_status: r.release_status,
            age_rating: r.age_rating,
            estimated_minutes: r.estimated_minutes,
            tags: r.tags_json.0,
            content_warnings: r.content_warnings_json.0,
            likes_count: r.likes_count as i64,
            views_count: r.views_count as i64,
            cover_url: r.cover_url,
            cover_thumbhash: r.cover_thumbhash,
            is_featured: r.is_featured,
            is_published: r.is_published,
            hidden_by_moderation: r.hidden_by_moderation,
            preview_frames: Vec::new(),
            jam_badge: None,
            created_at: r.created_at,
            updated_at: r.updated_at,
        })
    }
}

#[derive(sqlx::FromRow)]
struct PgChapterSummaryRow {
    id: Uuid,
    project_id: Uuid,
    slug: String,
    title: String,
    volume_number: i32,
    chapter_number: i32,
    release_status: String,
    publish_at: Option<DateTime<Utc>>,
    preview_token: String,
    is_published: bool,
    graph_json: sqlx::types::Json<StoryGraph>,
    updated_at: DateTime<Utc>,
}

impl From<PgChapterSummaryRow> for ChapterSummary {
    fn from(r: PgChapterSummaryRow) -> Self {
        let (page_count, has_artwork) = inspect_story_graph_artwork(&r.graph_json.0);
        Self {
            id: r.id,
            project_id: r.project_id,
            slug: r.slug,
            title: r.title,
            volume_number: r.volume_number.max(1),
            chapter_number: r.chapter_number,
            release_status: r.release_status,
            publish_at: r.publish_at,
            preview_token: r.preview_token,
            is_published: r.is_published,
            page_count,
            has_artwork,
            updated_at: r.updated_at,
        }
    }
}

#[derive(sqlx::FromRow)]
struct PgChapterRow {
    id: Uuid,
    project_id: Uuid,
    slug: String,
    title: String,
    volume_number: i32,
    chapter_number: i32,
    story_graph: sqlx::types::Json<StoryGraph>,
    draft_story_graph: Option<sqlx::types::Json<StoryGraph>>,
    validation_report: sqlx::types::Json<ValidationReport>,
    release_status: String,
    publish_at: Option<DateTime<Utc>>,
    preview_token: String,
    is_published: bool,
    updated_at: DateTime<Utc>,
}

impl From<PgChapterRow> for ChapterRecord {
    fn from(r: PgChapterRow) -> Self {
        Self {
            id: r.id,
            project_id: r.project_id,
            slug: r.slug,
            title: r.title,
            volume_number: r.volume_number.max(1),
            chapter_number: r.chapter_number,
            story_graph: r.story_graph.0,
            draft_story_graph: r.draft_story_graph.map(|j| j.0),
            validation_report: r.validation_report.0,
            release_status: r.release_status,
            publish_at: r.publish_at,
            preview_token: r.preview_token,
            is_published: r.is_published,
            updated_at: r.updated_at,
        }
    }
}

#[derive(sqlx::FromRow)]
struct PgMediaRow {
    id: Uuid,
    project_id: Option<Uuid>,
    asset_kind: String,
    audio_url: Option<String>,
    original_filename: String,
    original_width: i32,
    original_height: i32,
    tile_count: i32,
    manifest_json: sqlx::types::Json<MediaManifest>,
    created_at: DateTime<Utc>,
}

impl From<PgMediaRow> for MediaAssetRecord {
    fn from(r: PgMediaRow) -> Self {
        Self {
            id: r.id,
            project_id: r.project_id,
            asset_kind: r.asset_kind,
            audio_url: r.audio_url,
            original_filename: r.original_filename,
            original_width: r.original_width as u32,
            original_height: r.original_height as u32,
            tile_count: r.tile_count as u32,
            manifest: r.manifest_json.0,
            created_at: r.created_at,
        }
    }
}

#[async_trait]
impl ProjectRepository for PostgresRepository {
    fn driver_name(&self) -> &'static str {
        "postgres"
    }

    fn db_pool(&self) -> DbPool {
        DbPool::Postgres(self.pool.clone())
    }

    async fn migrate(&self) -> Result<(), RepoError> {
        sqlx::raw_sql(include_str!("../migrations/postgres/0001_init.sql"))
            .execute(&self.pool)
            .await?;
        sqlx::raw_sql(include_str!("../migrations/postgres/0002_platform_v3.sql"))
            .execute(&self.pool)
            .await?;
        sqlx::raw_sql(include_str!(
            "../migrations/postgres/0003_streaks_story_achievements_tiers.sql"
        ))
        .execute(&self.pool)
        .await?;
        sqlx::raw_sql(include_str!(
            "../migrations/postgres/0004_moderation_and_support.sql"
        ))
        .execute(&self.pool)
        .await?;
        sqlx::raw_sql(include_str!(
            "../migrations/postgres/0005_incubator_jams_collabs.sql"
        ))
        .execute(&self.pool)
        .await?;
        sqlx::raw_sql(include_str!(
            "../migrations/postgres/0006_retention_reactions_telegram.sql"
        ))
        .execute(&self.pool)
        .await?;
        sqlx::raw_sql(include_str!(
            "../migrations/postgres/0007_profile_showcase.sql"
        ))
        .execute(&self.pool)
        .await?;
        sqlx::raw_sql(include_str!(
            "../migrations/postgres/0008_admin_security_and_comment_votes.sql"
        ))
        .execute(&self.pool)
        .await?;
        sqlx::raw_sql(include_str!("../migrations/postgres/0009_feed_posts.sql"))
            .execute(&self.pool)
            .await?;
        for stmt in [
            "ALTER TABLE projects ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT FALSE",
            "ALTER TABLE projects ADD COLUMN IF NOT EXISTS author_id UUID REFERENCES users(id) ON DELETE SET NULL",
            "ALTER TABLE projects ADD COLUMN IF NOT EXISTS author_username TEXT NOT NULL DEFAULT 'kokoma'",
            "ALTER TABLE projects ADD COLUMN IF NOT EXISTS release_status TEXT NOT NULL DEFAULT 'ongoing'",
            "ALTER TABLE projects ADD COLUMN IF NOT EXISTS age_rating TEXT NOT NULL DEFAULT '12+'",
            "ALTER TABLE projects ADD COLUMN IF NOT EXISTS estimated_minutes INTEGER NOT NULL DEFAULT 15",
            "ALTER TABLE projects ADD COLUMN IF NOT EXISTS tags_json JSONB NOT NULL DEFAULT '[]'::jsonb",
            "ALTER TABLE projects ADD COLUMN IF NOT EXISTS content_warnings_json JSONB NOT NULL DEFAULT '[]'::jsonb",
            "ALTER TABLE projects ADD COLUMN IF NOT EXISTS likes_count INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE projects ADD COLUMN IF NOT EXISTS views_count INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE chapters ADD COLUMN IF NOT EXISTS draft_story_graph JSONB",
            "ALTER TABLE chapters ADD COLUMN IF NOT EXISTS volume_number INTEGER NOT NULL DEFAULT 1",
            "ALTER TABLE chapters ADD COLUMN IF NOT EXISTS release_status TEXT NOT NULL DEFAULT 'published'",
            "ALTER TABLE chapters ADD COLUMN IF NOT EXISTS publish_at TIMESTAMPTZ",
            "ALTER TABLE chapters ADD COLUMN IF NOT EXISTS preview_token TEXT NOT NULL DEFAULT ''",
            "ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS asset_kind TEXT NOT NULL DEFAULT 'image'",
            "ALTER TABLE media_assets ADD COLUMN IF NOT EXISTS audio_url TEXT",
            "ALTER TABLE users ADD COLUMN IF NOT EXISTS is_root BOOLEAN NOT NULL DEFAULT FALSE",
            "ALTER TABLE projects ADD COLUMN IF NOT EXISTS hidden_by_moderation BOOLEAN NOT NULL DEFAULT FALSE",
            "ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS replied_by_username TEXT",
            "UPDATE users SET is_root = TRUE WHERE lower(username) = 'kokoma' AND is_admin = TRUE AND NOT EXISTS (SELECT 1 FROM users WHERE is_root = TRUE)",
        ] {
            let _ = sqlx::query(stmt).execute(&self.pool).await;
        }
        Ok(())
    }

    async fn count_projects(&self) -> Result<i64, RepoError> {
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM projects")
            .fetch_one(&self.pool)
            .await?;
        Ok(count)
    }

    async fn list_projects(&self) -> Result<Vec<ProjectRecord>, RepoError> {
        let sql = format!(
            "SELECT {PG_PROJECT_COLS} FROM projects ORDER BY is_featured DESC, created_at ASC"
        );
        let rows: Vec<PgProjectRow> = sqlx::query_as(&sql).fetch_all(&self.pool).await?;
        rows.into_iter().map(ProjectRecord::try_from).collect()
    }

    async fn list_projects_by_author(&self, author_id: Uuid) -> Result<Vec<ProjectRecord>, RepoError> {
        let sql = format!(
            "SELECT {PG_PROJECT_COLS} FROM projects WHERE author_id = $1 ORDER BY created_at DESC"
        );
        let rows: Vec<PgProjectRow> = sqlx::query_as(&sql)
            .bind(author_id)
            .fetch_all(&self.pool)
            .await?;
        rows.into_iter().map(ProjectRecord::try_from).collect()
    }

    async fn get_project_by_slug(&self, slug: &str) -> Result<Option<ProjectRecord>, RepoError> {
        let sql = format!("SELECT {PG_PROJECT_COLS} FROM projects WHERE slug = $1");
        let row: Option<PgProjectRow> = sqlx::query_as(&sql)
            .bind(slug)
            .fetch_optional(&self.pool)
            .await?;
        row.map(ProjectRecord::try_from).transpose()
    }

    async fn create_project(&self, params: CreateProjectParams) -> Result<ProjectRecord, RepoError> {
        let fmt_str = render_mode_str(params.primary_format);
        let sql = format!(
            "INSERT INTO projects (id, slug, title, subtitle, synopsis, author_id, author_username, author_name, primary_format, theme_preset, release_status, age_rating, estimated_minutes, tags_json, content_warnings_json, cover_url, cover_thumbhash, is_featured, is_published) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19) RETURNING {PG_PROJECT_COLS}"
        );
        let row: Result<PgProjectRow, sqlx::Error> = sqlx::query_as(&sql)
            .bind(params.id)
            .bind(&params.slug)
            .bind(&params.title)
            .bind(&params.subtitle)
            .bind(&params.synopsis)
            .bind(params.author_id)
            .bind(&params.author_username)
            .bind(&params.author_name)
            .bind(&fmt_str)
            .bind(&params.theme_preset)
            .bind(&params.release_status)
            .bind(&params.age_rating)
            .bind(params.estimated_minutes)
            .bind(sqlx::types::Json(params.tags))
            .bind(sqlx::types::Json(params.content_warnings))
            .bind(&params.cover_url)
            .bind(&params.cover_thumbhash)
            .bind(params.is_featured)
            .bind(params.is_published)
            .fetch_one(&self.pool)
            .await;

        match row {
            Ok(r) => ProjectRecord::try_from(r),
            Err(sqlx::Error::Database(db_err)) if db_err.is_unique_violation() => {
                Err(RepoError::Conflict(format!(
                    "project with slug '{}' already exists",
                    params.slug
                )))
            }
            Err(e) => Err(RepoError::Sqlx(e)),
        }
    }

    async fn update_project(
        &self,
        slug: &str,
        params: UpdateProjectParams,
    ) -> Result<Option<ProjectRecord>, RepoError> {
        let Some(existing) = self.get_project_by_slug(slug).await? else {
            return Ok(None);
        };
        let title = params.title.unwrap_or(existing.title);
        let subtitle = params.subtitle.unwrap_or(existing.subtitle);
        let synopsis = params.synopsis.unwrap_or(existing.synopsis);
        let author_name = params.author_name.unwrap_or(existing.author_name);
        let primary_format = params.primary_format.unwrap_or(existing.primary_format);
        let theme_preset = params.theme_preset.unwrap_or(existing.theme_preset);
        let release_status = params.release_status.unwrap_or(existing.release_status);
        let age_rating = params.age_rating.unwrap_or(existing.age_rating);
        let estimated_minutes = params.estimated_minutes.unwrap_or(existing.estimated_minutes);
        let tags = params.tags.unwrap_or(existing.tags);
        let content_warnings = params.content_warnings.unwrap_or(existing.content_warnings);
        let cover_url = params.cover_url.or(existing.cover_url);
        let cover_thumbhash = params.cover_thumbhash.or(existing.cover_thumbhash);
        let is_published = params.is_published.unwrap_or(existing.is_published);
        let hidden_by_moderation = params
            .hidden_by_moderation
            .unwrap_or(existing.hidden_by_moderation);

        let sql = format!(
            "UPDATE projects SET title = $1, subtitle = $2, synopsis = $3, author_name = $4, primary_format = $5, theme_preset = $6, release_status = $7, age_rating = $8, estimated_minutes = $9, tags_json = $10, content_warnings_json = $11, cover_url = $12, cover_thumbhash = $13, is_published = $14, hidden_by_moderation = $15, updated_at = NOW() WHERE slug = $16 RETURNING {PG_PROJECT_COLS}"
        );
        let row: Option<PgProjectRow> = sqlx::query_as(&sql)
            .bind(&title)
            .bind(&subtitle)
            .bind(&synopsis)
            .bind(&author_name)
            .bind(render_mode_str(primary_format))
            .bind(&theme_preset)
            .bind(&release_status)
            .bind(&age_rating)
            .bind(estimated_minutes)
            .bind(sqlx::types::Json(tags))
            .bind(sqlx::types::Json(content_warnings))
            .bind(&cover_url)
            .bind(&cover_thumbhash)
            .bind(is_published)
            .bind(hidden_by_moderation)
            .bind(slug)
            .fetch_optional(&self.pool)
            .await?;
        row.map(ProjectRecord::try_from).transpose()
    }

    async fn set_featured_project(&self, slug: &str) -> Result<Option<ProjectRecord>, RepoError> {
        let Some(_) = self.get_project_by_slug(slug).await? else {
            return Ok(None);
        };
        sqlx::query("UPDATE projects SET is_featured = FALSE")
            .execute(&self.pool)
            .await?;
        let sql = format!(
            "UPDATE projects SET is_featured = TRUE, updated_at = NOW() WHERE slug = $1 RETURNING {PG_PROJECT_COLS}"
        );
        let row: Option<PgProjectRow> = sqlx::query_as(&sql)
            .bind(slug)
            .fetch_optional(&self.pool)
            .await?;
        row.map(ProjectRecord::try_from).transpose()
    }

    async fn delete_project(&self, slug: &str) -> Result<bool, RepoError> {
        let res = sqlx::query("DELETE FROM projects WHERE slug = $1")
            .bind(slug)
            .execute(&self.pool)
            .await?;
        Ok(res.rows_affected() > 0)
    }

    async fn set_project_cover(
        &self,
        project_id: Uuid,
        cover_url: Option<String>,
        cover_thumbhash: Option<String>,
    ) -> Result<(), RepoError> {
        sqlx::query(
            "UPDATE projects SET cover_url = $1, cover_thumbhash = $2, updated_at = NOW() WHERE id = $3",
        )
        .bind(cover_url)
        .bind(cover_thumbhash)
        .bind(project_id)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn list_chapters(&self, project_id: Uuid) -> Result<Vec<ChapterSummary>, RepoError> {
        let rows: Vec<PgChapterSummaryRow> = sqlx::query_as(
            "SELECT id, project_id, slug, title, COALESCE(volume_number, 1) AS volume_number, chapter_number, release_status, publish_at, preview_token, is_published, COALESCE(draft_story_graph, story_graph) AS graph_json, updated_at FROM chapters WHERE project_id = $1 ORDER BY COALESCE(volume_number, 1) ASC, chapter_number ASC",
        )
        .bind(project_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(ChapterSummary::from).collect())
    }

    async fn get_chapter_by_slug(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
    ) -> Result<Option<ChapterRecord>, RepoError> {
        let row: Option<PgChapterRow> = sqlx::query_as(
            "SELECT id, project_id, slug, title, COALESCE(volume_number, 1) AS volume_number, chapter_number, story_graph, draft_story_graph, validation_report, release_status, publish_at, preview_token, is_published, updated_at FROM chapters WHERE project_id = $1 AND slug = $2",
        )
        .bind(project_id)
        .bind(chapter_slug)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(ChapterRecord::from))
    }

    async fn upsert_chapter(&self, params: UpsertChapterParams) -> Result<ChapterRecord, RepoError> {
        let vol = params.volume_number.max(1);
        let row: PgChapterRow = sqlx::query_as(
            "INSERT INTO chapters (id, project_id, slug, title, volume_number, chapter_number, story_graph, draft_story_graph, validation_report, release_status, publish_at, preview_token, is_published, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, $8, $9, $10, $11, $12, NOW()) ON CONFLICT (project_id, slug) DO UPDATE SET title = EXCLUDED.title, volume_number = EXCLUDED.volume_number, chapter_number = EXCLUDED.chapter_number, story_graph = EXCLUDED.story_graph, validation_report = EXCLUDED.validation_report, release_status = EXCLUDED.release_status, publish_at = EXCLUDED.publish_at, is_published = EXCLUDED.is_published, updated_at = NOW() RETURNING id, project_id, slug, title, COALESCE(volume_number, 1) AS volume_number, chapter_number, story_graph, draft_story_graph, validation_report, release_status, publish_at, preview_token, is_published, updated_at",
        )
        .bind(params.id)
        .bind(params.project_id)
        .bind(&params.slug)
        .bind(&params.title)
        .bind(vol)
        .bind(params.chapter_number)
        .bind(sqlx::types::Json(params.story_graph))
        .bind(sqlx::types::Json(params.validation_report))
        .bind(&params.release_status)
        .bind(params.publish_at)
        .bind(&params.preview_token)
        .bind(params.is_published)
        .fetch_one(&self.pool)
        .await?;
        Ok(ChapterRecord::from(row))
    }

    async fn update_chapter_graph(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
        graph: StoryGraph,
        report: ValidationReport,
        draft_only: bool,
    ) -> Result<Option<ChapterRecord>, RepoError> {
        let sql = if draft_only {
            "UPDATE chapters SET draft_story_graph = $1, validation_report = $2, updated_at = NOW() WHERE project_id = $3 AND slug = $4 RETURNING id, project_id, slug, title, COALESCE(volume_number, 1) AS volume_number, chapter_number, story_graph, draft_story_graph, validation_report, release_status, publish_at, preview_token, is_published, updated_at"
        } else {
            "UPDATE chapters SET story_graph = $1, draft_story_graph = NULL, validation_report = $2, updated_at = NOW() WHERE project_id = $3 AND slug = $4 RETURNING id, project_id, slug, title, COALESCE(volume_number, 1) AS volume_number, chapter_number, story_graph, draft_story_graph, validation_report, release_status, publish_at, preview_token, is_published, updated_at"
        };
        let row: Option<PgChapterRow> = sqlx::query_as(sql)
            .bind(sqlx::types::Json(graph))
            .bind(sqlx::types::Json(report))
            .bind(project_id)
            .bind(chapter_slug)
            .fetch_optional(&self.pool)
            .await?;
        Ok(row.map(ChapterRecord::from))
    }

    async fn set_chapter_release(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
        report: ValidationReport,
        release_status: &str,
        publish_at: Option<DateTime<Utc>>,
        published: bool,
    ) -> Result<Option<ChapterRecord>, RepoError> {
        let row: Option<PgChapterRow> = sqlx::query_as(
            "UPDATE chapters SET story_graph = COALESCE(draft_story_graph, story_graph), draft_story_graph = NULL, validation_report = $1, release_status = $2, publish_at = $3, is_published = $4, updated_at = NOW() WHERE project_id = $5 AND slug = $6 RETURNING id, project_id, slug, title, COALESCE(volume_number, 1) AS volume_number, chapter_number, story_graph, draft_story_graph, validation_report, release_status, publish_at, preview_token, is_published, updated_at",
        )
        .bind(sqlx::types::Json(report))
        .bind(release_status)
        .bind(publish_at)
        .bind(published)
        .bind(project_id)
        .bind(chapter_slug)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(ChapterRecord::from))
    }

    async fn update_chapter_meta(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
        new_title: Option<String>,
        move_direction: Option<i32>,
        new_volume_number: Option<i32>,
    ) -> Result<Option<ChapterSummary>, RepoError> {
        if let Some(title) = new_title.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
            sqlx::query(
                "UPDATE chapters SET title = $1, updated_at = NOW() WHERE project_id = $2 AND slug = $3",
            )
            .bind(&title)
            .bind(project_id)
            .bind(chapter_slug)
            .execute(&self.pool)
            .await?;
        }
        if let Some(vol) = new_volume_number {
            sqlx::query(
                "UPDATE chapters SET volume_number = $1, updated_at = NOW() WHERE project_id = $2 AND slug = $3",
            )
            .bind(vol.clamp(1, 999))
            .bind(project_id)
            .bind(chapter_slug)
            .execute(&self.pool)
            .await?;
        }

        let mut chapters = self.list_chapters(project_id).await?;
        let Some(curr_idx) = chapters.iter().position(|c| c.slug == chapter_slug) else {
            return Ok(None);
        };

        if let Some(dir) = move_direction {
            let target_idx = if dir < 0 && curr_idx > 0 {
                Some(curr_idx - 1)
            } else if dir > 0 && curr_idx + 1 < chapters.len() {
                Some(curr_idx + 1)
            } else {
                None
            };
            if let Some(t_idx) = target_idx {
                chapters.swap(curr_idx, t_idx);
                for (i, ch) in chapters.iter().enumerate() {
                    sqlx::query("UPDATE chapters SET chapter_number = $1 WHERE id = $2")
                        .bind((i + 1) as i32)
                        .bind(ch.id)
                        .execute(&self.pool)
                        .await?;
                }
            }
        }

        let refreshed = self.list_chapters(project_id).await?;
        Ok(refreshed.into_iter().find(|c| c.slug == chapter_slug))
    }

    async fn delete_chapter(
        &self,
        project_id: Uuid,
        chapter_slug: &str,
    ) -> Result<bool, RepoError> {
        let res = sqlx::query("DELETE FROM chapters WHERE project_id = $1 AND slug = $2")
            .bind(project_id)
            .bind(chapter_slug)
            .execute(&self.pool)
            .await?;
        if res.rows_affected() == 0 {
            return Ok(false);
        }
        let remaining = self.list_chapters(project_id).await?;
        for (i, ch) in remaining.iter().enumerate() {
            sqlx::query("UPDATE chapters SET chapter_number = $1 WHERE id = $2")
                .bind((i + 1) as i32)
                .bind(ch.id)
                .execute(&self.pool)
                .await?;
        }
        Ok(true)
    }

    async fn insert_media_asset(&self, asset: MediaAssetRecord) -> Result<(), RepoError> {
        sqlx::query(
            "INSERT INTO media_assets (id, project_id, asset_kind, audio_url, original_filename, original_width, original_height, tile_count, manifest_json, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
        )
        .bind(asset.id)
        .bind(asset.project_id)
        .bind(&asset.asset_kind)
        .bind(&asset.audio_url)
        .bind(&asset.original_filename)
        .bind(asset.original_width as i32)
        .bind(asset.original_height as i32)
        .bind(asset.tile_count as i32)
        .bind(sqlx::types::Json(asset.manifest))
        .bind(asset.created_at)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn get_media_asset(&self, id: Uuid) -> Result<Option<MediaAssetRecord>, RepoError> {
        let row: Option<PgMediaRow> = sqlx::query_as(
            "SELECT id, project_id, asset_kind, audio_url, original_filename, original_width, original_height, tile_count, manifest_json, created_at FROM media_assets WHERE id = $1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(MediaAssetRecord::from))
    }

    async fn list_project_media(&self, project_id: Uuid) -> Result<Vec<MediaAssetRecord>, RepoError> {
        let rows: Vec<PgMediaRow> = sqlx::query_as(
            "SELECT id, project_id, asset_kind, audio_url, original_filename, original_width, original_height, tile_count, manifest_json, created_at FROM media_assets WHERE project_id = $1 ORDER BY created_at DESC",
        )
        .bind(project_id)
        .fetch_all(&self.pool)
        .await?;
        Ok(rows.into_iter().map(MediaAssetRecord::from).collect())
    }
}
