use chrono::{Duration, Utc};
use koma_core::{
    validate_graph, AudioChannel, CompareOp, Condition, DialogueStyle, Dimensions, EdgeTrigger,
    EditorPosition, GraphLocalePack, GuidedFrameRect, HotspotRect, ImageVariant, Layer,
    LayerContent, LocalizedChoice, LocalizedDialogue, NodeAchievement, NodeKind, RenderMode,
    SceneEffect, SceneNode, StateAction, StateValue, StoryEdge, StoryGraph, TileSlice,
    TriggerEffect, VariableDef, ViewportTrigger,
};
use koma_media::demo_gen::{
    generate_extended_manhwa_strip, generate_midnight_berry_page, generate_paradise_scene,
    generate_protocol_graphic_panel, generate_quiet_grove_scene,
};
use koma_media::{DynamicImage, MediaPipeline, PipelineConfig, ProcessedAsset};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Arc;
use tracing::info;
use uuid::Uuid;

use crate::auth::hash_password;
use crate::db_auth;
use crate::db_community;
use crate::db_incubator::{self, CreateCollabInput, CreateJamInput};
use crate::db_reader;
use crate::models::{SocialLinks, UserPublic};
use crate::repo::{
    CreateProjectParams, MediaAssetRecord, MediaManifest, ProjectRepository, UpsertChapterParams,
};
use crate::storage::StorageBackend;

pub async fn upload_processed_asset(
    repo: &dyn ProjectRepository,
    storage: &dyn StorageBackend,
    project_id: Option<Uuid>,
    original_filename: &str,
    processed: ProcessedAsset,
) -> Result<(MediaManifest, Vec<TileSlice>), String> {
    let mut tile_slices = Vec::with_capacity(processed.tiles.len());

    for tile in processed.tiles {
        let mut variants = Vec::with_capacity(tile.variants.len());
        for variant in tile.variants {
            let key = format!(
                "assets/{}/tile_{}_{}w.{}",
                processed.asset_id, tile.index, variant.width, variant.extension
            );
            let content_type = match variant.format {
                koma_core::ImageFormat::Webp => "image/webp",
                koma_core::ImageFormat::Avif => "image/avif",
                koma_core::ImageFormat::Png => "image/png",
            };
            let url = storage
                .put_object(&key, content_type, &variant.bytes)
                .await
                .map_err(|e| e.to_string())?;
            variants.push(ImageVariant {
                width: variant.width,
                format: variant.format,
                url,
                bytes: variant.bytes.len() as u64,
            });
        }

        tile_slices.push(TileSlice {
            index: tile.index,
            y_offset: tile.y_offset,
            width: tile.width,
            height: tile.height,
            thumbhash: tile.thumbhash,
            variants,
        });
    }

    let manifest = MediaManifest {
        asset_id: processed.asset_id.clone(),
        total_width: processed.total_width,
        total_height: processed.total_height,
        source_bytes: processed.source_bytes,
        tile_count: processed.tile_count,
        processing_ms: processed.processing_ms,
        tiles: tile_slices.clone(),
    };

    let asset_uuid = Uuid::parse_str(&processed.asset_id).unwrap_or_else(|_| Uuid::new_v4());
    repo.insert_media_asset(MediaAssetRecord {
        id: asset_uuid,
        project_id,
        asset_kind: "image".to_string(),
        audio_url: None,
        original_filename: original_filename.to_string(),
        original_width: processed.total_width,
        original_height: processed.total_height,
        tile_count: processed.tile_count as u32,
        manifest: manifest.clone(),
        created_at: Utc::now(),
    })
    .await
    .map_err(|e| e.to_string())?;

    Ok((manifest, tile_slices))
}

/// Synthesizes a soft, seamless 4-second 16kHz PCM WAV harmonic ambient pad or chime SFX
fn synthesize_wav_loop(freqs: &[f32], duration_secs: f32, is_chime: bool) -> Vec<u8> {
    let sample_rate: u32 = 16_000;
    let num_samples = (sample_rate as f32 * duration_secs) as usize;
    let data_bytes = (num_samples * 2) as u32;
    let mut buf = Vec::with_capacity(44 + data_bytes as usize);

    buf.extend_from_slice(b"RIFF");
    buf.extend_from_slice(&(36 + data_bytes).to_le_bytes());
    buf.extend_from_slice(b"WAVEfmt ");
    buf.extend_from_slice(&16_u32.to_le_bytes());
    buf.extend_from_slice(&1_u16.to_le_bytes()); // PCM
    buf.extend_from_slice(&1_u16.to_le_bytes()); // Mono
    buf.extend_from_slice(&sample_rate.to_le_bytes());
    buf.extend_from_slice(&(sample_rate * 2).to_le_bytes());
    buf.extend_from_slice(&2_u16.to_le_bytes());
    buf.extend_from_slice(&16_u16.to_le_bytes());
    buf.extend_from_slice(b"data");
    buf.extend_from_slice(&data_bytes.to_le_bytes());

    let tau = std::f32::consts::TAU;
    for i in 0..num_samples {
        let t = i as f32 / sample_rate as f32;
        let progress = i as f32 / num_samples as f32;
        let env = if is_chime {
            (-t * 2.4).exp() * (t * 40.0).min(1.0)
        } else {
            // Smooth Hann window at edges so looping never clicks
            let edge = 0.5 - 0.5 * (tau * progress).cos();
            0.35 + 0.65 * edge
        };
        let mut sum = 0.0_f32;
        for &f in freqs {
            sum += (tau * f * t).sin();
        }
        let sample = ((sum / freqs.len().max(1) as f32) * env * 0.14 * 32767.0)
            .clamp(-32760.0, 32760.0) as i16;
        buf.extend_from_slice(&sample.to_le_bytes());
    }
    buf
}

