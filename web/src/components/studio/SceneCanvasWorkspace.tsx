import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CopyPlus,
  Diamond,
  FileText,
  FlipHorizontal2,
  Layers,
  Magnet,
  Music,
  Palette,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Sparkles,
  Square,
  Trash2,
  Video,
  VolumeX,
} from "lucide-react";
import { CoverThumbnail, pickBestUrl } from "@/components/TiledArtwork";
import { Button } from "@/components/ui/Button";
import { readerAudio } from "@/lib/readerAudio";
import {
  DEFAULT_CAMERA_POSE,
  findCharacterDef,
  formatEmotionLabel,
  getBaseSpritePose,
  getMaxTimelineDuration,
  interpolateKeyframes,
  resolveSpriteVisualUrl,
  StyledNovelDialogueBox,
  StyledSpeechBubbleContent,
} from "@/lib/stageRenderer";
import { useStudioLocale } from "@/lib/studioI18n";
import type {
  AudioChannel,
  CharacterDef,
  DialogueBoxTheme,
  DialogueStyle,
  GuidedFrameRect,
  HotspotRect,
  Layer,
  PuzzleClueRect,
  RenderMode,
  SceneEffect,
  SceneNode,
  SceneSprite,
  SpriteKeyframe,
  StoryEdge,
} from "@/types/koma";

interface SceneCanvasWorkspaceProps {
  node: SceneNode;
  renderMode: RenderMode;
  nodeIndex: number;
  totalNodes: number;
  outgoingEdges: StoryEdge[];
  characters: CharacterDef[];
  dialogueTheme?: DialogueBoxTheme;
  onChangeNode: (next: SceneNode) => void;
  onUpdateEdge: (edge: StoryEdge) => void;
  onUploadAudioDirect?: (file: File, channel: AudioChannel) => void;
  onBackToGraph: () => void;
  onSelectAdjacentNode: (delta: -1 | 1) => void;
  onContinueScene: () => void;
  onPlayFromHere: () => void;
  onOpenDialogueStyle: () => void;
  onOpenBatchScript: () => void;
}

type StageDragState =
  | {
      kind: "sprite-move";
      spriteId: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
    }
  | {
      kind: "sprite-scale";
      spriteId: string;
      startClientY: number;
      origScale: number;
    }
  | { kind: "dialogue"; layerId: string }
  | { kind: "hotspot"; edgeId: string; w: number; h: number }
  | { kind: "frame"; frameId: string; w: number; h: number }
  | { kind: "clue"; clueId: string; w: number; h: number }
  | {
      kind: "audio-trim";
      layerId: string;
      edge: "start" | "end";
    };

const SNAP_POINTS_X = [0.3333, 0.5, 0.6667];
const SNAP_POINTS_Y = [0.3333, 0.5, 0.6667, 1.0];
const SNAP_THRESHOLD = 0.016;

const EASING_PRESETS = [
  { value: "easeOut", ru: "Плавный выход (Ease Out)", en: "Ease Out" },
  { value: "easeInOut", ru: "Плавно туда-сюда (Ease In-Out)", en: "Ease In-Out" },
  { value: "easeIn", ru: "Разгон (Ease In)", en: "Ease In" },
  { value: "linear", ru: "Линейно (Linear)", en: "Linear" },
  { value: "spring", ru: "Пружина (Spring)", en: "Spring / Bounce" },
  {
    value: "cubic-bezier(0.34, 1.56, 0.64, 1)",
    ru: "Своя кривая Безье...",
    en: "Custom Cubic Bezier...",
  },
] as const;

