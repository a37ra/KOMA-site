use chrono::{DateTime, Duration as ChronoDuration, NaiveDate, TimeZone, Utc};
use koma_core::SessionSaveData;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use uuid::Uuid;

use crate::models::{
    GuestSyncPayload, GuestSyncResult, ReaderStatsSummary, ReadingProgressDto, SaveSlotDto,
    SceneBookmarkDto, ShowcaseEntryDto, StoryAchievementDto, TierListItemDto, UnlockedEndingDto,
    UserAchievementDto, ACHIEVEMENT_CATALOG,
};
use crate::repo::{DbPool, ProjectRepository, RepoError};

pub async fn grant_achievement(
    pool: &DbPool,
    user_id: Uuid,
    achievement_code: &str,
) -> Result<(), RepoError> {
    let now_str = Utc::now().to_rfc3339();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO user_achievements (user_id, achievement_code, unlocked_at) VALUES (?, ?, ?) ON CONFLICT(user_id, achievement_code) DO NOTHING",
            )
            .bind(user_id.to_string())
            .bind(achievement_code)
            .bind(&now_str)
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO user_achievements (user_id, achievement_code) VALUES ($1, $2) ON CONFLICT (user_id, achievement_code) DO NOTHING",
            )
            .bind(user_id)
            .bind(achievement_code)
            .execute(p)
            .await?;
        }
    }
    Ok(())
}

#[derive(sqlx::FromRow)]
struct StreakRow {
    current_streak: i64,
    best_streak: i64,
    last_active_date: String,
}

pub async fn get_streak_info(
    pool: &DbPool,
    user_id: Uuid,
) -> Result<(i32, i32, Option<String>), RepoError> {
    let row: Option<StreakRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT current_streak, best_streak, last_active_date FROM user_streaks WHERE user_id = ?",
        )
        .bind(user_id.to_string())
        .fetch_optional(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT current_streak::bigint AS current_streak, best_streak::bigint AS best_streak, last_active_date FROM user_streaks WHERE user_id = $1",
        )
        .bind(user_id)
        .fetch_optional(p)
        .await?,
    };

    if let Some(r) = row {
        let today = Utc::now().date_naive();
        let effective_current = if let Ok(last) = NaiveDate::parse_from_str(&r.last_active_date, "%Y-%m-%d") {
            let diff = (today - last).num_days();
            if diff <= 1 {
                r.current_streak as i32
            } else {
                0
            }
        } else {
            r.current_streak as i32
        };
        Ok((effective_current, r.best_streak as i32, Some(r.last_active_date)))
    } else {
        Ok((0, 0, None))
    }
}

pub async fn touch_daily_streak(
    pool: &DbPool,
    user_id: Uuid,
) -> Result<(i32, i32, String), RepoError> {
    let now = Utc::now();
    let today = now.date_naive();
    let today_str = today.format("%Y-%m-%d").to_string();

    let existing: Option<StreakRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT current_streak, best_streak, last_active_date FROM user_streaks WHERE user_id = ?",
        )
        .bind(user_id.to_string())
        .fetch_optional(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT current_streak::bigint AS current_streak, best_streak::bigint AS best_streak, last_active_date FROM user_streaks WHERE user_id = $1",
        )
        .bind(user_id)
        .fetch_optional(p)
        .await?,
    };

    let (next_curr, next_best) = match existing {
        None => (1_i32, 1_i32),
        Some(r) => {
            if r.last_active_date == today_str {
                return Ok((r.current_streak as i32, r.best_streak as i32, today_str));
            }
            let yesterday_str = (today - ChronoDuration::days(1))
                .format("%Y-%m-%d")
                .to_string();
            let curr = if r.last_active_date == yesterday_str {
                (r.current_streak as i32).saturating_add(1)
            } else {
                1
            };
            let best = (r.best_streak as i32).max(curr);
            (curr, best)
        }
    };

    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO user_streaks (user_id, current_streak, best_streak, last_active_date, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET current_streak = excluded.current_streak, best_streak = excluded.best_streak, last_active_date = excluded.last_active_date, updated_at = excluded.updated_at",
            )
            .bind(user_id.to_string())
            .bind(next_curr as i64)
            .bind(next_best as i64)
            .bind(&today_str)
            .bind(now.to_rfc3339())
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO user_streaks (user_id, current_streak, best_streak, last_active_date, updated_at) VALUES ($1, $2, $3, $4, NOW()) ON CONFLICT (user_id) DO UPDATE SET current_streak = EXCLUDED.current_streak, best_streak = EXCLUDED.best_streak, last_active_date = EXCLUDED.last_active_date, updated_at = NOW()",
            )
            .bind(user_id)
            .bind(next_curr)
            .bind(next_best)
            .bind(&today_str)
            .execute(p)
            .await?;
        }
    }

    if next_best >= 3 {
        let _ = grant_achievement(pool, user_id, "streak_3").await;
    }
    if next_best >= 7 {
        let _ = grant_achievement(pool, user_id, "streak_7").await;
    }

    Ok((next_curr, next_best, today_str))
}

pub async fn set_streak_for_seed(
    pool: &DbPool,
    user_id: Uuid,
    current_streak: i32,
    best_streak: i32,
) -> Result<(), RepoError> {
    let now = Utc::now();
    let today_str = now.date_naive().format("%Y-%m-%d").to_string();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO user_streaks (user_id, current_streak, best_streak, last_active_date, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET current_streak = excluded.current_streak, best_streak = excluded.best_streak, last_active_date = excluded.last_active_date, updated_at = excluded.updated_at",
            )
            .bind(user_id.to_string())
            .bind(current_streak as i64)
            .bind(best_streak as i64)
            .bind(&today_str)
            .bind(now.to_rfc3339())
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO user_streaks (user_id, current_streak, best_streak, last_active_date, updated_at) VALUES ($1, $2, $3, $4, NOW()) ON CONFLICT (user_id) DO UPDATE SET current_streak = EXCLUDED.current_streak, best_streak = EXCLUDED.best_streak, last_active_date = EXCLUDED.last_active_date, updated_at = NOW()",
            )
            .bind(user_id)
            .bind(current_streak)
            .bind(best_streak)
            .bind(&today_str)
            .execute(p)
            .await?;
        }
    }
    if best_streak >= 3 {
        let _ = grant_achievement(pool, user_id, "streak_3").await;
    }
    if best_streak >= 7 {
        let _ = grant_achievement(pool, user_id, "streak_7").await;
    }
    Ok(())
}

