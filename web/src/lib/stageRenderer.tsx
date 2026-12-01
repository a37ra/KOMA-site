import { useEffect, type CSSProperties, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { useLocaleStore } from "@/lib/i18n";
import type {
  BubbleStyle,
  CharacterDef,
  DialogueBoxTheme,
  DialogueStyle,
  SceneSprite,
  SpriteKeyframe,
} from "@/types/koma";

// ============================================================================
// 1. DEFAULT THEMES, LIMITS & DYNAMIC AUTHOR FONT LOADER
// ============================================================================

export const MAX_SPRITES_PER_SCENE = 20;

export const DEFAULT_DIALOGUE_THEME: DialogueBoxTheme = {
  bgType: "glass",
  bgColor: "#090d14",
  bgColorEnd: "#161f2e",
  bgOpacity: 0.92,
  borderColor: "rgba(255,255,255,0.24)",
  borderWidth: 1,
  borderRadius: 6,
  fontFamily: "sans",
  fontSize: 17,
  textColor: "#f8fafc",
  nameplatePos: "left",
  nameplateBg: "#f8fafc",
  nameplateText: "#090d14",
  bottomOffset: 20,
};

export const DEFAULT_BUBBLE_STYLE: BubbleStyle = {
  shape: "oval",
  tailSide: "bottom",
  tailAngle: 0,
  fillColor: "#ffffff",
  strokeColor: "#11141a",
  strokeWidth: 2.5,
  textColor: "#11141a",
  shadow: true,
  maxWidthPct: 76,
};

export const STANDARD_EMOTIONS = [
  "Нейтральный",
  "Улыбка",
  "Злой",
  "Шок",
  "Грусть",
  "Смущение",
] as const;

const EMOTION_EN_MAP: Record<string, string> = {
  "Нейтральный": "Neutral",
  "Улыбка": "Smile",
  "Злой": "Angry",
  "Шок": "Shock",
  "Грусть": "Sad",
  "Смущение": "Blush",
};

export function formatEmotionLabel(
  emotion: string,
  locale: "ru" | "en" = "ru",
): string {
  if (locale === "en") {
    return EMOTION_EN_MAP[emotion] ?? emotion;
  }
  return emotion;
}

const loadedCustomFonts = new Map<string, string>();

export function ensureCustomFontRegistered(url?: string): string | undefined {
  if (!url || typeof window === "undefined" || typeof FontFace === "undefined") {
    return undefined;
  }
  const clean = url.trim();
  if (!clean) return undefined;
  const cached = loadedCustomFonts.get(clean);
  if (cached) return cached;

  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) | 0;
  }
  const familyId = `KomaNovelFont_${Math.abs(hash).toString(36)}`;
  loadedCustomFonts.set(clean, familyId);

  try {
    const face = new FontFace(familyId, `url("${clean}")`);
    face
      .load()
      .then((loaded) => {
        document.fonts.add(loaded);
      })
      .catch(() => {
        // Fallback gracefully if font fails to decode
      });
  } catch {
    // Ignore unsupported FontFace environments
  }
  return familyId;
}

// ============================================================================
// 2. KEYFRAME EASING & 60FPS INTERPOLATION ENGINE (SPRITES + CAMERA)
// ============================================================================

function solveCubicBezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  x: number,
): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleDerivX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;

  let t = x;
  for (let i = 0; i < 6; i++) {
    const err = sampleX(t) - x;
    if (Math.abs(err) < 1e-5) break;
    const d = sampleDerivX(t);
    if (Math.abs(d) < 1e-6) break;
    t = Math.max(0, Math.min(1, t - err / d));
  }
  return sampleY(t);
}

export function evalEasing(easing: string | undefined, rawT: number): number {
  const t = Math.max(0, Math.min(1, rawT));
  if (!easing || easing === "linear") return t;
  switch (easing) {
    case "easeIn":
      return t * t * t;
    case "easeOut": {
      const u = 1 - t;
      return 1 - u * u * u;
    }
    case "easeInOut":
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case "spring": {
      if (t === 0 || t === 1) return t;
      return 1 - Math.cos(t * Math.PI * 2.5) * Math.exp(-t * 5.2);
    }
    default: {
      const m = easing.match(
        /cubic-bezier\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/i,
      );
      if (m) {
        return solveCubicBezier(
          Number(m[1]) || 0.25,
          Number(m[2]) || 0.1,
          Number(m[3]) || 0.25,
          Number(m[4]) || 1,
          t,
        );
      }
      return t;
    }
  }
}

export interface TransformPose {
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
}

