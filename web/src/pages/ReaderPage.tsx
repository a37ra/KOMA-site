import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowLeft,
  Bookmark,
  Bug,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FastForward,
  GitBranch,
  History,
  Images,
  Lock,
  Maximize2,
  MessageSquare,
  MoreHorizontal,
  QrCode,
  Save,
  Send,
  Settings,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  createSceneBookmark,
  fetchChapter,
  fetchChapterReactions,
  fetchComments,
  fetchProject,
  fetchSaveSlots,
  postComment,
  putSaveSlot,
  recordAnalyticsEvent,
  removeSaveSlot,
  saveReadingProgressToServer,
  submitSceneIssueReport,
  toggleChapterReactionApi,
  unlockStoryAchievementApi,
  voteCommentApi,
} from "@/lib/api";
import { KomaRuntimeSession } from "@/lib/wasmCore";
import { formatStoryAchievementText } from "@/lib/genresAndDuration";
import { useLocaleStore } from "@/lib/i18n";
import { useAuthStore } from "@/store/authStore";
import { useReaderSettingsStore } from "@/store/readerSettingsStore";
import { useReadingProgressStore } from "@/store/readingProgressStore";
import { RanobeDownloadMenu } from "@/components/RanobeDownloadMenu";
import {
  type BranchMapSnapshot,
  type ChapterReactionKey,
  type ChapterReactionsDto,
  type ChapterRecord,
  type CommentDto,
  type NodeAchievement,
  type ProjectDetailResponse,
  type RuntimeSnapshot,
  type SaveSlotDto,
  type SocialLinks,
} from "@/types/koma";
import { AchievementIcon } from "@/components/AchievementIcon";
import {
  CommentFormattingToolbar,
  FormattedCommentText,
  handleTelegramFormatKeyDown,
  hasTelegramFormatting,
} from "@/components/FormattedCommentText";
import {
  CommentRulesModal,
  CommentVoteBar,
  type CommentSortMode,
} from "@/components/title/CommentsSection";
import {
  formatSocialBrandLabel,
  SocialBrandIcon,
} from "@/components/SocialBrandIcon";
import {
  AgeWarningModal,
  isMatureConfirmedForSlug,
  recordMatureConfirmation,
} from "@/components/SafetyAndSupportModals";
import { ReaderViewport } from "@/components/reader/ReaderViewport";
import { AmbientThemeBackdrop } from "@/components/AmbientThemeBackdrop";
import { pickBestUrl } from "@/components/TiledArtwork";
import { UserAvatar } from "@/components/UserAvatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import {
  BacklogModal,
  BranchMapModal,
  ReaderSettingsModal,
  ReportIssueModal,
  SaveSlotsModal,
} from "@/components/reader/ReaderDrawers";
import { QrShareModal } from "@/components/QrShareModal";
import { Button } from "@/components/ui/Button";

const EMPTY_ENDINGS_MAP: Record<
  string,
  { chapterSlug: string; nodeTitle: string }
> = {};
const EMPTY_SLOTS: SaveSlotDto[] = [];

const REACTION_META: Array<{
  key: ChapterReactionKey;
  emoji: string;
  labelRu: string;
  labelEn: string;
}> = [
  { key: "fire", emoji: "🔥", labelRu: "Огонь", labelEn: "Fire" },
  { key: "heart", emoji: "❤️", labelRu: "Любовь", labelEn: "Love" },
  { key: "shock", emoji: "😱", labelRu: "Поворот!", labelEn: "Plot Twist!" },
  { key: "tears", emoji: "😭", labelRu: "Стекло", labelEn: "Tears" },
  { key: "clap", emoji: "👏", labelRu: "Браво", labelEn: "Bravo" },
];