fn compute_rank(titles_read: usize) -> (&'static str, Option<&'static str>, usize) {
    match titles_read {
        0 => ("Новый читатель", Some("Любитель историй"), 1),
        1..=2 => ("Любитель историй", Some("Постоянный читатель"), 3),
        3..=4 => ("Постоянный читатель", Some("Книголюб"), 5),
        5..=9 => ("Книголюб", Some("Хранитель библиотеки"), 10),
        10..=24 => ("Хранитель библиотеки", Some("Легенда KOMA"), 25),
        _ => ("Легенда KOMA", None, 25),
    }
}

pub async fn count_distinct_titles_read(pool: &DbPool, user_id: Uuid) -> Result<usize, RepoError> {
    let cnt: i64 = match pool {
        DbPool::Sqlite(s) => sqlx::query_scalar(
            "SELECT COUNT(*) FROM (SELECT project_id FROM reading_progress WHERE user_id = ? UNION SELECT project_id FROM library_entries WHERE user_id = ? AND shelf IN ('reading', 'completed'))",
        )
        .bind(user_id.to_string())
        .bind(user_id.to_string())
        .fetch_one(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_scalar(
            "SELECT COUNT(*) FROM (SELECT project_id FROM reading_progress WHERE user_id = $1 UNION SELECT project_id FROM library_entries WHERE user_id = $1 AND shelf IN ('reading', 'completed')) AS read_union",
        )
        .bind(user_id)
        .fetch_one(p)
        .await?,
    };
    Ok(cnt.max(0) as usize)
}

#[derive(sqlx::FromRow)]
struct TextAchRow {
    achievement_code: String,
    unlocked_at: String,
}

pub async fn compute_reader_stats_and_milestones(
    pool: &DbPool,
    user_id: Uuid,
) -> Result<(ReaderStatsSummary, Vec<UserAchievementDto>), RepoError> {
    let titles_read = count_distinct_titles_read(pool, user_id).await?;
    let (current_streak, best_streak, last_active_date) = get_streak_info(pool, user_id).await?;

    let endings_cnt: i64 = match pool {
        DbPool::Sqlite(s) => {
            sqlx::query_scalar("SELECT COUNT(*) FROM unlocked_endings WHERE user_id = ?")
                .bind(user_id.to_string())
                .fetch_one(s)
                .await?
        }
        DbPool::Postgres(p) => {
            sqlx::query_scalar("SELECT COUNT(*) FROM unlocked_endings WHERE user_id = $1")
                .bind(user_id)
                .fetch_one(p)
                .await?
        }
    };

    // Sync milestone unlocks idempotently
    for (threshold, code) in [(1_usize, "read_1"), (3, "read_3"), (5, "read_5"), (10, "read_10")] {
        if titles_read >= threshold {
            let _ = grant_achievement(pool, user_id, code).await;
        }
    }
    if best_streak >= 3 {
        let _ = grant_achievement(pool, user_id, "streak_3").await;
    }
    if best_streak >= 7 {
        let _ = grant_achievement(pool, user_id, "streak_7").await;
    }

    let rows: Vec<TextAchRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT achievement_code, unlocked_at FROM user_achievements WHERE user_id = ?",
        )
        .bind(user_id.to_string())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT achievement_code, to_char(unlocked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS unlocked_at FROM user_achievements WHERE user_id = $1",
        )
        .bind(user_id)
        .fetch_all(p)
        .await?,
    };

    let mut unlocked_map: BTreeMap<String, DateTime<Utc>> = BTreeMap::new();
    for r in rows {
        if let Ok(dt) = DateTime::parse_from_rfc3339(&r.unlocked_at) {
            unlocked_map.insert(r.achievement_code, dt.with_timezone(&Utc));
        }
    }

    let (rank_title, next_rank, next_target) = compute_rank(titles_read);
    let summary = ReaderStatsSummary {
        titles_read_count: titles_read,
        endings_unlocked_count: endings_cnt.max(0) as usize,
        rank_title: rank_title.to_string(),
        next_rank_title: next_rank.map(|s| s.to_string()),
        next_rank_target: next_target,
        current_streak,
        best_streak,
        last_active_date,
    };

    let milestones = ACHIEVEMENT_CATALOG
        .iter()
        .map(|def| {
            let raw_prog = if def.metric == "streak" {
                best_streak.max(0) as usize
            } else {
                titles_read
            };
            let unlocked_at = unlocked_map.get(def.code).copied();
            let unlocked = unlocked_at.is_some() || raw_prog >= def.target;
            UserAchievementDto {
                code: def.code.to_string(),
                title: def.title.to_string(),
                description: def.description.to_string(),
                rarity: def.rarity.to_string(),
                icon: def.icon.to_string(),
                progress: raw_prog.min(def.target),
                target: def.target,
                unlocked,
                unlocked_at,
            }
        })
        .collect();

    Ok((summary, milestones))
}

