import { useEffect, useMemo, useRef, useState } from "react";
import { useLocaleStore } from "@/lib/i18n";
import { decodeThumbHashDataUrl } from "@/lib/thumbhash";
import { pickBestUrl, TiledArtwork } from "@/components/TiledArtwork";
import type { TileSlice } from "@/types/koma";

interface VirtualizedTileStripProps {
  tiles: TileSlice[];
  totalWidth: number;
  totalHeight: number;
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
  onStatsChange?: (
    activeCount: number,
    totalCount: number,
    windowVramBytes: number,
    fullVramBytes: number,
  ) => void;
}

export function VirtualizedTileStrip({
  tiles,
  totalWidth,
  totalHeight,
  scrollContainerRef,
  onStatsChange,
}: VirtualizedTileStripProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const isEn = useLocaleStore((s) => s.locale) === "en";
  const [containerWidth, setContainerWidth] = useState(760);
  const [activeIndex, setActiveIndex] = useState(0);
  const predecodedRef = useRef<Set<string>>(new Set());

  // Measure responsive container width cleanly
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setContainerWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const layout = useMemo(() => {
    let cursor = 0;
    return tiles.map((tile) => {
      const displayHeight = (containerWidth * tile.height) / Math.max(1, tile.width);
      const top = cursor;
      cursor += displayHeight;
      return { tile, top, displayHeight };
    });
  }, [tiles, containerWidth]);

  // Compute visible center tile index with rAF throttling
  useEffect(() => {
    let rafId = 0;
    const scroller = scrollContainerRef?.current;

    const computeActive = () => {
      rafId = 0;
      const root = rootRef.current;
      if (!root || layout.length === 0) return;

      const rootRect = root.getBoundingClientRect();
      const viewportCenter = scroller
        ? scroller.getBoundingClientRect().top + scroller.clientHeight * 0.5
        : window.innerHeight * 0.5;
      const offsetInsideStrip = viewportCenter - rootRect.top;

      let bestIdx = 0;
      if (offsetInsideStrip <= 0) {
        bestIdx = 0;
      } else {
        for (let i = 0; i < layout.length; i++) {
          const item = layout[i];
          if (offsetInsideStrip >= item.top && offsetInsideStrip <= item.top + item.displayHeight) {
            bestIdx = i;
            break;
          }
          if (offsetInsideStrip > item.top) {
            bestIdx = i;
          }
        }
      }
      setActiveIndex(bestIdx);
    };

    const schedule = () => {
      if (!rafId) {
        rafId = requestAnimationFrame(computeActive);
      }
    };

    computeActive();
    const target: EventTarget = scroller ?? window;
    target.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      target.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [layout, scrollContainerRef]);

  const minIdx = Math.max(0, activeIndex - 2);
  const maxIdx = Math.min(tiles.length - 1, activeIndex + 2);

  // Pre-decode next 2 upcoming tiles off the critical scroll frame
  useEffect(() => {
    for (let idx = maxIdx + 1; idx <= Math.min(tiles.length - 1, maxIdx + 2); idx++) {
      const tile = tiles[idx];
      if (!tile) continue;
      const url = pickBestUrl(tile, 800);
      if (!url || predecodedRef.current.has(url)) continue;
      predecodedRef.current.add(url);
      const img = new Image();
      img.src = url;
      if (typeof img.decode === "function") {
        img.decode().catch(() => {});
      }
    }
  }, [maxIdx, tiles]);

  // Report live active DOM / VRAM telemetry
  useEffect(() => {
    if (!onStatsChange) return;
    let activeCount = 0;
    let windowVram = 0;
    for (let i = minIdx; i <= maxIdx; i++) {
      const t = tiles[i];
      if (!t) continue;
      activeCount++;
      const w = Math.min(t.width, 800);
      const h = Math.round((t.height * w) / Math.max(1, t.width));
      windowVram += w * h * 4;
    }
    const fullVram = totalWidth * totalHeight * 4;
    onStatsChange(activeCount, tiles.length, windowVram, fullVram);
  }, [minIdx, maxIdx, tiles, totalWidth, totalHeight, onStatsChange]);

  return (
    <div ref={rootRef} className="w-full flex flex-col leading-none text-[0px] select-none">
      {layout.map(({ tile, displayHeight }, idx) => {
        const isActive = idx >= minIdx && idx <= maxIdx;
        const seamGuardStyle =
          idx < layout.length - 1 ? { marginBottom: "-0.5px" } : undefined;
        if (isActive) {
          return (
            <div key={tile.index} style={seamGuardStyle} className="w-full block [transform:translateZ(0)]">
              <TiledArtwork
                tile={tile}
                priority={idx <= 1}
                alt={isEn ? `Tile ${tile.index + 1}` : `Тайл ${tile.index + 1}`}
              />
            </div>
          );
        }

        const thumbUrl = decodeThumbHashDataUrl(tile.thumbhash);
        return (
          <div
            key={tile.index}
            aria-hidden="true"
            style={{
              height: `${displayHeight}px`,
              backgroundImage: thumbUrl ? `url(${thumbUrl})` : undefined,
              backgroundSize: "cover",
              backgroundPosition: "center",
              ...seamGuardStyle,
            }}
            className="w-full block"
          />
        );
      })}
    </div>
  );
}
