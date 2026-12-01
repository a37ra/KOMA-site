import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { SaveSlotDto, SessionSaveData } from "@/types/koma";

export interface ReadingBookmark {
  slug: string;
  title: string;
  coverUrl?: string | null;
  coverThumbhash?: string | null;
  chapterSlug: string;
  nodeId: string;
  nodeTitle: string;
  scrollPercent: number;
  saveData?: SessionSaveData;
  updatedAt: number;
}

export interface GuestSceneBookmark {
  projectSlug: string;
  chapterSlug: string;
  nodeId: string;
  nodeTitle: string;
  note: string;
  createdAt: number;
}

interface ReadingProgressState {
  ownerUserId: string | null;
  bookmarks: Record<string, ReadingBookmark>;
  discoveredEndings: Record<string, Record<string, { chapterSlug: string; nodeTitle: string }>>;
  sceneBookmarks: GuestSceneBookmark[];
  guestSaveSlots: Record<string, SaveSlotDto[]>;
  unlockedStoryAchievements: Record<string, true>;

  setOwnerUserId: (userId: string | null) => void;
  clearAllLocalProgress: () => void;
  saveProgress: (entry: Omit<ReadingBookmark, "updatedAt">) => void;
  pruneMissingProjects: (validSlugs: string[]) => void;
  markStoryAchievementSeen: (projectSlug: string, achId: string) => boolean;
  recordEnding: (
    slug: string,
    chapterSlug: string,
    nodeId: string,
    nodeTitle: string,
  ) => void;
  addGuestSceneBookmark: (bm: Omit<GuestSceneBookmark, "createdAt">) => void;
  putGuestSaveSlot: (slug: string, slot: SaveSlotDto) => void;
  removeGuestSaveSlot: (slug: string, slotNumber: number) => void;
  exportGuestSyncPayload: () => {
    progress: Array<{
      projectSlug: string;
      chapterSlug: string;
      nodeId: string;
      nodeTitle: string;
      scrollPercent: number;
      saveData: SessionSaveData;
      updatedAtMs: number;
    }>;
    unlockedEndings: Array<{
      projectSlug: string;
      chapterSlug: string;
      nodeId: string;
      nodeTitle: string;
    }>;
    bookmarks: Array<{
      projectSlug: string;
      chapterSlug: string;
      nodeId: string;
      nodeTitle: string;
      note: string;
    }>;
  };
}

export const useReadingProgressStore = create<ReadingProgressState>()(
  persist(
    (set, get) => ({
      ownerUserId: null,
      bookmarks: {},
      discoveredEndings: {},
      sceneBookmarks: [],
      guestSaveSlots: {},
      unlockedStoryAchievements: {},

      setOwnerUserId: (userId) => set({ ownerUserId: userId }),

      clearAllLocalProgress: () =>
        set({
          ownerUserId: null,
          bookmarks: {},
          discoveredEndings: {},
          sceneBookmarks: [],
          guestSaveSlots: {},
          unlockedStoryAchievements: {},
        }),

      markStoryAchievementSeen: (projectSlug, achId) => {
        const key = `${projectSlug}::${achId}`;
        if (get().unlockedStoryAchievements[key]) {
          return false;
        }
        set((state) => ({
          unlockedStoryAchievements: {
            ...state.unlockedStoryAchievements,
            [key]: true,
          },
        }));
        return true;
      },

      saveProgress: (entry) =>
        set((state) => ({
          bookmarks: {
            ...state.bookmarks,
            [entry.slug]: { ...entry, updatedAt: Date.now() },
          },
        })),

      pruneMissingProjects: (validSlugs) =>
        set((state) => {
          if (validSlugs.length === 0) {
            if (Object.keys(state.bookmarks).length === 0) return state;
            return { bookmarks: {} };
          }
          const validSet = new Set(validSlugs);
          let changed = false;
          const nextBookmarks: Record<string, ReadingBookmark> = {};
          for (const [slug, bm] of Object.entries(state.bookmarks)) {
            if (slug === "illusion-of-paradise" && validSet.has("azure-dome")) {
              changed = true;
              if (!state.bookmarks["azure-dome"]) {
                nextBookmarks["azure-dome"] = {
                  ...bm,
                  slug: "azure-dome",
                  title: "Лазурный Купол",
                };
              }
              continue;
            }
            if (validSet.has(slug)) {
              nextBookmarks[slug] = bm;
            } else {
              changed = true;
            }
          }
          if (!changed) return state;
          return { bookmarks: nextBookmarks };
        }),

      recordEnding: (slug, chapterSlug, nodeId, nodeTitle) =>
        set((state) => {
          const prevMap = state.discoveredEndings[slug] ?? {};
          if (prevMap[nodeId]) return state;
          return {
            discoveredEndings: {
              ...state.discoveredEndings,
              [slug]: {
                ...prevMap,
                [nodeId]: { chapterSlug, nodeTitle },
              },
            },
          };
        }),

      addGuestSceneBookmark: (bm) =>
        set((state) => {
          const filtered = state.sceneBookmarks.filter(
            (x) =>
              !(
                x.projectSlug === bm.projectSlug &&
                x.chapterSlug === bm.chapterSlug &&
                x.nodeId === bm.nodeId
              ),
          );
          return {
            sceneBookmarks: [{ ...bm, createdAt: Date.now() }, ...filtered],
          };
        }),

      putGuestSaveSlot: (slug, slot) =>
        set((state) => {
          const prev = (state.guestSaveSlots[slug] ?? []).filter(
            (s) => s.slotNumber !== slot.slotNumber,
          );
          return {
            guestSaveSlots: {
              ...state.guestSaveSlots,
              [slug]: [...prev, slot].sort((a, b) => a.slotNumber - b.slotNumber),
            },
          };
        }),

      removeGuestSaveSlot: (slug, slotNumber) =>
        set((state) => ({
          guestSaveSlots: {
            ...state.guestSaveSlots,
            [slug]: (state.guestSaveSlots[slug] ?? []).filter(
              (s) => s.slotNumber !== slotNumber,
            ),
          },
        })),

      exportGuestSyncPayload: () => {
        const s = get();
        const progress = Object.values(s.bookmarks)
          .filter((b): b is ReadingBookmark & { saveData: SessionSaveData } => Boolean(b.saveData))
          .map((b) => ({
            projectSlug: b.slug,
            chapterSlug: b.chapterSlug,
            nodeId: b.nodeId,
            nodeTitle: b.nodeTitle,
            scrollPercent: b.scrollPercent ?? 0,
            saveData: b.saveData,
            updatedAtMs: b.updatedAt,
          }));

        const unlockedEndings: Array<{
          projectSlug: string;
          chapterSlug: string;
          nodeId: string;
          nodeTitle: string;
        }> = [];
        for (const [projectSlug, map] of Object.entries(s.discoveredEndings)) {
          for (const [nodeId, meta] of Object.entries(map)) {
            unlockedEndings.push({
              projectSlug,
              chapterSlug: meta.chapterSlug || "ch-1",
              nodeId,
              nodeTitle: meta.nodeTitle || nodeId,
            });
          }
        }

        const bookmarks = s.sceneBookmarks.map((b) => ({
          projectSlug: b.projectSlug,
          chapterSlug: b.chapterSlug,
          nodeId: b.nodeId,
          nodeTitle: b.nodeTitle,
          note: b.note,
        }));

        return { progress, unlockedEndings, bookmarks };
      },
    }),
    { name: "koma-reading-progress-v3" },
  ),
);