#[allow(clippy::too_many_arguments)]
pub async fn unlock_story_achievement(
    pool: &DbPool,
    user_id: Uuid,
    project_id: Uuid,
    chapter_slug: &str,
    node_id: &str,
    ach_id: &str,
    title: &str,
    description: &str,
    icon: &str,
) -> Result<bool, RepoError> {
    let now_str = Utc::now().to_rfc3339();
    let rows_affected = match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO story_achievement_unlocks (user_id, project_id, chapter_slug, node_id, ach_id, title, description, icon, unlocked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, project_id, ach_id) DO NOTHING",
            )
            .bind(user_id.to_string())
            .bind(project_id.to_string())
            .bind(chapter_slug)
            .bind(node_id)
            .bind(ach_id)
            .bind(title)
            .bind(description)
            .bind(icon)
            .bind(&now_str)
            .execute(s)
            .await?
            .rows_affected()
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO story_achievement_unlocks (user_id, project_id, chapter_slug, node_id, ach_id, title, description, icon) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (user_id, project_id, ach_id) DO NOTHING",
            )
            .bind(user_id)
            .bind(project_id)
            .bind(chapter_slug)
            .bind(node_id)
            .bind(ach_id)
            .bind(title)
            .bind(description)
            .bind(icon)
            .execute(p)
            .await?
            .rows_affected()
        }
    };
    Ok(rows_affected > 0)
}

#[derive(sqlx::FromRow)]
struct UnlockedStoryAchRow {
    project_id: String,
    chapter_slug: String,
    node_id: String,
    ach_id: String,
    title: String,
    description: String,
    icon: String,
    unlocked_at: String,
}

pub async fn list_profile_story_achievements(
    repo: &dyn ProjectRepository,
    user_id: Uuid,
    include_unpublished_owner: bool,
) -> Result<Vec<StoryAchievementDto>, RepoError> {
    let pool = repo.db_pool();
    let unlocked_rows: Vec<UnlockedStoryAchRow> = match &pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT project_id, chapter_slug, node_id, ach_id, title, description, icon, unlocked_at FROM story_achievement_unlocks WHERE user_id = ? ORDER BY unlocked_at DESC",
        )
        .bind(user_id.to_string())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT project_id::text AS project_id, chapter_slug, node_id, ach_id, title, description, icon, to_char(unlocked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS unlocked_at FROM story_achievement_unlocks WHERE user_id = $1 ORDER BY unlocked_at DESC",
        )
        .bind(user_id)
        .fetch_all(p)
        .await?,
    };

    let mut unlocked_map: HashMap<(String, String), (UnlockedStoryAchRow, Option<DateTime<Utc>>)> =
        HashMap::new();
    let mut relevant_project_ids: BTreeSet<String> = BTreeSet::new();
    for r in unlocked_rows {
        let dt = DateTime::parse_from_rfc3339(&r.unlocked_at)
            .ok()
            .map(|d| d.with_timezone(&Utc));
        relevant_project_ids.insert(r.project_id.clone());
        unlocked_map.insert((r.project_id.clone(), r.ach_id.clone()), (r, dt));
    }

    // Only include story achievements from works the user has actually started reading or shelved
    // so thousands of untouched works by random authors never clutter a user's profile!
    let touched_ids: Vec<String> = match &pool {
        DbPool::Sqlite(s) => sqlx::query_scalar(
            "SELECT project_id FROM reading_progress WHERE user_id = ? UNION SELECT project_id FROM library_entries WHERE user_id = ? AND shelf != 'none'",
        )
        .bind(user_id.to_string())
        .bind(user_id.to_string())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_scalar(
            "SELECT project_id::text FROM reading_progress WHERE user_id = $1 UNION SELECT project_id::text FROM library_entries WHERE user_id = $1 AND shelf != 'none'",
        )
        .bind(user_id)
        .fetch_all(p)
        .await?,
    };
    for pid in touched_ids {
        relevant_project_ids.insert(pid);
    }

    let projects = repo.list_projects().await?;
    let mut result = Vec::new();
    let mut seen_keys = BTreeSet::new();

    for proj in &projects {
        if !relevant_project_ids.contains(&proj.id.to_string()) {
            continue;
        }
        if !proj.is_published && !(include_unpublished_owner && proj.author_id == Some(user_id)) {
            continue;
        }
        let chapters = repo.list_chapters(proj.id).await.unwrap_or_default();
        for ch_sum in chapters {
            if !ch_sum.is_published && !(include_unpublished_owner && proj.author_id == Some(user_id)) {
                continue;
            }
            let Ok(Some(ch_full)) = repo.get_chapter_by_slug(proj.id, &ch_sum.slug).await else {
                continue;
            };
            for node in &ch_full.story_graph.nodes {
                let Some(ref ach) = node.achievement else {
                    continue;
                };
                if ach.id.trim().is_empty() || ach.title.trim().is_empty() {
                    continue;
                }
                let key = (proj.id.to_string(), ach.id.clone());
                if !seen_keys.insert(key.clone()) {
                    continue;
                }
                let unlocked_entry = unlocked_map.get(&key);
                let is_unlocked = unlocked_entry.is_some();
                result.push(StoryAchievementDto {
                    project_slug: proj.slug.clone(),
                    project_title: proj.title.clone(),
                    project_cover_url: proj.cover_url.clone(),
                    chapter_slug: ch_sum.slug.clone(),
                    chapter_title: ch_sum.title.clone(),
                    node_id: node.id.clone(),
                    ach_id: ach.id.clone(),
                    title: ach.title.clone(),
                    description: ach.description.clone(),
                    icon: if ach.icon.trim().is_empty() {
                        "sparkles".to_string()
                    } else {
                        ach.icon.clone()
                    },
                    is_secret: ach.is_secret,
                    unlocked: is_unlocked,
                    unlocked_at: unlocked_entry.and_then(|(_, dt)| *dt),
                });
            }
        }
    }

    // Also include any previously unlocked achievements whose node was later edited
    let proj_by_id: HashMap<String, &crate::repo::ProjectRecord> =
        projects.iter().map(|p| (p.id.to_string(), p)).collect();
    for (key, (row, dt)) in unlocked_map {
        if seen_keys.contains(&key) {
            continue;
        }
        if let Some(proj) = proj_by_id.get(&key.0) {
            result.push(StoryAchievementDto {
                project_slug: proj.slug.clone(),
                project_title: proj.title.clone(),
                project_cover_url: proj.cover_url.clone(),
                chapter_slug: row.chapter_slug.clone(),
                chapter_title: row.chapter_slug,
                node_id: row.node_id,
                ach_id: row.ach_id,
                title: row.title,
                description: row.description,
                icon: row.icon,
                is_secret: false,
                unlocked: true,
                unlocked_at: dt,
            });
        }
    }

    result.sort_by(|a, b| b.unlocked.cmp(&a.unlocked).then_with(|| a.project_title.cmp(&b.project_title)));
    Ok(result)
}

