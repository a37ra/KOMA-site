use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use koma_core::SessionSaveData;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::{
    ensure_can_manage_project, ensure_is_admin, ensure_project_accessible, AuthUser,
    OptionalAuthUser,
};
use crate::db_community;
use crate::db_reader;
use crate::error::ApiError;
use crate::models::{
    AnalyticsSummaryResponse, CommentDto, ContentReportDto, GuestSyncPayload, GuestSyncResult,
    ReadingProgressDto, SaveSlotDto, SceneIssueReportDto, SupportTicketDto,
};
use crate::routes::AppState;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnlockStoryAchievementRequest {
    pub chapter_slug: String,
    pub node_id: String,
    pub ach_id: String,
    #[serde(default)]
    pub _title: Option<String>,
    #[serde(default)]
    pub _description: Option<String>,
    #[serde(default)]
    pub _icon: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnlockStoryAchievementResponse {
    pub newly_unlocked: bool,
}

pub async fn unlock_story_achievement(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
    Json(req): Json<UnlockStoryAchievementRequest>,
) -> Result<Json<UnlockStoryAchievementResponse>, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;
    ensure_project_accessible(&project, Some(&user))?;

    let ach_id = req.ach_id.trim();
    let node_id = req.node_id.trim();
    if ach_id.is_empty() || node_id.is_empty() {
        return Ok(Json(UnlockStoryAchievementResponse {
            newly_unlocked: false,
        }));
    }

    let Some(chapter) = state
        .repo
        .get_chapter_by_slug(project.id, req.chapter_slug.trim())
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
    else {
        return Ok(Json(UnlockStoryAchievementResponse {
            newly_unlocked: false,
        }));
    };

    if !chapter.is_published && chapter.release_status != "published" {
        return Ok(Json(UnlockStoryAchievementResponse {
            newly_unlocked: false,
        }));
    }

    let Some(canonical_ach) = chapter
        .story_graph
        .nodes
        .iter()
        .find(|n| n.id == node_id)
        .and_then(|n| n.achievement.as_ref())
        .filter(|a| a.id.trim() == ach_id && !a.title.trim().is_empty())
    else {
        return Ok(Json(UnlockStoryAchievementResponse {
            newly_unlocked: false,
        }));
    };

    let pool = state.repo.db_pool();
    let newly_unlocked = db_reader::unlock_story_achievement(
        &pool,
        user.id,
        project.id,
        &chapter.slug,
        node_id,
        ach_id,
        canonical_ach.title.trim(),
        canonical_ach.description.trim(),
        if canonical_ach.icon.trim().is_empty() {
            "sparkles"
        } else {
            canonical_ach.icon.trim()
        },
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(Json(UnlockStoryAchievementResponse { newly_unlocked }))
}

pub async fn sync_guest_state(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
    Json(payload): Json<GuestSyncPayload>,
) -> Result<Json<GuestSyncResult>, ApiError> {
    let res = db_reader::merge_guest_state(&*state.repo, user.id, payload)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(res))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveProgressRequest {
    pub chapter_slug: String,
    pub node_id: String,
    pub node_title: String,
    #[serde(default)]
    pub scroll_percent: f64,
    pub save_data: SessionSaveData,
    #[serde(default)]
    pub is_ending: bool,
}

pub async fn put_reading_progress(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
    Json(req): Json<SaveProgressRequest>,
) -> Result<Json<ReadingProgressDto>, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;
    ensure_project_accessible(&project, Some(&user))?;

    let pool = state.repo.db_pool();
    let dto = db_reader::upsert_reading_progress(
        &pool,
        user.id,
        project.id,
        &project.slug,
        &req.chapter_slug,
        &req.node_id,
        &req.node_title,
        req.scroll_percent.clamp(0.0, 1.0),
        &req.save_data,
        None,
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    if req.is_ending {
        db_reader::record_unlocked_ending(
            &pool,
            user.id,
            project.id,
            &req.chapter_slug,
            &req.node_id,
            &req.node_title,
        )
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    }

    let _ = db_community::auto_sync_shelf_on_progress(&pool, user.id, project.id, req.is_ending).await;

    Ok(Json(dto))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSlotsResponse {
    pub slots: Vec<SaveSlotDto>,
}

pub async fn list_save_slots(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
) -> Result<Json<SaveSlotsResponse>, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;
    ensure_project_accessible(&project, Some(&user))?;

    let slots = db_reader::list_save_slots(&state.repo.db_pool(), user.id, project.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(SaveSlotsResponse { slots }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertSaveSlotRequest {
    pub label: String,
    pub chapter_slug: String,
    pub node_id: String,
    pub node_title: String,
    #[serde(default)]
    pub scroll_percent: f64,
    pub save_data: SessionSaveData,
}

pub async fn put_save_slot(
    State(state): State<AppState>,
    Path((slug, slot_number)): Path<(String, i32)>,
    AuthUser(user): AuthUser,
    Json(req): Json<UpsertSaveSlotRequest>,
) -> Result<Json<SaveSlotsResponse>, ApiError> {
    if !(1..=8).contains(&slot_number) {
        return Err(ApiError::BadRequest(
            "Номер слота сохранения должен быть от 1 до 8.".to_string(),
        ));
    }
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;
    ensure_project_accessible(&project, Some(&user))?;

    let slots = db_reader::upsert_save_slot(
        &state.repo.db_pool(),
        user.id,
        project.id,
        slot_number,
        req.label.trim(),
        &req.chapter_slug,
        &req.node_id,
        &req.node_title,
        req.scroll_percent,
        &req.save_data,
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(Json(SaveSlotsResponse { slots }))
}

pub async fn delete_save_slot(
    State(state): State<AppState>,
    Path((slug, slot_number)): Path<(String, i32)>,
    AuthUser(user): AuthUser,
) -> Result<Json<SaveSlotsResponse>, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;
    ensure_project_accessible(&project, Some(&user))?;

    let slots =
        db_reader::delete_save_slot(&state.repo.db_pool(), user.id, project.id, slot_number)
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(SaveSlotsResponse { slots }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateBookmarkRequest {
    pub chapter_slug: String,
    pub node_id: String,
    pub node_title: String,
    #[serde(default)]
    pub note: String,
}

pub async fn add_scene_bookmark(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
    Json(req): Json<CreateBookmarkRequest>,
) -> Result<StatusCode, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;
    ensure_project_accessible(&project, Some(&user))?;

    db_reader::upsert_scene_bookmark(
        &state.repo.db_pool(),
        user.id,
        project.id,
        &req.chapter_slug,
        &req.node_id,
        &req.node_title,
        req.note.trim(),
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(StatusCode::CREATED)
}

pub async fn remove_scene_bookmark(
    State(state): State<AppState>,
    Path(bookmark_id): Path<Uuid>,
    AuthUser(user): AuthUser,
) -> Result<StatusCode, ApiError> {
    db_reader::delete_scene_bookmark(&state.repo.db_pool(), user.id, bookmark_id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LikeToggleResponse {
    pub liked: bool,
    pub likes_count: i64,
}

pub async fn toggle_like(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
) -> Result<Json<LikeToggleResponse>, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;
    ensure_project_accessible(&project, Some(&user))?;

    let (liked, likes_count) =
        db_community::toggle_project_like(&state.repo.db_pool(), user.id, project.id)
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(Json(LikeToggleResponse { liked, likes_count }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateLibraryRequest {
    pub shelf: String,
    pub is_favorite: bool,
}

pub async fn update_library_entry(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
    Json(req): Json<UpdateLibraryRequest>,
) -> Result<StatusCode, ApiError> {
    if !matches!(
        req.shelf.as_str(),
        "reading" | "planned" | "completed" | "dropped" | "none"
    ) {
        return Err(ApiError::BadRequest("Некорректная полка библиотеки.".to_string()));
    }
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;
    ensure_project_accessible(&project, Some(&user))?;

    db_community::upsert_library_entry(
        &state.repo.db_pool(),
        user.id,
        project.id,
        &req.shelf,
        req.is_favorite,
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CommentsQuery {
    pub chapter: Option<String>,
    pub branch: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommentsListResponse {
    pub comments: Vec<CommentDto>,
}

pub async fn list_comments(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    OptionalAuthUser(viewer): OptionalAuthUser,
    Query(query): Query<CommentsQuery>,
) -> Result<Json<CommentsListResponse>, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;
    ensure_project_accessible(&project, viewer.as_ref())?;

    let comments = db_community::list_comments(
        &state.repo.db_pool(),
        &project,
        query.chapter.as_deref(),
        query.branch.as_deref(),
        viewer.as_ref().map(|u| u.id),
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(Json(CommentsListResponse { comments }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoteCommentRequest {
    pub vote: i32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoteCommentResponse {
    pub likes_count: i64,
    pub dislikes_count: i64,
    pub viewer_vote: i32,
}

pub async fn vote_comment(
    State(state): State<AppState>,
    Path(comment_id): Path<Uuid>,
    AuthUser(user): AuthUser,
    Json(req): Json<VoteCommentRequest>,
) -> Result<Json<VoteCommentResponse>, ApiError> {
    if req.vote != 1 && req.vote != -1 {
        return Err(ApiError::BadRequest(
            "Значение оценки комментария должно быть 1 (лайк) или -1 (дизлайк).".to_string(),
        ));
    }
    state
        .rate_limiter
        .check(user.id, "comment_vote", 250)?;

    let res = db_community::toggle_comment_vote(&state.repo.db_pool(), comment_id, user.id, req.vote)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound("Комментарий не найден".to_string()))?;

    Ok(Json(VoteCommentResponse {
        likes_count: res.0,
        dislikes_count: res.1,
        viewer_vote: res.2,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCommentRequest {
    pub body: String,
    #[serde(default)]
    pub is_spoiler: bool,
    #[serde(default)]
    pub chapter_slug: Option<String>,
    #[serde(default)]
    pub branch_node_id: Option<String>,
    #[serde(default)]
    pub branch_label: Option<String>,
    #[serde(default)]
    pub parent_id: Option<Uuid>,
}

pub async fn create_comment(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
    Json(req): Json<CreateCommentRequest>,
) -> Result<(StatusCode, Json<CommentDto>), ApiError> {
    state.rate_limiter.check(user.id, "comment", 1500)?;
    let clean_body = req.body.trim().to_string();
    if clean_body.is_empty() || clean_body.chars().count() > 2000 {
        return Err(ApiError::BadRequest(
            "Текст комментария должен быть от 1 до 2000 символов.".to_string(),
        ));
    }

    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;
    ensure_project_accessible(&project, Some(&user))?;

    let created = db_community::create_comment(
        &state.repo.db_pool(),
        &project,
        &user,
        req.chapter_slug.filter(|s| !s.trim().is_empty()),
        req.branch_node_id.filter(|s| !s.trim().is_empty()),
        req.branch_label.filter(|s| !s.trim().is_empty()),
        req.parent_id,
        clean_body,
        req.is_spoiler,
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok((StatusCode::CREATED, Json(created)))
}

pub async fn delete_comment(
    State(state): State<AppState>,
    Path((slug, comment_id)): Path<(String, Uuid)>,
    AuthUser(user): AuthUser,
) -> Result<StatusCode, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    let ok = db_community::delete_comment(&state.repo.db_pool(), comment_id, &project, &user)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    if !ok {
        return Err(ApiError::Forbidden(
            "Недостаточно прав для удаления этого комментария.".to_string(),
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateIssueRequest {
    pub chapter_slug: String,
    pub node_id: String,
    pub category: String,
    pub description: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueCreatedResponse {
    pub id: Uuid,
}

pub async fn report_scene_issue(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    OptionalAuthUser(user): OptionalAuthUser,
    Json(req): Json<CreateIssueRequest>,
) -> Result<(StatusCode, Json<IssueCreatedResponse>), ApiError> {
    if req.description.trim().is_empty() {
        return Err(ApiError::BadRequest(
            "Опишите найденную проблему в сцене.".to_string(),
        ));
    }
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;
    ensure_project_accessible(&project, user.as_ref())?;

    let id = db_community::create_issue_report(
        &state.repo.db_pool(),
        project.id,
        &req.chapter_slug,
        &req.node_id,
        user.map(|u| u.id),
        req.category.trim(),
        req.description.trim(),
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok((StatusCode::CREATED, Json(IssueCreatedResponse { id })))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IssueListResponse {
    pub issues: Vec<SceneIssueReportDto>,
}

pub async fn list_project_issues(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    AuthUser(user): AuthUser,
) -> Result<Json<IssueListResponse>, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    ensure_can_manage_project(&user, &project)?;

    let issues =
        db_community::list_issue_reports(&state.repo.db_pool(), project.id, &project.slug)
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(IssueListResponse { issues }))
}

pub async fn resolve_project_issue(
    State(state): State<AppState>,
    Path((slug, report_id)): Path<(String, Uuid)>,
    AuthUser(user): AuthUser,
) -> Result<StatusCode, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;

    ensure_can_manage_project(&user, &project)?;

    db_community::resolve_issue_report(&state.repo.db_pool(), project.id, report_id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordAnalyticsRequest {
    pub chapter_slug: String,
    pub session_key: String,
    pub event_type: String,
    pub node_id: String,
    #[serde(default)]
    pub edge_id: Option<String>,
    #[serde(default)]
    pub is_first_view: bool,
}

pub async fn post_analytics_event(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    OptionalAuthUser(viewer): OptionalAuthUser,
    Json(req): Json<RecordAnalyticsRequest>,
) -> Result<StatusCode, ApiError> {
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("project '{slug}' not found")))?;
    ensure_project_accessible(&project, viewer.as_ref())?;

    db_community::record_analytics_event(
        &state.repo.db_pool(),
        project.id,
        &req.chapter_slug,
        req.session_key.trim(),
        req.event_type.trim(),
        req.node_id.trim(),
        req.edge_id.as_deref(),
        req.is_first_view,
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(StatusCode::ACCEPTED)
}

pub async fn get_chapter_analytics(
    State(state): State<AppState>,
    Path((slug, chapter_slug)): Path<(String, String)>,
    AuthUser(user): AuthUser,
) -> Result<Json<AnalyticsSummaryResponse>, ApiError> {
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
        .ok_or_else(|| ApiError::NotFound("chapter not found".to_string()))?;

    let summary =
        db_community::compute_chapter_analytics(&state.repo.db_pool(), &project, &chapter)
            .await
            .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(summary))
}

// ============================================================================
// Title Moderation Reports & Support Tickets
// ============================================================================

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmitContentReportRequest {
    pub reason: String,
    #[serde(default)]
    pub details: String,
}

pub async fn report_project_content(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    OptionalAuthUser(user): OptionalAuthUser,
    Json(req): Json<SubmitContentReportRequest>,
) -> Result<(StatusCode, Json<IssueCreatedResponse>), ApiError> {
    if let Some(ref u) = user {
        state.rate_limiter.check(u.id, "report_content", 3000)?;
    }
    if req.reason.trim().is_empty() {
        return Err(ApiError::BadRequest(
            "Выберите причину жалобы.".to_string(),
        ));
    }
    let project = state
        .repo
        .get_project_by_slug(&slug)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?
        .ok_or_else(|| ApiError::NotFound(format!("Произведение '{slug}' не найдено")))?;
    ensure_project_accessible(&project, user.as_ref())?;

    let id = db_community::create_content_report(
        &state.repo.db_pool(),
        &project,
        user.as_ref(),
        req.reason.trim(),
        req.details.trim(),
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok((StatusCode::CREATED, Json(IssueCreatedResponse { id })))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModerationOverviewResponse {
    pub reports: Vec<ContentReportDto>,
    pub tickets: Vec<SupportTicketDto>,
}

pub async fn get_moderation_overview(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
) -> Result<Json<ModerationOverviewResponse>, ApiError> {
    ensure_is_admin(&user)?;
    let pool = state.repo.db_pool();
    let reports = db_community::list_content_reports(&pool)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    let tickets = db_community::list_all_support_tickets(&pool)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(Json(ModerationOverviewResponse { reports, tickets }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveContentReportRequest {
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub moderator_note: String,
    #[serde(default)]
    pub hide_project: bool,
}

pub async fn resolve_moderation_report(
    State(state): State<AppState>,
    Path(report_id): Path<Uuid>,
    AuthUser(user): AuthUser,
    Json(req): Json<ResolveContentReportRequest>,
) -> Result<StatusCode, ApiError> {
    ensure_is_admin(&user)?;
    db_community::resolve_content_report(
        &state.repo.db_pool(),
        report_id,
        req.status.trim(),
        req.moderator_note.trim(),
        req.hide_project,
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSupportTicketRequest {
    #[serde(default)]
    pub contact_email: String,
    pub category: String,
    pub subject: String,
    pub message: String,
}

pub async fn submit_support_ticket(
    State(state): State<AppState>,
    OptionalAuthUser(user): OptionalAuthUser,
    Json(req): Json<CreateSupportTicketRequest>,
) -> Result<(StatusCode, Json<SupportTicketDto>), ApiError> {
    if req.subject.trim().is_empty() || req.message.trim().is_empty() {
        return Err(ApiError::BadRequest(
            "Заполните тему и текст обращения в поддержку.".to_string(),
        ));
    }
    let ticket = db_community::create_support_ticket(
        &state.repo.db_pool(),
        user.as_ref(),
        req.contact_email.trim(),
        req.category.trim(),
        req.subject.trim(),
        req.message.trim(),
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok((StatusCode::CREATED, Json(ticket)))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SupportTicketListResponse {
    pub tickets: Vec<SupportTicketDto>,
}

pub async fn list_my_tickets(
    State(state): State<AppState>,
    AuthUser(user): AuthUser,
) -> Result<Json<SupportTicketListResponse>, ApiError> {
    let tickets = db_community::list_user_support_tickets(&state.repo.db_pool(), user.id)
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(Json(SupportTicketListResponse { tickets }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplySupportTicketRequest {
    #[serde(default)]
    pub reply: String,
    #[serde(default)]
    pub close_only: bool,
}

pub async fn reply_moderation_ticket(
    State(state): State<AppState>,
    Path(ticket_id): Path<Uuid>,
    AuthUser(user): AuthUser,
    Json(req): Json<ReplySupportTicketRequest>,
) -> Result<StatusCode, ApiError> {
    ensure_is_admin(&user)?;
    db_community::reply_support_ticket(
        &state.repo.db_pool(),
        ticket_id,
        req.reply.trim(),
        req.close_only,
        &user.username,
    )
    .await
    .map_err(|e| ApiError::Database(e.to_string()))?;
    Ok(StatusCode::NO_CONTENT)
}
