/**
 * Pure TypeScript zero-dependency ZIP archive builder & extractor + safe file downloader.
 * Powers:
 * 1. Studio .zip batch page/strip upload (with natural filename sorting 1, 2, ..., 10)
 * 2. Webtoon Canvas (800x1280) & Tapas (940px) cross-post .zip exporter
 * 3. Multi-asset HTML5 Web Build .zip for itch.io (no base64 bloat)
 * 4. Ren'Py project .zip bundle (game/script.rpy + game/images/* + game/audio/*)
 * 5. Portable offline Project Backup .zip (project-backup.json + media/*)
 */

export interface ZipEntryInput {
  path: string;
  data: Uint8Array | string;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZipBlob(entries: ZipEntryInput[]): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const item of entries) {
    const cleanPath = item.path.replace(/^\/+/, "").replace(/\\/g, "/");
    const nameBytes = encoder.encode(cleanPath);
    const bodyBytes =
      typeof item.data === "string" ? encoder.encode(item.data) : item.data;
    const sum = crc32(bodyBytes);
    const size = bodyBytes.byteLength;

    // Local file header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true); // version needed (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // method 0 = STORE (fast, universally compatible)
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, sum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, bodyBytes);

    // Central directory header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // method 0 = STORE
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.byteLength + size;
  }

  const centralSize = centralParts.reduce((acc, p) => acc + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob(
    [...localParts, ...centralParts, eocd] as unknown as BlobPart[],
    { type: "application/zip" },
  );
}

export function naturalCompareFilenames(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

function guessImageMime(name: string): string | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".avif")) return "image/avif";
  if (lower.endsWith(".gif")) return "image/gif";
  return null;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream is not supported in this browser.");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  void writer.write(compressed as unknown as BufferSource);
  void writer.close();

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const ch of chunks) {
    out.set(ch, pos);
    pos += ch.byteLength;
  }
  return out;
}

/**
 * Extracts image files from a `.zip` archive in the browser and sorts them naturally (`1, 2, ..., 10`).
 */
export async function extractImagesFromZip(zipFile: File): Promise<File[]> {
  const buf = await zipFile.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const decoder = new TextDecoder("utf-8");

  // Locate End of Central Directory (EOCD) scanning backwards up to 65KB
  let eocdPos = -1;
  const minPos = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) {
    throw new Error("Invalid ZIP archive (EOCD not found).");
  }

  const totalEntries = view.getUint16(eocdPos + 10, true);
  let cdOffset = view.getUint32(eocdPos + 16, true);

  const extracted: Array<{ fullPath: string; file: File }> = [];

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cdOffset + 46 > bytes.length) break;
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break;

    const method = view.getUint16(cdOffset + 10, true);
    const compSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localOffset = view.getUint32(cdOffset + 42, true);

    const rawName = decoder.decode(
      bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen),
    );
    cdOffset += 46 + nameLen + extraLen + commentLen;

    // Skip directories and OS metadata junk (__MACOSX, .DS_Store, Thumbs.db, ._*)
    const leafName = (rawName.split("/").pop() || "").toLowerCase();
    if (
      rawName.endsWith("/") ||
      rawName.includes("__MACOSX/") ||
      leafName.startsWith("._") ||
      leafName === ".ds_store" ||
      leafName === "thumbs.db" ||
      leafName === "desktop.ini"
    ) {
      continue;
    }

    const mime = guessImageMime(rawName);
    if (!mime) continue;

    if (localOffset + 30 > bytes.length) continue;
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

    let fileData: Uint8Array;
    if (method === 0) {
      fileData = rawSlice;
    } else if (method === 8) {
      fileData = await inflateRawBytes(rawSlice);
    } else {
      continue;
    }

    const baseName = rawName.split("/").pop() || rawName;
    const copyBuf = new Uint8Array(fileData.byteLength);
    copyBuf.set(fileData);
    extracted.push({
      fullPath: rawName,
      file: new File([copyBuf], baseName, { type: mime }),
    });
  }

  extracted.sort((a, b) => naturalCompareFilenames(a.fullPath, b.fullPath));
  return extracted.map((x) => x.file);
}

/**
 * Extracts all files from a `.zip` archive as a `Map<normalizedPath, Uint8Array>`
 * (used for restoring portable `.zip` project backups with embedded `media/*`).
 */
export async function extractAllZipEntries(
  zipFile: File,
): Promise<Map<string, Uint8Array>> {
  const buf = await zipFile.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const decoder = new TextDecoder("utf-8");

  let eocdPos = -1;
  const minPos = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) {
    throw new Error("Invalid ZIP archive (EOCD not found).");
  }

  const totalEntries = view.getUint16(eocdPos + 10, true);
  let cdOffset = view.getUint32(eocdPos + 16, true);
  const out = new Map<string, Uint8Array>();

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cdOffset + 46 > bytes.length) break;
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break;

    const method = view.getUint16(cdOffset + 10, true);
    const compSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localOffset = view.getUint32(cdOffset + 42, true);

    const rawName = decoder
      .decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen))
      .replace(/^\/+/, "");
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (
      rawName.endsWith("/") ||
      rawName.includes("__MACOSX/") ||
      rawName.split("/").pop()?.startsWith("._")
    ) {
      continue;
    }
    if (localOffset + 30 > bytes.length) continue;
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

    let fileData: Uint8Array;
    if (method === 0) {
      const copyBuf = new Uint8Array(rawSlice.byteLength);
      copyBuf.set(rawSlice);
      fileData = copyBuf;
    } else if (method === 8) {
      fileData = await inflateRawBytes(rawSlice);
    } else {
      continue;
    }
    out.set(rawName, fileData);
  }
  return out;
}

/**
 * Reliable cross-browser Blob downloader.
 * Appends `<a>` to `document.body` and waits 60s before revoking ObjectURL so
 * OS Save-As dialogs never write 0-byte files!
 */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.style.display = "none";
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    a.remove();
  }, 250);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

export function downloadTextFile(
  filename: string,
  content: string,
  mime = "text/plain;charset=utf-8",
): void {
  downloadBlob(filename, new Blob([content], { type: mime }));
}

export async function fetchAssetBytes(url: string): Promise<Uint8Array | null> {
  if (!url || url === "placeholder") return null;
  try {
    const abs = url.startsWith("/") ? `${window.location.origin}${url}` : url;
    const res = await fetch(abs);
    if (!res.ok) return null;
    const ab = await res.arrayBuffer();
    return new Uint8Array(ab);
  } catch {
    return null;
  }
}