#[derive(sqlx::FromRow)]
struct TierEntryRow {
    project_id: String,
    tier: String,
    position: i64,
}

pub async fn list_user_tier_list(
    repo: &dyn ProjectRepository,
    user_id: Uuid,
) -> Result<Vec<TierListItemDto>, RepoError> {
    let pool = repo.db_pool();
    let rows: Vec<TierEntryRow> = match &pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT project_id, tier, position FROM user_tier_entries WHERE user_id = ? ORDER BY position ASC",
        )
        .bind(user_id.to_string())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT project_id::text AS project_id, tier, position::bigint AS position FROM user_tier_entries WHERE user_id = $1 ORDER BY position ASC",
        )
        .bind(user_id)
        .fetch_all(p)
        .await?,
    };

    if rows.is_empty() {
        return Ok(Vec::new());
    }

    let projects = repo.list_projects().await?;
    let by_id: HashMap<String, crate::repo::ProjectRecord> =
        projects.into_iter().map(|p| (p.id.to_string(), p)).collect();

    let mut out = Vec::new();
    for r in rows {
        if let Some(proj) = by_id.get(&r.project_id) {
            out.push(TierListItemDto {
                project_id: proj.id,
                project_slug: proj.slug.clone(),
                project_title: proj.title.clone(),
                primary_format: proj.primary_format,
                cover_url: proj.cover_url.clone(),
                cover_thumbhash: proj.cover_thumbhash.clone(),
                tier: r.tier,
                position: r.position as i32,
            });
        }
    }
    Ok(out)
}

pub async fn replace_user_tier_list(
    repo: &dyn ProjectRepository,
    user_id: Uuid,
    entries: &[(String, String)], // (project_slug, tier)
) -> Result<Vec<TierListItemDto>, RepoError> {
    let pool = repo.db_pool();
    let now_str = Utc::now().to_rfc3339();

    let projects = repo.list_projects().await?;
    let by_slug: HashMap<String, Uuid> =
        projects.into_iter().map(|p| (p.slug, p.id)).collect();

    let mut resolved: Vec<(Uuid, String, i32)> = Vec::new();
    let mut seen = BTreeSet::new();
    for (slug, tier) in entries.iter().take(15) {
        let t = tier.trim().to_uppercase();
        if !matches!(t.as_str(), "S" | "A" | "B" | "C" | "D" | "E") {
            continue;
        }
        if let Some(&pid) = by_slug.get(slug.trim()) {
            if seen.insert(pid) {
                resolved.push((pid, t, resolved.len() as i32));
            }
        }
    }

    match &pool {
        DbPool::Sqlite(s) => {
            sqlx::query("DELETE FROM user_tier_entries WHERE user_id = ?")
                .bind(user_id.to_string())
                .execute(s)
                .await?;
            for (pid, tier, pos) in &resolved {
                sqlx::query(
                    "INSERT INTO user_tier_entries (user_id, project_id, tier, position, updated_at) VALUES (?, ?, ?, ?, ?)",
                )
                .bind(user_id.to_string())
                .bind(pid.to_string())
                .bind(tier)
                .bind(*pos as i64)
                .bind(&now_str)
                .execute(s)
                .await?;
            }
        }
        DbPool::Postgres(p) => {
            sqlx::query("DELETE FROM user_tier_entries WHERE user_id = $1")
                .bind(user_id)
                .execute(p)
                .await?;
            for (pid, tier, pos) in &resolved {
                sqlx::query(
                    "INSERT INTO user_tier_entries (user_id, project_id, tier, position, updated_at) VALUES ($1, $2, $3, $4, NOW())",
                )
                .bind(user_id)
                .bind(*pid)
                .bind(tier)
                .bind(*pos)
                .execute(p)
                .await?;
            }
        }
    }

    list_user_tier_list(repo, user_id).await
}

#[derive(sqlx::FromRow)]
struct ShowcaseRow {
    project_id: String,
    personal_note: String,
    position: i64,
}

pub async fn list_user_showcase(
    repo: &dyn ProjectRepository,
    user_id: Uuid,
) -> Result<Vec<ShowcaseEntryDto>, RepoError> {
    let pool = repo.db_pool();
    let rows: Vec<ShowcaseRow> = match &pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT project_id, personal_note, position FROM user_showcase_entries WHERE user_id = ? ORDER BY position ASC",
        )
        .bind(user_id.to_string())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT project_id::text AS project_id, personal_note, position::bigint AS position FROM user_showcase_entries WHERE user_id = $1 ORDER BY position ASC",
        )
        .bind(user_id)
        .fetch_all(p)
        .await?,
    };

    if rows.is_empty() {
        return Ok(Vec::new());
    }

    let jam_badges = crate::db_incubator::load_project_jam_badges(&pool)
        .await
        .unwrap_or_default();
    let projects = repo.list_projects().await?;
    let by_id: HashMap<String, crate::repo::ProjectRecord> =
        projects.into_iter().map(|p| (p.id.to_string(), p)).collect();

    let mut out = Vec::new();
    for r in rows {
        if let Some(proj) = by_id.get(&r.project_id) {
            if !proj.is_published {
                continue;
            }
            out.push(ShowcaseEntryDto {
                project_id: proj.id,
                project_slug: proj.slug.clone(),
                project_title: proj.title.clone(),
                author_name: proj.author_name.clone(),
                author_username: proj.author_username.clone(),
                primary_format: proj.primary_format,
                age_rating: proj.age_rating.clone(),
                cover_url: proj.cover_url.clone(),
                cover_thumbhash: proj.cover_thumbhash.clone(),
                jam_badge: jam_badges.get(&proj.id).cloned(),
                personal_note: r.personal_note,
                position: r.position as i32,
            });
        }
    }
    Ok(out)
}

