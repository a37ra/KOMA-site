use crate::pipeline::{resize_rgba_simd, scaled_height, MediaError};
use image::{DynamicImage, ImageFormat, RgbaImage};
use rayon::prelude::*;
use std::io::Cursor;

#[derive(Clone, Copy)]
struct Rgb(f32, f32, f32);

impl Rgb {
    const fn from_hex(hex: u32) -> Self {
        Self(
            ((hex >> 16) & 0xFF) as f32,
            ((hex >> 8) & 0xFF) as f32,
            (hex & 0xFF) as f32,
        )
    }

    #[inline]
    fn lerp(self, other: Self, t: f32) -> Self {
        let t = t.clamp(0.0, 1.0);
        Self(
            self.0 + (other.0 - self.0) * t,
            self.1 + (other.1 - self.1) * t,
            self.2 + (other.2 - self.2) * t,
        )
    }

    #[inline]
    fn to_rgba(self, alpha: u8) -> [u8; 4] {
        [
            self.0.round().clamp(0.0, 255.0) as u8,
            self.1.round().clamp(0.0, 255.0) as u8,
            self.2.round().clamp(0.0, 255.0) as u8,
            alpha,
        ]
    }
}

#[inline]
fn hash2(ix: i32, iy: i32) -> f32 {
    let mut n = (ix as u32)
        .wrapping_mul(374_761_393)
        .wrapping_add((iy as u32).wrapping_mul(668_265_263));
    n = (n ^ (n >> 13)).wrapping_mul(1_274_126_177);
    ((n ^ (n >> 16)) & 0xFFFF) as f32 / 65535.0
}

#[inline]
fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[inline]
fn value_noise(x: f32, y: f32) -> f32 {
    let ix = x.floor() as i32;
    let iy = y.floor() as i32;
    let fx = x - ix as f32;
    let fy = y - iy as f32;
    let ux = fx * fx * (3.0 - 2.0 * fx);
    let uy = fy * fy * (3.0 - 2.0 * fy);

    let a = hash2(ix, iy);
    let b = hash2(ix + 1, iy);
    let c = hash2(ix, iy + 1);
    let d = hash2(ix + 1, iy + 1);

    let ab = a + (b - a) * ux;
    let cd = c + (d - c) * ux;
    ab + (cd - ab) * uy
}

#[inline]
fn fbm(mut x: f32, mut y: f32, octaves: usize) -> f32 {
    let mut val = 0.0;
    let mut amp = 0.5;
    let mut norm = 0.0;
    for _ in 0..octaves {
        val += amp * value_noise(x, y);
        norm += amp;
        // Slight rotation per octave removes grid alignment artifacts
        let nx = x * 1.92 - y * 0.48 + 11.3;
        let ny = x * 0.48 + y * 1.92 + 7.7;
        x = nx;
        y = ny;
        amp *= 0.52;
    }
    val / norm.max(0.0001)
}