export function getBaseSpritePose(sp: SceneSprite): TransformPose {
  const defaultX =
    sp.slot === "left" ? 0.22 : sp.slot === "right" ? 0.78 : 0.5;
  return {
    x: sp.x ?? defaultX,
    y: sp.y ?? 1.0,
    scale: sp.scale ?? 1.0,
    rotation: sp.rotation ?? 0,
    opacity: sp.opacity ?? 1.0,
  };
}

export const DEFAULT_CAMERA_POSE: TransformPose = {
  x: 0.5,
  y: 0.5,
  scale: 1.0,
  rotation: 0,
  opacity: 1.0,
};

/**
 * Interpolates sorted keyframes. If only 1 keyframe exists at `t > 0`,
 * smoothly interpolates from `fallback` (at `0.0s`) to `sorted[0]`!
 */
export function interpolateKeyframes(
  keyframes: SpriteKeyframe[] | undefined,
  fallback: TransformPose,
  timeSec: number,
): TransformPose {
  if (!keyframes || keyframes.length === 0) return fallback;
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);

  // If the first keyframe is placed after 0.05s, automatically bridge from `fallback` at 0.0s!
  const effectiveKeys: SpriteKeyframe[] =
    sorted[0].time > 0.05
      ? [
          {
            time: 0,
            x: fallback.x,
            y: fallback.y,
            scale: fallback.scale,
            rotation: fallback.rotation,
            opacity: fallback.opacity,
            easing: "linear",
          },
          ...sorted,
        ]
      : sorted;

  if (timeSec <= effectiveKeys[0].time) {
    const f = effectiveKeys[0];
    return {
      x: f.x,
      y: f.y,
      scale: f.scale ?? 1,
      rotation: f.rotation ?? 0,
      opacity: f.opacity ?? 1,
    };
  }
  const last = effectiveKeys[effectiveKeys.length - 1];
  if (timeSec >= last.time) {
    return {
      x: last.x,
      y: last.y,
      scale: last.scale ?? 1,
      rotation: last.rotation ?? 0,
      opacity: last.opacity ?? 1,
    };
  }
  for (let i = 0; i < effectiveKeys.length - 1; i++) {
    const a = effectiveKeys[i];
    const b = effectiveKeys[i + 1];
    if (timeSec >= a.time && timeSec <= b.time) {
      const span = Math.max(0.0001, b.time - a.time);
      const localT = (timeSec - a.time) / span;
      const k = evalEasing(b.easing || a.easing, localT);
      const lerp = (u: number, v: number) => u + (v - u) * k;
      return {
        x: lerp(a.x, b.x),
        y: lerp(a.y, b.y),
        scale: lerp(a.scale ?? 1, b.scale ?? 1),
        rotation: lerp(a.rotation ?? 0, b.rotation ?? 0),
        opacity: lerp(a.opacity ?? 1, b.opacity ?? 1),
      };
    }
  }
  return fallback;
}

export function getMaxTimelineDuration(
  sprites: SceneSprite[] | undefined,
  cameraKeyframes: SpriteKeyframe[] | undefined,
): number {
  let maxT = 0;
  for (const ck of cameraKeyframes ?? []) {
    if (ck.time > maxT) maxT = ck.time;
  }
  for (const sp of sprites ?? []) {
    for (const k of sp.keyframes ?? []) {
      if (k.time > maxT) maxT = k.time;
    }
  }
  return maxT;
}

// ============================================================================
// 3. CHARACTER EMOTION SHEET & SPEAKER COLOR CONTRAST RESOLUTION
// ============================================================================