pub async fn replace_user_showcase(
    repo: &dyn ProjectRepository,
    user_id: Uuid,
    entries: &[(String, String)], // (project_slug, personal_note)
) -> Result<Vec<ShowcaseEntryDto>, RepoError> {
    let pool = repo.db_pool();
    let now_str = Utc::now().to_rfc3339();
    let projects = repo.list_projects().await?;
    let by_slug: HashMap<String, Uuid> =
        projects.into_iter().map(|p| (p.slug, p.id)).collect();

    let mut resolved: Vec<(Uuid, String, i32)> = Vec::new();
    let mut seen = BTreeSet::new();
    for (slug, note) in entries.iter().take(6) {
        let clean_slug = if slug.trim() == "illusion-of-paradise" {
            "azure-dome"
        } else {
            slug.trim()
        };
        if let Some(&pid) = by_slug.get(clean_slug) {
            if seen.insert(pid) {
                let clean_note: String = note.trim().chars().take(120).collect();
                resolved.push((pid, clean_note, resolved.len() as i32));
            }
        }
    }

    match &pool {
        DbPool::Sqlite(s) => {
            sqlx::query("DELETE FROM user_showcase_entries WHERE user_id = ?")
                .bind(user_id.to_string())
                .execute(s)
                .await?;
            for (pid, note, pos) in &resolved {
                sqlx::query(
                    "INSERT INTO user_showcase_entries (user_id, project_id, personal_note, position, updated_at) VALUES (?, ?, ?, ?, ?)",
                )
                .bind(user_id.to_string())
                .bind(pid.to_string())
                .bind(note)
                .bind(*pos as i64)
                .bind(&now_str)
                .execute(s)
                .await?;
            }
        }
        DbPool::Postgres(p) => {
            sqlx::query("DELETE FROM user_showcase_entries WHERE user_id = $1")
                .bind(user_id)
                .execute(p)
                .await?;
            for (pid, note, pos) in &resolved {
                sqlx::query(
                    "INSERT INTO user_showcase_entries (user_id, project_id, personal_note, position, updated_at) VALUES ($1, $2, $3, $4, NOW())",
                )
                .bind(user_id)
                .bind(*pid)
                .bind(note)
                .bind(*pos)
                .execute(p)
                .await?;
            }
        }
    }

    list_user_showcase(repo, user_id).await
}

#[derive(sqlx::FromRow)]
struct TextProgressRow {
    project_slug: String,
    chapter_slug: String,
    node_id: String,
    node_title: String,
    scroll_percent: f64,
    save_json: String,
    updated_at: String,
}

pub async fn get_reading_progress(
    pool: &DbPool,
    user_id: Uuid,
    project_id: Uuid,
    project_slug: &str,
) -> Result<Option<ReadingProgressDto>, RepoError> {
    let row: Option<TextProgressRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT ? AS project_slug, chapter_slug, node_id, node_title, scroll_percent, save_json, updated_at FROM reading_progress WHERE user_id = ? AND project_id = ?",
        )
        .bind(project_slug)
        .bind(user_id.to_string())
        .bind(project_id.to_string())
        .fetch_optional(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT $1 AS project_slug, chapter_slug, node_id, node_title, scroll_percent, save_json::text AS save_json, to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS updated_at FROM reading_progress WHERE user_id = $2 AND project_id = $3",
        )
        .bind(project_slug)
        .bind(user_id)
        .bind(project_id)
        .fetch_optional(p)
        .await?,
    };

    row.map(|r| {
        Ok(ReadingProgressDto {
            project_slug: r.project_slug,
            chapter_slug: r.chapter_slug,
            node_id: r.node_id,
            node_title: r.node_title,
            scroll_percent: r.scroll_percent,
            save_data: serde_json::from_str(&r.save_json)?,
            updated_at: DateTime::parse_from_rfc3339(&r.updated_at)?.with_timezone(&Utc),
        })
    })
    .transpose()
}

#[allow(clippy::too_many_arguments)]
pub async fn upsert_reading_progress(
    pool: &DbPool,
    user_id: Uuid,
    project_id: Uuid,
    project_slug: &str,
    chapter_slug: &str,
    node_id: &str,
    node_title: &str,
    scroll_percent: f64,
    save_data: &SessionSaveData,
    custom_updated_at: Option<DateTime<Utc>>,
) -> Result<ReadingProgressDto, RepoError> {
    let updated_at = custom_updated_at.unwrap_or_else(Utc::now);
    let save_json = serde_json::to_string(save_data)?;

    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO reading_progress (user_id, project_id, chapter_slug, node_id, node_title, scroll_percent, save_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, project_id) DO UPDATE SET chapter_slug = excluded.chapter_slug, node_id = excluded.node_id, node_title = excluded.node_title, scroll_percent = excluded.scroll_percent, save_json = excluded.save_json, updated_at = excluded.updated_at",
            )
            .bind(user_id.to_string())
            .bind(project_id.to_string())
            .bind(chapter_slug)
            .bind(node_id)
            .bind(node_title)
            .bind(scroll_percent)
            .bind(&save_json)
            .bind(updated_at.to_rfc3339())
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO reading_progress (user_id, project_id, chapter_slug, node_id, node_title, scroll_percent, save_json, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8) ON CONFLICT (user_id, project_id) DO UPDATE SET chapter_slug = EXCLUDED.chapter_slug, node_id = EXCLUDED.node_id, node_title = EXCLUDED.node_title, scroll_percent = EXCLUDED.scroll_percent, save_json = EXCLUDED.save_json, updated_at = EXCLUDED.updated_at",
            )
            .bind(user_id)
            .bind(project_id)
            .bind(chapter_slug)
            .bind(node_id)
            .bind(node_title)
            .bind(scroll_percent)
            .bind(&save_json)
            .bind(updated_at)
            .execute(p)
            .await?;
        }
    }

    let _ = touch_daily_streak(pool, user_id).await;
    if let Ok(titles_cnt) = count_distinct_titles_read(pool, user_id).await {
        for (threshold, code) in [(1_usize, "read_1"), (3, "read_3"), (5, "read_5"), (10, "read_10")] {
            if titles_cnt >= threshold {
                let _ = grant_achievement(pool, user_id, code).await;
            }
        }
    }

    Ok(ReadingProgressDto {
        project_slug: project_slug.to_string(),
        chapter_slug: chapter_slug.to_string(),
        node_id: node_id.to_string(),
        node_title: node_title.to_string(),
        scroll_percent,
        save_data: save_data.clone(),
        updated_at,
    })
}