async fn store_demo_audio(
    repo: &dyn ProjectRepository,
    storage: &dyn StorageBackend,
    project_id: Uuid,
    filename: &str,
    wav_bytes: Vec<u8>,
) -> Result<String, String> {
    let id = Uuid::new_v4();
    let key = format!("audio/{id}.wav");
    let url = storage
        .put_object(&key, "audio/wav", &wav_bytes)
        .await
        .map_err(|e| e.to_string())?;
    repo.insert_media_asset(MediaAssetRecord {
        id,
        project_id: Some(project_id),
        asset_kind: "audio".to_string(),
        audio_url: Some(url.clone()),
        original_filename: filename.to_string(),
        original_width: 0,
        original_height: 0,
        tile_count: 0,
        manifest: MediaManifest {
            asset_id: id.to_string(),
            source_bytes: wav_bytes.len() as u64,
            ..MediaManifest::default()
        },
        created_at: Utc::now(),
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(url)
}

fn load_seed_file(stem: &str) -> Option<DynamicImage> {
    for ext in ["png", "jpg", "jpeg", "webp"] {
        let p = Path::new("./assets/seed").join(format!("{stem}.{ext}"));
        if p.exists() {
            if let Ok(bytes) = std::fs::read(&p) {
                if let Ok(img) = koma_media::load_image_from_memory(&bytes) {
                    return Some(img);
                }
            }
        }
    }
    None
}

async fn process_and_store_demo_image(
    repo: &dyn ProjectRepository,
    storage: &dyn StorageBackend,
    project_id: Uuid,
    filename: &str,
    img: DynamicImage,
    config: PipelineConfig,
) -> Result<MediaManifest, String> {
    let asset_id = Uuid::new_v4().to_string();
    let asset_id_clone = asset_id.clone();
    let approx_raw_bytes = (img.width() as u64) * (img.height() as u64) * 4;
    let processed = tokio::task::spawn_blocking(move || {
        MediaPipeline::process_dynamic_image(&asset_id_clone, &img, approx_raw_bytes, &config)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;

    let (manifest, _) =
        upload_processed_asset(repo, storage, Some(project_id), filename, processed).await?;
    Ok(manifest)
}

fn cover_from_manifest(manifest: &MediaManifest) -> (Option<String>, Option<String>) {
    let first_tile = manifest.tiles.first();
    let url = first_tile.and_then(|t| {
        t.variants
            .iter()
            .filter(|v| v.format == koma_core::ImageFormat::Webp)
            .max_by_key(|v| v.width)
            .or_else(|| t.variants.first())
            .map(|v| v.url.clone())
    });
    let thumbhash = first_tile.map(|t| t.thumbhash.clone());
    (url, thumbhash)
}

fn tiled_layer(id: &str, z_index: i32, manifest: &MediaManifest) -> Layer {
    Layer {
        id: id.to_string(),
        z_index,
        visible_if: None,
        content: LayerContent::TiledImage {
            asset_id: manifest.asset_id.clone(),
            total_width: manifest.total_width,
            total_height: manifest.total_height,
            tiles: manifest.tiles.clone(),
            parallax_factor: 0.0,
            object_fit: Some("cover".to_string()),
        },
    }
}

/// Idempotent startup hygiene:
/// 1. Unpublishes any project that has zero published chapters (prevents empty drafts from leaking into public catalog).
/// 2. Strips `(Telegram)` / `(GitHub)` / `(Google)` / `(Discord)` suffixes from OAuth mock display names.
/// 3. Staggers the 5 showcase chapters' `updated_at` timestamps so "Свежие главы" shows realistic varied times.
async fn normalize_existing_data(pool: &crate::repo::DbPool) {
    let now = Utc::now();
    let staggered: [(&str, Duration); 5] = [
        ("azure-dome", Duration::minutes(24)),
        ("atrium-of-wind", Duration::hours(2) + Duration::minutes(15)),
        ("crimson-dawn-manga", Duration::hours(6)),
        ("quiet-grove-reverie", Duration::hours(27)),
        ("koma-protocol", Duration::days(3)),
    ];

    match pool {
        crate::repo::DbPool::Sqlite(s) => {
            // Demote any legacy published chapter that contains zero artwork back to draft
            let _ = sqlx::query(
                "UPDATE chapters SET is_published = 0, release_status = 'draft'
                 WHERE (is_published = 1 OR release_status = 'published')
                   AND story_graph NOT LIKE '%\"tiledImage\"%'",
            )
            .execute(s)
            .await;

            let _ = sqlx::query(
                "UPDATE projects SET is_published = 0
                 WHERE is_published = 1
                   AND NOT EXISTS (
                       SELECT 1 FROM chapters c
                       WHERE c.project_id = projects.id
                         AND (c.is_published = 1 OR c.release_status = 'published')
                   )",
            )
            .execute(s)
            .await;

            for suffix in [" (Telegram)", " (GitHub)", " (Google)", " (Discord)"] {
                let _ = sqlx::query(
                    "UPDATE users
                     SET display_name = substr(display_name, 1, length(display_name) - length(?))
                     WHERE display_name LIKE '%' || ?",
                )
                .bind(suffix)
                .bind(suffix)
                .execute(s)
                .await;

                let _ = sqlx::query(
                    "UPDATE projects
                     SET author_name = substr(author_name, 1, length(author_name) - length(?))
                     WHERE author_name LIKE '%' || ?",
                )
                .bind(suffix)
                .bind(suffix)
                .execute(s)
                .await;
            }

            for (slug, offset) in staggered {
                let ts = (now - offset).to_rfc3339();
                let _ = sqlx::query(
                    "UPDATE chapters SET updated_at = ?
                     WHERE slug = 'ch-1'
                       AND project_id IN (SELECT id FROM projects WHERE slug = ?)",
                )
                .bind(&ts)
                .bind(slug)
                .execute(s)
                .await;
            }

            // Backfill library_entries shelf from unlocked_endings & reading_progress when shelf is missing or 'none'
            let now_str = now.to_rfc3339();
            let _ = sqlx::query(
                "INSERT INTO library_entries (user_id, project_id, shelf, is_favorite, updated_at)
                 SELECT DISTINCT user_id, project_id, 'completed', 0, ? FROM unlocked_endings
                 ON CONFLICT(user_id, project_id) DO UPDATE SET shelf = 'completed' WHERE library_entries.shelf = 'none'",
            )
            .bind(&now_str)
            .execute(s)
            .await;

            let _ = sqlx::query(
                "INSERT INTO library_entries (user_id, project_id, shelf, is_favorite, updated_at)
                 SELECT DISTINCT user_id, project_id, 'reading', 0, ? FROM reading_progress
                 ON CONFLICT(user_id, project_id) DO UPDATE SET shelf = 'reading' WHERE library_entries.shelf = 'none'",
            )
            .bind(&now_str)
            .execute(s)
            .await;
        }
        crate::repo::DbPool::Postgres(p) => {
            let _ = sqlx::query(
                "UPDATE chapters SET is_published = FALSE, release_status = 'draft'
                 WHERE (is_published = TRUE OR release_status = 'published')
                   AND story_graph::text NOT LIKE '%\"tiledImage\"%'",
            )
            .execute(p)
            .await;

            let _ = sqlx::query(
                "UPDATE projects SET is_published = FALSE
                 WHERE is_published = TRUE
                   AND NOT EXISTS (
                       SELECT 1 FROM chapters c
                       WHERE c.project_id = projects.id
                         AND (c.is_published = TRUE OR c.release_status = 'published')
                   )",
            )
            .execute(p)
            .await;

            for suffix in [" (Telegram)", " (GitHub)", " (Google)", " (Discord)"] {
                let _ = sqlx::query(
                    "UPDATE users
                     SET display_name = left(display_name, length(display_name) - length($1))
                     WHERE display_name LIKE '%' || $1",
                )
                .bind(suffix)
                .execute(p)
                .await;

                let _ = sqlx::query(
                    "UPDATE projects
                     SET author_name = left(author_name, length(author_name) - length($1))
                     WHERE author_name LIKE '%' || $1",
                )
                .bind(suffix)
                .execute(p)
                .await;
            }

            for (slug, offset) in staggered {
                let ts = now - offset;
                let _ = sqlx::query(
                    "UPDATE chapters SET updated_at = $1
                     WHERE slug = 'ch-1'
                       AND project_id IN (SELECT id FROM projects WHERE slug = $2)",
                )
                .bind(ts)
                .bind(slug)
                .execute(p)
                .await;
            }

            let _ = sqlx::query(
                "INSERT INTO library_entries (user_id, project_id, shelf, is_favorite, updated_at)
                 SELECT DISTINCT user_id, project_id, 'completed', FALSE, NOW() FROM unlocked_endings
                 ON CONFLICT (user_id, project_id) DO UPDATE SET shelf = 'completed' WHERE library_entries.shelf = 'none'",
            )
            .execute(p)
            .await;

            let _ = sqlx::query(
                "INSERT INTO library_entries (user_id, project_id, shelf, is_favorite, updated_at)
                 SELECT DISTINCT user_id, project_id, 'reading', FALSE, NOW() FROM reading_progress
                 ON CONFLICT (user_id, project_id) DO UPDATE SET shelf = 'reading' WHERE library_entries.shelf = 'none'",
            )
            .execute(p)
            .await;
        }
    }
}

pub async fn ensure_curator_admin_account(repo: Arc<dyn ProjectRepository>) -> Result<(), String> {
    let pool = repo.db_pool();

    // Migrate legacy @koma_studio username to @kokoma if present
    match &pool {
        crate::repo::DbPool::Sqlite(s) => {
            let has_kokoma: Option<String> = sqlx::query_scalar(
                "SELECT id FROM users WHERE lower(username) = 'kokoma'",
            )
            .fetch_optional(s)
            .await
            .map_err(|e| e.to_string())?;
            if has_kokoma.is_none() {
                let _ = sqlx::query(
                    "UPDATE users SET username = 'kokoma', is_admin = 1 WHERE lower(username) = 'koma_studio'",
                )
                .execute(s)
                .await;
            }
            let _ = sqlx::query(
                "UPDATE projects SET author_username = 'kokoma' WHERE lower(author_username) = 'koma_studio'",
            )
            .execute(s)
            .await;
            let _ = sqlx::query(
                "UPDATE comic_jams SET host_username = 'kokoma' WHERE lower(host_username) = 'koma_studio'",
            )
            .execute(s)
            .await;
        }
        crate::repo::DbPool::Postgres(p) => {
            let has_kokoma: Option<String> = sqlx::query_scalar(
                "SELECT id::text FROM users WHERE lower(username) = 'kokoma'",
            )
            .fetch_optional(p)
            .await
            .map_err(|e| e.to_string())?;
            if has_kokoma.is_none() {
                let _ = sqlx::query(
                    "UPDATE users SET username = 'kokoma', is_admin = TRUE WHERE lower(username) = 'koma_studio'",
                )
                .execute(p)
                .await;
            }
            let _ = sqlx::query(
                "UPDATE projects SET author_username = 'kokoma' WHERE lower(author_username) = 'koma_studio'",
            )
            .execute(p)
            .await;
            let _ = sqlx::query(
                "UPDATE comic_jams SET host_username = 'kokoma' WHERE lower(host_username) = 'koma_studio'",
            )
            .execute(p)
            .await;
        }
    }

    let admin_email = std::env::var("ADMIN_EMAIL")
        .ok()
        .map(|v| v.trim().to_lowercase())
        .filter(|v| v.contains('@'))
        .unwrap_or_else(|| "kokoma@koma.app".to_string());

    let env_pw = std::env::var("ADMIN_INITIAL_PASSWORD")
        .or_else(|_| std::env::var("ADMIN_PASSWORD"))
        .ok()
        .map(|v| v.trim().to_string())
        .filter(|v| v.chars().count() >= 8);

    // Password from env is applied ONLY on first creation or when explicitly forced once
    // via ADMIN_RESET_PASSWORD=true. Afterwards the password lives only as an Argon2id hash
    // in the DB and can be changed from the UI, so the env var can (and should) be removed.
    let sync_disabled = !std::env::var("ADMIN_RESET_PASSWORD")
        .map(|v| matches!(v.trim().to_lowercase().as_str(), "1" | "true" | "yes" | "on"))
        .unwrap_or(false);

    if let Some((existing, existing_hash)) = db_auth::find_user_for_login(&pool, "kokoma")
        .await
        .map_err(|e| e.to_string())?
    {
        // Ensure @kokoma always retains root & admin rights and cannot stay banned
        match &pool {
            crate::repo::DbPool::Sqlite(s) => {
                let _ = sqlx::query(
                    "UPDATE users SET is_admin = 1, is_root = 1, is_banned = 0, ban_reason = '' WHERE id = ?",
                )
                .bind(existing.id.to_string())
                .execute(s)
                .await;
            }
            crate::repo::DbPool::Postgres(p) => {
                let _ = sqlx::query(
                    "UPDATE users SET is_admin = TRUE, is_root = TRUE, is_banned = FALSE, ban_reason = '' WHERE id = $1",
                )
                .bind(existing.id)
                .execute(p)
                .await;
            }
        }

        if let Some(ref pw) = env_pw {
            let already_matches = existing_hash
                .as_deref()
                .map(|h| crate::auth::verify_password(pw, h))
                .unwrap_or(false);
            if !sync_disabled && !already_matches {
                let hashed = hash_password(pw).map_err(|e| e.to_string())?;
                db_auth::update_user_password(&pool, existing.id, &hashed)
                    .await
                    .map_err(|e| e.to_string())?;
                info!("Synced password for curator admin account @kokoma from ADMIN_INITIAL_PASSWORD.");
            }
        }
        return Ok(());
    }

    // Bootstrap fresh @kokoma curator/admin account
    let generated_fallback;
    let initial_plain = match env_pw {
        Some(ref pw) => pw.as_str(),
        None => {
            use rand_core::{OsRng, RngCore};
            let mut raw = [0u8; 12];
            OsRng.fill_bytes(&mut raw);
            generated_fallback = format!("Koma#{}", hex::encode(raw));
            tracing::warn!(
                "ADMIN_INITIAL_PASSWORD was not set; created @kokoma with one-time generated password: {}",
                generated_fallback
            );
            generated_fallback.as_str()
        }
    };

    let pw_hash = hash_password(initial_plain).map_err(|e| e.to_string())?;
    let created_root = db_auth::create_user(
        &pool,
        Uuid::new_v4(),
        "kokoma",
        &admin_email,
        Some(&pw_hash),
        "Редакция KOMA",
        "Официальный кураторский аккаунт редакции, модерации и проведения комикс-джемов KOMA.",
        None,
        None,
        &SocialLinks::default(),
        true,
    )
    .await
    .map_err(|e| e.to_string())?;

    match &pool {
        crate::repo::DbPool::Sqlite(s) => {
            let _ = sqlx::query("UPDATE users SET is_root = 1 WHERE id = ?")
                .bind(created_root.id.to_string())
                .execute(s)
                .await;
        }
        crate::repo::DbPool::Postgres(p) => {
            let _ = sqlx::query("UPDATE users SET is_root = TRUE WHERE id = $1")
                .bind(created_root.id)
                .execute(p)
                .await;
        }
    }

    info!("Bootstrapped official curator & admin account @kokoma ({admin_email}).");
    Ok(())
}

pub async fn seed_demo_projects_if_empty(
    repo: Arc<dyn ProjectRepository>,
    storage: Arc<dyn StorageBackend>,
) -> Result<(), String> {
    let pool = repo.db_pool();
    let existing = repo.count_projects().await.map_err(|e| e.to_string())?;
    if existing > 0 {
        let _ = ensure_comic_strip_showcase(&*repo, &*storage, &pool).await;
        normalize_existing_data(&pool).await;
        return Ok(());
    }

    info!("Seeding KOMA creator accounts & 5 showcase titles...");
    let demo_pw = hash_password("koma2026!").map_err(|e| e.to_string())?;

    let aira = db_auth::create_user(
        &pool,
        Uuid::new_v4(),
        "aira_art",
        "aira@koma.app",
        Some(&demo_pw),
        "Аой Моримото",
        "Художница атмосферных визуальных новелл и вертикальных вебтунов о небесных городах, архитектуре и памяти.",
        None,
        None,
        &SocialLinks {
            boosty: Some("https://boosty.to/aira_art".to_string()),
            tribute: Some("https://t.me/tribute/app?startapp=s_aira_art".to_string()),
            donationalerts: Some("https://www.donationalerts.com/r/aira_art".to_string()),
            kaspi: None,
            patreon: None,
            kofi: Some("https://ko-fi.com/aira_art".to_string()),
            telegram: Some("https://t.me/aira_sky_notes".to_string()),
            website: Some("https://koma.app/@aira_art".to_string()),
            github: None,
        },
        false,
    )
    .await
    .map_err(|e| e.to_string())?;

    let studio_admin = match db_auth::get_user_by_username(&pool, "kokoma")
        .await
        .map_err(|e| e.to_string())?
    {
        Some(existing) => existing,
        None => db_auth::create_user(
            &pool,
            Uuid::new_v4(),
            "kokoma",
            "kokoma@koma.app",
            Some(&demo_pw),
            "Редакция KOMA",
            "Кураторская команда интерактивных комиксов, манги и экспериментальных новелл.",
            None,
            None,
            &SocialLinks::default(),
            true,
        )
        .await
        .map_err(|e| e.to_string())?,
    };

    let _ = db_reader::grant_achievement(&pool, aira.id, "world_architect").await;
    let _ = db_reader::grant_achievement(&pool, aira.id, "ending_hunter").await;

    let fast_cfg = PipelineConfig {
        max_tile_height: 1152,
        target_widths: vec![480, 800, 1280],
        webp_quality: 84.0,
        avif_quality: 72.0,
        avif_speed: 10,
        encode_avif: false,
        ..PipelineConfig::default()
    };

    let p1 = seed_azure_dome(&*repo, &*storage, &aira, fast_cfg.clone()).await?;
    let p2 = seed_atrium_of_wind(&*repo, &*storage, &aira, fast_cfg.clone()).await?;
    let p3 = seed_quiet_grove(&*repo, &*storage, &studio_admin, fast_cfg.clone()).await?;
    let p4 = seed_crimson_dawn(&*repo, &*storage, &studio_admin, fast_cfg.clone()).await?;
    let p5 = seed_koma_protocol(&*repo, &*storage, &studio_admin, fast_cfg.clone()).await?;

    // Build crisp anime character avatar & wide architectural banner for @aira_art from dedicated high-res seed art
    let prof_cfg = PipelineConfig {
        max_tile_height: 1400,
        target_widths: vec![480, 800, 1280],
        ..fast_cfg.clone()
    };
    let aira_avatar_url = if let Some(av_img) = load_seed_file("aira-avatar") {
        let av_m = process_and_store_demo_image(
            &*repo,
            &*storage,
            p2.id,
            "aira_avatar.jpg",
            av_img,
            prof_cfg.clone(),
        )
        .await?;
        cover_from_manifest(&av_m).0
    } else {
        p2.cover_url.clone()
    };

    let aira_banner_url = if let Some(bn_img) = load_seed_file("aira-banner") {
        let bn_m = process_and_store_demo_image(
            &*repo,
            &*storage,
            p1.id,
            "aira_banner.jpg",
            bn_img,
            prof_cfg,
        )
        .await?;
        cover_from_manifest(&bn_m).0
    } else {
        p1.cover_url.clone()
    };

    let _ = db_auth::update_user_profile(
        &pool,
        aira.id,
        None,
        None,
        aira_avatar_url,
        aira_banner_url,
        None,
    )
    .await;

    let _ = db_auth::update_user_profile(
        &pool,
        studio_admin.id,
        None,
        None,
        p5.cover_url.clone(),
        p3.cover_url.clone(),
        None,
    )
    .await;

    // Seed community engagement: likes, shelves, daily streak, story achievement, S-E tier list, and starter comments
    let _ = db_community::toggle_project_like(&pool, studio_admin.id, p1.id).await;
    let _ = db_community::toggle_project_like(&pool, aira.id, p1.id).await;
    let _ = db_community::upsert_library_entry(&pool, studio_admin.id, p1.id, "completed", true).await;
    let _ = db_community::upsert_library_entry(&pool, studio_admin.id, p3.id, "completed", true).await;
    let _ = db_community::upsert_library_entry(&pool, studio_admin.id, p4.id, "completed", false).await;
    let _ = db_community::upsert_library_entry(&pool, aira.id, p1.id, "completed", true).await;
    let _ = db_community::upsert_library_entry(&pool, aira.id, p2.id, "completed", true).await;
    let _ = db_community::upsert_library_entry(&pool, aira.id, p4.id, "completed", true).await;
    let _ = db_community::upsert_library_entry(&pool, aira.id, p3.id, "reading", false).await;

    let _ = db_reader::record_unlocked_ending(
        &pool,
        aira.id,
        p1.id,
        "ch-1",
        "true-night-ending",
        "Финал I: Настоящая ночь",
    )
    .await;
    let _ = db_reader::record_unlocked_ending(
        &pool,
        aira.id,
        p4.id,
        "ch-1",
        "page-4",
        "Стр. 04 · Тихое утро",
    )
    .await;

    let _ = db_reader::replace_user_showcase(
        &*repo,
        aira.id,
        &[
            (
                "azure-dome".to_string(),
                "Любимый ночной финал — когда в стоячей воде впервые отражаются созвездия.".to_string(),
            ),
            (
                "crimson-dawn-manga".to_string(),
                "Эталонный 4-страничный ваншот зимнего джема, штриховка держит в напряжении!".to_string(),
            ),
            (
                "quiet-grove-reverie".to_string(),
                "Невероятно уютная мистика у замшелого святилища — перечитывала ради развилки.".to_string(),
            ),
            (
                "atrium-of-wind".to_string(),
                "Мой эксперимент с непрерывным вертикальным пролётом сквозь облака.".to_string(),
            ),
        ],
    )
    .await;

    let _ = db_reader::replace_user_showcase(
        &*repo,
        studio_admin.id,
        &[
            (
                "crimson-dawn-manga".to_string(),
                "Лучший пример того, как за 4 страницы рассказать цельную драму.".to_string(),
            ),
            (
                "azure-dome".to_string(),
                "Выбор редакции недели: редкое сочетание архитектуры и живого выбора.".to_string(),
            ),
            (
                "quiet-grove-reverie".to_string(),
                "Победитель осеннего спринта с двумя атмосферными финалами.".to_string(),
            ),
        ],
    )
    .await;

    let _ = db_reader::set_streak_for_seed(&pool, aira.id, 5, 7).await;
    let _ = db_reader::set_streak_for_seed(&pool, studio_admin.id, 3, 4).await;

    let _ = db_reader::unlock_story_achievement(
        &pool,
        aira.id,
        p1.id,
        "ch-1",
        "flooded-avenue",
        "mirror-stars",
        "Отражение чужих звёзд",
        "Заметить ночные созвездия в стоячей воде посреди искусственного полдня.",
        "sparkles",
    )
    .await;

    let _ = db_reader::replace_user_tier_list(
        &*repo,
        aira.id,
        &[
            ("azure-dome".to_string(), "S".to_string()),
            ("atrium-of-wind".to_string(), "S".to_string()),
            ("quiet-grove-reverie".to_string(), "A".to_string()),
            ("crimson-dawn-manga".to_string(), "A".to_string()),
            ("koma-protocol".to_string(), "B".to_string()),
        ],
    )
    .await;

    let _ = db_community::create_comment(
        &pool,
        &p1,
        &studio_admin,
        Some("ch-1".to_string()),
        None,
        None,
        None,
        "Невероятная атмосфера летнего неба и индустриальных ферм крана! Советую сначала заглянуть к воде перед финальным выбором.".to_string(),
        false,
    )
    .await;

    let _ = db_community::create_comment(
        &pool,
        &p1,
        &aira,
        Some("ch-1".to_string()),
        Some("true-night-ending".to_string()),
        Some("Финал I: Настоящая ночь".to_string()),
        None,
        "Когда выключаешь купол и в стоячей воде впервые за двадцать лет совпадают настоящие созвездия — ради этого кадра задумывалась вся история.".to_string(),
        true,
    )
    .await;

    // Seed realistic analytics funnel sessions on "Иллюзия рая"
    for idx in 0..18 {
        let sk = format!("seed-sess-{idx}");
        let _ = db_community::record_analytics_event(
            &pool,
            p1.id,
            "ch-1",
            &sk,
            "scene_enter",
            "rooftop",
            None,
            true,
        )
        .await;
        if idx < 16 {
            let _ = db_community::record_analytics_event(
                &pool,
                p1.id,
                "ch-1",
                &sk,
                "scene_enter",
                "crossroads",
                None,
                false,
            )
            .await;
        }
        if idx < 11 {
            let _ = db_community::record_analytics_event(
                &pool,
                p1.id,
                "ch-1",
                &sk,
                "choice_pick",
                "crossroads",
                Some("e-check-water"),
                false,
            )
            .await;
            let _ = db_community::record_analytics_event(
                &pool,
                p1.id,
                "ch-1",
                &sk,
                "scene_enter",
                "flooded-avenue",
                None,
                false,
            )
            .await;
            let _ = db_community::record_analytics_event(
                &pool,
                p1.id,
                "ch-1",
                &sk,
                "choice_pick",
                "crossroads",
                Some("e-open-dome"),
                false,
            )
            .await;
            let _ = db_community::record_analytics_event(
                &pool,
                p1.id,
                "ch-1",
                &sk,
                "scene_enter",
                "true-night-ending",
                None,
                false,
            )
            .await;
        } else if idx < 15 {
            let _ = db_community::record_analytics_event(
                &pool,
                p1.id,
                "ch-1",
                &sk,
                "choice_pick",
                "crossroads",
                Some("e-keep-summer"),
                false,
            )
            .await;
            let _ = db_community::record_analytics_event(
                &pool,
                p1.id,
                "ch-1",
                &sk,
                "scene_enter",
                "eternal-noon-ending",
                None,
                false,
            )
            .await;
        }
    }

    seed_jams_and_collabs(
        &*repo,
        &pool,
        &demo_pw,
        &aira,
        &studio_admin,
        &p1,
        &p2,
        &p3,
        &p4,
        &p5,
    )
    .await?;

    let _ = ensure_comic_strip_showcase(&*repo, &*storage, &pool).await;

    info!("Seeded all 6 showcase titles, creator profiles, jams, collaborations, audio loops, comments, and analytics.");
    Ok(())
}

async fn seed_azure_dome(
    repo: &dyn ProjectRepository,
    storage: &dyn StorageBackend,
    author: &UserPublic,
    cfg: PipelineConfig,
) -> Result<crate::repo::ProjectRecord, String> {
    let project_id = Uuid::new_v4();
    let scene_cfg = PipelineConfig {
        max_tile_height: 1400,
        ..cfg
    };

    repo.create_project(CreateProjectParams {
        id: project_id,
        slug: "azure-dome".to_string(),
        title: "Лазурный Купол".to_string(),
        subtitle: "Затопленный город под проекцией бесконечного лета".to_string(),
        synopsis: "После Великого подъёма воды человечество ушло в верхние башни. Ты — смотритель нижнего сектора, встретивший на старой вышке девушку, которая утверждает, что летние облака над головой ненастоящие.".to_string(),
        author_id: Some(author.id),
        author_username: author.username.clone(),
        author_name: author.display_name.clone(),
        primary_format: RenderMode::VisualNovel,
        theme_preset: "wind-atrium".to_string(),
        release_status: "ongoing".to_string(),
        age_rating: "12+".to_string(),
        estimated_minutes: 15,
        tags: vec![
            "Фантастика".to_string(),
            "Драма".to_string(),
            "Тайна".to_string(),
            "Атмосфера".to_string(),
        ],
        content_warnings: vec!["Высота и открытые конструкции".to_string()],
        cover_url: None,
        cover_thumbhash: None,
        is_featured: true,
        is_published: true,
    })
    .await
    .map_err(|e| e.to_string())?;

    let sky_audio_url = store_demo_audio(
        repo,
        storage,
        project_id,
        "sky_wind_ambient.wav",
        synthesize_wav_loop(&[261.63, 329.63, 392.00, 493.88], 4.0, false),
    )
    .await?;
    let chime_sfx_url = store_demo_audio(
        repo,
        storage,
        project_id,
        "dome_switch_sfx.wav",
        synthesize_wav_loop(&[523.25, 659.25, 783.99], 1.4, true),
    )
    .await?;

    let hero_img =
        load_seed_file("paradise-hero").unwrap_or_else(|| generate_paradise_scene(0, 1600, 900));
    let street_img =
        load_seed_file("paradise-1").unwrap_or_else(|| generate_paradise_scene(1, 1600, 900));
    let night_img =
        load_seed_file("paradise-3").unwrap_or_else(|| generate_paradise_scene(2, 1600, 900));

    let m_hero = process_and_store_demo_image(
        repo,
        storage,
        project_id,
        "paradise_hero.png",
        hero_img,
        scene_cfg.clone(),
    )
    .await?;
    let m_street = process_and_store_demo_image(
        repo,
        storage,
        project_id,
        "paradise_street.png",
        street_img,
        scene_cfg.clone(),
    )
    .await?;
    let m_night = process_and_store_demo_image(
        repo,
        storage,
        project_id,
        "paradise_night.png",
        night_img,
        scene_cfg,
    )
    .await?;

    let (cover_url, cover_thumbhash) = cover_from_manifest(&m_hero);
    repo.set_project_cover(project_id, cover_url, cover_thumbhash)
        .await
        .map_err(|e| e.to_string())?;

    let mut vars = BTreeMap::new();
    vars.insert(
        "echo_resonance".to_string(),
        VariableDef {
            initial: StateValue::Int(1),
            description: Some("Резонанс воспоминаний".to_string()),
        },
    );
    vars.insert(
        "saw_reflection".to_string(),
        VariableDef {
            initial: StateValue::Bool(false),
            description: Some("Заметил ли расхождение облаков в воде".to_string()),
        },
    );

    let nodes = vec![
        SceneNode {
            id: "rooftop".to_string(),
            title: "01. Вышка нижнего сектора".to_string(),
            kind: NodeKind::Scene,
            group: Some("Акт I: Полдень".to_string()),
            render_mode_override: None,
            scene_effect: None,
            achievement: None,
            is_teaser: false,
            teaser_caption: None,
            editor_pos: EditorPosition { x: 80.0, y: 180.0 },
            dimensions: Some(Dimensions { width: 1600, height: 900 }),
            layers: vec![
                tiled_layer("bg-rooftop", 0, &m_hero),
                Layer {
                    id: "aud-wind".to_string(),
                    z_index: 1,
                    visible_if: None,
                    content: LayerContent::Audio {
                        url: sky_audio_url,
                        channel: AudioChannel::Ambient,
                        volume: 0.65,
                        crossfade_ms: 800,
                        loop_track: true,
                        action: None,
                        start_sec: None,
                        end_sec: None,
                    },
                },
                Layer {
                    id: "dlg-1".to_string(),
                    z_index: 2,
                    visible_if: None,
                    content: LayerContent::Dialogue {
                        speaker: Some("Сиори".to_string()),
                        text: "Посмотри на стрелу крана у самого облака. Уже третий четверг подряд это облако замирает на одной и той же отметке.".to_string(),
                        style: DialogueStyle::NovelBox,
                        anchor_x: 0.5,
                        anchor_y: 0.84,
                        typing_speed_cps: Some(48),
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                    },
                },
            ],
            on_enter_actions: Vec::new(),
            viewport_triggers: Vec::new(),
                ..Default::default()
        },
        SceneNode {
            id: "crossroads".to_string(),
            title: "02. Развилка под лазурью".to_string(),
            kind: NodeKind::ChoiceHub,
            group: Some("Акт I: Полдень".to_string()),
            render_mode_override: None,
            scene_effect: None,
            achievement: None,
            is_teaser: false,
            teaser_caption: None,
            editor_pos: EditorPosition { x: 440.0, y: 180.0 },
            dimensions: Some(Dimensions { width: 1600, height: 900 }),
            layers: vec![
                tiled_layer("bg-hub", 0, &m_hero),
                Layer {
                    id: "dlg-2".to_string(),
                    z_index: 2,
                    visible_if: None,
                    content: LayerContent::Dialogue {
                        speaker: Some("Смотритель".to_string()),
                        text: "В журнале наблюдений об этом ни слова. Если Сиори права, ответы лежат либо в зеркале затопленного проспекта, либо на верхней ферме крана.".to_string(),
                        style: DialogueStyle::NovelBox,
                        anchor_x: 0.5,
                        anchor_y: 0.84,
                        typing_speed_cps: Some(48),
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                    },
                },
            ],
            on_enter_actions: Vec::new(),
            viewport_triggers: Vec::new(),
                ..Default::default()
        },
        SceneNode {
            id: "flooded-avenue".to_string(),
            title: "03. Зеркальный проспект".to_string(),
            kind: NodeKind::Checkpoint,
            group: Some("Акт II: Улика".to_string()),
            render_mode_override: None,
            scene_effect: Some(SceneEffect::ZoomIn),
            achievement: Some(NodeAchievement {
                id: "mirror-stars".to_string(),
                title: "Отражение чужих звёзд".to_string(),
                description: "Заметить ночные созвездия в стоячей воде посреди искусственного полдня.".to_string(),
                icon: "sparkles".to_string(),
                is_secret: false,
            }),
            is_teaser: true,
            teaser_caption: Some("В стоячей воде отражаются созвездия, хотя над городом искусственный полдень.".to_string()),
            editor_pos: EditorPosition { x: 440.0, y: 440.0 },
            dimensions: Some(Dimensions { width: 1600, height: 900 }),
            layers: vec![
                tiled_layer("bg-street", 0, &m_street),
                Layer {
                    id: "aud-sfx".to_string(),
                    z_index: 1,
                    visible_if: None,
                    content: LayerContent::Audio {
                        url: chime_sfx_url,
                        channel: AudioChannel::Sfx,
                        volume: 0.7,
                        crossfade_ms: 200,
                        loop_track: false,
                        action: None,
                        start_sec: None,
                        end_sec: None,
                    },
                },
                Layer {
                    id: "dlg-3".to_string(),
                    z_index: 2,
                    visible_if: None,
                    content: LayerContent::Dialogue {
                        speaker: Some("Сиори".to_string()),
                        text: "В стоячей воде отражаются созвездия, хотя над нами полдень. Проектор неба забыл подменить отражение.".to_string(),
                        style: DialogueStyle::NovelBox,
                        anchor_x: 0.5,
                        anchor_y: 0.84,
                        typing_speed_cps: Some(46),
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                    },
                },
            ],
            on_enter_actions: vec![
                StateAction::Add {
                    var: "echo_resonance".to_string(),
                    delta: 2,
                },
                StateAction::Set {
                    var: "saw_reflection".to_string(),
                    value: StateValue::Bool(true),
                },
            ],
            viewport_triggers: Vec::new(),
                ..Default::default()
        },
        SceneNode {
            id: "true-night-ending".to_string(),
            title: "Финал I: Настоящая ночь".to_string(),
            kind: NodeKind::Ending,
            group: Some("Финалы".to_string()),
            render_mode_override: None,
            scene_effect: Some(SceneEffect::FlashWhite),
            achievement: Some(NodeAchievement {
                id: "true-sky-opened".to_string(),
                title: "Разомкнутый купол".to_string(),
                description: "Отключить проектор на стреле крана и вернуть городу настоящее ночное небо.".to_string(),
                icon: "moon".to_string(),
                is_secret: true,
            }),
            is_teaser: true,
            teaser_caption: Some("Рубильник на кране разомкнул купол — впервые за двадцать лет над затопленным городом восходят настоящие звёзды.".to_string()),
            editor_pos: EditorPosition { x: 840.0, y: 80.0 },
            dimensions: Some(Dimensions { width: 1600, height: 900 }),
            layers: vec![
                tiled_layer("bg-night", 0, &m_night),
                Layer {
                    id: "dlg-4".to_string(),
                    z_index: 2,
                    visible_if: None,
                    content: LayerContent::Dialogue {
                        speaker: Some("Сиори".to_string()),
                        text: "Рубильник на кране разомкнул купол. Впервые за двадцать лет над затопленным городом взошли настоящие звёзды.".to_string(),
                        style: DialogueStyle::NovelBox,
                        anchor_x: 0.5,
                        anchor_y: 0.84,
                        typing_speed_cps: Some(44),
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                    },
                },
            ],
            on_enter_actions: Vec::new(),
            viewport_triggers: Vec::new(),
                ..Default::default()
        },
        SceneNode {
            id: "eternal-noon-ending".to_string(),
            title: "Финал II: Вечный полдень".to_string(),
            kind: NodeKind::Ending,
            group: Some("Финалы".to_string()),
            render_mode_override: None,
            scene_effect: None,
            achievement: None,
            is_teaser: false,
            teaser_caption: None,
            editor_pos: EditorPosition { x: 840.0, y: 310.0 },
            dimensions: Some(Dimensions { width: 1600, height: 900 }),
            layers: vec![
                tiled_layer("bg-noon", 0, &m_street),
                Layer {
                    id: "dlg-5".to_string(),
                    z_index: 2,
                    visible_if: None,
                    content: LayerContent::Dialogue {
                        speaker: None,
                        text: "Ты оставил купол включённым. Пусть людям в верхних башнях снится бесконечное безоблачное лето.".to_string(),
                        style: DialogueStyle::NovelBox,
                        anchor_x: 0.5,
                        anchor_y: 0.84,
                        typing_speed_cps: Some(44),
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                    },
                },
            ],
            on_enter_actions: Vec::new(),
            viewport_triggers: Vec::new(),
                ..Default::default()
        },
    ];

    let edges = vec![
        StoryEdge {
            id: "e-1".to_string(),
            from: "rooftop".to_string(),
            to: "crossroads".to_string(),
            trigger: EdgeTrigger::Next,
            condition: None,
            actions: Vec::new(),
            priority: 0,
                hotspot: None,
        },
        StoryEdge {
            id: "e-check-water".to_string(),
            from: "crossroads".to_string(),
            to: "flooded-avenue".to_string(),
            trigger: EdgeTrigger::Choice {
                label: "Спуститься к затопленному проспекту".to_string(),
                hint: Some("Проверить отражение облаков в воде".to_string()),
            },
            condition: Some(Condition::compare(
                "saw_reflection",
                CompareOp::Eq,
                StateValue::Bool(false),
            )),
            actions: Vec::new(),
            priority: 10,
                hotspot: None,
        },
        StoryEdge {
            id: "e-back-hub".to_string(),
            from: "flooded-avenue".to_string(),
            to: "crossroads".to_string(),
            trigger: EdgeTrigger::Next,
            condition: None,
            actions: Vec::new(),
            priority: 0,
                hotspot: None,
        },
        StoryEdge {
            id: "e-open-dome".to_string(),
            from: "crossroads".to_string(),
            to: "true-night-ending".to_string(),
            trigger: EdgeTrigger::Choice {
                label: "Подняться по стреле крана и отключить купол".to_string(),
                hint: Some("Открывается после находки на проспекте".to_string()),
            },
            condition: Some(Condition::compare(
                "saw_reflection",
                CompareOp::Eq,
                StateValue::Bool(true),
            )),
            actions: Vec::new(),
            priority: 20,
                hotspot: None,
        },
        StoryEdge {
            id: "e-keep-summer".to_string(),
            from: "crossroads".to_string(),
            to: "eternal-noon-ending".to_string(),
            trigger: EdgeTrigger::Choice {
                label: "Не трогать механизмы и сохранить вечное лето".to_string(),
                hint: None,
            },
            condition: None,
            actions: Vec::new(),
            priority: 1,
                hotspot: None,
        },
    ];

    // Built-in English localization pack inside the unified StoryGraph!
    let mut en_pack = GraphLocalePack::default();
    en_pack.node_titles.insert("rooftop".to_string(), "01. Lower Sector Watchtower".to_string());
    en_pack.node_titles.insert("crossroads".to_string(), "02. Crossroads Beneath Cerulean".to_string());
    en_pack.node_titles.insert("flooded-avenue".to_string(), "03. Mirrored Flooded Avenue".to_string());
    en_pack.node_titles.insert("true-night-ending".to_string(), "Ending I: The True Night".to_string());
    en_pack.node_titles.insert("eternal-noon-ending".to_string(), "Ending II: Eternal Noon".to_string());

    en_pack.dialogues.insert("dlg-1".to_string(), LocalizedDialogue {
        speaker: Some("Shiori".to_string()),
        text: "Look at the crane jib right next to that cumulus cloud. For three Thursdays in a row, it freezes on the exact same mark.".to_string(),
    });
    en_pack.dialogues.insert("dlg-2".to_string(), LocalizedDialogue {
        speaker: Some("Keeper".to_string()),
        text: "Nothing in the logbooks mentions it. If Shiori is right, the answer lies either in the flooded avenue's reflection or atop the crane.".to_string(),
    });
    en_pack.dialogues.insert("dlg-3".to_string(), LocalizedDialogue {
        speaker: Some("Shiori".to_string()),
        text: "Constellations shimmer in the still water even though it's noon overhead. The sky projector forgot to mask the reflection.".to_string(),
    });
    en_pack.dialogues.insert("dlg-4".to_string(), LocalizedDialogue {
        speaker: Some("Shiori".to_string()),
        text: "The breaker atop the crane unsealed the dome. For the first time in twenty years, real stars rose above the sunken city.".to_string(),
    });
    en_pack.dialogues.insert("dlg-5".to_string(), LocalizedDialogue {
        speaker: None,
        text: "You left the dome untouched. Let the upper towers keep dreaming of an endless, cloudless summer.".to_string(),
    });

    en_pack.choices.insert("e-check-water".to_string(), LocalizedChoice {
        label: "Descend to the flooded avenue".to_string(),
        hint: Some("Inspect the reflection in the water".to_string()),
    });
    en_pack.choices.insert("e-open-dome".to_string(), LocalizedChoice {
        label: "Climb the crane jib and shut down the dome".to_string(),
        hint: Some("Unlocked after inspecting the avenue".to_string()),
    });
    en_pack.choices.insert("e-keep-summer".to_string(), LocalizedChoice {
        label: "Leave the mechanism alone and preserve summer".to_string(),
        hint: None,
    });

    let mut locales = BTreeMap::new();
    locales.insert("en".to_string(), en_pack);

    let graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "rooftop".to_string(),
        render_mode: RenderMode::VisualNovel,
        variables: vars,
        nodes,
        edges,
        locales,
        ..Default::default()
    };
    let report = validate_graph(&graph);
    repo.upsert_chapter(UpsertChapterParams {
        id: Uuid::new_v4(),
        project_id,
        slug: "ch-1".to_string(),
        title: "Глава 1. Синева на кончиках пальцев".to_string(),
        chapter_number: 1,
        volume_number: 1,
        story_graph: graph,
        validation_report: report,
        release_status: "published".to_string(),
        publish_at: None,
        preview_token: "beta_paradise_ch1".to_string(),
        is_published: true,
    })
    .await
    .map_err(|e| e.to_string())?;

    repo.get_project_by_slug("azure-dome")
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "missing seeded project".to_string())
}

async fn seed_atrium_of_wind(
    repo: &dyn ProjectRepository,
    storage: &dyn StorageBackend,
    author: &UserPublic,
    cfg: PipelineConfig,
) -> Result<crate::repo::ProjectRecord, String> {
    let project_id = Uuid::new_v4();
    repo.create_project(CreateProjectParams {
        id: project_id,
        slug: "atrium-of-wind".to_string(),
        title: "Атриум Ветров".to_string(),
        subtitle: "Вертикальная манхва о прыжке сквозь облачный замок".to_string(),
        synopsis: "На вершине стеклянной ротонды живёт девушка, не видевшая земли. Один шаг с каменного карниза превращается в долгий полёт к огням нижнего города.".to_string(),
        author_id: Some(author.id),
        author_username: author.username.clone(),
        author_name: author.display_name.clone(),
        primary_format: RenderMode::ManhwaScroll,
        theme_preset: "wind-atrium".to_string(),
        release_status: "ongoing".to_string(),
        age_rating: "0+".to_string(),
        estimated_minutes: 8,
        tags: vec![
            "Фэнтези".to_string(),
            "Приключения".to_string(),
            "Атмосфера".to_string(),
        ],
        content_warnings: Vec::new(),
        cover_url: None,
        cover_thumbhash: None,
        is_featured: false,
        is_published: true,
    })
    .await
    .map_err(|e| e.to_string())?;

    let top_art = load_seed_file("manhwa-top");
    let strip = generate_extended_manhwa_strip(top_art.as_ref(), 1080, 5400);
    let strip_manifest = process_and_store_demo_image(
        repo,
        storage,
        project_id,
        "atrium_webtoon.png",
        strip,
        cfg,
    )
    .await?;

    let (cover_url, cover_thumbhash) = cover_from_manifest(&strip_manifest);
    repo.set_project_cover(project_id, cover_url, cover_thumbhash)
        .await
        .map_err(|e| e.to_string())?;

    let mut vars = BTreeMap::new();
    vars.insert(
        "wind_awakened".to_string(),
        VariableDef {
            initial: StateValue::Int(0),
            description: None,
        },
    );

    let strip_node = SceneNode {
        id: "strip-main".to_string(),
        title: "Эпизод 1. Шаг с карниза".to_string(),
        kind: NodeKind::Scene,
        group: Some("Эпизод 1".to_string()),
        render_mode_override: None,
        scene_effect: None,
        achievement: None,
        is_teaser: true,
        teaser_caption: Some("Один шаг с каменного карниза стеклянной ротонды — и ветер сам подхватывает ленты платья.".to_string()),
        editor_pos: EditorPosition { x: 80.0, y: 140.0 },
        dimensions: Some(Dimensions {
            width: strip_manifest.total_width,
            height: strip_manifest.total_height,
        }),
        layers: vec![
            tiled_layer("strip-tiles", 0, &strip_manifest),
            Layer {
                id: "cap-top".to_string(),
                z_index: 2,
                visible_if: None,
                content: LayerContent::Dialogue {
                    speaker: None,
                    text: "В верхнем атриуме никогда не стихает ветер. Стоит отпустить перила — и небо само подхватит ленты платья.".to_string(),
                    style: DialogueStyle::NarrationBox,
                    anchor_x: 0.5,
                    anchor_y: 0.28,
                    typing_speed_cps: None,
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                },
            },
            Layer {
                id: "cap-mid".to_string(),
                z_index: 2,
                visible_if: Some(Condition::compare(
                    "wind_awakened",
                    CompareOp::Gte,
                    StateValue::Int(1),
                )),
                content: LayerContent::Dialogue {
                    speaker: None,
                    text: "Под облачной пеленой зажигаются тысячи тёплых окон нижнего города.".to_string(),
                    style: DialogueStyle::NarrationBox,
                    anchor_x: 0.5,
                    anchor_y: 0.72,
                    typing_speed_cps: None,
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                },
            },
        ],
        on_enter_actions: Vec::new(),
        viewport_triggers: vec![ViewportTrigger {
            id: "trig-clouds-45".to_string(),
            scroll_progress: 0.45,
            once: true,
            condition: None,
            effect: TriggerEffect::MutateState {
                actions: vec![StateAction::Set {
                    var: "wind_awakened".to_string(),
                    value: StateValue::Int(1),
                }],
            },
        }],
        ..Default::default()
    };

    let epilogue_node = SceneNode {
        id: "atrium-end".to_string(),
        title: "Огни башен".to_string(),
        kind: NodeKind::Ending,
        group: Some("Эпизод 1".to_string()),
        render_mode_override: None,
        scene_effect: Some(SceneEffect::Crossfade),
        achievement: Some(NodeAchievement {
            id: "wind-atrium-step".to_string(),
            title: "Дыхание верхнего атриума".to_string(),
            description: "Доскроллить вертикальную полосу до огней нижнего города.".to_string(),
            icon: "wind".to_string(),
            is_secret: false,
        }),
        is_teaser: false,
        teaser_caption: None,
        editor_pos: EditorPosition { x: 460.0, y: 140.0 },
        dimensions: Some(Dimensions {
            width: 1080,
            height: 720,
        }),
        layers: vec![Layer {
            id: "end-msg".to_string(),
            z_index: 1,
            visible_if: None,
            content: LayerContent::Dialogue {
                speaker: None,
                text: "Конец первого эпизода «Атриума Ветров».".to_string(),
                style: DialogueStyle::NovelBox,
                anchor_x: 0.5,
                anchor_y: 0.5,
                typing_speed_cps: Some(45),
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
            },
        }],
        on_enter_actions: Vec::new(),
        viewport_triggers: Vec::new(),
                ..Default::default()
    };

    let graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "strip-main".to_string(),
        render_mode: RenderMode::ManhwaScroll,
        variables: vars,
        nodes: vec![strip_node, epilogue_node],
        edges: vec![StoryEdge {
            id: "e-strip-end".to_string(),
            from: "strip-main".to_string(),
            to: "atrium-end".to_string(),
            trigger: EdgeTrigger::Next,
            condition: None,
            actions: Vec::new(),
            priority: 0,
                hotspot: None,
        }],
        locales: BTreeMap::new(),
        ..Default::default()
    };
    let report = validate_graph(&graph);
    repo.upsert_chapter(UpsertChapterParams {
        id: Uuid::new_v4(),
        project_id,
        slug: "ch-1".to_string(),
        title: "Эпизод 1. Небесная ротонда".to_string(),
        chapter_number: 1,
        volume_number: 1,
        story_graph: graph,
        validation_report: report,
        release_status: "published".to_string(),
        publish_at: None,
        preview_token: "beta_atrium_ch1".to_string(),
        is_published: true,
    })
    .await
    .map_err(|e| e.to_string())?;

    repo.get_project_by_slug("atrium-of-wind")
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "missing atrium project".to_string())
}

