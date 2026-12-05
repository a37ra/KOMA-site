import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Bookmark,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Crown,
  Download,
  ExternalLink,
  Flame,
  ImagePlus,
  KeyRound,
  Library,
  LogOut,
  Pencil,
  Play,
  Plus,
  Quote,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
  X,
  Zap,
} from "lucide-react";
import {
  changeMyPassword,
  deleteMyAccountApi,
  deleteSceneBookmark,
  fetchMyTelegramSub,
  fetchProfile,
  fetchProjects,
  revokeMyOtherSessions,
  saveMyShowcase,
  saveMyTierList,
  toggleFollowAuthor,
  updateMyProfile,
  updateMyTelegramSub,
  uploadMediaInstant,
} from "@/lib/api";
import {
  formatJamBadge,
  formatPlatformAchievement,
  formatReaderRank,
  formatShelfLabel,
  formatStoryAchievementText,
} from "@/lib/genresAndDuration";
import { renderModeLabelLocalized, useStudioLocale } from "@/lib/studioI18n";
import { useDominantColor } from "@/lib/dominantColor";
import { useAuthStore } from "@/store/authStore";
import { useReaderSettingsStore } from "@/store/readerSettingsStore";
import { useReadingProgressStore } from "@/store/readingProgressStore";
import { useThemeStore } from "@/store/themeStore";
import {
  type LibraryShelf,
  type ProfileDetailResponse,
  type ProjectRecord,
  type ShowcaseEntryDto,
  type SocialLinks,
  type StoryAchievementDto,
  type TelegramSubDto,
  type TierListItemDto,
  type TierRank,
} from "@/types/koma";
import { AppShell } from "@/components/AppShell";
import { AchievementIcon } from "@/components/AchievementIcon";
import {
  formatSocialBrandLabel,
  SocialBrandIcon,
} from "@/components/SocialBrandIcon";
import { CoverThumbnail, pickBestUrl } from "@/components/TiledArtwork";
import { UserAvatar } from "@/components/UserAvatar";
import { Button } from "@/components/ui/Button";

type ProfileTab =
  | "shelf"
  | "tiers"
  | "achievements"
  | "endings"
  | "authored"
  | "settings";

type KindTierRank = "S" | "A" | "B" | "C";

const KIND_TIER_ORDER: KindTierRank[] = ["S", "A", "B", "C"];

function getKindTierMeta(
  rank: KindTierRank,
  isEn: boolean,
): { badgeBg: string; title: string; subtitle: string; hex: string } {
  switch (rank) {
    case "S":
      return {
        badgeBg: "bg-[#c93856] text-white",
        title: isEn ? "Masterpiece" : "Шедевр",
        subtitle: isEn ? "Straight to the heart" : "В самое сердце",
        hex: "#c93856",
      };
    case "A":
      return {
        badgeBg: "bg-[#b86a35] text-white",
        title: isEn ? "Captivating" : "Зацепило",
        subtitle: isEn ? "Memorable story" : "Сильная история",
        hex: "#b86a35",
      };
    case "B":
      return {
        badgeBg: "bg-[#2d7d8a] text-white",
        title: isEn ? "Solid Pick" : "Годно",
        subtitle: isEn ? "Worth reading" : "Советую прочитать",
        hex: "#2d7d8a",
      };
    case "C":
      return {
        badgeBg: "bg-[#4d7a43] text-white",
        title: isEn ? "Cozy Mood" : "Под настроение",
        subtitle: isEn ? "Relaxing evening" : "Уютный вечер",
        hex: "#4d7a43",
      };
  }
}

function normalizeKindTier(raw: string): KindTierRank {
  if (raw === "S" || raw === "A" || raw === "B" || raw === "C") return raw;
  return "C";
}