pub async fn record_unlocked_ending(
    pool: &DbPool,
    user_id: Uuid,
    project_id: Uuid,
    chapter_slug: &str,
    node_id: &str,
    node_title: &str,
) -> Result<(), RepoError> {
    let now_str = Utc::now().to_rfc3339();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO unlocked_endings (user_id, project_id, chapter_slug, node_id, node_title, unlocked_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, project_id, node_id) DO NOTHING",
            )
            .bind(user_id.to_string())
            .bind(project_id.to_string())
            .bind(chapter_slug)
            .bind(node_id)
            .bind(node_title)
            .bind(&now_str)
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO unlocked_endings (user_id, project_id, chapter_slug, node_id, node_title) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, project_id, node_id) DO NOTHING",
            )
            .bind(user_id)
            .bind(project_id)
            .bind(chapter_slug)
            .bind(node_id)
            .bind(node_title)
            .execute(p)
            .await?;
        }
    }

    let total_endings: i64 = match pool {
        DbPool::Sqlite(s) => {
            sqlx::query_scalar("SELECT COUNT(*) FROM unlocked_endings WHERE user_id = ?")
                .bind(user_id.to_string())
                .fetch_one(s)
                .await?
        }
        DbPool::Postgres(p) => {
            sqlx::query_scalar("SELECT COUNT(*) FROM unlocked_endings WHERE user_id = $1")
                .bind(user_id)
                .fetch_one(p)
                .await?
        }
    };
    if total_endings >= 3 {
        grant_achievement(pool, user_id, "ending_hunter").await?;
    }
    Ok(())
}

pub async fn list_project_unlocked_endings(
    pool: &DbPool,
    user_id: Uuid,
    project_id: Uuid,
) -> Result<Vec<String>, RepoError> {
    let ids: Vec<String> = match pool {
        DbPool::Sqlite(s) => sqlx::query_scalar(
            "SELECT node_id FROM unlocked_endings WHERE user_id = ? AND project_id = ? ORDER BY unlocked_at ASC",
        )
        .bind(user_id.to_string())
        .bind(project_id.to_string())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_scalar(
            "SELECT node_id FROM unlocked_endings WHERE user_id = $1 AND project_id = $2 ORDER BY unlocked_at ASC",
        )
        .bind(user_id)
        .bind(project_id)
        .fetch_all(p)
        .await?,
    };
    Ok(ids)
}

#[derive(sqlx::FromRow)]
struct TextEndingRow {
    project_slug: String,
    project_title: String,
    chapter_slug: String,
    node_id: String,
    node_title: String,
    unlocked_at: String,
}

pub async fn list_profile_unlocked_endings(
    pool: &DbPool,
    user_id: Uuid,
) -> Result<Vec<UnlockedEndingDto>, RepoError> {
    let rows: Vec<TextEndingRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT p.slug AS project_slug, p.title AS project_title, e.chapter_slug, e.node_id, e.node_title, e.unlocked_at FROM unlocked_endings e INNER JOIN projects p ON p.id = e.project_id WHERE e.user_id = ? ORDER BY e.unlocked_at DESC",
        )
        .bind(user_id.to_string())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT p.slug AS project_slug, p.title AS project_title, e.chapter_slug, e.node_id, e.node_title, to_char(e.unlocked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS unlocked_at FROM unlocked_endings e INNER JOIN projects p ON p.id = e.project_id WHERE e.user_id = $1 ORDER BY e.unlocked_at DESC",
        )
        .bind(user_id)
        .fetch_all(p)
        .await?,
    };

    rows.into_iter()
        .map(|r| {
            Ok(UnlockedEndingDto {
                project_slug: r.project_slug,
                project_title: r.project_title,
                chapter_slug: r.chapter_slug,
                node_id: r.node_id,
                node_title: r.node_title,
                unlocked_at: DateTime::parse_from_rfc3339(&r.unlocked_at)?.with_timezone(&Utc),
            })
        })
        .collect()
}

pub async fn upsert_scene_bookmark(
    pool: &DbPool,
    user_id: Uuid,
    project_id: Uuid,
    chapter_slug: &str,
    node_id: &str,
    node_title: &str,
    note: &str,
) -> Result<(), RepoError> {
    let id = Uuid::new_v4();
    let now_str = Utc::now().to_rfc3339();
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO scene_bookmarks (id, user_id, project_id, chapter_slug, node_id, node_title, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, project_id, chapter_slug, node_id) DO UPDATE SET node_title = excluded.node_title, note = excluded.note",
            )
            .bind(id.to_string())
            .bind(user_id.to_string())
            .bind(project_id.to_string())
            .bind(chapter_slug)
            .bind(node_id)
            .bind(node_title)
            .bind(note)
            .bind(&now_str)
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO scene_bookmarks (id, user_id, project_id, chapter_slug, node_id, node_title, note) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (user_id, project_id, chapter_slug, node_id) DO UPDATE SET node_title = EXCLUDED.node_title, note = EXCLUDED.note",
            )
            .bind(id)
            .bind(user_id)
            .bind(project_id)
            .bind(chapter_slug)
            .bind(node_id)
            .bind(node_title)
            .bind(note)
            .execute(p)
            .await?;
        }
    }

    grant_achievement(pool, user_id, "frame_keeper").await?;
    Ok(())
}