async fn seed_quiet_grove(
    repo: &dyn ProjectRepository,
    storage: &dyn StorageBackend,
    author: &UserPublic,
    cfg: PipelineConfig,
) -> Result<crate::repo::ProjectRecord, String> {
    let project_id = Uuid::new_v4();
    let scene_cfg = PipelineConfig {
        max_tile_height: 1400,
        ..cfg
    };

    repo.create_project(CreateProjectParams {
        id: project_id,
        slug: "quiet-grove-reverie".to_string(),
        title: "Дрёма Тихой Рощи".to_string(),
        subtitle: "Мистическая новелла у забытых врат синтоистского леса".to_string(),
        synopsis: "Ночной бумажный фонарь догорает у замшелых врат тории. Собери свет лесных светлячков, чтобы отворить древнее святилище до рассвета.".to_string(),
        author_id: Some(author.id),
        author_username: author.username.clone(),
        author_name: author.display_name.clone(),
        primary_format: RenderMode::VisualNovel,
        theme_preset: "quiet-grove".to_string(),
        release_status: "completed".to_string(),
        age_rating: "12+".to_string(),
        estimated_minutes: 25,
        tags: vec![
            "Мистика".to_string(),
            "Фольклор".to_string(),
            "Повседневность".to_string(),
        ],
        content_warnings: Vec::new(),
        cover_url: None,
        cover_thumbhash: None,
        is_featured: false,
        is_published: true,
    })
    .await
    .map_err(|e| e.to_string())?;

    let grove_audio = store_demo_audio(
        repo,
        storage,
        project_id,
        "forest_shrine_ambient.wav",
        synthesize_wav_loop(&[220.0, 293.66, 329.63, 440.0], 4.0, false),
    )
    .await?;

    let gate_img =
        load_seed_file("grove-1").unwrap_or_else(|| generate_quiet_grove_scene(0, 1280, 720));
    let bg_gate = process_and_store_demo_image(
        repo,
        storage,
        project_id,
        "grove_gate.jpg",
        gate_img,
        scene_cfg.clone(),
    )
    .await?;
    let bg_clearing = process_and_store_demo_image(
        repo,
        storage,
        project_id,
        "grove_clearing.png",
        generate_quiet_grove_scene(1, 1280, 720),
        scene_cfg.clone(),
    )
    .await?;
    let bg_sanctum = process_and_store_demo_image(
        repo,
        storage,
        project_id,
        "grove_sanctum.png",
        generate_quiet_grove_scene(2, 1280, 720),
        scene_cfg,
    )
    .await?;

    let (cover_url, cover_thumbhash) = cover_from_manifest(&bg_gate);
    repo.set_project_cover(project_id, cover_url, cover_thumbhash)
        .await
        .map_err(|e| e.to_string())?;

    let mut vars = BTreeMap::new();
    vars.insert(
        "lantern_charge".to_string(),
        VariableDef {
            initial: StateValue::Int(2),
            description: Some("Свет фонаря".to_string()),
        },
    );
    vars.insert(
        "trusted_spirit".to_string(),
        VariableDef {
            initial: StateValue::Bool(false),
            description: Some("Благословение алтаря".to_string()),
        },
    );

    let nodes = vec![
        SceneNode {
            id: "shrine-gate".to_string(),
            title: "Врата Тории".to_string(),
            kind: NodeKind::Scene,
            group: Some("Лесная тропа".to_string()),
            render_mode_override: None,
            scene_effect: None,
            achievement: None,
            is_teaser: false,
            teaser_caption: None,
            editor_pos: EditorPosition { x: 60.0, y: 180.0 },
            dimensions: Some(Dimensions { width: 1280, height: 720 }),
            layers: vec![
                tiled_layer("bg-gate", 0, &bg_gate),
                Layer {
                    id: "aud-grove".to_string(),
                    z_index: 1,
                    visible_if: None,
                    content: LayerContent::Audio {
                        url: grove_audio,
                        channel: AudioChannel::Ambient,
                        volume: 0.6,
                        crossfade_ms: 800,
                        loop_track: true,
                        action: None,
                        start_sec: None,
                        end_sec: None,
                    },
                },
                Layer {
                    id: "dlg-gate".to_string(),
                    z_index: 2,
                    visible_if: None,
                    content: LayerContent::Dialogue {
                        speaker: Some("Голос у ступеней".to_string()),
                        text: "Каменные ступени ведут в чащу кедров. Твой бумажный фонарь почти погас — выбирай тропу осторожно.".to_string(),
                        style: DialogueStyle::NovelBox,
                        anchor_x: 0.5,
                        anchor_y: 0.84,
                        typing_speed_cps: Some(46),
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                    },
                },
            ],
            on_enter_actions: Vec::new(),
            viewport_triggers: Vec::new(),
                ..Default::default()
        },
        SceneNode {
            id: "spirit-clearing".to_string(),
            title: "Поляна Светлячков".to_string(),
            kind: NodeKind::ChoiceHub,
            group: Some("Лесная тропа".to_string()),
            render_mode_override: None,
            scene_effect: None,
            achievement: None,
            is_teaser: true,
            teaser_caption: Some("Среди корней мерцает замшелый алтарь, а чуть дальше темнеют запечатанные врата святилища.".to_string()),
            editor_pos: EditorPosition { x: 420.0, y: 180.0 },
            dimensions: Some(Dimensions { width: 1280, height: 720 }),
            layers: vec![
                tiled_layer("bg-hub", 0, &bg_clearing),
                Layer {
                    id: "dlg-hub".to_string(),
                    z_index: 2,
                    visible_if: None,
                    content: LayerContent::Dialogue {
                        speaker: None,
                        text: "Среди корней мерцает замшелый алтарь, а чуть дальше темнеют запечатанные врата.".to_string(),
                        style: DialogueStyle::NovelBox,
                        anchor_x: 0.5,
                        anchor_y: 0.84,
                        typing_speed_cps: Some(48),
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                    },
                },
            ],
            on_enter_actions: Vec::new(),
            viewport_triggers: Vec::new(),
                ..Default::default()
        },
        SceneNode {
            id: "moss-altar".to_string(),
            title: "Замшелый алтарь".to_string(),
            kind: NodeKind::Checkpoint,
            group: Some("Алтарь".to_string()),
            render_mode_override: None,
            scene_effect: None,
            achievement: None,
            is_teaser: false,
            teaser_caption: None,
            editor_pos: EditorPosition { x: 420.0, y: 430.0 },
            dimensions: Some(Dimensions { width: 1280, height: 720 }),
            layers: vec![
                tiled_layer("bg-altar", 0, &bg_clearing),
                Layer {
                    id: "dlg-altar".to_string(),
                    z_index: 2,
                    visible_if: None,
                    content: LayerContent::Dialogue {
                        speaker: Some("Шёпот леса".to_string()),
                        text: "Рой золотых светлячков опускается в фонарь. Пламя разгорается с новой силой.".to_string(),
                        style: DialogueStyle::NovelBox,
                        anchor_x: 0.5,
                        anchor_y: 0.84,
                        typing_speed_cps: Some(46),
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                    },
                },
            ],
            on_enter_actions: vec![
                StateAction::Add {
                    var: "lantern_charge".to_string(),
                    delta: 2,
                },
                StateAction::Set {
                    var: "trusted_spirit".to_string(),
                    value: StateValue::Bool(true),
                },
            ],
            viewport_triggers: Vec::new(),
                ..Default::default()
        },
        SceneNode {
            id: "ending-sanctum".to_string(),
            title: "Финал I: Сердце Святилища".to_string(),
            kind: NodeKind::Ending,
            group: Some("Финалы".to_string()),
            render_mode_override: None,
            scene_effect: None,
            achievement: None,
            is_teaser: true,
            teaser_caption: Some("Древняя печать рассыпается искрами — открывается внутренний сад ночного святилища.".to_string()),
            editor_pos: EditorPosition { x: 800.0, y: 90.0 },
            dimensions: Some(Dimensions { width: 1280, height: 720 }),
            layers: vec![
                tiled_layer("bg-sanctum", 0, &bg_sanctum),
                Layer {
                    id: "dlg-end1".to_string(),
                    z_index: 2,
                    visible_if: None,
                    content: LayerContent::Dialogue {
                        speaker: Some("Хранитель".to_string()),
                        text: "Древняя печать рассыпается искрами. Перед тобой открывается внутренний сад святилища.".to_string(),
                        style: DialogueStyle::NovelBox,
                        anchor_x: 0.5,
                        anchor_y: 0.84,
                        typing_speed_cps: Some(42),
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                    },
                },
            ],
            on_enter_actions: Vec::new(),
            viewport_triggers: Vec::new(),
                ..Default::default()
        },
        SceneNode {
            id: "ending-mist".to_string(),
            title: "Финал II: Тропа Тумана".to_string(),
            kind: NodeKind::Ending,
            group: Some("Финалы".to_string()),
            render_mode_override: None,
            scene_effect: None,
            achievement: None,
            is_teaser: false,
            teaser_caption: None,
            editor_pos: EditorPosition { x: 800.0, y: 310.0 },
            dimensions: Some(Dimensions { width: 1280, height: 720 }),
            layers: vec![
                tiled_layer("bg-mist", 0, &bg_gate),
                Layer {
                    id: "dlg-end2".to_string(),
                    z_index: 2,
                    visible_if: None,
                    content: LayerContent::Dialogue {
                        speaker: None,
                        text: "Утренний туман возвращает тебя к каменным ступеням у входа в лес.".to_string(),
                        style: DialogueStyle::NovelBox,
                        anchor_x: 0.5,
                        anchor_y: 0.84,
                        typing_speed_cps: Some(42),
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                    },
                },
            ],
            on_enter_actions: Vec::new(),
            viewport_triggers: Vec::new(),
                ..Default::default()
        },
    ];

    let edges = vec![
        StoryEdge {
            id: "e-gate-hub".to_string(),
            from: "shrine-gate".to_string(),
            to: "spirit-clearing".to_string(),
            trigger: EdgeTrigger::Next,
            condition: None,
            actions: Vec::new(),
            priority: 0,
                hotspot: None,
        },
        StoryEdge {
            id: "c-inspect-altar".to_string(),
            from: "spirit-clearing".to_string(),
            to: "moss-altar".to_string(),
            trigger: EdgeTrigger::Choice {
                label: "Осмотреть замшелый алтарь".to_string(),
                hint: Some("Наполнить фонарь светом".to_string()),
            },
            condition: Some(Condition::compare(
                "trusted_spirit",
                CompareOp::Eq,
                StateValue::Bool(false),
            )),
            actions: Vec::new(),
            priority: 10,
                hotspot: None,
        },
        StoryEdge {
            id: "e-altar-back".to_string(),
            from: "moss-altar".to_string(),
            to: "spirit-clearing".to_string(),
            trigger: EdgeTrigger::Next,
            condition: None,
            actions: Vec::new(),
            priority: 0,
                hotspot: None,
        },
        StoryEdge {
            id: "c-open-sanctum".to_string(),
            from: "spirit-clearing".to_string(),
            to: "ending-sanctum".to_string(),
            trigger: EdgeTrigger::Choice {
                label: "Поднести яркий фонарь к печати".to_string(),
                hint: Some("Нужен полный свет фонаря".to_string()),
            },
            condition: Some(Condition::compare(
                "lantern_charge",
                CompareOp::Gte,
                StateValue::Int(4),
            )),
            actions: Vec::new(),
            priority: 20,
                hotspot: None,
        },
        StoryEdge {
            id: "c-leave-mist".to_string(),
            from: "spirit-clearing".to_string(),
            to: "ending-mist".to_string(),
            trigger: EdgeTrigger::Choice {
                label: "Вернуться по туманной тропе".to_string(),
                hint: None,
            },
            condition: None,
            actions: Vec::new(),
            priority: 1,
                hotspot: None,
        },
    ];

    let graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "shrine-gate".to_string(),
        render_mode: RenderMode::VisualNovel,
        variables: vars,
        nodes,
        edges,
        locales: BTreeMap::new(),
        ..Default::default()
    };
    let report = validate_graph(&graph);
    repo.upsert_chapter(UpsertChapterParams {
        id: Uuid::new_v4(),
        project_id,
        slug: "ch-1".to_string(),
        title: "Акт I. Ступени в чащу".to_string(),
        chapter_number: 1,
        volume_number: 1,
        story_graph: graph,
        validation_report: report,
        release_status: "published".to_string(),
        publish_at: None,
        preview_token: "beta_grove_ch1".to_string(),
        is_published: true,
    })
    .await
    .map_err(|e| e.to_string())?;

    repo.get_project_by_slug("quiet-grove-reverie")
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "missing grove project".to_string())
}

