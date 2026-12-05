mod auth;
mod config;
mod db_admin;
mod db_auth;
mod db_community;
mod db_feed;
mod db_incubator;
mod db_reader;
mod error;
mod jobs;
mod models;
mod repo;
mod routes;
mod security;
mod seed;
mod storage;

use crate::config::{AppConfig, DbBackendKind};
use crate::jobs::JobRegistry;
use crate::repo::{PostgresRepository, ProjectRepository, SqliteRepository};
use crate::routes::AppState;
use crate::seed::{ensure_curator_admin_account, seed_demo_projects_if_empty};
use crate::storage::create_storage;
use axum::extract::{DefaultBodyLimit, Request};
use axum::http::{header, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{any, delete, get, patch, post, put};
use axum::Router;
use koma_media::{run_media_benchmark, save_benchmark_report};
use sqlx::postgres::PgPoolOptions;
use sqlx::sqlite::SqlitePoolOptions;
use std::path::Path;
use std::sync::Arc;
use tokio::sync::{RwLock, Semaphore};
use tower_http::compression::CompressionLayer;
use tower_http::cors::CorsLayer;
use tower_http::services::ServeDir;
use tower_http::trace::TraceLayer;
use tracing::info;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    dotenvy::dotenv().ok();

    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(|s| s.as_str()) == Some("benchmark") {
        run_cli_benchmark()?;
        return Ok(());
    }

    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| {
                EnvFilter::new("koma_server=info,koma_media=info,tower_http=info")
            }),
        )
        .init();

    let cfg = AppConfig::from_env().map_err(|e| format!("configuration error: {e}"))?;

    let repo: Arc<dyn ProjectRepository> = match cfg.db_backend() {
        DbBackendKind::Postgres => {
            info!("Connecting to PostgreSQL database...");
            let pool = PgPoolOptions::new()
                .max_connections(12)
                .connect(&cfg.database_url)
                .await?;
            Arc::new(PostgresRepository::new(pool))
        }
        DbBackendKind::Sqlite => {
            ensure_sqlite_parent_dir(&cfg.database_url)?;
            info!("Connecting to SQLite database ({})...", cfg.database_url);
            let pool = SqlitePoolOptions::new()
                .max_connections(8)
                .connect(&cfg.database_url)
                .await?;
            Arc::new(SqliteRepository::new(pool))
        }
    };

    repo.migrate().await?;

    ensure_curator_admin_account(repo.clone())
        .await
        .map_err(|e| format!("admin bootstrap failed: {e}"))?;

    let storage = create_storage(
        cfg.storage_mode,
        cfg.local_media_dir.clone(),
        cfg.s3.as_ref(),
    )?;

    if cfg.demo_mode {
        seed_demo_projects_if_empty(repo.clone(), storage.clone())
            .await
            .map_err(|e| format!("seeding failed: {e}"))?;
    } else {
        info!("DEMO_MODE=false: skipping automatic showcase accounts & demo seed.");
    }

    let app_state = AppState {
        repo,
        storage,
        jobs: JobRegistry::new(),
        // Cap simultaneous heavy uncompressed image decodes to 2 so Bulk Upload of 40 PNGs stays memory-flat
        media_semaphore: Arc::new(Semaphore::new(2)),
        rate_limiter: Arc::new(crate::security::RateLimiter::new()),
        public_base_url: cfg.public_base_url.clone(),
        lan_base_url: cfg.lan_base_url.clone(),
        benchmark_path: cfg.benchmark_report_path.clone(),
        benchmark_lock: Arc::new(RwLock::new(())),
        demo_mode: cfg.demo_mode,
        oauth_mock_mode: cfg.oauth_mock_mode,
    };

    info!(
        "DEMO_MODE={}, OAUTH_MOCK_MODE={}, LAN_URL={:?}",
        cfg.demo_mode, cfg.oauth_mock_mode, cfg.lan_base_url
    );

    let media_service = ServeDir::new(&cfg.local_media_dir);

    let mut app = Router::new()
        .route("/api/v1/health", get(routes::health))
        // Auth & Profiles
        .route("/api/v1/auth/register", post(routes::auth::register))
        .route("/api/v1/auth/login", post(routes::auth::login))
        .route("/api/v1/auth/demo-login", post(routes::auth::demo_login))
        .route("/api/v1/auth/logout", post(routes::auth::logout))
        .route("/api/v1/auth/me", get(routes::auth::me))
        .route(
            "/api/v1/auth/oauth/{provider}",
            post(routes::auth::oauth_authenticate),
        )
        .route(
            "/api/v1/profiles/{username}",
            get(routes::auth::get_profile),
        )
        .route(
            "/api/v1/profiles/{username}/follow",
            post(routes::auth::toggle_follow),
        )
        .route("/api/v1/me/profile", patch(routes::auth::update_my_profile))
        .route("/api/v1/me", delete(routes::auth::delete_my_account))
        .route("/api/v1/me/password", post(routes::auth::change_my_password))
        .route(
            "/api/v1/me/sessions/revoke-all",
            post(routes::auth::revoke_my_other_sessions),
        )
        .route("/api/v1/me/showcase", put(routes::auth::put_my_showcase))
        .route("/api/v1/me/tier-list", put(routes::auth::put_my_tier_list))
        .route(
            "/api/v1/me/telegram",
            get(routes::incubator::get_my_telegram_sub).put(routes::incubator::put_my_telegram_sub),
        )
        .route(
            "/api/v1/me/notifications",
            get(routes::auth::list_my_notifications),
        )
        .route(
            "/api/v1/me/notifications/read",
            post(routes::auth::mark_my_notifications_read),
        )
        .route(
            "/api/v1/me/sync-guest",
            post(routes::community::sync_guest_state),
        )
        .route(
            "/api/v1/me/bookmarks/{bookmark_id}",
            delete(routes::community::remove_scene_bookmark),
        )
        // Projects, Home Digest, Search & Chapters
        .route(
            "/api/v1/home/digest",
            get(routes::incubator::get_home_digest),
        )
        .route(
            "/api/v1/search/global",
            get(routes::incubator::global_search),
        )
        .route(
            "/api/v1/feed/frames",
            get(routes::incubator::get_feed_frames),
        )
        .route(
            "/api/v1/feed/posts",
            get(routes::incubator::list_feed_posts).post(routes::incubator::create_feed_post),
        )
        .route(
            "/api/v1/feed/posts/{post_id}",
            delete(routes::incubator::delete_feed_post),
        )
        .route(
            "/api/v1/feed/posts/{post_id}/like",
            post(routes::incubator::toggle_feed_post_like),
        )
        .route(
            "/api/v1/feed/posts/{post_id}/click",
            post(routes::incubator::track_feed_post_click),
        )
        .route(
            "/api/v1/feed/posts/{post_id}/comments",
            get(routes::incubator::list_feed_post_comments)
                .post(routes::incubator::create_feed_post_comment),
        )
        .route(
            "/api/v1/jams",
            get(routes::incubator::list_jams).post(routes::incubator::create_jam),
        )
        .route(
            "/api/v1/jams/{slug}/submit",
            post(routes::incubator::submit_to_jam),
        )
        .route(
            "/api/v1/jams/submissions/{submission_id}/vote",
            post(routes::incubator::vote_jam_submission),
        )
        .route(
            "/api/v1/collabs",
            get(routes::incubator::list_collabs).post(routes::incubator::create_collab),
        )
        .route(
            "/api/v1/collabs/{post_id}",
            delete(routes::incubator::delete_collab),
        )
        .route(
            "/api/v1/projects",
            get(routes::projects::list_projects).post(routes::projects::create_project),
        )
        .route(
            "/api/v1/projects/import",
            post(routes::projects::import_project),
        )
        .route(
            "/api/v1/projects/{slug}",
            get(routes::projects::get_project)
                .patch(routes::projects::update_project)
                .delete(routes::projects::delete_project),
        )
        .route(
            "/api/v1/projects/{slug}/feature",
            post(routes::projects::feature_project),
        )
        .route(
            "/api/v1/projects/{slug}/export",
            get(routes::projects::export_project),
        )
        .route(
            "/api/v1/projects/{slug}/book",
            get(routes::projects::export_public_book),
        )
        .route(
            "/api/v1/projects/{slug}/media",
            get(routes::projects::list_project_media),
        )
        .route(
            "/api/v1/projects/{slug}/chapters",
            post(routes::projects::create_chapter),
        )
        .route(
            "/api/v1/projects/{slug}/chapters/bulk",
            post(routes::projects::bulk_create_chapters),
        )
        .route(
            "/api/v1/projects/{slug}/chapters/{chapter_slug}",
            get(routes::projects::get_chapter)
                .patch(routes::projects::patch_chapter)
                .delete(routes::projects::delete_chapter_route),
        )
        .route(
            "/api/v1/projects/{slug}/chapters/{chapter_slug}/graph",
            put(routes::projects::save_chapter_graph),
        )
        .route(
            "/api/v1/projects/{slug}/chapters/{chapter_slug}/publish",
            post(routes::projects::publish_chapter),
        )
        .route(
            "/api/v1/projects/{slug}/chapters/{chapter_slug}/analytics",
            get(routes::community::get_chapter_analytics),
        )
        .route(
            "/api/v1/projects/{slug}/chapters/{chapter_slug}/reactions",
            get(routes::incubator::get_chapter_reactions)
                .post(routes::incubator::toggle_chapter_reaction),
        )
        // Reader Progress, Saves, Likes, Library, Comments, Bug Reports & Analytics
        .route(
            "/api/v1/projects/{slug}/progress",
            put(routes::community::put_reading_progress),
        )
        .route(
            "/api/v1/projects/{slug}/achievements/unlock",
            post(routes::community::unlock_story_achievement),
        )
        .route(
            "/api/v1/projects/{slug}/saves",
            get(routes::community::list_save_slots),
        )
        .route(
            "/api/v1/projects/{slug}/saves/{slot_number}",
            put(routes::community::put_save_slot).delete(routes::community::delete_save_slot),
        )
        .route(
            "/api/v1/projects/{slug}/bookmarks",
            post(routes::community::add_scene_bookmark),
        )
        .route(
            "/api/v1/projects/{slug}/like",
            post(routes::community::toggle_like),
        )
        .route(
            "/api/v1/projects/{slug}/library",
            put(routes::community::update_library_entry),
        )
        .route(
            "/api/v1/projects/{slug}/comments",
            get(routes::community::list_comments).post(routes::community::create_comment),
        )
        .route(
            "/api/v1/projects/{slug}/comments/{comment_id}",
            delete(routes::community::delete_comment),
        )
        .route(
            "/api/v1/comments/{comment_id}/vote",
            post(routes::community::vote_comment),
        )
        .route(
            "/api/v1/projects/{slug}/issues",
            get(routes::community::list_project_issues)
                .post(routes::community::report_scene_issue),
        )
        .route(
            "/api/v1/projects/{slug}/issues/{report_id}/resolve",
            post(routes::community::resolve_project_issue),
        )
        .route(
            "/api/v1/projects/{slug}/report",
            post(routes::community::report_project_content),
        )
        .route(
            "/api/v1/support/tickets",
            post(routes::community::submit_support_ticket),
        )
        .route(
            "/api/v1/me/support-tickets",
            get(routes::community::list_my_tickets),
        )
        .route(
            "/api/v1/moderation/overview",
            get(routes::community::get_moderation_overview),
        )
        .route(
            "/api/v1/moderation/reports/{report_id}/resolve",
            post(routes::community::resolve_moderation_report),
        )
        .route(
            "/api/v1/moderation/tickets/{ticket_id}/reply",
            post(routes::community::reply_moderation_ticket),
        )
        // Exhaustive Admin Console Routes (RBAC: is_admin = true)
        .route(
            "/api/v1/admin/overview",
            get(routes::admin::get_admin_overview),
        )
        .route(
            "/api/v1/admin/projects/{slug}/delete",
            post(routes::admin::admin_delete_project),
        )
        .route(
            "/api/v1/admin/projects/{slug}/chapters/{chapter_slug}/delete",
            post(routes::admin::admin_delete_chapter),
        )
        .route(
            "/api/v1/admin/projects/{slug}/visibility",
            post(routes::admin::admin_set_project_visibility),
        )
        .route(
            "/api/v1/admin/users/{user_id}/ban",
            post(routes::admin::admin_ban_user),
        )
        .route(
            "/api/v1/admin/users/{user_id}/role",
            post(routes::admin::admin_set_user_role),
        )
        .route(
            "/api/v1/admin/users/{user_id}/revoke-sessions",
            post(routes::admin::admin_revoke_user_sessions),
        )
        .route(
            "/api/v1/admin/comments/{comment_id}/delete",
            post(routes::admin::admin_delete_comment),
        )
        .route(
            "/api/v1/projects/{slug}/analytics/events",
            post(routes::community::post_analytics_event),
        )
        // Graph Validation & Media Pipeline
        .route(
            "/api/v1/graph/validate",
            post(routes::projects::validate_graph_endpoint),
        )
        .route("/api/v1/media/upload", post(routes::projects::upload_media))
        .route(
            "/api/v1/media/assets/{asset_id}",
            get(routes::projects::get_media_asset),
        )
        .route(
            "/api/v1/media/jobs/{job_id}",
            get(routes::projects::get_media_job),
        )
        .route(
            "/api/v1/media/jobs/{job_id}/events",
            get(routes::projects::media_job_events),
        )
        .route(
            "/api/v1/media/benchmark",
            get(routes::projects::get_benchmark),
        )
        .route(
            "/api/v1/media/benchmark/run",
            post(routes::projects::run_and_save_benchmark),
        )
        .nest_service(
            "/media",
            axum::Router::new()
                .fallback_service(media_service)
                .layer(middleware::map_response(immutable_cache_headers)),
        )
        .layer(DefaultBodyLimit::max(24 * 1024 * 1024))
        .layer(CorsLayer::very_permissive())
        .layer(TraceLayer::new_for_http())
        .with_state(app_state.clone());

    let spa_dir = Path::new("./web/dist");
    let spa_index = spa_dir.join("index.html");
    let assets_dir = spa_dir.join("assets");
    if assets_dir.exists() {
        app = app.nest_service(
            "/assets",
            axum::Router::new()
                .fallback_service(ServeDir::new(assets_dir))
                .layer(middleware::map_response(asset_immutable_cache_headers)),
        );
    }
    app = app.route("/favicon.ico", get(serve_favicon));
    if spa_index.exists() {
        info!("Serving SPA static bundle from {}", spa_dir.display());
        let spa_service = ServeDir::new(spa_dir)
            .append_index_html_on_directories(false)
            .fallback(get(serve_spa_index).with_state(app_state));
        app = app
            .route("/api/{*rest}", any(api_not_found))
            .fallback_service(spa_service);
    }

    app = app.layer(CompressionLayer::new());

    let verbose_http_logs = std::env::var("KOMA_LOG_HTTP")
        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
        .unwrap_or(false);
    if verbose_http_logs {
        info!("KOMA_LOG_HTTP=1 enabled: logging all HTTP requests, status, latency, and headers.");
        app = app.layer(middleware::from_fn(verbose_http_trace_middleware));
    }

    let addr = format!("{}:{}", cfg.host, cfg.port);
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    info!("KOMA backend listening on http://{addr}");
    axum::serve(listener, app).await?;

    Ok(())
}