export function SceneCanvasWorkspace({
  node,
  renderMode,
  nodeIndex,
  totalNodes,
  outgoingEdges,
  characters,
  dialogueTheme,
  onChangeNode,
  onUpdateEdge,
  onUploadAudioDirect,
  onBackToGraph,
  onSelectAdjacentNode,
  onContinueScene,
  onPlayFromHere,
  onOpenDialogueStyle,
  onOpenBatchScript,
}: SceneCanvasWorkspaceProps) {
  const { tr, locale } = useStudioLocale();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const rulerRef = useRef<HTMLDivElement | null>(null);

  const [selectedSpriteId, setSelectedSpriteId] = useState<string | null>(null);
  const [selectedAudioCh, setSelectedAudioCh] = useState<AudioChannel | null>(
    null,
  );
  const [activeDlgIdx, setActiveDlgIdx] = useState(0);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapGuideX, setSnapGuideX] = useState<number | null>(null);
  const [snapGuideY, setSnapGuideY] = useState<number | null>(null);
  const [dragState, setDragState] = useState<StageDragState | null>(null);

  // Adobe-Style Multi-Track Timeline State
  const [timelineTarget, setTimelineTarget] = useState<string>("camera");
  const [timelineSpanSec, setTimelineSpanSec] = useState<5 | 10 | 20>(5);
  const [timelineOpen, setTimelineOpen] = useState(true);
  const [playhead, setPlayhead] = useState(0);
  const [isPlayingAnim, setIsPlayingAnim] = useState(false);
  const [previewRunId, setPreviewRunId] = useState(0);
  const [scrubbingRuler, setScrubbingRuler] = useState(false);

  // Reset per-node transient state when switching scene
  useEffect(() => {
    readerAudio.stopAmbient();
    readerAudio.stopStudioPreview();
    setActiveDlgIdx(0);
    setPlayhead(0);
    setIsPlayingAnim(false);
    setSelectedAudioCh(null);
    const firstSprite = node.sprites?.[0]?.id ?? null;
    setSelectedSpriteId(firstSprite);
    setTimelineTarget(firstSprite ?? "camera");
  }, [node.id]);

  useEffect(() => {
    return () => {
      readerAudio.stopAmbient();
      readerAudio.stopStudioPreview();
    };
  }, []);

  const audioLayers = useMemo(
    () =>
      node.layers.filter(
        (
          l,
        ): l is Layer & {
          content: Extract<Layer["content"], { type: "audio" }>;
        } => l.content.type === "audio",
      ),
    [node.layers],
  );

  const maxSceneTimelineSec = useMemo(() => {
    const kfMax = getMaxTimelineDuration(node.sprites, node.cameraKeyframes);
    let audMax = 0;
    for (const al of audioLayers) {
      if ((al.content.endSec ?? 0) > audMax) audMax = al.content.endSec!;
      if ((al.content.startSec ?? 0) + 1.5 > audMax) {
        audMax = (al.content.startSec ?? 0) + 1.5;
      }
    }
    return Math.max(2.2, Math.min(timelineSpanSec, Math.max(kfMax, audMax, 2.5)));
  }, [node.sprites, node.cameraKeyframes, audioLayers, timelineSpanSec]);

  // Start / Stop True Production Preview (resets to 0.0s, triggers entrance motions + audio + typewriter!)
  const toggleProdPlayback = useCallback(() => {
    setIsPlayingAnim((currentlyPlaying) => {
      if (currentlyPlaying) {
        readerAudio.stopAmbient();
        return false;
      }
      setPlayhead(0);
      setPreviewRunId((r) => r + 1);
      readerAudio.clearSceneScheduleTimers();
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
      return true;
    });
  }, [audioLayers]);

  // Spacebar shortcut -> Play / Stop production scene preview from 0.0s!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === "Space" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        toggleProdPlayback();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleProdPlayback]);

  // 60fps Keyframe & Timeline Playback Loop (always starts cleanly from 0.0s)
  useEffect(() => {
    if (!isPlayingAnim) return;
    let rafId = 0;
    const t0 = performance.now();

    const tick = (now: number) => {
      const elapsed = (now - t0) / 1000;
      if (elapsed >= maxSceneTimelineSec) {
        setPlayhead(Math.round(maxSceneTimelineSec * 100) / 100);
        setIsPlayingAnim(false);
        readerAudio.stopAmbient();
        return;
      }
      setPlayhead(Math.round(elapsed * 100) / 100);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlayingAnim, maxSceneTimelineSec, previewRunId]);

  const artLayer = node.layers.find((l) => l.content.type === "tiledImage");
  const artTile =
    artLayer?.content.type === "tiledImage"
      ? artLayer.content.tiles[0]
      : undefined;
  const artUrl = artTile ? pickBestUrl(artTile, 1600) : undefined;

  const dialogues = useMemo(
    () =>
      node.layers.filter(
        (
          l,
        ): l is Layer & {
          content: Extract<Layer["content"], { type: "dialogue" }>;
        } => l.content.type === "dialogue",
      ),
    [node.layers],
  );

  const safeDlgIdx =
    dialogues.length === 0
      ? 0
      : Math.min(activeDlgIdx, Math.max(0, dialogues.length - 1));
  const activeDialogueLayer = dialogues[safeDlgIdx];
  const activeSpeakerLower = activeDialogueLayer?.content.speaker
    ?.trim()
    .toLowerCase();
  const activeSpeakerEmotion = activeDialogueLayer?.content.speakerEmotion;
  const activeSpeakerChar = findCharacterDef(
    characters,
    undefined,
    activeDialogueLayer?.content.speaker,
  );

  // Typewriter reveal during live `▶ Проиграть`
  const fullActiveText = activeDialogueLayer?.content.text ?? "";
  const displayedDialogueText = useMemo(() => {
    if (!isPlayingAnim) return fullActiveText;
    const cps = activeDialogueLayer?.content.typingSpeedCps ?? 48;
    const count = Math.min(fullActiveText.length, Math.floor(playhead * cps));
    return fullActiveText.slice(0, count);
  }, [isPlayingAnim, fullActiveText, activeDialogueLayer, playhead]);

  const sortedSprites = useMemo(() => {
    return [...(node.sprites ?? [])]
      .map((sp, idx) => ({ sp, origIdx: idx }))
      .sort(
        (a, b) => (a.sp.zOrder ?? a.origIdx) - (b.sp.zOrder ?? b.origIdx),
      )
      .map((x) => x.sp);
  }, [node.sprites]);

  const selectedSprite = (node.sprites ?? []).find(
    (s) => s.id === selectedSpriteId,
  );
  const selectedSpriteChar = selectedSprite
    ? findCharacterDef(
        characters,
        selectedSprite.characterId,
        selectedSprite.characterName,
      )
    : undefined;

  const hotspotEdges = outgoingEdges.filter(
    (e) => e.trigger.type === "choice" && e.hotspot,
  );

  const cameraPose = interpolateKeyframes(
    node.cameraKeyframes,
    DEFAULT_CAMERA_POSE,
    playhead,
  );

  const snapCoord = (
    raw: number,
    points: number[],
  ): { val: number; snappedTo: number | null } => {
    if (!snapEnabled) return { val: raw, snappedTo: null };
    for (const p of points) {
      if (Math.abs(raw - p) <= SNAP_THRESHOLD) {
        return { val: p, snappedTo: p };
      }
    }
    return { val: raw, snappedTo: null };
  };

  const updateSpriteById = (
    spriteId: string,
    updater: (sp: SceneSprite) => SceneSprite,
  ) => {
    onChangeNode({
      ...node,
      sprites: (node.sprites ?? []).map((s) =>
        s.id === spriteId ? updater(s) : s,
      ),
    });
  };

  /**
   * Smart Pose & Keyframe Updater:
   * - At `playhead <= 0.05s`: updates the sprite's base pose `(x, y, scale, rotation, opacity)` (and any `0.0s` keyframe).
   * - At `playhead > 0.05s`: automatically preserves a `0.0s` start keyframe from the base pose and inserts/updates a keyframe at `playhead`!
   */
  const applySpritePoseEdit = (
    spriteId: string,
    patch: Partial<{
      x: number;
      y: number;
      scale: number;
      rotation: number;
      opacity: number;
    }>,
  ) => {
    updateSpriteById(spriteId, (sp) => {
      const basePose = getBaseSpritePose(sp);
      const tRounded = Math.round(playhead * 10) / 10;

      if (tRounded <= 0.05) {
        const nextSp: SceneSprite = { ...sp, ...patch };
        if (sp.keyframes && sp.keyframes.length > 0) {
          const nextKeys = sp.keyframes.map((k) =>
            k.time <= 0.06
              ? {
                  ...k,
                  x: patch.x ?? k.x,
                  y: patch.y ?? k.y,
                  scale: patch.scale ?? k.scale,
                  rotation: patch.rotation ?? k.rotation,
                  opacity: patch.opacity ?? k.opacity,
                }
              : k,
          );
          nextSp.keyframes = nextKeys;
        }
        return nextSp;
      }

      // Editing at t > 0.05s -> auto-create 0.0s anchor + keyframe at playhead!
      const curInterp = interpolateKeyframes(sp.keyframes, basePose, tRounded);
      let nextKeys = [...(sp.keyframes ?? [])];
      if (!nextKeys.some((k) => k.time <= 0.06)) {
        nextKeys.push({
          time: 0,
          x: basePose.x,
          y: basePose.y,
          scale: basePose.scale,
          rotation: basePose.rotation,
          opacity: basePose.opacity,
          easing: "linear",
        });
      }
      const nearIdx = nextKeys.findIndex(
        (k) => Math.abs(k.time - tRounded) <= 0.08,
      );
      const updatedKf: SpriteKeyframe = {
        time: tRounded,
        x: patch.x ?? curInterp.x,
        y: patch.y ?? curInterp.y,
        scale: patch.scale ?? curInterp.scale,
        rotation: patch.rotation ?? curInterp.rotation,
        opacity: patch.opacity ?? curInterp.opacity,
        easing: nearIdx >= 0 ? nextKeys[nearIdx].easing : "easeOut",
      };
      if (nearIdx >= 0) {
        nextKeys[nearIdx] = updatedKf;
      } else {
        nextKeys.push(updatedKf);
      }
      nextKeys = nextKeys.sort((a, b) => a.time - b.time);
      return { ...sp, keyframes: nextKeys };
    });
  };

  const handleStagePointerMove = (clientX: number, clientY: number) => {
    if (!dragState) return;

    if (dragState.kind === "audio-trim") {
      const rEl = rulerRef.current;
      if (!rEl) return;
      const rRect = rEl.getBoundingClientRect();
      const ratio = Math.max(
        0,
        Math.min(1, (clientX - rRect.left) / Math.max(1, rRect.width)),
      );
      const sec = Math.round(ratio * timelineSpanSec * 10) / 10;
      onChangeNode({
        ...node,
        layers: node.layers.map((l) => {
          if (l.id !== dragState.layerId || l.content.type !== "audio") return l;
          if (dragState.edge === "start") {
            const maxStart = (l.content.endSec ?? timelineSpanSec) - 0.2;
            return {
              ...l,
              content: {
                ...l.content,
                startSec: Math.max(0, Math.min(maxStart, sec)),
              },
            };
          }
          const minEnd = (l.content.startSec ?? 0) + 0.2;
          return {
            ...l,
            content: {
              ...l.content,
              endSec: Math.max(minEnd, sec),
            },
          };
        }),
      });
      return;
    }

    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const rx = (clientX - rect.left) / w;
    const ry = (clientY - rect.top) / h;

    if (dragState.kind === "sprite-move") {
      const dx = (clientX - dragState.startClientX) / w;
      const dy = (clientY - dragState.startClientY) / h;
      // Allow dragging partially off-stage (-0.35..1.35) so half-sprites clip cleanly at the frame border!
      const rawX = Math.max(-0.35, Math.min(1.35, dragState.origX + dx));
      const rawY = Math.max(0.15, Math.min(1.5, dragState.origY + dy));
      const sx = snapCoord(rawX, SNAP_POINTS_X);
      const sy = snapCoord(rawY, SNAP_POINTS_Y);
      setSnapGuideX(sx.snappedTo);
      setSnapGuideY(sy.snappedTo);
      applySpritePoseEdit(dragState.spriteId, {
        x: Math.round(sx.val * 1000) / 1000,
        y: Math.round(sy.val * 1000) / 1000,
      });
    } else if (dragState.kind === "sprite-scale") {
      const dy = (dragState.startClientY - clientY) / h;
      const nextScale = Math.max(
        0.2,
        Math.min(2.6, Math.round((dragState.origScale + dy * 1.8) * 100) / 100),
      );
      applySpritePoseEdit(dragState.spriteId, { scale: nextScale });
    } else if (dragState.kind === "dialogue") {
      const clampedX = Math.max(0.06, Math.min(0.94, rx));
      const clampedY = Math.max(0.06, Math.min(0.94, ry));
      const sx = snapCoord(clampedX, SNAP_POINTS_X);
      const sy = snapCoord(clampedY, [0.3333, 0.5, 0.6667]);
      setSnapGuideX(sx.snappedTo);
      setSnapGuideY(sy.snappedTo);
      onChangeNode({
        ...node,
        layers: node.layers.map((l) =>
          l.id === dragState.layerId && l.content.type === "dialogue"
            ? {
                ...l,
                content: {
                  ...l.content,
                  anchorX: Math.round(sx.val * 100) / 100,
                  anchorY: Math.round(sy.val * 100) / 100,
                },
              }
            : l,
        ),
      });
    } else if (dragState.kind === "hotspot") {
      const edge = outgoingEdges.find((e) => e.id === dragState.edgeId);
      if (!edge) return;
      const x = Math.max(
        0,
        Math.min(
          1 - dragState.w,
          Math.round((rx - dragState.w / 2) * 100) / 100,
        ),
      );
      const y = Math.max(
        0,
        Math.min(
          1 - dragState.h,
          Math.round((ry - dragState.h / 2) * 100) / 100,
        ),
      );
      const nextHs: HotspotRect = { x, y, w: dragState.w, h: dragState.h };
      onUpdateEdge({ ...edge, hotspot: nextHs });
    } else if (dragState.kind === "frame") {
      const x = Math.max(
        0,
        Math.min(
          1 - dragState.w,
          Math.round((rx - dragState.w / 2) * 100) / 100,
        ),
      );
      const y = Math.max(
        0,
        Math.min(
          1 - dragState.h,
          Math.round((ry - dragState.h / 2) * 100) / 100,
        ),
      );
      const patch: Partial<GuidedFrameRect> = { x, y };
      onChangeNode({
        ...node,
        guidedFrames: (node.guidedFrames ?? []).map((gf) =>
          gf.id === dragState.frameId ? { ...gf, ...patch } : gf,
        ),
      });
    } else if (dragState.kind === "clue" && node.puzzle) {
      const x = Math.max(
        0,
        Math.min(
          1 - dragState.w,
          Math.round((rx - dragState.w / 2) * 100) / 100,
        ),
      );
      const y = Math.max(
        0,
        Math.min(
          1 - dragState.h,
          Math.round((ry - dragState.h / 2) * 100) / 100,
        ),
      );
      const patch: Partial<PuzzleClueRect> = { x, y };
      onChangeNode({
        ...node,
        puzzle: {
          ...node.puzzle,
          clues: (node.puzzle.clues ?? []).map((c) =>
            c.id === dragState.clueId ? { ...c, ...patch } : c,
          ),
        },
      });
    }
  };

  const endStageDrag = () => {
    setDragState(null);
    setSnapGuideX(null);
    setSnapGuideY(null);
  };

  const appendDialogueLine = () => {
    const defaultStyle: DialogueStyle =
      renderMode === "visualNovel" ? "novelBox" : "speechBubble";
    const newLayer: Layer = {
      id: `dlg_${Date.now().toString(36)}`,
      zIndex: node.layers.length + 1,
      content: {
        type: "dialogue",
        speaker: activeDialogueLayer?.content.speaker ?? "",
        text: tr("Новая реплика...", "New dialogue line..."),
        style: defaultStyle,
        anchorX: 0.5,
        anchorY: renderMode === "visualNovel" ? 0.82 : 0.28,
      },
    };
    const nextDlgCount = dialogues.length + 1;
    onChangeNode({
      ...node,
      layers: [...node.layers, newLayer],
    });
    setActiveDlgIdx(nextDlgCount - 1);
  };

  // Active Keyframe Track Helpers
  const activeTrackKeyframes: SpriteKeyframe[] = useMemo(() => {
    if (timelineTarget === "camera") {
      return [...(node.cameraKeyframes ?? [])].sort((a, b) => a.time - b.time);
    }
    const sp = (node.sprites ?? []).find((s) => s.id === timelineTarget);
    return [...(sp?.keyframes ?? [])].sort((a, b) => a.time - b.time);
  }, [timelineTarget, node.cameraKeyframes, node.sprites]);

  const setActiveTrackKeyframes = (nextKeys: SpriteKeyframe[]) => {
    const sorted = [...nextKeys].sort((a, b) => a.time - b.time);
    if (timelineTarget === "camera") {
      onChangeNode({
        ...node,
        cameraKeyframes: sorted.length > 0 ? sorted : undefined,
      });
    } else {
      updateSpriteById(timelineTarget, (sp) => ({
        ...sp,
        keyframes: sorted.length > 0 ? sorted : undefined,
      }));
    }
  };

  const keyframeAtPlayhead = activeTrackKeyframes.find(
    (k) => Math.abs(k.time - playhead) <= 0.06,
  );

  const upsertKeyframeAtPlayhead = (patch?: Partial<SpriteKeyframe>) => {
    const tRounded = Math.round(playhead * 10) / 10;
    let basePose = DEFAULT_CAMERA_POSE;
    let currentPose = DEFAULT_CAMERA_POSE;
    if (timelineTarget === "camera") {
      currentPose = interpolateKeyframes(
        node.cameraKeyframes,
        DEFAULT_CAMERA_POSE,
        tRounded,
      );
    } else {
      const sp = (node.sprites ?? []).find((s) => s.id === timelineTarget);
      if (sp) {
        basePose = getBaseSpritePose(sp);
        currentPose = interpolateKeyframes(sp.keyframes, basePose, tRounded);
      }
    }

    let working = [...activeTrackKeyframes];
    // Auto-insert 0.0s start anchor if user adds their first keyframe at t > 0
    if (tRounded > 0.05 && !working.some((k) => k.time <= 0.06)) {
      working.push({
        time: 0,
        x: basePose.x,
        y: basePose.y,
        scale: basePose.scale,
        rotation: basePose.rotation,
        opacity: basePose.opacity,
        easing: "linear",
      });
    }

    const existingIdx = working.findIndex(
      (k) => Math.abs(k.time - tRounded) <= 0.06,
    );
    if (existingIdx >= 0) {
      working[existingIdx] = { ...working[existingIdx], ...patch };
    } else {
      working.push({
        time: tRounded,
        x: currentPose.x,
        y: currentPose.y,
        scale: currentPose.scale,
        rotation: currentPose.rotation,
        opacity: currentPose.opacity,
        easing: "easeOut",
        ...patch,
      });
    }
    setActiveTrackKeyframes(working);
  };

  const deleteKeyframeAtPlayhead = () => {
    if (!keyframeAtPlayhead) return;
    setActiveTrackKeyframes(
      activeTrackKeyframes.filter((k) => k !== keyframeAtPlayhead),
    );
  };

  const scrubRulerFromClientX = (clientX: number) => {
    const el = rulerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(
      0,
      Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)),
    );
    if (isPlayingAnim) {
      setIsPlayingAnim(false);
      readerAudio.stopAmbient();
    }
    setPlayhead(Math.round(ratio * timelineSpanSec * 10) / 10);
  };

  const selectedAudioLayer = selectedAudioCh
    ? audioLayers.find((l) => l.content.channel === selectedAudioCh)
    : undefined;

  const patchAudioChannel = (
    ch: AudioChannel,
    patch: Partial<Extract<Layer["content"], { type: "audio" }>>,
  ) => {
    const existing = audioLayers.find((l) => l.content.channel === ch);
    if (!existing) return;
    onChangeNode({
      ...node,
      layers: node.layers.map((l) =>
        l.id === existing.id && l.content.type === "audio"
          ? { ...l, content: { ...l.content, ...patch } }
          : l,
      ),
    });
  };

  const insertAudioCutMarker = (ch: AudioChannel, mode: "stop" | "fadeOut") => {
    const filtered = node.layers.filter(
      (l) => l.content.type !== "audio" || l.content.channel !== ch,
    );
    const cutLayer: Layer = {
      id: `aud-cut-${ch}-${Math.random().toString(36).slice(2, 5)}`,
      zIndex: 1,
      content: {
        type: "audio",
        url: "",
        channel: ch,
        volume: 0,
        crossfadeMs: mode === "stop" ? 0 : 900,
        loopTrack: false,
        action: mode,
        startSec: playhead > 0.1 ? playhead : undefined,
      },
    };
    onChangeNode({ ...node, layers: [...filtered, cutLayer] });
    setSelectedAudioCh(ch);
  };

  // Production Entrance Motion Preview Props during `isPlayingAnim`
  const stageEntranceMotion = useMemo(() => {
    if (!isPlayingAnim) return {};
    switch (node.sceneEffect) {
      case "fadeBlack":
        return {
          initial: { opacity: 0 },
          animate: { opacity: 1 },
          transition: { duration: 0.55 },
        };
      case "crossfade":
        return {
          initial: { opacity: 0.35 },
          animate: { opacity: 1 },
          transition: { duration: 0.35 },
        };
      case "zoomIn":
        return {
          initial: { scale: 1.08, opacity: 0.6 },
          animate: { scale: 1, opacity: 1 },
          transition: { duration: 0.6 },
        };
      case "zoomOut":
        return {
          initial: { scale: 0.92, opacity: 0.6 },
          animate: { scale: 1, opacity: 1 },
          transition: { duration: 0.55 },
        };
      case "screenShake":
        return {
          animate: { x: [0, -12, 12, -8, 8, -4, 4, 0] },
          transition: { duration: 0.45 },
        };
      case "slideLeft":
        return {
          initial: { x: 48, opacity: 0.5 },
          animate: { x: 0, opacity: 1 },
          transition: { duration: 0.35 },
        };
      default:
        return {};
    }
  }, [isPlayingAnim, node.sceneEffect]);

  return (
    <div
      onPointerMove={(e) => {
        if (dragState) handleStagePointerMove(e.clientX, e.clientY);
      }}
      onPointerUp={endStageDrag}
      className="flex h-full w-full flex-col overflow-hidden bg-[var(--koma-bg)] select-none"
    >
      {/* ====================================================================
          1. TOP STAGE WORKSPACE BAR (NO 9:16 MASK + AUTHOR TRANSITION PICKER)
          ==================================================================== */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 py-2 text-xs shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Button
            size="sm"
            variant="outline"
            onClick={onBackToGraph}
            className="h-7 px-2 text-[11px]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {tr("Назад к графу", "Back to Graph")}
            </span>
          </Button>

          <div className="inline-flex items-center rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)]">
            <button
              type="button"
              disabled={nodeIndex <= 0}
              onClick={() => onSelectAdjacentNode(-1)}
              title={tr("Предыдущая сцена", "Previous Scene")}
              className="p-1.5 hover:bg-[var(--koma-surface-elevated)] disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="max-w-[140px] sm:max-w-[190px] truncate px-2 font-semibold text-[11px]">
              {node.title}{" "}
              <span className="font-mono-tech text-[10px] text-[var(--koma-text-muted)]">
                #{node.id.slice(-4)}
              </span>
            </span>
            <button
              type="button"
              disabled={nodeIndex >= totalNodes - 1}
              onClick={() => onSelectAdjacentNode(1)}
              title={tr("Следующая сцена", "Next Scene")}
              className="border-l border-[var(--koma-border)] p-1.5 hover:bg-[var(--koma-surface-elevated)] disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Author Scene Transition Picker right on the Stage Header */}
          <label
            title={tr(
              "Как осуществляется переход при входе в эту сцену",
              "Transition when entering this scene",
            )}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 text-[11px]"
          >
            <Sparkles className="h-3 w-3 text-[var(--koma-accent)] shrink-0" />
            <select
              value={node.sceneEffect ?? "none"}
              onChange={(e) => {
                const v = e.target.value as SceneEffect;
                onChangeNode({
                  ...node,
                  sceneEffect: v === "none" ? undefined : v,
                });
              }}
              className="bg-transparent text-[11px] font-medium focus:outline-none cursor-pointer"
            >
              <option value="none">
                {tr("Переход: Резкий (без мигания)", "Transition: Instant Cut")}
              </option>
              <option value="crossfade">
                {tr("Переход: Растворение", "Transition: Dissolve")}
              </option>
              <option value="fadeBlack">
                {tr("Переход: Затухание в чёрный", "Transition: Fade through Black")}
              </option>
              <option value="flashWhite">
                {tr("Переход: Белая вспышка", "Transition: White Flash")}
              </option>
              <option value="slideLeft">
                {tr("Переход: Сдвиг кадра", "Transition: Slide")}
              </option>
              <option value="zoomIn">
                {tr("Камера: Наезд (Zoom In)", "Camera: Zoom In")}
              </option>
              <option value="zoomOut">
                {tr("Камера: Отдаление", "Camera: Zoom Out")}
              </option>
              <option value="kenBurns">
                {tr("Камера: Плавный дрейф", "Camera: Ken Burns")}
              </option>
              <option value="screenShake">
                {tr("Эффект: Встряска (Удар)", "Effect: Screen Shake")}
              </option>
            </select>
          </label>

          <button
            type="button"
            onClick={() => setSnapEnabled((v) => !v)}
            title={tr("Магнитные направляющие центра и третей", "Magnetic Snap Guides")}
            className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium cursor-pointer ${
              snapEnabled
                ? "border-sky-400/50 bg-sky-500/15 text-sky-300"
                : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)]"
            }`}
          >
            <Magnet className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{tr("Магниты", "Snap")}</span>
          </button>

          <Button
            size="sm"
            variant="outline"
            onClick={onOpenDialogueStyle}
            className="h-7 px-2 text-[11px]"
          >
            <Palette className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
            <span className="hidden sm:inline">{tr("Стиль и шрифт", "Style & Font")}</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={onContinueScene}
            title={tr(
              "Скопировать фон и расставленных персонажей в новую связанную сцену (резкий переход без затухания)",
              "Clone background & characters into a new linked scene",
            )}
            className="h-7 px-2 text-[11px]"
          >
            <CopyPlus className="h-3.5 w-3.5 text-emerald-400" />
            <span className="hidden sm:inline">{tr("Продолжить сцену", "Continue Scene")}</span>
          </Button>

          <Button
            size="sm"
            variant="plate"
            onClick={onPlayFromHere}
            className="h-7 px-2.5 text-[11px]"
          >
            <Play className="h-3 w-3" />
            {tr("Тест", "Playtest")}
          </Button>
        </div>
      </div>

      {/* ====================================================================
          2. CONTEXTUAL SPRITE QUICK TOOLBAR (WHEN A SPRITE IS SELECTED)
          ==================================================================== */}
      {selectedSprite && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--koma-border)] bg-[var(--koma-surface-elevated)]/70 px-3 py-1.5 text-[11px] shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-bold text-[var(--koma-accent)]">
              {selectedSprite.characterName}
            </span>

            {selectedSpriteChar &&
              Object.keys(selectedSpriteChar.emotions).length > 0 && (
                <label className="inline-flex items-center gap-1">
                  <span className="text-[var(--koma-text-muted)]">
                    {tr("Эмоция:", "Emotion:")}
                  </span>
                  <select
                    value={selectedSprite.emotion ?? ""}
                    onChange={(e) => {
                      const emo = e.target.value || undefined;
                      const nextUrl =
                        emo && selectedSpriteChar.emotions[emo]
                          ? selectedSpriteChar.emotions[emo]
                          : selectedSprite.imageUrl;
                      updateSpriteById(selectedSprite.id, (sp) => ({
                        ...sp,
                        emotion: emo,
                        imageUrl: nextUrl,
                      }));
                    }}
                    className="h-6 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-1.5 text-[11px]"
                  >
                    <option value="">{tr("По умолчанию", "Default")}</option>
                    {Object.keys(selectedSpriteChar.emotions).map((emo) => (
                      <option key={emo} value={emo}>
                        {formatEmotionLabel(emo, locale)}
                      </option>
                    ))}
                  </select>
                </label>
              )}

            <button
              type="button"
              onClick={() =>
                updateSpriteById(selectedSprite.id, (sp) => ({
                  ...sp,
                  flipX: !sp.flipX,
                }))
              }
              className={`inline-flex h-6 items-center gap-1 rounded border px-2 cursor-pointer ${
                selectedSprite.flipX
                  ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/15 text-[var(--koma-accent)] font-semibold"
                  : "border-[var(--koma-border)] bg-[var(--koma-bg)]"
              }`}
            >
              <FlipHorizontal2 className="h-3 w-3" />
              {tr("Отзеркалить", "Flip X")}
            </button>

            <div className="inline-flex items-center rounded border border-[var(--koma-border)] bg-[var(--koma-bg)]">
              <button
                type="button"
                onClick={() =>
                  updateSpriteById(selectedSprite.id, (sp) => ({
                    ...sp,
                    zOrder: (sp.zOrder ?? 0) - 1,
                  }))
                }
                className="px-2 py-0.5 hover:bg-[var(--koma-surface)] cursor-pointer"
              >
                <Layers className="inline h-3 w-3 mr-1" />−
              </button>
              <span className="border-x border-[var(--koma-border)] px-1.5 font-mono-tech text-[10px]">
                z:{selectedSprite.zOrder ?? 0}
              </span>
              <button
                type="button"
                onClick={() =>
                  updateSpriteById(selectedSprite.id, (sp) => ({
                    ...sp,
                    zOrder: (sp.zOrder ?? 0) + 1,
                  }))
                }
                className="px-2 py-0.5 hover:bg-[var(--koma-surface)] cursor-pointer"
              >
                +
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5">
              <span className="text-[var(--koma-text-muted)]">
                {tr("Масштаб", "Scale")}:{" "}
                {Math.round((selectedSprite.scale ?? 1) * 100)}%
              </span>
              <input
                type="range"
                min={25}
                max={240}
                step={5}
                value={Math.round((selectedSprite.scale ?? 1) * 100)}
                onChange={(e) =>
                  applySpritePoseEdit(selectedSprite.id, {
                    scale: Number(e.target.value) / 100,
                  })
                }
                className="w-20 accent-[var(--koma-accent)]"
              />
            </label>

            <label className="inline-flex items-center gap-1.5">
              <span className="text-[var(--koma-text-muted)]">
                {tr("Поворот", "Rot")}: {Math.round(selectedSprite.rotation ?? 0)}°
              </span>
              <input
                type="range"
                min={-45}
                max={45}
                step={1}
                value={Math.round(selectedSprite.rotation ?? 0)}
                onChange={(e) =>
                  applySpritePoseEdit(selectedSprite.id, {
                    rotation: Number(e.target.value),
                  })
                }
                className="w-16 accent-[var(--koma-accent)]"
              />
              {(selectedSprite.rotation ?? 0) !== 0 && (
                <button
                  type="button"
                  onClick={() =>
                    applySpritePoseEdit(selectedSprite.id, { rotation: 0 })
                  }
                  className="text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              )}
            </label>

            <label className="inline-flex items-center gap-1.5">
              <span className="text-[var(--koma-text-muted)]">
                {tr("Прозр.", "Alpha")}:{" "}
                {Math.round((selectedSprite.opacity ?? 1) * 100)}%
              </span>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                value={Math.round((selectedSprite.opacity ?? 1) * 100)}
                onChange={(e) =>
                  applySpritePoseEdit(selectedSprite.id, {
                    opacity: Number(e.target.value) / 100,
                  })
                }
                className="w-16 accent-[var(--koma-accent)]"
              />
            </label>

            <button
              type="button"
              onClick={() => {
                onChangeNode({
                  ...node,
                  sprites: (node.sprites ?? []).filter(
                    (s) => s.id !== selectedSprite.id,
                  ),
                });
                setSelectedSpriteId(null);
              }}
              className="rounded p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ====================================================================
          3. CENTRAL 16:9 INTERACTIVE STAGE CANVAS (SMART EDGE CLIPPING)
          ==================================================================== */}
      <div
        onClick={() => setSelectedSpriteId(null)}
        className="relative flex flex-1 min-h-[190px] items-center justify-center overflow-hidden bg-[#06090f] p-2 sm:p-4"
      >
        <div
          ref={stageRef}
          className="relative w-full max-w-5xl aspect-video overflow-hidden rounded-xl border border-white/20 bg-[#0d131d] shadow-[0_24px_70px_rgba(0,0,0,0.75)] touch-none"
        >
          {/* White Flash Overlay on Live Preview */}
          {isPlayingAnim && node.sceneEffect === "flashWhite" && (
            <motion.div
              key={`flash-${previewRunId}`}
              initial={{ opacity: 0.9 }}
              animate={{ opacity: 0 }}
              transition={{ duration: 0.6, ease: "easeOut" }}
              className="pointer-events-none absolute inset-0 z-35 bg-white"
            />
          )}

          {/* Scene Entrance + Camera Keyframe Transform Group */}
          <motion.div
            key={`stage-run-${node.id}-${isPlayingAnim ? previewRunId : "edit"}`}
            {...stageEntranceMotion}
            className="absolute inset-0"
          >
            <div
              style={{
                transform: `translate(${((0.5 - cameraPose.x) * 100).toFixed(2)}%, ${((0.5 - cameraPose.y) * 100).toFixed(2)}%) scale(${cameraPose.scale.toFixed(3)}) rotate(${cameraPose.rotation.toFixed(1)}deg)`,
                opacity: cameraPose.opacity,
                transformOrigin: "center center",
              }}
              className="absolute inset-0"
            >
              {artTile ? (
                <motion.div
                  animate={
                    isPlayingAnim && node.sceneEffect === "kenBurns"
                      ? { scale: [1, 1.07], x: [0, -14] }
                      : undefined
                  }
                  transition={{ duration: maxSceneTimelineSec, ease: "linear" }}
                  className="h-full w-full"
                >
                  <CoverThumbnail
                    url={artUrl}
                    thumbhash={artTile.thumbhash}
                    alt={node.title}
                    className="pointer-events-none h-full w-full"
                  />
                </motion.div>
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-[#131d2e] via-[#0b111c] to-[#1a1224] px-4 text-center text-white/45">
                  <span className="text-sm font-semibold">
                    {tr("Холст сцены", "Stage Canvas")} «{node.title}»
                  </span>
                  <span className="text-[11px] text-white/35">
                    {tr(
                      "Перетаскивайте героев мышью (даже частично за край кадра) · Пробел = Проиграть сцену с начала",
                      "Drag sprites freely (including partially off-screen) · Space = Play scene preview from 0.0s",
                    )}
                  </span>
                </div>
              )}

              {/* Freeform Interactive Character Sprites (w-max + max-w-none prevents right-edge shrinking!) */}
              {sortedSprites.map((sp, idx) => {
                const pose = interpolateKeyframes(
                  sp.keyframes,
                  getBaseSpritePose(sp),
                  playhead,
                );
                const imgSrc = resolveSpriteVisualUrl(
                  sp,
                  characters,
                  activeSpeakerLower,
                  activeSpeakerEmotion,
                );
                const isSelected = sp.id === selectedSpriteId && !isPlayingAnim;
                const isSpeaking =
                  Boolean(activeSpeakerLower) &&
                  sp.characterName.trim().toLowerCase() === activeSpeakerLower;

                const flipFactor = sp.flipX ? -1 : 1;

                // Live Prod Entrance / Emotion Motion when `isPlayingAnim` is running!
                const liveMotionProps = (() => {
                  if (!isPlayingAnim) return {};
                  switch (sp.motion) {
                    case "enterLeft":
                      return {
                        initial: { opacity: 0, x: -90 },
                        animate: { opacity: 1, x: 0 },
                        transition: { duration: 0.48, ease: "easeOut" as const },
                      };
                    case "enterRight":
                      return {
                        initial: { opacity: 0, x: 90 },
                        animate: { opacity: 1, x: 0 },
                        transition: { duration: 0.48, ease: "easeOut" as const },
                      };
                    case "hop":
                      return {
                        initial: { y: 0 },
                        animate: { y: [0, -22, 0, -9, 0] },
                        transition: { duration: 0.52 },
                      };
                    case "tremble":
                      return {
                        animate: { x: [0, -5, 5, -4, 4, 0] },
                        transition: { duration: 0.42 },
                      };
                    case "leanIn":
                      return {
                        initial: { scale: 0.94 },
                        animate: { scale: 1.06 },
                        transition: { duration: 0.38 },
                      };
                    case "idleBreathing":
                      return {
                        animate: { y: [0, -4, 0], scale: [1, 1.012, 1] },
                        transition: {
                          duration: 3.2,
                          repeat: Infinity,
                          ease: "easeInOut" as const,
                        },
                      };
                    default:
                      return {};
                  }
                })();

                return (
                  <div
                    key={sp.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedSpriteId(sp.id);
                      setTimelineTarget(sp.id);
                      setSelectedAudioCh(null);
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSelectedSpriteId(sp.id);
                      setTimelineTarget(sp.id);
                      setSelectedAudioCh(null);
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDragState({
                        kind: "sprite-move",
                        spriteId: sp.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: pose.x,
                        origY: pose.y,
                      });
                    }}
                    style={{
                      left: `${(pose.x * 100).toFixed(2)}%`,
                      bottom: `${((1 - pose.y) * 100).toFixed(2)}%`,
                      zIndex: 10 + (sp.zOrder ?? idx),
                      opacity: pose.opacity,
                      transform: `translateX(-50%) scale(${(pose.scale * flipFactor).toFixed(3)}, ${pose.scale.toFixed(3)}) rotate(${pose.rotation.toFixed(1)}deg)`,
                      transformOrigin: "bottom center",
                    }}
                    className={`group absolute h-[84%] w-max cursor-grab active:cursor-grabbing ${
                      isSelected
                        ? "ring-2 ring-[var(--koma-accent)] ring-offset-1 ring-offset-black/40 rounded-md"
                        : "hover:ring-1 hover:ring-white/40 rounded-md"
                    }`}
                  >
                    <motion.img
                      key={`sp-img-${sp.id}-${isPlayingAnim ? previewRunId : "static"}`}
                      src={imgSrc}
                      alt={sp.characterName}
                      draggable={false}
                      {...liveMotionProps}
                      className={`pointer-events-none h-full w-auto max-w-none object-contain object-bottom transition-[filter] duration-200 ${
                        activeSpeakerLower && !isSpeaking
                          ? "brightness-[0.72]"
                          : "brightness-100 drop-shadow-[0_14px_28px_rgba(0,0,0,0.65)]"
                      }`}
                    />

                    {isSelected && (
                      <>
                        {[
                          "top-0 left-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize",
                          "top-0 right-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize",
                        ].map((posCls, hIdx) => (
                          <div
                            key={hIdx}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              e.currentTarget.setPointerCapture(e.pointerId);
                              setDragState({
                                kind: "sprite-scale",
                                spriteId: sp.id,
                                startClientY: e.clientY,
                                origScale: pose.scale,
                              });
                            }}
                            title={tr(
                              "Потяните за угол для масштабирования",
                              "Drag corner to scale sprite",
                            )}
                            className={`absolute ${posCls} h-3.5 w-3.5 rounded-sm border border-black bg-[var(--koma-accent)] shadow`}
                          />
                        ))}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </motion.div>

          {/* Weather Overlay during Live Preview */}
          {node.weatherEffect && node.weatherEffect !== "none" && (
            <div className="pointer-events-none absolute inset-0 z-18 overflow-hidden">
              {Array.from({ length: node.weatherEffect === "rain" ? 20 : 14 }).map(
                (_, i) => (
                  <motion.span
                    key={i}
                    initial={{ y: "-10%", opacity: 0.6 }}
                    animate={{
                      y: "110%",
                      x: node.weatherEffect === "rain" ? -20 : i % 2 === 0 ? 12 : -12,
                    }}
                    transition={{
                      duration: node.weatherEffect === "rain" ? 0.8 : 3.2,
                      delay: (i % 6) * 0.25,
                      repeat: Infinity,
                      ease: "linear",
                    }}
                    style={{ left: `${(i * 43) % 100}%`, top: 0 }}
                    className={
                      node.weatherEffect === "rain"
                        ? "absolute h-9 w-[1.5px] rotate-[14deg] bg-sky-200/45"
                        : node.weatherEffect === "sparks"
                          ? "absolute h-1.5 w-1.5 rounded-full bg-amber-300/80"
                          : "absolute h-2 w-2 rounded-full bg-white/70"
                    }
                  />
                ),
              )}
            </div>
          )}

          {/* Guided View Panels */}
          {!isPlayingAnim &&
            (node.guidedFrames ?? []).map((gf, idx) => (
              <div
                key={gf.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDragState({
                    kind: "frame",
                    frameId: gf.id,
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
                className="absolute z-20 border-2 border-dashed border-emerald-400 bg-emerald-500/10 cursor-move"
              >
                <span className="inline-block bg-emerald-500 px-1.5 py-0.5 font-mono-tech text-[10px] font-bold text-black">
                  #{idx + 1}
                </span>
              </div>
            ))}

          {/* Spot-the-Clue Zones */}
          {!isPlayingAnim &&
            node.kind === "puzzle" &&
            node.puzzle?.kind === "spotClue" &&
            (node.puzzle.clues ?? []).map((cl, idx) => (
              <div
                key={cl.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDragState({
                    kind: "clue",
                    clueId: cl.id,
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
                className="absolute z-25 flex items-start justify-start rounded border-2 border-dashed border-fuchsia-400 bg-fuchsia-500/20 p-1 cursor-move"
              >
                <span className="truncate rounded bg-fuchsia-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  🔍 {cl.label || `${tr("Улика", "Clue")} ${idx + 1}`}
                </span>
              </div>
            ))}

          {/* Interactive Choice Hotspots */}
          {!isPlayingAnim &&
            hotspotEdges.map((edge, idx) => {
              const hs = edge.hotspot!;
              const lbl =
                edge.trigger.type === "choice"
                  ? edge.trigger.label
                  : tr("Выбор", "Choice");
              return (
                <div
                  key={edge.id}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDragState({
                      kind: "hotspot",
                      edgeId: edge.id,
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
                  className="absolute z-25 flex items-end justify-start rounded border-2 border-[var(--koma-accent)] bg-[var(--koma-accent)]/20 p-1 cursor-move"
                >
                  <span className="truncate rounded bg-[var(--koma-accent)] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {idx + 1}: {lbl}
                  </span>
                </div>
              );
            })}

          {/* Freeform Comic Speech Bubbles / Narration / SFX */}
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
                  onClick={(e) => {
                    e.stopPropagation();
                    const foundIdx = dialogues.findIndex(
                      (d) => d.id === layer.id,
                    );
                    if (foundIdx >= 0) setActiveDlgIdx(foundIdx);
                  }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDragState({ kind: "dialogue", layerId: layer.id });
                  }}
                  style={{
                    left: `${(dlg.anchorX * 100).toFixed(1)}%`,
                    top: `${(dlg.anchorY * 100).toFixed(1)}%`,
                    maxWidth: `${dlg.bubbleStyle?.maxWidthPct ?? 60}%`,
                  }}
                  className="absolute z-30 -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing"
                >
                  <StyledSpeechBubbleContent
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

          {/* Active Visual Novel Dialogue Window */}
          {activeDialogueLayer &&
            activeDialogueLayer.content.style === "novelBox" && (
              <StyledNovelDialogueBox
                speaker={activeDialogueLayer.content.speaker}
                fallbackTitle={node.title}
                text={displayedDialogueText}
                isTyping={
                  isPlayingAnim &&
                  displayedDialogueText.length < fullActiveText.length
                }
                stepLabel={
                  dialogues.length > 1
                    ? `${safeDlgIdx + 1} / ${dialogues.length}`
                    : undefined
                }
                theme={dialogueTheme}
                speakerColorOverride={activeSpeakerChar?.color}
              />
            )}

          {/* Magnetic Snap Guide Lines */}
          {snapGuideX !== null && (
            <div
              style={{ left: `${snapGuideX * 100}%` }}
              className="pointer-events-none absolute inset-y-0 z-40 w-px border-l border-dashed border-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]"
            />
          )}
          {snapGuideY !== null && (
            <div
              style={{ top: `${snapGuideY * 100}%` }}
              className="pointer-events-none absolute inset-x-0 z-40 h-px border-t border-dashed border-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]"
            />
          )}
        </div>
      </div>

      {/* ====================================================================
          4. ON-STAGE DIALOGUE STEPPER + QUICK INLINE LINE EDITOR
          ==================================================================== */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--koma-border)] bg-[var(--koma-surface)] px-3 py-1.5 text-xs shrink-0">
        <div className="flex items-center gap-1.5">
          <div className="inline-flex items-center rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)]">
            <button
              type="button"
              disabled={safeDlgIdx <= 0}
              onClick={() => setActiveDlgIdx((i) => Math.max(0, i - 1))}
              className="px-2 py-1 hover:bg-[var(--koma-surface-elevated)] disabled:opacity-35 cursor-pointer"
            >
              ‹
            </button>
            <span className="px-2 font-mono-tech text-[11px] font-semibold">
              {dialogues.length > 0
                ? `${tr("Реплика", "Line")} ${safeDlgIdx + 1} / ${dialogues.length}`
                : tr("Нет реплик", "No lines")}
            </span>
            <button
              type="button"
              disabled={safeDlgIdx >= dialogues.length - 1}
              onClick={() =>
                setActiveDlgIdx((i) => Math.min(dialogues.length - 1, i + 1))
              }
              className="border-l border-[var(--koma-border)] px-2 py-1 hover:bg-[var(--koma-surface-elevated)] disabled:opacity-35 cursor-pointer"
            >
              ›
            </button>
          </div>

          <Button
            size="sm"
            variant="outline"
            onClick={appendDialogueLine}
            className="h-7 px-2 text-[11px]"
          >
            <Plus className="h-3 w-3" />
            {tr("Реплика", "Line")}
          </Button>

          <Button
            size="sm"
            variant="ghost"
            onClick={onOpenBatchScript}
            className="h-7 px-2 text-[11px]"
          >
            <FileText className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
            <span className="hidden sm:inline">
              {tr("Вставить списком", "Batch Paste")}
            </span>
          </Button>
        </div>

        {activeDialogueLayer && (
          <div className="flex flex-1 min-w-[220px] items-center gap-1.5">
            <input
              type="text"
              value={activeDialogueLayer.content.speaker ?? ""}
              onChange={(e) => {
                const val = e.target.value;
                onChangeNode({
                  ...node,
                  layers: node.layers.map((l) =>
                    l.id === activeDialogueLayer.id &&
                    l.content.type === "dialogue"
                      ? {
                          ...l,
                          content: { ...l.content, speaker: val || undefined },
                        }
                      : l,
                  ),
                });
              }}
              placeholder={tr("Говорящий...", "Speaker...")}
              className="h-7 w-24 sm:w-28 shrink-0 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 text-[11px] font-semibold"
            />

            {activeSpeakerChar &&
              Object.keys(activeSpeakerChar.emotions).length > 0 && (
                <select
                  value={activeDialogueLayer.content.speakerEmotion ?? ""}
                  onChange={(e) => {
                    const emo = e.target.value || undefined;
                    onChangeNode({
                      ...node,
                      layers: node.layers.map((l) =>
                        l.id === activeDialogueLayer.id &&
                        l.content.type === "dialogue"
                          ? {
                              ...l,
                              content: { ...l.content, speakerEmotion: emo },
                            }
                          : l,
                      ),
                    });
                  }}
                  className="h-7 shrink-0 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-1.5 text-[11px]"
                >
                  <option value="">{tr("Эмоция...", "Emotion...")}</option>
                  {Object.keys(activeSpeakerChar.emotions).map((emo) => (
                    <option key={emo} value={emo}>
                      {formatEmotionLabel(emo, locale)}
                    </option>
                  ))}
                </select>
              )}

            <input
              type="text"
              value={activeDialogueLayer.content.text}
              onChange={(e) => {
                const val = e.target.value;
                onChangeNode({
                  ...node,
                  layers: node.layers.map((l) =>
                    l.id === activeDialogueLayer.id &&
                    l.content.type === "dialogue"
                      ? { ...l, content: { ...l.content, text: val } }
                      : l,
                  ),
                });
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  appendDialogueLine();
                }
              }}
              placeholder={tr(
                "Текст реплики (Ctrl+Enter — следующая реплика)...",
                "Dialogue line (Ctrl+Enter for next line)...",
              )}
              className="h-7 flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs focus:border-[var(--koma-accent)] focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* ====================================================================
          5. ADOBE-STYLE MULTI-TRACK SCENE TIMELINE (CAMERA + SPRITES + AUDIO CLIPS)
          ==================================================================== */}
      <div className="border-t border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 text-[11px] shrink-0 space-y-1.5">
        {/* Timeline Header Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={toggleProdPlayback}
              title={tr(
                "Проиграть всю сцену с 0.0с как у читателя (Пробел)",
                "Play full scene from 0.0s as in production (Space)",
              )}
              className="inline-flex h-6 items-center gap-1 rounded bg-[var(--koma-ink-plate)] px-2.5 font-semibold text-[var(--koma-ink-plate-fg)] cursor-pointer"
            >
              {isPlayingAnim ? (
                <>
                  <Square className="h-2.5 w-2.5" />
                  {tr("Стоп (Space)", "Stop (Space)")}
                </>
              ) : (
                <>
                  <Play className="h-2.5 w-2.5" />
                  {tr("Проиграть (Space)", "Play (Space)")}
                </>
              )}
            </button>

            <span className="font-mono-tech text-[10px] text-[var(--koma-text-muted)] px-1">
              {playhead.toFixed(1)}
              {tr("с", "s")} / {timelineSpanSec.toFixed(0)}
              {tr("с", "s")}
            </span>

            <select
              value={timelineSpanSec}
              onChange={(e) =>
                setTimelineSpanSec(Number(e.target.value) as 5 | 10 | 20)
              }
              title={tr("Длина шкалы таймлайна", "Timeline Length")}
              className="h-6 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 font-mono-tech text-[10px]"
            >
              <option value={5}>5{tr("с", "s")}</option>
              <option value={10}>10{tr("с", "s")}</option>
              <option value={20}>20{tr("с", "s")}</option>
            </select>

            <button
              type="button"
              onClick={() => setTimelineOpen((v) => !v)}
              className="inline-flex h-6 items-center gap-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 text-[10px] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
            >
              {timelineOpen ? (
                <>
                  <ChevronDown className="h-3 w-3" />
                  {tr("Дорожки", "Tracks")}
                </>
              ) : (
                <>
                  <ChevronUp className="h-3 w-3" />
                  {tr("Развернуть дорожки", "Show Tracks")}
                </>
              )}
            </button>
          </div>

          {/* Contextual Keyframe Controls OR Audio Trim Controls */}
          {selectedAudioCh ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-emerald-300">
                {selectedAudioCh === "bgm"
                  ? tr("🎵 Дорожка BGM:", "🎵 BGM Track:")
                  : selectedAudioCh === "ambient"
                    ? tr("🌧 Эмбиент:", "🌧 Ambient:")
                    : tr("💥 SFX:", "💥 SFX:")}
              </span>

              {selectedAudioLayer &&
              selectedAudioLayer.content.action !== "stop" &&
              selectedAudioLayer.content.action !== "fadeOut" ? (
                <>
                  <label className="inline-flex items-center gap-1 text-[10px]">
                    <span className="text-[var(--koma-text-muted)]">
                      {tr("Старт:", "In:")}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={timelineSpanSec}
                      step={0.2}
                      value={selectedAudioLayer.content.startSec ?? 0}
                      onChange={(e) =>
                        patchAudioChannel(selectedAudioCh, {
                          startSec: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="h-6 w-12 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1 font-mono-tech text-[10px]"
                    />
                  </label>

                  <label className="inline-flex items-center gap-1 text-[10px]">
                    <span className="text-[var(--koma-text-muted)]">
                      {tr("Оборвать на:", "Cut at:")}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      step={0.5}
                      value={selectedAudioLayer.content.endSec ?? ""}
                      placeholder="∞"
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        patchAudioChannel(selectedAudioCh, {
                          endSec: raw === "" ? undefined : Math.max(0.2, Number(raw)),
                        });
                      }}
                      className="h-6 w-12 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1 font-mono-tech text-[10px]"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() =>
                      patchAudioChannel(selectedAudioCh, {
                        endSec: Math.max(
                          (selectedAudioLayer.content.startSec ?? 0) + 0.3,
                          Math.round(playhead * 10) / 10 || 2.0,
                        ),
                      })
                    }
                    title={tr(
                      "Оборвать звучание этой дорожки в текущей точке ползунка",
                      "Cut off audio at playhead",
                    )}
                    className="inline-flex h-6 items-center gap-1 rounded border border-amber-400/50 bg-amber-500/15 px-2 text-[10px] font-semibold text-amber-300 cursor-pointer"
                  >
                    <Scissors className="h-2.5 w-2.5" />
                    {tr(`Оборвать в ${playhead.toFixed(1)}с`, `Cut @ ${playhead.toFixed(1)}s`)}
                  </button>
                </>
              ) : null}

              {selectedAudioCh !== "sfx" && (
                <button
                  type="button"
                  onClick={() => insertAudioCutMarker(selectedAudioCh, "stop")}
                  title={tr(
                    "Резко оборвать музыку с прошлой сцены",
                    "Abruptly stop music carried from previous scene",
                  )}
                  className="inline-flex h-6 items-center gap-1 rounded border border-rose-400/45 bg-rose-500/15 px-2 text-[10px] font-semibold text-rose-300 cursor-pointer"
                >
                  <VolumeX className="h-2.5 w-2.5" />
                  {tr("Стоп музыки с прошл. сцены", "Cut Prev Music")}
                </button>
              )}

              {onUploadAudioDirect && (
                <label className="inline-flex h-6 cursor-pointer items-center gap-1 rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2 text-[10px] font-semibold text-[var(--koma-accent)]">
                  <Plus className="h-2.5 w-2.5" />
                  <span>{tr("Аудиофайл", "Audio File")}</span>
                  <input
                    type="file"
                    accept="audio/mpeg,audio/ogg,audio/wav,.mp3,.ogg,.wav"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onUploadAudioDirect(f, selectedAudioCh);
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => upsertKeyframeAtPlayhead()}
                className="inline-flex h-6 items-center gap-1 rounded border border-amber-400/50 bg-amber-500/15 px-2 text-[10px] font-semibold text-amber-300 cursor-pointer"
              >
                <Diamond className="h-2.5 w-2.5 fill-current" />
                {keyframeAtPlayhead
                  ? `${tr("Обновить ключ", "Update Key")} (${playhead.toFixed(1)}${tr("с", "s")})`
                  : `+ ${tr("Ключ в", "Key @")} ${playhead.toFixed(1)}${tr("с", "s")}`}
              </button>

              {keyframeAtPlayhead && (
                <>
                  <select
                    value={
                      EASING_PRESETS.some(
                        (p) => p.value === keyframeAtPlayhead.easing,
                      )
                        ? keyframeAtPlayhead.easing
                        : "cubic-bezier(0.34, 1.56, 0.64, 1)"
                    }
                    onChange={(e) =>
                      upsertKeyframeAtPlayhead({ easing: e.target.value })
                    }
                    className="h-6 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 text-[10px]"
                  >
                    {EASING_PRESETS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {tr(p.ru, p.en)}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={deleteKeyframeAtPlayhead}
                    className="rounded p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </>
              )}

              {timelineTarget === "camera" && (
                <label className="inline-flex items-center gap-1 pl-1 text-[10px] text-[var(--koma-text-muted)]">
                  {tr("Зум камеры:", "Cam Zoom:")} {cameraPose.scale.toFixed(2)}×
                  <input
                    type="range"
                    min={100}
                    max={180}
                    step={5}
                    value={Math.round(cameraPose.scale * 100)}
                    onChange={(e) =>
                      upsertKeyframeAtPlayhead({
                        scale: Number(e.target.value) / 100,
                      })
                    }
                    className="w-16 accent-[var(--koma-accent)]"
                  />
                </label>
              )}
            </div>
          )}
        </div>

        {/* Multi-Track Adobe Sequencer Body */}
        {timelineOpen && (
          <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] overflow-hidden">
            {/* Shared Time Ruler */}
            <div className="flex border-b border-[var(--koma-border)] bg-[var(--koma-bg)]/80">
              <div className="w-28 sm:w-36 shrink-0 border-r border-[var(--koma-border)] px-2 py-1 font-mono-tech text-[9px] uppercase tracking-wider text-[var(--koma-text-muted)]">
                {tr("Дорожки сцены", "Scene Tracks")}
              </div>
              <div
                ref={rulerRef}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setScrubbingRuler(true);
                  scrubRulerFromClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (scrubbingRuler) scrubRulerFromClientX(e.clientX);
                }}
                onPointerUp={() => setScrubbingRuler(false)}
                className="relative h-5 flex-1 cursor-ew-resize"
              >
                {Array.from({ length: 6 }).map((_, idx) => {
                  const sec = (idx / 5) * timelineSpanSec;
                  return (
                    <div
                      key={idx}
                      style={{ left: `${(idx / 5) * 100}%` }}
                      className="pointer-events-none absolute inset-y-0 border-l border-[var(--koma-border)]/70 pl-1 flex items-center"
                    >
                      <span className="font-mono-tech text-[9px] text-[var(--koma-text-muted)]">
                        {sec.toFixed(1)}
                        {tr("с", "s")}
                      </span>
                    </div>
                  );
                })}
                <div
                  style={{
                    left: `${Math.min(100, Math.max(0, (playhead / timelineSpanSec) * 100))}%`,
                  }}
                  className="pointer-events-none absolute inset-y-0 z-30 w-0.5 bg-[var(--koma-accent)]"
                />
              </div>
            </div>

            <div className="max-h-32 overflow-y-auto divide-y divide-[var(--koma-border)]/60">
              {/* Lane 1: Camera & Scene Transition */}
              <div
                onClick={() => {
                  setTimelineTarget("camera");
                  setSelectedAudioCh(null);
                }}
                className={`flex items-center cursor-pointer ${
                  timelineTarget === "camera" && !selectedAudioCh
                    ? "bg-[var(--koma-accent)]/10"
                    : "hover:bg-[var(--koma-bg)]/40"
                }`}
              >
                <div className="w-28 sm:w-36 shrink-0 truncate border-r border-[var(--koma-border)] px-2 py-1 text-[10px] font-semibold flex items-center gap-1">
                  <Video className="h-3 w-3 text-sky-400 shrink-0" />
                  <span>{tr("Камера", "Camera")}</span>
                </div>
                <div
                  onClick={(e) => scrubRulerFromClientX(e.clientX)}
                  className="relative h-6 flex-1"
                >
                  {node.sceneEffect && node.sceneEffect !== "none" && (
                    <div
                      style={{ width: `${Math.min(35, (0.6 / timelineSpanSec) * 100)}%` }}
                      className="pointer-events-none absolute inset-y-1 left-0 rounded-r bg-sky-500/25 border border-sky-400/50 px-1.5 flex items-center text-[9px] font-mono-tech text-sky-200 truncate"
                    >
                      {node.sceneEffect}
                    </div>
                  )}
                  {(node.cameraKeyframes ?? []).map((kf, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTimelineTarget("camera");
                        setSelectedAudioCh(null);
                        setPlayhead(kf.time);
                      }}
                      style={{
                        left: `${Math.min(99, Math.max(1, (kf.time / timelineSpanSec) * 100))}%`,
                      }}
                      className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 text-amber-300 cursor-pointer"
                    >
                      <Diamond className="h-3 w-3 fill-current" />
                    </button>
                  ))}
                  <div
                    style={{
                      left: `${Math.min(100, Math.max(0, (playhead / timelineSpanSec) * 100))}%`,
                    }}
                    className="pointer-events-none absolute inset-y-0 z-20 w-0.5 bg-[var(--koma-accent)]/75"
                  />
                </div>
              </div>

              {/* Lanes 2..N: Character Sprites */}
              {(node.sprites ?? []).map((sp) => {
                const isTrackSel =
                  timelineTarget === sp.id && !selectedAudioCh;
                const keys = [...(sp.keyframes ?? [])].sort(
                  (a, b) => a.time - b.time,
                );
                const spanStart = keys[0]?.time ?? 0;
                const spanEnd = keys[keys.length - 1]?.time ?? 0;

                return (
                  <div
                    key={sp.id}
                    onClick={() => {
                      setTimelineTarget(sp.id);
                      setSelectedSpriteId(sp.id);
                      setSelectedAudioCh(null);
                    }}
                    className={`flex items-center cursor-pointer ${
                      isTrackSel
                        ? "bg-[var(--koma-accent)]/10"
                        : "hover:bg-[var(--koma-bg)]/40"
                    }`}
                  >
                    <div className="w-28 sm:w-36 shrink-0 truncate border-r border-[var(--koma-border)] px-2 py-1 text-[10px] font-semibold">
                      👤 {sp.characterName}
                    </div>
                    <div
                      onClick={(e) => scrubRulerFromClientX(e.clientX)}
                      className="relative h-6 flex-1"
                    >
                      {sp.motion && sp.motion !== "none" && (
                        <div
                          style={{
                            width: `${
                              sp.motion === "idleBreathing"
                                ? 100
                                : Math.min(40, (0.55 / timelineSpanSec) * 100)
                            }%`,
                          }}
                          className="pointer-events-none absolute inset-y-1 left-0 rounded bg-violet-500/20 border border-violet-400/40 px-1.5 flex items-center text-[9px] font-mono-tech text-violet-200 truncate"
                        >
                          {sp.motion}
                        </div>
                      )}
                      {keys.length >= 2 && (
                        <div
                          style={{
                            left: `${(spanStart / timelineSpanSec) * 100}%`,
                            width: `${Math.max(1, ((spanEnd - spanStart) / timelineSpanSec) * 100)}%`,
                          }}
                          className="pointer-events-none absolute top-1/2 -translate-y-1/2 h-1.5 rounded bg-amber-400/35"
                        />
                      )}
                      {keys.map((kf, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTimelineTarget(sp.id);
                            setSelectedSpriteId(sp.id);
                            setSelectedAudioCh(null);
                            setPlayhead(kf.time);
                          }}
                          style={{
                            left: `${Math.min(99, Math.max(1, (kf.time / timelineSpanSec) * 100))}%`,
                          }}
                          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 text-amber-300 cursor-pointer"
                        >
                          <Diamond className="h-3 w-3 fill-current" />
                        </button>
                      ))}
                      <div
                        style={{
                          left: `${Math.min(100, Math.max(0, (playhead / timelineSpanSec) * 100))}%`,
                        }}
                        className="pointer-events-none absolute inset-y-0 z-20 w-0.5 bg-[var(--koma-accent)]/75"
                      />
                    </div>
                  </div>
                );
              })}

              {/* Lanes: Multi-Channel Adobe Audio Clips (BGM, Ambient, SFX) */}
              {(
                [
                  { ch: "bgm" as AudioChannel, label: "🎵 BGM", color: "emerald" },
                  {
                    ch: "ambient" as AudioChannel,
                    label: tr("🌧 Эмбиент", "🌧 Ambient"),
                    color: "cyan",
                  },
                  { ch: "sfx" as AudioChannel, label: "💥 SFX", color: "rose" },
                ] as const
              ).map((meta) => {
                const layer = audioLayers.find(
                  (l) => l.content.channel === meta.ch,
                );
                const isSel = selectedAudioCh === meta.ch;
                const start = layer?.content.startSec ?? 0;
                const end =
                  layer?.content.endSec ??
                  (meta.ch === "sfx" ? Math.min(timelineSpanSec, start + 1.2) : timelineSpanSec);
                const isCutMarker =
                  layer?.content.action === "stop" ||
                  layer?.content.action === "fadeOut";

                return (
                  <div
                    key={meta.ch}
                    onClick={() => setSelectedAudioCh(meta.ch)}
                    className={`flex items-center cursor-pointer ${
                      isSel
                        ? "bg-emerald-500/10"
                        : "hover:bg-[var(--koma-bg)]/40"
                    }`}
                  >
                    <div className="w-28 sm:w-36 shrink-0 truncate border-r border-[var(--koma-border)] px-2 py-1 text-[10px] font-semibold flex items-center justify-between">
                      <span>{meta.label}</span>
                      {!layer && (
                        <Music className="h-2.5 w-2.5 opacity-35 shrink-0" />
                      )}
                    </div>
                    <div
                      onClick={(e) => scrubRulerFromClientX(e.clientX)}
                      className="relative h-6 flex-1"
                    >
                      {layer ? (
                        isCutMarker ? (
                          <div
                            style={{
                              left: `${Math.min(92, (start / timelineSpanSec) * 100)}%`,
                            }}
                            className="absolute inset-y-1 rounded bg-rose-500/25 border border-rose-400/60 px-2 flex items-center text-[9px] font-bold text-rose-200"
                          >
                            ✂{" "}
                            {layer.content.action === "stop"
                              ? tr("Стоп музыки", "Stop Music")
                              : tr("Затухание", "Fade Out")}
                          </div>
                        ) : (
                          <div
                            style={{
                              left: `${Math.min(96, (start / timelineSpanSec) * 100)}%`,
                              width: `${Math.max(4, Math.min(100 - (start / timelineSpanSec) * 100, ((end - start) / timelineSpanSec) * 100))}%`,
                            }}
                            className="absolute inset-y-0.5 rounded bg-emerald-500/25 border border-emerald-400/60 px-2 flex items-center justify-between overflow-hidden"
                          >
                            {/* Left Trim Handle */}
                            <div
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                e.currentTarget.setPointerCapture(e.pointerId);
                                setSelectedAudioCh(meta.ch);
                                setDragState({
                                  kind: "audio-trim",
                                  layerId: layer.id,
                                  edge: "start",
                                });
                              }}
                              title={tr("Потяните левый край для задержки старта", "Drag to delay start")}
                              className="absolute inset-y-0 left-0 w-2 bg-emerald-400/60 cursor-ew-resize"
                            />
                            <span className="truncate pl-1.5 font-mono-tech text-[9px] text-emerald-100">
                              {Math.round(layer.content.volume * 100)}% ·{" "}
                              {layer.content.endSec
                                ? `${start.toFixed(1)}–${layer.content.endSec.toFixed(1)}с`
                                : tr("играет в сцене", "playing")}
                            </span>
                            {/* Right Trim / Cut Handle */}
                            <div
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                e.currentTarget.setPointerCapture(e.pointerId);
                                setSelectedAudioCh(meta.ch);
                                setDragState({
                                  kind: "audio-trim",
                                  layerId: layer.id,
                                  edge: "end",
                                });
                              }}
                              title={tr("Потяните правый край, чтобы оборвать трек раньше", "Drag right edge to cut track")}
                              className="absolute inset-y-0 right-0 w-2 bg-amber-400/75 cursor-ew-resize"
                            />
                          </div>
                        )
                      ) : (
                        <span className="pl-2 text-[9px] text-[var(--koma-text-muted)]/60 leading-6">
                          {meta.ch === "sfx"
                            ? tr("Кликните, чтобы добавить SFX", "Click to add SFX")
                            : tr("Продолжает трек с прошлой сцены (клик — настроить / оборвать)", "Continues previous track (click to edit / cut)")}
                        </span>
                      )}
                      <div
                        style={{
                          left: `${Math.min(100, Math.max(0, (playhead / timelineSpanSec) * 100))}%`,
                        }}
                        className="pointer-events-none absolute inset-y-0 z-20 w-0.5 bg-[var(--koma-accent)]/75"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
