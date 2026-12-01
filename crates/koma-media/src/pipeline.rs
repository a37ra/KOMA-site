use crate::slicer::{slice_strip, RawTile, DEFAULT_MAX_TILE_HEIGHT, WEBP_MAX_SAFE_DIM};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use fast_image_resize::images::{Image, ImageRef};
use fast_image_resize::{FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};
use image::{DynamicImage, ImageReader, Limits};
use koma_core::ImageFormat;
use ravif::{Encoder as AvifEncoder, Img};
use rayon::prelude::*;
use rgb::RGBA8;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;
use thiserror::Error;

pub const DEFAULT_TARGET_WIDTHS: [u32; 4] = [480, 800, 1280, 1920];
pub const MAX_SOURCE_WIDTH: u32 = 8_192;
pub const MAX_SOURCE_HEIGHT: u32 = 85_000;
pub const MAX_SOURCE_PIXELS: u64 = 120_000_000;

#[derive(Debug, Error)]
pub enum MediaError {
    #[error("failed to decode source image: {0}")]
    ImageDecode(#[from] image::ImageError),
    #[error("empty image provided")]
    EmptyImage,
    #[error("image dimensions {width}x{height} exceed safe limits (max {MAX_SOURCE_WIDTH}x{MAX_SOURCE_HEIGHT}, 120 MP)")]
    DimensionsExceeded { width: u32, height: u32 },
    #[error("SIMD resize failed: {0}")]
    Resize(String),
    #[error("AVIF encode failed: {0}")]
    AvifEncode(String),
    #[error("WebP encode failed: {0}")]
    WebpEncode(String),
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
}

/// Reads ONLY the binary container header (PNG IHDR / JPEG SOF / WebP VP8X) without allocating
/// pixel buffers, immediately blocking decompression bombs (e.g. 65000x65000 PNGs).
pub fn inspect_image_dimensions(bytes: &[u8]) -> Result<(u32, u32), MediaError> {
    // Fast-path binary PNG IHDR check (bytes 16..24) before CRC/chunk stream parsing
    if bytes.len() >= 24 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" && &bytes[12..16] == b"IHDR" {
        let w = u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]);
        let h = u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]);
        if w == 0 || h == 0 {
            return Err(MediaError::EmptyImage);
        }
        let px = (w as u64).saturating_mul(h as u64);
        if w > MAX_SOURCE_WIDTH || h > MAX_SOURCE_HEIGHT || px > MAX_SOURCE_PIXELS {
            return Err(MediaError::DimensionsExceeded {
                width: w,
                height: h,
            });
        }
    }

    let reader = ImageReader::new(std::io::Cursor::new(bytes)).with_guessed_format()?;
    let (width, height) = reader.into_dimensions()?;
    if width == 0 || height == 0 {
        return Err(MediaError::EmptyImage);
    }
    let total_pixels = (width as u64).saturating_mul(height as u64);
    if width > MAX_SOURCE_WIDTH || height > MAX_SOURCE_HEIGHT || total_pixels > MAX_SOURCE_PIXELS {
        return Err(MediaError::DimensionsExceeded { width, height });
    }
    Ok((width, height))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineConfig {
    pub max_tile_height: u32,
    pub target_widths: Vec<u32>,
    pub webp_quality: f32,
    pub avif_quality: f32,
    pub avif_speed: u8,
    pub encode_avif: bool,
}

impl Default for PipelineConfig {
    fn default() -> Self {
        Self {
            max_tile_height: DEFAULT_MAX_TILE_HEIGHT,
            target_widths: DEFAULT_TARGET_WIDTHS.to_vec(),
            webp_quality: 86.0,
            avif_quality: 78.0,
            avif_speed: 8,
            encode_avif: true,
        }
    }
}