fn format_logged_header(name: &str, value: &str) -> String {
    let lower = name.to_ascii_lowercase();
    match lower.as_str() {
        "authorization" | "proxy-authorization" => {
            if let Some(scheme) = value.split_whitespace().next() {
                format!("{scheme} ***REDACTED***")
            } else {
                "***REDACTED***".to_string()
            }
        }
        "cookie" | "set-cookie" => {
            // Preserve cookie names/flags while redacting secret session values
            value
                .split(';')
                .map(|part| {
                    let trimmed = part.trim();
                    if let Some((k, v)) = trimmed.split_once('=') {
                        if k.trim().eq_ignore_ascii_case("koma_session")
                            || v.trim().starts_with("koma_s_")
                        {
                            format!("{}=***REDACTED***", k.trim())
                        } else {
                            trimmed.to_string()
                        }
                    } else {
                        trimmed.to_string()
                    }
                })
                .collect::<Vec<_>>()
                .join("; ")
        }
        "x-auth-token" => "***REDACTED***".to_string(),
        _ => value.to_string(),
    }
}

async fn verbose_http_trace_middleware(req: Request, next: Next) -> Response {
    let started = std::time::Instant::now();
    let method = req.method().clone();
    let uri = req.uri().clone();
    let version = req.version();
    let req_headers: Vec<(String, String)> = req
        .headers()
        .iter()
        .map(|(k, v)| {
            let key = k.as_str().to_string();
            let val = format_logged_header(&key, v.to_str().unwrap_or("<binary>"));
            (key, val)
        })
        .collect();

    let res = next.run(req).await;
    let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
    let status = res.status();
    let res_headers: Vec<(String, String)> = res
        .headers()
        .iter()
        .map(|(k, v)| {
            let key = k.as_str().to_string();
            let val = format_logged_header(&key, v.to_str().unwrap_or("<binary>"));
            (key, val)
        })
        .collect();

    let req_hdr_str = req_headers
        .iter()
        .map(|(k, v)| format!("    > {k}: {v}"))
        .collect::<Vec<_>>()
        .join("\n");
    let res_hdr_str = res_headers
        .iter()
        .map(|(k, v)| format!("    < {k}: {v}"))
        .collect::<Vec<_>>()
        .join("\n");

    info!(
        "\n--- HTTP {method} {uri} {version:?} -> {} ({elapsed_ms:.1} ms) ---\n  [Request Headers]\n{req_hdr_str}\n  [Response Headers]\n{res_hdr_str}",
        status
    );

    res
}

