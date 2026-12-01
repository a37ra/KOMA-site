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

/// Scans horizontal rows inside `[min_cut..=target_cut]` for the cleanest panel gutter
/// (uniform solid color or minimal horizontal/vertical contrast) so Webtoon slicing never
/// cuts speech bubbles or character faces in half when a gutter is nearby.
fn find_smart_gutter_cut(
    raw_bytes: &[u8],
    width: u32,
    stride: usize,
    min_cut: u32,
    target_cut: u32,
) -> u32 {
    if min_cut >= target_cut || width < 16 {
        return target_cut;
    }

    let sample_step = ((width / 64).max(1) as usize) * 4;
    let mut best_y = target_cut;
    let mut best_score = u64::MAX;

    // Scan backwards from target_cut so we keep tiles reasonably tall while snapping to the nearest clean gutter
    let mut y = target_cut;
    while y >= min_cut {
        let row_start = (y as usize) * stride;
        let prev_start = (y.saturating_sub(1) as usize) * stride;
        let r0 = raw_bytes[row_start] as i32;
        let g0 = raw_bytes[row_start + 1] as i32;
        let b0 = raw_bytes[row_start + 2] as i32;

        let mut row_variance: u64 = 0;
        let mut samples: u64 = 0;
        let mut off = 0;
        while off + 3 < stride {
            let r = raw_bytes[row_start + off] as i32;
            let g = raw_bytes[row_start + off + 1] as i32;
            let b = raw_bytes[row_start + off + 2] as i32;

            let pr = raw_bytes[prev_start + off] as i32;
            let pg = raw_bytes[prev_start + off + 1] as i32;
            let pb = raw_bytes[prev_start + off + 2] as i32;

            let h_diff = (r - r0).unsigned_abs() + (g - g0).unsigned_abs() + (b - b0).unsigned_abs();
            let v_diff = (r - pr).unsigned_abs() + (g - pg).unsigned_abs() + (b - pb).unsigned_abs();
            row_variance += (h_diff as u64) + (v_diff as u64) * 2;
            samples += 1;
            off += sample_step;
        }

        let avg_diff = row_variance / samples.max(1);
        // Tiny distance penalty (1 unit per 64px away from target_cut) favors cuts closer to max_h when gutters tie
        let dist_penalty = ((target_cut - y) / 64) as u64;
        let total_score = avg_diff + dist_penalty;

        if avg_diff <= 2 {
            // Found a pure solid gutter line right near target_cut!
            return y;
        }
        if total_score < best_score {
            best_score = total_score;
            best_y = y;
        }
        if y == min_cut {
            break;
        }
        y -= 1;
    }

    // Only snap away from target_cut if the best row actually looks much calmer than busy line-art (avg_diff < 18)
    if best_score < 18 {
        best_y
    } else {
        target_cut
    }
}

/// Slices a vertical strip into contiguous horizontal tiles without seams, snapping cut lines
/// to uniform inter-panel gutters whenever possible.
/// If the trailing remainder would be narrower than `MIN_TAIL_TILE_HEIGHT`,
/// it is merged into the penultimate tile to prevent sliver artifacts, while
/// strictly respecting `WEBP_MAX_SAFE_DIM` even for 80,000+ px Webtoon strips.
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
            let target_cut = y + max_h;
            let search_window = (max_h * 28 / 100).clamp(96, 360);
            let min_cut = target_cut.saturating_sub(search_window).max(y + 200);
            let smart_cut = find_smart_gutter_cut(raw_bytes, width, stride, min_cut, target_cut);
            smart_cut - y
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

    #[test]
    fn test_smart_gutter_cut_snaps_to_solid_inter_panel_gap() {
        // Build a 120x2600 strip filled with noisy artwork around y=1152,
        // and a clean white inter-panel gutter band at y=980..1020.
        let mut rgba = RgbaImage::new(120, 2600);
        for y in 0..2600 {
            for x in 0..120 {
                if (980..=1020).contains(&y) {
                    rgba.put_pixel(x, y, Rgba([255, 255, 255, 255]));
                } else {
                    let v = (((x * 37 + y * 91) % 220) + 15) as u8;
                    rgba.put_pixel(x, y, Rgba([v, 240 - v, (x * 2) as u8, 255]));
                }
            }
        }
        let tiles = slice_strip(&DynamicImage::ImageRgba8(rgba), 1152);
        assert!(
            (980..=1020).contains(&tiles[0].height),
            "expected smart gutter cut inside 980..=1020, got {}",
            tiles[0].height
        );
        let total: u32 = tiles.iter().map(|t| t.height).sum();
        assert_eq!(total, 2600);
    }
}
