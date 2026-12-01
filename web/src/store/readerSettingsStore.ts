import { create } from "zustand";
import { persist } from "zustand/middleware";

export type DirectionOverride = "auto" | "rtl" | "ltr" | "scroll";
export type PageFitMode = "width" | "height";
export type ReaderThemeMode = "site" | "dark" | "light" | "oled";
export type TapZoneScope = "image" | "screen";
export type VnTextSpeedPreset = "instant" | "fast" | "normal" | "slow";
export type LnFontFamily = "default" | "serif" | "georgia" | "sans" | "mono";
export type LnPaperTheme =
  | "white"
  | "sage"
  | "paper"
  | "sepia"
  | "dark"
  | "oled"
  | "custom";
export type LnTextAlign = "left" | "justify";

interface ReaderSettingsState {
  directionOverride: DirectionOverride;
  pageFit: PageFitMode;
  readerTheme: ReaderThemeMode;
  tapZoneScope: TapZoneScope;
  upscaleImages: boolean;
  brightness: number;
  maxStripWidth: number;
  fontSize: number;
  oledBlack: boolean;
  hidePageNumbers: boolean;
  reducedMotion: boolean;
  isMuted: boolean;
  ambientVolume: number;
  sfxVolume: number;
  showAdultThumbnails: boolean;

  // Visual Novel dedicated preferences
  vnTextSpeed: VnTextSpeedPreset;
  vnAutoPlay: boolean;
  vnAutoDelaySec: number;
  vnBoxOpacity: number;

  // Light Novel / Ranobe dedicated preferences (RanobeLib-inspired)
  lnFontFamily: LnFontFamily;
  lnFontSize: number;
  lnLineHeight: number;
  lnPaperTheme: LnPaperTheme;
  lnCustomBg: string;
  lnCustomText: string;
  lnTextIndent: boolean;
  lnTextAlign: LnTextAlign;
  lnHideImages: boolean;
  lnHideChapterHeader: boolean;
  lnParagraphGap: number;
  lnContainerWidthPct: number;

  setDirectionOverride: (v: DirectionOverride) => void;
  setPageFit: (v: PageFitMode) => void;
  setReaderTheme: (v: ReaderThemeMode) => void;
  setTapZoneScope: (v: TapZoneScope) => void;
  setUpscaleImages: (v: boolean) => void;
  setBrightness: (pct: number) => void;
  setMaxStripWidth: (px: number) => void;
  setFontSize: (px: number) => void;
  setOledBlack: (v: boolean) => void;
  setHidePageNumbers: (v: boolean) => void;
  setReducedMotion: (v: boolean) => void;
  toggleMute: () => void;
  setAmbientVolume: (v: number) => void;
  setSfxVolume: (v: number) => void;
  setShowAdultThumbnails: (v: boolean) => void;

  setVnTextSpeed: (v: VnTextSpeedPreset) => void;
  setVnAutoPlay: (v: boolean) => void;
  setVnAutoDelaySec: (sec: number) => void;
  setVnBoxOpacity: (pct: number) => void;

  setLnFontFamily: (v: LnFontFamily) => void;
  setLnFontSize: (px: number) => void;
  setLnLineHeight: (v: number) => void;
  setLnPaperTheme: (v: LnPaperTheme) => void;
  setLnCustomBg: (hex: string) => void;
  setLnCustomText: (hex: string) => void;
  setLnTextIndent: (v: boolean) => void;
  setLnTextAlign: (v: LnTextAlign) => void;
  setLnHideImages: (v: boolean) => void;
  setLnHideChapterHeader: (v: boolean) => void;
  setLnParagraphGap: (px: number) => void;
  setLnContainerWidthPct: (pct: number) => void;
}

