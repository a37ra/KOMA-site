use crate::config::{S3Config, StorageMode};
use async_trait::async_trait;
use s3::creds::Credentials;
use s3::{Bucket, Region};
use std::path::PathBuf;
use thiserror::Error;
use tokio::fs;

#[derive(Debug, Error)]
pub enum StorageError {
    #[error("local filesystem storage error: {0}")]
    Io(#[from] std::io::Error),
    #[error("s3 storage error: {0}")]
    S3(String),
    #[error("storage configuration error: {0}")]
    Config(String),
}

#[async_trait]
pub trait StorageBackend: Send + Sync {
    fn kind_name(&self) -> &'static str;
    fn public_url(&self, key: &str) -> String;
    async fn put_object(
        &self,
        key: &str,
        content_type: &str,
        bytes: &[u8],
    ) -> Result<String, StorageError>;
}

pub struct LocalFsStorage {
    base_dir: PathBuf,
}

impl LocalFsStorage {
    pub fn new(base_dir: PathBuf) -> Result<Self, StorageError> {
        std::fs::create_dir_all(&base_dir)?;
        Ok(Self { base_dir })
    }
}

#[async_trait]
impl StorageBackend for LocalFsStorage {
    fn kind_name(&self) -> &'static str {
        "local"
    }

    fn public_url(&self, key: &str) -> String {
        format!("/media/{}", key.trim_start_matches('/'))
    }

    async fn put_object(
        &self,
        key: &str,
        _content_type: &str,
        bytes: &[u8],
    ) -> Result<String, StorageError> {
        let sanitized = key.trim_start_matches('/');
        if sanitized.is_empty() || sanitized.contains("..") || sanitized.contains('\\') {
            return Err(StorageError::Config(
                "invalid storage object key".to_string(),
            ));
        }
        let target = self.base_dir.join(sanitized);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).await?;
        }
        fs::write(&target, bytes).await?;
        Ok(self.public_url(sanitized))
    }
}

pub struct S3CompatibleStorage {
    bucket: Box<Bucket>,
    public_base_url: String,
}

impl S3CompatibleStorage {
    pub fn new(cfg: &S3Config) -> Result<Self, StorageError> {
        let region = Region::Custom {
            region: cfg.region.clone(),
            endpoint: cfg.endpoint.clone(),
        };
        let credentials = Credentials::new(
            Some(&cfg.access_key),
            Some(&cfg.secret_key),
            None,
            None,
            None,
        )
        .map_err(|e| StorageError::Config(e.to_string()))?;

        let mut bucket = Bucket::new(&cfg.bucket, region, credentials)
            .map_err(|e| StorageError::Config(e.to_string()))?;
        if cfg.force_path_style {
            bucket = bucket.with_path_style();
        }
        bucket.add_header("Cache-Control", "public, max-age=31536000, immutable");

        Ok(Self {
            bucket,
            public_base_url: cfg.public_base_url.clone(),
        })
    }
}

#[async_trait]
impl StorageBackend for S3CompatibleStorage {
    fn kind_name(&self) -> &'static str {
        "s3"
    }

    fn public_url(&self, key: &str) -> String {
        format!("{}/{}", self.public_base_url, key.trim_start_matches('/'))
    }

    async fn put_object(
        &self,
        key: &str,
        content_type: &str,
        bytes: &[u8],
    ) -> Result<String, StorageError> {
        let sanitized = key.trim_start_matches('/');
        let resp = self
            .bucket
            .put_object_with_content_type(sanitized, bytes, content_type)
            .await
            .map_err(|e| StorageError::S3(e.to_string()))?;
        if resp.status_code() >= 300 {
            return Err(StorageError::S3(format!(
                "unexpected S3 PUT status {} for key {}",
                resp.status_code(),
                sanitized
            )));
        }
        Ok(self.public_url(sanitized))
    }
}

pub fn create_storage(
    mode: StorageMode,
    local_dir: PathBuf,
    s3_cfg: Option<&S3Config>,
) -> Result<std::sync::Arc<dyn StorageBackend>, StorageError> {
    match mode {
        StorageMode::Local => Ok(std::sync::Arc::new(LocalFsStorage::new(local_dir)?)),
        StorageMode::S3 => {
            let cfg = s3_cfg.ok_or_else(|| {
                StorageError::Config("missing S3 configuration for STORAGE_MODE=s3".to_string())
            })?;
            Ok(std::sync::Arc::new(S3CompatibleStorage::new(cfg)?))
        }
    }
}