export function ProfilePage() {
  const { username = "" } = useParams();
  const [searchParams] = useSearchParams();
  const { locale, isEn, tr } = useStudioLocale();
  const me = useAuthStore((s) => s.user);
  const authInitialized = useAuthStore((s) => s.initialized);
  const setUser = useAuthStore((s) => s.setUser);
  const logout = useAuthStore((s) => s.logout);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);
  const showAdultThumbnails = useReaderSettingsStore((s) => s.showAdultThumbnails);

  const [data, setData] = useState<ProfileDetailResponse | null>(null);
  const [catalogProjects, setCatalogProjects] = useState<ProjectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<ProfileTab>("shelf");
  const [shelfFilter, setShelfFilter] = useState<"all" | LibraryShelf>("all");
  const [tierViewFilter, setTierViewFilter] = useState<"ALL" | KindTierRank>(
    "ALL",
  );

  // Layer 1: Personal Favorite Showcase Editor
  const [editingShowcase, setEditingShowcase] = useState(false);
  const [showcaseDraft, setShowcaseDraft] = useState<
    Array<{
      projectSlug: string;
      projectTitle: string;
      coverUrl?: string | null;
      coverThumbhash?: string | null;
      personalNote: string;
    }>
  >([]);
  const [showcaseSearch, setShowcaseSearch] = useState("");
  const [savingShowcase, setSavingShowcase] = useState(false);

  // Separate Tab: Non-Toxic Kind Tier-List Editor (max 15 titles)
  const [editingTiers, setEditingTiers] = useState(false);
  const [savingTiers, setSavingTiers] = useState(false);
  const [pickTier, setPickTier] = useState<KindTierRank>("S");
  const [tierSearchQuery, setTierSearchQuery] = useState("");

  // Edit profile & Telegram state
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [links, setLinks] = useState<SocialLinks>({});
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [tgSub, setTgSub] = useState<TelegramSubDto | null>(null);
  const [tgChatIdInput, setTgChatIdInput] = useState("");
  const [tgEnabledInput, setTgEnabledInput] = useState(true);
  const [savingTg, setSavingTg] = useState(false);

  const [currPw, setCurrPw] = useState("");
  const [nextPw, setNextPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [savingPw, setSavingPw] = useState(false);
  const [revokingSessions, setRevokingSessions] = useState(false);

  const isOwnProfile = Boolean(
    me &&
      data &&
      (me.id === data.user.id ||
        me.username.trim().toLowerCase() ===
          data.user.username.trim().toLowerCase()),
  );

  const showNotice = (msg: string) => setNotice(msg);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 3200);
    return () => clearTimeout(id);
  }, [notice]);

  useEffect(() => {
    if (!authInitialized) return;
    let cancelled = false;
    setLoading(true);
    setTab(searchParams.get("settings") === "1" ? "settings" : "shelf");
    setEditingShowcase(false);
    setEditingTiers(false);
    setTierViewFilter("ALL");
    fetchProfile(username)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setDisplayName(res.user.displayName);
        setBio(res.user.bio);
        setLinks(res.user.socialLinks ?? {});
      })
      .catch(() => {
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authInitialized, username, me?.id, searchParams]);

  useEffect(() => {
    if ((!editingTiers && !editingShowcase) || catalogProjects.length > 0) return;
    fetchProjects()
      .then((list) => setCatalogProjects(list))
      .catch(() => {});
  }, [editingTiers, editingShowcase, catalogProjects.length]);

  useEffect(() => {
    if (!isOwnProfile || tab !== "settings") return;
    fetchMyTelegramSub()
      .then((sub) => {
        setTgSub(sub);
        setTgChatIdInput(sub.chatId);
        setTgEnabledInput(sub.enabled);
      })
      .catch(() => {});
  }, [isOwnProfile, tab]);

  const handleOpenEditShowcase = () => {
    if (!data) return;
    setShowcaseDraft(
      data.showcase.map((s) => ({
        projectSlug: s.projectSlug,
        projectTitle: s.projectTitle,
        coverUrl: s.coverUrl,
        coverThumbhash: s.coverThumbhash,
        personalNote: s.personalNote,
      })),
    );
    setEditingShowcase(true);
  };

  const handleSaveShowcase = async () => {
    if (!data) return;
    setSavingShowcase(true);
    try {
      const updated = await saveMyShowcase(
        showcaseDraft.slice(0, 6).map((d) => ({
          projectSlug: d.projectSlug,
          personalNote: d.personalNote,
        })),
      );
      setData({ ...data, showcase: updated });
      setEditingShowcase(false);
      showNotice(
        tr(
          "Личная витрина любимых тайтлов обновлена!",
          "Favorites showcase updated!",
        ),
      );
    } finally {
      setSavingShowcase(false);
    }
  };

  const availableForShowcase = useMemo(() => {
    const used = new Set(showcaseDraft.map((d) => d.projectSlug));
    const base = catalogProjects.filter((p) => !used.has(p.slug));
    const q = showcaseSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((p) =>
      `${p.title} ${p.authorName} ${p.tags.join(" ")}`.toLowerCase().includes(q),
    );
  }, [catalogProjects, showcaseDraft, showcaseSearch]);

  const normalizeAvatarSquareFile = async (raw: File): Promise<File> => {
    if (typeof document === "undefined") return raw;
    try {
      const bitmap = await createImageBitmap(raw);
      const side = Math.min(bitmap.width, bitmap.height);
      const sx = Math.floor((bitmap.width - side) / 2);
      const sy = Math.floor((bitmap.height - side) / 2);
      const targetSize = Math.min(512, Math.max(256, side));
      const canvas = document.createElement("canvas");
      canvas.width = targetSize;
      canvas.height = targetSize;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        bitmap.close();
        return raw;
      }
      ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, targetSize, targetSize);
      bitmap.close();
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/png", 0.94),
      );
      if (!blob) return raw;
      return new File([blob], "avatar.png", { type: "image/png" });
    } catch {
      return raw;
    }
  };

  const handleUploadProfileMedia = async (
    kind: "avatar" | "banner",
    file: File,
  ) => {
    if (!data) return;
    setUploadingImg(true);
    try {
      const preparedFile =
        kind === "avatar" ? await normalizeAvatarSquareFile(file) : file;
      const ev = await uploadMediaInstant(preparedFile, {
        maxTileHeight: 4096,
      });
      const tile = ev.manifest?.tiles[0];
      const url = tile
        ? pickBestUrl(tile, kind === "banner" ? 1280 : 800)
        : undefined;
      if (!url) {
        throw new Error(
          tr(
            "Не удалось обработать изображение.",
            "Failed to process image.",
          ),
        );
      }
      const updated = await updateMyProfile(
        kind === "avatar" ? { avatarUrl: url } : { bannerUrl: url },
      );
      setData({ ...data, user: updated });
      setUser(updated);
      showNotice(
        kind === "avatar"
          ? tr("Аватар обновлён.", "Avatar updated.")
          : tr("Баннер обновлён.", "Banner updated."),
      );
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : tr(
              "Ошибка загрузки изображения (поддерживаются PNG, JPG, WebP).",
              "Image upload failed (PNG, JPG, WebP supported).",
            ),
      );
    } finally {
      setUploadingImg(false);
    }
  };

  const handleClearProfileMedia = async (kind: "avatar" | "banner") => {
    if (!data) return;
    setUploadingImg(true);
    try {
      const updated = await updateMyProfile(
        kind === "avatar" ? { avatarUrl: "" } : { bannerUrl: "" },
      );
      setData({ ...data, user: updated });
      setUser(updated);
      showNotice(
        kind === "avatar"
          ? tr("Аватар сброшен.", "Avatar removed.")
          : tr("Баннер сброшен.", "Banner removed."),
      );
    } catch (err) {
      showNotice(err instanceof Error ? err.message : "Error");
    } finally {
      setUploadingImg(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSaving(true);
    try {
      const updated = await updateMyProfile({
        displayName,
        bio,
        socialLinks: links,
      });
      setData({ ...data, user: updated });
      setUser(updated);
      showNotice(tr("Настройки профиля сохранены.", "Profile settings saved."));
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : tr("Ошибка сохранения профиля", "Failed to save profile"),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleFollow = async () => {
    if (!me) {
      setAuthModalOpen(true);
      return;
    }
    if (!data) return;
    const res = await toggleFollowAuthor(data.user.username);
    setData({
      ...data,
      isFollowing: res.isFollowing,
      user: { ...data.user, followersCount: res.followersCount },
    });
  };

  const persistTierEntries = async (
    nextItems: Array<{ projectSlug: string; tier: TierRank }>,
  ) => {
    if (!data) return;
    setSavingTiers(true);
    try {
      const updated = await saveMyTierList(nextItems.slice(0, 15));
      setData({ ...data, tierList: updated });
      showNotice(tr("Тир-лист обновлён.", "Tier list updated."));
    } finally {
      setSavingTiers(false);
    }
  };

  const handleChangeItemTier = async (
    projectSlug: string,
    nextTier: KindTierRank,
  ) => {
    if (!data) return;
    const next = data.tierList.map((i) =>
      i.projectSlug === projectSlug
        ? { projectSlug: i.projectSlug, tier: nextTier as TierRank }
        : {
            projectSlug: i.projectSlug,
            tier: normalizeKindTier(i.tier) as TierRank,
          },
    );
    await persistTierEntries(next);
  };

  const handleRemoveTierItem = async (projectSlug: string) => {
    if (!data) return;
    const next = data.tierList
      .filter((i) => i.projectSlug !== projectSlug)
      .map((i) => ({
        projectSlug: i.projectSlug,
        tier: normalizeKindTier(i.tier) as TierRank,
      }));
    await persistTierEntries(next);
  };

  const availableToAddToTier = useMemo(() => {
    const used = new Set((data?.tierList ?? []).map((t) => t.projectSlug));
    const base = catalogProjects.filter((p) => !used.has(p.slug));
    const q = tierSearchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter((p) =>
      `${p.title} ${p.authorName} ${p.tags.join(" ")}`.toLowerCase().includes(q),
    );
  }, [catalogProjects, data?.tierList, tierSearchQuery]);

  const handleShareTierList = () => {
    if (!data) return;
    const shareUrl = `${window.location.origin}/u/${data.user.username}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});

    const activeRows = KIND_TIER_ORDER.map((rk) => ({
      tier: rk,
      meta: getKindTierMeta(rk, isEn),
      items: data.tierList.filter((i) => normalizeKindTier(i.tier) === rk),
    })).filter((r) => r.items.length > 0);

    if (activeRows.length > 0) {
      const width = 980;
      const rowH = 76;
      const height = 140 + activeRows.length * (rowH + 10) + 40;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#0b1312";
        ctx.fillRect(0, 0, width, height);

        ctx.fillStyle = "#e8e4dc";
        ctx.font = "bold 30px Georgia, serif";
        ctx.fillText(
          isEn
            ? `Tier Picks · ${data.user.displayName}`
            : `Подборка по уровням · ${data.user.displayName}`,
          36,
          56,
        );
        ctx.fillStyle = "#939990";
        ctx.font = "16px system-ui, sans-serif";
        ctx.fillText(`KOMA · @${data.user.username} · ${shareUrl}`, 36, 86);

        activeRows.forEach((row, idx) => {
          const y = 116 + idx * (rowH + 10);
          ctx.fillStyle = "#142220";
          ctx.fillRect(36, y, width - 72, rowH);

          ctx.fillStyle = row.meta.hex;
          ctx.fillRect(36, y, 170, rowH);

          ctx.fillStyle = "#ffffff";
          ctx.font = "bold 17px system-ui, sans-serif";
          ctx.fillText(row.meta.title, 52, y + 44);

          ctx.fillStyle = "#e8e4dc";
          ctx.font = "600 17px system-ui, sans-serif";
          const names = row.items
            .map((x) => (isEn ? `"${x.projectTitle}"` : `«${x.projectTitle}»`))
            .join("  ·  ");
          ctx.fillText(names.slice(0, 62), 224, y + 44);
        });

        const pngUrl = canvas.toDataURL("image/png");
        const a = document.createElement("a");
        a.href = pngUrl;
        a.download = `koma-tierlist-${data.user.username}.png`;
        a.click();
      }
    }

    showNotice(
      tr(
        "Карточка скачана (PNG), ссылка на профиль скопирована!",
        "PNG card downloaded and profile link copied!",
      ),
    );
  };

  const storyAchByProject = useMemo(() => {
    const groups = new Map<
      string,
      { slug: string; title: string; items: StoryAchievementDto[] }
    >();
    for (const item of data?.storyAchievements ?? []) {
      const existing = groups.get(item.projectSlug);
      if (existing) {
        existing.items.push(item);
      } else {
        groups.set(item.projectSlug, {
          slug: item.projectSlug,
          title: item.projectTitle,
          items: [item],
        });
      }
    }
    return Array.from(groups.values());
  }, [data?.storyAchievements]);

  const socialEntries = Object.entries(data?.user.socialLinks ?? {}).filter(
    ([, val]) => Boolean(val && val.trim()),
  ) as [keyof SocialLinks, string][];

  const unlockedMilestoneCount =
    data?.achievements.filter((a) => a.unlocked).length ?? 0;
  const unlockedStoryCount =
    data?.storyAchievements.filter((a) => a.unlocked).length ?? 0;
  const totalUnlockedAch = unlockedMilestoneCount + unlockedStoryCount;

  const populatedTiers = useMemo(() => {
    const counts = new Map<KindTierRank, number>();
    for (const r of KIND_TIER_ORDER) counts.set(r, 0);
    for (const item of data?.tierList ?? []) {
      const rk = normalizeKindTier(item.tier);
      counts.set(rk, (counts.get(rk) ?? 0) + 1);
    }
    return counts;
  }, [data?.tierList]);

  const completedBooks = useMemo(
    () =>
      (data?.library ?? []).filter(
        (b) => b.shelf === "completed" || b.shelf === "reading",
      ),
    [data?.library],
  );

  const effectiveShowcase: ShowcaseEntryDto[] = useMemo(() => {
    if (!data) return [];
    if (data.showcase.length > 0) return data.showcase;
    return data.library
      .filter((l) => l.isFavorite || l.shelf === "completed")
      .slice(0, 4)
      .map((l, idx) => ({
        projectId: l.projectId,
        projectSlug: l.projectSlug,
        projectTitle: l.projectTitle,
        authorName: l.authorName,
        authorUsername: "",
        primaryFormat: l.primaryFormat,
        ageRating: l.ageRating ?? "12+",
        coverUrl: l.coverUrl,
        coverThumbhash: l.coverThumbhash,
        jamBadge: l.jamBadge,
        personalNote: "",
        position: idx,
      }));
  }, [data]);

  const showTierTab = Boolean(
    data && (isOwnProfile || data.tierList.length > 0),
  );

  const bannerPalette = useDominantColor(
    data?.user.bannerUrl || data?.user.avatarUrl,
    data?.user.username ?? "koma-profile",
  );

  const localBookmarksMap = useReadingProgressStore((s) => s.bookmarks);
  const themeMode = useThemeStore((s) => s.mode);

  // Live "Currently Reading" spotlight work
  const currentlyReading = useMemo(() => {
    if (!data) return null;
    const readingEntry = data.library.find((l) => l.shelf === "reading");
    if (readingEntry) {
      const localBm = isOwnProfile
        ? localBookmarksMap[readingEntry.projectSlug]
        : undefined;
      return {
        slug: readingEntry.projectSlug,
        title: readingEntry.projectTitle,
        authorName: readingEntry.authorName,
        coverUrl: readingEntry.coverUrl,
        coverThumbhash: readingEntry.coverThumbhash,
        primaryFormat: readingEntry.primaryFormat,
        shelfLabel: formatShelfLabel(readingEntry.shelf, locale),
        hasLocalProgress: Boolean(localBm),
        subtitle: localBm
          ? localBm.nodeTitle
          : formatShelfLabel(readingEntry.shelf, locale),
        href: isOwnProfile
          ? localBm
            ? `/read/${readingEntry.projectSlug}/${localBm.chapterSlug}`
            : `/read/${readingEntry.projectSlug}`
          : `/title/${readingEntry.projectSlug}`,
        progressPct: localBm
          ? Math.max(15, Math.round((localBm.scrollPercent || 0.52) * 100))
          : 38,
      };
    }
    if (isOwnProfile) {
      const latest = Object.values(localBookmarksMap).sort(
        (a, b) => b.updatedAt - a.updatedAt,
      )[0];
      if (latest) {
        return {
          slug: latest.slug,
          title: latest.title,
          authorName: data.user.displayName,
          coverUrl: latest.coverUrl,
          coverThumbhash: latest.coverThumbhash,
          primaryFormat: "visualNovel" as const,
          shelfLabel: formatShelfLabel("reading", locale),
          hasLocalProgress: true,
          subtitle: latest.nodeTitle,
          href: `/read/${latest.slug}/${latest.chapterSlug}`,
          progressPct: Math.max(
            18,
            Math.round((latest.scrollPercent || 0.55) * 100),
          ),
        };
      }
    }
    const firstCompleted = data.library[0];
    if (firstCompleted) {
      return {
        slug: firstCompleted.projectSlug,
        title: firstCompleted.projectTitle,
        authorName: firstCompleted.authorName,
        coverUrl: firstCompleted.coverUrl,
        coverThumbhash: firstCompleted.coverThumbhash,
        primaryFormat: firstCompleted.primaryFormat,
        shelfLabel: formatShelfLabel(firstCompleted.shelf, locale),
        hasLocalProgress: false,
        subtitle: formatShelfLabel(firstCompleted.shelf, locale),
        href: `/title/${firstCompleted.projectSlug}`,
        progressPct: firstCompleted.shelf === "completed" ? 100 : 25,
      };
    }
    return null;
  }, [data, isOwnProfile, localBookmarksMap, locale]);

  // GitHub-style 26-week (182-day) compact full-width Reading Activity Heatmap
  const heatmapData = useMemo(() => {
    const days = 182;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const countsByDay = new Map<string, number>();

    const bumpDate = (rawIso?: string | number | null, weight = 1) => {
      if (!rawIso) return;
      const d = new Date(rawIso);
      if (Number.isNaN(d.getTime())) return;
      const key = d.toISOString().slice(0, 10);
      countsByDay.set(key, (countsByDay.get(key) ?? 0) + weight);
    };

    // Seed real timestamps from unlocked endings, bookmarks, and library updates
    for (const e of data?.unlockedEndings ?? []) bumpDate(e.unlockedAt, 2);
    for (const b of data?.bookmarks ?? []) bumpDate(b.createdAt, 2);
    if (isOwnProfile) {
      for (const bm of Object.values(localBookmarksMap)) bumpDate(bm.updatedAt, 2);
    }

    // Populate active daily streak backwards from today
    const streak = data?.readerStats.currentStreak ?? 0;
    for (let i = 0; i < Math.min(streak, days); i += 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      countsByDay.set(key, Math.max(countsByDay.get(key) ?? 0, i === 0 ? 3 : 2));
    }

    const cells: Array<{ iso: string; count: number; level: 0 | 1 | 2 | 3 | 4 }> = [];
    for (let offset = days - 1; offset >= 0; offset -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - offset);
      const iso = d.toISOString().slice(0, 10);
      const count = countsByDay.get(iso) ?? 0;
      const level: 0 | 1 | 2 | 3 | 4 =
        count >= 5 ? 4 : count >= 3 ? 3 : count >= 2 ? 2 : count >= 1 ? 1 : 0;
      cells.push({ iso, count, level });
    }
    const activeDays = cells.filter((c) => c.count > 0).length;
    return { cells, activeDays };
  }, [data, isOwnProfile, localBookmarksMap]);

  return (
    <AppShell>
      <div className="mx-auto max-w-[1260px] px-4 py-5 sm:px-8 sm:py-6">
        {loading ? (
          <div className="h-80 rounded-xl koma-skeleton border border-[var(--koma-border)]" />
        ) : !data ? (
          <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-10 text-center text-sm">
            {tr(
              `Профиль @${username} не найден.`,
              `Profile @${username} not found.`,
            )}
          </div>
        ) : (
          <div className="space-y-6 sm:space-y-8">
            {/* ==============================================================
                PROFILE BANNER + DOMINANT-COLOR AURA + ALIGNED IDENTITY HEADER
                ============================================================== */}
            <div
              style={{
                boxShadow: `0 22px 60px -24px ${bannerPalette.glow(0.42)}`,
              }}
              className="overflow-hidden rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)]"
            >
              <div
                className={`relative h-40 sm:h-52 w-full overflow-hidden ${
                  themeMode === "light"
                    ? "bg-[var(--koma-surface-elevated)]"
                    : "bg-[#131d29]"
                }`}
              >
                {data.user.bannerUrl ? (
                  <img
                    src={data.user.bannerUrl}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : themeMode === "light" ? (
                  <div
                    className="h-full w-full"
                    style={{
                      background: `radial-gradient(ellipse 70% 100% at 18% 25%, ${bannerPalette.tint(0.26)}, transparent 70%), radial-gradient(ellipse 60% 90% at 84% 40%, rgba(115,106,105,0.16), transparent 72%), linear-gradient(135deg, var(--koma-surface-elevated) 0%, var(--koma-bg) 100%)`,
                    }}
                  />
                ) : (
                  <div
                    className="h-full w-full"
                    style={{
                      background: `radial-gradient(ellipse 75% 90% at 22% 28%, ${bannerPalette.glow(0.45)}, transparent 68%), radial-gradient(ellipse 65% 85% at 85% 60%, rgba(184,29,78,0.22), transparent 72%), linear-gradient(135deg, #0f1724 0%, #151e2c 100%)`,
                    }}
                  />
                )}
                <div
                  className={`pointer-events-none absolute inset-0 ${
                    themeMode === "light" && !data.user.bannerUrl
                      ? "bg-gradient-to-t from-[var(--koma-surface)] via-transparent to-transparent"
                      : "bg-gradient-to-t from-[var(--koma-surface)] via-black/25 to-black/15"
                  }`}
                />

                {isOwnProfile && (
                  <label
                    className={`absolute right-3 top-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold backdrop-blur-sm transition-colors ${
                      themeMode === "light" && !data.user.bannerUrl
                        ? "border-[var(--koma-border-strong)] bg-[var(--koma-surface)]/90 text-[var(--koma-text)] hover:border-[var(--koma-accent)]"
                        : "border-white/35 bg-black/65 text-white hover:bg-white hover:text-[#0a0e14]"
                    }`}
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>
                      {uploadingImg
                        ? tr("Загрузка...", "Uploading...")
                        : tr("Сменить баннер", "Change Banner")}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadProfileMedia("banner", f);
                        e.target.value = "";
                      }}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              <div
                style={{
                  backgroundImage: `radial-gradient(ellipse 55% 85% at 14% 0%, ${bannerPalette.glow(0.18)}, transparent 68%)`,
                }}
                className="relative px-4 pb-6 sm:px-8 sm:pb-7"
              >
                {/* Raised Avatar + Inline Name/Badges + Right Actions */}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                  <div className="flex items-end gap-4 sm:gap-5 min-w-0">
                    {/* Larger Avatar with Banner-Color Aura + Reading Status Ring */}
                    <div className="relative -mt-14 sm:-mt-16 shrink-0">
                      <div
                        style={{
                          boxShadow: `0 12px 34px -6px ${bannerPalette.glow(0.75)}`,
                          background: `linear-gradient(135deg, ${bannerPalette.border(0.95)}, var(--koma-accent))`,
                        }}
                        className="group relative h-26 w-26 sm:h-32 sm:w-32 rounded-2xl p-[3px]"
                      >
                        <div className="relative h-full w-full overflow-hidden rounded-[13px] bg-[var(--koma-bg)]">
                          <UserAvatar
                            src={data.user.avatarUrl}
                            name={data.user.displayName}
                            className="h-full w-full rounded-none"
                            iconClassName="h-10 w-10"
                          />
                          {isOwnProfile && (
                            <label
                              title={tr("Загрузить аватар", "Upload avatar")}
                              className="absolute inset-0 flex cursor-pointer items-end justify-center bg-black/0 pb-2 opacity-0 transition-all group-hover:bg-black/60 group-hover:opacity-100 focus-within:opacity-100"
                            >
                              <span className="inline-flex items-center gap-1 rounded-md bg-black/85 px-2 py-0.5 text-[11px] font-semibold text-white">
                                <ImagePlus className="h-3 w-3" />
                                {uploadingImg ? "..." : tr("Сменить", "Change")}
                              </span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) handleUploadProfileMedia("avatar", f);
                                  e.target.value = "";
                                }}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>
                      </div>

                      {/* Live Status Dot */}
                      <span
                        title={
                          currentlyReading
                            ? tr("Активный читатель", "Active reader")
                            : tr("В сети", "Online")
                        }
                        className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-[var(--koma-surface)] bg-emerald-500 shadow"
                      >
                        <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                      </span>
                    </div>

                    {/* Name, Stats & Bio aligned compactly beside Avatar */}
                    <div className="min-w-0 pb-1 space-y-1.5">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <h1 className="font-display text-2xl sm:text-4xl font-bold leading-none text-[var(--koma-text)] break-words">
                          {data.user.displayName}
                        </h1>
                        <span className="font-mono-tech text-xs sm:text-sm text-[var(--koma-text-muted)]">
                          @{data.user.username}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--koma-text-muted)]">
                        <span>
                          {tr("Подписчиков:", "Followers:")}{" "}
                          <strong className="text-[var(--koma-text)]">
                            {data.user.followersCount}
                          </strong>
                        </span>
                        <span className="opacity-40">·</span>
                        <span>
                          {tr("Прочитано:", "Read:")}{" "}
                          <strong className="text-[var(--koma-text)]">
                            {data.readerStats.titlesReadCount}
                          </strong>
                        </span>
                        {data.authoredProjects.length > 0 && (
                          <>
                            <span className="opacity-40">·</span>
                            <span>
                              {tr("Работ:", "Works:")}{" "}
                              <strong className="text-[var(--koma-text)]">
                                {data.authoredProjects.length}
                              </strong>
                            </span>
                          </>
                        )}
                        <span
                          style={{
                            borderColor: bannerPalette.border(0.55),
                            backgroundColor: bannerPalette.tint(0.18),
                          }}
                          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold text-[var(--koma-text)]"
                        >
                          <Crown className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                          {formatReaderRank(data.readerStats.rankTitle, locale)}
                        </span>
                        {data.readerStats.currentStreak > 0 && (
                          <span
                            title={tr(
                              `Лучшая серия: ${data.readerStats.bestStreak} дн.`,
                              `Best streak: ${data.readerStats.bestStreak}d`,
                            )}
                            className="inline-flex items-center gap-1 rounded-full border border-amber-500/45 bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-300"
                          >
                            <Flame className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                            {data.readerStats.currentStreak} {tr("дн.", "d")}
                          </span>
                        )}
                      </div>

                      {data.user.bio && (
                        <p className="max-w-2xl pt-0.5 text-xs sm:text-sm leading-relaxed text-[var(--koma-text-muted)] line-clamp-2">
                          {data.user.bio}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Single Clean Action Button (Sign Out moved to Avatar Menu!) */}
                  <div className="flex flex-wrap items-center gap-2 pb-1 shrink-0">
                    {isOwnProfile ? (
                      <Button
                        size="sm"
                        variant={tab === "settings" ? "plate" : "outline"}
                        onClick={() =>
                          setTab(tab === "settings" ? "shelf" : "settings")
                        }
                      >
                        <Settings className="h-3.5 w-3.5" />
                        <span>
                          {tab === "settings"
                            ? tr("Готово", "Done")
                            : tr("Редактировать профиль", "Edit Profile")}
                        </span>
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant={data.isFollowing ? "secondary" : "plate"}
                        onClick={handleFollow}
                      >
                        {data.isFollowing ? (
                          <>
                            <UserCheck className="h-3.5 w-3.5" />
                            {tr("Вы подписаны", "Following")}
                          </>
                        ) : (
                          <>
                            <UserPlus className="h-3.5 w-3.5" />
                            {tr("Подписаться", "Follow")}
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                </div>

                {socialEntries.length > 0 && (
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    {socialEntries.map(([key, url]) => (
                      <a
                        key={key}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-2 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-3 py-1.5 text-xs font-semibold transition-colors hover:border-[var(--koma-accent)] hover:text-[var(--koma-accent)]"
                      >
                        <SocialBrandIcon
                          kind={key}
                          className="h-4 w-4 shrink-0 text-[var(--koma-accent)]"
                        />
                        <span>{formatSocialBrandLabel(key, locale)}</span>
                        <ExternalLink className="h-3 w-3 opacity-60" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {notice && (
              <div
                role="status"
                aria-live="polite"
                className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-50 flex items-center gap-2.5 rounded-lg border border-emerald-500/50 bg-[var(--koma-surface-elevated)] px-4 py-2.5 text-xs font-semibold text-emerald-300 shadow-2xl backdrop-blur-md"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>{notice}</span>
              </div>
            )}

            {/* Clean Short Navigation Tabs with Crimson Accent (NO duplicate Edit tab!) */}
            {tab !== "settings" && (
              <div className="koma-no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-[var(--koma-border)] text-xs sm:text-sm font-semibold whitespace-nowrap">
                {(
                  [
                    [
                      "shelf",
                      tr("Витрина", "Showcase"),
                      Math.max(effectiveShowcase.length, data.library.length),
                    ],
                    ...(showTierTab
                      ? ([
                          [
                            "tiers",
                            tr("Тир-лист", "Tier List"),
                            data.tierList.length,
                          ],
                        ] as const)
                      : []),
                    [
                      "achievements",
                      tr("Награды", "Awards"),
                      totalUnlockedAch,
                    ],
                    [
                      "endings",
                      tr("Закладки", "Bookmarks"),
                      data.unlockedEndings.length + data.bookmarks.length,
                    ],
                    ...(data.authoredProjects.length > 0
                      ? ([
                          [
                            "authored",
                            tr("Работы", "Works"),
                            data.authoredProjects.length,
                          ],
                        ] as const)
                      : []),
                  ] as [ProfileTab, string, number][]
                ).map(([id, label, count]) => {
                  const active = tab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTab(id)}
                      className={`relative inline-flex shrink-0 items-center gap-1.5 rounded-t-xl px-4 py-2.5 transition-all cursor-pointer ${
                        active
                          ? "bg-[var(--koma-accent)]/14 text-[var(--koma-text)] after:absolute after:inset-x-2 after:bottom-0 after:h-[2.5px] after:rounded-full after:bg-[var(--koma-accent)]"
                          : "text-[var(--koma-text-muted)] hover:bg-[var(--koma-surface)]/70 hover:text-[var(--koma-text)]"
                      }`}
                    >
                      <span>{label}</span>
                      {count > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.2 font-mono-tech text-[11px] ${
                            active
                              ? "bg-[var(--koma-accent)] text-[var(--koma-accent-fg)]"
                              : "bg-[var(--koma-surface-elevated)] text-[var(--koma-text-muted)]"
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* ==============================================================
                TAB 1: LIVE READING + HEATMAP + ASYMMETRIC FAVORITES + BOOKSHELF
                ============================================================== */}
            {tab === "shelf" && (
              <div className="space-y-10">
                {/* LIVE ACTIVITY BENTO: Compact "Сейчас читает" + Sleeker 26-Col Reading Heatmap */}
                <section className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-stretch">
                  {/* Top-Aligned "Currently Reading" Card (5 cols) */}
                  <div className="lg:col-span-5 rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-4 shadow-md flex flex-col justify-start gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--koma-accent)]">
                        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                        {tr("Сейчас читает", "Currently Reading")}
                      </span>
                      {currentlyReading && isOwnProfile && (
                        <span className="font-mono-tech text-xs font-bold text-[var(--koma-text)]">
                          {currentlyReading.progressPct}%
                        </span>
                      )}
                    </div>

                    {currentlyReading ? (
                      <div className="flex flex-1 flex-col justify-between gap-3 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)]/80 p-3">
                        <Link
                          to={currentlyReading.href}
                          className="group flex items-start gap-3"
                        >
                          <div className="h-20 w-14 shrink-0 overflow-hidden rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] shadow-md">
                            <CoverThumbnail
                              url={currentlyReading.coverUrl}
                              thumbhash={currentlyReading.coverThumbhash}
                              alt={currentlyReading.title}
                              className="h-full w-full transition-transform duration-300 group-hover:scale-105"
                            />
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex rounded-md border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--koma-text-muted)]">
                                {renderModeLabelLocalized(
                                  currentlyReading.primaryFormat,
                                  locale,
                                  false,
                                )}
                              </span>
                              {!isOwnProfile && (
                                <span className="inline-flex rounded-md bg-[var(--koma-accent)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--koma-accent)]">
                                  {currentlyReading.shelfLabel}
                                </span>
                              )}
                            </div>
                            <div className="truncate font-display text-lg sm:text-xl font-bold leading-tight text-[var(--koma-text)] group-hover:text-[var(--koma-accent)] transition-colors">
                              {currentlyReading.title}
                            </div>
                            <div className="truncate text-xs text-[var(--koma-text-muted)]">
                              {isOwnProfile && currentlyReading.hasLocalProgress ? (
                                <>
                                  {tr("Остановились на:", "Stopped at:")}{" "}
                                  <span className="text-[var(--koma-text)]/90 font-medium">
                                    {currentlyReading.subtitle}
                                  </span>
                                </>
                              ) : (
                                <>
                                  {tr("Автор:", "By:")}{" "}
                                  <span className="text-[var(--koma-text)]/90 font-medium">
                                    {currentlyReading.authorName}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </Link>

                        {isOwnProfile ? (
                          <div className="space-y-2 pt-0.5">
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--koma-border)]">
                              <div
                                style={{
                                  width: `${currentlyReading.progressPct}%`,
                                  backgroundColor: bannerPalette.border(0.95),
                                }}
                                className="h-full rounded-full transition-all"
                              />
                            </div>
                            <Link
                              to={currentlyReading.href}
                              className="inline-flex h-8.5 w-full items-center justify-center gap-2 rounded-xl bg-[var(--koma-accent)] px-4 text-xs font-bold text-[var(--koma-accent-fg)] shadow-sm transition-transform hover:scale-[1.01] hover:brightness-110"
                            >
                              <Play className="h-3.5 w-3.5 fill-current" />
                              <span>
                                {tr("Продолжить чтение", "Continue reading")}
                              </span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between border-t border-[var(--koma-border)]/70 pt-2.5 text-xs">
                            <span className="text-[var(--koma-text-muted)]">
                              {tr("В списке читателя", "On reader's shelf")}
                            </span>
                            <Link
                              to={`/title/${currentlyReading.slug}`}
                              className="inline-flex items-center gap-1 font-semibold text-[var(--koma-accent)] hover:underline"
                            >
                              <span>{tr("Открыть тайтл", "View title")}</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-1 items-center justify-between gap-3 rounded-xl border border-dashed border-[var(--koma-border)] bg-[var(--koma-bg)]/50 p-4 text-xs text-[var(--koma-text-muted)]">
                        <span>
                          {tr(
                            "Пока не выбрано активное чтение.",
                            "No active read selected yet.",
                          )}
                        </span>
                        {isOwnProfile && (
                          <Link
                            to="/catalog"
                            className="inline-flex items-center gap-1 font-bold text-[var(--koma-accent)] hover:underline"
                          >
                            {tr("В каталог", "Catalog")}
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Compact Full-Width 26-Column GitHub-Style Reading Activity Heatmap (7 cols) */}
                  <div className="lg:col-span-7 rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-4 shadow-md flex flex-col justify-between gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CalendarDays className="h-4 w-4 text-[var(--koma-accent)]" />
                        <span className="text-xs font-bold uppercase tracking-wider text-[var(--koma-text)]">
                          {tr("Календарь чтения", "Reading Activity")}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-[var(--koma-text-muted)]">
                        <span>
                          {tr("Серия:", "Streak:")}{" "}
                          <strong className="text-[var(--koma-text)]">
                            {data.readerStats.currentStreak} {tr("дн.", "d")}
                          </strong>
                        </span>
                        <span>
                          {tr("Рекорд:", "Best:")}{" "}
                          <strong className="text-[var(--koma-text)]">
                            {data.readerStats.bestStreak} {tr("дн.", "d")}
                          </strong>
                        </span>
                        <span className="hidden sm:inline">
                          {tr("Активных дней:", "Active days:")}{" "}
                          <strong className="text-[var(--koma-text)]">
                            {heatmapData.activeDays}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div
                      style={{
                        gridTemplateColumns: "repeat(26, minmax(0, 1fr))",
                      }}
                      className="grid grid-flow-col grid-rows-7 gap-1 w-full"
                      role="img"
                      aria-label={tr(
                        "Тепловая карта активности чтения",
                        "Reading activity heatmap",
                      )}
                    >
                      {heatmapData.cells.map((cell) => {
                        const bg =
                          cell.level === 0
                            ? "bg-[var(--koma-bg)] border border-[var(--koma-border)]/70"
                            : cell.level === 1
                              ? "bg-[var(--koma-accent)]/30"
                              : cell.level === 2
                                ? "bg-[var(--koma-accent)]/55"
                                : cell.level === 3
                                  ? "bg-[var(--koma-accent)]/80"
                                  : "bg-[var(--koma-accent)]";
                        return (
                          <div
                            key={cell.iso}
                            title={`${cell.iso} · ${
                              cell.count > 0
                                ? tr(
                                    `Активность чтения (${cell.count})`,
                                    `Reading activity (${cell.count})`,
                                  )
                                : tr("Нет записей", "No activity")
                            }`}
                            className={`aspect-square w-full rounded-[3px] transition-transform hover:scale-120 ${bg}`}
                          />
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[var(--koma-text-muted)]">
                      <span>{tr("Последние 6 месяцев", "Last 6 months")}</span>
                      <div className="flex items-center gap-1.5">
                        <span>{tr("Меньше", "Less")}</span>
                        <span className="h-2.5 w-2.5 rounded-[2px] border border-[var(--koma-border)] bg-[var(--koma-bg)]" />
                        <span className="h-2.5 w-2.5 rounded-[2px] bg-[var(--koma-accent)]/35" />
                        <span className="h-2.5 w-2.5 rounded-[2px] bg-[var(--koma-accent)]/65" />
                        <span className="h-2.5 w-2.5 rounded-[2px] bg-[var(--koma-accent)]" />
                        <span>{tr("Больше", "More")}</span>
                      </div>
                    </div>
                  </div>
                </section>

                {/* LAYER 1: ASYMMETRIC FAVORITES SHOWCASE (1st favorite featured larger!) */}
                <section className="space-y-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--koma-accent)]">
                        <Sparkles className="h-3.5 w-3.5" />
                        {tr("Избранное читателя", "Reader Picks")}
                      </div>
                      <h2 className="font-display text-2xl sm:text-3xl font-bold">
                        {tr("Фавориты", "Favorites")}
                      </h2>
                      <p className="text-xs text-[var(--koma-text-muted)]">
                        {tr(
                          "До 6 любимых произведений с личной заметкой",
                          "Up to 6 favorite works featured on this profile with a personal note",
                        )}
                      </p>
                    </div>

                    {isOwnProfile && !editingShowcase && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleOpenEditShowcase}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        {tr("Настроить фавориты", "Edit Favorites")}
                      </Button>
                    )}
                  </div>

                  {editingShowcase && isOwnProfile ? (
                    <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-4 sm:p-5 space-y-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold">
                          {tr(
                            `Настройка фаворитов (${showcaseDraft.length}/6)`,
                            `Edit Favorites (${showcaseDraft.length}/6)`,
                          )}
                        </span>
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setEditingShowcase(false)}
                          >
                            {tr("Отмена", "Cancel")}
                          </Button>
                          <Button
                            size="sm"
                            variant="plate"
                            disabled={savingShowcase}
                            onClick={handleSaveShowcase}
                          >
                            {savingShowcase
                              ? tr("Сохранение...", "Saving...")
                              : tr("Сохранить витрину", "Save Showcase")}
                          </Button>
                        </div>
                      </div>

                      {showcaseDraft.length < 6 && (
                        <div className="space-y-2">
                          <div className="relative">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--koma-text-muted)]" />
                            <input
                              type="search"
                              value={showcaseSearch}
                              onChange={(e) => setShowcaseSearch(e.target.value)}
                              placeholder={tr(
                                "Добавить тайтл на витрину: введите название или жанр...",
                                "Add a title to your showcase: search by title or genre...",
                              )}
                              className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] pl-8 pr-3 text-xs focus:border-[var(--koma-accent)] focus:outline-none"
                            />
                          </div>
                          <div className="koma-no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
                            {availableForShowcase.slice(0, 10).map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() =>
                                  setShowcaseDraft((prev) =>
                                    prev.length >= 6
                                      ? prev
                                      : [
                                          ...prev,
                                          {
                                            projectSlug: p.slug,
                                            projectTitle: p.title,
                                            coverUrl: p.coverUrl,
                                            coverThumbhash: p.coverThumbhash,
                                            personalNote: "",
                                          },
                                        ],
                                  )
                                }
                                className="flex shrink-0 items-center gap-2 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-1.5 pr-2.5 text-left hover:border-[var(--koma-accent)] cursor-pointer"
                              >
                                <CoverThumbnail
                                  url={p.coverUrl}
                                  thumbhash={p.coverThumbhash}
                                  alt={p.title}
                                  className="h-9 w-7 rounded-xs"
                                />
                                <span className="max-w-[140px] truncate font-bold text-[11px]">
                                  + {p.title}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {showcaseDraft.length === 0 ? (
                        <p className="py-4 text-center text-[var(--koma-text-muted)]">
                          {tr(
                            "Выберите от 1 до 6 любимых произведений выше и добавьте короткую подпись от себя.",
                            "Pick 1 to 6 favorite works above and add a short personal note.",
                          )}
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {showcaseDraft.map((item, idx) => (
                            <div
                              key={item.projectSlug}
                              className="flex items-start gap-3 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3"
                            >
                              <CoverThumbnail
                                url={item.coverUrl}
                                thumbhash={item.coverThumbhash}
                                alt={item.projectTitle}
                                className="h-16 w-12 shrink-0 rounded"
                              />
                              <div className="min-w-0 flex-1 space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate font-bold">
                                    #{idx + 1} · {item.projectTitle}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setShowcaseDraft((prev) =>
                                        prev.filter(
                                          (x) =>
                                            x.projectSlug !== item.projectSlug,
                                        ),
                                      )
                                    }
                                    className="p-0.5 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                <input
                                  type="text"
                                  maxLength={120}
                                  value={item.personalNote}
                                  onChange={(e) =>
                                    setShowcaseDraft((prev) =>
                                      prev.map((x) =>
                                        x.projectSlug === item.projectSlug
                                          ? { ...x, personalNote: e.target.value }
                                          : x,
                                      ),
                                    )
                                  }
                                  placeholder={tr(
                                    "Ваша строчка: чем зацепил сюжет или рисовка...",
                                    "Your note: what hooked you about the story or art...",
                                  )}
                                  className="h-8 w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 text-xs"
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : effectiveShowcase.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-[var(--koma-border)] bg-[var(--koma-surface)]/50 p-7 text-center space-y-2.5 text-xs text-[var(--koma-text-muted)]">
                      <p>
                        {tr(
                          "Список фаворитов пока пуст.",
                          "Favorites list is currently empty.",
                        )}
                      </p>
                      {isOwnProfile && (
                        <Button
                          size="sm"
                          variant="plate"
                          onClick={handleOpenEditShowcase}
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          {tr("Добавить фавориты", "Pick Favorites")}
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                      {effectiveShowcase.map((item, idx) => {
                        const blur =
                          item.ageRating === "18+" && !showAdultThumbnails;
                        const isLead = idx === 0;

                        if (isLead) {
                          return (
                            <article
                              key={item.projectSlug}
                              className="group relative sm:col-span-2 flex flex-col sm:flex-row gap-4 overflow-hidden rounded-2xl border border-[var(--koma-border-strong)] bg-gradient-to-br from-[var(--koma-surface)] via-[var(--koma-surface-elevated)]/65 to-[var(--koma-bg)] p-4 shadow-md transition-all duration-300 hover:-translate-y-0.5 hover:border-[var(--koma-accent)]/70"
                            >
                              <Link
                                to={`/title/${item.projectSlug}`}
                                className="relative block aspect-[3/4] w-28 sm:w-32 shrink-0 overflow-hidden rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] shadow-lg transition-transform duration-300 -rotate-1 group-hover:rotate-0 group-hover:scale-[1.03]"
                              >
                                <CoverThumbnail
                                  url={item.coverUrl}
                                  thumbhash={item.coverThumbhash}
                                  alt={item.projectTitle}
                                  className={`h-full w-full ${
                                    blur ? "blur-xl scale-110 opacity-55" : ""
                                  }`}
                                />
                                <span className="absolute left-1.5 top-1.5 rounded-full bg-[var(--koma-accent)] px-2 py-0.5 text-[10px] font-bold text-[var(--koma-accent-fg)] shadow">
                                  #1
                                </span>
                              </Link>

                              <div className="min-w-0 flex-1 flex flex-col justify-between gap-2.5">
                                <div className="space-y-1.5">
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                    <span className="rounded-md bg-[var(--koma-accent)]/15 px-2 py-0.5 font-semibold text-[var(--koma-accent)]">
                                      {renderModeLabelLocalized(
                                        item.primaryFormat,
                                        locale,
                                        false,
                                      )}
                                    </span>
                                    {item.jamBadge && (
                                      <span className="rounded-md bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 font-bold text-amber-300">
                                        🏆 {tr("Джем", "Jam")}
                                      </span>
                                    )}
                                  </div>
                                  <Link
                                    to={`/title/${item.projectSlug}`}
                                    className="block truncate font-display text-xl sm:text-2xl font-bold leading-tight group-hover:text-[var(--koma-accent)] transition-colors"
                                  >
                                    {item.projectTitle}
                                  </Link>
                                  <div className="text-xs font-medium text-[var(--koma-text-muted)]">
                                    {item.authorName}
                                  </div>
                                  {item.personalNote && (
                                    <blockquote className="relative rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)]/85 pl-5 pr-3 py-2 font-serif text-xs italic leading-relaxed text-[var(--koma-text)] line-clamp-2">
                                      <span
                                        aria-hidden
                                        className="pointer-events-none absolute -top-1.5 left-1.5 font-display text-2xl font-black leading-none text-[var(--koma-accent)]/60"
                                      >
                                        “
                                      </span>
                                      {item.personalNote}
                                    </blockquote>
                                  )}
                                </div>

                                <Link
                                  to={`/title/${item.projectSlug}`}
                                  className="inline-flex items-center gap-1 text-xs font-bold text-[var(--koma-accent)] hover:underline"
                                >
                                  <span>{tr("Открыть произведение", "Open title")}</span>
                                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                                </Link>
                              </div>
                            </article>
                          );
                        }

                        return (
                          <article
                            key={item.projectSlug}
                            className="group flex flex-col justify-between rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-3 shadow-md transition-all duration-300 hover:-translate-y-0.5 hover:border-[var(--koma-accent)]/65 hover:shadow-lg"
                          >
                            <div className="flex items-start gap-3">
                              <Link
                                to={`/title/${item.projectSlug}`}
                                className="relative block aspect-[3/4] w-20 shrink-0 overflow-hidden rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] shadow-sm transition-transform duration-300 group-hover:rotate-[0.6deg]"
                              >
                                <CoverThumbnail
                                  url={item.coverUrl}
                                  thumbhash={item.coverThumbhash}
                                  alt={item.projectTitle}
                                  className={`h-full w-full transition-transform duration-500 group-hover:scale-105 ${
                                    blur ? "blur-xl scale-110 opacity-55" : ""
                                  }`}
                                />
                              </Link>

                              <div className="min-w-0 flex-1 space-y-1">
                                <span className="inline-block rounded bg-[var(--koma-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--koma-text-muted)]">
                                  {renderModeLabelLocalized(
                                    item.primaryFormat,
                                    locale,
                                    false,
                                  )}
                                </span>
                                <Link
                                  to={`/title/${item.projectSlug}`}
                                  className="block line-clamp-2 font-display text-lg font-bold leading-snug group-hover:text-[var(--koma-accent)] transition-colors"
                                >
                                  {item.projectTitle}
                                </Link>
                                <div className="truncate text-[11px] text-[var(--koma-text-muted)]">
                                  {item.authorName}
                                </div>
                              </div>
                            </div>

                            {item.personalNote && (
                              <div className="mt-2.5 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-2 text-xs italic leading-snug text-[var(--koma-text)]/95 line-clamp-2">
                                <Quote className="mb-0.5 inline h-3 w-3 text-[var(--koma-accent)] mr-1" />
                                «{item.personalNote}»
                              </div>
                            )}
                          </article>
                        );
                      })}

                      {/* Compact dashed "+ Добавить любимое" slots fill the row cleanly */}
                      {isOwnProfile &&
                        effectiveShowcase.length < 3 &&
                        Array.from({
                          length: Math.max(0, 3 - effectiveShowcase.length),
                        }).map((_, slotIdx) => (
                          <button
                            key={`fav-slot-${slotIdx}`}
                            type="button"
                            onClick={handleOpenEditShowcase}
                            className="group flex min-h-[168px] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--koma-border-strong)]/70 bg-[var(--koma-surface)]/45 p-4 text-center transition-all hover:border-[var(--koma-accent)] hover:bg-[var(--koma-surface)] cursor-pointer"
                          >
                            <span className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] transition-transform group-hover:scale-110 group-hover:border-[var(--koma-accent)] group-hover:text-[var(--koma-accent)]">
                              <Plus className="h-4 w-4" />
                            </span>
                            <div className="text-xs font-bold text-[var(--koma-text)]">
                              {tr("Добавить любимое", "Add favorite")}
                            </div>
                            <p className="max-w-[170px] text-[11px] text-[var(--koma-text-muted)]">
                              {tr(
                                "Закрепите тайтл с цитатой",
                                "Pin a story with a quote",
                              )}
                            </p>
                          </button>
                        ))}
                    </div>
                  )}
                </section>

                {/* LAYER 2: REALISTIC COLLECTOR'S BOOKSHELF (Unified Accent + Physical Plank!) */}
                <section className="space-y-4 border-t border-[var(--koma-border)] pt-8">
                  <div className="flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--koma-accent)]">
                        <Library className="h-3.5 w-3.5" />
                        {tr(
                          "Коллекционная полка прочитанного",
                          "Collector's Completed Shelf",
                        )}
                      </div>
                      <h2 className="font-display text-2xl sm:text-3xl font-bold">
                        {tr(
                          "Пройденные истории и редкие значки",
                          "Completed Stories & Collector Badges",
                        )}
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-3 py-1.5">
                        <BookOpen className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                        <span>{tr("Историй:", "Stories:")}</span>
                        <strong>{data.readerStats.titlesReadCount}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-3 py-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                        <span>{tr("Финалов:", "Endings:")}</span>
                        <strong>{data.readerStats.endingsUnlockedCount}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-3 py-1.5">
                        <Award className="h-3.5 w-3.5 text-emerald-400" />
                        <span>{tr("Наград:", "Badges:")}</span>
                        <strong>{totalUnlockedAch}</strong>
                      </span>
                    </div>
                  </div>

                  {completedBooks.length > 0 && (
                    <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-gradient-to-b from-[var(--koma-surface)] via-[var(--koma-surface)]/85 to-[var(--koma-bg)] px-4 pt-6 pb-5 sm:px-6 shadow-md">
                      <div
                        className={`koma-no-scrollbar flex items-end gap-6 overflow-x-auto pb-1 ${
                          completedBooks.length <= 5 ? "sm:justify-center" : ""
                        }`}
                      >
                        {completedBooks.map((book, bIdx) => {
                          const blur =
                            book.ageRating === "18+" && !showAdultThumbnails;
                          const heightClasses = [
                            "h-[192px] sm:h-[208px]",
                            "h-[176px] sm:h-[192px]",
                            "h-[198px] sm:h-[214px]",
                            "h-[182px] sm:h-[198px]",
                          ];
                          const spineH = heightClasses[bIdx % heightClasses.length];
                          return (
                            <Link
                              key={`spine-${book.projectId}`}
                              to={`/title/${book.projectSlug}`}
                              className="group relative w-[134px] sm:w-[152px] shrink-0 transition-transform duration-300 hover:-translate-y-2"
                            >
                              <div
                                className={`relative ${spineH} w-full overflow-hidden rounded-t-md rounded-b-[2px] border border-[var(--koma-border-strong)] border-l-[5px] border-l-white/25 bg-[var(--koma-bg)] shadow-[6px_10px_22px_rgba(0,0,0,0.65)]`}
                              >
                                <CoverThumbnail
                                  url={book.coverUrl}
                                  thumbhash={book.coverThumbhash}
                                  alt={book.projectTitle}
                                  className={`h-full w-full transition-transform duration-500 group-hover:scale-105 ${
                                    blur ? "blur-xl scale-110 opacity-55" : ""
                                  }`}
                                />
                              </div>
                              <div className="mx-1 h-1.5 rounded-full bg-black/50 blur-[3px] transition-opacity group-hover:opacity-40" />
                            </Link>
                          );
                        })}

                        {/* Subtle ghost slots when shelf has <= 3 books so the plank feels balanced */}
                        {isOwnProfile &&
                          completedBooks.length < 4 &&
                          Array.from({ length: 4 - completedBooks.length }).map(
                            (_, gIdx) => (
                              <Link
                                key={`ghost-${gIdx}`}
                                to="/catalog"
                                title={tr("Добавить новую книгу на полку", "Discover another story")}
                                className="hidden md:flex h-[176px] w-[132px] shrink-0 flex-col items-center justify-center gap-1.5 rounded-t-md border-2 border-dashed border-[var(--koma-border)]/65 bg-[var(--koma-bg)]/35 text-center text-[11px] text-[var(--koma-text-muted)]/75 transition-colors hover:border-[var(--koma-accent)] hover:text-[var(--koma-accent)]"
                              >
                                <Plus className="h-4 w-4" />
                                <span>{tr("Свободно", "Open slot")}</span>
                              </Link>
                            ),
                          )}
                      </div>

                      {/* Physical Bookshelf Plank */}
                      <div className="koma-shelf-plank -mx-1 sm:-mx-2 mb-4" />

                      {/* 2-Line Readable Titles + Single Rarest Badge per Book (full list in tooltip!) */}
                      <div
                        className={`koma-no-scrollbar flex items-start gap-6 overflow-x-auto ${
                          completedBooks.length <= 5 ? "sm:justify-center" : ""
                        }`}
                      >
                        {completedBooks.map((book) => {
                          const allTooltipParts: string[] = [];
                          if (book.jamBadge) {
                            allTooltipParts.push(
                              tr(
                                `🏆 Джем: ${book.jamBadge}`,
                                `🏆 Jam: ${formatJamBadge(book.jamBadge, locale)}`,
                              ),
                            );
                          }
                          if ((book.unlockedEndingsCount ?? 0) > 0) {
                            allTooltipParts.push(
                              tr(
                                `★ Открыто финалов: ${book.unlockedEndingsCount}`,
                                `★ Unlocked endings: ${book.unlockedEndingsCount}`,
                              ),
                            );
                          }
                          if (book.isEarlyReader) {
                            allTooltipParts.push(
                              tr(
                                "⚡ Первая сотня читателей релиза",
                                "⚡ First 100 early readers",
                              ),
                            );
                          }
                          const combinedTooltip = allTooltipParts.join(" · ");

                          return (
                            <Link
                              key={`meta-${book.projectId}`}
                              to={`/title/${book.projectSlug}`}
                              className="group w-[134px] sm:w-[152px] shrink-0 space-y-1.5 text-center sm:text-left"
                            >
                              <div className="line-clamp-2 text-xs font-bold leading-snug text-[var(--koma-text)] group-hover:text-[var(--koma-accent)]">
                                {book.projectTitle}
                              </div>
                              <div className="truncate text-[11px] text-[var(--koma-text-muted)]">
                                {book.authorName}
                              </div>
                              {allTooltipParts.length > 0 && (
                                <div className="flex items-center justify-center sm:justify-start pt-0.5">
                                  {book.jamBadge ? (
                                    <span
                                      title={combinedTooltip}
                                      className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300"
                                    >
                                      🏆 {tr("Джем", "Jam")}
                                    </span>
                                  ) : (book.unlockedEndingsCount ?? 0) > 0 ? (
                                    <span
                                      title={combinedTooltip}
                                      className="inline-flex items-center gap-1 rounded-md border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2 py-0.5 text-[10px] font-semibold text-amber-200"
                                    >
                                      <Sparkles className="h-2.5 w-2.5 text-amber-400" />
                                      {book.unlockedEndingsCount}{" "}
                                      {tr("фин.", "end.")}
                                    </span>
                                  ) : (
                                    <span
                                      title={combinedTooltip}
                                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300"
                                    >
                                      <Zap className="h-2.5 w-2.5 fill-current" />
                                      {tr("Ранний", "Early")}
                                    </span>
                                  )}
                                </div>
                              )}
                            </Link>
                          );
                        })}

                        {isOwnProfile &&
                          completedBooks.length < 4 &&
                          Array.from({ length: 4 - completedBooks.length }).map(
                            (_, gIdx) => (
                              <div
                                key={`ghost-meta-${gIdx}`}
                                className="hidden md:block w-[132px] shrink-0"
                              />
                            ),
                          )}
                      </div>
                    </div>
                  )}

                  {/* Compact Editorial Reading Tracker Table (zero duplicate giant cover cards!) */}
                  <div className="space-y-3 pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-[var(--koma-text-muted)]">
                        {tr(
                          `Трекер чтения (${data.library.length})`,
                          `Reading Tracker (${data.library.length})`,
                        )}
                      </span>
                      <div className="koma-no-scrollbar flex items-center gap-1 overflow-x-auto text-xs">
                        {(
                          [
                            ["all", tr("Все", "All")],
                            ["completed", formatShelfLabel("completed", locale)],
                            ["reading", formatShelfLabel("reading", locale)],
                            ["planned", formatShelfLabel("planned", locale)],
                            ["dropped", formatShelfLabel("dropped", locale)],
                          ] as const
                        ).map(([k, lbl]) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() => setShelfFilter(k)}
                            className={`shrink-0 rounded-full border px-3 py-1 font-semibold cursor-pointer transition-colors ${
                              shelfFilter === k
                                ? "border-[var(--koma-accent)] bg-[var(--koma-accent)] text-[var(--koma-accent-fg)]"
                                : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                            }`}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    {data.library.filter(
                      (i) => shelfFilter === "all" || i.shelf === shelfFilter,
                    ).length === 0 ? (
                      <p className="py-6 text-center text-xs text-[var(--koma-text-muted)]">
                        {tr(
                          "В этом списке пока нет произведений.",
                          "No works in this list yet.",
                        )}
                      </p>
                    ) : (
                      <div className="overflow-hidden rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)]">
                        <div className="divide-y divide-[var(--koma-border)]">
                          {data.library
                            .filter(
                              (i) =>
                                shelfFilter === "all" || i.shelf === shelfFilter,
                            )
                            .map((item) => {
                              const blur =
                                item.ageRating === "18+" && !showAdultThumbnails;
                              return (
                                <Link
                                  key={item.projectId}
                                  to={`/title/${item.projectSlug}`}
                                  className="group flex items-center justify-between gap-3 px-4 py-2.5 text-xs transition-colors hover:bg-[var(--koma-surface-elevated)]/65"
                                >
                                  <div className="flex min-w-0 flex-1 items-center gap-3">
                                    <div className="h-10 w-7 shrink-0 overflow-hidden rounded border border-[var(--koma-border)] bg-[var(--koma-bg)]">
                                      <CoverThumbnail
                                        url={item.coverUrl}
                                        thumbhash={item.coverThumbhash}
                                        alt={item.projectTitle}
                                        className={`h-full w-full ${
                                          blur ? "blur-md scale-110" : ""
                                        }`}
                                      />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="truncate font-bold text-sm text-[var(--koma-text)] group-hover:text-[var(--koma-accent)]">
                                        {item.projectTitle}
                                      </div>
                                      <div className="truncate text-[11px] text-[var(--koma-text-muted)]">
                                        {item.authorName}
                                      </div>
                                    </div>
                                  </div>

                                  <span className="hidden sm:inline-flex shrink-0 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-0.5 text-[11px] text-[var(--koma-text-muted)]">
                                    {renderModeLabelLocalized(
                                      item.primaryFormat,
                                      locale,
                                      false,
                                    )}
                                  </span>

                                  <span
                                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                      item.shelf === "completed"
                                        ? "bg-emerald-500/15 text-emerald-300"
                                        : item.shelf === "reading"
                                          ? "bg-sky-500/15 text-sky-300"
                                          : item.shelf === "planned"
                                            ? "bg-amber-500/15 text-amber-300"
                                            : "bg-white/10 text-[var(--koma-text-muted)]"
                                    }`}
                                  >
                                    {formatShelfLabel(item.shelf, locale)}
                                  </span>

                                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--koma-text-muted)] group-hover:text-[var(--koma-accent)]" />
                                </Link>
                              );
                            })}
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* ==============================================================
                TAB 2: KIND THEMATIC TIER-LIST
                ============================================================== */}
            {tab === "tiers" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold">
                      {tr("Авторский тир-лист вкусов", "Personal Taste Tier List")}
                    </h2>
                    <p className="text-xs text-[var(--koma-text-muted)]">
                      {tr(
                        `Тёплая шкала рекомендаций для друзей и чатов · выбрано ${data.tierList.length}/15`,
                        `Kind recommendation tiers for friends & chats · ${data.tierList.length}/15 picked`,
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {data.tierList.length > 0 && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleShareTierList}
                        title={tr(
                          "Скачать PNG-карточку для Telegram и скопировать ссылку",
                          "Download shareable PNG card and copy profile link",
                        )}
                      >
                        <Share2 className="h-3.5 w-3.5" />
                        <span>{tr("Поделиться PNG", "Share PNG")}</span>
                        <Download className="h-3 w-3 opacity-65" />
                      </Button>
                    )}
                    {isOwnProfile && (
                      <Button
                        size="sm"
                        variant={editingTiers ? "plate" : "outline"}
                        onClick={() => setEditingTiers((v) => !v)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        {editingTiers
                          ? tr("Готово", "Done")
                          : tr("Настроить тир-лист", "Customize Tiers")}
                      </Button>
                    )}
                  </div>
                </div>

                {data.tierList.length > 0 && !editingTiers && (
                  <div className="koma-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setTierViewFilter("ALL")}
                      className={`shrink-0 rounded-md border px-2.5 py-1 font-semibold cursor-pointer ${
                        tierViewFilter === "ALL"
                          ? "border-[var(--koma-ink-plate)] bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                          : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)]"
                      }`}
                    >
                      {tr("Все", "All")} ({data.tierList.length})
                    </button>
                    {KIND_TIER_ORDER.map((rk) => {
                      const cnt = populatedTiers.get(rk) ?? 0;
                      if (cnt === 0) return null;
                      const meta = getKindTierMeta(rk, isEn);
                      return (
                        <button
                          key={rk}
                          type="button"
                          onClick={() => setTierViewFilter(rk)}
                          className={`shrink-0 rounded-md border px-2.5 py-1 font-semibold cursor-pointer ${
                            tierViewFilter === rk
                              ? `${meta.badgeBg} border-transparent`
                              : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                          }`}
                        >
                          {meta.title} · {cnt}
                        </button>
                      );
                    })}
                  </div>
                )}

                {editingTiers && isOwnProfile && (
                  <div className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-3.5 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative min-w-[200px] flex-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--koma-text-muted)]" />
                        <input
                          type="search"
                          value={tierSearchQuery}
                          onChange={(e) => setTierSearchQuery(e.target.value)}
                          disabled={data.tierList.length >= 15}
                          placeholder={tr(
                            "Живой поиск по названию, автору или жанру...",
                            "Search by title, creator, or genre...",
                          )}
                          className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] pl-8 pr-3 text-xs focus:outline-none focus:border-[var(--koma-accent)]"
                        />
                      </div>

                      <select
                        value={pickTier}
                        onChange={(e) =>
                          setPickTier(e.target.value as KindTierRank)
                        }
                        disabled={data.tierList.length >= 15}
                        className="h-9 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs font-bold"
                      >
                        {KIND_TIER_ORDER.map((r) => {
                          const meta = getKindTierMeta(r, isEn);
                          return (
                            <option key={r} value={r}>
                              {meta.title} — {meta.subtitle}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    {data.tierList.length >= 15 ? (
                      <div className="text-[11px] text-amber-300">
                        {tr(
                          "Достигнут максимум 15/15 произведений.",
                          "Maximum of 15/15 titles reached.",
                        )}
                      </div>
                    ) : availableToAddToTier.length === 0 ? (
                      <div className="text-[11px] text-[var(--koma-text-muted)]">
                        {tr(
                          "Все подходящие тайтлы уже распределены.",
                          "All matching titles have already been added.",
                        )}
                      </div>
                    ) : (
                      <div className="koma-no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
                        {availableToAddToTier.slice(0, 12).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            disabled={savingTiers}
                            onClick={async () => {
                              const next = [
                                ...data.tierList.map((i) => ({
                                  projectSlug: i.projectSlug,
                                  tier: normalizeKindTier(i.tier) as TierRank,
                                })),
                                {
                                  projectSlug: p.slug,
                                  tier: pickTier as TierRank,
                                },
                              ];
                              await persistTierEntries(next);
                            }}
                            className="group flex shrink-0 items-center gap-2 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-1.5 pr-2.5 text-left transition-colors hover:border-[var(--koma-accent)] cursor-pointer"
                          >
                            <CoverThumbnail
                              url={p.coverUrl}
                              thumbhash={p.coverThumbhash}
                              alt={p.title}
                              className="h-9 w-7 shrink-0 rounded-xs"
                            />
                            <div className="min-w-0">
                              <div className="max-w-[140px] truncate font-bold text-[11px] group-hover:text-[var(--koma-accent)]">
                                {p.title}
                              </div>
                              <div className="text-[10px] text-[var(--koma-text-muted)]">
                                {tr(
                                  `+ в «${getKindTierMeta(pickTier, false).title}»`,
                                  `+ to "${getKindTierMeta(pickTier, true).title}"`,
                                )}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {data.tierList.length === 0 && !editingTiers ? (
                  <div className="rounded-xl border border-dashed border-[var(--koma-border)] bg-[var(--koma-surface)]/50 p-7 text-center space-y-2.5 text-xs text-[var(--koma-text-muted)]">
                    <p>
                      {tr(
                        "Соберите свой тематический тир-лист («Шедевр», «Зацепило», «Годно», «Под настроение») и скачайте красивую PNG-карточку для друзей.",
                        "Build your thematic tier list ('Masterpiece', 'Captivating', 'Solid Pick', 'Cozy Mood') and export a clean PNG card to share with friends.",
                      )}
                    </p>
                    {isOwnProfile && (
                      <Button
                        size="sm"
                        variant="plate"
                        onClick={() => setEditingTiers(true)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        {tr("Заполнить тир-лист", "Build Tier List")}
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-xl divide-y divide-[var(--koma-border)] border border-[var(--koma-border-strong)] bg-[var(--koma-surface)]">
                    {KIND_TIER_ORDER.map((tierKey) => {
                      if (
                        !editingTiers &&
                        tierViewFilter !== "ALL" &&
                        tierViewFilter !== tierKey
                      ) {
                        return null;
                      }
                      const rowItems: TierListItemDto[] = data.tierList.filter(
                        (x) => normalizeKindTier(x.tier) === tierKey,
                      );
                      if (!editingTiers && rowItems.length === 0) {
                        return null;
                      }
                      const meta = getKindTierMeta(tierKey, isEn);
                      return (
                        <div key={tierKey} className="flex flex-row items-stretch">
                          <div
                            className={`flex w-26 sm:w-36 shrink-0 flex-col items-center justify-center gap-0.5 px-2.5 py-2.5 text-center ${meta.badgeBg}`}
                          >
                            <span className="text-xs sm:text-sm font-bold leading-tight">
                              {meta.title}
                            </span>
                            <span className="text-[10px] opacity-85 leading-tight">
                              {meta.subtitle}
                            </span>
                          </div>

                          <div className="koma-no-scrollbar flex min-w-0 flex-1 flex-nowrap sm:flex-wrap items-start gap-2.5 overflow-x-auto sm:overflow-visible snap-x snap-mandatory p-2.5 min-h-[84px]">
                            {rowItems.length === 0 ? (
                              <span className="self-center text-[11px] text-[var(--koma-text-muted)] px-1">
                                {tr("Пока пусто", "Empty")}
                              </span>
                            ) : (
                              rowItems.map((item) => (
                                <div
                                  key={item.projectId}
                                  className="group relative w-[76px] sm:w-24 shrink-0 snap-start space-y-1"
                                >
                                  <Link
                                    to={`/title/${item.projectSlug}`}
                                    className="block aspect-[3/4] overflow-hidden rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] hover:border-[var(--koma-accent)]"
                                  >
                                    <CoverThumbnail
                                      url={item.coverUrl}
                                      thumbhash={item.coverThumbhash}
                                      alt={item.projectTitle}
                                      className="h-full w-full group-hover:scale-105 transition-transform"
                                    />
                                  </Link>
                                  <Link
                                    to={`/title/${item.projectSlug}`}
                                    className="block truncate text-[10px] sm:text-[11px] font-semibold leading-tight hover:text-[var(--koma-accent)]"
                                    title={item.projectTitle}
                                  >
                                    {item.projectTitle}
                                  </Link>

                                  {editingTiers && isOwnProfile && (
                                    <div className="flex items-center justify-between gap-0.5 pt-0.5">
                                      <select
                                        aria-label={tr("Сменить уровень", "Change tier")}
                                        value={normalizeKindTier(item.tier)}
                                        disabled={savingTiers}
                                        onChange={(e) =>
                                          handleChangeItemTier(
                                            item.projectSlug,
                                            e.target.value as KindTierRank,
                                          )
                                        }
                                        className="h-6 min-w-0 flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-1 text-[9px] font-bold"
                                      >
                                        {KIND_TIER_ORDER.map((rk) => (
                                          <option key={rk} value={rk}>
                                            {getKindTierMeta(rk, isEn).title}
                                          </option>
                                        ))}
                                      </select>
                                      <button
                                        type="button"
                                        disabled={savingTiers}
                                        onClick={() =>
                                          handleRemoveTierItem(item.projectSlug)
                                        }
                                        title={tr("Убрать", "Remove")}
                                        className="p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                                      >
                                        <X className="h-3 w-3" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ==============================================================
                TAB 3: 2-TIER ACHIEVEMENTS (FULLY LOCALIZED!)
                ============================================================== */}
            {tab === "achievements" && (
              <div className="space-y-9">
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-4 space-y-2.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--koma-text-muted)]">
                        <span>{tr("Звание читателя", "Reader Rank")}</span>
                        <Crown className="h-4 w-4 text-[var(--koma-accent)]" />
                      </div>
                      <div className="font-display text-2xl font-bold">
                        {formatReaderRank(data.readerStats.rankTitle, locale)}
                      </div>
                      <div className="space-y-1 text-xs">
                        <div className="flex justify-between text-[11px] text-[var(--koma-text-muted)]">
                          <span>
                            {tr(
                              `Прочитано историй: ${data.readerStats.titlesReadCount}`,
                              `Stories read: ${data.readerStats.titlesReadCount}`,
                            )}
                          </span>
                          {data.readerStats.nextRankTitle && (
                            <span>
                              {tr(
                                `До «${formatReaderRank(data.readerStats.nextRankTitle, locale)}»: ${data.readerStats.titlesReadCount}/${data.readerStats.nextRankTarget}`,
                                `Next: ${formatReaderRank(data.readerStats.nextRankTitle, locale)} (${data.readerStats.titlesReadCount}/${data.readerStats.nextRankTarget})`,
                              )}
                            </span>
                          )}
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[var(--koma-bg)] overflow-hidden">
                          <div
                            style={{
                              width: `${Math.min(
                                100,
                                Math.round(
                                  (data.readerStats.titlesReadCount /
                                    Math.max(1, data.readerStats.nextRankTarget)) *
                                    100,
                                ),
                              )}%`,
                            }}
                            className="h-full bg-[var(--koma-accent)]"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-4 space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--koma-text-muted)]">
                        <span>{tr("Ежедневный огонёк", "Daily Streak")}</span>
                        <Flame className="h-4 w-4 fill-amber-400 text-amber-400" />
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="font-graphic text-3xl font-bold text-amber-300">
                          {data.readerStats.currentStreak}
                        </span>
                        <span className="text-xs text-[var(--koma-text-muted)]">
                          {tr("дн. подряд", "days in a row")}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--koma-text-muted)]">
                        {tr(
                          `Лучшая серия: ${data.readerStats.bestStreak} дн.`,
                          `Best streak: ${data.readerStats.bestStreak} days`,
                        )}
                      </p>
                    </div>

                    <div className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-4 space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--koma-text-muted)]">
                        <span>{tr("Сюжетные открытия", "Story Discoveries")}</span>
                        <Sparkles className="h-4 w-4 text-[var(--koma-accent)]" />
                      </div>
                      <div className="flex items-baseline gap-2">
                        <span className="font-graphic text-3xl font-bold">
                          {unlockedStoryCount}
                        </span>
                        <span className="text-xs text-[var(--koma-text-muted)]">
                          {tr(
                            `из ${data.storyAchievements.length} в читаемых работах`,
                            `of ${data.storyAchievements.length} in shelved works`,
                          )}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--koma-text-muted)]">
                        {tr(
                          `Открыто финалов: ${data.readerStats.endingsUnlockedCount}`,
                          `Unlocked endings: ${data.readerStats.endingsUnlockedCount}`,
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3 pt-1">
                    <h2 className="font-display text-2xl font-bold">
                      {tr(
                        `Вехи чтения и постоянства (${unlockedMilestoneCount}/${data.achievements.length})`,
                        `Reading & Streak Milestones (${unlockedMilestoneCount}/${data.achievements.length})`,
                      )}
                    </h2>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {data.achievements.map((ach) => {
                        const pct = Math.min(
                          100,
                          Math.round(
                            (ach.progress / Math.max(1, ach.target)) * 100,
                          ),
                        );
                        const locAch = formatPlatformAchievement(ach, locale);
                        return (
                          <div
                            key={ach.code}
                            className={`rounded-xl border p-4 space-y-2.5 ${
                              ach.unlocked
                                ? "border-[var(--koma-border-strong)] bg-[var(--koma-surface)]"
                                : "border-dashed border-[var(--koma-border)] bg-[var(--koma-surface)]/45 opacity-75"
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--koma-accent-soft)]">
                                <AchievementIcon
                                  icon={ach.icon}
                                  className="h-4 w-4 text-[var(--koma-accent)]"
                                />
                                {locAch.rarityLabel}
                              </span>
                              <span className="font-mono-tech text-[10px] text-[var(--koma-text-muted)]">
                                {ach.progress}/{ach.target} ·{" "}
                                {ach.unlocked
                                  ? tr("Открыто", "Unlocked")
                                  : tr("В процессе", "In Progress")}
                              </span>
                            </div>
                            <div className="font-bold text-sm">{locAch.title}</div>
                            <p className="text-xs text-[var(--koma-text-muted)]">
                              {locAch.description}
                            </p>
                            <div className="h-1.5 w-full rounded-full bg-[var(--koma-bg)] overflow-hidden">
                              <div
                                style={{ width: `${pct}%` }}
                                className="h-full bg-[var(--koma-accent)]"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="space-y-4 border-t border-[var(--koma-border)] pt-6">
                  <div>
                    <h2 className="font-display text-2xl font-bold">
                      {tr(
                        `Сюжетные достижения читаемых произведений (${unlockedStoryCount}/${data.storyAchievements.length})`,
                        `Story Achievements from Your Works (${unlockedStoryCount}/${data.storyAchievements.length})`,
                      )}
                    </h2>
                    <p className="text-xs text-[var(--koma-text-muted)]">
                      {tr(
                        "Отображаются только награды из историй, которые вы уже начали читать или добавили на полку.",
                        "Shows only custom story badges from works you have started reading or added to your shelf.",
                      )}
                    </p>
                  </div>

                  {storyAchByProject.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--koma-border)] bg-[var(--koma-surface)]/45 p-6 text-center text-xs text-[var(--koma-text-muted)]">
                      {tr(
                        "Пока нет сюжетных достижений — начните читать произведения с авторскими наградами.",
                        "No story achievements yet — start reading works featuring creator badges.",
                      )}
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {storyAchByProject.map((group) => (
                        <div key={group.slug} className="space-y-2.5">
                          <div className="flex items-center justify-between border-b border-[var(--koma-border)] pb-1.5">
                            <Link
                              to={`/title/${group.slug}`}
                              className="font-display text-xl font-bold hover:text-[var(--koma-accent)]"
                            >
                              {group.title}
                            </Link>
                            <span className="text-xs text-[var(--koma-text-muted)]">
                              {tr("Открыто:", "Unlocked:")}{" "}
                              {group.items.filter((x) => x.unlocked).length}/
                              {group.items.length}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            {group.items.map((sa) => {
                              const hiddenSpoiler = !sa.unlocked && sa.isSecret;
                              const locSa = formatStoryAchievementText(
                                sa,
                                locale,
                              );
                              return (
                                <div
                                  key={`${sa.projectSlug}-${sa.achId}`}
                                  className={`flex items-start gap-3 rounded-xl border p-3.5 ${
                                    sa.unlocked
                                      ? "border-[var(--koma-border-strong)] bg-[var(--koma-surface)]"
                                      : "border-dashed border-[var(--koma-border)] bg-[var(--koma-surface)]/40 opacity-70"
                                  }`}
                                >
                                  <div
                                    className={`flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border ${
                                      sa.unlocked
                                        ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/15 text-[var(--koma-accent)]"
                                        : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)]"
                                    }`}
                                  >
                                    <AchievementIcon
                                      icon={sa.icon}
                                      locked={hiddenSpoiler}
                                      className="h-6 w-6"
                                    />
                                  </div>

                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-bold text-sm truncate">
                                        {hiddenSpoiler
                                          ? tr(
                                              "Скрытое сюжетное событие",
                                              "Secret Story Event",
                                            )
                                          : locSa.title}
                                      </span>
                                      <span className="shrink-0 text-[10px] font-semibold uppercase text-[var(--koma-text-muted)]">
                                        {sa.unlocked
                                          ? tr("Открыто", "Unlocked")
                                          : tr("Закрыто", "Locked")}
                                      </span>
                                    </div>
                                    <p className="text-xs text-[var(--koma-text-muted)]">
                                      {hiddenSpoiler
                                        ? tr(
                                            "Откроется во время чтения ключевой главы.",
                                            "Unlocks automatically while reading a key chapter scene.",
                                          )
                                        : locSa.description}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: UNLOCKED ENDINGS & FRAME BOOKMARKS */}
            {tab === "endings" && (
              <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
                <div className="space-y-3">
                  <h3 className="flex items-center gap-2 font-display text-2xl font-bold">
                    <Sparkles className="h-4 w-4 text-[var(--koma-accent)]" />
                    {tr("Коллекция открытых финалов", "Unlocked Endings")}
                  </h3>
                  {data.unlockedEndings.length === 0 ? (
                    <p className="text-xs text-[var(--koma-text-muted)]">
                      {tr(
                        "Пока не открыт ни один финал.",
                        "No endings unlocked yet.",
                      )}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {data.unlockedEndings.map((e) => (
                        <Link
                          key={`${e.projectSlug}-${e.nodeId}`}
                          to={`/read/${e.projectSlug}/${e.chapterSlug}?node=${e.nodeId}`}
                          className="flex items-center justify-between rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-3 text-xs hover:border-[var(--koma-accent)]"
                        >
                          <div>
                            <div className="font-bold">{e.nodeTitle}</div>
                            <div className="text-[11px] text-[var(--koma-text-muted)]">
                              {e.projectTitle}
                            </div>
                          </div>
                          <span className="text-xs font-semibold text-[var(--koma-accent)]">
                            {tr("Перейти →", "Open →")}
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <h3 className="flex items-center gap-2 font-display text-2xl font-bold">
                    <Bookmark className="h-4 w-4 text-[var(--koma-accent)]" />
                    {tr("Сохранённые кадры и сцены", "Saved Panels & Scenes")}
                  </h3>
                  {data.bookmarks.length === 0 ? (
                    <p className="text-xs text-[var(--koma-text-muted)]">
                      {tr(
                        "Закладки на кадры пока не добавлены.",
                        "No panel or scene bookmarks saved yet.",
                      )}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {data.bookmarks.map((bm) => (
                        <div
                          key={bm.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-3 text-xs"
                        >
                          <Link
                            to={`/read/${bm.projectSlug}/${bm.chapterSlug}?node=${bm.nodeId}`}
                            className="min-w-0 flex-1 hover:text-[var(--koma-accent)]"
                          >
                            <div className="font-bold truncate">
                              {bm.nodeTitle}
                            </div>
                            <div className="text-[11px] text-[var(--koma-text-muted)]">
                              {bm.projectTitle} · {bm.chapterSlug}
                            </div>
                          </Link>

                          {isOwnProfile && (
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteSceneBookmark(bm.id);
                                setData({
                                  ...data,
                                  bookmarks: data.bookmarks.filter(
                                    (x) => x.id !== bm.id,
                                  ),
                                });
                              }}
                              className="p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 5: AUTHOR PORTFOLIO */}
            {tab === "authored" && (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                {data.authoredProjects.map((p) => {
                  const blur = p.ageRating === "18+" && !showAdultThumbnails;
                  return (
                    <Link
                      key={p.id}
                      to={`/title/${p.slug}`}
                      className="group space-y-2"
                    >
                      <div className="aspect-[3/4] overflow-hidden rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)]">
                        <CoverThumbnail
                          url={p.coverUrl}
                          thumbhash={p.coverThumbhash}
                          alt={p.title}
                          className={`h-full w-full group-hover:scale-105 transition-transform ${
                            blur ? "blur-xl scale-110 opacity-55" : ""
                          }`}
                        />
                      </div>
                      <div className="font-display text-lg font-bold leading-tight group-hover:text-[var(--koma-accent)]">
                        {p.title}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}

            {/* PROFILE EDIT MODE (opened from header button — not a duplicate tab!) */}
            {tab === "settings" && isOwnProfile && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setTab("shelf")}
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    {tr("Вернуться в профиль", "Back to Profile")}
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
                <form
                  onSubmit={handleSaveProfile}
                  className="lg:col-span-7 rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 space-y-4 text-xs"
                >
                  <h3 className="font-display text-2xl font-bold">
                    {tr(
                      "Настройки профиля и донат-ссылки (0% комиссии)",
                      "Profile Settings & Direct Creator Support Links (0% fee)",
                    )}
                  </h3>

                  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3">
                    <UserAvatar
                      src={data.user.avatarUrl}
                      name={data.user.displayName}
                      className="h-14 w-14 rounded-xl border border-[var(--koma-border-strong)] shrink-0"
                    />
                    <div className="flex-1 min-w-[180px] space-y-1.5">
                      <div className="font-semibold">
                        {tr("Аватар и шапка профиля", "Avatar & Profile Banner")}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2.5 text-[11px] font-semibold hover:border-[var(--koma-accent)]">
                          <ImagePlus className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                          <span>
                            {uploadingImg
                              ? tr("Загрузка...", "Uploading...")
                              : tr("Загрузить аватар", "Upload Avatar")}
                          </span>
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleUploadProfileMedia("avatar", f);
                              e.target.value = "";
                            }}
                            className="hidden"
                          />
                        </label>
                        {data.user.avatarUrl && (
                          <button
                            type="button"
                            onClick={() => handleClearProfileMedia("avatar")}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--koma-border)] px-2 text-[11px] text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            {tr("Удалить", "Remove")}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold mb-1">
                      {tr("Отображаемое имя", "Display Name")}
                    </label>
                    <input
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold mb-1">
                      {tr("О себе", "Bio")}
                    </label>
                    <textarea
                      rows={3}
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {(
                      [
                        [
                          "telegram",
                          tr(
                            "Telegram (@ник или t.me/...)",
                            "Telegram (@handle or t.me/...)",
                          ),
                        ],
                        ["boosty", "Boosty"],
                        [
                          "tribute",
                          tr("Tribute (Telegram-донаты)", "Tribute (Telegram)"),
                        ],
                        ["donationalerts", "DonationAlerts"],
                        [
                          "kaspi",
                          tr("Kaspi (ссылка оплаты)", "Kaspi (payment link)"),
                        ],
                        ["kofi", "Ko-fi"],
                        ["github", "GitHub"],
                        [
                          "website",
                          tr(
                            "Личный сайт / портфолио",
                            "Personal Website / Portfolio",
                          ),
                        ],
                      ] as [keyof SocialLinks, string][]
                    ).map(([field, label]) => (
                      <div key={field}>
                        <label className="mb-1 flex items-center gap-1.5 font-semibold">
                          <SocialBrandIcon
                            kind={field}
                            className="h-3.5 w-3.5 text-[var(--koma-accent)]"
                          />
                          <span>{label}</span>
                        </label>
                        <input
                          type="text"
                          value={links[field] ?? ""}
                          onChange={(e) =>
                            setLinks({
                              ...links,
                              [field]: e.target.value || undefined,
                            })
                          }
                          placeholder={
                            field === "telegram" ? "@username" : "https://..."
                          }
                          className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-2 text-xs"
                        />
                      </div>
                    ))}
                  </div>

                  <Button
                    type="submit"
                    variant="plate"
                    size="md"
                    disabled={saving}
                  >
                    {saving
                      ? tr("Сохранение...", "Saving...")
                      : tr("Сохранить профиль", "Save Profile")}
                  </Button>
                </form>

                <div className="lg:col-span-5 rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 space-y-4 text-xs">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--koma-accent)]/15 text-[var(--koma-accent)]">
                      <SocialBrandIcon kind="telegram" className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="font-display text-xl font-bold leading-tight">
                        {tr("Уведомления в Telegram", "Telegram Notifications")}
                      </h3>
                      <p className="text-[11px] text-[var(--koma-text-muted)]">
                        {tr(
                          "Мгновенные оповещения о выходе новых глав любимых авторов",
                          "Instant alerts when creators you follow publish new chapters",
                        )}
                      </p>
                    </div>
                  </div>

                  {tgSub && (
                    <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[var(--koma-text-muted)]">
                          {tr("Код привязки аккаунта:", "Account link code:")}
                        </span>
                        <code className="font-mono-tech font-bold text-[var(--koma-accent)]">
                          {tgSub.bindCode}
                        </code>
                      </div>
                      <a
                        href={`https://t.me/${tgSub.botUsername}?start=${tgSub.bindCode}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] font-semibold hover:border-[var(--koma-accent)]"
                      >
                        <SocialBrandIcon
                          kind="telegram"
                          className="h-3.5 w-3.5 text-[var(--koma-accent)]"
                        />
                        <span>
                          {tr(
                            `Открыть @${tgSub.botUsername}`,
                            `Open @${tgSub.botUsername}`,
                          )}
                        </span>
                        <ExternalLink className="h-3 w-3 opacity-65" />
                      </a>
                    </div>
                  )}

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setSavingTg(true);
                      try {
                        const updated = await updateMyTelegramSub({
                          chatId: tgChatIdInput.trim(),
                          enabled: tgEnabledInput,
                        });
                        setTgSub(updated);
                        showNotice(
                          updated.connected
                            ? tr(
                                "Telegram-уведомления успешно подключены!",
                                "Telegram notifications connected!",
                              )
                            : tr(
                                "Настройки Telegram сохранены.",
                                "Telegram settings saved.",
                              ),
                        );
                      } catch (err) {
                        showNotice(
                          err instanceof Error
                            ? err.message
                            : tr(
                                "Ошибка сохранения Telegram",
                                "Failed to save Telegram settings",
                              ),
                        );
                      } finally {
                        setSavingTg(false);
                      }
                    }}
                    className="space-y-3"
                  >
                    <div>
                      <label className="block font-semibold mb-1">
                        {tr("Ваш Telegram Chat ID", "Your Telegram Chat ID")}
                      </label>
                      <input
                        type="text"
                        value={tgChatIdInput}
                        onChange={(e) => setTgChatIdInput(e.target.value)}
                        placeholder={tr(
                          "Например: 482910384",
                          "e.g. 482910384",
                        )}
                        className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs"
                      />
                    </div>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tgEnabledInput}
                        onChange={(e) => setTgEnabledInput(e.target.checked)}
                      />
                      <span>
                        {tr(
                          "Присылать уведомления о выходе новых глав",
                          "Send notifications when new chapters drop",
                        )}
                      </span>
                    </label>

                    <Button
                      type="submit"
                      size="sm"
                      variant="secondary"
                      disabled={savingTg}
                      className="w-full"
                    >
                      {savingTg
                        ? tr("Сохранение...", "Saving...")
                        : tr(
                            "Сохранить привязку Telegram",
                            "Save Telegram Link",
                          )}
                    </Button>
                  </form>

                  {/* Account Security: Password Change & Session Revocation */}
                  <div className="border-t border-[var(--koma-border)] pt-5 space-y-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                        <ShieldCheck className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="font-display text-xl font-bold leading-tight">
                          {tr(
                            "Безопасность аккаунта и пароль",
                            "Account Security & Password",
                          )}
                        </h3>
                        <p className="text-[11px] text-[var(--koma-text-muted)]">
                          {tr(
                            "Смена пароля автоматически разлогинивает все чужие сессии",
                            "Changing your password revokes all other active sessions",
                          )}
                        </p>
                      </div>
                    </div>

                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (nextPw !== confirmPw) {
                          showNotice(
                            tr(
                              "Новый пароль и подтверждение не совпадают.",
                              "New password and confirmation do not match.",
                            ),
                          );
                          return;
                        }
                        setSavingPw(true);
                        try {
                          const res = await changeMyPassword({
                            currentPassword: currPw,
                            newPassword: nextPw,
                          });
                          setCurrPw("");
                          setNextPw("");
                          setConfirmPw("");
                          showNotice(
                            tr(
                              `Пароль обновлён! Завершено других сессий: ${res.revokedSessions}`,
                              `Password updated! Revoked other sessions: ${res.revokedSessions}`,
                            ),
                          );
                        } catch (err) {
                          showNotice(
                            err instanceof Error
                              ? err.message
                              : tr(
                                  "Не удалось изменить пароль",
                                  "Failed to update password",
                                ),
                          );
                        } finally {
                          setSavingPw(false);
                        }
                      }}
                      className="space-y-2.5"
                    >
                      <div>
                        <label className="block font-semibold mb-1">
                          {tr("Текущий пароль", "Current Password")}
                        </label>
                        <input
                          type="password"
                          required
                          autoComplete="current-password"
                          value={currPw}
                          onChange={(e) => setCurrPw(e.target.value)}
                          placeholder="••••••••"
                          className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">
                          {tr(
                            "Новый пароль (от 8 символов)",
                            "New Password (min. 8 chars)",
                          )}
                        </label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          autoComplete="new-password"
                          value={nextPw}
                          onChange={(e) => setNextPw(e.target.value)}
                          placeholder="••••••••"
                          className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">
                          {tr(
                            "Повторите новый пароль",
                            "Confirm New Password",
                          )}
                        </label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          autoComplete="new-password"
                          value={confirmPw}
                          onChange={(e) => setConfirmPw(e.target.value)}
                          placeholder="••••••••"
                          className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs"
                        />
                      </div>
                      <Button
                        type="submit"
                        size="sm"
                        variant="plate"
                        disabled={savingPw}
                        className="w-full"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        {savingPw
                          ? tr("Обновление...", "Updating...")
                          : tr("Сменить пароль", "Change Password")}
                      </Button>
                    </form>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={revokingSessions}
                      onClick={async () => {
                        setRevokingSessions(true);
                        try {
                          const res = await revokeMyOtherSessions();
                          showNotice(
                            tr(
                              `Завершено сессий на других устройствах: ${res.revokedSessions}`,
                              `Revoked sessions on other devices: ${res.revokedSessions}`,
                            ),
                          );
                        } catch (err) {
                          showNotice(
                            err instanceof Error
                              ? err.message
                              : tr("Ошибка завершения сессий", "Failed to revoke sessions"),
                          );
                        } finally {
                          setRevokingSessions(false);
                        }
                      }}
                      className="w-full"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      {tr(
                        "Выйти на всех других устройствах",
                        "Sign Out on All Other Devices",
                      )}
                    </Button>

                    {!me?.isRoot && (
                      <div className="border-t border-rose-500/25 pt-3 space-y-2">
                        <div className="text-[11px] font-semibold text-rose-300">
                          {tr("Удаление аккаунта и данных", "Delete Account & Data")}
                        </div>
                        <p className="text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
                          {tr(
                            "Личные данные (email, пароль, сессии), черновики и комментарии будут безвозвратно удалены. Перед удалением вы можете скачать свои работы в JSON/ZIP.",
                            "Personal data (email, password, sessions), drafts, and comments will be permanently deleted. Export your works to JSON/ZIP first if needed.",
                          )}
                        </p>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          className="w-full"
                          onClick={async () => {
                            const ok = window.confirm(
                              tr(
                                "Вы уверены, что хотите безвозвратно удалить свой аккаунт и все данные профиля?",
                                "Are you sure you want to permanently delete your account and all profile data?",
                              ),
                            );
                            if (!ok) return;
                            try {
                              await deleteMyAccountApi();
                              await logout();
                              window.location.assign("/");
                            } catch (err) {
                              showNotice(
                                err instanceof Error
                                  ? err.message
                                  : tr("Не удалось удалить аккаунт", "Failed to delete account"),
                              );
                            }
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {tr("Удалить аккаунт навсегда", "Delete Account Permanently")}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
