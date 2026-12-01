use crate::demo_gen::{encode_png, generate_benchmark_strip};
use crate::pipeline::{
    compute_target_widths, compute_thumbhash, encode_avif, encode_webp, resize_rgba_simd,
    scaled_height, MediaError, PipelineConfig, DEFAULT_TARGET_WIDTHS,
};
use crate::slicer::{slice_strip, DEFAULT_MAX_TILE_HEIGHT};
use chrono::Utc;
use image::imageops::{resize as scalar_resize, FilterType as ScalarFilter};
use image::{DynamicImage, RgbaImage};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::Instant;

pub const BENCHMARK_WIDTH: u32 = 1280;
pub const BENCHMARK_HEIGHT: u32 = 13824;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchmarkReport {
    pub generated_at: String,
    pub cpu_threads: usize,
    pub image_width: u32,
    pub image_height: u32,
    pub megapixels: f64,
    pub tile_count: usize,
    pub tile_height: u32,
    pub source_png_bytes: u64,
    pub decoded_full_vram_bytes: u64,
    pub virtualized_window_vram_bytes: u64,
    pub vram_reduction_x: f64,
    pub scalar_resize_ms: f64,
    pub simd_rayon_resize_ms: f64,
    pub resize_speedup_x: f64,
    pub slice_ms: f64,
    pub thumbhash_ms: f64,
    pub thumbhash_total_bytes: u64,
    pub webp_encode_ms: f64,
    pub avif_encode_ms: f64,
    pub total_pipeline_ms: f64,
    pub throughput_megapixels_per_sec: f64,
    pub total_webp_800w_bytes: u64,
    pub total_avif_800w_bytes: u64,
    pub total_webp_all_widths_bytes: u64,
    pub total_avif_all_widths_bytes: u64,
    pub webp_800w_saving_percent: f64,
    pub avif_800w_saving_percent: f64,
    pub webp_compression_ratio_x: f64,
    pub avif_compression_ratio_x: f64,
}

