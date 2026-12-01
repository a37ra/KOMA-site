import { useRef, useState } from "react";
import { CoverThumbnail, pickBestUrl } from "@/components/TiledArtwork";
import {
  findCharacterDef,
  resolveSpriteVisualUrl,
  StyledNovelDialogueBox,
  StyledSpeechBubbleContent,
} from "@/lib/stageRenderer";
import { useStudioLocale } from "@/lib/studioI18n";
import type {
  CharacterDef,
  DialogueBoxTheme,
  GuidedFrameRect,
  HotspotRect,
  Layer,
  PuzzleClueRect,
  RenderMode,
  SceneNode,
  StoryEdge,
} from "@/types/koma";

interface InteractiveStagePreviewProps {
  node: SceneNode;
  renderMode?: RenderMode;
  outgoingEdges?: StoryEdge[];
  characters?: CharacterDef[];
  dialogueTheme?: DialogueBoxTheme;
  onMoveDialogue: (layerId: string, anchorX: number, anchorY: number) => void;
  onMoveGuidedFrame?: (frameId: string, patch: Partial<GuidedFrameRect>) => void;
  onMoveEdgeHotspot?: (edgeId: string, hotspot: HotspotRect) => void;
  onMovePuzzleClue?: (clueId: string, patch: Partial<PuzzleClueRect>) => void;
}

type DragTarget =
  | { kind: "dialogue"; id: string }
  | { kind: "frame"; id: string; w: number; h: number }
  | { kind: "hotspot"; id: string; w: number; h: number }
  | { kind: "clue"; id: string; w: number; h: number };