#[derive(Debug, Clone)]
pub struct EncodedVariant {
    pub width: u32,
    pub height: u32,
    pub format: ImageFormat,
    pub extension: &'static str,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Clone)]
pub struct ProcessedTile {
    pub index: u32,
    pub y_offset: u32,
    pub width: u32,
    pub height: u32,
    pub thumbhash: String,
    pub variants: Vec<EncodedVariant>,
}

#[derive(Debug, Clone)]
pub struct ProcessedAsset {
    pub asset_id: String,
    pub total_width: u32,
    pub total_height: u32,
    pub source_bytes: u64,
    pub tile_count: usize,
    pub processing_ms: u64,
    pub tiles: Vec<ProcessedTile>,
}

pub struct MediaPipeline;

impl MediaPipeline {
    pub fn process_bytes(
        asset_id: &str,
        bytes: &[u8],
        config: &PipelineConfig,
        on_tile_done: Option<&(dyn Fn(usize, usize) + Sync)>,
    ) -> Result<ProcessedAsset, MediaError> {
        let started = Instant::now();
        // O(1) header dimension check BEFORE allocating any RGBA buffers (blocks decompression bombs)
        let _ = inspect_image_dimensions(bytes)?;

        // Support ultra-tall Webtoon strips (up to 40,000 px) safely within bounded RAM
        let mut reader = ImageReader::new(std::io::Cursor::new(bytes)).with_guessed_format()?;
        let mut limits = Limits::default();
        limits.max_image_width = Some(MAX_SOURCE_WIDTH);
        limits.max_image_height = Some(MAX_SOURCE_HEIGHT);
        limits.max_alloc = Some(MAX_SOURCE_PIXELS * 4);
        reader.limits(limits);
        let img = reader.decode()?;
        let total_width = img.width();
        let total_height = img.height();
        if total_width == 0 || total_height == 0 {
            return Err(MediaError::EmptyImage);
        }

        let raw_tiles = slice_strip(&img, config.max_tile_height);
        let tile_count = raw_tiles.len();
        let completed = AtomicUsize::new(0);

        let mut tiles = raw_tiles
            .into_par_iter()
            .map(|tile| {
                let processed = process_single_tile(&tile, config)?;
                let done = completed.fetch_add(1, Ordering::Relaxed) + 1;
                if let Some(cb) = on_tile_done {
                    cb(done, tile_count);
                }
                Ok(processed)
            })
            .collect::<Result<Vec<_>, MediaError>>()?;

        tiles.sort_by_key(|t| t.index);

        Ok(ProcessedAsset {
            asset_id: asset_id.to_string(),
            total_width,
            total_height,
            source_bytes: bytes.len() as u64,
            tile_count,
            processing_ms: started.elapsed().as_millis() as u64,
            tiles,
        })
    }

    pub fn process_dynamic_image(
        asset_id: &str,
        img: &DynamicImage,
        source_bytes: u64,
        config: &PipelineConfig,
    ) -> Result<ProcessedAsset, MediaError> {
        let started = Instant::now();
        let total_width = img.width();
        let total_height = img.height();
        if total_width == 0 || total_height == 0 {
            return Err(MediaError::EmptyImage);
        }

        let raw_tiles = slice_strip(img, config.max_tile_height);
        let tile_count = raw_tiles.len();

        let mut tiles = raw_tiles
            .into_par_iter()
            .map(|tile| process_single_tile(&tile, config))
            .collect::<Result<Vec<_>, MediaError>>()?;

        tiles.sort_by_key(|t| t.index);

        Ok(ProcessedAsset {
            asset_id: asset_id.to_string(),
            total_width,
            total_height,
            source_bytes,
            tile_count,
            processing_ms: started.elapsed().as_millis() as u64,
            tiles,
        })
    }
}

pub fn compute_target_widths(src_width: u32, configured: &[u32]) -> Vec<u32> {
    let mut widths: Vec<u32> = configured
        .iter()
        .copied()
        .filter(|&w| w > 0 && w <= src_width)
        .collect();
    widths.sort_unstable();
    widths.dedup();
    if widths.is_empty() {
        widths.push(src_width.max(1));
    }
    widths
}

pub fn scaled_height(src_w: u32, src_h: u32, dst_w: u32) -> u32 {
    if dst_w >= src_w {
        return src_h;
    }
    (((src_h as u64) * (dst_w as u64) + (src_w as u64 / 2)) / (src_w as u64)).max(1) as u32
}

pub fn resize_rgba_simd(
    src_rgba: &[u8],
    src_w: u32,
    src_h: u32,
    dst_w: u32,
    dst_h: u32,
) -> Result<Vec<u8>, MediaError> {
    if src_w == dst_w && src_h == dst_h {
        return Ok(src_rgba.to_vec());
    }
    let src_img = ImageRef::new(src_w, src_h, src_rgba, PixelType::U8x4)
        .map_err(|e| MediaError::Resize(e.to_string()))?;
    let mut dst_img = Image::new(dst_w, dst_h, PixelType::U8x4);
    let mut resizer = Resizer::new();
    let options =
        ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::Lanczos3));
    resizer
        .resize(&src_img, &mut dst_img, Some(&options))
        .map_err(|e| MediaError::Resize(e.to_string()))?;
    Ok(dst_img.into_vec())
}

