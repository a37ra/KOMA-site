use chrono::{DateTime, Utc};
use koma_core::{EdgeTrigger, ImageFormat, LayerContent, RenderMode, StoryGraph, TileSlice};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

use crate::repo::{DbPool, PreviewFrameDto, ProjectRecord, RepoError};

// ============================================================================
// DTOs for Frame Feed, Comic Jams & Collaborations Board
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedFrameDto {
    pub id: String,
    pub project_id: Uuid,
    pub project_slug: String,
    pub project_title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub author_id: Option<Uuid>,
    pub author_username: String,
    pub author_name: String,
    pub primary_format: RenderMode,
    pub age_rating: String,
    pub content_warnings: Vec<String>,
    pub tags: Vec<String>,
    pub first_chapter_slug: String,
    pub chapter_slug: String,
    pub chapter_title: String,
    pub node_id: String,
    pub node_title: String,
    pub image_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sprite_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub audio_url: Option<String>,
    pub thumbhash: Option<String>,
    pub width: u32,
    pub height: u32,
    pub hook_text: Option<String>,
    pub speaker: Option<String>,
    pub choice_preview: Option<String>,
    pub is_pinned_teaser: bool,
    pub likes_count: i64,
    pub views_count: i64,
    pub jam_badge: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JamSubmissionDto {
    pub id: Uuid,
    pub jam_id: Uuid,
    pub project_id: Uuid,
    pub project_slug: String,
    pub project_title: String,
    pub author_username: String,
    pub author_name: String,
    pub primary_format: RenderMode,
    pub age_rating: String,
    pub estimated_minutes: i32,
    pub cover_url: Option<String>,
    pub cover_thumbhash: Option<String>,
    pub pitch_note: String,
    pub votes_count: i64,
    pub is_winner: bool,
    pub viewer_voted: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComicJamDto {
    pub id: Uuid,
    pub slug: String,
    pub title: String,
    pub theme: String,
    pub tagline: String,
    pub description: String,
    pub rules_summary: String,
    pub status: String,
    pub page_limit_min: i32,
    pub page_limit_max: i32,
    pub allowed_formats: Vec<RenderMode>,
    pub prize_pool: String,
    pub starts_at: DateTime<Utc>,
    pub ends_at: DateTime<Utc>,
    pub host_username: String,
    pub submissions_count: usize,
    pub submissions: Vec<JamSubmissionDto>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollabAttachedProjectDto {
    pub slug: String,
    pub title: String,
    pub primary_format: RenderMode,
    pub cover_url: Option<String>,
    pub cover_thumbhash: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollabPostDto {
    pub id: Uuid,
    pub user_id: Uuid,
    pub username: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub looking_for_role: String,
    pub author_specialty: String,
    pub headline: String,
    pub pitch_synopsis: String,
    pub project_scale: String,
    pub compensation: String,
    pub genres: Vec<String>,
    pub sample_images: Vec<String>,
    pub attached_projects: Vec<CollabAttachedProjectDto>,
    pub telegram_url: String,
    pub discord_handle: String,
    pub status: String,
    pub created_at: DateTime<Utc>,
}

pub struct CreateJamInput {
    pub slug: String,
    pub title: String,
    pub theme: String,
    pub tagline: String,
    pub description: String,
    pub rules_summary: String,
    pub status: String,
    pub page_limit_min: i32,
    pub page_limit_max: i32,
    pub allowed_formats: Vec<RenderMode>,
    pub prize_pool: String,
    pub starts_at: DateTime<Utc>,
    pub ends_at: DateTime<Utc>,
    pub host_username: String,
}

pub struct CreateCollabInput {
    pub user_id: Uuid,
    pub looking_for_role: String,
    pub author_specialty: String,
    pub headline: String,
    pub pitch_synopsis: String,
    pub project_scale: String,
    pub compensation: String,
    pub genres: Vec<String>,
    pub sample_images: Vec<String>,
    pub attached_slugs: Vec<String>,
    pub telegram_url: String,
    pub discord_handle: String,
}

// ============================================================================
// Helpers: Best Tile URL & Frame Extraction from Unified StoryGraph
// ============================================================================

fn best_tile_url(tile: &TileSlice, target_w: u32) -> Option<String> {
    let webp = tile
        .variants
        .iter()
        .filter(|v| v.format == ImageFormat::Webp)
        .min_by_key(|v| (v.width as i64 - target_w as i64).abs());
    webp.or_else(|| tile.variants.iter().max_by_key(|v| v.width))
        .map(|v| v.url.clone())
}

struct RawPublishedChapter {
    project_id: Uuid,
    slug: String,
    title: String,
    chapter_number: i32,
    graph: StoryGraph,
}

async fn load_published_chapters(pool: &DbPool) -> Result<Vec<RawPublishedChapter>, RepoError> {
    match pool {
        DbPool::Sqlite(p) => {
            #[derive(sqlx::FromRow)]
            struct Row {
                project_id: String,
                slug: String,
                title: String,
                chapter_number: i64,
                story_graph: String,
            }
            let rows: Vec<Row> = sqlx::query_as(
                "SELECT project_id, slug, title, chapter_number, story_graph
                 FROM chapters
                 WHERE is_published = 1 OR release_status = 'published'
                 ORDER BY chapter_number ASC",
            )
            .fetch_all(p)
            .await?;

            let mut out = Vec::with_capacity(rows.len());
            for r in rows {
                if let (Ok(pid), Ok(graph)) = (
                    Uuid::parse_str(&r.project_id),
                    serde_json::from_str::<StoryGraph>(&r.story_graph),
                ) {
                    out.push(RawPublishedChapter {
                        project_id: pid,
                        slug: r.slug,
                        title: r.title,
                        chapter_number: r.chapter_number as i32,
                        graph,
                    });
                }
            }
            Ok(out)
        }
        DbPool::Postgres(p) => {
            #[derive(sqlx::FromRow)]
            struct Row {
                project_id: Uuid,
                slug: String,
                title: String,
                chapter_number: i32,
                story_graph: sqlx::types::Json<StoryGraph>,
            }
            let rows: Vec<Row> = sqlx::query_as(
                "SELECT project_id, slug, title, chapter_number, story_graph
                 FROM chapters
                 WHERE is_published = TRUE OR release_status = 'published'
                 ORDER BY chapter_number ASC",
            )
            .fetch_all(p)
            .await?;

            Ok(rows
                .into_iter()
                .map(|r| RawPublishedChapter {
                    project_id: r.project_id,
                    slug: r.slug,
                    title: r.title,
                    chapter_number: r.chapter_number,
                    graph: r.story_graph.0,
                })
                .collect())
        }
    }
}

pub async fn load_project_jam_badges(pool: &DbPool) -> Result<HashMap<Uuid, String>, RepoError> {
    let mut map = HashMap::new();
    match pool {
        DbPool::Sqlite(p) => {
            #[derive(sqlx::FromRow)]
            struct Row {
                project_id: String,
                jam_title: String,
                is_winner: i64,
            }
            let rows: Vec<Row> = sqlx::query_as(
                "SELECT s.project_id, j.title AS jam_title, s.is_winner
                 FROM jam_submissions s
                 JOIN comic_jams j ON j.id = s.jam_id
                 ORDER BY s.is_winner DESC, s.created_at DESC",
            )
            .fetch_all(p)
            .await?;
            for r in rows {
                if let Ok(pid) = Uuid::parse_str(&r.project_id) {
                    let badge = if r.is_winner != 0 {
                        format!("Победитель · {}", r.jam_title)
                    } else {
                        r.jam_title
                    };
                    map.entry(pid).or_insert(badge);
                }
            }
        }
        DbPool::Postgres(p) => {
            #[derive(sqlx::FromRow)]
            struct Row {
                project_id: Uuid,
                jam_title: String,
                is_winner: bool,
            }
            let rows: Vec<Row> = sqlx::query_as(
                "SELECT s.project_id, j.title AS jam_title, s.is_winner
                 FROM jam_submissions s
                 JOIN comic_jams j ON j.id = s.jam_id
                 ORDER BY s.is_winner DESC, s.created_at DESC",
            )
            .fetch_all(p)
            .await?;
            for r in rows {
                let badge = if r.is_winner {
                    format!("Победитель · {}", r.jam_title)
                } else {
                    r.jam_title
                };
                map.entry(r.project_id).or_insert(badge);
            }
        }
    }
    Ok(map)
}

fn truncate_clean_excerpt(raw: &str, max_chars: usize) -> String {
    let trimmed = raw.trim();
    if trimmed.chars().count() <= max_chars {
        return trimmed.to_string();
    }
    let slice: String = trimmed.chars().take(max_chars).collect();
    if let Some(pos) = slice.rfind(|c: char| c.is_whitespace()) {
        if pos > slice.len() / 2 {
            return format!("{}…", slice[..pos].trim_end());
        }
    }
    format!("{}…", slice.trim_end())
}

fn extract_project_frames(
    proj: &ProjectRecord,
    chapters: &[&RawPublishedChapter],
    jam_badge: Option<&String>,
) -> Vec<FeedFrameDto> {
    let first_chapter_slug = chapters
        .first()
        .map(|c| c.slug.clone())
        .unwrap_or_else(|| "ch-1".to_string());

    let mut pinned = Vec::new();
    let mut automatic = Vec::new();
    let mut seen_urls = HashSet::new();

    for ch in chapters {
        let chapter_bgm_url: Option<String> = ch.graph.nodes.iter().find_map(|n| {
            n.layers.iter().find_map(|l| match &l.content {
                LayerContent::Audio { url, .. } if !url.trim().is_empty() => {
                    Some(url.trim().to_string())
                }
                _ => None,
            })
        });

        for node in &ch.graph.nodes {
            // Collect all non-empty dialogue lines on this node so multi-tile Manhwa strips
            // receive distinct captions per tile instead of repeating the same quote!
            let mut node_dialogues: Vec<(Option<String>, String)> = Vec::new();
            let mut node_audio_url: Option<String> = None;
            for l in &node.layers {
                match &l.content {
                    LayerContent::Dialogue {
                        speaker: sp, text, ..
                    } => {
                        let trimmed = text.trim();
                        if !trimmed.is_empty()
                            && trimmed != "Начните писать текст главы..."
                            && trimmed != "Start writing chapter text..."
                        {
                            node_dialogues.push((sp.clone(), trimmed.to_string()));
                        }
                    }
                    LayerContent::Audio { url, .. }
                        if node_audio_url.is_none() && !url.trim().is_empty() =>
                    {
                        node_audio_url = Some(url.trim().to_string());
                    }
                    _ => {}
                }
            }
            let effective_audio = node_audio_url.or_else(|| chapter_bgm_url.clone());

            let node_sprite_url: Option<String> = node
                .sprites
                .iter()
                .find(|s| !s.image_url.trim().is_empty())
                .map(|s| s.image_url.clone());

            let choice_preview = ch.graph.edges.iter().find_map(|e| {
                if e.from == node.id {
                    if let EdgeTrigger::Choice { label, .. } = &e.trigger {
                        return Some(label.clone());
                    }
                }
                None
            });

            let explicit_teaser = node
                .teaser_caption
                .clone()
                .filter(|s| !s.trim().is_empty());

            // For Visual Novels, NEVER emit empty scenes that lack dialogue, sprite, and teaser!
            if proj.primary_format == RenderMode::VisualNovel
                && node_dialogues.is_empty()
                && node_sprite_url.is_none()
                && explicit_teaser.is_none()
            {
                continue;
            }

            let mut emitted_tiled = false;
            for l in &node.layers {
                if let LayerContent::TiledImage { tiles, .. } = &l.content {
                    if tiles.is_empty() {
                        continue;
                    }
                    let candidate_indices: Vec<usize> = if tiles.len() >= 3 {
                        vec![1, 2, 0]
                    } else if tiles.len() == 2 {
                        vec![1, 0]
                    } else {
                        vec![0]
                    };

                    for (slice_rank, &t_idx) in candidate_indices.iter().enumerate() {
                        let Some(tile) = tiles.get(t_idx) else {
                            continue;
                        };
                        let Some(url) = best_tile_url(tile, 800) else {
                            continue;
                        };
                        if !seen_urls.insert(url.clone()) {
                            continue;
                        }

                        let (speaker, hook_text) = if slice_rank == 0 {
                            if let Some(ref tc) = explicit_teaser {
                                (
                                    node_dialogues.first().and_then(|(sp, _)| sp.clone()),
                                    Some(truncate_clean_excerpt(tc, 520)),
                                )
                            } else if let Some((sp, txt)) = node_dialogues.first() {
                                (sp.clone(), Some(truncate_clean_excerpt(txt, 520)))
                            } else {
                                (None, None)
                            }
                        } else {
                            let dlg_idx = if explicit_teaser.is_some() {
                                slice_rank - 1
                            } else {
                                slice_rank
                            };
                            if let Some((sp, txt)) = node_dialogues.get(dlg_idx) {
                                (sp.clone(), Some(truncate_clean_excerpt(txt, 520)))
                            } else {
                                (None, None)
                            }
                        };

                        emitted_tiled = true;
                        let frame = FeedFrameDto {
                            id: format!("{}-{}-{}-t{}", proj.slug, ch.slug, node.id, t_idx),
                            project_id: proj.id,
                            project_slug: proj.slug.clone(),
                            project_title: proj.title.clone(),
                            author_id: proj.author_id,
                            author_username: proj.author_username.clone(),
                            author_name: proj.author_name.clone(),
                            primary_format: proj.primary_format,
                            age_rating: proj.age_rating.clone(),
                            content_warnings: proj.content_warnings.clone(),
                            tags: proj.tags.clone(),
                            first_chapter_slug: first_chapter_slug.clone(),
                            chapter_slug: ch.slug.clone(),
                            chapter_title: ch.title.clone(),
                            node_id: node.id.clone(),
                            node_title: node.title.clone(),
                            image_url: url,
                            cover_url: proj.cover_url.clone(),
                            sprite_url: node_sprite_url.clone(),
                            audio_url: effective_audio.clone(),
                            thumbhash: Some(tile.thumbhash.clone()),
                            width: tile.width,
                            height: tile.height,
                            hook_text: hook_text.clone(),
                            speaker: speaker.clone(),
                            choice_preview: choice_preview.clone(),
                            is_pinned_teaser: node.is_teaser && slice_rank == 0,
                            likes_count: proj.likes_count,
                            views_count: proj.views_count,
                            jam_badge: jam_badge.cloned(),
                        };

                        if node.is_teaser && slice_rank == 0 {
                            pinned.push(frame);
                        } else {
                            automatic.push(frame);
                        }
                    }
                }
            }

            // Visual Novel scene with dialogue/sprite but no background image -> emit rich VN card using cover fallback
            if proj.primary_format == RenderMode::VisualNovel
                && !emitted_tiled
                && (!node_dialogues.is_empty() || node_sprite_url.is_some())
            {
                let (speaker, hook_text) = if let Some(ref tc) = explicit_teaser {
                    (
                        node_dialogues.first().and_then(|(sp, _)| sp.clone()),
                        Some(truncate_clean_excerpt(tc, 460)),
                    )
                } else if let Some((sp, txt)) = node_dialogues.first() {
                    (sp.clone(), Some(truncate_clean_excerpt(txt, 460)))
                } else {
                    (None, None)
                };

                let frame = FeedFrameDto {
                    id: format!("{}-{}-{}-vn", proj.slug, ch.slug, node.id),
                    project_id: proj.id,
                    project_slug: proj.slug.clone(),
                    project_title: proj.title.clone(),
                    author_id: proj.author_id,
                    author_username: proj.author_username.clone(),
                    author_name: proj.author_name.clone(),
                    primary_format: proj.primary_format,
                    age_rating: proj.age_rating.clone(),
                    content_warnings: proj.content_warnings.clone(),
                    tags: proj.tags.clone(),
                    first_chapter_slug: first_chapter_slug.clone(),
                    chapter_slug: ch.slug.clone(),
                    chapter_title: ch.title.clone(),
                    node_id: node.id.clone(),
                    node_title: node.title.clone(),
                    image_url: String::new(),
                    cover_url: proj.cover_url.clone(),
                    sprite_url: node_sprite_url.clone(),
                    audio_url: effective_audio.clone(),
                    thumbhash: proj.cover_thumbhash.clone(),
                    width: 900,
                    height: 1200,
                    hook_text,
                    speaker,
                    choice_preview: choice_preview.clone(),
                    is_pinned_teaser: node.is_teaser,
                    likes_count: proj.likes_count,
                    views_count: proj.views_count,
                    jam_badge: jam_badge.cloned(),
                };
                if node.is_teaser {
                    pinned.push(frame);
                } else {
                    automatic.push(frame);
                }
            }
        }
    }

    // For Light Novels without illustrations on a chapter, still emit a crisp prose excerpt card
    // (using teaser_caption or the first dialogue / chat / prose paragraphs cleanly truncated <= 520 chars).
    if proj.primary_format == RenderMode::LightNovel && pinned.is_empty() && automatic.is_empty() {
        for ch in chapters {
            let chapter_bgm_url: Option<String> = ch.graph.nodes.iter().find_map(|n| {
                n.layers.iter().find_map(|l| match &l.content {
                    LayerContent::Audio { url, .. } if !url.trim().is_empty() => {
                        Some(url.trim().to_string())
                    }
                    _ => None,
                })
            });
            if let Some(node) = ch.graph.nodes.first() {
                let mut excerpt: Option<String> = node
                    .teaser_caption
                    .clone()
                    .filter(|s| !s.trim().is_empty())
                    .map(|s| truncate_clean_excerpt(&s, 520));

                if excerpt.is_none() {
                    let mut collected_paras: Vec<String> = Vec::new();
                    for l in &node.layers {
                        match &l.content {
                            LayerContent::PortraitQuote { speaker, text, .. }
                                if !text.trim().is_empty() =>
                            {
                                let s = if speaker.trim().is_empty() {
                                    text.trim().to_string()
                                } else {
                                    format!("{}: «{}»", speaker.trim(), text.trim())
                                };
                                collected_paras.push(s);
                            }
                            LayerContent::ChatThread { messages, .. } => {
                                let lines: Vec<String> = messages
                                    .iter()
                                    .filter(|m| !m.text.trim().is_empty())
                                    .take(4)
                                    .map(|m| {
                                        if m.side == "system" {
                                            format!("[СИСТЕМА] {}", m.text.trim())
                                        } else {
                                            format!("{}: {}", m.sender.trim(), m.text.trim())
                                        }
                                    })
                                    .collect();
                                if !lines.is_empty() {
                                    collected_paras.push(lines.join("\n"));
                                }
                            }
                            LayerContent::Dialogue { text, .. } if !text.trim().is_empty() => {
                                let cleaned = text.trim();
                                if cleaned != "Начните писать текст главы..."
                                    && cleaned != "Start writing chapter text..."
                                {
                                    collected_paras.push(cleaned.to_string());
                                }
                            }
                            _ => {}
                        }
                        if collected_paras.join("\n\n").chars().count() >= 520 {
                            break;
                        }
                    }
                    if !collected_paras.is_empty() {
                        excerpt = Some(truncate_clean_excerpt(&collected_paras.join("\n\n"), 520));
                    }
                }

                if let Some(hook) = excerpt {
                    automatic.push(FeedFrameDto {
                        id: format!("{}-{}-{}-prose", proj.slug, ch.slug, node.id),
                        project_id: proj.id,
                        project_slug: proj.slug.clone(),
                        project_title: proj.title.clone(),
                        author_id: proj.author_id,
                        author_username: proj.author_username.clone(),
                        author_name: proj.author_name.clone(),
                        primary_format: proj.primary_format,
                        age_rating: proj.age_rating.clone(),
                        content_warnings: proj.content_warnings.clone(),
                        tags: proj.tags.clone(),
                        first_chapter_slug: first_chapter_slug.clone(),
                        chapter_slug: ch.slug.clone(),
                        chapter_title: ch.title.clone(),
                        node_id: node.id.clone(),
                        node_title: node.title.clone(),
                        image_url: proj.cover_url.clone().unwrap_or_default(),
                        cover_url: proj.cover_url.clone(),
                        sprite_url: None,
                        audio_url: chapter_bgm_url,
                        thumbhash: proj.cover_thumbhash.clone(),
                        width: 600,
                        height: 800,
                        hook_text: Some(hook),
                        speaker: None,
                        choice_preview: None,
                        is_pinned_teaser: node.is_teaser,
                        likes_count: proj.likes_count,
                        views_count: proj.views_count,
                        jam_badge: jam_badge.cloned(),
                    });
                    break;
                }
            }
        }
    }

    // Put non-cover interior frames before the cover image in automatic list so catalog hover immediately reveals NEW art!
    if let Some(ref cover) = proj.cover_url {
        automatic.sort_by_key(|f| if &f.image_url == cover { 1 } else { 0 });
    }

    pinned.extend(automatic);
    pinned
}

pub async fn enrich_projects_with_previews_and_jams(
    pool: &DbPool,
    projects: &mut [ProjectRecord],
) -> Result<(), RepoError> {
    if projects.is_empty() {
        return Ok(());
    }
    let chapters = load_published_chapters(pool).await?;
    let jam_badges = load_project_jam_badges(pool).await?;

    let mut chapters_by_proj: HashMap<Uuid, Vec<&RawPublishedChapter>> = HashMap::new();
    for ch in &chapters {
        chapters_by_proj.entry(ch.project_id).or_default().push(ch);
    }

    for proj in projects.iter_mut() {
        proj.jam_badge = jam_badges.get(&proj.id).cloned();
        if let Some(ch_list) = chapters_by_proj.get(&proj.id) {
            let frames = extract_project_frames(proj, ch_list, proj.jam_badge.as_ref());
            // Keep up to 3 distinct interior preview frames (preferring frames different from coverUrl)
            let mut previews: Vec<PreviewFrameDto> = frames
                .iter()
                .filter(|f| proj.cover_url.as_deref() != Some(f.image_url.as_str()))
                .take(3)
                .map(|f| PreviewFrameDto {
                    image_url: f.image_url.clone(),
                    thumbhash: f.thumbhash.clone(),
                    caption: f.hook_text.clone(),
                })
                .collect();

            if previews.is_empty() {
                previews = frames
                    .iter()
                    .take(2)
                    .map(|f| PreviewFrameDto {
                        image_url: f.image_url.clone(),
                        thumbhash: f.thumbhash.clone(),
                        caption: f.hook_text.clone(),
                    })
                    .collect();
            }
            proj.preview_frames = previews;
        }
    }

    Ok(())
}

pub async fn list_feed_frames(
    pool: &DbPool,
    all_projects: &[ProjectRecord],
    format_filter: Option<RenderMode>,
    hide_adult: bool,
) -> Result<Vec<FeedFrameDto>, RepoError> {
    let chapters = load_published_chapters(pool).await?;
    let jam_badges = load_project_jam_badges(pool).await?;

    let mut chapters_by_proj: HashMap<Uuid, Vec<&RawPublishedChapter>> = HashMap::new();
    for ch in &chapters {
        chapters_by_proj.entry(ch.project_id).or_default().push(ch);
    }

    let mut per_project_queues: Vec<Vec<FeedFrameDto>> = Vec::new();
    for proj in all_projects {
        if !proj.is_published {
            continue;
        }
        if hide_adult && proj.age_rating == "18+" {
            continue;
        }
        if let Some(fmt) = format_filter {
            if proj.primary_format != fmt {
                continue;
            }
        }
        if let Some(ch_list) = chapters_by_proj.get(&proj.id) {
            let mut frames =
                extract_project_frames(proj, ch_list, jam_badges.get(&proj.id));
            frames.truncate(4);
            if !frames.is_empty() {
                per_project_queues.push(frames);
            }
        }
    }

    // Round-robin interleave across titles so the discovery feed always mixes diverse creators & formats!
    let mut interleaved = Vec::new();
    let max_len = per_project_queues
        .iter()
        .map(|q| q.len())
        .max()
        .unwrap_or(0);
    for round in 0..max_len {
        for q in &per_project_queues {
            if let Some(frame) = q.get(round) {
                interleaved.push(frame.clone());
            }
        }
    }

    Ok(interleaved)
}

// ============================================================================
// Comic Jams & Oneshots (itch.io Model)
// ============================================================================

pub async fn create_comic_jam(pool: &DbPool, input: CreateJamInput) -> Result<Uuid, RepoError> {
    let id = Uuid::new_v4();
    let now = Utc::now();
    let formats_json = serde_json::to_string(&input.allowed_formats)?;

    match pool {
        DbPool::Sqlite(p) => {
            sqlx::query(
                "INSERT INTO comic_jams (
                    id, slug, title, theme, tagline, description, rules_summary, status,
                    page_limit_min, page_limit_max, allowed_formats_json, prize_pool,
                    starts_at, ends_at, host_username, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(id.to_string())
            .bind(&input.slug)
            .bind(&input.title)
            .bind(&input.theme)
            .bind(&input.tagline)
            .bind(&input.description)
            .bind(&input.rules_summary)
            .bind(&input.status)
            .bind(input.page_limit_min as i64)
            .bind(input.page_limit_max as i64)
            .bind(&formats_json)
            .bind(&input.prize_pool)
            .bind(input.starts_at.to_rfc3339())
            .bind(input.ends_at.to_rfc3339())
            .bind(&input.host_username)
            .bind(now.to_rfc3339())
            .execute(p)
            .await?;
        }
        DbPool::Postgres(p) => {
            let formats_val: serde_json::Value = serde_json::to_value(&input.allowed_formats)?;
            sqlx::query(
                "INSERT INTO comic_jams (
                    id, slug, title, theme, tagline, description, rules_summary, status,
                    page_limit_min, page_limit_max, allowed_formats_json, prize_pool,
                    starts_at, ends_at, host_username, created_at
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)",
            )
            .bind(id)
            .bind(&input.slug)
            .bind(&input.title)
            .bind(&input.theme)
            .bind(&input.tagline)
            .bind(&input.description)
            .bind(&input.rules_summary)
            .bind(&input.status)
            .bind(input.page_limit_min)
            .bind(input.page_limit_max)
            .bind(sqlx::types::Json(formats_val))
            .bind(&input.prize_pool)
            .bind(input.starts_at)
            .bind(input.ends_at)
            .bind(&input.host_username)
            .bind(now)
            .execute(p)
            .await?;
        }
    }

    Ok(id)
}

pub async fn submit_project_to_jam(
    pool: &DbPool,
    jam_slug: &str,
    project_id: Uuid,
    user_id: Uuid,
    pitch_note: &str,
    initial_votes: i64,
    is_winner: bool,
) -> Result<Uuid, RepoError> {
    let sub_id = Uuid::new_v4();
    let now = Utc::now();

    match pool {
        DbPool::Sqlite(p) => {
            let jam_id_opt: Option<(String,)> =
                sqlx::query_as("SELECT id FROM comic_jams WHERE slug = ?")
                    .bind(jam_slug)
                    .fetch_optional(p)
                    .await?;
            let Some((jam_id,)) = jam_id_opt else {
                return Err(RepoError::Conflict(format!("Джем '{jam_slug}' не найден")));
            };

            let res = sqlx::query(
                "INSERT INTO jam_submissions (id, jam_id, project_id, user_id, pitch_note, votes_count, is_winner, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(sub_id.to_string())
            .bind(&jam_id)
            .bind(project_id.to_string())
            .bind(user_id.to_string())
            .bind(pitch_note)
            .bind(initial_votes)
            .bind(if is_winner { 1_i64 } else { 0_i64 })
            .bind(now.to_rfc3339())
            .execute(p)
            .await;

            if res.is_err() {
                return Err(RepoError::Conflict(
                    "Это произведение уже подано на выбранный джем.".to_string(),
                ));
            }
        }
        DbPool::Postgres(p) => {
            let jam_id_opt: Option<(Uuid,)> =
                sqlx::query_as("SELECT id FROM comic_jams WHERE slug = $1")
                    .bind(jam_slug)
                    .fetch_optional(p)
                    .await?;
            let Some((jam_id,)) = jam_id_opt else {
                return Err(RepoError::Conflict(format!("Джем '{jam_slug}' не найден")));
            };

            let res = sqlx::query(
                "INSERT INTO jam_submissions (id, jam_id, project_id, user_id, pitch_note, votes_count, is_winner, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
            )
            .bind(sub_id)
            .bind(jam_id)
            .bind(project_id)
            .bind(user_id)
            .bind(pitch_note)
            .bind(initial_votes as i32)
            .bind(is_winner)
            .bind(now)
            .execute(p)
            .await;

            if res.is_err() {
                return Err(RepoError::Conflict(
                    "Это произведение уже подано на выбранный джем.".to_string(),
                ));
            }
        }
    }

    Ok(sub_id)
}

pub async fn toggle_jam_submission_vote(
    pool: &DbPool,
    submission_id: Uuid,
    user_id: Uuid,
) -> Result<(bool, i64), RepoError> {
    let now = Utc::now();
    match pool {
        DbPool::Sqlite(p) => {
            let existing: Option<(i64,)> = sqlx::query_as(
                "SELECT 1 FROM jam_submission_votes WHERE submission_id = ? AND user_id = ?",
            )
            .bind(submission_id.to_string())
            .bind(user_id.to_string())
            .fetch_optional(p)
            .await?;

            let voted = if existing.is_some() {
                sqlx::query(
                    "DELETE FROM jam_submission_votes WHERE submission_id = ? AND user_id = ?",
                )
                .bind(submission_id.to_string())
                .bind(user_id.to_string())
                .execute(p)
                .await?;
                sqlx::query(
                    "UPDATE jam_submissions SET votes_count = MAX(0, votes_count - 1) WHERE id = ?",
                )
                .bind(submission_id.to_string())
                .execute(p)
                .await?;
                false
            } else {
                sqlx::query(
                    "INSERT INTO jam_submission_votes (submission_id, user_id, created_at) VALUES (?, ?, ?)",
                )
                .bind(submission_id.to_string())
                .bind(user_id.to_string())
                .bind(now.to_rfc3339())
                .execute(p)
                .await?;
                sqlx::query(
                    "UPDATE jam_submissions SET votes_count = votes_count + 1 WHERE id = ?",
                )
                .bind(submission_id.to_string())
                .execute(p)
                .await?;
                true
            };

            let (count,): (i64,) =
                sqlx::query_as("SELECT votes_count FROM jam_submissions WHERE id = ?")
                    .bind(submission_id.to_string())
                    .fetch_one(p)
                    .await?;
            Ok((voted, count))
        }
        DbPool::Postgres(p) => {
            let existing: Option<(i32,)> = sqlx::query_as(
                "SELECT 1 FROM jam_submission_votes WHERE submission_id = $1 AND user_id = $2",
            )
            .bind(submission_id)
            .bind(user_id)
            .fetch_optional(p)
            .await?;

            let voted = if existing.is_some() {
                sqlx::query(
                    "DELETE FROM jam_submission_votes WHERE submission_id = $1 AND user_id = $2",
                )
                .bind(submission_id)
                .bind(user_id)
                .execute(p)
                .await?;
                sqlx::query(
                    "UPDATE jam_submissions SET votes_count = GREATEST(0, votes_count - 1) WHERE id = $1",
                )
                .bind(submission_id)
                .execute(p)
                .await?;
                false
            } else {
                sqlx::query(
                    "INSERT INTO jam_submission_votes (submission_id, user_id, created_at) VALUES ($1, $2, $3)",
                )
                .bind(submission_id)
                .bind(user_id)
                .bind(now)
                .execute(p)
                .await?;
                sqlx::query(
                    "UPDATE jam_submissions SET votes_count = votes_count + 1 WHERE id = $1",
                )
                .bind(submission_id)
                .execute(p)
                .await?;
                true
            };

            let (count,): (i32,) =
                sqlx::query_as("SELECT votes_count FROM jam_submissions WHERE id = $1")
                    .bind(submission_id)
                    .fetch_one(p)
                    .await?;
            Ok((voted, count as i64))
        }
    }
}

pub async fn list_comic_jams(
    pool: &DbPool,
    viewer_id: Option<Uuid>,
) -> Result<Vec<ComicJamDto>, RepoError> {
    let mut voted_set: HashSet<Uuid> = HashSet::new();
    if let Some(uid) = viewer_id {
        match pool {
            DbPool::Sqlite(p) => {
                let rows: Vec<(String,)> = sqlx::query_as(
                    "SELECT submission_id FROM jam_submission_votes WHERE user_id = ?",
                )
                .bind(uid.to_string())
                .fetch_all(p)
                .await?;
                for (sid,) in rows {
                    if let Ok(u) = Uuid::parse_str(&sid) {
                        voted_set.insert(u);
                    }
                }
            }
            DbPool::Postgres(p) => {
                let rows: Vec<(Uuid,)> = sqlx::query_as(
                    "SELECT submission_id FROM jam_submission_votes WHERE user_id = $1",
                )
                .bind(uid)
                .fetch_all(p)
                .await?;
                for (sid,) in rows {
                    voted_set.insert(sid);
                }
            }
        }
    }

    match pool {
        DbPool::Sqlite(p) => {
            #[derive(sqlx::FromRow)]
            struct JamRow {
                id: String,
                slug: String,
                title: String,
                theme: String,
                tagline: String,
                description: String,
                rules_summary: String,
                status: String,
                page_limit_min: i64,
                page_limit_max: i64,
                allowed_formats_json: String,
                prize_pool: String,
                starts_at: String,
                ends_at: String,
                host_username: String,
                created_at: String,
            }
            #[derive(sqlx::FromRow)]
            struct SubRow {
                id: String,
                jam_id: String,
                project_id: String,
                project_slug: String,
                project_title: String,
                author_username: String,
                author_name: String,
                primary_format: String,
                age_rating: String,
                estimated_minutes: i64,
                cover_url: Option<String>,
                cover_thumbhash: Option<String>,
                pitch_note: String,
                votes_count: i64,
                is_winner: i64,
                created_at: String,
            }

            let jam_rows: Vec<JamRow> = sqlx::query_as(
                "SELECT id, slug, title, theme, tagline, description, rules_summary, status,
                        page_limit_min, page_limit_max, allowed_formats_json, prize_pool,
                        starts_at, ends_at, host_username, created_at
                 FROM comic_jams
                 ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'voting' THEN 1 WHEN 'upcoming' THEN 2 ELSE 3 END, ends_at DESC",
            )
            .fetch_all(p)
            .await?;

            let sub_rows: Vec<SubRow> = sqlx::query_as(
                "SELECT s.id, s.jam_id, s.project_id, p.slug AS project_slug, p.title AS project_title,
                        p.author_username, p.author_name, p.primary_format, p.age_rating, p.estimated_minutes,
                        p.cover_url, p.cover_thumbhash, s.pitch_note, s.votes_count, s.is_winner, s.created_at
                 FROM jam_submissions s
                 JOIN projects p ON p.id = s.project_id
                 WHERE p.is_published = 1
                 ORDER BY s.is_winner DESC, s.votes_count DESC, s.created_at ASC",
            )
            .fetch_all(p)
            .await?;

            let mut subs_by_jam: HashMap<Uuid, Vec<JamSubmissionDto>> = HashMap::new();
            for sr in sub_rows {
                let sid = Uuid::parse_str(&sr.id)?;
                let jid = Uuid::parse_str(&sr.jam_id)?;
                let pid = Uuid::parse_str(&sr.project_id)?;
                let fmt: RenderMode =
                    serde_json::from_str(&format!("\"{}\"", sr.primary_format))
                        .unwrap_or(RenderMode::MangaPagedRtl);
                subs_by_jam.entry(jid).or_default().push(JamSubmissionDto {
                    id: sid,
                    jam_id: jid,
                    project_id: pid,
                    project_slug: sr.project_slug,
                    project_title: sr.project_title,
                    author_username: sr.author_username,
                    author_name: sr.author_name,
                    primary_format: fmt,
                    age_rating: sr.age_rating,
                    estimated_minutes: sr.estimated_minutes as i32,
                    cover_url: sr.cover_url,
                    cover_thumbhash: sr.cover_thumbhash,
                    pitch_note: sr.pitch_note,
                    votes_count: sr.votes_count,
                    is_winner: sr.is_winner != 0,
                    viewer_voted: voted_set.contains(&sid),
                    created_at: DateTime::parse_from_rfc3339(&sr.created_at)?.with_timezone(&Utc),
                });
            }

            let mut out = Vec::with_capacity(jam_rows.len());
            for jr in jam_rows {
                let jid = Uuid::parse_str(&jr.id)?;
                let subs = subs_by_jam.remove(&jid).unwrap_or_default();
                let allowed_formats: Vec<RenderMode> =
                    serde_json::from_str(&jr.allowed_formats_json).unwrap_or_default();
                out.push(ComicJamDto {
                    id: jid,
                    slug: jr.slug,
                    title: jr.title,
                    theme: jr.theme,
                    tagline: jr.tagline,
                    description: jr.description,
                    rules_summary: jr.rules_summary,
                    status: jr.status,
                    page_limit_min: jr.page_limit_min as i32,
                    page_limit_max: jr.page_limit_max as i32,
                    allowed_formats,
                    prize_pool: jr.prize_pool,
                    starts_at: DateTime::parse_from_rfc3339(&jr.starts_at)?.with_timezone(&Utc),
                    ends_at: DateTime::parse_from_rfc3339(&jr.ends_at)?.with_timezone(&Utc),
                    host_username: jr.host_username,
                    submissions_count: subs.len(),
                    submissions: subs,
                    created_at: DateTime::parse_from_rfc3339(&jr.created_at)?.with_timezone(&Utc),
                });
            }
            Ok(out)
        }
        DbPool::Postgres(p) => {
            #[derive(sqlx::FromRow)]
            struct JamRow {
                id: Uuid,
                slug: String,
                title: String,
                theme: String,
                tagline: String,
                description: String,
                rules_summary: String,
                status: String,
                page_limit_min: i32,
                page_limit_max: i32,
                allowed_formats_json: sqlx::types::Json<Vec<RenderMode>>,
                prize_pool: String,
                starts_at: DateTime<Utc>,
                ends_at: DateTime<Utc>,
                host_username: String,
                created_at: DateTime<Utc>,
            }
            #[derive(sqlx::FromRow)]
            struct SubRow {
                id: Uuid,
                jam_id: Uuid,
                project_id: Uuid,
                project_slug: String,
                project_title: String,
                author_username: String,
                author_name: String,
                primary_format: String,
                age_rating: String,
                estimated_minutes: i32,
                cover_url: Option<String>,
                cover_thumbhash: Option<String>,
                pitch_note: String,
                votes_count: i32,
                is_winner: bool,
                created_at: DateTime<Utc>,
            }

            let jam_rows: Vec<JamRow> = sqlx::query_as(
                "SELECT id, slug, title, theme, tagline, description, rules_summary, status,
                        page_limit_min, page_limit_max, allowed_formats_json, prize_pool,
                        starts_at, ends_at, host_username, created_at
                 FROM comic_jams
                 ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'voting' THEN 1 WHEN 'upcoming' THEN 2 ELSE 3 END, ends_at DESC",
            )
            .fetch_all(p)
            .await?;

            let sub_rows: Vec<SubRow> = sqlx::query_as(
                "SELECT s.id, s.jam_id, s.project_id, p.slug AS project_slug, p.title AS project_title,
                        p.author_username, p.author_name, p.primary_format, p.age_rating, p.estimated_minutes,
                        p.cover_url, p.cover_thumbhash, s.pitch_note, s.votes_count, s.is_winner, s.created_at
                 FROM jam_submissions s
                 JOIN projects p ON p.id = s.project_id
                 WHERE p.is_published = TRUE
                 ORDER BY s.is_winner DESC, s.votes_count DESC, s.created_at ASC",
            )
            .fetch_all(p)
            .await?;

            let mut subs_by_jam: HashMap<Uuid, Vec<JamSubmissionDto>> = HashMap::new();
            for sr in sub_rows {
                let fmt: RenderMode =
                    serde_json::from_str(&format!("\"{}\"", sr.primary_format))
                        .unwrap_or(RenderMode::MangaPagedRtl);
                subs_by_jam.entry(sr.jam_id).or_default().push(JamSubmissionDto {
                    id: sr.id,
                    jam_id: sr.jam_id,
                    project_id: sr.project_id,
                    project_slug: sr.project_slug,
                    project_title: sr.project_title,
                    author_username: sr.author_username,
                    author_name: sr.author_name,
                    primary_format: fmt,
                    age_rating: sr.age_rating,
                    estimated_minutes: sr.estimated_minutes,
                    cover_url: sr.cover_url,
                    cover_thumbhash: sr.cover_thumbhash,
                    pitch_note: sr.pitch_note,
                    votes_count: sr.votes_count as i64,
                    is_winner: sr.is_winner,
                    viewer_voted: voted_set.contains(&sr.id),
                    created_at: sr.created_at,
                });
            }

            let mut out = Vec::with_capacity(jam_rows.len());
            for jr in jam_rows {
                let subs = subs_by_jam.remove(&jr.id).unwrap_or_default();
                out.push(ComicJamDto {
                    id: jr.id,
                    slug: jr.slug,
                    title: jr.title,
                    theme: jr.theme,
                    tagline: jr.tagline,
                    description: jr.description,
                    rules_summary: jr.rules_summary,
                    status: jr.status,
                    page_limit_min: jr.page_limit_min,
                    page_limit_max: jr.page_limit_max,
                    allowed_formats: jr.allowed_formats_json.0,
                    prize_pool: jr.prize_pool,
                    starts_at: jr.starts_at,
                    ends_at: jr.ends_at,
                    host_username: jr.host_username,
                    submissions_count: subs.len(),
                    submissions: subs,
                    created_at: jr.created_at,
                });
            }
            Ok(out)
        }
    }
}

// ============================================================================
// Collaborations Board (Visual Grid of Writers, Artists & Colorists/Typers)
// ============================================================================

pub async fn create_collab_post(pool: &DbPool, input: CreateCollabInput) -> Result<Uuid, RepoError> {
    let id = Uuid::new_v4();
    let now = Utc::now();

    match pool {
        DbPool::Sqlite(p) => {
            sqlx::query(
                "INSERT INTO collab_posts (
                    id, user_id, looking_for_role, author_specialty, headline, pitch_synopsis,
                    project_scale, compensation, genres_json, sample_images_json,
                    attached_slugs_json, telegram_url, discord_handle, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)",
            )
            .bind(id.to_string())
            .bind(input.user_id.to_string())
            .bind(&input.looking_for_role)
            .bind(&input.author_specialty)
            .bind(&input.headline)
            .bind(&input.pitch_synopsis)
            .bind(&input.project_scale)
            .bind(&input.compensation)
            .bind(serde_json::to_string(&input.genres)?)
            .bind(serde_json::to_string(&input.sample_images)?)
            .bind(serde_json::to_string(&input.attached_slugs)?)
            .bind(&input.telegram_url)
            .bind(&input.discord_handle)
            .bind(now.to_rfc3339())
            .execute(p)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "INSERT INTO collab_posts (
                    id, user_id, looking_for_role, author_specialty, headline, pitch_synopsis,
                    project_scale, compensation, genres_json, sample_images_json,
                    attached_slugs_json, telegram_url, discord_handle, status, created_at
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'open', $14)",
            )
            .bind(id)
            .bind(input.user_id)
            .bind(&input.looking_for_role)
            .bind(&input.author_specialty)
            .bind(&input.headline)
            .bind(&input.pitch_synopsis)
            .bind(&input.project_scale)
            .bind(&input.compensation)
            .bind(sqlx::types::Json(&input.genres))
            .bind(sqlx::types::Json(&input.sample_images))
            .bind(sqlx::types::Json(&input.attached_slugs))
            .bind(&input.telegram_url)
            .bind(&input.discord_handle)
            .bind(now)
            .execute(p)
            .await?;
        }
    }

    Ok(id)
}

pub async fn delete_collab_post(
    pool: &DbPool,
    post_id: Uuid,
    actor_id: Uuid,
    is_admin: bool,
) -> Result<bool, RepoError> {
    match pool {
        DbPool::Sqlite(p) => {
            let res = if is_admin {
                sqlx::query("DELETE FROM collab_posts WHERE id = ?")
                    .bind(post_id.to_string())
                    .execute(p)
                    .await?
            } else {
                sqlx::query("DELETE FROM collab_posts WHERE id = ? AND user_id = ?")
                    .bind(post_id.to_string())
                    .bind(actor_id.to_string())
                    .execute(p)
                    .await?
            };
            Ok(res.rows_affected() > 0)
        }
        DbPool::Postgres(p) => {
            let res = if is_admin {
                sqlx::query("DELETE FROM collab_posts WHERE id = $1")
                    .bind(post_id)
                    .execute(p)
                    .await?
            } else {
                sqlx::query("DELETE FROM collab_posts WHERE id = $1 AND user_id = $2")
                    .bind(post_id)
                    .bind(actor_id)
                    .execute(p)
                    .await?
            };
            Ok(res.rows_affected() > 0)
        }
    }
}

pub async fn list_collab_posts(
    pool: &DbPool,
    all_projects: &[ProjectRecord],
) -> Result<Vec<CollabPostDto>, RepoError> {
    let proj_by_slug: HashMap<&str, &ProjectRecord> = all_projects
        .iter()
        .filter(|p| p.is_published)
        .map(|p| (p.slug.as_str(), p))
        .collect();

    let resolve_attached = |slugs: &[String]| -> Vec<CollabAttachedProjectDto> {
        slugs
            .iter()
            .filter_map(|s| {
                proj_by_slug.get(s.as_str()).map(|p| CollabAttachedProjectDto {
                    slug: p.slug.clone(),
                    title: p.title.clone(),
                    primary_format: p.primary_format,
                    cover_url: p.cover_url.clone(),
                    cover_thumbhash: p.cover_thumbhash.clone(),
                })
            })
            .collect()
    };

    match pool {
        DbPool::Sqlite(p) => {
            #[derive(sqlx::FromRow)]
            struct Row {
                id: String,
                user_id: String,
                username: String,
                display_name: String,
                avatar_url: Option<String>,
                looking_for_role: String,
                author_specialty: String,
                headline: String,
                pitch_synopsis: String,
                project_scale: String,
                compensation: String,
                genres_json: String,
                sample_images_json: String,
                attached_slugs_json: String,
                telegram_url: String,
                discord_handle: String,
                status: String,
                created_at: String,
            }

            let rows: Vec<Row> = sqlx::query_as(
                "SELECT c.id, c.user_id, u.username, u.display_name, u.avatar_url,
                        c.looking_for_role, c.author_specialty, c.headline, c.pitch_synopsis,
                        c.project_scale, c.compensation, c.genres_json, c.sample_images_json,
                        c.attached_slugs_json, c.telegram_url, c.discord_handle, c.status, c.created_at
                 FROM collab_posts c
                 JOIN users u ON u.id = c.user_id
                 WHERE c.status = 'open'
                 ORDER BY c.created_at DESC",
            )
            .fetch_all(p)
            .await?;

            let mut out = Vec::with_capacity(rows.len());
            for r in rows {
                let slugs: Vec<String> =
                    serde_json::from_str(&r.attached_slugs_json).unwrap_or_default();
                out.push(CollabPostDto {
                    id: Uuid::parse_str(&r.id)?,
                    user_id: Uuid::parse_str(&r.user_id)?,
                    username: r.username,
                    display_name: r.display_name,
                    avatar_url: r.avatar_url,
                    looking_for_role: r.looking_for_role,
                    author_specialty: r.author_specialty,
                    headline: r.headline,
                    pitch_synopsis: r.pitch_synopsis,
                    project_scale: r.project_scale,
                    compensation: r.compensation,
                    genres: serde_json::from_str(&r.genres_json).unwrap_or_default(),
                    sample_images: serde_json::from_str(&r.sample_images_json).unwrap_or_default(),
                    attached_projects: resolve_attached(&slugs),
                    telegram_url: r.telegram_url,
                    discord_handle: r.discord_handle,
                    status: r.status,
                    created_at: DateTime::parse_from_rfc3339(&r.created_at)?.with_timezone(&Utc),
                });
            }
            Ok(out)
        }
        DbPool::Postgres(p) => {
            #[derive(sqlx::FromRow)]
            struct Row {
                id: Uuid,
                user_id: Uuid,
                username: String,
                display_name: String,
                avatar_url: Option<String>,
                looking_for_role: String,
                author_specialty: String,
                headline: String,
                pitch_synopsis: String,
                project_scale: String,
                compensation: String,
                genres_json: sqlx::types::Json<Vec<String>>,
                sample_images_json: sqlx::types::Json<Vec<String>>,
                attached_slugs_json: sqlx::types::Json<Vec<String>>,
                telegram_url: String,
                discord_handle: String,
                status: String,
                created_at: DateTime<Utc>,
            }

            let rows: Vec<Row> = sqlx::query_as(
                "SELECT c.id, c.user_id, u.username, u.display_name, u.avatar_url,
                        c.looking_for_role, c.author_specialty, c.headline, c.pitch_synopsis,
                        c.project_scale, c.compensation, c.genres_json, c.sample_images_json,
                        c.attached_slugs_json, c.telegram_url, c.discord_handle, c.status, c.created_at
                 FROM collab_posts c
                 JOIN users u ON u.id = c.user_id
                 WHERE c.status = 'open'
                 ORDER BY c.created_at DESC",
            )
            .fetch_all(p)
            .await?;

            Ok(rows
                .into_iter()
                .map(|r| {
                    let attached_projects = resolve_attached(&r.attached_slugs_json.0);
                     CollabPostDto {
                        id: r.id,
                        user_id: r.user_id,
                        username: r.username,
                        display_name: r.display_name,
                        avatar_url: r.avatar_url,
                        looking_for_role: r.looking_for_role,
                        author_specialty: r.author_specialty,
                        headline: r.headline,
                        pitch_synopsis: r.pitch_synopsis,
                        project_scale: r.project_scale,
                        compensation: r.compensation,
                        genres: r.genres_json.0,
                        sample_images: r.sample_images_json.0,
                        attached_projects,
                        telegram_url: r.telegram_url,
                        discord_handle: r.discord_handle,
                        status: r.status,
                        created_at: r.created_at,
                    }
                })
                .collect())
        }
    }
}

// ============================================================================
// Chapter Reactions & Telegram Bot Subscriptions (Retention)
// ============================================================================

pub const ALLOWED_REACTIONS: [&str; 5] = ["fire", "heart", "shock", "tears", "clap"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterReactionsDto {
    pub counts: std::collections::BTreeMap<String, i64>,
    pub viewer_reactions: Vec<String>,
}

pub async fn get_chapter_reactions(
    pool: &DbPool,
    project_id: Uuid,
    chapter_slug: &str,
    viewer_id: Option<Uuid>,
) -> Result<ChapterReactionsDto, RepoError> {
    let mut counts = std::collections::BTreeMap::new();
    for key in ALLOWED_REACTIONS {
        counts.insert(key.to_string(), 0);
    }
    let mut viewer_reactions = Vec::new();

    match pool {
        DbPool::Sqlite(p) => {
            let rows: Vec<(String, i64)> = sqlx::query_as(
                "SELECT reaction, COUNT(*) FROM chapter_reactions WHERE project_id = ? AND chapter_slug = ? GROUP BY reaction",
            )
            .bind(project_id.to_string())
            .bind(chapter_slug)
            .fetch_all(p)
            .await?;
            for (r, c) in rows {
                counts.insert(r, c);
            }
            if let Some(uid) = viewer_id {
                let mine: Vec<(String,)> = sqlx::query_as(
                    "SELECT reaction FROM chapter_reactions WHERE project_id = ? AND chapter_slug = ? AND user_id = ?",
                )
                .bind(project_id.to_string())
                .bind(chapter_slug)
                .bind(uid.to_string())
                .fetch_all(p)
                .await?;
                viewer_reactions = mine.into_iter().map(|m| m.0).collect();
            }
        }
        DbPool::Postgres(p) => {
            let rows: Vec<(String, i64)> = sqlx::query_as(
                "SELECT reaction, COUNT(*)::bigint FROM chapter_reactions WHERE project_id = $1 AND chapter_slug = $2 GROUP BY reaction",
            )
            .bind(project_id)
            .bind(chapter_slug)
            .fetch_all(p)
            .await?;
            for (r, c) in rows {
                counts.insert(r, c);
            }
            if let Some(uid) = viewer_id {
                let mine: Vec<(String,)> = sqlx::query_as(
                    "SELECT reaction FROM chapter_reactions WHERE project_id = $1 AND chapter_slug = $2 AND user_id = $3",
                )
                .bind(project_id)
                .bind(chapter_slug)
                .bind(uid)
                .fetch_all(p)
                .await?;
                viewer_reactions = mine.into_iter().map(|m| m.0).collect();
            }
        }
    }

    Ok(ChapterReactionsDto {
        counts,
        viewer_reactions,
    })
}

pub async fn toggle_chapter_reaction(
    pool: &DbPool,
    project_id: Uuid,
    chapter_slug: &str,
    user_id: Uuid,
    reaction: &str,
) -> Result<ChapterReactionsDto, RepoError> {
    let now = Utc::now();
    match pool {
        DbPool::Sqlite(p) => {
            let exists: Option<(i64,)> = sqlx::query_as(
                "SELECT 1 FROM chapter_reactions WHERE project_id = ? AND chapter_slug = ? AND user_id = ? AND reaction = ?",
            )
            .bind(project_id.to_string())
            .bind(chapter_slug)
            .bind(user_id.to_string())
            .bind(reaction)
            .fetch_optional(p)
            .await?;

            if exists.is_some() {
                sqlx::query(
                    "DELETE FROM chapter_reactions WHERE project_id = ? AND chapter_slug = ? AND user_id = ? AND reaction = ?",
                )
                .bind(project_id.to_string())
                .bind(chapter_slug)
                .bind(user_id.to_string())
                .bind(reaction)
                .execute(p)
                .await?;
            } else {
                sqlx::query(
                    "INSERT INTO chapter_reactions (project_id, chapter_slug, user_id, reaction, created_at) VALUES (?, ?, ?, ?, ?)",
                )
                .bind(project_id.to_string())
                .bind(chapter_slug)
                .bind(user_id.to_string())
                .bind(reaction)
                .bind(now.to_rfc3339())
                .execute(p)
                .await?;
            }
        }
        DbPool::Postgres(p) => {
            let exists: Option<(i32,)> = sqlx::query_as(
                "SELECT 1 FROM chapter_reactions WHERE project_id = $1 AND chapter_slug = $2 AND user_id = $3 AND reaction = $4",
            )
            .bind(project_id)
            .bind(chapter_slug)
            .bind(user_id)
            .bind(reaction)
            .fetch_optional(p)
            .await?;

            if exists.is_some() {
                sqlx::query(
                    "DELETE FROM chapter_reactions WHERE project_id = $1 AND chapter_slug = $2 AND user_id = $3 AND reaction = $4",
                )
                .bind(project_id)
                .bind(chapter_slug)
                .bind(user_id)
                .bind(reaction)
                .execute(p)
                .await?;
            } else {
                sqlx::query(
                    "INSERT INTO chapter_reactions (project_id, chapter_slug, user_id, reaction, created_at) VALUES ($1, $2, $3, $4, $5)",
                )
                .bind(project_id)
                .bind(chapter_slug)
                .bind(user_id)
                .bind(reaction)
                .bind(now)
                .execute(p)
                .await?;
            }
        }
    }

    get_chapter_reactions(pool, project_id, chapter_slug, Some(user_id)).await
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelegramSubDto {
    pub connected: bool,
    pub chat_id: String,
    pub bind_code: String,
    pub enabled: bool,
    pub bot_username: String,
    pub bot_configured: bool,
}

fn telegram_bot_env() -> (String, Option<String>) {
    let username = std::env::var("TELEGRAM_BOT_USERNAME")
        .ok()
        .map(|s| s.trim().trim_start_matches('@').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "koma_notify_bot".to_string());
    let token = std::env::var("TELEGRAM_BOT_TOKEN")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    (username, token)
}

pub async fn get_or_create_telegram_sub(
    pool: &DbPool,
    user_id: Uuid,
) -> Result<TelegramSubDto, RepoError> {
    let (bot_username, bot_token) = telegram_bot_env();
    let default_code = format!("KOMA-{}", &user_id.simple().to_string()[..8].to_uppercase());
    let now = Utc::now();

    match pool {
        DbPool::Sqlite(p) => {
            let row: Option<(String, String, i64)> = sqlx::query_as(
                "SELECT chat_id, bind_code, enabled FROM telegram_subscriptions WHERE user_id = ?",
            )
            .bind(user_id.to_string())
            .fetch_optional(p)
            .await?;

            if let Some((chat_id, bind_code, enabled)) = row {
                return Ok(TelegramSubDto {
                    connected: !chat_id.trim().is_empty(),
                    chat_id,
                    bind_code,
                    enabled: enabled != 0,
                    bot_username,
                    bot_configured: bot_token.is_some(),
                });
            }

            sqlx::query(
                "INSERT INTO telegram_subscriptions (user_id, chat_id, bind_code, enabled, updated_at) VALUES (?, '', ?, 1, ?)",
            )
            .bind(user_id.to_string())
            .bind(&default_code)
            .bind(now.to_rfc3339())
            .execute(p)
            .await?;
        }
        DbPool::Postgres(p) => {
            let row: Option<(String, String, bool)> = sqlx::query_as(
                "SELECT chat_id, bind_code, enabled FROM telegram_subscriptions WHERE user_id = $1",
            )
            .bind(user_id)
            .fetch_optional(p)
            .await?;

            if let Some((chat_id, bind_code, enabled)) = row {
                return Ok(TelegramSubDto {
                    connected: !chat_id.trim().is_empty(),
                    chat_id,
                    bind_code,
                    enabled,
                    bot_username,
                    bot_configured: bot_token.is_some(),
                });
            }

            sqlx::query(
                "INSERT INTO telegram_subscriptions (user_id, chat_id, bind_code, enabled, updated_at) VALUES ($1, '', $2, TRUE, $3)",
            )
            .bind(user_id)
            .bind(&default_code)
            .bind(now)
            .execute(p)
            .await?;
        }
    }

    Ok(TelegramSubDto {
        connected: false,
        chat_id: String::new(),
        bind_code: default_code,
        enabled: true,
        bot_username,
        bot_configured: bot_token.is_some(),
    })
}

pub async fn update_telegram_sub(
    pool: &DbPool,
    user_id: Uuid,
    chat_id: &str,
    enabled: bool,
) -> Result<TelegramSubDto, RepoError> {
    let _ = get_or_create_telegram_sub(pool, user_id).await?;
    let now = Utc::now();
    match pool {
        DbPool::Sqlite(p) => {
            sqlx::query(
                "UPDATE telegram_subscriptions SET chat_id = ?, enabled = ?, updated_at = ? WHERE user_id = ?",
            )
            .bind(chat_id)
            .bind(if enabled { 1_i64 } else { 0_i64 })
            .bind(now.to_rfc3339())
            .bind(user_id.to_string())
            .execute(p)
            .await?;
        }
        DbPool::Postgres(p) => {
            sqlx::query(
                "UPDATE telegram_subscriptions SET chat_id = $1, enabled = $2, updated_at = $3 WHERE user_id = $4",
            )
            .bind(chat_id)
            .bind(enabled)
            .bind(now)
            .bind(user_id)
            .execute(p)
            .await?;
        }
    }
    get_or_create_telegram_sub(pool, user_id).await
}

pub async fn dispatch_telegram_to_users(
    pool: &DbPool,
    user_ids: &[Uuid],
    message_text: &str,
    link_path: &str,
) {
    if user_ids.is_empty() {
        return;
    }
    let (_, bot_token_opt) = telegram_bot_env();
    let public_base = std::env::var("PUBLIC_BASE_URL")
        .unwrap_or_else(|_| "http://localhost:3000".to_string());
    let full_text = format!(
        "{}\n{}{}",
        message_text,
        public_base.trim_end_matches('/'),
        link_path
    );

    for &uid in user_ids {
        let chat_opt: Option<String> = match pool {
            DbPool::Sqlite(p) => sqlx::query_scalar(
                "SELECT chat_id FROM telegram_subscriptions WHERE user_id = ? AND enabled = 1 AND chat_id != ''",
            )
            .bind(uid.to_string())
            .fetch_optional(p)
            .await
            .ok()
            .flatten(),
            DbPool::Postgres(p) => sqlx::query_scalar(
                "SELECT chat_id FROM telegram_subscriptions WHERE user_id = $1 AND enabled = TRUE AND chat_id != ''",
            )
            .bind(uid)
            .fetch_optional(p)
            .await
            .ok()
            .flatten(),
        };

        let Some(chat_id) = chat_opt else {
            continue;
        };

        if let Some(ref token) = bot_token_opt {
            let api_url = format!("https://api.telegram.org/bot{token}/sendMessage");
            let payload = serde_json::json!({
                "chat_id": chat_id,
                "text": full_text,
            })
            .to_string();
            tokio::spawn(async move {
                let _ = tokio::process::Command::new("curl")
                    .args([
                        "-sS",
                        "-X",
                        "POST",
                        &api_url,
                        "-H",
                        "Content-Type: application/json",
                        "-d",
                        &payload,
                    ])
                    .output()
                    .await;
            });
        } else {
            tracing::info!(
                "[Telegram Notification Preview -> chat_id={}] {}",
                chat_id,
                full_text.replace('\n', " | ")
            );
        }
    }
}

// ============================================================================
// Home Digest (Latest Chapters + Community Reader Shelves) & Global Omnibox Search
// ============================================================================

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentChapterDto {
    pub project_slug: String,
    pub project_title: String,
    pub author_name: String,
    pub primary_format: RenderMode,
    pub age_rating: String,
    pub tags: Vec<String>,
    pub cover_url: Option<String>,
    pub cover_thumbhash: Option<String>,
    pub chapter_slug: String,
    pub chapter_title: String,
    pub chapter_number: i32,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommunityShelfCardDto {
    pub username: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub rank_title: String,
    pub titles_count: usize,
    pub top_note: Option<String>,
    pub covers: Vec<String>,
    pub sample_titles: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HomeDigestDto {
    pub recent_chapters: Vec<RecentChapterDto>,
    pub community_shelves: Vec<CommunityShelfCardDto>,
}

pub async fn build_home_digest(
    repo: &dyn crate::repo::ProjectRepository,
) -> Result<HomeDigestDto, RepoError> {
    let pool = repo.db_pool();
    let all_projects = repo.list_projects().await?;
    let published_by_id: HashMap<String, &ProjectRecord> = all_projects
        .iter()
        .filter(|p| p.is_published)
        .map(|p| (p.id.to_string(), p))
        .collect();

    // 1. Recent published chapters ordered by updated_at DESC
    let mut recent_chapters = Vec::new();
    match &pool {
        DbPool::Sqlite(s) => {
            #[derive(sqlx::FromRow)]
            struct Row {
                project_id: String,
                slug: String,
                title: String,
                chapter_number: i64,
                updated_at: String,
            }
            let rows: Vec<Row> = sqlx::query_as(
                "SELECT project_id, slug, title, chapter_number, updated_at
                 FROM chapters
                 WHERE is_published = 1 OR release_status = 'published'
                 ORDER BY updated_at DESC
                 LIMIT 9",
            )
            .fetch_all(s)
            .await?;

            for r in rows {
                if let Some(proj) = published_by_id.get(&r.project_id) {
                    let dt = DateTime::parse_from_rfc3339(&r.updated_at)
                        .map(|d| d.with_timezone(&Utc))
                        .unwrap_or_else(|_| proj.updated_at);
                    recent_chapters.push(RecentChapterDto {
                        project_slug: proj.slug.clone(),
                        project_title: proj.title.clone(),
                        author_name: proj.author_name.clone(),
                        primary_format: proj.primary_format,
                        age_rating: proj.age_rating.clone(),
                        tags: proj.tags.iter().take(2).cloned().collect(),
                        cover_url: proj.cover_url.clone(),
                        cover_thumbhash: proj.cover_thumbhash.clone(),
                        chapter_slug: r.slug,
                        chapter_title: r.title,
                        chapter_number: r.chapter_number as i32,
                        updated_at: dt,
                    });
                }
            }
        }
        DbPool::Postgres(p) => {
            #[derive(sqlx::FromRow)]
            struct Row {
                project_id: Uuid,
                slug: String,
                title: String,
                chapter_number: i32,
                updated_at: DateTime<Utc>,
            }
            let rows: Vec<Row> = sqlx::query_as(
                "SELECT project_id, slug, title, chapter_number, updated_at
                 FROM chapters
                 WHERE is_published = TRUE OR release_status = 'published'
                 ORDER BY updated_at DESC
                 LIMIT 9",
            )
            .fetch_all(p)
            .await?;

            for r in rows {
                if let Some(proj) = published_by_id.get(&r.project_id.to_string()) {
                    recent_chapters.push(RecentChapterDto {
                        project_slug: proj.slug.clone(),
                        project_title: proj.title.clone(),
                        author_name: proj.author_name.clone(),
                        primary_format: proj.primary_format,
                        age_rating: proj.age_rating.clone(),
                        tags: proj.tags.iter().take(2).cloned().collect(),
                        cover_url: proj.cover_url.clone(),
                        cover_thumbhash: proj.cover_thumbhash.clone(),
                        chapter_slug: r.slug,
                        chapter_title: r.title,
                        chapter_number: r.chapter_number,
                        updated_at: r.updated_at,
                    });
                }
            }
        }
    }

    // 2. Community Reader Shelves & Showcases (users who curated a showcase or library)
    let user_rows: Vec<(String, String, String, Option<String>)> = match &pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT id, username, display_name, avatar_url FROM users ORDER BY created_at ASC LIMIT 12",
        )
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT id::text AS id, username, display_name, avatar_url FROM users ORDER BY created_at ASC LIMIT 12",
        )
        .fetch_all(p)
        .await?,
    };

    let mut community_shelves = Vec::new();
    for (uid_str, username, display_name, avatar_url) in user_rows {
        let Ok(uid) = Uuid::parse_str(&uid_str) else {
            continue;
        };
        let showcase = crate::db_reader::list_user_showcase(repo, uid)
            .await
            .unwrap_or_default();
        let library = crate::db_community::list_profile_library(&pool, uid, false)
            .await
            .unwrap_or_default();

        if showcase.is_empty() && library.is_empty() {
            continue;
        }

        let mut covers = Vec::new();
        let mut sample_titles = Vec::new();
        let mut seen_slugs = HashSet::new();
        let mut top_note: Option<String> = None;

        for item in &showcase {
            if top_note.is_none() && !item.personal_note.trim().is_empty() {
                top_note = Some(item.personal_note.clone());
            }
            if item.age_rating != "18+" && seen_slugs.insert(item.project_slug.clone()) {
                if let Some(ref c) = item.cover_url {
                    if covers.len() < 3 {
                        covers.push(c.clone());
                    }
                }
                if sample_titles.len() < 3 {
                    sample_titles.push(item.project_title.clone());
                }
            }
        }
        for item in &library {
            if item.age_rating != "18+" && seen_slugs.insert(item.project_slug.clone()) {
                if let Some(ref c) = item.cover_url {
                    if covers.len() < 3 {
                        covers.push(c.clone());
                    }
                }
                if sample_titles.len() < 3 {
                    sample_titles.push(item.project_title.clone());
                }
            }
        }

        if covers.is_empty() {
            continue;
        }

        let total_cnt = seen_slugs.len().max(showcase.len()).max(library.len());
        let rank_title = match total_cnt {
            0..=2 => "Искатель историй",
            3..=4 => "Хранитель томов",
            _ => "Магистр свитков",
        }
        .to_string();

        community_shelves.push(CommunityShelfCardDto {
            username,
            display_name,
            avatar_url,
            rank_title,
            titles_count: total_cnt,
            top_note,
            covers,
            sample_titles,
        });
        if community_shelves.len() >= 6 {
            break;
        }
    }

    Ok(HomeDigestDto {
        recent_chapters,
        community_shelves,
    })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserSearchItemDto {
    pub username: String,
    pub display_name: String,
    pub avatar_url: Option<String>,
    pub bio: String,
    pub followers_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSearchResponseDto {
    pub projects: Vec<ProjectRecord>,
    pub users: Vec<UserSearchItemDto>,
    pub jams: Vec<ComicJamDto>,
    pub collabs: Vec<CollabPostDto>,
}

pub async fn run_global_search(
    repo: &dyn crate::repo::ProjectRepository,
    raw_q: &str,
) -> Result<GlobalSearchResponseDto, RepoError> {
    let q = raw_q.trim().to_lowercase();
    let pool = repo.db_pool();
    let all_projects = repo.list_projects().await?;

    if q.is_empty() {
        let mut starter: Vec<ProjectRecord> = all_projects
            .into_iter()
            .filter(|p| p.is_published)
            .take(5)
            .collect();
        let _ = enrich_projects_with_previews_and_jams(&pool, &mut starter).await;
        return Ok(GlobalSearchResponseDto {
            projects: starter,
            users: Vec::new(),
            jams: Vec::new(),
            collabs: Vec::new(),
        });
    }

    let mut matched_projects: Vec<ProjectRecord> = all_projects
        .iter()
        .filter(|p| {
            p.is_published
                && format!(
                    "{} {} {} {} {} {}",
                    p.title,
                    p.subtitle,
                    p.synopsis,
                    p.author_name,
                    p.author_username,
                    p.tags.join(" ")
                )
                .to_lowercase()
                .contains(&q)
        })
        .take(6)
        .cloned()
        .collect();
    let _ = enrich_projects_with_previews_and_jams(&pool, &mut matched_projects).await;

    let user_rows: Vec<(String, String, Option<String>, String, i64)> = match &pool {
        DbPool::Sqlite(s) => sqlx::query_as(
            "SELECT u.username, u.display_name, u.avatar_url, u.bio,
                    (SELECT COUNT(*) FROM author_follows f WHERE f.author_id = u.id) AS followers_count
             FROM users u
             ORDER BY followers_count DESC
             LIMIT 40",
        )
        .fetch_all(s)
        .await?,
        DbPool::Postgres(p) => sqlx::query_as(
            "SELECT u.username, u.display_name, u.avatar_url, u.bio,
                    (SELECT COUNT(*)::bigint FROM author_follows f WHERE f.author_id = u.id) AS followers_count
             FROM users u
             ORDER BY followers_count DESC
             LIMIT 40",
        )
        .fetch_all(p)
        .await?,
    };

    let q_clean_at = q.trim_start_matches('@');
    let users: Vec<UserSearchItemDto> = user_rows
        .into_iter()
        .filter(|(uname, dname, _, bio, _)| {
            format!("{uname} {dname} {bio}")
                .to_lowercase()
                .contains(q_clean_at)
        })
        .take(5)
        .map(|(username, display_name, avatar_url, bio, followers_count)| UserSearchItemDto {
            username,
            display_name,
            avatar_url,
            bio,
            followers_count,
        })
        .collect();

    let jams = list_comic_jams(&pool, None)
        .await
        .unwrap_or_default()
        .into_iter()
        .filter(|j| {
            format!("{} {} {}", j.title, j.theme, j.tagline)
                .to_lowercase()
                .contains(&q)
        })
        .take(3)
        .collect();

    let collabs = list_collab_posts(&pool, &all_projects)
        .await
        .unwrap_or_default()
        .into_iter()
        .filter(|c| {
            format!(
                "{} {} {} {} {}",
                c.headline,
                c.pitch_synopsis,
                c.author_specialty,
                c.display_name,
                c.genres.join(" ")
            )
            .to_lowercase()
            .contains(&q)
        })
        .take(3)
        .collect();

    Ok(GlobalSearchResponseDto {
        projects: matched_projects,
        users,
        jams,
        collabs,
    })
}
