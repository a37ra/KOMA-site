pub mod admin;
pub mod auth;
pub mod community;
pub mod incubator;
pub mod projects;

use axum::extract::State;
use axum::Json;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::{RwLock, Semaphore};

use crate::error::ApiError;
use crate::jobs::JobRegistry;
use crate::repo::ProjectRepository;
use crate::storage::StorageBackend;

#[derive(Clone)]
pub struct AppState {
    pub repo: Arc<dyn ProjectRepository>,
    pub storage: Arc<dyn StorageBackend>,
    pub jobs: JobRegistry,
    pub media_semaphore: Arc<Semaphore>,
    pub rate_limiter: Arc<crate::security::RateLimiter>,
    pub public_base_url: String,
    pub lan_base_url: Option<String>,
    pub benchmark_path: PathBuf,
    pub benchmark_lock: Arc<RwLock<()>>,
    pub demo_mode: bool,
    pub oauth_mock_mode: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthResponse {
    pub status: &'static str,
    pub service: &'static str,
    pub core_version: &'static str,
    pub db_driver: &'static str,
    pub storage_driver: &'static str,
    pub public_base_url: String,
    pub lan_base_url: Option<String>,
    pub projects_count: i64,
    pub demo_mode: bool,
    pub oauth_mock_mode: bool,
}

pub async fn health(State(state): State<AppState>) -> Result<Json<HealthResponse>, ApiError> {
    let projects_count = state
        .repo
        .count_projects()
        .await
        .map_err(|e| ApiError::Database(e.to_string()))?;

    Ok(Json(HealthResponse {
        status: "ok",
        service: "koma-server",
        core_version: env!("CARGO_PKG_VERSION"),
        db_driver: state.repo.driver_name(),
        storage_driver: state.storage.kind_name(),
        public_base_url: state.public_base_url.clone(),
        lan_base_url: state.lan_base_url.clone(),
        projects_count,
        demo_mode: state.demo_mode,
        oauth_mock_mode: state.oauth_mock_mode,
    }))
}
