import { useEffect, useState } from "react";

export interface DominantPalette {
  r: number;
  g: number;
  b: number;
  rgb: string;
  glow: (alpha?: number) => string;
  tint: (alpha?: number) => string;
  border: (alpha?: number) => string;
}

const CACHE = new Map<string, [number, number, number]>();

const FALLBACK_SWATCHES: Array<[number, number, number]> = [
  [184, 42, 92],   // berry crimson
  [56, 130, 198],  // cerulean cobalt
  [124, 77, 214],  // twilight violet
  [28, 158, 142],  // deep teal
  [206, 118, 46],  // warm amber
  [74, 114, 186],  // midnight slate blue
  [164, 58, 136],  // plum rose
  [54, 146, 108],  // jade pine
];

function hashSeed(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function makePalette(rgbTuple: [number, number, number]): DominantPalette {
  const [r, g, b] = rgbTuple;
  const rgb = `${r}, ${g}, ${b}`;
  return {
    r,
    g,
    b,
    rgb,
    glow: (alpha = 0.34) => `rgba(${rgb}, ${alpha})`,
    tint: (alpha = 0.16) => `rgba(${rgb}, ${alpha})`,
    border: (alpha = 0.48) => `rgba(${rgb}, ${alpha})`,
  };
}

export function fallbackPaletteForSeed(seed: string): DominantPalette {
  const idx = hashSeed(seed || "koma") % FALLBACK_SWATCHES.length;
  return makePalette(FALLBACK_SWATCHES[idx]);
}

function boostSaturationAndLuma(
  r: number,
  g: number,
  b: number,
): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  let l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  // Keep glow vivid and never muddy black or blown-out white
  s = Math.min(0.82, Math.max(0.38, s * 1.25));
  l = Math.min(0.62, Math.max(0.34, l));

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

export async function extractDominantRgb(
  imageUrl: string,
): Promise<[number, number, number] | null> {
  if (!imageUrl) return null;
  const cached = CACHE.get(imageUrl);
  if (cached) return cached;

  return new Promise((resolve) => {
    const img = new Image();
    const isCrossOrigin =
      typeof window !== "undefined" &&
      /^https?:\/\//i.test(imageUrl) &&
      !imageUrl.startsWith(window.location.origin);
    if (isCrossOrigin) {
      img.crossOrigin = "anonymous";
    }
    img.decoding = "async";
    img.onload = () => {
      try {
        const size = 28;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Weighted vibrant average: favor saturated non-extreme pixels
        let wr = 0;
        let wg = 0;
        let wb = 0;
        let totalW = 0;
        let fallbackR = 0;
        let fallbackG = 0;
        let fallbackB = 0;
        let fallbackCount = 0;

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 140) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          const sat = max === 0 ? 0 : (max - min) / max;

          fallbackR += r;
          fallbackG += g;
          fallbackB += b;
          fallbackCount += 1;

          if (luma < 22 || luma > 240) continue;
          const w = 0.25 + sat * sat * 3.5;
          wr += r * w;
          wg += g * w;
          wb += b * w;
          totalW += w;
        }

        let result: [number, number, number];
        if (totalW > 1) {
          result = boostSaturationAndLuma(
            wr / totalW,
            wg / totalW,
            wb / totalW,
          );
        } else if (fallbackCount > 0) {
          const avgR = fallbackR / fallbackCount;
          const avgG = fallbackG / fallbackCount;
          const avgB = fallbackB / fallbackCount;
          const spread =
            Math.max(avgR, avgG, avgB) - Math.min(avgR, avgG, avgB);
          if (spread < 10 && avgR < 45) {
            // Nearly monochrome dark placeholder — let caller use curated seed tint
            resolve(null);
            return;
          }
          result = boostSaturationAndLuma(avgR, avgG, avgB);
        } else {
          resolve(null);
          return;
        }

        CACHE.set(imageUrl, result);
        resolve(result);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}

export function useDominantColor(
  imageUrl?: string | null,
  fallbackSeed = "koma",
): DominantPalette {
  const [palette, setPalette] = useState<DominantPalette>(() => {
    if (imageUrl && CACHE.has(imageUrl)) {
      return makePalette(CACHE.get(imageUrl)!);
    }
    return fallbackPaletteForSeed(fallbackSeed);
  });

  useEffect(() => {
    let active = true;
    const base = fallbackPaletteForSeed(fallbackSeed);
    if (!imageUrl) {
      setPalette(base);
      return;
    }
    const cached = CACHE.get(imageUrl);
    if (cached) {
      setPalette(makePalette(cached));
      return;
    }
    setPalette(base);
    extractDominantRgb(imageUrl).then((rgb) => {
      if (!active) return;
      if (rgb) {
        setPalette(makePalette(rgb));
      }
    });
    return () => {
      active = false;
    };
  }, [imageUrl, fallbackSeed]);

  return palette;
}