export const useReaderSettingsStore = create<ReaderSettingsState>()(
  persist(
    (set, get) => ({
      directionOverride: "auto",
      pageFit: "width",
      readerTheme: "dark",
      tapZoneScope: "image",
      upscaleImages: false,
      brightness: 100,
      maxStripWidth: 840,
      fontSize: 16,
      oledBlack: false,
      hidePageNumbers: false,
      reducedMotion: false,
      isMuted: false,
      ambientVolume: 0.65,
      sfxVolume: 0.75,
      showAdultThumbnails: true,

      vnTextSpeed: "normal",
      vnAutoPlay: false,
      vnAutoDelaySec: 2.5,
      vnBoxOpacity: 92,

      lnFontFamily: "default",
      lnFontSize: 16,
      lnLineHeight: 1.6,
      lnPaperTheme: "dark",
      lnCustomBg: "#0f1219",
      lnCustomText: "#e5e7eb",
      lnTextIndent: true,
      lnTextAlign: "left",
      lnHideImages: false,
      lnHideChapterHeader: false,
      lnParagraphGap: 10,
      lnContainerWidthPct: 52,

      setDirectionOverride: (directionOverride) => set({ directionOverride }),
      setPageFit: (pageFit) => set({ pageFit }),
      setReaderTheme: (readerTheme) =>
        set({
          readerTheme,
          oledBlack: readerTheme === "oled",
        }),
      setTapZoneScope: (tapZoneScope) => set({ tapZoneScope }),
      setUpscaleImages: (upscaleImages) => set({ upscaleImages }),
      setBrightness: (brightness) =>
        set({ brightness: Math.max(35, Math.min(100, brightness)) }),
      setMaxStripWidth: (maxStripWidth) =>
        set({ maxStripWidth: Math.max(520, Math.min(1440, maxStripWidth)) }),
      setFontSize: (fontSize) => set({ fontSize }),
      setOledBlack: (oledBlack) =>
        set({
          oledBlack,
          readerTheme: oledBlack ? "oled" : "dark",
        }),
      setHidePageNumbers: (hidePageNumbers) => set({ hidePageNumbers }),
      setReducedMotion: (reducedMotion) => {
        if (reducedMotion) {
          document.documentElement.dataset.reducedMotion = "true";
        } else {
          delete document.documentElement.dataset.reducedMotion;
        }
        set({ reducedMotion });
      },
      toggleMute: () => set({ isMuted: !get().isMuted }),
      setAmbientVolume: (ambientVolume) => set({ ambientVolume }),
      setSfxVolume: (sfxVolume) => set({ sfxVolume }),
      setShowAdultThumbnails: () => set({ showAdultThumbnails: true }),

      setVnTextSpeed: (vnTextSpeed) => set({ vnTextSpeed }),
      setVnAutoPlay: (vnAutoPlay) => set({ vnAutoPlay }),
      setVnAutoDelaySec: (sec) =>
        set({ vnAutoDelaySec: Math.max(1, Math.min(8, Number(sec.toFixed(1)))) }),
      setVnBoxOpacity: (pct) =>
        set({ vnBoxOpacity: Math.max(35, Math.min(100, Math.round(pct))) }),

      setLnFontFamily: (lnFontFamily) => set({ lnFontFamily }),
      setLnFontSize: (px) =>
        set({ lnFontSize: Math.max(13, Math.min(28, Math.round(px))) }),
      setLnLineHeight: (v) =>
        set({ lnLineHeight: Math.max(1.2, Math.min(2.2, Number(v.toFixed(1)))) }),
      setLnPaperTheme: (lnPaperTheme) => {
        const presetHex: Record<string, [string, string]> = {
          white: ["#ffffff", "#18191c"],
          sage: ["#dce5e2", "#182420"],
          paper: ["#f5efe0", "#2a241b"],
          sepia: ["#dfcba0", "#2b2013"],
          dark: ["#161922", "#e9ecf5"],
          oled: ["#090a0d", "#eceef4"],
        };
        const pair = presetHex[lnPaperTheme];
        if (pair) {
          set({ lnPaperTheme, lnCustomBg: pair[0], lnCustomText: pair[1] });
        } else {
          set({ lnPaperTheme });
        }
      },
      setLnCustomBg: (lnCustomBg) =>
        set({ lnCustomBg, lnPaperTheme: "custom" }),
      setLnCustomText: (lnCustomText) =>
        set({ lnCustomText, lnPaperTheme: "custom" }),
      setLnTextIndent: (lnTextIndent) => set({ lnTextIndent }),
      setLnTextAlign: (lnTextAlign) => set({ lnTextAlign }),
      setLnHideImages: (lnHideImages) => set({ lnHideImages }),
      setLnHideChapterHeader: (lnHideChapterHeader) =>
        set({ lnHideChapterHeader }),
      setLnParagraphGap: (px) =>
        set({ lnParagraphGap: Math.max(0, Math.min(32, Math.round(px))) }),
      setLnContainerWidthPct: (pct) =>
        set({ lnContainerWidthPct: Math.max(35, Math.min(95, Math.round(pct))) }),
    }),
    {
      name: "koma-reader-settings-v7",
      onRehydrateStorage: () => (state) => {
        if (state?.reducedMotion) {
          document.documentElement.dataset.reducedMotion = "true";
        }
      },
    },
  ),
);
