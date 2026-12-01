use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, Duration, Utc};
use koma_core::RenderMode;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::{ensure_is_admin, ensure_project_accessible, AuthUser, OptionalAuthUser};
use crate::db_incubator::{
    self, ChapterReactionsDto, CollabPostDto, ComicJamDto, CreateCollabInput, CreateJamInput,
    FeedFrameDto, GlobalSearchResponseDto, HomeDigestDto, TelegramSubDto, ALLOWED_REACTIONS,
};
use crate::error::ApiError;
use crate::routes::AppState;
use crate::security::{sanitize_discord_handle, sanitize_telegram_handle_or_url};

// ============================================================================
// 1. Frame Discovery Feed (/api/v1/feed/frames)
// ============================================================================

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FeedQuery {
    pub format: Option<RenderMode>,
    pub hide_adult: Option<bool>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedFramesResponse {
    pub frames: Vec<FeedFrameDto>,
}

pub async fn get_feed_frames(
    State(state): State<AppState>,
    Query(query): Query<FeedQuery>,
) -> Result<Json<FeedFramesResponse>, ApiError> {
    let all = state
        .repo
        .list_projects()
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let pool = state.repo.db_pool();
    let frames = db_incubator::list_feed_frames(
        &pool,
        &all,
        query.format,
        query.hide_adult.unwrap_or(false),
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(Json(FeedFramesResponse { frames }))
}

// ============================================================================
// 2. Comic Jams & Oneshots (/api/v1/jams)
// ============================================================================

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JamsListResponse {
    pub jams: Vec<ComicJamDto>,
}

pub async fn list_jams(
    State(state): State<AppState>,
    OptionalAuthUser(viewer): OptionalAuthUser,
) -> Result<Json<JamsListResponse>, ApiError> {
    let pool = state.repo.db_pool();
    let jams = db_incubator::list_comic_jams(&pool, viewer.map(|u| u.id))
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(JamsListResponse { jams }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateJamRequest {
    pub slug: String,
    pub title: String,
    pub theme: String,
    #[serde(default)]
    pub tagline: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub rules_summary: String,
    #[serde(default = "default_min_pages")]
    pub page_limit_min: i32,
    #[serde(default = "default_max_pages")]
    pub page_limit_max: i32,
    #[serde(default)]
    pub allowed_formats: Vec<RenderMode>,
    #[serde(default)]
    pub prize_pool: String,
    pub duration_days: Option<i64>,
    pub ends_at: Option<DateTime<Utc>>,
}

fn default_min_pages() -> i32 {
    8
}
fn default_max_pages() -> i32 {
    12
}

pub async fn create_jam(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    Json(req): Json<CreateJamRequest>,
) -> Result<(StatusCode, Json<JamsListResponse>), ApiError> {
    ensure_is_admin(&user)?;
    let slug = req.slug.trim().to_lowercase();
    if slug.is_empty() || !slug.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return Err(ApiError::BadRequest(
            "Slug джема может содержать только латиницу, цифры и дефис.".to_string(),
        ));
    }
    if req.title.trim().is_empty() || req.theme.trim().is_empty() {
        return Err(ApiError::BadRequest(
            "Укажите название и тему комикс-джема.".to_string(),
        ));
    }

    let now = Utc::now();
    let ends_at = req
        .ends_at
        .unwrap_or_else(|| now + Duration::days(req.duration_days.unwrap_or(14).clamp(1, 90)));

    let formats = if req.allowed_formats.is_empty() {
        vec![
            RenderMode::MangaPagedRtl,
            RenderMode::ComicPagedLtr,
            RenderMode::ManhwaScroll,
            RenderMode::VisualNovel,
            RenderMode::LightNovel,
            RenderMode::HybridComic,
        ]
    } else {
        req.allowed_formats
    };

    let pool = state.repo.db_pool();
    db_incubator::create_comic_jam(
        &pool,
        CreateJamInput {
            slug,
            title: req.title.trim().to_string(),
            theme: req.theme.trim().to_string(),
            tagline: req.tagline.trim().to_string(),
            description: req.description.trim().to_string(),
            rules_summary: req.rules_summary.trim().to_string(),
            status: "active".to_string(),
            page_limit_min: req.page_limit_min.clamp(1, 200),
            page_limit_max: req.page_limit_max.clamp(1, 300),
            allowed_formats: formats,
            prize_pool: req.prize_pool.trim().to_string(),
            starts_at: now,
            ends_at,
            host_username: user.username.clone(),
        },
    )
    .await
    .map_err(|e| ApiError::Conflict(e.to_string()))?;

    let jams = db_incubator::list_comic_jams(&pool, Some(user.id))
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok((StatusCode::CREATED, Json(JamsListResponse { jams })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmitToJamRequest {
    pub project_slug: String,
    #[serde(default)]
    pub pitch_note: String,
}

pub async fn submit_to_jam(
    State(state): State<AppState>,
    Path(jam_slug): Path<String>,
    AuthUser(user): AuthUser,
    Json(req): Json<SubmitToJamRequest>,
) -> Result<Json<JamsListResponse>, ApiError> {
    state.rate_limiter.check(user.id, "jam_submit", 1500)?;
    let project = state
        .repo
        .get_project_by_slug(req.project_slug.trim())
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound("Выбранное произведение не найдено".to_string()))?;

    if !user.is_admin && project.author_id != Some(user.id) {
        return Err(ApiError::Forbidden(
            "Подать на джем можно только собственное произведение.".to_string(),
        ));
    }
    if !project.is_published {
        return Err(ApiError::BadRequest(
            "Опубликуйте хотя бы одну главу произведения перед подачей на джем.".to_string(),
        ));
    }

    let pool = state.repo.db_pool();
    db_incubator::submit_project_to_jam(
        &pool,
        &jam_slug,
        project.id,
        user.id,
        req.pitch_note.trim(),
        1,
        false,
    )
    .await
    .map_err(|e| match e {
        crate::repo::RepoError::Conflict(msg) => ApiError::Conflict(msg),
        other => ApiError::Database(other.to_string()),
    })?;

    let jams = db_incubator::list_comic_jams(&pool, Some(user.id))
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(JamsListResponse { jams }))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoteJamSubmissionResponse {
    pub voted: bool,
    pub votes_count: i64,
}

pub async fn vote_jam_submission(
    State(state): State<AppState>,
    Path(submission_id): Path<Uuid>,
    AuthUser(user): AuthUser,
) -> Result<Json<VoteJamSubmissionResponse>, ApiError> {
    state.rate_limiter.check(user.id, "jam_vote", 250)?;
    let pool = state.repo.db_pool();
    let (voted, votes_count) =
        db_incubator::toggle_jam_submission_vote(&pool, submission_id, user.id)
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(VoteJamSubmissionResponse { voted, votes_count }))
}

// ============================================================================
// 3. Collaborations Board (/api/v1/collabs)
// ============================================================================

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CollabsQuery {
    pub role: Option<String>,
    pub scale: Option<String>,
    pub compensation: Option<String>,
    pub genre: Option<String>,
    pub q: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollabsListResponse {
    pub posts: Vec<CollabPostDto>,
}

pub async fn list_collabs(
    State(state): State<AppState>,
    Query(query): Query<CollabsQuery>,
) -> Result<Json<CollabsListResponse>, ApiError> {
    let all_projects = state
        .repo
        .list_projects()
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let pool = state.repo.db_pool();
    let mut posts = db_incubator::list_collab_posts(&pool, &all_projects)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    if let Some(ref role) = query.role {
        if !role.is_empty() && role != "all" {
            posts.retain(|p| &p.looking_for_role == role);
        }
    }
    if let Some(ref scale) = query.scale {
        if !scale.is_empty() && scale != "all" {
            posts.retain(|p| &p.project_scale == scale);
        }
    }
    if let Some(ref comp) = query.compensation {
        if !comp.is_empty() && comp != "all" {
            posts.retain(|p| &p.compensation == comp);
        }
    }
    if let Some(ref genre) = query.genre {
        if !genre.is_empty() && genre != "all" {
            let g_low = genre.trim().to_lowercase();
            posts.retain(|p| p.genres.iter().any(|g| g.to_lowercase() == g_low));
        }
    }
    if let Some(ref q) = query.q {
        let q_low = q.trim().to_lowercase();
        if !q_low.is_empty() {
            posts.retain(|p| {
                format!(
                    "{} {} {} {} {} {}",
                    p.headline,
                    p.pitch_synopsis,
                    p.author_specialty,
                    p.display_name,
                    p.username,
                    p.genres.join(" ")
                )
                .to_lowercase()
                .contains(&q_low)
            });
        }
    }

    Ok(Json(CollabsListResponse { posts }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCollabRequest {
    pub looking_for_role: String,
    #[serde(default)]
    pub author_specialty: String,
    pub headline: String,
    pub pitch_synopsis: String,
    #[serde(default = "default_scale")]
    pub project_scale: String,
    #[serde(default = "default_comp")]
    pub compensation: String,
    #[serde(default)]
    pub genres: Vec<String>,
    #[serde(default)]
    pub sample_images: Vec<String>,
    #[serde(default)]
    pub attached_slugs: Vec<String>,
    #[serde(default)]
    pub telegram_url: String,
    #[serde(default)]
    pub discord_handle: String,
}

fn default_scale() -> String {
    "oneshot_jam".to_string()
}
fn default_comp() -> String {
    "enthusiasm".to_string()
}

pub async fn create_collab(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    Json(req): Json<CreateCollabRequest>,
) -> Result<(StatusCode, Json<CollabsListResponse>), ApiError> {
    state.rate_limiter.check(user.id, "create_collab", 3000)?;
    if !matches!(
        req.looking_for_role.as_str(),
        "artist" | "writer" | "colorist_typer" | "editor_proofreader"
    ) {
        return Err(ApiError::BadRequest(
            "Некорректная роль поиска.".to_string(),
        ));
    }
    if req.headline.trim().is_empty() || req.pitch_synopsis.trim().is_empty() {
        return Err(ApiError::BadRequest(
            "Заполните заголовок и описание проекта/навыков.".to_string(),
        ));
    }
    let clean_telegram = sanitize_telegram_handle_or_url(&req.telegram_url)?;
    let clean_discord = sanitize_discord_handle(&req.discord_handle)?;
    if clean_telegram.is_empty() && clean_discord.is_empty() {
        return Err(ApiError::BadRequest(
            "Укажите ник в Telegram (@username) или контакт в Discord для связи.".to_string(),
        ));
    }

    let mut safe_samples = Vec::new();
    for u in req.sample_images.into_iter().take(3) {
        if let Some(clean) = crate::security::sanitize_media_or_https_url(Some(u), "Пример работ", false)? {
            safe_samples.push(clean);
        }
    }

    let pool = state.repo.db_pool();
    db_incubator::create_collab_post(
        &pool,
        CreateCollabInput {
            user_id: user.id,
            looking_for_role: req.looking_for_role,
            author_specialty: req.author_specialty.trim().chars().take(120).collect(),
            headline: req.headline.trim().chars().take(180).collect(),
            pitch_synopsis: req.pitch_synopsis.trim().chars().take(1600).collect(),
            project_scale: req.project_scale,
            compensation: req.compensation,
            genres: req.genres.into_iter().take(6).collect(),
            sample_images: safe_samples,
            attached_slugs: req.attached_slugs.into_iter().take(4).collect(),
            telegram_url: clean_telegram,
            discord_handle: clean_discord,
        },
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    let all_projects = state
        .repo
        .list_projects()
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let posts = db_incubator::list_collab_posts(&pool, &all_projects)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok((StatusCode::CREATED, Json(CollabsListResponse { posts })))
}

pub async fn delete_collab(
    State(state): State<AppState>,
    Path(post_id): Path<Uuid>,
    AuthUser(user): AuthUser,
) -> Result<StatusCode, ApiError> {
    let pool = state.repo.db_pool();
    let deleted = db_incubator::delete_collab_post(&pool, post_id, user.id, user.is_admin)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    if !deleted {
        return Err(ApiError::NotFound(
            "Объявление не найдено или нет прав на удаление".to_string(),
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}

// ============================================================================
// 4. Chapter Reactions & Telegram Subscriptions (Retention)
// ============================================================================

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToggleReactionRequest {
    pub reaction: String,
}

pub async fn get_chapter_reactions(
    State(state): State<AppState>,
    Path((slug, chapter_slug)): Path<(String, String)>,
    OptionalAuthUser(viewer): OptionalAuthUser,
) -> Result<Json<ChapterReactionsDto>, ApiError> {
    let resolved_slug = if slug == "illusion-of-paradise" {
        "azure-dome"
    } else {
        slug.as_str()
    };
    let project = state
        .repo
        .get_project_by_slug(resolved_slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("Произведение '{slug}' не найдено")))?;

    ensure_project_accessible(&project, viewer.as_ref())?;

    let dto = db_incubator::get_chapter_reactions(
        &state.repo.db_pool(),
        project.id,
        &chapter_slug,
        viewer.map(|u| u.id),
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(dto))
}

pub async fn toggle_chapter_reaction(
    State(state): State<AppState>,
    Path((slug, chapter_slug)): Path<(String, String)>,
    AuthUser(user): AuthUser,
    Json(req): Json<ToggleReactionRequest>,
) -> Result<Json<ChapterReactionsDto>, ApiError> {
    state.rate_limiter.check(user.id, "chapter_reaction", 180)?;
    let r = req.reaction.trim();
    if !ALLOWED_REACTIONS.contains(&r) {
        return Err(ApiError::BadRequest("Неизвестный тип реакции.".to_string()));
    }
    let resolved_slug = if slug == "illusion-of-paradise" {
        "azure-dome"
    } else {
        slug.as_str()
    };
    let project = state
        .repo
        .get_project_by_slug(resolved_slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("Произведение '{slug}' не найдено")))?;

    ensure_project_accessible(&project, Some(&user))?;

    let dto = db_incubator::toggle_chapter_reaction(
        &state.repo.db_pool(),
        project.id,
        &chapter_slug,
        user.id,
        r,
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(dto))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTelegramSubRequest {
    #[serde(default)]
    pub chat_id: String,
    #[serde(default = "default_enabled_true")]
    pub enabled: bool,
}

fn default_enabled_true() -> bool {
    true
}

pub async fn get_my_telegram_sub(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
) -> Result<Json<TelegramSubDto>, ApiError> {
    let dto = db_incubator::get_or_create_telegram_sub(&state.repo.db_pool(), user.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(dto))
}

pub async fn put_my_telegram_sub(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    Json(req): Json<UpdateTelegramSubRequest>,
) -> Result<Json<TelegramSubDto>, ApiError> {
    let clean_chat = req.chat_id.trim();
    if !clean_chat.is_empty()
        && (clean_chat.len() > 40
            || !clean_chat
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '@'))
    {
        return Err(ApiError::BadRequest(
            "Укажите корректный числовой Telegram Chat ID или оставьте поле пустым для отвязки."
                .to_string(),
        ));
    }
    let dto = db_incubator::update_telegram_sub(
        &state.repo.db_pool(),
        user.id,
        clean_chat,
        req.enabled,
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(dto))
}

// ============================================================================
// 5. Home Digest & Global Omnibox Search
// ============================================================================

pub async fn get_home_digest(
    State(state): State<AppState>,
) -> Result<Json<HomeDigestDto>, ApiError> {
    let dto = db_incubator::build_home_digest(&*state.repo)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(dto))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSearchQuery {
    #[serde(default)]
    pub q: String,
}

pub async fn global_search(
    State(state): State<AppState>,
    Query(query): Query<GlobalSearchQuery>,
) -> Result<Json<GlobalSearchResponseDto>, ApiError> {
    let dto = db_incubator::run_global_search(&*state.repo, &query.q)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(dto))
}

// ============================================================================
// 6. Author-Curated Feed Posts (/api/v1/feed/posts)
//    - Author intro quote <= 200 chars + excerpt / illustration / frame
//    - Anti-spam: max 2 posts per project per 24 hours
//    - Likes, comments, impressions & click-through conversion metrics
// ============================================================================

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedPostsResponse {
    pub posts: Vec<crate::db_feed::FeedPostDto>,
}

pub async fn list_feed_posts(
    State(state): State<AppState>,
    OptionalAuthUser(viewer): OptionalAuthUser,
    Query(query): Query<FeedQuery>,
) -> Result<Json<FeedPostsResponse>, ApiError> {
    let pool = state.repo.db_pool();
    let posts = crate::db_feed::list_feed_posts(
        &pool,
        query.format,
        viewer.as_ref().map(|u| u.id),
        viewer.as_ref().map(|u| u.is_admin).unwrap_or(false),
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(FeedPostsResponse { posts }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateFeedPostRequest {
    pub project_slug: String,
    pub chapter_slug: String,
    #[serde(default)]
    pub chapter_title: String,
    #[serde(default)]
    pub node_id: String,
    #[serde(default)]
    pub author_quote: String,
    #[serde(default)]
    pub excerpt_text: String,
    pub preview_image_url: Option<String>,
    #[serde(default)]
    pub is_adult: bool,
}

pub async fn create_feed_post(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    Json(req): Json<CreateFeedPostRequest>,
) -> Result<(StatusCode, Json<FeedPostsResponse>), ApiError> {
    state.rate_limiter.check(user.id, "feed_post_create", 2000)?;
    let project = state
        .repo
        .get_project_by_slug(req.project_slug.trim())
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound("Произведение не найдено.".to_string()))?;

    if !user.is_admin && project.author_id != Some(user.id) {
        return Err(ApiError::Forbidden(
            "Публиковать отрывки в ленту можно только из своих произведений.".to_string(),
        ));
    }
    if !project.is_published {
        return Err(ApiError::BadRequest(
            "Сначала опубликуйте хотя бы одну главу произведения, чтобы отправлять отрывки в ленту."
                .to_string(),
        ));
    }

    let quote_trimmed = req.author_quote.trim();
    if quote_trimmed.chars().count() > 200 {
        return Err(ApiError::BadRequest(
            "Подводка автора не должна превышать 200 символов.".to_string(),
        ));
    }
    let excerpt_trimmed: String = req.excerpt_text.trim().chars().take(420).collect();
    let clean_preview = crate::security::sanitize_media_or_https_url(
        req.preview_image_url,
        "Изображение отрывка",
        false,
    )?;

    if excerpt_trimmed.is_empty() && clean_preview.is_none() {
        return Err(ApiError::BadRequest(
            "Добавьте текстовый отрывок или кадр/иллюстрацию для публикации в ленту.".to_string(),
        ));
    }

    let pool = state.repo.db_pool();
    // Anti-spam guard: max 2 posts per project per 24 hours
    let recent = crate::db_feed::count_recent_project_posts(&pool, project.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    if !user.is_admin && recent >= 2 {
        return Err(ApiError::Conflict(
            "Лимит антиспама: не более 2 отрывков от одного тайтла в сутки. Попробуйте завтра!"
                .to_string(),
        ));
    }

    let is_adult = req.is_adult || project.age_rating == "18+";
    let _ = crate::db_feed::create_feed_post(
        &pool,
        crate::db_feed::CreateFeedPostInput {
            project_id: project.id,
            author_id: user.id,
            chapter_slug: req.chapter_slug.trim().to_string(),
            chapter_title: req.chapter_title.trim().chars().take(160).collect(),
            node_id: req.node_id.trim().chars().take(80).collect(),
            author_quote: quote_trimmed.to_string(),
            excerpt_text: excerpt_trimmed,
            preview_image_url: clean_preview,
            is_adult,
        },
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    let posts = crate::db_feed::list_feed_posts(&pool, None, Some(user.id), user.is_admin)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok((StatusCode::CREATED, Json(FeedPostsResponse { posts })))
}

pub async fn delete_feed_post(
    State(state): State<AppState>,
    Path(post_id): Path<Uuid>,
    AuthUser(user): AuthUser,
) -> Result<StatusCode, ApiError> {
    let pool = state.repo.db_pool();
    let deleted = crate::db_feed::delete_feed_post(&pool, post_id, user.id, user.is_admin)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    if !deleted {
        return Err(ApiError::Forbidden(
            "Нет прав на удаление этого отрывка или запись не найдена.".to_string(),
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedPostLikeResponse {
    pub liked: bool,
    pub likes_count: i64,
}

pub async fn toggle_feed_post_like(
    State(state): State<AppState>,
    Path(post_id): Path<Uuid>,
    AuthUser(user): AuthUser,
) -> Result<Json<FeedPostLikeResponse>, ApiError> {
    state.rate_limiter.check(user.id, "feed_post_like", 200)?;
    let pool = state.repo.db_pool();
    let (liked, likes_count) = crate::db_feed::toggle_feed_post_like(&pool, post_id, user.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(FeedPostLikeResponse { liked, likes_count }))
}

pub async fn track_feed_post_click(
    State(state): State<AppState>,
    Path(post_id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    let pool = state.repo.db_pool();
    let _ = crate::db_feed::increment_feed_post_click(&pool, post_id).await;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedPostCommentsResponse {
    pub comments: Vec<crate::db_feed::FeedPostCommentDto>,
}

pub async fn list_feed_post_comments(
    State(state): State<AppState>,
    Path(post_id): Path<Uuid>,
) -> Result<Json<FeedPostCommentsResponse>, ApiError> {
    let pool = state.repo.db_pool();
    let comments = crate::db_feed::list_feed_post_comments(&pool, post_id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(FeedPostCommentsResponse { comments }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateFeedCommentRequest {
    pub body: String,
}

pub async fn create_feed_post_comment(
    State(state): State<AppState>,
    Path(post_id): Path<Uuid>,
    AuthUser(user): AuthUser,
    Json(req): Json<CreateFeedCommentRequest>,
) -> Result<(StatusCode, Json<FeedPostCommentsResponse>), ApiError> {
    state.rate_limiter.check(user.id, "feed_post_comment", 600)?;
    let clean = req.body.trim();
    if clean.is_empty() || clean.chars().count() > 600 {
        return Err(ApiError::BadRequest(
            "Комментарий должен содержать от 1 до 600 символов.".to_string(),
        ));
    }
    let pool = state.repo.db_pool();
    let _ = crate::db_feed::insert_feed_post_comment(&pool, post_id, user.id, clean)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let comments = crate::db_feed::list_feed_post_comments(&pool, post_id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok((StatusCode::CREATED, Json(FeedPostCommentsResponse { comments })))
}
