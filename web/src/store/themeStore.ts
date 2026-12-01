import { create } from "zustand";

export type KomaPalette = "midnight-berry" | "wind-atrium" | "quiet-grove";
export type ThemeMode = "dark" | "light";

export interface PaletteMeta {
  id: KomaPalette;
  name: string;
  japanese: string;
  subtitle: string;
  subtitleEn: string;
  recommendedMode: ThemeMode;
  swatches: [string, string, string, string, string];
}

export const PALETTES: PaletteMeta[] = [
  {
    id: "midnight-berry",
    name: "Midnight Berry",
    japanese: "夜明けのベリー",
    subtitle: "Ночной индиго, океанский неон и багровый акцент",
    subtitleEn: "Midnight indigo, ocean neon, and crimson accent",
    recommendedMode: "dark",
    swatches: ["#16202b", "#114665", "#720f32", "#7b445a", "#d1d1d6"],
  },
  {
    id: "wind-atrium",
    name: "Wind Atrium",
    japanese: "風のアトリウム",
    subtitle: "Светлый туман, прохладное стекло и тёплый графит",
    subtitleEn: "Pale mist, cool glass, and warm graphite",
    recommendedMode: "light",
    swatches: ["#e5e3de", "#b9cece", "#95c8cc", "#959595", "#5d5a53"],
  },
  {
    id: "quiet-grove",
    name: "Quiet Grove",
    japanese: "草花のまどろみ",
    subtitle: "Ботанический рассвет, травяной лист и оливковая пастель",
    subtitleEn: "Botanical dawn, herbal leaf, and olive pastel",
    recommendedMode: "light",
    swatches: ["#dfdbd6", "#a6a495", "#c2c08a", "#375a17", "#11201e"],
  },
];

const STORAGE_KEY = "koma_theme_v1";

function applyDomTheme(palette: KomaPalette, mode: ThemeMode) {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-palette", palette);
  document.documentElement.setAttribute("data-mode", mode);
}

function loadInitialTheme(): { palette: KomaPalette; mode: ThemeMode } {
  if (typeof window === "undefined") {
    return { palette: "midnight-berry", mode: "dark" };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { palette?: KomaPalette; mode?: ThemeMode };
      if (
        parsed.palette &&
        ["midnight-berry", "wind-atrium", "quiet-grove"].includes(parsed.palette) &&
        parsed.mode &&
        ["dark", "light"].includes(parsed.mode)
      ) {
        applyDomTheme(parsed.palette, parsed.mode);
        return { palette: parsed.palette, mode: parsed.mode };
      }
    }
  } catch {
    // ignore storage errors
  }
  applyDomTheme("midnight-berry", "dark");
  return { palette: "midnight-berry", mode: "dark" };
}

interface ThemeState {
  palette: KomaPalette;
  mode: ThemeMode;
  setPalette: (palette: KomaPalette, mode?: ThemeMode) => void;
  setMode: (mode: ThemeMode) => void;
  toggleOppositeTheme: () => void;
}

const initial = loadInitialTheme();

export const useThemeStore = create<ThemeState>((set, get) => ({
  palette: initial.palette,
  mode: initial.mode,
  setPalette: (palette, mode) => {
    const meta = PALETTES.find((p) => p.id === palette);
    const nextMode = mode ?? meta?.recommendedMode ?? get().mode;
    applyDomTheme(palette, nextMode);
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ palette, mode: nextMode }),
      );
    } catch {
      // ignore
    }
    set({ palette, mode: nextMode });
  },
  setMode: (mode) => {
    const { palette } = get();
    applyDomTheme(palette, mode);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ palette, mode }));
    } catch {
      // ignore
    }
    set({ mode });
  },
  toggleOppositeTheme: () => {
    const { palette, mode } = get();
    let nextPalette = palette;
    let nextMode: ThemeMode = mode === "dark" ? "light" : "dark";

    // Signature opposite switch: Midnight Berry Dark <-> Wind Atrium Light
    if (palette === "midnight-berry" && mode === "dark") {
      nextPalette = "wind-atrium";
      nextMode = "light";
    } else if (palette === "wind-atrium" && mode === "light") {
      nextPalette = "midnight-berry";
      nextMode = "dark";
    }

    applyDomTheme(nextPalette, nextMode);
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ palette: nextPalette, mode: nextMode }),
      );
    } catch {
      // ignore
    }
    set({ palette: nextPalette, mode: nextMode });
  },
}));
