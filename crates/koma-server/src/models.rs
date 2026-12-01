use chrono::{DateTime, Utc};
use koma_core::{RenderMode, SessionSaveData};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::repo::{ChapterRecord, ProjectRecord};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SocialLinks {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub boosty: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tribute: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub donationalerts: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kaspi: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub patreon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kofi: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub telegram: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub website: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub github: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserPublic {
    pub id: Uuid,
    pub username: String,
    pub email: String,
    pub display_name: String,
    pub bio: String,
    pub avatar_url: Option<String>,
    pub banner_url: Option<String>,
    pub social_links: SocialLinks,
    pub is_admin: bool,
    #[serde(default)]
    pub is_root: bool,
    #[serde(default)]
    pub is_banned: bool,
    #[serde(default)]
    pub ban_reason: String,
    pub followers_count: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthSessionResponse {
    pub token: String,
    pub user: UserPublic,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderStatsSummary {
    pub titles_read_count: usize,
    pub endings_unlocked_count: usize,
    pub rank_title: String,
    pub next_rank_title: Option<String>,
    pub next_rank_target: usize,
    pub current_streak: i32,
    pub best_streak: i32,
    pub last_active_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserAchievementDto {
    pub code: String,
    pub title: String,
    pub description: String,
    pub rarity: String,
    pub icon: String,
    pub progress: usize,
    pub target: usize,
    pub unlocked: bool,
    pub unlocked_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoryAchievementDto {
    pub project_slug: String,
    pub project_title: String,
    pub project_cover_url: Option<String>,
    pub chapter_slug: String,
    pub chapter_title: String,
    pub node_id: String,
    pub ach_id: String,
    pub title: String,
    pub description: String,
    pub icon: String,
    pub is_secret: bool,
    pub unlocked: bool,
    pub unlocked_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TierListItemDto {
    pub project_id: Uuid,
    pub project_slug: String,
    pub project_title: String,
    pub primary_format: RenderMode,
    pub cover_url: Option<String>,
    pub cover_thumbhash: Option<String>,
    pub tier: String,
    pub position: i32,
}

pub struct AchievementDef {
    pub code: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub rarity: &'static str,
    pub icon: &'static str,
    pub metric: &'static str,
    pub target: usize,
}

pub const ACHIEVEMENT_CATALOG: &[AchievementDef] = &[
    AchievementDef {
        code: "read_1",
        title: "Первая прочитанная история",
        description: "Открыть и начать чтение первого произведения на платформе.",
        rarity: "common",
        icon: "book",
        metric: "titles",
        target: 1,
    },
    AchievementDef {
        code: "read_3",
        title: "Трилогия в архиве",
        description: "Прочитать 3 разных манги, манхвы или визуальных новеллы.",
        rarity: "rare",
        icon: "layers",
        metric: "titles",
        target: 3,
    },
    AchievementDef {
        code: "read_5",
        title: "Книжный зал",
        description: "Познакомиться с 5 произведениями из каталога KOMA.",
        rarity: "epic",
        icon: "library",
        metric: "titles",
        target: 5,
    },
    AchievementDef {
        code: "read_10",
        title: "Архивариус десяти миров",
        description: "Прочитать 10 различных историй на платформе.",
        rarity: "legendary",
        icon: "crown",
        metric: "titles",
        target: 10,
    },
    AchievementDef {
        code: "streak_3",
        title: "Искра постоянства · 3 дня",
        description: "Заходить и читать истории 3 дня подряд без перерыва.",
        rarity: "rare",
        icon: "flame",
        metric: "streak",
        target: 3,
    },
    AchievementDef {
        code: "streak_7",
        title: "Неугасимое пламя · 7 дней",
        description: "Удерживать ежедневный огонёк чтения целую неделю подряд.",
        rarity: "epic",
        icon: "flame",
        metric: "streak",
        target: 7,
    },
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShowcaseEntryDto {
    pub project_id: Uuid,
    pub project_slug: String,
    pub project_title: String,
    pub author_name: String,
    pub author_username: String,
    pub primary_format: RenderMode,
    pub age_rating: String,
    pub cover_url: Option<String>,
    pub cover_thumbhash: Option<String>,
    pub jam_badge: Option<String>,
    pub personal_note: String,
    pub position: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryEntryDto {
    pub project_id: Uuid,
    pub project_slug: String,
    pub project_title: String,
    pub author_name: String,
    pub primary_format: RenderMode,
    pub age_rating: String,
    pub cover_url: Option<String>,
    pub cover_thumbhash: Option<String>,
    pub jam_badge: Option<String>,
    pub is_early_reader: bool,
    pub unlocked_endings_count: usize,
    pub shelf: String,
    pub is_favorite: bool,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnlockedEndingDto {
    pub project_slug: String,
    pub project_title: String,
    pub chapter_slug: String,
    pub node_id: String,
    pub node_title: String,
    pub unlocked_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneBookmarkDto {
    pub id: Uuid,
    pub project_slug: String,
    pub project_title: String,
    pub chapter_slug: String,
    pub node_id: String,
    pub node_title: String,
    pub note: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileDetailResponse {
    pub user: UserPublic,
    pub is_following: bool,
    pub authored_projects: Vec<ProjectRecord>,
    pub showcase: Vec<ShowcaseEntryDto>,
    pub favorites: Vec<ProjectRecord>,
    pub library: Vec<LibraryEntryDto>,
    pub reader_stats: ReaderStatsSummary,
    pub achievements: Vec<UserAchievementDto>,
    pub story_achievements: Vec<StoryAchievementDto>,
    pub tier_list: Vec<TierListItemDto>,
    pub unlocked_endings: Vec<UnlockedEndingDto>,
    pub bookmarks: Vec<SceneBookmarkDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadingProgressDto {
    pub project_slug: String,
    pub chapter_slug: String,
    pub node_id: String,
    pub node_title: String,
    pub scroll_percent: f64,
    pub save_data: SessionSaveData,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSlotDto {
    pub id: Uuid,
    pub slot_number: i32,
    pub label: String,
    pub chapter_slug: String,
    pub node_id: String,
    pub node_title: String,
    pub scroll_percent: f64,
    pub save_data: SessionSaveData,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuestProgressItem {
    pub project_slug: String,
    pub chapter_slug: String,
    pub node_id: String,
    pub node_title: String,
    #[serde(default)]
    pub scroll_percent: f64,
    pub save_data: SessionSaveData,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuestEndingItem {
    pub project_slug: String,
    pub chapter_slug: String,
    pub node_id: String,
    pub node_title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuestBookmarkItem {
    pub project_slug: String,
    pub chapter_slug: String,
    pub node_id: String,
    pub node_title: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GuestSyncPayload {
    #[serde(default)]
    pub progress: Vec<GuestProgressItem>,
    #[serde(default)]
    pub unlocked_endings: Vec<GuestEndingItem>,
    #[serde(default)]
    pub bookmarks: Vec<GuestBookmarkItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuestSyncResult {
    pub merged_progress: usize,
    pub merged_endings: usize,
    pub merged_bookmarks: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommentDto {
    pub id: Uuid,
    pub project_id: Uuid,
    pub user_id: Uuid,
    pub username: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub is_project_author: bool,
    pub chapter_slug: Option<String>,
    pub branch_node_id: Option<String>,
    pub branch_label: Option<String>,
    pub parent_id: Option<Uuid>,
    pub body: String,
    pub is_spoiler: bool,
    #[serde(default)]
    pub likes_count: i64,
    #[serde(default)]
    pub dislikes_count: i64,
    #[serde(default)]
    pub viewer_vote: i32,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationDto {
    pub id: Uuid,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub link_url: String,
    pub is_read: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneIssueReportDto {
    pub id: Uuid,
    pub project_slug: String,
    pub chapter_slug: String,
    pub node_id: String,
    pub reporter_username: Option<String>,
    pub category: String,
    pub description: String,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneFunnelItem {
    pub node_id: String,
    pub node_title: String,
    pub entered_sessions: usize,
    pub continued_sessions: usize,
    pub dropoff_sessions: usize,
    pub dropoff_percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChoiceStatItem {
    pub from_node_id: String,
    pub edge_id: String,
    pub label: String,
    pub picks: usize,
    pub percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyticsSummaryResponse {
    pub total_sessions: usize,
    pub total_views: i64,
    pub likes_count: i64,
    pub scene_funnel: Vec<SceneFunnelItem>,
    pub choice_distribution: Vec<ChoiceStatItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectViewerState {
    pub liked: bool,
    pub shelf: String,
    pub is_favorite: bool,
    pub is_following_author: bool,
    pub can_manage: bool,
    pub progress: Option<ReadingProgressDto>,
    pub unlocked_ending_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectExportBundle {
    pub format_version: u32,
    pub exported_at: DateTime<Utc>,
    pub project: ProjectRecord,
    pub chapters: Vec<ChapterRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentReportDto {
    pub id: Uuid,
    pub project_id: Uuid,
    pub project_slug: String,
    pub project_title: String,
    pub author_username: String,
    pub reporter_username: Option<String>,
    pub reason: String,
    pub details: String,
    pub status: String,
    pub moderator_note: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SupportTicketDto {
    pub id: Uuid,
    pub user_id: Option<Uuid>,
    pub username: Option<String>,
    pub contact_email: String,
    pub category: String,
    pub subject: String,
    pub message: String,
    pub status: String,
    pub moderator_reply: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replied_by_username: Option<String>,
    pub created_at: DateTime<Utc>,
}
