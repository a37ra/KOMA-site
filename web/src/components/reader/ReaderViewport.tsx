import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  GitBranch,
  HelpCircle,
  Maximize2,
  Minimize2,
  MousePointerClick,
  Play,
  Puzzle,
  RotateCcw,
  Search,
  Smartphone,
} from "lucide-react";
import { TiledArtwork, pickBestUrl } from "@/components/TiledArtwork";
import { VirtualizedTileStrip } from "@/components/reader/VirtualizedTileStrip";
import { WeatherAtmosphereCanvas } from "@/components/vn/WeatherAtmosphereCanvas";
import { Button } from "@/components/ui/Button";
import { useLocaleStore } from "@/lib/i18n";
import { readerAudio } from "@/lib/readerAudio";
import {
  DEFAULT_CAMERA_POSE,
  findCharacterDef,
  getBaseSpritePose,
  getMaxTimelineDuration,
  getSpriteMotionPresetProps,
  interpolateKeyframes,
  resolveSpriteVisualUrl,
  StyledNovelDialogueBox,
  StyledSpeechBubbleContent,
} from "@/lib/stageRenderer";
import { preloadUpcomingStoryAssets } from "@/lib/vnGraphPreloader";
import { parseInlineMarkdownRuns } from "@/lib/ranobeBookTools";
import {
  useReaderSettingsStore,
  type DirectionOverride,
} from "@/store/readerSettingsStore";
import type {
  CharacterDef,
  GuidedFrameRect,
  Layer,
  RenderMode,
  RuntimeSnapshot,
  SceneEffect,
  SceneNode,
  ScenePuzzle,
  SceneSprite,
  StoryGraph,
} from "@/types/koma";

gsap.registerPlugin(ScrollTrigger);

interface ReaderViewportProps {
  snapshot: RuntimeSnapshot;
  chapterGraph?: StoryGraph;
  chapterTitle?: string;
  authorName?: string;
  authorUsername?: string;
  studioUrl?: string;
  totalEndingsCount?: number;
  discoveredEndingsCount?: number;
  nextChapterTitle?: string;
  onGoNextChapter?: () => void;
  onPageProgress?: (current: number, total: number) => void;
  onAdvanceNext: () => void;
  onChoose: (edgeId: string) => void;
  onResolvePuzzle?: (passed: boolean) => void;
  onStepBack: () => void;
  onFireTrigger: (triggerId: string) => void;
  onJumpToNode?: (nodeId: string) => void;
  onRestart?: () => void;
  onToggleHud?: () => void;
  onScrollProgress?: (pct: number) => void;
  embedded?: boolean;
  allowAudio?: boolean;
}

type GpuTransformMap = Record<
  string,
  { translateY: number; scale: number; opacity: number }
>;

function getSceneMotionProps(effect: SceneEffect | undefined, reduced: boolean) {
  if (reduced) {
    return {
      initial: { opacity: 1 },
      animate: { opacity: 1 },
      exit: { opacity: 1 },
      transition: { duration: 0 },
    };
  }
  switch (effect) {
    case "zoomIn":
      return {
        initial: { opacity: 0, scale: 1.07 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0.92 },
        transition: { duration: 0.52, ease: [0.22, 1, 0.36, 1] as const },
      };
    case "zoomOut":
      return {
        initial: { opacity: 0, scale: 0.93 },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0.92 },
        transition: { duration: 0.46, ease: [0.22, 1, 0.36, 1] as const },
      };
    case "screenShake":
      return {
        initial: { opacity: 1, x: 0 },
        animate: { opacity: 1, x: [0, -11, 11, -7, 7, -3, 3, 0] },
        exit: { opacity: 1 },
        transition: { duration: 0.44 },
      };
    case "slideLeft":
      return {
        initial: { opacity: 0, x: 40 },
        animate: { opacity: 1, x: 0 },
        exit: { opacity: 0, x: -30 },
        transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] as const },
      };
    case "fadeBlack":
      return {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0 },
        transition: { duration: 0.38 },
      };
    case "crossfade":
      return {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0.92 },
        transition: { duration: 0.24 },
      };
    case "kenBurns":
    case "flashWhite":
    case "none":
    default:
      // Author-controlled default: instant seamless swap without dipping to black!
      return {
        initial: { opacity: 1 },
        animate: { opacity: 1 },
        exit: { opacity: 1 },
        transition: { duration: 0 },
      };
  }
}

/**
 * Collects contiguous unconditional linear pages starting from `startNodeId`.
 */
function collectLinearPageRun(
  graph: StoryGraph | undefined,
  startNodeId: string,
): SceneNode[] {
  if (!graph) return [];
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const result: SceneNode[] = [];
  const seen = new Set<string>();
  let currId: string | undefined = startNodeId;

  while (currId && !seen.has(currId) && result.length < 80) {
    seen.add(currId);
    const node = byId.get(currId);
    if (!node) break;
    result.push(node);

    const outEdges = graph.edges.filter((e) => e.from === currId);
    const hasChoices = outEdges.some((e) => e.trigger.type === "choice");
    if (hasChoices || outEdges.length !== 1) break;

    const single = outEdges[0];
    if (single.trigger.type !== "next" || single.condition) break;
    currId = single.to;
  }
  return result;
}

/**
 * Computes pure GPU CSS transform centering on a normalized Guided View panel `[x, y, w, h]`.
 */
function computeGuidedCameraTransform(gf: GuidedFrameRect | undefined): string {
  if (!gf) return "translate3d(0%, 0%, 0) scale(1)";
  const scale = Math.min(2.35, Math.max(1.25, 0.92 / Math.max(gf.w, gf.h, 0.25)));
  const cx = gf.x + gf.w / 2;
  const cy = gf.y + gf.h / 2;
  const maxShift = ((scale - 1) / (2 * scale)) * 100;
  const tx = Math.max(-maxShift, Math.min(maxShift, (0.5 - cx) * 100));
  const ty = Math.max(-maxShift, Math.min(maxShift, (0.5 - cy) * 100));
  return `scale(${scale.toFixed(3)}) translate3d(${tx.toFixed(2)}%, ${ty.toFixed(2)}%, 0)`;
}