pub fn compute_thumbhash(src_rgba: &[u8], src_w: u32, src_h: u32) -> Result<String, MediaError> {
    let max_dim = src_w.max(src_h).max(1);
    let (tw, th) = if max_dim <= 100 {
        (src_w.max(1), src_h.max(1))
    } else {
        let scale = 100.0_f64 / (max_dim as f64);
        let nw = ((src_w as f64) * scale).round().clamp(1.0, 100.0) as u32;
        let nh = ((src_h as f64) * scale).round().clamp(1.0, 100.0) as u32;
        (nw, nh)
    };

    let small = resize_rgba_simd(src_rgba, src_w, src_h, tw, th)?;
    let hash = thumbhash::rgba_to_thumb_hash(tw as usize, th as usize, &small);
    Ok(BASE64.encode(hash))
}

pub fn encode_webp(rgba: &[u8], w: u32, h: u32, quality: f32) -> Result<Vec<u8>, MediaError> {
    let encoder = webp::Encoder::from_rgba(rgba, w, h);
    let mem = encoder.encode(quality);
    Ok(mem.to_vec())
}

pub fn encode_avif(
    rgba: &[u8],
    w: u32,
    h: u32,
    quality: f32,
    speed: u8,
) -> Result<Vec<u8>, MediaError> {
    let pixels: &[RGBA8] = bytemuck_rgba(rgba);
    let img = Img::new(pixels, w as usize, h as usize);
    let res = AvifEncoder::new()
        .with_quality(quality)
        .with_speed(speed)
        .with_num_threads(Some(2))
        .encode_rgba(img)
        .map_err(|e| MediaError::AvifEncode(e.to_string()))?;
    Ok(res.avif_file)
}

fn bytemuck_rgba(bytes: &[u8]) -> &[RGBA8] {
    assert_eq!(bytes.len() % 4, 0, "RGBA buffer length must be divisible by 4");
    // SAFETY: RGBA8 is #[repr(C)] with 4 u8 fields (r, g, b, a) and alignment 1.
    unsafe { std::slice::from_raw_parts(bytes.as_ptr() as *const RGBA8, bytes.len() / 4) }
}

