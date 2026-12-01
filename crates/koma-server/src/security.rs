use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use uuid::Uuid;

use crate::error::ApiError;
use crate::models::SocialLinks;

/// Lightweight in-memory per-user and per-key cooldown limiter preventing brute-force & spam.
#[derive(Default)]
pub struct RateLimiter {
    buckets: Mutex<HashMap<(Uuid, &'static str), Instant>>,
    key_buckets: Mutex<HashMap<(String, &'static str), Instant>>,
}

impl RateLimiter {
    pub fn new() -> Self {
        Self {
            buckets: Mutex::new(HashMap::new()),
            key_buckets: Mutex::new(HashMap::new()),
        }
    }

    pub fn check(
        &self,
        user_id: Uuid,
        action: &'static str,
        min_interval_ms: u64,
    ) -> Result<(), ApiError> {
        let now = Instant::now();
        let mut map = self.buckets.lock().unwrap_or_else(|e| e.into_inner());
        if map.len() > 10_000 {
            let cutoff = Duration::from_secs(120);
            map.retain(|_, ts| now.duration_since(*ts) < cutoff);
        }
        let key = (user_id, action);
        if let Some(&prev) = map.get(&key) {
            if now.duration_since(prev) < Duration::from_millis(min_interval_ms) {
                return Err(ApiError::BadRequest(
                    "Слишком частые запросы - подождите секунду и попробуйте снова.".to_string(),
                ));
            }
        }
        map.insert(key, now);
        Ok(())
    }

    pub fn check_key(
        &self,
        raw_key: &str,
        action: &'static str,
        min_interval_ms: u64,
    ) -> Result<(), ApiError> {
        let now = Instant::now();
        let normalized = raw_key.trim().to_lowercase();
        let mut map = self.key_buckets.lock().unwrap_or_else(|e| e.into_inner());
        if map.len() > 10_000 {
            let cutoff = Duration::from_secs(300);
            map.retain(|_, ts| now.duration_since(*ts) < cutoff);
        }
        let key = (normalized, action);
        if let Some(&prev) = map.get(&key) {
            if now.duration_since(prev) < Duration::from_millis(min_interval_ms) {
                return Err(ApiError::BadRequest(
                    "Слишком много попыток подряд - подождите пару секунд и попробуйте снова."
                        .to_string(),
                ));
            }
        }
        map.insert(key, now);
        Ok(())
    }
}

/// Strictly validates a Telegram handle (`@username` or `https://t.me/username`)
/// and always constructs a canonical `https://t.me/{username}` URL so users can
/// never inject `javascript:` or phishing domains!
pub fn sanitize_telegram_handle_or_url(raw: &str) -> Result<String, ApiError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }

    // Allow official Telegram Tribute mini-app links only if under https://t.me/tribute/
    if let Some(rest) = trimmed.strip_prefix("https://t.me/tribute/") {
        if !rest.is_empty()
            && rest.len() <= 80
            && rest
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '?' | '='))
        {
            return Ok(format!("https://t.me/tribute/{rest}"));
        }
    }

    let candidate = trimmed
        .strip_prefix("https://t.me/")
        .or_else(|| trimmed.strip_prefix("http://t.me/"))
        .or_else(|| trimmed.strip_prefix("https://telegram.me/"))
        .or_else(|| trimmed.strip_prefix("t.me/"))
        .unwrap_or(trimmed)
        .trim_start_matches('@')
        .trim_end_matches('/');

    if candidate.len() < 3
        || candidate.len() > 32
        || !candidate
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err(ApiError::BadRequest(
            "Укажите корректный ник Telegram (@username из латиницы, цифр и '_', без посторонних ссылок)."
                .to_string(),
        ));
    }

    Ok(format!("https://t.me/{candidate}"))
}

/// Validates a modern Discord username (`username`, 2..32 chars of `[a-z0-9_.]`, no URLs or `#1234`).
pub fn sanitize_discord_handle(raw: &str) -> Result<String, ApiError> {
    let trimmed = raw.trim().trim_start_matches('@').to_lowercase();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.contains("://") || trimmed.contains('#') {
        return Err(ApiError::BadRequest(
            "Укажите актуальный ник Discord без ссылок и устаревшего тега #0000 (например: rin_ink)."
                .to_string(),
        ));
    }
    if trimmed.len() < 2
        || trimmed.len() > 32
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.')
    {
        return Err(ApiError::BadRequest(
            "Ник Discord может содержать только латинские буквы, цифры, '_' и '.' (от 2 до 32 символов)."
                .to_string(),
        ));
    }
    Ok(trimmed)
}

