import { create } from "zustand";
import { persist } from "zustand/middleware";

export type DirectionOverride = "auto" | "rtl" | "ltr" | "scroll";
export type PageFitMode = "width" | "height";

interface ReaderSettingsState {
  directionOverride: DirectionOverride;
  pageFit: PageFitMode;
  maxStripWidth: number;
  fontSize: number;
  oledBlack: boolean;
  reducedMotion: boolean;
  isMuted: boolean;
  ambientVolume: number;
  sfxVolume: number;
  showAdultThumbnails: boolean;

  setDirectionOverride: (v: DirectionOverride) => void;
  setPageFit: (v: PageFitMode) => void;
  setMaxStripWidth: (px: number) => void;
  setFontSize: (px: number) => void;
  setOledBlack: (v: boolean) => void;
  setReducedMotion: (v: boolean) => void;
  toggleMute: () => void;
  setAmbientVolume: (v: number) => void;
  setSfxVolume: (v: number) => void;
  setShowAdultThumbnails: (v: boolean) => void;
}

export const useReaderSettingsStore = create<ReaderSettingsState>()(
  persist(
    (set, get) => ({
      directionOverride: "auto",
      pageFit: "width",
      maxStripWidth: 800,
      fontSize: 16,
      oledBlack: false,
      reducedMotion: false,
      isMuted: false,
      ambientVolume: 0.65,
      sfxVolume: 0.75,
      showAdultThumbnails: false,

      setDirectionOverride: (directionOverride) => set({ directionOverride }),
      setPageFit: (pageFit) => set({ pageFit }),
      setMaxStripWidth: (maxStripWidth) => set({ maxStripWidth }),
      setFontSize: (fontSize) => set({ fontSize }),
      setOledBlack: (oledBlack) => set({ oledBlack }),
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
    }),
    {
      name: "koma-reader-settings-v5",
      onRehydrateStorage: () => (state) => {
        if (state?.reducedMotion) {
          document.documentElement.dataset.reducedMotion = "true";
        }
      },
    },
  ),
);