async fn asset_immutable_cache_headers(mut res: Response) -> Response {
    let is_ok = res.status().is_success();
    let headers = res.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    if is_ok {
        headers.insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=31536000, immutable"),
        );
    }
    res
}

async fn serve_favicon() -> Response {
    if let Ok(svg) = tokio::fs::read("./web/dist/favicon.svg").await {
        return (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "image/svg+xml; charset=utf-8"),
                (header::CACHE_CONTROL, "public, max-age=86400"),
                (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            ],
            svg,
        )
            .into_response();
    }
    (
        StatusCode::NO_CONTENT,
        [(header::CACHE_CONTROL, "public, max-age=86400")],
    )
        .into_response()
}

async fn immutable_cache_headers(mut res: Response) -> Response {
    let is_ok = res.status().is_success();
    let headers = res.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static("default-src 'none'; sandbox"),
    );
    if is_ok {
        headers.insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("public, max-age=31536000, immutable"),
        );
    }
    res
}

fn make_absolute_media_url(base: &str, raw: Option<&str>) -> Option<String> {
    let u = raw?.trim();
    if u.is_empty() {
        return None;
    }
    if u.starts_with("http://") || u.starts_with("https://") {
        Some(u.to_string())
    } else if u.starts_with('/') {
        Some(format!("{}{}", base.trim_end_matches('/'), u))
    } else {
        Some(format!("{}/{}", base.trim_end_matches('/'), u))
    }
}