async fn seed_crimson_dawn(
    repo: &dyn ProjectRepository,
    storage: &dyn StorageBackend,
    author: &UserPublic,
    cfg: PipelineConfig,
) -> Result<crate::repo::ProjectRecord, String> {
    let project_id = Uuid::new_v4();
    let manga_cfg = PipelineConfig {
        max_tile_height: 1400,
        ..cfg
    };

    repo.create_project(CreateProjectParams {
        id: project_id,
        slug: "crimson-dawn-manga".to_string(),
        title: "Рассвет Багровой Луны".to_string(),
        subtitle: "Черно-белая манга о смотрителе штормового маяка".to_string(),
        synopsis: "В ночь полного лунного затмения старый механизм линзы заклинивает. У смотрителя Кая остаётся четыре минуты до того, как корабли войдут на рифы.".to_string(),
        author_id: Some(author.id),
        author_username: author.username.clone(),
        author_name: author.display_name.clone(),
        primary_format: RenderMode::MangaPagedRtl,
        theme_preset: "midnight-berry".to_string(),
        release_status: "oneshot".to_string(),
        age_rating: "16+".to_string(),
        estimated_minutes: 5,
        tags: vec![
            "Экшен".to_string(),
            "Драма".to_string(),
            "Трагедия".to_string(),
        ],
        content_warnings: vec!["Громкие звуки".to_string(), "Шторм и стихия".to_string()],
        cover_url: None,
        cover_thumbhash: None,
        is_featured: false,
        is_published: true,
    })
    .await
    .map_err(|e| e.to_string())?;

    let mut manifests = Vec::with_capacity(4);
    for page in 1..=4_u32 {
        let img = load_seed_file(&format!("manga-{page}"))
            .unwrap_or_else(|| generate_midnight_berry_page(page, 900, 1280));
        let m = process_and_store_demo_image(
            repo,
            storage,
            project_id,
            &format!("crimson_dawn_p{page}.png"),
            img,
            manga_cfg.clone(),
        )
        .await?;
        manifests.push(m);
    }

    let (cover_url, cover_thumbhash) = cover_from_manifest(&manifests[2]);
    repo.set_project_cover(project_id, cover_url, cover_thumbhash)
        .await
        .map_err(|e| e.to_string())?;

    let dialogues = [
        ("Стр. 01 · Утёс", Some("Кай"), "Тень затмения закрывает луну быстрее, чем рассчитывали.", DialogueStyle::NarrationBox, 0.30, 0.16),
        ("Стр. 02 · Шестерни", Some("Кай"), "Цепь привода замёрзла! Придётся провернуть линзу вручную!", DialogueStyle::SpeechBubble, 0.66, 0.62),
        ("Стр. 03 · Вспышка", None, "ДЗЗЗНЬ — ЛУЧ ПРОБИВАЕТ ШТОРМ!", DialogueStyle::SfxText, 0.48, 0.44),
        ("Стр. 04 · Тихое утро", Some("Кай"), "Огни судов повернули в обход скал. Успели.", DialogueStyle::SpeechBubble, 0.34, 0.20),
    ];

    let mut nodes = Vec::new();
    let mut edges = Vec::new();
    for (idx, m) in manifests.iter().enumerate() {
        let id = format!("page-{}", idx + 1);
        let (title, speaker, text, style, ax, ay) = dialogues[idx];
        nodes.push(SceneNode {
            id: id.clone(),
            title: title.to_string(),
            kind: if idx == 3 {
                NodeKind::Ending
            } else {
                NodeKind::Scene
            },
            group: Some("Ваншот".to_string()),
            render_mode_override: None,
            scene_effect: None,
            achievement: None,
            is_teaser: idx <= 1,
            teaser_caption: if idx == 0 {
                Some("Тень лунного затмения закрывает штормовой маяк — остаётся четыре минуты до рифов.".to_string())
            } else if idx == 1 {
                Some("Цепь привода замёрзла! Смотритель Кай проворачивает гигантскую линзу вручную.".to_string())
            } else {
                None
            },
            editor_pos: EditorPosition {
                x: (idx as f64) * 330.0,
                y: 120.0,
            },
            dimensions: Some(Dimensions {
                width: m.total_width,
                height: m.total_height,
            }),
            layers: vec![
                tiled_layer("art", 0, m),
                Layer {
                    id: "bubble-1".to_string(),
                    z_index: 2,
                    visible_if: None,
                    content: LayerContent::Dialogue {
                        speaker: speaker.map(|s| s.to_string()),
                        text: text.to_string(),
                        style,
                        anchor_x: ax,
                        anchor_y: ay,
                        typing_speed_cps: None,
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                    },
                },
            ],
            on_enter_actions: Vec::new(),
            viewport_triggers: Vec::new(),
                ..Default::default()
        });

        if idx < 3 {
            edges.push(StoryEdge {
                id: format!("e-p{}", idx + 1),
                from: id,
                to: format!("page-{}", idx + 2),
                trigger: EdgeTrigger::Next,
                condition: None,
                actions: Vec::new(),
                priority: 0,
                hotspot: None,
            });
        }
    }

    let graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "page-1".to_string(),
        render_mode: RenderMode::MangaPagedRtl,
        variables: BTreeMap::new(),
        nodes,
        edges,
        locales: BTreeMap::new(),
        ..Default::default()
    };
    let report = validate_graph(&graph);
    repo.upsert_chapter(UpsertChapterParams {
        id: Uuid::new_v4(),
        project_id,
        slug: "ch-1".to_string(),
        title: "Глава 1. Четыре минуты до рифов".to_string(),
        chapter_number: 1,
        volume_number: 1,
        story_graph: graph,
        validation_report: report,
        release_status: "published".to_string(),
        publish_at: None,
        preview_token: "beta_crimson_ch1".to_string(),
        is_published: true,
    })
    .await
    .map_err(|e| e.to_string())?;

    repo.get_project_by_slug("crimson-dawn-manga")
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "missing crimson project".to_string())
}