/// Validates an external HTTPS URL, blocking `javascript:`, `data:`, `vbscript:`, and malformed strings.
pub fn sanitize_https_url(raw: Option<String>, label: &str) -> Result<Option<String>, ApiError> {
    let Some(s) = raw else {
        return Ok(None);
    };
    let trimmed = s.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.len() > 240
        || trimmed
            .chars()
            .any(|c| c.is_whitespace() || matches!(c, '<' | '>' | '"' | '\''))
    {
        return Err(ApiError::BadRequest(format!(
            "Некорректная ссылка в поле «{label}»."
        )));
    }
    let lower = trimmed.to_lowercase();
    let allowed_scheme = lower.starts_with("https://")
        || lower.starts_with("http://localhost")
        || lower.starts_with("http://127.0.0.1");
    if !allowed_scheme {
        return Err(ApiError::BadRequest(format!(
            "Ссылка в поле «{label}» должна начинаться с https://"
        )));
    }
    let after_scheme = trimmed.split("://").nth(1).unwrap_or("");
    let host = after_scheme.split('/').next().unwrap_or("");
    if host.len() < 3 || (!host.contains('.') && !host.starts_with("localhost")) {
        return Err(ApiError::BadRequest(format!(
            "Укажите полный адрес сайта в поле «{label}»."
        )));
    }
    Ok(Some(trimmed.to_string()))
}

pub fn sanitize_social_links(links: SocialLinks) -> Result<SocialLinks, ApiError> {
    let tg = match links.telegram {
        Some(ref s) if !s.trim().is_empty() => Some(sanitize_telegram_handle_or_url(s)?),
        _ => None,
    };
    Ok(SocialLinks {
        boosty: sanitize_https_url(links.boosty, "Boosty")?,
        tribute: sanitize_https_url(links.tribute, "Tribute")?,
        donationalerts: sanitize_https_url(links.donationalerts, "DonationAlerts")?,
        kaspi: sanitize_https_url(links.kaspi, "Kaspi")?,
        patreon: sanitize_https_url(links.patreon, "Patreon")?,
        kofi: sanitize_https_url(links.kofi, "Ko-fi")?,
        telegram: tg,
        website: sanitize_https_url(links.website, "Сайт")?,
        github: sanitize_https_url(links.github, "GitHub")?,
    })
}

/// Checks if uploaded bytes look like an SVG/XML payload (blocked against stored XSS).
pub fn looks_like_svg(filename: &str, content_type: &str, bytes: &[u8]) -> bool {
    let fn_low = filename.trim().to_lowercase();
    let ct_low = content_type.trim().to_lowercase();
    if fn_low.ends_with(".svg") || fn_low.ends_with(".svgz") || ct_low.contains("svg") {
        return true;
    }
    let head_len = bytes.len().min(512);
    let head_ascii = String::from_utf8_lossy(&bytes[..head_len]).to_lowercase();
    head_ascii.contains("<svg") || head_ascii.contains("<!doctype svg")
}

/// Strictly verifies binary image magic bytes, permitting ONLY genuine PNG, JPEG, or WebP files.
/// Blocks polyglots, HTML/JS masquerading as `.png`, SVG, GIF, BMP, TIFF, and archives.
pub fn verify_image_magic_bytes(bytes: &[u8]) -> Result<(&'static str, &'static str), ApiError> {
    if bytes.len() >= 8 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" {
        return Ok(("png", "image/png"));
    }
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return Ok(("jpg", "image/jpeg"));
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Ok(("webp", "image/webp"));
    }
    Err(ApiError::BadRequest(
        "Неподдерживаемый или повреждённый формат изображения. Разрешены только настоящие PNG, JPG и WebP."
            .to_string(),
    ))
}

/// Validates an internal `/media/...` asset URL or external `https://...` image URL,
/// rejecting `javascript:`, `data:`, path traversal (`..`), and `.svg` files.
pub fn sanitize_media_or_https_url(
    raw: Option<String>,
    label: &str,
    preserve_empty: bool,
) -> Result<Option<String>, ApiError> {
    let Some(s) = raw else {
        return Ok(None);
    };
    let trimmed = s.trim();
    if trimmed.is_empty() {
        return Ok(if preserve_empty {
            Some(String::new())
        } else {
            None
        });
    }
    let lower = trimmed.to_lowercase();
    let path_without_query = lower.split('?').next().unwrap_or(&lower);
    if path_without_query.ends_with(".svg") || path_without_query.ends_with(".svgz") {
        return Err(ApiError::BadRequest(format!(
            "SVG не поддерживается для поля «{label}»."
        )));
    }
    if trimmed.starts_with("/media/") {
        if trimmed.len() > 240
            || trimmed.contains("..")
            || trimmed.contains('\\')
            || trimmed
                .chars()
                .any(|c| c.is_whitespace() || matches!(c, '<' | '>' | '"' | '\''))
        {
            return Err(ApiError::BadRequest(format!(
                "Некорректный путь к медиафайлу в поле «{label}»."
            )));
        }
        return Ok(Some(trimmed.to_string()));
    }
    sanitize_https_url(Some(trimmed.to_string()), label)
}

