import { memo } from "react";
import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import {
  AlertCircle,
  AlertTriangle,
  Award,
  ImageIcon,
  MessageSquare,
  Play,
  Users,
  Volume2,
} from "lucide-react";
import { decodeThumbHashDataUrl } from "@/lib/thumbhash";
import { pickBestUrl } from "@/components/TiledArtwork";
import { useStudioLocale } from "@/lib/studioI18n";
import type { NodeKind, SceneNode, Severity } from "@/types/koma";

export interface KomaFlowNodeData extends Record<string, unknown> {
  sceneNode: SceneNode;
  isEntry: boolean;
  diagnosticSeverity?: Severity;
  outgoingChoicesCount: number;
}

export type KomaFlowNode = Node<KomaFlowNodeData, "komaScene">;

const KIND_BADGE: Record<
  NodeKind,
  { ru: string; en: string; color: string }
> = {
  scene: { ru: "Сцена", en: "Scene", color: "bg-sky-500" },
  choiceHub: { ru: "Развилка", en: "Choice", color: "bg-amber-500" },
  puzzle: { ru: "Загадка", en: "Puzzle", color: "bg-fuchsia-500" },
  checkpoint: { ru: "Событие", en: "Event", color: "bg-violet-500" },
  ending: { ru: "Финал", en: "Ending", color: "bg-emerald-500" },
};