async fn seed_koma_protocol(
    repo: &dyn ProjectRepository,
    storage: &dyn StorageBackend,
    author: &UserPublic,
    cfg: PipelineConfig,
) -> Result<crate::repo::ProjectRecord, String> {
    let project_id = Uuid::new_v4();
    let sq_cfg = PipelineConfig {
        max_tile_height: 1400,
        ..cfg
    };

    repo.create_project(CreateProjectParams {
        id: project_id,
        slug: "koma-protocol".to_string(),
        title: "Протокол KOMA".to_string(),
        subtitle: "Нео-нуар комикс с интерактивными развилками в кадре".to_string(),
        synopsis: "В полночный час городской архив фиксирует чужое воспоминание. Решай прямо внутри кадра: стереть след или войти в чужую память.".to_string(),
        author_id: Some(author.id),
        author_username: author.username.clone(),
        author_name: author.display_name.clone(),
        primary_format: RenderMode::HybridComic,
        theme_preset: "midnight-berry".to_string(),
        release_status: "ongoing".to_string(),
        age_rating: "18+".to_string(),
        estimated_minutes: 45,
        tags: vec![
            "Киберпанк".to_string(),
            "Детектив".to_string(),
            "Хоррор".to_string(),
        ],
        content_warnings: vec![
            "Жестокость".to_string(),
            "Психологическое давление".to_string(),
        ],
        cover_url: None,
        cover_thumbhash: None,
        is_featured: false,
        is_published: true,
    })
    .await
    .map_err(|e| e.to_string())?;

    let m1 = process_and_store_demo_image(
        repo,
        storage,
        project_id,
        "protocol_1.png",
        load_seed_file("protocol-1").unwrap_or_else(|| generate_protocol_graphic_panel(0, 1080, 1080)),
        sq_cfg.clone(),
    )
    .await?;
    let m2 = process_and_store_demo_image(
        repo,
        storage,
        project_id,
        "protocol_2.png",
        load_seed_file("protocol-2").unwrap_or_else(|| generate_protocol_graphic_panel(1, 1080, 1080)),
        sq_cfg,
    )
    .await?;

    let (cover_url, cover_thumbhash) = cover_from_manifest(&m1);
    repo.set_project_cover(project_id, cover_url, cover_thumbhash)
        .await
        .map_err(|e| e.to_string())?;

    let mut vars = BTreeMap::new();
    vars.insert(
        "dive_accepted".to_string(),
        VariableDef {
            initial: StateValue::Bool(false),
            description: None,
        },
    );

    let graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "panel-intro".to_string(),
        render_mode: RenderMode::HybridComic,
        variables: vars,
        nodes: vec![
            SceneNode {
                id: "panel-intro".to_string(),
                title: "Кадр 01 · Контакт".to_string(),
                kind: NodeKind::ChoiceHub,
                group: Some("Сектор 07".to_string()),
                render_mode_override: None,
                scene_effect: None,
                achievement: None,
                is_teaser: false,
                teaser_caption: None,
                editor_pos: EditorPosition { x: 80.0, y: 160.0 },
                dimensions: Some(Dimensions { width: 1080, height: 1080 }),
                layers: vec![
                    tiled_layer("panel-art-1", 0, &m1),
                    Layer {
                        id: "panel-balloon".to_string(),
                        z_index: 2,
                        visible_if: None,
                        content: LayerContent::Dialogue {
                            speaker: Some("Рэй".to_string()),
                            text: "В радужке застыл силуэт седьмого сектора. Погружаемся в запись или закрываем контур?".to_string(),
                            style: DialogueStyle::SpeechBubble,
                            anchor_x: 0.34,
                            anchor_y: 0.18,
                            typing_speed_cps: None,
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                        },
                    },
                ],
                on_enter_actions: Vec::new(),
                viewport_triggers: Vec::new(),
                ..Default::default()
            },
            SceneNode {
                id: "node-dive".to_string(),
                title: "Финал I · Глубокая память".to_string(),
                kind: NodeKind::Ending,
                group: Some("Сектор 07".to_string()),
                render_mode_override: Some(RenderMode::VisualNovel),
                scene_effect: Some(SceneEffect::ZoomIn),
                achievement: Some(NodeAchievement {
                    id: "sector-07-dive".to_string(),
                    title: "Погружение в Сектор 07".to_string(),
                    description: "Пройти сквозь зеркальную радужку и найти стёртый из карт город.".to_string(),
                    icon: "eye".to_string(),
                    is_secret: true,
                }),
                is_teaser: true,
                teaser_caption: Some("За зеркальной стеной ночного архива обнаружен целый город, стёртый со всех карт.".to_string()),
                editor_pos: EditorPosition { x: 460.0, y: 70.0 },
                dimensions: Some(Dimensions { width: 1080, height: 1080 }),
                layers: vec![
                    tiled_layer("panel-art-2", 0, &m2),
                    Layer {
                        id: "sync-box".to_string(),
                        z_index: 2,
                        visible_if: None,
                        content: LayerContent::Dialogue {
                            speaker: Some("Рэй".to_string()),
                            text: "Контур открыт. За зеркальной стеной архива обнаружился целый город, стёртый из карт.".to_string(),
                            style: DialogueStyle::NovelBox,
                            anchor_x: 0.5,
                            anchor_y: 0.84,
                            typing_speed_cps: Some(46),
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                        },
                    },
                ],
                on_enter_actions: Vec::new(),
                viewport_triggers: Vec::new(),
                ..Default::default()
            },
            SceneNode {
                id: "ending-seal".to_string(),
                title: "Финал II · Протокол тишины".to_string(),
                kind: NodeKind::Ending,
                group: Some("Сектор 07".to_string()),
                render_mode_override: None,
                scene_effect: None,
                achievement: None,
                is_teaser: false,
                teaser_caption: None,
                editor_pos: EditorPosition { x: 460.0, y: 290.0 },
                dimensions: Some(Dimensions { width: 1080, height: 1080 }),
                layers: vec![
                    tiled_layer("panel-art-3", 0, &m1),
                    Layer {
                        id: "sig-box".to_string(),
                        z_index: 2,
                        visible_if: None,
                        content: LayerContent::Dialogue {
                            speaker: None,
                            text: "Запись опечатана. Ночной эфир снова чист.".to_string(),
                            style: DialogueStyle::NarrationBox,
                            anchor_x: 0.5,
                            anchor_y: 0.82,
                            typing_speed_cps: None,
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                        },
                    },
                ],
                on_enter_actions: Vec::new(),
                viewport_triggers: Vec::new(),
                ..Default::default()
            },
        ],
        edges: vec![
            StoryEdge {
                id: "c-dive".to_string(),
                from: "panel-intro".to_string(),
                to: "node-dive".to_string(),
                trigger: EdgeTrigger::Choice {
                    label: "Погрузиться в чужое воспоминание".to_string(),
                    hint: None,
                },
                condition: None,
                actions: vec![StateAction::Set {
                    var: "dive_accepted".to_string(),
                    value: StateValue::Bool(true),
                }],
                priority: 10,
                hotspot: None,
            },
            StoryEdge {
                id: "c-seal".to_string(),
                from: "panel-intro".to_string(),
                to: "ending-seal".to_string(),
                trigger: EdgeTrigger::Choice {
                    label: "Опечатать сектор и выйти".to_string(),
                    hint: None,
                },
                condition: None,
                actions: Vec::new(),
                priority: 5,
                hotspot: None,
            },
        ],
        locales: BTreeMap::new(),
        ..Default::default()
    };

    let report = validate_graph(&graph);
    repo.upsert_chapter(UpsertChapterParams {
        id: Uuid::new_v4(),
        project_id,
        slug: "ch-1".to_string(),
        title: "Выпуск 01. Зеркало радужки".to_string(),
        chapter_number: 1,
        volume_number: 1,
        story_graph: graph,
        validation_report: report,
        release_status: "published".to_string(),
        publish_at: None,
        preview_token: "beta_protocol_ch1".to_string(),
        is_published: true,
    })
    .await
    .map_err(|e| e.to_string())?;

    repo.get_project_by_slug("koma-protocol")
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "missing protocol project".to_string())
}