pub fn run_media_benchmark() -> Result<BenchmarkReport, MediaError> {
    let strip: DynamicImage = generate_benchmark_strip(BENCHMARK_WIDTH, BENCHMARK_HEIGHT);
    let png_bytes = encode_png(&strip)?;
    let source_png_bytes = png_bytes.len() as u64;
    let config = PipelineConfig::default();

    // 1. Measure slicing
    let slice_start = Instant::now();
    let tiles = slice_strip(&strip, DEFAULT_MAX_TILE_HEIGHT);
    let slice_ms = slice_start.elapsed().as_secs_f64() * 1000.0;
    let tile_count = tiles.len();

    let widths = compute_target_widths(BENCHMARK_WIDTH, &DEFAULT_TARGET_WIDTHS);

    // 2. Measure scalar single-thread resize (image::imageops::resize Lanczos3)
    let scalar_start = Instant::now();
    let mut scalar_checksum = 0usize;
    for tile in &tiles {
        for &dst_w in &widths {
            let dst_h = scaled_height(tile.width, tile.height, dst_w);
            let out: RgbaImage = if dst_w == tile.width && dst_h == tile.height {
                tile.rgba.clone()
            } else {
                scalar_resize(&tile.rgba, dst_w, dst_h, ScalarFilter::Lanczos3)
            };
            scalar_checksum = scalar_checksum.wrapping_add(out.as_raw().len());
        }
    }
    std::hint::black_box(scalar_checksum);
    let scalar_resize_ms = scalar_start.elapsed().as_secs_f64() * 1000.0;

    // 3. Measure SIMD (fast_image_resize AVX2/SSE4.1) + Rayon parallel resize
    let simd_start = Instant::now();
    let resized_tiles: Vec<Vec<(u32, u32, Vec<u8>)>> = tiles
        .par_iter()
        .map(|tile| {
            let src_rgba = tile.rgba.as_raw();
            let mut per_width = Vec::with_capacity(widths.len());
            for &dst_w in &widths {
                let dst_h = scaled_height(tile.width, tile.height, dst_w);
                let out = resize_rgba_simd(src_rgba, tile.width, tile.height, dst_w, dst_h)?;
                per_width.push((dst_w, dst_h, out));
            }
            Ok(per_width)
        })
        .collect::<Result<Vec<_>, MediaError>>()?;
    let simd_rayon_resize_ms = simd_start.elapsed().as_secs_f64() * 1000.0;

    // 4. Measure ThumbHash parallel generation
    let thumb_start = Instant::now();
    let thumbhashes: Vec<String> = tiles
        .par_iter()
        .map(|tile| compute_thumbhash(tile.rgba.as_raw(), tile.width, tile.height))
        .collect::<Result<Vec<_>, MediaError>>()?;
    let thumbhash_ms = thumb_start.elapsed().as_secs_f64() * 1000.0;
    let thumbhash_total_bytes: u64 = thumbhashes.iter().map(|s| s.len() as u64).sum();

    // 5. Measure WebP parallel encoding across all tiles and widths
    let webp_start = Instant::now();
    let webp_sizes: Vec<(u64, u64)> = resized_tiles
        .par_iter()
        .map(|variants| {
            let mut w800 = 0u64;
            let mut wall = 0u64;
            for (w, h, rgba) in variants {
                let encoded = encode_webp(rgba, *w, *h, config.webp_quality)?;
                let sz = encoded.len() as u64;
                wall += sz;
                if *w == 800 {
                    w800 += sz;
                }
            }
            Ok((w800, wall))
        })
        .collect::<Result<Vec<_>, MediaError>>()?;
    let webp_encode_ms = webp_start.elapsed().as_secs_f64() * 1000.0;

    let total_webp_800w_bytes: u64 = webp_sizes.iter().map(|(w800, _)| *w800).sum();
    let total_webp_all_widths_bytes: u64 = webp_sizes.iter().map(|(_, wall)| *wall).sum();

    // 6. Measure AVIF parallel encoding across all tiles and widths
    let avif_start = Instant::now();
    let avif_sizes: Vec<(u64, u64)> = resized_tiles
        .par_iter()
        .map(|variants| {
            let mut w800 = 0u64;
            let mut wall = 0u64;
            for (w, h, rgba) in variants {
                let encoded =
                    encode_avif(rgba, *w, *h, config.avif_quality, config.avif_speed)?;
                let sz = encoded.len() as u64;
                wall += sz;
                if *w == 800 {
                    w800 += sz;
                }
            }
            Ok((w800, wall))
        })
        .collect::<Result<Vec<_>, MediaError>>()?;
    let avif_encode_ms = avif_start.elapsed().as_secs_f64() * 1000.0;

    let total_avif_800w_bytes: u64 = avif_sizes.iter().map(|(w800, _)| *w800).sum();
    let total_avif_all_widths_bytes: u64 = avif_sizes.iter().map(|(_, wall)| *wall).sum();

    let total_pipeline_ms =
        slice_ms + simd_rayon_resize_ms + thumbhash_ms + webp_encode_ms + avif_encode_ms;
    let megapixels = (BENCHMARK_WIDTH as f64 * BENCHMARK_HEIGHT as f64) / 1_000_000.0;
    let throughput_megapixels_per_sec = if total_pipeline_ms > 0.0 {
        megapixels / (total_pipeline_ms / 1000.0)
    } else {
        0.0
    };

    let decoded_full_vram_bytes = (BENCHMARK_WIDTH as u64) * (BENCHMARK_HEIGHT as u64) * 4;
    let virtualized_window_vram_bytes = 4_u64 * 800 * 720 * 4;
    let vram_reduction_x =
        decoded_full_vram_bytes as f64 / virtualized_window_vram_bytes as f64;

    let resize_speedup_x = if simd_rayon_resize_ms > 0.0 {
        scalar_resize_ms / simd_rayon_resize_ms
    } else {
        1.0
    };

    let src_f = source_png_bytes as f64;
    let webp_800w_saving_percent =
        ((src_f - total_webp_800w_bytes as f64) / src_f) * 100.0;
    let avif_800w_saving_percent =
        ((src_f - total_avif_800w_bytes as f64) / src_f) * 100.0;
    let webp_compression_ratio_x = if total_webp_800w_bytes > 0 {
        src_f / total_webp_800w_bytes as f64
    } else {
        1.0
    };
    let avif_compression_ratio_x = if total_avif_800w_bytes > 0 {
        src_f / total_avif_800w_bytes as f64
    } else {
        1.0
    };

    Ok(BenchmarkReport {
        generated_at: Utc::now().to_rfc3339(),
        cpu_threads: rayon::current_num_threads(),
        image_width: BENCHMARK_WIDTH,
        image_height: BENCHMARK_HEIGHT,
        megapixels,
        tile_count,
        tile_height: DEFAULT_MAX_TILE_HEIGHT,
        source_png_bytes,
        decoded_full_vram_bytes,
        virtualized_window_vram_bytes,
        vram_reduction_x,
        scalar_resize_ms,
        simd_rayon_resize_ms,
        resize_speedup_x,
        slice_ms,
        thumbhash_ms,
        thumbhash_total_bytes,
        webp_encode_ms,
        avif_encode_ms,
        total_pipeline_ms,
        throughput_megapixels_per_sec,
        total_webp_800w_bytes,
        total_avif_800w_bytes,
        total_webp_all_widths_bytes,
        total_avif_all_widths_bytes,
        webp_800w_saving_percent,
        avif_800w_saving_percent,
        webp_compression_ratio_x,
        avif_compression_ratio_x,
    })
}

pub fn save_benchmark_report(report: &BenchmarkReport, path: &Path) -> Result<(), MediaError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string_pretty(report)
        .map_err(|e| MediaError::Io(std::io::Error::new(std::io::ErrorKind::Other, e)))?;
    std::fs::write(path, json)?;
    Ok(())
}
