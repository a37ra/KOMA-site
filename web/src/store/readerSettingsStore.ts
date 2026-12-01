import { create } from "zustand";
import { persist } from "zustand/middleware";

export type DirectionOverride = "auto" | "rtl" | "ltr" | "scroll";
export type PageFitMode = "width" | "height";
export type ReaderThemeMode = "site" | "dark" | "light" | "oled";
export type TapZoneScope = "image" | "screen";
export type VnTextSpeedPreset = "instant" | "fast" | "normal" | "slow";
export type LnFontFamily = "serif" | "sans" | "mono";
export type LnPaperTheme = "dark" | "paper" | "sepia" | "oled";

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

  // Light Novel / Ranobe dedicated preferences
  lnFontFamily: LnFontFamily;
  lnLineHeight: number;
  lnPaperTheme: LnPaperTheme;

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
  setLnLineHeight: (v: number) => void;
  setLnPaperTheme: (v: LnPaperTheme) => void;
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
      showAdultThumbnails: false,

      vnTextSpeed: "normal",
      vnAutoPlay: false,
      vnAutoDelaySec: 2.5,
      vnBoxOpacity: 92,

      lnFontFamily: "serif",
      lnLineHeight: 1.8,
      lnPaperTheme: "dark",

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
      setShowAdultThumbnails: (showAdultThumbnails) => set({ showAdultThumbnails }),

      setVnTextSpeed: (vnTextSpeed) => set({ vnTextSpeed }),
      setVnAutoPlay: (vnAutoPlay) => set({ vnAutoPlay }),
      setVnAutoDelaySec: (sec) =>
        set({ vnAutoDelaySec: Math.max(1, Math.min(8, Number(sec.toFixed(1)))) }),
      setVnBoxOpacity: (pct) =>
        set({ vnBoxOpacity: Math.max(35, Math.min(100, Math.round(pct))) }),

      setLnFontFamily: (lnFontFamily) => set({ lnFontFamily }),
      setLnLineHeight: (lnLineHeight) => set({ lnLineHeight }),
      setLnPaperTheme: (lnPaperTheme) => set({ lnPaperTheme }),
    }),
    {
      name: "koma-reader-settings-v6",
      onRehydrateStorage: () => (state) => {
        if (state?.reducedMotion) {
          document.documentElement.dataset.reducedMotion = "true";
        }
      },
    },
  ),
);