async fn seed_jams_and_collabs(
    repo: &dyn ProjectRepository,
    pool: &crate::repo::DbPool,
    demo_pw: &str,
    aira: &UserPublic,
    studio_admin: &UserPublic,
    p1: &crate::repo::ProjectRecord,
    p2: &crate::repo::ProjectRecord,
    p3: &crate::repo::ProjectRecord,
    p4: &crate::repo::ProjectRecord,
    p5: &crate::repo::ProjectRecord,
) -> Result<(), String> {
    let dima = db_auth::create_user(
        pool,
        Uuid::new_v4(),
        "dima_script",
        "dima@koma.app",
        Some(demo_pw),
        "Дмитрий Волков",
        "Сценарист камерной фантастики, триллеров и нелинейных детективов. Пишу раскадровки постранично под мангу и вебтун.",
        p4.cover_url.as_deref(),
        p1.cover_url.as_deref(),
        &SocialLinks {
            telegram: Some("https://t.me/dima_script_room".to_string()),
            boosty: Some("https://boosty.to/dima_script".to_string()),
            ..SocialLinks::default()
        },
        false,
    )
    .await
    .map_err(|e| e.to_string())?;

    let rin = db_auth::create_user(
        pool,
        Uuid::new_v4(),
        "rin_ink",
        "rin@koma.app",
        Some(demo_pw),
        "Рин Ковалёва",
        "Лайн-художница и колорист сёнен-манги и вертикальных вебтунов. Люблю динамичные ракурсы, тушь и контровой свет.",
        p2.cover_url.as_deref(),
        p3.cover_url.as_deref(),
        &SocialLinks {
            telegram: Some("https://t.me/rin_ink_sketch".to_string()),
            kofi: Some("https://ko-fi.com/rin_ink".to_string()),
            ..SocialLinks::default()
        },
        false,
    )
    .await
    .map_err(|e| e.to_string())?;

    let now = Utc::now();

    // 1. Active Jam (itch.io style oneshot jam)
    let _ = db_incubator::create_comic_jam(
        pool,
        CreateJamInput {
            slug: "winter-oneshot-jam-04".to_string(),
            title: "Зимний Ваншот-Джем #04".to_string(),
            theme: "Сигнал с обратной стороны купола".to_string(),
            tagline: "Законченная история на 8–14 страниц или короткая новелла за 14 дней".to_string(),
            description: "Никаких заброшенных сериалов на 200 глав: соберите целостный ваншот с яркой завязкой и точкой в финале. Можно участвовать в одиночку или в паре сценарист + художник с доски коллабораций.".to_string(),
            rules_summary: "Оригинальная работа на русском языке · объём 8–14 страниц (или до 15 минут чтения) · обязательно завершённый финал.".to_string(),
            status: "active".to_string(),
            page_limit_min: 8,
            page_limit_max: 14,
            allowed_formats: vec![
                RenderMode::MangaPagedRtl,
                RenderMode::ManhwaScroll,
                RenderMode::VisualNovel,
                RenderMode::HybridComic,
            ],
            prize_pool: "Закреп на главной витрине KOMA на 14 дней + разбор редакции + значок финалиста в профиль".to_string(),
            starts_at: now - Duration::days(3),
            ends_at: now + Duration::days(11),
            host_username: studio_admin.username.clone(),
        },
    )
    .await
    .map_err(|e| e.to_string())?;

    // Selective Jam Submissions: only 2 entries in active jam + 1 winner in archive (so 3/5 catalog works carry jam badges, keeping the badge special!)
    let _ = db_incubator::submit_project_to_jam(
        pool,
        "winter-oneshot-jam-04",
        p4.id,
        studio_admin.id,
        "Динамичный 4-страничный чёрно-белый ваншот о смотрителе штормового маяка.",
        24,
        false,
    )
    .await;
    let _ = db_incubator::submit_project_to_jam(
        pool,
        "winter-oneshot-jam-04",
        p2.id,
        aira.id,
        "Вертикальный вебтун-эпизод в один непрерывный пролёт сквозь облачную ротонду.",
        19,
        false,
    )
    .await;

    // 2. Completed Jam with Winner
    let _ = db_incubator::create_comic_jam(
        pool,
        CreateJamInput {
            slug: "autumn-noir-sprint-03".to_string(),
            title: "Осенний Мистик-Спринт #03".to_string(),
            theme: "Огни у ночных ступеней".to_string(),
            tagline: "Десятидневный марафон мистических и атмосферных коротких историй".to_string(),
            description: "Архив завершённого осеннего джема: все работы доведены до финала и доступны для чтения целиком за один вечер.".to_string(),
            rules_summary: "Законченный мистический или камерный сюжет · до 25 минут прохождения.".to_string(),
            status: "completed".to_string(),
            page_limit_min: 6,
            page_limit_max: 16,
            allowed_formats: vec![RenderMode::VisualNovel, RenderMode::MangaPagedRtl, RenderMode::HybridComic],
            prize_pool: "Выбор редакции и попадание в золотую подборку ваншотов".to_string(),
            starts_at: now - Duration::days(34),
            ends_at: now - Duration::days(20),
            host_username: studio_admin.username.clone(),
        },
    )
    .await
    .map_err(|e| e.to_string())?;

    let _ = db_incubator::submit_project_to_jam(
        pool,
        "autumn-noir-sprint-03",
        p3.id,
        studio_admin.id,
        "Ночная прогулка к забытому лесному святилищу со сбором света фонаря.",
        38,
        true,
    )
    .await;

    // 3. Upcoming Jam
    let _ = db_incubator::create_comic_jam(
        pool,
        CreateJamInput {
            slug: "spring-webtoon-4koma".to_string(),
            title: "Спринт Вебтун-Стрипов и 4-комы".to_string(),
            theme: "Последняя электричка до окраины".to_string(),
            tagline: "Идеальный вход для первого релиза: от 4 до 8 вертикальных экранов".to_string(),
            description: "Короткий уикенд-джем специально для тех, кто хочет выпустить свой первый законченный вебтун без выгорания.".to_string(),
            rules_summary: "Вертикальный скролл под смартфон · от 4 до 8 кадров.".to_string(),
            status: "upcoming".to_string(),
            page_limit_min: 4,
            page_limit_max: 8,
            allowed_formats: vec![RenderMode::ManhwaScroll, RenderMode::MangaPagedRtl],
            prize_pool: "Продвижение лучших стрипов в верхней карусели Ленты кадров".to_string(),
            starts_at: now + Duration::days(12),
            ends_at: now + Duration::days(22),
            host_username: studio_admin.username.clone(),
        },
    )
    .await
    .map_err(|e| e.to_string())?;

    // Collect crisp artwork URLs from seeded assets for visual Collab Cards
    let pick_asset_urls = |assets: &[MediaAssetRecord]| -> Vec<String> {
        assets
            .iter()
            .filter(|a| a.asset_kind == "image")
            .filter_map(|a| {
                a.manifest
                    .tiles
                    .first()
                    .and_then(|t| {
                        t.variants
                            .iter()
                            .find(|v| v.format == koma_core::ImageFormat::Webp)
                    })
                    .map(|v| v.url.clone())
            })
            .take(3)
            .collect()
    };

    let manga_samples = pick_asset_urls(&repo.list_project_media(p4.id).await.unwrap_or_default());
    let sky_samples = pick_asset_urls(&repo.list_project_media(p1.id).await.unwrap_or_default());
    let grove_samples = pick_asset_urls(&repo.list_project_media(p3.id).await.unwrap_or_default());

    // Collab Card 1: Writer looking for Artist (Oneshot / Jam, 50/50)
    let _ = db_incubator::create_collab_post(
        pool,
        CreateCollabInput {
            user_id: dima.id,
            looking_for_role: "artist".to_string(),
            author_specialty: "Сценарист и нарративный дизайнер".to_string(),
            headline: "Готов раскадровочный сценарий на 10 страниц под Зимний Ваншот-Джем".to_string(),
            pitch_synopsis: "Камерный сай-фай триллер «Радиомаяк Залива»: радистка на замерзающей станции ловит свой собственный голос из эфира с задержкой в три часа. Сценарий уже разбит по кадрам и баллонам (не больше 20 слов на фрейм), без воды и простыней текста.".to_string(),
            project_scale: "oneshot_jam".to_string(),
            compensation: "revshare_50_50".to_string(),
            genres: vec!["Фантастика".to_string(), "Детектив".to_string(), "Драма".to_string()],
            sample_images: Vec::new(),
            attached_slugs: Vec::new(),
            telegram_url: "https://t.me/dima_script_room".to_string(),
            discord_handle: "dima_volkov".to_string(),
        },
    )
    .await;

    // Collab Card 2: Manga/Webtoon Artist looking for Writer (Oneshot or Series, 50/50)
    let _ = db_incubator::create_collab_post(
        pool,
        CreateCollabInput {
            user_id: rin.id,
            looking_for_role: "writer".to_string(),
            author_specialty: "Мангака (лайн, скринтоны, экшен-раскадровка)".to_string(),
            headline: "Рисую экспрессивный ч/б сёнен и дарк-фэнтези — ищу сценариста на короткую историю".to_string(),
            pitch_synopsis: "Уверенно держу анатомию, сложные ракурсы и боевую хореографию (выдаю 3–4 чистых страницы в неделю). Хочу сначала сработаться на законченном ваншоте 10–12 стр., и если поймаем общую волну — пойти в полноценный сериал.".to_string(),
            project_scale: "oneshot_jam".to_string(),
            compensation: "revshare_50_50".to_string(),
            genres: vec!["Экшен".to_string(), "Фэнтези".to_string(), "Мистика".to_string()],
            sample_images: manga_samples,
            attached_slugs: vec!["crimson-dawn-manga".to_string()],
            telegram_url: "https://t.me/rin_ink_sketch".to_string(),
            discord_handle: "rin_ink".to_string(),
        },
    )
    .await;

    // Collab Card 3: Established Webtoon/VN Creator (@aira_art) looking for Colorist & Typer (Paid)
    let _ = db_incubator::create_collab_post(
        pool,
        CreateCollabInput {
            user_id: aira.id,
            looking_for_role: "colorist_typer".to_string(),
            author_specialty: "Автор вебтунов и визуальных новелл".to_string(),
            headline: "Ищу колориста по плоским заливкам (флэттера) и тайпера во 2-й эпизод «Атриума Ветров»".to_string(),
            pitch_synopsis: "Лайн и светотеневые ключи делаю сама — нужен аккуратный человек на базовые цветовые заливки в CSP/PSD и вёрстку звуков под вертикальный скролл. Понятное ТЗ, палитры собраны, оплата постранично сразу после сдачи.".to_string(),
            project_scale: "series".to_string(),
            compensation: "paid".to_string(),
            genres: vec!["Фэнтези".to_string(), "Атмосфера".to_string(), "Приключения".to_string()],
            sample_images: sky_samples,
            attached_slugs: vec!["azure-dome".to_string(), "atrium-of-wind".to_string()],
            telegram_url: "https://t.me/aira_sky_notes".to_string(),
            discord_handle: "aoi_morimoto".to_string(),
        },
    )
    .await;

    // Collab Card 4: Studio / Writer looking for Artist (Paid / Commission)
    let _ = db_incubator::create_collab_post(
        pool,
        CreateCollabInput {
            user_id: studio_admin.id,
            looking_for_role: "artist".to_string(),
            author_specialty: "Кураторская студия интерактивных комиксов".to_string(),
            headline: "Ищем фоновщика и CG-иллюстратора в продолжение нео-нуара «Протокол KOMA»".to_string(),
            pitch_synopsis: "Нужно 6 атмосферных городских фонов (ночной дождь, неон, индустриальные интерьеры) и 2 ключевых сюжетных разворота. Оплачиваем каждый арт поэтапно (скетч → цвет), все права и упоминание в соавторах релиза.".to_string(),
            project_scale: "series".to_string(),
            compensation: "paid".to_string(),
            genres: vec!["Киберпанк".to_string(), "Детектив".to_string(), "Хоррор".to_string()],
            sample_images: grove_samples,
            attached_slugs: vec!["koma-protocol".to_string(), "quiet-grove-reverie".to_string()],
            telegram_url: "https://t.me/koma_editorial".to_string(),
            discord_handle: "koma_editorial".to_string(),
        },
    )
    .await;

    // Collab Card 5: Enthusiast Jam Team-up
    let _ = db_incubator::create_collab_post(
        pool,
        CreateCollabInput {
            user_id: dima.id,
            looking_for_role: "artist".to_string(),
            author_specialty: "Сценарист коротких историй и 4-комы".to_string(),
            headline: "Короткая тёплая 4-кома о ночном круглосуточном книжном — ищу художника на джем".to_string(),
            pitch_synopsis: "Уютная повседневность с лёгкой мистикой на 6 вертикальных стрипов: в книжный у вокзала после полуночи заходят призраки недописанных черновиков. Отличный вариант сделать быстрый законченный релиз в портфолио за выходные.".to_string(),
            project_scale: "oneshot_jam".to_string(),
            compensation: "enthusiasm".to_string(),
            genres: vec!["Повседневность".to_string(), "Комедия".to_string(), "Мистика".to_string()],
            sample_images: Vec::new(),
            attached_slugs: Vec::new(),
            telegram_url: "https://t.me/dima_script_room".to_string(),
            discord_handle: "".to_string(),
        },
    )
    .await;

    // Seed personal showcases & shelves for @dima_script and @rin_ink so Community Shelves on Home look rich
    let _ = db_community::upsert_library_entry(pool, dima.id, p1.id, "completed", true).await;
    let _ = db_community::upsert_library_entry(pool, dima.id, p3.id, "completed", true).await;
    let _ = db_community::upsert_library_entry(pool, dima.id, p4.id, "completed", false).await;
    let _ = db_reader::replace_user_showcase(
        repo,
        dima.id,
        &[
            (
                "azure-dome".to_string(),
                "Идеальный темп реплик и честная улика перед развилкой в финале.".to_string(),
            ),
            (
                "quiet-grove-reverie".to_string(),
                "Собрал полный свет фонаря со второй попытки — концовка в саду того стоит.".to_string(),
            ),
            (
                "crimson-dawn-manga".to_string(),
                "Чистый адреналин без лишних монологов.".to_string(),
            ),
        ],
    )
    .await;

    let _ = db_community::upsert_library_entry(pool, rin.id, p4.id, "completed", true).await;
    let _ = db_community::upsert_library_entry(pool, rin.id, p2.id, "completed", true).await;
    let _ = db_community::upsert_library_entry(pool, rin.id, p1.id, "reading", false).await;
    let _ = db_reader::replace_user_showcase(
        repo,
        rin.id,
        &[
            (
                "crimson-dawn-manga".to_string(),
                "Обожаю такой контрастный тушевой лайн и работу со скринтонами!".to_string(),
            ),
            (
                "atrium-of-wind".to_string(),
                "Бесшовный переход неба в огни города — сохранила себе в референсы.".to_string(),
            ),
            (
                "azure-dome".to_string(),
                "Цветовая палитра летних облаков просто завораживает.".to_string(),
            ),
        ],
    )
    .await;

    // Seed starter chapter reactions so reader engagement footer feels alive out of the box
    let _ = db_incubator::toggle_chapter_reaction(pool, p1.id, "ch-1", aira.id, "heart").await;
    let _ = db_incubator::toggle_chapter_reaction(pool, p1.id, "ch-1", studio_admin.id, "fire").await;
    let _ = db_incubator::toggle_chapter_reaction(pool, p1.id, "ch-1", dima.id, "fire").await;
    let _ = db_incubator::toggle_chapter_reaction(pool, p1.id, "ch-1", rin.id, "clap").await;
    let _ = db_incubator::toggle_chapter_reaction(pool, p4.id, "ch-1", aira.id, "fire").await;
    let _ = db_incubator::toggle_chapter_reaction(pool, p4.id, "ch-1", dima.id, "shock").await;
    let _ = db_incubator::toggle_chapter_reaction(pool, p2.id, "ch-1", rin.id, "heart").await;
    let _ = db_incubator::toggle_chapter_reaction(pool, p5.id, "ch-1", dima.id, "shock").await;

    normalize_existing_data(pool).await;

    Ok(())
}