#[inline]
fn dist_to_segment(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> (f32, f32) {
    let vx = bx - ax;
    let vy = by - ay;
    let wx = px - ax;
    let wy = py - ay;
    let len_sq = vx * vx + vy * vy;
    let t = if len_sq > 1e-6 {
        ((wx * vx + wy * vy) / len_sq).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let dx = px - (ax + t * vx);
    let dy = py - (ay + t * vy);
    ((dx * dx + dy * dy).sqrt(), t)
}

fn render_parallel(width: u32, height: u32, row_fn: impl Fn(u32, &mut [u8]) + Sync) -> DynamicImage {
    let mut buf = vec![0u8; (width as usize) * (height as usize) * 4];
    let stride = (width as usize) * 4;
    buf.par_chunks_exact_mut(stride)
        .enumerate()
        .for_each(|(y, row)| row_fn(y as u32, row));
    DynamicImage::ImageRgba8(
        RgbaImage::from_raw(width, height, buf).expect("valid RGBA dimensions"),
    )
}

pub fn encode_png(img: &DynamicImage) -> Result<Vec<u8>, MediaError> {
    let mut bytes = Vec::new();
    img.write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)?;
    Ok(bytes)
}

/// Generates high-detail cumulus sky, flooded mirror city, and starry night scenes
/// for the featured visual novel "Иллюзия рая" (Illusion of Paradise).
pub fn generate_paradise_scene(scene_idx: u32, width: u32, height: u32) -> DynamicImage {
    let wf = width as f32;
    let hf = height as f32;
    let aspect = wf / hf;

    let sky_zenith = Rgb::from_hex(0x2e82b0);
    let sky_mid = Rgb::from_hex(0x5fa9cb);
    let sky_horizon = Rgb::from_hex(0x9bd0e4);
    let cloud_bright = Rgb::from_hex(0xfbfbfa);
    let cloud_mid = Rgb::from_hex(0xe4ecf2);
    let cloud_shadow = Rgb::from_hex(0xa8bfd1);
    let ink_dark = Rgb::from_hex(0x141920);

    if scene_idx == 2 {
        // Scene 2: Nocturnal starry sky mirrored in still flooded-city water
        let night_top = Rgb::from_hex(0x070e1b);
        let night_mid = Rgb::from_hex(0x102542);
        let night_hor = Rgb::from_hex(0x26547c);
        let star_glow = Rgb::from_hex(0xeaf4ff);

        return render_parallel(width, height, |y, row| {
            let ny = y as f32 / hf;
            let is_water = ny > 0.64;
            let sample_y = if is_water {
                0.64 - (ny - 0.64) * 0.92
            } else {
                ny
            };

            for x in 0..width {
                let nx = x as f32 / wf;
                let ripple = if is_water {
                    ((ny * 190.0 + nx * 24.0).sin()) * 0.004
                } else {
                    0.0
                };
                let sx = (nx + ripple).clamp(0.0, 1.0);
                let sy = sample_y.clamp(0.0, 0.64) / 0.64;

                let mut col = if sy < 0.55 {
                    night_top.lerp(night_mid, sy / 0.55)
                } else {
                    night_mid.lerp(night_hor, (sy - 0.55) / 0.45)
                };

                // Milky way diagonal nebula
                let mw_dist = ((sx - 0.18) * 0.72 - sy * 0.55).abs();
                let mw_nebula = fbm(sx * 5.0 + 3.0, sy * 5.0, 5);
                if mw_dist < 0.32 {
                    let band = (1.0 - mw_dist / 0.32).powf(2.0) * mw_nebula;
                    col = col.lerp(Rgb::from_hex(0x3f78a8), band * 0.55);
                }

                // Crisp starfield
                let cell_x = (sx * 180.0).floor() as i32;
                let cell_y = (sy * 110.0).floor() as i32;
                let star_rnd = hash2(cell_x, cell_y);
                if star_rnd > 0.968 {
                    let cx = (cell_x as f32 + 0.5) / 180.0;
                    let cy = (cell_y as f32 + 0.5) / 110.0;
                    let d = (((sx - cx) * aspect).powi(2) + (sy - cy).powi(2)).sqrt();
                    let s = smoothstep(0.0045, 0.0, d) * ((star_rnd - 0.968) / 0.032);
                    col = col.lerp(star_glow, s);
                }

                // Horizon glow & distant submerged towers
                let tower_h = 0.64 - 0.09 * ((nx * 31.0).floor().sin().abs()) * step_mask(nx, 0.08, 0.42);
                if !is_water && ny > tower_h && ((nx * 31.0).fract() < 0.72) {
                    col = Rgb::from_hex(0x09111c);
                }

                if is_water {
                    col = col.lerp(Rgb::from_hex(0x091829), 0.28);
                    let waterline = smoothstep(0.006, 0.0, (ny - 0.64).abs());
                    col = col.lerp(Rgb::from_hex(0x7cc2e0), waterline * 0.45);
                }

                let off = (x as usize) * 4;
                row[off..off + 4].copy_from_slice(&col.to_rgba(255));
            }
        });
    }

    // Scene 0 (Hero Key Visual with cumulus clouds + lattice tower crane)
    // Scene 1 (Flooded mirror street reflecting the cumulus sky + power lines)
    let has_mirror_water = scene_idx == 1;
    let horizon_y = if has_mirror_water { 0.58 } else { 1.02 };

    render_parallel(width, height, |y, row| {
        let ny = y as f32 / hf;
        let in_water = has_mirror_water && ny > horizon_y;

        for x in 0..width {
            let nx = x as f32 / wf;
            let ripple = if in_water {
                (ny * 220.0 + nx * 18.0).sin() * 0.005 * ((ny - horizon_y) / (1.0 - horizon_y))
            } else {
                0.0
            };

            let sky_x = (nx + ripple).clamp(0.0, 1.0);
            let sky_y = if in_water {
                (horizon_y - (ny - horizon_y) * 0.94).clamp(0.02, horizon_y)
            } else {
                ny
            };

            // Base cerulean sky gradient
            let mut col = if sky_y < 0.5 {
                sky_zenith.lerp(sky_mid, sky_y / 0.5)
            } else {
                sky_mid.lerp(sky_horizon, (sky_y - 0.5) / 0.5)
            };

            // Sculpt towering cumulus cloud mass (centered-left, billowing upward)
            let warp_x = fbm(sky_x * 2.6 + 1.4, sky_y * 2.6 + 0.5, 4) * 0.22;
            let warp_y = fbm(sky_x * 2.6 + 8.1, sky_y * 2.6 + 4.2, 4) * 0.22;
            let detail = fbm(
                (sky_x + warp_x) * 4.8 + (scene_idx as f32) * 2.1,
                (sky_y + warp_y) * 4.6,
                6,
            );
            let fine = fbm(sky_x * 13.0, sky_y * 13.0, 4);

            // Large anvil/cumulus envelope so top-left & top-right corners show pure blue sky
            let dome_a = 1.0
                - (((sky_x - 0.36) * 1.15).powi(2) + ((sky_y - 0.58) * 1.35).powi(2)).sqrt();
            let dome_b = 1.0
                - (((sky_x - 0.66) * 1.45).powi(2) + ((sky_y - 0.64) * 1.45).powi(2)).sqrt();
            let envelope = dome_a.max(dome_b) + (sky_y - 0.45) * 0.35;
            let density = envelope * 0.68 + detail * 0.58 + fine * 0.14 - 0.52;

            if density > 0.0 {
                let alpha = smoothstep(0.0, 0.13, density);
                // Directional sunlight from upper-left
                let light_probe = envelope * 0.68
                    + fbm(
                        (sky_x - 0.025 + warp_x) * 4.8 + (scene_idx as f32) * 2.1,
                        (sky_y - 0.03 + warp_y) * 4.6,
                        5,
                    ) * 0.58
                    - 0.52;
                let sunlit = ((light_probe - density) * 5.2 + 0.62).clamp(0.0, 1.0);
                let rim = smoothstep(0.02, 0.16, density) * (1.0 - smoothstep(0.16, 0.42, density));

                let mut cloud_col = cloud_shadow.lerp(cloud_mid, sunlit);
                cloud_col = cloud_col.lerp(cloud_bright, (sunlit.powf(1.6) + rim * 0.55).min(1.0));
                col = col.lerp(cloud_col, alpha);
            }

            if scene_idx == 0 && !in_water {
                // Crisp diagonal black lattice tower crane in upper-right (inspired by Reference 1)
                let (d_top, t_boom) = dist_to_segment(nx * aspect, ny, 1.16 * aspect, 0.31, 0.67 * aspect, 0.06);
                let (d_bot, _) = dist_to_segment(nx * aspect, ny, 1.16 * aspect, 0.365, 0.665 * aspect, 0.095);
                let (d_tip, _) = dist_to_segment(nx * aspect, ny, 0.67 * aspect, 0.06, 0.665 * aspect, 0.095);
                let (d_cable, _) = dist_to_segment(nx * aspect, ny, 0.70 * aspect, 0.09, 0.70 * aspect, 0.24);

                let mut crane_alpha: f32 = 0.0;
                if d_top < 0.0032 {
                    crane_alpha = crane_alpha.max(smoothstep(0.0032, 0.0012, d_top));
                }
                if d_bot < 0.0036 {
                    crane_alpha = crane_alpha.max(smoothstep(0.0036, 0.0014, d_bot));
                }
                if d_tip < 0.0035 {
                    crane_alpha = crane_alpha.max(smoothstep(0.0035, 0.0014, d_tip));
                }
                if d_cable < 0.0016 {
                    crane_alpha = crane_alpha.max(smoothstep(0.0016, 0.0005, d_cable) * 0.75);
                }

                // Truss cross-bracing inside crane boom
                if t_boom > 0.01 && t_boom < 0.99 {
                    let top_x = (1.16 + (0.67 - 1.16) * t_boom) * aspect;
                    let top_y = 0.31 + (0.06 - 0.31) * t_boom;
                    let bot_x = (1.16 + (0.665 - 1.16) * t_boom) * aspect;
                    let bot_y = 0.365 + (0.095 - 0.365) * t_boom;
                    let seg_idx = (t_boom * 14.0).floor();
                    let seg_f = (t_boom * 14.0).fract();
                    let target_y = if (seg_idx as i32) % 2 == 0 {
                        top_y + (bot_y - top_y) * seg_f
                    } else {
                        bot_y + (top_y - bot_y) * seg_f
                    };
                    let target_x = top_x + (bot_x - top_x) * 0.5;
                    let d_brace = ((nx * aspect - target_x).powi(2) + (ny - target_y).powi(2)).sqrt();
                    if d_brace < 0.012 && (ny >= top_y - 0.004 && ny <= bot_y + 0.004) {
                        let strut = ((t_boom * 14.0 * std::f32::consts::PI).sin()).abs();
                        if strut < 0.22 {
                            crane_alpha = crane_alpha.max(0.85);
                        }
                    }
                }

                // Bottom-right dark architectural rooftop corner silhouette
                let roof_line = 1.24 - (nx - 0.78) * 1.42;
                if nx > 0.78 && ny > roof_line {
                    crane_alpha = 1.0;
                }

                if crane_alpha > 0.0 {
                    col = col.lerp(ink_dark, crane_alpha);
                }
            }

            if has_mirror_water {
                // Utility pole silhouette & power catenary curve
                let pole_d = (nx - 0.16).abs();
                if !in_water && pole_d < 0.0045 && ny > 0.18 {
                    col = ink_dark;
                }
                let wire_y = 0.22 + (nx - 0.16) * 0.24 + ((nx - 0.52).powi(2)) * 0.18;
                if !in_water && nx >= 0.16 && (ny - wire_y).abs() < 0.0018 {
                    col = col.lerp(ink_dark, 0.8);
                }
                if in_water {
                    col = col.lerp(Rgb::from_hex(0x28678a), 0.18);
                    let seam = smoothstep(0.005, 0.0, (ny - horizon_y).abs());
                    col = col.lerp(cloud_bright, seam * 0.55);
                }
            }

            let grain = (hash2(x as i32, y as i32) - 0.5) * 3.5;
            let out = Rgb(col.0 + grain, col.1 + grain, col.2 + grain);
            let off = (x as usize) * 4;
            row[off..off + 4].copy_from_slice(&out.to_rgba(255));
        }
    })
}

#[inline]
fn step_mask(x: f32, a: f32, b: f32) -> f32 {
    if x >= a && x <= b {
        1.0
    } else {
        0.0
    }
}

/// Extends an optional top anime illustration (9:16) seamlessly into a full 5-tile vertical webtoon strip.
pub fn generate_extended_manhwa_strip(
    top_artwork: Option<&DynamicImage>,
    width: u32,
    total_height: u32,
) -> DynamicImage {
    let mut base = generate_atrium_manhwa_strip(width, total_height).to_rgba8();

    if let Some(top) = top_artwork {
        let top_rgba = top.to_rgba8();
        let dst_h = scaled_height(top_rgba.width(), top_rgba.height(), width)
            .min(total_height.saturating_sub(600));
        if let Ok(resized_top) =
            resize_rgba_simd(top_rgba.as_raw(), top_rgba.width(), top_rgba.height(), width, dst_h)
        {
            let blend_band = 240_u32.min(dst_h / 3);
            let blend_start = dst_h.saturating_sub(blend_band);
            let stride = (width as usize) * 4;
            let dst_raw = base.as_mut();

            for y in 0..dst_h {
                let alpha = if y < blend_start {
                    1.0
                } else {
                    1.0 - smoothstep(blend_start as f32, dst_h as f32, y as f32)
                };
                let row_off = (y as usize) * stride;
                for x in 0..(width as usize) {
                    let px = row_off + x * 4;
                    for c in 0..3 {
                        let src_v = resized_top[px + c] as f32;
                        let bg_v = dst_raw[px + c] as f32;
                        dst_raw[px + c] = (src_v * alpha + bg_v * (1.0 - alpha)).round() as u8;
                    }
                    dst_raw[px + 3] = 255;
                }
            }
        }
    }

    DynamicImage::ImageRgba8(base)
}

/// Generates a vertical webtoon descent through sunlit cloud layers into a misty teal spire city.
pub fn generate_atrium_manhwa_strip(width: u32, height: u32) -> DynamicImage {
    let wf = width as f32;
    let hf = height as f32;

    let cloud_white = Rgb::from_hex(0xf4f7f8);
    let mist_teal = Rgb::from_hex(0x9ac7cb);
    let sky_pale = Rgb::from_hex(0xcce4ee);
    let dusk_slate = Rgb::from_hex(0x283840);
    let warm_gold = Rgb::from_hex(0xf3dfb6);

    render_parallel(width, height, |y, row| {
        let ny = y as f32 / hf;
        for x in 0..width {
            let nx = x as f32 / wf;

            let mut col = if ny < 0.35 {
                cloud_white.lerp(sky_pale, ny / 0.35)
            } else if ny < 0.75 {
                sky_pale.lerp(mist_teal, (ny - 0.35) / 0.40)
            } else {
                mist_teal.lerp(dusk_slate, (ny - 0.75) / 0.25)
            };

            // Volumetric cloud layers along the vertical descent
            let c_noise = fbm(nx * 3.8 + 2.0, ny * 14.0, 5);
            let cloud_band = smoothstep(0.47, 0.72, c_noise) * (1.0 - smoothstep(0.78, 0.96, ny));
            col = col.lerp(cloud_white, cloud_band * 0.82);

            // Diagonal sunbeams piercing the clouds
            let beam = ((nx * 2.8 - ny * 7.5).sin() * 0.5 + 0.5).powf(8.0);
            col = col.lerp(cloud_white, beam * 0.32);

            // Bottom spire city silhouettes & warm window lights
            if ny > 0.78 {
                let col_idx = (nx * 22.0).floor();
                let local_x = (nx * 22.0).fract();
                let spire_top = 0.80 + 0.13 * hash2(col_idx as i32, 19);
                if ny > spire_top && local_x > 0.12 && local_x < 0.88 {
                    let depth_tint = Rgb::from_hex(0x18242b).lerp(mist_teal, 0.18);
                    col = depth_tint;
                    // Tiny warm window lights
                    let wy = ((ny - spire_top) * 140.0).floor() as i32;
                    let wx = (local_x * 6.0).floor() as i32;
                    if hash2(col_idx as i32 * 13 + wx, wy) > 0.86 {
                        col = warm_gold;
                    }
                }
            }

            let grain = (hash2(x as i32, y as i32) - 0.5) * 3.0;
            let out = Rgb(col.0 + grain, col.1 + grain, col.2 + grain);
            let off = (x as usize) * 4;
            row[off..off + 4].copy_from_slice(&out.to_rgba(255));
        }
    })
}

/// Generates crisp monochrome Japanese manga pages with diagonal gutters, screentone dots, and eclipse accents.
pub fn generate_midnight_berry_page(page_num: u32, width: u32, height: u32) -> DynamicImage {
    let wf = width as f32;
    let hf = height as f32;
    let paper = Rgb::from_hex(0xf5f3ee);
    let ink = Rgb::from_hex(0x121418);
    let crimson = Rgb::from_hex(0x7c1034);

    render_parallel(width, height, |y, row| {
        let ny = y as f32 / hf;
        for x in 0..width {
            let nx = x as f32 / wf;

            let in_margin = nx < 0.048 || nx > 0.952 || ny < 0.038 || ny > 0.962;
            let diag_split = 0.46 + (nx - 0.5) * (if page_num % 2 == 0 { 0.16 } else { -0.16 });
            let vert_split = 0.54;
            let in_h_gutter = (ny - diag_split).abs() < 0.013;
            let in_v_gutter = ny > diag_split + 0.013 && (nx - vert_split).abs() < 0.012 && page_num != 3;

            if in_margin || in_h_gutter || in_v_gutter {
                let off = (x as usize) * 4;
                row[off..off + 4].copy_from_slice(&paper.to_rgba(255));
                continue;
            }

            let is_border = nx < 0.054
                || nx > 0.946
                || ny < 0.043
                || ny > 0.957
                || (ny - diag_split).abs() < 0.017
                || (ny > diag_split && (nx - vert_split).abs() < 0.016 && page_num != 3);

            if is_border {
                let off = (x as usize) * 4;
                row[off..off + 4].copy_from_slice(&ink.to_rgba(255));
                continue;
            }

            // Halftone screentone dot pattern (rotated 45 deg)
            let rx = (x as f32 * 0.7071 - y as f32 * 0.7071) / 5.2;
            let ry = (x as f32 * 0.7071 + y as f32 * 0.7071) / 5.2;
            let dot_dist = ((rx.fract() - 0.5).powi(2) + (ry.fract() - 0.5).powi(2)).sqrt();

            let mut col = paper;
            if ny < diag_split {
                // Upper dramatic eclipse & lighthouse panel
                let moon_x = 0.34 + (page_num as f32 % 3.0) * 0.14;
                let moon_y = 0.22;
                let dx = (nx - moon_x) * (wf / hf);
                let dy = ny - moon_y;
                let dist = (dx * dx + dy * dy).sqrt();

                let tone_density = (0.68 - ny * 0.85).clamp(0.15, 0.65);
                if dot_dist < tone_density * 0.68 {
                    col = ink;
                }

                if dist < 0.105 {
                    col = if page_num >= 3 && dist < 0.082 {
                        crimson
                    } else if dist > 0.088 {
                        paper
                    } else {
                        ink
                    };
                }

                // Lighthouse & cliff silhouette
                let cliff = 0.36 + 0.06 * (nx * 8.0).sin();
                let in_tower = (nx - 0.72).abs() < (0.022 + (ny - 0.16).max(0.0) * 0.05) && ny > 0.16;
                if (ny > cliff && nx > 0.55) || in_tower {
                    col = ink;
                }
                // Lighthouse light beam on page 3 & 4
                if page_num >= 3 && ny > 0.15 && ny < 0.22 && nx < 0.72 {
                    let beam_half = (0.72 - nx) * 0.14 + 0.008;
                    if (ny - 0.18).abs() < beam_half {
                        col = paper;
                    }
                }
            } else {
                // Lower kinetic action panels with radial speed lines
                let cx = if page_num == 3 { 0.5 } else { 0.28 };
                let cy = 0.72;
                let angle = (ny - cy).atan2((nx - cx) * (wf / hf));
                let radius = (((nx - cx) * (wf / hf)).powi(2) + (ny - cy).powi(2)).sqrt();
                let spoke = ((angle * 68.0).sin() * 0.5 + 0.5).powf(5.0);

                if radius > 0.14 && spoke > 0.55 {
                    col = ink;
                } else if dot_dist < (radius * 0.55).clamp(0.0, 0.42) {
                    col = ink;
                }
            }

            let off = (x as usize) * 4;
            row[off..off + 4].copy_from_slice(&col.to_rgba(255));
        }
    })
}

/// Generates a nocturnal forest shrine clearing companion scene in the Quiet Grove palette.
pub fn generate_quiet_grove_scene(scene_idx: u32, width: u32, height: u32) -> DynamicImage {
    let wf = width as f32;
    let hf = height as f32;
    let aspect = wf / hf;

    let night = Rgb::from_hex(0x0c1817);
    let deep_teal = Rgb::from_hex(0x183532);
    let moss = Rgb::from_hex(0x2f5222);
    let firefly = Rgb::from_hex(0xe8e29b);

    render_parallel(width, height, |y, row| {
        let ny = y as f32 / hf;
        for x in 0..width {
            let nx = x as f32 / wf;
            let mist = fbm(nx * 4.5 + scene_idx as f32, ny * 3.5, 5);
            let mut col = night.lerp(deep_teal, (1.0 - ny) * 0.75 + mist * 0.35);

            // Central sanctuary glow
            let dx = (nx - 0.5) * aspect;
            let dy = ny - 0.48;
            let r = (dx * dx + dy * dy).sqrt();
            if r < 0.42 {
                col = col.lerp(moss, (1.0 - r / 0.42).powf(2.0) * 0.55);
                col = col.lerp(firefly, (1.0 - r / 0.42).powf(4.5) * 0.65);
            }

            // Cedar trunks on left and right edges
            let trunk_mask = (nx < 0.11 || nx > 0.89)
                || ((nx - 0.19).abs() < 0.028 && ny > 0.08)
                || ((nx - 0.81).abs() < 0.028 && ny > 0.08);
            if trunk_mask {
                col = Rgb::from_hex(0x081110);
            }

            // Glowing fireflies
            let gx = (nx * 36.0).floor() as i32;
            let gy = (ny * 22.0).floor() as i32;
            let rnd = hash2(gx + (scene_idx as i32) * 31, gy);
            if rnd > 0.91 {
                let fx = (gx as f32 + 0.5) / 36.0;
                let fy = (gy as f32 + 0.5) / 22.0;
                let fd = (((nx - fx) * aspect).powi(2) + (ny - fy).powi(2)).sqrt();
                let glow = smoothstep(0.018, 0.0, fd);
                col = col.lerp(firefly, glow);
            }

            let off = (x as usize) * 4;
            row[off..off + 4].copy_from_slice(&col.to_rgba(255));
        }
    })
}

/// Generates Persona-inspired high-contrast cyan/black/white graphic halftone art for "Протокол KOMA".
pub fn generate_protocol_graphic_panel(panel_idx: u32, width: u32, height: u32) -> DynamicImage {
    let wf = width as f32;
    let hf = height as f32;

    let black = Rgb::from_hex(0x0a0e15);
    let deep_cyan = Rgb::from_hex(0x164c6b);
    let ice_cyan = Rgb::from_hex(0x6ac3de);
    let paper_white = Rgb::from_hex(0xf2f6f8);

    render_parallel(width, height, |y, row| {
        let ny = y as f32 / hf;
        for x in 0..width {
            let nx = x as f32 / wf;

            let rx = (x as f32 * 0.866 - y as f32 * 0.5) / 6.0;
            let ry = (x as f32 * 0.5 + y as f32 * 0.866) / 6.0;
            let dot = ((rx.fract() - 0.5).powi(2) + (ry.fract() - 0.5).powi(2)).sqrt();

            let cx = if panel_idx % 2 == 0 { 0.56 } else { 0.44 };
            let cy = 0.48;
            let dx = nx - cx;
            let dy = ny - cy;
            let dist = (dx * dx + dy * dy * 1.45).sqrt();

            let mut col = if dist < 0.16 {
                // Stylised cyber-iris / core reflection
                if dist < 0.055 {
                    black
                } else if ny > cy + 0.02 {
                    paper_white.lerp(ice_cyan, (dist / 0.16).clamp(0.0, 1.0))
                } else {
                    deep_cyan.lerp(ice_cyan, 1.0 - dist / 0.16)
                }
            } else if dist < 0.36 {
                let shade = (dist - 0.16) / 0.20;
                if dot < shade * 0.58 {
                    deep_cyan
                } else {
                    ice_cyan.lerp(paper_white, 0.35)
                }
            } else {
                // Bold diagonal graphic hair-strands / shards
                let shard = ((nx * 7.5 + ny * 2.4).sin()) * 0.5 + 0.5;
                if shard > 0.62 {
                    black
                } else if dot < 0.36 {
                    deep_cyan
                } else {
                    ice_cyan
                }
            };

            // Razor-sharp diagonal UI targeting vectors (lines only, zero text)
            let (d_vec1, _) = dist_to_segment(nx, ny, 0.08, 0.14, 0.72, 0.54);
            let (d_vec2, _) = dist_to_segment(nx, ny, 0.14, 0.86, 0.68, 0.44);
            if d_vec1 < 0.0025 || d_vec2 < 0.002 {
                col = paper_white;
            }

            let off = (x as usize) * 4;
            row[off..off + 4].copy_from_slice(&col.to_rgba(255));
        }
    })
}

/// Generates a rich 1280x13824 benchmark manhwa strip combining all 3 palettes and high-frequency detail.
pub fn generate_benchmark_strip(width: u32, height: u32) -> DynamicImage {
    let wf = width as f32;
    let hf = height as f32;

    let c_indigo = Rgb::from_hex(0x16202b);
    let c_ocean = Rgb::from_hex(0x114665);
    let c_berry = Rgb::from_hex(0x720f32);
    let c_frost = Rgb::from_hex(0xb9cece);
    let c_breeze = Rgb::from_hex(0x95c8cc);
    let c_charcoal = Rgb::from_hex(0x5d5a53);
    let c_night = Rgb::from_hex(0x11201e);
    let c_herb = Rgb::from_hex(0x375a17);
    let c_olive = Rgb::from_hex(0xc2c08a);

    render_parallel(width, height, |y, row| {
        let ny = y as f32 / hf;
        let band = (ny * 12.0).floor();
        let local_y = (ny * 12.0).fract();

        let (c1, c2, accent) = match (band as u32) % 3 {
            0 => (c_indigo, c_ocean, c_berry),
            1 => (c_frost, c_breeze, c_charcoal),
            _ => (c_night, c_herb, c_olive),
        };

        for x in 0..width {
            let nx = x as f32 / wf;
            let grain = (hash2(x as i32, y as i32) - 0.5) * 14.0;
            let wave = 0.5 + 0.5 * (nx * 14.0 + local_y * 8.0 + band).sin();
            let mut col = c1.lerp(c2, local_y * 0.7 + wave * 0.3);

            let cx = 0.5 + 0.25 * (band * 1.1).sin();
            let dx = nx - cx;
            let dy = local_y - 0.5;
            let r = (dx * dx + dy * dy).sqrt();
            if r < 0.25 {
                col = col.lerp(accent, (1.0 - r / 0.25).powf(1.5));
            }
            if nx < 0.03 || nx > 0.97 || local_y < 0.015 {
                col = c_indigo;
            }

            let final_col = Rgb(col.0 + grain, col.1 + grain, col.2 + grain);
            let off = (x as usize) * 4;
            row[off..off + 4].copy_from_slice(&final_col.to_rgba(255));
        }
    })
}