fn ensure_internal_media_path(raw: &str, label: &str, allow_placeholder: bool) -> Result<(), ApiError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || (allow_placeholder && trimmed == "placeholder") {
        return Ok(());
    }
    let lower = trimmed.to_lowercase();
    let path_without_query = lower.split('?').next().unwrap_or(&lower);
    if path_without_query.ends_with(".svg") || path_without_query.ends_with(".svgz") {
        return Err(ApiError::BadRequest(format!(
            "SVG не поддерживается в поле «{label}»."
        )));
    }
    if !trimmed.starts_with("/media/")
        || trimmed.len() > 240
        || trimmed.contains("..")
        || trimmed.contains('\\')
        || trimmed
            .chars()
            .any(|c| c.is_whitespace() || matches!(c, '<' | '>' | '"' | '\''))
    {
        return Err(ApiError::BadRequest(format!(
            "В графе главы разрешены только внутренние медиафайлы платформы (/media/...) - проверьте поле «{label}»."
        )));
    }
    Ok(())
}

/// Strictly validates every asset URL inside a `StoryGraph` so authors/importers cannot inject
/// external tracking pixels, `javascript:`/`data:` URIs, SVG payloads, or path traversal strings.
pub fn validate_story_graph_media_urls(graph: &koma_core::StoryGraph) -> Result<(), ApiError> {
    if let Some(ref theme) = graph.dialogue_theme {
        if let Some(ref frame_url) = theme.frame_image_url {
            ensure_internal_media_path(frame_url, "рамка диалогового окна", false)?;
        }
        if let Some(ref font_url) = theme.custom_font_url {
            ensure_internal_media_path(font_url, "пользовательский шрифт", false)?;
        }
    }
    if let Some(ref aw_img) = graph.afterword_image_url {
        ensure_internal_media_path(aw_img, "иллюстрация послесловия", false)?;
    }
    if let Some(ref thumb_url) = graph.chapter_thumb_url {
        ensure_internal_media_path(thumb_url, "миниатюра главы", false)?;
    }

    for ch in &graph.characters {
        if let Some(ref blip) = ch.voice_blip_url {
            ensure_internal_media_path(blip, &format!("звук голоса персонажа «{}»", ch.name), false)?;
        }
        for (emotion, url) in &ch.emotions {
            ensure_internal_media_path(
                url,
                &format!("эмоция «{emotion}» персонажа «{}»", ch.name),
                true,
            )?;
        }
    }

    for node in &graph.nodes {
        if let Some(ref blip) = node.voice_blip_url {
            ensure_internal_media_path(blip, &format!("звук печати сцены «{}»", node.title), false)?;
        }
        if let Some(ref anim) = node.animated_loop_url {
            ensure_internal_media_path(anim, &format!("анимационная вставка в сцене «{}»", node.title), false)?;
        }
        for sp in &node.sprites {
            ensure_internal_media_path(
                &sp.image_url,
                &format!("спрайт в сцене «{}»", node.title),
                true,
            )?;
        }
        for layer in &node.layers {
            match &layer.content {
                koma_core::LayerContent::TiledImage { tiles, .. } => {
                    for tile in tiles {
                        for variant in &tile.variants {
                            ensure_internal_media_path(
                                &variant.url,
                                &format!("тайл изображения в сцене «{}»", node.title),
                                false,
                            )?;
                        }
                    }
                }
                koma_core::LayerContent::Audio { url, .. } => {
                    ensure_internal_media_path(
                        url,
                        &format!("аудиодорожка в сцене «{}»", node.title),
                        false,
                    )?;
                }
                koma_core::LayerContent::PortraitQuote { avatar_url, .. } => {
                    if let Some(ref av) = avatar_url {
                        ensure_internal_media_path(
                            av,
                            &format!("портрет реплики в главе «{}»", node.title),
                            true,
                        )?;
                    }
                }
                koma_core::LayerContent::ChatThread { messages, .. } => {
                    for msg in messages {
                        if let Some(ref av) = msg.avatar_url {
                            ensure_internal_media_path(
                                av,
                                &format!("аватар чата в главе «{}»", node.title),
                                true,
                            )?;
                        }
                    }
                }
                _ => {}
            }
        }
        for trig in &node.viewport_triggers {
            if let koma_core::TriggerEffect::CrossfadeAudio { url, .. } = &trig.effect {
                ensure_internal_media_path(
                    url,
                    &format!("аудиотриггер в сцене «{}»", node.title),
                    false,
                )?;
            }
        }
    }

    Ok(())
}