async fn ensure_comic_strip_showcase(
    repo: &dyn ProjectRepository,
    storage: &dyn StorageBackend,
    pool: &crate::repo::DbPool,
) -> Result<(), String> {
    // 1. Upgrade koma-protocol ch-1 with clickable artwork hotspots if not yet set
    if let Ok(Some(proto)) = repo.get_project_by_slug("koma-protocol").await {
        if let Ok(Some(mut ch)) = repo.get_chapter_by_slug(proto.id, "ch-1").await {
            let needs_hotspot = ch
                .story_graph
                .edges
                .iter()
                .any(|e| e.id == "c-dive" && e.hotspot.is_none());
            if needs_hotspot {
                for edge in &mut ch.story_graph.edges {
                    if edge.id == "c-dive" {
                        edge.hotspot = Some(HotspotRect {
                            x: 0.28,
                            y: 0.24,
                            w: 0.44,
                            h: 0.44,
                        });
                    } else if edge.id == "c-seal" {
                        edge.hotspot = Some(HotspotRect {
                            x: 0.16,
                            y: 0.74,
                            w: 0.68,
                            h: 0.15,
                        });
                    }
                }
                let rep = validate_graph(&ch.story_graph);
                let _ = repo
                    .update_chapter_graph(proto.id, "ch-1", ch.story_graph, rep, false)
                    .await;
            }
        }
    }

    // 2. Seed 6th showcase title «Ночной трамвай № 9» (ComicPagedLtr + Carousel + Guided View) if missing
    if repo
        .get_project_by_slug("midnight-tram-strips")
        .await
        .map_err(|e| e.to_string())?
        .is_some()
    {
        return Ok(());
    }

    let author = match db_auth::get_user_by_username(pool, "rin_ink").await {
        Ok(Some(u)) => u,
        _ => match db_auth::get_user_by_username(pool, "aira_art").await {
            Ok(Some(u)) => u,
            _ => return Ok(()),
        },
    };

    let project_id = Uuid::new_v4();
    let cfg = PipelineConfig {
        max_tile_height: 1400,
        target_widths: vec![480, 800, 1280],
        webp_quality: 86.0,
        avif_quality: 72.0,
        avif_speed: 10,
        encode_avif: false,
        ..PipelineConfig::default()
    };

    repo.create_project(CreateProjectParams {
        id: project_id,
        slug: "midnight-tram-strips".to_string(),
        title: "Ночной трамвай № 9".to_string(),
        subtitle: "Городские комикс-стрипы о полуночном маршруте без конечной".to_string(),
        synopsis: "Каждую пятницу в 00:09 от старого депо отходит вагон с тёплым жёлтым светом. Четыре квадратных кадра о случайных попутчиках, забытых наушниках и коте-кондукторе — листайте как карусель или включите пофреймовый Guided View.".to_string(),
        author_id: Some(author.id),
        author_username: author.username.clone(),
        author_name: author.display_name.clone(),
        primary_format: RenderMode::ComicPagedLtr,
        theme_preset: "quiet-grove".to_string(),
        release_status: "ongoing".to_string(),
        age_rating: "12+".to_string(),
        estimated_minutes: 4,
        tags: vec![
            "Повседневность".to_string(),
            "Мистика".to_string(),
            "Комедия".to_string(),
            "Атмосфера".to_string(),
        ],
        content_warnings: Vec::new(),
        cover_url: None,
        cover_thumbhash: None,
        is_featured: false,
        is_published: true,
    })
    .await
    .map_err(|e| e.to_string())?;

    let imgs = [
        generate_quiet_grove_scene(0, 1080, 1080),
        generate_paradise_scene(1, 1080, 1080),
        generate_quiet_grove_scene(2, 1080, 1080),
        generate_paradise_scene(2, 1080, 1080),
    ];

    let mut manifests = Vec::with_capacity(4);
    for (idx, img) in imgs.into_iter().enumerate() {
        let m = process_and_store_demo_image(
            repo,
            storage,
            project_id,
            &format!("tram_strip_{}.png", idx + 1),
            img,
            cfg.clone(),
        )
        .await?;
        manifests.push(m);
    }

    let (cover_url, cover_thumbhash) = cover_from_manifest(&manifests[0]);
    repo.set_project_cover(project_id, cover_url, cover_thumbhash)
        .await
        .map_err(|e| e.to_string())?;

    let frames_meta = [
        (
            "Кадр 01 · Остановка «Старое депо»",
            Some("Пассажир"),
            "На табло горел прочерк, но двери открылись сами — а внутри пахло корицей и мокрым пальто.",
            0.50_f32,
            0.82_f32,
        ),
        (
            "Кадр 02 · Билет за одну историю",
            Some("Кондуктор"),
            "Деньги после полуночи не ходят. Оплачивайте проезд воспоминанием, которое не жалко оставить.",
            0.50,
            0.80,
        ),
        (
            "Кадр 03 · Чужой плеер на сиденье",
            None,
            "В забытых наушниках играла кассета, записанная ровно десять вёсен назад.",
            0.50,
            0.82,
        ),
        (
            "Кадр 04 · Рассветное кольцо",
            Some("Кондуктор"),
            "Следующая — ваша улица. Не забудьте забрать с собой тишину.",
            0.50,
            0.82,
        ),
    ];

    let mut nodes = Vec::new();
    let mut edges = Vec::new();
    for (idx, m) in manifests.iter().enumerate() {
        let id = format!("strip-{}", idx + 1);
        let (title, speaker, text, ax, ay) = frames_meta[idx];
        nodes.push(SceneNode {
            id: id.clone(),
            title: title.to_string(),
            kind: if idx == 3 {
                NodeKind::Ending
            } else {
                NodeKind::Scene
            },
            group: Some("Выпуск #01".to_string()),
            is_teaser: idx == 0,
            teaser_caption: if idx == 0 {
                Some("В 00:09 двери ночного трамвая открываются сами — а проезд оплачивают воспоминанием.".to_string())
            } else {
                None
            },
            guided_frames: vec![
                GuidedFrameRect {
                    id: format!("gf-{}-1", idx + 1),
                    x: 0.05,
                    y: 0.05,
                    w: 0.90,
                    h: 0.48,
                },
                GuidedFrameRect {
                    id: format!("gf-{}-2", idx + 1),
                    x: 0.05,
                    y: 0.50,
                    w: 0.90,
                    h: 0.45,
                },
            ],
            editor_pos: EditorPosition {
                x: (idx as f64) * 320.0,
                y: 140.0,
            },
            dimensions: Some(Dimensions {
                width: 1080,
                height: 1080,
            }),
            layers: vec![
                tiled_layer("art", 0, m),
                Layer {
                    id: format!("dlg-{}", idx + 1),
                    z_index: 2,
                    visible_if: None,
                    content: LayerContent::Dialogue {
                        speaker: speaker.map(|s| s.to_string()),
                        text: text.to_string(),
                        style: DialogueStyle::SpeechBubble,
                        anchor_x: ax,
                        anchor_y: ay,
                        typing_speed_cps: None,
                        voice_pitch: None,
                        speaker_emotion: None,
                        bubble_style: None,
                    },
                },
            ],
            ..Default::default()
        });

        if idx < 3 {
            edges.push(StoryEdge {
                id: format!("e-s{}", idx + 1),
                from: id,
                to: format!("strip-{}", idx + 2),
                trigger: EdgeTrigger::Next,
                ..Default::default()
            });
        }
    }

    let graph = StoryGraph {
        schema_version: 1,
        entry_node_id: "strip-1".to_string(),
        render_mode: RenderMode::ComicPagedLtr,
        comic_submode: Some("carousel".to_string()),
        nodes,
        edges,
        ..Default::default()
    };
    let report = validate_graph(&graph);
    repo.upsert_chapter(UpsertChapterParams {
        id: Uuid::new_v4(),
        project_id,
        slug: "ch-1".to_string(),
        title: "Стрип #01. Билет после полуночи".to_string(),
        chapter_number: 1,
        volume_number: 1,
        story_graph: graph,
        validation_report: report,
        release_status: "published".to_string(),
        publish_at: None,
        preview_token: "beta_tram_ch1".to_string(),
        is_published: true,
    })
    .await
    .map_err(|e| e.to_string())?;

    info!("Seeded 6th showcase title 'midnight-tram-strips' (ComicPagedLtr / Carousel + Guided View).");
    Ok(())
}