pub async fn delete_scene_bookmark(
    pool: &DbPool,
    user_id: Uuid,
    bookmark_id: Uuid,
) -> Result<(), RepoError> {
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query("DELETE FROM scene_bookmarks WHERE id = ? AND user_id = ?")
                .bind(bookmark_id.to_string())
                .bind(user_id.to_string())
                .execute(s)
                .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query("DELETE FROM scene_bookmarks WHERE id = $1 AND user_id = $2")
                .bind(bookmark_id)
                .bind(user_id)
                .execute(p)
                .await?;
        }
    }
    Ok(())
}

#[derive(sqlx::FromRow)]
struct TextBookmarkRow {
    id: String,
    project_slug: String,
    project_title: String,
    chapter_slug: String,
    node_id: String,
    node_title: String,
    note: String,
    created_at: String,
}

pub async fn list_profile_bookmarks(
    pool: &DbPool,
    user_id: Uuid,
) -> Result<Vec<SceneBookmarkDto>, RepoError> {
    let rows: Vec<TextBookmarkRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT b.id, p.slug AS project_slug, p.title AS project_title, b.chapter_slug, b.node_id, b.node_title, b.note, b.created_at FROM scene_bookmarks b INNER JOIN projects p ON p.id = b.project_id WHERE b.user_id = ? ORDER BY b.created_at DESC",
        )
        .bind(user_id.to_string())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT b.id::text AS id, p.slug AS project_slug, p.title AS project_title, b.chapter_slug, b.node_id, b.node_title, b.note, to_char(b.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS created_at FROM scene_bookmarks b INNER JOIN projects p ON p.id = b.project_id WHERE b.user_id = $1 ORDER BY b.created_at DESC",
        )
        .bind(user_id)
        .fetch_all(p)
        .await?,
    };

    rows.into_iter()
        .map(|r| {
            Ok(SceneBookmarkDto {
                id: Uuid::parse_str(&r.id)?,
                project_slug: r.project_slug,
                project_title: r.project_title,
                chapter_slug: r.chapter_slug,
                node_id: r.node_id,
                node_title: r.node_title,
                note: r.note,
                created_at: DateTime::parse_from_rfc3339(&r.created_at)?.with_timezone(&Utc),
            })
        })
        .collect()
}

#[derive(sqlx::FromRow)]
struct TextSaveRow {
    id: String,
    slot_number: i64,
    label: String,
    chapter_slug: String,
    node_id: String,
    node_title: String,
    scroll_percent: f64,
    save_json: String,
    updated_at: String,
}

pub async fn list_save_slots(
    pool: &DbPool,
    user_id: Uuid,
    project_id: Uuid,
) -> Result<Vec<SaveSlotDto>, RepoError> {
    let rows: Vec<TextSaveRow> = match pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT id, slot_number, label, chapter_slug, node_id, node_title, scroll_percent, save_json, updated_at FROM reader_saves WHERE user_id = ? AND project_id = ? ORDER BY slot_number ASC",
        )
        .bind(user_id.to_string())
        .bind(project_id.to_string())
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT id::text AS id, slot_number::bigint AS slot_number, label, chapter_slug, node_id, node_title, scroll_percent, save_json::text AS save_json, to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') AS updated_at FROM reader_saves WHERE user_id = $1 AND project_id = $2 ORDER BY slot_number ASC",
        )
        .bind(user_id)
        .bind(project_id)
        .fetch_all(p)
        .await?,
    };

    rows.into_iter()
        .map(|r| {
            Ok(SaveSlotDto {
                id: Uuid::parse_str(&r.id)?,
                slot_number: r.slot_number as i32,
                label: r.label,
                chapter_slug: r.chapter_slug,
                node_id: r.node_id,
                node_title: r.node_title,
                scroll_percent: r.scroll_percent,
                save_data: serde_json::from_str(&r.save_json)?,
                updated_at: DateTime::parse_from_rfc3339(&r.updated_at)?.with_timezone(&Utc),
            })
        })
        .collect()
}

#[allow(clippy::too_many_arguments)]
pub async fn upsert_save_slot(
    pool: &DbPool,
    user_id: Uuid,
    project_id: Uuid,
    slot_number: i32,
    label: &str,
    chapter_slug: &str,
    node_id: &str,
    node_title: &str,
    scroll_percent: f64,
    save_data: &SessionSaveData,
) -> Result<Vec<SaveSlotDto>, RepoError> {
    let id = Uuid::new_v4();
    let now = Utc::now();
    let save_json = serde_json::to_string(save_data)?;

    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "INSERT INTO reader_saves (id, user_id, project_id, slot_number, label, chapter_slug, node_id, node_title, scroll_percent, save_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, project_id, slot_number) DO UPDATE SET label = excluded.label, chapter_slug = excluded.chapter_slug, node_id = excluded.node_id, node_title = excluded.node_title, scroll_percent = excluded.scroll_percent, save_json = excluded.save_json, updated_at = excluded.updated_at",
            )
            .bind(id.to_string())
            .bind(user_id.to_string())
            .bind(project_id.to_string())
            .bind(slot_number as i64)
            .bind(label)
            .bind(chapter_slug)
            .bind(node_id)
            .bind(node_title)
            .bind(scroll_percent)
            .bind(&save_json)
            .bind(now.to_rfc3339())
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO reader_saves (id, user_id, project_id, slot_number, label, chapter_slug, node_id, node_title, scroll_percent, save_json, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, NOW()) ON CONFLICT (user_id, project_id, slot_number) DO UPDATE SET label = EXCLUDED.label, chapter_slug = EXCLUDED.chapter_slug, node_id = EXCLUDED.node_id, node_title = EXCLUDED.node_title, scroll_percent = EXCLUDED.scroll_percent, save_json = EXCLUDED.save_json, updated_at = NOW()",
            )
            .bind(id)
            .bind(user_id)
            .bind(project_id)
            .bind(slot_number)
            .bind(label)
            .bind(chapter_slug)
            .bind(node_id)
            .bind(node_title)
            .bind(scroll_percent)
            .bind(&save_json)
            .execute(p)
            .await?;
        }
    }

    list_save_slots(pool, user_id, project_id).await
}

