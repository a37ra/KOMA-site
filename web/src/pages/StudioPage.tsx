import "@xyflow/react/dist/style.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
} from "@xyflow/react";
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  Blocks,
  BookOpen,
  CheckCircle2,
  CopyPlus,
  Download,
  FileUp,
  FolderOpen,
  GitBranch,
  GripVertical,
  Heading2,
  ImagePlus,
  Layers,
  LayoutGrid,
  Lock,
  Map as MapIcon,
  Maximize2,
  MessageCircle,
  MessageSquare,
  Monitor,
  MonitorPlay,
  Music,
  Palette,
  PanelLeft,
  PanelRight,
  Play,
  Plus,
  Puzzle,
  Quote,
  Redo2,
  Rocket,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  TerminalSquare,
  Trash2,
  Undo2,
  Wand2,
} from "lucide-react";
import {
  ApiRequestError,
  createChapter,
  fetchChapter,
  fetchProject,
  patchChapterApi,
  publishChapter,
  saveChapterGraph,
  updateProject,
  uploadAudioAsset,
  uploadFontAsset,
  uploadMediaInstant,
} from "@/lib/api";
import {
  applyLiveAutoDash,
  parsePastedHtmlToRanobeText,
  runTypographerOnGraph,
} from "@/lib/ranobeBookTools";
import {
  findCharacterDef,
  MAX_SPRITES_PER_SCENE,
} from "@/lib/stageRenderer";
import {
  renderModeLabelLocalized,
  useStudioLocale,
} from "@/lib/studioI18n";
import { validateStoryGraphWasm } from "@/lib/wasmCore";
import {
  cropSquareThumbnailFile,
  exportWebtoonCrossPostZip,
} from "@/lib/webtoonStudioTools";
import {
  exportChapterCbzBlob,
  mergeTwoPagesIntoSpread,
  splitSpreadImageIntoHalves,
} from "@/lib/mangaStudioTools";
import { downloadBlob, extractImagesFromZip } from "@/lib/zipArchive";
import { useAuthStore } from "@/store/authStore";
import {
  RENDER_MODE_FULL_LABELS,
  type AudioChannel,
  type BubblePreset,
  type BubbleStyle,
  type ChapterRecord,
  type CharacterDef,
  type ChatMessageItem,
  type DialogueBoxTheme,
  type GlossaryEntry,
  type Layer,
  type MediaManifest,
  type NodeKind,
  type ProjectDetailResponse,
  type RenderMode,
  type ReviewPin,
  type SceneNode,
  type SceneSprite,
  type Severity,
  type SpriteSlot,
  type StateValue,
  type StoryEdge,
  type StoryGraph,
  type ValidationReport,
  type VariableDef,
} from "@/types/koma";
import {
  KomaSceneNode,
  type KomaFlowNode,
} from "@/components/studio/KomaSceneNode";
import {
  EdgeEditorCard,
  SceneInspector,
} from "@/components/studio/SceneInspector";
import { SceneCanvasWorkspace } from "@/components/studio/SceneCanvasWorkspace";
import {
  BatchDialogueImportModal,
  CharacterRosterSidebarSection,
  DialogueStyleStudioModal,
} from "@/components/studio/DialogueThemeAndScriptModals";
import {
  BulkUploadModal,
  MediaLibraryModal,
} from "@/components/studio/StudioMediaAndBulkModal";
import { StudioPlaytestModal } from "@/components/studio/StudioPlaytestModal";
import {
  VNProductionModal,
  type LocalGraphSnapshot,
} from "@/components/studio/VNProductionModal";
import {
  RanobeToolsModal,
  type RanobeModalTab,
} from "@/components/studio/RanobeToolsModal";
import { ShareToFeedModal } from "@/components/studio/ShareToFeedModal";
import { CoverThumbnail, pickBestUrl } from "@/components/TiledArtwork";
import { VirtualizedTileStrip } from "@/components/reader/VirtualizedTileStrip";
import { AuthModal } from "@/components/AuthModal";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { Button } from "@/components/ui/Button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/Popover";

const nodeTypes = {
  komaScene: KomaSceneNode,
};

type MobileStudioPane = "workspace" | "inspector" | "chapter";
type NonlinearWorkspaceMode = "graph" | "stage" | "grid";

