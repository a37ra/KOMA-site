import { pickBestUrl } from "@/components/TiledArtwork";
import { buildZipBlob, type ZipEntryInput } from "@/lib/zipArchive";
import type { Layer, SceneNode } from "@/types/koma";

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    "#" +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")
  );
}

/**
 * Samples the top or bottom edge rows of a webtoon strip tile on an offscreen `<canvas>`
 * and returns the dominant/average background HEX color (`#0d1117`, `#f5efe6`, etc.).
 */
export async function sampleStripEdgeColor(
  imageUrl: string,
  edge: "top" | "bottom" = "top",
): Promise<string | null> {
  try {
    const img = await loadHtmlImage(imageUrl);
    const w = Math.min(240, Math.max(16, img.naturalWidth));
    const sampleRows = Math.min(4, Math.max(1, img.naturalHeight));
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = sampleRows;
    const ctx = cv.getContext("2d");
    if (!ctx) return null;

    const srcY =
      edge === "bottom" ? Math.max(0, img.naturalHeight - sampleRows) : 0;
    ctx.drawImage(img, 0, srcY, img.naturalWidth, sampleRows, 0, 0, w, sampleRows);
    const data = ctx.getImageData(0, 0, w, sampleRows).data;

    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 32) continue;
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];
      count++;
    }
    if (count === 0) return "#070a0f";
    return rgbToHex(rSum / count, gSum / count, bSum / count);
  } catch {
    return null;
  }
}

/**
 * Crops a crisp 320x320 square chapter thumbnail from a strip image at `yCenterPct` (0..100).
 */
export async function cropSquareThumbnailFile(
  imageUrl: string,
  yCenterPct = 25,
): Promise<File | null> {
  try {
    const img = await loadHtmlImage(imageUrl);
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (side < 8) return null;
    const srcX = Math.round((img.naturalWidth - side) / 2);
    const maxTop = Math.max(0, img.naturalHeight - side);
    const srcY = Math.round((Math.max(0, Math.min(100, yCenterPct)) / 100) * maxTop);

    const cv = document.createElement("canvas");
    cv.width = 320;
    cv.height = 320;
    const ctx = cv.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, srcX, srcY, side, side, 0, 0, 320, 320);

    const blob = await new Promise<Blob | null>((res) =>
      cv.toBlob((b) => res(b), "image/webp", 0.9),
    );
    if (!blob) return null;
    return new File([blob], "chapter-thumb.webp", { type: "image/webp" });
  } catch {
    return null;
  }
}

interface RenderSegment {
  kind: "image" | "spacer";
  heightAtTarget: number;
  img?: HTMLImageElement;
  bgStart?: string;
  bgEnd?: string;
}

/**
 * Re-slices the entire Webtoon episode into ready-to-upload JPEG strips inside a `.zip`
 * for cross-posting to Webtoon Canvas (`800x1280px`, <20MB) or Tapas (`940px` wide).
 */
export async function exportWebtoonCrossPostZip(
  nodes: SceneNode[],
  preset: "webtoon_canvas" | "tapas",
): Promise<{ blob: Blob; sliceCount: number; totalBytes: number }> {
  const targetWidth = preset === "webtoon_canvas" ? 800 : 940;
  const maxSliceHeight = preset === "webtoon_canvas" ? 1280 : 1800;

  const segments: RenderSegment[] = [];

  for (const nd of nodes) {
    const art = nd.layers.find(
      (
        l,
      ): l is Layer & {
        content: Extract<Layer["content"], { type: "tiledImage" }>;
      } => l.content.type === "tiledImage",
    );

    if (art) {
      for (const tile of art.content.tiles) {
        const url = pickBestUrl(tile, 1600);
        if (!url) continue;
        const img = await loadHtmlImage(url);
        const scaledH = Math.max(
          1,
          Math.round((img.naturalHeight * targetWidth) / Math.max(1, img.naturalWidth)),
        );
        segments.push({
          kind: "image",
          heightAtTarget: scaledH,
          img,
          bgStart: nd.stripBgColor,
        });
      }
    }

    if ((nd.spacerHeightPx ?? 0) > 0) {
      segments.push({
        kind: "spacer",
        heightAtTarget: Math.round(nd.spacerHeightPx!),
        bgStart: nd.stripBgColor || "#070a0f",
        bgEnd: nd.spacerBgEnd,
      });
    }
  }

  const totalHeight = segments.reduce((acc, s) => acc + s.heightAtTarget, 0);
  if (totalHeight <= 0) {
    throw new Error("No strip images found to export.");
  }

  const entries: ZipEntryInput[] = [];
  let globalY = 0;
  let sliceIdx = 1;
  let totalBytes = 0;

  // Precompute cumulative Y offsets for segments
  const segBounds: Array<{ top: number; bottom: number; seg: RenderSegment }> = [];
  let cursor = 0;
  for (const seg of segments) {
    segBounds.push({ top: cursor, bottom: cursor + seg.heightAtTarget, seg });
    cursor += seg.heightAtTarget;
  }

  while (globalY < totalHeight) {
    const sliceH = Math.min(maxSliceHeight, totalHeight - globalY);
    const cv = document.createElement("canvas");
    cv.width = targetWidth;
    cv.height = sliceH;
    const ctx = cv.getContext("2d");
    if (!ctx) break;

    ctx.fillStyle = "#070a0f";
    ctx.fillRect(0, 0, targetWidth, sliceH);

    const sliceBottom = globalY + sliceH;
    for (const b of segBounds) {
      if (b.bottom <= globalY || b.top >= sliceBottom) continue;
      const overlapTop = Math.max(globalY, b.top);
      const overlapBottom = Math.min(sliceBottom, b.bottom);
      const drawH = overlapBottom - overlapTop;
      const destY = overlapTop - globalY;
      const offsetInSeg = overlapTop - b.top;

      if (b.seg.kind === "spacer") {
        if (b.seg.bgEnd) {
          const grad = ctx.createLinearGradient(
            0,
            b.top - globalY,
            0,
            b.bottom - globalY,
          );
          grad.addColorStop(0, b.seg.bgStart || "#070a0f");
          grad.addColorStop(1, b.seg.bgEnd);
          ctx.fillStyle = grad;
        } else {
          ctx.fillStyle = b.seg.bgStart || "#070a0f";
        }
        ctx.fillRect(0, destY, targetWidth, drawH);
      } else if (b.seg.img) {
        if (b.seg.bgStart) {
          ctx.fillStyle = b.seg.bgStart;
          ctx.fillRect(0, destY, targetWidth, drawH);
        }
        const scaleRatio = b.seg.img.naturalHeight / Math.max(1, b.seg.heightAtTarget);
        const srcY = offsetInSeg * scaleRatio;
        const srcH = drawH * scaleRatio;
        ctx.drawImage(
          b.seg.img,
          0,
          srcY,
          b.seg.img.naturalWidth,
          srcH,
          0,
          destY,
          targetWidth,
          drawH,
        );
      }
    }

    const jpgBlob = await new Promise<Blob | null>((res) =>
      cv.toBlob((b) => res(b), "image/jpeg", 0.9),
    );
    if (jpgBlob) {
      const bytes = new Uint8Array(await jpgBlob.arrayBuffer());
      totalBytes += bytes.byteLength;
      entries.push({
        path: `${String(sliceIdx).padStart(3, "0")}.jpg`,
        data: bytes,
      });
      sliceIdx++;
    }

    globalY += sliceH;
  }

  return {
    blob: buildZipBlob(entries),
    sliceCount: entries.length,
    totalBytes,
  };
}