async fn resolve_opengraph_tags(state: &AppState, path: &str) -> (String, String, Option<String>, String) {
    let default_title = "KOMA — Авторская манга, манхва, новеллы и ранобэ".to_string();
    let default_desc = "Платформа оригинальной манги, вебтунов, визуальных новелл, ранобэ и ваншот-джемов на едином графовом движке.".to_string();
    let base = state.public_base_url.trim_end_matches('/');
    let full_url = format!("{base}{path}");

    let segments: Vec<&str> = path.trim_matches('/').split('/').filter(|s| !s.is_empty()).collect();
    match segments.as_slice() {
        ["title", raw_slug] | ["read", raw_slug] | ["read", raw_slug, _] => {
            let slug = if *raw_slug == "illusion-of-paradise" {
                "azure-dome"
            } else {
                *raw_slug
            };
            if let Ok(Some(proj)) = state.repo.get_project_by_slug(slug).await {
                if proj.is_published {
                    let fmt_ru = match proj.primary_format {
                        koma_core::RenderMode::MangaPagedRtl => "Манга",
                        koma_core::RenderMode::ComicPagedLtr => "Комикс / Стрип",
                        koma_core::RenderMode::ManhwaScroll => "Манхва / Вебтун",
                        koma_core::RenderMode::VisualNovel => "Визуальная новелла",
                        koma_core::RenderMode::LightNovel => "Ранобэ / Текстовая новелла",
                        koma_core::RenderMode::HybridComic => "Интерактивный комикс",
                    };
                    let age_prefix = if proj.age_rating == "18+" { "[18+] " } else { "" };
                    let title = format!("{age_prefix}{} · {fmt_ru} — KOMA", proj.title);
                    let desc = if !proj.synopsis.trim().is_empty() {
                        proj.synopsis.chars().take(220).collect()
                    } else {
                        proj.subtitle.clone()
                    };
                    let img = make_absolute_media_url(base, proj.cover_url.as_deref());
                    return (title, desc, img, full_url);
                }
            }
        }
        ["profile", raw_uname] | ["u", raw_uname] => {
            let uname = raw_uname.trim_start_matches('@');
            if let Ok(Some(u)) = db_auth::get_user_by_username(&state.repo.db_pool(), uname).await {
                let title = format!("{} (@{}) — Автор и читатель KOMA", u.display_name, u.username);
                let desc = if !u.bio.trim().is_empty() {
                    u.bio.chars().take(200).collect()
                } else {
                    "Личный профиль, тир-лист любимых тайтлов и авторские работы на KOMA.".to_string()
                };
                let img = make_absolute_media_url(base, u.banner_url.as_deref().or(u.avatar_url.as_deref()));
                return (title, desc, img, full_url);
            }
        }
        ["jams"] => {
            return (
                "Комикс-джемы и ваншоты — KOMA".to_string(),
                "Короткие тематические челленджи на 8–14 страниц: создайте законченную историю за две недели и поучаствуйте в открытом голосовании.".to_string(),
                None,
                full_url,
            );
        }
        ["collabs"] => {
            return (
                "Доска коллабораций (Сценаристы × Художники) — KOMA".to_string(),
                "Визуальная витрина поиска соавторов для ваншот-джемов, манги, вебтунов и новелл.".to_string(),
                None,
                full_url,
            );
        }
        ["feed"] => {
            return (
                "Лента кадров — Живая витрина сцен KOMA".to_string(),
                "Листайте реальные страницы и раскадровки инди-авторов без спойлеров и переходите к 1-й главе в один клик.".to_string(),
                None,
                full_url,
            );
        }
        ["catalog"] => {
            return (
                "Каталог манги, манхвы и новелл — KOMA".to_string(),
                "Полный каталог оригинальных произведений инди-авторов с живым предпросмотром кадров и фильтрами по жанрам.".to_string(),
                None,
                full_url,
            );
        }
        ["help"] => {
            return (
                "Помощь, правила сообщества и FAQ — KOMA".to_string(),
                "Как устроена платформа KOMA: чтение, публикация манги и вебтунов за 30 секунд, комикс-джемы, правила и ответы на частые вопросы.".to_string(),
                None,
                full_url,
            );
        }
        _ => {}
    }

    // Fallback cover from featured project for root `/`
    let featured_img = state
        .repo
        .list_projects()
        .await
        .ok()
        .and_then(|list| {
            list.into_iter()
                .find(|p| p.is_published && p.is_featured)
                .and_then(|p| make_absolute_media_url(base, p.cover_url.as_deref()))
        });

    (default_title, default_desc, featured_img, full_url)
}

