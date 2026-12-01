import { buildZipBlob, fetchAssetBytes, type ZipEntryInput } from "@/lib/zipArchive";
import { pickBestUrl } from "@/components/TiledArtwork";
import type { SceneNode } from "@/types/koma";

/**
 * Exports all illustrated pages of a Manga / Comic chapter as a standard `.cbz` archive
 * (compatible with Mihon, Tachiyomi, CDisplayEx, Panels, Apple Books/Comic Readers).
 */
export async function exportChapterCbzBlob(
  orderedNodes: SceneNode[],
): Promise<Blob> {
  const entries: ZipEntryInput[] = [];
  let pageNum = 0;

  for (const node of orderedNodes) {
    const artLayer = node.layers.find((l) => l.content.type === "tiledImage");
    if (!artLayer || artLayer.content.type !== "tiledImage") continue;
    const tiles = artLayer.content.tiles;
    for (let t = 0; t < tiles.length; t++) {
      const url = pickBestUrl(tiles[t], 1920);
      if (!url) continue;
      const bytes = await fetchAssetBytes(url);
      if (!bytes) continue;
      pageNum++;
      const ext = (url.split(".").pop()?.split("?")[0] || "webp").toLowerCase();
      const safeExt = ["png", "jpg", "jpeg", "webp"].includes(ext) ? ext : "webp";
      const fname = `${String(pageNum).padStart(3, "0")}.${safeExt}`;
      entries.push({ path: fname, data: bytes });
    }
  }

  if (entries.length === 0) {
    throw new Error("В главе нет изображений для экспорта в CBZ.");
  }

  const zip = buildZipBlob(entries);
  return new Blob([zip], { type: "application/vnd.comicbook+zip" });
}

function loadCorsImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Не удалось загрузить изображение для обработки."));
    img.src = url;
  });
}

function canvasToWebpFile(canvas: HTMLCanvasElement, filename: string): Promise<File> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Не удалось закодировать изображение."));
          return;
        }
        resolve(new File([blob], filename, { type: "image/webp" }));
      },
      "image/webp",
      0.92,
    );
  });
}

/**
 * Splits a wide double-page spread into 2 half-pages in reading order:
 * - Manga RTL (`isRtl = true`): Right half first, Left half second.
 * - Comic LTR (`isRtl = false`): Left half first, Right half second.
 */
export async function splitSpreadImageIntoHalves(
  imageUrl: string,
  isRtl: boolean,
  baseName = "spread",
): Promise<[File, File]> {
  const img = await loadCorsImage(imageUrl);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (w < 64 || h < 64) {
    throw new Error("Изображение слишком маленькое для разрезки.");
  }
  const halfW = Math.floor(w / 2);
  const rightW = w - halfW;

  const leftCanvas = document.createElement("canvas");
  leftCanvas.width = halfW;
  leftCanvas.height = h;
  const lCtx = leftCanvas.getContext("2d");
  if (!lCtx) throw new Error("Canvas 2D недоступен.");
  lCtx.drawImage(img, 0, 0, halfW, h, 0, 0, halfW, h);

  const rightCanvas = document.createElement("canvas");
  rightCanvas.width = rightW;
  rightCanvas.height = h;
  const rCtx = rightCanvas.getContext("2d");
  if (!rCtx) throw new Error("Canvas 2D недоступен.");
  rCtx.drawImage(img, halfW, 0, rightW, h, 0, 0, rightW, h);

  const leftFile = await canvasToWebpFile(leftCanvas, `${baseName}_left.webp`);
  const rightFile = await canvasToWebpFile(rightCanvas, `${baseName}_right.webp`);
  return isRtl ? [rightFile, leftFile] : [leftFile, rightFile];
}

/**
 * Merges two adjacent single pages into one wide double-page spread:
 * - Manga RTL (`isRtl = true`): Page 2 on the Left, Page 1 on the Right.
 * - Comic LTR (`isRtl = false`): Page 1 on the Left, Page 2 on the Right.
 */
export async function mergeTwoPagesIntoSpread(
  firstUrl: string,
  secondUrl: string,
  isRtl: boolean,
  filename = "merged_spread.webp",
): Promise<File> {
  const [img1, img2] = await Promise.all([
    loadCorsImage(firstUrl),
    loadCorsImage(secondUrl),
  ]);
  const leftImg = isRtl ? img2 : img1;
  const rightImg = isRtl ? img1 : img2;

  const targetH = Math.max(leftImg.naturalHeight, rightImg.naturalHeight);
  const leftW = Math.round(
    (leftImg.naturalWidth / Math.max(1, leftImg.naturalHeight)) * targetH,
  );
  const rightW = Math.round(
    (rightImg.naturalWidth / Math.max(1, rightImg.naturalHeight)) * targetH,
  );

  const canvas = document.createElement("canvas");
  canvas.width = leftW + rightW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D недоступен.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(leftImg, 0, 0, leftW, targetH);
  ctx.drawImage(rightImg, leftW, 0, rightW, targetH);

  return canvasToWebpFile(canvas, filename);
}