function computeNextUniqueSceneNumber(flowNodes: KomaFlowNode[]): number {
  let maxNum = 0;
  for (const fn of flowNodes) {
    const m = fn.data.sceneNode.title.match(/(\d+)/);
    if (m) {
      const parsed = Number.parseInt(m[1], 10);
      if (!Number.isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return Math.max(maxNum + 1, flowNodes.length + 1);
}

const HUMAN_DIAGNOSTICS_RU: Record<string, string> = {
  DEAD_END_NODE:
    "Сцена обрывается в тупике: соедините её со следующей сценой или сделайте Финалом.",
  INFINITE_LOOP_TRAP:
    "Замкнутый цикл без выхода: читатель не сможет добраться до финала.",
  NO_REACHABLE_ENDING: "В главе нет ни одного достижимого Финала.",
  UNREACHABLE_NODE: "К этой сцене не ведёт ни один переход от старта.",
  DANGLING_EDGE: "Переход указывает на удалённую сцену.",
  MISSING_ENTRY_NODE: "Не выбрана стартовая сцена главы.",
  UNDECLARED_VARIABLE: "В условии используется несуществующая переменная.",
  VARIABLE_TYPE_MISMATCH: "Несовпадение типа переменной в условии или действии.",
  UNUSED_VARIABLE:
    "Переменная задана в памяти, но нигде не проверяется в условиях.",
  UNSUPPORTED_SCHEMA_VERSION:
    "Неподдерживаемая версия схемы графа главы.",
  DUPLICATE_LAYER_ID:
    "В сцене обнаружены слои с одинаковым идентификатором.",
  INVALID_PUZZLE_KIND:
    "Указан неизвестный тип интерактивной загадки.",
  EMPTY_CONDITION_GROUP:
    "Составное условие И / ИЛИ не содержит вложенных проверок.",
};

const HUMAN_DIAGNOSTICS_EN: Record<string, string> = {
  DEAD_END_NODE:
    "Dead-end scene: connect it to a next scene or mark it as an Ending.",
  INFINITE_LOOP_TRAP:
    "Closed loop without exit: reader cannot reach an ending.",
  NO_REACHABLE_ENDING: "Chapter has no reachable Ending node.",
  UNREACHABLE_NODE: "No path leads to this scene from the Start node.",
  DANGLING_EDGE: "Transition points to a deleted scene.",
  MISSING_ENTRY_NODE: "Chapter entry scene is missing.",
  UNDECLARED_VARIABLE: "Condition references an undeclared variable.",
  VARIABLE_TYPE_MISMATCH: "Variable type mismatch in condition or action.",
  UNUSED_VARIABLE:
    "Variable is declared/modified, but never checked in any condition.",
  UNSUPPORTED_SCHEMA_VERSION:
    "Unsupported story graph schema version.",
  DUPLICATE_LAYER_ID:
    "Scene contains duplicate layer IDs.",
  INVALID_PUZZLE_KIND:
    "Scene puzzle uses an unsupported puzzle kind.",
  EMPTY_CONDITION_GROUP:
    "Compound AND / OR condition group has no inner conditions.",
};

function formatEdgeLabel(edge: StoryEdge, locale: "ru" | "en"): string {
  const base =
    edge.trigger.type === "choice"
      ? edge.trigger.label || (locale === "en" ? "Choice" : "Выбор")
      : edge.trigger.type === "puzzleSuccess"
        ? locale === "en"
          ? "🧩 Solved"
          : "🧩 Разгадано"
        : edge.trigger.type === "puzzleFailure"
          ? locale === "en"
            ? "✕ Failed"
            : "✕ Провал загадки"
          : edge.trigger.type === "autoCondition"
            ? locale === "en"
              ? "Auto"
              : "Авто"
            : locale === "en"
              ? "Next"
              : "Далее";
  if (edge.condition?.type === "compare") {
    return `${base} [${edge.condition.var}]`;
  }
  return base;
}

function toFlowEdges(
  storyEdges: StoryEdge[],
  selectedEdgeId: string | null,
  locale: "ru" | "en",
): Edge[] {
  return storyEdges.map((e) => {
    const isSelected = e.id === selectedEdgeId;
    const isChoice = e.trigger.type === "choice";
    const isPuzzleOk = e.trigger.type === "puzzleSuccess";
    const isPuzzleFail = e.trigger.type === "puzzleFailure";
    return {
      id: e.id,
      source: e.from,
      target: e.to,
      label: formatEdgeLabel(e, locale),
      animated: e.trigger.type === "autoCondition",
      selected: isSelected,
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
      style: {
        stroke: isSelected
          ? "var(--koma-accent)"
          : isPuzzleOk
            ? "#34d399"
            : isPuzzleFail
              ? "#fb7185"
              : isChoice
                ? "var(--koma-accent-soft)"
                : "var(--koma-text-muted)",
        strokeWidth: isSelected ? 3 : 2,
      },
      labelStyle: {
        fill: "var(--koma-text)",
        fontSize: 11,
        fontWeight: 600,
      },
      labelBgStyle: {
        fill: "var(--koma-surface)",
        fillOpacity: 0.94,
      },
      labelBgPadding: [6, 3] as [number, number],
    };
  });
}

function graphToFlowNodes(g: StoryGraph): KomaFlowNode[] {
  return g.nodes.map((sn) => {
    const choicesCount = g.edges.filter(
      (e) => e.from === sn.id && e.trigger.type === "choice",
    ).length;
    return {
      id: sn.id,
      type: "komaScene",
      position: { x: sn.editorPos.x, y: sn.editorPos.y },
      data: {
        sceneNode: sn,
        isEntry: sn.id === g.entryNodeId,
        outgoingChoicesCount: choicesCount,
      },
    };
  });
}

function computeOrderedNodes(
  flowNodes: KomaFlowNode[],
  edges: StoryEdge[],
  entryNodeId: string,
): SceneNode[] {
  if (flowNodes.length === 0) return [];
  const byId = new Map(flowNodes.map((n) => [n.id, n.data.sceneNode]));
  const result: SceneNode[] = [];
  const visited = new Set<string>();

  let curr: string | undefined = byId.has(entryNodeId)
    ? entryNodeId
    : flowNodes[0].id;

  while (curr && !visited.has(curr)) {
    visited.add(curr);
    const sn = byId.get(curr);
    if (sn) result.push(sn);
    const nextEdge = edges.find((e) => e.from === curr);
    curr = nextEdge?.to;
  }

  for (const fn of flowNodes) {
    if (!visited.has(fn.id)) {
      visited.add(fn.id);
      result.push(fn.data.sceneNode);
    }
  }

  return result;
}

function StudioWorkspace() {
  const { slug = "azure-dome" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedChapter = searchParams.get("chapter");
  const { locale, tr } = useStudioLocale();

  const { fitView, setCenter, screenToFlowPosition } = useReactFlow();
  const user = useAuthStore((s) => s.user);
  const initialized = useAuthStore((s) => s.initialized);
  const refreshMe = useAuthStore((s) => s.refreshMe);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);

  useEffect(() => {
    if (!initialized) refreshMe();
  }, [initialized, refreshMe]);

  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [chapter, setChapter] = useState<ChapterRecord | null>(null);

  const [entryNodeId, setEntryNodeId] = useState<string>("scene-1");
  const [renderMode, setRenderMode] = useState<RenderMode>("visualNovel");
  const [comicSubmode, setComicSubmode] = useState<"paged" | "carousel">(
    "paged",
  );
  const [stageAspect, setStageAspect] =
    useState<StoryGraph["stageAspect"]>(undefined);
  const [coverSpreadOffset, setCoverSpreadOffset] = useState<boolean>(false);
  const [screentoneCrisp, setScreentoneCrisp] = useState<boolean>(false);
  const [variables, setVariables] = useState<Record<string, VariableDef>>({});
  const [localesMap, setLocalesMap] =
    useState<StoryGraph["locales"]>(undefined);
  const [storyEdges, setStoryEdges] = useState<StoryEdge[]>([]);
  const [nodes, setNodes, onNodesChange] = useNodesState<KomaFlowNode>([]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [mobilePane, setMobilePane] = useState<MobileStudioPane>("workspace");
  const [nonlinearView, setNonlinearView] =
    useState<NonlinearWorkspaceMode>("graph");
  const [showMiniMap, setShowMiniMap] = useState(true);

  // Mouse Drag-and-Drop Reordering State for Manga / Comic / Manhwa Pages
  const [draggedPageId, setDraggedPageId] = useState<string | null>(null);
  const [dragOverPageId, setDragOverPageId] = useState<string | null>(null);

  // Manhwa seam checker & Pro toolkit controls
  const [manhwaPreviewWidth, setManhwaPreviewWidth] = useState<390 | 680>(390);
  const [showManhwaSeamBorders, setShowManhwaSeamBorders] = useState(false);
  const [showPhoneViewportOverlay, setShowPhoneViewportOverlay] =
    useState(false);
  const [pinModeActive, setPinModeActive] = useState(false);
  const [exportingCrossPost, setExportingCrossPost] = useState<
    "webtoon_canvas" | "tapas" | null
  >(null);
  const [thumbCropPct, setThumbCropPct] = useState(25);
  const [mangaAutoTrim, setMangaAutoTrim] = useState(false);
  const [mangaAutoLevels, setMangaAutoLevels] = useState(false);
  const [cbzExporting, setCbzExporting] = useState(false);
  const [pendingBatchReplace, setPendingBatchReplace] = useState<{
    files: File[];
    matchedCount: number;
  } | null>(null);
  const [lnHighlightDialogues, setLnHighlightDialogues] = useState(false);
  const [ranobeToolsTab, setRanobeToolsTab] = useState<RanobeModalTab>("export");
  const [shareFeedOpen, setShareFeedOpen] = useState(false);
  const [shareFeedSeed, setShareFeedSeed] = useState<{
    excerpt: string;
    imageUrl?: string | null;
  }>({ excerpt: "", imageUrl: null });
  const [glossary, setGlossary] = useState<GlossaryEntry[]>([]);
  const manhwaScrollerRef = useRef<HTMLDivElement | null>(null);

  // Chapter afterword, square thumb, and anti-scraping protection
  const [afterwordTitle, setAfterwordTitle] = useState<string | undefined>(
    undefined,
  );
  const [afterwordText, setAfterwordText] = useState<string | undefined>(
    undefined,
  );
  const [afterwordImageUrl, setAfterwordImageUrl] = useState<
    string | undefined
  >(undefined);
  const [chapterThumbUrl, setChapterThumbUrl] = useState<string | undefined>(
    undefined,
  );
  const [protectArtwork, setProtectArtwork] = useState(false);

  // Character speaker roster, emotion cards, global dialogue window & bubble presets
  const [customSpeakers, setCustomSpeakers] = useState<string[]>([]);
  const [characters, setCharacters] = useState<CharacterDef[]>([]);
  const [dialogueTheme, setDialogueTheme] = useState<
    DialogueBoxTheme | undefined
  >(undefined);
  const [bubblePresets, setBubblePresets] = useState<BubblePreset[]>([]);
  const [styleModalOpen, setStyleModalOpen] = useState(false);
  const [batchScriptOpen, setBatchScriptOpen] = useState(false);
  const clipboardRef = useRef<{
    nodes: SceneNode[];
    edges: StoryEdge[];
  } | null>(null);

  const [sceneQuery, setSceneQuery] = useState("");
  const [groupFilter, setGroupFilter] = useState<string>("all");
  const [report, setReport] = useState<ValidationReport | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [autosaveLabel, setAutosaveLabel] = useState<string>("");
  const [publishing, setPublishing] = useState(false);
  const [uploadingArt, setUploadingArt] = useState(false);
  const [toast, setToast] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const [playtestOpen, setPlaytestOpen] = useState(false);
  const [playtestStartNode, setPlaytestStartNode] = useState<string | null>(
    null,
  );
  const [bulkOpen, setBulkOpen] = useState(false);
  const [mediaLibOpen, setMediaLibOpen] = useState(false);
  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [localSnapshots, setLocalSnapshots] = useState<LocalGraphSnapshot[]>([]);
  const [offlineRecoveryDraft, setOfflineRecoveryDraft] = useState<{
    savedAt: string;
    graph: StoryGraph;
  } | null>(null);
  const [pendingFormatSwitch, setPendingFormatSwitch] =
    useState<RenderMode | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [quickBatchProgress, setQuickBatchProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const [newVarName, setNewVarName] = useState("");
  const [newVarKind, setNewVarKind] = useState<"int" | "bool" | "text">("int");

  const isManga = renderMode === "mangaPagedRtl";
  const isComic = renderMode === "comicPagedLtr";
  const isManhwa = renderMode === "manhwaScroll";
  const isLightNovel = renderMode === "lightNovel";
  const isLinearFormat = isManga || isComic || isManhwa;
  const allowAudio = true;
  const isBusyUploading = uploadingArt || Boolean(quickBatchProgress);

  // ==========================================================================
  // ATOMIC UNDO / REDO STACK + SEQUENCED DRAFT AUTOSAVE
  // ==========================================================================
  const pastRef = useRef<StoryGraph[]>([]);
  const futureRef = useRef<StoryGraph[]>([]);
  const [historyCounts, setHistoryCounts] = useState({ past: 0, future: 0 });
  const dragBeforeSnapshotRef = useRef<StoryGraph | null>(null);
  const hydratedOnceRef = useRef(false);
  const autosaveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<(() => void) | null>(null);
  const saveSeqRef = useRef(0);
  const activeChapterSlugRef = useRef<string | null>(null);
  activeChapterSlugRef.current = chapter?.slug ?? null;

  const syncHistoryCounts = () => {
    setHistoryCounts({
      past: pastRef.current.length,
      future: futureRef.current.length,
    });
  };

  const showMessage = useCallback((kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
    window.clearTimeout((showMessage as unknown as { _t?: number })._t);
    (showMessage as unknown as { _t?: number })._t = window.setTimeout(
      () => setToast(null),
      3200,
    );
  }, []);

  const currentGraph: StoryGraph = useMemo(() => {
    return {
      schemaVersion: 1,
      entryNodeId,
      renderMode,
      comicSubmode: renderMode === "comicPagedLtr" ? comicSubmode : undefined,
      stageAspect,
      coverSpreadOffset:
        renderMode === "mangaPagedRtl" && coverSpreadOffset ? true : undefined,
      screentoneCrisp:
        renderMode === "mangaPagedRtl" && screentoneCrisp ? true : undefined,
      afterwordTitle: afterwordTitle?.trim() || undefined,
      afterwordText: afterwordText?.trim() || undefined,
      afterwordImageUrl: afterwordImageUrl || undefined,
      chapterThumbUrl: chapterThumbUrl || undefined,
      protectArtwork: protectArtwork ? true : undefined,
      variables,
      characters: characters.length > 0 ? characters : undefined,
      glossary: glossary.length > 0 ? glossary : undefined,
      dialogueTheme,
      bubblePresets: bubblePresets.length > 0 ? bubblePresets : undefined,
      nodes: nodes.map((n) => ({
        ...n.data.sceneNode,
        editorPos: {
          x: Math.round(n.position.x),
          y: Math.round(n.position.y),
        },
      })),
      edges: storyEdges,
      locales: localesMap,
    };
  }, [
    entryNodeId,
    renderMode,
    comicSubmode,
    stageAspect,
    coverSpreadOffset,
    screentoneCrisp,
    afterwordTitle,
    afterwordText,
    afterwordImageUrl,
    chapterThumbUrl,
    protectArtwork,
    variables,
    characters,
    glossary,
    dialogueTheme,
    bubblePresets,
    nodes,
    storyEdges,
    localesMap,
  ]);

  const latestGraphRef = useRef<StoryGraph>(currentGraph);
  latestGraphRef.current = currentGraph;

  const canManage = Boolean(detail?.viewer.canManage);

  const flushDraftAutosave = useCallback(
    async (
      graphToSave: StoryGraph,
      projectSlugOverride?: string,
      chapterSlugOverride?: string,
    ) => {
      const targetProjectSlug = projectSlugOverride ?? detail?.project.slug;
      const targetChapterSlug = chapterSlugOverride ?? chapter?.slug;
      if (!targetProjectSlug || !targetChapterSlug || !canManage) return;
      const isCurrentChapter =
        targetProjectSlug === detail?.project.slug &&
        targetChapterSlug === activeChapterSlugRef.current;
      const seq = ++saveSeqRef.current;
      if (isCurrentChapter) {
        setAutosaveLabel(tr("Сохранение черновика...", "Saving draft..."));
      }
      try {
        await saveChapterGraph(
          targetProjectSlug,
          targetChapterSlug,
          graphToSave,
          true,
        );
        try {
          localStorage.setItem(
            `koma_studio_synced_${targetProjectSlug}_${targetChapterSlug}`,
            JSON.stringify(graphToSave),
          );
        } catch {
          // ignore quota
        }
        if (seq === saveSeqRef.current && isCurrentChapter) {
          setAutosaveLabel(tr("Черновик сохранён", "Draft saved"));
        }
      } catch (err) {
        if (seq === saveSeqRef.current && isCurrentChapter) {
          if (err instanceof ApiRequestError) {
            if (err.status === 401 || err.status === 403) {
              setAutosaveLabel(
                tr(
                  "Нет доступа к сохранению (войдите заново)",
                  "Session expired - sign in again to save",
                ),
              );
            } else if (err.status >= 400 && err.status < 500) {
              setAutosaveLabel(
                err.message ||
                  tr("Ошибка проверки черновика", "Draft validation error"),
              );
            } else {
              setAutosaveLabel(
                tr(
                  "Ошибка сервера при автосохранении",
                  "Server error during autosave",
                ),
              );
            }
          } else {
            setAutosaveLabel(
              tr(
                "Офлайн: сохранено локально в браузере",
                "Offline: cached locally in browser",
              ),
            );
          }
        }
      }
    },
    [detail?.project.slug, chapter?.slug, canManage, tr],
  );

  // Ironclad Local Browser Cache: persists every edit in localStorage within 250ms against tab crash / offline drop
  // Never overwrite an unrecovered offline draft while the recovery banner is awaiting user choice!
  useEffect(() => {
    if (
      !hydratedOnceRef.current ||
      !canManage ||
      !detail ||
      !chapter ||
      offlineRecoveryDraft
    ) {
      return;
    }
    const tid = window.setTimeout(() => {
      try {
        localStorage.setItem(
          `koma_studio_draft_${detail.project.slug}_${chapter.slug}`,
          JSON.stringify({
            savedAt: new Date().toISOString(),
            graph: latestGraphRef.current,
          }),
        );
      } catch {
        // ignore storage quota
      }
    }, 250);
    return () => window.clearTimeout(tid);
  }, [currentGraph, canManage, detail, chapter, offlineRecoveryDraft]);

  const countGraphWords = useCallback((g: StoryGraph) => {
    let w = 0;
    for (const n of g.nodes) {
      for (const l of n.layers) {
        if (l.content.type === "dialogue") {
          w += l.content.text.trim().split(/\s+/).filter(Boolean).length;
        }
      }
    }
    return w;
  }, []);

  const createLocalSnapshot = useCallback(
    (label: string, graphOverride?: StoryGraph) => {
      if (!detail || !chapter) return;
      const g = structuredClone(graphOverride ?? latestGraphRef.current);
      const item: LocalGraphSnapshot = {
        id: `snap-${Date.now().toString(36)}`,
        label,
        createdAt: new Date().toISOString(),
        nodeCount: g.nodes.length,
        wordCount: countGraphWords(g),
        graph: g,
      };
      setLocalSnapshots((prev) => {
        const next = [item, ...prev].slice(0, 12);
        try {
          localStorage.setItem(
            `koma_studio_snaps_${detail.project.slug}_${chapter.slug}`,
            JSON.stringify(next),
          );
        } catch {
          // ignore quota
        }
        return next;
      });
    },
    [detail, chapter, countGraphWords],
  );

  const scheduleAutosave = useCallback(() => {
    if (!hydratedOnceRef.current || !canManage || !detail || !chapter) return;
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    const targetProjSlug = detail.project.slug;
    const targetChapSlug = chapter.slug;
    setAutosaveLabel(tr("Есть изменения...", "Unsaved changes..."));
    const run = () => {
      pendingSaveRef.current = null;
      autosaveTimerRef.current = null;
      void flushDraftAutosave(
        latestGraphRef.current,
        targetProjSlug,
        targetChapSlug,
      );
    };
    pendingSaveRef.current = run;
    autosaveTimerRef.current = window.setTimeout(run, 900);
  }, [canManage, detail, chapter, flushDraftAutosave, tr]);

  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current) {
        window.clearTimeout(autosaveTimerRef.current);
        autosaveTimerRef.current = null;
      }
      pendingSaveRef.current?.();
    };
  }, [slug, requestedChapter]);

  const pushHistoryBeforeMutation = useCallback(() => {
    const snap = structuredClone(latestGraphRef.current);
    pastRef.current = [...pastRef.current.slice(-49), snap];
    futureRef.current = [];
    syncHistoryCounts();
    scheduleAutosave();
  }, [scheduleAutosave]);

  const applyAtomicGraph = useCallback(
    (g: StoryGraph) => {
      setEntryNodeId(g.entryNodeId);
      setRenderMode(g.renderMode);
      setComicSubmode(g.comicSubmode === "carousel" ? "carousel" : "paged");
      setStageAspect(g.stageAspect);
      setCoverSpreadOffset(Boolean(g.coverSpreadOffset));
      setScreentoneCrisp(Boolean(g.screentoneCrisp));
      setAfterwordTitle(g.afterwordTitle);
      setAfterwordText(g.afterwordText);
      setAfterwordImageUrl(g.afterwordImageUrl);
      setChapterThumbUrl(g.chapterThumbUrl);
      setProtectArtwork(Boolean(g.protectArtwork));
      setVariables(g.variables ?? {});
      setCharacters(g.characters ?? []);
      setGlossary(g.glossary ?? []);
      setDialogueTheme(g.dialogueTheme);
      setBubblePresets(g.bubblePresets ?? []);
      setLocalesMap(g.locales);
      setStoryEdges(g.edges ?? []);
      setNodes(graphToFlowNodes(g));
    },
    [setNodes],
  );

  /**
   * Builds a clean linear chain (`page[0] -> page[1] -> ... -> page[n-1]`).
   * Preserves per-strip audio in `manhwaScroll` while keeping Manga/Comic pure.
   */
  const commitLinearSequence = useCallback(
    (orderedScenes: SceneNode[], modeOverride?: RenderMode) => {
      if (orderedScenes.length === 0) return;
      const activeMode = modeOverride ?? renderMode;
      const isLinearTarget =
        activeMode === "mangaPagedRtl" ||
        activeMode === "comicPagedLtr" ||
        activeMode === "manhwaScroll";

      const normalizedNodes: SceneNode[] = orderedScenes.map((sn, idx) => {
        const isLast = idx === orderedScenes.length - 1;
        return {
          ...sn,
          kind: isLast ? "ending" : "scene",
          sprites: isLinearTarget ? undefined : sn.sprites,
          layers: isLinearTarget
            ? sn.layers.filter((l) => {
                if (l.content.type === "dialogue") return false;
                return true;
              })
            : sn.layers,
          onEnterActions: isLinearTarget ? [] : sn.onEnterActions,
          viewportTriggers: isLinearTarget ? [] : sn.viewportTriggers,
          editorPos: {
            x: 80 + (idx % 5) * 330,
            y: 90 + Math.floor(idx / 5) * 250,
          },
        };
      });

      const rebuiltEdges: StoryEdge[] = [];
      const validIds = new Set(normalizedNodes.map((n) => n.id));
      for (let i = 0; i < normalizedNodes.length - 1; i++) {
        rebuiltEdges.push({
          id: `lin-${i + 1}-${normalizedNodes[i].id.slice(-4)}`,
          from: normalizedNodes[i].id,
          to: normalizedNodes[i + 1].id,
          trigger: { type: "next" },
          actions: [],
          priority: 0,
        });
      }
      // Preserve explicit interactive choice branches on linear Manga/Comic pages!
      for (const existingEdge of storyEdges) {
        if (
          existingEdge.trigger.type === "choice" &&
          validIds.has(existingEdge.from) &&
          validIds.has(existingEdge.to)
        ) {
          rebuiltEdges.push(existingEdge);
        }
      }

      const nextGraph: StoryGraph = {
        schemaVersion: 1,
        entryNodeId: normalizedNodes[0].id,
        renderMode: activeMode,
        comicSubmode: activeMode === "comicPagedLtr" ? comicSubmode : undefined,
        stageAspect,
        coverSpreadOffset:
          activeMode === "mangaPagedRtl" && coverSpreadOffset
            ? true
            : undefined,
        screentoneCrisp:
          activeMode === "mangaPagedRtl" && screentoneCrisp ? true : undefined,
        afterwordTitle: afterwordTitle?.trim() || undefined,
        afterwordText: afterwordText?.trim() || undefined,
        afterwordImageUrl: afterwordImageUrl || undefined,
        chapterThumbUrl: chapterThumbUrl || undefined,
        protectArtwork: protectArtwork ? true : undefined,
        variables: isLinearTarget ? {} : variables,
        characters: characters.length > 0 ? characters : undefined,
        glossary: glossary.length > 0 ? glossary : undefined,
        dialogueTheme,
        bubblePresets: bubblePresets.length > 0 ? bubblePresets : undefined,
        nodes: normalizedNodes,
        edges: rebuiltEdges,
        locales: localesMap,
      };
      applyAtomicGraph(nextGraph);
    },
    [
      renderMode,
      comicSubmode,
      stageAspect,
      coverSpreadOffset,
      screentoneCrisp,
      afterwordTitle,
      afterwordText,
      afterwordImageUrl,
      chapterThumbUrl,
      protectArtwork,
      variables,
      characters,
      glossary,
      dialogueTheme,
      bubblePresets,
      localesMap,
      applyAtomicGraph,
    ],
  );

  const handleUndo = useCallback(() => {
    const prev = pastRef.current.pop();
    if (!prev) return;
    futureRef.current.push(structuredClone(latestGraphRef.current));
    syncHistoryCounts();
    applyAtomicGraph(prev);
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = null;
    pendingSaveRef.current = null;
    void flushDraftAutosave(prev);
  }, [applyAtomicGraph, flushDraftAutosave]);

  const handleRedo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(structuredClone(latestGraphRef.current));
    syncHistoryCounts();
    applyAtomicGraph(next);
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = null;
    pendingSaveRef.current = null;
    void flushDraftAutosave(next);
  }, [applyAtomicGraph, flushDraftAutosave]);

  const hydrateChapter = useCallback(
    (ch: ChapterRecord) => {
      hydratedOnceRef.current = false;
      const rawG = ch.draftStoryGraph ?? ch.storyGraph;
      const isLinear =
        rawG.renderMode === "mangaPagedRtl" ||
        rawG.renderMode === "comicPagedLtr" ||
        rawG.renderMode === "manhwaScroll";
      const hasArt = rawG.nodes.some((sn) =>
        sn.layers.some((l) => l.content.type === "tiledImage"),
      );
      const g: StoryGraph =
        rawG.renderMode === "lightNovel"
          ? {
              ...rawG,
              nodes: rawG.nodes.map((sn) => ({
                ...sn,
                layers: sn.layers.map((ly) =>
                  ly.content.type === "dialogue" &&
                  (ly.content.text.trim() === "Начните писать текст главы..." ||
                    ly.content.text.trim() === "Start writing chapter text...")
                    ? { ...ly, content: { ...ly.content, text: "" } }
                    : ly,
                ),
              })),
            }
          : isLinear && !hasArt
          ? {
              ...rawG,
              nodes: rawG.nodes.map((sn, idx) => ({
                ...sn,
                title:
                  sn.title === "Финал главы"
                    ? rawG.renderMode === "manhwaScroll"
                      ? `Полоса ${(idx + 1).toString().padStart(2, "0")}`
                      : rawG.renderMode === "comicPagedLtr"
                        ? `Кадр ${(idx + 1).toString().padStart(2, "0")}`
                        : `Стр. ${(idx + 1).toString().padStart(2, "0")}`
                    : rawG.renderMode === "manhwaScroll" &&
                        sn.title === "Стр. 01"
                      ? "Полоса 01"
                      : rawG.renderMode === "comicPagedLtr" &&
                          sn.title === "Стр. 01"
                        ? "Кадр 01"
                        : sn.title,
              })),
            }
          : rawG;
      setChapter(ch);
      pastRef.current = [];
      futureRef.current = [];
      syncHistoryCounts();
      applyAtomicGraph(g);
      setSelectedNodeId(g.entryNodeId || g.nodes[0]?.id || null);
      setSelectedEdgeId(null);
      setAutosaveLabel(
        ch.draftStoryGraph
          ? tr("Черновик загружен", "Draft loaded")
          : tr("Сохранено", "Saved"),
      );
      if (slug) {
        try {
          const rawSnaps = localStorage.getItem(
            `koma_studio_snaps_${slug}_${ch.slug}`,
          );
          setLocalSnapshots(rawSnaps ? JSON.parse(rawSnaps) : []);

          const rawOffline = localStorage.getItem(
            `koma_studio_draft_${slug}_${ch.slug}`,
          );
          const rawSynced = localStorage.getItem(
            `koma_studio_synced_${slug}_${ch.slug}`,
          );
          if (rawOffline) {
            const parsed = JSON.parse(rawOffline) as {
              savedAt: string;
              graph: StoryGraph;
            };
            const serverStr = JSON.stringify(g);
            const offlineStr = JSON.stringify(parsed.graph);
            if (
              offlineStr !== serverStr &&
              offlineStr !== rawSynced &&
              Array.isArray(parsed.graph?.nodes) &&
              parsed.graph.nodes.length > 0
            ) {
              setOfflineRecoveryDraft(parsed);
            } else {
              setOfflineRecoveryDraft(null);
            }
          } else {
            setOfflineRecoveryDraft(null);
          }
        } catch {
          setOfflineRecoveryDraft(null);
        }
      }
      window.setTimeout(() => {
        hydratedOnceRef.current = true;
        if (g.renderMode === "visualNovel" || g.renderMode === "hybridComic") {
          fitView({ padding: 0.22, duration: 250 });
        }
      }, 60);
    },
    [applyAtomicGraph, fitView, tr],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchProject(slug)
      .then(async (d) => {
        if (cancelled) return;
        setDetail(d);
        let ch = d.activeChapter ?? null;
        if (requestedChapter && ch?.slug !== requestedChapter) {
          ch = await fetchChapter(slug, requestedChapter);
        }
        if (ch && !cancelled) {
          hydrateChapter(ch);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          showMessage(
            "err",
            err instanceof Error
              ? err.message
              : tr("Ошибка загрузки проекта", "Failed to load project"),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, requestedChapter, user?.id]);

  const orderedLinearNodes = useMemo(
    () => computeOrderedNodes(nodes, storyEdges, entryNodeId),
    [nodes, storyEdges, entryNodeId],
  );

  const speakerPresets = useMemo(() => {
    const s = new Set<string>(customSpeakers);
    for (const ch of characters) {
      if (ch.name.trim()) s.add(ch.name.trim());
    }
    for (const n of nodes) {
      for (const l of n.data.sceneNode.layers) {
        if (l.content.type === "dialogue" && l.content.speaker?.trim()) {
          s.add(l.content.speaker.trim());
        }
      }
    }
    return Array.from(s);
  }, [nodes, customSpeakers, characters]);

  const structuralSignature = useMemo(() => {
    const nodeMeta = nodes.map((n) => ({
      id: n.id,
      kind: n.data.sceneNode.kind,
      puzzle: n.data.sceneNode.puzzle,
      layers: n.data.sceneNode.layers.map((l) => ({
        id: l.id,
        type: l.content.type,
        visibleIf: l.visibleIf,
      })),
      actions: n.data.sceneNode.onEnterActions,
      triggers: n.data.sceneNode.viewportTriggers,
    }));
    return JSON.stringify({
      entryNodeId,
      renderMode,
      variables,
      nodeMeta,
      storyEdges,
    });
  }, [entryNodeId, renderMode, variables, nodes, storyEdges]);

  useEffect(() => {
    if (nodes.length === 0) return;
    let cancelled = false;
    validateStoryGraphWasm(latestGraphRef.current).then(({ report: r }) => {
      if (cancelled) return;
      setReport(r);

      const sevRank: Record<Severity, number> = {
        error: 3,
        warning: 2,
        info: 1,
      };
      const diagByNode = new Map<string, Severity>();
      for (const d of r.diagnostics) {
        if (d.severity === "info") continue;
        for (const nid of d.nodeIds) {
          const prev = diagByNode.get(nid);
          if (!prev || sevRank[d.severity] > sevRank[prev]) {
            diagByNode.set(nid, d.severity);
          }
        }
      }

      setNodes((prevNodes) =>
        prevNodes.map((n) => {
          const nextSev = diagByNode.get(n.id);
          const nextEntry = n.id === entryNodeId;
          const nextChoices = storyEdges.filter(
            (e) => e.from === n.id && e.trigger.type === "choice",
          ).length;

          if (
            n.data.diagnosticSeverity === nextSev &&
            n.data.isEntry === nextEntry &&
            n.data.outgoingChoicesCount === nextChoices
          ) {
            return n;
          }
          return {
            ...n,
            data: {
              ...n.data,
              diagnosticSeverity: nextSev,
              isEntry: nextEntry,
              outgoingChoicesCount: nextChoices,
            },
          };
        }),
      );
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structuralSignature]);

  const flowEdges = useMemo(
    () => toFlowEdges(storyEdges, selectedEdgeId, locale),
    [storyEdges, selectedEdgeId, locale],
  );

  const updateSceneNode = useCallback(
    (nodeId: string, updater: (prev: SceneNode) => SceneNode) => {
      pushHistoryBeforeMutation();
      setNodes((nds) =>
        nds.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                data: { ...n.data, sceneNode: updater(n.data.sceneNode) },
              }
            : n,
        ),
      );
    },
    [pushHistoryBeforeMutation, setNodes],
  );

  const deleteSceneNodes = useCallback(
    (nodeIdsToDelete: string[]) => {
      const delSet = new Set(nodeIdsToDelete);
      if (delSet.size === 0) return;
      if (nodes.length - delSet.size < 1) {
        showMessage(
          "err",
          tr(
            "В главе должна остаться хотя бы одна страница/сцена.",
            "At least one page or scene must remain in the chapter.",
          ),
        );
        return;
      }
      pushHistoryBeforeMutation();

      if (isLinearFormat) {
        const remainingOrdered = orderedLinearNodes.filter(
          (sn) => !delSet.has(sn.id),
        );
        commitLinearSequence(remainingOrdered);
        if (selectedNodeId && delSet.has(selectedNodeId)) {
          setSelectedNodeId(remainingOrdered[0]?.id ?? null);
        }
        return;
      }

      setNodes((nds) => {
        const remaining = nds.filter((n) => !delSet.has(n.id));
        if (delSet.has(entryNodeId) && remaining[0]) {
          setEntryNodeId(remaining[0].id);
        }
        return remaining;
      });
      setStoryEdges((eds) =>
        eds.filter((e) => !delSet.has(e.from) && !delSet.has(e.to)),
      );
      if (selectedNodeId && delSet.has(selectedNodeId)) {
        setSelectedNodeId(null);
      }
    },
    [
      nodes.length,
      isLinearFormat,
      orderedLinearNodes,
      commitLinearSequence,
      entryNodeId,
      selectedNodeId,
      pushHistoryBeforeMutation,
      setNodes,
      showMessage,
      tr,
    ],
  );

  const moveLinearNodeOrder = useCallback(
    (nodeId: string, delta: -1 | 1) => {
      const idx = orderedLinearNodes.findIndex((n) => n.id === nodeId);
      const targetIdx = idx + delta;
      if (idx < 0 || targetIdx < 0 || targetIdx >= orderedLinearNodes.length) {
        return;
      }
      pushHistoryBeforeMutation();
      const copy = [...orderedLinearNodes];
      const [moved] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, moved);
      commitLinearSequence(copy);
    },
    [orderedLinearNodes, pushHistoryBeforeMutation, commitLinearSequence],
  );

  /**
   * Mouse Drag-and-Drop Reordering of Pages / Panels / Strips!
   */
  const reorderLinearNodeByDrop = useCallback(
    (fromId: string, toId: string) => {
      if (!fromId || !toId || fromId === toId) return;
      const fromIdx = orderedLinearNodes.findIndex((n) => n.id === fromId);
      const toIdx = orderedLinearNodes.findIndex((n) => n.id === toId);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
      pushHistoryBeforeMutation();
      const copy = [...orderedLinearNodes];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      commitLinearSequence(copy);
      setSelectedNodeId(moved.id);
    },
    [orderedLinearNodes, pushHistoryBeforeMutation, commitLinearSequence],
  );

  const addLinearPageOrStrip = useCallback(
    (afterNodeId?: string) => {
      pushHistoryBeforeMutation();
      const nextNum = orderedLinearNodes.length + 1;
      const id = `${isManga ? "page" : isComic ? "frame" : "strip"}-${nextNum}-${Math.random().toString(36).slice(2, 5)}`;
      const newPage: SceneNode = {
        id,
        title: isManga
          ? `${tr("Стр.", "Page")} ${nextNum.toString().padStart(2, "0")}`
          : isComic
            ? `${tr("Кадр", "Panel")} ${nextNum.toString().padStart(2, "0")}`
            : `${tr("Полоса", "Strip")} ${nextNum.toString().padStart(2, "0")}`,
        kind: "ending",
        editorPos: { x: 80, y: 90 },
        layers: [],
        onEnterActions: [],
        viewportTriggers: [],
      };

      const copy = [...orderedLinearNodes];
      if (afterNodeId) {
        const idx = copy.findIndex((n) => n.id === afterNodeId);
        if (idx >= 0) copy.splice(idx + 1, 0, newPage);
        else copy.push(newPage);
      } else {
        copy.push(newPage);
      }

      commitLinearSequence(copy);
      setSelectedNodeId(id);
      setSelectedEdgeId(null);
      setRightOpen(true);
    },
    [
      orderedLinearNodes,
      isManga,
      isComic,
      pushHistoryBeforeMutation,
      commitLinearSequence,
      tr,
    ],
  );

  const duplicateSceneNode = useCallback(
    (sourceId: string) => {
      const src = nodes.find((n) => n.id === sourceId);
      if (!src) return;
      pushHistoryBeforeMutation();
      const newId = `scene-${Math.random().toString(36).slice(2, 7)}`;
      const pos = { x: src.position.x + 60, y: src.position.y + 80 };
      const clonedScene: SceneNode = {
        ...structuredClone(src.data.sceneNode),
        id: newId,
        title: `${src.data.sceneNode.title} (${tr("копия", "copy")})`,
        editorPos: pos,
      };

      if (isLinearFormat) {
        const idx = orderedLinearNodes.findIndex((n) => n.id === sourceId);
        const copy = [...orderedLinearNodes];
        copy.splice(idx >= 0 ? idx + 1 : copy.length, 0, clonedScene);
        commitLinearSequence(copy);
        setSelectedNodeId(newId);
        return;
      }

      setNodes((nds) => [
        ...nds.map((n) => ({ ...n, selected: false })),
        {
          id: newId,
          type: "komaScene",
          position: pos,
          selected: true,
          data: {
            sceneNode: clonedScene,
            isEntry: false,
            outgoingChoicesCount: 0,
          },
        },
      ]);
      setSelectedNodeId(newId);
    },
    [
      nodes,
      isLinearFormat,
      orderedLinearNodes,
      commitLinearSequence,
      pushHistoryBeforeMutation,
      setNodes,
      tr,
    ],
  );

  const addSceneNode = useCallback(
    (kind: NodeKind, connectFromId?: string) => {
      if (isLinearFormat) {
        addLinearPageOrStrip(connectFromId ?? selectedNodeId ?? undefined);
        return;
      }

      pushHistoryBeforeMutation();
      const id = `scene-${Math.random().toString(36).slice(2, 7)}`;
      const anchorNode = connectFromId
        ? nodes.find((n) => n.id === connectFromId)
        : nodes.find((n) => n.id === selectedNodeId);

      const pos = anchorNode
        ? {
            x: anchorNode.position.x + 340,
            y: anchorNode.position.y + (connectFromId ? 40 : 0),
          }
        : screenToFlowPosition({
            x: window.innerWidth * 0.45,
            y: window.innerHeight * 0.45,
          });

      const nextNum = computeNextUniqueSceneNumber(nodes);
      const title =
        kind === "ending"
          ? `${tr("Финал ветки", "Ending")} ${nextNum}`
          : kind === "choiceHub"
            ? `${tr("Развилка", "Choice")} ${nextNum}`
            : kind === "puzzle"
              ? `${tr("Загадка", "Puzzle")} ${nextNum}`
              : `${tr("Сцена", "Scene")} ${nextNum}`;

      const defaultStyle =
        renderMode === "hybridComic" ? "speechBubble" : "novelBox";

      const newScene: SceneNode = {
        id,
        title,
        kind,
        group: anchorNode?.data.sceneNode.group,
        puzzle:
          kind === "puzzle"
            ? {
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
        editorPos: pos,
        layers:
          kind === "puzzle"
            ? []
            : [
                {
                  id: `dlg-${Math.random().toString(36).slice(2, 6)}`,
                  zIndex: 2,
                  content: {
                    type: "dialogue",
                    speaker:
                      kind === "ending"
                        ? undefined
                        : speakerPresets[0] || tr("Герой", "Hero"),
                    text:
                      kind === "ending"
                        ? tr("Финал сюжетной ветки.", "End of story branch.")
                        : tr("Введите реплику...", "Type dialogue..."),
                    style: defaultStyle,
                    anchorX: 0.5,
                    anchorY: defaultStyle === "speechBubble" ? 0.25 : 0.84,
                    typingSpeedCps: 46,
                  },
                },
              ],
        onEnterActions: [],
        viewportTriggers: [],
      };

      setNodes((nds) => [
        ...nds.map((n) => ({ ...n, selected: false })),
        {
          id,
          type: "komaScene",
          position: pos,
          selected: true,
          data: {
            sceneNode: newScene,
            isEntry: false,
            outgoingChoicesCount: 0,
          },
        },
      ]);

      const candidateSourceId = connectFromId ?? anchorNode?.id;
      const candidateSourceScene = candidateSourceId
        ? nodes.find((n) => n.id === candidateSourceId)?.data.sceneNode
        : undefined;
      const effectiveSourceId =
        candidateSourceScene && candidateSourceScene.kind !== "ending"
          ? candidateSourceId
          : undefined;

      if (effectiveSourceId && candidateSourceScene) {
        const sourceScene = candidateSourceScene;
        const existingOut = storyEdges.filter(
          (e) => e.from === effectiveSourceId,
        );
        const isSourcePuzzle = sourceScene?.kind === "puzzle";
        const hasPuzzleSuccess = existingOut.some(
          (e) => e.trigger.type === "puzzleSuccess",
        );
        const asChoice =
          !isSourcePuzzle &&
          (sourceScene?.kind === "choiceHub" || existingOut.length >= 1);

        setStoryEdges((eds) => [
          ...eds,
          {
            id: `e-${Math.random().toString(36).slice(2, 7)}`,
            from: effectiveSourceId,
            to: id,
            trigger: isSourcePuzzle
              ? hasPuzzleSuccess
                ? { type: "puzzleFailure" }
                : { type: "puzzleSuccess" }
              : asChoice
                ? {
                    type: "choice",
                    label: `${tr("Вариант выбора", "Choice")} ${existingOut.length + 1}`,
                  }
                : { type: "next" },
            actions: [],
            priority: 0,
          },
        ]);
      }

      setSelectedNodeId(id);
      setSelectedEdgeId(null);
      setRightOpen(true);
    },
    [
      isLinearFormat,
      addLinearPageOrStrip,
      nodes,
      storyEdges,
      selectedNodeId,
      renderMode,
      speakerPresets,
      pushHistoryBeforeMutation,
      screenToFlowPosition,
      setNodes,
      tr,
    ],
  );

  const continueSceneNode = useCallback(
    (sourceId: string) => {
      const src = nodes.find((n) => n.id === sourceId);
      if (!src) return;
      if (src.data.sceneNode.kind === "ending") {
        showMessage(
          "err",
          tr(
            "Финальная сцена не может иметь исходящих переходов.",
            "An Ending scene cannot have outgoing transitions.",
          ),
        );
        return;
      }
      pushHistoryBeforeMutation();

      const srcNode = src.data.sceneNode;
      const newId = `scene-${Math.random().toString(36).slice(2, 7)}`;
      const nextNum = computeNextUniqueSceneNumber(nodes);
      const pos = { x: src.position.x + 340, y: src.position.y + 20 };

      const clonedBgLayers = structuredClone(
        srcNode.layers.filter((l) => l.content.type === "tiledImage"),
      ).map((l, idx) => ({
        ...l,
        id: `art-${newId.slice(-4)}-${idx}`,
      }));

      const lastDlg = [...srcNode.layers]
        .reverse()
        .find((l) => l.content.type === "dialogue");
      const lastSpeaker =
        lastDlg?.content.type === "dialogue"
          ? lastDlg.content.speaker
          : speakerPresets[0] || tr("Герой", "Hero");

      const defaultStyle =
        renderMode === "hybridComic" ? "speechBubble" : "novelBox";

      const lastVoicePitch =
        lastDlg?.content.type === "dialogue"
          ? lastDlg.content.voicePitch
          : undefined;

      const freshDialogueLayer: Layer = {
        id: `dlg-${Math.random().toString(36).slice(2, 6)}`,
        zIndex: clonedBgLayers.length + 1,
        content: {
          type: "dialogue",
          speaker: lastSpeaker,
          text: tr(
            "Введите следующую реплику...",
            "Type next dialogue line...",
          ),
          style: defaultStyle,
          anchorX: 0.5,
          anchorY: defaultStyle === "speechBubble" ? 0.25 : 0.84,
          typingSpeedCps: srcNode.typingSpeedCps ?? 48,
          voicePitch: lastVoicePitch,
        },
      };

      const clonedSprites: SceneSprite[] | undefined = srcNode.sprites
        ? srcNode.sprites.map((sp) => ({
            ...structuredClone(sp),
            id: `sp-${Math.random().toString(36).slice(2, 6)}`,
            keyframes: undefined,
          }))
        : undefined;

      const nextScene: SceneNode = {
        id: newId,
        title: `${tr("Сцена", "Scene")} ${nextNum}`,
        kind: "scene",
        group: srcNode.group,
        dimensions: srcNode.dimensions,
        weatherEffect: srcNode.weatherEffect,
        weatherParams: srcNode.weatherParams
          ? structuredClone(srcNode.weatherParams)
          : undefined,
        typingSpeedCps: srcNode.typingSpeedCps,
        voiceBlipUrl: srcNode.voiceBlipUrl,
        bgFit: srcNode.bgFit,
        stripBgColor: srcNode.stripBgColor,
        sprites: clonedSprites,
        editorPos: pos,
        layers: [...clonedBgLayers, freshDialogueLayer],
        onEnterActions: [],
        viewportTriggers: [],
      };

      setNodes((nds) => [
        ...nds.map((n) => ({ ...n, selected: false })),
        {
          id: newId,
          type: "komaScene",
          position: pos,
          selected: true,
          data: {
            sceneNode: nextScene,
            isEntry: false,
            outgoingChoicesCount: 0,
          },
        },
      ]);

      const existingOut = storyEdges.filter((e) => e.from === sourceId);
      const asChoice =
        srcNode.kind === "choiceHub" || existingOut.length >= 1;

      setStoryEdges((eds) => [
        ...eds,
        {
          id: `e-${Math.random().toString(36).slice(2, 7)}`,
          from: sourceId,
          to: newId,
          trigger: asChoice
            ? {
                type: "choice",
                label: `${tr("Вариант выбора", "Choice")} ${existingOut.length + 1}`,
              }
            : { type: "next" },
          actions: [],
          priority: 0,
        },
      ]);

      setSelectedNodeId(newId);
      setSelectedEdgeId(null);
      setRightOpen(true);
      showMessage(
        "ok",
        tr(
          `Создана «${nextScene.title}» с тем же фоном и расстановкой героев.`,
          `Created '${nextScene.title}' with same background and sprite layout.`,
        ),
      );
    },
    [
      nodes,
      storyEdges,
      renderMode,
      speakerPresets,
      pushHistoryBeforeMutation,
      setNodes,
      showMessage,
      tr,
    ],
  );

  const handleBulkChain = useCallback(
    (
      items: Array<{ filename: string; manifest: MediaManifest }> & {
        append?: boolean;
      },
    ) => {
      if (items.length === 0) return;
      pushHistoryBeforeMutation();

      const chapterHasAnyArtwork = orderedLinearNodes.some((sn) =>
        sn.layers.some((l) => l.content.type === "tiledImage"),
      );
      const baseExisting =
        chapterHasAnyArtwork && items.append ? orderedLinearNodes : [];
      const startOffset = baseExisting.length;
      const prefixLabel = isManhwa
        ? tr("Полоса", "Strip")
        : isComic
          ? tr("Кадр", "Panel")
          : tr("Стр.", "Page");

      const builtNodes: SceneNode[] = items.map((item, idx) => {
        const num = startOffset + idx + 1;
        const id = `page-${num}-${Math.random().toString(36).slice(2, 5)}`;
        return {
          id,
          title: `${prefixLabel} ${num.toString().padStart(2, "0")}`,
          kind: "scene",
          isTeaser: startOffset === 0 && idx === 0,
          editorPos: {
            x: 80 + ((num - 1) % 5) * 330,
            y: 90 + Math.floor((num - 1) / 5) * 250,
          },
          dimensions: {
            width: item.manifest.totalWidth,
            height: item.manifest.totalHeight,
          },
          layers: [
            {
              id: `art-${num}`,
              zIndex: 0,
              content: {
                type: "tiledImage",
                assetId: item.manifest.assetId,
                totalWidth: item.manifest.totalWidth,
                totalHeight: item.manifest.totalHeight,
                tiles: item.manifest.tiles,
                parallaxFactor: 0,
                objectFit: "cover",
              },
            },
          ],
          onEnterActions: [],
          viewportTriggers: [],
        };
      });

      const combined = [...baseExisting, ...builtNodes];

      commitLinearSequence(combined);
      setSelectedNodeId(builtNodes[0].id);

      if (detail && !detail.project.coverUrl) {
        const firstTile = items[0]?.manifest.tiles[0];
        const autoCoverUrl = firstTile
          ? pickBestUrl(firstTile, 800)
          : undefined;
        if (autoCoverUrl) {
          void updateProject(detail.project.slug, {
            coverUrl: autoCoverUrl,
            coverThumbhash: firstTile.thumbhash,
          })
            .then((updatedProj) => {
              setDetail((prev) =>
                prev ? { ...prev, project: updatedProj } : prev,
              );
            })
            .catch(() => {});
        }
      }

      if (!isLinearFormat) {
        window.setTimeout(() => fitView({ padding: 0.2, duration: 300 }), 80);
      }
      showMessage(
        "ok",
        tr(
          `Готово: добавлено ${builtNodes.length} ${isManhwa ? "полос" : isComic ? "кадров" : "страниц"}!`,
          `Done: added ${builtNodes.length} pages!`,
        ),
      );
    },
    [
      detail,
      orderedLinearNodes,
      isManhwa,
      isComic,
      isLinearFormat,
      pushHistoryBeforeMutation,
      commitLinearSequence,
      fitView,
      showMessage,
      tr,
    ],
  );

  const applyConfirmedFormatSwitch = (nextMode: RenderMode) => {
    pushHistoryBeforeMutation();
    if (
      nextMode === "mangaPagedRtl" ||
      nextMode === "comicPagedLtr" ||
      nextMode === "manhwaScroll"
    ) {
      commitLinearSequence(orderedLinearNodes, nextMode);
      showMessage(
        "ok",
        tr(
          `Режим главы изменён на «${renderModeLabelLocalized(nextMode, "ru")}» (отменить: Ctrl+Z).`,
          `Switched chapter mode to '${renderModeLabelLocalized(nextMode, "en")}' (Ctrl+Z to undo).`,
        ),
      );
    } else {
      setRenderMode(nextMode);
      window.setTimeout(() => fitView({ padding: 0.2, duration: 250 }), 60);
      showMessage(
        "ok",
        tr(
          `Режим главы изменён на «${renderModeLabelLocalized(nextMode, "ru")}» (отменить: Ctrl+Z).`,
          `Switched chapter mode to '${renderModeLabelLocalized(nextMode, "en")}' (Ctrl+Z to undo).`,
        ),
      );
    }
  };

  /**
   * Always ask for explicit confirmation before changing chapter builder format!
   */
  const handleSwitchFormat = (nextMode: RenderMode) => {
    if (nextMode === renderMode) return;
    setPendingFormatSwitch(nextMode);
  };

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target) return;
      const sourceScene = nodes.find((n) => n.id === conn.source)?.data
        .sceneNode;
      if (sourceScene?.kind === "ending") {
        showMessage(
          "err",
          tr(
            "Из сцены-финала нельзя вести переходы дальше.",
            "Ending scenes cannot have outgoing transitions.",
          ),
        );
        return;
      }
      pushHistoryBeforeMutation();
      const existingOut = storyEdges.filter((e) => e.from === conn.source);
      const isSourcePuzzle = sourceScene?.kind === "puzzle";
      const hasPuzzleSuccess = existingOut.some(
        (e) => e.trigger.type === "puzzleSuccess",
      );
      const makeChoice =
        !isSourcePuzzle &&
        (sourceScene?.kind === "choiceHub" || existingOut.length >= 1);

      const newEdge: StoryEdge = {
        id: `e-${Math.random().toString(36).slice(2, 7)}`,
        from: conn.source,
        to: conn.target,
        trigger: isSourcePuzzle
          ? hasPuzzleSuccess
            ? { type: "puzzleFailure" }
            : { type: "puzzleSuccess" }
          : makeChoice
            ? {
                type: "choice",
                label: `${tr("Вариант", "Option")} ${existingOut.length + 1}`,
              }
            : { type: "next" },
        actions: [],
        priority: 0,
      };
      setStoryEdges((eds) => [...eds, newEdge]);
      setSelectedEdgeId(newEdge.id);
      setSelectedNodeId(null);
      setRightOpen(true);
    },
    [nodes, storyEdges, pushHistoryBeforeMutation, tr],
  );

  const handleAutoLayout = useCallback(() => {
    pushHistoryBeforeMutation();
    const depthMap = new Map<string, number>();
    const queue: string[] = [];
    if (entryNodeId) {
      depthMap.set(entryNodeId, 0);
      queue.push(entryNodeId);
    }
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const d = depthMap.get(curr) ?? 0;
      for (const edge of storyEdges) {
        if (edge.from === curr && !depthMap.has(edge.to)) {
          depthMap.set(edge.to, d + 1);
          queue.push(edge.to);
        }
      }
    }

    const columns = new Map<number, string[]>();
    let maxCol = 0;
    for (const n of nodes) {
      const col = depthMap.get(n.id) ?? maxCol + 1;
      maxCol = Math.max(maxCol, col);
      const list = columns.get(col) ?? [];
      list.push(n.id);
      columns.set(col, list);
    }

    const nextPos = new Map<string, { x: number; y: number }>();
    for (const [col, ids] of columns.entries()) {
      ids.forEach((id, rowIdx) => {
        nextPos.set(id, {
          x: 80 + col * 340,
          y: 90 + rowIdx * 260,
        });
      });
    }

    setNodes((nds) =>
      nds.map((n) => {
        const p = nextPos.get(n.id) ?? n.position;
        return {
          ...n,
          position: p,
          data: {
            ...n.data,
            sceneNode: { ...n.data.sceneNode, editorPos: p },
          },
        };
      }),
    );
    window.setTimeout(() => fitView({ padding: 0.2, duration: 300 }), 40);
  }, [
    entryNodeId,
    storyEdges,
    nodes,
    pushHistoryBeforeMutation,
    setNodes,
    fitView,
  ]);

  const handleSave = useCallback(async () => {
    if (!detail || !chapter) return;
    if (!detail.viewer.canManage) {
      setAuthModalOpen(true);
      return;
    }
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    pendingSaveRef.current = null;
    setSaving(true);
    try {
      const saved = await saveChapterGraph(
        detail.project.slug,
        chapter.slug,
        latestGraphRef.current,
        false,
      );
      setChapter(saved);
      setAutosaveLabel(tr("Сохранено", "Saved"));
      showMessage("ok", tr("Глава сохранена.", "Chapter saved."));
    } catch (err) {
      showMessage(
        "err",
        err instanceof Error
          ? err.message
          : tr("Не удалось сохранить главу", "Failed to save chapter"),
      );
    } finally {
      setSaving(false);
    }
  }, [detail, chapter, setAuthModalOpen, showMessage, tr]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inInput =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSave();
        return;
      }

      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "c" &&
        !isLinearFormat
      ) {
        const multiSelected = nodes.filter((n) => n.selected);
        const targetFlowNodes =
          multiSelected.length > 0
            ? multiSelected
            : selectedNodeId
              ? nodes.filter((n) => n.id === selectedNodeId)
              : [];
        if (targetFlowNodes.length > 0) {
          e.preventDefault();
          const selIds = new Set(targetFlowNodes.map((n) => n.id));
          const copiedNodes = targetFlowNodes.map((n) =>
            structuredClone({
              ...n.data.sceneNode,
              editorPos: { x: n.position.x, y: n.position.y },
            }),
          );
          const copiedEdges = structuredClone(
            storyEdges.filter(
              (ed) => selIds.has(ed.from) && selIds.has(ed.to),
            ),
          );
          clipboardRef.current = { nodes: copiedNodes, edges: copiedEdges };
          showMessage(
            "ok",
            copiedNodes.length > 1
              ? tr(
                  `Скопирована ветка (${copiedNodes.length} сцен)`,
                  `Copied branch (${copiedNodes.length} scenes)`,
                )
              : tr(
                  `Скопирована сцена «${copiedNodes[0].title}»`,
                  `Copied scene '${copiedNodes[0].title}'`,
                ),
          );
        }
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "v" &&
        !isLinearFormat &&
        clipboardRef.current &&
        clipboardRef.current.nodes.length > 0
      ) {
        e.preventDefault();
        pushHistoryBeforeMutation();
        const idMap = new Map<string, string>();
        let nextNum = computeNextUniqueSceneNumber(nodes);
        const newFlowNodes: KomaFlowNode[] = clipboardRef.current.nodes.map(
          (orig) => {
            const freshId = `scene-${Math.random().toString(36).slice(2, 7)}`;
            idMap.set(orig.id, freshId);
            const pos = {
              x: orig.editorPos.x + 80,
              y: orig.editorPos.y + 80,
            };
            const clonedScene: SceneNode = {
              ...structuredClone(orig),
              id: freshId,
              title: `${orig.title.replace(/\s*\((копия|copy).*?\)$/i, "")} #${nextNum++}`,
              editorPos: pos,
            };
            return {
              id: freshId,
              type: "komaScene",
              position: pos,
              selected: true,
              data: {
                sceneNode: clonedScene,
                isEntry: false,
                outgoingChoicesCount: 0,
              },
            };
          },
        );
        const newEdges: StoryEdge[] = clipboardRef.current.edges
          .map((ed) => {
            const from = idMap.get(ed.from);
            const to = idMap.get(ed.to);
            if (!from || !to) return null;
            return {
              ...structuredClone(ed),
              id: `e-${Math.random().toString(36).slice(2, 7)}`,
              from,
              to,
            };
          })
          .filter((x): x is StoryEdge => x !== null);

        setNodes((nds) => [
          ...nds.map((n) => ({ ...n, selected: false })),
          ...newFlowNodes,
        ]);
        if (newEdges.length > 0) {
          setStoryEdges((eds) => [...eds, ...newEdges]);
        }
        if (newFlowNodes[0]) {
          setSelectedNodeId(newFlowNodes[0].id);
        }
        showMessage(
          "ok",
          tr(
            `Вставлено сцен: ${newFlowNodes.length}`,
            `Pasted scenes: ${newFlowNodes.length}`,
          ),
        );
      } else if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "d" &&
        selectedNodeId
      ) {
        e.preventDefault();
        duplicateSceneNode(selectedNodeId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    handleSave,
    handleUndo,
    handleRedo,
    duplicateSceneNode,
    selectedNodeId,
    isLinearFormat,
    nodes,
    storyEdges,
    pushHistoryBeforeMutation,
    setNodes,
    showMessage,
    tr,
  ]);

  const attachManifestToScene = useCallback(
    (nodeId: string, manifest: MediaManifest) => {
      updateSceneNode(nodeId, (sn) => {
        const prevArt = sn.layers.find((l) => l.content.type === "tiledImage");
        const preserveFit =
          prevArt?.content.type === "tiledImage" && prevArt.content.objectFit
            ? prevArt.content.objectFit
            : "cover";
        return {
          ...sn,
          dimensions: {
            width: manifest.totalWidth,
            height: manifest.totalHeight,
          },
          layers: [
            {
              id: `art-${manifest.assetId.slice(0, 6)}`,
              zIndex: 0,
              content: {
                type: "tiledImage",
                assetId: manifest.assetId,
                totalWidth: manifest.totalWidth,
                totalHeight: manifest.totalHeight,
                tiles: manifest.tiles,
                parallaxFactor: 0,
                objectFit: preserveFit,
              },
            },
            ...sn.layers.filter((l) => l.content.type !== "tiledImage"),
          ],
        };
      });
    },
    [updateSceneNode],
  );

  const handleUploadSceneArtwork = async (nodeId: string, file: File) => {
    if (!detail || !chapter) return;
    if (!detail.viewer.canManage) {
      setAuthModalOpen(true);
      return;
    }
    const targetChapterSlug = chapter.slug;
    setUploadingArt(true);
    try {
      const maxH = renderMode === "manhwaScroll" ? 1152 : 1600;
      const ev = await uploadMediaInstant(file, {
        projectId: detail.project.id,
        maxTileHeight: maxH,
        webpQuality: isManga && screentoneCrisp ? 92 : undefined,
      });
      if (!ev.manifest)
        throw new Error(
          tr("Не удалось обработать изображение", "Failed to process image"),
        );

      if (activeChapterSlugRef.current !== targetChapterSlug) {
        return;
      }

      const latestG = latestGraphRef.current;
      const latestIsLinear =
        latestG.renderMode === "mangaPagedRtl" ||
        latestG.renderMode === "comicPagedLtr" ||
        latestG.renderMode === "manhwaScroll";

      if (latestIsLinear) {
        const freshOrdered = computeOrderedNodes(
          graphToFlowNodes(latestG),
          latestG.edges,
          latestG.entryNodeId,
        );
        pushHistoryBeforeMutation();
        const manifest = ev.manifest;
        const updatedList = freshOrdered
          .map((sn) => {
            if (sn.id !== nodeId) return sn;
            const prevArt = sn.layers.find(
              (l) => l.content.type === "tiledImage",
            );
            const preserveFit =
              prevArt?.content.type === "tiledImage" &&
              prevArt.content.objectFit
                ? prevArt.content.objectFit
                : "cover";
            return {
              ...sn,
              dimensions: {
                width: manifest.totalWidth,
                height: manifest.totalHeight,
              },
              layers: [
                {
                  id: `art-${manifest.assetId.slice(0, 6)}`,
                  zIndex: 0,
                  content: {
                    type: "tiledImage" as const,
                    assetId: manifest.assetId,
                    totalWidth: manifest.totalWidth,
                    totalHeight: manifest.totalHeight,
                    tiles: manifest.tiles,
                    parallaxFactor: 0,
                    objectFit: preserveFit,
                  },
                },
                ...sn.layers.filter((l) => l.content.type !== "tiledImage"),
              ],
            };
          })
          .filter((sn) => {
            if (sn.id === nodeId) return true;
            const isStarterStub =
              (sn.id === "ending-1" || sn.id === "scene-1") &&
              freshOrdered.length === 2 &&
              !sn.layers.some(
                (l) =>
                  l.content.type === "tiledImage" ||
                  l.content.type === "dialogue",
              );
            return !isStarterStub;
          });
        commitLinearSequence(updatedList, latestG.renderMode);
      } else {
        attachManifestToScene(nodeId, ev.manifest);
      }

      if (!detail.project.coverUrl) {
        const firstTile = ev.manifest.tiles[0];
        const autoCoverUrl = firstTile
          ? pickBestUrl(firstTile, 800)
          : undefined;
        if (autoCoverUrl) {
          void updateProject(detail.project.slug, {
            coverUrl: autoCoverUrl,
            coverThumbhash: firstTile.thumbhash,
          })
            .then((updatedProj) => {
              setDetail((prev) =>
                prev ? { ...prev, project: updatedProj } : prev,
              );
            })
            .catch(() => {});
        }
      }

      showMessage("ok", tr("Иллюстрация загружена.", "Artwork uploaded."));
    } catch (err) {
      showMessage(
        "err",
        err instanceof Error
          ? err.message
          : tr("Ошибка загрузки иллюстрации", "Artwork upload failed"),
      );
    } finally {
      setUploadingArt(false);
    }
  };

  const extractPageNumberFromFilename = (name: string): number | null => {
    const stem = name.replace(/\.[^.]+$/, "");
    const m = stem.match(/(\d+)(?!.*\d)/);
    if (!m) return null;
    const n = parseInt(m[1], 10);
    return Number.isFinite(n) && n >= 1 ? n : null;
  };

  const handleQuickDropOrPickFiles = async (
    rawFiles: FileList | File[],
    mode: "ask" | "append" | "replaceMatched" = "ask",
  ) => {
    if (!detail) return;
    if (!detail.viewer.canManage) {
      setAuthModalOpen(true);
      return;
    }
    const collected: File[] = [];
    try {
      for (const f of Array.from(rawFiles)) {
        const low = f.name.toLowerCase();
        if (
          low.endsWith(".zip") ||
          low.endsWith(".cbz") ||
          f.type === "application/zip" ||
          f.type === "application/vnd.comicbook+zip"
        ) {
          const unzipped = await extractImagesFromZip(f);
          collected.push(...unzipped);
        } else if (
          !low.endsWith(".svg") &&
          (f.type.startsWith("image/") ||
            low.endsWith(".png") ||
            low.endsWith(".jpg") ||
            low.endsWith(".jpeg") ||
            low.endsWith(".webp"))
        ) {
          collected.push(f);
        }
      }
    } catch (err) {
      showMessage(
        "err",
        err instanceof Error
          ? err.message
          : tr("Не удалось распаковать ZIP/CBZ-архив", "Failed to unpack ZIP/CBZ archive"),
      );
      return;
    }

    const imageFiles = collected
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: "base",
        }),
      )
      .slice(0, 60);

    if (imageFiles.length === 0) {
      showMessage(
        "err",
        tr(
          "Выберите изображения (PNG, JPG, WebP) или архив .zip / .cbz со страницами.",
          "Select PNG, JPG, WebP images or a .zip / .cbz archive of pages.",
        ),
      );
      return;
    }

    // Smart batch replace detection: if chapter already has pages and incoming filenames match existing page numbers, ask author!
    const preCheckG = latestGraphRef.current;
    const preOrdered = computeOrderedNodes(
      graphToFlowNodes(preCheckG),
      preCheckG.edges,
      preCheckG.entryNodeId,
    );
    const hasArtAlready = preOrdered.some((sn) =>
      sn.layers.some((l) => l.content.type === "tiledImage"),
    );
    if (mode === "ask" && hasArtAlready && preOrdered.length > 0) {
      const matchedCount = imageFiles.filter((f) => {
        const num = extractPageNumberFromFilename(f.name);
        return num !== null && num >= 1 && num <= preOrdered.length;
      }).length;
      if (matchedCount > 0) {
        setPendingBatchReplace({ files: imageFiles, matchedCount });
        return;
      }
    }
    setPendingBatchReplace(null);

    const targetChapterSlug = chapter?.slug ?? null;
    setUploadingArt(true);
    setQuickBatchProgress({ done: 0, total: imageFiles.length });
    const maxH = renderMode === "manhwaScroll" ? 1152 : 1600;
    const uploadedItems: Array<{ filename: string; manifest: MediaManifest }> =
      [];

    try {
      for (let i = 0; i < imageFiles.length; i++) {
        if (activeChapterSlugRef.current !== targetChapterSlug) {
          return;
        }
        const ev = await uploadMediaInstant(imageFiles[i], {
          projectId: detail.project.id,
          maxTileHeight: maxH,
          webpQuality: isManga && screentoneCrisp ? 92 : undefined,
          autoTrim: (isManga || isComic) && mangaAutoTrim,
          autoLevels: (isManga || isComic) && mangaAutoLevels,
        });
        if (ev.manifest) {
          uploadedItems.push({
            filename: imageFiles[i].name,
            manifest: ev.manifest,
          });
        }
        setQuickBatchProgress({ done: i + 1, total: imageFiles.length });
      }

      if (activeChapterSlugRef.current !== targetChapterSlug) {
        return;
      }

      if (uploadedItems.length === 0) {
        throw new Error(
          tr("Не удалось обработать файлы.", "Failed to process files."),
        );
      }

      const latestG = latestGraphRef.current;
      const freshOrdered = computeOrderedNodes(
        graphToFlowNodes(latestG),
        latestG.edges,
        latestG.entryNodeId,
      );

      pushHistoryBeforeMutation();

      // Mode: Replace existing pages in-place by page number (preserving Guided View frames, achievements, BGM & choices!)
      if (mode === "replaceMatched") {
        const updated = [...freshOrdered];
        const extras: Array<{ filename: string; manifest: MediaManifest }> = [];
        let replacedCnt = 0;
        for (const item of uploadedItems) {
          const num = extractPageNumberFromFilename(item.filename);
          if (num !== null && num >= 1 && num <= updated.length) {
            const targetIdx = num - 1;
            const prevNode = updated[targetIdx];
            const prevArt = prevNode.layers.find(
              (l) => l.content.type === "tiledImage",
            );
            const newArtLayer: Layer = {
              id: prevArt?.id ?? `bg-${item.manifest.assetId.slice(0, 6)}`,
              zIndex: prevArt?.zIndex ?? 0,
              content: {
                type: "tiledImage",
                assetId: item.manifest.assetId,
                totalWidth: item.manifest.totalWidth,
                totalHeight: item.manifest.totalHeight,
                tiles: item.manifest.tiles,
                parallaxFactor: 0,
                objectFit:
                  prevArt?.content.type === "tiledImage"
                    ? prevArt.content.objectFit
                    : "contain",
              },
            };
            updated[targetIdx] = {
              ...prevNode,
              dimensions: {
                width: item.manifest.totalWidth,
                height: item.manifest.totalHeight,
              },
              layers: [
                newArtLayer,
                ...prevNode.layers.filter((l) => l.content.type !== "tiledImage"),
              ],
            };
            replacedCnt++;
          } else {
            extras.push(item);
          }
        }
        const prefixLabel = isManhwa
          ? tr("Полоса", "Strip")
          : isComic
            ? tr("Кадр", "Panel")
            : tr("Стр.", "Page");
        const appended: SceneNode[] = extras.map((item, idx) => {
          const num = updated.length + idx + 1;
          return {
            id: `${isManga ? "page" : "strip"}-${num}-${Math.random().toString(36).slice(2, 5)}`,
            title: `${prefixLabel} ${num.toString().padStart(2, "0")}`,
            kind: "scene",
            editorPos: { x: 80, y: 90 },
            dimensions: {
              width: item.manifest.totalWidth,
              height: item.manifest.totalHeight,
            },
            layers: [
              {
                id: `bg-${item.manifest.assetId.slice(0, 6)}`,
                zIndex: 0,
                content: {
                  type: "tiledImage",
                  assetId: item.manifest.assetId,
                  totalWidth: item.manifest.totalWidth,
                  totalHeight: item.manifest.totalHeight,
                  tiles: item.manifest.tiles,
                  parallaxFactor: 0,
                  objectFit: "contain",
                },
              },
            ],
            onEnterActions: [],
            viewportTriggers: [],
          };
        });
        commitLinearSequence([...updated, ...appended]);
        showMessage(
          "ok",
          tr(
            `Обновлено страниц на месте: ${replacedCnt} (рамки Guided View и ачивки сохранены)!`,
            `Replaced ${replacedCnt} page(s) in-place (Guided View & awards preserved)!`,
          ),
        );
        return;
      }

      const chapterHasAnyArtwork = freshOrdered.some((sn) =>
        sn.layers.some((l) => l.content.type === "tiledImage"),
      );
      const baseExisting = chapterHasAnyArtwork ? freshOrdered : [];
      const prefixLabel = isManhwa
        ? tr("Полоса", "Strip")
        : isComic
          ? tr("Кадр", "Panel")
          : tr("Стр.", "Page");

      const newNodes: SceneNode[] = uploadedItems.map((item, idx) => {
        const num = baseExisting.length + idx + 1;
        const id = `${isManga ? "page" : "strip"}-${num}-${Math.random().toString(36).slice(2, 5)}`;
        return {
          id,
          title: `${prefixLabel} ${num.toString().padStart(2, "0")}`,
          kind: "scene",
          isTeaser: baseExisting.length === 0 && idx === 0,
          editorPos: { x: 80, y: 90 },
          dimensions: {
            width: item.manifest.totalWidth,
            height: item.manifest.totalHeight,
          },
          layers: [
            {
              id: `art-${num}`,
              zIndex: 0,
              content: {
                type: "tiledImage",
                assetId: item.manifest.assetId,
                totalWidth: item.manifest.totalWidth,
                totalHeight: item.manifest.totalHeight,
                tiles: item.manifest.tiles,
                parallaxFactor: 0,
                objectFit: "cover",
              },
            },
          ],
          onEnterActions: [],
          viewportTriggers: [],
        };
      });

      commitLinearSequence([...baseExisting, ...newNodes]);
      setSelectedNodeId(newNodes[0].id);

      if (!detail.project.coverUrl) {
        const firstTile = uploadedItems[0].manifest.tiles[0];
        const autoCoverUrl = firstTile
          ? pickBestUrl(firstTile, 800)
          : undefined;
        if (autoCoverUrl) {
          try {
            const updatedProj = await updateProject(detail.project.slug, {
              coverUrl: autoCoverUrl,
              coverThumbhash: firstTile.thumbhash,
            });
            setDetail((prev) =>
              prev ? { ...prev, project: updatedProj } : prev,
            );
          } catch {
            // non-fatal
          }
        }
      }

      showMessage(
        "ok",
        tr(
          `Готово: добавлено ${uploadedItems.length} ${isManhwa ? "полос" : isComic ? "кадров" : "стр."}!`,
          `Added ${uploadedItems.length} pages!`,
        ),
      );
    } catch (err) {
      showMessage(
        "err",
        err instanceof Error
          ? err.message
          : tr("Ошибка пакетной загрузки", "Batch upload failed"),
      );
    } finally {
      setUploadingArt(false);
      setQuickBatchProgress(null);
    }
  };

  const handleUploadDirectAudio = async (
    nodeId: string,
    file: File,
    channel: AudioChannel = "bgm",
  ) => {
    if (!detail || !allowAudio) return;
    if (!detail.viewer.canManage) {
      setAuthModalOpen(true);
      return;
    }
    try {
      const created = await uploadAudioAsset(file, detail.project.id);
      if (created.audioUrl) {
        updateSceneNode(nodeId, (sn) => ({
          ...sn,
          layers: [
            ...sn.layers.filter(
              (l) =>
                l.content.type !== "audio" || l.content.channel !== channel,
            ),
            {
              id: `aud-${channel}-${Math.random().toString(36).slice(2, 6)}`,
              zIndex: 1,
              content: {
                type: "audio",
                url: created.audioUrl!,
                channel,
                volume: channel === "sfx" ? 0.75 : 0.65,
                crossfadeMs: channel === "sfx" ? 0 : 800,
                loopTrack: channel !== "sfx",
                action: "play",
                startSec: 0,
              },
            },
          ],
        }));
        const label =
          channel === "bgm"
            ? tr("Музыка (BGM)", "Music (BGM)")
            : channel === "ambient"
              ? tr("Атмосфера (Эмбиент)", "Ambient")
              : tr("Звуковой эффект (SFX)", "Sound effect (SFX)");
        showMessage("ok", `${label} ${tr("прикреплена.", "attached.")}`);
      }
    } catch (err) {
      showMessage(
        "err",
        err instanceof Error
          ? err.message
          : tr("Ошибка загрузки аудио", "Audio upload failed"),
      );
    }
  };

  const handleUploadAchievementIcon = async (
    file: File,
  ): Promise<string | undefined> => {
    if (!detail) return undefined;
    if (!detail.viewer.canManage) {
      setAuthModalOpen(true);
      return undefined;
    }
    const ev = await uploadMediaInstant(file, {
      projectId: detail.project.id,
      maxTileHeight: 400,
    });
    const tile = ev.manifest?.tiles[0];
    const url = tile ? pickBestUrl(tile, 480) : undefined;
    if (url) {
      showMessage(
        "ok",
        tr("Своя иконка достижения загружена.", "Custom award icon uploaded."),
      );
    }
    return url;
  };

  const handleUploadSpriteOrFramePng = async (
    file: File,
    toastLabel = tr("PNG-спрайт персонажа загружен.", "PNG sprite uploaded."),
  ): Promise<string | undefined> => {
    if (!detail) return undefined;
    if (!detail.viewer.canManage) {
      setAuthModalOpen(true);
      return undefined;
    }
    const ev = await uploadMediaInstant(file, {
      projectId: detail.project.id,
      maxTileHeight: 1400,
    });
    const tile = ev.manifest?.tiles[0];
    const url = tile ? pickBestUrl(tile, 1280) : undefined;
    if (url) {
      showMessage("ok", toastLabel);
    }
    return url;
  };

  const handleUploadCustomFont = async (
    file: File,
  ): Promise<{ url: string; name: string } | undefined> => {
    if (!detail) return undefined;
    if (!detail.viewer.canManage) {
      setAuthModalOpen(true);
      return undefined;
    }
    try {
      const created = await uploadFontAsset(file, detail.project.id);
      if (created.audioUrl) {
        const cleanName = file.name.replace(/\.(ttf|otf|woff2?)$/i, "");
        showMessage(
          "ok",
          tr(
            `Шрифт «${cleanName}» загружен для новеллы!`,
            `Custom font '${cleanName}' uploaded!`,
          ),
        );
        return { url: created.audioUrl, name: cleanName };
      }
    } catch (err) {
      showMessage(
        "err",
        err instanceof Error
          ? err.message
          : tr("Ошибка загрузки шрифта", "Font upload failed"),
      );
    }
    return undefined;
  };

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId)?.data.sceneNode ?? null,
    [nodes, selectedNodeId],
  );

  const selectedLinearIndex = useMemo(() => {
    if (!selectedNodeId) return 0;
    const idx = orderedLinearNodes.findIndex((n) => n.id === selectedNodeId);
    return idx >= 0 ? idx : 0;
  }, [orderedLinearNodes, selectedNodeId]);

  const selectedEdge = useMemo(
    () => storyEdges.find((e) => e.id === selectedEdgeId) ?? null,
    [storyEdges, selectedEdgeId],
  );

  const availableGroups = useMemo(() => {
    const s = new Set<string>();
    for (const n of nodes) {
      if (n.data.sceneNode.group) s.add(n.data.sceneNode.group);
    }
    return Array.from(s);
  }, [nodes]);

  const sidebarItems = useMemo(() => {
    const baseList = isLinearFormat
      ? orderedLinearNodes
      : nodes.map((n) => n.data.sceneNode);
    const q = sceneQuery.trim().toLowerCase();
    return baseList.filter((sn) => {
      if (!isLinearFormat && groupFilter !== "all" && sn.group !== groupFilter) {
        return false;
      }
      if (!q) return true;
      const dlgText = sn.layers
        .map((l) => (l.content.type === "dialogue" ? l.content.text : ""))
        .join(" ");
      return `${sn.title} ${sn.group ?? ""} ${dlgText}`
        .toLowerCase()
        .includes(q);
    });
  }, [isLinearFormat, orderedLinearNodes, nodes, sceneQuery, groupFilter]);

  const focusScene = (nodeId: string, openMobileInspector = false) => {
    setSelectedNodeId(nodeId);
    setSelectedEdgeId(null);
    setRightOpen(true);
    if (openMobileInspector) {
      setMobilePane("inspector");
    }
    if (!isLinearFormat && nonlinearView === "graph") {
      const target = nodes.find((n) => n.id === nodeId);
      if (target) {
        setCenter(target.position.x + 128, target.position.y + 90, {
          zoom: 1,
          duration: 280,
        });
      }
    }
  };

  const selectAdjacentNode = (delta: -1 | 1) => {
    const list = isLinearFormat
      ? orderedLinearNodes
      : nodes.map((n) => n.data.sceneNode);
    if (list.length === 0) return;
    const idx = list.findIndex((n) => n.id === selectedNodeId);
    const nextIdx = idx + delta;
    if (nextIdx >= 0 && nextIdx < list.length) {
      setSelectedNodeId(list[nextIdx].id);
      setSelectedEdgeId(null);
    }
  };

  const errorDiagnostics = useMemo(
    () =>
      (report?.diagnostics ?? []).filter(
        (d) => d.severity === "error" || d.severity === "warning",
      ),
    [report],
  );

  const hasAnyLinearArt = useMemo(
    () =>
      orderedLinearNodes.some((sn) =>
        sn.layers.some((l) => l.content.type === "tiledImage"),
      ),
    [orderedLinearNodes],
  );

  const chapterHasPublishableArt = useMemo(() => {
    if (renderMode === "lightNovel" || renderMode === "visualNovel") {
      return nodes.some(
        (n) =>
          (n.data.sceneNode.sprites?.length ?? 0) > 0 ||
          Boolean(n.data.sceneNode.animatedLoopUrl) ||
          n.data.sceneNode.layers.some(
            (l) =>
              l.content.type === "tiledImage" ||
              (l.content.type === "proseHeading" &&
                l.content.text.trim().length > 0) ||
              (l.content.type === "systemBox" &&
                l.content.text.trim().length > 0) ||
              (l.content.type === "portraitQuote" &&
                l.content.text.trim().length > 0) ||
              (l.content.type === "chatThread" &&
                l.content.messages.some((m) => m.text.trim().length > 0)) ||
              (l.content.type === "dialogue" &&
                l.content.text.trim().length > 0 &&
                l.content.text.trim() !== "Введите реплику..." &&
                l.content.text.trim() !== "Type dialogue..." &&
                l.content.text.trim() !== "Финал сюжетной ветки." &&
                l.content.text.trim() !== "End of story branch." &&
                l.content.text.trim() !== "Начните писать текст главы..." &&
                l.content.text.trim() !== "Start writing chapter text..."),
          ),
      );
    }
    return nodes.some(
      (n) =>
        (n.data.sceneNode.sprites?.length ?? 0) > 0 ||
        Boolean(n.data.sceneNode.animatedLoopUrl) ||
        n.data.sceneNode.layers.some((l) => l.content.type === "tiledImage"),
    );
  }, [nodes, renderMode]);

  const emptyNodes = useMemo(() => {
    if (renderMode === "lightNovel") {
      return [];
    }
    const sourceList = isLinearFormat
      ? orderedLinearNodes
      : nodes.map((n) => n.data.sceneNode);
    return sourceList.filter((sn) => {
      const hasArt = sn.layers.some((l) => l.content.type === "tiledImage");
      const hasSpacerOrLoop =
        (sn.spacerHeightPx ?? 0) > 0 || Boolean(sn.animatedLoopUrl);
      if (isLinearFormat) {
        return !hasArt && !hasSpacerOrLoop;
      }
      if (sn.kind === "ending" && renderMode === "visualNovel") {
        return false;
      }
      const hasSprites = (sn.sprites?.length ?? 0) > 0;
      const hasPuzzle = sn.kind === "puzzle" && Boolean(sn.puzzle);
      if (hasArt || hasSprites || hasPuzzle || hasSpacerOrLoop) return false;
      const dlgs = sn.layers.filter((l) => l.content.type === "dialogue");
      if (dlgs.length === 0) return true;
      return dlgs.every((d) => {
        if (d.content.type !== "dialogue") return true;
        const txt = d.content.text.trim();
        return (
          txt === "" ||
          txt === "Финал сюжетной ветки." ||
          txt === "End of story branch." ||
          txt === "Введите реплику..." ||
          txt === "Type dialogue..." ||
          txt === "Введите следующую реплику..." ||
          txt === "Type next dialogue line..." ||
          txt === "Начните писать текст главы..." ||
          txt === "Start writing chapter text..."
        );
      });
    });
  }, [isLinearFormat, orderedLinearNodes, nodes, renderMode]);

  const isReadyToPublish =
    chapterHasPublishableArt &&
    emptyNodes.length === 0 &&
    Boolean(report?.isValid);

  const handlePublish = async () => {
    if (!detail || !chapter) return;
    if (!detail.viewer.canManage) {
      setAuthModalOpen(true);
      return;
    }
    if (!chapterHasPublishableArt) {
      showMessage(
        "err",
        tr(
          "Загрузите хотя бы одну страницу или иллюстрацию перед публикацией главы.",
          "Upload at least one page or illustration before publishing.",
        ),
      );
      return;
    }
    if (emptyNodes.length > 0) {
      showMessage(
        "err",
        tr(
          `В главе остались пустые кадры или заглушки (${emptyNodes.length} шт.). Заполните их или удалите.`,
          `Chapter still has ${emptyNodes.length} empty placeholder(s). Fill or delete them first.`,
        ),
      );
      return;
    }
    if (autosaveTimerRef.current) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    pendingSaveRef.current = null;
    setPublishing(true);
    try {
      await saveChapterGraph(
        detail.project.slug,
        chapter.slug,
        latestGraphRef.current,
        false,
      );
      const pub = await publishChapter(detail.project.slug, chapter.slug);
      setChapter(pub);
      setDetail((prev) =>
        prev
          ? { ...prev, project: { ...prev.project, isPublished: true } }
          : prev,
      );
      setAutosaveLabel(tr("Опубликовано", "Published"));
      showMessage(
        "ok",
        tr(
          "Глава опубликована, тайтл теперь виден читателям в каталоге!",
          "Chapter published! Your title is now live in the catalog.",
        ),
      );
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 422) {
        showMessage(
          "err",
          tr(
            "Исправьте незакрытые ветки перед публикацией.",
            "Fix open dead-end branches before publishing.",
          ),
        );
      } else {
        showMessage(
          "err",
          err instanceof Error
            ? err.message
            : tr("Ошибка публикации", "Publish failed"),
        );
      }
    } finally {
      setPublishing(false);
    }
  };

  const handleSplitSpreadPage = async (nodeId: string) => {
    if (!detail) return;
    const latestG = latestGraphRef.current;
    const freshOrdered = computeOrderedNodes(
      graphToFlowNodes(latestG),
      latestG.edges,
      latestG.entryNodeId,
    );
    const idx = freshOrdered.findIndex((n) => n.id === nodeId);
    if (idx < 0) return;
    const target = freshOrdered[idx];
    const art = target.layers.find((l) => l.content.type === "tiledImage");
    if (!art || art.content.type !== "tiledImage" || !art.content.tiles[0]) {
      return;
    }
    const srcUrl = pickBestUrl(art.content.tiles[0], 1920);
    if (!srcUrl) return;
    setUploadingArt(true);
    try {
      const [firstFile, secondFile] = await splitSpreadImageIntoHalves(
        srcUrl,
        isManga,
        `page_${idx + 1}`,
      );
      const [ev1, ev2] = await Promise.all([
        uploadMediaInstant(firstFile, {
          projectId: detail.project.id,
          maxTileHeight: 1600,
          webpQuality: isManga && screentoneCrisp ? 92 : undefined,
        }),
        uploadMediaInstant(secondFile, {
          projectId: detail.project.id,
          maxTileHeight: 1600,
          webpQuality: isManga && screentoneCrisp ? 92 : undefined,
        }),
      ]);
      if (!ev1.manifest || !ev2.manifest) return;
      const makePage = (m: MediaManifest, suffix: string, base: SceneNode): SceneNode => ({
        ...base,
        id: `${base.id}-${suffix}-${Math.random().toString(36).slice(2, 4)}`,
        title: `${base.title} (${suffix})`,
        dimensions: { width: m.totalWidth, height: m.totalHeight },
        layers: [
          {
            id: `bg-${m.assetId.slice(0, 6)}`,
            zIndex: 0,
            content: {
              type: "tiledImage",
              assetId: m.assetId,
              totalWidth: m.totalWidth,
              totalHeight: m.totalHeight,
              tiles: m.tiles,
              parallaxFactor: 0,
              objectFit: "contain",
            },
          },
        ],
      });
      const p1 = makePage(ev1.manifest, "1", target);
      const p2 = makePage(ev2.manifest, "2", target);
      const nextList = [
        ...freshOrdered.slice(0, idx),
        p1,
        p2,
        ...freshOrdered.slice(idx + 1),
      ];
      pushHistoryBeforeMutation();
      commitLinearSequence(nextList);
      setSelectedNodeId(p1.id);
      showMessage(
        "ok",
        tr(
          "Разворот разрезан на 2 страницы в порядке чтения!",
          "Spread split into 2 pages in reading order!",
        ),
      );
    } catch (err) {
      showMessage(
        "err",
        err instanceof Error
          ? err.message
          : tr("Не удалось разрезать страницу.", "Failed to split page."),
      );
    } finally {
      setUploadingArt(false);
    }
  };

  const handleMergeWithNextPage = async (nodeId: string) => {
    if (!detail) return;
    const latestG = latestGraphRef.current;
    const freshOrdered = computeOrderedNodes(
      graphToFlowNodes(latestG),
      latestG.edges,
      latestG.entryNodeId,
    );
    const idx = freshOrdered.findIndex((n) => n.id === nodeId);
    if (idx < 0 || idx >= freshOrdered.length - 1) return;
    const n1 = freshOrdered[idx];
    const n2 = freshOrdered[idx + 1];
    const art1 = n1.layers.find((l) => l.content.type === "tiledImage");
    const art2 = n2.layers.find((l) => l.content.type === "tiledImage");
    if (
      !art1 ||
      art1.content.type !== "tiledImage" ||
      !art1.content.tiles[0] ||
      !art2 ||
      art2.content.type !== "tiledImage" ||
      !art2.content.tiles[0]
    ) {
      showMessage(
        "err",
        tr(
          "На обеих страницах должны быть загружены изображения.",
          "Both adjacent pages need artwork to merge.",
        ),
      );
      return;
    }
    const u1 = pickBestUrl(art1.content.tiles[0], 1920);
    const u2 = pickBestUrl(art2.content.tiles[0], 1920);
    if (!u1 || !u2) return;
    setUploadingArt(true);
    try {
      const mergedFile = await mergeTwoPagesIntoSpread(
        u1,
        u2,
        isManga,
        `spread_${idx + 1}_${idx + 2}.webp`,
      );
      const ev = await uploadMediaInstant(mergedFile, {
        projectId: detail.project.id,
        maxTileHeight: 1600,
        webpQuality: isManga && screentoneCrisp ? 92 : undefined,
      });
      if (!ev.manifest) return;
      const m = ev.manifest;
      const mergedNode: SceneNode = {
        ...n1,
        title: `${n1.title} + ${n2.title}`,
        dimensions: { width: m.totalWidth, height: m.totalHeight },
        layers: [
          {
            id: `bg-${m.assetId.slice(0, 6)}`,
            zIndex: 0,
            content: {
              type: "tiledImage",
              assetId: m.assetId,
              totalWidth: m.totalWidth,
              totalHeight: m.totalHeight,
              tiles: m.tiles,
              parallaxFactor: 0,
              objectFit: "spread",
            },
          },
          ...n1.layers.filter((l) => l.content.type !== "tiledImage"),
        ],
      };
      const nextList = [
        ...freshOrdered.slice(0, idx),
        mergedNode,
        ...freshOrdered.slice(idx + 2),
      ];
      pushHistoryBeforeMutation();
      commitLinearSequence(nextList);
      setSelectedNodeId(mergedNode.id);
      showMessage(
        "ok",
        tr("Две страницы склеены в единый разворот!", "Merged 2 pages into a single spread!"),
      );
    } catch (err) {
      showMessage(
        "err",
        err instanceof Error
          ? err.message
          : tr("Не удалось склеить страницы.", "Failed to merge pages."),
      );
    } finally {
      setUploadingArt(false);
    }
  };

  const openShareToFeed = useCallback(() => {
    const active = selectedNode ?? nodes[0]?.data.sceneNode ?? null;
    const selectedText =
      typeof window !== "undefined"
        ? (window.getSelection()?.toString() ?? "").trim()
        : "";
    let excerpt = selectedText;
    let imgUrl: string | null = null;
    if (active) {
      const art = active.layers.find((l) => l.content.type === "tiledImage");
      if (art && art.content.type === "tiledImage" && art.content.tiles[0]) {
        imgUrl = pickBestUrl(art.content.tiles[0], 1280) || null;
      }
      if (!excerpt) {
        if (active.teaserCaption?.trim()) {
          excerpt = active.teaserCaption.trim();
        } else {
          for (const l of active.layers) {
            if (l.content.type === "dialogue" && l.content.text.trim()) {
              excerpt = l.content.text.trim();
              break;
            }
            if (l.content.type === "portraitQuote" && l.content.text.trim()) {
              excerpt = l.content.speaker
                ? `${l.content.speaker}: «${l.content.text.trim()}»`
                : l.content.text.trim();
              break;
            }
            if (l.content.type === "chatThread" && l.content.messages.length > 0) {
              excerpt = l.content.messages
                .filter((m) => m.text.trim())
                .slice(0, 3)
                .map((m) => `${m.sender || "Чат"}: ${m.text.trim()}`)
                .join("\n");
              break;
            }
            if (l.content.type === "systemBox" && l.content.text.trim()) {
              excerpt = `${l.content.title || "[СИСТЕМА]"}\n${l.content.text.trim()}`;
              break;
            }
          }
        }
      }
    }
    setShareFeedSeed({
      excerpt: excerpt.slice(0, 420),
      imageUrl: imgUrl,
    });
    setShareFeedOpen(true);
  }, [selectedNode, nodes]);

  const handleChangeActiveChapterVolume = useCallback(
    async (volumeNumber: number) => {
      if (!detail || !chapter || !canManage) return;
      try {
        await patchChapterApi(detail.project.slug, chapter.slug, {
          volumeNumber,
        });
        setChapter((prev) => (prev ? { ...prev, volumeNumber } : prev));
        setDetail((prev) =>
          prev
            ? {
                ...prev,
                chapters: prev.chapters.map((c) =>
                  c.slug === chapter.slug ? { ...c, volumeNumber } : c,
                ),
              }
            : prev,
        );
        showMessage(
          "ok",
          tr(
            `Глава перенесена в Том ${volumeNumber}.`,
            `Moved chapter to Volume ${volumeNumber}.`,
          ),
        );
      } catch (err) {
        showMessage(
          "err",
          err instanceof Error
            ? err.message
            : tr("Не удалось сменить том.", "Failed to update volume."),
        );
      }
    },
    [detail, chapter, canManage, showMessage, tr],
  );

  const quickCreateVariable = useCallback(
    (rawKey: string, initial: StateValue, description: string) => {
      const clean = rawKey.trim().replace(/[^\p{L}\p{N}_]/gu, "_");
      if (!clean) return;
      if (Object.prototype.hasOwnProperty.call(variables, clean)) {
        showMessage(
          "err",
          tr(
            `Переменная «${clean}» уже существует.`,
            `Variable '${clean}' already exists.`,
          ),
        );
        return;
      }
      pushHistoryBeforeMutation();
      setVariables((prev) => ({
        ...prev,
        [clean]: { initial, description },
      }));
      showMessage(
        "ok",
        tr(
          `Добавлена переменная «${clean}»!`,
          `Added story variable '${clean}'!`,
        ),
      );
    },
    [variables, pushHistoryBeforeMutation, showMessage, tr],
  );

  // Count variable references across edges & scenes for Scratch clarity
  const variableUsageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const e of storyEdges) {
      if (e.condition?.type === "compare") {
        counts[e.condition.var] = (counts[e.condition.var] ?? 0) + 1;
      }
      for (const a of e.actions) {
        counts[a.var] = (counts[a.var] ?? 0) + 1;
      }
    }
    for (const fn of nodes) {
      for (const a of fn.data.sceneNode.onEnterActions ?? []) {
        counts[a.var] = (counts[a.var] ?? 0) + 1;
      }
      for (const l of fn.data.sceneNode.layers) {
        if (l.visibleIf?.type === "compare") {
          counts[l.visibleIf.var] = (counts[l.visibleIf.var] ?? 0) + 1;
        }
      }
    }
    return counts;
  }, [storyEdges, nodes]);

  if (loading) {
    return (
      <div className="h-dvh w-screen flex items-center justify-center bg-[var(--koma-bg)] text-sm text-[var(--koma-text-muted)]">
        {tr("Загрузка конструктора...", "Loading Studio...")}
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="h-dvh w-screen flex flex-col items-center justify-center gap-4 bg-[var(--koma-bg)] p-6 text-center text-[var(--koma-text)]">
        <AlertCircle className="h-9 w-9 text-rose-400" />
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold">
            {tr("Произведение не найдено", "Title not found")}
          </h1>
          <p className="max-w-md text-xs text-[var(--koma-text-muted)]">
            {tr(
              "Проверьте адрес ссылки или откройте нужный проект через кабинет автора.",
              "Check the URL or open your project from the Author Hub.",
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/author">
            <Button size="sm" variant="plate">
              {tr("Кабинет автора", "Author Hub")}
            </Button>
          </Link>
          <Link to="/">
            <Button size="sm" variant="outline">
              {tr("На главную", "Home")}
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const humanDiagMap =
    locale === "en" ? HUMAN_DIAGNOSTICS_EN : HUMAN_DIAGNOSTICS_RU;

  const renderChapterAndLogicSidebarContent = () => (
    <div className="divide-y divide-[var(--koma-border)] text-xs">
      {/* Format Selector with Explicit Switch Confirmation */}
      <div className="p-3.5 space-y-2">
        <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--koma-text-muted)]">
          {tr("Режим конструктора главы", "Chapter builder mode")}
        </div>
        <select
          value={renderMode}
          disabled={isBusyUploading}
          onChange={(e) => handleSwitchFormat(e.target.value as RenderMode)}
          className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs font-semibold disabled:opacity-50"
        >
          {(Object.keys(RENDER_MODE_FULL_LABELS) as RenderMode[]).map((k) => (
            <option key={k} value={k}>
              {renderModeLabelLocalized(k, locale)}
            </option>
          ))}
        </select>
        <p className="text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
          {isManga
            ? tr(
                "Классическая и веб-манга: чтение справа налево, парные развороты 2–3 и перетаскивание страниц мышью.",
                "Manga: right-to-left reading, paired spreads, and mouse drag-and-drop page ordering.",
              )
            : isComic
              ? tr(
                  "Комикс и стрипы: чтение слева направо, свайп-карусель 1:1 / 4:5 и Guided View по кадрам.",
                  "Comics & strips: left-to-right reading, swipe carousel, and Guided View panels.",
                )
              : isManhwa
                ? tr(
                    "Вертикальный вебтун: умная авто-нарезка до 85 000 px по пустым полям, блоки-«воздух», звук на скролле и экспорт в Webtoon / Tapas.",
                    "Vertical webtoon: smart gutter auto-slicing up to 85,000px, air spacers, scroll BGM, and Webtoon / Tapas export.",
                  )
                : isLightNovel
                  ? tr(
                      "Ранобэ и текстовая новелла: книжный редактор глав с томами, автотипографом, портретными репликами, чатами и экспортом в ZIP / DOCX / EPUB / FB2.",
                      "Light novel & prose: clean chapter & volume book editor with auto-typographer, portrait quotes, chats, and ZIP / DOCX / EPUB / FB2 export.",
                    )
                  : renderMode === "hybridComic"
                  ? tr(
                      "Интерактивный комикс: кликабельные хотспоты прямо на рисунке, облачка и развилки.",
                      "Interactive comic: clickable hotspots, vector speech bubbles, and branching.",
                    )
                  : tr(
                      "Визуальная новелла: холст 16:9 (до 20 спрайтов), таймлайн в стиле Adobe, свой шрифт и блоки логики.",
                      "Visual novel: 16:9 stage (up to 20 sprites), Adobe-style timeline, custom font, and visual logic blocks.",
                    )}
        </p>
      </div>

      {/* ====================================================================
          LIGHT NOVEL SIDEBAR: VOLUMES & CHAPTERS + CHARACTERS + GLOSSARY
          (ZERO VN tools: no episodes, no bubble styling, no Scratch variables)
          ==================================================================== */}
      {isLightNovel ? (
        <>
          <div className="p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--koma-text-muted)]">
              <span>
                {tr("Тома и главы", "Volumes & Chapters")} (
                {detail?.chapters.length ?? 0})
              </span>
              {canManage && detail && (
                <button
                  type="button"
                  disabled={isBusyUploading}
                  onClick={async () => {
                    const nextNum = detail.chapters.length + 1;
                    const created = await createChapter(detail.project.slug, {
                      title: `${tr("Глава", "Chapter")} ${nextNum}`,
                      volumeNumber: chapter?.volumeNumber ?? 1,
                    });
                    const refreshed = await fetchProject(detail.project.slug);
                    setDetail(refreshed);
                    setSearchParams({ chapter: created.slug });
                  }}
                  className="text-[var(--koma-accent)] hover:underline cursor-pointer disabled:opacity-50"
                >
                  {tr("+ Глава", "+ Chapter")}
                </button>
              )}
            </div>

            <div className="space-y-1 max-h-60 overflow-y-auto">
              {(() => {
                const sorted = [...(detail?.chapters ?? [])].sort(
                  (a, b) =>
                    (a.volumeNumber ?? 1) - (b.volumeNumber ?? 1) ||
                    a.chapterNumber - b.chapterNumber,
                );
                let prevVol: number | null = null;
                return sorted.map((ch) => {
                  const vol = ch.volumeNumber ?? 1;
                  const showVol = vol !== prevVol;
                  prevVol = vol;
                  const active = ch.slug === chapter?.slug;
                  return (
                    <div key={ch.id} className="space-y-0.5">
                      {showVol && (
                        <div className="px-2 pt-1.5 pb-0.5 font-mono-tech text-[10px] font-bold uppercase tracking-wider text-[var(--koma-accent)]">
                          {tr(`Том ${vol}`, `Volume ${vol}`)}
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={isBusyUploading}
                        onClick={() => setSearchParams({ chapter: ch.slug })}
                        className={`flex w-full items-center justify-between gap-1.5 rounded-md px-2 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                          active
                            ? "bg-[var(--koma-surface-elevated)] font-semibold text-[var(--koma-text)]"
                            : "text-[var(--koma-text-muted)] hover:bg-[var(--koma-bg)] hover:text-[var(--koma-text)]"
                        }`}
                      >
                        <span className="truncate">
                          {tr("Гл.", "Ch.")} {ch.chapterNumber} · {ch.title}
                        </span>
                        {ch.releaseStatus !== "published" && (
                          <span className="shrink-0 rounded bg-amber-500/15 px-1 text-[9px] text-amber-300">
                            {tr("Черн.", "Draft")}
                          </span>
                        )}
                      </button>
                    </div>
                  );
                });
              })()}
            </div>
          </div>

          <CharacterRosterSidebarSection
            characters={characters}
            currentSceneSpriteCount={0}
            onChangeCharacters={(next) => {
              pushHistoryBeforeMutation();
              setCharacters(next);
            }}
            onUploadEmotionPng={(f) =>
              handleUploadSpriteOrFramePng(
                f,
                tr("Аватар персонажа загружен.", "Character avatar uploaded."),
              )
            }
          />

          <div className="p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--koma-text-muted)]">
              <span>
                {tr("Глоссарий книги", "Book Glossary")} ({glossary.length})
              </span>
            </div>
            <p className="text-[11px] text-[var(--koma-text-muted)]">
              {tr(
                "Термины, локации и артефакты для экспорта в glossary.csv.",
                "Terms, locations & lore exported into glossary.csv.",
              )}
            </p>
            <Button
              size="sm"
              variant="outline"
              className="w-full justify-start gap-2 text-xs"
              onClick={() => {
                setRanobeToolsTab("typographer");
                setProdModalOpen(true);
              }}
            >
              <BookOpen className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
              {tr("Открыть глоссарий и типограф", "Open Glossary & Typographer")}
            </Button>
          </div>
        </>
      ) : (
        <>
          {/* Scene / Page Navigator List (with Drag-and-Drop in Linear Modes!) */}
          <div className="p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[var(--koma-text-muted)]">
              <span>
                {isManga
                  ? `${tr("Страницы", "Pages")} (${orderedLinearNodes.length})`
                  : isComic
                    ? `${tr("Кадры", "Panels")} (${orderedLinearNodes.length})`
                    : isManhwa
                      ? `${tr("Полосы", "Strips")} (${orderedLinearNodes.length})`
                      : `${tr("Сцены", "Scenes")} (${nodes.length})`}
              </span>
              <button
                type="button"
                onClick={() => addSceneNode("scene")}
                className="text-[var(--koma-accent)] hover:underline cursor-pointer"
              >
                {tr("+ Добавить", "+ Add")}
              </button>
            </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--koma-text-muted)]" />
          <input
            type="search"
            value={sceneQuery}
            onChange={(e) => setSceneQuery(e.target.value)}
            placeholder={
              isManhwa
                ? tr("Поиск полосы...", "Search strip...")
                : isComic
                  ? tr("Поиск кадра...", "Search panel...")
                  : isManga
                    ? tr("Поиск страницы...", "Search page...")
                    : tr(
                        "Поиск по сценам и репликам...",
                        "Search scenes & dialogue...",
                      )
            }
            className="h-8 w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] pl-7 pr-2 text-xs"
          />
        </div>

        {!isLinearFormat && availableGroups.length > 0 && (
          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="h-8 w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 text-[11px]"
          >
            <option value="all">
              {tr("Все акты / папки", "All acts / folders")}
            </option>
            {availableGroups.map((g) => (
              <option key={g} value={g}>
                {tr("Акт", "Act")}: {g}
              </option>
            ))}
          </select>
        )}

        <div className="space-y-1 max-h-56 overflow-y-auto">
          {sidebarItems.map((sn, idx) => {
            const active = sn.id === selectedNodeId;
            const canDragRow =
              canManage && isLinearFormat && !sceneQuery.trim();
            const isDropTarget = dragOverPageId === sn.id && draggedPageId !== sn.id;

            return (
              <div
                key={sn.id}
                draggable={canDragRow}
                onDragStart={(e) => {
                  if (!canDragRow) return;
                  setDraggedPageId(sn.id);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("application/x-koma-page", sn.id);
                }}
                onDragOver={(e) => {
                  if (!canDragRow || !draggedPageId || draggedPageId === sn.id)
                    return;
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = "move";
                  setDragOverPageId(sn.id);
                }}
                onDrop={(e) => {
                  if (!canDragRow) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const fromId =
                    draggedPageId ||
                    e.dataTransfer.getData("application/x-koma-page");
                  setDraggedPageId(null);
                  setDragOverPageId(null);
                  if (fromId && fromId !== sn.id) {
                    reorderLinearNodeByDrop(fromId, sn.id);
                  }
                }}
                onDragEnd={() => {
                  setDraggedPageId(null);
                  setDragOverPageId(null);
                }}
                onClick={() => focusScene(sn.id, true)}
                className={`flex w-full items-center justify-between gap-1.5 rounded-md px-2 py-1.5 text-left text-xs transition-all cursor-pointer ${
                  isDropTarget
                    ? "ring-2 ring-[var(--koma-accent)] bg-[var(--koma-accent)]/15"
                    : active
                      ? "bg-[var(--koma-surface-elevated)] font-semibold text-[var(--koma-text)]"
                      : "text-[var(--koma-text-muted)] hover:bg-[var(--koma-bg)] hover:text-[var(--koma-text)]"
                } ${draggedPageId === sn.id ? "opacity-45" : ""}`}
              >
                <span className="flex items-center gap-1.5 min-w-0 truncate">
                  {canDragRow && (
                    <GripVertical className="h-3 w-3 shrink-0 opacity-50 cursor-grab" />
                  )}
                  <span className="truncate">
                    {isLinearFormat
                      ? `${(idx + 1).toString().padStart(2, "0")}. ${sn.title}`
                      : sn.title}
                  </span>
                </span>
                {!isLinearFormat && sn.id === entryNodeId && (
                  <span className="shrink-0 rounded bg-[var(--koma-accent)] px-1.5 py-0.2 text-[9px] font-bold uppercase text-white">
                    {tr("Старт", "Start")}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Character Cards + Global Dialogue Style / Custom Font + Scratch Story Memory */}
      {!isLinearFormat && (
        <>
          <div className="p-3.5 pb-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setStyleModalOpen(true)}
              className="w-full justify-start gap-2 text-xs"
            >
              <Palette className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
              {tr("Стиль реплик, шрифт и облачка", "Dialogue style, font & bubbles")}
            </Button>
          </div>

          <CharacterRosterSidebarSection
            characters={characters}
            currentSceneSpriteCount={(selectedNode?.sprites ?? []).length}
            onChangeCharacters={(next) => {
              pushHistoryBeforeMutation();
              setCharacters(next);
            }}
            onUploadEmotionPng={(f) =>
              handleUploadSpriteOrFramePng(
                f,
                tr("Эмоция персонажа загружена.", "Character emotion uploaded."),
              )
            }
            onSpawnCharacterIntoScene={
              selectedNode
                ? (charDef) => {
                    const currCount = (selectedNode.sprites ?? []).length;
                    if (currCount >= MAX_SPRITES_PER_SCENE) {
                      showMessage(
                        "err",
                        tr(
                          `На одной сцене максимум ${MAX_SPRITES_PER_SCENE} спрайтов.`,
                          `Maximum ${MAX_SPRITES_PER_SCENE} sprites per scene.`,
                        ),
                      );
                      return;
                    }
                    const firstEmo =
                      Object.keys(charDef.emotions)[0] || "Нейтральный";
                    const imgUrl =
                      charDef.emotions[firstEmo] || "placeholder";
                    updateSceneNode(selectedNode.id, (sn) => {
                      const existing = sn.sprites ?? [];
                      if (existing.length >= MAX_SPRITES_PER_SCENE) return sn;
                      const slot: SpriteSlot =
                        existing.length === 0
                          ? "center"
                          : existing.length === 1
                            ? "left"
                            : "right";
                      const defaultX =
                        slot === "left" ? 0.24 : slot === "right" ? 0.76 : 0.5;
                      return {
                        ...sn,
                        sprites: [
                          ...existing,
                          {
                            id: `sp-${Math.random().toString(36).slice(2, 6)}`,
                            characterId: charDef.id,
                            characterName: charDef.name,
                            emotion: firstEmo,
                            imageUrl: imgUrl,
                            slot,
                            x: defaultX,
                            y: 1.0,
                            scale: 1.0,
                            rotation: 0,
                            opacity: 1.0,
                            zOrder: existing.length,
                            motion: "idleBreathing",
                          },
                        ],
                      };
                    });
                    showMessage(
                      "ok",
                      tr(
                        `Персонаж «${charDef.name}» добавлен на сцену.`,
                        `Added '${charDef.name}' to scene.`,
                      ),
                    );
                  }
                : undefined
            }
          />

          {/* Scratch-Inspired Story Memory (Variables) */}
          <div className="p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                <Blocks className="h-3.5 w-3.5" />
                {tr("Память истории (Scratch)", "Story memory (Variables)")}
              </span>
            </div>

            <p className="text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
              {tr(
                "Создайте счётчики или флажки Да/Нет и собирайте условия во вкладке «Логика» как цветные кубики:",
                "Create counters or Yes/No flags and snap conditions together in the Logic tab:",
              )}
            </p>

            {/* 1-Click Starter Variable Chips */}
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() =>
                  quickCreateVariable(
                    tr("Доверие", "Trust"),
                    0,
                    tr("Отношения", "Relationship"),
                  )
                }
                className="rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/20 cursor-pointer"
              >
                {tr("+ ❤️ Доверие (0)", "+ ❤️ Trust (0)")}
              </button>
              <button
                type="button"
                onClick={() =>
                  quickCreateVariable(
                    tr("Ключ_найден", "Has_Key"),
                    false,
                    tr("Предмет", "Item"),
                  )
                }
                className="rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/20 cursor-pointer"
              >
                {tr("+ 🗝 Ключ (Нет)", "+ 🗝 Has_Key (No)")}
              </button>
              <button
                type="button"
                onClick={() =>
                  quickCreateVariable(
                    tr("Карма", "Karma"),
                    0,
                    tr("Мораль", "Morality"),
                  )
                }
                className="rounded border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/20 cursor-pointer"
              >
                {tr("+ ⚡ Карма (0)", "+ ⚡ Karma (0)")}
              </button>
            </div>

            <div className="space-y-1">
              {Object.entries(variables).map(([name, def]) => {
                const isBool = typeof def.initial === "boolean";
                const usedCount = variableUsageCounts[name] ?? 0;
                return (
                  <div
                    key={name}
                    className="flex items-center justify-between gap-1.5 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-bold text-[11px]">
                          {name}
                        </span>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.2 text-[9px] font-bold ${
                            isBool
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-amber-500/15 text-amber-300"
                          }`}
                        >
                          {isBool
                            ? def.initial
                              ? tr("Да", "Yes")
                              : tr("Нет", "No")
                            : `${tr("Старт", "Init")}: ${String(def.initial)}`}
                        </span>
                      </div>
                      <div className="text-[9px] text-[var(--koma-text-muted)]">
                        {isBool
                          ? tr("Флажок (Да / Нет)", "Flag (Yes / No)")
                          : tr("Счётчик (число)", "Counter (number)")}{" "}
                        · {tr("в блоках:", "used:")} {usedCount}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        pushHistoryBeforeMutation();
                        const copy = { ...variables };
                        delete copy[name];
                        setVariables(copy);
                      }}
                      className="text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = newVarName
                  .trim()
                  .replace(/[^\p{L}\p{N}_]/gu, "_");
                if (!clean) return;
                if (Object.prototype.hasOwnProperty.call(variables, clean)) {
                  showMessage(
                    "err",
                    tr(
                      `Переменная «${clean}» уже существует.`,
                      `Variable '${clean}' already exists.`,
                    ),
                  );
                  return;
                }
                pushHistoryBeforeMutation();
                const initVal: StateValue =
                  newVarKind === "bool" ? false : newVarKind === "int" ? 0 : "";
                setVariables({ ...variables, [clean]: { initial: initVal } });
                setNewVarName("");
              }}
              className="space-y-1.5 pt-1"
            >
              <div className="flex gap-1">
                <input
                  type="text"
                  placeholder={tr("имя_счётчика", "counter_name")}
                  value={newVarName}
                  onChange={(e) => setNewVarName(e.target.value)}
                  className="min-w-0 flex-1 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-1 text-xs"
                />
                <select
                  value={newVarKind}
                  onChange={(e) =>
                    setNewVarKind(e.target.value as "int" | "bool" | "text")
                  }
                  className="rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-1.5 py-1 text-xs"
                >
                  <option value="int">{tr("Счётчик", "Counter")}</option>
                  <option value="bool">{tr("Да/Нет", "Yes/No")}</option>
                </select>
              </div>
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                className="w-full"
              >
                <Plus className="h-3.5 w-3.5" />
                {tr("Создать свою переменную", "Create custom variable")}
              </Button>
            </form>
          </div>
        </>
      )}
        </>
      )}

      {/* Chapter Afterword, Square Thumbnail Cropper, & Anti-Scraping Guard */}
      <div className="p-3.5 space-y-3">
        <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--koma-text-muted)]">
          {tr("Послесловие, превью и защита главы", "Chapter afterword, thumb & guard")}
        </div>

        <label className="flex items-center justify-between gap-2 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-2 cursor-pointer">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span className="text-[11px] font-semibold">
              {tr("Защита от копирования и парсеров", "Anti-scraping & right-click guard")}
            </span>
          </div>
          <input
            type="checkbox"
            checked={protectArtwork}
            onChange={(e) => {
              pushHistoryBeforeMutation();
              setProtectArtwork(e.target.checked);
            }}
            className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
          />
        </label>

        {/* Chapter Thumbnail: Illustration Picker for Light Novel, 1:1 Cropper for Visual Formats */}
        {isLightNovel ? (
          <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold">
                {tr("Обложка главы (из иллюстраций)", "Chapter cover (from illustrations)")}
              </span>
              {chapterThumbUrl && (
                <button
                  type="button"
                  onClick={() => {
                    pushHistoryBeforeMutation();
                    setChapterThumbUrl(undefined);
                  }}
                  className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                >
                  {tr("Сброс", "Reset")}
                </button>
              )}
            </div>
            {(() => {
              const chapterIllUrls = nodes.flatMap((fn) =>
                fn.data.sceneNode.layers
                  .filter(
                    (
                      l,
                    ): l is Layer & {
                      content: Extract<Layer["content"], { type: "tiledImage" }>;
                    } => l.content.type === "tiledImage" && l.content.tiles.length > 0,
                  )
                  .map((l) => pickBestUrl(l.content.tiles[0], 480))
                  .filter(Boolean),
              );
              if (chapterIllUrls.length === 0) {
                return (
                  <p className="text-[10px] leading-relaxed text-[var(--koma-text-muted)]">
                    {tr(
                      "Добавьте иллюстрацию в текст главы — и здесь можно будет выбрать её обложкой главы в 1 клик.",
                      "Add an illustration to the chapter prose to pick it as the chapter cover here.",
                    )}
                  </p>
                );
              }
              return (
                <div className="grid grid-cols-4 gap-1.5">
                  {chapterIllUrls.map((u, idx) => {
                    const active = chapterThumbUrl === u;
                    return (
                      <button
                        key={`${u}-${idx}`}
                        type="button"
                        onClick={() => {
                          pushHistoryBeforeMutation();
                          setChapterThumbUrl(u);
                          showMessage(
                            "ok",
                            tr(
                              "Иллюстрация выбрана обложкой главы!",
                              "Illustration selected as chapter cover!",
                            ),
                          );
                        }}
                        className={`relative aspect-square overflow-hidden rounded-md border-2 transition-all cursor-pointer ${
                          active
                            ? "border-[var(--koma-accent)] ring-1 ring-[var(--koma-accent)]"
                            : "border-[var(--koma-border)] hover:border-[var(--koma-accent)]/70"
                        }`}
                      >
                        <img
                          src={u}
                          alt={`Illustration ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        ) : (
        <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold">
              {tr("Квадратное превью главы (1:1)", "Chapter square thumbnail (1:1)")}
            </span>
            {chapterThumbUrl && (
              <button
                type="button"
                onClick={() => {
                  pushHistoryBeforeMutation();
                  setChapterThumbUrl(undefined);
                }}
                className="text-[10px] text-rose-400 hover:underline cursor-pointer"
              >
                {tr("Сброс", "Reset")}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            {chapterThumbUrl && (
              <img
                src={chapterThumbUrl}
                alt="Thumb"
                className="h-11 w-11 shrink-0 rounded-lg border border-[var(--koma-border)] object-cover"
              />
            )}
            <div className="flex-1 space-y-1">
              <input
                type="range"
                min={0}
                max={100}
                value={thumbCropPct}
                onChange={(e) => setThumbCropPct(Number(e.target.value))}
                className="w-full accent-[var(--koma-accent)]"
              />
              <button
                type="button"
                onClick={async () => {
                  const firstArtNode = (
                    isLinearFormat
                      ? orderedLinearNodes
                      : nodes.map((n) => n.data.sceneNode)
                  ).find((sn) =>
                    sn.layers.some((l) => l.content.type === "tiledImage"),
                  );
                  const artL = firstArtNode?.layers.find(
                    (
                      l,
                    ): l is Layer & {
                      content: Extract<Layer["content"], { type: "tiledImage" }>;
                    } => l.content.type === "tiledImage",
                  );
                  const t0 = artL?.content.tiles[0];
                  const srcUrl = t0 ? pickBestUrl(t0, 800) : "";
                  if (!srcUrl || !detail) {
                    showMessage(
                      "err",
                      tr(
                        "Сначала загрузите хотя бы одну иллюстрацию в главу.",
                        "Upload at least one illustration first.",
                      ),
                    );
                    return;
                  }
                  const cropped = await cropSquareThumbnailFile(
                    srcUrl,
                    thumbCropPct,
                  );
                  if (!cropped) return;
                  const ev = await uploadMediaInstant(cropped, {
                    projectId: detail.project.id,
                    maxTileHeight: 400,
                  });
                  const uploadedUrl = ev.manifest?.tiles[0]
                    ? pickBestUrl(ev.manifest.tiles[0], 480)
                    : undefined;
                  if (uploadedUrl) {
                    pushHistoryBeforeMutation();
                    setChapterThumbUrl(uploadedUrl);
                    showMessage(
                      "ok",
                      tr("Превью главы 1:1 сохранено!", "Square chapter thumbnail saved!"),
                    );
                  }
                }}
                className="w-full rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2 py-1 text-[10px] font-semibold hover:border-[var(--koma-accent)] cursor-pointer"
              >
                {tr(
                  `Вырезать кадр 1:1 (${thumbCropPct}% высоты)`,
                  `Crop 1:1 thumb (${thumbCropPct}% height)`,
                )}
              </button>
            </div>
          </div>
        </div>
        )}

        {/* Author Afterword Block */}
        <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 space-y-2">
          <div className="text-[11px] font-semibold">
            {tr("Блок послесловия автора в конце главы", "Creator afterword at chapter end")}
          </div>
          <input
            type="text"
            value={afterwordTitle ?? ""}
            onChange={(e) => {
              pushHistoryBeforeMutation();
              setAfterwordTitle(e.target.value);
            }}
            placeholder={tr("Заголовок (Спасибо за чтение!)", "Heading (Thanks for reading!)")}
            className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-xs"
          />
          <textarea
            rows={2}
            value={afterwordText ?? ""}
            onChange={(e) => {
              pushHistoryBeforeMutation();
              setAfterwordText(e.target.value);
            }}
            placeholder={tr(
              "Заметка от автора, расписание следующей главы или ссылка на соцсети...",
              "Creator note, next release schedule, or social update...",
            )}
            className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 text-xs"
          />
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <label className="inline-flex h-6 cursor-pointer items-center gap-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 font-semibold hover:border-[var(--koma-accent)]">
              <ImagePlus className="h-3 w-3 text-[var(--koma-accent)]" />
              <span>
                {afterwordImageUrl
                  ? tr("Заменить скетч", "Replace sketch")
                  : tr("+ Скетч / чиби-арт", "+ Chibi / sketch")}
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  const u = await handleUploadSpriteOrFramePng(
                    f,
                    tr("Иллюстрация послесловия загружена.", "Afterword sketch uploaded."),
                  );
                  if (u) {
                    pushHistoryBeforeMutation();
                    setAfterwordImageUrl(u);
                  }
                }}
                className="hidden"
              />
            </label>
            {afterwordImageUrl && (
              <button
                type="button"
                onClick={() => {
                  pushHistoryBeforeMutation();
                  setAfterwordImageUrl(undefined);
                }}
                className="text-rose-400 hover:underline cursor-pointer"
              >
                {tr("Убрать скетч", "Clear")}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  // ==========================================================================
  // SPECIALIZED WORKSPACE 1: MANGAKA & COMIC PAGE STORYBOARD GRID (WITH MOUSE DND!)
  // ==========================================================================
  const renderMangaStoryboardWorkspace = () => (
    <div
      onDragOver={(e) => {
        if (!Array.from(e.dataTransfer.types).includes("Files")) return;
        e.preventDefault();
        if (canManage) setDropActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDropActive(false);
      }}
      onDrop={(e) => {
        if (!Array.from(e.dataTransfer.types).includes("Files")) return;
        e.preventDefault();
        setDropActive(false);
        if (e.dataTransfer.files?.length) {
          void handleQuickDropOrPickFiles(e.dataTransfer.files);
        }
      }}
      className={`flex-1 h-full overflow-y-auto p-4 sm:p-6 space-y-5 transition-colors ${
        dropActive
          ? "bg-[var(--koma-accent)]/10 ring-2 ring-inset ring-[var(--koma-accent)]"
          : ""
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <BookOpen className="h-4 w-4 text-[var(--koma-accent)]" />
            <h2 className="font-display text-xl sm:text-2xl font-bold">
              {isComic
                ? tr(
                    "Раскадровка комикса и стрипов",
                    "Comic & strip storyboard",
                  )
                : tr("Раскадровка страниц манги", "Manga page storyboard")}
            </h2>
          </div>
          <p className="text-xs text-[var(--koma-text-muted)]">
            {isComic
              ? tr(
                  `Кадров: ${orderedLinearNodes.length} · Зажмите карточку мышью, чтобы поменять порядок кадров местами`,
                  `Panels: ${orderedLinearNodes.length} · Drag cards with the mouse to reorder panels`,
                )
              : tr(
                  `Страниц: ${orderedLinearNodes.length} · Зажмите страницу левой кнопкой мыши, чтобы перетащить её на нужное место`,
                  `Pages: ${orderedLinearNodes.length} · Hold mouse button on any page card to drag & reorder`,
                )}
          </p>

          {canManage && isComic && (
            <div className="inline-flex items-center rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => {
                  pushHistoryBeforeMutation();
                  setComicSubmode("paged");
                }}
                className={`rounded-md px-2.5 py-1 cursor-pointer ${
                  comicSubmode !== "carousel"
                    ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                    : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                }`}
              >
                {tr("Постраничный комикс →", "Paged comic →")}
              </button>
              <button
                type="button"
                onClick={() => {
                  pushHistoryBeforeMutation();
                  setComicSubmode("carousel");
                }}
                className={`rounded-md px-2.5 py-1 cursor-pointer ${
                  comicSubmode === "carousel"
                    ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                    : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                }`}
              >
                {tr("Свайп-карусель (1:1 · 4:5)", "Swipe carousel (1:1 · 4:5)")}
              </button>
            </div>
          )}

          {canManage && (isManga || isComic) && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
              {isManga && (
                <>
                  <label className="inline-flex items-center gap-1.5 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={coverSpreadOffset}
                      onChange={(e) => {
                        pushHistoryBeforeMutation();
                        setCoverSpreadOffset(e.target.checked);
                      }}
                      className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
                    />
                    <span>
                      {tr(
                        "Смещение обложки (2–3, 4–5)",
                        "Offset cover (2–3, 4–5)",
                      )}
                    </span>
                  </label>

                  <label className="inline-flex items-center gap-1.5 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={screentoneCrisp}
                      onChange={(e) => {
                        pushHistoryBeforeMutation();
                        setScreentoneCrisp(e.target.checked);
                      }}
                      className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
                    />
                    <span>
                      {tr("Скринтоны 92%", "Crisp screentones")}
                    </span>
                  </label>
                </>
              )}

              <label
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1 cursor-pointer"
                title={tr(
                  "Автоматически срезать белые поля при загрузке новых файлов (Rust-бэкенд)",
                  "Auto-trim white borders on upload (Rust backend)",
                )}
              >
                <input
                  type="checkbox"
                  checked={mangaAutoTrim}
                  onChange={(e) => setMangaAutoTrim(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
                />
                <span>{tr("Обрезать поля", "Auto-trim margins")}</span>
              </label>

              <label
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1 cursor-pointer"
                title={tr(
                  "Выбеливание серой бумаги и усиление чёрного лайна при загрузке (Levels)",
                  "Whiten gray paper & deepen ink blacks on upload (Levels)",
                )}
              >
                <input
                  type="checkbox"
                  checked={mangaAutoLevels}
                  onChange={(e) => setMangaAutoLevels(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
                />
                <span>{tr("Автоконтраст ч/б", "B&W Auto-Levels")}</span>
              </label>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-[var(--koma-ink-plate)] px-3 text-xs font-bold text-[var(--koma-ink-plate-fg)] hover:bg-[var(--koma-accent)] hover:text-white">
                <Layers className="h-3.5 w-3.5" />
                <span>
                  {quickBatchProgress
                    ? `WebP: ${quickBatchProgress.done}/${quickBatchProgress.total}...`
                    : isComic
                      ? tr("+ Кадры / .ZIP / .CBZ", "+ Panels / .ZIP / .CBZ")
                      : tr(
                          "+ Страницы / .ZIP / .CBZ",
                          "+ Pages / .ZIP / .CBZ",
                        )}
                </span>
                <input
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,image/webp,.zip,.cbz,application/zip,application/vnd.comicbook+zip"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      void handleQuickDropOrPickFiles(e.target.files);
                    }
                    e.target.value = "";
                  }}
                  className="hidden"
                />
              </label>

              <Button
                size="sm"
                variant="outline"
                disabled={cbzExporting || orderedLinearNodes.length === 0}
                onClick={async () => {
                  setCbzExporting(true);
                  try {
                    const blob = await exportChapterCbzBlob(orderedLinearNodes);
                    const safeName = (chapter?.title || "Chapter")
                      .replace(/[\\/:*?"<>|]+/g, "")
                      .replace(/\s+/g, "_");
                    downloadBlob(`${safeName}.cbz`, blob);
                    showMessage(
                      "ok",
                      tr("Архив главы .CBZ собран и скачан!", "Chapter .CBZ exported!"),
                    );
                  } catch (err) {
                    showMessage(
                      "err",
                      err instanceof Error
                        ? err.message
                        : tr("Не удалось собрать CBZ.", "CBZ export failed."),
                    );
                  } finally {
                    setCbzExporting(false);
                  }
                }}
                title={tr(
                  "Скачать все страницы этой главы одним файлом .cbz",
                  "Download all chapter pages as a single .cbz archive",
                )}
              >
                <Download className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                <span>{cbzExporting ? "CBZ..." : tr("Скачать CBZ", "Export CBZ")}</span>
              </Button>

              <Button
                size="sm"
                variant="outline"
                onClick={() => addLinearPageOrStrip()}
              >
                <Plus className="h-3.5 w-3.5" />
                {isComic
                  ? tr("Пустой кадр", "Blank panel")
                  : tr("Пустая стр.", "Blank page")}
              </Button>
            </>
          )}
        </div>
      </div>

      {canManage && !hasAnyLinearArt && (
        <label className="flex flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed border-[var(--koma-accent)]/60 bg-[var(--koma-surface)]/75 p-8 text-center transition-colors hover:border-[var(--koma-accent)] hover:bg-[var(--koma-surface)] cursor-pointer">
          <Layers className="h-8 w-8 text-[var(--koma-accent)]" />
          <div className="font-display text-2xl font-bold">
            {isComic
              ? tr(
                  "Быстрый выпуск комикса или стрипа за 30 секунд",
                  "Publish a comic or strip in 30 seconds",
                )
              : tr(
                  "Быстрый релиз манги за 30 секунд",
                  "Publish a manga chapter in 30 seconds",
                )}
          </div>
          <p className="max-w-lg text-xs text-[var(--koma-text-muted)]">
            {tr(
              "Перетащите сюда папку готовых страниц (01.png, 02.png...) или нажмите для выбора файлов. Обложка тайтла, порядок чтения и тизер выставятся автоматически.",
              "Drop a folder of pages (01.png, 02.png...) or click to browse. Cover art, reading order, and feed teaser are set automatically.",
            )}
          </p>
          <span className="mt-1 inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--koma-ink-plate)] px-4 text-xs font-bold text-[var(--koma-ink-plate-fg)]">
            <ImagePlus className="h-4 w-4" />
            {isComic
              ? tr(
                  "Выбрать файлы кадров (PNG / JPG / WebP)",
                  "Select panel files (PNG / JPG / WebP)",
                )
              : tr(
                  "Выбрать файлы страниц (PNG / JPG / WebP)",
                  "Select page files (PNG / JPG / WebP)",
                )}
          </span>
          <input
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleQuickDropOrPickFiles(e.target.files);
              }
              e.target.value = "";
            }}
            className="hidden"
          />
        </label>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
        {orderedLinearNodes.map((page, idx) => {
          const isSelected = page.id === selectedNodeId;
          const isDragged = draggedPageId === page.id;
          const isDropTarget =
            dragOverPageId === page.id && draggedPageId !== page.id;

          const imgLayer = page.layers.find(
            (
              l,
            ): l is Layer & {
              content: Extract<Layer["content"], { type: "tiledImage" }>;
            } => l.content.type === "tiledImage",
          );
          const tile = imgLayer?.content.tiles[0];
          const url = tile ? pickBestUrl(tile, 480) : undefined;
          const isSpread = imgLayer?.content.objectFit === "spread";

          return (
            <div
              key={page.id}
              draggable={canManage && orderedLinearNodes.length > 1}
              onDragStart={(e) => {
                if (!canManage) return;
                setDraggedPageId(page.id);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("application/x-koma-page", page.id);
              }}
              onDragOver={(e) => {
                if (!canManage) return;
                if (Array.from(e.dataTransfer.types).includes("Files")) {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOverPageId(page.id);
                  return;
                }
                if (!draggedPageId || draggedPageId === page.id) return;
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = "move";
                setDragOverPageId(page.id);
              }}
              onDragLeave={() => {
                if (dragOverPageId === page.id) setDragOverPageId(null);
              }}
              onDrop={(e) => {
                if (!canManage) return;
                if (Array.from(e.dataTransfer.types).includes("Files")) {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragOverPageId(null);
                  setDropActive(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f && f.type.startsWith("image/")) {
                    void handleUploadSceneArtwork(page.id, f);
                  } else if (e.dataTransfer.files?.length) {
                    void handleQuickDropOrPickFiles(e.dataTransfer.files);
                  }
                  return;
                }
                e.preventDefault();
                e.stopPropagation();
                const fromId =
                  draggedPageId ||
                  e.dataTransfer.getData("application/x-koma-page");
                setDraggedPageId(null);
                setDragOverPageId(null);
                if (fromId && fromId !== page.id) {
                  reorderLinearNodeByDrop(fromId, page.id);
                }
              }}
              onDragEnd={() => {
                setDraggedPageId(null);
                setDragOverPageId(null);
              }}
              onClick={() => focusScene(page.id, false)}
              className={`group flex flex-col overflow-hidden rounded-xl border bg-[var(--koma-surface)] transition-all cursor-pointer ${
                isSpread ? "col-span-2" : ""
              } ${
                isDropTarget
                  ? "border-emerald-400 ring-2 ring-emerald-400 scale-[1.02] shadow-2xl"
                  : isSelected
                    ? "border-[var(--koma-accent)] ring-2 ring-[var(--koma-accent)]/35 shadow-lg"
                    : "border-[var(--koma-border)] hover:border-[var(--koma-border-strong)]"
              } ${isDragged ? "opacity-40 scale-95" : ""}`}
            >
              <div
                className={`relative w-full overflow-hidden bg-[var(--koma-bg)] ${
                  isSpread
                    ? "aspect-[3/2]"
                    : isComic && comicSubmode === "carousel"
                      ? "aspect-square"
                      : "aspect-[3/4]"
                }`}
              >
                {url ? (
                  <CoverThumbnail
                    url={url}
                    thumbhash={tile?.thumbhash}
                    alt={page.title}
                    className="h-full w-full pointer-events-none"
                  />
                ) : (
                  <label
                    onClick={(e) => e.stopPropagation()}
                    className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-xs text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
                  >
                    <ImagePlus className="h-6 w-6 text-[var(--koma-accent)]" />
                    <span>
                      {isComic
                        ? tr(
                            "Нажмите, чтобы загрузить кадр",
                            "Click to upload panel",
                          )
                        : tr(
                            "Нажмите, чтобы загрузить страницу",
                            "Click to upload page",
                          )}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadSceneArtwork(page.id, f);
                        e.target.value = "";
                      }}
                      className="hidden"
                    />
                  </label>
                )}

                <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-2">
                  <span className="inline-flex items-center gap-1 rounded bg-black/80 px-2 py-0.5 font-mono-tech text-[11px] font-bold text-white">
                    {canManage && orderedLinearNodes.length > 1 && (
                      <GripVertical className="h-3 w-3 text-white/70" />
                    )}
                    {(idx + 1).toString().padStart(2, "0")}
                  </span>
                  <div className="flex items-center gap-1">
                    {isSpread && (
                      <span className="rounded bg-[var(--koma-accent)] px-1.5 py-0.5 text-[9px] font-bold uppercase text-white">
                        {tr("Разворот", "Spread")}
                      </span>
                    )}
                    {page.achievement && (
                      <span
                        title={page.achievement.title}
                        className="flex h-5 w-5 items-center justify-center rounded bg-amber-500 text-black"
                      >
                        <Award className="h-3 w-3" />
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 p-2.5 text-xs">
                <div className="truncate font-semibold">{page.title}</div>
                <div
                  className="flex items-center justify-between gap-1 border-t border-[var(--koma-border)] pt-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveLinearNodeOrder(page.id, -1)}
                      title={tr("Переместить раньше", "Move earlier")}
                      className="rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] p-1 hover:border-[var(--koma-accent)] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowLeft className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === orderedLinearNodes.length - 1}
                      onClick={() => moveLinearNodeOrder(page.id, 1)}
                      title={tr("Переместить позже", "Move later")}
                      className="rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] p-1 hover:border-[var(--koma-accent)] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => focusScene(page.id, true)}
                      className="rounded bg-[var(--koma-bg)] px-2 py-0.5 text-[10px] font-semibold hover:text-[var(--koma-accent)] cursor-pointer"
                    >
                      {tr("Настроить", "Setup")}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSceneNodes([page.id])}
                      title={tr("Удалить", "Delete")}
                      className="p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  // ==========================================================================
  // SPECIALIZED WORKSPACE 2: MANHWA / WEBTOON PRO VERTICAL STUDIO
  // ==========================================================================
  const addAirSpacerBlock = () => {
    pushHistoryBeforeMutation();
    const nextNum = orderedLinearNodes.length + 1;
    const id = `spacer-${nextNum}-${Math.random().toString(36).slice(2, 5)}`;
    const spacerNode: SceneNode = {
      id,
      title: `${tr("Воздух", "Spacer")} ${nextNum.toString().padStart(2, "0")}`,
      kind: "ending",
      stripBgColor: "#070a0f",
      spacerHeightPx: 800,
      editorPos: { x: 80, y: 90 },
      layers: [],
      onEnterActions: [],
      viewportTriggers: [],
    };
    const copy = [...orderedLinearNodes];
    if (selectedNodeId) {
      const idx = copy.findIndex((n) => n.id === selectedNodeId);
      if (idx >= 0) copy.splice(idx + 1, 0, spacerNode);
      else copy.push(spacerNode);
    } else {
      copy.push(spacerNode);
    }
    commitLinearSequence(copy);
    setSelectedNodeId(id);
    setRightOpen(true);
  };

  const handleRunCrossPostExport = async (
    preset: "webtoon_canvas" | "tapas",
  ) => {
    if (!detail || orderedLinearNodes.length === 0) return;
    setExportingCrossPost(preset);
    try {
      const res = await exportWebtoonCrossPostZip(orderedLinearNodes, preset);
      const mb = (res.totalBytes / (1024 * 1024)).toFixed(1);
      const tag = preset === "webtoon_canvas" ? "webtoon-800x1280" : "tapas-940w";
      downloadBlob(`${detail.project.slug}-${tag}.zip`, res.blob);
      showMessage(
        "ok",
        tr(
          `Готово: нарезано ${res.sliceCount} фрагментов (${mb} МБ) в архив .zip!`,
          `Exported ${res.sliceCount} slices (${mb} MB) to .zip!`,
        ),
      );
    } catch (err) {
      showMessage(
        "err",
        err instanceof Error
          ? err.message
          : tr("Не удалось экспортировать эпизод", "Cross-post export failed"),
      );
    } finally {
      setExportingCrossPost(null);
    }
  };

  const renderManhwaSeamWorkspace = () => {
    const stripWidths = orderedLinearNodes
      .map((sn) => {
        const l = sn.layers.find((ly) => ly.content.type === "tiledImage");
        return l?.content.type === "tiledImage" ? l.content.totalWidth : null;
      })
      .filter((w): w is number => w !== null && w > 0);
    const uniqueWidths = Array.from(new Set(stripWidths));
    const hasNarrowStrip = stripWidths.some((w) => w < 800);
    const hasMixedWidths = uniqueWidths.length > 1;

    return (
      <div
        ref={manhwaScrollerRef}
        onDragOver={(e) => {
          if (!Array.from(e.dataTransfer.types).includes("Files")) return;
          e.preventDefault();
          if (canManage) setDropActive(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDropActive(false);
        }}
        onDrop={(e) => {
          if (!Array.from(e.dataTransfer.types).includes("Files")) return;
          e.preventDefault();
          setDropActive(false);
          if (e.dataTransfer.files?.length) {
            void handleQuickDropOrPickFiles(e.dataTransfer.files);
          }
        }}
        className={`flex-1 h-full overflow-y-auto p-4 sm:p-6 space-y-4 transition-colors ${
          dropActive
            ? "bg-[var(--koma-accent)]/10 ring-2 ring-inset ring-[var(--koma-accent)]"
            : ""
        }`}
      >
        <div className="mx-auto max-w-4xl rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold">
                {tr(
                  "Вертикальная лента вебтуна и стыковка полос",
                  "Webtoon vertical feed & smart seam studio",
                )}
              </h2>
              <p className="text-xs text-[var(--koma-text-muted)]">
                {tr("Фрагментов:", "Strips:")}{" "}
                <strong>{orderedLinearNodes.length}</strong> ·{" "}
                {tr(
                  "Умная нарезка до 85 000 px, замена перетаскиванием прямо на полосу и поддержка .ZIP",
                  "Smart gutter slicing up to 85,000px, targeted drop-to-replace, and .ZIP upload",
                )}
              </p>
            </div>

            {canManage && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-[var(--koma-ink-plate)] px-3 text-xs font-bold text-[var(--koma-ink-plate-fg)] hover:bg-[var(--koma-accent)] hover:text-white">
                  <Layers className="h-3.5 w-3.5" />
                  <span>
                    {quickBatchProgress
                      ? `${quickBatchProgress.done}/${quickBatchProgress.total}`
                      : tr("+ Полосы / .ZIP", "+ Strips / .ZIP")}
                  </span>
                  <input
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,image/webp,.zip,application/zip"
                    onChange={(e) => {
                      if (e.target.files?.length) {
                        void handleQuickDropOrPickFiles(e.target.files);
                      }
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={addAirSpacerBlock}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2.5 text-[11px] font-semibold hover:border-[var(--koma-accent)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                  <span>{tr("Блок-воздух", "Air Spacer")}</span>
                </button>
              </div>
            )}
          </div>

          {/* Pro Webtoon Tools Row: Viewport Frame, Seams, Team Pins, & Cross-Post ZIP */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--koma-border)] pt-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex items-center rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-0.5">
                <button
                  type="button"
                  onClick={() => setManhwaPreviewWidth(390)}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    manhwaPreviewWidth === 390
                      ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                      : "text-[var(--koma-text-muted)]"
                  }`}
                >
                  <Smartphone className="h-3 w-3" />
                  390px
                </button>
                <button
                  type="button"
                  onClick={() => setManhwaPreviewWidth(680)}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    manhwaPreviewWidth === 680
                      ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                      : "text-[var(--koma-text-muted)]"
                  }`}
                >
                  <Monitor className="h-3 w-3" />
                  680px
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setManhwaPreviewWidth(390);
                  setShowPhoneViewportOverlay((v) => !v);
                }}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  showPhoneViewportOverlay
                    ? "border-sky-400 bg-sky-500/15 text-sky-300"
                    : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)]"
                }`}
              >
                <Smartphone className="h-3 w-3" />
                <span>
                  {tr("Рамка экрана 390×844", "Phone 390×844 frame")}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowManhwaSeamBorders((v) => !v)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  showManhwaSeamBorders
                    ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/15 text-[var(--koma-accent)]"
                    : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)]"
                }`}
              >
                {showManhwaSeamBorders
                  ? tr("Скрыть швы", "Hide seams")
                  : tr("Швы", "Seams")}
              </button>

              <button
                type="button"
                onClick={() => setPinModeActive((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  pinModeActive
                    ? "border-amber-400 bg-amber-500/15 text-amber-200"
                    : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)]"
                }`}
              >
                <MessageSquare className="h-3 w-3" />
                <span>
                  {pinModeActive
                    ? tr("Режим пинов: ВКЛ (клик по арту)", "Pin mode: ON")
                    : tr("Пины правок", "Review pins")}
                </span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={stripWidths.length === 0 || exportingCrossPost !== null}
                onClick={() => void handleRunCrossPostExport("webtoon_canvas")}
                title={
                  stripWidths.length === 0
                    ? tr(
                        "Загрузите хотя бы одну полосу эпизода для экспорта в Webtoon Canvas (800×1280px .zip)",
                        "Upload at least one strip to export a Webtoon Canvas 800×1280px .zip",
                      )
                    : tr(
                        "Нарезать эпизод в архив JPG 800×1280px (<20 МБ) для Webtoon Canvas",
                        "Slice episode into 800×1280px JPG ZIP for Webtoon Canvas",
                      )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2.5 py-1 text-[11px] font-semibold hover:border-[var(--koma-accent)] disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-3 w-3 text-emerald-400" />
                <span>
                  {exportingCrossPost === "webtoon_canvas"
                    ? tr("Нарезка...", "Slicing...")
                    : "Webtoon 800×1280 .zip"}
                </span>
              </button>
              <button
                type="button"
                disabled={stripWidths.length === 0 || exportingCrossPost !== null}
                onClick={() => void handleRunCrossPostExport("tapas")}
                title={
                  stripWidths.length === 0
                    ? tr(
                        "Загрузите хотя бы одну полосу эпизода для экспорта в Tapas (940px .zip)",
                        "Upload at least one strip to export a Tapas 940px .zip",
                      )
                    : tr(
                        "Нарезать эпизод шириной 940px в .zip для Tapas",
                        "Slice episode at 940px width into .zip for Tapas",
                      )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1 text-[11px] font-semibold hover:border-[var(--koma-accent)] disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-3 w-3 text-sky-400" />
                <span>
                  {exportingCrossPost === "tapas"
                    ? tr("Нарезка...", "Slicing...")
                    : "Tapas 940px .zip"}
                </span>
              </button>
            </div>
          </div>

          {(hasNarrowStrip || hasMixedWidths) && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <div>
                {hasNarrowStrip && (
                  <div>
                    {tr(
                      "Рекомендация: часть полос уже 800px — для чёткого лайна на планшетах и ПК оптимальна ширина 800–1280px.",
                      "Tip: one or more strips are narrower than 800px (800–1280px recommended for crisp linework).",
                    )}
                  </div>
                )}
                {hasMixedWidths && (
                  <div>
                    {tr(
                      `Загружены полосы разной ширины (${uniqueWidths.join("px, ")}px) — KOMA автоматически выровняет их по колонке без ступенек.`,
                      `Mixed strip widths detected (${uniqueWidths.join("px, ")}px) — KOMA aligns them automatically.`,
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="relative mx-auto w-full" style={{ maxWidth: `${manhwaPreviewWidth}px` }}>
          {/* Sticky 390x844 Smartphone Screen Viewport Guide */}
          {showPhoneViewportOverlay && (
            <>
              <div className="mb-2 flex items-center justify-between rounded-lg border border-sky-400/50 bg-sky-500/15 px-3 py-1 font-mono-tech text-[10px] font-bold text-sky-200">
                <span>390 × 844 px · 1 ЭКРАН ТЕЛЕФОНА</span>
                <span>iPhone / Android</span>
              </div>
              <div className="pointer-events-none sticky top-3 z-30 mx-auto -mb-[844px] h-[844px] w-full rounded-[28px] border-2 border-dashed border-sky-400/85 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]" />
            </>
          )}

          <div className="w-full overflow-hidden rounded-xl border border-[var(--koma-border-strong)] bg-[#070a0f] shadow-2xl">
            {orderedLinearNodes.map((sliceNode, idx) => {
              const isSelected = sliceNode.id === selectedNodeId;
              const isDropTarget =
                dragOverPageId === sliceNode.id && draggedPageId !== sliceNode.id;
              const imgLayer = sliceNode.layers.find(
                (
                  l,
                ): l is Layer & {
                  content: Extract<Layer["content"], { type: "tiledImage" }>;
                } => l.content.type === "tiledImage",
              );
              const spacerH = sliceNode.spacerHeightPx ?? 0;
              const animUrl = sliceNode.animatedLoopUrl;
              const pins = sliceNode.reviewPins ?? [];
              const hasScrollAudio = sliceNode.layers.some(
                (l) => l.content.type === "audio",
              );

              return (
                <div
                  key={sliceNode.id}
                  draggable={canManage && orderedLinearNodes.length > 1 && !pinModeActive}
                  onDragStart={(e) => {
                    if (!canManage || pinModeActive) return;
                    setDraggedPageId(sliceNode.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("application/x-koma-page", sliceNode.id);
                  }}
                  onDragOver={(e) => {
                    if (!canManage) return;
                    if (Array.from(e.dataTransfer.types).includes("Files")) {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverPageId(sliceNode.id);
                      return;
                    }
                    if (!draggedPageId || draggedPageId === sliceNode.id) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverPageId(sliceNode.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverPageId === sliceNode.id) setDragOverPageId(null);
                  }}
                  onDrop={(e) => {
                    if (!canManage) return;
                    if (Array.from(e.dataTransfer.types).includes("Files")) {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverPageId(null);
                      setDropActive(false);
                      const f = e.dataTransfer.files?.[0];
                      if (f && f.type.startsWith("image/")) {
                        void handleUploadSceneArtwork(sliceNode.id, f);
                      } else if (e.dataTransfer.files?.length) {
                        void handleQuickDropOrPickFiles(e.dataTransfer.files);
                      }
                      return;
                    }
                    e.preventDefault();
                    e.stopPropagation();
                    const fromId =
                      draggedPageId ||
                      e.dataTransfer.getData("application/x-koma-page");
                    setDraggedPageId(null);
                    setDragOverPageId(null);
                    if (fromId && fromId !== sliceNode.id) {
                      reorderLinearNodeByDrop(fromId, sliceNode.id);
                    }
                  }}
                  onDragEnd={() => {
                    setDraggedPageId(null);
                    setDragOverPageId(null);
                  }}
                  onClick={(e) => {
                    if (pinModeActive && canManage) {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const rx = Math.max(
                        0.04,
                        Math.min(
                          0.96,
                          (e.clientX - rect.left) / Math.max(1, rect.width),
                        ),
                      );
                      const ry = Math.max(
                        0.02,
                        Math.min(
                          0.98,
                          (e.clientY - rect.top) / Math.max(1, rect.height),
                        ),
                      );
                      const note = window.prompt(
                        tr(
                          "Комментарий пина для соавтора / тайпера / клинера:",
                          "Team review note on this spot:",
                        ),
                      );
                      if (note && note.trim()) {
                        const newPin: ReviewPin = {
                          id: `pin-${Math.random().toString(36).slice(2, 7)}`,
                          x: Number(rx.toFixed(3)),
                          y: Number(ry.toFixed(3)),
                          author: user?.username ? `@${user.username}` : "author",
                          text: note.trim(),
                          resolved: false,
                        };
                        updateSceneNode(sliceNode.id, (sn) => ({
                          ...sn,
                          reviewPins: [...(sn.reviewPins ?? []), newPin],
                        }));
                      }
                      return;
                    }
                    focusScene(sliceNode.id, false);
                  }}
                  style={{
                    backgroundColor: sliceNode.stripBgColor || undefined,
                  }}
                  className={`group relative ${
                    pinModeActive ? "cursor-crosshair" : "cursor-pointer"
                  } ${
                    showManhwaSeamBorders
                      ? "border-b-2 border-dashed border-amber-400/80"
                      : ""
                  } ${
                    isDropTarget
                      ? "ring-4 ring-inset ring-emerald-400"
                      : isSelected
                        ? "ring-2 ring-inset ring-[var(--koma-accent)]"
                        : ""
                  }`}
                >
                  {animUrl && (
                    <img
                      src={animUrl}
                      alt={sliceNode.title}
                      className="block w-full select-none"
                    />
                  )}

                  {imgLayer ? (
                    <VirtualizedTileStrip
                      tiles={imgLayer.content.tiles}
                      totalWidth={imgLayer.content.totalWidth}
                      totalHeight={imgLayer.content.totalHeight}
                      scrollContainerRef={manhwaScrollerRef}
                    />
                  ) : spacerH <= 0 && !animUrl ? (
                    <label
                      onClick={(e) => e.stopPropagation()}
                      className="flex min-h-[220px] flex-col items-center justify-center gap-2 border-b border-[var(--koma-border)] bg-[var(--koma-surface)] p-6 text-center text-xs text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
                    >
                      <ImagePlus className="h-6 w-6 text-[var(--koma-accent)]" />
                      <span className="font-semibold text-[var(--koma-text)]">
                        {sliceNode.title}
                      </span>
                      <span>
                        {tr(
                          "Загрузить полосу или перетащить файл прямо сюда",
                          "Upload vertical strip or drop file right here",
                        )}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadSceneArtwork(sliceNode.id, f);
                          e.target.value = "";
                        }}
                        className="hidden"
                      />
                    </label>
                  ) : null}

                  {spacerH > 0 ? (
                    <div
                      style={{
                        height: `${spacerH}px`,
                        background:
                          sliceNode.spacerBgEnd ||
                          (sliceNode.stripBgGradientToNext &&
                            orderedLinearNodes[idx + 1]?.stripBgColor)
                            ? `linear-gradient(180deg, ${
                                sliceNode.stripBgColor || "#070a0f"
                              } 0%, ${
                                sliceNode.spacerBgEnd ||
                                orderedLinearNodes[idx + 1]?.stripBgColor ||
                                "#070a0f"
                              } 100%)`
                            : sliceNode.stripBgColor || "#070a0f",
                      }}
                      className="flex w-full items-center justify-center border-y border-dashed border-white/10 text-[11px] font-mono-tech text-white/45"
                    >
                      {tr(
                        `Блок-«воздух» · ${spacerH}px`,
                        `Air Spacer · ${spacerH}px`,
                      )}
                    </div>
                  ) : sliceNode.stripBgGradientToNext &&
                    orderedLinearNodes[idx + 1] ? (
                    <div
                      style={{
                        height: "72px",
                        background: `linear-gradient(180deg, ${
                          sliceNode.stripBgColor || "#070a0f"
                        } 0%, ${
                          orderedLinearNodes[idx + 1]?.stripBgColor || "#070a0f"
                        } 100%)`,
                      }}
                      className="flex w-full items-center justify-center text-[10px] font-mono-tech text-white/40"
                    >
                      {tr("Плавный градиент → след. полоса", "Smooth gradient → next strip")}
                    </div>
                  ) : null}

                  {/* Team Collaborative Review Pins */}
                  {pins.map((pin, pIdx) => (
                    <div
                      key={pin.id}
                      onClick={(e) => e.stopPropagation()}
                      style={{
                        left: `${pin.x * 100}%`,
                        top: `${pin.y * 100}%`,
                      }}
                      className={`absolute z-25 -translate-x-1/2 -translate-y-1/2 rounded-xl border px-2.5 py-1.5 text-[10px] shadow-2xl backdrop-blur-md max-w-[210px] ${
                        pin.resolved
                          ? "border-emerald-400/60 bg-emerald-950/90 text-emerald-200 opacity-65"
                          : "border-amber-400 bg-[#1a1408]/95 text-amber-100"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-bold">
                        <span>
                          #{pIdx + 1} {pin.author}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              updateSceneNode(sliceNode.id, (sn) => ({
                                ...sn,
                                reviewPins: (sn.reviewPins ?? []).map((p) =>
                                  p.id === pin.id
                                    ? { ...p, resolved: !p.resolved }
                                    : p,
                                ),
                              }))
                            }
                            title={tr("Отметить решённым", "Toggle resolved")}
                            className="text-emerald-300 hover:underline cursor-pointer"
                          >
                            ✓
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateSceneNode(sliceNode.id, (sn) => ({
                                ...sn,
                                reviewPins: (sn.reviewPins ?? []).filter(
                                  (p) => p.id !== pin.id,
                                ),
                              }))
                            }
                            className="text-rose-300 hover:text-rose-400 cursor-pointer"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                      <div className={pin.resolved ? "line-through" : ""}>
                        {pin.text}
                      </div>
                    </div>
                  ))}

                  <div
                    onClick={(e) => e.stopPropagation()}
                    className={`absolute right-2 top-2 z-20 flex items-center gap-1 rounded-lg border border-white/20 bg-black/80 px-2 py-1 text-[10px] text-white backdrop-blur-sm transition-opacity ${
                      isSelected || showManhwaSeamBorders
                        ? "opacity-100"
                        : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                    }`}
                  >
                    {canManage && orderedLinearNodes.length > 1 && (
                      <GripVertical className="h-3 w-3 text-white/60 cursor-grab" />
                    )}
                    <span className="font-mono-tech font-bold px-1">
                      #{(idx + 1).toString().padStart(2, "0")}
                    </span>
                    {hasScrollAudio && (
                      <Music className="h-3 w-3 text-amber-300" />
                    )}
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveLinearNodeOrder(sliceNode.id, -1)}
                      title={tr("Поднять выше", "Move up")}
                      className="p-1 hover:text-[var(--koma-accent)] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === orderedLinearNodes.length - 1}
                      onClick={() => moveLinearNodeOrder(sliceNode.id, 1)}
                      title={tr("Опустить ниже", "Move down")}
                      className="p-1 hover:text-[var(--koma-accent)] disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => focusScene(sliceNode.id, true)}
                      className="rounded bg-white/15 px-1.5 py-0.5 font-semibold hover:bg-[var(--koma-accent)] cursor-pointer"
                    >
                      {tr("Опции", "Setup")}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteSceneNodes([sliceNode.id])}
                      title={tr("Удалить полосу", "Delete strip")}
                      className="p-1 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  // ==========================================================================
  // SPECIALIZED WORKSPACE 2B: LIGHT NOVEL / RANOBE LITERARY PROSE WORKSPACE
  // Pure book chapter editor: auto-dash, smart Ctrl+V paste, dialogue highlight,
  // portrait quotes, messenger chat threads, subheadings, inline illustrations,
  // 1-click typographer, omnivorous import & book export. ZERO VN tools!
  // ==========================================================================
  const renderLightNovelWorkspace = () => {
    const activeChapterNode = selectedNode ?? nodes[0]?.data.sceneNode ?? null;
    const sortedLayers = activeChapterNode
      ? [...activeChapterNode.layers].sort((a, b) => a.zIndex - b.zIndex)
      : [];

    let totalWords = 0;
    let totalChars = 0;
    for (const l of sortedLayers) {
      if (l.content.type === "dialogue") {
        const t = l.content.text.trim();
        if (
          t &&
          t !== "Начните писать текст главы..." &&
          t !== "Start writing chapter text..."
        ) {
          totalWords += t.split(/\s+/).filter(Boolean).length;
          totalChars += l.content.text.length;
        }
      } else if (
        l.content.type === "portraitQuote" ||
        l.content.type === "proseHeading" ||
        l.content.type === "systemBox"
      ) {
        totalWords += l.content.text.trim().split(/\s+/).filter(Boolean).length;
        totalChars += l.content.text.length;
      } else if (l.content.type === "chatThread") {
        for (const m of l.content.messages) {
          totalWords += m.text.trim().split(/\s+/).filter(Boolean).length;
          totalChars += m.text.length;
        }
      }
    }

    const moveBlock = (layerId: string, dir: -1 | 1) => {
      if (!activeChapterNode) return;
      const ordered = [...activeChapterNode.layers].sort(
        (a, b) => a.zIndex - b.zIndex,
      );
      const idx = ordered.findIndex((x) => x.id === layerId);
      const nextIdx = idx + dir;
      if (idx < 0 || nextIdx < 0 || nextIdx >= ordered.length) return;
      [ordered[idx], ordered[nextIdx]] = [ordered[nextIdx], ordered[idx]];
      updateSceneNode(activeChapterNode.id, (sn) => ({
        ...sn,
        layers: ordered.map((item, i) => ({ ...item, zIndex: i + 1 })),
      }));
    };

    const appendBlock = (layer: Layer) => {
      if (!activeChapterNode) return;
      updateSceneNode(activeChapterNode.id, (sn) => ({
        ...sn,
        layers: [...sn.layers, { ...layer, zIndex: sn.layers.length + 1 }],
      }));
    };

    const renderDialogueHighlightPreview = (rawText: string) => {
      const lines = rawText.split("\n");
      return (
        <div className="mt-2 rounded-lg border border-[var(--koma-accent)]/35 bg-[var(--koma-surface)] p-3 text-sm leading-relaxed space-y-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--koma-accent)]">
            {tr("Режим проверки диалогов", "Dialogue Highlight Preview")}
          </div>
          {lines.map((line, i) => {
            const trimmed = line.trim();
            if (!trimmed) return <div key={i} className="h-2" />;
            const isDirectSpeech =
              /^(?:—|–|-)\s*/.test(trimmed) ||
              /[«"“].+[»"”]/.test(trimmed);
            return (
              <p
                key={i}
                className={
                  isDirectSpeech
                    ? "font-semibold text-[var(--koma-text)] bg-[var(--koma-accent)]/12 rounded px-2 py-0.5 border-l-2 border-[var(--koma-accent)]"
                    : "text-[var(--koma-text-muted)] opacity-45"
                }
              >
                {line}
              </p>
            );
          })}
        </div>
      );
    };

    return (
      <div className="flex-1 h-full overflow-y-auto p-4 sm:p-7">
        <div className="mx-auto max-w-3xl space-y-5">
          {/* Literary Top Bar */}
          <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <BookOpen className="h-4 w-4 text-[var(--koma-accent)] shrink-0" />
                  <h2 className="font-display text-xl sm:text-2xl font-bold truncate">
                    {chapter
                      ? `${tr("Том", "Vol.")} ${chapter.volumeNumber ?? 1} · ${chapter.title}`
                      : tr("Редактор главы ранобэ", "Light Novel Chapter Editor")}
                  </h2>
                </div>
                <div className="font-mono-tech text-[11px] text-[var(--koma-text-muted)]">
                  {tr(
                    `Слов: ${totalWords.toLocaleString("ru-RU")} · Знаков: ${totalChars.toLocaleString("ru-RU")} · Блоков: ${sortedLayers.length}`,
                    `Words: ${totalWords.toLocaleString()} · Chars: ${totalChars.toLocaleString()} · Blocks: ${sortedLayers.length}`,
                  )}
                </div>
              </div>

              {canManage && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      pushHistoryBeforeMutation();
                      const cleaned = runTypographerOnGraph(currentGraph, locale);
                      applyAtomicGraph(cleaned);
                      void flushDraftAutosave(cleaned);
                      showMessage(
                        "ok",
                        tr(
                          "Автотипограф почистил главу (тире, кавычки, пробелы)!",
                          "Auto-typographer cleaned the chapter!",
                        ),
                      );
                    }}
                    title={tr(
                      "Убрать мусор буфера обмена, исправить тире в репликах и кавычки-ёлочки",
                      "Clean clipboard junk, dialogue em-dashes, and quotes",
                    )}
                  >
                    <Wand2 className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                    {tr("Автотипограф", "Typographer")}
                  </Button>

                  <Button
                    size="sm"
                    variant={lnHighlightDialogues ? "plate" : "outline"}
                    onClick={() => setLnHighlightDialogues((v) => !v)}
                    title={tr(
                      "Приглушить описания и подсветить только прямую речь для вычитки ритма",
                      "Dim narration and highlight direct speech lines",
                    )}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {tr("Подсветка реплик", "Highlight Dialogue")}
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setRanobeToolsTab("import");
                      setProdModalOpen(true);
                    }}
                  >
                    <FileUp className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                    {tr("Импорт", "Import")}
                  </Button>

                  <Button
                    size="sm"
                    variant="plate"
                    onClick={() => {
                      setRanobeToolsTab("export");
                      setProdModalOpen(true);
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {tr("Экспорт", "Export")}
                  </Button>
                </div>
              )}
            </div>

            {/* Quick Add Blocks Toolbar */}
            {canManage && activeChapterNode && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--koma-border)] pt-3 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    appendBlock({
                      id: `prose-${Math.random().toString(36).slice(2, 7)}`,
                      zIndex: 1,
                      content: {
                        type: "dialogue",
                        speaker: undefined,
                        text: "",
                        style: "narrationBox",
                        anchorX: 0.5,
                        anchorY: 0.5,
                        typingSpeedCps: 0,
                      },
                    })
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2.5 font-semibold hover:border-[var(--koma-accent)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                  <span>{tr("Абзац", "Paragraph")}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    appendBlock({
                      id: `hdr-${Math.random().toString(36).slice(2, 7)}`,
                      zIndex: 1,
                      content: {
                        type: "proseHeading",
                        text: tr("Часть I", "Part I"),
                      },
                    })
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 font-semibold hover:border-[var(--koma-accent)] cursor-pointer"
                >
                  <Heading2 className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                  <span>{tr("Подзаголовок", "Subheading")}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const firstChar = characters[0];
                    const firstEmo = firstChar
                      ? Object.keys(firstChar.emotions)[0]
                      : undefined;
                    appendBlock({
                      id: `pq-${Math.random().toString(36).slice(2, 7)}`,
                      zIndex: 1,
                      content: {
                        type: "portraitQuote",
                        characterId: firstChar?.id,
                        emotion: firstEmo,
                        speaker: firstChar?.name || tr("Персонаж", "Character"),
                        text: "",
                      },
                    });
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 font-semibold hover:border-[var(--koma-accent)] cursor-pointer"
                >
                  <Quote className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                  <span>{tr("Реплика с портретом", "Portrait Quote")}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    appendBlock({
                      id: `chat-${Math.random().toString(36).slice(2, 7)}`,
                      zIndex: 1,
                      content: {
                        type: "chatThread",
                        title: tr("Переписка / Чат", "Messenger Chat"),
                        messages: [
                          {
                            id: `m-${Math.random().toString(36).slice(2, 6)}`,
                            sender: characters[0]?.name || tr("Собеседник", "Contact"),
                            side: "left",
                            text: "",
                          },
                          {
                            id: `m-${Math.random().toString(36).slice(2, 6)}`,
                            sender: tr("Я", "Me"),
                            side: "right",
                            text: "",
                          },
                        ],
                      },
                    })
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 font-semibold hover:border-[var(--koma-accent)] cursor-pointer"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                  <span>{tr("Переписка / Чат", "Chat Thread")}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    appendBlock({
                      id: `sys-${Math.random().toString(36).slice(2, 7)}`,
                      zIndex: 1,
                      content: {
                        type: "systemBox",
                        title: tr("[ СИСТЕМА ]", "[ SYSTEM ]"),
                        tone: "cyan",
                        text: "",
                      },
                    })
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 font-semibold hover:border-sky-400 cursor-pointer"
                >
                  <TerminalSquare className="h-3.5 w-3.5 text-sky-400" />
                  <span>{tr("Системное окно", "System Box")}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    appendBlock({
                      id: `brk-${Math.random().toString(36).slice(2, 7)}`,
                      zIndex: 1,
                      content: {
                        type: "sceneBreak",
                        symbol: "* * *",
                      },
                    })
                  }
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 font-semibold hover:border-[var(--koma-accent)] cursor-pointer"
                >
                  <span className="font-mono-tech text-[11px] text-[var(--koma-accent)]">
                    * * *
                  </span>
                  <span>{tr("Разделитель", "Scene Break")}</span>
                </button>

                <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 font-semibold hover:border-[var(--koma-accent)]">
                  <ImagePlus className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                  <span>{tr("Иллюстрация", "Illustration")}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (!f || !detail) return;
                      setUploadingArt(true);
                      try {
                        const ev = await uploadMediaInstant(f, {
                          projectId: detail.project.id,
                          maxTileHeight: 1600,
                        });
                        if (ev.manifest) {
                          const m = ev.manifest;
                          appendBlock({
                            id: `ill-${m.assetId.slice(0, 6)}`,
                            zIndex: 1,
                            content: {
                              type: "tiledImage",
                              assetId: m.assetId,
                              totalWidth: m.totalWidth,
                              totalHeight: m.totalHeight,
                              tiles: m.tiles,
                              parallaxFactor: 0,
                              objectFit: "contain",
                            },
                          });
                        }
                      } finally {
                        setUploadingArt(false);
                      }
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            )}
          </div>

          {activeChapterNode && (
            <div className="rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-5 sm:p-7 space-y-4 shadow-xl">
              <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)]/60 px-3 py-2 text-[11px] text-[var(--koma-text-muted)]">
                {tr(
                  "Подсказка: введите «- » в начале строки для автозамены на книжное тире «— ». Поддерживаются *курсив*, **жирный** и умная вставка Ctrl+V из Google Docs / Word.",
                  "Tip: type “- ” at the start of a line for automatic em-dash “— ”. Supports *italic*, **bold**, and clean Ctrl+V paste from Google Docs / Word.",
                )}
              </div>

              <div className="space-y-4">
                {sortedLayers.map((layer, lIdx) => {
                  const controls = canManage && (
                    <div className="flex items-center gap-1 text-[10px] text-[var(--koma-text-muted)]">
                      <button
                        type="button"
                        disabled={lIdx === 0}
                        onClick={() => moveBlock(layer.id, -1)}
                        className="p-1 hover:text-[var(--koma-text)] disabled:opacity-25 cursor-pointer"
                        title={tr("Поднять блок выше", "Move block up")}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={lIdx === sortedLayers.length - 1}
                        onClick={() => moveBlock(layer.id, 1)}
                        className="p-1 hover:text-[var(--koma-text)] disabled:opacity-25 cursor-pointer"
                        title={tr("Опустить блок ниже", "Move block down")}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      {sortedLayers.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateSceneNode(activeChapterNode.id, (sn) => ({
                              ...sn,
                              layers: sn.layers.filter((x) => x.id !== layer.id),
                            }))
                          }
                          className="p-1 hover:text-rose-400 cursor-pointer"
                          title={tr("Удалить блок", "Delete block")}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );

                  if (layer.content.type === "tiledImage") {
                    const t0 = layer.content.tiles[0];
                    const u = t0 ? pickBestUrl(t0, 800) : "";
                    return (
                      <div
                        key={layer.id}
                        className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--koma-text-muted)]">
                          <span>{tr("Иллюстрация в тексте", "Inline Illustration")}</span>
                          {controls}
                        </div>
                        {u && (
                          <img
                            src={u}
                            alt="Inline illustration"
                            className="max-h-80 w-full rounded-lg object-contain"
                          />
                        )}
                      </div>
                    );
                  }

                  if (layer.content.type === "proseHeading") {
                    return (
                      <div
                        key={layer.id}
                        className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--koma-accent)]">
                          <span>{tr("Подзаголовок раздела", "Section Subheading")}</span>
                          {controls}
                        </div>
                        <input
                          type="text"
                          value={layer.content.text}
                          onChange={(e) =>
                            updateSceneNode(activeChapterNode.id, (sn) => ({
                              ...sn,
                              layers: sn.layers.map((x) =>
                                x.id === layer.id &&
                                x.content.type === "proseHeading"
                                  ? {
                                      ...x,
                                      content: {
                                        ...x.content,
                                        text: e.target.value,
                                      },
                                    }
                                  : x,
                              ),
                            }))
                          }
                          placeholder={tr("Например: Часть II. Ночной поезд", "e.g. Part II. Night Train")}
                          className="w-full bg-transparent font-display text-xl font-bold focus:outline-none"
                        />
                      </div>
                    );
                  }

                  if (layer.content.type === "sceneBreak") {
                    const currentSym = layer.content.symbol || "* * *";
                    return (
                      <div
                        key={layer.id}
                        className="rounded-xl border border-dashed border-[var(--koma-border)] bg-[var(--koma-bg)]/60 px-3.5 py-2.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-[var(--koma-text-muted)]">
                            {tr("Разделитель сцены", "Scene Break")}
                          </span>
                          <div className="flex items-center gap-1">
                            {["* * *", "— ✦ —", "❖ ❖ ❖", "───"].map((sym) => (
                              <button
                                key={sym}
                                type="button"
                                onClick={() =>
                                  updateSceneNode(activeChapterNode.id, (sn) => ({
                                    ...sn,
                                    layers: sn.layers.map((x) =>
                                      x.id === layer.id &&
                                      x.content.type === "sceneBreak"
                                        ? {
                                            ...x,
                                            content: {
                                              ...x.content,
                                              symbol: sym,
                                            },
                                          }
                                        : x,
                                    ),
                                  }))
                                }
                                className={`rounded px-2 py-0.5 font-mono-tech text-[11px] cursor-pointer ${
                                  currentSym === sym
                                    ? "bg-[var(--koma-accent)] text-white"
                                    : "bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                                }`}
                              >
                                {sym}
                              </button>
                            ))}
                            {controls}
                          </div>
                        </div>
                        <div className="py-1 text-center font-mono-tech text-sm tracking-[0.45em] text-[var(--koma-text-muted)] select-none">
                          {currentSym}
                        </div>
                      </div>
                    );
                  }

                  if (layer.content.type === "systemBox") {
                    const sb = layer.content;
                    const toneColors: Record<string, string> = {
                      cyan: "border-sky-400/50 bg-sky-500/8",
                      emerald: "border-emerald-400/50 bg-emerald-500/8",
                      amber: "border-amber-400/50 bg-amber-500/8",
                      crimson: "border-rose-400/50 bg-rose-500/8",
                    };
                    return (
                      <div
                        key={layer.id}
                        className={`rounded-xl border-2 p-3.5 space-y-2.5 font-mono-tech ${
                          toneColors[sb.tone ?? "cyan"] ?? toneColors.cyan
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                            <TerminalSquare className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                            <input
                              type="text"
                              value={sb.title ?? ""}
                              onChange={(e) =>
                                updateSceneNode(activeChapterNode.id, (sn) => ({
                                  ...sn,
                                  layers: sn.layers.map((x) =>
                                    x.id === layer.id &&
                                    x.content.type === "systemBox"
                                      ? {
                                          ...x,
                                          content: {
                                            ...x.content,
                                            title: e.target.value || undefined,
                                          },
                                        }
                                      : x,
                                  ),
                                }))
                              }
                              placeholder={tr("[ СИСТЕМА / СТАТУС ]", "[ SYSTEM / STATUS ]")}
                              className="h-7 min-w-[140px] flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 text-xs font-bold uppercase tracking-wider"
                            />
                            <select
                              value={sb.tone ?? "cyan"}
                              onChange={(e) =>
                                updateSceneNode(activeChapterNode.id, (sn) => ({
                                  ...sn,
                                  layers: sn.layers.map((x) =>
                                    x.id === layer.id &&
                                    x.content.type === "systemBox"
                                      ? {
                                          ...x,
                                          content: {
                                            ...x.content,
                                            tone: e.target.value as
                                              | "cyan"
                                              | "emerald"
                                              | "amber"
                                              | "crimson",
                                          },
                                        }
                                      : x,
                                  ),
                                }))
                              }
                              className="h-7 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 text-[11px] font-sans font-semibold"
                            >
                              <option value="cyan">{tr("Голубой", "Cyan")}</option>
                              <option value="emerald">{tr("Изумруд", "Emerald")}</option>
                              <option value="amber">{tr("Золото", "Gold")}</option>
                              <option value="crimson">{tr("Тревога", "Crimson")}</option>
                            </select>
                          </div>
                          {controls}
                        </div>
                        <textarea
                          rows={4}
                          value={sb.text}
                          onChange={(e) =>
                            updateSceneNode(activeChapterNode.id, (sn) => ({
                              ...sn,
                              layers: sn.layers.map((x) =>
                                x.id === layer.id &&
                                x.content.type === "systemBox"
                                  ? {
                                      ...x,
                                      content: {
                                        ...x.content,
                                        text: e.target.value,
                                      },
                                    }
                                  : x,
                              ),
                            }))
                          }
                          placeholder={tr(
                            "Уровень повышен! Получен навык «Пламя пепла» (Ранг B).\nСила: 14 -> 17\nВыносливость: 12 -> 15",
                            "Level Up! Acquired Skill [Ash Flame] (Rank B).\nSTR: 14 -> 17\nVIT: 12 -> 15",
                          )}
                          className="w-full resize-y rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)]/80 p-2.5 text-xs leading-relaxed focus:border-sky-400 focus:outline-none"
                        />
                      </div>
                    );
                  }

                  if (layer.content.type === "portraitQuote") {
                    const pq = layer.content;
                    const charDef = pq.characterId
                      ? findCharacterDef(characters, pq.characterId)
                      : undefined;
                    const emoKeys = charDef
                      ? Object.keys(charDef.emotions)
                      : [];
                    const avatarUrl =
                      pq.avatarUrl ||
                      (charDef
                        ? (pq.emotion && charDef.emotions[pq.emotion]) ||
                          Object.values(charDef.emotions)[0]
                        : undefined);
                    return (
                      <div
                        key={layer.id}
                        className="rounded-xl border border-[var(--koma-accent)]/40 bg-[var(--koma-bg)] p-3.5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-[var(--koma-accent)] inline-flex items-center gap-1.5">
                            <Quote className="h-3.5 w-3.5" />
                            {tr("Реплика с портретом персонажа", "Portrait Character Quote")}
                          </span>
                          {controls}
                        </div>

                        <div className="flex items-start gap-3">
                          <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full border-2 border-[var(--koma-accent)] bg-[var(--koma-surface)] flex items-center justify-center text-xs font-bold">
                            {avatarUrl ? (
                              <img
                                src={avatarUrl}
                                alt={pq.speaker}
                                className="h-full w-full object-cover object-top"
                              />
                            ) : (
                              <span>
                                {(pq.speaker || "?").slice(0, 2).toUpperCase()}
                              </span>
                            )}
                          </div>

                          <div className="flex-1 min-w-0 space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              {characters.length > 0 && (
                                <select
                                  value={pq.characterId ?? ""}
                                  onChange={(e) => {
                                    const picked = characters.find(
                                      (c) => c.id === e.target.value,
                                    );
                                    const firstEmo = picked
                                      ? Object.keys(picked.emotions)[0]
                                      : undefined;
                                    updateSceneNode(activeChapterNode.id, (sn) => ({
                                      ...sn,
                                      layers: sn.layers.map((x) =>
                                        x.id === layer.id &&
                                        x.content.type === "portraitQuote"
                                          ? {
                                              ...x,
                                              content: {
                                                ...x.content,
                                                characterId: picked?.id,
                                                emotion: firstEmo,
                                                speaker:
                                                  picked?.name ||
                                                  x.content.speaker,
                                              },
                                            }
                                          : x,
                                      ),
                                    }));
                                  }}
                                  className="h-7 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 text-xs"
                                >
                                  <option value="">
                                    {tr("Свой персонаж...", "Custom speaker...")}
                                  </option>
                                  {characters.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name}
                                    </option>
                                  ))}
                                </select>
                              )}
                              {emoKeys.length > 0 && (
                                <select
                                  value={pq.emotion ?? ""}
                                  onChange={(e) =>
                                    updateSceneNode(activeChapterNode.id, (sn) => ({
                                      ...sn,
                                      layers: sn.layers.map((x) =>
                                        x.id === layer.id &&
                                        x.content.type === "portraitQuote"
                                          ? {
                                              ...x,
                                              content: {
                                                ...x.content,
                                                emotion:
                                                  e.target.value || undefined,
                                              },
                                            }
                                          : x,
                                      ),
                                    }))
                                  }
                                  className="h-7 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 text-xs"
                                >
                                  {emoKeys.map((em) => (
                                    <option key={em} value={em}>
                                      {em}
                                    </option>
                                  ))}
                                </select>
                              )}
                              <input
                                type="text"
                                value={pq.speaker}
                                onChange={(e) =>
                                  updateSceneNode(activeChapterNode.id, (sn) => ({
                                    ...sn,
                                    layers: sn.layers.map((x) =>
                                      x.id === layer.id &&
                                      x.content.type === "portraitQuote"
                                        ? {
                                            ...x,
                                            content: {
                                              ...x.content,
                                              speaker: e.target.value,
                                            },
                                          }
                                        : x,
                                    ),
                                  }))
                                }
                                placeholder={tr("Имя говорящего", "Speaker name")}
                                className="h-7 min-w-[140px] flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 text-xs font-semibold"
                              />
                            </div>

                            <textarea
                              rows={3}
                              value={pq.text}
                              onChange={(e) => {
                                const val = applyLiveAutoDash(e.target.value);
                                updateSceneNode(activeChapterNode.id, (sn) => ({
                                  ...sn,
                                  layers: sn.layers.map((x) =>
                                    x.id === layer.id &&
                                    x.content.type === "portraitQuote"
                                      ? {
                                          ...x,
                                          content: { ...x.content, text: val },
                                        }
                                      : x,
                                  ),
                                }));
                              }}
                              placeholder={tr("Реплика персонажа...", "Character quote...")}
                              className="w-full resize-y rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] p-2.5 text-sm leading-relaxed focus:border-[var(--koma-accent)] focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  }

                  if (layer.content.type === "chatThread") {
                    const ct = layer.content;
                    const updateMessages = (nextMsgs: ChatMessageItem[]) => {
                      updateSceneNode(activeChapterNode.id, (sn) => ({
                        ...sn,
                        layers: sn.layers.map((x) =>
                          x.id === layer.id && x.content.type === "chatThread"
                            ? {
                                ...x,
                                content: { ...x.content, messages: nextMsgs },
                              }
                            : x,
                        ),
                      }));
                    };
                    return (
                      <div
                        key={layer.id}
                        className="rounded-xl border border-sky-500/35 bg-[var(--koma-bg)] p-3.5 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <MessageCircle className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                            <input
                              type="text"
                              value={ct.title ?? ""}
                              onChange={(e) =>
                                updateSceneNode(activeChapterNode.id, (sn) => ({
                                  ...sn,
                                  layers: sn.layers.map((x) =>
                                    x.id === layer.id &&
                                    x.content.type === "chatThread"
                                      ? {
                                          ...x,
                                          content: {
                                            ...x.content,
                                            title: e.target.value || undefined,
                                          },
                                        }
                                      : x,
                                  ),
                                }))
                              }
                              placeholder={tr(
                                "Заголовок чата / СМС / Системного окна",
                                "Chat / SMS / System window title",
                              )}
                              className="h-7 min-w-0 flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 text-xs font-bold"
                            />
                          </div>
                          {controls}
                        </div>

                        <div className="space-y-2">
                          {ct.messages.map((msg, mIdx) => (
                            <div
                              key={msg.id}
                              className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] p-2.5 space-y-1.5"
                            >
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <select
                                  value={msg.side}
                                  onChange={(e) =>
                                    updateMessages(
                                      ct.messages.map((m, i) =>
                                        i === mIdx
                                          ? {
                                              ...m,
                                              side: e.target.value as
                                                | "left"
                                                | "right"
                                                | "system",
                                            }
                                          : m,
                                      ),
                                    )
                                  }
                                  className="h-7 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 text-[11px] font-semibold"
                                >
                                  <option value="left">
                                    {tr("Слева (собеседник)", "Left (contact)")}
                                  </option>
                                  <option value="right">
                                    {tr("Справа (герой)", "Right (protagonist)")}
                                  </option>
                                  <option value="system">
                                    {tr("Система / Уведомление", "System / Alert")}
                                  </option>
                                </select>
                                {msg.side !== "system" && (
                                  <input
                                    type="text"
                                    value={msg.sender}
                                    onChange={(e) =>
                                      updateMessages(
                                        ct.messages.map((m, i) =>
                                          i === mIdx
                                            ? { ...m, sender: e.target.value }
                                            : m,
                                        ),
                                      )
                                    }
                                    placeholder={tr("Имя отправителя", "Sender name")}
                                    className="h-7 min-w-[120px] flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 text-xs font-semibold"
                                  />
                                )}
                                {ct.messages.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateMessages(
                                        ct.messages.filter((_, i) => i !== mIdx),
                                      )
                                    }
                                    className="ml-auto p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                              <textarea
                                rows={2}
                                value={msg.text}
                                onChange={(e) =>
                                  updateMessages(
                                    ct.messages.map((m, i) =>
                                      i === mIdx
                                        ? { ...m, text: e.target.value }
                                        : m,
                                    ),
                                  )
                                }
                                placeholder={tr("Текст сообщения...", "Message text...")}
                                className="w-full resize-y rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2 text-xs focus:border-[var(--koma-accent)] focus:outline-none"
                              />
                            </div>
                          ))}
                        </div>

                        {canManage && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              updateMessages([
                                ...ct.messages,
                                {
                                  id: `m-${Math.random().toString(36).slice(2, 6)}`,
                                  sender:
                                    ct.messages[ct.messages.length - 1]?.side ===
                                    "left"
                                      ? tr("Я", "Me")
                                      : characters[0]?.name ||
                                        tr("Собеседник", "Contact"),
                                  side:
                                    ct.messages[ct.messages.length - 1]?.side ===
                                    "left"
                                      ? "right"
                                      : "left",
                                  text: "",
                                },
                              ])
                            }
                          >
                            <Plus className="h-3.5 w-3.5" />
                            {tr("Добавить сообщение", "Add Message")}
                          </Button>
                        )}
                      </div>
                    );
                  }

                  if (layer.content.type === "dialogue") {
                    return (
                      <div
                        key={layer.id}
                        className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                            {tr(`Текст главы · Блок #${lIdx + 1}`, `Chapter Prose · Block #${lIdx + 1}`)}
                          </span>
                          {controls}
                        </div>

                        <textarea
                          rows={10}
                          value={layer.content.text}
                          onChange={(e) => {
                            const val = applyLiveAutoDash(e.target.value);
                            updateSceneNode(activeChapterNode.id, (sn) => ({
                              ...sn,
                              layers: sn.layers.map((x) =>
                                x.id === layer.id &&
                                x.content.type === "dialogue"
                                  ? {
                                      ...x,
                                      content: {
                                        ...x.content,
                                        speaker: undefined,
                                        text: val,
                                      },
                                    }
                                  : x,
                              ),
                            }));
                          }}
                          onPaste={(e) => {
                            const html = e.clipboardData?.getData("text/html");
                            if (!html || !html.trim()) return;
                            const clean = parsePastedHtmlToRanobeText(html);
                            if (!clean) return;
                            e.preventDefault();
                            const ta = e.currentTarget;
                            const cur =
                              layer.content.type === "dialogue"
                                ? layer.content.text
                                : "";
                            const start = ta.selectionStart ?? cur.length;
                            const end = ta.selectionEnd ?? start;
                            const merged = applyLiveAutoDash(
                              cur.slice(0, start) + clean + cur.slice(end),
                            );
                            updateSceneNode(activeChapterNode.id, (sn) => ({
                              ...sn,
                              layers: sn.layers.map((x) =>
                                x.id === layer.id &&
                                x.content.type === "dialogue"
                                  ? {
                                      ...x,
                                      content: { ...x.content, text: merged },
                                    }
                                  : x,
                              ),
                            }));
                            showMessage(
                              "ok",
                              tr(
                                "Текст аккуратно вставлен с очисткой стилей (курсив и жирный сохранены).",
                                "Pasted cleanly (extra styling stripped, italics & bold preserved).",
                              ),
                            );
                          }}
                          placeholder={tr(
                            "Пишите или вставьте текст главы (Ctrl+V из Word / Google Docs). Пустая строка разделяет абзацы, «- » в начале строки сразу становится книжным тире «— »...",
                            "Write or paste chapter text (Ctrl+V from Word / Google Docs). Blank lines separate paragraphs, leading “- ” auto-converts to em-dash “— ”...",
                          )}
                          style={{
                            fontFamily:
                              "'Georgia', 'Cambria', 'Times New Roman', serif",
                          }}
                          className="w-full resize-y rounded-lg border border-transparent bg-transparent p-1 text-base leading-relaxed focus:border-[var(--koma-accent)]/40 focus:outline-none"
                        />

                        {lnHighlightDialogues &&
                          layer.content.text.trim() &&
                          renderDialogueHighlightPreview(layer.content.text)}
                      </div>
                    );
                  }
                  return null;
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  // ==========================================================================
  // SPECIALIZED WORKSPACE 3 & 4: VN & INTERACTIVE COMIC NODE GRAPH + STAGE CANVAS
  // ==========================================================================
  const renderNonlinearGraphWorkspace = () => {
    if (nonlinearView === "stage" && selectedNode) {
      const idx = Math.max(
        0,
        nodes.findIndex((n) => n.id === selectedNode.id),
      );
      return (
        <SceneCanvasWorkspace
          node={selectedNode}
          renderMode={renderMode}
          nodeIndex={idx}
          totalNodes={nodes.length}
          outgoingEdges={storyEdges.filter((e) => e.from === selectedNode.id)}
          characters={characters}
          dialogueTheme={dialogueTheme}
          onChangeNode={(nextNode) =>
            updateSceneNode(selectedNode.id, () => nextNode)
          }
          onUpdateEdge={(updated) => {
            pushHistoryBeforeMutation();
            setStoryEdges((eds) =>
              eds.map((e) => (e.id === updated.id ? updated : e)),
            );
          }}
          onUploadAudioDirect={
            allowAudio && canManage
              ? (file, ch) => handleUploadDirectAudio(selectedNode.id, file, ch)
              : undefined
          }
          onBackToGraph={() => setNonlinearView("graph")}
          onSelectAdjacentNode={selectAdjacentNode}
          onContinueScene={() => continueSceneNode(selectedNode.id)}
          onPlayFromHere={() => {
            setPlaytestStartNode(selectedNode.id);
            setPlaytestOpen(true);
          }}
          onOpenDialogueStyle={() => setStyleModalOpen(true)}
          onOpenBatchScript={() => setBatchScriptOpen(true)}
        />
      );
    }

    return (
      <div className="relative flex-1 h-full flex flex-col">
        {/* Top Floating Mode Pill: Node Graph vs Full Stage Canvas vs Scene Grid */}
        <div className="absolute left-3 top-3 z-20 flex flex-wrap items-center gap-1 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)]/95 p-1 text-xs shadow-lg backdrop-blur-sm">
          <button
            type="button"
            onClick={() => setNonlinearView("graph")}
            className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
              nonlinearView === "graph"
                ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
            }`}
          >
            {tr("Граф ветвлений", "Story Graph")}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!selectedNodeId && nodes[0]) {
                setSelectedNodeId(nodes[0].id);
              }
              setNonlinearView("stage");
            }}
            title={tr(
              "Открыть большой холст сцены (или дважды кликните по узлу графа)",
              "Open full Stage Canvas (or double-click any graph node)",
            )}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
              nonlinearView === "stage"
                ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                : "text-[var(--koma-accent)] hover:bg-[var(--koma-bg)]"
            }`}
          >
            <MonitorPlay className="h-3.5 w-3.5" />
            {tr("Режим сцены", "Stage Canvas")}
          </button>
          <button
            type="button"
            onClick={() => setNonlinearView("grid")}
            className={`rounded-md px-2.5 py-1 font-semibold cursor-pointer ${
              nonlinearView === "grid"
                ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
            }`}
          >
            {tr("Карточки", "Cards")} ({nodes.length})
          </button>
        </div>

        {/* Top-Right MiniMap Toggle Pill */}
        {nonlinearView === "graph" && (
          <div className="hidden md:flex absolute right-3 top-3 z-20 items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMiniMap((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold shadow-md backdrop-blur-sm cursor-pointer ${
                showMiniMap
                  ? "border-[var(--koma-border-strong)] bg-[#0a0f18]/95 text-[var(--koma-text)]"
                  : "border-[var(--koma-border)] bg-[var(--koma-surface)]/90 text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              <MapIcon className="h-3 w-3 text-[var(--koma-accent)]" />
              <span>
                {showMiniMap
                  ? tr("Скрыть радар", "Hide radar")
                  : tr("Радар графа", "Graph radar")}
              </span>
            </button>
          </div>
        )}

        {nonlinearView === "grid" ? (
          <div className="flex-1 overflow-y-auto p-4 pt-14 sm:p-6 sm:pt-16">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {nodes.map((fn) => {
                const sn = fn.data.sceneNode;
                const isSelected = sn.id === selectedNodeId;
                const imgLayer = sn.layers.find(
                  (
                    l,
                  ): l is Layer & {
                    content: Extract<Layer["content"], { type: "tiledImage" }>;
                  } => l.content.type === "tiledImage",
                );
                const firstDlg = sn.layers.find(
                  (
                    l,
                  ): l is Layer & {
                    content: Extract<Layer["content"], { type: "dialogue" }>;
                  } => l.content.type === "dialogue",
                );
                const tile = imgLayer?.content.tiles[0];
                const url = tile ? pickBestUrl(tile, 480) : undefined;

                return (
                  <button
                    key={sn.id}
                    type="button"
                    onClick={() => focusScene(sn.id, true)}
                    onDoubleClick={() => {
                      setSelectedNodeId(sn.id);
                      setNonlinearView("stage");
                    }}
                    className={`flex items-start gap-3 rounded-xl border bg-[var(--koma-surface)] p-3 text-left transition-all cursor-pointer ${
                      isSelected
                        ? "border-[var(--koma-accent)] ring-2 ring-[var(--koma-accent)]/30"
                        : "border-[var(--koma-border)] hover:border-[var(--koma-border-strong)]"
                    }`}
                  >
                    <div className="h-20 w-24 shrink-0 overflow-hidden rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)]">
                      <CoverThumbnail
                        url={url}
                        thumbhash={tile?.thumbhash}
                        alt={sn.title}
                        className="h-full w-full"
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate font-bold">{sn.title}</span>
                        {sn.id === entryNodeId && (
                          <span className="shrink-0 rounded bg-[var(--koma-accent)] px-1.5 py-0.2 text-[9px] font-bold text-white">
                            {tr("Старт", "Start")}
                          </span>
                        )}
                      </div>
                      <p className="line-clamp-2 text-[11px] text-[var(--koma-text-muted)]">
                        {firstDlg
                          ? `${firstDlg.content.speaker ? `${firstDlg.content.speaker}: ` : ""}${firstDlg.content.text}`
                          : tr("Без текстовых реплик", "No dialogue lines")}
                      </p>
                      <div className="text-[10px] text-[var(--koma-accent-soft)]">
                        {tr("Переходов", "Links")}:{" "}
                        {storyEdges.filter((e) => e.from === sn.id).length} ·{" "}
                        {tr("Двойной клик — холст", "Double-click — stage")}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="relative flex-1 h-full">
            <ReactFlow
              nodes={nodes}
              edges={flowEdges}
              nodeTypes={nodeTypes}
              onNodesChange={(changes) => {
                const removedIds = changes
                  .filter((c) => c.type === "remove")
                  .map((c) => c.id);
                const nonRemove = changes.filter((c) => c.type !== "remove");
                if (nonRemove.length > 0) {
                  onNodesChange(nonRemove);
                }
                if (removedIds.length > 0) {
                  deleteSceneNodes(removedIds);
                }
              }}
              onConnect={handleConnect}
              onNodeDragStart={() => {
                dragBeforeSnapshotRef.current = structuredClone(
                  latestGraphRef.current,
                );
              }}
              onNodeDragStop={() => {
                if (dragBeforeSnapshotRef.current) {
                  pastRef.current = [
                    ...pastRef.current.slice(-49),
                    dragBeforeSnapshotRef.current,
                  ];
                  futureRef.current = [];
                  dragBeforeSnapshotRef.current = null;
                  syncHistoryCounts();
                  scheduleAutosave();
                }
              }}
              onNodeClick={(_, node) => {
                setSelectedNodeId(node.id);
                setSelectedEdgeId(null);
                setRightOpen(true);
              }}
              onNodeDoubleClick={(_, node) => {
                setSelectedNodeId(node.id);
                setSelectedEdgeId(null);
                setRightOpen(true);
                setNonlinearView("stage");
              }}
              onEdgeClick={(_, edge) => {
                setSelectedEdgeId(edge.id);
                setSelectedNodeId(null);
                setRightOpen(true);
              }}
              onPaneClick={() => {
                setSelectedEdgeId(null);
              }}
              onEdgesDelete={(deleted) => {
                if (deleted.length === 0) return;
                pushHistoryBeforeMutation();
                const ids = new Set(deleted.map((d) => d.id));
                setStoryEdges((eds) => eds.filter((e) => !ids.has(e.id)));
              }}
              selectionKeyCode="Shift"
              multiSelectionKeyCode={["Shift", "Control", "Meta"]}
              snapToGrid
              snapGrid={[16, 16]}
              deleteKeyCode={["Delete"]}
              minZoom={0.2}
              maxZoom={1.8}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={24} size={1} color="var(--koma-border)" />
              <Controls position="bottom-left" className="hidden sm:flex" />
              {showMiniMap && (
                <MiniMap
                  pannable
                  zoomable
                  position="top-right"
                  style={{
                    marginTop: 44,
                    marginRight: 12,
                    width: 176,
                    height: 112,
                    backgroundColor: "rgba(8, 12, 20, 0.94)",
                    borderRadius: 10,
                    border: "1px solid rgba(255, 255, 255, 0.16)",
                    boxShadow: "0 12px 30px rgba(0, 0, 0, 0.55)",
                    overflow: "hidden",
                  }}
                  className="hidden md:block"
                  maskColor="rgba(4, 7, 13, 0.72)"
                  maskStrokeColor="#f59e0b"
                  maskStrokeWidth={1.5}
                  nodeBorderRadius={4}
                  nodeColor={(n) => {
                    const data = n.data as KomaFlowNode["data"] | undefined;
                    if (data?.isEntry) return "#f43f5e";
                    switch (data?.sceneNode?.kind) {
                      case "ending":
                        return "#10b981";
                      case "puzzle":
                        return "#d946ef";
                      case "choiceHub":
                        return "#f59e0b";
                      default:
                        return "#38bdf8";
                    }
                  }}
                />
              )}
            </ReactFlow>
          </div>
        )}

        {/* Floating Bottom-Center Creation Dock for VN & Hybrid Comics */}
        <div className="absolute bottom-3 left-1/2 z-20 flex max-w-[96vw] -translate-x-1/2 items-center gap-1.5 overflow-x-auto rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)]/95 p-1.5 shadow-2xl backdrop-blur-md">
          {selectedNodeId && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => continueSceneNode(selectedNodeId)}
              title={tr(
                "Продолжить сцену: скопировать фон, героев и погоду в новую связанную сцену",
                "Continue scene: clone background, sprites, and weather into a linked scene",
              )}
            >
              <CopyPlus className="h-3.5 w-3.5 text-emerald-400" />
              {tr("Продолжить сцену", "Continue scene")}
            </Button>
          )}
          <Button
            size="sm"
            variant="plate"
            onClick={() => addSceneNode("scene", selectedNodeId ?? undefined)}
          >
            <Plus className="h-3.5 w-3.5" />
            {tr("Пустая сцена", "Blank scene")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              addSceneNode("choiceHub", selectedNodeId ?? undefined)
            }
          >
            <GitBranch className="h-3.5 w-3.5" />
            {tr("Развилка", "Choice")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => addSceneNode("puzzle", selectedNodeId ?? undefined)}
          >
            <Puzzle className="h-3.5 w-3.5 text-fuchsia-400" />
            {tr("Загадка", "Puzzle")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => addSceneNode("ending", selectedNodeId ?? undefined)}
          >
            {tr("Финал", "Ending")}
          </Button>
          {canManage && renderMode === "hybridComic" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setBulkOpen(true)}
            >
              <Layers className="h-3.5 w-3.5" />
              {tr("Пачка кадров", "Batch frames")}
            </Button>
          )}
          {nonlinearView === "graph" && (
            <>
              <div className="mx-0.5 h-5 w-px bg-[var(--koma-border)] hidden sm:block" />
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 hidden sm:inline-flex"
                onClick={handleAutoLayout}
                title={tr("Выровнять граф по колонкам", "Auto-layout columns")}
              >
                <LayoutGrid className="h-4 w-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 hidden sm:inline-flex"
                onClick={() => fitView({ padding: 0.2, duration: 250 })}
                title={tr("Вписать весь граф в экран", "Fit graph to view")}
              >
                <Maximize2 className="h-4 w-4" />
              </Button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 h-dvh w-screen flex flex-col overflow-hidden bg-[var(--koma-bg)] text-[var(--koma-text)]">
      {/* ======================================================================
          TOP STUDIO HEADER (DESKTOP + MOBILE + RU/EN SWITCHER)
          ====================================================================== */}
      <header className="z-30 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 sm:px-3">
        <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
          <Link to={`/title/${slug}`} className="shrink-0">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              title={tr("На страницу произведения", "Back to title page")}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>

          <Button
            variant={leftOpen ? "secondary" : "ghost"}
            size="icon"
            className="h-8 w-8 hidden lg:inline-flex shrink-0"
            onClick={() => setLeftOpen((v) => !v)}
            title={tr("Боковая панель главы", "Toggle chapter sidebar")}
          >
            <PanelLeft className="h-4 w-4" />
          </Button>

          <div className="hidden xl:block truncate text-sm font-bold max-w-[160px]">
            {detail?.project.title}
          </div>

          {detail && (
            <div className="flex items-center gap-1 shrink-0">
              {chapter &&
                canManage &&
                (isLightNovel || isManga || isComic || isManhwa) && (
                  <select
                    value={chapter.volumeNumber ?? 1}
                    disabled={isBusyUploading}
                    onChange={(e) =>
                      void handleChangeActiveChapterVolume(
                        Number(e.target.value),
                      )
                    }
                    title={tr("Том текущей главы", "Current chapter volume")}
                    className="h-8 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-1.5 font-mono-tech text-[11px] font-bold text-[var(--koma-accent)] disabled:opacity-50"
                  >
                    {Array.from({ length: 30 }, (_, i) => i + 1).map((v) => (
                      <option key={v} value={v}>
                        {tr(`Том ${v}`, `Vol.${v}`)}
                      </option>
                    ))}
                  </select>
                )}
              <select
                value={chapter?.slug ?? ""}
                disabled={isBusyUploading}
                onChange={(e) => setSearchParams({ chapter: e.target.value })}
                className="h-8 max-w-[115px] sm:max-w-[175px] truncate rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 text-xs font-medium disabled:opacity-50"
              >
                {detail.chapters.map((ch) => (
                  <option key={ch.id} value={ch.slug}>
                    {isLightNovel || isManga
                      ? `${tr("Т.", "V.")}${ch.volumeNumber ?? 1} · ${ch.title}`
                      : ch.title}
                  </option>
                ))}
              </select>
              {canManage && (
                <Button
                  size="icon"
                  variant="outline"
                  disabled={isBusyUploading}
                  className="h-8 w-8 hidden sm:inline-flex shrink-0"
                  onClick={async () => {
                    const nextNum = detail.chapters.length + 1;
                    const created = await createChapter(detail.project.slug, {
                      title: `${tr("Глава", "Chapter")} ${nextNum}`,
                      volumeNumber: chapter?.volumeNumber ?? 1,
                    });
                    const refreshed = await fetchProject(detail.project.slug);
                    setDetail(refreshed);
                    setSearchParams({ chapter: created.slug });
                  }}
                  title={tr("Создать новую главу", "Create new chapter")}
                >
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          )}

          {/* Undo / Redo */}
          <div className="hidden sm:flex shrink-0 items-center rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)]">
            <button
              type="button"
              disabled={historyCounts.past === 0 || isBusyUploading}
              onClick={handleUndo}
              title={tr("Отменить (Ctrl+Z)", "Undo (Ctrl+Z)")}
              className="flex h-8 w-8 items-center justify-center hover:bg-[var(--koma-surface-elevated)] disabled:opacity-35 cursor-pointer"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={historyCounts.future === 0 || isBusyUploading}
              onClick={handleRedo}
              title={tr("Повторить (Ctrl+Y)", "Redo (Ctrl+Y)")}
              className="flex h-8 w-8 items-center justify-center border-l border-[var(--koma-border)] hover:bg-[var(--koma-surface-elevated)] disabled:opacity-35 cursor-pointer"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {autosaveLabel && canManage && (
            <span className="hidden sm:inline max-w-[200px] truncate text-[11px] text-[var(--koma-text-muted)]">
              {autosaveLabel}
            </span>
          )}
        </div>

        {/* Right Studio Actions */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {!canManage && (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 text-[11px] font-semibold text-amber-200 cursor-pointer"
            >
              <Lock className="h-3 w-3" />
              <span className="hidden md:inline">
                {tr("Войти за автора", "Sign in as author")}
              </span>
            </button>
          )}

          {canManage && (
            <>
              <Button
                size="icon"
                variant="ghost"
                className="h-8 w-8 hidden md:inline-flex"
                onClick={() => setMediaLibOpen(true)}
                title={tr("Медиатека проекта", "Project media library")}
              >
                <FolderOpen className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 px-2.5 text-xs hidden sm:inline-flex"
                onClick={openShareToFeed}
                title={tr(
                  "Отправить текущий отрывок или кадр в «Ленту сцен и отрывков»",
                  "Share current excerpt or frame to the discovery Feed",
                )}
              >
                <Send className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                <span className="hidden xl:inline">
                  {tr("В ленту", "To Feed")}
                </span>
              </Button>
              {!isLinearFormat && !isLightNovel && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 px-2.5 text-xs hidden sm:inline-flex"
                  onClick={() => setProdModalOpen(true)}
                  title={tr(
                    "Экспорт HTML5 / Ren'Py, CSV-локализация, массовая замена и откат версий",
                    "HTML5 / Ren'Py export, CSV localization, mass replace & version history",
                  )}
                >
                  <Archive className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                  <span className="hidden lg:inline">
                    {tr("Экспорт / Тулзы", "Export / Tools")}
                  </span>
                </Button>
              )}
            </>
          )}

          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={`hidden sm:inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium cursor-pointer ${
                  !chapterHasPublishableArt || emptyNodes.length > 0
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                    : report?.isValid
                      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-400"
                      : "border-rose-500/45 bg-rose-500/15 text-rose-300"
                }`}
              >
                {!chapterHasPublishableArt ? (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">
                      {isComic
                        ? tr("Нет кадров", "No panels")
                        : isManhwa
                          ? tr("Нет полос", "No strips")
                          : isManga
                            ? tr("Нет страниц", "No pages")
                            : tr("Пусто", "Empty")}
                    </span>
                  </>
                ) : emptyNodes.length > 0 ? (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">
                      {tr("Пустых", "Empty")}: {emptyNodes.length}
                    </span>
                  </>
                ) : report?.isValid ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span className="hidden md:inline">
                      {tr("Готово", "Ready")}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-3.5 w-3.5" />
                    <span>{errorDiagnostics.length}</span>
                  </>
                )}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-80 p-3 space-y-2.5">
              <div className="text-xs font-bold">
                {tr("Проверка готовности главы", "Chapter readiness check")}
              </div>
              {!chapterHasPublishableArt ? (
                <p className="text-xs text-[var(--koma-text-muted)]">
                  {tr(
                    "Глава пока пуста: загрузите хотя бы один кадр или иллюстрацию.",
                    "Chapter is empty: upload at least one page or illustration.",
                  )}
                </p>
              ) : emptyNodes.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs text-amber-200/90 leading-relaxed">
                    {tr(
                      `Остались незаполненные заглушки (${emptyNodes.length} шт.): `,
                      `Unfilled placeholder nodes (${emptyNodes.length}): `,
                    )}
                    <strong>
                      {emptyNodes
                        .slice(0, 3)
                        .map((n) => n.title)
                        .join(", ")}
                    </strong>
                    .
                  </p>
                  {canManage && nodes.length > emptyNodes.length && (
                    <Button
                      size="sm"
                      variant="plate"
                      className="w-full text-[11px]"
                      onClick={() =>
                        deleteSceneNodes(emptyNodes.map((n) => n.id))
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {tr("Удалить пустые заглушки", "Remove empty stubs")} (
                      {emptyNodes.length})
                    </Button>
                  )}
                </div>
              ) : errorDiagnostics.length === 0 ? (
                <p className="text-xs text-[var(--koma-text-muted)]">
                  {tr(
                    "Все страницы и сюжетные переходы проверены — глава готова к публикации.",
                    "All pages and branches passed validation — chapter is ready to publish.",
                  )}
                </p>
              ) : (
                <div className="space-y-1.5 max-h-60 overflow-y-auto">
                  {errorDiagnostics.map((d, idx) => (
                    <button
                      key={`${d.code}-${idx}`}
                      type="button"
                      onClick={() => {
                        if (d.nodeIds[0]) focusScene(d.nodeIds[0], true);
                      }}
                      className="flex w-full items-start gap-2 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2 text-left text-xs hover:border-[var(--koma-accent)] cursor-pointer"
                    >
                      {d.severity === "error" ? (
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      )}
                      <span>{humanDiagMap[d.code] ?? d.message}</span>
                    </button>
                  ))}
                </div>
              )}
            </PopoverContent>
          </Popover>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setPlaytestStartNode(null);
              setPlaytestOpen(true);
            }}
          >
            <Play className="h-3.5 w-3.5" />
            <span className="hidden md:inline">
              {tr("Предпросмотр", "Preview")}
            </span>
          </Button>

          {canManage && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  createLocalSnapshot(
                    tr("Ручное сохранение", "Manual save"),
                  );
                  void handleSave();
                }}
                disabled={saving}
              >
                <Save className="h-3.5 w-3.5" />
                <span className="hidden md:inline">
                  {saving ? "..." : tr("Сохранить", "Save")}
                </span>
              </Button>

              <Button
                size="sm"
                variant="plate"
                onClick={handlePublish}
                disabled={publishing || !isReadyToPublish}
              >
                <Rocket className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {chapter?.isPublished
                    ? tr("Обновить релиз", "Update release")
                    : tr("Опубликовать", "Publish")}
                </span>
              </Button>
            </>
          )}

          {/* Theme + RU/EN Switcher Visible on Both Desktop & Mobile! */}
          <ThemeSwitcher />

          <Button
            variant={rightOpen ? "secondary" : "ghost"}
            size="icon"
            className="h-8 w-8 hidden lg:inline-flex"
            onClick={() => setRightOpen((v) => !v)}
            title={tr("Инспектор выбранного кадра", "Toggle inspector")}
          >
            <PanelRight className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {pendingBatchReplace && canManage && (
        <div className="z-25 flex flex-wrap items-center justify-between gap-2 border-b border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs text-sky-100">
          <span>
            {tr(
              `Загружено файлов: ${pendingBatchReplace.files.length} (совпадают по номерам с существующими страницами: ${pendingBatchReplace.matchedCount}). Обновить картинки на месте без потери рамок Guided View и ачивок?`,
              `${pendingBatchReplace.files.length} file(s) dropped (${pendingBatchReplace.matchedCount} match existing page numbers). Replace images in-place keeping Guided View & awards?`,
            )}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant="plate"
              className="h-7 px-2.5 text-[11px]"
              onClick={() =>
                void handleQuickDropOrPickFiles(
                  pendingBatchReplace.files,
                  "replaceMatched",
                )
              }
            >
              {tr("Обновить совпадающие", "Replace Matched")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-[11px]"
              onClick={() =>
                void handleQuickDropOrPickFiles(
                  pendingBatchReplace.files,
                  "append",
                )
              }
            >
              {tr("Добавить в конец", "Append to End")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-[11px]"
              onClick={() => setPendingBatchReplace(null)}
            >
              {tr("Отмена", "Cancel")}
            </Button>
          </div>
        </div>
      )}

      {offlineRecoveryDraft && canManage && (
        <div className="z-25 flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs text-amber-100">
          <span>
            {tr(
              `Найден более свежий локальный черновик в кэше браузера (${new Date(offlineRecoveryDraft.savedAt).toLocaleTimeString()}). Восстановить?`,
              `Newer offline draft found in browser cache (${new Date(offlineRecoveryDraft.savedAt).toLocaleTimeString()}). Restore it?`,
            )}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="plate"
              className="h-7 px-2.5 text-[11px]"
              onClick={() => {
                pushHistoryBeforeMutation();
                applyAtomicGraph(offlineRecoveryDraft.graph);
                void flushDraftAutosave(offlineRecoveryDraft.graph);
                setOfflineRecoveryDraft(null);
                showMessage(
                  "ok",
                  tr(
                    "Локальный черновик восстановлен!",
                    "Offline draft restored!",
                  ),
                );
              }}
            >
              {tr("Восстановить", "Restore")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-[11px]"
              onClick={() => {
                if (detail && chapter) {
                  try {
                    localStorage.removeItem(
                      `koma_studio_draft_${detail.project.slug}_${chapter.slug}`,
                    );
                    localStorage.setItem(
                      `koma_studio_synced_${detail.project.slug}_${chapter.slug}`,
                      JSON.stringify(currentGraph),
                    );
                  } catch {
                    // ignore
                  }
                }
                setOfflineRecoveryDraft(null);
              }}
            >
              {tr("Отбросить", "Discard")}
            </Button>
          </div>
        </div>
      )}

      {/* ======================================================================
          MAIN STUDIO BODY (3-PANE ON DESKTOP, CLEAN TABBED VIEWS ON MOBILE!)
          ====================================================================== */}
      <div className="relative flex flex-1 overflow-hidden">
        {toast && (
          <div
            className={`pointer-events-none absolute left-1/2 top-3 z-50 -translate-x-1/2 rounded-lg border px-4 py-2 text-xs font-semibold shadow-xl ${
              toast.kind === "ok"
                ? "border-emerald-500/40 bg-[#0d1f18] text-emerald-300"
                : "border-rose-500/50 bg-[#241016] text-rose-200"
            }`}
          >
            {toast.text}
          </div>
        )}

        {leftOpen && (
          <aside className="hidden lg:flex w-72 shrink-0 flex-col border-r border-[var(--koma-border)] bg-[var(--koma-surface)] overflow-y-auto">
            {renderChapterAndLogicSidebarContent()}
          </aside>
        )}

        {mobilePane === "chapter" && (
          <div className="flex-1 overflow-y-auto bg-[var(--koma-surface)] lg:hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--koma-border)] p-3.5">
              {canManage && (
                <>
                  <Button
                    size="sm"
                    variant="plate"
                    onClick={() => setBulkOpen(true)}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    {tr("Пачка страниц", "Batch pages")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setMediaLibOpen(true)}
                  >
                    <FolderOpen className="h-3.5 w-3.5" />
                    {tr("Медиатека", "Media")}
                  </Button>
                  {detail && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={isBusyUploading}
                      onClick={async () => {
                        const nextNum = detail.chapters.length + 1;
                        const created = await createChapter(
                          detail.project.slug,
                          {
                            title: `${tr("Глава", "Chapter")} ${nextNum}`,
                          },
                        );
                        const refreshed = await fetchProject(
                          detail.project.slug,
                        );
                        setDetail(refreshed);
                        setSearchParams({ chapter: created.slug });
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {tr("Новая глава", "New chapter")}
                    </Button>
                  )}
                </>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={handleUndo}
                disabled={historyCounts.past === 0}
              >
                <Undo2 className="h-3.5 w-3.5" />
                {tr("Отменить", "Undo")}
              </Button>
            </div>
            {renderChapterAndLogicSidebarContent()}
          </div>
        )}

        <div
          className={`flex-1 h-full overflow-hidden ${
            mobilePane === "workspace" ? "flex" : "hidden lg:flex"
          }`}
        >
          {isManga || isComic
            ? renderMangaStoryboardWorkspace()
            : isManhwa
              ? renderManhwaSeamWorkspace()
              : isLightNovel
                ? renderLightNovelWorkspace()
                : renderNonlinearGraphWorkspace()}
        </div>

        <aside
          className={`w-full lg:w-[390px] shrink-0 border-l border-[var(--koma-border)] bg-[var(--koma-surface)] overflow-y-auto ${
            mobilePane === "inspector"
              ? "block"
              : rightOpen
                ? "hidden lg:block"
                : "hidden"
          }`}
        >
          {selectedNode ? (
            <SceneInspector
              node={selectedNode}
              renderMode={renderMode}
              allNodes={
                isLinearFormat
                  ? orderedLinearNodes
                  : nodes.map((n) => n.data.sceneNode)
              }
              pageIndex={
                isLinearFormat
                  ? selectedLinearIndex
                  : Math.max(
                      0,
                      nodes.findIndex((n) => n.id === selectedNode.id),
                    )
              }
              totalPages={
                isLinearFormat ? orderedLinearNodes.length : nodes.length
              }
              isEntry={selectedNode.id === entryNodeId}
              outgoingEdges={storyEdges.filter(
                (e) => e.from === selectedNode.id,
              )}
              variables={variables}
              speakerPresets={speakerPresets}
              characters={characters}
              dialogueTheme={dialogueTheme}
              bubblePresets={bubblePresets}
              isStageOpen={nonlinearView === "stage"}
              uploadingArt={uploadingArt}
              onAddSpeakerPreset={(sp) =>
                setCustomSpeakers((prev) =>
                  prev.includes(sp) ? prev : [...prev, sp],
                )
              }
              onQuickCreateVariable={quickCreateVariable}
              onOpenStageCanvas={() => setNonlinearView("stage")}
              onContinueScene={
                !isLinearFormat
                  ? () => continueSceneNode(selectedNode.id)
                  : undefined
              }
              onOpenDialogueStyle={() => setStyleModalOpen(true)}
              onOpenBatchScript={() => setBatchScriptOpen(true)}
              onSaveBubblePreset={(name: string, style: BubbleStyle) => {
                pushHistoryBeforeMutation();
                setBubblePresets((prev) => [
                  ...prev,
                  {
                    id: `bp-${Math.random().toString(36).slice(2, 7)}`,
                    name,
                    style: structuredClone(style),
                  },
                ]);
                showMessage(
                  "ok",
                  tr(
                    `Пресет облачка «${name}» сохранён.`,
                    `Saved bubble preset '${name}'.`,
                  ),
                );
              }}
              onMakeEntry={() => {
                pushHistoryBeforeMutation();
                setEntryNodeId(selectedNode.id);
              }}
              onPlayFromHere={() => {
                setPlaytestStartNode(selectedNode.id);
                setPlaytestOpen(true);
              }}
              onDuplicateNode={() => duplicateSceneNode(selectedNode.id)}
              onOpenMediaLibrary={() => setMediaLibOpen(true)}
              onChange={(nextNode) =>
                updateSceneNode(selectedNode.id, () => nextNode)
              }
              onUploadArt={(file) =>
                handleUploadSceneArtwork(selectedNode.id, file)
              }
              onUploadAudioDirect={
                allowAudio
                  ? (file, ch) =>
                      handleUploadDirectAudio(selectedNode.id, file, ch)
                  : undefined
              }
              onUploadAchievementIcon={handleUploadAchievementIcon}
              onUploadSpriteImage={(f) =>
                handleUploadSpriteOrFramePng(
                  f,
                  tr("PNG-спрайт загружен.", "PNG sprite uploaded."),
                )
              }
              onSplitSpreadPage={
                isManga || isComic
                  ? () => handleSplitSpreadPage(selectedNode.id)
                  : undefined
              }
              onMergeWithNextPage={
                isManga || isComic
                  ? () => handleMergeWithNextPage(selectedNode.id)
                  : undefined
              }
              onMoveLinearOrder={
                isLinearFormat
                  ? (delta) => moveLinearNodeOrder(selectedNode.id, delta)
                  : undefined
              }
              onSelectAdjacentNode={selectAdjacentNode}
              onAddConnectedScene={(kind) =>
                addSceneNode(kind, selectedNode.id)
              }
              onAddEdge={(toId, asChoice) => {
                if (selectedNode.kind === "ending") {
                  showMessage(
                    "err",
                    tr(
                      "Из сцены-финала нельзя вести переходы дальше.",
                      "Ending scenes cannot have outgoing transitions.",
                    ),
                  );
                  return;
                }
                pushHistoryBeforeMutation();
                const newE: StoryEdge = {
                  id: `e-${Math.random().toString(36).slice(2, 7)}`,
                  from: selectedNode.id,
                  to: toId,
                  trigger: asChoice
                    ? {
                        type: "choice",
                        label: tr("Новый выбор", "New choice"),
                      }
                    : { type: "next" },
                  actions: [],
                  priority: 0,
                };
                setStoryEdges((eds) => [...eds, newE]);
              }}
              onUpdateEdge={(updated) => {
                pushHistoryBeforeMutation();
                setStoryEdges((eds) =>
                  eds.map((e) => (e.id === updated.id ? updated : e)),
                );
              }}
              onDeleteEdge={(edgeId) => {
                pushHistoryBeforeMutation();
                setStoryEdges((eds) => eds.filter((e) => e.id !== edgeId));
              }}
              onDeleteNode={() => deleteSceneNodes([selectedNode.id])}
              onCloseMobile={() => setMobilePane("workspace")}
            />
          ) : selectedEdge ? (
            <div className="p-4 space-y-3 text-xs">
              <div className="font-semibold text-xs text-[var(--koma-text)]">
                {tr("Настройка перехода", "Transition settings")}
              </div>
              <EdgeEditorCard
                edge={selectedEdge}
                otherNodes={nodes.map((n) => n.data.sceneNode)}
                variables={variables}
                onChange={(updated) => {
                  pushHistoryBeforeMutation();
                  setStoryEdges((eds) =>
                    eds.map((e) => (e.id === updated.id ? updated : e)),
                  );
                }}
                onDelete={() => {
                  pushHistoryBeforeMutation();
                  setStoryEdges((eds) =>
                    eds.filter((e) => e.id !== selectedEdge.id),
                  );
                  setSelectedEdgeId(null);
                }}
              />
            </div>
          ) : (
            <div className="p-6 text-center text-xs text-[var(--koma-text-muted)]">
              {tr(
                "Выберите кадр, страницу или сцену, чтобы открыть настройки.",
                "Select a page, panel, or scene to inspect its settings.",
              )}
            </div>
          )}
        </aside>
      </div>

      {/* ======================================================================
          DEDICATED MOBILE STUDIO BOTTOM NAVIGATION (`< lg`)
          ====================================================================== */}
      <nav className="z-30 grid h-13 shrink-0 grid-cols-3 border-t border-[var(--koma-border)] bg-[var(--koma-surface)] text-[11px] font-semibold lg:hidden">
        <button
          type="button"
          onClick={() => setMobilePane("workspace")}
          className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            mobilePane === "workspace"
              ? "text-[var(--koma-accent)] bg-[var(--koma-bg)]/60"
              : "text-[var(--koma-text-muted)]"
          }`}
        >
          <LayoutGrid className="h-4 w-4" />
          <span>
            {isManga
              ? `${tr("Страницы", "Pages")} (${orderedLinearNodes.length})`
              : isComic
                ? `${tr("Кадры", "Panels")} (${orderedLinearNodes.length})`
                : isManhwa
                  ? `${tr("Лента", "Strips")} (${orderedLinearNodes.length})`
                  : isLightNovel
                    ? `${tr("Текст", "Prose")} (${nodes.length})`
                    : `${tr("Сцены", "Scenes")} (${nodes.length})`}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setMobilePane("inspector")}
          className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            mobilePane === "inspector"
              ? "text-[var(--koma-accent)] bg-[var(--koma-bg)]/60"
              : "text-[var(--koma-text-muted)]"
          }`}
        >
          <Sliders className="h-4 w-4" />
          <span>{tr("Редактор кадра", "Inspector")}</span>
        </button>

        <button
          type="button"
          onClick={() => setMobilePane("chapter")}
          className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
            mobilePane === "chapter"
              ? "text-[var(--koma-accent)] bg-[var(--koma-bg)]/60"
              : "text-[var(--koma-text-muted)]"
          }`}
        >
          <BookOpen className="h-4 w-4" />
          <span>{tr("Глава и формат", "Chapter & Mode")}</span>
        </button>
      </nav>

      <StudioPlaytestModal
        open={playtestOpen}
        onOpenChange={setPlaytestOpen}
        graph={currentGraph}
        startNodeId={playtestStartNode}
      />

      <DialogueStyleStudioModal
        open={styleModalOpen}
        onOpenChange={setStyleModalOpen}
        dialogueTheme={dialogueTheme}
        bubblePresets={bubblePresets}
        onChangeTheme={(nextTheme) => {
          pushHistoryBeforeMutation();
          setDialogueTheme(nextTheme);
        }}
        onChangePresets={(nextPresets) => {
          pushHistoryBeforeMutation();
          setBubblePresets(nextPresets);
        }}
        onUploadFramePng={(f) =>
          handleUploadSpriteOrFramePng(
            f,
            tr("PNG-рамка окна реплик загружена.", "PNG frame uploaded."),
          )
        }
        onUploadCustomFont={handleUploadCustomFont}
      />

      <BatchDialogueImportModal
        open={batchScriptOpen}
        onOpenChange={setBatchScriptOpen}
        defaultStyle={
          renderMode === "visualNovel" ? "novelBox" : "speechBubble"
        }
        characters={characters}
        previewNode={selectedNode}
        dialogueTheme={dialogueTheme}
        onImportLayers={(newLayers, replaceExisting) => {
          if (!selectedNodeId) return;
          updateSceneNode(selectedNodeId, (sn) => ({
            ...sn,
            layers: replaceExisting
              ? [
                  ...sn.layers.filter((l) => l.content.type !== "dialogue"),
                  ...newLayers,
                ]
              : [...sn.layers, ...newLayers],
          }));
          showMessage(
            "ok",
            tr(
              `Добавлено реплик в сцену: ${newLayers.length}`,
              `Imported lines: ${newLayers.length}`,
            ),
          );
        }}
      />

      {detail && chapter && (
        <ShareToFeedModal
          open={shareFeedOpen}
          onOpenChange={setShareFeedOpen}
          projectSlug={detail.project.slug}
          projectTitle={detail.project.title}
          isPublished={detail.project.isPublished}
          primaryFormat={renderMode}
          ageRating={detail.project.ageRating}
          chapterSlug={chapter.slug}
          chapterTitle={chapter.title}
          nodeId={selectedNode?.id ?? nodes[0]?.id ?? ""}
          defaultExcerpt={shareFeedSeed.excerpt}
          defaultImageUrl={shareFeedSeed.imageUrl}
          onPublished={() =>
            showMessage(
              "ok",
              tr("Отрывок опубликован в ленте!", "Excerpt shared to the Feed!"),
            )
          }
        />
      )}

      {detail && chapter && isLightNovel ? (
        <RanobeToolsModal
          open={prodModalOpen}
          onOpenChange={setProdModalOpen}
          initialTab={ranobeToolsTab}
          projectId={detail.project.id}
          projectSlug={detail.project.slug}
          projectTitle={detail.project.title}
          chapterSlug={chapter.slug}
          chapterTitle={chapter.title}
          chaptersList={detail.chapters}
          graph={currentGraph}
          glossary={glossary}
          onChangeGlossary={(next) => {
            pushHistoryBeforeMutation();
            setGlossary(next);
          }}
          onApplyGraph={(nextGraph, notice) => {
            pushHistoryBeforeMutation();
            applyAtomicGraph(nextGraph);
            void flushDraftAutosave(nextGraph);
            showMessage("ok", notice);
          }}
          onChaptersCreated={async (firstCreatedSlug) => {
            const refreshed = await fetchProject(detail.project.slug);
            setDetail(refreshed);
            if (firstCreatedSlug) {
              setSearchParams({ chapter: firstCreatedSlug });
            }
          }}
        />
      ) : detail && chapter ? (
        <VNProductionModal
          open={prodModalOpen}
          onOpenChange={setProdModalOpen}
          projectSlug={detail.project.slug}
          projectTitle={detail.project.title}
          chapterSlug={chapter.slug}
          chapterTitle={chapter.title}
          chaptersList={detail.chapters}
          coverUrl={detail.project.coverUrl}
          graph={currentGraph}
          snapshots={localSnapshots}
          onApplyGraph={(nextGraph, notice) => {
            createLocalSnapshot(
              tr("Автоточка перед массовым изменением", "Auto-checkpoint before batch edit"),
            );
            pushHistoryBeforeMutation();
            applyAtomicGraph(nextGraph);
            void flushDraftAutosave(nextGraph);
            showMessage("ok", notice);
          }}
          onCreateSnapshot={(label) => {
            createLocalSnapshot(label);
            showMessage(
              "ok",
              tr("Контрольная точка сохранена!", "Checkpoint saved!"),
            );
          }}
          onRestoreSnapshot={(snap) => {
            pushHistoryBeforeMutation();
            applyAtomicGraph(snap.graph);
            void flushDraftAutosave(snap.graph);
            setProdModalOpen(false);
            showMessage(
              "ok",
              tr(`Откат к точке «${snap.label}» выполнен.`, `Restored '${snap.label}'.`),
            );
          }}
        />
      ) : null}

      {detail && (
        <>
          <BulkUploadModal
            open={bulkOpen}
            onOpenChange={setBulkOpen}
            projectId={detail.project.id}
            renderMode={renderMode}
            maxTileHeight={renderMode === "manhwaScroll" ? 1152 : 1600}
            onCompletedChain={handleBulkChain}
          />

          <MediaLibraryModal
            open={mediaLibOpen}
            onOpenChange={setMediaLibOpen}
            projectSlug={detail.project.slug}
            projectId={detail.project.id}
            allowAudio={allowAudio}
            onSelectImage={(manifest) => {
              if (selectedNodeId) {
                attachManifestToScene(selectedNodeId, manifest);
                showMessage(
                  "ok",
                  tr(
                    "Иллюстрация из медиатеки добавлена.",
                    "Artwork attached from library.",
                  ),
                );
              }
            }}
            onSelectAudio={(audioUrl) => {
              if (selectedNodeId && allowAudio) {
                updateSceneNode(selectedNodeId, (sn) => ({
                  ...sn,
                  layers: [
                    ...sn.layers.filter(
                      (l) =>
                        l.content.type !== "audio" ||
                        l.content.channel !== "bgm",
                    ),
                    {
                      id: `aud-bgm-${Math.random().toString(36).slice(2, 6)}`,
                      zIndex: 1,
                      content: {
                        type: "audio",
                        url: audioUrl,
                        channel: "bgm",
                        volume: 0.65,
                        crossfadeMs: 800,
                        loopTrack: true,
                        action: "play",
                        startSec: 0,
                      },
                    },
                  ],
                }));
                showMessage(
                  "ok",
                  tr(
                    "Музыка из медиатеки прикреплена.",
                    "Music attached from library.",
                  ),
                );
              }
            }}
          />
        </>
      )}

      {/* MANDATORY FORMAT SWITCH WARNING MODAL */}
      {pendingFormatSwitch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-amber-500/50 bg-[var(--koma-surface)] p-5 shadow-2xl space-y-3.5 text-xs">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                {tr(
                  "Сменить режим конструктора главы?",
                  "Change chapter builder mode?",
                )}
              </span>
            </div>

            <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 text-[11px] font-semibold">
              <span className="text-[var(--koma-text-muted)]">
                {renderModeLabelLocalized(renderMode, locale)}
              </span>{" "}
              →{" "}
              <span className="text-[var(--koma-accent)]">
                {renderModeLabelLocalized(pendingFormatSwitch, locale)}
              </span>
            </div>

            <p className="leading-relaxed text-[var(--koma-text-muted)]">
              {pendingFormatSwitch === "mangaPagedRtl" ||
              pendingFormatSwitch === "comicPagedLtr" ||
              pendingFormatSwitch === "manhwaScroll"
                ? tr(
                    "Внимание: при переходе в линейный формат (манга / комикс / манхва) фоновые страницы выстроятся в прямую цепочку, а спрайты на сценах, диалоговые реплики новеллы, музыка и развилки будут отключены. Картотека персонажей сохранится, а случайное переключение всегда можно мгновенно отменить клавишами Ctrl+Z.",
                    "Warning: switching to a linear comic mode arranges background pages into a straight sequence and removes scene sprites, VN dialogue boxes, audio tracks, and branches. Character sheets remain saved, and you can undo anytime with Ctrl+Z.",
                  )
                : tr(
                    "Глава переключится в интерактивный сценарный режим с графом сцен, холстом 16:9, спрайтами персонажей и звуком. Действие в любой момент можно отменить через Ctrl+Z.",
                    "The chapter will switch to the interactive node graph & 16:9 stage mode with sprites, dialogue, and audio. You can undo anytime via Ctrl+Z.",
                  )}
            </p>

            <div className="flex justify-end gap-2 pt-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setPendingFormatSwitch(null)}
              >
                {tr("Отмена", "Cancel")}
              </Button>
              <Button
                size="sm"
                variant="plate"
                onClick={() => {
                  const target = pendingFormatSwitch;
                  setPendingFormatSwitch(null);
                  applyConfirmedFormatSwitch(target);
                }}
              >
                {tr("Подтвердить смену формата", "Confirm format switch")}
              </Button>
            </div>
          </div>
        </div>
      )}

      <AuthModal />
    </div>
  );
}

export default function StudioPage() {
  return (
    <ReactFlowProvider>
      <StudioWorkspace />
    </ReactFlowProvider>
  );
}