export function findCharacterDef(
  characters: CharacterDef[] | undefined,
  characterId?: string,
  speakerOrName?: string,
): CharacterDef | undefined {
  if (!characters || characters.length === 0) return undefined;
  if (characterId) {
    const byId = characters.find((c) => c.id === characterId);
    if (byId) return byId;
  }
  const clean = speakerOrName?.trim().toLowerCase();
  if (!clean) return undefined;
  return characters.find((c) => c.name.trim().toLowerCase() === clean);
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Generates an instant vector VN character bust placeholder silhouette (Placeholders mode)
 * tinted with the character's color and labeled with `Name: Emotion` until real art is uploaded.
 */
export function buildPlaceholderSpriteDataUrl(
  characterName: string,
  emotion?: string,
  accentHex?: string,
): string {
  const safeHex =
    accentHex && /^#[0-9a-fA-F]{3,6}$/.test(accentHex.trim())
      ? accentHex.trim()
      : "#38bdf8";
  const nameLabel = escapeXml((characterName || "Персонаж").slice(0, 22));
  const emoLabel = escapeXml((emotion || "Нейтральный").slice(0, 22));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 760" width="420" height="760">
    <defs>
      <linearGradient id="sil" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${safeHex}" stop-opacity="0.78"/>
        <stop offset="55%" stop-color="#1e293b" stop-opacity="0.92"/>
        <stop offset="100%" stop-color="#090d16" stop-opacity="0.96"/>
      </linearGradient>
    </defs>
    <path d="M210 78 C258 78 292 116 292 168 C292 214 265 252 232 264 L244 294 C318 312 368 370 382 468 L396 760 L24 760 L38 468 C52 370 102 312 176 294 L188 264 C155 252 128 214 128 168 C128 116 162 78 210 78 Z" fill="url(#sil)" stroke="${safeHex}" stroke-width="3" stroke-opacity="0.75"/>
    <circle cx="210" cy="166" r="64" fill="${safeHex}" fill-opacity="0.16"/>
    <rect x="46" y="420" width="328" height="78" rx="14" fill="#090d16" fill-opacity="0.88" stroke="${safeHex}" stroke-width="2"/>
    <text x="210" y="452" text-anchor="middle" fill="#ffffff" font-family="system-ui, sans-serif" font-size="22" font-weight="700">${nameLabel}</text>
    <text x="210" y="481" text-anchor="middle" fill="${safeHex}" font-family="monospace, sans-serif" font-size="16" font-weight="600">[${emoLabel}]</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function resolveSpriteVisualUrl(
  sp: SceneSprite,
  characters: CharacterDef[] | undefined,
  activeSpeakerLower?: string,
  activeSpeakerEmotion?: string,
): string {
  const charDef = findCharacterDef(
    characters,
    sp.characterId,
    sp.characterName,
  );
  const isSpeaking =
    Boolean(activeSpeakerLower) &&
    sp.characterName.trim().toLowerCase() === activeSpeakerLower;

  const effectiveEmotion =
    isSpeaking && activeSpeakerEmotion ? activeSpeakerEmotion : sp.emotion;

  if (charDef) {
    if (
      isSpeaking &&
      activeSpeakerEmotion &&
      charDef.emotions[activeSpeakerEmotion] &&
      charDef.emotions[activeSpeakerEmotion] !== "placeholder"
    ) {
      return charDef.emotions[activeSpeakerEmotion];
    }
    if (
      sp.emotion &&
      charDef.emotions[sp.emotion] &&
      charDef.emotions[sp.emotion] !== "placeholder"
    ) {
      return charDef.emotions[sp.emotion];
    }
    const firstReal = Object.values(charDef.emotions).find(
      (u) => Boolean(u && u !== "placeholder"),
    );
    if ((!sp.imageUrl || sp.imageUrl === "placeholder") && firstReal) {
      return firstReal;
    }
  }
  if (!sp.imageUrl || sp.imageUrl === "placeholder") {
    return buildPlaceholderSpriteDataUrl(
      charDef?.name || sp.characterName,
      effectiveEmotion,
      charDef?.color,
    );
  }
  return sp.imageUrl;
}

export function getSpriteMotionPresetProps(motion: string | undefined) {
  switch (motion) {
    case "fadeIn":
      return {
        initial: { opacity: 0, scale: 0.98 },
        animate: { opacity: 1, scale: 1 },
        transition: { duration: 0.45, ease: "easeOut" as const },
      };
    case "fadeOut":
      return {
        initial: { opacity: 1 },
        animate: { opacity: 0 },
        transition: { duration: 0.5, ease: "easeInOut" as const },
      };
    case "enterLeft":
      return {
        initial: { opacity: 0, x: -72 },
        animate: { opacity: 1, x: 0 },
        transition: { duration: 0.46, ease: "easeOut" as const },
      };
    case "enterRight":
      return {
        initial: { opacity: 0, x: 72 },
        animate: { opacity: 1, x: 0 },
        transition: { duration: 0.46, ease: "easeOut" as const },
      };
    case "slideUp":
      return {
        initial: { opacity: 0, y: 56 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.46, ease: "easeOut" as const },
      };
    case "hop":
      return {
        initial: { y: 0 },
        animate: { y: [0, -22, 0, -8, 0] },
        transition: { duration: 0.52 },
      };
    case "doubleJump":
      return {
        initial: { y: 0 },
        animate: { y: [0, -24, 0, -24, 0] },
        transition: { duration: 0.64 },
      };
    case "tremble":
      return {
        animate: { x: [0, -5, 5, -4, 4, -2, 2, 0] },
        transition: { duration: 0.44 },
      };
    case "nod":
      return {
        animate: { y: [0, 10, 0, 6, 0] },
        transition: { duration: 0.48 },
      };
    case "leanIn":
      return {
        initial: { scale: 0.95 },
        animate: { scale: 1.06 },
        transition: { duration: 0.38, ease: "easeOut" as const },
      };
    case "idleBreathing":
      return {
        animate: { y: [0, -4, 0], scale: [1, 1.012, 1] },
        transition: {
          duration: 3.4,
          repeat: Infinity,
          ease: "easeInOut" as const,
        },
      };
    default:
      return {};
  }
}

export function pickContrastingInk(hexColor: string): string {
  const clean = hexColor.trim();
  if (!clean.startsWith("#")) return "#090d14";
  let r = 248;
  let g = 250;
  let b = 252;
  if (clean.length === 7) {
    r = Number.parseInt(clean.slice(1, 3), 16) || 0;
    g = Number.parseInt(clean.slice(3, 5), 16) || 0;
    b = Number.parseInt(clean.slice(5, 7), 16) || 0;
  } else if (clean.length === 4) {
    r = Number.parseInt(clean[1] + clean[1], 16) || 0;
    g = Number.parseInt(clean[2] + clean[2], 16) || 0;
    b = Number.parseInt(clean[3] + clean[3], 16) || 0;
  }
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.56 ? "#090d14" : "#ffffff";
}

// ============================================================================
// 4. STYLED NOVEL DIALOGUE WINDOW & TRUE VECTOR COMIC SPEECH BUBBLES
// ============================================================================

function hexWithOpacity(hexOrRgba: string, opacity: number): string {
  const clean = hexOrRgba.trim();
  if (clean.startsWith("#") && (clean.length === 7 || clean.length === 4)) {
    let r = 9;
    let g = 13;
    let b = 20;
    if (clean.length === 7) {
      r = Number.parseInt(clean.slice(1, 3), 16) || 0;
      g = Number.parseInt(clean.slice(3, 5), 16) || 0;
      b = Number.parseInt(clean.slice(5, 7), 16) || 0;
    } else {
      r = Number.parseInt(clean[1] + clean[1], 16) || 0;
      g = Number.parseInt(clean[2] + clean[2], 16) || 0;
      b = Number.parseInt(clean[3] + clean[3], 16) || 0;
    }
    return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, opacity)).toFixed(2)})`;
  }
  return clean;
}

function resolveFontClass(fontFamily?: string): string {
  switch (fontFamily) {
    case "serif":
      return "font-serif";
    case "mono":
      return "font-mono-tech";
    case "display":
      return "font-display";
    default:
      return "font-sans";
  }
}

export function StyledNovelDialogueBox({
  speaker,
  fallbackTitle,
  text,
  isTyping,
  canAdvance,
  stepLabel,
  advanceLabel,
  skipLabel,
  theme,
  speakerColorOverride,
  baseFontSize = 17,
  compactPreview = false,
  onClick,
}: {
  speaker?: string;
  fallbackTitle?: string;
  text: string;
  isTyping?: boolean;
  canAdvance?: boolean;
  stepLabel?: string;
  advanceLabel?: string;
  skipLabel?: string;
  theme?: DialogueBoxTheme;
  speakerColorOverride?: string;
  baseFontSize?: number;
  compactPreview?: boolean;
  onClick?: () => void;
}) {
  const isEn = useLocaleStore((s) => s.locale) === "en";
  const t: DialogueBoxTheme = {
    ...DEFAULT_DIALOGUE_THEME,
    ...(theme ?? {}),
  };

  const customFamilyId =
    t.fontFamily === "custom" && t.customFontUrl
      ? ensureCustomFontRegistered(t.customFontUrl)
      : undefined;

  useEffect(() => {
    if (t.customFontUrl) {
      ensureCustomFontRegistered(t.customFontUrl);
    }
  }, [t.customFontUrl]);

  const op = t.bgOpacity > 0 ? t.bgOpacity : 0.92;
  const bgStyle: CSSProperties = {};
  if (t.bgType === "gradient") {
    bgStyle.background = `linear-gradient(135deg, ${hexWithOpacity(t.bgColor || "#090d14", op)}, ${hexWithOpacity(t.bgColorEnd || "#1d283a", op)})`;
  } else if (t.bgType === "imageFrame" && t.frameImageUrl) {
    bgStyle.backgroundColor = hexWithOpacity(
      t.bgColor || "#090d14",
      op * 0.75,
    );
    bgStyle.backgroundImage = `url(${t.frameImageUrl})`;
    bgStyle.backgroundSize = "100% 100%";
    bgStyle.backgroundRepeat = "no-repeat";
  } else {
    bgStyle.backgroundColor = hexWithOpacity(t.bgColor || "#090d14", op);
  }

  bgStyle.borderColor = t.borderColor || "rgba(255,255,255,0.24)";
  bgStyle.borderWidth = `${t.borderWidth ?? 1}px`;
  bgStyle.borderStyle = (t.borderWidth ?? 1) > 0 ? "solid" : "none";
  bgStyle.borderRadius = `${t.borderRadius ?? 6}px`;
  bgStyle.color = t.textColor || "#f8fafc";
  if (customFamilyId) {
    bgStyle.fontFamily = `"${customFamilyId}", sans-serif`;
  }

  const bottomPx = compactPreview
    ? Math.round((t.bottomOffset ?? 20) * 0.35)
    : (t.bottomOffset ?? 20);

  const effectiveFontSize = compactPreview
    ? 11
    : t.fontSize || baseFontSize || 17;

  const nameplateBg = speakerColorOverride || t.nameplateBg || "#f8fafc";
  const nameplateFg = speakerColorOverride
    ? pickContrastingInk(speakerColorOverride)
    : t.nameplateText || pickContrastingInk(nameplateBg);

  const alignHeaderClass =
    t.nameplatePos === "center"
      ? "justify-center"
      : t.nameplatePos === "right"
        ? "flex-row-reverse justify-between"
        : "justify-between";

  return (
    <div
      onClick={onClick}
      style={{
        ...bgStyle,
        bottom: compactPreview ? `${bottomPx}px` : undefined,
        marginBottom: !compactPreview
          ? `${Math.max(0, bottomPx - 16)}px`
          : undefined,
      }}
      className={`${
        compactPreview
          ? "absolute inset-x-2.5 z-25 p-2.5 shadow-xl"
          : "sm:absolute sm:inset-x-5 sm:bottom-5 z-25 cursor-pointer p-4 sm:p-6 shadow-2xl"
      } ${t.bgType === "glass" ? "backdrop-blur-md" : ""} ${customFamilyId ? "" : resolveFontClass(t.fontFamily)}`}
    >
      <div className={`flex items-center gap-2 ${alignHeaderClass}`}>
        {speaker ? (
          <span
            style={{
              backgroundColor: nameplateBg,
              color: nameplateFg,
              borderRadius: `${Math.min(8, t.borderRadius ?? 4)}px`,
            }}
            className={`${
              compactPreview
                ? "px-1.5 py-0.5 text-[9px]"
                : "px-2.5 py-0.5 text-[11px]"
            } font-graphic font-bold uppercase tracking-wider shadow-sm`}
          >
            {speaker}
          </span>
        ) : (
          <span className="font-mono-tech text-[10px] uppercase tracking-widest opacity-60">
            {fallbackTitle}
          </span>
        )}

        <div className="flex items-center gap-2">
          {stepLabel && (
            <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono-tech text-[10px] opacity-80">
              {stepLabel}
            </span>
          )}
          {canAdvance && !compactPreview && (
            <span className="inline-flex items-center gap-1 font-mono-tech text-[11px] uppercase tracking-wider opacity-75">
              {isTyping
                ? (skipLabel ?? (isEn ? "Skip" : "Пропустить"))
                : (advanceLabel ?? (isEn ? "Next" : "Далее"))}
              <ChevronRight className="h-3.5 w-3.5" />
            </span>
          )}
        </div>
      </div>

      <p
        style={{ fontSize: `${effectiveFontSize}px` }}
        className={`${
          compactPreview
            ? "mt-1.5 line-clamp-3 leading-snug"
            : "mt-3 min-h-[3.1rem] leading-relaxed"
        }`}
      >
        {text}
        {isTyping && (
          <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse bg-[var(--koma-accent)] align-middle" />
        )}
      </p>
    </div>
  );
}

// ============================================================================
// 5. SEAMLESS VECTOR SVG BUBBLE PATH GENERATORS (STARBURST SHOUT + CLEAN TAILS)
// ============================================================================

function buildShoutStarburstPath(
  tailSide: string,
  tailAngle: number,
): string {
  const cx = 120;
  const cy = 80;
  const spikes = 22;
  const totalVerts = spikes * 2;
  const pts: string[] = [];

  const targetTailRad =
    tailSide === "bottom"
      ? Math.PI / 2 + (tailAngle / 90) * 0.55
      : tailSide === "top"
        ? -Math.PI / 2 + (tailAngle / 90) * 0.55
        : tailSide === "left"
          ? Math.PI + (tailAngle / 90) * 0.45
          : tailSide === "right"
            ? (tailAngle / 90) * 0.45
            : null;

  let bestTailIdx = -1;
  if (targetTailRad !== null) {
    let bestDist = 999;
    for (let i = 0; i < totalVerts; i += 2) {
      const ang = (i / totalVerts) * Math.PI * 2 - Math.PI;
      const diff = Math.atan2(
        Math.sin(ang - targetTailRad),
        Math.cos(ang - targetTailRad),
      );
      if (Math.abs(diff) < bestDist) {
        bestDist = Math.abs(diff);
        bestTailIdx = i;
      }
    }
  }

  for (let i = 0; i < totalVerts; i++) {
    const ang = (i / totalVerts) * Math.PI * 2 - Math.PI;
    const isOuter = i % 2 === 0;
    const altBoost = i % 4 === 0 ? 1.0 : 0.91;
    let rx = isOuter ? 108 * altBoost : 79;
    let ry = isOuter ? 66 * altBoost : 48;
    if (i === bestTailIdx) {
      rx = 118;
      ry = 78;
    }
    const x = cx + Math.cos(ang) * rx;
    const y = cy + Math.sin(ang) * ry;
    pts.push(`${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  pts.push("Z");
  return pts.join(" ");
}