/// Verifies audio file magic bytes so arbitrary HTML/JS files can never be uploaded as `.mp3`/`.wav`.
pub fn verify_audio_magic_bytes(bytes: &[u8]) -> Result<(&'static str, &'static str), ApiError> {
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WAVE" {
        return Ok(("wav", "audio/wav"));
    }
    if bytes.len() >= 4 && &bytes[0..4] == b"OggS" {
        return Ok(("ogg", "audio/ogg"));
    }
    if bytes.len() >= 3 && &bytes[0..3] == b"ID3" {
        return Ok(("mp3", "audio/mpeg"));
    }
    if bytes.len() >= 2 && bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0 {
        return Ok(("mp3", "audio/mpeg"));
    }
    Err(ApiError::BadRequest(
        "Неподдерживаемый или повреждённый аудиофайл. Разрешены только настоящие WAV, OGG и MP3."
            .to_string(),
    ))
}

/// Verifies TrueType, OpenType, WOFF, and WOFF2 binary font magic bytes (blocks HTML/JS/SVG disguised as fonts).
pub fn verify_font_magic_bytes(bytes: &[u8]) -> Result<(&'static str, &'static str), ApiError> {
    if bytes.len() >= 4 {
        match &bytes[0..4] {
            b"wOF2" => return Ok(("woff2", "font/woff2")),
            b"wOFF" => return Ok(("woff", "font/woff")),
            b"OTTO" => return Ok(("otf", "font/otf")),
            b"\x00\x01\x00\x00" | b"true" => return Ok(("ttf", "font/ttf")),
            _ => {}
        }
    }
    Err(ApiError::BadRequest(
        "Неподдерживаемый или повреждённый файл шрифта. Разрешены только настоящие .TTF, .OTF, .WOFF и .WOFF2."
            .to_string(),
    ))
}

pub fn escape_html_attr(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 16);
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_verify_image_magic_bytes_whitelist() {
        assert_eq!(
            verify_image_magic_bytes(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR").unwrap(),
            ("png", "image/png")
        );
        assert_eq!(
            verify_image_magic_bytes(b"\xFF\xD8\xFF\xE0\x00\x10JFIF").unwrap(),
            ("jpg", "image/jpeg")
        );
        assert_eq!(
            verify_image_magic_bytes(b"RIFF\x24\x00\x00\x00WEBPVP8 ").unwrap(),
            ("webp", "image/webp")
        );

        // Reject HTML, SVG, GIF, ZIP, MP3 disguised as PNG
        assert!(verify_image_magic_bytes(b"<html><script>alert(1)</script></html>").is_err());
        assert!(verify_image_magic_bytes(b"<svg xmlns=\"http://www.w3.org/2000/svg\"/>").is_err());
        assert!(verify_image_magic_bytes(b"GIF89a\x01\x00\x01\x00").is_err());
        assert!(verify_image_magic_bytes(b"PK\x03\x04fakezip").is_err());
        assert!(verify_image_magic_bytes(b"ID3\x03\x00\x00").is_err());
    }

    #[test]
    fn test_sanitize_media_and_https_urls_blocks_xss_and_traversal() {
        assert_eq!(
            sanitize_media_or_https_url(Some("/media/assets/a1/tile_0.webp".into()), "Обложка", false).unwrap(),
            Some("/media/assets/a1/tile_0.webp".to_string())
        );
        assert!(sanitize_media_or_https_url(
            Some("javascript:alert(document.cookie)".into()),
            "Обложка",
            false
        )
        .is_err());
        assert!(sanitize_media_or_https_url(
            Some("data:image/svg+xml;base64,PHN2Zz4=".into()),
            "Обложка",
            false
        )
        .is_err());
        assert!(sanitize_media_or_https_url(
            Some("/media/../../etc/passwd".into()),
            "Обложка",
            false
        )
        .is_err());
        assert!(sanitize_media_or_https_url(
            Some("https://evil.example/payload.svg".into()),
            "Обложка",
            false
        )
        .is_err());
    }

    #[test]
    fn test_telegram_and_discord_sanitizers() {
        assert_eq!(
            sanitize_telegram_handle_or_url("@koma_creator").unwrap(),
            "https://t.me/koma_creator"
        );
        assert!(sanitize_telegram_handle_or_url("javascript:alert(1)").is_err());
        assert!(sanitize_telegram_handle_or_url("https://phishing.site/login").is_err());
        assert_eq!(sanitize_discord_handle("Rin_Ink.01").unwrap(), "rin_ink.01");
        assert!(sanitize_discord_handle("https://discord.gg/invite").is_err());
    }
}
