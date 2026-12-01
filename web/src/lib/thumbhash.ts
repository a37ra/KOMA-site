import { thumbHashToDataURL } from "thumbhash";

const thumbCache = new Map<string, string>();

export function decodeThumbHashDataUrl(base64Hash?: string | null): string | undefined {
  if (!base64Hash) return undefined;
  const cached = thumbCache.get(base64Hash);
  if (cached) return cached;

  try {
    const binStr = atob(base64Hash);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    const dataUrl = thumbHashToDataURL(bytes);
    if (thumbCache.size > 512) {
      thumbCache.clear();
    }
    thumbCache.set(base64Hash, dataUrl);
    return dataUrl;
  } catch {
    return undefined;
  }
}