function buildRoundedRectWithTailPath(
  tailSide: string,
  tailAngle: number,
): string {
  const top = tailSide === "top" ? 26 : 6;
  const bot = tailSide === "bottom" ? 134 : 154;
  const left = tailSide === "left" ? 28 : 6;
  const right = tailSide === "right" ? 212 : 234;
  const r = 18;

  const shiftPct = Math.max(-0.28, Math.min(0.28, tailAngle / 100));
  const midX = (left + right) / 2 + (right - left) * shiftPct * 0.65;
  const midY = (top + bot) / 2 + (bot - top) * shiftPct * 0.65;
  const tipLeanX = tailAngle * 0.75;
  const tipLeanY = tailAngle * 0.55;

  const segs: string[] = [`M ${(left + r).toFixed(1)} ${top}`];

  // Top edge
  if (tailSide === "top") {
    const b1 = Math.max(left + r + 4, midX - 13);
    const b2 = Math.min(right - r - 4, midX + 13);
    const tipX = Math.max(12, Math.min(228, midX + tipLeanX));
    segs.push(
      `L ${b1.toFixed(1)} ${top}`,
      `L ${tipX.toFixed(1)} 3`,
      `L ${b2.toFixed(1)} ${top}`,
    );
  }
  segs.push(
    `L ${(right - r).toFixed(1)} ${top}`,
    `Q ${right} ${top} ${right} ${(top + r).toFixed(1)}`,
  );

  // Right edge
  if (tailSide === "right") {
    const b1 = Math.max(top + r + 4, midY - 12);
    const b2 = Math.min(bot - r - 4, midY + 12);
    const tipY = Math.max(12, Math.min(148, midY + tipLeanY));
    segs.push(
      `L ${right} ${b1.toFixed(1)}`,
      `L 237 ${tipY.toFixed(1)}`,
      `L ${right} ${b2.toFixed(1)}`,
    );
  }
  segs.push(
    `L ${right} ${(bot - r).toFixed(1)}`,
    `Q ${right} ${bot} ${(right - r).toFixed(1)} ${bot}`,
  );

  // Bottom edge
  if (tailSide === "bottom") {
    const b2 = Math.min(right - r - 4, midX + 14);
    const b1 = Math.max(left + r + 4, midX - 14);
    const tipX = Math.max(12, Math.min(228, midX + tipLeanX));
    segs.push(
      `L ${b2.toFixed(1)} ${bot}`,
      `L ${tipX.toFixed(1)} 157`,
      `L ${b1.toFixed(1)} ${bot}`,
    );
  }
  segs.push(
    `L ${(left + r).toFixed(1)} ${bot}`,
    `Q ${left} ${bot} ${left} ${(bot - r).toFixed(1)}`,
  );

  // Left edge
  if (tailSide === "left") {
    const b2 = Math.min(bot - r - 4, midY + 12);
    const b1 = Math.max(top + r + 4, midY - 12);
    const tipY = Math.max(12, Math.min(148, midY + tipLeanY));
    segs.push(
      `L ${left} ${b2.toFixed(1)}`,
      `L 3 ${tipY.toFixed(1)}`,
      `L ${left} ${b1.toFixed(1)}`,
    );
  }
  segs.push(
    `L ${left} ${(top + r).toFixed(1)}`,
    `Q ${left} ${top} ${(left + r).toFixed(1)} ${top}`,
    "Z",
  );

  return segs.join(" ");
}