function KomaSceneNodeInner({ data, selected }: NodeProps<KomaFlowNode>) {
  const { tr } = useStudioLocale();
  const { sceneNode, isEntry, diagnosticSeverity, outgoingChoicesCount } = data;
  const kindMeta = KIND_BADGE[sceneNode.kind];

  const firstTiled = sceneNode.layers.find(
    (l) => l.content.type === "tiledImage",
  );
  const thumbTile =
    firstTiled?.content.type === "tiledImage"
      ? firstTiled.content.tiles[0]
      : undefined;
  const thumbUrl = thumbTile ? pickBestUrl(thumbTile, 480) : undefined;
  const placeholder = thumbTile
    ? decodeThumbHashDataUrl(thumbTile.thumbhash)
    : undefined;

  const firstDialogue = sceneNode.layers.find(
    (l) => l.content.type === "dialogue",
  );
  const previewText =
    firstDialogue?.content.type === "dialogue" ? firstDialogue.content.text : "";
  const hasAudio = sceneNode.layers.some((l) => l.content.type === "audio");
  const spriteCount = (sceneNode.sprites ?? []).length;

  let borderClass = "border-[var(--koma-border-strong)]";
  if (diagnosticSeverity === "error") {
    borderClass = "border-rose-500 ring-2 ring-rose-500/35";
  } else if (diagnosticSeverity === "warning") {
    borderClass = "border-amber-400 ring-2 ring-amber-400/30";
  } else if (selected) {
    borderClass = "border-[var(--koma-accent)] ring-2 ring-[var(--koma-ring)]";
  }

  return (
    <div
      className={`w-64 select-none rounded-[4px] border bg-[var(--koma-surface)] text-[var(--koma-text)] shadow-xl ${borderClass}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!h-3.5 !w-3.5 !-left-[7px] !rounded-full !border-2 !border-[var(--koma-surface)] !bg-[var(--koma-text)] hover:!scale-125"
      />

      {/* Node Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--koma-border)] bg-[var(--koma-bg)]/60 px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`h-2 w-2 shrink-0 rounded-full ${kindMeta.color}`} />
          <span className="text-[10px] font-mono-tech font-semibold uppercase tracking-wider text-[var(--koma-text-muted)]">
            {tr(kindMeta.ru, kindMeta.en)}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isEntry && (
            <span className="inline-flex items-center gap-1 bg-[var(--koma-accent)] px-1.5 py-0.5 font-graphic text-[9px] font-bold uppercase text-[var(--koma-accent-fg)]">
              <Play className="h-2 w-2 fill-current" />
              {tr("Старт", "Start")}
            </span>
          )}
          {diagnosticSeverity === "error" && (
            <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
          )}
          {diagnosticSeverity === "warning" && (
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
          )}
        </div>
      </div>

      {/* Artwork Preview (strictly pointer-events-none & non-draggable!) */}
      {thumbTile && (
        <div
          className="pointer-events-none relative h-28 w-full overflow-hidden border-b border-[var(--koma-border)] bg-[var(--koma-surface-elevated)]"
          style={{
            backgroundImage: placeholder ? `url(${placeholder})` : undefined,
            backgroundSize: "cover",
            backgroundPosition: "center",
          }}
        >
          {thumbUrl && (
            <img
              src={thumbUrl}
              alt=""
              draggable={false}
              decoding="async"
              className="pointer-events-none h-full w-full object-cover select-none"
            />
          )}
        </div>
      )}

      {/* Scene Title & Dialogue Snippet */}
      <div className="p-3 space-y-2">
        <div className="truncate text-sm font-bold leading-snug">
          {sceneNode.title || tr("Без названия", "Untitled")}
        </div>

        {sceneNode.puzzle ? (
          <p className="line-clamp-2 text-[11px] font-medium leading-relaxed text-fuchsia-300">
            🧩 {sceneNode.puzzle.prompt || tr("Интерактивная загадка", "Interactive puzzle")}
          </p>
        ) : previewText ? (
          <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
            «{previewText}»
          </p>
        ) : firstTiled ? (
          <p className="text-[11px] text-[var(--koma-text-muted)]/80">
            {tr(
              "Чистая иллюстрация (двойной клик — холст сцены)",
              "Illustration scene (double-click for stage)",
            )}
          </p>
        ) : (
          <p className="text-[11px] italic text-[var(--koma-text-muted)]/60">
            {tr(
              "Дважды кликните, чтобы собрать сцену",
              "Double-click to open scene canvas",
            )}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px] font-mono-tech text-[var(--koma-text-muted)]">
          {firstTiled && (
            <span className="inline-flex items-center gap-1 bg-[var(--koma-bg)] px-1.5 py-0.5">
              <ImageIcon className="h-2.5 w-2.5" />
              {tr("Фон", "BG")}
            </span>
          )}
          {spriteCount > 0 && (
            <span className="inline-flex items-center gap-1 bg-[var(--koma-bg)] px-1.5 py-0.5">
              <Users className="h-2.5 w-2.5" />
              {spriteCount}
            </span>
          )}
          {firstDialogue && (
            <span className="inline-flex items-center gap-1 bg-[var(--koma-bg)] px-1.5 py-0.5">
              <MessageSquare className="h-2.5 w-2.5" />
              {tr("Реплики", "Lines")}
            </span>
          )}
          {hasAudio && (
            <span className="inline-flex items-center gap-1 bg-[var(--koma-bg)] px-1.5 py-0.5 text-emerald-300">
              <Volume2 className="h-2.5 w-2.5" />
              {tr("Звук", "Audio")}
            </span>
          )}
          {sceneNode.achievement && (
            <span className="inline-flex items-center gap-1 bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
              <Award className="h-2.5 w-2.5" />
              {tr("Ачивка", "Award")}
            </span>
          )}
          {outgoingChoicesCount > 0 && (
            <span className="inline-flex items-center gap-1 bg-[var(--koma-bg)] px-1.5 py-0.5 text-[var(--koma-accent-soft)]">
              {tr("Выборов", "Choices")}: {outgoingChoicesCount}
            </span>
          )}
        </div>
      </div>

      {sceneNode.kind !== "ending" && (
        <Handle
          type="source"
          position={Position.Right}
          className="!h-3.5 !w-3.5 !-right-[7px] !rounded-full !border-2 !border-[var(--koma-surface)] !bg-[var(--koma-accent)] hover:!scale-125"
        />
      )}
    </div>
  );
}

export const KomaSceneNode = memo(KomaSceneNodeInner);
