import { useMemo, useState } from "react";
import { useLocaleStore } from "@/lib/i18n";
import { decodeThumbHashDataUrl } from "@/lib/thumbhash";
import type { TileSlice } from "@/types/koma";
import { cn } from "@/lib/utils";

interface TiledArtworkProps {
  tile: TileSlice;
  sizes?: string;
  alt: string;
  className?: string;
  priority?: boolean;
  onImageLoaded?: () => void;
}

export function pickBestUrl(tile: TileSlice, preferredWidth = 800): string {
  const webp = tile.variants
    .filter((v) => v.format === "webp")
    .sort((a, b) => a.width - b.width);
  const exact = webp.find((v) => v.width >= preferredWidth) ?? webp[webp.length - 1];
  return exact?.url ?? tile.variants[0]?.url ?? "";
}

export function buildSrcSet(tile: TileSlice, format: "avif" | "webp"): string {
  return tile.variants
    .filter((v) => v.format === format)
    .sort((a, b) => a.width - b.width)
    .map((v) => `${v.url} ${v.width}w`)
    .join(", ");
}

export function TiledArtwork({
  tile,
  sizes = "(max-width: 768px) 100vw, 820px",
  alt,
  className,
  priority = false,
  onImageLoaded,
}: TiledArtworkProps) {
  const [loaded, setLoaded] = useState(false);

  const placeholder = useMemo(
    () => decodeThumbHashDataUrl(tile.thumbhash),
    [tile.thumbhash],
  );
  const avifSrcSet = useMemo(() => buildSrcSet(tile, "avif"), [tile]);
  const webpSrcSet = useMemo(() => buildSrcSet(tile, "webp"), [tile]);
  const fallbackSrc = useMemo(() => pickBestUrl(tile, 800), [tile]);

  return (
    <div
      className={cn("relative w-full overflow-hidden select-none", className)}
      style={{
        aspectRatio: `${tile.width} / ${tile.height}`,
        backgroundImage: placeholder ? `url(${placeholder})` : undefined,
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
    >
      <picture>
        {avifSrcSet && <source type="image/avif" srcSet={avifSrcSet} sizes={sizes} />}
        <img
          src={fallbackSrc}
          srcSet={webpSrcSet || undefined}
          sizes={sizes}
          alt={alt}
          width={tile.width}
          height={tile.height}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          draggable={false}
          onLoad={() => {
            setLoaded(true);
            onImageLoaded?.();
          }}
          className={cn(
            "block h-full w-full object-cover transition-opacity duration-200 koma-gpu-layer",
            loaded ? "opacity-100" : "opacity-0",
          )}
        />
      </picture>
    </div>
  );
}

interface CoverThumbnailProps {
  url?: string | null;
  thumbhash?: string | null;
  alt: string;
  className?: string;
}

export function CoverThumbnail({ url, thumbhash, alt, className }: CoverThumbnailProps) {
  const [loaded, setLoaded] = useState(false);
  const isEn = useLocaleStore((s) => s.locale === "en");
  const placeholder = useMemo(() => decodeThumbHashDataUrl(thumbhash), [thumbhash]);

  return (
    <div
      className={cn(
        "@container relative overflow-hidden bg-[var(--koma-surface-elevated)] select-none",
        className,
      )}
      style={{
        backgroundImage: placeholder ? `url(${placeholder})` : undefined,
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
    >
      {url ? (
        <img
          src={url}
          alt={alt}
          loading="lazy"
          decoding="async"
          draggable={false}
          onLoad={() => setLoaded(true)}
          className={cn(
            "h-full w-full object-cover transition-opacity duration-300",
            loaded ? "opacity-100" : "opacity-0",
          )}
        />
      ) : (
        <div className="relative flex h-full w-full flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-[var(--koma-surface-elevated)] via-[var(--koma-bg)] to-[var(--koma-surface)]">
          <div className="pointer-events-none absolute inset-0 koma-editorial-grid opacity-35" />

          {/* Tiny thumbnail fallback (<110px wide) */}
          <div className="relative z-10 flex h-full w-full items-center justify-center @[110px]:hidden">
            <span className="font-display text-sm font-bold text-[var(--koma-accent)]">
              駒
            </span>
          </div>

          {/* Centered editorial cover placeholder (>=110px wide) — leaves top corners clear for card badges */}
          <div className="relative z-10 hidden @[110px]:flex flex-col items-center justify-center gap-2 px-1">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] text-[var(--koma-accent)] font-display text-sm font-bold shadow-xs">
              駒
            </span>
            <div className="line-clamp-3 font-display text-sm @[180px]:text-lg font-bold leading-tight text-[var(--koma-text)]">
              {alt}
            </div>
            <div className="font-mono-tech text-[9px] uppercase tracking-[0.14em] text-[var(--koma-text-muted)]">
              {isEn ? "Draft Cover" : "Черновик обложки"}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
