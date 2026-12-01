import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  Blocks,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Copy,
  CopyPlus,
  Eye,
  FileText,
  FlipHorizontal2,
  FolderOpen,
  ImagePlus,
  Layers,
  Maximize2,
  MonitorPlay,
  MousePointerClick,
  Music,
  Palette,
  Play,
  Plus,
  Puzzle,
  Scissors,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  AchievementIcon,
  STORY_ACHIEVEMENT_ICONS,
  isCustomAchievementImageUrl,
} from "@/components/AchievementIcon";
import { pickBestUrl } from "@/components/TiledArtwork";
import { InteractiveStagePreview } from "@/components/studio/InteractiveStagePreview";
import { Button } from "@/components/ui/Button";
import { uploadAudioAsset, uploadMediaInstant } from "@/lib/api";
import { readerAudio } from "@/lib/readerAudio";
import { sampleStripEdgeColor } from "@/lib/webtoonStudioTools";
import {
  DEFAULT_BUBBLE_STYLE,
  findCharacterDef,
  formatEmotionLabel,
  MAX_SPRITES_PER_SCENE,
  resolveSpriteVisualUrl,
} from "@/lib/stageRenderer";
import { useStudioLocale } from "@/lib/studioI18n";
import type {
  AudioChannel,
  BubblePreset,
  BubbleShape,
  BubbleStyle,
  BubbleTailSide,
  CharacterDef,
  CompareOp,
  Condition,
  DialogueBoxTheme,
  DialogueStyle,
  GuidedFrameRect,
  Layer,
  NodeKind,
  PuzzleClueRect,
  PuzzleKind,
  RenderMode,
  SceneEffect,
  SceneNode,
  ScenePuzzle,
  SceneSprite,
  SpriteMotion,
  SpriteSlot,
  StateAction,
  StateValue,
  StoryEdge,
  VariableDef,
  WeatherEffect,
} from "@/types/koma";

function pluralizeTilesRu(count: number, locale: "ru" | "en"): string {
  if (locale === "en") return count === 1 ? "seamless tile" : "seamless tiles";
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return "бесшовный тайл";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) {
    return "бесшовных тайла";
  }
  return "бесшовных тайлов";
}

type InspectorTabId = "scene" | "sprites" | "dialogues" | "logic";

interface SceneInspectorProps {
  node: SceneNode;
  renderMode: RenderMode;
  allNodes: SceneNode[];
  pageIndex?: number;
  totalPages?: number;
  isEntry: boolean;
  outgoingEdges: StoryEdge[];
  variables: Record<string, VariableDef>;
  speakerPresets?: string[];
  characters?: CharacterDef[];
  dialogueTheme?: DialogueBoxTheme;
  bubblePresets?: BubblePreset[];
  isStageOpen?: boolean;
  uploadingArt: boolean;
  onAddSpeakerPreset?: (speakerName: string) => void;
  onQuickCreateVariable?: (
    key: string,
    initial: StateValue,
    description: string,
  ) => void;
  onOpenStageCanvas?: () => void;
  onContinueScene?: () => void;
  onOpenDialogueStyle?: () => void;
  onOpenBatchScript?: () => void;
  onSaveBubblePreset?: (name: string, style: BubbleStyle) => void;
  onMakeEntry: () => void;
  onPlayFromHere: () => void;
  onDuplicateNode: () => void;
  onOpenMediaLibrary: () => void;
  onChange: (next: SceneNode) => void;
  onUploadArt: (file: File) => void;
  onUploadAudioDirect?: (file: File, channel: AudioChannel) => void;
  onUploadAchievementIcon?: (file: File) => Promise<string | undefined>;
  onUploadSpriteImage?: (file: File) => Promise<string | undefined>;
  onSplitSpreadPage?: () => Promise<void>;
  onMergeWithNextPage?: () => Promise<void>;
  onMoveLinearOrder?: (delta: -1 | 1) => void;
  onSelectAdjacentNode?: (delta: -1 | 1) => void;
  onAddConnectedScene: (kind: NodeKind) => void;
  onAddEdge: (toId: string, asChoice: boolean) => void;
  onUpdateEdge: (edge: StoryEdge) => void;
  onDeleteEdge: (edgeId: string) => void;
  onDeleteNode: () => void;
  onCloseMobile: () => void;
}