fn process_single_tile(tile: &RawTile, config: &PipelineConfig) -> Result<ProcessedTile, MediaError> {
    let src_rgba = tile.rgba.as_raw();
    let thumbhash = compute_thumbhash(src_rgba, tile.width, tile.height)?;
    let widths = compute_target_widths(tile.width, &config.target_widths);

    let mut variants = Vec::with_capacity(widths.len() * if config.encode_avif { 2 } else { 1 });

    for raw_dst_w in widths {
        let dst_w = raw_dst_w.min(WEBP_MAX_SAFE_DIM);
        let dst_h = scaled_height(tile.width, tile.height, dst_w).min(WEBP_MAX_SAFE_DIM);
        let resized = resize_rgba_simd(src_rgba, tile.width, tile.height, dst_w, dst_h)?;

        let webp_bytes = encode_webp(&resized, dst_w, dst_h, config.webp_quality)?;
        variants.push(EncodedVariant {
            width: dst_w,
            height: dst_h,
            format: ImageFormat::Webp,
            extension: "webp",
            bytes: webp_bytes,
        });

        if config.encode_avif {
            let avif_bytes = encode_avif(
                &resized,
                dst_w,
                dst_h,
                config.avif_quality,
                config.avif_speed,
            )?;
            variants.push(EncodedVariant {
                width: dst_w,
                height: dst_h,
                format: ImageFormat::Avif,
                extension: "avif",
                bytes: avif_bytes,
            });
        }
    }

    Ok(ProcessedTile {
        index: tile.index,
        y_offset: tile.y_offset,
        width: tile.width,
        height: tile.height,
        thumbhash,
        variants,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageFormat as ImgFmt, Rgba, RgbaImage};
    use std::io::Cursor;

    #[test]
    fn test_pipeline_slices_and_encodes_webp_avif_thumbhash() {
        let mut img = RgbaImage::new(800, 1400);
        for (x, y, px) in img.enumerate_pixels_mut() {
            let r = ((x * 255) / 800) as u8;
            let g = ((y * 255) / 1400) as u8;
            let b = (((x ^ y) % 255) as u8).saturating_add(20);
            *px = Rgba([r, g, b, 255]);
        }

        let mut png_bytes = Vec::new();
        DynamicImage::ImageRgba8(img)
            .write_to(&mut Cursor::new(&mut png_bytes), ImgFmt::Png)
            .unwrap();

        let cfg = PipelineConfig {
            target_widths: vec![480, 800],
            ..PipelineConfig::default()
        };

        let asset = MediaPipeline::process_bytes("test-strip", &png_bytes, &cfg, None).unwrap();
        assert_eq!(asset.tile_count, 2);
        assert_eq!(asset.tiles[0].index, 0);
        assert_eq!(asset.tiles[1].index, 1);
        assert!(!asset.tiles[0].thumbhash.is_empty());
        // Check WebP + AVIF for both 480 and 800
        assert_eq!(asset.tiles[0].variants.len(), 4);
    }

    #[test]
    fn test_ultra_tall_20000px_webtoon_strip_exceeding_webp_limit() {
        // 800 x 20,000 px exceeds libwebp's 16,383 px limit if encoded unsliced
        let img = RgbaImage::from_pixel(800, 20_000, Rgba([42, 68, 96, 255]));
        let mut png_bytes = Vec::new();
        DynamicImage::ImageRgba8(img)
            .write_to(&mut Cursor::new(&mut png_bytes), ImgFmt::Png)
            .unwrap();

        let cfg = PipelineConfig {
            max_tile_height: 1152,
            target_widths: vec![480, 800],
            encode_avif: false,
            ..PipelineConfig::default()
        };

        let asset = MediaPipeline::process_bytes("ultra-tall-20k", &png_bytes, &cfg, None).unwrap();
        assert_eq!(asset.total_height, 20_000);
        assert!(asset.tile_count >= 17);
        let sum_h: u32 = asset.tiles.iter().map(|t| t.height).sum();
        assert_eq!(sum_h, 20_000);
        assert!(asset.tiles.iter().all(|t| t.height <= 16_000));
    }

    #[test]
    fn test_decompression_bomb_png_header_rejected_before_decode() {
        // Craft a PNG header claiming 65,000 x 65,000 px (~16.9 GB uncompressed RGBA)
        let mut fake_png = Vec::new();
        fake_png.extend_from_slice(b"\x89PNG\r\n\x1a\n");
        fake_png.extend_from_slice(&13_u32.to_be_bytes()); // IHDR length
        fake_png.extend_from_slice(b"IHDR");
        fake_png.extend_from_slice(&65_000_u32.to_be_bytes()); // width
        fake_png.extend_from_slice(&65_000_u32.to_be_bytes()); // height
        fake_png.push(8); // bit depth
        fake_png.push(6); // color type RGBA
        fake_png.extend_from_slice(&[0, 0, 0]); // compression, filter, interlace
        fake_png.extend_from_slice(&0_u32.to_be_bytes()); // dummy CRC

        let res = inspect_image_dimensions(&fake_png);
        assert!(matches!(
            res,
            Err(MediaError::DimensionsExceeded {
                width: 65_000,
                height: 65_000
            })
        ));
    }
}