export function ReaderViewport({
  snapshot,
  chapterGraph,
  chapterTitle,
  authorName,
  authorUsername,
  studioUrl,
  totalEndingsCount = 1,
  discoveredEndingsCount = 0,
  nextChapterTitle,
  onGoNextChapter,
  onPageProgress,
  onAdvanceNext,
  onChoose,
  onResolvePuzzle,
  onStepBack,
  onFireTrigger,
  onJumpToNode,
  onRestart,
  onToggleHud,
  onScrollProgress,
  embedded = false,
  allowAudio,
}: ReaderViewportProps) {
  const settings = useReaderSettingsStore();
  const isEn = useLocaleStore((s) => s.locale) === "en";
  const audioEnabled = allowAudio ?? !embedded;
  const isArtworkProtected = Boolean(
    snapshot.protectArtwork ?? chapterGraph?.protectArtwork,
  );
  const afterwordTitle = snapshot.afterwordTitle ?? chapterGraph?.afterwordTitle;
  const afterwordText = snapshot.afterwordText ?? chapterGraph?.afterwordText;
  const afterwordImageUrl =
    snapshot.afterwordImageUrl ?? chapterGraph?.afterwordImageUrl;
  const hasAfterword = Boolean(
    afterwordTitle?.trim() || afterwordText?.trim() || afterwordImageUrl?.trim(),
  );

  // ALL HOOKS STRICTLY ABOVE ANY CONDITIONAL EARLY RETURN
  const effectiveMode: RenderMode = useMemo(() => {
    if (embedded) return snapshot.effectiveRenderMode;
    if (snapshot.effectiveRenderMode === "visualNovel") return "visualNovel";
    if (snapshot.effectiveRenderMode === "lightNovel") return "lightNovel";
    if (settings.directionOverride === "scroll") return "manhwaScroll";
    return snapshot.effectiveRenderMode;
  }, [embedded, settings.directionOverride, snapshot.effectiveRenderMode]);

  // Manga (`mangaPagedRtl`) defaults to RTL (right-to-left) when directionOverride === "auto";
  // Western/CIS Comics & Strips (`comicPagedLtr`) default to LTR (left-to-right)!
  const isPagedReversed = useMemo(() => {
    if (effectiveMode === "mangaPagedRtl") {
      return (
        settings.directionOverride === "auto" ||
        settings.directionOverride === "rtl"
      );
    }
    if (effectiveMode === "comicPagedLtr") {
      return settings.directionOverride === "rtl";
    }
    return false;
  }, [effectiveMode, settings.directionOverride]);

  const isPagedSource =
    snapshot.effectiveRenderMode === "mangaPagedRtl" ||
    snapshot.effectiveRenderMode === "comicPagedLtr";

  const manhwaRef = useRef<HTMLDivElement | null>(null);
  const embeddedScrollRef = useRef<HTMLDivElement | null>(null);
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const firedLocalRef = useRef<Set<string>>(new Set());
  const firedStripAudioRef = useRef<Set<string>>(new Set());
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const [gpuTransforms, setGpuTransforms] = useState<GpuTransformMap>({});
  const [guidedEnabled, setGuidedEnabled] = useState(false);
  const [guidedFrameIdx, setGuidedFrameIdx] = useState(0);
  const [twoPageSpread, setTwoPageSpread] = useState(false);
  const [activeScrollBg, setActiveScrollBg] = useState<string | undefined>(
    snapshot.stripBgColor,
  );
  const [shakenStripId, setShakenStripId] = useState<string | null>(null);
  const [revealedPanelsCount, setRevealedPanelsCount] = useState(1);
  const [foundClueIds, setFoundClueIds] = useState<string[]>([]);
  const [novelLineIdx, setNovelLineIdx] = useState(0);
  const [vnBoxHidden, setVnBoxHidden] = useState(false);
  const [animTime, setAnimTime] = useState(0);
  const [landscapeFullscreen, setLandscapeFullscreen] = useState(false);
  const [isPortraitWindow, setIsPortraitWindow] = useState(() =>
    typeof window !== "undefined"
      ? window.innerHeight > window.innerWidth
      : false,
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncViewportRatio = () => {
      setIsPortraitWindow(window.innerHeight > window.innerWidth);
    };
    const syncNativeFullscreen = () => {
      if (embedded) return;
      if (document.fullscreenElement) {
        if (
          effectiveMode === "visualNovel" ||
          effectiveMode === "hybridComic" ||
          effectiveMode === "comicPagedLtr"
        ) {
          setLandscapeFullscreen(true);
        }
      } else {
        setLandscapeFullscreen(false);
      }
    };
    window.addEventListener("resize", syncViewportRatio);
    window.addEventListener("orientationchange", syncViewportRatio);
    document.addEventListener("fullscreenchange", syncNativeFullscreen);
    return () => {
      window.removeEventListener("resize", syncViewportRatio);
      window.removeEventListener("orientationchange", syncViewportRatio);
      document.removeEventListener("fullscreenchange", syncNativeFullscreen);
    };
  }, [embedded, effectiveMode]);

  const enterLandscapeFullscreen = useCallback(() => {
    setLandscapeFullscreen(true);
    if (typeof document !== "undefined" && !document.fullscreenElement) {
      document.documentElement
        .requestFullscreen?.()
        .then(() => {
          (
            screen.orientation as unknown as {
              lock?: (mode: string) => Promise<void>;
            }
          )
            ?.lock?.("landscape")
            ?.catch(() => {});
        })
        .catch(() => {});
    } else {
      (
        screen.orientation as unknown as {
          lock?: (mode: string) => Promise<void>;
        }
      )
        ?.lock?.("landscape")
        ?.catch(() => {});
    }
  }, []);

  const exitLandscapeFullscreen = useCallback(() => {
    setLandscapeFullscreen(false);
    (
      screen.orientation as unknown as { unlock?: () => void }
    )?.unlock?.();
    if (typeof document !== "undefined" && document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!landscapeFullscreen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLandscapeFullscreen(false);
      }
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [landscapeFullscreen]);

  const fullLinearOrder = useMemo(() => {
    if (!chapterGraph) return [];
    return collectLinearPageRun(chapterGraph, chapterGraph.entryNodeId);
  }, [chapterGraph]);

  const currentLinearIdx = useMemo(
    () => fullLinearOrder.findIndex((n) => n.id === snapshot.currentNodeId),
    [fullLinearOrder, snapshot.currentNodeId],
  );

  useEffect(() => {
    if (!onPageProgress) return;
    const total = Math.max(1, fullLinearOrder.length || chapterGraph?.nodes.length || 1);
    const cur =
      currentLinearIdx >= 0
        ? currentLinearIdx + 1
        : snapshot.isEnding
          ? total
          : Math.min(total, Math.max(1, snapshot.visitedNodes.length));
    onPageProgress(cur, total);
  }, [
    onPageProgress,
    currentLinearIdx,
    fullLinearOrder.length,
    chapterGraph?.nodes.length,
    snapshot.isEnding,
    snapshot.visitedNodes.length,
  ]);

  const guidedFrames = snapshot.guidedFrames ?? [];
  const hasGuidedFrames = guidedFrames.length > 0;

  useEffect(() => {
    firedLocalRef.current.clear();
    setGpuTransforms({});
    setGuidedFrameIdx(0);
    setRevealedPanelsCount(1);
    setFoundClueIds([]);
    setNovelLineIdx(0);
    setVnBoxHidden(false);
    setAnimTime(0);
    if (snapshot.stripBgColor) {
      setActiveScrollBg(snapshot.stripBgColor);
    }
  }, [snapshot.currentNodeId, snapshot.stripBgColor]);

  // 60fps Keyframe Animation Loop for Sprites & Camera
  const maxTimelineSec = useMemo(
    () => getMaxTimelineDuration(snapshot.sprites, snapshot.cameraKeyframes),
    [snapshot.sprites, snapshot.cameraKeyframes],
  );

  useEffect(() => {
    if (
      settings.reducedMotion ||
      maxTimelineSec <= 0 ||
      (effectiveMode !== "visualNovel" && effectiveMode !== "hybridComic")
    ) {
      setAnimTime(0);
      return;
    }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const elapsed = (now - t0) / 1000;
      if (elapsed >= maxTimelineSec) {
        setAnimTime(maxTimelineSec);
        return;
      }
      setAnimTime(elapsed);
      raf = requestAnimationFrame(tick);
    };
    setAnimTime(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [
    snapshot.currentNodeId,
    maxTimelineSec,
    effectiveMode,
    settings.reducedMotion,
  ]);

  // Step helper that respects Guided View panel zoom (`0..N-1`) before advancing page
  const handleGuidedOrNext = useCallback(() => {
    if (guidedEnabled && hasGuidedFrames && guidedFrameIdx < guidedFrames.length - 1) {
      setGuidedFrameIdx((prev) => prev + 1);
      return;
    }
    if (
      twoPageSpread &&
      effectiveMode === "mangaPagedRtl" &&
      currentLinearIdx >= 0 &&
      onJumpToNode
    ) {
      const coverOffset = Boolean(snapshot.coverSpreadOffset);
      const isPairedCurrent = coverOffset
        ? currentLinearIdx > 0 && currentLinearIdx % 2 === 1
        : currentLinearIdx % 2 === 0;
      const jumpIdx = isPairedCurrent ? currentLinearIdx + 2 : currentLinearIdx + 1;
      if (jumpIdx < fullLinearOrder.length) {
        onJumpToNode(fullLinearOrder[jumpIdx].id);
        return;
      }
    }
    if (snapshot.canAdvanceNext) {
      onAdvanceNext();
      return;
    }
    if (snapshot.availableChoices.length === 0 && onGoNextChapter) {
      onGoNextChapter();
    }
  }, [
    guidedEnabled,
    hasGuidedFrames,
    guidedFrameIdx,
    guidedFrames.length,
    twoPageSpread,
    effectiveMode,
    currentLinearIdx,
    onJumpToNode,
    snapshot.coverSpreadOffset,
    snapshot.canAdvanceNext,
    snapshot.availableChoices.length,
    fullLinearOrder,
    onAdvanceNext,
    onGoNextChapter,
  ]);

  const handleGuidedOrBack = useCallback(() => {
    if (guidedEnabled && hasGuidedFrames && guidedFrameIdx > 0) {
      setGuidedFrameIdx((prev) => prev - 1);
      return;
    }
    if (snapshot.canStepBack) {
      onStepBack();
    }
  }, [
    guidedEnabled,
    hasGuidedFrames,
    guidedFrameIdx,
    snapshot.canStepBack,
    onStepBack,
  ]);

  // State-aware Depth-3 BFS Preloader (WebP backgrounds, PNG character sprites, and upcoming BGM/Ambient/SFX)
  useEffect(() => {
    if (embedded || !chapterGraph) return;
    preloadUpcomingStoryAssets(
      chapterGraph,
      snapshot.currentNodeId,
      snapshot.state,
    );
  }, [embedded, chapterGraph, snapshot.currentNodeId, snapshot.state]);

  useEffect(() => {
    readerAudio.configure(
      settings.isMuted,
      settings.ambientVolume,
      settings.sfxVolume,
    );
  }, [settings.isMuted, settings.ambientVolume, settings.sfxVolume]);

  useEffect(() => {
    if (
      !audioEnabled ||
      effectiveMode === "mangaPagedRtl" ||
      effectiveMode === "comicPagedLtr"
    ) {
      readerAudio.stopAmbient();
      return;
    }
    readerAudio.clearSceneScheduleTimers();
    const audioLayers = snapshot.visibleLayers.filter(
      (
        l,
      ): l is Layer & {
        content: Extract<Layer["content"], { type: "audio" }>;
      } => l.content.type === "audio",
    );
    for (const al of audioLayers) {
      readerAudio.playTrack(
        al.content.url,
        al.content.channel,
        al.content.volume,
        al.content.loopTrack,
        al.content.crossfadeMs,
        al.content.action,
        al.content.startSec,
        al.content.endSec,
      );
    }
  }, [audioEnabled, effectiveMode, snapshot.currentNodeId, snapshot.visibleLayers]);

  useEffect(() => {
    return () => {
      readerAudio.stopAmbient();
    };
  }, []);

  // IntersectionObserver for smooth Webtoon strip background crossfade + per-strip audio & micro-shake
  useEffect(() => {
    if (effectiveMode !== "manhwaScroll" || !manhwaRef.current) return;
    const targets = manhwaRef.current.querySelectorAll<HTMLElement>(
      "[data-strip-node-id]",
    );
    if (targets.length === 0) return;

    const nodeById = new Map((chapterGraph?.nodes ?? []).map((n) => [n.id, n]));

    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const el = entry.target as HTMLElement;
            const bg = el.dataset.stripBg;
            setActiveScrollBg(bg || undefined);

            const nid = el.dataset.stripNodeId;
            if (nid) {
              const pNode = nodeById.get(nid);
              if (pNode && !firedStripAudioRef.current.has(nid)) {
                firedStripAudioRef.current.add(nid);
                if (audioEnabled) {
                  for (const ly of pNode.layers) {
                    if (ly.content.type === "audio") {
                      readerAudio.playTrack(
                        ly.content.url,
                        ly.content.channel,
                        ly.content.volume,
                        ly.content.loopTrack,
                        ly.content.crossfadeMs,
                        ly.content.action,
                        ly.content.startSec,
                        ly.content.endSec,
                      );
                    }
                  }
                }
                if (
                  pNode.sceneEffect === "screenShake" &&
                  !settings.reducedMotion
                ) {
                  setShakenStripId(nid);
                  window.setTimeout(() => {
                    setShakenStripId((curr) => (curr === nid ? null : curr));
                  }, 520);
                }
              }
            }
          }
        }
      },
      { threshold: 0.35 },
    );
    targets.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [
    effectiveMode,
    snapshot.currentNodeId,
    chapterGraph,
    audioEnabled,
    settings.reducedMotion,
  ]);

  const tiledLayers = useMemo(
    () =>
      snapshot.visibleLayers.filter(
        (
          l,
        ): l is Layer & {
          content: Extract<Layer["content"], { type: "tiledImage" }>;
        } => l.content.type === "tiledImage",
      ),
    [snapshot.visibleLayers],
  );

  const dialogueLayers = useMemo(
    () =>
      snapshot.visibleLayers.filter(
        (
          l,
        ): l is Layer & {
          content: Extract<Layer["content"], { type: "dialogue" }>;
        } => l.content.type === "dialogue",
      ),
    [snapshot.visibleLayers],
  );

  const novelDialogues = dialogueLayers.filter(
    (d) => d.content.style === "novelBox",
  );
  const overlayDialogues = dialogueLayers.filter(
    (d) => d.content.style !== "novelBox",
  );

  const safeNovelIdx =
    novelDialogues.length === 0
      ? 0
      : Math.min(novelLineIdx, novelDialogues.length - 1);
  const hasMoreNovelLines = safeNovelIdx < novelDialogues.length - 1;
  const hasPrevNovelLines = safeNovelIdx > 0;

  const primaryNovel = novelDialogues[safeNovelIdx];
  const fullNovelText = primaryNovel?.content.text ?? "";
  const speakerDefForNovel = useMemo(
    () =>
      findCharacterDef(
        snapshot.characters,
        undefined,
        primaryNovel?.content.speaker,
      ),
    [snapshot.characters, primaryNovel?.content.speaker],
  );
  const rawTypingCps =
    primaryNovel?.content.typingSpeedCps ?? snapshot.typingSpeedCps ?? 52;
  const speedMultiplier =
    effectiveMode === "visualNovel"
      ? settings.vnTextSpeed === "instant"
        ? 0
        : settings.vnTextSpeed === "fast"
          ? 1.75
          : settings.vnTextSpeed === "slow"
            ? 0.55
            : 1
      : 1;
  const typingCps =
    rawTypingCps === 0 || speedMultiplier === 0
      ? 0
      : Math.max(8, Math.round(rawTypingCps * speedMultiplier));
  const voicePitch =
    primaryNovel?.content.voicePitch ?? speakerDefForNovel?.voicePitch;
  const voiceBlipUrl =
    speakerDefForNovel?.voiceBlipUrl || snapshot.voiceBlipUrl;
  const [typedChars, setTypedChars] = useState(fullNovelText.length);

  useEffect(() => {
    if (audioEnabled && voiceBlipUrl) {
      readerAudio.preloadCustomBlip(voiceBlipUrl);
    }
  }, [audioEnabled, voiceBlipUrl]);

  useEffect(() => {
    if (!fullNovelText) {
      setTypedChars(0);
      return;
    }
    if (
      typingCps === 0 ||
      settings.reducedMotion ||
      (effectiveMode !== "visualNovel" && effectiveMode !== "hybridComic")
    ) {
      setTypedChars(fullNovelText.length);
      return;
    }
    setTypedChars(0);
    const intervalMs = Math.max(10, Math.round(1000 / Math.max(8, typingCps)));
    const timer = window.setInterval(() => {
      setTypedChars((prev) => {
        if (prev >= fullNovelText.length) {
          window.clearInterval(timer);
          return prev;
        }
        const nextChar = fullNovelText[prev];
        if (
          audioEnabled &&
          (voicePitch || voiceBlipUrl) &&
          voicePitch !== "none" &&
          nextChar &&
          nextChar.trim().length > 0
        ) {
          readerAudio.playVoiceBlip(voicePitch, voiceBlipUrl);
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [
    audioEnabled,
    snapshot.currentNodeId,
    safeNovelIdx,
    fullNovelText,
    typingCps,
    voicePitch,
    voiceBlipUrl,
    effectiveMode,
    settings.reducedMotion,
  ]);

  const isTyping = typedChars < fullNovelText.length;

  const handleSceneAdvance = useCallback(() => {
    if (isTyping) {
      setTypedChars(fullNovelText.length);
      return;
    }
    if (hasMoreNovelLines) {
      setNovelLineIdx((i) => i + 1);
      return;
    }
    if (snapshot.canAdvanceNext) {
      onAdvanceNext();
      return;
    }
    if (snapshot.availableChoices.length === 0 && onGoNextChapter) {
      onGoNextChapter();
    }
  }, [
    isTyping,
    fullNovelText.length,
    hasMoreNovelLines,
    snapshot.canAdvanceNext,
    snapshot.availableChoices.length,
    onAdvanceNext,
    onGoNextChapter,
  ]);

  // Automatic Cutscene Timer (`autoAdvanceMs`) OR Player VN Auto-Play (`settings.vnAutoPlay`)
  const autoAdvanceMs =
    (snapshot.autoAdvanceMs ?? 0) > 0
      ? snapshot.autoAdvanceMs!
      : effectiveMode === "visualNovel" && settings.vnAutoPlay
        ? Math.round(settings.vnAutoDelaySec * 1000)
        : 0;
  const canAutoCutsceneAdvance =
    autoAdvanceMs > 0 &&
    !isTyping &&
    !vnBoxHidden &&
    (hasMoreNovelLines ||
      ((snapshot.canAdvanceNext || Boolean(onGoNextChapter)) &&
        snapshot.availableChoices.length === 0 &&
        snapshot.kind !== "puzzle"));

  useEffect(() => {
    if (!canAutoCutsceneAdvance) return;
    const delayMs = Math.max(250, autoAdvanceMs);
    const tid = window.setTimeout(() => {
      handleSceneAdvance();
    }, delayMs);
    return () => window.clearTimeout(tid);
  }, [
    canAutoCutsceneAdvance,
    autoAdvanceMs,
    snapshot.currentNodeId,
    safeNovelIdx,
    handleSceneAdvance,
  ]);

  const handleSceneStepBack = useCallback(() => {
    if (hasPrevNovelLines) {
      setNovelLineIdx((i) => Math.max(0, i - 1));
      return;
    }
    if (snapshot.canStepBack) {
      onStepBack();
    }
  }, [hasPrevNovelLines, snapshot.canStepBack, onStepBack]);

  useEffect(() => {
    if (embedded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      if (e.key.toLowerCase() === "f" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (document.fullscreenElement || landscapeFullscreen) {
          exitLandscapeFullscreen();
        } else {
          enterLandscapeFullscreen();
        }
        return;
      }

      if (
        e.key.toLowerCase() === "h" &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        effectiveMode === "visualNovel"
      ) {
        e.preventDefault();
        setVnBoxHidden((v) => !v);
        return;
      }

      if (["1", "2", "3", "4"].includes(e.key) && snapshot.availableChoices.length > 0) {
        const idx = Number(e.key) - 1;
        const targetChoice = snapshot.availableChoices[idx];
        if (targetChoice) {
          e.preventDefault();
          onChoose(targetChoice.edgeId);
        }
        return;
      }

      if (effectiveMode === "mangaPagedRtl" || effectiveMode === "comicPagedLtr") {
        if (e.key === "ArrowLeft") {
          if (isPagedReversed) handleGuidedOrNext();
          else handleGuidedOrBack();
        } else if (e.key === "ArrowRight") {
          if (isPagedReversed) handleGuidedOrBack();
          else handleGuidedOrNext();
        } else if (e.key === " ") {
          e.preventDefault();
          handleGuidedOrNext();
        }
      } else if (
        (e.key === " " || e.key === "Enter" || e.key === "ArrowRight") &&
        effectiveMode !== "manhwaScroll"
      ) {
        if (
          isTyping ||
          hasMoreNovelLines ||
          ((snapshot.canAdvanceNext || Boolean(onGoNextChapter)) &&
            snapshot.availableChoices.length === 0)
        ) {
          e.preventDefault();
          handleSceneAdvance();
        }
      } else if (
        e.key === "ArrowLeft" &&
        (hasPrevNovelLines || snapshot.canStepBack)
      ) {
        handleSceneStepBack();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    embedded,
    effectiveMode,
    isPagedReversed,
    isTyping,
    hasMoreNovelLines,
    hasPrevNovelLines,
    snapshot.canAdvanceNext,
    snapshot.canStepBack,
    snapshot.availableChoices,
    handleGuidedOrNext,
    handleGuidedOrBack,
    handleSceneAdvance,
    handleSceneStepBack,
    onChoose,
    onGoNextChapter,
    landscapeFullscreen,
    enterLandscapeFullscreen,
    exitLandscapeFullscreen,
  ]);

  useEffect(() => {
    if (effectiveMode !== "manhwaScroll" || !manhwaRef.current) return;
    const triggers = snapshot.viewportTriggers;

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: manhwaRef.current,
        scroller: embedded ? embeddedScrollRef.current ?? undefined : undefined,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => {
          const p = self.progress;
          onScrollProgress?.(p);
          for (const vt of triggers) {
            if (vt.alreadyFired || !vt.conditionMet) continue;
            if (vt.once && firedLocalRef.current.has(vt.id)) continue;
            if (p >= vt.scrollProgress) {
              firedLocalRef.current.add(vt.id);
              if (vt.effect.type === "gpuTransform") {
                const eff = vt.effect;
                setGpuTransforms((prev) => ({
                  ...prev,
                  [eff.layerId]: {
                    translateY: eff.translateY,
                    scale: eff.scale,
                    opacity: eff.opacity,
                  },
                }));
              }
              onFireTrigger(vt.id);
            }
          }
        },
      });
    }, manhwaRef);

    return () => ctx.revert();
  }, [
    effectiveMode,
    snapshot.currentNodeId,
    snapshot.viewportTriggers,
    embedded,
    onFireTrigger,
    onScrollProgress,
  ]);

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;

    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;

    if (
      Math.abs(dx) > 54 &&
      Math.abs(dx) > Math.abs(dy) * 1.4 &&
      effectiveMode !== "manhwaScroll"
    ) {
      if (isPagedReversed) {
        if (dx > 0) handleGuidedOrNext();
        else if (dx < 0) handleGuidedOrBack();
      } else {
        if (dx < 0 && snapshot.availableChoices.length === 0)
          handleGuidedOrNext();
        else if (dx > 0) handleGuidedOrBack();
      }
    }
  };

  const maxColStyle = embedded
    ? undefined
    : {
        maxWidth: `${settings.maxStripWidth}px`,
        filter:
          settings.brightness < 100
            ? `brightness(${settings.brightness}%)`
            : undefined,
      };

  const fitHeightClass =
    !embedded && settings.pageFit === "height"
      ? "max-h-[84dvh] w-auto mx-auto"
      : settings.upscaleImages
        ? "w-full"
        : "w-full";

  // ============================================================================
  // MODE 1: MANHWA / WEBTOON VERTICAL SCROLL (SMART SEAMS + SPACERS + SCROLL AUDIO)
  // ============================================================================
  if (effectiveMode === "manhwaScroll") {
    const rawRun = !embedded
      ? collectLinearPageRun(chapterGraph, snapshot.currentNodeId)
      : [];
    const linearRun = isPagedSource
      ? rawRun
      : rawRun.filter(
          (n) =>
            (n.layers.some((l) => l.content.type === "tiledImage") ||
              (n.spacerHeightPx ?? 0) > 0 ||
              Boolean(n.animatedLoopUrl)) &&
            n.viewportTriggers.length === 0,
        );
    const primaryStrip = tiledLayers[0];
    const lastRunNode = linearRun[linearRun.length - 1];
    const singleSpacerPx = snapshot.spacerHeightPx ?? 0;
    const singleAnimUrl = snapshot.animatedLoopUrl;

    return (
      <div
        ref={embedded ? embeddedScrollRef : undefined}
        onContextMenu={(e) => {
          if (isArtworkProtected) e.preventDefault();
        }}
        style={
          activeScrollBg ? { backgroundColor: activeScrollBg } : undefined
        }
        className={
          embedded
            ? "max-h-[480px] overflow-y-auto border border-[var(--koma-border)] transition-colors duration-700"
            : "space-y-3 rounded-xl py-2 transition-colors duration-700"
        }
      >
        {isPagedSource && !embedded && (
          <div
            style={maxColStyle}
            className="mx-auto flex w-full flex-wrap items-center justify-between gap-2 text-[11px]"
          >
            <ReadingStyleQuickBar
              active={settings.directionOverride}
              defaultMode={
                snapshot.effectiveRenderMode === "mangaPagedRtl" ? "rtl" : "ltr"
              }
              onSelect={settings.setDirectionOverride}
            />
            <span className="font-mono-tech uppercase tracking-wider text-[var(--koma-text-muted)]">
              {isEn
                ? `Page Strip (${Math.max(1, linearRun.length)})`
                : `Лента страниц (${Math.max(1, linearRun.length)})`}
            </span>
          </div>
        )}

        <div
          ref={manhwaRef}
          style={maxColStyle}
          onClick={(e) => {
            if (embedded || !onToggleHud) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
            if (relX > 0.3 && relX < 0.7) {
              onToggleHud();
            }
          }}
          className={`relative mx-auto w-full bg-[var(--koma-bg)] shadow-2xl ${
            isArtworkProtected ? "select-none" : ""
          }`}
        >
          {linearRun.length > 1 ? (
            <div className={isPagedSource ? "space-y-2" : "space-y-0 leading-none"}>
              {linearRun.map((pageNode, runIdx) => {
                const imgLayer = pageNode.layers.find(
                  (
                    l,
                  ): l is Layer & {
                    content: Extract<Layer["content"], { type: "tiledImage" }>;
                  } => l.content.type === "tiledImage",
                );
                const spacerH = pageNode.spacerHeightPx ?? 0;
                const animUrl = pageNode.animatedLoopUrl;
                const isShaking = shakenStripId === pageNode.id;
                const nextStripNode = linearRun[runIdx + 1];
                const nextBgColor =
                  pageNode.spacerBgEnd ||
                  (pageNode.stripBgGradientToNext
                    ? nextStripNode?.stripBgColor || "#0c0f15"
                    : undefined);

                if (!imgLayer && spacerH <= 0 && !animUrl) return null;

                return (
                  <motion.div
                    key={pageNode.id}
                    data-strip-node-id={pageNode.id}
                    data-strip-bg={pageNode.stripBgColor ?? ""}
                    animate={
                      isShaking
                        ? { x: [0, -10, 10, -7, 7, -3, 3, 0] }
                        : { x: 0 }
                    }
                    transition={{ duration: 0.44 }}
                    style={{
                      backgroundColor: pageNode.stripBgColor || undefined,
                      backgroundImage:
                        pageNode.stripBgGradientToNext &&
                        nextBgColor &&
                        spacerH === 0
                          ? `linear-gradient(180deg, ${pageNode.stripBgColor || "#0c0f15"} 0%, ${nextBgColor} 100%)`
                          : undefined,
                      marginBottom:
                        !isPagedSource && runIdx < linearRun.length - 1
                          ? "-0.5px"
                          : undefined,
                    }}
                    className="relative block"
                  >
                    {spacerH > 0 && !imgLayer && !animUrl ? (
                      <div
                        aria-hidden="true"
                        style={{
                          height: `${spacerH}px`,
                          background: nextBgColor
                            ? `linear-gradient(180deg, ${
                                pageNode.stripBgColor || "#0c0f15"
                              } 0%, ${nextBgColor} 100%)`
                            : pageNode.stripBgColor || "transparent",
                        }}
                        className="w-full block"
                      />
                    ) : null}

                    {animUrl && (
                      <AnimatedStripLoop url={animUrl} alt={pageNode.title} />
                    )}

                    {imgLayer && (
                      <VirtualizedTileStrip
                        tiles={imgLayer.content.tiles}
                        totalWidth={imgLayer.content.totalWidth}
                        totalHeight={imgLayer.content.totalHeight}
                      />
                    )}

                    {spacerH > 0 && (imgLayer || animUrl) ? (
                      <div
                        aria-hidden="true"
                        style={{
                          height: `${spacerH}px`,
                          background: nextBgColor
                            ? `linear-gradient(180deg, ${
                                pageNode.stripBgColor || "#0c0f15"
                              } 0%, ${nextBgColor} 100%)`
                            : pageNode.stripBgColor || "transparent",
                        }}
                        className="w-full block"
                      />
                    ) : pageNode.stripBgGradientToNext && nextBgColor ? (
                      <div
                        aria-hidden="true"
                        style={{
                          height: "96px",
                          background: `linear-gradient(180deg, ${
                            pageNode.stripBgColor || "#0c0f15"
                          } 0%, ${nextBgColor} 100%)`,
                        }}
                        className="w-full block"
                      />
                    ) : null}
                  </motion.div>
                );
              })}
            </div>
          ) : primaryStrip || singleSpacerPx > 0 || singleAnimUrl ? (
            <div
              data-strip-node-id={snapshot.currentNodeId}
              data-strip-bg={snapshot.stripBgColor ?? ""}
              style={{ backgroundColor: snapshot.stripBgColor || undefined }}
              className="relative"
            >
              {singleAnimUrl && (
                <AnimatedStripLoop url={singleAnimUrl} alt={snapshot.title} />
              )}

              {primaryStrip && (
                <VirtualizedTileStrip
                  tiles={primaryStrip.content.tiles}
                  totalWidth={primaryStrip.content.totalWidth}
                  totalHeight={primaryStrip.content.totalHeight}
                  scrollContainerRef={embedded ? embeddedScrollRef : undefined}
                />
              )}

              {singleSpacerPx > 0 && (
                <div
                  aria-hidden="true"
                  style={{
                    height: `${singleSpacerPx}px`,
                    background: snapshot.spacerBgEnd
                      ? `linear-gradient(180deg, ${
                          snapshot.stripBgColor || "#0c0f15"
                        } 0%, ${snapshot.spacerBgEnd} 100%)`
                      : snapshot.stripBgColor || "transparent",
                  }}
                  className="w-full block"
                />
              )}

              {dialogueLayers.map((layer) => {
                const tr = gpuTransforms[layer.id];
                return (
                  <motion.div
                    key={layer.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{
                      opacity: tr ? tr.opacity : 1,
                      y: tr ? tr.translateY : 0,
                      scale: tr ? tr.scale : 1,
                    }}
                    transition={{ duration: 0.3 }}
                    style={{
                      top: `${Math.round(layer.content.anchorY * 100)}%`,
                      left: `${Math.round(layer.content.anchorX * 100)}%`,
                      fontSize: `${settings.fontSize}px`,
                    }}
                    className="koma-gpu-layer pointer-events-none absolute z-10 w-[86%] max-w-md -translate-x-1/2 border border-[var(--koma-border-strong)] bg-[var(--koma-surface)]/95 px-5 py-3.5 shadow-2xl"
                  >
                    {layer.content.speaker && (
                      <div className="mb-1 font-graphic text-[10px] uppercase tracking-wider text-[var(--koma-accent)]">
                        {layer.content.speaker}
                      </div>
                    )}
                    <p className="leading-relaxed text-[var(--koma-text)]">
                      {layer.content.text}
                    </p>
                  </motion.div>
                );
              })}
            </div>
          ) : (
            <EmptyDraftPageCard studioUrl={studioUrl} title={snapshot.title} />
          )}

          {!embedded && hasAfterword && (
            <div className="border-t border-[var(--koma-border)] bg-[var(--koma-bg)] p-5 sm:p-6">
              <AuthorAfterwordCard
                title={afterwordTitle}
                text={afterwordText}
                imageUrl={afterwordImageUrl}
                authorName={authorName}
                authorUsername={authorUsername}
              />
            </div>
          )}

          <div className="border-t border-[var(--koma-border)] bg-[var(--koma-surface)] p-6 space-y-4">
            {novelDialogues.length > 0 && !primaryStrip && (
              <p className="text-center font-display text-2xl">{fullNovelText}</p>
            )}
            {linearRun.length > 1 &&
            lastRunNode &&
            lastRunNode.id !== snapshot.currentNodeId &&
            lastRunNode.kind !== "ending" &&
            onJumpToNode ? (
              <div className="flex justify-end">
                <Button
                  variant="plate"
                  size="sm"
                  onClick={() => onJumpToNode(lastRunNode.id)}
                >
                  {isEn ? "Continue / Branch" : "К развилке / продолжению"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <ChoiceAndNavBar
                snapshot={snapshot}
                totalEndingsCount={totalEndingsCount}
                discoveredEndingsCount={discoveredEndingsCount}
                nextChapterTitle={nextChapterTitle}
                onGoNextChapter={onGoNextChapter}
                onAdvanceNext={onAdvanceNext}
                onChoose={onChoose}
                onStepBack={onStepBack}
                onRestart={onRestart}
              />
            )}

            {/* Full-Width End-of-Strip Tap Zone -> Next Chapter (MangaLib-style) */}
            {!embedded && onGoNextChapter && snapshot.availableChoices.length === 0 && (
              <button
                type="button"
                onClick={onGoNextChapter}
                className="group flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--koma-accent)]/50 bg-[var(--koma-accent)]/12 px-5 py-4 text-left transition-all hover:bg-[var(--koma-accent)] hover:text-white cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="font-mono-tech text-[10px] font-bold uppercase tracking-widest text-[var(--koma-accent)] group-hover:text-white/85">
                    {isEn
                      ? "TAP ANYWHERE HERE TO CONTINUE"
                      : "НАЖМИТЕ ДЛЯ ПЕРЕХОДА К СЛЕДУЮЩЕЙ ГЛАВЕ"}
                  </div>
                  <div className="truncate font-display text-xl font-bold">
                    {nextChapterTitle ??
                      (isEn ? "Next Chapter" : "Следующая глава")}
                  </div>
                </div>
                <ArrowRight className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-1" />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODE 2A: COMIC STRIP SWIPE CAROUSEL (`comicPagedLtr` + `carousel` submode)
  // ============================================================================
  if (
    effectiveMode === "comicPagedLtr" &&
    snapshot.comicSubmode === "carousel" &&
    !guidedEnabled &&
    fullLinearOrder.length > 1
  ) {
    const activeIdx = Math.max(0, currentLinearIdx);
    const goToSlide = (targetIdx: number) => {
      const clamped = Math.max(
        0,
        Math.min(fullLinearOrder.length - 1, targetIdx),
      );
      const targetNode = fullLinearOrder[clamped];
      if (!targetNode) return;
      if (onJumpToNode) {
        onJumpToNode(targetNode.id);
      } else if (clamped > activeIdx && snapshot.canAdvanceNext) {
        onAdvanceNext();
      } else if (clamped < activeIdx && snapshot.canStepBack) {
        onStepBack();
      }
      const container = carouselRef.current;
      if (container) {
        const child = container.children[clamped] as HTMLElement | undefined;
        child?.scrollIntoView({
          behavior: "smooth",
          inline: "center",
          block: "nearest",
        });
      }
    };

    return (
      <div className="mx-auto flex w-full max-w-[660px] flex-col items-center gap-3.5">
        {!embedded && (
          <div className="flex w-full flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="inline-flex items-center gap-2">
              <span className="rounded-md border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 py-1 font-semibold">
                {isEn ? "Strip Carousel" : "Стрип-карусель"} · {activeIdx + 1} /{" "}
                {fullLinearOrder.length}
              </span>
              {hasGuidedFrames && (
                <button
                  type="button"
                  onClick={() => {
                    setGuidedEnabled(true);
                    setGuidedFrameIdx(0);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 font-semibold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>
                    {isEn ? "Guided View (by panel)" : "Guided View (по кадрам)"}
                  </span>
                </button>
              )}
            </div>

            <span className="font-mono-tech text-[var(--koma-text-muted)]">
              {snapshot.title}
            </span>
          </div>
        )}

        <div className="relative w-full">
          <div
            ref={carouselRef}
            className="flex w-full snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth rounded-xl pb-1"
          >
            {fullLinearOrder.map((cardNode, idx) => {
              const imgL = cardNode.layers.find(
                (
                  l,
                ): l is Layer & {
                  content: Extract<Layer["content"], { type: "tiledImage" }>;
                } => l.content.type === "tiledImage",
              );
              const tile = imgL?.content.tiles[0];
              return (
                <div
                  key={cardNode.id}
                  onClick={() => {
                    if (idx !== activeIdx) goToSlide(idx);
                    else if (!embedded) onToggleHud?.();
                  }}
                  className="relative w-full shrink-0 snap-center overflow-hidden rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] shadow-2xl"
                >
                  {tile ? (
                    <TiledArtwork
                      tile={tile}
                      priority={Math.abs(idx - activeIdx) <= 1}
                      sizes="(max-width: 768px) 96vw, 660px"
                      alt={cardNode.title}
                    />
                  ) : (
                    <EmptyDraftPageCard
                      studioUrl={studioUrl}
                      title={cardNode.title}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {activeIdx > 0 && (
            <button
              type="button"
              aria-label={isEn ? "Previous panel" : "Предыдущий кадр"}
              onClick={() => goToSlide(activeIdx - 1)}
              className="absolute left-2.5 top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white hover:bg-black cursor-pointer"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          {activeIdx < fullLinearOrder.length - 1 && (
            <button
              type="button"
              aria-label={isEn ? "Next panel" : "Следующий кадр"}
              onClick={() => goToSlide(activeIdx + 1)}
              className="absolute right-2.5 top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white hover:bg-black cursor-pointer"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Carousel Dots + Ending Banner */}
        <div className="flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] px-4 py-3">
          <div className="flex items-center gap-1.5">
            {fullLinearOrder.map((nd, idx) => (
              <button
                key={nd.id}
                type="button"
                aria-label={isEn ? `Panel ${idx + 1}` : `Кадр ${idx + 1}`}
                onClick={() => goToSlide(idx)}
                className={`h-2 rounded-full transition-all cursor-pointer ${
                  idx === activeIdx
                    ? "w-6 bg-[var(--koma-accent)]"
                    : "w-2 bg-[var(--koma-text-muted)]/40 hover:bg-[var(--koma-text-muted)]"
                }`}
              />
            ))}
          </div>

          {activeIdx < fullLinearOrder.length - 1 ? (
            <Button
              size="sm"
              variant="plate"
              onClick={() => goToSlide(activeIdx + 1)}
            >
              {isEn ? "Next" : "Дальше"}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          ) : onGoNextChapter ? (
            <Button size="sm" variant="plate" onClick={onGoNextChapter}>
              <span>
                {nextChapterTitle
                  ? isEn
                    ? `Next: ${nextChapterTitle}`
                    : `След. глава: ${nextChapterTitle}`
                  : isEn
                    ? "Next Chapter"
                    : "Следующая глава"}
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          ) : (
            <EndingBanner
              isEnding={snapshot.isEnding}
              totalEndingsCount={totalEndingsCount}
              discoveredEndingsCount={discoveredEndingsCount}
              onRestart={onRestart}
            />
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODE 2B: MANGA (DEFAULT RTL + PAIRED SPREADS) & COMIC PAGED (DEFAULT LTR + GUIDED VIEW)
  // ============================================================================
  if (effectiveMode === "mangaPagedRtl" || effectiveMode === "comicPagedLtr") {
    const pageArt = tiledLayers[0]?.content.tiles[0];
    const isSingleWideSpread = tiledLayers[0]?.content.objectFit === "spread";

    // Paired 2-page desktop spread calculation for Manga
    const coverOffset = Boolean(snapshot.coverSpreadOffset);
    const isCoverAlone = coverOffset && currentLinearIdx === 0;
    const partnerNode =
      twoPageSpread &&
      effectiveMode === "mangaPagedRtl" &&
      !isSingleWideSpread &&
      !isCoverAlone &&
      currentLinearIdx >= 0 &&
      currentLinearIdx + 1 < fullLinearOrder.length
        ? fullLinearOrder[currentLinearIdx + 1]
        : null;
    const partnerTile = partnerNode?.layers.find(
      (
        l,
      ): l is Layer & {
        content: Extract<Layer["content"], { type: "tiledImage" }>;
      } => l.content.type === "tiledImage",
    )?.content.tiles[0];

    const isWideStage = isSingleWideSpread || Boolean(partnerTile);
    const mangaColStyle = embedded
      ? undefined
      : {
          maxWidth: `${
            isWideStage
              ? Math.max(settings.maxStripWidth, 1260)
              : settings.maxStripWidth
          }px`,
          filter:
            settings.brightness < 100
              ? `brightness(${settings.brightness}%)`
              : undefined,
        };

    const canAdvancePage =
      (guidedEnabled && hasGuidedFrames && guidedFrameIdx < guidedFrames.length - 1) ||
      snapshot.canAdvanceNext;
    const isLastPageJumpToNextChapter =
      !canAdvancePage &&
      snapshot.availableChoices.length === 0 &&
      Boolean(onGoNextChapter);
    const canGoForward = canAdvancePage || isLastPageJumpToNextChapter;
    const canGoBackward =
      (guidedEnabled && hasGuidedFrames && guidedFrameIdx > 0) ||
      snapshot.canStepBack;

    const leftAction = isPagedReversed
      ? canGoForward
        ? handleGuidedOrNext
        : undefined
      : canGoBackward
        ? handleGuidedOrBack
        : undefined;
    const rightAction = isPagedReversed
      ? canGoBackward
        ? handleGuidedOrBack
        : undefined
      : canGoForward
        ? handleGuidedOrNext
        : undefined;

    const guidedTransform =
      guidedEnabled && hasGuidedFrames
        ? computeGuidedCameraTransform(guidedFrames[guidedFrameIdx])
        : undefined;

    const crispClass = snapshot.screentoneCrisp
      ? "contrast-[1.06] [image-rendering:auto]"
      : "";

    const pagedOverlayStyle = landscapeFullscreen
      ? isPortraitWindow
        ? {
            width: "100dvh",
            height: "100dvw",
            transform: "translate(-50%, -50%) rotate(90deg)",
          }
        : undefined
      : mangaColStyle;

    const pagedOverlayClass = landscapeFullscreen
      ? isPortraitWindow
        ? "fixed top-1/2 left-1/2 z-[95] flex flex-col items-center justify-center gap-2 overflow-y-auto bg-[#05070c] p-2.5 sm:p-4 shadow-2xl"
        : "fixed inset-0 z-[95] flex flex-col items-center justify-center gap-2.5 overflow-y-auto bg-[#05070c] p-3 sm:p-6"
      : "mx-auto flex w-full flex-col items-center gap-3.5";

    return (
      <div
        style={pagedOverlayStyle}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={pagedOverlayClass}
      >
        {!embedded && (
          <div className="flex w-full flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
              <ReadingStyleQuickBar
                active={settings.directionOverride}
                defaultMode={
                  effectiveMode === "mangaPagedRtl" ? "rtl" : "ltr"
                }
                onSelect={settings.setDirectionOverride}
              />

              {landscapeFullscreen ? (
                <button
                  type="button"
                  onClick={exitLandscapeFullscreen}
                  className="inline-flex items-center gap-1 rounded-md border border-white/25 bg-black/80 px-2.5 py-1 font-semibold text-white hover:bg-rose-500/80 cursor-pointer"
                >
                  <Minimize2 className="h-3 w-3" />
                  <span>{isEn ? "Exit" : "Выйти"}</span>
                </button>
              ) : (
                effectiveMode === "comicPagedLtr" && (
                  <button
                    type="button"
                    onClick={enterLandscapeFullscreen}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--koma-accent)]/45 bg-[var(--koma-surface)] px-2.5 py-1 font-semibold text-[var(--koma-text)] hover:border-[var(--koma-accent)] cursor-pointer"
                  >
                    <Smartphone className="h-3 w-3 rotate-90 text-[var(--koma-accent)] sm:hidden" />
                    <Maximize2 className="hidden h-3 w-3 text-[var(--koma-accent)] sm:inline" />
                    <span>{isEn ? "Landscape" : "Горизонтально"}</span>
                  </button>
                )
              )}

              {hasGuidedFrames && (
                <button
                  type="button"
                  onClick={() => {
                    setGuidedEnabled((v) => !v);
                    setGuidedFrameIdx(0);
                  }}
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-semibold cursor-pointer ${
                    guidedEnabled
                      ? "border-emerald-400 bg-emerald-500/20 text-emerald-300"
                      : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>
                    {guidedEnabled
                      ? isEn
                        ? `Panel ${guidedFrameIdx + 1}/${guidedFrames.length}`
                        : `Кадр ${guidedFrameIdx + 1}/${guidedFrames.length}`
                      : "Guided View"}
                  </span>
                </button>
              )}

              {effectiveMode === "mangaPagedRtl" && fullLinearOrder.length > 1 && (
                <button
                  type="button"
                  onClick={() => setTwoPageSpread((v) => !v)}
                  className={`hidden md:inline-flex items-center gap-1 rounded-md border px-2.5 py-1 font-semibold cursor-pointer ${
                    twoPageSpread
                      ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/15 text-[var(--koma-text)]"
                      : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  <BookOpen className="h-3 w-3" />
                  <span>{isEn ? "2-Page Spread" : "2 стр. разворот"}</span>
                </button>
              )}
            </div>

            {!settings.hidePageNumbers && (
              <span className="font-mono-tech uppercase tracking-wider text-[var(--koma-text-muted)]">
                {currentLinearIdx >= 0 && fullLinearOrder.length > 0
                  ? `${currentLinearIdx + 1} / ${fullLinearOrder.length} · `
                  : ""}
                {partnerNode
                  ? `${snapshot.title} + ${partnerNode.title}`
                  : isSingleWideSpread
                    ? `${snapshot.title} · ${isEn ? "Spread" : "Разворот"}`
                    : snapshot.title}
              </span>
            )}
          </div>
        )}

        {/* Optional Full-Screen Edge Tap Zones (`tapZoneScope === "screen"`) */}
        {!embedded && settings.tapZoneScope === "screen" && (
          <>
            {leftAction && (
              <button
                type="button"
                aria-label={isPagedReversed ? "Forward" : "Back"}
                onClick={leftAction}
                className="fixed inset-y-14 left-0 z-10 w-[18vw] bg-transparent cursor-pointer"
              />
            )}
            {rightAction && (
              <button
                type="button"
                aria-label={isPagedReversed ? "Back" : "Forward"}
                onClick={rightAction}
                className="fixed inset-y-14 right-0 z-10 w-[18vw] bg-transparent cursor-pointer"
              />
            )}
          </>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={snapshot.currentNodeId}
            initial={
              settings.reducedMotion
                ? { opacity: 1 }
                : { opacity: 0, x: isPagedReversed ? -18 : 18 }
            }
            animate={{ opacity: 1, x: 0 }}
            exit={
              settings.reducedMotion
                ? { opacity: 1 }
                : { opacity: 0, x: isPagedReversed ? 18 : -18 }
            }
            transition={{ duration: settings.reducedMotion ? 0 : 0.18 }}
            className={`koma-gpu-layer relative overflow-hidden border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] shadow-2xl ${fitHeightClass} ${crispClass}`}
          >
            {partnerTile && pageArt ? (
              /* Paired 2-Page Book Spread (RTL places next page on LEFT, current page on RIGHT) */
              <div
                className={`grid grid-cols-2 gap-0.5 bg-black ${
                  isPagedReversed ? "" : ""
                }`}
              >
                {isPagedReversed ? (
                  <>
                    <TiledArtwork
                      tile={partnerTile}
                      priority
                      sizes="620px"
                      alt={partnerNode?.title ?? ""}
                    />
                    <TiledArtwork
                      tile={pageArt}
                      priority
                      sizes="620px"
                      alt={snapshot.title}
                    />
                  </>
                ) : (
                  <>
                    <TiledArtwork
                      tile={pageArt}
                      priority
                      sizes="620px"
                      alt={snapshot.title}
                    />
                    <TiledArtwork
                      tile={partnerTile}
                      priority
                      sizes="620px"
                      alt={partnerNode?.title ?? ""}
                    />
                  </>
                )}
              </div>
            ) : pageArt ? (
              <div
                style={
                  guidedTransform ? { transform: guidedTransform } : undefined
                }
                className="origin-center transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              >
                <TiledArtwork
                  tile={pageArt}
                  priority
                  sizes={
                    isSingleWideSpread
                      ? "(max-width: 1280px) 96vw, 1240px"
                      : "(max-width: 768px) 96vw, 800px"
                  }
                  alt={snapshot.title}
                />
              </div>
            ) : (
              <EmptyDraftPageCard studioUrl={studioUrl} title={snapshot.title} />
            )}

            {/* Left / Center HUD / Right click zones */}
            {pageArt && leftAction && (
              <button
                type="button"
                aria-label={
                  isPagedReversed
                    ? isEn
                      ? "Next page"
                      : "Следующая страница"
                    : isEn
                      ? "Previous page"
                      : "Предыдущая страница"
                }
                onClick={leftAction}
                className="group absolute inset-y-0 left-0 z-20 w-[33%] cursor-pointer bg-transparent text-left"
              >
                <span className="ml-3 inline-flex items-center gap-1 rounded bg-black/75 px-2.5 py-1 font-mono-tech text-[10px] uppercase tracking-wider text-white opacity-0 transition-opacity group-hover:opacity-100">
                  <ArrowLeft className="h-3 w-3" />
                  {isPagedReversed
                    ? isLastPageJumpToNextChapter
                      ? isEn
                        ? "Next Chapter"
                        : "След. глава"
                      : isEn
                        ? "Next"
                        : "Следующая"
                    : isEn
                      ? "Back"
                      : "Назад"}
                </span>
              </button>
            )}
            {pageArt && onToggleHud && !embedded && (
              <button
                type="button"
                aria-label={isEn ? "Show or hide menu" : "Показать или скрыть меню"}
                onClick={onToggleHud}
                className="absolute inset-y-0 left-[33%] z-20 w-[34%] bg-transparent cursor-pointer"
              />
            )}
            {pageArt && rightAction && (
              <button
                type="button"
                aria-label={
                  isPagedReversed
                    ? isEn
                      ? "Previous page"
                      : "Предыдущая страница"
                    : isEn
                      ? "Next page"
                      : "Следующая страница"
                }
                onClick={rightAction}
                className="group absolute inset-y-0 right-0 z-20 w-[33%] cursor-pointer bg-transparent text-right"
              >
                <span className="mr-3 inline-flex items-center gap-1 rounded bg-black/75 px-2.5 py-1 font-mono-tech text-[10px] uppercase tracking-wider text-white opacity-0 transition-opacity group-hover:opacity-100">
                  {isPagedReversed
                    ? isEn
                      ? "Back"
                      : "Назад"
                    : isLastPageJumpToNextChapter
                      ? isEn
                        ? "Next Chapter"
                        : "След. глава"
                      : isEn
                        ? "Next"
                        : "Следующая"}
                  <ArrowRight className="h-3 w-3" />
                </span>
              </button>
            )}
          </motion.div>
        </AnimatePresence>

        {/* Interactive Branching Choices on Any Manga / Comic Page */}
        {snapshot.availableChoices.length > 0 && (
          <div className="w-full rounded-xl border border-[var(--koma-accent)]/45 bg-[var(--koma-surface)] p-4 space-y-2.5 shadow-lg">
            <div className="flex items-center gap-1.5 font-mono-tech text-[11px] font-bold uppercase tracking-wider text-[var(--koma-accent)]">
              <GitBranch className="h-3.5 w-3.5" />
              <span>
                {isEn
                  ? "Interactive Page Choice — Pick Your Path"
                  : "Интерактивная развилка — выберите действие"}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {snapshot.availableChoices.map((ch) => (
                <button
                  key={ch.edgeId}
                  type="button"
                  onClick={() => onChoose(ch.edgeId)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-3.5 py-2.5 text-left text-xs font-bold text-[var(--koma-text)] hover:border-[var(--koma-accent)] hover:bg-[var(--koma-accent)]/12 transition-colors cursor-pointer"
                >
                  <span>{ch.label}</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--koma-accent)]" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Spatial Bottom Navigation Bar */}
        <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-3">
          {isPagedReversed ? (
            <>
              <div>
                {canGoForward ? (
                  <Button variant="plate" size="sm" onClick={handleGuidedOrNext}>
                    <ArrowLeft className="h-3.5 w-3.5" />
                    {isLastPageJumpToNextChapter
                      ? nextChapterTitle
                        ? isEn
                          ? `Next Chapter: ${nextChapterTitle}`
                          : `След. глава: ${nextChapterTitle}`
                        : isEn
                          ? "Next Chapter"
                          : "Следующая глава"
                      : isEn
                        ? "Next Page"
                        : "Следующая стр."}
                  </Button>
                ) : (
                  <EndingBanner
                    isEnding={snapshot.isEnding}
                    totalEndingsCount={totalEndingsCount}
                    discoveredEndingsCount={discoveredEndingsCount}
                    onRestart={onRestart}
                  />
                )}
              </div>
              {!settings.hidePageNumbers &&
                currentLinearIdx >= 0 &&
                fullLinearOrder.length > 0 && (
                  <span className="font-mono-tech text-xs font-bold text-[var(--koma-text-muted)]">
                    {currentLinearIdx + 1} / {fullLinearOrder.length}
                  </span>
                )}
              <div>
                {canGoBackward && (
                  <Button size="sm" variant="outline" onClick={handleGuidedOrBack}>
                    {isEn ? "Previous" : "Предыдущая"}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            </>
          ) : (
            <>
              <div>
                {canGoBackward && (
                  <Button size="sm" variant="outline" onClick={handleGuidedOrBack}>
                    <ArrowLeft className="h-3.5 w-3.5" />
                    {isEn ? "Back" : "Назад"}
                  </Button>
                )}
              </div>
              {!settings.hidePageNumbers &&
                currentLinearIdx >= 0 &&
                fullLinearOrder.length > 0 && (
                  <span className="font-mono-tech text-xs font-bold text-[var(--koma-text-muted)]">
                    {currentLinearIdx + 1} / {fullLinearOrder.length}
                  </span>
                )}
              <div className="ml-auto">
                {canGoForward ? (
                  <Button variant="plate" size="sm" onClick={handleGuidedOrNext}>
                    {isLastPageJumpToNextChapter
                      ? nextChapterTitle
                        ? isEn
                          ? `Next Chapter: ${nextChapterTitle}`
                          : `След. глава: ${nextChapterTitle}`
                        : isEn
                          ? "Next Chapter"
                          : "Следующая глава"
                      : isEn
                        ? "Next"
                        : "Далее"}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                ) : (
                  <EndingBanner
                    isEnding={snapshot.isEnding}
                    totalEndingsCount={totalEndingsCount}
                    discoveredEndingsCount={discoveredEndingsCount}
                    onRestart={onRestart}
                  />
                )}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODE 2C: LIGHT NOVEL / RANOBE BOOK READER (PROSE + INLINE ILLUSTRATIONS + BRANCHING)
  // ============================================================================
  if (effectiveMode === "lightNovel") {
    const proseRun = !embedded
      ? collectLinearPageRun(chapterGraph, snapshot.currentNodeId)
      : [];
    const episodesToRender: Array<{
      id: string;
      title: string;
      layers: Layer[];
    }> =
      proseRun.length > 1
        ? proseRun.map((nd) => ({
            id: nd.id,
            title: nd.title,
            layers: nd.layers,
          }))
        : [
            {
              id: snapshot.currentNodeId,
              title: snapshot.title,
              layers: snapshot.visibleLayers,
            },
          ];
    const lastProseNode = proseRun[proseRun.length - 1];

    const paperStyles: Record<
      string,
      { bg: string; text: string; muted: string; border: string; cardBg: string }
    > = {
      white: {
        bg: "#ffffff",
        text: "#18191c",
        muted: "#656973",
        border: "rgba(24,25,28,0.12)",
        cardBg: "rgba(24,25,28,0.04)",
      },
      sage: {
        bg: "#dce5e2",
        text: "#182420",
        muted: "#4d615a",
        border: "rgba(24,36,32,0.14)",
        cardBg: "rgba(24,36,32,0.05)",
      },
      paper: {
        bg: "#f5efe0",
        text: "#2a241b",
        muted: "#6e6251",
        border: "rgba(42,36,27,0.14)",
        cardBg: "rgba(42,36,27,0.05)",
      },
      sepia: {
        bg: "#dfcba0",
        text: "#2b2013",
        muted: "#634c33",
        border: "rgba(43,32,19,0.16)",
        cardBg: "rgba(43,32,19,0.06)",
      },
      dark: {
        bg: "#161922",
        text: "#e9ecf5",
        muted: "#9199ad",
        border: "rgba(255,255,255,0.11)",
        cardBg: "rgba(255,255,255,0.04)",
      },
      oled: {
        bg: "#090a0d",
        text: "#eceef4",
        muted: "#8c93a4",
        border: "rgba(255,255,255,0.12)",
        cardBg: "rgba(255,255,255,0.05)",
      },
      custom: {
        bg: settings.lnCustomBg || "#161922",
        text: settings.lnCustomText || "#e9ecf5",
        muted: "color-mix(in srgb, currentColor 60%, transparent)",
        border: "color-mix(in srgb, currentColor 16%, transparent)",
        cardBg: "color-mix(in srgb, currentColor 6%, transparent)",
      },
    };
    const pTheme =
      paperStyles[settings.lnPaperTheme] ?? paperStyles.dark;

    const fontStack =
      settings.lnFontFamily === "sans"
        ? "var(--font-sans, ui-sans-serif, system-ui, sans-serif)"
        : settings.lnFontFamily === "mono"
          ? "var(--font-mono, ui-monospace, monospace)"
          : settings.lnFontFamily === "georgia"
            ? "'Georgia', serif"
            : settings.lnFontFamily === "serif"
              ? "'PT Serif', 'Times New Roman', Times, serif"
              : "'Georgia', 'Cambria', 'Times New Roman', serif";

    const renderInlineRuns = (raw: string) =>
      parseInlineMarkdownRuns(raw).map((run, idx) => {
        if (run.bold) return <strong key={idx}>{run.text}</strong>;
        if (run.italic) return <em key={idx}>{run.text}</em>;
        return <span key={idx}>{run.text}</span>;
      });

    const containerWidthStyle = embedded
      ? undefined
      : {
          maxWidth: `min(100%, max(520px, ${settings.lnContainerWidthPct}vw))`,
          filter:
            settings.brightness < 100
              ? `brightness(${settings.brightness}%)`
              : undefined,
        };

    return (
      <div
        onContextMenu={(e) => {
          if (isArtworkProtected) e.preventDefault();
        }}
        style={containerWidthStyle}
        className={`mx-auto w-full space-y-5 ${
          isArtworkProtected ? "select-none" : ""
        }`}
      >
        <article
          style={{
            backgroundColor: pTheme.bg,
            color: pTheme.text,
            borderColor: pTheme.border,
          }}
          className="rounded-2xl border px-5 py-7 sm:px-10 sm:py-11 shadow-2xl transition-colors"
        >
          {/* Literary Chapter Header (toggleable via lnHideChapterHeader) */}
          {!settings.lnHideChapterHeader && (
            <header
              style={{ borderColor: pTheme.border }}
              className="mb-8 border-b pb-5 space-y-2"
            >
              <div
                style={{ color: pTheme.muted }}
                className="font-mono-tech text-[11px] uppercase tracking-wider"
              >
                {isEn ? "Light Novel · Chapter" : "Ранобэ · Глава"}
              </div>
              <h1 className="font-display text-2xl sm:text-4xl font-bold leading-tight">
                {chapterTitle || snapshot.title}
              </h1>
            </header>
          )}

          {/* Prose, Portrait Quotes, Chat Threads & Inline Illustrations */}
          <div
            style={{
              fontFamily: fontStack,
              fontSize: `${Math.max(13, settings.lnFontSize)}px`,
              lineHeight: settings.lnLineHeight,
              textAlign: settings.lnTextAlign,
            }}
            className="space-y-6"
          >
            {episodesToRender.map((ep, epIdx) => {
              const sortedLayers = [...ep.layers].sort(
                (a, b) => a.zIndex - b.zIndex,
              );
              const hasRenderable = sortedLayers.some(
                (l) =>
                  l.content.type === "dialogue" ||
                  l.content.type === "tiledImage" ||
                  l.content.type === "proseHeading" ||
                  l.content.type === "portraitQuote" ||
                  l.content.type === "chatThread" ||
                  l.content.type === "systemBox" ||
                  l.content.type === "sceneBreak",
              );
              return (
                <section key={ep.id} className="space-y-5">
                  {episodesToRender.length > 1 && epIdx > 0 && (
                    <div
                      style={{ color: pTheme.muted }}
                      className="py-3 text-center tracking-[0.45em] text-xs select-none"
                    >
                      * * *
                    </div>
                  )}

                  {!hasRenderable && epIdx === 0 ? (
                    <EmptyDraftPageCard
                      studioUrl={studioUrl}
                      title={ep.title}
                    />
                  ) : (
                    sortedLayers.map((ly) => {
                      if (ly.content.type === "tiledImage") {
                        if (settings.lnHideImages) return null;
                        const tile = ly.content.tiles[0];
                        if (!tile) return null;
                        return (
                          <figure
                            key={ly.id}
                            style={{ borderColor: pTheme.border }}
                            className="my-6 overflow-hidden rounded-xl border bg-black/5 shadow-md"
                          >
                            <TiledArtwork
                              tile={tile}
                              sizes="(max-width: 768px) 96vw, 820px"
                              alt={ep.title}
                            />
                          </figure>
                        );
                      }

                      if (ly.content.type === "proseHeading") {
                        if (!ly.content.text.trim()) return null;
                        return (
                          <h2
                            key={ly.id}
                            style={{ borderColor: pTheme.border }}
                            className="pt-4 pb-1 font-display text-xl sm:text-2xl font-bold tracking-tight text-left"
                          >
                            {renderInlineRuns(ly.content.text)}
                          </h2>
                        );
                      }

                      if (ly.content.type === "sceneBreak") {
                        return (
                          <div
                            key={ly.id}
                            style={{ color: pTheme.muted }}
                            className="my-6 py-2 text-center font-mono-tech text-sm tracking-[0.45em] select-none"
                          >
                            {ly.content.symbol?.trim() || "* * *"}
                          </div>
                        );
                      }

                      if (ly.content.type === "systemBox") {
                        if (!ly.content.text.trim() && !ly.content.title?.trim())
                          return null;
                        const toneMap: Record<
                          string,
                          { border: string; bg: string; header: string }
                        > = {
                          cyan: {
                            border: "rgba(56,189,248,0.55)",
                            bg: "rgba(14,165,233,0.10)",
                            header: "#38bdf8",
                          },
                          emerald: {
                            border: "rgba(52,211,153,0.55)",
                            bg: "rgba(16,185,129,0.10)",
                            header: "#34d399",
                          },
                          amber: {
                            border: "rgba(251,191,36,0.55)",
                            bg: "rgba(245,158,11,0.10)",
                            header: "#fbbf24",
                          },
                          crimson: {
                            border: "rgba(251,113,133,0.55)",
                            bg: "rgba(244,63,94,0.10)",
                            header: "#fb7185",
                          },
                        };
                        const tStyle =
                          toneMap[ly.content.tone ?? "cyan"] ?? toneMap.cyan;
                        return (
                          <div
                            key={ly.id}
                            style={{
                              borderColor: tStyle.border,
                              backgroundColor: tStyle.bg,
                            }}
                            className="my-5 rounded-xl border-2 p-4 sm:p-5 text-left font-mono-tech shadow-md space-y-2"
                          >
                            {ly.content.title?.trim() && (
                              <div
                                style={{
                                  color: tStyle.header,
                                  borderColor: tStyle.border,
                                }}
                                className="border-b pb-1.5 text-xs font-bold uppercase tracking-widest"
                              >
                                {ly.content.title}
                              </div>
                            )}
                            <div className="whitespace-pre-line text-[0.9em] leading-relaxed">
                              {renderInlineRuns(ly.content.text)}
                            </div>
                          </div>
                        );
                      }

                      if (ly.content.type === "portraitQuote") {
                        const charDef = ly.content.characterId
                          ? findCharacterDef(
                              chapterGraph?.characters,
                              ly.content.characterId,
                            )
                          : undefined;
                        const avatar =
                          ly.content.avatarUrl ||
                          (charDef
                            ? (ly.content.emotion &&
                                charDef.emotions[ly.content.emotion]) ||
                              Object.values(charDef.emotions)[0]
                            : undefined);
                        const accentColor =
                          charDef?.color || "var(--koma-accent)";
                        return (
                          <div
                            key={ly.id}
                            style={{
                              backgroundColor: pTheme.cardBg,
                              borderColor: pTheme.border,
                            }}
                            className="my-4 flex items-start gap-3.5 rounded-xl border p-3.5 sm:p-4 text-left"
                          >
                            {!settings.lnHideImages && (
                              <div
                                style={{ borderColor: accentColor }}
                                className="h-12 w-12 sm:h-14 sm:w-14 shrink-0 overflow-hidden rounded-full border-2 bg-black/15 flex items-center justify-center font-sans text-sm font-bold"
                              >
                                {avatar ? (
                                  <img
                                    src={avatar}
                                    alt={ly.content.speaker}
                                    className="h-full w-full object-cover object-top"
                                  />
                                ) : (
                                  <span>
                                    {(ly.content.speaker || "?")
                                      .slice(0, 2)
                                      .toUpperCase()}
                                  </span>
                                )}
                              </div>
                            )}
                            <div className="min-w-0 flex-1 space-y-1">
                              {ly.content.speaker.trim() && (
                                <div
                                  style={{ color: accentColor }}
                                  className="font-sans text-xs font-bold uppercase tracking-wider"
                                >
                                  {ly.content.speaker}
                                </div>
                              )}
                              <p className="whitespace-pre-line">
                                {renderInlineRuns(ly.content.text)}
                              </p>
                            </div>
                          </div>
                        );
                      }

                      if (ly.content.type === "chatThread") {
                        const msgs = ly.content.messages.filter((m) =>
                          m.text.trim(),
                        );
                        if (msgs.length === 0) return null;
                        return (
                          <div
                            key={ly.id}
                            style={{
                              backgroundColor: pTheme.cardBg,
                              borderColor: pTheme.border,
                            }}
                            className="my-5 rounded-2xl border p-3.5 sm:p-4 font-sans text-left space-y-2.5"
                          >
                            {ly.content.title?.trim() && (
                              <div
                                style={{
                                  color: pTheme.muted,
                                  borderColor: pTheme.border,
                                }}
                                className="border-b pb-2 text-center text-[11px] font-bold uppercase tracking-wider"
                              >
                                {ly.content.title}
                              </div>
                            )}
                            <div className="space-y-2">
                              {msgs.map((m) => {
                                if (m.side === "system") {
                                  return (
                                    <div
                                      key={m.id}
                                      className="mx-auto max-w-[90%] rounded-lg border border-sky-400/35 bg-sky-500/12 px-3 py-1.5 text-center font-mono-tech text-xs"
                                    >
                                      {renderInlineRuns(m.text)}
                                    </div>
                                  );
                                }
                                const isRight = m.side === "right";
                                return (
                                  <div
                                    key={m.id}
                                    className={`flex flex-col ${
                                      isRight ? "items-end" : "items-start"
                                    }`}
                                  >
                                    {m.sender.trim() && (
                                      <span
                                        style={{ color: pTheme.muted }}
                                        className="mb-0.5 px-1 text-[10px] font-bold uppercase tracking-wider"
                                      >
                                        {m.sender}
                                      </span>
                                    )}
                                    <div
                                      style={
                                        isRight
                                          ? undefined
                                          : {
                                              backgroundColor: pTheme.bg,
                                              borderColor: pTheme.border,
                                            }
                                      }
                                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[0.92em] leading-snug whitespace-pre-line ${
                                        isRight
                                          ? "bg-[var(--koma-accent)] text-white rounded-br-sm"
                                          : "border rounded-bl-sm"
                                      }`}
                                    >
                                      {renderInlineRuns(m.text)}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      }

                      if (ly.content.type === "dialogue") {
                        const spk = ly.content.speaker?.trim();
                        const paragraphs = ly.content.text
                          .split(/\n{2,}/)
                          .map((p) => p.trim())
                          .filter(Boolean);
                        if (paragraphs.length === 0) return null;
                        return (
                          <div
                            key={ly.id}
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: `${settings.lnParagraphGap}px`,
                            }}
                          >
                            {spk ? (
                              <div className="pl-3 sm:pl-4 border-l-2 border-[var(--koma-accent)]/65 space-y-1.5">
                                <div className="font-sans text-xs font-bold uppercase tracking-wider text-[var(--koma-accent)]">
                                  {spk}
                                </div>
                                {paragraphs.map((para, pIdx) => (
                                  <p
                                    key={pIdx}
                                    className="whitespace-pre-line"
                                  >
                                    {renderInlineRuns(para)}
                                  </p>
                                ))}
                              </div>
                            ) : (
                              paragraphs.map((para, pIdx) => (
                                <p
                                  key={pIdx}
                                  className={`whitespace-pre-line ${
                                    settings.lnTextIndent
                                      ? "indent-6 sm:indent-8"
                                      : ""
                                  }`}
                                >
                                  {renderInlineRuns(para)}
                                </p>
                              ))
                            )}
                          </div>
                        );
                      }
                      return null;
                    })
                  )}
                </section>
              );
            })}
          </div>

          {!embedded && hasAfterword && (
            <div
              style={{ borderColor: pTheme.border }}
              className="mt-10 border-t pt-7"
            >
              <AuthorAfterwordCard
                title={afterwordTitle}
                text={afterwordText}
                imageUrl={afterwordImageUrl}
                authorName={authorName}
                authorUsername={authorUsername}
              />
            </div>
          )}
        </article>

        {/* Bottom Interactive Branching or Next Chapter Bar */}
        <div className="rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-5 space-y-4">
          {proseRun.length > 1 &&
          lastProseNode &&
          lastProseNode.id !== snapshot.currentNodeId &&
          lastProseNode.kind !== "ending" &&
          onJumpToNode ? (
            <div className="flex justify-end">
              <Button
                variant="plate"
                size="sm"
                onClick={() => onJumpToNode(lastProseNode.id)}
              >
                {isEn ? "Proceed to Choice" : "Перейти к развилке"}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : (
            <ChoiceAndNavBar
              snapshot={snapshot}
              totalEndingsCount={totalEndingsCount}
              discoveredEndingsCount={discoveredEndingsCount}
              nextChapterTitle={nextChapterTitle}
              onGoNextChapter={onGoNextChapter}
              onAdvanceNext={onAdvanceNext}
              onChoose={onChoose}
              onStepBack={onStepBack}
              onRestart={onRestart}
            />
          )}

          {!embedded &&
            onGoNextChapter &&
            snapshot.availableChoices.length === 0 && (
              <button
                type="button"
                onClick={onGoNextChapter}
                className="group flex w-full items-center justify-between gap-3 rounded-xl border border-[var(--koma-accent)]/50 bg-[var(--koma-accent)]/12 px-5 py-4 text-left transition-all hover:bg-[var(--koma-accent)] hover:text-white cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="font-mono-tech text-[10px] font-bold uppercase tracking-widest text-[var(--koma-accent)] group-hover:text-white/85">
                    {isEn ? "NEXT CHAPTER" : "СЛЕДУЮЩАЯ ГЛАВА РАНОБЭ"}
                  </div>
                  <div className="truncate font-display text-xl font-bold">
                    {nextChapterTitle ??
                      (isEn ? "Next Chapter" : "Следующая глава")}
                  </div>
                </div>
                <ArrowRight className="h-5 w-5 shrink-0 transition-transform group-hover:translate-x-1" />
              </button>
            )}
        </div>
      </div>
    );
  }

  // ============================================================================
  // MODE 3 & 4: VISUAL NOVEL (3-LAYER SPRITES + WEATHER) & INTERACTIVE COMIC (HOTSPOTS + REVEAL)
  // ============================================================================
  const backdropTile = tiledLayers[0]?.content.tiles[0];
  const sceneMotion = getSceneMotionProps(
    snapshot.sceneEffect,
    settings.reducedMotion,
  );
  const activeSpeakerLower = primaryNovel?.content.speaker
    ?.trim()
    .toLowerCase();
  const activeSpeakerEmotion = primaryNovel?.content.speakerEmotion;
  const activeSpeakerChar = findCharacterDef(
    snapshot.characters,
    undefined,
    primaryNovel?.content.speaker,
  );

  const cameraPose = interpolateKeyframes(
    snapshot.cameraKeyframes,
    DEFAULT_CAMERA_POSE,
    animTime,
  );
  const hasCameraMotion = (snapshot.cameraKeyframes?.length ?? 0) > 0;

  const sortedSprites = [...(snapshot.sprites ?? [])]
    .map((sp, idx) => ({ sp, idx }))
    .sort((a, b) => (a.sp.zOrder ?? a.idx) - (b.sp.zOrder ?? b.idx))
    .map((x) => x.sp);

  const progressiveActive =
    effectiveMode === "hybridComic" &&
    Boolean(snapshot.progressiveReveal) &&
    guidedFrames.length > 1;
  const allPanelsRevealed =
    !progressiveActive || revealedPanelsCount >= guidedFrames.length;

  const hotspotChoices =
    effectiveMode === "hybridComic" &&
    allPanelsRevealed &&
    !hasMoreNovelLines
      ? snapshot.availableChoices.filter((c) => Boolean(c.hotspot))
      : [];

  const navBarSnapshot: RuntimeSnapshot = hasMoreNovelLines
    ? {
        ...snapshot,
        availableChoices: [],
        canAdvanceNext: true,
        canStepBack: hasPrevNovelLines || snapshot.canStepBack,
        isEnding: false,
      }
    : hasPrevNovelLines
      ? { ...snapshot, canStepBack: true }
      : snapshot;

  const effectiveDialogueTheme =
    effectiveMode === "visualNovel"
      ? {
          bgType: snapshot.dialogueTheme?.bgType ?? "solid",
          bgColor: snapshot.dialogueTheme?.bgColor ?? "#0b111c",
          bgColorEnd: snapshot.dialogueTheme?.bgColorEnd,
          bgOpacity: Math.round(
            ((snapshot.dialogueTheme?.bgOpacity ?? 92) *
              settings.vnBoxOpacity) /
              100,
          ),
          frameImageUrl: snapshot.dialogueTheme?.frameImageUrl,
          borderColor:
            snapshot.dialogueTheme?.borderColor ?? "rgba(255,255,255,0.16)",
          borderWidth: snapshot.dialogueTheme?.borderWidth ?? 1,
          borderRadius: snapshot.dialogueTheme?.borderRadius ?? 8,
          fontFamily: snapshot.dialogueTheme?.fontFamily ?? "sans",
          customFontUrl: snapshot.dialogueTheme?.customFontUrl,
          customFontName: snapshot.dialogueTheme?.customFontName,
          fontSize: snapshot.dialogueTheme?.fontSize,
          textColor: snapshot.dialogueTheme?.textColor ?? "#f3f5fa",
          nameplatePos: snapshot.dialogueTheme?.nameplatePos ?? "left",
          nameplateBg: snapshot.dialogueTheme?.nameplateBg ?? "#e2e8f0",
          nameplateText: snapshot.dialogueTheme?.nameplateText ?? "#0f172a",
          bottomOffset: snapshot.dialogueTheme?.bottomOffset ?? 14,
        }
      : snapshot.dialogueTheme;

  const aspectRatioNum =
    snapshot.stageAspect === "16:10"
      ? 1.6
      : snapshot.stageAspect === "4:3"
        ? 1.3333
        : 1.7778;

  const landscapeOverlayStyle = landscapeFullscreen
    ? isPortraitWindow
      ? {
          width: "100dvh",
          height: "100dvw",
          transform: "translate(-50%, -50%) rotate(90deg)",
        }
      : undefined
    : embedded
      ? undefined
      : { maxWidth: `${Math.max(settings.maxStripWidth, 960)}px` };

  const landscapeOverlayClass = landscapeFullscreen
    ? isPortraitWindow
      ? "fixed top-1/2 left-1/2 z-[95] flex items-center justify-center overflow-hidden bg-black shadow-2xl"
      : "fixed inset-0 z-[95] flex items-center justify-center overflow-hidden bg-black"
    : "mx-auto flex w-full flex-col gap-3.5";

  return (
    <div
      style={landscapeOverlayStyle}
      onContextMenu={(e) => {
        if (isArtworkProtected) e.preventDefault();
      }}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className={landscapeOverlayClass}
    >
      {/* Top Bar in Windowed Mode (`!landscapeFullscreen`) */}
      {!embedded && !landscapeFullscreen && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="truncate font-mono-tech uppercase tracking-wider text-[var(--koma-text-muted)]">
            {snapshot.title}
          </span>

          <div className="flex items-center gap-1.5">
            {effectiveMode === "visualNovel" && (
              <>
                <button
                  type="button"
                  onClick={() => settings.setVnAutoPlay(!settings.vnAutoPlay)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold cursor-pointer ${
                    settings.vnAutoPlay
                      ? "border-amber-400/70 bg-amber-500/20 text-amber-200"
                      : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  <Play className="h-3 w-3" />
                  <span>{isEn ? "Auto" : "Авто"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVnBoxHidden((v) => !v)}
                  title={isEn ? "Hide dialogue box (H)" : "Скрыть окно диалога (H)"}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-semibold cursor-pointer ${
                    vnBoxHidden
                      ? "border-sky-400/70 bg-sky-500/20 text-sky-200"
                      : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  {vnBoxHidden ? (
                    <Eye className="h-3 w-3" />
                  ) : (
                    <EyeOff className="h-3 w-3" />
                  )}
                  <span className="hidden sm:inline">
                    {vnBoxHidden
                      ? isEn
                        ? "Show Box"
                        : "Показать окно"
                      : isEn
                        ? "Hide UI (H)"
                        : "Скрыть окно (H)"}
                  </span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={enterLandscapeFullscreen}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--koma-accent)]/50 bg-[var(--koma-surface)] px-2.5 py-1 font-semibold text-[var(--koma-text)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-accent)] cursor-pointer"
            >
              <Smartphone className="h-3.5 w-3.5 rotate-90 text-[var(--koma-accent)] sm:hidden" />
              <Maximize2 className="hidden h-3.5 w-3.5 text-[var(--koma-accent)] sm:inline" />
              <span className="sm:hidden">
                {isEn ? "Landscape 16:9" : "На весь экран 16:9"}
              </span>
              <span className="hidden sm:inline">
                {isEn ? "Fullscreen 16:9" : "Полный экран 16:9"}
              </span>
            </button>
          </div>
        </div>
      )}

      <AnimatePresence mode="wait">
        <motion.div
          key={snapshot.currentNodeId}
          initial={sceneMotion.initial}
          animate={sceneMotion.animate}
          exit={sceneMotion.exit}
          transition={sceneMotion.transition}
          className={`koma-gpu-layer relative mx-auto w-full overflow-hidden bg-[#070b12] shadow-2xl ${
            landscapeFullscreen
              ? "rounded-none border-0"
              : "rounded-lg border border-[var(--koma-border-strong)]"
          }`}
          style={
            effectiveMode === "visualNovel"
              ? {
                  aspectRatio:
                    snapshot.stageAspect === "16:10"
                      ? "16 / 10"
                      : snapshot.stageAspect === "4:3"
                        ? "4 / 3"
                        : "16 / 9",
                  maxWidth: landscapeFullscreen
                    ? isPortraitWindow
                      ? `min(100dvh, calc(100dvw * ${aspectRatioNum}))`
                      : `min(100vw, calc(100dvh * ${aspectRatioNum}))`
                    : `min(100%, calc(78dvh * ${aspectRatioNum}))`,
                  maxHeight: landscapeFullscreen
                    ? isPortraitWindow
                      ? "100dvw"
                      : "100dvh"
                    : undefined,
                  ...(settings.brightness < 100
                    ? { filter: `brightness(${settings.brightness}%)` }
                    : {}),
                }
              : landscapeFullscreen
                ? {
                    maxHeight: isPortraitWindow ? "100dvw" : "100dvh",
                    ...(settings.brightness < 100
                      ? { filter: `brightness(${settings.brightness}%)` }
                      : {}),
                  }
                : settings.brightness < 100
                  ? { filter: `brightness(${settings.brightness}%)` }
                  : undefined
          }
        >
          {/* Floating In-Stage HUD Controls when in Fullscreen Mode */}
          {landscapeFullscreen && !embedded && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-3 top-3 z-40 flex items-center gap-1.5 rounded-full border border-white/15 bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white/90 shadow-xl backdrop-blur-md transition-opacity opacity-70 hover:opacity-100"
            >
              {(hasPrevNovelLines || snapshot.canStepBack) && (
                <button
                  type="button"
                  onClick={handleSceneStepBack}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 hover:bg-white/15 cursor-pointer"
                >
                  <ArrowLeft className="h-3 w-3" />
                  <span className="hidden sm:inline">
                    {isEn ? "Back" : "Назад"}
                  </span>
                </button>
              )}
              {effectiveMode === "visualNovel" && (
                <>
                  <button
                    type="button"
                    onClick={() => settings.setVnAutoPlay(!settings.vnAutoPlay)}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 cursor-pointer ${
                      settings.vnAutoPlay
                        ? "bg-amber-500/30 text-amber-200"
                        : "hover:bg-white/15"
                    }`}
                  >
                    <Play className="h-3 w-3" />
                    <span>{isEn ? "Auto" : "Авто"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setVnBoxHidden((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 cursor-pointer ${
                      vnBoxHidden
                        ? "bg-sky-500/30 text-sky-200"
                        : "hover:bg-white/15"
                    }`}
                  >
                    {vnBoxHidden ? (
                      <Eye className="h-3 w-3" />
                    ) : (
                      <EyeOff className="h-3 w-3" />
                    )}
                    <span className="hidden sm:inline">
                      {vnBoxHidden ? (isEn ? "UI" : "Окно") : "H"}
                    </span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={exitLandscapeFullscreen}
                className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-white hover:bg-rose-500/80 cursor-pointer"
              >
                <Minimize2 className="h-3 w-3" />
                <span>{isEn ? "Exit" : "Выход"}</span>
              </button>
            </div>
          )}
          {/* Subtle Cutscene Auto-Advance Progress Indicator */}
          {canAutoCutsceneAdvance && (
            <div className="pointer-events-none absolute inset-x-0 top-0 z-35 h-1 bg-black/40 overflow-hidden">
              <motion.div
                key={`cutscene-${snapshot.currentNodeId}-${safeNovelIdx}`}
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{
                  duration: Math.max(0.25, autoAdvanceMs / 1000),
                  ease: "linear",
                }}
                style={{ transformOrigin: "left center" }}
                className="h-full w-full bg-[var(--koma-accent)] shadow-[0_0_10px_var(--koma-accent)]"
              />
            </div>
          )}

          {/* White Flash Effect Overlay */}
          {snapshot.sceneEffect === "flashWhite" && !settings.reducedMotion && (
            <motion.div
              key={`flash-${snapshot.currentNodeId}`}
              initial={{ opacity: 0.85 }}
              animate={{ opacity: 0 }}
              transition={{ duration: 0.65, ease: "easeOut" }}
              className="pointer-events-none absolute inset-0 z-30 bg-white"
            />
          )}

          {/* Camera Keyframe Transform Wrapper (Background + Sprites) */}
          <div
            style={
              hasCameraMotion
                ? {
                    transform: `translate(${((0.5 - cameraPose.x) * 100).toFixed(2)}%, ${((0.5 - cameraPose.y) * 100).toFixed(2)}%) scale(${cameraPose.scale.toFixed(3)}) rotate(${cameraPose.rotation.toFixed(1)}deg)`,
                    opacity: cameraPose.opacity,
                    transformOrigin: "center center",
                  }
                : undefined
            }
            className={
              effectiveMode === "visualNovel" ? "absolute inset-0" : "relative"
            }
          >
            {/* Layer 1: Background Artwork (+ Ken Burns / ZoomIn + Fixed-Stage Smart Fit) */}
            <div
              onClick={() => {
                if (vnBoxHidden) {
                  setVnBoxHidden(false);
                  return;
                }
                if (progressiveActive && !allPanelsRevealed) {
                  setRevealedPanelsCount((c) => c + 1);
                  return;
                }
                if (
                  effectiveMode === "visualNovel" &&
                  snapshot.availableChoices.length === 0 &&
                  snapshot.kind !== "puzzle"
                ) {
                  handleSceneAdvance();
                  return;
                }
                if (!embedded && backdropTile) onToggleHud?.();
              }}
              className={`${
                effectiveMode === "visualNovel"
                  ? "absolute inset-0 cursor-pointer overflow-hidden"
                  : backdropTile
                    ? "cursor-pointer overflow-hidden"
                    : ""
              }`}
            >
              {backdropTile ? (
                <motion.div
                  initial={
                    snapshot.sceneEffect === "zoomIn" && !settings.reducedMotion
                      ? { scale: 1.06 }
                      : { scale: 1 }
                  }
                  animate={
                    snapshot.sceneEffect === "kenBurns" &&
                    !settings.reducedMotion
                      ? { scale: 1.08, x: -12 }
                      : { scale: 1, x: 0 }
                  }
                  transition={
                    snapshot.sceneEffect === "kenBurns"
                      ? { duration: 12, ease: "linear" }
                      : { duration: 1.4, ease: "easeOut" }
                  }
                  className={
                    effectiveMode === "visualNovel"
                      ? "relative h-full w-full"
                      : undefined
                  }
                >
                  {effectiveMode === "visualNovel" ? (
                    (() => {
                      const bgUrl = pickBestUrl(backdropTile, 1600);
                      const fitMode =
                        snapshot.bgFit ||
                        tiledLayers[0]?.content.objectFit ||
                        "cover";
                      if (fitMode === "containBlur") {
                        return (
                          <div className="relative h-full w-full overflow-hidden bg-[#070b12]">
                            <img
                              src={bgUrl}
                              alt=""
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover blur-2xl brightness-50 saturate-125 select-none"
                            />
                            <img
                              src={bgUrl}
                              alt={snapshot.title}
                              className="pointer-events-none relative z-1 h-full w-full object-contain select-none"
                            />
                          </div>
                        );
                      }
                      if (fitMode === "contain") {
                        return (
                          <img
                            src={bgUrl}
                            alt={snapshot.title}
                            className="pointer-events-none h-full w-full bg-[#070b12] object-contain select-none"
                          />
                        );
                      }
                      return (
                        <img
                          src={bgUrl}
                          alt={snapshot.title}
                          className="pointer-events-none h-full w-full object-cover object-center select-none"
                        />
                      );
                    })()
                  ) : (
                    <TiledArtwork
                      tile={backdropTile}
                      priority
                      sizes="(max-width: 768px) 100vw, 1024px"
                      alt={snapshot.title}
                    />
                  )}
                </motion.div>
              ) : effectiveMode === "visualNovel" ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-[#121c2d] via-[#090e18] to-[#1a1126] px-6 text-center select-none">
                  <span className="rounded-md border border-white/15 bg-black/45 px-2.5 py-0.5 font-mono-tech text-[10px] uppercase tracking-[0.2em] text-white/60">
                    {snapshot.title}
                  </span>
                  {studioUrl && (
                    <span className="text-[11px] text-white/35">
                      {isEn
                        ? "Placeholder backdrop · fixed stage window"
                        : "Заглушка фона · фиксированное окно сцены"}
                    </span>
                  )}
                </div>
              ) : (
                <EmptyDraftPageCard
                  studioUrl={studioUrl}
                  title={snapshot.title}
                />
              )}
            </div>

            {/* Layer 2: VN & Hybrid Character Sprites (Freeform + Keyframes + Smooth Emotion Crossfade) */}
            {sortedSprites.map((sp, spOrderIdx) => (
              <SceneSpriteActor
                key={sp.id}
                sprite={sp}
                orderIdx={spOrderIdx}
                characters={snapshot.characters}
                activeSpeakerLower={activeSpeakerLower}
                activeSpeakerEmotion={activeSpeakerEmotion}
                isTypingLine={isTyping}
                animTime={animTime}
                reducedMotion={settings.reducedMotion}
              />
            ))}
          </div>

          {/* Atmospheric 60fps Weather, Fog, Petals, Sunbeams, Lightning & Film Grain */}
          {snapshot.weatherEffect && snapshot.weatherEffect !== "none" && (
            <WeatherAtmosphereCanvas
              kind={snapshot.weatherEffect}
              params={snapshot.weatherParams}
              reduced={settings.reducedMotion}
            />
          )}

          {/* Progressive Panel Reveal Masks for Hybrid Comics */}
          {progressiveActive &&
            guidedFrames.slice(revealedPanelsCount).map((gf) => (
              <button
                key={gf.id}
                type="button"
                onClick={() => setRevealedPanelsCount((c) => c + 1)}
                style={{
                  left: `${gf.x * 100}%`,
                  top: `${gf.y * 100}%`,
                  width: `${gf.w * 100}%`,
                  height: `${gf.h * 100}%`,
                }}
                className="absolute z-20 flex items-center justify-center bg-[#070a0f]/95 border border-white/15 text-xs font-semibold text-white/80 hover:bg-[#070a0f]/85 cursor-pointer"
              >
                {isEn
                  ? "Tap to reveal the next panel"
                  : "Нажмите, чтобы открыть следующий кадр"}
              </button>
            ))}

          {/* Spot-the-Clue Interactive Zones on Illustration (`puzzle.kind === "spotClue"`) */}
          {snapshot.kind === "puzzle" &&
            snapshot.puzzle?.kind === "spotClue" &&
            (snapshot.puzzle.clues ?? []).map((cl) => {
              const isFound = foundClueIds.includes(cl.id);
              return (
                <button
                  key={cl.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isFound) return;
                    const nextFound = [...foundClueIds, cl.id];
                    setFoundClueIds(nextFound);
                    const totalClues = (snapshot.puzzle?.clues ?? []).length;
                    if (nextFound.length >= totalClues && totalClues > 0) {
                      window.setTimeout(() => {
                        onResolvePuzzle?.(true);
                      }, 420);
                    }
                  }}
                  style={{
                    left: `${cl.x * 100}%`,
                    top: `${cl.y * 100}%`,
                    width: `${cl.w * 100}%`,
                    height: `${cl.h * 100}%`,
                  }}
                  className={`absolute z-26 flex items-center justify-center rounded-lg transition-all cursor-pointer ${
                    isFound
                      ? "border-2 border-emerald-400 bg-emerald-500/25"
                      : "border border-transparent bg-transparent hover:border-fuchsia-400/50 hover:bg-fuchsia-500/10"
                  }`}
                >
                  {isFound && (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-500 px-2 py-0.5 text-[11px] font-bold text-black shadow-lg">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {cl.foundText ||
                        cl.label ||
                        (isEn ? "Clue found" : "Улика найдена")}
                    </span>
                  )}
                </button>
              );
            })}

          {/* Interactive On-Canvas Hotspots for Hybrid Comics */}
          {hotspotChoices.map((ch, idx) => {
            const hs = ch.hotspot!;
            return (
              <motion.button
                key={ch.edgeId}
                type="button"
                initial={settings.reducedMotion ? false : { opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                onClick={(e) => {
                  e.stopPropagation();
                  onChoose(ch.edgeId);
                }}
                style={{
                  left: `${hs.x * 100}%`,
                  top: `${hs.y * 100}%`,
                  width: `${hs.w * 100}%`,
                  height: `${hs.h * 100}%`,
                }}
                className="group absolute z-25 flex items-end justify-center rounded-lg border-2 border-[var(--koma-accent)]/75 bg-[var(--koma-accent)]/10 p-2 transition-all hover:border-white hover:bg-[var(--koma-accent)]/25 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 rounded-md bg-[#090d14]/92 px-2.5 py-1 text-xs font-semibold text-white shadow-xl border border-white/20 group-hover:bg-[var(--koma-accent)]">
                  <MousePointerClick className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {idx + 1}. {ch.label}
                  </span>
                </span>
              </motion.button>
            );
          })}

          {!vnBoxHidden &&
            overlayDialogues.map((layer) => (
              <DialogueOverlay
                key={layer.id}
                layer={layer}
                characters={snapshot.characters}
                customFontUrl={snapshot.dialogueTheme?.customFontUrl}
                fontSize={settings.fontSize}
              />
            ))}

          {/* In-Stage Centered Choices & Puzzle Overlay when in Fullscreen Mode */}
          {landscapeFullscreen && !vnBoxHidden && (
            <>
              {snapshot.kind === "puzzle" &&
                snapshot.puzzle &&
                !hasMoreNovelLines && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute inset-x-4 top-14 z-35 mx-auto max-w-lg rounded-xl bg-[#090d16]/94 p-4 shadow-2xl backdrop-blur-md"
                  >
                    <PuzzleSolverCard
                      key={`puz-fs-${snapshot.currentNodeId}`}
                      puzzle={snapshot.puzzle}
                      foundClueIds={foundClueIds}
                      hasFailureEdge={Boolean(snapshot.hasPuzzleFailureEdge)}
                      onResolve={(passed) => onResolvePuzzle?.(passed)}
                    />
                  </div>
                )}

              {navBarSnapshot.availableChoices.length > 0 &&
                hotspotChoices.length === 0 && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute inset-x-4 top-1/2 z-35 mx-auto flex max-w-xl -translate-y-1/2 flex-col gap-2.5"
                  >
                    {navBarSnapshot.availableChoices.map((choice, idx) => (
                      <motion.button
                        key={choice.edgeId}
                        type="button"
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.18, delay: idx * 0.04 }}
                        onClick={() => onChoose(choice.edgeId)}
                        className="group flex items-center gap-3 rounded-xl border border-white/20 bg-[#0b101b]/90 px-4 py-3 text-left text-white shadow-2xl backdrop-blur-md transition-all hover:border-[var(--koma-accent)] hover:bg-[var(--koma-accent)] cursor-pointer"
                      >
                        <span className="rounded bg-white/15 px-2 py-0.5 font-mono-tech text-xs font-bold group-hover:bg-white group-hover:text-black">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold leading-snug">
                            {choice.label}
                          </div>
                          {choice.hint && (
                            <div className="mt-0.5 text-xs text-white/70">
                              {choice.hint}
                            </div>
                          )}
                        </div>
                      </motion.button>
                    ))}
                  </div>
                )}

              {!hasMoreNovelLines &&
                !snapshot.canAdvanceNext &&
                navBarSnapshot.availableChoices.length === 0 && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-1/2 top-14 z-35 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/20 bg-[#0b101b]/90 px-4 py-2 text-xs text-white shadow-2xl backdrop-blur-md"
                  >
                    {onGoNextChapter ? (
                      <Button
                        variant="plate"
                        size="sm"
                        onClick={onGoNextChapter}
                      >
                        {nextChapterTitle ??
                          (isEn ? "Next Chapter" : "Следующая глава")}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    ) : (
                      <EndingBanner
                        isEnding={snapshot.isEnding}
                        totalEndingsCount={totalEndingsCount}
                        discoveredEndingsCount={discoveredEndingsCount}
                        onRestart={onRestart}
                      />
                    )}
                  </div>
                )}
            </>
          )}

          {primaryNovel && !vnBoxHidden && (
            <motion.div
              key={`novel-line-${snapshot.currentNodeId}-${safeNovelIdx}`}
              initial={settings.reducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
            >
              <StyledNovelDialogueBox
                speaker={primaryNovel.content.speaker}
                fallbackTitle={snapshot.title}
                text={fullNovelText.slice(0, typedChars)}
                isTyping={isTyping}
                canAdvance={
                  hasMoreNovelLines ||
                  ((snapshot.canAdvanceNext || Boolean(onGoNextChapter)) &&
                    snapshot.availableChoices.length === 0)
                }
                stepLabel={
                  novelDialogues.length > 1
                    ? `${safeNovelIdx + 1} / ${novelDialogues.length}`
                    : undefined
                }
                theme={effectiveDialogueTheme}
                speakerColorOverride={activeSpeakerChar?.color}
                baseFontSize={settings.fontSize}
                onClick={handleSceneAdvance}
              />
            </motion.div>
          )}
        </motion.div>
      </AnimatePresence>

      {!landscapeFullscreen && (
        <>
          <div className="border border-[var(--koma-border)] bg-[var(--koma-surface)] p-4 sm:p-5 space-y-4">
            {snapshot.kind === "puzzle" &&
              snapshot.puzzle &&
              !hasMoreNovelLines && (
                <PuzzleSolverCard
                  key={`puz-${snapshot.currentNodeId}`}
                  puzzle={snapshot.puzzle}
                  foundClueIds={foundClueIds}
                  hasFailureEdge={Boolean(snapshot.hasPuzzleFailureEdge)}
                  onResolve={(passed) => onResolvePuzzle?.(passed)}
                />
              )}

            <ChoiceAndNavBar
              snapshot={navBarSnapshot}
              totalEndingsCount={totalEndingsCount}
              discoveredEndingsCount={discoveredEndingsCount}
              nextChapterTitle={nextChapterTitle}
              onGoNextChapter={onGoNextChapter}
              onAdvanceNext={handleSceneAdvance}
              onChoose={onChoose}
              onStepBack={handleSceneStepBack}
              onRestart={onRestart}
            />
          </div>

          {!embedded &&
            hasAfterword &&
            !hasMoreNovelLines &&
            !snapshot.canAdvanceNext &&
            snapshot.availableChoices.length === 0 && (
              <AuthorAfterwordCard
                title={afterwordTitle}
                text={afterwordText}
                imageUrl={afterwordImageUrl}
                authorName={authorName}
                authorUsername={authorUsername}
              />
            )}
        </>
      )}
    </div>
  );
}

function SceneSpriteActor({
  sprite,
  orderIdx,
  characters,
  activeSpeakerLower,
  activeSpeakerEmotion,
  isTypingLine = false,
  animTime,
  reducedMotion,
}: {
  sprite: SceneSprite;
  orderIdx: number;
  characters?: CharacterDef[];
  activeSpeakerLower?: string;
  activeSpeakerEmotion?: string;
  isTypingLine?: boolean;
  animTime: number;
  reducedMotion: boolean;
}) {
  const isSpeaking =
    Boolean(activeSpeakerLower) &&
    sprite.characterName.trim().toLowerCase() === activeSpeakerLower;
  const dim = Boolean(activeSpeakerLower) && !isSpeaking;

  const pose = interpolateKeyframes(
    sprite.keyframes,
    getBaseSpritePose(sprite),
    animTime,
  );
  const visualUrl = resolveSpriteVisualUrl(
    sprite,
    characters,
    activeSpeakerLower,
    activeSpeakerEmotion,
  );
  const flipFactor = sprite.flipX ? -1 : 1;

  // Smooth crossfade between previous and new emotion PNG when emotion changes
  const [prevUrl, setPrevUrl] = useState<string | null>(null);
  const lastUrlRef = useRef(visualUrl);
  useEffect(() => {
    if (lastUrlRef.current !== visualUrl) {
      setPrevUrl(lastUrlRef.current);
      lastUrlRef.current = visualUrl;
      const tid = window.setTimeout(() => setPrevUrl(null), 240);
      return () => window.clearTimeout(tid);
    }
  }, [visualUrl]);

  const motionAnim = useMemo(() => {
    if (reducedMotion || (sprite.keyframes && sprite.keyframes.length > 0)) {
      return {};
    }
    if (
      isSpeaking &&
      isTypingLine &&
      (!sprite.motion || sprite.motion === "idleBreathing")
    ) {
      return {
        animate: { y: [0, -2.5, 0], scale: [1, 1.008, 1] },
        transition: {
          duration: 0.28,
          repeat: Infinity,
          ease: "easeInOut" as const,
        },
      };
    }
    return getSpriteMotionPresetProps(sprite.motion);
  }, [reducedMotion, sprite.motion, sprite.keyframes, isSpeaking, isTypingLine]);

  const filterClass = dim
    ? "brightness-[0.65]"
    : isSpeaking
      ? "brightness-105 drop-shadow-[0_12px_26px_rgba(0,0,0,0.68)]"
      : "";

  return (
    <div
      style={{
        left: `${(pose.x * 100).toFixed(2)}%`,
        bottom: `${((1 - pose.y) * 100).toFixed(2)}%`,
        zIndex: sprite.foreground ? 22 : 10 + (sprite.zOrder ?? orderIdx),
        opacity: pose.opacity,
        transform: `translateX(-50%) scale(${(pose.scale * flipFactor).toFixed(3)}, ${pose.scale.toFixed(3)}) rotate(${pose.rotation.toFixed(1)}deg)`,
        transformOrigin: "bottom center",
      }}
      className="pointer-events-none absolute h-[84%] w-max"
    >
      <motion.div {...motionAnim} className="relative h-full w-max">
        {prevUrl && !reducedMotion && (
          <motion.img
            key={`prev-${prevUrl}`}
            src={prevUrl}
            alt=""
            initial={{ opacity: 1 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: "easeOut" }}
            className={`pointer-events-none absolute inset-0 h-full w-auto max-w-none object-contain object-bottom ${filterClass}`}
          />
        )}
        <motion.img
          key={`curr-${visualUrl}`}
          src={visualUrl}
          alt={sprite.characterName}
          initial={prevUrl && !reducedMotion ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.22, ease: "easeOut" }}
          className={`h-full w-auto max-w-none object-contain object-bottom transition-[filter] duration-300 ${filterClass}`}
        />
      </motion.div>
    </div>
  );
}

function ReadingStyleQuickBar({
  active,
  defaultMode = "ltr",
  onSelect,
}: {
  active: DirectionOverride;
  defaultMode?: "ltr" | "rtl";
  onSelect: (mode: DirectionOverride) => void;
}) {
  const isEn = useLocaleStore((s) => s.locale) === "en";
  const effectiveActive: DirectionOverride =
    active === "auto" ? defaultMode : active;

  const modes: Array<{ id: DirectionOverride; label: string }> = [
    { id: "rtl", label: isEn ? "← Manga (RTL)" : "← Манга (RTL)" },
    { id: "ltr", label: isEn ? "Left to Right →" : "Слева направо →" },
    { id: "scroll", label: isEn ? "↓ Webtoon Strip" : "↓ Лента" },
  ];

  return (
    <div className="inline-flex items-center rounded-md border border-[var(--koma-border)] bg-[var(--koma-surface)] p-0.5">
      {modes.map((m) => (
        <button
          key={m.id}
          type="button"
          onClick={() => onSelect(m.id === defaultMode ? "auto" : m.id)}
          className={`rounded px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors ${
            effectiveActive === m.id
              ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
              : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
          }`}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

function EmptyDraftPageCard({
  studioUrl,
  title,
}: {
  studioUrl?: string;
  title: string;
}) {
  const isEn = useLocaleStore((s) => s.locale) === "en";
  return (
    <div className="aspect-[4/3] sm:aspect-[16/10] min-w-[280px] flex flex-col items-center justify-center gap-3 p-8 text-center koma-editorial-grid bg-[var(--koma-surface)]">
      <div className="font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[var(--koma-text-muted)]">
        {isEn ? "SCENE DRAFT" : "ЧЕРНОВИК СЦЕНЫ"} · {title}
      </div>
      <div className="max-w-sm text-xs text-[var(--koma-text-muted)] leading-relaxed">
        {isEn
          ? "No page or illustration has been uploaded for this frame yet. You can batch-upload finished pages directly in the Studio without adding text."
          : "Для этого кадра ещё не загружена страница или иллюстрация. Вы можете загрузить готовые нарисованные фреймы пачкой в конструкторе без добавления текста."}
      </div>
      {studioUrl && (
        <Link to={studioUrl}>
          <Button variant="plate" size="sm">
            <GitBranch className="h-3.5 w-3.5" />
            {isEn
              ? "Open Studio & Upload Pages"
              : "Открыть студию и загрузить страницы"}
          </Button>
        </Link>
      )}
    </div>
  );
}

function DialogueOverlay({
  layer,
  characters,
  customFontUrl,
  fontSize,
}: {
  layer: Layer & { content: Extract<Layer["content"], { type: "dialogue" }> };
  characters?: CharacterDef[];
  customFontUrl?: string;
  fontSize: number;
}) {
  const { speaker, text, style, anchorX, anchorY, bubbleStyle } = layer.content;
  const matchedChar = findCharacterDef(characters, undefined, speaker);

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.94, y: 6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      style={{
        left: `${Math.round(anchorX * 100)}%`,
        top: `${Math.round(anchorY * 100)}%`,
        maxWidth: `${bubbleStyle?.maxWidthPct ?? 76}%`,
      }}
      className="koma-gpu-layer pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2"
    >
      <StyledSpeechBubbleContent
        speaker={speaker}
        speakerColor={matchedChar?.color}
        text={text}
        dialogueStyle={style}
        bubbleStyle={bubbleStyle}
        customFontUrl={customFontUrl}
        fontSize={Math.max(12, fontSize - 2)}
      />
    </motion.div>
  );
}

function EndingBanner({
  isEnding,
  totalEndingsCount,
  discoveredEndingsCount,
  onRestart,
}: {
  isEnding: boolean;
  totalEndingsCount: number;
  discoveredEndingsCount: number;
  onRestart?: () => void;
}) {
  const isEn = useLocaleStore((s) => s.locale) === "en";
  if (!isEnding) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="bg-[var(--koma-ink-plate)] px-3 py-1 font-graphic text-[11px] font-bold uppercase tracking-wider text-[var(--koma-ink-plate-fg)]">
        {isEn ? "Ending Unlocked" : "Финал открыт"}
        {totalEndingsCount > 1
          ? isEn
            ? ` · ${Math.max(1, discoveredEndingsCount)} of ${totalEndingsCount}`
            : ` · ${Math.max(1, discoveredEndingsCount)} из ${totalEndingsCount}`
          : ""}
      </span>
      {onRestart && (
        <Button size="sm" variant="outline" onClick={onRestart}>
          <RotateCcw className="h-3.5 w-3.5" />
          {isEn ? "Start Over" : "Начать сначала"}
        </Button>
      )}
    </div>
  );
}

function PuzzleSolverCard({
  puzzle,
  foundClueIds,
  hasFailureEdge,
  onResolve,
}: {
  puzzle: ScenePuzzle;
  foundClueIds: string[];
  hasFailureEdge: boolean;
  onResolve: (passed: boolean) => void;
}) {
  const isEn = useLocaleStore((s) => s.locale) === "en";
  const [inputVal, setInputVal] = useState("");
  const [seqSteps, setSeqSteps] = useState<string[]>([]);
  const [attemptsUsed, setAttemptsUsed] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "err" | "ok";
    text: string;
  } | null>(null);

  const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const hasLimit = puzzle.maxAttempts > 0 && puzzle.kind !== "spotClue";
  const remainingAttempts = hasLimit
    ? Math.max(0, puzzle.maxAttempts - attemptsUsed)
    : Infinity;
  const isExhausted = hasLimit && remainingAttempts === 0;

  const registerWrongAttempt = (customMsg?: string) => {
    const nextUsed = attemptsUsed + 1;
    setAttemptsUsed(nextUsed);
    setShowHint(true);
    const nextRemaining = Math.max(0, puzzle.maxAttempts - nextUsed);

    if (puzzle.maxAttempts > 0 && nextRemaining === 0) {
      if (hasFailureEdge) {
        setFeedback({
          kind: "err",
          text: isEn
            ? "Out of attempts (0) — branching to failure path!"
            : "Попытки исчерпаны (0) — переход по ветке провала!",
        });
        window.setTimeout(() => onResolve(false), 480);
      } else {
        setFeedback({
          kind: "err",
          text: isEn
            ? `${customMsg ?? "Wrong answer"} · Out of attempts (0 left)`
            : `${customMsg ?? "Неверный ответ"} · Попытки исчерпаны (осталось: 0)`,
        });
      }
      return;
    }

    const leftText =
      puzzle.maxAttempts > 0
        ? isEn
          ? ` (attempts left: ${nextRemaining})`
          : ` (осталось попыток: ${nextRemaining})`
        : "";
    setFeedback({
      kind: "err",
      text: `${customMsg ?? (isEn ? "Wrong combination" : "Неверная комбинация")}${leftText}`,
    });
  };

  const resetAttempts = () => {
    setAttemptsUsed(0);
    setInputVal("");
    setSeqSteps([]);
    setFeedback(null);
  };

  const targetSeq = (puzzle.solution || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const seqOptions =
    (puzzle.options ?? []).length > 0
      ? puzzle.options!
      : isEn
        ? ["Moon", "Sun", "Star", "Shadow"]
        : ["Луна", "Солнце", "Звезда", "Тень"];

  return (
    <div className="rounded-xl border border-fuchsia-500/45 bg-[var(--koma-bg)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-fuchsia-500/20 text-fuchsia-300">
            {puzzle.kind === "spotClue" ? (
              <Search className="h-3.5 w-3.5" />
            ) : (
              <Puzzle className="h-3.5 w-3.5" />
            )}
          </span>
          <span className="font-display text-base sm:text-lg font-bold">
            {puzzle.prompt || (isEn ? "Solve the puzzle" : "Разгадайте загадку")}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          {hasLimit && (
            <span
              className={`rounded border px-2 py-0.5 font-mono-tech text-[11px] font-bold ${
                isExhausted
                  ? "border-rose-500/50 bg-rose-500/15 text-rose-300"
                  : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)]"
              }`}
            >
              {isEn ? "Attempts" : "Попытки"}: {remainingAttempts} /{" "}
              {puzzle.maxAttempts}
            </span>
          )}
          {puzzle.hint && !showHint && (
            <button
              type="button"
              onClick={() => setShowHint(true)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-fuchsia-300 hover:underline cursor-pointer"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              {isEn ? "Hint" : "Подсказка"}
            </button>
          )}
        </div>
      </div>

      {puzzle.kind === "keypad" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (isExhausted || !inputVal.trim()) return;
            if (normalize(inputVal) === normalize(puzzle.solution)) {
              setFeedback({
                kind: "ok",
                text: isEn ? "Code accepted!" : "Код принят!",
              });
              window.setTimeout(() => onResolve(true), 240);
            } else {
              registerWrongAttempt(
                isEn ? "Wrong code or word" : "Неверный код или слово",
              );
              setInputVal("");
            }
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            type="text"
            disabled={isExhausted}
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            placeholder={
              isExhausted
                ? isEn
                  ? "Attempt limit reached"
                  : "Лимит попыток исчерпан"
                : isEn
                  ? "Enter code or answer..."
                  : "Введите код или ответ..."
            }
            className="h-10 min-w-[180px] flex-1 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-3.5 font-mono-tech text-sm font-bold tracking-wider focus:border-fuchsia-400 focus:outline-none disabled:opacity-45"
          />
          {isExhausted && !hasFailureEdge ? (
            <Button type="button" variant="secondary" onClick={resetAttempts}>
              <RotateCcw className="h-3.5 w-3.5" />
              {isEn ? "Try Again" : "Попробовать заново"}
            </Button>
          ) : (
            <Button type="submit" variant="plate" disabled={isExhausted}>
              {isEn ? "Check" : "Проверить"}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}
        </form>
      )}

      {puzzle.kind === "sequence" && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5 min-h-[28px]">
            {Array.from({ length: Math.max(1, targetSeq.length) }).map(
              (_, i) => (
                <span
                  key={i}
                  className={`inline-flex h-7 min-w-[64px] items-center justify-center rounded border px-2 text-xs font-bold ${
                    seqSteps[i]
                      ? "border-fuchsia-400 bg-fuchsia-500/20 text-fuchsia-200"
                      : "border-dashed border-[var(--koma-border-strong)] text-[var(--koma-text-muted)]"
                  }`}
                >
                  {seqSteps[i] ?? `#${i + 1}`}
                </span>
              ),
            )}
            {seqSteps.length > 0 && (
              <button
                type="button"
                onClick={() => setSeqSteps([])}
                className="ml-1 text-xs text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
              >
                {isEn ? "Reset" : "Сбросить"}
              </button>
            )}
          </div>

          {isExhausted && !hasFailureEdge ? (
            <div>
              <Button type="button" variant="secondary" size="sm" onClick={resetAttempts}>
                <RotateCcw className="h-3.5 w-3.5" />
                {isEn ? "Try Again" : "Попробовать заново"}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {seqOptions.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  disabled={isExhausted}
                  onClick={() => {
                    if (isExhausted) return;
                    const next = [...seqSteps, opt];
                    if (next.length >= Math.max(1, targetSeq.length)) {
                      const matched =
                        next.length === targetSeq.length &&
                        next.every(
                          (v, idx) => normalize(v) === normalize(targetSeq[idx]),
                        );
                      if (matched) {
                        setSeqSteps(next);
                        setFeedback({
                          kind: "ok",
                          text: isEn
                            ? "Sequence matched!"
                            : "Комбинация совпала!",
                        });
                        window.setTimeout(() => onResolve(true), 260);
                      } else {
                        setSeqSteps([]);
                        registerWrongAttempt(
                          isEn
                            ? "Runes faded — wrong sequence"
                            : "Руны погасли — неверный порядок",
                        );
                      }
                    } else {
                      setSeqSteps(next);
                      setFeedback(null);
                    }
                  }}
                  className="rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-3.5 py-2 text-xs font-bold transition-colors hover:border-fuchsia-400 hover:bg-fuchsia-500/15 disabled:opacity-40 cursor-pointer"
                >
                  {opt}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {puzzle.kind === "spotClue" && (
        <div className="flex items-center justify-between gap-2 text-xs text-[var(--koma-text-muted)]">
          <span>
            {isEn
              ? "Inspect the illustration above and click suspicious details in the scene."
              : "Осмотрите иллюстрацию выше и нажмите на подозрительные детали в кадре."}
          </span>
          <span className="shrink-0 rounded bg-fuchsia-500/15 px-2.5 py-1 font-mono-tech font-bold text-fuchsia-300">
            {isEn ? "Found" : "Найдено"}: {foundClueIds.length} /{" "}
            {(puzzle.clues ?? []).length}
          </span>
        </div>
      )}

      {showHint && puzzle.hint && (
        <div className="rounded-lg border border-fuchsia-500/30 bg-fuchsia-500/10 px-3 py-2 text-xs text-fuchsia-200">
          <strong>{isEn ? "Hint:" : "Подсказка:"}</strong> {puzzle.hint}
        </div>
      )}

      {feedback && (
        <div
          className={`text-xs font-semibold ${
            feedback.kind === "ok" ? "text-emerald-400" : "text-rose-400"
          }`}
        >
          {feedback.text}
        </div>
      )}
    </div>
  );
}

function ChoiceAndNavBar({
  snapshot,
  totalEndingsCount,
  discoveredEndingsCount,
  nextChapterTitle,
  onGoNextChapter,
  onAdvanceNext,
  onChoose,
  onStepBack,
  onRestart,
  hideAdvance = false,
}: {
  snapshot: RuntimeSnapshot;
  totalEndingsCount: number;
  discoveredEndingsCount: number;
  nextChapterTitle?: string;
  onGoNextChapter?: () => void;
  onAdvanceNext: () => void;
  onChoose: (edgeId: string) => void;
  onStepBack: () => void;
  onRestart?: () => void;
  hideAdvance?: boolean;
}) {
  const isEn = useLocaleStore((s) => s.locale) === "en";
  const hasAnyHotspots = snapshot.availableChoices.some((c) => Boolean(c.hotspot));

  return (
    <div className="space-y-4">
      {snapshot.availableChoices.length > 0 && (
        <div className="space-y-2">
          <div className="font-mono-tech text-[10px] uppercase tracking-[0.2em] text-[var(--koma-text-muted)]">
            {hasAnyHotspots
              ? isEn
                ? `Click directly on an object in the scene or choose (1–${Math.min(4, snapshot.availableChoices.length)})`
                : `Нажмите прямо на объект в кадре или выберите (1–${Math.min(4, snapshot.availableChoices.length)})`
              : isEn
                ? `Choose an action (keys 1–${Math.min(4, snapshot.availableChoices.length)})`
                : `Выберите действие (клавиши 1–${Math.min(4, snapshot.availableChoices.length)})`}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {snapshot.availableChoices.map((choice, idx) => (
              <motion.button
                key={choice.edgeId}
                type="button"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: idx * 0.05 }}
                onClick={() => onChoose(choice.edgeId)}
                className="group flex items-start gap-3 border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] p-3.5 text-left transition-colors hover:border-[var(--koma-accent)] hover:bg-[var(--koma-accent)] hover:text-white cursor-pointer"
              >
                <span className="bg-[var(--koma-ink-plate)] px-2 py-0.5 font-graphic text-[11px] font-bold text-[var(--koma-ink-plate-fg)] group-hover:bg-white group-hover:text-[#0a0e14]">
                  {idx + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold leading-snug">
                    {choice.label}
                  </div>
                  {choice.hint && (
                    <div className="mt-1 text-xs text-[var(--koma-text-muted)] group-hover:text-white/85">
                      {choice.hint}
                    </div>
                  )}
                </div>
              </motion.button>
            ))}
          </div>
        </div>
      )}

      {!hideAdvance && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            {snapshot.canStepBack && (
              <Button size="sm" variant="outline" onClick={onStepBack}>
                <ArrowLeft className="h-3.5 w-3.5" />
                {isEn ? "Back" : "Назад"}
              </Button>
            )}
          </div>

          <div className="ml-auto">
            {snapshot.canAdvanceNext && snapshot.availableChoices.length === 0 ? (
              <Button variant="plate" size="sm" onClick={onAdvanceNext}>
                {isEn ? "Next" : "Далее"}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            ) : snapshot.availableChoices.length === 0 && onGoNextChapter ? (
              <Button variant="plate" size="sm" onClick={onGoNextChapter}>
                {nextChapterTitle
                  ? isEn
                    ? `Next Chapter: ${nextChapterTitle}`
                    : `След. глава: ${nextChapterTitle}`
                  : isEn
                    ? "Next Chapter"
                    : "Следующая глава"}
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            ) : (
              <EndingBanner
                isEnding={snapshot.isEnding}
                totalEndingsCount={totalEndingsCount}
                discoveredEndingsCount={discoveredEndingsCount}
                onRestart={onRestart}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AnimatedStripLoop({ url, alt }: { url: string; alt: string }) {
  const clean = url.split("?")[0].toLowerCase();
  const isVideo = clean.endsWith(".mp4") || clean.endsWith(".webm");
  if (isVideo) {
    return (
      <video
        src={url}
        autoPlay
        loop
        muted
        playsInline
        draggable={false}
        className="block w-full select-none"
      />
    );
  }
  return (
    <img
      src={url}
      alt={alt}
      draggable={false}
      className="block w-full select-none"
    />
  );
}

function AuthorAfterwordCard({
  title,
  text,
  imageUrl,
  authorName,
  authorUsername,
}: {
  title?: string;
  text?: string;
  imageUrl?: string;
  authorName?: string;
  authorUsername?: string;
}) {
  const isEn = useLocaleStore((s) => s.locale) === "en";
  return (
    <div className="rounded-2xl border border-[var(--koma-accent)]/35 bg-[var(--koma-surface)] p-4 sm:p-5 space-y-3 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-mono-tech text-[10px] font-bold uppercase tracking-widest text-[var(--koma-accent)]">
            {isEn ? "CREATOR AFTERWORD" : "ПОСЛЕСЛОВИЕ АВТОРА"}
          </div>
          <h3 className="font-display text-lg sm:text-xl font-bold text-[var(--koma-text)]">
            {title?.trim() ||
              (isEn ? "Thanks for reading!" : "Спасибо за чтение главы!")}
          </h3>
        </div>
        {authorUsername && (
          <Link
            to={`/profile/${authorUsername}`}
            className="rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--koma-text)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-accent)]"
          >
            {authorName ? `${authorName} (@${authorUsername})` : `@${authorUsername}`}
          </Link>
        )}
      </div>

      {imageUrl && (
        <div className="overflow-hidden rounded-xl border border-[var(--koma-border)] bg-black/20">
          <img
            src={imageUrl}
            alt={title || "Afterword"}
            draggable={false}
            className="max-h-[420px] w-full object-contain select-none"
          />
        </div>
      )}

      {text?.trim() && (
        <p className="whitespace-pre-line text-xs sm:text-sm leading-relaxed text-[var(--koma-text)]/90">
          {text}
        </p>
      )}
    </div>
  );
}
