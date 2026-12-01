use std::env;
use std::path::PathBuf;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StorageMode {
    Local,
    S3,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DbBackendKind {
    Sqlite,
    Postgres,
}

#[derive(Debug, Clone)]
pub struct S3Config {
    pub endpoint: String,
    pub region: String,
    pub bucket: String,
    pub access_key: String,
    pub secret_key: String,
    pub public_base_url: String,
    pub force_path_style: bool,
}

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub host: String,
    pub port: u16,
    pub public_base_url: String,
    pub lan_base_url: Option<String>,
    pub database_url: String,
    pub storage_mode: StorageMode,
    pub local_media_dir: PathBuf,
    pub s3: Option<S3Config>,
    pub benchmark_report_path: PathBuf,
    pub demo_mode: bool,
    pub oauth_mock_mode: bool,
}

fn detect_lan_ipv4() -> Option<String> {
    let sock = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    sock.connect("1.1.1.1:80").ok()?;
    match sock.local_addr().ok()?.ip() {
        std::net::IpAddr::V4(v4) if !v4.is_loopback() && !v4.is_link_local() => {
            Some(v4.to_string())
        }
        _ => None,
    }
}

impl AppConfig {
    pub fn from_env() -> Result<Self, String> {
        let host = env::var("HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
        let port: u16 = env::var("PORT")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(3000);

        let public_base_url = env::var("PUBLIC_BASE_URL")
            .or_else(|_| env::var("RENDER_EXTERNAL_URL"))
            .unwrap_or_else(|_| format!("http://localhost:{port}"))
            .trim_end_matches('/')
            .to_string();

        let database_url = env::var("DATABASE_URL")
            .unwrap_or_else(|_| "sqlite://data/koma.db?mode=rwc".to_string());

        let storage_mode = match env::var("STORAGE_MODE")
            .unwrap_or_else(|_| "local".to_string())
            .to_lowercase()
            .as_str()
        {
            "s3" => StorageMode::S3,
            _ => StorageMode::Local,
        };

        let local_media_dir = PathBuf::from(
            env::var("LOCAL_MEDIA_DIR").unwrap_or_else(|_| "./data/media".to_string()),
        );

        let benchmark_report_path = PathBuf::from(
            env::var("BENCHMARK_REPORT_PATH")
                .unwrap_or_else(|_| "./benchmarks/latest-report.json".to_string()),
        );

        // DEMO_MODE (or alias DEMO_AUTH) controls quick passwordless showcase login & automatic demo seed (disabled by default in production)
        let demo_mode = env::var("DEMO_MODE")
            .or_else(|_| env::var("DEMO_AUTH"))
            .map(|v| matches!(v.trim().to_lowercase().as_str(), "1" | "true" | "yes" | "on"))
            .unwrap_or(false);

        let oauth_mock_mode = env::var("OAUTH_MOCK_MODE")
            .map(|v| matches!(v.trim().to_lowercase().as_str(), "1" | "true" | "yes" | "on"))
            .unwrap_or(false);

        let lan_base_url = detect_lan_ipv4().map(|ip| format!("http://{ip}:{port}"));

        let s3 = if storage_mode == StorageMode::S3 {
            let endpoint = env::var("S3_ENDPOINT")
                .map_err(|_| "S3_ENDPOINT is required when STORAGE_MODE=s3".to_string())?;
            let region = env::var("S3_REGION").unwrap_or_else(|_| "us-east-1".to_string());
            let bucket = env::var("S3_BUCKET").unwrap_or_else(|_| "koma-media".to_string());
            let access_key = env::var("S3_ACCESS_KEY")
                .map_err(|_| "S3_ACCESS_KEY is required when STORAGE_MODE=s3".to_string())?;
            let secret_key = env::var("S3_SECRET_KEY")
                .map_err(|_| "S3_SECRET_KEY is required when STORAGE_MODE=s3".to_string())?;
            let s3_public = env::var("S3_PUBLIC_BASE_URL")
                .unwrap_or_else(|_| format!("{}/{}", endpoint.trim_end_matches('/'), bucket))
                .trim_end_matches('/')
                .to_string();
            let force_path_style = env::var("S3_FORCE_PATH_STYLE")
                .map(|v| matches!(v.to_lowercase().as_str(), "1" | "true" | "yes"))
                .unwrap_or(true);

            Some(S3Config {
                endpoint,
                region,
                bucket,
                access_key,
                secret_key,
                public_base_url: s3_public,
                force_path_style,
            })
        } else {
            None
        };

        Ok(Self {
            host,
            port,
            public_base_url,
            lan_base_url,
            database_url,
            storage_mode,
            local_media_dir,
            s3,
            benchmark_report_path,
            demo_mode,
            oauth_mock_mode,
        })
    }

    pub fn db_backend(&self) -> DbBackendKind {
        if self.database_url.starts_with("postgres://")
            || self.database_url.starts_with("postgresql://")
        {
            DbBackendKind::Postgres
        } else {
            DbBackendKind::Sqlite
        }
    }
}