async fn serve_spa_index(
    axum::extract::State(state): axum::extract::State<AppState>,
    axum::extract::OriginalUri(uri): axum::extract::OriginalUri,
) -> Result<(StatusCode, [(header::HeaderName, &'static str); 6], Html<String>), StatusCode> {
    let raw_html = tokio::fs::read_to_string("./web/dist/index.html")
        .await
        .map_err(|_| StatusCode::NOT_FOUND)?;

    let (og_title, og_desc, og_img, og_url) = resolve_opengraph_tags(&state, uri.path()).await;
    let esc_title = crate::security::escape_html_attr(&og_title);
    let esc_desc = crate::security::escape_html_attr(&og_desc);
    let esc_url = crate::security::escape_html_attr(&og_url);
    let img_tags = if let Some(ref img_url) = og_img {
        let esc_img = crate::security::escape_html_attr(img_url);
        format!(
            "\n    <meta property=\"og:image\" content=\"{esc_img}\" />\n    <meta name=\"twitter:image\" content=\"{esc_img}\" />"
        )
    } else {
        String::new()
    };

    let meta_block = format!(
        "    <meta name=\"description\" content=\"{esc_desc}\" />\n    <meta property=\"og:site_name\" content=\"KOMA\" />\n    <meta property=\"og:type\" content=\"website\" />\n    <meta property=\"og:title\" content=\"{esc_title}\" />\n    <meta property=\"og:description\" content=\"{esc_desc}\" />\n    <meta property=\"og:url\" content=\"{esc_url}\" />\n    <meta name=\"twitter:card\" content=\"summary_large_image\" />\n    <meta name=\"twitter:title\" content=\"{esc_title}\" />\n    <meta name=\"twitter:description\" content=\"{esc_desc}\" />{img_tags}\n  </head>"
    );

    // Replace default <title> if present, then inject OG tags before </head>
    let with_title = if let (Some(ts), Some(te)) = (raw_html.find("<title>"), raw_html.find("</title>")) {
        if te > ts {
            format!("{}<title>{esc_title}</title>{}", &raw_html[..ts], &raw_html[te + 8..])
        } else {
            raw_html
        }
    } else {
        raw_html
    };

    let html = if with_title.contains("</head>") {
        with_title.replacen("</head>", &meta_block, 1)
    } else {
        with_title
    };

    Ok((
        StatusCode::OK,
        [
            (header::CACHE_CONTROL, "no-cache, no-store, must-revalidate"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::X_FRAME_OPTIONS, "DENY"),
            (header::REFERRER_POLICY, "strict-origin-when-cross-origin"),
            (
                header::HeaderName::from_static("permissions-policy"),
                "camera=(), microphone=(), geolocation=()",
            ),
            (
                header::CONTENT_SECURITY_POLICY,
                "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self' blob: data:; connect-src 'self' https:; frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
            ),
        ],
        Html(html),
    ))
}

async fn api_not_found() -> error::ApiError {
    error::ApiError::NotFound("API endpoint not found".to_string())
}

fn ensure_sqlite_parent_dir(db_url: &str) -> Result<(), std::io::Error> {
    if let Some(raw_path) = db_url.strip_prefix("sqlite://") {
        let path_part = raw_path.split('?').next().unwrap_or(raw_path);
        if path_part != ":memory:" && !path_part.is_empty() {
            if let Some(parent) = Path::new(path_part).parent() {
                if !parent.as_os_str().is_empty() {
                    std::fs::create_dir_all(parent)?;
                }
            }
        }
    }
    Ok(())
}

fn run_cli_benchmark() -> Result<(), Box<dyn std::error::Error>> {
    println!("Running KOMA Rust Media Pipeline Benchmark (1280 x 13824 px / 12 tiles)...");
    let report = run_media_benchmark()?;
    let report_path = Path::new("./benchmarks/latest-report.json");
    save_benchmark_report(&report, report_path)?;

    println!("=========================================================================");
    println!("KOMA MEDIA PIPELINE BENCHMARK REPORT");
    println!("=========================================================================");
    println!("CPU threads (Rayon)        : {}", report.cpu_threads);
    println!(
        "Canvas                     : {} x {} px ({:.2} MP, {} tiles x {} px)",
        report.image_width,
        report.image_height,
        report.megapixels,
        report.tile_count,
        report.tile_height
    );
    println!(
        "Source PNG size            : {:.2} MiB ({} bytes)",
        report.source_png_bytes as f64 / (1024.0 * 1024.0),
        report.source_png_bytes
    );
    println!(
        "SIMD (AVX2) + Rayon resize : {:.2} ms  ({:.2}x speedup!)",
        report.simd_rayon_resize_ms, report.resize_speedup_x
    );
    println!(
        "Total pipeline time        : {:.2} ms  ({:.2} MP/s)",
        report.total_pipeline_ms, report.throughput_megapixels_per_sec
    );
    println!("Saved JSON report to       : {}", report_path.display());
    println!("=========================================================================");
    Ok(())
}
