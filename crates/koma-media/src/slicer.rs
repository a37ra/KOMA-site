use image::{DynamicImage, RgbaImage};

pub const DEFAULT_MAX_TILE_HEIGHT: u32 = 1152;
pub const MIN_TAIL_TILE_HEIGHT: u32 = 160;
/// Hard safety ceiling strictly below libwebp's 16,383 px dimension limit.
pub const WEBP_MAX_SAFE_DIM: u32 = 16_000;

#[derive(Debug, Clone)]
pub struct RawTile {
    pub index: u32,
    pub y_offset: u32,
    pub width: u32,
    pub height: u32,
    pub rgba: RgbaImage,
}

/// Slices a vertical strip into contiguous horizontal tiles without seams.
/// If the trailing remainder would be narrower than `MIN_TAIL_TILE_HEIGHT`,
/// it is merged into the penultimate tile to prevent sliver artifacts, while
/// strictly respecting `WEBP_MAX_SAFE_DIM` even for 20,000+ px Webtoon strips.
pub fn slice_strip(img: &DynamicImage, max_tile_height: u32) -> Vec<RawTile> {
    let max_h = max_tile_height.clamp(256, WEBP_MAX_SAFE_DIM - MIN_TAIL_TILE_HEIGHT - 1);
    let rgba = img.to_rgba8();
    let width = rgba.width();
    let total_height = rgba.height();

    if width == 0 || total_height == 0 {
        return Vec::new();
    }

    if total_height <= max_h {
        return vec![RawTile {
            index: 0,
            y_offset: 0,
            width,
            height: total_height,
            rgba,
        }];
    }

    let stride = (width as usize) * 4;
    let raw_bytes = rgba.as_raw();
    let mut tiles = Vec::new();
    let mut y: u32 = 0;
    let mut index: u32 = 0;

    while y < total_height {
        let remaining = total_height - y;
        let tile_h = if remaining <= max_h || remaining < max_h.saturating_add(MIN_TAIL_TILE_HEIGHT)
        {
            remaining
        } else {
            max_h
        };

        let start = (y as usize) * stride;
        let end = start + (tile_h as usize) * stride;
        let tile_buf = raw_bytes[start..end].to_vec();
        let tile_rgba = RgbaImage::from_raw(width, tile_h, tile_buf)
            .expect("slice buffer size strictly matches width * tile_h * 4");

        tiles.push(RawTile {
            index,
            y_offset: y,
            width,
            height: tile_h,
            rgba: tile_rgba,
        });

        y += tile_h;
        index += 1;
    }

    tiles
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{DynamicImage, Rgba, RgbaImage};

    #[test]
    fn test_slice_strip_merges_short_tail_and_preserves_height() {
        let img = DynamicImage::ImageRgba8(RgbaImage::from_pixel(100, 1250, Rgba([10, 20, 30, 255])));
        let tiles = slice_strip(&img, 1152);
        assert_eq!(tiles.len(), 1);
        assert_eq!(tiles[0].height, 1250);

        let img2 = DynamicImage::ImageRgba8(RgbaImage::from_pixel(100, 2400, Rgba([10, 20, 30, 255])));
        let tiles2 = slice_strip(&img2, 1152);
        assert_eq!(tiles2.len(), 2);
        assert_eq!(tiles2[0].height, 1152);
        assert_eq!(tiles2[1].height, 1248);
        let sum: u32 = tiles2.iter().map(|t| t.height).sum();
        assert_eq!(sum, 2400);

        let img3 = DynamicImage::ImageRgba8(RgbaImage::from_pixel(100, 6912, Rgba([10, 20, 30, 255])));
        let tiles3 = slice_strip(&img3, 1152);
        assert_eq!(tiles3.len(), 6);
        assert!(tiles3.iter().all(|t| t.height == 1152));
    }
}
