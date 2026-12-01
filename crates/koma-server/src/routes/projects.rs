use axum::extract::{Multipart, Path, Query, State};
use axum::http::StatusCode;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::Json;
use chrono::{DateTime, Utc};
use koma_core::{
    validate_graph, EdgeTrigger, EditorPosition, NodeKind, RenderMode, SceneNode, StoryEdge,
    StoryGraph, ValidationReport,
};
use koma_media::{
    run_media_benchmark, save_benchmark_report, BenchmarkReport, MediaPipeline, PipelineConfig,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::convert::Infallible;
use std::time::Duration;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::StreamExt;
use uuid::Uuid;

use crate::auth::{
    ensure_can_manage_project, ensure_is_admin, ensure_project_accessible, AuthUser,
    OptionalAuthUser,
};
use crate::db_auth;
use crate::db_community;
use crate::db_reader;
use crate::error::ApiError;
use crate::jobs::{JobStatus, MediaJobEvent};
use crate::models::{ProjectExportBundle, ProjectViewerState, UserPublic};
use crate::repo::{
    ChapterRecord, ChapterSummary, CreateProjectParams, MediaAssetRecord, MediaManifest,
    ProjectRecord, UpdateProjectParams, UpsertChapterParams,
};
use crate::routes::AppState;
use crate::seed::upload_processed_asset;

fn generate_preview_token() -> String {
    format!("beta_{}", &Uuid::new_v4().simple().to_string()[..16])
}

fn is_chapter_readable_by_public(ch: &ChapterSummary, preview_query: Option<&str>) -> bool {
    if let Some(tok) = preview_query {
        if !tok.is_empty() && !ch.preview_token.is_empty() && tok == ch.preview_token {
            return true;
        }
    }
    if ch.release_status == "published" || ch.is_published {
        return true;
    }
    if ch.release_status == "scheduled" {
        if let Some(pub_at) = ch.publish_at {
            return pub_at <= Utc::now();
        }
    }
    false
}

fn redact_chapter_summary(mut ch: ChapterSummary, can_manage: bool) -> ChapterSummary {
    if !can_manage {
        ch.preview_token.clear();
    }
    ch
}

fn redact_chapter_record(mut ch: ChapterRecord, can_manage: bool) -> ChapterRecord {
    if !can_manage {
        ch.preview_token.clear();
        ch.draft_story_graph = None;
    }
    ch
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CatalogQuery {
    pub q: Option<String>,
    pub format: Option<RenderMode>,
    pub status: Option<String>,
    pub duration: Option<String>,
    pub include_tags: Option<String>,
    pub exclude_tags: Option<String>,
    pub sort: Option<String>,
    #[serde(default)]
    pub include_drafts: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectListResponse {
    pub projects: Vec<ProjectRecord>,
}

pub async fn list_projects(
    State(state): State<AppState>,
    OptionalAuthUser(viewer): OptionalAuthUser,
    Query(query): Query<CatalogQuery>,
) -> Result<Json<ProjectListResponse>, ApiError> {
    let all = state
        .repo
        .list_projects()
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let q_lower = query
        .q
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty());

    let include_tags: Vec<String> = query
        .include_tags
        .as_deref()
        .unwrap_or_default()
        .split(',')
        .map(|t| t.trim().to_lowercase())
        .filter(|t| !t.is_empty())
        .collect();

    let exclude_tags: Vec<String> = query
        .exclude_tags
        .as_deref()
        .unwrap_or_default()
        .split(',')
        .map(|t| t.trim().to_lowercase())
        .filter(|t| !t.is_empty())
        .collect();

    let mut filtered: Vec<ProjectRecord> = all
        .into_iter()
        .filter(|p| {
            let is_owner = viewer
                .as_ref()
                .map(|u| u.is_admin || p.author_id == Some(u.id))
                .unwrap_or(false);
            if !p.is_published && !(query.include_drafts && is_owner) {
                return false;
            }
            if let Some(fmt) = query.format {
                if p.primary_format != fmt {
                    return false;
                }
            }
            if let Some(ref st) = query.status {
                if st != "all" && !st.is_empty() && p.release_status != *st {
                    return false;
                }
            }
            if let Some(ref dur) = query.duration {
                match dur.as_str() {
                    "short" if p.estimated_minutes > 10 => return false,
                    "medium" if !(11..=35).contains(&p.estimated_minutes) => return false,
                    "long" if p.estimated_minutes <= 35 => return false,
                    _ => {}
                }
            }
            let p_tags_lower: Vec<String> = p.tags.iter().map(|t| t.to_lowercase()).collect();
            let p_rating_lower = p.age_rating.to_lowercase();
            for inc in &include_tags {
                if !p_tags_lower.contains(inc) && p_rating_lower != *inc {
                    return false;
                }
            }
            for exc in &exclude_tags {
                if p_tags_lower.contains(exc) || p_rating_lower == *exc {
                    return false;
                }
            }
            if let Some(ref q) = q_lower {
                let hay = format!(
                    "{} {} {} {} {} {}",
                    p.title,
                    p.subtitle,
                    p.synopsis,
                    p.author_name,
                    p.author_username,
                    p.tags.join(" ")
                )
                .to_lowercase();
                if !hay.contains(q) {
                    return false;
                }
            }
            true
        })
        .collect();

    match query.sort.as_deref().unwrap_or("featured") {
        "popular" => filtered.sort_by(|a, b| {
            b.likes_count
                .cmp(&a.likes_count)
                .then_with(|| b.views_count.cmp(&a.views_count))
        }),
        "newest" => filtered.sort_by(|a, b| b.created_at.cmp(&a.created_at)),
        "duration" => filtered.sort_by(|a, b| a.estimated_minutes.cmp(&b.estimated_minutes)),
        _ => {}
    }

    let pool = state.repo.db_pool();
    let _ = crate::db_incubator::enrich_projects_with_previews_and_jams(&pool, &mut filtered).await;

    Ok(Json(ProjectListResponse { projects: filtered }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectRequest {
    pub slug: String,
    pub title: String,
    #[serde(default)]
    pub subtitle: String,
    #[serde(default)]
    pub synopsis: String,
    pub primary_format: RenderMode,
    #[serde(default = "default_theme")]
    pub theme_preset: String,
    #[serde(default = "default_status")]
    pub release_status: String,
    #[serde(default = "default_rating")]
    pub age_rating: String,
    #[serde(default = "default_minutes")]
    pub estimated_minutes: i32,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub content_warnings: Vec<String>,
    #[serde(default)]
    pub cover_url: Option<String>,
    #[serde(default)]
    pub cover_thumbhash: Option<String>,
}

fn default_theme() -> String {
    "midnight-berry".to_string()
}
fn default_status() -> String {
    "ongoing".to_string()
}
fn default_rating() -> String {
    "12+".to_string()
}
fn default_minutes() -> i32 {
    15
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDetailResponse {
    pub project: ProjectRecord,
    pub chapters: Vec<ChapterSummary>,
    pub active_chapter: Option<ChapterRecord>,
    pub viewer: ProjectViewerState,
    pub bookmarks_count: i64,
    pub author_social_links: crate::models::SocialLinks,
    pub author_avatar_url: Option<String>,
}

pub async fn create_project(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    Json(req): Json<CreateProjectRequest>,
) -> Result<(StatusCode, Json<ProjectDetailResponse>), ApiError> {
    let slug = req.slug.trim().to_lowercase();
    if slug.is_empty() || !slug.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err(ApiError::BadRequest(
            "Адрес (slug) может содержать только строчные латинские буквы, цифры и дефис."
                .to_string(),
        ));
    }
    if req.title.trim().is_empty() {
        return Err(ApiError::BadRequest("Укажите название произведения.".to_string()));
    }
    let clean_cover =
        crate::security::sanitize_media_or_https_url(req.cover_url, "Обложка", false)?;

    let project_id = Uuid::new_v4();
    let project = state
        .repo
        .create_project(CreateProjectParams {
            id: project_id,
            slug,
            title: req.title.trim().to_string(),
            subtitle: req.subtitle,
            synopsis: req.synopsis,
            author_id: Some(user.id),
            author_username: user.username.clone(),
            author_name: user.display_name.clone(),
            primary_format: req.primary_format,
            theme_preset: req.theme_preset,
            release_status: req.release_status,
            age_rating: req.age_rating,
            estimated_minutes: req.estimated_minutes.clamp(1, 6000),
            tags: req.tags,
            content_warnings: req.content_warnings,
            cover_url: clean_cover,
            cover_thumbhash: req.cover_thumbhash.filter(|h| !h.trim().is_empty()),
            is_featured: false,
            // New projects ALWAYS start as private Drafts until at least 1 chapter with artwork is published!
            is_published: false,
        })
        .await
        .map_err(|e| match e {
            crate::repo::RepoError::Conflict(msg) => ApiError::Conflict(msg),
            other => ApiError::Database(other.to_string()),
        })?;

    let starter_graph = build_starter_graph(req.primary_format);
    let report = validate_graph(&starter_graph);
    let chapter = state
        .repo
        .upsert_chapter(UpsertChapterParams {
            id: Uuid::new_v4(),
            project_id,
            slug: "ch-1".to_string(),
            title: "Глава 1".to_string(),
            volume_number: 1,
            chapter_number: 1,
            story_graph: starter_graph,
            validation_report: report,
            release_status: "draft".to_string(),
            publish_at: None,
            preview_token: generate_preview_token(),
            is_published: false,
        })
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let pool = state.repo.db_pool();
    let _ = db_reader::grant_achievement(&pool, user.id, "world_architect").await;
    let viewer = db_community::get_project_viewer_state(&pool, Some(&user), &project)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let chapters = state
        .repo
        .list_chapters(project_id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok((
        StatusCode::CREATED,
        Json(ProjectDetailResponse {
            project,
            chapters,
            active_chapter: Some(chapter),
            viewer,
            bookmarks_count: 0,
            author_social_links: user.social_links.clone(),
            author_avatar_url: user.avatar_url.clone(),
        }),
    ))
}

async fn lookup_project_with_legacy_alias(
    state: &AppState,
    slug: &str,
) -> Result<Option<ProjectRecord>, ApiError> {
    let direct = state
        .repo
        .get_project_by_slug(slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    if direct.is_some() {
        return Ok(direct);
    }
    if slug == "illusion-of-paradise" {
        return state
            .repo
            .get_project_by_slug("azure-dome")
            .await
            .map_err(|e| ApiError::Database(e.to_string()));
    }
    Ok(None)
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PreviewQuery {
    pub preview: Option<String>,
}

pub async fn get_project(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    OptionalAuthUser(user): OptionalAuthUser,
    Query(pq): Query<PreviewQuery>,
) -> Result<Json<ProjectDetailResponse>, ApiError> {
    let mut project = lookup_project_with_legacy_alias(&state, &slug)
        .await?
        .ok_or_else(|| ApiError::NotFound(format!("Произведение '{slug}' не найдено")))?;

    let pool = state.repo.db_pool();
    let _ = crate::db_incubator::enrich_projects_with_previews_and_jams(
        &pool,
        std::slice::from_mut(&mut project),
    )
    .await;
    let viewer = db_community::get_project_viewer_state(&pool, user.as_ref(), &project)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    if !project.is_published && !viewer.can_manage {
        return Err(ApiError::NotFound(format!("Произведение '{slug}' скрыто автором")));
    }

    let raw_chapters = state
        .repo
        .list_chapters(project.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let visible_chapters: Vec<ChapterSummary> = raw_chapters
        .into_iter()
        .filter(|ch| viewer.can_manage || is_chapter_readable_by_public(ch, pq.preview.as_deref()))
        .map(|ch| redact_chapter_summary(ch, viewer.can_manage))
        .collect();

    let active_chapter = if let Some(first) = visible_chapters.first() {
        state
            .repo
            .get_chapter_by_slug(project.id, &first.slug)
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?
            .map(|c| redact_chapter_record(c, viewer.can_manage))
    } else {
        None
    };

    let author_profile = if let Some(aid) = project.author_id {
        db_auth::get_user_by_id(&pool, aid).await.ok().flatten()
    } else if !project.author_username.is_empty() {
        db_auth::get_user_by_username(&pool, &project.author_username)
            .await
            .ok()
            .flatten()
    } else {
        None
    };
    let (author_social_links, author_avatar_url) = match author_profile {
        Some(a) => (a.social_links, a.avatar_url),
        None => (crate::models::SocialLinks::default(), None),
    };

    let bookmarks_count = db_community::count_project_bookmarks(&pool, project.id)
        .await
        .unwrap_or(0);

    Ok(Json(ProjectDetailResponse {
        project,
        chapters: visible_chapters,
        active_chapter,
        viewer,
        bookmarks_count,
        author_social_links,
        author_avatar_url,
    }))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProjectRequest {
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
}

pub async fn update_project(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
    Json(req): Json<UpdateProjectRequest>,
) -> Result<Json<ProjectRecord>, ApiError> {
    let existing = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    ensure_can_manage_project(&user, &existing)?;

    if req.is_published == Some(true) {
        if existing.hidden_by_moderation && !user.is_admin {
            return Err(ApiError::Forbidden(
                "Это произведение скрыто модерацией. Обратитесь в поддержку после устранения замечаний."
                    .to_string(),
            ));
        }
        let chs = state
            .repo
            .list_chapters(existing.id)
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?;
        let has_published_ch = chs
            .iter()
            .any(|c| c.is_published || c.release_status == "published");
        if !has_published_ch {
            return Err(ApiError::BadRequest(
                "Опубликуйте хотя бы одну главу с иллюстрациями, чтобы вывести произведение в общий каталог."
                    .to_string(),
            ));
        }
    }

    let clean_cover =
        crate::security::sanitize_media_or_https_url(req.cover_url, "Обложка", true)?;

    let updated = state
        .repo
        .update_project(
            &slug,
            UpdateProjectParams {
                title: req
                    .title
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty()),
                subtitle: req.subtitle,
                synopsis: req.synopsis,
                author_name: req.author_name,
                primary_format: req.primary_format,
                theme_preset: req.theme_preset,
                release_status: req.release_status,
                age_rating: req.age_rating,
                estimated_minutes: req.estimated_minutes.map(|m| m.clamp(1, 6000)),
                tags: req.tags,
                content_warnings: req.content_warnings,
                cover_url: clean_cover,
                cover_thumbhash: req.cover_thumbhash,
                is_published: req.is_published,
                hidden_by_moderation: if req.is_published == Some(true) && user.is_admin {
                    Some(false)
                } else {
                    None
                },
            },
        )
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    Ok(Json(updated))
}

pub async fn feature_project(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
) -> Result<Json<ProjectRecord>, ApiError> {
    // Strict RBAC: only platform admin / chief editor may promote a title to Work of the Week
    ensure_is_admin(&user)?;

    let _existing = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    let featured = state
        .repo
        .set_featured_project(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    Ok(Json(featured))
}

pub async fn delete_project(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
) -> Result<StatusCode, ApiError> {
    let existing = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    ensure_can_manage_project(&user, &existing)?;

    state
        .repo
        .delete_project(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn export_project(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
) -> Result<Json<ProjectExportBundle>, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    ensure_can_manage_project(&user, &project)?;

    let summaries = state
        .repo
        .list_chapters(project.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let mut chapters = Vec::with_capacity(summaries.len());
    for s in summaries {
        if let Some(ch) = state
            .repo
            .get_chapter_by_slug(project.id, &s.slug)
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?
        {
            chapters.push(ch);
        }
    }

    Ok(Json(ProjectExportBundle {
        format_version: 1,
        exported_at: Utc::now(),
        project,
        chapters,
    }))
}

/// Public read-only book export (`GET /api/v1/projects/{slug}/book`) so ANY reader (including
/// guests) can download a published Light Novel in EPUB / FB2 / DOCX / TXT / ZIP.
pub async fn export_public_book(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    OptionalAuthUser(user): OptionalAuthUser,
) -> Result<Json<ProjectExportBundle>, ApiError> {
    let project = lookup_project_with_legacy_alias(&state, &slug)
        .await?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    ensure_project_accessible(&project, user.as_ref())?;

    let can_manage = user
        .as_ref()
        .map(|u| u.is_admin || project.author_id == Some(u.id))
        .unwrap_or(false);

    let summaries = state
        .repo
        .list_chapters(project.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let mut chapters = Vec::new();
    for s in summaries {
        if !can_manage && !is_chapter_readable_by_public(&s, None) {
            continue;
        }
        if let Some(ch) = state
            .repo
            .get_chapter_by_slug(project.id, &s.slug)
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?
        {
            chapters.push(redact_chapter_record(ch, false));
        }
    }

    Ok(Json(ProjectExportBundle {
        format_version: 1,
        exported_at: Utc::now(),
        project,
        chapters,
    }))
}

pub async fn import_project(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    Json(bundle): Json<ProjectExportBundle>,
) -> Result<(StatusCode, Json<ProjectRecord>), ApiError> {
    let base_slug = bundle.project.slug.trim().to_lowercase();
    let final_slug = if state
        .repo
        .get_project_by_slug(&base_slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .is_some()
    {
        format!("{base_slug}-{}", &Uuid::new_v4().simple().to_string()[..4])
    } else {
        base_slug
    };

    let clean_cover = crate::security::sanitize_media_or_https_url(
        bundle.project.cover_url,
        "Обложка",
        false,
    )?;

    for ch in &bundle.chapters {
        crate::security::validate_story_graph_media_urls(&ch.story_graph)?;
    }

    let new_proj_id = Uuid::new_v4();
    let created = state
        .repo
        .create_project(CreateProjectParams {
            id: new_proj_id,
            slug: final_slug,
            title: bundle.project.title,
            subtitle: bundle.project.subtitle,
            synopsis: bundle.project.synopsis,
            author_id: Some(user.id),
            author_username: user.username,
            author_name: user.display_name,
            primary_format: bundle.project.primary_format,
            theme_preset: bundle.project.theme_preset,
            release_status: bundle.project.release_status,
            age_rating: bundle.project.age_rating,
            estimated_minutes: bundle.project.estimated_minutes.clamp(1, 600),
            tags: bundle.project.tags,
            content_warnings: bundle.project.content_warnings,
            cover_url: clean_cover,
            cover_thumbhash: bundle.project.cover_thumbhash,
            is_featured: false,
            is_published: false,
        })
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    for ch in bundle.chapters {
        let report = validate_graph(&ch.story_graph);
        state
            .repo
            .upsert_chapter(UpsertChapterParams {
                id: Uuid::new_v4(),
                project_id: new_proj_id,
                slug: ch.slug,
                title: ch.title,
                volume_number: ch.volume_number.max(1),
                chapter_number: ch.chapter_number,
                story_graph: ch.story_graph,
                validation_report: report,
                release_status: "draft".to_string(),
                publish_at: None,
                preview_token: generate_preview_token(),
                is_published: false,
            })
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?;
    }

    Ok((StatusCode::CREATED, Json(created)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateChapterRequest {
    pub title: String,
    pub slug: Option<String>,
    #[serde(default)]
    pub volume_number: Option<i32>,
}

pub async fn create_chapter(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
    Json(req): Json<CreateChapterRequest>,
) -> Result<(StatusCode, Json<ChapterRecord>), ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    ensure_can_manage_project(&user, &project)?;

    let existing = state
        .repo
        .list_chapters(project.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    let next_num = existing
        .iter()
        .map(|c| c.chapter_number)
        .max()
        .unwrap_or(0)
        + 1;

    let inherited_vol = existing.last().map(|c| c.volume_number).unwrap_or(1);
    let volume_number = req.volume_number.unwrap_or(inherited_vol).clamp(1, 999);

    let ch_slug = req
        .slug
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("ch-{next_num}"));

    let ch_title = if req.title.trim().is_empty() {
        format!("Глава {next_num}")
    } else {
        req.title.trim().to_string()
    };

    let starter_graph = build_starter_graph(project.primary_format);
    let report = validate_graph(&starter_graph);
    let created = state
        .repo
        .upsert_chapter(UpsertChapterParams {
            id: Uuid::new_v4(),
            project_id: project.id,
            slug: ch_slug,
            title: ch_title,
            volume_number,
            chapter_number: next_num,
            story_graph: starter_graph,
            validation_report: report,
            release_status: "draft".to_string(),
            publish_at: None,
            preview_token: generate_preview_token(),
            is_published: false,
        })
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok((StatusCode::CREATED, Json(created)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkChapterItemInput {
    pub title: String,
    #[serde(default)]
    pub volume_number: Option<i32>,
    pub story_graph: StoryGraph,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkCreateChaptersRequest {
    pub chapters: Vec<BulkChapterItemInput>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkCreateChaptersResponse {
    pub created: Vec<ChapterSummary>,
}

pub async fn bulk_create_chapters(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
    Json(req): Json<BulkCreateChaptersRequest>,
) -> Result<(StatusCode, Json<BulkCreateChaptersResponse>), ApiError> {
    if req.chapters.is_empty() || req.chapters.len() > 200 {
        return Err(ApiError::BadRequest(
            "За один импорт можно создать от 1 до 200 глав.".to_string(),
        ));
    }
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    ensure_can_manage_project(&user, &project)?;

    let existing = state
        .repo
        .list_chapters(project.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let mut next_num = existing
        .iter()
        .map(|c| c.chapter_number)
        .max()
        .unwrap_or(0);
    let default_vol = existing.last().map(|c| c.volume_number).unwrap_or(1);

    for item in &req.chapters {
        crate::security::validate_story_graph_media_urls(&item.story_graph)?;
    }

    for item in req.chapters {
        next_num += 1;
        let vol = item.volume_number.unwrap_or(default_vol).clamp(1, 999);
        let ch_title = if item.title.trim().is_empty() {
            format!("Глава {next_num}")
        } else {
            item.title.trim().chars().take(160).collect()
        };
        let ch_slug = format!("ch-{next_num}-{}", &Uuid::new_v4().simple().to_string()[..4]);
        let report = validate_graph(&item.story_graph);
        state
            .repo
            .upsert_chapter(UpsertChapterParams {
                id: Uuid::new_v4(),
                project_id: project.id,
                slug: ch_slug,
                title: ch_title,
                volume_number: vol,
                chapter_number: next_num,
                story_graph: item.story_graph,
                validation_report: report,
                release_status: "draft".to_string(),
                publish_at: None,
                preview_token: generate_preview_token(),
                is_published: false,
            })
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?;
    }

    let created = state
        .repo
        .list_chapters(project.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok((StatusCode::CREATED, Json(BulkCreateChaptersResponse { created })))
}

pub async fn get_chapter(
    State(state): State<AppState>,
    Path((slug, chapter_slug)): Path<(String, String)>,
    OptionalAuthUser(user): OptionalAuthUser,
    Query(pq): Query<PreviewQuery>,
) -> Result<Json<ChapterRecord>, ApiError> {
    let project = lookup_project_with_legacy_alias(&state, &slug)
        .await?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    let can_manage = user
        .as_ref()
        .map(|u| u.is_admin || project.author_id == Some(u.id))
        .unwrap_or(false);

    let chapter = state
        .repo
        .get_chapter_by_slug(project.id, &chapter_slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| {
            ApiError::NotFound(format!(
                "Глава '{chapter_slug}' не найдена в произведении '{slug}'"
            ))
        })?;

    let (page_count, has_artwork) = crate::repo::inspect_story_graph_artwork(
        chapter
            .draft_story_graph
            .as_ref()
            .unwrap_or(&chapter.story_graph),
    );
    let summary_check = ChapterSummary {
        id: chapter.id,
        project_id: chapter.project_id,
        slug: chapter.slug.clone(),
        title: chapter.title.clone(),
        volume_number: chapter.volume_number,
        chapter_number: chapter.chapter_number,
        release_status: chapter.release_status.clone(),
        publish_at: chapter.publish_at,
        preview_token: chapter.preview_token.clone(),
        is_published: chapter.is_published,
        page_count,
        has_artwork,
        updated_at: chapter.updated_at,
    };

    if !can_manage && !is_chapter_readable_by_public(&summary_check, pq.preview.as_deref()) {
        return Err(ApiError::Forbidden(
            "Эта глава находится в черновиках или ожидает выхода по таймеру.".to_string(),
        ));
    }

    Ok(Json(redact_chapter_record(chapter, can_manage)))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PatchChapterRequest {
    pub title: Option<String>,
    pub move_direction: Option<i32>,
    pub volume_number: Option<i32>,
}

pub async fn patch_chapter(
    State(state): State<AppState>,
    Path((slug, chapter_slug)): Path<(String, String)>,
    AuthUser(user): AuthUser,
    Json(req): Json<PatchChapterRequest>,
) -> Result<Json<ChapterSummary>, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    ensure_can_manage_project(&user, &project)?;

    let updated = state
        .repo
        .update_chapter_meta(
            project.id,
            &chapter_slug,
            req.title,
            req.move_direction,
            req.volume_number,
        )
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| {
            ApiError::NotFound(format!(
                "Глава '{chapter_slug}' не найдена в произведении '{slug}'"
            ))
        })?;

    Ok(Json(updated))
}

pub async fn delete_chapter_route(
    State(state): State<AppState>,
    Path((slug, chapter_slug)): Path<(String, String)>,
    AuthUser(user): AuthUser,
) -> Result<StatusCode, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    ensure_can_manage_project(&user, &project)?;

    let existing = state
        .repo
        .list_chapters(project.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    if existing.len() <= 1 {
        return Err(ApiError::BadRequest(
            "Нельзя удалить единственную главу произведения.".to_string(),
        ));
    }

    let deleted = state
        .repo
        .delete_chapter(project.id, &chapter_slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    if !deleted {
        return Err(ApiError::NotFound(format!(
            "Глава '{chapter_slug}' не найдена"
        )));
    }

    // If zero published chapters remain, move project back to private Drafts automatically
    let remaining = state
        .repo
        .list_chapters(project.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let any_published = remaining
        .iter()
        .any(|c| c.is_published || c.release_status == "published");
    if !any_published && project.is_published {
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

    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveGraphRequest {
    pub story_graph: StoryGraph,
    #[serde(default)]
    pub draft_only: bool,
}

pub async fn save_chapter_graph(
    State(state): State<AppState>,
    Path((slug, chapter_slug)): Path<(String, String)>,
    AuthUser(user): AuthUser,
    Json(req): Json<SaveGraphRequest>,
) -> Result<Json<ChapterRecord>, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    ensure_can_manage_project(&user, &project)?;
    crate::security::validate_story_graph_media_urls(&req.story_graph)?;

    let report = validate_graph(&req.story_graph);
    let chapter = state
        .repo
        .update_chapter_graph(
            project.id,
            &chapter_slug,
            req.story_graph,
            report,
            req.draft_only,
        )
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| {
            ApiError::NotFound(format!(
                "chapter '{chapter_slug}' not found in project '{slug}'"
            ))
        })?;

    Ok(Json(chapter))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PublishChapterRequest {
    #[serde(default)]
    pub release_status: Option<String>,
    #[serde(default)]
    pub publish_at: Option<DateTime<Utc>>,
}

pub async fn publish_chapter(
    State(state): State<AppState>,
    Path((slug, chapter_slug)): Path<(String, String)>,
    AuthUser(user): AuthUser,
    body: Option<Json<PublishChapterRequest>>,
) -> Result<Json<ChapterRecord>, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    ensure_can_manage_project(&user, &project)?;

    let chapter = state
        .repo
        .get_chapter_by_slug(project.id, &chapter_slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| {
            ApiError::NotFound(format!(
                "chapter '{chapter_slug}' not found in project '{slug}'"
            ))
        })?;

    let req = body.map(|b| b.0).unwrap_or_default();
    let target_status = req
        .release_status
        .unwrap_or_else(|| "published".to_string());

    let graph_to_check = chapter
        .draft_story_graph
        .as_ref()
        .unwrap_or(&chapter.story_graph);
    let report = validate_graph(graph_to_check);

    if target_status != "draft" {
        if project.hidden_by_moderation && !user.is_admin {
            return Err(ApiError::Forbidden(
                "Произведение скрыто модерацией - публикация глав временно заблокирована до снятия ограничения."
                    .to_string(),
            ));
        }
        crate::security::validate_story_graph_media_urls(graph_to_check)?;
        let (_, has_any_art) = crate::repo::inspect_story_graph_artwork(graph_to_check);
        if !has_any_art {
            return Err(ApiError::BadRequest(
                "Загрузите хотя бы одну страницу или иллюстрацию перед публикацией главы."
                    .to_string(),
            ));
        }
        if matches!(
            graph_to_check.render_mode,
            RenderMode::MangaPagedRtl | RenderMode::ComicPagedLtr | RenderMode::ManhwaScroll
        ) {
            let empty_pages = graph_to_check
                .nodes
                .iter()
                .filter(|n| {
                    let is_spacer = n.spacer_height_px.unwrap_or(0) > 0;
                    let has_anim = n
                        .animated_loop_url
                        .as_deref()
                        .map(|s| !s.trim().is_empty())
                        .unwrap_or(false);
                    !is_spacer
                        && !has_anim
                        && !n.layers.iter().any(|l| match &l.content {
                            koma_core::LayerContent::TiledImage { tiles, .. } => !tiles.is_empty(),
                            _ => false,
                        })
                })
                .count();
            if empty_pages > 0 {
                return Err(ApiError::BadRequest(format!(
                    "В главе остались пустые страницы без иллюстраций ({empty_pages} шт.). Загрузите изображения или удалите пустые заглушки перед публикацией."
                )));
            }
        }
        if !report.is_valid {
            let report_val =
                serde_json::to_value(&report).map_err(|e| ApiError::Internal(e.to_string()))?;
            return Err(ApiError::ValidationFailed(report_val));
        }
    }

    let was_already_published = chapter.is_published || chapter.release_status == "published";
    let is_pub = target_status == "published";
    let updated = state
        .repo
        .set_chapter_release(
            project.id,
            &chapter_slug,
            report,
            &target_status,
            req.publish_at,
            is_pub,
        )
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound("chapter disappeared during publish".to_string()))?;

    if is_pub {
        if !project.is_published {
            let _ = state
                .repo
                .update_project(
                    &project.slug,
                    UpdateProjectParams {
                        is_published: Some(true),
                        ..Default::default()
                    },
                )
                .await;
        }
        if !was_already_published {
            if let Some(author_id) = project.author_id {
                let _ = db_auth::notify_author_followers(
                    &state.repo.db_pool(),
                    author_id,
                    "new_chapter",
                    &format!("Новая глава: {}", project.title),
                    &format!("Вышла «{}» от {}", updated.title, project.author_name),
                    &format!("/read/{}/{}", project.slug, updated.slug),
                )
                .await;
            }
        }
    } else if project.is_published {
        if let Ok(chs) = state.repo.list_chapters(project.id).await {
            let any_pub = chs
                .iter()
                .any(|c| c.is_published || c.release_status == "published");
            if !any_pub {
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
        }
    }

    Ok(Json(updated))
}

#[derive(Deserialize)]
#[serde(untagged)]
pub enum ValidateGraphPayload {
    Wrapped {
        #[serde(alias = "storyGraph")]
        graph: StoryGraph,
    },
    Direct(StoryGraph),
}

pub async fn validate_graph_endpoint(
    Json(payload): Json<ValidateGraphPayload>,
) -> Json<ValidationReport> {
    let graph = match payload {
        ValidateGraphPayload::Wrapped { graph } => graph,
        ValidateGraphPayload::Direct(graph) => graph,
    };
    Json(validate_graph(&graph))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaLibraryResponse {
    pub assets: Vec<MediaAssetRecord>,
}

pub async fn list_project_media(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
) -> Result<Json<MediaLibraryResponse>, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    ensure_can_manage_project(&user, &project)?;

    let assets = state
        .repo
        .list_project_media(project.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(MediaLibraryResponse { assets }))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UploadQuery {
    #[serde(default)]
    pub wait: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadAcceptedResponse {
    pub job_id: Uuid,
    pub status: JobStatus,
    pub status_url: String,
    pub events_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_url: Option<String>,
}

pub async fn upload_media(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    Query(query): Query<UploadQuery>,
    mut multipart: Multipart,
) -> Result<Response, ApiError> {
    let mut file_bytes: Option<Vec<u8>> = None;
    let mut filename = "upload.png".to_string();
    let mut content_type_hint = String::new();
    let mut project_id: Option<Uuid> = None;
    let mut max_tile_height: u32 = koma_media::DEFAULT_MAX_TILE_HEIGHT;
    let mut encode_avif = false;
    let mut webp_quality: Option<f32> = None;
    let mut auto_trim = false;
    let mut auto_levels = false;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| ApiError::BadRequest(format!("invalid multipart payload: {e}")))?
    {
        let name = field.name().unwrap_or_default().to_string();
        match name.as_str() {
            "file" => {
                if let Some(fname) = field.file_name() {
                    if !fname.trim().is_empty() {
                        filename = fname.to_string();
                    }
                }
                if let Some(ct) = field.content_type() {
                    content_type_hint = ct.to_string();
                }
                let data = field
                    .bytes()
                    .await
                    .map_err(|e| ApiError::BadRequest(format!("failed reading file: {e}")))?;
                file_bytes = Some(data.to_vec());
            }
            "projectId" => {
                if let Ok(txt) = field.text().await {
                    if let Ok(id) = Uuid::parse_str(txt.trim()) {
                        project_id = Some(id);
                    }
                }
            }
            "maxTileHeight" => {
                if let Ok(txt) = field.text().await {
                    if let Ok(h) = txt.trim().parse::<u32>() {
                        max_tile_height = h.clamp(256, 4096);
                    }
                }
            }
            "encodeAvif" => {
                if let Ok(txt) = field.text().await {
                    encode_avif =
                        matches!(txt.trim().to_lowercase().as_str(), "1" | "true" | "yes");
                }
            }
            "webpQuality" => {
                if let Ok(txt) = field.text().await {
                    if let Ok(q) = txt.trim().parse::<f32>() {
                        webp_quality = Some(q.clamp(60.0, 96.0));
                    }
                }
            }
            "autoTrim" => {
                if let Ok(txt) = field.text().await {
                    auto_trim =
                        matches!(txt.trim().to_lowercase().as_str(), "1" | "true" | "yes");
                }
            }
            "autoLevels" => {
                if let Ok(txt) = field.text().await {
                    auto_levels =
                        matches!(txt.trim().to_lowercase().as_str(), "1" | "true" | "yes");
                }
            }
            _ => {}
        }
    }

    // Verify ownership if uploading into a specific project (prevents IDOR media injection)
    if let Some(pid) = project_id {
        verify_project_id_ownership(&state, &user, pid).await?;
    }

    let bytes = file_bytes
        .ok_or_else(|| ApiError::BadRequest("multipart field 'file' is required".to_string()))?;
    if bytes.is_empty() {
        return Err(ApiError::BadRequest("Загруженный файл пуст.".to_string()));
    }

    // Strict security gate: reject SVG/XML uploads (prevents stored XSS)
    if crate::security::looks_like_svg(&filename, &content_type_hint, &bytes) {
        return Err(ApiError::BadRequest(
            "Загрузка SVG запрещена по соображениям безопасности. Используйте PNG, JPG или WebP."
                .to_string(),
        ));
    }

    // Rate-limit rapid burst abuse while still permitting multi-page chapter batches
    state.rate_limiter.check(user.id, "media_upload", 80)?;

    // Check if custom font file (.ttf, .otf, .woff, .woff2)
    let lower_fn = filename.to_lowercase();
    let is_font = content_type_hint.starts_with("font/")
        || lower_fn.ends_with(".ttf")
        || lower_fn.ends_with(".otf")
        || lower_fn.ends_with(".woff")
        || lower_fn.ends_with(".woff2");

    if is_font {
        const MAX_FONT_BYTES: usize = 10 * 1024 * 1024;
        if bytes.len() > MAX_FONT_BYTES {
            return Err(ApiError::BadRequest(
                "Размер файла шрифта превышает лимит 10 МБ.".to_string(),
            ));
        }
        let (ext, mime) = crate::security::verify_font_magic_bytes(&bytes)?;
        let asset_id = Uuid::new_v4();
        let key = format!("fonts/{asset_id}.{ext}");
        let url = state
            .storage
            .put_object(&key, mime, &bytes)
            .await
            .map_err(|e| ApiError::Media(e.to_string()))?;

        let record = MediaAssetRecord {
            id: asset_id,
            project_id,
            asset_kind: "font".to_string(),
            audio_url: Some(url),
            original_filename: filename,
            original_width: 0,
            original_height: 0,
            tile_count: 0,
            manifest: MediaManifest {
                asset_id: asset_id.to_string(),
                source_bytes: bytes.len() as u64,
                ..MediaManifest::default()
            },
            created_at: Utc::now(),
        };
        state
            .repo
            .insert_media_asset(record.clone())
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?;

        return Ok((StatusCode::OK, Json(record)).into_response());
    }

    // Check if audio file (.mp3, .ogg, .wav)
    let is_audio = content_type_hint.starts_with("audio/")
        || lower_fn.ends_with(".mp3")
        || lower_fn.ends_with(".ogg")
        || lower_fn.ends_with(".wav");

    if is_audio {
        const MAX_AUDIO_BYTES: usize = 15 * 1024 * 1024;
        if bytes.len() > MAX_AUDIO_BYTES {
            return Err(ApiError::BadRequest(
                "Размер аудиофайла превышает лимит 15 МБ.".to_string(),
            ));
        }
        // Derive extension & MIME strictly from verified binary magic bytes (never from client filename!)
        let (ext, mime) = crate::security::verify_audio_magic_bytes(&bytes)?;
        let asset_id = Uuid::new_v4();
        let key = format!("audio/{asset_id}.{ext}");
        let url = state
            .storage
            .put_object(&key, mime, &bytes)
            .await
            .map_err(|e| ApiError::Media(e.to_string()))?;

        let record = MediaAssetRecord {
            id: asset_id,
            project_id,
            asset_kind: "audio".to_string(),
            audio_url: Some(url.clone()),
            original_filename: filename,
            original_width: 0,
            original_height: 0,
            tile_count: 0,
            manifest: MediaManifest {
                asset_id: asset_id.to_string(),
                source_bytes: bytes.len() as u64,
                ..MediaManifest::default()
            },
            created_at: Utc::now(),
        };
        state
            .repo
            .insert_media_asset(record.clone())
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?;

        return Ok((StatusCode::OK, Json(record)).into_response());
    }

    const MAX_IMAGE_BYTES: usize = 20 * 1024 * 1024;
    if bytes.len() > MAX_IMAGE_BYTES {
        return Err(ApiError::BadRequest(
            "Размер изображения превышает лимит 20 МБ. Сожмите файл или разделите полосу."
                .to_string(),
        ));
    }

    // Strict binary magic-bytes check (only genuine PNG, JPEG, WebP) + O(1) header decompression-bomb gate!
    let _ = crate::security::verify_image_magic_bytes(&bytes)?;
    koma_media::inspect_image_dimensions(&bytes).map_err(|e| {
        ApiError::BadRequest(format!(
            "Изображение отклонено проверкой безопасности заголовка: {e}"
        ))
    })?;

    let job_id = Uuid::new_v4();
    let asset_id = Uuid::new_v4();
    state.jobs.create_job(job_id).await;

    let default_cfg = PipelineConfig::default();
    let cfg = PipelineConfig {
        max_tile_height,
        encode_avif,
        webp_quality: webp_quality.unwrap_or(default_cfg.webp_quality),
        auto_trim,
        auto_levels,
        ..default_cfg
    };

    let jobs_clone = state.jobs.clone();
    let repo_clone = state.repo.clone();
    let storage_clone = state.storage.clone();
    let sem_clone = state.media_semaphore.clone();
    let fname_clone = filename.clone();

    let handle = tokio::spawn(async move {
        // Bounded concurrency semaphore keeps peak RAM predictable during 30-40 PNG Bulk Uploads!
        let _permit = sem_clone.acquire_owned().await;

        jobs_clone
            .update_job(MediaJobEvent {
                job_id,
                status: JobStatus::Processing,
                stage: "decoding_and_slicing".to_string(),
                tiles_done: 0,
                tiles_total: 0,
                percent: 5,
                asset_id: Some(asset_id),
                manifest: None,
                error: None,
            })
            .await;

        let asset_id_str = asset_id.to_string();
        let jobs_progress = jobs_clone.clone();
        let rt_handle = tokio::runtime::Handle::current();

        let processed_res = tokio::task::spawn_blocking(move || {
            let cb = move |done: usize, total: usize| {
                let pct = 10 + (((done as f32 / total.max(1) as f32) * 75.0) as u8);
                let jobs_inner = jobs_progress.clone();
                rt_handle.spawn(async move {
                    jobs_inner
                        .update_job(MediaJobEvent {
                            job_id,
                            status: JobStatus::Processing,
                            stage: "encoding_tiles".to_string(),
                            tiles_done: done,
                            tiles_total: total,
                            percent: pct.min(85),
                            asset_id: Some(asset_id),
                            manifest: None,
                            error: None,
                        })
                        .await;
                });
            };
            MediaPipeline::process_bytes(&asset_id_str, &bytes, &cfg, Some(&cb))
        })
        .await;

        let processed = match processed_res {
            Ok(Ok(asset)) => asset,
            Ok(Err(err)) => {
                jobs_clone
                    .update_job(MediaJobEvent {
                        job_id,
                        status: JobStatus::Failed,
                        stage: "failed".to_string(),
                        tiles_done: 0,
                        tiles_total: 0,
                        percent: 100,
                        asset_id: Some(asset_id),
                        manifest: None,
                        error: Some(err.to_string()),
                    })
                    .await;
                return;
            }
            Err(join_err) => {
                jobs_clone
                    .update_job(MediaJobEvent {
                        job_id,
                        status: JobStatus::Failed,
                        stage: "failed".to_string(),
                        tiles_done: 0,
                        tiles_total: 0,
                        percent: 100,
                        asset_id: Some(asset_id),
                        manifest: None,
                        error: Some(join_err.to_string()),
                    })
                    .await;
                return;
            }
        };

        let tiles_total = processed.tile_count;
        match upload_processed_asset(
            &*repo_clone,
            &*storage_clone,
            project_id,
            &fname_clone,
            processed,
        )
        .await
        {
            Ok((manifest, _)) => {
                jobs_clone
                    .update_job(MediaJobEvent {
                        job_id,
                        status: JobStatus::Completed,
                        stage: "completed".to_string(),
                        tiles_done: tiles_total,
                        tiles_total,
                        percent: 100,
                        asset_id: Some(asset_id),
                        manifest: Some(manifest),
                        error: None,
                    })
                    .await;
            }
            Err(err) => {
                jobs_clone
                    .update_job(MediaJobEvent {
                        job_id,
                        status: JobStatus::Failed,
                        stage: "failed".to_string(),
                        tiles_done: 0,
                        tiles_total: 0,
                        percent: 100,
                        asset_id: Some(asset_id),
                        manifest: None,
                        error: Some(err),
                    })
                    .await;
            }
        }
    });

    if query.wait {
        let _ = handle.await;
        let final_event = state
            .jobs
            .get_job(job_id)
            .await
            .ok_or_else(|| ApiError::Internal("job vanished".to_string()))?;
        if final_event.status == JobStatus::Failed {
            return Err(ApiError::Media(
                final_event
                    .error
                    .unwrap_or_else(|| "media processing failed".to_string()),
            ));
        }
        return Ok((StatusCode::OK, Json(final_event)).into_response());
    }

    Ok((
        StatusCode::ACCEPTED,
        Json(UploadAcceptedResponse {
            job_id,
            status: JobStatus::Queued,
            status_url: format!("/api/v1/media/jobs/{job_id}"),
            events_url: format!("/api/v1/media/jobs/{job_id}/events"),
            audio_url: None,
        }),
    )
        .into_response())
}

pub async fn get_media_asset(
    State(state): State<AppState>,
    OptionalAuthUser(viewer): OptionalAuthUser,
    Path(asset_id): Path<Uuid>,
) -> Result<Json<MediaAssetRecord>, ApiError> {
    let record = state
        .repo
        .get_media_asset(asset_id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("asset '{asset_id}' not found")))?;

    if let Some(pid) = record.project_id {
        let all = state
            .repo
            .list_projects()
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?;
        if let Some(proj) = all.into_iter().find(|p| p.id == pid) {
            ensure_project_accessible(&proj, viewer.as_ref())?;
        }
    }

    Ok(Json(record))
}

pub async fn get_media_job(
    State(state): State<AppState>,
    Path(job_id): Path<Uuid>,
) -> Result<Json<MediaJobEvent>, ApiError> {
    let ev = state
        .jobs
        .get_job(job_id)
        .await
        .ok_or_else(|| ApiError::NotFound(format!("job '{job_id}' not found")))?;
    Ok(Json(ev))
}

pub async fn media_job_events(
    State(state): State<AppState>,
    Path(job_id): Path<Uuid>,
) -> Result<Sse<impl tokio_stream::Stream<Item = Result<Event, Infallible>>>, ApiError> {
    let (initial, rx) = state
        .jobs
        .subscribe(job_id)
        .await
        .ok_or_else(|| ApiError::NotFound(format!("job '{job_id}' not found")))?;

    let initial_stream = tokio_stream::once(Ok(Event::default()
        .event("progress")
        .data(serde_json::to_string(&initial).unwrap_or_default())));

    let updates_stream = BroadcastStream::new(rx).filter_map(move |msg| match msg {
        Ok(ev) if ev.job_id == job_id => Some(Ok(Event::default()
            .event("progress")
            .data(serde_json::to_string(&ev).unwrap_or_default()))),
        _ => None,
    });

    Ok(Sse::new(initial_stream.chain(updates_stream))
        .keep_alive(KeepAlive::new().interval(Duration::from_secs(10))))
}

pub async fn get_benchmark(
    State(state): State<AppState>,
) -> Result<Json<BenchmarkReport>, ApiError> {
    if state.benchmark_path.exists() {
        if let Ok(txt) = std::fs::read_to_string(&state.benchmark_path) {
            if let Ok(rep) = serde_json::from_str::<BenchmarkReport>(&txt) {
                return Ok(Json(rep));
            }
        }
    }
    execute_and_save_benchmark(&state).await
}

pub async fn run_and_save_benchmark(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
) -> Result<Json<BenchmarkReport>, ApiError> {
    ensure_is_admin(&user)?;
    execute_and_save_benchmark(&state).await
}

async fn execute_and_save_benchmark(state: &AppState) -> Result<Json<BenchmarkReport>, ApiError> {
    let _guard = state.benchmark_lock.write().await;
    let path = state.benchmark_path.clone();
    let report = tokio::task::spawn_blocking(move || {
        let rep = run_media_benchmark()?;
        let _ = save_benchmark_report(&rep, &path);
        Ok::<BenchmarkReport, koma_media::MediaError>(rep)
    })
    .await
    .map_err(|e| ApiError::Internal(e.to_string()))?
    .map_err(|e| ApiError::Media(e.to_string()))?;

    Ok(Json(report))
}

async fn verify_project_id_ownership(
    state: &AppState,
    user: &UserPublic,
    project_id: Uuid,
) -> Result<(), ApiError> {
    let all = state
        .repo
        .list_projects()
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let proj = all
        .into_iter()
        .find(|p| p.id == project_id)
        .ok_or_else(|| ApiError::NotFound("Указанное произведение не найдено.".to_string()))?;
    ensure_can_manage_project(user, &proj)
}

fn build_starter_graph(format: RenderMode) -> StoryGraph {
    if format == RenderMode::LightNovel {
        return StoryGraph {
            schema_version: 1,
            entry_node_id: "scene-1".to_string(),
            render_mode: format,
            variables: BTreeMap::new(),
            nodes: vec![SceneNode {
                id: "scene-1".to_string(),
                title: "Текст главы".to_string(),
                kind: NodeKind::Ending,
                group: None,
                editor_pos: EditorPosition { x: 80.0, y: 120.0 },
                layers: vec![koma_core::Layer {
                    id: "prose-1".to_string(),
                    z_index: 1,
                    visible_if: None,
                    content: koma_core::LayerContent::Dialogue {
                        speaker: None,
                        text: String::new(),
                        style: koma_core::DialogueStyle::NarrationBox,
                        anchor_x: 0.5,
                        anchor_y: 0.5,
                        typing_speed_cps: Some(0),
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                    },
                }],
                ..Default::default()
            }],
            edges: Vec::new(),
            locales: BTreeMap::new(),
            ..Default::default()
        };
    }

    let (first_title, second_title, group) = match format {
        RenderMode::MangaPagedRtl => ("Стр. 01", "Стр. 02", None),
        RenderMode::ComicPagedLtr => ("Кадр 01", "Кадр 02", None),
        RenderMode::ManhwaScroll => ("Полоса 01", "Полоса 02", None),
        RenderMode::HybridComic => ("Кадр 01", "Финал главы", Some("Акт 1".to_string())),
        RenderMode::VisualNovel | RenderMode::LightNovel => {
            ("Сцена 01", "Финал главы", Some("Акт 1".to_string()))
        }
    };

    StoryGraph {
        schema_version: 1,
        entry_node_id: "scene-1".to_string(),
        render_mode: format,
        variables: BTreeMap::new(),
        nodes: vec![
            SceneNode {
                id: "scene-1".to_string(),
                title: first_title.to_string(),
                kind: NodeKind::Scene,
                group: group.clone(),
                editor_pos: EditorPosition { x: 80.0, y: 120.0 },
                ..Default::default()
            },
            SceneNode {
                id: "ending-1".to_string(),
                title: second_title.to_string(),
                kind: NodeKind::Ending,
                group,
                editor_pos: EditorPosition { x: 440.0, y: 120.0 },
                ..Default::default()
            },
        ],
        edges: vec![StoryEdge {
            id: "edge-1".to_string(),
            from: "scene-1".to_string(),
            to: "ending-1".to_string(),
            trigger: EdgeTrigger::Next,
            ..Default::default()
        }],
        locales: BTreeMap::new(),
        ..Default::default()
    }
}
