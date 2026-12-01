use crate::repo::MediaManifest;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{broadcast, RwLock};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum JobStatus {
    Queued,
    Processing,
    Completed,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaJobEvent {
    pub job_id: Uuid,
    pub status: JobStatus,
    pub stage: String,
    pub tiles_done: usize,
    pub tiles_total: usize,
    pub percent: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub asset_id: Option<Uuid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manifest: Option<MediaManifest>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

struct JobEntry {
    latest: MediaJobEvent,
    tx: broadcast::Sender<MediaJobEvent>,
}

#[derive(Clone, Default)]
pub struct JobRegistry {
    inner: Arc<RwLock<HashMap<Uuid, JobEntry>>>,
}

impl JobRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn create_job(&self, job_id: Uuid) -> MediaJobEvent {
        let initial = MediaJobEvent {
            job_id,
            status: JobStatus::Queued,
            stage: "queued".to_string(),
            tiles_done: 0,
            tiles_total: 0,
            percent: 0,
            asset_id: None,
            manifest: None,
            error: None,
        };
        let (tx, _) = broadcast::channel(64);
        let mut map = self.inner.write().await;
        map.insert(
            job_id,
            JobEntry {
                latest: initial.clone(),
                tx,
            },
        );
        initial
    }

    pub async fn update_job(&self, event: MediaJobEvent) {
        let mut map = self.inner.write().await;
        if let Some(entry) = map.get_mut(&event.job_id) {
            entry.latest = event.clone();
            let _ = entry.tx.send(event);
        }
    }

    pub async fn get_job(&self, job_id: Uuid) -> Option<MediaJobEvent> {
        let map = self.inner.read().await;
        map.get(&job_id).map(|e| e.latest.clone())
    }

    pub async fn subscribe(
        &self,
        job_id: Uuid,
    ) -> Option<(MediaJobEvent, broadcast::Receiver<MediaJobEvent>)> {
        let map = self.inner.read().await;
        map.get(&job_id)
            .map(|e| (e.latest.clone(), e.tx.subscribe()))
    }
}