function buildOvalOrCloudPath(
  isThought: boolean,
  tailSide: string,
  tailAngle: number,
): string {
  const top = tailSide === "top" ? 26 : 6;
  const bot = tailSide === "bottom" ? 132 : 154;
  const left = tailSide === "left" ? 28 : 6;
  const right = tailSide === "right" ? 212 : 234;
  const cx = (left + right) / 2;
  const cy = (top + bot) / 2;
  const rx = (right - left) / 2;
  const ry = (bot - top) / 2;

  if (isThought) {
    const steps = 96;
    const pts: string[] = [];
    for (let i = 0; i < steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const bump = 0.91 + 0.09 * Math.abs(Math.sin(ang * 6));
      const x = cx + Math.cos(ang) * rx * bump;
      const y = cy + Math.sin(ang) * ry * bump;
      pts.push(`${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    pts.push("Z");
    return pts.join(" ");
  }

  // Seamless Oval with merged pointed wedge tail
  const targetAng =
    tailSide === "bottom"
      ? Math.PI / 2 - (tailAngle / 90) * 0.45
      : tailSide === "top"
        ? -Math.PI / 2 + (tailAngle / 90) * 0.45
        : tailSide === "left"
          ? Math.PI + (tailAngle / 90) * 0.35
          : tailSide === "right"
            ? (tailAngle / 90) * 0.35
            : null;

  const steps = 72;
  const pts: string[] = [];
  let insertedTail = false;

  for (let i = 0; i < steps; i++) {
    const ang = (i / steps) * Math.PI * 2 - Math.PI;
    if (targetAng !== null && !insertedTail) {
      const diff = Math.atan2(
        Math.sin(ang - targetAng),
        Math.cos(ang - targetAng),
      );
      if (Math.abs(diff) < 0.14) {
        const a1 = targetAng - 0.14;
        const a2 = targetAng + 0.14;
        const x1 = cx + Math.cos(a1) * rx;
        const y1 = cy + Math.sin(a1) * ry;
        const x2 = cx + Math.cos(a2) * rx;
        const y2 = cy + Math.sin(a2) * ry;
        const tipAngle = targetAng + (tailAngle / 90) * 0.28;
        const tipX = Math.max(4, Math.min(236, cx + Math.cos(tipAngle) * (rx + 24)));
        const tipY = Math.max(3, Math.min(157, cy + Math.sin(tipAngle) * (ry + 24)));
        pts.push(
          `${pts.length === 0 ? "M" : "L"} ${x1.toFixed(1)} ${y1.toFixed(1)}`,
          `L ${tipX.toFixed(1)} ${tipY.toFixed(1)}`,
          `L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
        );
        insertedTail = true;
        continue;
      }
    }
    if (targetAng !== null) {
      const diff = Math.atan2(
        Math.sin(ang - targetAng),
        Math.cos(ang - targetAng),
      );
      if (Math.abs(diff) < 0.14) continue;
    }
    const x = cx + Math.cos(ang) * rx;
    const y = cy + Math.sin(ang) * ry;
    pts.push(`${pts.length === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  pts.push("Z");
  return pts.join(" ");
}

export function StyledSpeechBubbleContent({
  speaker,
  text,
  dialogueStyle,
  bubbleStyle,
  speakerColor,
  customFontUrl,
  fontSize = 15,
  compact = false,
  prefixIcon,
}: {
  speaker?: string;
  text: string;
  dialogueStyle: DialogueStyle;
  bubbleStyle?: BubbleStyle;
  speakerColor?: string;
  customFontUrl?: string;
  fontSize?: number;
  compact?: boolean;
  prefixIcon?: ReactNode;
}) {
  const customFamilyId = ensureCustomFontRegistered(customFontUrl);

  if (dialogueStyle === "sfxText") {
    return (
      <div
        style={{
          fontSize: compact ? "10px" : `${Math.max(13, fontSize)}px`,
          fontFamily: customFamilyId ? `"${customFamilyId}", sans-serif` : undefined,
        }}
        className="rotate-[-3deg] bg-[var(--koma-accent)] px-3 py-1 font-graphic font-bold uppercase tracking-wider text-white shadow-xl"
      >
        {prefixIcon}
        {text}
      </div>
    );
  }

  const bs: BubbleStyle = {
    ...DEFAULT_BUBBLE_STYLE,
    shape:
      dialogueStyle === "narrationBox"
        ? bubbleStyle?.shape || "roundedRect"
        : bubbleStyle?.shape || "oval",
    tailSide:
      dialogueStyle === "narrationBox"
        ? bubbleStyle?.tailSide || "none"
        : bubbleStyle?.tailSide || "bottom",
    ...(bubbleStyle ?? {}),
  };

  const isFrameless = bs.shape === "frameless";
  const isShout = bs.shape === "shout";
  const isThought = bs.shape === "thought";
  const isOval = bs.shape === "oval";
  const tailSide = bs.tailSide || "none";
  const tailAngle = bs.tailAngle || 0;

  if (isFrameless) {
    return (
      <div
        style={{
          color: bs.textColor || "#ffffff",
          fontSize: compact ? "10px" : `${Math.max(13, fontSize - 1)}px`,
          textShadow: "0 2px 10px rgba(0,0,0,0.85)",
          fontFamily: customFamilyId ? `"${customFamilyId}", sans-serif` : undefined,
        }}
        className="px-3 py-1.5 text-center font-semibold leading-snug"
      >
        {speaker && (
          <div
            style={{ color: speakerColor || "#38bdf8" }}
            className="mb-0.5 font-graphic text-[10px] font-bold uppercase tracking-wider"
          >
            {speaker}
          </div>
        )}
        <div className="inline-flex items-center gap-1">
          {prefixIcon}
          <span>{text}</span>
        </div>
      </div>
    );
  }

  const svgPath = isShout
    ? buildShoutStarburstPath(tailSide, tailAngle)
    : isOval || isThought
      ? buildOvalOrCloudPath(isThought, tailSide, tailAngle)
      : buildRoundedRectWithTailPath(tailSide, tailAngle);

  // Extra padding on the side where the tail or spikes protrude so text stays centered inside the body
  const padStyle: CSSProperties = {
    color: bs.textColor || "#11141a",
    fontSize: compact ? "10px" : `${Math.max(12, fontSize - 2)}px`,
    fontFamily: customFamilyId ? `"${customFamilyId}", sans-serif` : undefined,
    paddingLeft: isShout ? "28px" : tailSide === "left" ? "26px" : "20px",
    paddingRight: isShout ? "28px" : tailSide === "right" ? "26px" : "20px",
    paddingTop: isShout ? "22px" : tailSide === "top" ? "22px" : "13px",
    paddingBottom: isShout ? "22px" : tailSide === "bottom" ? "22px" : "13px",
  };

  const thoughtTipX = Math.max(36, Math.min(204, 120 + tailAngle * 1.4));
  const thoughtTipY = Math.max(30, Math.min(130, 80 + tailAngle * 0.9));

  return (
    <div
      style={{
        filter: bs.shadow
          ? "drop-shadow(0 8px 18px rgba(0, 0, 0, 0.42))"
          : undefined,
      }}
      className="relative inline-block max-w-full min-w-[110px]"
    >
      <svg
        viewBox="0 0 240 160"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      >
        <path
          d={svgPath}
          fill={bs.fillColor || "#ffffff"}
          stroke={bs.strokeColor || "#11141a"}
          strokeWidth={Math.max(1.5, (bs.strokeWidth ?? 2.5) * 1.15)}
          strokeLinejoin={isShout ? "miter" : "round"}
          strokeMiterlimit={isShout ? 8 : 3}
          vectorEffect="non-scaling-stroke"
        />
        {isThought && tailSide !== "none" && (
          <>
            <circle
              cx={
                tailSide === "left"
                  ? 18
                  : tailSide === "right"
                    ? 222
                    : thoughtTipX
              }
              cy={
                tailSide === "top"
                  ? 17
                  : tailSide === "bottom"
                    ? 143
                    : thoughtTipY
              }
              r="5.5"
              fill={bs.fillColor || "#ffffff"}
              stroke={bs.strokeColor || "#11141a"}
              strokeWidth={Math.max(1.5, bs.strokeWidth ?? 2)}
              vectorEffect="non-scaling-stroke"
            />
            <circle
              cx={
                tailSide === "left"
                  ? 7
                  : tailSide === "right"
                    ? 233
                    : thoughtTipX + (tailAngle >= 0 ? 5 : -5)
              }
              cy={
                tailSide === "top"
                  ? 6
                  : tailSide === "bottom"
                    ? 154
                    : thoughtTipY + 6
              }
              r="3.2"
              fill={bs.fillColor || "#ffffff"}
              stroke={bs.strokeColor || "#11141a"}
              strokeWidth={Math.max(1.2, bs.strokeWidth ?? 2)}
              vectorEffect="non-scaling-stroke"
            />
          </>
        )}
      </svg>

      <div
        style={padStyle}
        className={`relative z-10 leading-snug ${
          isShout
            ? "text-center font-extrabold tracking-tight"
            : isOval
              ? "text-center font-medium"
              : "font-medium"
        }`}
      >
        {speaker && (
          <div
            style={{ color: speakerColor || "#720f32" }}
            className="mb-0.5 font-graphic text-[10px] font-bold uppercase tracking-wider"
          >
            {speaker}
          </div>
        )}
        <div className="inline-flex items-center gap-1">
          {prefixIcon}
          <span>{text}</span>
        </div>
      </div>
    </div>
  );
}