export function ReaderPage() {
  const { slug = "azure-dome", chapterSlug } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const previewToken = searchParams.get("preview");
  const isPreviewMode = Boolean(previewToken);
  const navigate = useNavigate();

  const locale = useLocaleStore((s) => s.locale);
  const isEn = locale === "en";
  const user = useAuthStore((s) => s.user);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);
  const initialized = useAuthStore((s) => s.initialized);
  const refreshMe = useAuthStore((s) => s.refreshMe);
  const settings = useReaderSettingsStore();

  useEffect(() => {
    if (!initialized) {
      void refreshMe();
    }
  }, [initialized, refreshMe]);

  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [chapter, setChapter] = useState<ChapterRecord | null>(null);
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot | null>(null);
  const [branchMap, setBranchMap] = useState<BranchMapSnapshot | null>(null);
  const [serverSlots, setServerSlots] = useState<SaveSlotDto[]>([]);
  const [reactions, setReactions] = useState<ChapterReactionsDto>({
    counts: {},
    viewerReactions: [],
  });
  const [chapterComments, setChapterComments] = useState<CommentDto[]>([]);
  const [commentSort, setCommentSort] = useState<CommentSortMode>("newest");
  const [commentRulesOpen, setCommentRulesOpen] = useState(false);
  const [commentInput, setCommentInput] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const commentTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollSaveTimerRef = useRef<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hudHidden, setHudHidden] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [unlockedBanner, setUnlockedBanner] = useState<NodeAchievement | null>(
    null,
  );
  const achTimerRef = useRef<number | null>(null);

  const [qrOpen, setQrOpen] = useState(false);
  const [backlogOpen, setBacklogOpen] = useState(false);
  const [branchMapOpen, setBranchMapOpen] = useState(false);
  const [savesOpen, setSavesOpen] = useState(false);
  const [cgGalleryOpen, setCgGalleryOpen] = useState(false);
  const [zoomedCgUrl, setZoomedCgUrl] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [ageGateOpen, setAgeGateOpen] = useState(false);
  const [pageProg, setPageProg] = useState<{ cur: number; total: number }>({
    cur: 1,
    total: 1,
  });
  const [scrollProg, setScrollProg] = useState<number>(0);
  const commentsSectionRef = useRef<HTMLElement | null>(null);

  const sessionRef = useRef<KomaRuntimeSession | null>(null);
  const pendingSlotRef = useRef<SaveSlotDto | null>(null);
  const scrollPctRef = useRef<number>(0);
  const sessionKeyRef = useRef<string>(
    `rs-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`,
  );
  const firstViewTrackedRef = useRef<boolean>(false);
  const allPreviouslyVisitedRef = useRef<Set<string>>(new Set());

  const makeVisitKey = useCallback(
    (projSlug: string, chapSlug: string, nodeId: string) =>
      `${projSlug}:${chapSlug}:${nodeId}`,
    [],
  );

  const saveLocalProgress = useReadingProgressStore((s) => s.saveProgress);
  const recordLocalEnding = useReadingProgressStore((s) => s.recordEnding);
  const markStoryAchievementSeen = useReadingProgressStore(
    (s) => s.markStoryAchievementSeen,
  );
  const addGuestSceneBookmark = useReadingProgressStore(
    (s) => s.addGuestSceneBookmark,
  );
  const putGuestSaveSlot = useReadingProgressStore((s) => s.putGuestSaveSlot);
  const removeGuestSaveSlot = useReadingProgressStore(
    (s) => s.removeGuestSaveSlot,
  );
  const guestSlots = useReadingProgressStore(
    (s) => s.guestSaveSlots[slug] ?? EMPTY_SLOTS,
  );
  const localEndingsMap = useReadingProgressStore(
    (s) => s.discoveredEndings[slug] ?? EMPTY_ENDINGS_MAP,
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2400);
  }, []);

  const persistSnapshot = useCallback(
    (
      nextSnap: RuntimeSnapshot,
      proj: ProjectDetailResponse,
      ch: ChapterRecord,
    ) => {
      setSnapshot(nextSnap);
      if (sessionRef.current) {
        setBranchMap(sessionRef.current.branchMap());
      }

      // Mark earlier nodes in the playthrough (all visited except current active node) as historically read
      for (const v of nextSnap.visitedNodes) {
        if (v !== nextSnap.currentNodeId) {
          allPreviouslyVisitedRef.current.add(
            makeVisitKey(proj.project.slug, ch.slug, v),
          );
        }
      }

      if (isPreviewMode) {
        return;
      }

      const saveData = sessionRef.current?.exportSave();
      if (saveData) {
        saveLocalProgress({
          slug: proj.project.slug,
          title: proj.project.title,
          coverUrl: proj.project.coverUrl,
          coverThumbhash: proj.project.coverThumbhash,
          chapterSlug: ch.slug,
          nodeId: nextSnap.currentNodeId,
          nodeTitle: nextSnap.title,
          scrollPercent: scrollPctRef.current,
          saveData,
        });

        if (user) {
          saveReadingProgressToServer(proj.project.slug, {
            chapterSlug: ch.slug,
            nodeId: nextSnap.currentNodeId,
            nodeTitle: nextSnap.title,
            scrollPercent: scrollPctRef.current,
            saveData,
            isEnding: nextSnap.isEnding,
          }).catch(() => {});
        }
      }

      if (nextSnap.isEnding) {
        allPreviouslyVisitedRef.current.add(
          makeVisitKey(proj.project.slug, ch.slug, nextSnap.currentNodeId),
        );
        recordLocalEnding(
          proj.project.slug,
          ch.slug,
          nextSnap.currentNodeId,
          nextSnap.title,
        );
      }

      // Custom Author Story Achievement Unlock (pops up top-center banner!)
      const ach = nextSnap.achievement;
      if (ach && ach.id.trim() && ach.title.trim()) {
        const triggerBanner = () => {
          if (achTimerRef.current) {
            window.clearTimeout(achTimerRef.current);
          }
          setUnlockedBanner(ach);
          achTimerRef.current = window.setTimeout(
            () => setUnlockedBanner(null),
            4800,
          );
        };

        if (user) {
          unlockStoryAchievementApi(proj.project.slug, {
            chapterSlug: ch.slug,
            nodeId: nextSnap.currentNodeId,
            achId: ach.id,
            title: ach.title,
            description: ach.description ?? "",
            icon: ach.icon || "sparkles",
          })
            .then((res) => {
              const firstLocal = markStoryAchievementSeen(
                proj.project.slug,
                ach.id,
              );
              if (res.newlyUnlocked || firstLocal) {
                triggerBanner();
              }
            })
            .catch(() => {});
        } else if (markStoryAchievementSeen(proj.project.slug, ach.id)) {
          triggerBanner();
        }
      }

      recordAnalyticsEvent(proj.project.slug, {
        chapterSlug: ch.slug,
        sessionKey: sessionKeyRef.current,
        eventType: "scene_enter",
        nodeId: nextSnap.currentNodeId,
        isFirstView: !firstViewTrackedRef.current,
      });
      firstViewTrackedRef.current = true;
    },
    [
      makeVisitKey,
      isPreviewMode,
      saveLocalProgress,
      recordLocalEnding,
      markStoryAchievementSeen,
      user,
    ],
  );

  const initSession = useCallback(
    async (
      proj: ProjectDetailResponse,
      ch: ChapterRecord,
      options?: {
        resumeAllowed?: boolean;
        jumpNodeId?: string | null;
        isStale?: () => boolean;
      },
    ) => {
      const resumeAllowed = options?.resumeAllowed ?? true;
      const jumpNodeId = options?.jumpNodeId ?? null;
      const isStale = options?.isStale ?? (() => false);

      const session = await KomaRuntimeSession.create(ch.storyGraph, locale);
      if (isStale()) {
        session.dispose();
        return;
      }

      sessionRef.current?.dispose();
      sessionRef.current = session;

      // Seed historical visited set scoped by project:chapter:nodeId
      const serverProg = proj.viewer.progress;
      if (serverProg?.chapterSlug) {
        for (const nid of serverProg.saveData?.visitedNodes ?? []) {
          allPreviouslyVisitedRef.current.add(
            makeVisitKey(proj.project.slug, serverProg.chapterSlug, nid),
          );
        }
      }
      const localBm =
        useReadingProgressStore.getState().bookmarks[proj.project.slug];
      if (localBm?.chapterSlug) {
        for (const nid of localBm.saveData?.visitedNodes ?? []) {
          allPreviouslyVisitedRef.current.add(
            makeVisitKey(proj.project.slug, localBm.chapterSlug, nid),
          );
        }
      }

      let snap = session.snapshot();
      let savedScrollPct = 0;

      const pendingSlot = pendingSlotRef.current;
      if (pendingSlot && pendingSlot.chapterSlug === ch.slug) {
        pendingSlotRef.current = null;
        savedScrollPct = pendingSlot.scrollPercent ?? 0;
        try {
          snap = session.restoreSave(pendingSlot.saveData);
        } catch {
          // fallback cleanly if graph changed
        }
      } else {
        const serverMatching =
          serverProg?.chapterSlug === ch.slug ? serverProg : null;
        const localMatching =
          localBm?.chapterSlug === ch.slug ? localBm : null;
        const candidate = serverMatching?.saveData ?? localMatching?.saveData;

        if (resumeAllowed || jumpNodeId) {
          if (!jumpNodeId) {
            savedScrollPct =
              serverMatching?.scrollPercent ?? localMatching?.scrollPercent ?? 0;
          }
          if (
            candidate &&
            candidate.currentNodeId &&
            (jumpNodeId ||
              candidate.currentNodeId !== ch.storyGraph.entryNodeId)
          ) {
            try {
              snap = session.restoreSave(candidate);
            } catch {
              // fallback cleanly if graph schema changed
            }
          }
        }

        if (jumpNodeId) {
          try {
            snap = session.jumpToNode(jumpNodeId, isPreviewMode);
          } catch {
            // fallback to restored or entry node if target has no checkpoint
          }
        }
      }

      scrollPctRef.current = savedScrollPct;
      persistSnapshot(snap, proj, ch);

      // Restore exact vertical Webtoon scroll offset once tiles lay out their aspect-ratio boxes
      if (
        savedScrollPct > 0.03 &&
        (ch.storyGraph.renderMode === "manhwaScroll" ||
          useReaderSettingsStore.getState().directionOverride === "scroll")
      ) {
        window.setTimeout(() => {
          if (isStale()) return;
          const maxScroll = Math.max(
            0,
            document.documentElement.scrollHeight - window.innerHeight,
          );
          if (maxScroll > 80) {
            window.scrollTo({
              top: Math.round(maxScroll * savedScrollPct),
              behavior: "auto",
            });
          }
        }, 160);
      }
    },
    [locale, isPreviewMode, makeVisitKey, persistSnapshot],
  );

  const initSessionRef = useRef(initSession);
  initSessionRef.current = initSession;

  // Sync live locale changes into active WASM session without reloading chapter
  useEffect(() => {
    if (!sessionRef.current) return;
    try {
      const next = sessionRef.current.setLocale(locale);
      setSnapshot(next);
      setBranchMap(sessionRef.current.branchMap());
    } catch {
      // ignore
    }
  }, [locale]);

  // Separate effect for user save slots (does not reset reading session on auth refresh)
  useEffect(() => {
    if (!user?.id) {
      setServerSlots([]);
      return;
    }
    let cancelled = false;
    fetchSaveSlots(slug)
      .then((s) => {
        if (!cancelled) setServerSlots(s);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.id, slug]);

  // Separate effect for chapter reactions & comments
  useEffect(() => {
    const pSlug = detail?.project.slug;
    const cSlug = chapter?.slug;
    if (!pSlug || !cSlug) return;
    let cancelled = false;
    fetchChapterReactions(pSlug, cSlug)
      .then((rx) => {
        if (!cancelled) setReactions(rx);
      })
      .catch(() => {});
    fetchComments(pSlug, { chapter: cSlug })
      .then((cms) => {
        if (!cancelled) setChapterComments(cms);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [detail?.project.slug, chapter?.slug, user?.id]);

  useEffect(() => {
    if (!initialized) return;
    let cancelled = false;
    const freshRequested = searchParams.get("fresh") === "1";
    const jumpRequested = searchParams.get("node");

    setLoading(true);
    setError(null);
    firstViewTrackedRef.current = false;

    fetchProject(slug, previewToken)
      .then(async (d) => {
        if (cancelled) return;
        setDetail(d);
        if (
          d.project.ageRating === "18+" &&
          !d.viewer.canManage &&
          !isMatureConfirmedForSlug(d.project.slug)
        ) {
          setAgeGateOpen(true);
        } else {
          setAgeGateOpen(false);
        }
        let targetChapter = d.activeChapter ?? null;
        if (chapterSlug && targetChapter?.slug !== chapterSlug) {
          targetChapter = await fetchChapter(slug, chapterSlug, previewToken);
        }
        if (!targetChapter) {
          throw new Error(
            useLocaleStore.getState().locale === "en"
              ? "This work has no published chapters yet."
              : "В этом произведении пока нет опубликованных глав.",
          );
        }
        if (cancelled) return;
        setChapter(targetChapter);
        await initSessionRef.current(d, targetChapter, {
          resumeAllowed: !freshRequested,
          jumpNodeId: jumpRequested,
          isStale: () => cancelled,
        });
        if (!cancelled && (freshRequested || jumpRequested)) {
          const cleaned = new URLSearchParams(searchParams);
          cleaned.delete("fresh");
          cleaned.delete("node");
          setSearchParams(cleaned, { replace: true });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : useLocaleStore.getState().locale === "en"
                ? "Failed to open work"
                : "Не удалось открыть произведение",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (scrollSaveTimerRef.current) {
        window.clearTimeout(scrollSaveTimerRef.current);
        scrollSaveTimerRef.current = null;
      }
      if (achTimerRef.current) {
        window.clearTimeout(achTimerRef.current);
        achTimerRef.current = null;
      }
      sessionRef.current?.dispose();
      sessionRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialized, slug, chapterSlug, previewToken]);

  const handleAdvance = useCallback(() => {
    if (!sessionRef.current || !detail || !chapter) return;
    try {
      const prevNodeId = snapshot?.currentNodeId;
      const next = sessionRef.current.advanceNext();
      if (prevNodeId) {
        allPreviouslyVisitedRef.current.add(
          makeVisitKey(detail.project.slug, chapter.slug, prevNodeId),
        );
      }
      scrollPctRef.current = 0;
      persistSnapshot(next, detail, chapter);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : isEn
            ? "Cannot advance from this scene yet."
            : "Переход из этой сцены пока недоступен.",
      );
    }
  }, [detail, chapter, snapshot?.currentNodeId, makeVisitKey, persistSnapshot, showToast, isEn]);

  const handleChoose = useCallback(
    (edgeId: string) => {
      if (!sessionRef.current || !detail || !chapter || !snapshot) return;
      try {
        const prevNodeId = snapshot.currentNodeId;
        const next = sessionRef.current.choose(edgeId);
        allPreviouslyVisitedRef.current.add(
          makeVisitKey(detail.project.slug, chapter.slug, prevNodeId),
        );
        if (!isPreviewMode) {
          recordAnalyticsEvent(detail.project.slug, {
            chapterSlug: chapter.slug,
            sessionKey: sessionKeyRef.current,
            eventType: "choice_pick",
            nodeId: prevNodeId,
            edgeId,
          });
        }
        scrollPctRef.current = 0;
        persistSnapshot(next, detail, chapter);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : isEn
              ? "Choice is currently unavailable."
              : "Этот вариант выбора сейчас недоступен.",
        );
      }
    },
    [detail, chapter, snapshot, isPreviewMode, makeVisitKey, persistSnapshot, showToast, isEn],
  );

  const handleStepBack = useCallback(() => {
    if (!sessionRef.current || !detail || !chapter) return;
    try {
      persistSnapshot(sessionRef.current.stepBack(), detail, chapter);
    } catch {
      // ignore if at root
    }
  }, [detail, chapter, persistSnapshot]);

  const handleJumpToNode = useCallback(
    (targetNodeId: string) => {
      if (!sessionRef.current || !detail || !chapter) return;
      try {
        const next = sessionRef.current.jumpToNode(
          targetNodeId,
          isPreviewMode,
        );
        persistSnapshot(next, detail, chapter);
        showToast(isEn ? `Jumped to: ${next.title}` : `Переход: ${next.title}`);
      } catch {
        showToast(
          isEn
            ? "You can only jump to previously visited scenes."
            : "Переход возможен только к уже открытым сценам.",
        );
      }
    },
    [detail, chapter, isPreviewMode, persistSnapshot, showToast, isEn],
  );

  // Skip Read: fast-forwards strictly through scenes already read in earlier runs, stopping before unread scenes or choices
  const handleSkipRead = useCallback(() => {
    if (!sessionRef.current || !detail || !chapter) return;
    let curr = sessionRef.current.snapshot();
    let skipped = 0;
    try {
      while (
        curr.canAdvanceNext &&
        curr.availableChoices.length === 0 &&
        curr.kind !== "puzzle" &&
        !curr.isEnding &&
        allPreviouslyVisitedRef.current.has(
          makeVisitKey(detail.project.slug, chapter.slug, curr.currentNodeId),
        ) &&
        skipped < 32
      ) {
        curr = sessionRef.current.advanceNext();
        skipped += 1;
      }
    } catch {
      // stop cleanly on transition guard
    }
    if (skipped > 0) {
      persistSnapshot(curr, detail, chapter);
      showToast(
        isEn
          ? `Skipped read scenes: ${skipped}`
          : `Пропущено прочитанных сцен: ${skipped}`,
      );
    } else {
      showToast(
        isEn
          ? "A choice or unread scene is ahead."
          : "Впереди выбор или новая сцена.",
      );
    }
  }, [detail, chapter, makeVisitKey, persistSnapshot, showToast, isEn]);

  const handleFireTrigger = useCallback(
    (triggerId: string) => {
      if (!sessionRef.current || !detail || !chapter) return;
      try {
        const res = sessionRef.current.fireTrigger(triggerId);
        if (res.fired) {
          persistSnapshot(res.snapshot, detail, chapter);
        }
      } catch {
        // ignore
      }
    },
    [detail, chapter, persistSnapshot],
  );

  const handleResolvePuzzle = useCallback(
    (passed: boolean) => {
      if (!sessionRef.current || !detail || !chapter) return;
      try {
        const prevNodeId = snapshot?.currentNodeId;
        const nextSnap = sessionRef.current.resolvePuzzle(passed);
        if (prevNodeId) {
          allPreviouslyVisitedRef.current.add(
            makeVisitKey(detail.project.slug, chapter.slug, prevNodeId),
          );
        }
        persistSnapshot(nextSnap, detail, chapter);
      } catch {
        showToast(
          isEn
            ? "No story transition configured for this puzzle yet."
            : "Для этой загадки ещё не настроен сюжетный переход.",
        );
      }
    },
    [detail, chapter, snapshot?.currentNodeId, makeVisitKey, persistSnapshot, showToast, isEn],
  );

  const handleRestart = useCallback(() => {
    if (detail && chapter) {
      void initSession(detail, chapter, { resumeAllowed: false });
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, [detail, chapter, initSession]);

  const handleBookmarkScene = async () => {
    if (!detail || !chapter || !snapshot) return;
    try {
      if (user) {
        await createSceneBookmark(detail.project.slug, {
          chapterSlug: chapter.slug,
          nodeId: snapshot.currentNodeId,
          nodeTitle: snapshot.title,
        });
      }
      addGuestSceneBookmark({
        projectSlug: detail.project.slug,
        chapterSlug: chapter.slug,
        nodeId: snapshot.currentNodeId,
        nodeTitle: snapshot.title,
        note: "",
      });
      showToast(
        isEn
          ? "Panel saved to profile bookmarks."
          : "Кадр сохранён в закладки профиля.",
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : isEn
            ? "Failed to save bookmark."
            : "Не удалось сохранить закладку.",
      );
    }
  };

  const handleSaveToSlot = async (slotNumber: number) => {
    if (!sessionRef.current || !detail || !chapter || !snapshot) return;
    try {
      const saveData = sessionRef.current.exportSave();
      const label = `${chapter.title} · ${snapshot.title}`;

      if (user) {
        const updated = await putSaveSlot(detail.project.slug, slotNumber, {
          label,
          chapterSlug: chapter.slug,
          nodeId: snapshot.currentNodeId,
          nodeTitle: snapshot.title,
          scrollPercent: scrollPctRef.current,
          saveData,
        });
        setServerSlots(updated);
      } else {
        putGuestSaveSlot(detail.project.slug, {
          id: `guest-slot-${slotNumber}`,
          slotNumber,
          label,
          chapterSlug: chapter.slug,
          nodeId: snapshot.currentNodeId,
          nodeTitle: snapshot.title,
          scrollPercent: scrollPctRef.current,
          saveData,
          updatedAt: new Date().toISOString(),
        });
      }
      showToast(
        isEn ? `Saved to slot 0${slotNumber}` : `Сохранено в слот 0${slotNumber}`,
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : isEn
            ? "Failed to save slot."
            : "Не удалось записать слот.",
      );
    }
  };

  const handleLoadSlot = async (slot: SaveSlotDto) => {
    if (!detail || !chapter || !sessionRef.current) return;
    try {
      if (slot.chapterSlug !== chapter.slug) {
        pendingSlotRef.current = slot;
        const qs = previewToken
          ? `?preview=${encodeURIComponent(previewToken)}`
          : "";
        navigate(`/read/${detail.project.slug}/${slot.chapterSlug}${qs}`);
      } else {
        const snap = sessionRef.current.restoreSave(slot.saveData);
        scrollPctRef.current = slot.scrollPercent ?? 0;
        persistSnapshot(snap, detail, chapter);
      }
      showToast(
        isEn
          ? `Loaded slot 0${slot.slotNumber}`
          : `Загружен слот 0${slot.slotNumber}`,
      );
    } catch (err) {
      pendingSlotRef.current = null;
      showToast(
        err instanceof Error
          ? err.message
          : isEn
            ? "Failed to load save slot."
            : "Не удалось загрузить сохранение.",
      );
    }
  };

  const handleDeleteSlot = async (slotNumber: number) => {
    if (!detail) return;
    try {
      if (user) {
        const updated = await removeSaveSlot(detail.project.slug, slotNumber);
        setServerSlots(updated);
      } else {
        removeGuestSaveSlot(detail.project.slug, slotNumber);
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : isEn
            ? "Failed to clear slot."
            : "Не удалось очистить слот.",
      );
    }
  };

  const activeSlots = user ? serverSlots : guestSlots;

  const chapterEndingNodeIds = useMemo(
    () =>
      new Set(
        (chapter?.storyGraph.nodes ?? [])
          .filter((n) => n.kind === "ending")
          .map((n) => n.id),
      ),
    [chapter?.storyGraph.nodes],
  );

  const discoveredEndingsCount = useMemo(() => {
    if (!chapter) return 0;
    const set = new Set<string>();
    for (const [nodeId, meta] of Object.entries(localEndingsMap)) {
      if (meta.chapterSlug === chapter.slug && chapterEndingNodeIds.has(nodeId)) {
        set.add(nodeId);
      }
    }
    for (const id of detail?.viewer.unlockedEndingIds ?? []) {
      if (chapterEndingNodeIds.has(id)) {
        set.add(id);
      }
    }
    return set.size;
  }, [chapter, chapterEndingNodeIds, localEndingsMap, detail?.viewer.unlockedEndingIds]);

  const totalEndingsCount = Math.max(1, chapterEndingNodeIds.size);

  const effectiveFormat =
    snapshot?.effectiveRenderMode ??
    chapter?.storyGraph.renderMode ??
    detail?.project.primaryFormat;
  const hasChapterAudio = useMemo(
    () =>
      Boolean(
        chapter?.storyGraph.nodes.some((n) =>
          n.layers.some((l) => l.content.type === "audio"),
        ),
      ),
    [chapter?.storyGraph.nodes],
  );
  const allowAudio =
    effectiveFormat === "visualNovel" ||
    effectiveFormat === "hybridComic" ||
    effectiveFormat === "lightNovel" ||
    hasChapterAudio;
  const isInteractiveHud =
    effectiveFormat !== "lightNovel" &&
    (effectiveFormat === "visualNovel" ||
      effectiveFormat === "hybridComic" ||
      Boolean(
        chapter?.storyGraph.edges.some((e) => e.trigger.type === "choice"),
      ));

  const sortedChapters = useMemo(
    () =>
      [...(detail?.chapters ?? [])].sort(
        (a, b) =>
          (a.volumeNumber ?? 1) - (b.volumeNumber ?? 1) ||
          a.chapterNumber - b.chapterNumber,
      ),
    [detail?.chapters],
  );

  const currentChapterIdx = useMemo(
    () =>
      chapter
        ? sortedChapters.findIndex((c) => c.slug === chapter.slug)
        : -1,
    [sortedChapters, chapter],
  );

  const prevChapter =
    currentChapterIdx > 0 ? sortedChapters[currentChapterIdx - 1] : null;
  const nextChapter =
    currentChapterIdx >= 0 && currentChapterIdx + 1 < sortedChapters.length
      ? sortedChapters[currentChapterIdx + 1]
      : null;

  const buildChapterUrl = useCallback(
    (targetChapterSlug: string) => {
      const p = new URLSearchParams();
      p.set("fresh", "1");
      if (previewToken) {
        p.set("preview", previewToken);
      }
      return `/read/${slug}/${targetChapterSlug}?${p.toString()}`;
    },
    [slug, previewToken],
  );

  const handleGoNextChapter = useCallback(() => {
    if (!nextChapter) return;
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    navigate(buildChapterUrl(nextChapter.slug));
  }, [nextChapter, navigate, buildChapterUrl]);

  const handleGoPrevChapter = useCallback(() => {
    if (!prevChapter) return;
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    navigate(buildChapterUrl(prevChapter.slug));
  }, [prevChapter, navigate, buildChapterUrl]);

  const isScrollMode =
    settings.directionOverride === "scroll" ||
    (settings.directionOverride === "auto" &&
      effectiveFormat === "manhwaScroll");

  const hudProgressPct = isScrollMode
    ? Math.min(100, Math.max(2, Math.round(scrollProg * 100)))
    : Math.min(
        100,
        Math.max(
          2,
          Math.round((pageProg.cur / Math.max(1, pageProg.total)) * 100),
        ),
      );

  const readerBgStyle = useMemo(() => {
    if (settings.readerTheme === "oled" || settings.oledBlack) {
      return { backgroundColor: "#000000", color: "#f1f3f9" };
    }
    if (settings.readerTheme === "light") {
      return { backgroundColor: "#f3f4f7", color: "#12151e" };
    }
    if (settings.readerTheme === "dark") {
      return { backgroundColor: "#0c0f15", color: "#eef2f8" };
    }
    return undefined;
  }, [settings.readerTheme, settings.oledBlack]);

  const handleReaderBack = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    const targetSlug = detail?.project.slug ?? slug;
    if (isPreviewMode) {
      navigate(`/studio/${targetSlug}`);
      return;
    }
    const histIdx =
      typeof window.history.state?.idx === "number"
        ? window.history.state.idx
        : 0;
    if (histIdx > 0) {
      navigate(-1);
    } else {
      navigate(`/title/${targetSlug}`);
    }
  }, [detail?.project.slug, isPreviewMode, navigate, slug]);

  return (
    <div
      style={readerBgStyle}
      className="relative min-h-dvh flex flex-col bg-[var(--koma-bg)] text-[var(--koma-text)] pb-safe transition-colors"
    >
      {!settings.oledBlack && settings.readerTheme !== "oled" && (
        <AmbientThemeBackdrop intensity="subtle" />
      )}
      {/* MangaLib-Inspired Top Reader HUD with < Глава X > Switcher & Progress Bar */}
      {!hudHidden && (
        <header className="sticky top-0 z-40 border-b border-white/10 bg-[#14171f]/95 text-[#f1f3f9] pt-safe backdrop-blur-md">
          <div className="mx-auto flex h-13 max-w-[1440px] items-center justify-between gap-2 px-2.5 sm:px-6">
            {/* Left: Back + Title + < Оглавление · Глава X > */}
            <div className="flex items-center gap-2 sm:gap-4 min-w-0">
              <button
                type="button"
                onClick={handleReaderBack}
                className="relative z-10 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/80 hover:bg-white/15 hover:text-white active:scale-95 transition-all cursor-pointer"
                title={isEn ? "Go back" : "Назад"}
                aria-label={isEn ? "Go back" : "Назад"}
              >
                <ArrowLeft className="h-4 w-4" />
              </button>

              <Link
                to={`/title/${detail?.project.slug ?? slug}`}
                className="min-w-0 max-w-[125px] sm:max-w-[260px] hover:opacity-90"
              >
                {detail?.project.subtitle && (
                  <div className="hidden sm:block truncate text-[10px] text-white/55 leading-tight">
                    {detail.project.subtitle}
                  </div>
                )}
                <div className="truncate text-xs sm:text-sm font-bold leading-tight text-white">
                  {detail?.project.title ?? (isEn ? "Loading..." : "Загрузка...")}
                </div>
              </Link>

              {/* Chapter Switcher: < Оглавление / Глава X > */}
              {chapter && (
                <div className="flex items-center gap-0.5 sm:gap-1 border-l border-white/12 pl-2 sm:pl-3 min-w-0">
                  <button
                    type="button"
                    disabled={!prevChapter}
                    onClick={handleGoPrevChapter}
                    title={
                      prevChapter
                        ? `${isEn ? "Prev:" : "Пред.:"} ${prevChapter.title}`
                        : isEn
                          ? "First chapter"
                          : "Первая глава"
                    }
                    className="inline-flex h-8 w-7 items-center justify-center rounded-md text-white/75 hover:bg-white/10 hover:text-white disabled:opacity-25 disabled:pointer-events-none cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>

                  {sortedChapters.length > 1 ? (
                    <div className="relative min-w-0">
                      <div className="hidden sm:block text-[10px] text-white/50 leading-none mb-0.5 px-1">
                        {isEn ? "Table of contents" : "Оглавление"}
                      </div>
                      <select
                        value={chapter.slug}
                        onChange={(e) =>
                          navigate(buildChapterUrl(e.target.value))
                        }
                        className="max-w-[115px] sm:max-w-[190px] truncate rounded bg-transparent px-1 py-0.5 text-xs font-bold text-white focus:outline-none cursor-pointer"
                      >
                        {sortedChapters.map((ch) => (
                          <option
                            key={ch.id}
                            value={ch.slug}
                            className="bg-[#16181f] text-white"
                          >
                            {isEn ? "V." : "Т."}
                            {ch.volumeNumber ?? 1} ·{" "}
                            {isEn ? "Ch." : "Гл."}
                            {ch.chapterNumber} · {ch.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="px-1.5 min-w-0">
                      <div className="hidden sm:block text-[10px] text-white/50 leading-none mb-0.5">
                        {isEn ? "Chapter" : "Оглавление"}
                      </div>
                      <div className="truncate max-w-[110px] sm:max-w-[180px] text-xs font-bold text-white">
                        {chapter.title}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={!nextChapter}
                    onClick={handleGoNextChapter}
                    title={
                      nextChapter
                        ? `${isEn ? "Next:" : "След.:"} ${nextChapter.title}`
                        : isEn
                          ? "Latest chapter"
                          : "Последняя глава"
                    }
                    className="inline-flex h-8 w-7 items-center justify-center rounded-md text-white/75 hover:bg-white/10 hover:text-white disabled:opacity-25 disabled:pointer-events-none cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Right: Clean Reader Action Icons */}
            <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
              {detail && effectiveFormat === "lightNovel" && (
                <RanobeDownloadMenu
                  compact
                  slug={detail.project.slug}
                  title={detail.project.title}
                />
              )}
              {allowAudio && (
                <button
                  type="button"
                  onClick={settings.toggleMute}
                  title={isEn ? "Audio Mute" : "Звук"}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  {settings.isMuted ? (
                    <VolumeX className="h-4 w-4 text-rose-400" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
              )}
              {isInteractiveHud && (
                <>
                  {snapshot?.canAdvanceNext &&
                    snapshot.availableChoices.length === 0 && (
                      <button
                        type="button"
                        onClick={handleSkipRead}
                        title={
                          isEn
                            ? "Skip already read scenes"
                            : "Пропустить прочитанное"
                        }
                        className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <FastForward className="h-4 w-4" />
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => setBacklogOpen(true)}
                    title={isEn ? "Backlog" : "История реплик"}
                    className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <History className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setBranchMapOpen(true)}
                    title={isEn ? "Branch Map" : "Карта развилок"}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 text-xs font-semibold text-white hover:bg-white/15 cursor-pointer"
                  >
                    <GitBranch className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                    <span className="hidden lg:inline">
                      {isEn ? "Branches" : "Ветки"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSavesOpen(true)}
                    title={isEn ? "Save slots" : "Слоты сохранений"}
                    className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <Save className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCgGalleryOpen(true)}
                    title={isEn ? "Unlocked CG Gallery" : "Галерея открытых иллюстраций (CG)"}
                    className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <Images className="h-4 w-4" />
                  </button>
                </>
              )}

              {/* Bookmark */}
              <button
                type="button"
                onClick={handleBookmarkScene}
                title={
                  isEn ? "Bookmark this page" : "Закладка на текущей странице"
                }
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-400 hover:bg-white/10 cursor-pointer"
              >
                <Bookmark className="h-4 w-4 fill-current" />
              </button>

              {/* Jump to Chapter Comments */}
              <button
                type="button"
                onClick={() =>
                  commentsSectionRef.current?.scrollIntoView({
                    behavior: "smooth",
                  })
                }
                title={isEn ? "Chapter comments" : "Комментарии к главе"}
                className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <MessageSquare className="h-4 w-4" />
              </button>

              {/* Report Issue */}
              <button
                type="button"
                onClick={() => setReportOpen(true)}
                title={isEn ? "Report issue" : "Сообщить об ошибке"}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-amber-300 cursor-pointer"
              >
                <Bug className="h-4 w-4" />
              </button>

              {/* Fullscreen */}
              <button
                type="button"
                onClick={() => {
                  if (document.fullscreenElement) {
                    (
                      screen.orientation as unknown as { unlock?: () => void }
                    )?.unlock?.();
                    document.exitFullscreen().catch(() => {});
                  } else {
                    document.documentElement
                      .requestFullscreen()
                      .then(() => {
                        if (
                          effectiveFormat === "visualNovel" ||
                          effectiveFormat === "hybridComic" ||
                          effectiveFormat === "comicPagedLtr"
                        ) {
                          (
                            screen.orientation as unknown as {
                              lock?: (m: string) => Promise<void>;
                            }
                          )
                            ?.lock?.("landscape")
                            ?.catch(() => {});
                        }
                      })
                      .catch(() => {});
                  }
                }}
                title={isEn ? "Fullscreen (F)" : "Полный экран (F)"}
                className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <Maximize2 className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setQrOpen(true)}
                title={isEn ? "QR Share" : "Открыть по QR"}
                className="hidden md:inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <QrCode className="h-4 w-4" />
              </button>

              {/* Mobile Quick Menu (< sm) for Backlog, Save Slots, CG Gallery, Skip & Comments */}
              <div className="relative sm:hidden">
                <button
                  type="button"
                  onClick={() => setMobileToolsOpen((v) => !v)}
                  title={isEn ? "Reader Tools" : "Меню читалки"}
                  aria-label={isEn ? "Reader Tools" : "Меню читалки"}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    mobileToolsOpen
                      ? "bg-white/15 text-white"
                      : "text-white/80 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
                {mobileToolsOpen && (
                  <>
                    <div
                      onClick={() => setMobileToolsOpen(false)}
                      className="fixed inset-0 z-40"
                    />
                    <div className="absolute right-0 top-10 z-50 w-52 rounded-xl border border-white/15 bg-[#161922] p-1.5 text-xs text-white shadow-2xl space-y-0.5">
                      {isInteractiveHud && (
                        <>
                          {snapshot?.canAdvanceNext &&
                            snapshot.availableChoices.length === 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMobileToolsOpen(false);
                                  handleSkipRead();
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/10 cursor-pointer"
                              >
                                <FastForward className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                                <span>
                                  {isEn ? "Skip read scenes" : "Пропустить прочитанное"}
                                </span>
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => {
                              setMobileToolsOpen(false);
                              setBacklogOpen(true);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/10 cursor-pointer"
                          >
                            <History className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                            <span>{isEn ? "Dialogue Backlog" : "История реплик"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMobileToolsOpen(false);
                              setSavesOpen(true);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/10 cursor-pointer"
                          >
                            <Save className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                            <span>{isEn ? "Save Slots" : "Слоты сохранений"}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMobileToolsOpen(false);
                              setCgGalleryOpen(true);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/10 cursor-pointer"
                          >
                            <Images className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                            <span>{isEn ? "CG Gallery" : "Галерея иллюстраций"}</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMobileToolsOpen(false);
                          commentsSectionRef.current?.scrollIntoView({
                            behavior: "smooth",
                          });
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/10 cursor-pointer"
                      >
                        <MessageSquare className="h-3.5 w-3.5 text-white/75" />
                        <span>{isEn ? "Chapter Comments" : "Комментарии"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileToolsOpen(false);
                          setQrOpen(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-white/10 cursor-pointer"
                      >
                        <QrCode className="h-3.5 w-3.5 text-white/75" />
                        <span>{isEn ? "QR Share" : "Открыть по QR"}</span>
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Right Slide-Over Settings Trigger */}
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                title={isEn ? "Reader Settings" : "Настройки читалки"}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  settingsOpen
                    ? "bg-[var(--koma-accent)] text-white"
                    : "text-white/85 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Thin Chapter Progress Bar at Bottom of HUD */}
          <div className="h-[2px] w-full bg-white/10 overflow-hidden">
            <div
              style={{ width: `${hudProgressPct}%` }}
              className="h-full bg-white transition-all duration-200"
            />
          </div>
        </header>
      )}

      {/* Top-Center Custom Story Achievement Unlock Notification */}
      <AnimatePresence>
        {unlockedBanner &&
          (() => {
            const achText = formatStoryAchievementText(
              {
                id: unlockedBanner.id,
                title: unlockedBanner.title,
                description: unlockedBanner.description ?? "",
              },
              locale,
            );
            return (
              <motion.div
                key={unlockedBanner.id}
                initial={{ opacity: 0, y: -36, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -24, scale: 0.96 }}
                transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                onClick={() => setUnlockedBanner(null)}
                className="fixed top-16 left-1/2 z-50 flex w-[92vw] max-w-md -translate-x-1/2 cursor-pointer items-center gap-3.5 border border-[var(--koma-accent)] bg-[#0c1118]/96 px-4 py-3 text-white shadow-2xl backdrop-blur-md"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center border border-[var(--koma-accent)] bg-[var(--koma-accent)]/20 text-[var(--koma-accent)]">
                  <AchievementIcon
                    icon={unlockedBanner.icon}
                    className="h-5 w-5"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-mono-tech text-[10px] font-bold uppercase tracking-[0.22em] text-amber-300">
                    {isEn ? "ACHIEVEMENT UNLOCKED" : "ДОСТИЖЕНИЕ ОТКРЫТО"}
                  </div>
                  <div className="truncate font-display text-lg font-bold leading-snug">
                    {achText.title}
                  </div>
                  {achText.description && (
                    <div className="truncate text-[11px] text-white/75">
                      {achText.description}
                    </div>
                  )}
                </div>
              </motion.div>
            );
          })()}
      </AnimatePresence>

      {toast && (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-4 py-2 text-xs font-semibold shadow-2xl">
          {toast}
        </div>
      )}

      <main className="flex-1 px-2 py-4 sm:px-6 sm:py-7">
        {loading ? (
          <div className="mx-auto h-[70vh] max-w-4xl koma-skeleton border border-[var(--koma-border)]" />
        ) : error ? (
          <div className="mx-auto max-w-md border border-rose-500/40 bg-rose-500/10 p-6 text-center space-y-4">
            <div className="text-sm font-semibold text-rose-300">{error}</div>
            <Link to="/">
              <Button variant="secondary" size="sm">
                {isEn ? "Back to Catalog" : "Вернуться в каталог"}
              </Button>
            </Link>
          </div>
        ) : ageGateOpen ? (
          <div className="mx-auto flex h-[60vh] max-w-xl flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-6 text-center text-xs text-[var(--koma-text-muted)]">
            <Lock className="h-8 w-8 text-[var(--koma-accent)]" />
            <div className="font-display text-xl font-bold text-[var(--koma-text)]">
              {isEn ? "Age Confirmation Required (18+)" : "Требуется подтверждение возраста (18+)"}
            </div>
            <p>
              {isEn
                ? "Confirm your age in the dialog to load chapter illustrations and audio."
                : "Подтвердите совершеннолетие в окне предупреждения, чтобы загрузить иллюстрации и звук главы."}
            </p>
          </div>
        ) : snapshot ? (
          <>
            <ReaderViewport
              snapshot={snapshot}
              chapterGraph={chapter?.storyGraph}
              chapterTitle={chapter?.title}
              authorName={detail?.project.authorName}
              authorUsername={detail?.project.authorUsername}
              allowAudio={allowAudio}
              studioUrl={
                detail?.viewer.canManage
                  ? `/studio/${detail.project.slug}?chapter=${chapter?.slug ?? "ch-1"}`
                  : undefined
              }
              totalEndingsCount={totalEndingsCount}
              discoveredEndingsCount={discoveredEndingsCount}
              nextChapterTitle={
                nextChapter
                  ? `#${nextChapter.chapterNumber.toString().padStart(2, "0")} ${nextChapter.title}`
                  : undefined
              }
              onGoNextChapter={nextChapter ? handleGoNextChapter : undefined}
              onPageProgress={(cur, total) => setPageProg({ cur, total })}
              onAdvanceNext={handleAdvance}
              onChoose={handleChoose}
              onResolvePuzzle={handleResolvePuzzle}
              onStepBack={handleStepBack}
              onFireTrigger={handleFireTrigger}
              onJumpToNode={handleJumpToNode}
              onRestart={handleRestart}
              onToggleHud={() => setHudHidden((v) => !v)}
              onScrollProgress={(p) => {
                scrollPctRef.current = p;
                setScrollProg(p);
                if (!detail || !chapter || !sessionRef.current || isPreviewMode) return;
                if (scrollSaveTimerRef.current) {
                  window.clearTimeout(scrollSaveTimerRef.current);
                }
                scrollSaveTimerRef.current = window.setTimeout(() => {
                  const sd = sessionRef.current?.exportSave();
                  if (!sd) return;
                  saveLocalProgress({
                    slug: detail.project.slug,
                    title: detail.project.title,
                    coverUrl: detail.project.coverUrl,
                    coverThumbhash: detail.project.coverThumbhash,
                    chapterSlug: chapter.slug,
                    nodeId: sd.currentNodeId,
                    nodeTitle: snapshot.title,
                    scrollPercent: scrollPctRef.current,
                    saveData: sd,
                  });
                  if (user) {
                    saveReadingProgressToServer(detail.project.slug, {
                      chapterSlug: chapter.slug,
                      nodeId: sd.currentNodeId,
                      nodeTitle: snapshot.title,
                      scrollPercent: scrollPctRef.current,
                      saveData: sd,
                      isEnding: snapshot.isEnding,
                    }).catch(() => {});
                  }
                }, 650);
              }}
            />

            {/* ==============================================================
                END-OF-CHAPTER ENGAGEMENT: REACTIONS + DIRECT DONATE + COMMENTS
                ============================================================== */}
            {detail && chapter && (
              <section
                ref={commentsSectionRef}
                className="mx-auto mt-10 max-w-3xl space-y-5 border-t border-[var(--koma-border)] pt-7"
              >
                {/* 1. 1-Tap Chapter Reactions */}
                <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-[var(--koma-text-muted)]">
                        {isEn ? "Chapter Reactions" : "Эмоция после главы"}
                      </div>
                      <div className="font-display text-xl font-bold">
                        {isEn
                          ? `How did you like “${chapter.title}”?`
                          : `Как вам «${chapter.title}»?`}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {REACTION_META.map((rm) => {
                      const active = reactions.viewerReactions.includes(rm.key);
                      const count = reactions.counts[rm.key] ?? 0;
                      const reactionLabel = isEn ? rm.labelEn : rm.labelRu;
                      return (
                        <button
                          key={rm.key}
                          type="button"
                          onClick={async () => {
                            if (!user) {
                              setAuthModalOpen(true);
                              return;
                            }
                            const prev = reactions;
                            const nextViewer = active
                              ? reactions.viewerReactions.filter((x) => x !== rm.key)
                              : [...reactions.viewerReactions, rm.key];
                            const nextCount = Math.max(
                              0,
                              count + (active ? -1 : 1),
                            );
                            setReactions({
                              counts: { ...reactions.counts, [rm.key]: nextCount },
                              viewerReactions: nextViewer,
                            });
                            try {
                              const fresh = await toggleChapterReactionApi(
                                detail.project.slug,
                                chapter.slug,
                                rm.key,
                              );
                              setReactions(fresh);
                            } catch {
                              setReactions(prev);
                            }
                          }}
                          title={reactionLabel}
                          aria-label={reactionLabel}
                          className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors cursor-pointer ${
                            active
                              ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/15 text-[var(--koma-text)]"
                              : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:border-[var(--koma-border-strong)] hover:text-[var(--koma-text)]"
                          }`}
                        >
                          <span className="text-base leading-none">{rm.emoji}</span>
                          <span className="font-mono-tech text-xs font-bold">
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Author Direct Support Plate (Boosty / Tribute / DonationAlerts / Kaspi / Ko-fi / Telegram) */}
                <div className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-4 sm:p-5 flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar
                      src={detail.authorAvatarUrl}
                      name={detail.project.authorName}
                      className="h-11 w-11 shrink-0 rounded-lg border border-[var(--koma-border)]"
                    />
                    <div className="min-w-0">
                      <Link
                        to={`/profile/${detail.project.authorUsername}`}
                        className="block truncate font-bold text-sm hover:text-[var(--koma-accent)]"
                      >
                        {detail.project.authorName} (@{detail.project.authorUsername})
                      </Link>
                      <p className="text-[11px] text-[var(--koma-text-muted)]">
                        {isEn
                          ? "Direct creator support & subscription with 0% platform fee"
                          : "Прямая поддержка автора и подписка без комиссии площадки"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {detail.authorSocialLinks &&
                      (["boosty", "tribute", "donationalerts", "kaspi", "kofi", "telegram"] as (keyof SocialLinks)[])
                        .filter((k) => Boolean(detail.authorSocialLinks?.[k]))
                        .map((k) => (
                          <a
                            key={k}
                            href={detail.authorSocialLinks![k]!}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2.5 text-xs font-semibold hover:border-[var(--koma-accent)] hover:text-[var(--koma-accent)]"
                          >
                            <SocialBrandIcon
                              kind={k}
                              className="h-3.5 w-3.5 text-[var(--koma-accent)]"
                            />
                            <span>{formatSocialBrandLabel(k, locale)}</span>
                            <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                          </a>
                        ))}
                    <Link
                      to={`/profile/${detail.project.authorUsername}`}
                      className="inline-flex h-8 items-center rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs font-semibold text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                    >
                      {isEn ? "Creator Profile" : "Профиль автора"}
                    </Link>
                  </div>
                </div>

                {/* 3. Inline Chapter Comments */}
                <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-4 sm:p-5 space-y-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="inline-flex items-center gap-2 font-display text-xl font-bold">
                        <MessageSquare className="h-4 w-4 text-[var(--koma-accent)]" />
                        {isEn
                          ? `Chapter Discussion (${chapterComments.length})`
                          : `Обсуждение главы (${chapterComments.length})`}
                      </h3>
                      <select
                        value={commentSort}
                        onChange={(e) =>
                          setCommentSort(e.target.value as CommentSortMode)
                        }
                        className="h-7.5 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2.5 text-[11px] font-semibold cursor-pointer"
                      >
                        <option value="newest">
                          {isEn ? "⇅ Newest" : "⇅ Новые"}
                        </option>
                        <option value="popular">
                          {isEn ? "⇅ Popular" : "⇅ Популярные"}
                        </option>
                        <option value="oldest">
                          {isEn ? "⇅ Oldest" : "⇅ Старые"}
                        </option>
                      </select>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setCommentRulesOpen(true)}
                        className="rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)] cursor-pointer"
                      >
                        {isEn ? "RULES" : "ПРАВИЛА"}
                      </button>
                      <Link
                        to={`/title/${detail.project.slug}?tab=comments`}
                        className="text-[11px] font-semibold text-[var(--koma-accent)] hover:underline"
                      >
                        {isEn ? "All title reviews →" : "Все отзывы →"}
                      </Link>
                    </div>
                  </div>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!user) {
                        setAuthModalOpen(true);
                        return;
                      }
                      if (!commentInput.trim()) return;
                      setPostingComment(true);
                      try {
                        const created = await postComment(detail.project.slug, {
                          body: commentInput.trim(),
                          isSpoiler: false,
                          chapterSlug: chapter.slug,
                        });
                        setChapterComments((prev) => [created, ...prev]);
                        setCommentInput("");
                        showToast(
                          isEn ? "Comment posted!" : "Комментарий добавлен!",
                        );
                      } catch (err) {
                        showToast(
                          err instanceof Error
                            ? err.message
                            : isEn
                              ? "Failed to post comment"
                              : "Не удалось отправить комментарий",
                        );
                      } finally {
                        setPostingComment(false);
                      }
                    }}
                    className="space-y-2.5 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3"
                  >
                    <CommentFormattingToolbar
                      inputRef={commentTextareaRef}
                      value={commentInput}
                      onChange={setCommentInput}
                    />
                    <textarea
                      ref={commentTextareaRef}
                      rows={2}
                      value={commentInput}
                      onChange={(e) => setCommentInput(e.target.value)}
                      onKeyDown={(e) =>
                        handleTelegramFormatKeyDown(
                          e,
                          commentInput,
                          isEn,
                          setCommentInput,
                        )
                      }
                      placeholder={
                        user
                          ? isEn
                            ? "Share your thoughts... Supports *italic*, **bold**, and ||spoiler||"
                            : "Поделитесь впечатлением... Поддерживается *курсив*, **жирный** и ||спойлер||"
                          : isEn
                            ? "Sign in to leave a comment on this chapter..."
                            : "Войдите, чтобы оставить комментарий под главой..."
                      }
                      className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] p-2.5 text-xs leading-relaxed focus:outline-none focus:border-[var(--koma-accent)]"
                    />

                    {hasTelegramFormatting(commentInput) && (
                      <div className="rounded-lg border border-dashed border-[var(--koma-border-strong)] bg-[var(--koma-surface)]/70 px-3 py-2 space-y-1">
                        <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--koma-text-muted)]">
                          {isEn ? "Preview:" : "Предпросмотр:"}
                        </div>
                        <FormattedCommentText
                          text={commentInput}
                          className="text-xs text-[var(--koma-text)]"
                        />
                      </div>
                    )}

                    <div className="flex justify-end">
                      <Button
                        type="submit"
                        size="sm"
                        variant="plate"
                        disabled={postingComment}
                      >
                        <Send className="h-3.5 w-3.5" />
                        {isEn ? "Post" : "Отправить"}
                      </Button>
                    </div>
                  </form>

                  {chapterComments.length > 0 && (
                    <div className="space-y-2 pt-1">
                      {[...chapterComments]
                        .sort((a, b) => {
                          if (commentSort === "popular") {
                            const sa =
                              (a.likesCount ?? 0) * 2 - (a.dislikesCount ?? 0);
                            const sb =
                              (b.likesCount ?? 0) * 2 - (b.dislikesCount ?? 0);
                            if (sb !== sa) return sb - sa;
                          } else if (commentSort === "oldest") {
                            return (
                              Date.parse(a.createdAt) - Date.parse(b.createdAt)
                            );
                          }
                          return (
                            Date.parse(b.createdAt) - Date.parse(a.createdAt)
                          );
                        })
                        .slice(0, 12)
                        .map((c) => (
                          <div
                            key={c.id}
                            className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="flex flex-wrap items-center gap-2">
                                <Link
                                  to={`/profile/${c.username}`}
                                  className="inline-flex items-center gap-1.5 font-bold hover:text-[var(--koma-accent)]"
                                >
                                  <UserAvatar
                                    src={c.avatarUrl}
                                    name={c.displayName}
                                    className="h-5 w-5 rounded-full shrink-0"
                                  />
                                  <span>{c.displayName}</span>
                                  <span className="font-normal text-[var(--koma-text-muted)]">
                                    @{c.username}
                                  </span>
                                </Link>
                                {c.branchLabel && (
                                  <span className="rounded bg-[var(--koma-surface)] px-1.5 py-0.5 text-[10px] text-[var(--koma-accent-soft)]">
                                    {c.branchLabel}
                                  </span>
                                )}
                              </div>

                              <CommentVoteBar
                                comment={c}
                                onVote={async (cid, vote) => {
                                  if (!user) {
                                    setAuthModalOpen(true);
                                    return;
                                  }
                                  try {
                                    const res = await voteCommentApi(cid, vote);
                                    setChapterComments((prev) =>
                                      prev.map((item) =>
                                        item.id === cid
                                          ? {
                                              ...item,
                                              likesCount: res.likesCount,
                                              dislikesCount: res.dislikesCount,
                                              viewerVote: res.viewerVote,
                                            }
                                          : item,
                                      ),
                                    );
                                  } catch {
                                    // ignore
                                  }
                                }}
                              />
                            </div>
                            <FormattedCommentText
                              text={c.body}
                              legacyWholeSpoiler={c.isSpoiler}
                              className="text-xs text-[var(--koma-text)]"
                            />
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                <CommentRulesModal
                  open={commentRulesOpen}
                  onOpenChange={setCommentRulesOpen}
                />
              </section>
            )}
          </>
        ) : null}
      </main>

      <BacklogModal
        open={backlogOpen}
        onOpenChange={setBacklogOpen}
        entries={snapshot?.backlog ?? []}
      />

      <BranchMapModal
        open={branchMapOpen}
        onOpenChange={setBranchMapOpen}
        map={branchMap}
        onJumpToNode={handleJumpToNode}
      />

      <SaveSlotsModal
        open={savesOpen}
        onOpenChange={setSavesOpen}
        slots={activeSlots}
        onSaveToSlot={handleSaveToSlot}
        onLoadSlot={handleLoadSlot}
        onDeleteSlot={handleDeleteSlot}
      />

      <Dialog
        open={cgGalleryOpen}
        onOpenChange={(v) => {
          setCgGalleryOpen(v);
          if (!v) setZoomedCgUrl(null);
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Images className="h-4 w-4 text-[var(--koma-accent)]" />
              {isEn ? "Unlocked CG & Scene Gallery" : "Галерея открытых иллюстраций (CG)"}
            </DialogTitle>
            <DialogDescription>
              {isEn
                ? "Illustrations unlock automatically as you visit scenes and secret routes."
                : "Иллюстрации и фоны открываются по мере прохождения сцен и скрытых веток."}
            </DialogDescription>
          </DialogHeader>

          {zoomedCgUrl ? (
            <div className="space-y-3">
              <div className="overflow-hidden rounded-xl border border-white/20 bg-black">
                <img
                  src={zoomedCgUrl}
                  alt="CG"
                  className="max-h-[68dvh] w-full object-contain"
                />
              </div>
              <button
                type="button"
                onClick={() => setZoomedCgUrl(null)}
                className="rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                ← {isEn ? "Back to gallery" : "Назад к сетке"}
              </button>
            </div>
          ) : (
            (() => {
              const chapterPrefix =
                detail && chapter ? `${detail.project.slug}:${chapter.slug}:` : null;
              const visitedSet = new Set<string>(snapshot?.visitedNodes ?? []);
              if (chapterPrefix) {
                for (const key of allPreviouslyVisitedRef.current) {
                  if (key.startsWith(chapterPrefix)) {
                    visitedSet.add(key.slice(chapterPrefix.length));
                  }
                }
              }
              const seenUrls = new Set<string>();
              const items: Array<{
                id: string;
                title: string;
                url: string;
                unlocked: boolean;
              }> = [];
              for (const n of chapter?.storyGraph.nodes ?? []) {
                const art = n.layers.find((l) => l.content.type === "tiledImage");
                if (!art || art.content.type !== "tiledImage") continue;
                const tile = art.content.tiles[0];
                if (!tile) continue;
                const url = pickBestUrl(tile, 1600);
                if (!url || seenUrls.has(url)) continue;
                seenUrls.add(url);
                items.push({
                  id: n.id,
                  title: n.title,
                  url,
                  unlocked: visitedSet.has(n.id),
                });
              }

              if (items.length === 0) {
                return (
                  <p className="py-8 text-center text-xs text-[var(--koma-text-muted)]">
                    {isEn ? "No CG illustrations in this chapter yet." : "В этой главе пока нет иллюстраций."}
                  </p>
                );
              }

              return (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 max-h-[65dvh] overflow-y-auto pr-1">
                  {items.map((cg) =>
                    cg.unlocked ? (
                      <button
                        key={cg.id}
                        type="button"
                        onClick={() => setZoomedCgUrl(cg.url)}
                        className="group overflow-hidden rounded-xl border border-[var(--koma-border-strong)] bg-[#090d16] text-left hover:border-[var(--koma-accent)] cursor-pointer"
                      >
                        <div className="aspect-video w-full overflow-hidden bg-black">
                          <img
                            src={cg.url}
                            alt={cg.title}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        </div>
                        <div className="truncate px-2.5 py-1.5 text-[11px] font-semibold">
                          {cg.title}
                        </div>
                      </button>
                    ) : (
                      <div
                        key={cg.id}
                        className="flex aspect-video flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 text-center text-[11px] text-[var(--koma-text-muted)]"
                      >
                        <Lock className="h-4 w-4 opacity-55" />
                        <span>{isEn ? "Locked CG" : "Ещё не открыто"}</span>
                      </div>
                    ),
                  )}
                </div>
              );
            })()
          )}
        </DialogContent>
      </Dialog>

      <ReaderSettingsModal
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        allowAudio={allowAudio}
        effectiveFormat={effectiveFormat}
      />

      <ReportIssueModal
        open={reportOpen}
        onOpenChange={setReportOpen}
        nodeTitle={snapshot?.title ?? (isEn ? "Scene" : "Сцена")}
        onSubmit={async (category, description) => {
          if (!detail || !chapter || !snapshot) return;
          await submitSceneIssueReport(detail.project.slug, {
            chapterSlug: chapter.slug,
            nodeId: snapshot.currentNodeId,
            category,
            description,
          });
        }}
      />

      {detail && (
        <>
          <QrShareModal
            open={qrOpen}
            onOpenChange={setQrOpen}
            slug={detail.project.slug}
            title={detail.project.title}
          />
          <AgeWarningModal
            open={ageGateOpen}
            title={detail.project.title}
            ageRating={detail.project.ageRating}
            warnings={detail.project.contentWarnings}
            onConfirm={(dontAskAgain) => {
              recordMatureConfirmation(detail.project.slug, dontAskAgain);
              setAgeGateOpen(false);
            }}
            onCancel={() => {
              setAgeGateOpen(false);
              navigate("/");
            }}
          />
        </>
      )}
    </div>
  );
}
