pub mod benchmark;
pub mod demo_gen;
pub mod pipeline;
pub mod slicer;

pub use benchmark::{run_media_benchmark, save_benchmark_report, BenchmarkReport};
pub use image::DynamicImage;

pub fn load_image_from_memory(bytes: &[u8]) -> Result<DynamicImage, image::ImageError> {
    image::load_from_memory(bytes)
}
pub use pipeline::{
    compute_thumbhash, inspect_image_dimensions, resize_rgba_simd, EncodedVariant, MediaError,
    MediaPipeline, PipelineConfig, ProcessedAsset, ProcessedTile, DEFAULT_TARGET_WIDTHS,
    MAX_SOURCE_HEIGHT, MAX_SOURCE_PIXELS, MAX_SOURCE_WIDTH,
};
pub use slicer::{slice_strip, RawTile, DEFAULT_MAX_TILE_HEIGHT, MIN_TAIL_TILE_HEIGHT};