export function SceneInspector({
  node,
  renderMode,
  allNodes,
  pageIndex = 0,
  totalPages = 1,
  isEntry,
  outgoingEdges,
  variables,
  speakerPresets = [],
  characters = [],
  dialogueTheme,
  bubblePresets = [],
  isStageOpen = false,
  uploadingArt,
  onAddSpeakerPreset,
  onQuickCreateVariable,
  onOpenStageCanvas,
  onContinueScene,
  onOpenDialogueStyle,
  onOpenBatchScript,
  onSaveBubblePreset,
  onMakeEntry,
  onPlayFromHere,
  onDuplicateNode,
  onOpenMediaLibrary,
  onChange,
  onUploadArt,
  onUploadAudioDirect,
  onUploadAchievementIcon,
  onUploadSpriteImage,
  onSplitSpreadPage,
  onMergeWithNextPage,
  onMoveLinearOrder,
  onSelectAdjacentNode,
  onAddConnectedScene,
  onAddEdge,
  onUpdateEdge,
  onDeleteEdge,
  onDeleteNode,
  onCloseMobile,
}: SceneInspectorProps) {
  const { locale, isEn, tr } = useStudioLocale();
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>("scene");
  const [uploadingAchIcon, setUploadingAchIcon] = useState(false);
  const [uploadingSprite, setUploadingSprite] = useState(false);
  const [spreadBusy, setSpreadBusy] = useState(false);
  const [showComicStage, setShowComicStage] = useState(false);
  const [pendingFocusDlgId, setPendingFocusDlgId] = useState<string | null>(
    null,
  );
  const dlgTextareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>(
    {},
  );
  const [previewPlayingUrl, setPreviewPlayingUrl] = useState<string | null>(
    () => readerAudio.getStudioPreviewUrl(),
  );

  useEffect(() => {
    const unsub = readerAudio.subscribeStudioPreview(() => {
      setPreviewPlayingUrl(readerAudio.getStudioPreviewUrl());
    });
    return () => {
      unsub();
      readerAudio.stopStudioPreview();
    };
  }, []);

  useEffect(() => {
    if (!pendingFocusDlgId) return;
    const el = dlgTextareaRefs.current[pendingFocusDlgId];
    if (el) {
      el.focus();
      el.select();
      setPendingFocusDlgId(null);
    }
  }, [pendingFocusDlgId, node.layers]);

  const isManga = renderMode === "mangaPagedRtl";
  const isComic = renderMode === "comicPagedLtr";
  const isManhwa = renderMode === "manhwaScroll";
  const isLightNovel = renderMode === "lightNovel";
  const isLinearComic = isManga || isComic || isManhwa;

  const dialogueLayers = node.layers.filter(
    (l) => l.content.type === "dialogue",
  );
  const hasDialogueLayers = dialogueLayers.length > 0;
  const allowAudio =
    renderMode === "visualNovel" ||
    renderMode === "hybridComic" ||
    renderMode === "manhwaScroll" ||
    renderMode === "lightNovel";
  const allowBranching =
    renderMode === "visualNovel" ||
    renderMode === "hybridComic" ||
    renderMode === "lightNovel";

  const artLayer = node.layers.find((l) => l.content.type === "tiledImage");
  const audioLayers = node.layers.filter(
    (
      l,
    ): l is Layer & { content: Extract<Layer["content"], { type: "audio" }> } =>
      l.content.type === "audio",
  );
  const otherNodes = allNodes.filter((n) => n.id !== node.id);
  const varEntries = Object.entries(variables);

  const allSpeakerNames = Array.from(
    new Set([
      ...characters.map((c) => c.name.trim()).filter(Boolean),
      ...speakerPresets.map((s) => s.trim()).filter(Boolean),
    ]),
  );

  const isDoubleSpread =
    artLayer?.content.type === "tiledImage" &&
    artLayer.content.objectFit === "spread";

  const toggleDoubleSpread = (checked: boolean) => {
    if (!artLayer || artLayer.content.type !== "tiledImage") return;
    onChange({
      ...node,
      layers: node.layers.map((l) =>
        l.id === artLayer.id && l.content.type === "tiledImage"
          ? {
              ...l,
              content: {
                ...l.content,
                objectFit: checked ? "spread" : "cover",
              },
            }
          : l,
      ),
    });
  };

  const handleMoveDialogue = (
    layerId: string,
    anchorX: number,
    anchorY: number,
  ) => {
    onChange({
      ...node,
      layers: node.layers.map((l) =>
        l.id === layerId && l.content.type === "dialogue"
          ? { ...l, content: { ...l.content, anchorX, anchorY } }
          : l,
      ),
    });
  };

  const headerLabel = isManga
    ? tr(
        `Страница ${(pageIndex + 1).toString().padStart(2, "0")} из ${totalPages.toString().padStart(2, "0")}`,
        `Page ${(pageIndex + 1).toString().padStart(2, "0")} of ${totalPages.toString().padStart(2, "0")}`,
      )
    : isComic
      ? tr(
          `Кадр / стрип ${(pageIndex + 1).toString().padStart(2, "0")} из ${totalPages.toString().padStart(2, "0")}`,
          `Panel / strip ${(pageIndex + 1).toString().padStart(2, "0")} of ${totalPages.toString().padStart(2, "0")}`,
        )
        : isManhwa
          ? tr(
              `Полоса ${(pageIndex + 1).toString().padStart(2, "0")} из ${totalPages.toString().padStart(2, "0")}`,
              `Strip ${(pageIndex + 1).toString().padStart(2, "0")} of ${totalPages.toString().padStart(2, "0")}`,
            )
          : isLightNovel
            ? tr(
                `Эпизод ${(pageIndex + 1).toString().padStart(2, "0")} из ${totalPages.toString().padStart(2, "0")}`,
                `Episode ${(pageIndex + 1).toString().padStart(2, "0")} of ${totalPages.toString().padStart(2, "0")}`,
              )
            : renderMode === "hybridComic"
              ? `${tr("Кадр", "Frame")} · #${node.id.slice(-4)}`
              : `${tr("Сцена", "Scene")} · #${node.id.slice(-4)}`;

  const defaultDialogueStyle: DialogueStyle =
    renderMode === "visualNovel" || renderMode === "lightNovel"
      ? "novelBox"
      : "speechBubble";

  const appendNewDialogueLayer = (afterSpeaker?: string) => {
    const newId = `dlg-${Math.random().toString(36).slice(2, 7)}`;
    const newLayer: Layer = {
      id: newId,
      zIndex: node.layers.length + 1,
      content: {
        type: "dialogue",
        speaker:
          afterSpeaker !== undefined
            ? afterSpeaker || undefined
            : defaultDialogueStyle === "novelBox"
              ? allSpeakerNames[0] || tr("Герой", "Hero")
              : undefined,
        text:
          defaultDialogueStyle === "novelBox"
            ? tr("Введите реплику персонажа...", "Type character dialogue...")
            : tr("Текст реплики...", "Dialogue text..."),
        style: defaultDialogueStyle,
        anchorX: 0.5,
        anchorY: defaultDialogueStyle === "novelBox" ? 0.84 : 0.28,
        typingSpeedCps: 48,
      },
    };
    onChange({ ...node, layers: [...node.layers, newLayer] });
    setPendingFocusDlgId(newId);
  };

  const currentSpriteCount = (node.sprites ?? []).length;
  const isSpriteCapReached = currentSpriteCount >= MAX_SPRITES_PER_SCENE;

  const spawnCharacterFromRoster = (charDef: CharacterDef) => {
    if (isSpriteCapReached) return;
    const firstEmo = Object.keys(charDef.emotions)[0] || "Нейтральный";
    const imgUrl = charDef.emotions[firstEmo] || "placeholder";
    const existing = node.sprites ?? [];
    const defaultX =
      existing.length === 0 ? 0.5 : existing.length === 1 ? 0.24 : 0.76;
    const nextSlot: SpriteSlot =
      existing.length === 0
        ? "center"
        : existing.length === 1
          ? "left"
          : "right";
    const newSp: SceneSprite = {
      id: `sp-${Math.random().toString(36).slice(2, 6)}`,
      characterId: charDef.id,
      characterName: charDef.name,
      emotion: firstEmo,
      imageUrl: imgUrl,
      slot: nextSlot,
      x: defaultX,
      y: 1.0,
      scale: 1.0,
      rotation: 0,
      opacity: 1.0,
      zOrder: existing.length,
      motion: "idleBreathing",
    };
    onChange({ ...node, sprites: [...existing, newSp] });
  };

  const spawnQuickPlaceholderSprite = () => {
    if (isSpriteCapReached) return;
    const existing = node.sprites ?? [];
    const nextSlot: SpriteSlot =
      existing.length === 0
        ? "center"
        : existing.length === 1
          ? "left"
          : "right";
    const defaultX =
      nextSlot === "left" ? 0.24 : nextSlot === "right" ? 0.76 : 0.5;
    const fallbackName =
      characters[existing.length]?.name ||
      allSpeakerNames[existing.length] ||
      `${tr("Персонаж", "Character")} ${existing.length + 1}`;
    const newSp: SceneSprite = {
      id: `sp-${Math.random().toString(36).slice(2, 6)}`,
      characterId: characters[existing.length]?.id,
      characterName: fallbackName,
      emotion: "Нейтральный",
      imageUrl: "placeholder",
      slot: nextSlot,
      x: defaultX,
      y: 1.0,
      scale: 1.0,
      rotation: 0,
      opacity: 1.0,
      zOrder: existing.length,
      motion: "idleBreathing",
    };
    onChange({ ...node, sprites: [...existing, newSp] });
  };

  const renderGuidedViewAndTeaserSection = () => (
    <>
      {artLayer && (isComic || isManga || renderMode === "hybridComic") && (
        <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
              <Maximize2 className="h-3.5 w-3.5 text-emerald-400" />
              {tr("Guided View по кадрам", "Guided View panels")} (
              {(node.guidedFrames ?? []).length})
            </span>
            {(node.guidedFrames ?? []).length > 0 && (
              <button
                type="button"
                onClick={() => onChange({ ...node, guidedFrames: undefined })}
                className="text-[10px] text-rose-400 hover:underline cursor-pointer"
              >
                {tr("Очистить", "Clear")}
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => {
                setShowComicStage(true);
                const frames: GuidedFrameRect[] = [
                  { id: `gf-1`, x: 0.04, y: 0.04, w: 0.92, h: 0.45 },
                  { id: `gf-2`, x: 0.04, y: 0.51, w: 0.92, h: 0.45 },
                ];
                onChange({ ...node, guidedFrames: frames });
              }}
              className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-[10px] font-medium hover:border-emerald-400 cursor-pointer"
            >
              {tr("+ 2 горизонтальных", "+ 2 horizontal")}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowComicStage(true);
                const frames: GuidedFrameRect[] = [
                  { id: `gf-1`, x: 0.04, y: 0.04, w: 0.44, h: 0.44 },
                  { id: `gf-2`, x: 0.52, y: 0.04, w: 0.44, h: 0.44 },
                  { id: `gf-3`, x: 0.04, y: 0.52, w: 0.44, h: 0.44 },
                  { id: `gf-4`, x: 0.52, y: 0.52, w: 0.44, h: 0.44 },
                ];
                onChange({ ...node, guidedFrames: frames });
              }}
              className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-[10px] font-medium hover:border-emerald-400 cursor-pointer"
            >
              {tr("+ 4 кадра (2×2)", "+ 4 panels (2×2)")}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowComicStage(true);
                const curr = node.guidedFrames ?? [];
                onChange({
                  ...node,
                  guidedFrames: [
                    ...curr,
                    {
                      id: `gf-${curr.length + 1}-${Math.random().toString(36).slice(2, 4)}`,
                      x: 0.1,
                      y: 0.1,
                      w: 0.8,
                      h: 0.42,
                    },
                  ],
                });
              }}
              className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-[10px] font-medium hover:border-emerald-400 cursor-pointer"
            >
              {tr("+ Рамка", "+ Frame")}
            </button>
          </div>

          {renderMode === "hybridComic" &&
            (node.guidedFrames?.length ?? 0) > 1 && (
              <label className="flex items-center justify-between gap-2 pt-1 text-[11px] cursor-pointer">
                <span className="text-[var(--koma-text-muted)]">
                  {tr(
                    "Пошаговое проявление кадров по тапу",
                    "Progressive panel reveal on tap",
                  )}
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(node.progressiveReveal)}
                  onChange={(e) =>
                    onChange({
                      ...node,
                      progressiveReveal: e.target.checked || undefined,
                    })
                  }
                  className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
                />
              </label>
            )}
        </div>
      )}

      {artLayer && (
        <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 space-y-2">
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="text-[11px] font-semibold">
                {tr(
                  "Кадр-тизер для Ленты и живой обложки",
                  "Teaser frame for Feed & live cover",
                )}
              </div>
              <div className="text-[10px] text-[var(--koma-text-muted)]">
                {tr(
                  "Показывать этот фрейм в потоке /feed и при наведении на тайтл в каталоге",
                  "Show this frame in /feed and on title card hover",
                )}
              </div>
            </div>
            <input
              type="checkbox"
              checked={Boolean(node.isTeaser)}
              onChange={(e) =>
                onChange({ ...node, isTeaser: e.target.checked || undefined })
              }
              className="h-4 w-4 shrink-0 accent-[var(--koma-accent)]"
            />
          </label>

          {node.isTeaser && (
            <input
              type="text"
              value={node.teaserCaption ?? ""}
              onChange={(e) =>
                onChange({
                  ...node,
                  teaserCaption: e.target.value || undefined,
                })
              }
              placeholder={tr(
                "Короткая цитата-крючок для ленты (необязательно)...",
                "Optional short hook caption for feed...",
              )}
              className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-[11px]"
            />
          )}
        </div>
      )}
    </>
  );

  // ==========================================================================
  // DIALOGUE & BUBBLES CARDS (STRICTLY FOR VISUAL NOVEL & HYBRID COMIC ONLY!)
  // ==========================================================================
  const sceneWordCount = dialogueLayers.reduce((acc, l) => {
    if (l.content.type !== "dialogue") return acc;
    const w = l.content.text.trim().split(/\s+/).filter(Boolean).length;
    return acc + w;
  }, 0);
  const sceneReadSec = Math.max(2, Math.round((sceneWordCount / 180) * 60));

  const renderDialogueCards = () => (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="space-y-0.5">
          <span className="font-semibold text-xs text-[var(--koma-text)]">
            {tr(
              `Реплики сцены (${dialogueLayers.length})`,
              `Scene dialogue (${dialogueLayers.length})`,
            )}
          </span>
          {dialogueLayers.length > 0 && (
            <div className="font-mono-tech text-[10px] text-[var(--koma-text-muted)]">
              {tr(
                `${sceneWordCount} слов · ~${sceneReadSec} сек чтения`,
                `${sceneWordCount} words · ~${sceneReadSec}s read`,
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {onOpenDialogueStyle && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2 text-[10px]"
              onClick={onOpenDialogueStyle}
              title={tr(
                "Настроить окно диалогов, свой шрифт и пресеты облачков",
                "Customize dialogue window, custom font, and bubble presets",
              )}
            >
              <Palette className="h-3 w-3 text-[var(--koma-accent)]" />
              {tr("Стиль / Шрифт", "Style / Font")}
            </Button>
          )}
          {onOpenBatchScript && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2 text-[10px]"
              onClick={onOpenBatchScript}
              title={tr(
                "Быстро вставить сценарий списком реплик",
                "Batch-import lines from plain script",
              )}
            >
              <FileText className="h-3 w-3 text-[var(--koma-accent)]" />
              {tr("Списком", "Batch")}
            </Button>
          )}
          <Button
            size="sm"
            variant="secondary"
            className="h-7 px-2.5 text-[11px]"
            onClick={() => appendNewDialogueLayer()}
          >
            <Plus className="h-3 w-3" />
            {tr("Реплика", "Line")}
          </Button>
        </div>
      </div>

      {/* Scene-Wide Typewriter Speed & Custom Typewriter Sound Sample */}
      <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 space-y-2 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-[var(--koma-text)]">
            {tr("Скорость печати в этой сцене", "Scene typing speed")}:{" "}
            <span className="font-mono-tech text-[var(--koma-accent)]">
              {node.typingSpeedCps === 0
                ? tr("Мгновенно", "Instant")
                : `${node.typingSpeedCps ?? 48} ${tr("симв/с", "cps")}`}
            </span>
          </span>
          <button
            type="button"
            onClick={() =>
              onChange({
                ...node,
                typingSpeedCps: node.typingSpeedCps === 0 ? 48 : 0,
              })
            }
            className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer ${
              node.typingSpeedCps === 0
                ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/15 text-[var(--koma-accent)]"
                : "border-[var(--koma-border)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
            }`}
          >
            {tr("Мгновенно", "Instant")}
          </button>
        </div>

        {(node.typingSpeedCps ?? 48) > 0 && (
          <input
            type="range"
            min={12}
            max={120}
            step={4}
            value={node.typingSpeedCps ?? 48}
            onChange={(e) => {
              const nextCps = Number(e.target.value);
              onChange({
                ...node,
                typingSpeedCps: nextCps,
                layers: node.layers.map((l) =>
                  l.content.type === "dialogue"
                    ? {
                        ...l,
                        content: { ...l.content, typingSpeedCps: nextCps },
                      }
                    : l,
                ),
              });
            }}
            className="w-full accent-[var(--koma-accent)]"
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-[var(--koma-border)]/60">
          <span className="text-[10px] text-[var(--koma-text-muted)]">
            {node.voiceBlipUrl
              ? tr("Свой звук машинки загружен", "Custom typewriter SFX set")
              : tr("Свой звук печатной машинки (.wav/.mp3):", "Custom typewriter SFX (.wav/.mp3):")}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                readerAudio.previewVoiceSample(
                  node.voiceBlipUrl ? "custom" : "typewriter",
                  node.voiceBlipUrl,
                )
              }
              title={tr("Прослушать звук печати", "Audition typewriter sound")}
              className="inline-flex h-6 items-center gap-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 text-[10px] font-semibold hover:border-[var(--koma-accent)] cursor-pointer"
            >
              <Volume2 className="h-3 w-3 text-[var(--koma-accent)]" />
              {tr("Тест", "Test")}
            </button>
            <label className="inline-flex h-6 cursor-pointer items-center gap-1 rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2 text-[10px] font-semibold text-[var(--koma-accent)] hover:border-[var(--koma-accent)]">
              <Upload className="h-2.5 w-2.5" />
              <span>{tr("Загрузить звук", "Upload SFX")}</span>
              <input
                type="file"
                accept="audio/wav,audio/mpeg,audio/ogg,.wav,.mp3,.ogg"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  try {
                    const res = await uploadAudioAsset(f);
                    if (res.audioUrl) {
                      readerAudio.preloadCustomBlip(res.audioUrl);
                      onChange({
                        ...node,
                        voiceBlipUrl: res.audioUrl,
                        layers: node.layers.map((l) =>
                          l.content.type === "dialogue" &&
                          l.content.style === "novelBox" &&
                          !l.content.voicePitch
                            ? {
                                ...l,
                                content: { ...l.content, voicePitch: "custom" },
                              }
                            : l,
                        ),
                      });
                      readerAudio.previewVoiceSample("custom", res.audioUrl);
                    }
                  } catch {
                    // ignore
                  }
                }}
                className="hidden"
              />
            </label>
            {node.voiceBlipUrl && (
              <button
                type="button"
                onClick={() => onChange({ ...node, voiceBlipUrl: undefined })}
                title={tr("Сбросить свой звук", "Clear custom SFX")}
                className="p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {!hasDialogueLayers && (
        <p className="rounded-lg border border-dashed border-[var(--koma-border)] bg-[var(--koma-bg)]/60 p-2.5 text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
          {tr(
            "В этой сцене пока нет текста — кадр сработает как чистая иллюстрация (CG). Нажмите «+ Реплика» или «Списком».",
            "No dialogue in this scene yet — it will display as pure CG artwork. Click '+ Line' or 'Batch'.",
          )}
        </p>
      )}

      {node.layers.map((layer, idx) => {
        if (layer.content.type !== "dialogue") return null;
        const dlg = layer.content;
        const matchedChar = findCharacterDef(
          characters,
          undefined,
          dlg.speaker,
        );
        const charEmotions = matchedChar
          ? Object.keys(matchedChar.emotions)
          : [];

        const patchDlg = (patch: Partial<typeof dlg>) => {
          const next = [...node.layers];
          next[idx] = { ...layer, content: { ...dlg, ...patch } };
          onChange({ ...node, layers: next });
        };

        const patchLayerCondition = (visibleIf: Condition | undefined) => {
          const next = [...node.layers];
          next[idx] = { ...layer, visibleIf };
          onChange({ ...node, layers: next });
        };

        const bStyle: BubbleStyle = {
          ...DEFAULT_BUBBLE_STYLE,
          ...(dlg.bubbleStyle ?? {}),
        };

        return (
          <div
            key={layer.id}
            className="space-y-2 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5"
          >
            {/* Quick Character Roster Chips */}
            {allowBranching && allSpeakerNames.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    patchDlg({
                      speaker: undefined,
                      speakerEmotion: undefined,
                      style: "narrationBox",
                    })
                  }
                  className={`rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer ${
                    !dlg.speaker
                      ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                      : "border border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  {tr("Автор / Мысли", "Narrator")}
                </button>
                {allSpeakerNames.map((sp) => {
                  const spDef = findCharacterDef(characters, undefined, sp);
                  return (
                    <button
                      key={sp}
                      type="button"
                      onClick={() =>
                        patchDlg({
                          speaker: sp,
                          style:
                            dlg.style === "narrationBox"
                              ? defaultDialogueStyle
                              : dlg.style,
                        })
                      }
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                        dlg.speaker === sp
                          ? "bg-[var(--koma-accent)] text-white"
                          : "border border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                      }`}
                    >
                      {spDef?.color && (
                        <span
                          style={{ backgroundColor: spDef.color }}
                          className="h-2 w-2 rounded-full border border-black/30"
                        />
                      )}
                      {sp}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                placeholder={tr(
                  "Имя персонажа (пусто = автор)",
                  "Character name (empty = narrator)",
                )}
                value={dlg.speaker ?? ""}
                onChange={(e) =>
                  patchDlg({ speaker: e.target.value || undefined })
                }
                className="min-w-[110px] flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-xs"
              />

              {charEmotions.length > 0 && (
                <select
                  value={dlg.speakerEmotion ?? ""}
                  onChange={(e) =>
                    patchDlg({ speakerEmotion: e.target.value || undefined })
                  }
                  title={tr(
                    "Эмоция персонажа на этой реплике",
                    "Character emotion on this line",
                  )}
                  className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-1 text-[11px] text-[var(--koma-accent)] font-semibold"
                >
                  <option value="">{tr("Эмоция...", "Emotion...")}</option>
                  {charEmotions.map((emo) => (
                    <option key={emo} value={emo}>
                      {formatEmotionLabel(emo, locale)}
                    </option>
                  ))}
                </select>
              )}

              {allowBranching &&
                dlg.speaker &&
                onAddSpeakerPreset &&
                !allSpeakerNames.includes(dlg.speaker.trim()) && (
                  <button
                    type="button"
                    onClick={() => onAddSpeakerPreset(dlg.speaker!.trim())}
                    title={tr("Запомнить персонажа", "Save character name")}
                    className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] p-1 text-[var(--koma-accent)] hover:border-[var(--koma-accent)] cursor-pointer"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                  </button>
                )}

              <select
                value={dlg.style}
                onChange={(e) =>
                  patchDlg({ style: e.target.value as DialogueStyle })
                }
                className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-1 text-[11px]"
              >
                <option value="novelBox">
                  {tr("Окно новеллы", "Novel box")}
                </option>
                <option value="speechBubble">
                  {tr("Облачко (drag)", "Speech bubble")}
                </option>
                <option value="narrationBox">
                  {tr("Врезка текста", "Narration box")}
                </option>
                <option value="sfxText">
                  {tr("Звуковой акцент", "SFX text")}
                </option>
              </select>

              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...node,
                    layers: node.layers.filter((l) => l.id !== layer.id),
                  })
                }
                className="p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-1">
              {allSpeakerNames.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pb-0.5">
                  {allSpeakerNames.slice(0, 6).map((spName) => (
                    <button
                      key={spName}
                      type="button"
                      onClick={() => patchDlg({ speaker: spName })}
                      className={`rounded px-1.5 py-0.2 text-[9px] font-semibold cursor-pointer ${
                        dlg.speaker === spName
                          ? "bg-[var(--koma-accent)] text-white"
                          : "border border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                      }`}
                    >
                      @{spName}
                    </button>
                  ))}
                </div>
              )}
              <textarea
                ref={(el) => {
                  dlgTextareaRefs.current[layer.id] = el;
                }}
                rows={2}
                spellCheck
                value={dlg.text}
                onChange={(e) => patchDlg({ text: e.target.value })}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                    e.preventDefault();
                    appendNewDialogueLayer(dlg.speaker);
                  }
                }}
                className={`w-full rounded border bg-[var(--koma-surface)] px-2 py-1.5 text-xs focus:border-[var(--koma-accent)] focus:outline-none ${
                  dlg.text.length > 185 || dlg.text.split("\n").length > 3
                    ? "border-amber-500/60"
                    : "border-[var(--koma-border)]"
                }`}
              />
              {(dlg.text.length > 185 || dlg.text.split("\n").length > 3) && (
                <div className="text-[10px] text-amber-300/90">
                  {tr(
                    `Длинная реплика (${dlg.text.length} симв.) — в окне новеллы лучше держать до 3 строк (Ctrl+Enter разобьёт на две).`,
                    `Long line (${dlg.text.length} chars) — consider splitting across two lines with Ctrl+Enter.`,
                  )}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-[var(--koma-text-muted)]">
                <span>
                  {tr("Ctrl+Enter — новая реплика", "Ctrl+Enter — next line")}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {varEntries.length > 0 && !layer.visibleIf && (
                    <button
                      type="button"
                      onClick={() => {
                        const [firstKey, def] = varEntries[0];
                        patchLayerCondition({
                          type: "compare",
                          var: firstKey,
                          op: typeof def.initial === "number" ? "gte" : "eq",
                          value:
                            typeof def.initial === "boolean"
                              ? true
                              : def.initial,
                        });
                      }}
                      className="rounded border border-emerald-500/35 bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                    >
                      {tr("+ ЕСЛИ условие", "+ IF condition")}
                    </button>
                  )}
                  {dlg.style === "novelBox" && (
                    <>
                      <select
                        value={
                          String(
                            dlg.typingSpeedCps ?? node.typingSpeedCps ?? 48,
                          )
                        }
                        onChange={(e) =>
                          patchDlg({
                            typingSpeedCps: Number(e.target.value),
                          })
                        }
                        title={tr(
                          "Скорость вывода текста этой реплики",
                          "Typing speed for this line",
                        )}
                        className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1 py-0.5 text-[10px]"
                      >
                        <option value="22">{tr("Медленно (22)", "Slow (22)")}</option>
                        <option value="48">{tr("Обычно (48)", "Normal (48)")}</option>
                        <option value="85">{tr("Быстро (85)", "Fast (85)")}</option>
                        <option value="0">{tr("Мгновенно", "Instant")}</option>
                      </select>

                      <select
                        value={dlg.voicePitch ?? "none"}
                        onChange={(e) => {
                          const nextVal =
                            e.target.value === "none"
                              ? undefined
                              : e.target.value;
                          patchDlg({ voicePitch: nextVal });
                          if (nextVal) {
                            readerAudio.previewVoiceSample(
                              nextVal,
                              matchedChar?.voiceBlipUrl || node.voiceBlipUrl,
                            );
                          }
                        }}
                        className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-0.5 text-[10px]"
                      >
                        <option value="none">
                          {tr("Без звука печати", "No voice blip")}
                        </option>
                        <option value="typewriter">
                          {tr("Печатная машинка", "Typewriter click")}
                        </option>
                        <option value="soft">
                          {tr("Мягкий тембр", "Soft pitch")}
                        </option>
                        <option value="bright">
                          {tr("Звонкий тембр", "Bright pitch")}
                        </option>
                        <option value="deep">
                          {tr("Низкий тембр", "Deep pitch")}
                        </option>
                        <option value="retro">
                          {tr("Ретро 8-bit", "Retro 8-bit")}
                        </option>
                        <option value="whisper">
                          {tr("Шёпот", "Whisper")}
                        </option>
                        {(node.voiceBlipUrl || matchedChar?.voiceBlipUrl) && (
                          <option value="custom">
                            {tr("Свой звук (.wav/.mp3)", "Custom uploaded SFX")}
                          </option>
                        )}
                      </select>

                      {dlg.voicePitch && dlg.voicePitch !== "none" && (
                        <button
                          type="button"
                          onClick={() =>
                            readerAudio.previewVoiceSample(
                              dlg.voicePitch,
                              matchedChar?.voiceBlipUrl || node.voiceBlipUrl,
                            )
                          }
                          title={tr("Прослушать", "Preview sound")}
                          className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] p-0.5 text-[var(--koma-accent)] hover:border-[var(--koma-accent)] cursor-pointer"
                        >
                          <Volume2 className="h-3 w-3" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            {layer.visibleIf && varEntries.length > 0 && (
              <ScratchConditionBlock
                condition={layer.visibleIf}
                variables={variables}
                label={tr(
                  "Показывать эту реплику ТОЛЬКО ЕСЛИ:",
                  "Show this line ONLY IF:",
                )}
                onChange={patchLayerCondition}
              />
            )}

            {/* Speech Bubble Shape, Tail, Colors & Project Presets */}
            {dlg.style !== "novelBox" && (
              <div className="space-y-2 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] p-2 text-[10px]">
                {bubblePresets.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[var(--koma-text-muted)]">
                      {tr("Пресеты:", "Presets:")}
                    </span>
                    {bubblePresets.map((pr) => (
                      <button
                        key={pr.id}
                        type="button"
                        onClick={() =>
                          patchDlg({ bubbleStyle: { ...pr.style } })
                        }
                        className="rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-1.5 py-0.5 font-medium hover:border-[var(--koma-accent)] cursor-pointer"
                      >
                        {pr.name}
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  <label className="space-y-0.5">
                    <span className="text-[var(--koma-text-muted)]">
                      {tr("Форма", "Shape")}
                    </span>
                    <select
                      value={bStyle.shape}
                      onChange={(e) =>
                        patchDlg({
                          bubbleStyle: {
                            ...bStyle,
                            shape: e.target.value as BubbleShape,
                          },
                        })
                      }
                      className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-1.5 py-0.5"
                    >
                      <option value="oval">{tr("Овал", "Oval")}</option>
                      <option value="roundedRect">
                        {tr("Прямоугольник", "Rounded rect")}
                      </option>
                      <option value="thought">
                        {tr("Мысли (облако)", "Thought cloud")}
                      </option>
                      <option value="shout">
                        {tr("Крик с шипами", "Spiky shout")}
                      </option>
                      <option value="frameless">
                        {tr("Без рамки", "Frameless")}
                      </option>
                    </select>
                  </label>

                  <label className="space-y-0.5">
                    <span className="text-[var(--koma-text-muted)]">
                      {tr("Хвостик", "Tail")}
                    </span>
                    <select
                      value={bStyle.tailSide}
                      onChange={(e) =>
                        patchDlg({
                          bubbleStyle: {
                            ...bStyle,
                            tailSide: e.target.value as BubbleTailSide,
                          },
                        })
                      }
                      className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-1.5 py-0.5"
                    >
                      <option value="bottom">{tr("Снизу", "Bottom")}</option>
                      <option value="top">{tr("Сверху", "Top")}</option>
                      <option value="left">{tr("Слева", "Left")}</option>
                      <option value="right">{tr("Справа", "Right")}</option>
                      <option value="none">{tr("Нет", "None")}</option>
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1">
                      <span className="text-[var(--koma-text-muted)]">
                        {tr("Фон", "Fill")}
                      </span>
                      <input
                        type="color"
                        value={bStyle.fillColor}
                        onChange={(e) =>
                          patchDlg({
                            bubbleStyle: {
                              ...bStyle,
                              fillColor: e.target.value,
                            },
                          })
                        }
                        className="h-5 w-6 cursor-pointer bg-transparent"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1">
                      <span className="text-[var(--koma-text-muted)]">
                        {tr("Текст", "Ink")}
                      </span>
                      <input
                        type="color"
                        value={bStyle.textColor}
                        onChange={(e) =>
                          patchDlg({
                            bubbleStyle: {
                              ...bStyle,
                              textColor: e.target.value,
                            },
                          })
                        }
                        className="h-5 w-6 cursor-pointer bg-transparent"
                      />
                    </label>
                  </div>

                  {onSaveBubblePreset && (
                    <button
                      type="button"
                      onClick={() =>
                        onSaveBubblePreset(
                          `${tr("Стиль", "Preset")} ${bubblePresets.length + 1}`,
                          bStyle,
                        )
                      }
                      className="text-[10px] font-semibold text-[var(--koma-accent)] hover:underline cursor-pointer"
                    >
                      {tr("+ В пресеты проекта", "+ Save preset")}
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-[var(--koma-text-muted)]">
                  <label className="space-y-0.5">
                    <span>X: {Math.round(dlg.anchorX * 100)}%</span>
                    <input
                      type="range"
                      min={8}
                      max={92}
                      value={Math.round(dlg.anchorX * 100)}
                      onChange={(e) =>
                        patchDlg({ anchorX: Number(e.target.value) / 100 })
                      }
                      className="w-full accent-[var(--koma-accent)]"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span>Y: {Math.round(dlg.anchorY * 100)}%</span>
                    <input
                      type="range"
                      min={8}
                      max={92}
                      value={Math.round(dlg.anchorY * 100)}
                      onChange={(e) =>
                        patchDlg({ anchorY: Number(e.target.value) / 100 })
                      }
                      className="w-full accent-[var(--koma-accent)]"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const renderAchievementSection = () => (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-xs text-[var(--koma-text)]">
          <Award className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
          {tr("Сюжетное достижение", "Story achievement")}
        </span>
        {node.achievement ? (
          <button
            type="button"
            onClick={() => onChange({ ...node, achievement: undefined })}
            className="text-[11px] text-rose-400 hover:underline cursor-pointer"
          >
            {tr("Убрать", "Remove")}
          </button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            className="h-7 text-[11px]"
            onClick={() =>
              onChange({
                ...node,
                achievement: {
                  id: `ach-${node.id}-${Math.random().toString(36).slice(2, 5)}`,
                  title: tr("Поворот судьбы", "Twist of Fate"),
                  description: tr(
                    "Дойти до ключевого события этой главы.",
                    "Reach a key milestone in this chapter.",
                  ),
                  icon: "sparkles",
                  isSecret: true,
                },
              })
            }
          >
            <Plus className="h-3 w-3" />
            {tr("Прикрепить ачивку", "Attach award")}
          </Button>
        )}
      </div>

      {node.achievement ? (
        <div className="space-y-2.5 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] p-3">
          <div>
            <label className="block text-[10px] text-[var(--koma-text-muted)] mb-0.5">
              {tr(
                "Название награды (всплывёт у читателя)",
                "Award title (shown to reader)",
              )}
            </label>
            <input
              type="text"
              value={node.achievement.title}
              onChange={(e) =>
                onChange({
                  ...node,
                  achievement: {
                    ...node.achievement!,
                    title: e.target.value,
                  },
                })
              }
              className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1.5 text-xs font-semibold"
            />
          </div>

          <div>
            <label className="block text-[10px] text-[var(--koma-text-muted)] mb-0.5">
              {tr("Описание в профиле читателя", "Profile description")}
            </label>
            <input
              type="text"
              value={node.achievement.description}
              onChange={(e) =>
                onChange({
                  ...node,
                  achievement: {
                    ...node.achievement!,
                    description: e.target.value,
                  },
                })
              }
              className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1.5 text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-[10px] text-[var(--koma-text-muted)]">
                {tr("Иконка награды", "Award icon")}
              </label>
              {onUploadAchievementIcon && (
                <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2 py-0.5 text-[10px] font-semibold text-[var(--koma-accent)] hover:border-[var(--koma-accent)]">
                  <Upload className="h-3 w-3" />
                  <span>
                    {uploadingAchIcon
                      ? tr("Загрузка...", "Uploading...")
                      : tr("+ Своя иконка", "+ Custom icon")}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (!f) return;
                      setUploadingAchIcon(true);
                      try {
                        const url = await onUploadAchievementIcon(f);
                        if (url && node.achievement) {
                          onChange({
                            ...node,
                            achievement: {
                              ...node.achievement,
                              icon: url,
                            },
                          });
                        }
                      } finally {
                        setUploadingAchIcon(false);
                      }
                    }}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {isCustomAchievementImageUrl(node.achievement.icon) && (
                <div
                  title={tr("Загруженная иконка", "Custom uploaded icon")}
                  className="relative flex h-8 w-8 items-center justify-center overflow-hidden rounded border-2 border-[var(--koma-accent)] bg-[var(--koma-surface)]"
                >
                  <AchievementIcon
                    icon={node.achievement.icon}
                    className="h-full w-full"
                  />
                </div>
              )}

              {STORY_ACHIEVEMENT_ICONS.map((ic) => {
                const active = (node.achievement?.icon || "sparkles") === ic.id;
                return (
                  <button
                    key={ic.id}
                    type="button"
                    title={isEn ? ic.labelEn : ic.label}
                    onClick={() =>
                      onChange({
                        ...node,
                        achievement: {
                          ...node.achievement!,
                          icon: ic.id,
                        },
                      })
                    }
                    className={`flex h-8 w-8 items-center justify-center rounded border cursor-pointer ${
                      active
                        ? "border-[var(--koma-accent)] bg-[var(--koma-accent)] text-white"
                        : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                    }`}
                  >
                    <AchievementIcon icon={ic.id} className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2 pt-1 text-[11px] cursor-pointer">
            <input
              type="checkbox"
              checked={node.achievement.isSecret}
              onChange={(e) =>
                onChange({
                  ...node,
                  achievement: {
                    ...node.achievement!,
                    isSecret: e.target.checked,
                  },
                })
              }
              className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
            />
            <span>
              {tr("Скрывать спойлер до получения", "Hide spoiler until unlocked")}
            </span>
          </label>
        </div>
      ) : (
        <p className="text-[11px] text-[var(--koma-text-muted)]">
          {tr(
            "Необязательная награда для читателя при достижении этой сцены или страницы.",
            "Optional reader badge unlocked when reaching this scene or page.",
          )}
        </p>
      )}
    </div>
  );

  // ==========================================================================
  // LIGHT NOVEL / RANOBE DEDICATED CHAPTER INSPECTOR
  // Zero VN tools (no sprites, no logic, no 16:9 canvas, no weather, no branches)!
  // Keeps Chapter Achievement & optional BGM (with project Media Library picker).
  // ==========================================================================
  if (isLightNovel) {
    const bgmLayer = audioLayers.find((l) => l.content.channel === "bgm");
    let wordCount = 0;
    let charCount = 0;
    let imageCount = 0;
    let chatCount = 0;
    let portraitCount = 0;
    let systemBoxCount = 0;
    for (const ly of node.layers) {
      if (ly.content.type === "dialogue") {
        const t = ly.content.text.trim();
        if (
          t &&
          t !== "Начните писать текст главы..." &&
          t !== "Start writing chapter text..."
        ) {
          wordCount += t.split(/\s+/).filter(Boolean).length;
          charCount += ly.content.text.length;
        }
      } else if (ly.content.type === "portraitQuote") {
        portraitCount++;
        wordCount += ly.content.text.trim().split(/\s+/).filter(Boolean).length;
        charCount += ly.content.text.length;
      } else if (ly.content.type === "chatThread") {
        chatCount++;
        for (const m of ly.content.messages) {
          wordCount += m.text.trim().split(/\s+/).filter(Boolean).length;
          charCount += m.text.length;
        }
      } else if (ly.content.type === "proseHeading") {
        wordCount += ly.content.text.trim().split(/\s+/).filter(Boolean).length;
        charCount += ly.content.text.length;
      } else if (ly.content.type === "systemBox") {
        systemBoxCount++;
        wordCount += ly.content.text.trim().split(/\s+/).filter(Boolean).length;
        charCount += ly.content.text.length;
      } else if (ly.content.type === "tiledImage") {
        imageCount++;
      }
    }
    const authorSheets = (charCount / 40000).toFixed(2);

    return (
      <div className="divide-y divide-[var(--koma-border)] text-xs">
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-bold text-sm text-[var(--koma-text)]">
              <BookOpen className="h-4 w-4 text-[var(--koma-accent)]" />
              {tr("Параметры главы", "Chapter Settings")}
            </span>
            <button
              type="button"
              onClick={onCloseMobile}
              className="lg:hidden rounded border border-[var(--koma-border)] px-2 py-1 text-[11px]"
            >
              {tr("Назад", "Back")}
            </button>
          </div>

          {/* Clean Literary Metrics: Words, Chars, and Author Sheets (1 а.л. = 40 000 зн.) */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5">
              <div className="text-[10px] text-[var(--koma-text-muted)]">
                {tr("Слов", "Words")}
              </div>
              <div className="font-mono-tech text-sm font-bold">
                {wordCount.toLocaleString(isEn ? "en-US" : "ru-RU")}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5">
              <div className="text-[10px] text-[var(--koma-text-muted)]">
                {tr("Знаков", "Chars")}
              </div>
              <div className="font-mono-tech text-sm font-bold">
                {charCount.toLocaleString(isEn ? "en-US" : "ru-RU")}
              </div>
            </div>
            <div
              className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5"
              title={tr(
                "1 авторский лист = 40 000 знаков с пробелами",
                "1 author's sheet = 40,000 characters with spaces",
              )}
            >
              <div className="text-[10px] text-[var(--koma-text-muted)]">
                {tr("Объём (а.л.)", "Sheets")}
              </div>
              <div className="font-mono-tech text-sm font-bold text-[var(--koma-accent)]">
                {authorSheets}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[10px] text-[var(--koma-text-muted)]">
            <span className="rounded bg-[var(--koma-bg)] px-2 py-0.5">
              {tr(`Блоков: ${node.layers.length}`, `Blocks: ${node.layers.length}`)}
            </span>
            {imageCount > 0 && (
              <span className="rounded bg-[var(--koma-bg)] px-2 py-0.5">
                {tr(`Иллюстраций: ${imageCount}`, `Illustrations: ${imageCount}`)}
              </span>
            )}
            {portraitCount > 0 && (
              <span className="rounded bg-[var(--koma-bg)] px-2 py-0.5">
                {tr(`Портретов: ${portraitCount}`, `Portraits: ${portraitCount}`)}
              </span>
            )}
            {chatCount > 0 && (
              <span className="rounded bg-[var(--koma-bg)] px-2 py-0.5">
                {tr(`Чатов: ${chatCount}`, `Chats: ${chatCount}`)}
              </span>
            )}
            {systemBoxCount > 0 && (
              <span className="rounded bg-[var(--koma-bg)] px-2 py-0.5">
                {tr(`Сист. окон: ${systemBoxCount}`, `System boxes: ${systemBoxCount}`)}
              </span>
            )}
          </div>
        </div>

        {/* Chapter Achievement (Explicitly kept!) */}
        <div className="p-4">{renderAchievementSection()}</div>

        {/* Optional Chapter BGM (Upload OR Pick from Project Media Library) */}
        {onUploadAudioDirect && (
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-xs text-[var(--koma-text)]">
                <Music className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                {tr("Фоновая музыка главы (необязательно)", "Chapter BGM (optional)")}
              </span>
              {bgmLayer && (
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...node,
                      layers: node.layers.filter((l) => l.id !== bgmLayer.id),
                    })
                  }
                  className="text-[11px] text-rose-400 hover:underline cursor-pointer"
                >
                  {tr("Убрать", "Remove")}
                </button>
              )}
            </div>

            {bgmLayer ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2">
                  <span className="truncate text-[11px] font-medium">
                    {bgmLayer.content.url.split("/").pop() ||
                      tr("Фоновый трек", "BGM Track")}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      readerAudio.toggleStudioPreview(
                        bgmLayer.content.url,
                        bgmLayer.content.volume ?? 0.65,
                        true,
                      )
                    }
                    className="inline-flex h-7 items-center gap-1 rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2 text-[11px] font-semibold cursor-pointer"
                  >
                    {previewPlayingUrl === bgmLayer.content.url ? (
                      <VolumeX className="h-3 w-3 text-rose-400" />
                    ) : (
                      <Volume2 className="h-3 w-3 text-[var(--koma-accent)]" />
                    )}
                    <span>
                      {previewPlayingUrl === bgmLayer.content.url
                        ? tr("Стоп", "Stop")
                        : tr("Слушать", "Play")}
                    </span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={onOpenMediaLibrary}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] py-1.5 text-[11px] font-semibold text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)] cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                  <span>
                    {tr("Выбрать другой трек из медиатеки", "Pick another track from library")}
                  </span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={onOpenMediaLibrary}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] py-2 text-[11px] font-semibold text-[var(--koma-text)] hover:border-[var(--koma-accent)] transition-colors cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                  <span>{tr("Выбрать трек из медиатеки", "Pick from Media Library")}</span>
                </button>
                <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-[var(--koma-border)] bg-[var(--koma-bg)]/60 py-2 text-[11px] font-semibold text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)]">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{tr("Загрузить новый MP3 / OGG / WAV", "Upload new MP3 / OGG / WAV")}</span>
                  <input
                    type="file"
                    accept="audio/mpeg,audio/ogg,audio/wav,audio/mp4"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) onUploadAudioDirect(f, "bgm");
                    }}
                  />
                </label>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // ==========================================================================
  // LINEAR COMICS (MANGA / COMIC STRIP / MANHWA) STREAMLINED INSPECTOR
  // Zero speech bubbles / typeset blocks & zero audio controls!
  // ==========================================================================
  if (isLinearComic) {
    return (
      <div className="divide-y divide-[var(--koma-border)] text-xs">
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {onSelectAdjacentNode && totalPages > 1 && (
                <div className="inline-flex items-center rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)]">
                  <button
                    type="button"
                    disabled={pageIndex <= 0}
                    onClick={() => onSelectAdjacentNode(-1)}
                    title={tr("Предыдущая страница", "Previous page")}
                    className="p-1 hover:bg-[var(--koma-surface-elevated)] disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={pageIndex >= totalPages - 1}
                    onClick={() => onSelectAdjacentNode(1)}
                    title={tr("Следующая страница", "Next page")}
                    className="border-l border-[var(--koma-border)] p-1 hover:bg-[var(--koma-surface-elevated)] disabled:opacity-30 cursor-pointer"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <span className="truncate font-semibold text-xs text-[var(--koma-text)]">
                {headerLabel}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <Button
                size="sm"
                variant="ghost"
                onClick={onPlayFromHere}
                className="h-7 px-2"
              >
                <Play className="h-3 w-3" />
                {tr("Тест", "Test")}
              </Button>
              <button
                type="button"
                onClick={onDuplicateNode}
                title={tr("Дублировать (Ctrl+D)", "Duplicate (Ctrl+D)")}
                className="p-1.5 text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onDeleteNode}
                title={tr("Удалить", "Delete")}
                className="p-1.5 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onCloseMobile}
                className="hidden sm:inline-block lg:hidden px-2 py-1 text-xs text-[var(--koma-text-muted)]"
              >
                {tr("Скрыть", "Close")}
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="block text-[11px] font-semibold mb-1 text-[var(--koma-text-muted)]">
                {isManga
                  ? tr("Подпись страницы", "Page caption")
                  : isComic
                    ? tr("Подпись кадра / страницы", "Panel / page caption")
                    : tr("Название фрагмента полосы", "Strip segment title")}
              </label>
              <input
                type="text"
                value={node.title}
                onChange={(e) => onChange({ ...node, title: e.target.value })}
                className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5 text-xs font-medium focus:outline-none focus:border-[var(--koma-accent)]"
              />
            </div>

            {onMoveLinearOrder && totalPages > 1 && (
              <div className="space-y-1">
                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pageIndex <= 0}
                    onClick={() => onMoveLinearOrder(-1)}
                    className="h-8 text-[11px]"
                  >
                    {isManhwa ? (
                      <ArrowUp className="h-3 w-3" />
                    ) : (
                      <ArrowLeft className="h-3 w-3" />
                    )}
                    {isManhwa
                      ? tr("Поднять выше", "Move up")
                      : tr("Сдвинуть раньше", "Move earlier")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pageIndex >= totalPages - 1}
                    onClick={() => onMoveLinearOrder(1)}
                    className="h-8 text-[11px]"
                  >
                    {isManhwa
                      ? tr("Опустить ниже", "Move down")
                      : tr("Сдвинуть позже", "Move later")}
                    {isManhwa ? (
                      <ArrowDown className="h-3 w-3" />
                    ) : (
                      <ArrowRight className="h-3 w-3" />
                    )}
                  </Button>
                </div>
                <p className="text-[10px] text-[var(--koma-text-muted)]">
                  {isManhwa
                    ? tr(
                        "Подсказка: полосы также можно перетаскивать зажатой кнопкой мыши прямо в вертикальной ленте.",
                        "Tip: you can also drag & drop strips directly in the vertical feed.",
                      )
                    : isComic
                      ? tr(
                          "Подсказка: кадры также можно перетаскивать зажатой кнопкой мыши на столе раскадровки.",
                          "Tip: you can also drag & drop panels directly with the mouse.",
                        )
                      : tr(
                          "Подсказка: страницы также можно перетаскивать зажатой кнопкой мыши прямо на столе раскадровки.",
                          "Tip: you can also drag & drop pages directly with the mouse.",
                        )}
                </p>
              </div>
            )}

            {(isManga || isComic) && (
              <div className="space-y-2">
                {isManga && (
                  <label className="flex items-center justify-between gap-2 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 cursor-pointer">
                    <div className="flex items-center gap-2">
                      <BookOpen className="h-3.5 w-3.5 text-[var(--koma-accent)] shrink-0" />
                      <div>
                        <div className="font-semibold text-[11px]">
                          {tr("Двойной разворот (Spread)", "Double-page spread")}
                        </div>
                        <div className="text-[10px] text-[var(--koma-text-muted)]">
                          {tr(
                            "Широкая двухстраничная иллюстрация на весь экран",
                            "Wide two-page illustration across the viewport",
                          )}
                        </div>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      disabled={!artLayer}
                      checked={isDoubleSpread}
                      onChange={(e) => toggleDoubleSpread(e.target.checked)}
                      className="h-4 w-4 accent-[var(--koma-accent)]"
                    />
                  </label>
                )}

                {/* Split wide spread in half & Merge with next page */}
                {artLayer && (onSplitSpreadPage || onMergeWithNextPage) && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {onSplitSpreadPage && (
                      <button
                        type="button"
                        disabled={spreadBusy}
                        onClick={async () => {
                          setSpreadBusy(true);
                          try {
                            await onSplitSpreadPage();
                          } finally {
                            setSpreadBusy(false);
                          }
                        }}
                        className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2 text-[10px] font-semibold hover:border-[var(--koma-accent)] disabled:opacity-50 cursor-pointer"
                        title={tr(
                          "Разрезать широкий разворот пополам на 2 отдельные страницы в порядке чтения",
                          "Split wide spread into 2 half-pages in reading order",
                        )}
                      >
                        <Scissors className="h-3 w-3 text-[var(--koma-accent)]" />
                        <span>{tr("Разрезать пополам", "Split in Half")}</span>
                      </button>
                    )}
                    {onMergeWithNextPage && pageIndex < totalPages - 1 && (
                      <button
                        type="button"
                        disabled={spreadBusy}
                        onClick={async () => {
                          setSpreadBusy(true);
                          try {
                            await onMergeWithNextPage();
                          } finally {
                            setSpreadBusy(false);
                          }
                        }}
                        className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 text-[10px] font-semibold hover:border-[var(--koma-accent)] disabled:opacity-50 cursor-pointer"
                        title={tr(
                          "Склеить текущую и следующую страницу в один широкий разворот",
                          "Merge current and next page into one double-page spread",
                        )}
                      >
                        <CopyPlus className="h-3 w-3 text-[var(--koma-accent)]" />
                        <span>{tr("Склеить со след.", "Merge w/ Next")}</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Optional Chapter Background Music (BGM) for Atmospheric Manga / Comic Chapters */}
                {onUploadAudioDirect && (
                  <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                        <Music className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                        {tr("Фоновая музыка главы (BGM)", "Chapter BGM (optional)")}
                      </span>
                      {audioLayers.find((l) => l.content.channel === "bgm") && (
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...node,
                              layers: node.layers.filter(
                                (l) =>
                                  l.content.type !== "audio" ||
                                  l.content.channel !== "bgm",
                              ),
                            })
                          }
                          className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                        >
                          {tr("Убрать", "Remove")}
                        </button>
                      )}
                    </div>
                    {(() => {
                      const bgm = audioLayers.find(
                        (l) => l.content.channel === "bgm",
                      );
                      if (bgm) {
                        return (
                          <div className="flex items-center justify-between gap-1.5 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 py-1.5 text-[10px]">
                            <span className="truncate font-mono-tech">
                              {bgm.content.url.split("/").pop()}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                readerAudio.toggleStudioPreview(
                                  bgm.content.url,
                                  bgm.content.volume ?? 0.65,
                                  true,
                                )
                              }
                              className="shrink-0 font-semibold text-[var(--koma-accent)] hover:underline cursor-pointer"
                            >
                              {previewPlayingUrl === bgm.content.url
                                ? tr("Стоп", "Stop")
                                : tr("Слушать", "Play")}
                            </button>
                          </div>
                        );
                      }
                      return (
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={onOpenMediaLibrary}
                            className="inline-flex h-7 items-center justify-center gap-1 rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2 text-[10px] font-semibold hover:border-[var(--koma-accent)] cursor-pointer"
                          >
                            <FolderOpen className="h-3 w-3 text-[var(--koma-accent)]" />
                            <span>{tr("Медиатека", "Library")}</span>
                          </button>
                          <label className="inline-flex h-7 cursor-pointer items-center justify-center gap-1 rounded border border-dashed border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 text-[10px] font-semibold text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)]">
                            <Upload className="h-3 w-3" />
                            <span>MP3/OGG</span>
                            <input
                              type="file"
                              accept="audio/mpeg,audio/ogg,audio/wav,audio/mp4"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = "";
                                if (f) onUploadAudioDirect(f, "bgm");
                              }}
                            />
                          </label>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Interactive Branching Choice on Page (Turns Any Manga Page Interactive!) */}
                <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                      {tr("Интерактивная развилка", "Page Choice Branch")}
                    </span>
                    {otherNodes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onAddEdge(otherNodes[0].id, true)}
                        className="text-[10px] font-semibold text-[var(--koma-accent)] hover:underline cursor-pointer"
                      >
                        {tr("+ Добавить выбор", "+ Add Choice")}
                      </button>
                    )}
                  </div>
                  {(() => {
                    const choiceEdges = outgoingEdges.filter(
                      (e) => e.trigger.type === "choice",
                    );
                    if (choiceEdges.length === 0) {
                      return (
                        <p className="text-[10px] text-[var(--koma-text-muted)]">
                          {tr(
                            "Добавьте кнопки выбора читателя в конце страницы (например, переход на ветку 6А или 6Б).",
                            "Add reader decision buttons at the end of this page (e.g., branch to 6A or 6B).",
                          )}
                        </p>
                      );
                    }
                    return (
                      <div className="space-y-1.5">
                        {choiceEdges.map((ce) => (
                          <div
                            key={ce.id}
                            className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] p-2 space-y-1.5"
                          >
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                value={
                                  ce.trigger.type === "choice"
                                    ? ce.trigger.label
                                    : ""
                                }
                                onChange={(e) =>
                                  onUpdateEdge({
                                    ...ce,
                                    trigger: {
                                      type: "choice",
                                      label: e.target.value,
                                    },
                                  })
                                }
                                placeholder={tr("Текст выбора...", "Choice label...")}
                                className="h-7 min-w-0 flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 text-[11px] font-semibold"
                              />
                              <button
                                type="button"
                                onClick={() => onDeleteEdge(ce.id)}
                                className="p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                            <select
                              value={ce.to}
                              onChange={(e) =>
                                onUpdateEdge({ ...ce, to: e.target.value })
                              }
                              className="h-7 w-full rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 text-[10px]"
                            >
                              {otherNodes.map((target) => (
                                <option key={target.id} value={target.id}>
                                  → {target.title}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}

            {isManhwa && (
              <div className="space-y-2.5">
                {artLayer && artLayer.content.type === "tiledImage" && (
                  <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 text-[11px] text-[var(--koma-text-muted)] space-y-1">
                    <div>
                      {tr("Размер полосы:", "Strip dimensions:")}{" "}
                      <strong className="text-[var(--koma-text)]">
                        {artLayer.content.totalWidth}×
                        {artLayer.content.totalHeight}px
                      </strong>{" "}
                      · {tr("умная нарезка:", "smart sliced:")}{" "}
                      <strong className="text-[var(--koma-text)]">
                        {artLayer.content.tiles.length}
                      </strong>{" "}
                      {pluralizeTilesRu(artLayer.content.tiles.length, locale)}.
                    </div>
                    {artLayer.content.totalWidth < 800 && (
                      <div className="text-[10px] text-amber-300">
                        {tr(
                          `Мягкое предупреждение: ширина ${artLayer.content.totalWidth}px меньше рекомендуемых 800px — на больших экранах лайн может мылиться.`,
                          `Soft warning: width ${artLayer.content.totalWidth}px is below recommended 800px.`,
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* 1. Custom HEX Background + Auto Edge Eyedropper */}
                <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                      <Palette className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                      {tr("Цвет подложки полосы (HEX)", "Strip background (HEX)")}
                    </span>
                    {node.stripBgColor && (
                      <button
                        type="button"
                        onClick={() =>
                          onChange({ ...node, stripBgColor: undefined })
                        }
                        className="text-[10px] text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                      >
                        {tr("Сбросить", "Reset")}
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      type="color"
                      value={
                        node.stripBgColor && /^#[0-9a-fA-F]{6}$/.test(node.stripBgColor)
                          ? node.stripBgColor
                          : "#070a0f"
                      }
                      onChange={(e) =>
                        onChange({ ...node, stripBgColor: e.target.value })
                      }
                      className="h-7 w-8 cursor-pointer rounded border border-[var(--koma-border)] bg-transparent p-0"
                    />
                    <input
                      type="text"
                      value={node.stripBgColor ?? ""}
                      onChange={(e) =>
                        onChange({
                          ...node,
                          stripBgColor: e.target.value.trim() || undefined,
                        })
                      }
                      placeholder="#0d1117"
                      className="h-7 w-22 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 font-mono-tech text-[11px]"
                    />
                    {artLayer &&
                      artLayer.content.type === "tiledImage" &&
                      artLayer.content.tiles[0] && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              const firstTile =
                                artLayer.content.type === "tiledImage"
                                  ? artLayer.content.tiles[0]
                                  : undefined;
                              const url = firstTile
                                ? pickBestUrl(firstTile, 480)
                                : "";
                              if (!url) return;
                              const hex = await sampleStripEdgeColor(url, "top");
                              if (hex) onChange({ ...node, stripBgColor: hex });
                            }}
                            className="rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2 py-1 text-[10px] font-semibold text-[var(--koma-accent)] hover:border-[var(--koma-accent)] cursor-pointer"
                          >
                            {tr("Пипетка (верх)", "Sample top")}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const tiles =
                                artLayer.content.type === "tiledImage"
                                  ? artLayer.content.tiles
                                  : [];
                              const lastTile = tiles[tiles.length - 1];
                              const url = lastTile
                                ? pickBestUrl(lastTile, 480)
                                : "";
                              if (!url) return;
                              const hex = await sampleStripEdgeColor(
                                url,
                                "bottom",
                              );
                              if (hex) onChange({ ...node, stripBgColor: hex });
                            }}
                            className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-[10px] font-medium hover:border-[var(--koma-accent)] cursor-pointer"
                          >
                            {tr("Пипетка (низ)", "Sample bottom")}
                          </button>
                        </>
                      )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { label: tr("Чёрный", "Black"), hex: "#06090f" },
                      { label: tr("Белый", "White"), hex: "#ffffff" },
                      { label: tr("Крем", "Paper"), hex: "#f5efe6" },
                      { label: tr("Сумерки", "Dusk"), hex: "#0d1117" },
                      { label: tr("Багровый", "Crimson"), hex: "#21090e" },
                    ].map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        onClick={() =>
                          onChange({ ...node, stripBgColor: sw.hex })
                        }
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium cursor-pointer ${
                          node.stripBgColor === sw.hex
                            ? "border-[var(--koma-accent)] bg-[var(--koma-surface)] font-bold"
                            : "border-[var(--koma-border)] bg-[var(--koma-surface)]/60 text-[var(--koma-text-muted)]"
                        }`}
                      >
                        <span
                          style={{ backgroundColor: sw.hex }}
                          className="h-2.5 w-2.5 rounded-full border border-white/25"
                        />
                        {sw.label}
                      </button>
                    ))}
                  </div>

                  {/* Smooth CSS Gradient Transition to Next Strip's Background Color */}
                  <label className="flex items-center justify-between gap-2 border-t border-[var(--koma-border)]/70 pt-2 text-[11px] cursor-pointer">
                    <span className="font-medium text-[var(--koma-text)]">
                      {tr(
                        "Плавный градиент к следующей полосе",
                        "Smooth gradient into next strip",
                      )}
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(node.stripBgGradientToNext)}
                      onChange={(e) =>
                        onChange({
                          ...node,
                          stripBgGradientToNext: e.target.checked || undefined,
                        })
                      }
                      className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
                    />
                  </label>
                </div>

                {/* 2. Air / Spacer Block (Pacing Pause Without Uploading Blank PNGs!) */}
                <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold">
                      {tr("Блок-«воздух» (отступ для саспенса)", "Air spacer (pacing gap)")}
                    </span>
                    <span className="font-mono-tech text-[10px] text-[var(--koma-accent)]">
                      {node.spacerHeightPx ? `${node.spacerHeightPx}px` : tr("Нет", "0px")}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {[0, 400, 800, 1400, 2400].map((px) => (
                      <button
                        key={px}
                        type="button"
                        onClick={() =>
                          onChange({
                            ...node,
                            spacerHeightPx: px > 0 ? px : undefined,
                          })
                        }
                        className={`rounded border px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                          (node.spacerHeightPx ?? 0) === px
                            ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/20 text-[var(--koma-accent)]"
                            : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)]"
                        }`}
                      >
                        {px === 0 ? tr("Выкл", "Off") : `${px}px`}
                      </button>
                    ))}
                  </div>
                  {(node.spacerHeightPx ?? 0) > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <input
                        type="range"
                        min={120}
                        max={4000}
                        step={40}
                        value={node.spacerHeightPx ?? 800}
                        onChange={(e) =>
                          onChange({
                            ...node,
                            spacerHeightPx: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[var(--koma-accent)]"
                      />
                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        <span className="text-[var(--koma-text-muted)]">
                          {tr("Переход в цвет (градиент):", "Gradient end HEX:")}
                        </span>
                        <div className="flex items-center gap-1">
                          <input
                            type="color"
                            value={
                              node.spacerBgEnd &&
                              /^#[0-9a-fA-F]{6}$/.test(node.spacerBgEnd)
                                ? node.spacerBgEnd
                                : "#000000"
                            }
                            onChange={(e) =>
                              onChange({ ...node, spacerBgEnd: e.target.value })
                            }
                            className="h-5 w-6 cursor-pointer rounded border border-[var(--koma-border)] bg-transparent p-0"
                          />
                          <input
                            type="text"
                            value={node.spacerBgEnd ?? ""}
                            onChange={(e) =>
                              onChange({
                                ...node,
                                spacerBgEnd: e.target.value.trim() || undefined,
                              })
                            }
                            placeholder={tr("Без градиента", "Solid")}
                            className="h-6 w-24 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 font-mono-tech text-[10px]"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* 3. Scroll-Triggered BGM / SFX & Micro-Shake + Animated Loop */}
                <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                      <Music className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                      {tr("Звук и живые эффекты на скролле", "Scroll audio & motion")}
                    </span>
                  </div>

                  <label className="flex items-center justify-between gap-2 text-[11px] cursor-pointer">
                    <span className="text-[var(--koma-text-muted)]">
                      {tr("Встряска экрана при доскролле (Удар)", "Screen shake on scroll")}
                    </span>
                    <input
                      type="checkbox"
                      checked={node.sceneEffect === "screenShake"}
                      onChange={(e) =>
                        onChange({
                          ...node,
                          sceneEffect: e.target.checked ? "screenShake" : undefined,
                        })
                      }
                      className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
                    />
                  </label>

                  {onUploadAudioDirect && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2 text-[10px] font-semibold hover:border-[var(--koma-accent)]">
                        <Music className="h-3 w-3 text-[var(--koma-accent)]" />
                        <span>{tr("+ Музыка с этой полосы", "+ Scroll BGM")}</span>
                        <input
                          type="file"
                          accept="audio/*,.mp3,.ogg,.wav,.m4a"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) onUploadAudioDirect(f, "bgm");
                          }}
                          className="hidden"
                        />
                      </label>
                      <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 text-[10px] font-semibold hover:border-[var(--koma-accent)]">
                        <Volume2 className="h-3 w-3 text-amber-400" />
                        <span>{tr("+ Звук удара (SFX)", "+ Scroll SFX")}</span>
                        <input
                          type="file"
                          accept="audio/*,.mp3,.ogg,.wav,.m4a"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f) onUploadAudioDirect(f, "sfx");
                          }}
                          className="hidden"
                        />
                      </label>
                    </div>
                  )}

                  {audioLayers.length > 0 && (
                    <div className="space-y-1 pt-1">
                      {audioLayers.map((al) => (
                        <div
                          key={al.id}
                          className="flex items-center justify-between gap-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-[10px]"
                        >
                          <span className="truncate font-mono-tech">
                            {al.content.channel.toUpperCase()} ·{" "}
                            {al.content.url.split("/").pop()}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                readerAudio.toggleStudioPreview(
                                  al.content.url,
                                  al.content.volume,
                                )
                              }
                              className="text-[var(--koma-accent)] hover:underline cursor-pointer"
                            >
                              {previewPlayingUrl === al.content.url
                                ? tr("Стоп", "Stop")
                                : tr("Тест", "Play")}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onChange({
                                  ...node,
                                  layers: node.layers.filter((l) => l.id !== al.id),
                                })
                              }
                              className="text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Animated WebP / GIF Loop Upload */}
                  <div className="flex items-center justify-between gap-1.5 border-t border-[var(--koma-border)]/60 pt-1.5 text-[10px]">
                    <span className="truncate text-[var(--koma-text-muted)]">
                      {node.animatedLoopUrl
                        ? tr("Анимированный кадр прикреплён", "Animated loop attached")
                        : tr("Анимированный кадр (GIF / WebP):", "Animated panel (GIF/WebP):")}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <label className="inline-flex h-6 cursor-pointer items-center gap-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 font-semibold hover:border-[var(--koma-accent)]">
                        <Upload className="h-2.5 w-2.5 text-[var(--koma-accent)]" />
                        <span>{tr("Файл", "Upload")}</span>
                        <input
                          type="file"
                          accept="image/webp,image/gif,image/png"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (!f) return;
                            try {
                              const ev = await uploadMediaInstant(f, {
                                maxTileHeight: 1600,
                              });
                              const t0 = ev.manifest?.tiles[0];
                              const u = t0 ? pickBestUrl(t0, 1280) : undefined;
                              if (u) {
                                onChange({ ...node, animatedLoopUrl: u });
                              }
                            } catch {
                              // ignore
                            }
                          }}
                          className="hidden"
                        />
                      </label>
                      {node.animatedLoopUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            onChange({ ...node, animatedLoopUrl: undefined })
                          }
                          className="p-0.5 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="p-4 space-y-2.5">
          {showComicStage || (node.guidedFrames?.length ?? 0) > 0 ? (
            <div className="space-y-1.5">
              <InteractiveStagePreview
                node={node}
                renderMode={renderMode}
                outgoingEdges={outgoingEdges}
                onMoveDialogue={handleMoveDialogue}
                onMoveGuidedFrame={(frameId, patch) => {
                  onChange({
                    ...node,
                    guidedFrames: (node.guidedFrames ?? []).map((gf) =>
                      gf.id === frameId ? { ...gf, ...patch } : gf,
                    ),
                  });
                }}
              />
              {(node.guidedFrames?.length ?? 0) === 0 && (
                <button
                  type="button"
                  onClick={() => setShowComicStage(false)}
                  className="text-[10px] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
                >
                  {tr("Свернуть превью кадра", "Collapse frame preview")}
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowComicStage(true)}
              className="flex h-8 w-full items-center justify-between rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-[11px] text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)] cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <Eye className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                <span>
                  {isManhwa
                    ? tr("Превью пропорций полосы", "Strip aspect preview")
                    : tr(
                        "Превью пропорций и рамок Guided View",
                        "Aspect & Guided View preview",
                      )}
                </span>
              </span>
              <span className="text-[10px] font-semibold text-[var(--koma-accent)]">
                {tr("Открыть", "Open")}
              </span>
            </button>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2 text-[11px] font-medium hover:border-[var(--koma-accent)]">
              <ImagePlus className="h-3.5 w-3.5" />
              <span className="truncate">
                {uploadingArt
                  ? tr("Обработка...", "Processing...")
                  : artLayer
                    ? isManga
                      ? tr("Заменить скан", "Replace page")
                      : isComic
                        ? tr("Заменить кадр", "Replace panel")
                        : tr("Заменить полосу", "Replace strip")
                    : isManga
                      ? tr("Загрузить скан", "Upload page")
                      : isComic
                        ? tr("Загрузить кадр", "Upload panel")
                        : tr("Загрузить полосу", "Upload strip")}
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onUploadArt(f);
                  e.target.value = "";
                }}
                className="hidden"
              />
            </label>

            <Button
              size="sm"
              variant="outline"
              className="h-8 text-[11px]"
              onClick={onOpenMediaLibrary}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              {tr("Медиатека", "Media")}
            </Button>
          </div>

          {renderGuidedViewAndTeaserSection()}
        </div>

        <div className="p-4">{renderAchievementSection()}</div>
      </div>
    );
  }

  // ==========================================================================
  // 4-TAB INSPECTOR FOR VISUAL NOVEL & INTERACTIVE HYBRID COMIC
  // ==========================================================================
  return (
    <div className="text-xs">
      {/* Compact Sticky Top Header + 4-Tab Bar */}
      <div className="sticky top-0 z-20 border-b border-[var(--koma-border)] bg-[var(--koma-surface)] px-3 pt-3 pb-2 space-y-2.5">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            {onSelectAdjacentNode && totalPages > 1 && (
              <div className="inline-flex items-center rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)]">
                <button
                  type="button"
                  disabled={pageIndex <= 0}
                  onClick={() => onSelectAdjacentNode(-1)}
                  title={tr("Предыдущая сцена", "Previous scene")}
                  className="p-1 hover:bg-[var(--koma-surface-elevated)] disabled:opacity-30 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={pageIndex >= totalPages - 1}
                  onClick={() => onSelectAdjacentNode(1)}
                  title={tr("Следующая сцена", "Next scene")}
                  className="border-l border-[var(--koma-border)] p-1 hover:bg-[var(--koma-surface-elevated)] disabled:opacity-30 cursor-pointer"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <span className="truncate font-semibold text-xs text-[var(--koma-text)]">
              {headerLabel}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onContinueScene && (
              <button
                type="button"
                onClick={onContinueScene}
                title={tr(
                  "Продолжить сцену: скопировать фон, героев и звук в новую связанную сцену",
                  "Continue scene: clone background, sprites, and music into a new linked scene",
                )}
                className="inline-flex h-7 items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
              >
                <CopyPlus className="h-3 w-3" />
                {tr("Продолжить", "Continue")}
              </button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={onPlayFromHere}
              className="h-7 px-2"
            >
              <Play className="h-3 w-3" />
              {tr("Тест", "Test")}
            </Button>
            <button
              type="button"
              onClick={onDuplicateNode}
              title={tr("Полная копия узла (Ctrl+D)", "Duplicate node (Ctrl+D)")}
              className="p-1 text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onDeleteNode}
              title={tr("Удалить сцену", "Delete scene")}
              className="p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              className="hidden sm:inline-block lg:hidden px-1.5 py-1 text-xs text-[var(--koma-text-muted)]"
            >
              {tr("Скрыть", "Close")}
            </button>
          </div>
        </div>

        {/* Compact Scene Name + Act Input */}
        <div className="grid grid-cols-3 gap-1.5">
          <input
            type="text"
            value={node.title}
            onChange={(e) => onChange({ ...node, title: e.target.value })}
            placeholder={tr("Название сцены", "Scene title")}
            className="col-span-2 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1 text-xs font-medium focus:outline-none focus:border-[var(--koma-accent)]"
          />
          <input
            type="text"
            value={node.group ?? ""}
            placeholder={tr("Акт 1", "Act 1")}
            onChange={(e) =>
              onChange({ ...node, group: e.target.value || undefined })
            }
            className="rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-1 text-xs"
          />
        </div>

        {/* Clean Inspector Tabs */}
        <div
          className={`grid ${
            isLightNovel ? "grid-cols-3" : "grid-cols-4"
          } gap-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-0.5 text-[10px] font-semibold`}
        >
          {(
            [
              {
                id: "scene" as const,
                label: isLightNovel
                  ? tr("Эпизод", "Episode")
                  : tr("Сцена", "Scene"),
              },
              ...(isLightNovel
                ? []
                : [
                    {
                      id: "sprites" as const,
                      label: `${tr("Спрайты", "Sprites")} (${currentSpriteCount})`,
                    },
                  ]),
              {
                id: "dialogues" as const,
                label: `${isLightNovel ? tr("Абзацы", "Prose") : tr("Диалоги", "Lines")} (${dialogueLayers.length})`,
              },
              {
                id: "logic" as const,
                label: `${tr("Логика", "Logic")} (${outgoingEdges.length})`,
              },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setInspectorTab(t.id)}
              className={`truncate rounded-md py-1.5 px-1 transition-colors cursor-pointer ${
                inspectorTab === t.id
                  ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] shadow-sm"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* ====================================================================
          TAB 1: СЦЕНА (ФОН, БОЛЬШОЙ ХОЛСТ, ПЕРЕХОД МЕЖДУ СЦЕНАМИ, ПОГОДА)
          ==================================================================== */}
      {inspectorTab === "scene" && (
        <div className="p-4 space-y-3">
          {!isLightNovel && !isStageOpen && onOpenStageCanvas && (
            <button
              type="button"
              onClick={onOpenStageCanvas}
              className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--koma-accent)]/50 bg-[var(--koma-accent)]/10 px-3 py-2 text-left hover:bg-[var(--koma-accent)]/15 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <MonitorPlay className="h-4 w-4 text-[var(--koma-accent)] shrink-0" />
                <div>
                  <div className="text-xs font-bold text-[var(--koma-text)]">
                    {tr("Открыть большой холст сцены", "Open Stage Canvas")}
                  </div>
                  <div className="text-[10px] text-[var(--koma-text-muted)]">
                    {tr(
                      "Двойной клик по узлу на графе — спрайты, ключи и таймлайн",
                      "Double-click any node — free sprites, keyframes & timeline",
                    )}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-[var(--koma-accent)] shrink-0" />
            </button>
          )}

          {isLightNovel ? (
            <div className="rounded-lg border border-[#d4c5ab]/40 bg-[#f6efe2] p-3 text-[#2a2118] shadow-inner space-y-1.5">
              <div className="flex items-center justify-between font-mono-tech text-[9px] uppercase tracking-wider text-[#6e5c49]">
                <span>{tr("Превью книжного листа", "Book Page Preview")}</span>
                <span>{node.title}</span>
              </div>
              <div className="max-h-40 overflow-y-auto pr-1 font-serif text-[11.5px] leading-relaxed space-y-2">
                {dialogueLayers.map((dl) =>
                  dl.content.type === "dialogue" ? (
                    <p key={dl.id} className="indent-4">
                      {dl.content.speaker ? (
                        <strong className="mr-1.5 font-sans text-[10px] uppercase tracking-wide text-[#7c3f2c]">
                          {dl.content.speaker}:
                        </strong>
                      ) : null}
                      {dl.content.text}
                    </p>
                  ) : null,
                )}
              </div>
            </div>
          ) : (
            !isStageOpen && (
              <InteractiveStagePreview
                node={node}
                renderMode={renderMode}
                outgoingEdges={outgoingEdges}
                characters={characters}
                dialogueTheme={dialogueTheme}
                onMoveDialogue={handleMoveDialogue}
                onMoveGuidedFrame={(frameId, patch) => {
                  onChange({
                    ...node,
                    guidedFrames: (node.guidedFrames ?? []).map((gf) =>
                      gf.id === frameId ? { ...gf, ...patch } : gf,
                    ),
                  });
                }}
                onMoveEdgeHotspot={(edgeId, hotspot) => {
                  const target = outgoingEdges.find((e) => e.id === edgeId);
                  if (target) onUpdateEdge({ ...target, hotspot });
                }}
                onMovePuzzleClue={(clueId, patch) => {
                  if (!node.puzzle) return;
                  onChange({
                    ...node,
                    puzzle: {
                      ...node.puzzle,
                      clues: (node.puzzle.clues ?? []).map((cl) =>
                        cl.id === clueId ? { ...cl, ...patch } : cl,
                      ),
                    },
                  });
                }}
              />
            )
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2 text-[11px] font-medium hover:border-[var(--koma-accent)]">
              <ImagePlus className="h-3.5 w-3.5" />
              <span className="truncate">
                {uploadingArt
                  ? tr("Обработка...", "Processing...")
                  : artLayer
                    ? tr("Заменить фон/арт", "Replace background")
                    : tr("Загрузить фон/арт", "Upload background")}
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onUploadArt(f);
                  e.target.value = "";
                }}
                className="hidden"
              />
            </label>

            <Button
              size="sm"
              variant="outline"
              className="h-8 text-[11px]"
              onClick={onOpenMediaLibrary}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              {tr("Медиатека", "Media")}
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-semibold mb-1">
                {tr("Роль в сюжете", "Story role")}
              </label>
              <select
                value={node.kind}
                onChange={(e) => {
                  const nextKind = e.target.value as NodeKind;
                  onChange({
                    ...node,
                    kind: nextKind,
                    puzzle:
                      nextKind === "puzzle"
                        ? node.puzzle ?? {
                            kind: "keypad",
                            prompt: tr(
                              "Введите секретный код от двери",
                              "Enter the secret door code",
                            ),
                            solution: "2049",
                            hint: tr(
                              "Обратите внимание на цифры на стене",
                              "Check the numbers on the wall",
                            ),
                            options: [],
                            clues: [],
                            maxAttempts: 0,
                          }
                        : undefined,
                  });
                  if (nextKind === "puzzle") setInspectorTab("logic");
                }}
                className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-1.5 text-xs"
              >
                <option value="scene">
                  {tr("Обычная сцена", "Standard scene")}
                </option>
                <option value="choiceHub">
                  {tr("Развилка выбора", "Choice hub")}
                </option>
                <option value="puzzle">
                  {tr("🧩 Интерактивная загадка", "🧩 Interactive puzzle")}
                </option>
                <option value="checkpoint">
                  {tr("Ключевое событие", "Key checkpoint")}
                </option>
                <option value="ending">
                  {tr("Финал ветки", "Branch ending")}
                </option>
              </select>
            </div>

            <div className="flex items-end">
              <Button
                size="sm"
                variant={isEntry ? "secondary" : "outline"}
                disabled={isEntry}
                onClick={onMakeEntry}
                className="w-full h-[31px]"
              >
                {isEntry
                  ? tr("Стартовая сцена", "Entry scene")
                  : tr("Сделать стартом", "Set as entry")}
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold mb-1">
                <Sparkles className="h-3 w-3 text-[var(--koma-accent)]" />
                {tr("Переход в сцену", "Scene transition")}
              </label>
              <select
                value={node.sceneEffect ?? "none"}
                onChange={(e) => {
                  const val = e.target.value as SceneEffect;
                  onChange({
                    ...node,
                    sceneEffect: val === "none" ? undefined : val,
                  });
                }}
                className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-1.5 text-xs"
              >
                <option value="none">
                  {tr("Резкий переход (без мигания)", "Instant cut (no fade)")}
                </option>
                <option value="crossfade">
                  {tr("Плавное растворение", "Smooth dissolve")}
                </option>
                <option value="fadeBlack">
                  {tr("Затухание через чёрный", "Fade through black")}
                </option>
                <option value="flashWhite">
                  {tr("Белая вспышка (Флешбэк)", "White flash (Flashback)")}
                </option>
                <option value="slideLeft">
                  {tr("Сдвиг кадра", "Slide transition")}
                </option>
                <option value="zoomIn">
                  {tr("Наезд (Zoom In)", "Zoom In")}
                </option>
                <option value="zoomOut">
                  {tr("Отдаление (Zoom Out)", "Zoom Out")}
                </option>
                <option value="kenBurns">
                  {tr("Дрейф камеры (Ken Burns)", "Camera drift (Ken Burns)")}
                </option>
                <option value="screenShake">
                  {tr("Встряска (Удар)", "Screen shake (Impact)")}
                </option>
              </select>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-semibold mb-1">
                <CloudRain className="h-3 w-3 text-[var(--koma-accent)]" />
                {tr("Погода и атмосфера", "Weather & atmosphere")}
              </label>
              <select
                value={(node.weatherEffect as WeatherEffect) ?? "none"}
                onChange={(e) => {
                  const w = e.target.value;
                  onChange({
                    ...node,
                    weatherEffect: w === "none" ? undefined : w,
                  });
                }}
                className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-1.5 text-xs"
              >
                <option value="none">{tr("Без частиц", "None")}</option>
                <option value="rain">{tr("Косой дождь", "Slanted rain")}</option>
                <option value="lightning">{tr("Гроза со вспышками молнии", "Thunderstorm & lightning")}</option>
                <option value="snow">{tr("Падающий снег", "Falling snow")}</option>
                <option value="fog">{tr("Туман / дымка", "Drifting fog")}</option>
                <option value="petals">{tr("Лепестки сакуры", "Falling petals")}</option>
                <option value="sunbeams">{tr("Пыль в лучах солнца", "Dust in sunbeams")}</option>
                <option value="sparks">{tr("Искры / светлячки", "Sparks / fireflies")}</option>
                <option value="filmGrain">{tr("Зерно киноплёнки", "Cinema film grain")}</option>
              </select>
            </div>
          </div>

          {/* Detailed Particle Customizer (visible whenever an atmosphere preset is active) */}
          {node.weatherEffect && node.weatherEffect !== "none" && (
            <div className="rounded-lg border border-sky-500/30 bg-[var(--koma-bg)] p-2.5 space-y-2 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sky-300">
                  {tr("Настройки частиц и атмосферы", "Particle & atmosphere tuning")}
                </span>
                {node.weatherParams && (
                  <button
                    type="button"
                    onClick={() => onChange({ ...node, weatherParams: undefined })}
                    className="text-[10px] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
                  >
                    {tr("Сбросить", "Reset")}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-[10px]">
                <label className="space-y-0.5">
                  <div className="flex justify-between text-[var(--koma-text-muted)]">
                    <span>{tr("Плотность", "Density")}</span>
                    <span>{Math.round((node.weatherParams?.intensity ?? 1) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={220}
                    step={10}
                    value={Math.round((node.weatherParams?.intensity ?? 1) * 100)}
                    onChange={(e) =>
                      onChange({
                        ...node,
                        weatherParams: {
                          ...(node.weatherParams ?? {}),
                          intensity: Number(e.target.value) / 100,
                        },
                      })
                    }
                    className="w-full accent-[var(--koma-accent)]"
                  />
                </label>

                <label className="space-y-0.5">
                  <div className="flex justify-between text-[var(--koma-text-muted)]">
                    <span>{tr("Скорость", "Speed")}</span>
                    <span>{(node.weatherParams?.speed ?? 1).toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min={25}
                    max={250}
                    step={15}
                    value={Math.round((node.weatherParams?.speed ?? 1) * 100)}
                    onChange={(e) =>
                      onChange({
                        ...node,
                        weatherParams: {
                          ...(node.weatherParams ?? {}),
                          speed: Number(e.target.value) / 100,
                        },
                      })
                    }
                    className="w-full accent-[var(--koma-accent)]"
                  />
                </label>

                {node.weatherEffect !== "filmGrain" && (
                  <label className="space-y-0.5">
                    <div className="flex justify-between text-[var(--koma-text-muted)]">
                      <span>{tr("Ветер / наклон", "Wind")}</span>
                      <span>{(node.weatherParams?.wind ?? 0).toFixed(1)}</span>
                    </div>
                    <input
                      type="range"
                      min={-120}
                      max={120}
                      step={10}
                      value={Math.round((node.weatherParams?.wind ?? 0) * 100)}
                      onChange={(e) =>
                        onChange({
                          ...node,
                          weatherParams: {
                            ...(node.weatherParams ?? {}),
                            wind: Number(e.target.value) / 100,
                          },
                        })
                      }
                      className="w-full accent-[var(--koma-accent)]"
                    />
                  </label>
                )}

                <label className="space-y-0.5">
                  <div className="flex justify-between text-[var(--koma-text-muted)]">
                    <span>{tr("Яркость", "Opacity")}</span>
                    <span>{Math.round((node.weatherParams?.opacity ?? 0.85) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={100}
                    step={5}
                    value={Math.round((node.weatherParams?.opacity ?? 0.85) * 100)}
                    onChange={(e) =>
                      onChange({
                        ...node,
                        weatherParams: {
                          ...(node.weatherParams ?? {}),
                          opacity: Number(e.target.value) / 100,
                        },
                      })
                    }
                    className="w-full accent-[var(--koma-accent)]"
                  />
                </label>
              </div>

              {node.weatherEffect !== "filmGrain" && (
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--koma-border)]/60 text-[10px]">
                  <label className="inline-flex items-center gap-1.5 text-[var(--koma-text-muted)]">
                    <span>{tr("Размер:", "Size:")}</span>
                    <input
                      type="range"
                      min={50}
                      max={200}
                      step={10}
                      value={Math.round((node.weatherParams?.scale ?? 1) * 100)}
                      onChange={(e) =>
                        onChange({
                          ...node,
                          weatherParams: {
                            ...(node.weatherParams ?? {}),
                            scale: Number(e.target.value) / 100,
                          },
                        })
                      }
                      className="w-20 accent-[var(--koma-accent)]"
                    />
                  </label>

                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <span className="text-[var(--koma-text-muted)]">
                      {tr("Оттенок:", "Tint:")}
                    </span>
                    <input
                      type="color"
                      value={node.weatherParams?.tint || "#bae0ff"}
                      onChange={(e) =>
                        onChange({
                          ...node,
                          weatherParams: {
                            ...(node.weatherParams ?? {}),
                            tint: e.target.value,
                          },
                        })
                      }
                      className="h-5 w-6 cursor-pointer rounded border border-[var(--koma-border)] bg-transparent p-0"
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {/* Fixed-Window Background Fit & Auto-Advance Cutscene Controls */}
          <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 space-y-2.5 text-[11px]">
            <div>
              <label className="block font-semibold mb-1">
                {tr(
                  "Посадка картинки в фиксированное окно 16:9",
                  "Artwork fit inside fixed 16:9 window",
                )}
              </label>
              <select
                value={node.bgFit ?? "cover"}
                onChange={(e) =>
                  onChange({
                    ...node,
                    bgFit: e.target.value === "cover" ? undefined : e.target.value,
                  })
                }
                className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-xs"
              >
                <option value="cover">
                  {tr("Заполнить окно 16:9 без полей (Cover)", "Fill 16:9 window (Cover)")}
                </option>
                <option value="containBlur">
                  {tr("Вписать целиком + размытый арт сзади (для CG)", "Fit full art + blurred backdrop (CG)")}
                </option>
                <option value="contain">
                  {tr("Вписать целиком на чёрном фоне", "Letterbox on black")}
                </option>
              </select>
            </div>

            <div className="border-t border-[var(--koma-border)]/70 pt-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">
                  {tr("Катсцена (автопереход без клика игрока)", "Cutscene auto-advance")}
                </span>
                <span className="font-mono-tech text-[10px] text-[var(--koma-accent)]">
                  {node.autoAdvanceMs
                    ? `${(node.autoAdvanceMs / 1000).toFixed(1)} ${tr("сек", "s")}`
                    : tr("Выкл", "Off")}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {[
                  [0, tr("По клику", "On click")],
                  [1500, "1.5 с"],
                  [2000, "2.0 с"],
                  [3000, "3.0 с"],
                  [5000, "5.0 с"],
                ].map(([ms, lbl]) => {
                  const active = (node.autoAdvanceMs ?? 0) === ms;
                  return (
                    <button
                      key={String(ms)}
                      type="button"
                      onClick={() =>
                        onChange({
                          ...node,
                          autoAdvanceMs: Number(ms) > 0 ? Number(ms) : undefined,
                        })
                      }
                      className={`rounded border px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                        active
                          ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/20 text-[var(--koma-accent)]"
                          : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>

              {(node.autoAdvanceMs ?? 0) > 0 && (
                <div className="flex items-center gap-2 pt-0.5 text-[10px]">
                  <input
                    type="range"
                    min={500}
                    max={12000}
                    step={250}
                    value={node.autoAdvanceMs ?? 2000}
                    onChange={(e) =>
                      onChange({
                        ...node,
                        autoAdvanceMs: Number(e.target.value),
                      })
                    }
                    className="flex-1 accent-[var(--koma-accent)]"
                  />
                  <span className="font-mono-tech text-[var(--koma-text-muted)]">
                    {((node.autoAdvanceMs ?? 2000) / 1000).toFixed(2)}s
                  </span>
                </div>
              )}
            </div>
          </div>

          {renderGuidedViewAndTeaserSection()}
        </div>
      )}

      {/* ====================================================================
          TAB 2: СПРАЙТЫ ПЕРСОНАЖЕЙ (ДО 20 ШТУК НА СЦЕНЕ + УМНАЯ ОБРЕЗКА)
          ==================================================================== */}
      {inspectorTab === "sprites" && (
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
              <Users className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
              {tr("Персонажи на сцене", "Characters on stage")} (
              {currentSpriteCount}/{MAX_SPRITES_PER_SCENE})
            </span>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={isSpriteCapReached}
                onClick={spawnQuickPlaceholderSprite}
                title={tr(
                  "Поставить силуэт-заглушку до того, как художник нарисует спрайт",
                  "Place a character silhouette placeholder before final art is ready",
                )}
                className="inline-flex items-center gap-1 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-1 text-[10px] font-semibold text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)] disabled:opacity-40 cursor-pointer"
              >
                <UserPlus className="h-3 w-3 text-[var(--koma-accent)]" />
                <span>{tr("Заглушка", "Placeholder")}</span>
              </button>

            {onUploadSpriteImage && (
              <label
                className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[10px] font-semibold ${
                  isSpriteCapReached
                    ? "cursor-not-allowed border-[var(--koma-border)] opacity-45"
                    : "cursor-pointer border-[var(--koma-border-strong)] bg-[var(--koma-bg)] text-[var(--koma-accent)] hover:border-[var(--koma-accent)]"
                }`}
              >
                <Plus className="h-3 w-3" />
                <span>
                  {uploadingSprite
                    ? tr("Загрузка...", "Uploading...")
                    : isSpriteCapReached
                      ? tr("Лимит 20/20", "Limit 20/20")
                      : tr("PNG-спрайт", "PNG sprite")}
                </span>
                <input
                  type="file"
                  disabled={isSpriteCapReached}
                  accept="image/png,image/webp,image/jpeg"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (!f || isSpriteCapReached) return;
                    setUploadingSprite(true);
                    try {
                      const url = await onUploadSpriteImage(f);
                      if (url) {
                        const existing = node.sprites ?? [];
                        if (existing.length >= MAX_SPRITES_PER_SCENE) return;
                        const nextSlot: SpriteSlot =
                          existing.length === 0
                            ? "center"
                            : existing.length === 1
                              ? "left"
                              : "right";
                        const defaultX =
                          nextSlot === "left"
                            ? 0.24
                            : nextSlot === "right"
                              ? 0.76
                              : 0.5;
                        const newSp: SceneSprite = {
                          id: `sp-${Math.random().toString(36).slice(2, 6)}`,
                          characterName:
                            allSpeakerNames[existing.length] ||
                            tr("Герой", "Hero"),
                          imageUrl: url,
                          slot: nextSlot,
                          x: defaultX,
                          y: 1.0,
                          scale: 1.0,
                          rotation: 0,
                          opacity: 1.0,
                          zOrder: existing.length,
                          motion: "idleBreathing",
                        };
                        onChange({
                          ...node,
                          sprites: [...existing, newSp],
                        });
                      }
                    } finally {
                      setUploadingSprite(false);
                    }
                  }}
                  className="hidden"
                />
              </label>
            )}
            </div>
          </div>

          {characters.length > 0 && (
            <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2 space-y-1.5">
              <div className="text-[10px] font-semibold text-[var(--koma-text-muted)]">
                {tr(
                  "Добавить из картотеки персонажей (включая заглушки):",
                  "Add from character roster (including placeholders):",
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {characters.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={isSpriteCapReached}
                      onClick={() => spawnCharacterFromRoster(c)}
                      className="inline-flex items-center gap-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-0.5 text-[10px] font-semibold hover:border-[var(--koma-accent)] disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="h-2.5 w-2.5 text-[var(--koma-accent)]" />
                      {c.name}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {currentSpriteCount === 0 ? (
            <p className="rounded-lg border border-dashed border-[var(--koma-border)] bg-[var(--koma-bg)]/60 p-3 text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
              {tr(
                "На сцене пока нет спрайтов. Загрузите PNG персонажа или добавьте героя из картотеки слева — на большом холсте его можно свободно двигать мышью и выводить за край кадра с умной обрезкой.",
                "No sprites on stage yet. Upload a PNG or pick from the roster — drag freely on the Stage Canvas with smart frame clipping.",
              )}
            </p>
          ) : (
            <div className="space-y-2.5">
              {(node.sprites ?? []).map((sp, spIdx) => {
                const matchedChar = findCharacterDef(
                  characters,
                  sp.characterId,
                  sp.characterName,
                );
                const charEmotions = matchedChar
                  ? Object.keys(matchedChar.emotions)
                  : [];
                const previewSrc = resolveSpriteVisualUrl(sp, characters);

                const patchSp = (p: Partial<SceneSprite>) => {
                  const copy = [...(node.sprites ?? [])];
                  copy[spIdx] = { ...sp, ...p };
                  onChange({ ...node, sprites: copy });
                };

                return (
                  <div
                    key={sp.id}
                    className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 space-y-2 text-[11px]"
                  >
                    <div className="flex items-center gap-1.5">
                      <img
                        src={previewSrc}
                        alt={sp.characterName}
                        className="h-9 w-9 rounded object-contain bg-black/40 shrink-0"
                      />
                      <input
                        type="text"
                        value={sp.characterName}
                        onChange={(e) =>
                          patchSp({ characterName: e.target.value })
                        }
                        placeholder={tr("Имя персонажа", "Character name")}
                        className="min-w-0 flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-xs font-semibold"
                      />
                      <button
                        type="button"
                        onClick={() => patchSp({ flipX: !sp.flipX })}
                        title={tr(
                          "Отзеркалить по горизонтали",
                          "Flip horizontally",
                        )}
                        className={`rounded border p-1 cursor-pointer ${
                          sp.flipX
                            ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/15 text-[var(--koma-accent)]"
                            : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)]"
                        }`}
                      >
                        <FlipHorizontal2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...node,
                            sprites: (node.sprites ?? []).filter(
                              (x) => x.id !== sp.id,
                            ),
                          })
                        }
                        className="p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {charEmotions.length > 0 && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-[var(--koma-text-muted)]">
                          {tr("Эмоция:", "Emotion:")}
                        </span>
                        <select
                          value={sp.emotion ?? ""}
                          onChange={(e) => {
                            const emo = e.target.value || undefined;
                            const nextUrl =
                              emo && matchedChar?.emotions[emo]
                                ? matchedChar.emotions[emo]
                                : sp.imageUrl;
                            patchSp({ emotion: emo, imageUrl: nextUrl });
                          }}
                          className="flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-0.5 text-[11px] font-semibold text-[var(--koma-accent)]"
                        >
                          <option value="">
                            {tr("По умолчанию", "Default")}
                          </option>
                          {charEmotions.map((emo) => (
                            <option key={emo} value={emo}>
                              {formatEmotionLabel(emo, locale)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={sp.slot || "center"}
                        onChange={(e) => {
                          const sl = e.target.value as SpriteSlot;
                          const nx =
                            sl === "left" ? 0.24 : sl === "right" ? 0.76 : 0.5;
                          patchSp({ slot: sl, x: nx });
                        }}
                        className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-1 text-[10px]"
                      >
                        <option value="left">
                          {tr("Быстро: Слева", "Quick: Left")}
                        </option>
                        <option value="center">
                          {tr("Быстро: По центру", "Quick: Center")}
                        </option>
                        <option value="right">
                          {tr("Быстро: Справа", "Quick: Right")}
                        </option>
                      </select>

                      <select
                        value={sp.motion || "idleBreathing"}
                        onChange={(e) =>
                          patchSp({ motion: e.target.value as SpriteMotion })
                        }
                        className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-1 text-[10px]"
                      >
                        <option value="idleBreathing">
                          {tr("Дыхание (живой)", "Idle breathing")}
                        </option>
                        <option value="fadeIn">
                          {tr("Плавное появление", "Smooth fade in")}
                        </option>
                        <option value="fadeOut">
                          {tr("Плавное исчезновение", "Smooth fade out")}
                        </option>
                        <option value="enterLeft">
                          {tr("Выезд слева", "Enter from left")}
                        </option>
                        <option value="enterRight">
                          {tr("Выезд справа", "Enter from right")}
                        </option>
                        <option value="slideUp">
                          {tr("Выезд снизу", "Slide up")}
                        </option>
                        <option value="hop">
                          {tr("Подпрыгивание (испуг)", "Startled hop")}
                        </option>
                        <option value="doubleJump">
                          {tr("Двойной прыжок (радость)", "Excited double jump")}
                        </option>
                        <option value="tremble">
                          {tr("Дрожь (шок / гнев)", "Tremble")}
                        </option>
                        <option value="nod">
                          {tr("Кивок согласия", "Nod")}
                        </option>
                        <option value="leanIn">
                          {tr("Шаг ближе (крупный план)", "Step closer")}
                        </option>
                        <option value="none">
                          {tr("Статично", "Static")}
                        </option>
                      </select>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--koma-text-muted)]">
                      <label className="flex-1">
                        {tr("Масштаб", "Scale")}:{" "}
                        {Math.round((sp.scale ?? 1) * 100)}%
                        <input
                          type="range"
                          min={30}
                          max={240}
                          step={5}
                          value={Math.round((sp.scale ?? 1) * 100)}
                          onChange={(e) =>
                            patchSp({ scale: Number(e.target.value) / 100 })
                          }
                          className="w-full accent-[var(--koma-accent)]"
                        />
                      </label>

                      <div className="inline-flex items-center rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            patchSp({ zOrder: (sp.zOrder ?? spIdx) - 1 })
                          }
                          className="px-1.5 py-0.5 hover:bg-[var(--koma-bg)] cursor-pointer"
                        >
                          <Layers className="inline h-2.5 w-2.5 mr-0.5" />−
                        </button>
                        <span className="border-x border-[var(--koma-border)] px-1.5 font-mono-tech">
                          z:{sp.zOrder ?? spIdx}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            patchSp({ zOrder: (sp.zOrder ?? spIdx) + 1 })
                          }
                          className="px-1.5 py-0.5 hover:bg-[var(--koma-bg)] cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          TAB 3: ДИАЛОГИ И ОБЛАЧКА
          ==================================================================== */}
      {inspectorTab === "dialogues" && (
        <div className="p-4">{renderDialogueCards()}</div>
      )}

      {/* ====================================================================
          TAB 4: ЛОГИКА В СТИЛЕ SCRATCH, ЗАГАДКИ И МНОГОКАНАЛЬНЫЙ ЗВУК
          ==================================================================== */}
      {inspectorTab === "logic" && (
        <div className="divide-y divide-[var(--koma-border)]">
          {/* Scratch Visual Logic & Story Memory Block */}
          <div className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-bold text-xs text-amber-300">
                <Blocks className="h-3.5 w-3.5" />
                {tr("Блоки логики (как в Scratch)", "Visual logic blocks")}
              </span>
            </div>

            {varEntries.length === 0 ? (
              <div className="rounded-lg border border-dashed border-amber-500/40 bg-amber-500/5 p-2.5 space-y-2 text-[11px]">
                <p className="text-[var(--koma-text-muted)] leading-relaxed">
                  {tr(
                    "Создайте счётчик или флажок Да/Нет, чтобы запоминать поступки читателя, открывать секретные ветки и менять реплики без программирования:",
                    "Create a counter or Yes/No flag to remember reader choices and unlock secret branches without coding:",
                  )}
                </p>
                {onQuickCreateVariable && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onQuickCreateVariable(
                          tr("Доверие", "Trust"),
                          0,
                          tr("Отношения с героем", "Character relationship"),
                        )
                      }
                      className="rounded border border-amber-400/45 bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                    >
                      {tr("+ ❤️ Счётчик «Доверие»", "+ ❤️ Counter 'Trust'")}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onQuickCreateVariable(
                          tr("Ключ_найден", "Has_Key"),
                          false,
                          tr("Найден ли предмет", "Secret item flag"),
                        )
                      }
                      className="rounded border border-emerald-400/45 bg-emerald-500/15 px-2 py-1 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/25 cursor-pointer"
                    >
                      {tr("+ 🗝 Флажок «Ключ найден»", "+ 🗝 Flag 'Has_Key'")}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <ScratchActionBlockList
                tone="amber"
                title={tr(
                  "КОГДА ОТКРЫВАЕТСЯ ЭТА СЦЕНА:",
                  "WHEN THIS SCENE OPENS:",
                )}
                addLabel={tr("+ Действие при входе", "+ On-enter action")}
                actions={node.onEnterActions ?? []}
                variables={variables}
                onChange={(nextActions) =>
                  onChange({
                    ...node,
                    onEnterActions: nextActions,
                  })
                }
              />
            )}
          </div>

          {node.kind === "puzzle" && (
            <div className="p-4">
              <PuzzleEditorPanel
                node={node}
                variables={variables}
                onChange={onChange}
              />
            </div>
          )}

          {/* Outgoing Transitions & Branching */}
          {node.kind !== "ending" && (
            <div className="p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-xs text-[var(--koma-text)]">
                  {tr("Переходы и выборы", "Transitions & choices")} (
                  {outgoingEdges.length})
                </span>
                <div className="flex items-center gap-1">
                  {onContinueScene && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-[10px]"
                      onClick={onContinueScene}
                    >
                      {tr("+ Продолжить", "+ Continue")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="plate"
                    className="h-7 px-2.5 text-[10px]"
                    onClick={() => onAddConnectedScene("scene")}
                  >
                    {tr("+ Новая сцена", "+ New scene")}
                  </Button>
                </div>
              </div>

              {outgoingEdges.map((edge) => (
                <EdgeEditorCard
                  key={edge.id}
                  edge={edge}
                  renderMode={renderMode}
                  otherNodes={otherNodes}
                  variables={variables}
                  onChange={onUpdateEdge}
                  onDelete={() => onDeleteEdge(edge.id)}
                />
              ))}

              {otherNodes.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full text-[11px]"
                  onClick={() =>
                    onAddEdge(
                      otherNodes[0].id,
                      node.kind === "choiceHub" || outgoingEdges.length > 0,
                    )
                  }
                >
                  <Plus className="h-3 w-3" />
                  {tr(
                    "Связать с существующей сценой",
                    "Link to existing scene",
                  )}
                </Button>
              )}
            </div>
          )}

          {/* Multi-Channel Audio Mixer (BGM + Ambient + SFX + Trim / Stop) */}
          {allowAudio && (
            <div className="p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                  <Volume2 className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                  {tr("Многоканальный звук сцены", "Multi-channel scene audio")}
                </span>
                <span className="text-[10px] text-[var(--koma-text-muted)]">
                  BGM + {tr("Эмбиент", "Ambient")} + SFX
                </span>
              </div>

              {(
                [
                  {
                    ch: "bgm" as AudioChannel,
                    title: tr("Музыка (BGM)", "Music (BGM)"),
                    hint: tr(
                      "Продолжает играть трек с прошлой сцены",
                      "Continues playing track from previous scene",
                    ),
                    canStopPrev: true,
                  },
                  {
                    ch: "ambient" as AudioChannel,
                    title: tr("Атмосфера / Эмбиент", "Atmosphere / Ambient"),
                    hint: tr(
                      "Дождь, ветер или город поверх музыки",
                      "Rain, wind, or city loop over music",
                    ),
                    canStopPrev: true,
                  },
                  {
                    ch: "sfx" as AudioChannel,
                    title: tr("Разовый эффект (SFX)", "Sound effect (SFX)"),
                    hint: tr(
                      "Удар, скрип двери или шаги по таймлайну",
                      "Impact, door creak, or footsteps",
                    ),
                    canStopPrev: false,
                  },
                ] as const
              ).map((slotMeta) => {
                const slotLayer = audioLayers.find(
                  (l) => l.content.channel === slotMeta.ch,
                );
                const isStopOrFade =
                  slotLayer?.content.action === "fadeOut" ||
                  slotLayer?.content.action === "stop";
                const isPlayingHere =
                  Boolean(slotLayer?.content.url) &&
                  previewPlayingUrl === slotLayer?.content.url;

                const patchAudioLayer = (
                  patch: Partial<Extract<Layer["content"], { type: "audio" }>>,
                ) => {
                  if (!slotLayer) return;
                  onChange({
                    ...node,
                    layers: node.layers.map((l) =>
                      l.id === slotLayer.id && l.content.type === "audio"
                        ? { ...l, content: { ...l.content, ...patch } }
                        : l,
                    ),
                  });
                };

                return (
                  <div
                    key={slotMeta.ch}
                    className="rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2 space-y-1.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1 font-semibold truncate">
                        <Music className="h-3 w-3 text-[var(--koma-accent)] shrink-0" />
                        {slotMeta.title}
                      </span>

                      <div className="flex items-center gap-1 shrink-0">
                        {slotLayer && !isStopOrFade && slotLayer.content.url && (
                          <button
                            type="button"
                            onClick={() =>
                              readerAudio.toggleStudioPreview(
                                slotLayer.content.url,
                                slotLayer.content.volume,
                                slotMeta.ch !== "sfx",
                              )
                            }
                            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                              isPlayingHere
                                ? "bg-[var(--koma-accent)] text-white"
                                : "border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] text-[var(--koma-text)] hover:border-[var(--koma-accent)]"
                            }`}
                          >
                            {isPlayingHere ? (
                              <>
                                <Square className="h-2.5 w-2.5 fill-current" />
                                {tr("Стоп", "Stop")}
                              </>
                            ) : (
                              <>
                                <Play className="h-2.5 w-2.5 fill-current" />
                                {tr("Слушать", "Listen")}
                              </>
                            )}
                          </button>
                        )}

                        {slotLayer ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (isPlayingHere)
                                readerAudio.stopStudioPreview();
                              onChange({
                                ...node,
                                layers: node.layers.filter(
                                  (l) => l.id !== slotLayer.id,
                                ),
                              });
                            }}
                            className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                          >
                            {tr("Сброс", "Reset")}
                          </button>
                        ) : (
                          <>
                            {slotMeta.canStopPrev && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const stopLayer: Layer = {
                                      id: `aud-stop-${slotMeta.ch}-${Math.random().toString(36).slice(2, 5)}`,
                                      zIndex: 1,
                                      content: {
                                        type: "audio",
                                        url: "",
                                        channel: slotMeta.ch,
                                        volume: 0,
                                        crossfadeMs: 0,
                                        loopTrack: false,
                                        action: "stop",
                                        startSec: 0,
                                      },
                                    };
                                    onChange({
                                      ...node,
                                      layers: [...node.layers, stopLayer],
                                    });
                                  }}
                                  title={tr(
                                    "Мгновенно оборвать музыку с прошлой сцены",
                                    "Abruptly cut audio from previous scene",
                                  )}
                                  className="inline-flex items-center gap-0.5 rounded border border-rose-500/35 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                                >
                                  <Scissors className="h-2.5 w-2.5" />
                                  {tr("Оборвать", "Cut")}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const fadeLayer: Layer = {
                                      id: `aud-fade-${slotMeta.ch}-${Math.random().toString(36).slice(2, 5)}`,
                                      zIndex: 1,
                                      content: {
                                        type: "audio",
                                        url: "",
                                        channel: slotMeta.ch,
                                        volume: 0,
                                        crossfadeMs: 900,
                                        loopTrack: false,
                                        action: "fadeOut",
                                        startSec: 0,
                                      },
                                    };
                                    onChange({
                                      ...node,
                                      layers: [...node.layers, fadeLayer],
                                    });
                                  }}
                                  className="inline-flex items-center gap-0.5 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-0.5 text-[10px] text-[var(--koma-text-muted)] hover:text-amber-300 cursor-pointer"
                                >
                                  <VolumeX className="h-2.5 w-2.5" />
                                  {tr("Затушить", "Fade")}
                                </button>
                              </>
                            )}
                            {onUploadAudioDirect && (
                              <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2 py-0.5 text-[10px] font-semibold text-[var(--koma-accent)] hover:border-[var(--koma-accent)]">
                                <Plus className="h-2.5 w-2.5" />
                                <span>{tr("Файл", "File")}</span>
                                <input
                                  type="file"
                                  accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) onUploadAudioDirect(f, slotMeta.ch);
                                    e.target.value = "";
                                  }}
                                  className="hidden"
                                />
                              </label>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {!slotLayer ? (
                      <div className="text-[10px] text-[var(--koma-text-muted)]">
                        {slotMeta.hint}
                      </div>
                    ) : isStopOrFade ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-amber-300">
                        <span>
                          {slotLayer.content.action === "stop"
                            ? tr("✂ Резкий обрыв трека", "✂ Abrupt audio cut")
                            : tr("Плавное затухание", "Smooth fade-out")}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <label className="inline-flex items-center gap-1 text-[var(--koma-text-muted)]">
                            <span>{tr("В (с):", "At (s):")}</span>
                            <input
                              type="number"
                              min={0}
                              max={60}
                              step={0.5}
                              value={slotLayer.content.startSec ?? 0}
                              onChange={(e) =>
                                patchAudioLayer({
                                  startSec: Math.max(
                                    0,
                                    Number(e.target.value) || 0,
                                  ),
                                })
                              }
                              className="w-12 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1 py-0.5 text-[10px] text-[var(--koma-text)]"
                            />
                          </label>
                          <select
                            value={
                              slotLayer.content.action === "stop"
                                ? 0
                                : slotLayer.content.crossfadeMs || 900
                            }
                            onChange={(e) => {
                              const ms = Number(e.target.value);
                              patchAudioLayer({
                                action: ms === 0 ? "stop" : "fadeOut",
                                crossfadeMs: ms,
                              });
                            }}
                            className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-0.5 text-[10px] text-[var(--koma-text)]"
                          >
                            <option value={0}>
                              {tr("Резко (Стоп)", "Abrupt cut")}
                            </option>
                            <option value={900}>
                              {tr("За 0.9 сек", "0.9s fade")}
                            </option>
                            <option value={2000}>
                              {tr("За 2.0 сек", "2.0s fade")}
                            </option>
                          </select>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5 pt-0.5">
                        <div className="grid grid-cols-2 gap-2 items-center">
                          <label className="flex items-center gap-1.5 text-[10px] text-[var(--koma-text-muted)]">
                            <span>
                              {Math.round(slotLayer.content.volume * 100)}%
                            </span>
                            <input
                              type="range"
                              min={10}
                              max={100}
                              step={5}
                              value={Math.round(slotLayer.content.volume * 100)}
                              onChange={(e) =>
                                patchAudioLayer({
                                  volume: Number(e.target.value) / 100,
                                })
                              }
                              className="w-full accent-[var(--koma-accent)]"
                            />
                          </label>

                          {slotMeta.ch !== "sfx" ? (
                            <select
                              value={slotLayer.content.crossfadeMs ?? 800}
                              onChange={(e) =>
                                patchAudioLayer({
                                  crossfadeMs: Number(e.target.value),
                                })
                              }
                              className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-0.5 text-[10px]"
                            >
                              <option value={0}>
                                {tr("Резкий вход", "Instant in")}
                              </option>
                              <option value={800}>
                                {tr("Кроссфейд 0.8с", "Crossfade 0.8s")}
                              </option>
                              <option value={1800}>
                                {tr("Плавный 1.8с", "Smooth 1.8s")}
                              </option>
                            </select>
                          ) : (
                            <span className="text-right text-[10px] text-[var(--koma-text-muted)]">
                              {tr("Разовый эффект", "One-shot SFX")}
                            </span>
                          )}
                        </div>

                        {/* Start / Stop trim controls matching Adobe timeline */}
                        <div className="grid grid-cols-2 gap-1.5 text-[10px] text-[var(--koma-text-muted)]">
                          <label className="flex items-center justify-between gap-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-0.5">
                            <span>{tr("Старт (с):", "Start (s):")}</span>
                            <input
                              type="number"
                              min={0}
                              max={60}
                              step={0.5}
                              value={slotLayer.content.startSec ?? 0}
                              onChange={(e) =>
                                patchAudioLayer({
                                  startSec: Math.max(
                                    0,
                                    Number(e.target.value) || 0,
                                  ),
                                })
                              }
                              className="w-12 bg-transparent text-right font-mono-tech text-[var(--koma-text)] focus:outline-none"
                            />
                          </label>
                          <label className="flex items-center justify-between gap-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-0.5">
                            <span>{tr("Обрыв (с):", "Cut at (s):")}</span>
                            <input
                              type="number"
                              min={0}
                              max={600}
                              step={0.5}
                              placeholder="∞"
                              value={slotLayer.content.endSec ?? ""}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                patchAudioLayer({
                                  endSec:
                                    raw === ""
                                      ? undefined
                                      : Math.max(0.2, Number(raw) || 0),
                                });
                              }}
                              className="w-12 bg-transparent text-right font-mono-tech text-[var(--koma-text)] focus:outline-none"
                            />
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="p-4">{renderAchievementSection()}</div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// SCRATCH-INSPIRED VISUAL LOGIC BLOCKS (HUMAN-READABLE, ZERO CODE JARGON)
// ============================================================================

function ScratchConditionBlock({
  condition,
  variables,
  label,
  onChange,
}: {
  condition: Condition;
  variables: Record<string, VariableDef>;
  label: string;
  onChange: (next: Condition | undefined) => void;
}) {
  const { tr } = useStudioLocale();
  const varEntries = Object.entries(variables);
  if (condition.type !== "compare" || varEntries.length === 0) {
    return (
      <div className="flex items-center justify-between rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1.5 text-[10px]">
        <span className="font-bold text-emerald-200">{label}</span>
        <button
          type="button"
          onClick={() => onChange(undefined)}
          className="text-rose-300 hover:underline cursor-pointer"
        >
          ×
        </button>
      </div>
    );
  }

  const def = variables[condition.var];
  const isBool = typeof def?.initial === "boolean";
  const isNum = typeof def?.initial === "number";

  return (
    <div className="rounded-lg border-l-4 border border-emerald-500/45 border-l-emerald-400 bg-emerald-500/10 p-2 space-y-1.5 text-[10px]">
      <div className="flex items-center justify-between gap-1">
        <span className="font-bold uppercase tracking-wide text-emerald-300">
          🟩 {label}
        </span>
        <button
          type="button"
          onClick={() => onChange(undefined)}
          title={tr("Убрать условие", "Remove condition")}
          className="text-rose-300 hover:text-rose-200 px-1 font-bold cursor-pointer"
        >
          ×
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <select
          value={condition.var}
          onChange={(e) => {
            const v = e.target.value;
            const nextDef = variables[v];
            onChange({
              type: "compare",
              var: v,
              op: typeof nextDef?.initial === "number" ? "gte" : "eq",
              value:
                typeof nextDef?.initial === "boolean"
                  ? true
                  : (nextDef?.initial ?? 0),
            });
          }}
          className="min-w-[90px] flex-1 rounded border border-emerald-400/35 bg-[var(--koma-bg)] px-1.5 py-1 text-[11px] font-bold text-emerald-100"
        >
          {varEntries.map(([k]) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>

        {isBool ? (
          <select
            value={
              (condition.op === "eq" && condition.value === true) ||
              (condition.op === "neq" && condition.value === false)
                ? "yes"
                : "no"
            }
            onChange={(e) =>
              onChange({
                type: "compare",
                var: condition.var,
                op: "eq",
                value: e.target.value === "yes",
              })
            }
            className="rounded border border-emerald-400/35 bg-[var(--koma-bg)] px-2 py-1 text-[11px] font-semibold text-[var(--koma-text)]"
          >
            <option value="yes">{tr("= Да (включено)", "= Yes (true)")}</option>
            <option value="no">{tr("= Нет (выключено)", "= No (false)")}</option>
          </select>
        ) : (
          <>
            <select
              value={condition.op}
              onChange={(e) =>
                onChange({
                  ...condition,
                  op: e.target.value as CompareOp,
                })
              }
              className="rounded border border-emerald-400/35 bg-[var(--koma-bg)] px-1.5 py-1 text-[11px]"
            >
              <option value="gte">{tr("не меньше (≥)", "at least (≥)")}</option>
              <option value="gt">{tr("больше (>)", "greater (>)")}</option>
              <option value="eq">{tr("равно (=)", "equals (=)")}</option>
              <option value="lt">{tr("меньше (<)", "less (<)")}</option>
              <option value="lte">{tr("не больше (≤)", "at most (≤)")}</option>
              <option value="neq">{tr("не равно (≠)", "not (≠)")}</option>
            </select>

            <input
              type={isNum ? "number" : "text"}
              value={String(condition.value)}
              onChange={(e) => {
                const parsed: StateValue = isNum
                  ? Number.parseInt(e.target.value, 10) || 0
                  : e.target.value;
                onChange({ ...condition, value: parsed });
              }}
              className="w-14 rounded border border-emerald-400/35 bg-[var(--koma-bg)] px-1.5 py-1 text-[11px] font-mono-tech font-bold text-center"
            />
          </>
        )}
      </div>
    </div>
  );
}

function ScratchActionBlockList({
  tone,
  title,
  addLabel,
  actions,
  variables,
  onChange,
}: {
  tone: "amber" | "sky";
  title: string;
  addLabel: string;
  actions: StateAction[];
  variables: Record<string, VariableDef>;
  onChange: (next: StateAction[]) => void;
}) {
  const { tr } = useStudioLocale();
  const varEntries = Object.entries(variables);
  if (varEntries.length === 0) return null;

  const isAmber = tone === "amber";
  const boxCls = isAmber
    ? "border-amber-500/40 border-l-amber-400 bg-amber-500/10"
    : "border-sky-500/40 border-l-sky-400 bg-sky-500/10";
  const headCls = isAmber ? "text-amber-300" : "text-sky-300";

  const addDefaultAction = () => {
    const [firstKey, def] = varEntries[0];
    const act: StateAction =
      typeof def.initial === "number"
        ? { type: "add", var: firstKey, delta: 1 }
        : { type: "set", var: firstKey, value: true };
    onChange([...actions, act]);
  };

  return (
    <div
      className={`rounded-lg border border-l-4 p-2 space-y-1.5 text-[10px] ${boxCls}`}
    >
      <div className="flex items-center justify-between gap-1.5">
        <span className={`font-bold uppercase tracking-wide ${headCls}`}>
          {isAmber ? "🟨 " : "🟦 "}
          {title}
        </span>
        <button
          type="button"
          onClick={addDefaultAction}
          className={`rounded border border-current/30 bg-black/25 px-1.5 py-0.5 font-bold hover:bg-black/40 cursor-pointer ${headCls}`}
        >
          {addLabel}
        </button>
      </div>

      {actions.length === 0 ? (
        <p className="text-[10px] text-[var(--koma-text-muted)]">
          {tr(
            "Нет действий — нажмите кнопку справа, чтобы изменить счётчик или флажок.",
            "No actions yet — click the button to update a counter or flag.",
          )}
        </p>
      ) : (
        <div className="space-y-1">
          {actions.map((act, idx) => {
            const def = variables[act.var];
            const isBool = typeof def?.initial === "boolean";
            const isNum = typeof def?.initial === "number";

            const patchAt = (nextAct: StateAction) => {
              const copy = [...actions];
              copy[idx] = nextAct;
              onChange(copy);
            };

            return (
              <div
                key={idx}
                className="flex flex-wrap items-center gap-1 rounded border border-white/10 bg-[var(--koma-bg)] p-1.5"
              >
                <select
                  value={act.var}
                  onChange={(e) => {
                    const nextVar = e.target.value;
                    const nextDef = variables[nextVar];
                    if (typeof nextDef?.initial === "number") {
                      patchAt({ type: "add", var: nextVar, delta: 1 });
                    } else {
                      patchAt({ type: "set", var: nextVar, value: true });
                    }
                  }}
                  className="min-w-[85px] flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-0.5 text-[11px] font-bold"
                >
                  {varEntries.map(([k]) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>

                {isBool ? (
                  <select
                    value={
                      act.type === "toggle"
                        ? "toggle"
                        : act.type === "set" && act.value === false
                          ? "false"
                          : "true"
                    }
                    onChange={(e) => {
                      const mode = e.target.value;
                      if (mode === "toggle") {
                        patchAt({ type: "toggle", var: act.var });
                      } else {
                        patchAt({
                          type: "set",
                          var: act.var,
                          value: mode === "true",
                        });
                      }
                    }}
                    className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-0.5 text-[11px]"
                  >
                    <option value="true">
                      {tr("Сделать «Да»", "Set Yes")}
                    </option>
                    <option value="false">
                      {tr("Сделать «Нет»", "Set No")}
                    </option>
                    <option value="toggle">
                      {tr("Переключить", "Toggle")}
                    </option>
                  </select>
                ) : (
                  <>
                    <select
                      value={act.type}
                      onChange={(e) => {
                        const mode = e.target.value;
                        if (mode === "add") {
                          patchAt({ type: "add", var: act.var, delta: 1 });
                        } else if (mode === "sub") {
                          patchAt({ type: "sub", var: act.var, delta: 1 });
                        } else {
                          patchAt({
                            type: "set",
                            var: act.var,
                            value: isNum ? 0 : "",
                          });
                        }
                      }}
                      className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-0.5 text-[11px]"
                    >
                      <option value="add">
                        {tr("Прибавить (+)", "Add (+)")}
                      </option>
                      <option value="sub">
                        {tr("Убавить (−)", "Subtract (−)")}
                      </option>
                      <option value="set">
                        {tr("Задать (=)", "Set (=)")}
                      </option>
                    </select>

                    <input
                      type={isNum ? "number" : "text"}
                      value={
                        act.type === "add" || act.type === "sub"
                          ? act.delta
                          : act.type === "set"
                            ? String(act.value)
                            : "1"
                      }
                      onChange={(e) => {
                        if (act.type === "add" || act.type === "sub") {
                          patchAt({
                            ...act,
                            delta: Math.max(
                              0,
                              Number.parseInt(e.target.value, 10) || 0,
                            ),
                          });
                        } else {
                          patchAt({
                            type: "set",
                            var: act.var,
                            value: isNum
                              ? Number.parseInt(e.target.value, 10) || 0
                              : e.target.value,
                          });
                        }
                      }}
                      className="w-12 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1 py-0.5 text-[11px] font-mono-tech font-bold text-center"
                    />
                  </>
                )}

                <button
                  type="button"
                  onClick={() =>
                    onChange(actions.filter((_, i) => i !== idx))
                  }
                  className="px-1 text-rose-400 hover:text-rose-300 font-bold cursor-pointer"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ============================================================================
// PUZZLE EDITOR PANEL (DEFAULT UNLIMITED ATTEMPTS, OPTIONAL LIMIT TOGGLE)
// ============================================================================

function PuzzleEditorPanel({
  node,
  variables,
  onChange,
}: {
  node: SceneNode;
  variables: Record<string, VariableDef>;
  onChange: (next: SceneNode) => void;
}) {
  const { tr } = useStudioLocale();
  const puzzle: ScenePuzzle = node.puzzle ?? {
    kind: "keypad",
    prompt: tr("Введите секретный код от двери", "Enter the secret door code"),
    solution: "2049",
    hint: "",
    options: [],
    clues: [],
    maxAttempts: 0,
  };

  const boolVarKeys = Object.entries(variables)
    .filter(([, def]) => typeof def.initial === "boolean")
    .map(([k]) => k);

  const patchPuzzle = (patch: Partial<ScenePuzzle>) => {
    onChange({
      ...node,
      puzzle: { ...puzzle, ...patch },
    });
  };

  const switchPuzzleKind = (nextKind: PuzzleKind) => {
    if (nextKind === "keypad") {
      patchPuzzle({
        kind: "keypad",
        prompt:
          puzzle.prompt ||
          tr("Введите секретный код от двери", "Enter the secret door code"),
        solution: puzzle.solution || "2049",
      });
    } else if (nextKind === "sequence") {
      const opts =
        (puzzle.options ?? []).length >= 2
          ? puzzle.options!
          : [
              tr("Луна", "Moon"),
              tr("Солнце", "Sun"),
              tr("Звезда", "Star"),
              tr("Тень", "Shadow"),
            ];
      patchPuzzle({
        kind: "sequence",
        prompt:
          puzzle.prompt ||
          tr("Нажмите руны в верном порядке", "Tap runes in the right order"),
        options: opts,
        solution: opts.slice(0, 3).join(","),
      });
    } else {
      const clues: PuzzleClueRect[] =
        (puzzle.clues ?? []).length > 0
          ? puzzle.clues!
          : [
              {
                id: `cl-1`,
                label: tr("Спрятанный ключ", "Hidden key"),
                foundText: tr("Ключ найден за рамой!", "Key found behind frame!"),
                x: 0.32,
                y: 0.36,
                w: 0.28,
                h: 0.24,
              },
            ];
      patchPuzzle({
        kind: "spotClue",
        prompt:
          puzzle.prompt ||
          tr(
            "Найдите спрятанную улику на иллюстрации",
            "Find the hidden clue on the artwork",
          ),
        clues,
      });
    }
  };

  const hasAttemptLimit = puzzle.maxAttempts > 0;

  return (
    <div className="rounded-lg border border-fuchsia-500/45 bg-fuchsia-500/5 p-3 space-y-2.5 text-[11px]">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-bold text-fuchsia-300">
          <Puzzle className="h-3.5 w-3.5" />
          {tr("Конструктор загадки", "Puzzle builder")}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] p-0.5 text-[10px] font-semibold">
        {(
          [
            { id: "keypad", label: tr("🔢 Код / Слово", "🔢 Code / Word") },
            { id: "sequence", label: tr("🔮 Руны", "🔮 Sequence") },
            { id: "spotClue", label: tr("🔍 Улики", "🔍 Spot Clue") },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => switchPuzzleKind(tab.id)}
            className={`rounded py-1 px-1 cursor-pointer transition-colors ${
              puzzle.kind === tab.id
                ? "bg-fuchsia-500 text-white"
                : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div>
        <label className="block text-[10px] text-[var(--koma-text-muted)] mb-0.5">
          {tr("Вопрос / задание для читателя", "Prompt for reader")}
        </label>
        <input
          type="text"
          value={puzzle.prompt}
          onChange={(e) => patchPuzzle({ prompt: e.target.value })}
          placeholder={tr(
            "Какой код открывает архив?",
            "What code unlocks the archive?",
          )}
          className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1.5 text-xs font-medium"
        />
      </div>

      {puzzle.kind === "keypad" && (
        <div>
          <label className="block text-[10px] text-[var(--koma-text-muted)] mb-0.5">
            {tr("Верный ответ (код или слово)", "Correct code or answer")}
          </label>
          <input
            type="text"
            value={puzzle.solution}
            onChange={(e) => patchPuzzle({ solution: e.target.value })}
            placeholder="2049"
            className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-xs font-mono-tech font-bold"
          />
        </div>
      )}

      {puzzle.kind === "sequence" && (
        <div className="space-y-2">
          <div>
            <label className="block text-[10px] text-[var(--koma-text-muted)] mb-0.5">
              {tr(
                "Кнопки / символы через запятую (3–6 шт.)",
                "Buttons / symbols separated by comma (3–6)",
              )}
            </label>
            <input
              type="text"
              value={(puzzle.options ?? []).join(", ")}
              onChange={(e) =>
                patchPuzzle({
                  options: e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .slice(0, 6),
                })
              }
              className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] text-[var(--koma-text-muted)] mb-0.5">
              {tr("Верная комбинация", "Correct sequence")}
            </label>
            <input
              type="text"
              value={puzzle.solution}
              onChange={(e) => patchPuzzle({ solution: e.target.value })}
              className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-xs font-mono-tech"
            />
          </div>
        </div>
      )}

      {(puzzle.kind === "keypad" || puzzle.kind === "sequence") && (
        <div className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] p-2 space-y-1.5">
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span className="font-semibold text-[11px]">
              {tr(
                "Ограничить количество попыток",
                "Limit number of attempts",
              )}
            </span>
            <input
              type="checkbox"
              checked={hasAttemptLimit}
              onChange={(e) =>
                patchPuzzle({ maxAttempts: e.target.checked ? 3 : 0 })
              }
              className="h-3.5 w-3.5 accent-fuchsia-500"
            />
          </label>
          {hasAttemptLimit ? (
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[10px] text-[var(--koma-text-muted)]">
                {tr(
                  "Максимум попыток до блокировки / провала:",
                  "Max attempts before lock / failure branch:",
                )}
              </span>
              <input
                type="number"
                min={1}
                max={20}
                value={puzzle.maxAttempts}
                onChange={(e) =>
                  patchPuzzle({
                    maxAttempts: Math.max(
                      1,
                      Number.parseInt(e.target.value, 10) || 3,
                    ),
                  })
                }
                className="w-16 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-0.5 text-center font-mono-tech text-xs font-bold"
              />
            </div>
          ) : (
            <p className="text-[10px] text-[var(--koma-text-muted)]">
              {tr(
                "Без лимита (∞) — читатель может пробовать код сколько угодно раз.",
                "Unlimited (∞) — reader can retry freely.",
              )}
            </p>
          )}
        </div>
      )}

      {puzzle.kind === "spotClue" && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-[var(--koma-text-muted)]">
              {tr("Зоны улик на холсте", "Clue zones on stage")} (
              {(puzzle.clues ?? []).length}/4)
            </span>
            {(puzzle.clues ?? []).length < 4 && (
              <button
                type="button"
                onClick={() => {
                  const curr = puzzle.clues ?? [];
                  patchPuzzle({
                    clues: [
                      ...curr,
                      {
                        id: `cl-${curr.length + 1}-${Math.random().toString(36).slice(2, 4)}`,
                        label: `${tr("Улика", "Clue")} ${curr.length + 1}`,
                        foundText: tr("Найдено!", "Found!"),
                        x: 0.2 + ((curr.length * 0.14) % 0.5),
                        y: 0.25,
                        w: 0.24,
                        h: 0.22,
                      },
                    ],
                  });
                }}
                className="rounded border border-fuchsia-400/50 bg-[var(--koma-surface)] px-2 py-0.5 text-[10px] font-bold text-fuchsia-300 cursor-pointer"
              >
                {tr("+ Зона улики", "+ Clue zone")}
              </button>
            )}
          </div>

          {(puzzle.clues ?? []).map((cl, idx) => {
            const patchClue = (p: Partial<PuzzleClueRect>) => {
              const next = [...(puzzle.clues ?? [])];
              next[idx] = { ...cl, ...p };
              patchPuzzle({ clues: next });
            };
            return (
              <div
                key={cl.id}
                className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] p-2 space-y-1.5"
              >
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={cl.label}
                    onChange={(e) => patchClue({ label: e.target.value })}
                    placeholder={tr("Название улики", "Clue label")}
                    className="min-w-0 flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-0.5 text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      patchPuzzle({
                        clues: (puzzle.clues ?? []).filter(
                          (x) => x.id !== cl.id,
                        ),
                      })
                    }
                    className="text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[10px] text-[var(--koma-text-muted)]">
                  <label>
                    {tr("Шир", "W")}: {Math.round(cl.w * 100)}%
                    <input
                      type="range"
                      min={10}
                      max={70}
                      value={Math.round(cl.w * 100)}
                      onChange={(e) => {
                        const w = Number(e.target.value) / 100;
                        patchClue({ w, x: Math.min(cl.x, 1 - w) });
                      }}
                      className="w-full accent-fuchsia-400"
                    />
                  </label>
                  <label>
                    {tr("Выс", "H")}: {Math.round(cl.h * 100)}%
                    <input
                      type="range"
                      min={10}
                      max={70}
                      value={Math.round(cl.h * 100)}
                      onChange={(e) => {
                        const h = Number(e.target.value) / 100;
                        patchClue({ h, y: Math.min(cl.y, 1 - h) });
                      }}
                      className="w-full accent-fuchsia-400"
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label className="block text-[10px] text-[var(--koma-text-muted)] mb-0.5">
            {tr("Подсказка при ошибке (необяз.)", "Hint on wrong try")}
          </label>
          <input
            type="text"
            value={puzzle.hint ?? ""}
            onChange={(e) =>
              patchPuzzle({ hint: e.target.value || undefined })
            }
            placeholder={tr("Осмотрите календарь...", "Check the calendar...")}
            className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-[11px]"
          />
        </div>

        {boolVarKeys.length > 0 && (
          <div>
            <label className="block text-[10px] text-[var(--koma-text-muted)] mb-0.5">
              {tr("Включить флажок успеха", "Set success flag")}
            </label>
            <select
              value={puzzle.rewardVar ?? ""}
              onChange={(e) =>
                patchPuzzle({ rewardVar: e.target.value || undefined })
              }
              className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-[11px]"
            >
              <option value="">{tr("Без флажка", "None")}</option>
              {boolVarKeys.map((vk) => (
                <option key={vk} value={vk}>
                  {vk} → {tr("Да", "Yes")}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    </div>
  );
}

export function EdgeEditorCard({
  edge,
  renderMode,
  otherNodes,
  variables,
  onChange,
  onDelete,
}: {
  edge: StoryEdge;
  renderMode?: RenderMode;
  otherNodes: SceneNode[];
  variables: Record<string, VariableDef>;
  onChange: (updated: StoryEdge) => void;
  onDelete: () => void;
}) {
  const { tr } = useStudioLocale();
  const varEntries = Object.entries(variables);

  return (
    <div className="space-y-2 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 text-xs">
      <div className="flex items-center justify-between gap-1.5">
        <select
          value={edge.trigger.type}
          onChange={(e) => {
            const val = e.target.value;
            if (val === "choice") {
              onChange({
                ...edge,
                trigger: {
                  type: "choice",
                  label: tr("Вариант выбора", "Choice option"),
                },
              });
            } else if (val === "puzzleSuccess") {
              onChange({
                ...edge,
                trigger: { type: "puzzleSuccess" },
                hotspot: undefined,
              });
            } else if (val === "puzzleFailure") {
              onChange({
                ...edge,
                trigger: { type: "puzzleFailure" },
                hotspot: undefined,
              });
            } else {
              onChange({
                ...edge,
                trigger: { type: "next" },
                hotspot: undefined,
              });
            }
          }}
          className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-[11px] font-medium"
        >
          <option value="next">
            {tr("Линейный переход (Далее)", "Linear (Next)")}
          </option>
          <option value="choice">
            {tr("Кнопка / Зона выбора", "Choice button / hotspot")}
          </option>
          <option value="puzzleSuccess">
            {tr("🧩 При разгадке загадки", "🧩 On puzzle solved")}
          </option>
          <option value="puzzleFailure">
            {tr("✕ При провале загадки", "✕ On puzzle failed")}
          </option>
        </select>

        <button
          type="button"
          onClick={onDelete}
          className="p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {edge.trigger.type === "choice" && (
        <div className="space-y-2">
          <input
            type="text"
            placeholder={tr("Текст кнопки выбора...", "Choice button text...")}
            value={edge.trigger.label}
            onChange={(e) =>
              onChange({
                ...edge,
                trigger: {
                  type: "choice",
                  label: e.target.value,
                  hint:
                    edge.trigger.type === "choice"
                      ? edge.trigger.hint
                      : undefined,
                },
              })
            }
            className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-xs"
          />

          {renderMode === "hybridComic" && (
            <div className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] p-2 space-y-1.5 text-[10px]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 font-semibold text-[var(--koma-text)]">
                  <MousePointerClick className="h-3 w-3 text-[var(--koma-accent)]" />
                  {tr("Кликабельный хотспот на кадре", "Clickable hotspot")}
                </span>
                {edge.hotspot ? (
                  <button
                    type="button"
                    onClick={() => onChange({ ...edge, hotspot: undefined })}
                    className="text-rose-400 hover:underline cursor-pointer"
                  >
                    {tr("Сделать кнопкой", "Use button")}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...edge,
                        hotspot: { x: 0.25, y: 0.25, w: 0.4, h: 0.32 },
                      })
                    }
                    className="font-semibold text-[var(--koma-accent)] hover:underline cursor-pointer"
                  >
                    {tr("+ Выделить объект", "+ Add area")}
                  </button>
                )}
              </div>

              {edge.hotspot && (
                <div className="grid grid-cols-2 gap-1.5 text-[var(--koma-text-muted)]">
                  <label className="space-y-0.5">
                    <span>
                      {tr("Ширина", "Width")}: {Math.round(edge.hotspot.w * 100)}
                      %
                    </span>
                    <input
                      type="range"
                      min={12}
                      max={85}
                      value={Math.round(edge.hotspot.w * 100)}
                      onChange={(e) => {
                        const w = Number(e.target.value) / 100;
                        onChange({
                          ...edge,
                          hotspot: {
                            ...edge.hotspot!,
                            w,
                            x: Math.min(edge.hotspot!.x, 1 - w),
                          },
                        });
                      }}
                      className="w-full accent-[var(--koma-accent)]"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span>
                      {tr("Высота", "Height")}:{" "}
                      {Math.round(edge.hotspot.h * 100)}%
                    </span>
                    <input
                      type="range"
                      min={10}
                      max={85}
                      value={Math.round(edge.hotspot.h * 100)}
                      onChange={(e) => {
                        const h = Number(e.target.value) / 100;
                        onChange({
                          ...edge,
                          hotspot: {
                            ...edge.hotspot!,
                            h,
                            y: Math.min(edge.hotspot!.y, 1 - h),
                          },
                        });
                      }}
                      className="w-full accent-[var(--koma-accent)]"
                    />
                  </label>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex items-center gap-1.5 text-[11px]">
        <span className="text-[var(--koma-text-muted)] shrink-0">
          {tr("Ведёт в:", "Goes to:")}
        </span>
        <select
          value={edge.to}
          onChange={(e) => onChange({ ...edge, to: e.target.value })}
          className="min-w-0 flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-xs"
        >
          {otherNodes.map((n) => (
            <option key={n.id} value={n.id}>
              {n.title} · #{n.id.slice(-4)}
            </option>
          ))}
        </select>
      </div>

      {varEntries.length > 0 && (
        <div className="space-y-2 border-t border-[var(--koma-border)] pt-2">
          {edge.condition ? (
            <ScratchConditionBlock
              condition={edge.condition}
              variables={variables}
              label={tr("ПОКАЗЫВАТЬ ТОЛЬКО ЕСЛИ:", "SHOW ONLY IF:")}
              onChange={(nextCond) =>
                onChange({ ...edge, condition: nextCond })
              }
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                const [firstKey, def] = varEntries[0];
                onChange({
                  ...edge,
                  condition: {
                    type: "compare",
                    var: firstKey,
                    op: typeof def.initial === "number" ? "gte" : "eq",
                    value:
                      typeof def.initial === "boolean" ? true : def.initial,
                  },
                });
              }}
              className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
            >
              🟩 {tr("+ Показывать ТОЛЬКО ЕСЛИ...", "+ Show ONLY IF...")}
            </button>
          )}

          {edge.actions.length > 0 ? (
            <ScratchActionBlockList
              tone="sky"
              title={tr("ПРИ НАЖАТИИ ВЫБОРА:", "WHEN CHOSEN:")}
              addLabel={tr("+ Ещё", "+ Action")}
              actions={edge.actions}
              variables={variables}
              onChange={(nextActs) => onChange({ ...edge, actions: nextActs })}
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                const [firstKey, def] = varEntries[0];
                const act: StateAction =
                  typeof def.initial === "number"
                    ? { type: "add", var: firstKey, delta: 1 }
                    : { type: "set", var: firstKey, value: true };
                onChange({ ...edge, actions: [act] });
              }}
              className="ml-1.5 inline-flex items-center gap-1 rounded border border-sky-500/35 bg-sky-500/10 px-2 py-1 text-[10px] font-bold text-sky-300 hover:bg-sky-500/20 cursor-pointer"
            >
              🟦 {tr("+ Изменить переменную", "+ Change variable")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