export function InteractiveStagePreview({
  node,
  renderMode = "visualNovel",
  outgoingEdges = [],
  characters = [],
  dialogueTheme,
  onMoveDialogue,
  onMoveGuidedFrame,
  onMoveEdgeHotspot,
  onMovePuzzleClue,
}: InteractiveStagePreviewProps) {
  const { tr } = useStudioLocale();
  const isManhwa = renderMode === "manhwaScroll";
  const isManga = renderMode === "mangaPagedRtl";
  const isComic = renderMode === "comicPagedLtr";
  const isLinear = isManga || isComic || isManhwa;

  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const artLayer = node.layers.find((l) => l.content.type === "tiledImage");
  const artTile =
    artLayer?.content.type === "tiledImage"
      ? artLayer.content.tiles[0]
      : undefined;
  const artUrl = artTile ? pickBestUrl(artTile, 800) : undefined;
  const isSpread =
    isManga &&
    artLayer?.content.type === "tiledImage" &&
    artLayer.content.objectFit === "spread";

  const dialogues = isLinear
    ? []
    : node.layers.filter(
        (
          l,
        ): l is Layer & {
          content: Extract<Layer["content"], { type: "dialogue" }>;
        } => l.content.type === "dialogue",
      );

  const lastDlg = dialogues[dialogues.length - 1];
  const activeSpeaker = lastDlg?.content.speaker?.trim().toLowerCase();
  const activeEmotion = lastDlg?.content.speakerEmotion;
  const activeChar = findCharacterDef(
    characters,
    undefined,
    lastDlg?.content.speaker,
  );

  const hotspotEdges = outgoingEdges.filter(
    (e) => e.trigger.type === "choice" && e.hotspot,
  );

  const handlePointerMoveOnStage = (clientX: number, clientY: number) => {
    if (!dragTarget) return;
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const rx = (clientX - rect.left) / Math.max(1, rect.width);
    const ry = (clientY - rect.top) / Math.max(1, rect.height);

    if (dragTarget.kind === "dialogue") {
      const nx = Math.max(0.08, Math.min(0.92, rx));
      const ny = Math.max(0.08, Math.min(0.92, ry));
      onMoveDialogue(
        dragTarget.id,
        Math.round(nx * 100) / 100,
        Math.round(ny * 100) / 100,
      );
    } else if (dragTarget.kind === "frame" && onMoveGuidedFrame) {
      const x = Math.max(
        0,
        Math.min(
          1 - dragTarget.w,
          Math.round((rx - dragTarget.w / 2) * 100) / 100,
        ),
      );
      const y = Math.max(
        0,
        Math.min(
          1 - dragTarget.h,
          Math.round((ry - dragTarget.h / 2) * 100) / 100,
        ),
      );
      onMoveGuidedFrame(dragTarget.id, { x, y });
    } else if (dragTarget.kind === "hotspot" && onMoveEdgeHotspot) {
      const x = Math.max(
        0,
        Math.min(
          1 - dragTarget.w,
          Math.round((rx - dragTarget.w / 2) * 100) / 100,
        ),
      );
      const y = Math.max(
        0,
        Math.min(
          1 - dragTarget.h,
          Math.round((ry - dragTarget.h / 2) * 100) / 100,
        ),
      );
      onMoveEdgeHotspot(dragTarget.id, {
        x,
        y,
        w: dragTarget.w,
        h: dragTarget.h,
      });
    } else if (dragTarget.kind === "clue" && onMovePuzzleClue) {
      const x = Math.max(
        0,
        Math.min(
          1 - dragTarget.w,
          Math.round((rx - dragTarget.w / 2) * 100) / 100,
        ),
      );
      const y = Math.max(
        0,
        Math.min(
          1 - dragTarget.h,
          Math.round((ry - dragTarget.h / 2) * 100) / 100,
        ),
      );
      onMovePuzzleClue(dragTarget.id, { x, y });
    }
  };

  const stageGeometryClass = isManhwa
    ? "w-[200px] aspect-[9/15] rounded-lg"
    : isManga
      ? isSpread
        ? "w-full aspect-[3/2] rounded-md"
        : "w-[210px] aspect-[3/4] rounded-md"
      : isComic
        ? "w-[230px] aspect-square rounded-md"
        : "w-full aspect-video rounded-md";

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold uppercase tracking-wider text-[10px] text-[var(--koma-text-muted)]">
          {dialogues.length > 0 ||
          (node.guidedFrames?.length ?? 0) > 0 ||
          hotspotEdges.length > 0
            ? tr("Мини-превью сцены", "Mini Stage Preview")
            : tr("Превью пропорций кадра", "Frame Aspect Preview")}
        </span>
      </div>

      <div
        className="flex justify-center rounded-lg border border-[var(--koma-border)] p-2.5 transition-colors"
        style={{ backgroundColor: node.stripBgColor || "#070a0f" }}
      >
        <div
          ref={stageRef}
          onPointerMove={(e) => {
            if (dragTarget) handlePointerMoveOnStage(e.clientX, e.clientY);
          }}
          onPointerUp={() => setDragTarget(null)}
          className={`relative overflow-hidden border border-white/20 bg-[#121923] select-none ${stageGeometryClass}`}
        >
          {artTile ? (
            <CoverThumbnail
              url={artUrl}
              thumbhash={artTile.thumbhash}
              alt={node.title}
              className="pointer-events-none h-full w-full"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-[10px] text-white/40">
              {tr("Без иллюстрации", "No artwork yet")}
            </div>
          )}

          {/* VN & Hybrid Freeform Character Sprites (Smart Clipping without Shrink-to-Fit!) */}
          {!isLinear &&
            [...(node.sprites ?? [])]
              .map((sp, idx) => ({ sp, idx }))
              .sort((a, b) => (a.sp.zOrder ?? a.idx) - (b.sp.zOrder ?? b.idx))
              .map(({ sp, idx }) => {
                const isSpeaking =
                  activeSpeaker &&
                  sp.characterName.trim().toLowerCase() === activeSpeaker;
                const defaultX =
                  sp.slot === "left" ? 0.22 : sp.slot === "right" ? 0.78 : 0.5;
                const px = sp.x ?? defaultX;
                const py = sp.y ?? 1.0;
                const sc = sp.scale ?? 1.0;
                const flip = sp.flipX ? -1 : 1;
                const visualUrl = resolveSpriteVisualUrl(
                  sp,
                  characters,
                  activeSpeaker,
                  activeEmotion,
                );
                return (
                  <div
                    key={sp.id}
                    style={{
                      left: `${(px * 100).toFixed(1)}%`,
                      bottom: `${((1 - py) * 100).toFixed(1)}%`,
                      zIndex: 10 + (sp.zOrder ?? idx),
                      opacity: sp.opacity ?? 1,
                      transform: `translateX(-50%) scale(${(sc * flip).toFixed(2)}, ${sc.toFixed(2)}) rotate(${(sp.rotation ?? 0).toFixed(0)}deg)`,
                      transformOrigin: "bottom center",
                    }}
                    className="pointer-events-none absolute h-[82%] w-max"
                  >
                    <img
                      src={visualUrl}
                      alt={sp.characterName}
                      className={`h-full w-auto max-w-none object-contain object-bottom transition-all ${
                        activeSpeaker
                          ? isSpeaking
                            ? "brightness-105"
                            : "brightness-[0.65]"
                          : ""
                      }`}
                    />
                  </div>
                );
              })}

          {/* Guided View Panel Rectangles (1..N) */}
          {(node.guidedFrames ?? []).map((gf, idx) => (
            <div
              key={gf.id}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                setDragTarget({
                  kind: "frame",
                  id: gf.id,
                  w: gf.w,
                  h: gf.h,
                });
              }}
              style={{
                left: `${Math.round(gf.x * 100)}%`,
                top: `${Math.round(gf.y * 100)}%`,
                width: `${Math.round(gf.w * 100)}%`,
                height: `${Math.round(gf.h * 100)}%`,
              }}
              className="absolute z-15 border-2 border-dashed border-emerald-400 bg-emerald-500/10 cursor-move"
            >
              <span className="inline-block bg-emerald-500 px-1 py-0.2 font-mono-tech text-[8px] font-bold text-black">
                #{idx + 1}
              </span>
            </div>
          ))}

          {/* Spot-the-Clue Puzzle Zones */}
          {node.kind === "puzzle" &&
            node.puzzle?.kind === "spotClue" &&
            (node.puzzle.clues ?? []).map((cl, idx) => (
              <div
                key={cl.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDragTarget({
                    kind: "clue",
                    id: cl.id,
                    w: cl.w,
                    h: cl.h,
                  });
                }}
                style={{
                  left: `${Math.round(cl.x * 100)}%`,
                  top: `${Math.round(cl.y * 100)}%`,
                  width: `${Math.round(cl.w * 100)}%`,
                  height: `${Math.round(cl.h * 100)}%`,
                }}
                className="absolute z-22 flex items-start justify-start rounded border-2 border-dashed border-fuchsia-400 bg-fuchsia-500/20 p-0.5 cursor-move"
              >
                <span className="truncate rounded bg-fuchsia-500 px-1 py-0.2 text-[8px] font-bold text-white">
                  🔍 {cl.label || `${tr("Улика", "Clue")} ${idx + 1}`}
                </span>
              </div>
            ))}

          {/* Interactive Comic Hotspots */}
          {hotspotEdges.map((edge, idx) => {
            const hs = edge.hotspot!;
            const lbl =
              edge.trigger.type === "choice" ? edge.trigger.label : tr("Выбор", "Choice");
            return (
              <div
                key={edge.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDragTarget({
                    kind: "hotspot",
                    id: edge.id,
                    w: hs.w,
                    h: hs.h,
                  });
                }}
                style={{
                  left: `${Math.round(hs.x * 100)}%`,
                  top: `${Math.round(hs.y * 100)}%`,
                  width: `${Math.round(hs.w * 100)}%`,
                  height: `${Math.round(hs.h * 100)}%`,
                }}
                className="absolute z-20 flex items-end justify-start border-2 border-[var(--koma-accent)] bg-[var(--koma-accent)]/20 p-0.5 cursor-move"
              >
                <span className="truncate rounded bg-[var(--koma-accent)] px-1 py-0.2 text-[8px] font-bold text-white">
                  {idx + 1}: {lbl}
                </span>
              </div>
            );
          })}

          {dialogues
            .filter((l) => l.content.style !== "novelBox")
            .map((layer) => {
              const dlg = layer.content;
              const charColor = findCharacterDef(
                characters,
                undefined,
                dlg.speaker,
              )?.color;
              return (
                <div
                  key={layer.id}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDragTarget({ kind: "dialogue", id: layer.id });
                    handlePointerMoveOnStage(e.clientX, e.clientY);
                  }}
                  style={{
                    left: `${Math.round(dlg.anchorX * 100)}%`,
                    top: `${Math.round(dlg.anchorY * 100)}%`,
                  }}
                  className="absolute z-25 max-w-[78%] -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing"
                >
                  <StyledSpeechBubbleContent
                    compact
                    speaker={dlg.speaker}
                    speakerColor={charColor}
                    text={dlg.text}
                    dialogueStyle={dlg.style}
                    bubbleStyle={dlg.bubbleStyle}
                    customFontUrl={dialogueTheme?.customFontUrl}
                  />
                </div>
              );
            })}

          {lastDlg && lastDlg.content.style === "novelBox" && (
            <StyledNovelDialogueBox
              compactPreview
              speaker={lastDlg.content.speaker}
              fallbackTitle={node.title}
              text={lastDlg.content.text}
              theme={dialogueTheme}
              speakerColorOverride={activeChar?.color}
            />
          )}
        </div>
      </div>
    </div>
  );
}