pub async fn delete_save_slot(
    pool: &DbPool,
    user_id: Uuid,
    project_id: Uuid,
    slot_number: i32,
) -> Result<Vec<SaveSlotDto>, RepoError> {
    match pool {
        DbPool::Sqlite(s) => {
            sqlx::query(
                "DELETE FROM reader_saves WHERE user_id = ? AND project_id = ? AND slot_number = ?",
            )
            .bind(user_id.to_string())
            .bind(project_id.to_string())
            .bind(slot_number as i64)
            .execute(s)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "DELETE FROM reader_saves WHERE user_id = $1 AND project_id = $2 AND slot_number = $3",
            )
            .bind(user_id)
            .bind(project_id)
            .bind(slot_number)
            .execute(p)
            .await?;
        }
    }
    list_save_slots(pool, user_id, project_id).await
}

/// Seam #2: Conflict-free Guest -> Account state merge.
/// - Unlocked endings & bookmarks merge idempotently via UNIQUE constraints (zero duplicates).
/// - Reading progress merges `visited_nodes` and `checkpoints` across both sessions, while
///   keeping the newer active scene/variables based on `updated_at` timestamp!
pub async fn merge_guest_state(
    repo: &dyn ProjectRepository,
    user_id: Uuid,
    payload: GuestSyncPayload,
) -> Result<GuestSyncResult, RepoError> {
    let pool = repo.db_pool();
    let mut merged_progress = 0;
    let mut merged_endings = 0;
    let mut merged_bookmarks = 0;

    for gp in payload.progress {
        let Some(project) = repo.get_project_by_slug(&gp.project_slug).await? else {
            continue;
        };
        let guest_dt = Utc
            .timestamp_millis_opt(gp.updated_at_ms)
            .single()
            .unwrap_or_else(Utc::now);

        if let Some(existing) =
            get_reading_progress(&pool, user_id, project.id, &project.slug).await?
        {
            // Union visited nodes preserving order
            let mut seen = BTreeSet::new();
            let mut combined_visited = Vec::new();
            for nid in existing
                .save_data
                .visited_nodes
                .iter()
                .chain(gp.save_data.visited_nodes.iter())
            {
                if seen.insert(nid.clone()) {
                    combined_visited.push(nid.clone());
                }
            }

            // Union node variable checkpoints (newer session wins on collision)
            let guest_is_newer = guest_dt >= existing.updated_at;
            let mut combined_checkpoints = if guest_is_newer {
                let mut m = existing.save_data.checkpoints.clone();
                for (k, v) in &gp.save_data.checkpoints {
                    m.insert(k.clone(), v.clone());
                }
                m
            } else {
                let mut m = gp.save_data.checkpoints.clone();
                for (k, v) in &existing.save_data.checkpoints {
                    m.insert(k.clone(), v.clone());
                }
                m
            };

            if guest_is_newer {
                let mut save = gp.save_data;
                save.visited_nodes = combined_visited;
                combined_checkpoints.extend(std::mem::take(&mut save.checkpoints));
                save.checkpoints = combined_checkpoints;
                upsert_reading_progress(
                    &pool,
                    user_id,
                    project.id,
                    &project.slug,
                    &gp.chapter_slug,
                    &gp.node_id,
                    &gp.node_title,
                    gp.scroll_percent,
                    &save,
                    Some(guest_dt),
                )
                .await?;
            } else {
                let mut save = existing.save_data;
                save.visited_nodes = combined_visited;
                save.checkpoints = combined_checkpoints;
                upsert_reading_progress(
                    &pool,
                    user_id,
                    project.id,
                    &project.slug,
                    &existing.chapter_slug,
                    &existing.node_id,
                    &existing.node_title,
                    existing.scroll_percent,
                    &save,
                    Some(existing.updated_at),
                )
                .await?;
            }
        } else {
            upsert_reading_progress(
                &pool,
                user_id,
                project.id,
                &project.slug,
                &gp.chapter_slug,
                &gp.node_id,
                &gp.node_title,
                gp.scroll_percent,
                &gp.save_data,
                Some(guest_dt),
            )
            .await?;
        }
        merged_progress += 1;
    }

    for ge in payload.unlocked_endings {
        let Some(project) = repo.get_project_by_slug(&ge.project_slug).await? else {
            continue;
        };
        record_unlocked_ending(
            &pool,
            user_id,
            project.id,
            &ge.chapter_slug,
            &ge.node_id,
            &ge.node_title,
        )
        .await?;
        merged_endings += 1;
    }

    for gb in payload.bookmarks {
        let Some(project) = repo.get_project_by_slug(&gb.project_slug).await? else {
            continue;
        };
        upsert_scene_bookmark(
            &pool,
            user_id,
            project.id,
            &gb.chapter_slug,
            &gb.node_id,
            &gb.node_title,
            &gb.note,
        )
        .await?;
        merged_bookmarks += 1;
    }

    Ok(GuestSyncResult {
        merged_progress,
        merged_endings,
        merged_bookmarks,
    })
}
