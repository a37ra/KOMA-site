import { create } from "zustand";
import {
  demoLoginAccount,
  fetchMe,
  loginAccount,
  logoutAccount,
  oauthSignIn,
  registerAccount,
  syncGuestStateToServer,
} from "@/lib/api";
import { useReadingProgressStore } from "@/store/readingProgressStore";
import type { UserPublic } from "@/types/koma";

export type PendingAuthAction = null | "author-hub" | "create-title";

interface AuthState {
  user: UserPublic | null;
  unreadNotifications: number;
  demoMode: boolean;
  oauthMockMode: boolean;
  lanBaseUrl: string | null;
  currentStreak: number;
  initialized: boolean;
  authModalOpen: boolean;
  pendingAction: PendingAuthAction;
  setAuthModalOpen: (open: boolean, pending?: PendingAuthAction) => void;
  clearPendingAction: () => void;
  setUser: (user: UserPublic | null) => void;
  setUnreadNotifications: (count: number) => void;
  refreshMe: () => Promise<void>;
  login: (login: string, password: string) => Promise<UserPublic>;
  demoLogin: (role?: "author" | "admin") => Promise<UserPublic>;
  register: (payload: {
    username: string;
    email: string;
    password: string;
    displayName?: string;
  }) => Promise<UserPublic>;
  oauthLogin: (
    provider: "google" | "github" | "discord" | "telegram",
    customUsername?: string,
  ) => Promise<UserPublic>;
  logout: () => Promise<void>;
}

async function mergeGuestDataAfterLogin(): Promise<void> {
  try {
    const payload = useReadingProgressStore.getState().exportGuestSyncPayload();
    if (
      payload.progress.length > 0 ||
      payload.unlockedEndings.length > 0 ||
      payload.bookmarks.length > 0
    ) {
      await syncGuestStateToServer(payload);
    }
  } catch {
    // non-fatal sync error
  }
}

function syncLocalProgressOwner(nextUser: UserPublic | null): boolean {
  const store = useReadingProgressStore.getState();
  if (!nextUser) {
    return false;
  }
  if (store.ownerUserId && store.ownerUserId !== nextUser.id) {
    // Switched from a different user account on the same device: prevent cross-account data bleed
    store.clearAllLocalProgress();
    useReadingProgressStore.getState().setOwnerUserId(nextUser.id);
    return false;
  }
  const wasGuest = store.ownerUserId === null;
  store.setOwnerUserId(nextUser.id);
  return wasGuest;
}

const envAllowsDemo = import.meta.env.VITE_DEMO_MODE === "true";

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  unreadNotifications: 0,
  demoMode: false,
  oauthMockMode: false,
  lanBaseUrl: null,
  currentStreak: 0,
  initialized: false,
  authModalOpen: false,
  pendingAction: null,

  setAuthModalOpen: (open, pending = null) =>
    set((prev) => ({
      authModalOpen: open,
      pendingAction: open ? pending : prev.pendingAction,
    })),

  clearPendingAction: () => set({ pendingAction: null }),
  setUser: (user) => set({ user }),
  setUnreadNotifications: (unreadNotifications) => set({ unreadNotifications }),

  refreshMe: async () => {
    try {
      const res = await fetchMe();
      syncLocalProgressOwner(res.user);
      set({
        user: res.user,
        unreadNotifications: res.unreadNotifications,
        demoMode: envAllowsDemo && Boolean(res.demoMode),
        oauthMockMode: Boolean(res.oauthMockMode),
        lanBaseUrl: res.lanBaseUrl ?? null,
        currentStreak: res.currentStreak ?? 0,
        initialized: true,
      });
    } catch {
      set({ user: null, unreadNotifications: 0, initialized: true });
    }
  },

  login: async (login, password) => {
    const res = await loginAccount({ login, password });
    const shouldMergeGuest = syncLocalProgressOwner(res.user);
    set({ user: res.user, authModalOpen: false });
    if (shouldMergeGuest) {
      await mergeGuestDataAfterLogin();
    }
    void get().refreshMe();
    return res.user;
  },

  demoLogin: async (role = "author") => {
    const res = await demoLoginAccount(role);
    const shouldMergeGuest = syncLocalProgressOwner(res.user);
    set({ user: res.user, authModalOpen: false });
    if (shouldMergeGuest) {
      await mergeGuestDataAfterLogin();
    }
    void get().refreshMe();
    return res.user;
  },

  register: async (payload) => {
    const res = await registerAccount(payload);
    const shouldMergeGuest = syncLocalProgressOwner(res.user);
    set({ user: res.user, authModalOpen: false });
    if (shouldMergeGuest) {
      await mergeGuestDataAfterLogin();
    }
    void get().refreshMe();
    return res.user;
  },

  oauthLogin: async (provider, customUsername) => {
    const res = await oauthSignIn(
      provider,
      customUsername ? { username: customUsername } : undefined,
    );
    const shouldMergeGuest = syncLocalProgressOwner(res.user);
    set({ user: res.user, authModalOpen: false });
    if (shouldMergeGuest) {
      await mergeGuestDataAfterLogin();
    }
    void get().refreshMe();
    return res.user;
  },

  logout: async () => {
    await logoutAccount();
    useReadingProgressStore.getState().clearAllLocalProgress();
    set({
      user: null,
      unreadNotifications: 0,
      currentStreak: 0,
      pendingAction: null,
    });
  },
}));
