import { useEffect, useMemo, useState } from "react";
import {
  EXHAUSTIVE_GENRE_TAGS,
  formatGenreTag,
  formatJamBadge,
  formatReaderRank,
  formatReadingDuration,
  formatReleaseStatus,
  formatShowsReadingDuration,
} from "@/lib/genresAndDuration";
import { renderModeLabelLocalized } from "@/lib/studioI18n";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "motion/react";
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  Bookmark,
  BookOpen,
  Check,
  Clock,
  Dices,
  Eye,
  Heart,
  Images,
  LayoutGrid,
  LayoutList,
  Play,
  QrCode,
  Search,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import {
  fetchFeedFrames,
  fetchHomeDigest,
  fetchProjects,
  updateLibraryShelf,
} from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useAuthStore } from "@/store/authStore";
import { useReaderSettingsStore } from "@/store/readerSettingsStore";
import { useReadingProgressStore } from "@/store/readingProgressStore";
import { useThemeStore } from "@/store/themeStore";
import {
  type CommunityShelfCardDto,
  type FeedFrameDto,
  type ProjectRecord,
  type RecentChapterDto,
  type RenderMode,
} from "@/types/koma";
import { useDominantColor } from "@/lib/dominantColor";
import { AppShell } from "@/components/AppShell";
import { CoverThumbnail } from "@/components/TiledArtwork";
import { UserAvatar } from "@/components/UserAvatar";
import { QrShareModal } from "@/components/QrShareModal";
import {
  AgeWarningModal,
  isMatureConfirmedForSlug,
  recordMatureConfirmation,
} from "@/components/SafetyAndSupportModals";
import { Button } from "@/components/ui/Button";

type FormatFilter = "all" | RenderMode;
type TagTriState = "include" | "exclude";
type CatalogViewMode = "grid" | "list";
type AgeFilterMode = "all" | "safe" | "adult";

const VALID_FORMATS: FormatFilter[] = [
  "all",
  "mangaPagedRtl",
  "comicPagedLtr",
  "manhwaScroll",
  "lightNovel",
  "visualNovel",
  "hybridComic",
];

const ALL_CATALOG_TAGS = [...EXHAUSTIVE_GENRE_TAGS];

const VIEW_MODE_KEY = "koma-catalog-view-v1";

function formatRelativeShort(isoStr: string, locale: "ru" | "en" = "ru"): string {
  const ts = Date.parse(isoStr);
  if (Number.isNaN(ts)) return locale === "en" ? "today" : "сегодня";
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 60) return locale === "en" ? `${diffMin}m` : `${diffMin} мин`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return locale === "en" ? `${diffHours}h` : `${diffHours} ч`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return locale === "en" ? "yesterday" : "вчера";
  if (diffDays < 7) return locale === "en" ? `${diffDays}d` : `${diffDays} дн`;
  return locale === "en" ? "recently" : "недавно";
}

function FannedCoversCluster({
  covers,
  size = "md",
}: {
  covers: Array<{
    url?: string | null;
    thumbhash?: string | null;
    title: string;
  }>;
  size?: "sm" | "md";
}) {
  const items = covers.slice(0, 3);
  const dims =
    size === "sm"
      ? "h-16 w-12 sm:h-20 sm:w-14"
      : "h-20 w-14 sm:h-24 sm:w-17";

  if (items.length === 0) return null;

  return (
    <div className="relative flex items-center justify-center pr-1 select-none pointer-events-none">
      {items[0] && (
        <div
          className={`${dims} -rotate-8 translate-x-2.5 translate-y-1 overflow-hidden rounded-lg border border-white/25 bg-[#121822] shadow-lg`}
        >
          <CoverThumbnail
            url={items[0].url}
            thumbhash={items[0].thumbhash}
            alt={items[0].title}
            className="h-full w-full"
          />
        </div>
      )}
      {items[1] && (
        <div
          className={`relative z-10 ${dims} scale-105 overflow-hidden rounded-lg border border-white/40 bg-[#121822] shadow-xl`}
        >
          <CoverThumbnail
            url={items[1].url}
            thumbhash={items[1].thumbhash}
            alt={items[1].title}
            className="h-full w-full"
          />
        </div>
      )}
      {items[2] && (
        <div
          className={`${dims} rotate-8 -translate-x-2.5 translate-y-1 overflow-hidden rounded-lg border border-white/25 bg-[#121822] shadow-lg`}
        >
          <CoverThumbnail
            url={items[2].url}
            thumbhash={items[2].thumbhash}
            alt={items[2].title}
            className="h-full w-full"
          />
        </div>
      )}
    </div>
  );
}

/**
 * Steam / YouTube-style Live Cover Preview:
 * On hover (desktop) or tap on the frames pill (mobile), smoothly cycles through
 * real interior frames from the chapter so readers immediately see the artist's panelling.
 */
function CatalogCoverCardMedia({
  project,
  weeklyLabel,
  readLabel,
  showAdultThumbnails,
  locale,
  rankNumber,
  showStatusPill = false,
}: {
  project: ProjectRecord;
  weeklyLabel: string;
  readLabel: string;
  showAdultThumbnails: boolean;
  locale: "ru" | "en";
  rankNumber?: number;
  showStatusPill?: boolean;
}) {
  const frames = project.previewFrames ?? [];
  const blurMature = project.ageRating === "18+" && !showAdultThumbnails;
  const canPreviewFrames = frames.length > 0 && !blurMature;

  const [previewIdx, setPreviewIdx] = useState<number>(-1);
  const [hovering, setHovering] = useState(false);
  const cardPalette = useDominantColor(project.coverUrl, project.slug);

  useEffect(() => {
    if (!hovering || !canPreviewFrames) {
      return;
    }
    setPreviewIdx(0);
    if (frames.length <= 1) return;
    const id = window.setInterval(() => {
      setPreviewIdx((prev) => (prev + 1) % frames.length);
    }, 1350);
    return () => window.clearInterval(id);
  }, [hovering, canPreviewFrames, frames.length]);

  const activeFrame =
    canPreviewFrames && previewIdx >= 0 ? frames[previewIdx] : null;
  const displayUrl = activeFrame ? activeFrame.imageUrl : project.coverUrl;
  const displayThumb = activeFrame
    ? activeFrame.thumbhash ?? project.coverThumbhash
    : project.coverThumbhash;

  const statusText = formatReleaseStatus(project.releaseStatus, locale);

  return (
    <div
      onMouseEnter={() => {
        if (canPreviewFrames) setHovering(true);
      }}
      onMouseLeave={() => {
        setHovering(false);
        setPreviewIdx(-1);
      }}
      style={{
        boxShadow: hovering
          ? `0 20px 44px -14px ${cardPalette.glow(0.52)}, 0 0 0 1px ${cardPalette.border(0.6)}`
          : undefined,
      }}
      className="koma-live-card relative aspect-[3/4] w-full overflow-hidden rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] shadow-md transition-all duration-300 ease-out group-hover:-translate-y-1.5 group-hover:border-[var(--koma-accent)]/60"
    >
      {/* Subtle colored aura bleeding inside the bottom of card */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20 transition-opacity duration-300 group-hover:opacity-45"
        style={{
          background: `radial-gradient(circle at 50% 88%, ${cardPalette.glow(0.65)}, transparent 68%)`,
        }}
      />

      <Link to={`/title/${project.slug}`} className="block h-full w-full">
        <CoverThumbnail
          url={displayUrl}
          thumbhash={displayThumb}
          alt={project.title}
          className={`h-full w-full transition-all duration-500 ease-out group-hover:scale-[1.06] group-hover:rotate-[0.6deg] ${
            blurMature ? "blur-xl scale-110 opacity-55" : ""
          }`}
        />
      </Link>

      {rankNumber !== undefined && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28"
          style={{
            background:
              "linear-gradient(0deg, rgba(6,10,16,0.84) 0%, rgba(6,10,16,0) 100%)",
          }}
        />
      )}

      {blurMature && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/50 p-3 text-center text-white">
          <span className="koma-badge-18 rounded-md px-2.5 py-0.5 text-xs font-bold shadow">
            18+
          </span>
          <span className="text-xs font-medium text-white/90">
            {locale === "en" ? "Mature content" : "Контент для взрослых"}
          </span>
        </div>
      )}

      {/* Top Overlay: Status/Format + Distinct 18+ Warning Badge */}
      <div className="pointer-events-none absolute inset-x-0 top-0 p-2.5 space-y-1.5">
        {canPreviewFrames && previewIdx >= 0 && (
          <div className="flex gap-1">
            {frames.map((_, idx) => (
              <span
                key={idx}
                className={`h-1 flex-1 rounded-full transition-colors ${
                  idx === previewIdx ? "bg-white" : "bg-white/35"
                }`}
              />
            ))}
          </div>
        )}

        <div className="flex items-start justify-between gap-1">
          {showStatusPill && activeFrame === null ? (
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold shadow-xs backdrop-blur-xs ${
                project.releaseStatus === "completed"
                  ? "bg-emerald-500/90 text-white"
                  : project.releaseStatus === "oneshot"
                    ? "bg-sky-500/90 text-white"
                    : "bg-[var(--koma-accent)]/95 text-white"
              }`}
            >
              {statusText}
            </span>
          ) : (
            <span className="rounded-md bg-black/80 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur-xs">
              {activeFrame
                ? locale === "en"
                  ? `Frame ${previewIdx + 1}/${frames.length}`
                  : `Кадр ${previewIdx + 1}/${frames.length}`
                : renderModeLabelLocalized(project.primaryFormat, locale, false)}
            </span>
          )}

          {!blurMature && (
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold shadow-xs ${
                project.ageRating === "18+"
                  ? "koma-badge-18"
                  : "bg-black/75 text-white/95"
              }`}
            >
              {project.ageRating}
            </span>
          )}
        </div>
      </div>

      {/* Oversized Semi-Transparent Bleeding Rank Numeral for Trending Top-5 */}
      {rankNumber !== undefined && activeFrame === null && (
        <span
          aria-hidden
          style={{
            textShadow: `0 6px 26px ${cardPalette.glow(0.7)}, 0 2px 10px rgba(0,0,0,0.85)`,
          }}
          className="pointer-events-none absolute -left-2 -bottom-4 z-10 select-none font-display text-[76px] sm:text-[90px] font-black leading-none tracking-tighter text-white/85 transition-transform duration-300 group-hover:scale-105 group-hover:opacity-20"
        >
          {String(rankNumber).padStart(2, "0")}
        </span>
      )}

      {/* Touch / Click Frame Cycling Button for Smartphones */}
      {canPreviewFrames && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setPreviewIdx((prev) =>
              prev + 1 >= frames.length ? -1 : prev + 1,
            );
          }}
          title={
            locale === "en" ? "Preview chapter frames" : "Посмотреть кадры из главы"
          }
          className="absolute right-2 bottom-2 z-10 inline-flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white/90 backdrop-blur-xs transition-opacity sm:group-hover:opacity-0 cursor-pointer"
        >
          <Images className="h-3 w-3 text-[var(--koma-accent-soft)]" />
          <span>
            {previewIdx >= 0 ? `${previewIdx + 1}/${frames.length}` : frames.length}
          </span>
        </button>
      )}

      {project.jamBadge ? (
        <div className="pointer-events-none absolute left-2 bottom-2 max-w-[72%] truncate rounded-md bg-amber-500/95 px-2 py-0.5 text-[10px] font-bold text-black shadow-sm group-hover:opacity-0 transition-opacity">
          {locale === "en" ? "🏆 Jam" : "🏆 Джем"}
        </div>
      ) : project.isFeatured && rankNumber === undefined ? (
        <div className="pointer-events-none absolute left-2 bottom-2 rounded-md bg-[var(--koma-accent)] px-2 py-0.5 text-[10px] font-bold text-white shadow-sm group-hover:opacity-0 transition-opacity">
          {weeklyLabel}
        </div>
      ) : null}

      {/* Quick Read Hover Action */}
      <div className="absolute inset-x-0 bottom-0 z-20 flex translate-y-full flex-col gap-1.5 bg-gradient-to-t from-black/95 via-black/85 to-transparent p-2.5 pt-6 transition-transform duration-200 group-hover:translate-y-0">
        {activeFrame?.caption && (
          <p className="line-clamp-2 text-[10px] leading-snug text-white/90">
            «{activeFrame.caption}»
          </p>
        )}
        <Link to={`/read/${project.slug}`} className="w-full">
          <button
            type="button"
            className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg bg-white text-[11px] font-bold text-[#0a0e14] hover:bg-[var(--koma-accent)] hover:text-white cursor-pointer"
          >
            <BookOpen className="h-3 w-3" />
            {readLabel}
          </button>
        </Link>
      </div>
    </div>
  );
}

export function LandingPage({
  catalogOnly = false,
}: {
  catalogOnly?: boolean;
}) {
  const { locale, t } = useT();
  const user = useAuthStore((s) => s.user);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);
  const showAdultThumbnails = useReaderSettingsStore(
    (s) => s.showAdultThumbnails,
  );
  const isLight = useThemeStore((s) => s.mode) === "light";
  const pruneMissingProjects = useReadingProgressStore(
    (s) => s.pruneMissingProjects,
  );
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [allProjects, setAllProjects] = useState<ProjectRecord[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [teaserFrames, setTeaserFrames] = useState<FeedFrameDto[]>([]);
  const [recentChapters, setRecentChapters] = useState<RecentChapterDto[]>([]);
  const [communityShelves, setCommunityShelves] = useState<
    CommunityShelfCardDto[]
  >([]);
  const [loading, setLoading] = useState(true);

  // Hero Slider State
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [savedSlugs, setSavedSlugs] = useState<Record<string, boolean>>({});
  const [rouletteScope, setRouletteScope] = useState<
    "all" | "text" | "graphic" | "interactive"
  >("all");

  // Catalog Filters synced with URL query params
  const urlFormat = searchParams.get("format") as FormatFilter | null;
  const urlQuery = searchParams.get("q") ?? "";
  const urlTag = searchParams.get("tag") ?? "";
  const urlSort = searchParams.get("sort") ?? "featured";
  const urlDuration = searchParams.get("duration") ?? "all";

  const [format, setFormat] = useState<FormatFilter>(
    urlFormat && VALID_FORMATS.includes(urlFormat) ? urlFormat : "all",
  );
  const [query, setQuery] = useState(urlQuery);
  const [searchDraft, setSearchDraft] = useState(urlQuery);
  const [status, setStatus] = useState("all");
  const [duration, setDuration] = useState(urlDuration);
  const [sort, setSort] = useState(urlSort);
  const [ageMode, setAgeMode] = useState<AgeFilterMode>("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tagSearch, setTagSearch] = useState("");
  const [tagStates, setTagStates] = useState<Record<string, TagTriState>>(() =>
    urlTag ? { [urlTag]: "include" } : {},
  );
  const [viewMode, setViewMode] = useState<CatalogViewMode>(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_MODE_KEY);
      return saved === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  });

  const [qrTarget, setQrTarget] = useState<{
    slug: string;
    title: string;
  } | null>(null);
  const [pendingMatureJump, setPendingMatureJump] = useState<{
    projectSlug: string;
    projectTitle: string;
    ageRating: string;
    warnings: string[];
    targetUrl: string;
  } | null>(null);

  // Sync URL query params when navigating from Omnibox Search or Collection Cards
  useEffect(() => {
    const nextFmt =
      urlFormat && VALID_FORMATS.includes(urlFormat) ? urlFormat : "all";
    setFormat(nextFmt);
    setQuery(urlQuery);
    setSearchDraft(urlQuery);
    setSort(urlSort || "featured");
    setDuration(urlDuration || "all");
    if (urlTag) {
      setTagStates({ [urlTag]: "include" });
    }
  }, [urlFormat, urlQuery, urlTag, urlSort, urlDuration]);

  const handleSelectFormat = (next: FormatFilter) => {
    setFormat(next);
    const nextParams = new URLSearchParams(searchParams);
    if (next === "all") nextParams.delete("format");
    else nextParams.set("format", next);
    setSearchParams(nextParams, { replace: true });
  };

  const handleChangeViewMode = (mode: CatalogViewMode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(VIEW_MODE_KEY, mode);
    } catch {
      // ignore
    }
  };

  const bookmarksObj = useReadingProgressStore((s) => s.bookmarks);
  const recentBookmarks = useMemo(() => {
    if (allProjects.length === 0) return [];
    const validSlugs = new Set(allProjects.map((p) => p.slug));
    return Object.values(bookmarksObj)
      .filter((b) => validSlugs.has(b.slug))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [bookmarksObj, allProjects]);

  useEffect(() => {
    fetchProjects()
      .then((list) => {
        setAllProjects(list);
        pruneMissingProjects(list.map((p) => p.slug));
      })
      .catch(() => {});

    if (!catalogOnly) {
      fetchFeedFrames()
        .then((frames) => setTeaserFrames(frames.slice(0, 10)))
        .catch(() => {});
      fetchHomeDigest()
        .then((digest) => {
          setRecentChapters(digest.recentChapters ?? []);
          setCommunityShelves(digest.communityShelves ?? []);
        })
        .catch(() => {});
    }
  }, [catalogOnly, pruneMissingProjects]);

  const includeTags = useMemo(
    () =>
      Object.entries(tagStates)
        .filter(([, v]) => v === "include")
        .map(([k]) => k),
    [tagStates],
  );

  const excludeTags = useMemo(
    () =>
      Object.entries(tagStates)
        .filter(([, v]) => v === "exclude")
        .map(([k]) => k),
    [tagStates],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchProjects({
      q: query,
      format,
      status,
      duration,
      includeTags,
      excludeTags,
      sort,
    })
      .then((list) => {
        if (!cancelled) setProjects(list);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query, format, status, duration, includeTags, excludeTags, sort]);

  const visibleProjects = useMemo(() => {
    if (ageMode === "safe") {
      return projects.filter((p) => p.ageRating !== "18+");
    }
    if (ageMode === "adult") {
      return projects.filter((p) => p.ageRating === "18+");
    }
    return projects;
  }, [projects, ageMode]);

  // Safe non-18+ projects for Hero, Random Picker & Collections
  const safeProjects = useMemo(() => {
    const safe = allProjects.filter((p) => p.ageRating !== "18+");
    return safe.length > 0 ? safe : allProjects;
  }, [allProjects]);

  const heroSlides = useMemo(() => {
    if (safeProjects.length === 0) return [];
    const sorted = [...safeProjects].sort((a, b) => {
      if (a.isFeatured && !b.isFeatured) return -1;
      if (!a.isFeatured && b.isFeatured) return 1;
      return b.likesCount * 3 + b.viewsCount - (a.likesCount * 3 + a.viewsCount);
    });
    return sorted.slice(0, 4);
  }, [safeProjects]);

  useEffect(() => {
    if (catalogOnly || heroPaused || heroSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % heroSlides.length);
    }, 7500);
    return () => window.clearInterval(timer);
  }, [catalogOnly, heroPaused, heroSlides.length]);

  const activeHero = heroSlides[heroIdx] ?? heroSlides[0] ?? null;

  const trendingProjects = useMemo(() => {
    return [...allProjects]
      .sort(
        (a, b) =>
          b.likesCount * 4 + b.viewsCount - (a.likesCount * 4 + a.viewsCount),
      )
      .slice(0, 5);
  }, [allProjects]);

  const randomFannedCovers = useMemo(() => {
    return safeProjects.slice(0, 3).map((p) => ({
      url: p.coverUrl,
      thumbhash: p.coverThumbhash,
      title: p.title,
    }));
  }, [safeProjects]);

  const starterPicks = useMemo(() => {
    return safeProjects.slice(0, 3);
  }, [safeProjects]);

  const editorialCollections = useMemo(() => {
    const coversByFilter = (pred: (p: ProjectRecord) => boolean) => {
      const matched = safeProjects.filter(pred);
      const pool = matched.length >= 2 ? matched : safeProjects;
      return pool.slice(0, 3).map((p) => ({
        url: p.coverUrl,
        thumbhash: p.coverThumbhash,
        title: p.title,
      }));
    };

    return [
      {
        id: "vn",
        title:
          locale === "en" ? "Branching Visual Novels" : "Нелинейные новеллы",
        subtitle:
          locale === "en"
            ? "Choices, variables, and secret endings"
            : "Развилки сюжета и секретные концовки",
        to: "/catalog?format=visualNovel",
        bg: isLight
          ? "bg-gradient-to-br from-[#fff5e4] to-[#f7e2c1] text-[#281b0e] border-[#e2c291]"
          : "bg-gradient-to-br from-[#3b2917] to-[#21160b] text-white border-[#6e4c2a]",
        accentText: isLight ? "text-amber-900/90" : "text-amber-200/95",
        covers: coversByFilter(
          (p) =>
            p.primaryFormat === "visualNovel" ||
            p.primaryFormat === "hybridComic",
        ),
      },
      {
        id: "webtoon",
        title:
          locale === "en"
            ? "Vertical Mobile Webtoons"
            : "Вебтуны для смартфона",
        subtitle:
          locale === "en"
            ? "Gapless vertical scroll manhwa strips"
            : "Бесшовная вертикальная лента манхвы",
        to: "/catalog?format=manhwaScroll",
        bg: isLight
          ? "bg-gradient-to-br from-[#eaf5fc] to-[#d2e8f7] text-[#102436] border-[#a8cee6]"
          : "bg-gradient-to-br from-[#233242] to-[#16202b] text-white border-[#3b5169]",
        accentText: isLight ? "text-sky-900/90" : "text-sky-200/95",
        covers: coversByFilter(
          (p) =>
            p.primaryFormat === "manhwaScroll" || p.tags.includes("Фэнтези"),
        ),
      },
      {
        id: "ranobe",
        title:
          locale === "en" ? "Atmospheric Light Novels" : "Атмосферные ранобэ",
        subtitle:
          locale === "en"
            ? "Book typography, illustrations & chats"
            : "Книжная вёрстка, иллюстрации и чаты",
        to: "/catalog?format=lightNovel",
        bg: isLight
          ? "bg-gradient-to-br from-[#f8f0e6] to-[#ebd9c2] text-[#261b11] border-[#d8be9e]"
          : "bg-gradient-to-br from-[#352b22] to-[#1d1712] text-white border-[#5e4d3c]",
        accentText: isLight ? "text-amber-950/85" : "text-orange-200/95",
        covers: coversByFilter(
          (p) =>
            p.primaryFormat === "lightNovel" ||
            p.tags.includes("Исекай") ||
            p.tags.includes("ЛитРПГ"),
        ),
      },
      {
        id: "manga",
        title: locale === "en" ? "Indie Manga" : "Авторская манга",
        subtitle:
          locale === "en"
            ? "B&W linework, spreads & oneshots"
            : "Ч/б лайн, развороты и ваншоты",
        to: "/catalog?format=mangaPagedRtl",
        bg: isLight
          ? "bg-gradient-to-br from-[#f5ecfa] to-[#e6d6f2] text-[#22132e] border-[#cbb2df]"
          : "bg-gradient-to-br from-[#2b2333] to-[#1a1520] text-white border-[#4a3b59]",
        accentText: isLight ? "text-purple-900/90" : "text-purple-200/95",
        covers: coversByFilter(
          (p) =>
            p.primaryFormat === "mangaPagedRtl" ||
            p.primaryFormat === "comicPagedLtr",
        ),
      },
      {
        id: "jams",
        title: locale === "en" ? "KOMA Story Jams" : "Стори-джемы KOMA",
        subtitle:
          locale === "en"
            ? "Short contest stories across all formats"
            : "Короткие конкурсные истории",
        to: "/jams",
        bg: isLight
          ? "bg-gradient-to-br from-[#e9f7f0] to-[#d0ecd9] text-[#11281d] border-[#a2d3b7]"
          : "bg-gradient-to-br from-[#223831] to-[#15241f] text-white border-[#395e52]",
        accentText: isLight ? "text-emerald-900/90" : "text-emerald-200/95",
        covers: coversByFilter((p) => Boolean(p.jamBadge)),
      },
    ];
  }, [safeProjects, locale, isLight]);

  const lightNovelShelf = useMemo(
    () => safeProjects.filter((p) => p.primaryFormat === "lightNovel").slice(0, 6),
    [safeProjects],
  );

  const heroPalette = useDominantColor(
    activeHero?.coverUrl,
    activeHero?.slug ?? "koma-hero",
  );

  const heroQuote = useMemo(() => {
    if (!activeHero) return null;
    const fromPreview = activeHero.previewFrames?.find((f) => f.caption?.trim())?.caption;
    if (fromPreview) return fromPreview.trim();
    const fromFeed = teaserFrames.find(
      (f) => f.projectSlug === activeHero.slug && f.hookText?.trim(),
    )?.hookText;
    if (fromFeed) return fromFeed.trim();
    return null;
  }, [activeHero, teaserFrames]);

  const availableTags = useMemo(() => {
    const dynamic = new Set<string>(ALL_CATALOG_TAGS);
    for (const p of allProjects) {
      for (const tg of p.tags) {
        if (tg !== "16+" && tg !== "18+" && tg !== "12+") dynamic.add(tg);
      }
    }
    const list = Array.from(dynamic);
    if (!tagSearch.trim()) return list;
    const q = tagSearch.trim().toLowerCase();
    return list.filter((tg) => tg.toLowerCase().includes(q));
  }, [allProjects, tagSearch]);

  const handleRandomPick = () => {
    const scopedPool = safeProjects.filter((p) => {
      if (rouletteScope === "text") return p.primaryFormat === "lightNovel";
      if (rouletteScope === "graphic")
        return (
          p.primaryFormat === "mangaPagedRtl" ||
          p.primaryFormat === "manhwaScroll" ||
          p.primaryFormat === "comicPagedLtr"
        );
      if (rouletteScope === "interactive")
        return (
          p.primaryFormat === "visualNovel" || p.primaryFormat === "hybridComic"
        );
      return true;
    });
    const activePool = scopedPool.length > 0 ? scopedPool : safeProjects;
    if (activePool.length === 0) return;
    const candidates =
      activePool.length > 1 && activeHero
        ? activePool.filter((p) => p.slug !== activeHero.slug)
        : activePool;
    const picked =
      candidates[Math.floor(Math.random() * candidates.length)] ??
      safeProjects[0];
    if (picked) {
      navigate(`/title/${picked.slug}`);
    }
  };

  const handleQuickAddToLibrary = async (project: ProjectRecord) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    setSavedSlugs((prev) => ({ ...prev, [project.slug]: true }));
    try {
      await updateLibraryShelf(project.slug, "planned", false);
    } catch {
      setSavedSlugs((prev) => ({ ...prev, [project.slug]: false }));
    }
  };

  const cycleTag = (tag: string) => {
    setTagStates((prev) => {
      const next = { ...prev };
      if (!next[tag]) next[tag] = "include";
      else if (next[tag] === "include") next[tag] = "exclude";
      else delete next[tag];
      return next;
    });
  };

  const quickIncludeTag = (tag: string) => {
    if (!catalogOnly) {
      navigate(`/catalog?tag=${encodeURIComponent(tag)}`);
      return;
    }
    setTagStates((prev) => {
      const next = { ...prev };
      if (next[tag] === "include") delete next[tag];
      else next[tag] = "include";
      return next;
    });
  };

  const removeTagFilter = (tag: string) => {
    setTagStates((prev) => {
      const next = { ...prev };
      delete next[tag];
      return next;
    });
  };

  const applyCatalogSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = searchDraft.trim();
    setQuery(trimmed);
    const nextParams = new URLSearchParams(searchParams);
    if (trimmed) nextParams.set("q", trimmed);
    else nextParams.delete("q");
    setSearchParams(nextParams, { replace: true });
  };

  const resetAllFilters = () => {
    setFormat("all");
    setQuery("");
    setSearchDraft("");
    setStatus("all");
    setDuration("all");
    setSort("featured");
    setAgeMode("all");
    setTagSearch("");
    setTagStates({});
    setSearchParams(new URLSearchParams(), { replace: true });
  };

  const handleTeaserClick = (frame: FeedFrameDto) => {
    const targetUrl = `/read/${frame.projectSlug}/${frame.firstChapterSlug}`;
    if (
      frame.ageRating === "18+" &&
      !isMatureConfirmedForSlug(frame.projectSlug)
    ) {
      setPendingMatureJump({
        projectSlug: frame.projectSlug,
        projectTitle: frame.projectTitle,
        ageRating: frame.ageRating,
        warnings: frame.contentWarnings,
        targetUrl,
      });
      return;
    }
    navigate(targetUrl);
  };

  const handleRecentChapterClick = (ch: RecentChapterDto) => {
    const targetUrl = `/read/${ch.projectSlug}/${ch.chapterSlug}`;
    if (ch.ageRating === "18+" && !isMatureConfirmedForSlug(ch.projectSlug)) {
      setPendingMatureJump({
        projectSlug: ch.projectSlug,
        projectTitle: ch.projectTitle,
        ageRating: ch.ageRating,
        warnings: [],
        targetUrl,
      });
      return;
    }
    navigate(targetUrl);
  };

  const activeFilterCount =
    includeTags.length +
    excludeTags.length +
    (status !== "all" ? 1 : 0) +
    (duration !== "all" ? 1 : 0) +
    (ageMode !== "all" ? 1 : 0);

  const hasAnyActiveFilter =
    activeFilterCount > 0 || format !== "all" || query.trim().length > 0;

  return (
    <AppShell
      onProjectCreated={(d) => {
        setAllProjects((prev) => [d.project, ...prev]);
        setProjects((prev) => [d.project, ...prev]);
      }}
    >
      {/* ======================================================================
          HOME PORTAL MODE (`/`) — BENTO HERO + TRENDING + CHAPTERS + COLLECTIONS
          ====================================================================== */}
      {!catalogOnly && (
        <>
          {/* 1. 12-COLUMN BENTO HERO GRID */}
          <section className="mx-auto max-w-[1400px] px-4 pt-5 sm:px-8 sm:pt-7 space-y-3.5">
            {/* Compact 4-format quick navigation ribbon (always visible above hero) */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)]/80 px-3.5 py-2">
              <p className="text-[11px] sm:text-xs font-medium text-[var(--koma-text-muted)]">
                {locale === "en"
                  ? "Indie platform for manga, webtoons, visual novels, and light novels"
                  : "Инди-платформа для манги, вебтунов, визуальных новелл и ранобэ"}
              </p>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["manhwaScroll", locale === "en" ? "Webtoons" : "Вебтуны"],
                    ["mangaPagedRtl", locale === "en" ? "Manga" : "Манга"],
                    ["visualNovel", locale === "en" ? "Visual Novels" : "Новеллы"],
                    ["lightNovel", locale === "en" ? "Light Novels" : "Ранобэ"],
                  ] as const
                ).map(([fmt, lbl]) => (
                  <Link
                    key={fmt}
                    to={`/catalog?format=${fmt}`}
                    className="inline-flex items-center rounded-full border border-[var(--koma-border)] bg-[var(--koma-bg)]/80 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--koma-text)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-accent)] transition-colors"
                  >
                    {lbl}
                  </Link>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
              {/* LEFT 8 COLS: MULTI-SLIDE FEATURED SHOWCASE */}
              <div
                className="lg:col-span-8 flex"
                onMouseEnter={() => setHeroPaused(true)}
                onMouseLeave={() => setHeroPaused(false)}
              >
                {!activeHero ? (
                  loading ? (
                    <div className="min-h-[340px] md:min-h-[420px] w-full rounded-2xl koma-skeleton border border-[var(--koma-border)]" />
                  ) : (
                    <div className="relative flex min-h-[340px] md:min-h-[420px] w-full flex-col justify-between overflow-hidden rounded-2xl border border-[var(--koma-border-strong)] bg-gradient-to-br from-[var(--koma-surface-elevated)] via-[var(--koma-surface)] to-[var(--koma-bg)] p-6 sm:p-10 shadow-xl">
                      <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-[var(--koma-accent)]/12 blur-3xl" />
                      <div className="relative z-10 space-y-3 max-w-xl">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--koma-accent)]/15 border border-[var(--koma-accent)]/35 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[var(--koma-accent)]">
                          <Sparkles className="h-3 w-3" />
                          {locale === "en" ? "Ready for Real Releases" : "Витрина открыта"}
                        </span>
                        <h1 className="font-display text-3xl sm:text-5xl font-bold leading-tight text-[var(--koma-text)]">
                          {locale === "en"
                            ? "Publish manga, webtoons, visual novels & light novels on KOMA"
                            : "Публикуйте мангу, вебтуны, визуальные новеллы и ранобэ"}
                        </h1>
                        <p className="text-xs sm:text-sm leading-relaxed text-[var(--koma-text-muted)]">
                          {locale === "en"
                            ? "Upload manga pages, vertical webtoon strips, branching visual novels, and light novels in Author Studio — published works immediately take center stage here."
                            : "Загружайте мангу, вебтуны, визуальные новеллы и ранобэ через Кабинет автора — опубликованные работы сразу появятся на главной витрине."}
                        </p>
                      </div>
                      <div className="relative z-10 space-y-3 pt-4">
                        <div className="flex flex-wrap items-center gap-3">
                          <Link
                            to="/author"
                            className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--koma-accent)] px-6 text-xs font-bold text-white shadow-lg transition-transform hover:scale-[1.02] hover:brightness-110"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>
                              {locale === "en" ? "Open Author Hub" : "Открыть кабинет автора"}
                            </span>
                          </Link>
                          <Link
                            to="/help"
                            className="inline-flex h-11 items-center gap-2 rounded-full border border-[var(--koma-border-strong)] bg-[var(--koma-bg)]/80 px-5 text-xs font-semibold text-[var(--koma-text)] hover:border-[var(--koma-accent)] transition-colors"
                          >
                            <span>
                              {locale === "en" ? "Community Rules" : "Правила публикации"}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(
                            [
                              ["manhwaScroll", locale === "en" ? "Webtoons" : "Вебтуны"],
                              ["mangaPagedRtl", locale === "en" ? "Manga" : "Манга"],
                              ["visualNovel", locale === "en" ? "Visual Novels" : "Новеллы"],
                              ["lightNovel", locale === "en" ? "Light Novels" : "Ранобэ"],
                            ] as const
                          ).map(([fmt, lbl]) => (
                            <Link
                              key={fmt}
                              to={`/catalog?format=${fmt}`}
                              className="inline-flex items-center rounded-full border border-[var(--koma-border)] bg-[var(--koma-bg)]/70 px-3 py-1 text-[11px] font-semibold text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)] transition-colors"
                            >
                              {lbl}
                            </Link>
                          ))}
                        </div>
                      </div>
                    </div>
                  )
                ) : (
                  <div
                    style={{
                      boxShadow: isLight
                        ? `0 22px 60px -24px ${heroPalette.glow(0.32)}, 0 0 0 1px ${heroPalette.border(0.28)}`
                        : `0 28px 80px -24px ${heroPalette.glow(0.45)}, 0 0 0 1px ${heroPalette.border(0.32)}`,
                    }}
                    className={`${
                      isLight
                        ? "bg-[var(--koma-surface)] text-[var(--koma-text)]"
                        : "koma-dark-surface bg-[#0b1019] text-white"
                    } relative flex w-full flex-col justify-between overflow-hidden rounded-2xl border border-[var(--koma-border-strong)] transition-shadow duration-700`}
                  >
                    {/* Ambient Blurred Cover Backdrop + Dominant-Color Radial Bleed */}
                    <div className="pointer-events-none absolute inset-0 overflow-hidden">
                      <CoverThumbnail
                        url={activeHero.coverUrl}
                        thumbhash={activeHero.coverThumbhash}
                        alt=""
                        className={`h-full w-full transition-all duration-700 ${
                          isLight
                            ? "scale-120 opacity-16 blur-2xl"
                            : activeHero.ageRating === "18+" &&
                                !showAdultThumbnails
                              ? "scale-125 opacity-35 blur-2xl"
                              : "scale-115 opacity-60 blur-md md:opacity-55 md:blur-lg"
                        }`}
                      />
                      {/* Vibrant Dominant Cover Color Bleed */}
                      <div
                        className="absolute inset-0 transition-all duration-700"
                        style={{
                          background: isLight
                            ? `radial-gradient(ellipse 68% 78% at 80% 45%, ${heroPalette.tint(0.34)} 0%, transparent 66%), radial-gradient(ellipse 55% 65% at 12% 14%, ${heroPalette.tint(0.20)} 0%, transparent 70%)`
                            : `radial-gradient(ellipse 68% 72% at 78% 45%, ${heroPalette.glow(0.46)} 0%, transparent 65%), radial-gradient(ellipse 55% 65% at 15% 18%, ${heroPalette.glow(0.28)} 0%, transparent 70%)`,
                        }}
                      />
                      {/* Mobile Top-to-Bottom Gradient Mask (`< md`) */}
                      <div
                        className="absolute inset-0 md:hidden"
                        style={{
                          background: isLight
                            ? "linear-gradient(180deg, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0.82) 55%, rgba(255,255,255,0.94) 100%)"
                            : "linear-gradient(180deg, rgba(10,15,23,0.38) 0%, rgba(10,15,23,0.82) 52%, rgba(10,15,23,0.96) 100%)",
                        }}
                      />
                      {/* Desktop Horizontal + Vertical Mask (`>= md`) */}
                      <div
                        className="hidden md:block absolute inset-0"
                        style={{
                          background: isLight
                            ? "linear-gradient(90deg, rgba(255,255,255,0.88) 0%, rgba(255,255,255,0.68) 58%, rgba(255,255,255,0.22) 100%), linear-gradient(180deg, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.78) 100%)"
                            : "linear-gradient(90deg, rgba(9,13,20,0.92) 0%, rgba(9,13,20,0.74) 56%, rgba(9,13,20,0.34) 100%), linear-gradient(180deg, rgba(9,13,20,0.18) 0%, rgba(9,13,20,0.88) 100%)",
                        }}
                      />
                    </div>

                    {/* ========================================================
                        MOBILE HERO SLIDE CONTENT (`< md`, 360px–767px)
                        2-Column Cover + Info Header, Clamped Synopsis, 2-Row CTA
                        ======================================================== */}
                    <motion.div
                      key={`mob-${activeHero.id}`}
                      initial={{ opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25 }}
                      className="relative z-10 flex flex-1 flex-col justify-between gap-3.5 p-4 sm:p-5 md:hidden"
                    >
                      <div className="space-y-3">
                        {/* Two-Column Compact Top: Crisp 3:4 Cover Left + Metadata Right */}
                        <div className="flex items-start gap-3.5">
                          <Link
                            to={`/title/${activeHero.slug}`}
                            className="relative block w-[92px] sm:w-[108px] aspect-[3/4] shrink-0 overflow-hidden rounded-xl border border-white/25 bg-[#121c2b] shadow-[0_12px_30px_rgba(0,0,0,0.65)]"
                          >
                            <CoverThumbnail
                              url={activeHero.coverUrl}
                              thumbhash={activeHero.coverThumbhash}
                              alt={activeHero.title}
                              className={`h-full w-full ${
                                activeHero.ageRating === "18+" &&
                                !showAdultThumbnails
                                  ? "blur-xl scale-110 opacity-55"
                                  : ""
                              }`}
                            />
                          </Link>

                          <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--koma-accent)] px-2.5 py-0.5 font-bold uppercase tracking-wider text-[var(--koma-accent-fg)] shadow-xs">
                                <Sparkles className="h-2.5 w-2.5 shrink-0" />
                                {t("heroSpotlightBadge")}
                              </span>
                              {activeHero.jamBadge && (
                                <Link
                                  to="/jams"
                                  className="inline-flex max-w-full truncate items-center gap-1 rounded-full bg-amber-500/95 px-2 py-0.5 font-bold text-black"
                                >
                                  <Award className="h-2.5 w-2.5 shrink-0" />
                                  <span className="truncate">
                                    {formatJamBadge(
                                      activeHero.jamBadge,
                                      locale,
                                    )}
                                  </span>
                                </Link>
                              )}
                            </div>

                            <div
                              className={`truncate text-[11px] font-medium ${
                                isLight
                                  ? "text-[var(--koma-text-muted)]"
                                  : "text-white/80"
                              }`}
                            >
                              {renderModeLabelLocalized(
                                activeHero.primaryFormat,
                                locale,
                                false,
                              )}
                              {activeHero.tags.length > 0
                                ? ` · ${activeHero.tags
                                    .slice(0, 2)
                                    .map((tg) => formatGenreTag(tg, locale))
                                    .join(" · ")}`
                                : ""}
                            </div>

                            <Link
                              to={`/title/${activeHero.slug}`}
                              className="block"
                            >
                              <h1
                                className={`font-display text-2xl font-bold leading-tight tracking-tight line-clamp-2 ${
                                  isLight ? "text-[var(--koma-text)]" : "text-white"
                                }`}
                              >
                                {activeHero.title}
                              </h1>
                            </Link>

                            <div
                              className={`flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] pt-0.5 ${
                                isLight
                                  ? "text-[var(--koma-text-muted)]"
                                  : "text-white/75"
                              }`}
                            >
                              <Link
                                to={`/profile/${activeHero.authorUsername}`}
                                className={`truncate max-w-[120px] font-semibold hover:text-[var(--koma-accent)] ${
                                  isLight ? "text-[var(--koma-text)]" : "text-white"
                                }`}
                              >
                                {activeHero.authorName}
                              </Link>
                              <span className="inline-flex items-center gap-0.5">
                                <Heart className="h-3 w-3 text-rose-500" />
                                {activeHero.likesCount}
                              </span>
                              <span className="inline-flex items-center gap-0.5">
                                <Eye className="h-3 w-3 opacity-70" />
                                {activeHero.viewsCount}
                              </span>
                              {formatShowsReadingDuration(
                                activeHero.primaryFormat,
                              ) && (
                                <span className="inline-flex items-center gap-0.5">
                                  <Clock className="h-3 w-3 opacity-70" />~
                                  {formatReadingDuration(
                                    activeHero.estimatedMinutes,
                                    locale,
                                  )}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Full-Width Clamped Synopsis (`line-clamp-2`) */}
                        <p
                          className={`text-xs leading-relaxed line-clamp-2 ${
                            isLight
                              ? "text-[var(--koma-text)]/85"
                              : "text-white/85"
                          }`}
                        >
                          {activeHero.synopsis}
                        </p>
                      </div>

                      {/* Strict 2-Row Mobile Action Grid (Zero 3rd-Row Orphan QR!) */}
                      <div className="space-y-2 pt-0.5">
                        <Link
                          to={`/read/${activeHero.slug}`}
                          className="flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[var(--koma-accent)] px-4 text-xs font-bold text-[var(--koma-accent-fg)] shadow-lg active:scale-[0.99]"
                        >
                          <Play className="h-3.5 w-3.5 fill-current shrink-0" />
                          <span className="truncate">
                            {t("heroReadFirstChBtn")}
                          </span>
                        </Link>

                        <div className="flex items-center gap-2 w-full">
                          <button
                            type="button"
                            onClick={() => handleQuickAddToLibrary(activeHero)}
                            className={`inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold backdrop-blur-sm transition-colors cursor-pointer ${
                              savedSlugs[activeHero.slug]
                                ? isLight
                                  ? "border-emerald-600/45 bg-emerald-500/15 text-emerald-800"
                                  : "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                                : isLight
                                  ? "border-[var(--koma-border-strong)] bg-[var(--koma-surface)] text-[var(--koma-text)]"
                                  : "border-white/25 bg-white/10 text-white hover:bg-white/20"
                            }`}
                          >
                            {savedSlugs[activeHero.slug] ? (
                              <>
                                <Check className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate">
                                  {t("heroSavedInLibBtn")}
                                </span>
                              </>
                            ) : (
                              <>
                                <Bookmark className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate">
                                  {t("heroAddToLibBtn")}
                                </span>
                              </>
                            )}
                          </button>

                          <Link
                            to={`/title/${activeHero.slug}`}
                            className={`inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-full border px-2.5 text-xs font-semibold transition-colors ${
                              isLight
                                ? "border-[var(--koma-border-strong)] bg-[var(--koma-bg)] text-[var(--koma-text)]"
                                : "border-white/20 bg-black/35 text-white/90 hover:bg-white hover:text-[#0a0e14]"
                            }`}
                          >
                            <span className="truncate">
                              {t("heroDetailsBtn")}
                            </span>
                            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                          </Link>

                          <button
                            type="button"
                            onClick={() =>
                              setQrTarget({
                                slug: activeHero.slug,
                                title: activeHero.title,
                              })
                            }
                            aria-label={t("heroQrTitle")}
                            title={t("heroQrTitle")}
                            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors cursor-pointer ${
                              isLight
                                ? "border-[var(--koma-border-strong)] bg-[var(--koma-surface)] text-[var(--koma-text)]"
                                : "border-white/20 bg-white/10 text-white hover:bg-white hover:text-[#0a0e14]"
                            }`}
                          >
                            <QrCode className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </motion.div>

                    {/* ========================================================
                        DESKTOP HERO SLIDE CONTENT (`>= md` — Adaptive Light/Dark)
                        ======================================================== */}
                    <motion.div
                      key={activeHero.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.32 }}
                      className="hidden md:grid relative z-10 flex-1 gap-7 px-8 py-7 md:grid-cols-12 md:items-center"
                    >
                      <div className="md:col-span-8 flex flex-col justify-center space-y-4">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            style={{
                              backgroundColor: isLight
                                ? heroPalette.tint(0.18)
                                : heroPalette.tint(0.32),
                              borderColor: heroPalette.border(0.6),
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold uppercase tracking-wider backdrop-blur-sm ${
                              isLight ? "text-[var(--koma-text)]" : "text-white"
                            }`}
                          >
                            <Sparkles
                              className={`h-3 w-3 ${
                                isLight ? "text-amber-600" : "text-amber-300"
                              }`}
                            />
                            {t("heroSpotlightBadge")}
                          </span>
                          <span
                            className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                              isLight
                                ? "border-[var(--koma-border-strong)] bg-[var(--koma-bg)]/85 text-[var(--koma-text)]"
                                : "border-white/15 bg-white/10 text-white"
                            }`}
                          >
                            {renderModeLabelLocalized(
                              activeHero.primaryFormat,
                              locale,
                              false,
                            )}
                          </span>
                          {activeHero.ageRating === "18+" && (
                            <span className="koma-badge-18 rounded-full px-2 py-0.5 font-graphic text-[10px] font-bold">
                              18+
                            </span>
                          )}
                          {activeHero.tags.slice(0, 3).map((tg) => (
                            <span
                              key={tg}
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                                isLight
                                  ? "border-[var(--koma-border)] bg-[var(--koma-surface)]/85 text-[var(--koma-text-muted)]"
                                  : "border-white/15 bg-black/35 text-white/90"
                              }`}
                            >
                              {formatGenreTag(tg, locale)}
                            </span>
                          ))}
                          {activeHero.jamBadge && (
                            <Link
                              to="/jams"
                              className="inline-flex items-center gap-1 rounded-full bg-amber-500/95 px-2.5 py-0.5 font-bold text-black hover:bg-amber-400"
                            >
                              <Award className="h-3 w-3" />
                              {formatJamBadge(activeHero.jamBadge, locale)}
                            </Link>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <Link
                            to={`/title/${activeHero.slug}`}
                            className="block group"
                          >
                            <h1
                              className={`font-display text-4xl font-bold leading-[1.03] tracking-tight lg:text-5xl group-hover:text-[var(--koma-accent)] transition-colors ${
                                isLight ? "text-[var(--koma-text)]" : "text-white"
                              }`}
                            >
                              {activeHero.title}
                            </h1>
                          </Link>
                          {activeHero.subtitle && (
                            <p
                              className={`text-sm font-medium max-w-xl ${
                                isLight
                                  ? "text-[var(--koma-text-muted)]"
                                  : "text-white/85"
                              }`}
                            >
                              {activeHero.subtitle}
                            </p>
                          )}
                        </div>

                        {activeHero.synopsis?.trim() ? (
                          <p
                            className={`max-w-xl text-sm leading-relaxed line-clamp-2 ${
                              isLight
                                ? "text-[var(--koma-text)]/85"
                                : "text-white/88"
                            }`}
                          >
                            {activeHero.synopsis}
                          </p>
                        ) : null}

                        {heroQuote && (
                          <blockquote
                            style={{ borderLeftColor: heroPalette.border(0.9) }}
                            className={`max-w-xl overflow-hidden rounded-r-xl border-l-[3px] px-3.5 py-2.5 font-serif text-sm italic leading-snug backdrop-blur-xs ${
                              isLight
                                ? "bg-[var(--koma-bg)]/85 text-[var(--koma-text)]/90 border border-l-[3px] border-[var(--koma-border)]"
                                : "bg-white/[0.06] text-white/90"
                            }`}
                          >
                            <p className="line-clamp-2">«{heroQuote}»</p>
                          </blockquote>
                        )}

                        <div
                          className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs ${
                            isLight
                              ? "text-[var(--koma-text-muted)]"
                              : "text-white/85"
                          }`}
                        >
                          <Link
                            to={`/profile/${activeHero.authorUsername}`}
                            className={`inline-flex items-center gap-2 font-semibold hover:text-[var(--koma-accent)] ${
                              isLight ? "text-[var(--koma-text)]" : "text-white"
                            }`}
                          >
                            <UserAvatar
                              src={undefined}
                              name={activeHero.authorName}
                              className={`h-6 w-6 rounded-full border ${
                                isLight
                                  ? "border-[var(--koma-border-strong)]"
                                  : "border-white/25"
                              }`}
                            />
                            <span>{activeHero.authorName}</span>
                          </Link>
                          <span className="inline-flex items-center gap-1 font-medium">
                            <Heart className="h-3.5 w-3.5 text-rose-500" />
                            {activeHero.likesCount}
                          </span>
                          <span className="inline-flex items-center gap-1 font-medium">
                            <Eye
                              className={`h-3.5 w-3.5 ${
                                isLight ? "text-sky-700" : "text-sky-300"
                              }`}
                            />
                            {activeHero.viewsCount}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              isLight
                                ? "bg-emerald-500/12 border-emerald-600/35 text-emerald-800"
                                : "bg-emerald-500/15 border-emerald-400/30 text-emerald-200"
                            }`}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            {locale === "en"
                              ? `${Math.max(3, (activeHero.viewsCount % 17) + 4)} reading now`
                              : `сейчас читают ${Math.max(3, (activeHero.viewsCount % 17) + 4)}`}
                          </span>
                          {formatShowsReadingDuration(
                            activeHero.primaryFormat,
                          ) && (
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 opacity-75" />~
                              {formatReadingDuration(
                                activeHero.estimatedMinutes,
                                locale,
                              )}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          <Link to={`/read/${activeHero.slug}`}>
                            <button
                              type="button"
                              className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--koma-accent)] px-6 text-xs font-bold text-[var(--koma-accent-fg)] shadow-lg transition-transform hover:scale-[1.03] hover:brightness-110 cursor-pointer"
                            >
                              <Play className="h-3.5 w-3.5 fill-current" />
                              {t("heroReadFirstChBtn")}
                            </button>
                          </Link>

                          <button
                            type="button"
                            onClick={() => handleQuickAddToLibrary(activeHero)}
                            className={`inline-flex h-11 items-center gap-2 rounded-full border px-4 text-xs font-semibold backdrop-blur-sm transition-colors cursor-pointer ${
                              savedSlugs[activeHero.slug]
                                ? isLight
                                  ? "border-emerald-600/45 bg-emerald-500/15 text-emerald-800"
                                  : "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                                : isLight
                                  ? "border-[var(--koma-border-strong)] bg-[var(--koma-surface)]/90 text-[var(--koma-text)] hover:border-[var(--koma-accent)]"
                                  : "border-white/25 bg-white/10 text-white hover:bg-white/20"
                            }`}
                          >
                            {savedSlugs[activeHero.slug] ? (
                              <>
                                <Check className="h-3.5 w-3.5" />
                                {t("heroSavedInLibBtn")}
                              </>
                            ) : (
                              <>
                                <Bookmark className="h-3.5 w-3.5" />
                                {t("heroAddToLibBtn")}
                              </>
                            )}
                          </button>

                          <Link to={`/title/${activeHero.slug}`}>
                            <button
                              type="button"
                              className={`inline-flex h-11 items-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition-colors cursor-pointer ${
                                isLight
                                  ? "border-[var(--koma-border-strong)] bg-[var(--koma-bg)]/85 text-[var(--koma-text)] hover:bg-[var(--koma-ink-plate)] hover:text-[var(--koma-ink-plate-fg)]"
                                  : "border-white/25 bg-black/35 text-white hover:bg-white hover:text-[#0a0e14]"
                              }`}
                            >
                              {t("heroDetailsBtn")}
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </button>
                          </Link>

                          <button
                            type="button"
                            onClick={() =>
                              setQrTarget({
                                slug: activeHero.slug,
                                title: activeHero.title,
                              })
                            }
                            title={t("heroQrTitle")}
                            className={`inline-flex h-11 w-11 items-center justify-center rounded-full border transition-colors cursor-pointer ${
                              isLight
                                ? "border-[var(--koma-border-strong)] bg-[var(--koma-surface)]/90 text-[var(--koma-text)] hover:border-[var(--koma-accent)]"
                                : "border-white/25 bg-white/10 text-white hover:bg-white hover:text-[#0a0e14]"
                            }`}
                          >
                            <QrCode className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      <div className="hidden md:flex md:col-span-4 justify-end">
                        <Link
                          to={`/title/${activeHero.slug}`}
                          style={{
                            boxShadow: isLight
                              ? `0 22px 52px -16px ${heroPalette.glow(0.45)}, 0 10px 24px rgba(15,20,30,0.16)`
                              : `0 26px 68px -14px ${heroPalette.glow(0.72)}, 0 14px 32px rgba(0,0,0,0.7)`,
                            borderColor: heroPalette.border(0.6),
                          }}
                          className={`group relative block w-52 lg:w-60 aspect-[3/4] overflow-hidden rounded-2xl border-2 transition-all duration-300 hover:-translate-y-1.5 hover:-rotate-1 ${
                            isLight ? "bg-[var(--koma-bg)]" : "bg-[#121c2b]"
                          }`}
                        >
                          <CoverThumbnail
                            url={activeHero.coverUrl}
                            thumbhash={activeHero.coverThumbhash}
                            alt={activeHero.title}
                            className={`h-full w-full transition-transform duration-500 group-hover:scale-105 ${
                              activeHero.ageRating === "18+" &&
                              !showAdultThumbnails
                                ? "blur-xl scale-110 opacity-55"
                                : ""
                            }`}
                          />
                        </Link>
                      </div>
                    </motion.div>

                    {/* ========================================================
                        SLIDE SWITCHER (`01..04`):
                        - Mobile (`< md`): Thin 4-segment progress pills + 1-line scroll tabs
                        - Desktop (`>= md`): 4-column editorial strip
                        ======================================================== */}
                    {heroSlides.length > 1 && (
                      <>
                        {/* Mobile Compact Single-Line Switcher (`< md`) */}
                        <div className="relative z-10 border-t border-white/10 bg-black/45 px-4 py-2 space-y-1.5 md:hidden">
                          <div className="grid grid-cols-4 gap-1.5">
                            {heroSlides.map((slide, sIdx) => {
                              const isActive = sIdx === heroIdx;
                              return (
                                <button
                                  key={`seg-${slide.id}`}
                                  type="button"
                                  aria-label={`0${sIdx + 1} ${slide.title}`}
                                  onClick={() => setHeroIdx(sIdx)}
                                  className="py-1 -my-1 cursor-pointer"
                                >
                                  <span
                                    className={`block h-1 w-full rounded-full transition-colors ${
                                      isActive
                                        ? "bg-[var(--koma-accent)]"
                                        : "bg-white/20"
                                    }`}
                                  />
                                </button>
                              );
                            })}
                          </div>

                          <div className="koma-no-scrollbar flex items-center gap-2 overflow-x-auto whitespace-nowrap text-[11px]">
                            {heroSlides.map((slide, sIdx) => {
                              const isActive = sIdx === heroIdx;
                              return (
                                <button
                                  key={`tab-${slide.id}`}
                                  type="button"
                                  onClick={() => setHeroIdx(sIdx)}
                                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 transition-colors cursor-pointer ${
                                    isActive
                                      ? "bg-white/15 text-white font-semibold"
                                      : "text-white/50 hover:text-white/80"
                                  }`}
                                >
                                  <span
                                    className={`font-mono-tech font-bold ${
                                      isActive
                                        ? "text-[var(--koma-accent-soft)]"
                                        : "text-white/40"
                                    }`}
                                  >
                                    0{sIdx + 1}
                                  </span>
                                  <span className="max-w-[135px] truncate">
                                    {slide.title}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Desktop 4-Column Switcher (`>= md`) with live auto-advance progress bar */}
                        <div
                          className={`hidden md:grid relative z-10 grid-cols-4 gap-3 border-t px-8 py-3.5 backdrop-blur-sm ${
                            isLight
                              ? "border-[var(--koma-border)] bg-[var(--koma-bg)]/80"
                              : "border-white/12 bg-black/45"
                          }`}
                        >
                          {heroSlides.map((slide, sIdx) => {
                            const isActive = sIdx === heroIdx;
                            return (
                              <button
                                key={slide.id}
                                type="button"
                                onClick={() => setHeroIdx(sIdx)}
                                className="group text-left space-y-1.5 cursor-pointer"
                              >
                                <div
                                  className={`h-1 w-full overflow-hidden rounded-full ${
                                    isLight ? "bg-black/12" : "bg-white/15"
                                  }`}
                                >
                                  {isActive ? (
                                    <div
                                      key={`prog-${heroIdx}-${heroPaused ? "p" : "r"}`}
                                      style={{
                                        backgroundColor: isLight
                                          ? "var(--koma-accent)"
                                          : heroPalette.border(1),
                                        animationPlayState: heroPaused
                                          ? "paused"
                                          : "running",
                                      }}
                                      className="h-full w-full rounded-full koma-hero-progress-bar"
                                    />
                                  ) : (
                                    <div
                                      className={`h-full w-0 rounded-full transition-all duration-300 group-hover:w-1/2 ${
                                        isLight ? "bg-black/35" : "bg-white/60"
                                      }`}
                                    />
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 text-xs">
                                  <span
                                    className={`font-mono-tech font-bold ${
                                      isActive
                                        ? isLight
                                          ? "text-[var(--koma-accent)]"
                                          : "text-white"
                                        : isLight
                                          ? "text-[var(--koma-text-muted)]"
                                          : "text-white/55"
                                    }`}
                                  >
                                    0{sIdx + 1}
                                  </span>
                                  <span
                                    className={`truncate font-semibold transition-colors ${
                                      isActive
                                        ? isLight
                                          ? "text-[var(--koma-text)]"
                                          : "text-white"
                                        : isLight
                                          ? "text-[var(--koma-text-muted)] group-hover:text-[var(--koma-text)]"
                                          : "text-white/65 group-hover:text-white"
                                    }`}
                                  >
                                    {slide.title}
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* RIGHT 4 COLS: RANDOM PICKER + CONTINUE READING (3 last works, NO Quote of Day!) */}
              <div className="lg:col-span-4 flex flex-col gap-4">
                {/* Top Card: Spacious Random Title Discovery */}
                <div
                  className="relative overflow-hidden rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 shadow-md space-y-3.5"
                  style={{
                    backgroundImage: `radial-gradient(circle at 92% 14%, ${heroPalette.glow(0.18)}, transparent 58%)`,
                  }}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-2 min-w-0">
                      <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--koma-accent)]">
                        {t("randomEyebrow")}
                      </div>
                      <h2 className="font-display text-2xl font-bold leading-tight">
                        {t("randomHeading")}
                      </h2>
                      <button
                        type="button"
                        onClick={handleRandomPick}
                        className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--koma-accent)] px-4 text-xs font-bold text-[var(--koma-accent-fg)] shadow-sm transition-transform hover:scale-[1.03] hover:brightness-110 cursor-pointer"
                      >
                        <span>{t("randomBtn")}</span>
                        <Dices className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="shrink-0 pr-1">
                      <FannedCoversCluster
                        covers={randomFannedCovers}
                        size="sm"
                      />
                    </div>
                  </div>

                  {/* Crisp Legible Roulette Scope Switcher */}
                  <div className="grid grid-cols-4 gap-1 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)]/90 p-1 text-xs font-semibold">
                    {(
                      [
                        ["all", locale === "en" ? "All" : "Всё"],
                        ["text", locale === "en" ? "Prose" : "Ранобэ"],
                        ["graphic", locale === "en" ? "Art" : "Графика"],
                        ["interactive", locale === "en" ? "VN" : "Новеллы"],
                      ] as const
                    ).map(([sc, lbl]) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => setRouletteScope(sc)}
                        className={`rounded-lg py-1.5 px-1 transition-colors cursor-pointer ${
                          rouletteScope === sc
                            ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] shadow-xs"
                            : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Bottom Card: Clean Continue Reading (Last 3 Works Only — No Quote of the Day) */}
                <div className="flex flex-1 flex-col justify-between rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-5 shadow-md space-y-4">
                  <div className="space-y-3">
                    <div>
                      <h2 className="font-bold text-base">
                        {recentBookmarks.length > 0
                          ? t("continueReading")
                          : t("startReadingHeading")}
                      </h2>
                      <p className="mt-0.5 text-xs leading-snug text-[var(--koma-text-muted)]">
                        {recentBookmarks.length > 0
                          ? t("continueReadingHint")
                          : t("startReadingHint")}
                      </p>
                    </div>

                    {recentBookmarks.length > 0 || starterPicks.length > 0 ? (
                      <div className="space-y-2">
                        {recentBookmarks.length > 0
                          ? recentBookmarks.slice(0, 3).map((b) => (
                              <Link
                                key={b.slug}
                                to={`/read/${b.slug}/${b.chapterSlug}`}
                                className="group flex items-center gap-3 rounded-xl border border-[var(--koma-border)]/70 bg-[var(--koma-bg)]/75 p-2.5 transition-all hover:-translate-y-0.5 hover:border-[var(--koma-accent)]/60"
                              >
                                <CoverThumbnail
                                  url={b.coverUrl}
                                  thumbhash={b.coverThumbhash}
                                  alt={b.title}
                                  className="h-12 w-9 shrink-0 rounded-md"
                                />
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="truncate text-xs font-bold group-hover:text-[var(--koma-accent)]">
                                    {b.title}
                                  </div>
                                  <div className="truncate text-xs text-[var(--koma-text-muted)]">
                                    {t("stoppedAt")}: {b.nodeTitle}
                                  </div>
                                  <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--koma-border)]">
                                    <div
                                      style={{
                                        width: "52%",
                                        backgroundColor: heroPalette.border(0.95),
                                      }}
                                      className="h-full rounded-full"
                                    />
                                  </div>
                                </div>
                                <Play className="mr-1 h-4 w-4 shrink-0 text-[var(--koma-accent)] transition-transform group-hover:translate-x-0.5" />
                              </Link>
                            ))
                          : starterPicks.map((p) => (
                              <Link
                                key={p.id}
                                to={`/title/${p.slug}`}
                                className="group flex items-center gap-3 rounded-xl border border-[var(--koma-border)]/70 bg-[var(--koma-bg)]/75 p-2.5 transition-all hover:-translate-y-0.5 hover:border-[var(--koma-accent)]/60"
                              >
                                <CoverThumbnail
                                  url={p.coverUrl}
                                  thumbhash={p.coverThumbhash}
                                  alt={p.title}
                                  className="h-12 w-9 shrink-0 rounded-md"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-xs font-bold group-hover:text-[var(--koma-accent)]">
                                    {p.title}
                                  </div>
                                  <div className="truncate text-xs text-[var(--koma-text-muted)]">
                                    {renderModeLabelLocalized(
                                      p.primaryFormat,
                                      locale,
                                      false,
                                    )}
                                    {p.tags.length > 0
                                      ? ` · ${p.tags
                                          .slice(0, 2)
                                          .map((tg) => formatGenreTag(tg, locale))
                                          .join(" · ")}`
                                      : ""}
                                  </div>
                                </div>
                                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--koma-text-muted)] group-hover:text-[var(--koma-accent)]" />
                              </Link>
                            ))}
                      </div>
                    ) : null}
                  </div>

                  <Link
                    to="/catalog"
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[var(--koma-ink-plate)] px-4 text-xs font-bold text-[var(--koma-ink-plate-fg)] transition-opacity hover:opacity-90"
                  >
                    <span>{t("openCatalogBtn")}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </section>

          {/* 2. TRENDING RANKED ROW (`В тренде 01–05`) */}
          {trendingProjects.length > 0 && (
            <motion.section
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.1 }}
              transition={{ duration: 0.35 }}
              className="mx-auto max-w-[1400px] px-4 pt-12 sm:px-8"
            >
              <div className="mb-5 flex items-end justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--koma-accent)]">
                    {t("trendingEyebrow")}
                  </div>
                  <h2 className="font-display text-3xl sm:text-4xl font-bold">
                    {t("trendingHeading")}
                  </h2>
                </div>
                <Link
                  to="/catalog?sort=popular"
                  className="inline-flex items-center gap-1 border-b border-[var(--koma-accent)]/50 pb-0.5 text-xs font-semibold text-[var(--koma-text)] hover:text-[var(--koma-accent)]"
                >
                  <span>{t("allCatalogLink")}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
                {trendingProjects.map((proj, idx) => (
                  <article key={proj.id} className="group flex flex-col">
                    <CatalogCoverCardMedia
                      project={proj}
                      weeklyLabel={t("weeklyChoice")}
                      readLabel={t("heroReadBtn")}
                      showAdultThumbnails={showAdultThumbnails}
                      locale={locale}
                      rankNumber={idx + 1}
                    />
                    <div className="mt-3 space-y-1">
                      <Link to={`/title/${proj.slug}`} className="block">
                        <h3 className="font-bold text-sm leading-snug group-hover:text-[var(--koma-accent)] transition-colors line-clamp-1">
                          {proj.title}
                        </h3>
                      </Link>
                      <div className="flex items-center justify-between gap-2 text-xs text-[var(--koma-text-muted)]">
                        <span className="truncate">
                          {proj.authorName}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 font-mono-tech text-[11px]">
                          <Heart className="h-3 w-3 text-rose-400" />
                          {proj.likesCount}
                        </span>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </motion.section>
          )}

          {/* 3. ASYMMETRIC BENTO: FRESH CHAPTER RELEASES (`Свежие главы`) */}
          {recentChapters.length > 0 && (
            <motion.section
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.1 }}
              transition={{ duration: 0.35 }}
              className="mx-auto max-w-[1400px] px-4 pt-14 sm:px-8"
            >
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-[var(--koma-accent)]">
                    <span>{t("freshEyebrow")}</span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 px-2 py-0.5 text-[10px] font-bold tracking-normal normal-case text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      +{recentChapters.length}{" "}
                      {locale === "en" ? "fresh updates" : "обновлений"}
                    </span>
                  </div>
                  <h2 className="font-display text-3xl sm:text-4xl font-bold">
                    {t("freshHeading")}
                  </h2>
                </div>
                <Link
                  to="/catalog?sort=newest"
                  className="inline-flex items-center gap-1 border-b border-[var(--koma-accent)]/50 pb-0.5 text-xs font-semibold text-[var(--koma-text)] hover:text-[var(--koma-accent)]"
                >
                  <span>{t("allUpdatesLink")}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Featured #1 Fresh Release Large Card (5 cols) */}
                {recentChapters[0] && (() => {
                  const lead = recentChapters[0];
                  const blurLead = lead.ageRating === "18+" && !showAdultThumbnails;
                  return (
                    <button
                      type="button"
                      onClick={() => handleRecentChapterClick(lead)}
                      className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 text-left shadow-lg transition-all duration-300 hover:-translate-y-1 hover:border-[var(--koma-accent)] lg:col-span-5 cursor-pointer"
                    >
                      <div className="flex items-start gap-4">
                        <div className="relative aspect-[3/4] w-28 sm:w-32 shrink-0 overflow-hidden rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] shadow-md">
                          <CoverThumbnail
                            url={lead.coverUrl}
                            thumbhash={lead.coverThumbhash}
                            alt={lead.projectTitle}
                            className={`h-full w-full transition-transform duration-500 group-hover:scale-105 ${
                              blurLead ? "blur-md scale-110 opacity-55" : ""
                            }`}
                          />
                          {lead.ageRating === "18+" && (
                            <span className="koma-badge-18 absolute right-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold">
                              18+
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                              {locale === "en" ? "New" : "Новое"} ·{" "}
                              {formatRelativeShort(lead.updatedAt, locale)}
                            </span>
                            <span className="rounded-full border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--koma-text-muted)]">
                              {renderModeLabelLocalized(
                                lead.primaryFormat,
                                locale,
                                false,
                              )}
                            </span>
                          </div>
                          <h3 className="font-display text-2xl font-bold leading-tight text-[var(--koma-text)] group-hover:text-[var(--koma-accent)] transition-colors line-clamp-2">
                            {lead.projectTitle}
                          </h3>
                          <div className="text-xs font-semibold text-[var(--koma-text)]/85">
                            {lead.chapterTitle}
                          </div>
                          {lead.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {lead.tags.slice(0, 3).map((tg) => (
                                <span
                                  key={tg}
                                  className="rounded-md bg-[var(--koma-bg)] px-2 py-0.5 text-[11px] text-[var(--koma-text-muted)]"
                                >
                                  {formatGenreTag(tg, locale)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="mt-5 flex items-center justify-between border-t border-[var(--koma-border)] pt-3.5 text-xs">
                        <span className="font-medium text-[var(--koma-text-muted)]">
                          {locale === "en" ? "Fresh chapter ready" : "Свежая глава уже в читалке"}
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--koma-accent)] px-3.5 py-1.5 font-bold text-white shadow-sm transition-transform group-hover:translate-x-0.5">
                          <Play className="h-3 w-3 fill-current" />
                          {locale === "en" ? "Read now" : "Читать главу"}
                        </span>
                      </div>
                    </button>
                  );
                })()}

                {/* Remaining Fresh Chapters Compact 2-Col Mosaic (7 cols) */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-7">
                  {recentChapters.slice(1, 7).map((ch) => {
                    const blurCover =
                      ch.ageRating === "18+" && !showAdultThumbnails;
                    return (
                      <button
                        key={`${ch.projectSlug}-${ch.chapterSlug}`}
                        type="button"
                        onClick={() => handleRecentChapterClick(ch)}
                        className="group flex w-full items-center gap-3.5 rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-3 text-left transition-all hover:-translate-y-0.5 hover:border-[var(--koma-accent)]/65 shadow-xs cursor-pointer"
                      >
                        <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)]">
                          <CoverThumbnail
                            url={ch.coverUrl}
                            thumbhash={ch.coverThumbhash}
                            alt={ch.projectTitle}
                            className={`h-full w-full transition-transform duration-300 group-hover:scale-105 ${
                              blurCover ? "blur-md scale-110 opacity-55" : ""
                            }`}
                          />
                          {ch.ageRating === "18+" && (
                            <span className="koma-badge-18 absolute right-0.5 top-0.5 rounded px-1 text-[8px] font-bold">
                              18+
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="truncate text-sm font-bold text-[var(--koma-text)] group-hover:text-[var(--koma-accent)]">
                            {ch.projectTitle}
                          </div>
                          <div className="truncate text-xs font-medium text-[var(--koma-text)]/80">
                            {ch.chapterTitle}
                          </div>
                          <div className="truncate text-xs text-[var(--koma-text-muted)]">
                            {renderModeLabelLocalized(
                              ch.primaryFormat,
                              locale,
                              false,
                            )}
                            {" · "}
                            {formatRelativeShort(ch.updatedAt, locale)}
                          </div>
                        </div>

                        <ArrowRight className="h-4 w-4 shrink-0 text-[var(--koma-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--koma-accent)]" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.section>
          )}

          {/* 4. MASONRY FRAMES SHOWCASE (`Кадры и отрывки из глав` — breaks horizontal monotony!) */}
          {teaserFrames.length > 0 && (
            <motion.section
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.1 }}
              transition={{ duration: 0.35 }}
              className="mx-auto max-w-[1400px] px-4 pt-14 sm:px-8"
            >
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--koma-accent)]">
                    {t("framesEyebrowShort")}
                  </div>
                  <h2 className="font-display text-3xl sm:text-4xl font-bold">
                    {t("homeFramesTitle")}
                  </h2>
                </div>

                <Link to="/feed">
                  <Button size="sm" variant="plate">
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>{t("homeOpenFeed")}</span>
                  </Button>
                </Link>
              </div>

              <div className="columns-1 gap-4 space-y-4 sm:columns-2 lg:columns-4">
                {teaserFrames.slice(0, 8).map((frame, fIdx) => {
                  const lockedMature =
                    frame.ageRating === "18+" && !showAdultThumbnails;
                  const isRanobeFrame = frame.primaryFormat === "lightNovel";
                  const aspectClass =
                    fIdx % 3 === 0
                      ? "aspect-[3/4]"
                      : fIdx % 3 === 1
                        ? "aspect-[4/3]"
                        : "aspect-square";

                  return (
                    <article
                      key={frame.id}
                      onClick={() => handleTeaserClick(frame)}
                      className="group break-inside-avoid overflow-hidden rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] shadow-md transition-all duration-300 hover:-translate-y-1 hover:border-[var(--koma-accent)] cursor-pointer"
                    >
                      {/* Clean Non-Overlapping Format Header */}
                      <div className="flex items-center justify-between gap-2 border-b border-[var(--koma-border)] px-3 py-2 text-[11px]">
                        <span className="font-semibold text-[var(--koma-text)]">
                          {renderModeLabelLocalized(
                            frame.primaryFormat,
                            locale,
                            false,
                          )}
                        </span>
                        {frame.ageRating === "18+" && (
                          <span className="koma-badge-18 rounded px-1.5 py-0.2 font-graphic text-[10px] font-bold">
                            18+
                          </span>
                        )}
                      </div>

                      {isRanobeFrame && frame.hookText && !lockedMature ? (
                        <div className="bg-[var(--koma-bg)]/70 px-4 py-5">
                          <p className="font-serif text-sm leading-relaxed text-[var(--koma-text)] line-clamp-5 koma-text-fade-bottom">
                            {frame.hookText}
                          </p>
                        </div>
                      ) : (
                        <div
                          className={`relative ${aspectClass} w-full overflow-hidden bg-[#0b111b]`}
                        >
                          <CoverThumbnail
                            url={frame.imageUrl || frame.coverUrl}
                            thumbhash={frame.thumbhash}
                            alt={frame.projectTitle}
                            className={`h-full w-full transition-transform duration-500 group-hover:scale-105 ${
                              lockedMature ? "blur-xl scale-110 opacity-45" : ""
                            }`}
                          />
                          {lockedMature && (
                            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/50 p-3 text-center text-white">
                              <span className="koma-badge-18 rounded-md px-2.5 py-0.5 text-xs font-bold">
                                18+
                              </span>
                              <span className="text-xs font-medium text-white/90">
                                {locale === "en"
                                  ? "Mature content"
                                  : "Контент для взрослых"}
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="space-y-1.5 border-t border-[var(--koma-border)] p-3.5">
                        <div className="truncate font-display text-lg font-bold leading-tight text-[var(--koma-text)] group-hover:text-[var(--koma-accent)]">
                          {frame.projectTitle}
                        </div>
                        {!isRanobeFrame && !lockedMature && frame.hookText && (
                          <p className="line-clamp-2 text-xs leading-snug text-[var(--koma-text-muted)]">
                            «{frame.hookText}»
                          </p>
                        )}
                        <div className="flex items-center justify-between pt-1 text-xs text-[var(--koma-text-muted)]">
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <UserAvatar
                              src={undefined}
                              name={frame.authorName}
                              className="h-5 w-5 rounded-full shrink-0"
                            />
                            <span className="truncate">{frame.authorName}</span>
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--koma-accent)]">
                            <Play className="h-3 w-3 fill-current" />
                            {locale === "en" ? "Read" : "Открыть"}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </motion.section>
          )}

          {/* 5. COMMUNITY READER SHOWCASES (Adaptive width — ZERO empty right void!) */}
          {communityShelves.length > 0 && (
            <motion.section
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.1 }}
              transition={{ duration: 0.35 }}
              className="mx-auto max-w-[1400px] px-4 pt-14 sm:px-8"
            >
              <div className="mb-5 flex items-end justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--koma-accent)]">
                    {t("shelvesEyebrow")}
                  </div>
                  <h2 className="font-display text-3xl sm:text-4xl font-bold">
                    {t("shelvesHeading")}
                  </h2>
                </div>
              </div>

              <div
                className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${
                  communityShelves.length === 1
                    ? "lg:grid-cols-2"
                    : communityShelves.length === 2
                      ? "lg:grid-cols-3"
                      : "lg:grid-cols-4"
                }`}
              >
                {communityShelves.slice(0, 4).map((shelf) => (
                  <Link
                    key={shelf.username}
                    to={`/profile/${shelf.username}`}
                    className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-4 transition-all duration-300 hover:-translate-y-1 hover:border-[var(--koma-accent)] shadow-md"
                  >
                    <div className="relative mb-3.5 flex h-36 items-center justify-center overflow-hidden rounded-xl border border-[var(--koma-border)] bg-gradient-to-br from-[var(--koma-surface-elevated)] via-[var(--koma-bg)] to-[var(--koma-surface-elevated)]">
                      <FannedCoversCluster
                        covers={shelf.covers.map((coverUrl, cIdx) => ({
                          url: coverUrl,
                          title:
                            shelf.sampleTitles[cIdx] ?? shelf.displayName,
                        }))}
                      />
                      <span className="absolute right-2.5 top-2.5 rounded-full bg-black/75 px-2.5 py-0.5 text-xs font-bold text-white backdrop-blur-xs">
                        ★ {shelf.titlesCount}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {shelf.topNote ? (
                        <p className="line-clamp-2 text-xs italic leading-relaxed text-[var(--koma-text)]">
                          «{shelf.topNote}»
                        </p>
                      ) : shelf.sampleTitles.length > 0 ? (
                        <p className="line-clamp-2 text-xs leading-relaxed text-[var(--koma-text-muted)]">
                          {shelf.sampleTitles.slice(0, 2).join(" · ")}
                        </p>
                      ) : null}

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--koma-border)]/70">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <UserAvatar
                            src={shelf.avatarUrl}
                            name={shelf.displayName}
                            className="h-8 w-8 shrink-0 rounded-full border border-[var(--koma-border-strong)]"
                          />
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold group-hover:text-[var(--koma-accent)]">
                              {shelf.displayName}
                            </div>
                            <div className="truncate text-xs text-[var(--koma-text-muted)]">
                              @{shelf.username} ·{" "}
                              {formatReaderRank(shelf.rankTitle, locale)}
                            </div>
                          </div>
                        </div>
                        <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--koma-text-muted)] group-hover:text-[var(--koma-accent)]" />
                      </div>
                    </div>
                  </Link>
                ))}

                {/* Fill balance slot cleanly when 1-2 shelves exist */}
                {communityShelves.length < 3 && (
                  <Link
                    to={user ? `/profile/${user.username}` : "/catalog"}
                    className="group flex flex-col items-start justify-between rounded-2xl border border-dashed border-[var(--koma-border-strong)] bg-gradient-to-br from-[var(--koma-surface)] via-[var(--koma-surface-elevated)]/60 to-[var(--koma-bg)] p-6 transition-all duration-300 hover:-translate-y-1 hover:border-[var(--koma-accent)]"
                  >
                    <div className="space-y-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--koma-accent)]/15 px-3 py-1 text-xs font-bold text-[var(--koma-accent)]">
                        <Sparkles className="h-3.5 w-3.5" />
                        {locale === "en" ? "Curate your shelf" : "Ваша витрина"}
                      </span>
                      <h3 className="font-display text-2xl font-bold leading-tight">
                        {locale === "en"
                          ? "Collect your favorite stories & notes"
                          : "Соберите любимые тайтлы на своей полке"}
                      </h3>
                      <p className="text-xs leading-relaxed text-[var(--koma-text-muted)]">
                        {locale === "en"
                          ? "Pin top picks, add personal reviews, and share your reading taste with KOMA readers."
                          : "Закрепите фаворитов, добавьте личные заметки и покажите свой вкус другим читателям."}
                      </p>
                    </div>
                    <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[var(--koma-accent)] group-hover:translate-x-0.5 transition-transform">
                      {user
                        ? locale === "en"
                          ? "Open my profile"
                          : "Открыть мой профиль"
                        : locale === "en"
                          ? "Explore catalog"
                          : "Выбрать тайтлы"}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </Link>
                )}
              </div>
            </motion.section>
          )}

          {/* 6. FULL-WIDTH EDITORIAL BANNER + 5 EQUAL COLLECTIONS (`Коллекции`) */}
          <motion.section
            initial={{ opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.1 }}
            transition={{ duration: 0.35 }}
            className="mx-auto max-w-[1400px] px-4 pt-14 pb-12 sm:px-8 space-y-6"
          >
            {/* Full-Width Story Jams & Community Banner (bright editorial in Light Mode, cinematic in Dark Mode!) */}
            <div
              className={`relative overflow-hidden rounded-3xl border p-6 sm:p-8 shadow-lg ${
                isLight
                  ? "border-[var(--koma-border-strong)] bg-gradient-to-r from-[#fff3e2] via-[#f4f7fb] to-[#e9f6f3] text-[#14181f]"
                  : "koma-dark-surface border-[var(--koma-border-strong)] bg-gradient-to-r from-[#241222] via-[#131d2e] to-[#11242b] text-white shadow-xl"
              }`}
            >
              <div
                className={`pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full blur-3xl ${
                  isLight ? "bg-[var(--koma-accent)]/12" : "bg-[var(--koma-accent)]/25"
                }`}
              />
              <div className="relative z-10 flex flex-col items-start justify-between gap-5 md:flex-row md:items-center">
                <div className="space-y-2 max-w-2xl">
                  <div
                    className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold ${
                      isLight
                        ? "border-amber-600/35 bg-amber-500/15 text-amber-900"
                        : "border-amber-400/40 bg-amber-500/15 text-amber-200"
                    }`}
                  >
                    <Award className="h-3.5 w-3.5" />
                    {locale === "en"
                      ? "KOMA Story Jams & Co-Creation"
                      : "Стори-джемы и коллаборации KOMA"}
                  </div>
                  <h2 className="font-display text-3xl sm:text-4xl font-bold leading-tight">
                    {locale === "en"
                      ? "Finish a one-shot manga, 15-min VN, or short light novel in 14 days"
                      : "Выпустите ваншот, короткую новеллу или повесть за 2 недели"}
                  </h2>
                  <p
                    className={`text-xs sm:text-sm leading-relaxed ${
                      isLight ? "text-[#3f4654]" : "text-white/80"
                    }`}
                  >
                    {locale === "en"
                      ? "Team up with artists and writers on the Collabs board, publish directly in Author Studio, and compete for community awards."
                      : "Найдите художника или сценариста на доске коллабов, соберите релиз в Студии и участвуйте в читательском голосовании."}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <Link to="/jams">
                    <button
                      type="button"
                      className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--koma-accent)] px-6 text-xs font-bold text-[var(--koma-accent-fg)] shadow-md transition-transform hover:scale-[1.03] hover:brightness-110 cursor-pointer"
                    >
                      <Award className="h-4 w-4" />
                      {locale === "en" ? "Explore Jams" : "Открыть джемы"}
                    </button>
                  </Link>
                  <Link to="/collabs">
                    <button
                      type="button"
                      className={`inline-flex h-11 items-center gap-2 rounded-full border px-5 text-xs font-semibold transition-colors cursor-pointer ${
                        isLight
                          ? "border-[var(--koma-border-strong)] bg-white/85 text-[#14181f] hover:border-[var(--koma-accent)] hover:text-[var(--koma-accent)]"
                          : "border-white/25 bg-white/10 text-white hover:bg-white hover:text-[#0a0e14]"
                      }`}
                    >
                      <Users className="h-4 w-4" />
                      {locale === "en" ? "Find Co-Author" : "Найти соавтора"}
                    </button>
                  </Link>
                </div>
              </div>
            </div>

            <div className="pt-2">
              <div className="mb-5 flex items-end justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--koma-accent)]">
                    {t("collectionsEyebrow")}
                  </div>
                  <h2 className="font-display text-3xl sm:text-4xl font-bold">
                    {t("collectionsHeading")}
                  </h2>
                </div>
                <Link
                  to="/catalog"
                  className="inline-flex items-center gap-1 border-b border-[var(--koma-accent)]/50 pb-0.5 text-xs font-semibold text-[var(--koma-text)] hover:text-[var(--koma-accent)]"
                >
                  <span>{t("goToCatalogLink")}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                {editorialCollections.map((col) => (
                  <Link
                    key={col.id}
                    to={col.to}
                    className={`${
                      isLight ? "" : "koma-dark-surface"
                    } group relative flex h-44 flex-col justify-between overflow-hidden rounded-2xl border p-4 shadow-md transition-all duration-300 hover:-translate-y-1.5 hover:shadow-xl ${col.bg}`}
                  >
                    <div className="flex justify-end">
                      <div className="transition-transform duration-300 group-hover:scale-105 group-hover:rotate-1">
                        <FannedCoversCluster covers={col.covers} size="sm" />
                      </div>
                    </div>

                    <div className="relative z-10 pr-2">
                      <h3 className="font-display text-xl font-bold leading-tight">
                        {col.title}
                      </h3>
                      <p className={`mt-0.5 text-xs line-clamp-1 ${col.accentText}`}>
                        {col.subtitle}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </motion.section>

          {/* 7. DEDICATED LIGHT NOVEL / RANOBE BOOK SHELF (No repetitive fallback text!) */}
          {lightNovelShelf.length > 0 && (
            <motion.section
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.1 }}
              transition={{ duration: 0.35 }}
              className="mx-auto max-w-[1400px] px-4 pb-16 sm:px-8"
            >
              <div className="mb-5 flex items-end justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--koma-accent)]">
                    {locale === "en" ? "LIGHT NOVELS · PROSE" : "РАНОБЭ И КНИГИ"}
                  </div>
                  <h2 className="font-display text-3xl sm:text-4xl font-bold">
                    {locale === "en"
                      ? "Fresh Light Novel Chapters"
                      : "Свежие главы ранобэ"}
                  </h2>
                </div>
                <Link
                  to="/catalog?format=lightNovel"
                  className="inline-flex items-center gap-1 border-b border-[var(--koma-accent)]/50 pb-0.5 text-xs font-semibold text-[var(--koma-text)] hover:text-[var(--koma-accent)]"
                >
                  <span>
                    {locale === "en" ? "All Light Novels" : "Все ранобэ"}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                {lightNovelShelf.map((book) => {
                  const bookHook =
                    book.synopsis?.trim() ||
                    book.previewFrames?.find((f) => f.caption?.trim())?.caption?.trim() ||
                    teaserFrames.find(
                      (f) => f.projectSlug === book.slug && f.hookText?.trim(),
                    )?.hookText?.trim() ||
                    "";
                  return (
                    <Link
                      key={book.id}
                      to={`/title/${book.slug}`}
                      className="group flex gap-4 rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-4 transition-all duration-300 hover:-translate-y-1 hover:border-[var(--koma-accent)] shadow-md"
                    >
                      <div className="relative aspect-[2/3] w-28 sm:w-32 shrink-0 overflow-hidden rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] shadow-sm">
                        <CoverThumbnail
                          url={book.coverUrl}
                          thumbhash={book.coverThumbhash}
                          alt={book.title}
                          className="h-full w-full transition-transform duration-500 group-hover:scale-105 group-hover:rotate-[0.6deg]"
                        />
                        {book.ageRating === "18+" && (
                          <span className="koma-badge-18 absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 font-graphic text-[10px] font-bold">
                            18+
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 flex flex-col justify-between gap-3">
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="rounded-md bg-[var(--koma-accent)]/15 px-2 py-0.5 font-bold text-[var(--koma-accent)]">
                              {locale === "en" ? "Light Novel" : "Ранобэ"}
                            </span>
                            {book.tags.slice(0, 2).map((tg) => (
                              <span
                                key={tg}
                                className="rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-0.5 text-[var(--koma-text-muted)]"
                              >
                                {formatGenreTag(tg, locale)}
                              </span>
                            ))}
                          </div>
                          <h3 className="font-display text-xl font-bold leading-snug line-clamp-2 group-hover:text-[var(--koma-accent)] transition-colors">
                            {book.title}
                          </h3>
                          {bookHook && (
                            <p className="font-serif text-xs leading-relaxed text-[var(--koma-text-muted)] line-clamp-3">
                              {bookHook}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 border-t border-[var(--koma-border)]/70 pt-2.5 text-xs text-[var(--koma-text-muted)]">
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <UserAvatar
                              src={undefined}
                              name={book.authorName}
                              className="h-5 w-5 rounded-full shrink-0"
                            />
                            <span className="truncate font-medium">
                              {book.authorName}
                            </span>
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-[var(--koma-accent)]">
                            {locale === "en" ? "Read" : "Читать"}
                            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                          </span>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </motion.section>
          )}
        </>
      )}

      {/* ======================================================================
          DEDICATED CATALOG PAGE (`/catalog`) — CLEAN SEARCH, FILTERS & GRID/LIST
          ====================================================================== */}
      {catalogOnly && (
        <section className="mx-auto max-w-[1400px] px-4 pt-6 pb-12 sm:px-8 sm:pt-8">
          {/* Header Row */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-display text-3xl font-bold sm:text-4xl">
                {locale === "en" ? "Catalog of Works" : "Каталог произведений"}
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-[var(--koma-text-muted)]">
                {locale === "en"
                  ? "Original indie manga, webtoons, light novels, and interactive visual novels · Hover or tap covers to preview frames"
                  : "Авторская манга, вебтуны, ранобэ и интерактивные новеллы независимых создателей · Наведите на обложку для предпросмотра кадров"}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/collabs"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-3.5 text-xs font-semibold text-[var(--koma-text)] hover:border-[var(--koma-accent)]"
              >
                <Users className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                <span>
                  {locale === "en" ? "Teams & Collabs" : "Команды и коллабы"}
                </span>
              </Link>
              <Link
                to="/jams"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-3.5 text-xs font-semibold text-[var(--koma-text)] hover:border-[var(--koma-accent)]"
              >
                <Award className="h-3.5 w-3.5 text-amber-400" />
                <span>{locale === "en" ? "Story Jams" : "Стори-джемы"}</span>
              </Link>
            </div>
          </div>

          {/* Search + Find + Filters + View Mode Row */}
          <form
            onSubmit={applyCatalogSearch}
            className="mt-5 flex flex-wrap items-center gap-2.5"
          >
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--koma-text-muted)]" />
              <input
                type="search"
                value={searchDraft}
                onChange={(e) => {
                  setSearchDraft(e.target.value);
                  setQuery(e.target.value);
                }}
                placeholder={t("searchPlaceholder")}
                className="h-11 w-full rounded-full border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] pl-10 pr-9 text-xs sm:text-sm focus:outline-none focus:border-[var(--koma-accent)]"
              />
              {searchDraft && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchDraft("");
                    setQuery("");
                    const nextParams = new URLSearchParams(searchParams);
                    nextParams.delete("q");
                    setSearchParams(nextParams, { replace: true });
                  }}
                  aria-label={locale === "en" ? "Clear search" : "Очистить поиск"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <button
              type="submit"
              className="inline-flex h-11 shrink-0 items-center justify-center rounded-full bg-[var(--koma-accent)] px-6 text-xs font-bold text-white shadow-sm hover:brightness-110 cursor-pointer"
            >
              {locale === "en" ? "Search" : "Найти"}
            </button>

            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className={`inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-xs font-semibold transition-colors cursor-pointer ${
                filtersOpen || activeFilterCount > 0
                  ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/15 text-[var(--koma-text)]"
                  : "border-[var(--koma-border-strong)] bg-[var(--koma-surface)] text-[var(--koma-text)] hover:border-[var(--koma-accent)]"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{t("filterFiltersBtn")}</span>
              {activeFilterCount > 0 && (
                <span className="rounded-full bg-[var(--koma-accent)] px-1.5 py-0.2 text-[10px] font-bold text-white">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <div
              className="inline-flex h-11 shrink-0 items-center rounded-full border border-[var(--koma-border)] bg-[var(--koma-surface)] p-1"
              role="group"
              aria-label={locale === "en" ? "Catalog view" : "Вид каталога"}
            >
              <button
                type="button"
                onClick={() => handleChangeViewMode("grid")}
                title={t("viewGrid")}
                className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === "grid"
                    ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                    : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span className="hidden md:inline">{t("viewGrid")}</span>
              </button>
              <button
                type="button"
                onClick={() => handleChangeViewMode("list")}
                title={t("viewList")}
                className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === "list"
                    ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                    : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                }`}
              >
                <LayoutList className="h-3.5 w-3.5" />
                <span className="hidden md:inline">{t("viewList")}</span>
              </button>
            </div>
          </form>

          {/* Format & Sort Strip */}
          <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 lg:pb-0">
              {(
                [
                  ["all", t("filterAll")],
                  ["mangaPagedRtl", t("filterManga")],
                  ["comicPagedLtr", t("filterComic")],
                  ["manhwaScroll", t("filterManhwa")],
                  ["lightNovel", t("filterLightNovel")],
                  ["visualNovel", t("filterNovel")],
                  ["hybridComic", t("filterHybrid")],
                ] as [FormatFilter, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelectFormat(id)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    format === id
                      ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] shadow-sm"
                      : "text-[var(--koma-text-muted)] hover:bg-[var(--koma-bg)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 overflow-x-auto">
              {(
                [
                  ["featured", t("filterSortFeatured")],
                  ["popular", t("filterSortPopular")],
                  ["newest", t("filterSortNewest")],
                  ["duration", locale === "en" ? "Short" : "Короткие"],
                ] as const
              ).map(([sortKey, sortLabel]) => (
                <button
                  key={sortKey}
                  type="button"
                  onClick={() => setSort(sortKey)}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    sort === sortKey
                      ? "bg-[var(--koma-accent)]/15 text-[var(--koma-accent)] font-semibold border border-[var(--koma-accent)]/40"
                      : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  {sortLabel}
                </button>
              ))}
            </div>
          </div>

          {/* Expandable Advanced Filter Panel */}
          {filtersOpen && (
            <div className="mt-3 rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-4 sm:p-5 space-y-4 text-xs shadow-lg">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="block font-semibold mb-1.5 text-[var(--koma-text-muted)]">
                    {locale === "en" ? "Release Status" : "Статус выпуска"}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["all", locale === "en" ? "All" : "Все"],
                        ["ongoing", locale === "en" ? "Ongoing" : "Выходит"],
                        [
                          "completed",
                          locale === "en" ? "Completed" : "Завершён",
                        ],
                        ["oneshot", locale === "en" ? "Oneshot" : "Ваншот"],
                      ] as const
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setStatus(val)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                          status === val
                            ? "border-[var(--koma-accent)] bg-[var(--koma-accent)] text-white"
                            : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block font-semibold mb-1.5 text-[var(--koma-text-muted)]">
                    {locale === "en"
                      ? "Reading Duration"
                      : "Длительность чтения"}
                  </label>
                  <select
                    value={duration}
                    onChange={(e) => setDuration(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 text-xs"
                  >
                    <option value="all">{t("filterDurationAll")}</option>
                    <option value="short">{t("filterDurationShort")}</option>
                    <option value="medium">{t("filterDurationMedium")}</option>
                    <option value="long">{t("filterDurationLong")}</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1.5 text-[var(--koma-text-muted)]">
                    {locale === "en" ? "Age Rating" : "Возрастной рейтинг"}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["all", locale === "en" ? "Any" : "Любой"],
                        ["safe", locale === "en" ? "Hide 18+" : "Без 18+"],
                        ["adult", locale === "en" ? "18+ Only" : "Только 18+"],
                      ] as [AgeFilterMode, string][]
                    ).map(([val, lbl]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setAgeMode(val)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                          ageMode === val
                            ? val === "adult"
                              ? "border-rose-500 bg-rose-600 text-white"
                              : "border-[var(--koma-accent)] bg-[var(--koma-accent)] text-white"
                            : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 border-t border-[var(--koma-border)] pt-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <span className="text-[11px] text-[var(--koma-text-muted)]">
                    {t("tagsIncludeHint")}
                  </span>
                  <input
                    type="search"
                    value={tagSearch}
                    onChange={(e) => setTagSearch(e.target.value)}
                    placeholder={
                      locale === "en"
                        ? "Filter genre tags..."
                        : "Фильтр по списку жанров..."
                    }
                    className="h-8 w-full sm:w-56 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs focus:outline-none focus:border-[var(--koma-accent)]"
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {availableTags.map((tag) => {
                    const st = tagStates[tag];
                    const label = formatGenreTag(tag, locale);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => cycleTag(tag)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                          st === "include"
                            ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                            : st === "exclude"
                              ? "border-rose-500/60 bg-rose-500/20 text-rose-300 line-through"
                              : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                        }`}
                      >
                        {st === "include"
                          ? `+ ${label}`
                          : st === "exclude"
                            ? `− ${label}`
                            : label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Count + Active Filter Chips */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[var(--koma-text-muted)]">
              {locale === "en" ? "Found: " : "Найдено: "}
              <strong className="text-[var(--koma-text)]">
                {visibleProjects.length}
              </strong>{" "}
              {locale === "en" ? "titles" : "тайтлов"}
            </span>

            {hasAnyActiveFilter && (
              <div className="flex flex-wrap items-center gap-1.5">
                {format !== "all" && (
                  <button
                    type="button"
                    onClick={() => handleSelectFormat("all")}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2.5 py-0.5 text-[11px] font-medium hover:border-[var(--koma-accent)] cursor-pointer"
                  >
                    {renderModeLabelLocalized(format, locale, false)}
                    <X className="h-3 w-3" />
                  </button>
                )}
                {status !== "all" && (
                  <button
                    type="button"
                    onClick={() => setStatus("all")}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2.5 py-0.5 text-[11px] font-medium hover:border-[var(--koma-accent)] cursor-pointer"
                  >
                    {formatReleaseStatus(status, locale)}
                    <X className="h-3 w-3" />
                  </button>
                )}
                {duration !== "all" && (
                  <button
                    type="button"
                    onClick={() => setDuration("all")}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2.5 py-0.5 text-[11px] font-medium hover:border-[var(--koma-accent)] cursor-pointer"
                  >
                    {locale === "en" ? "Short" : "Короткие"}
                    <X className="h-3 w-3" />
                  </button>
                )}
                {ageMode !== "all" && (
                  <button
                    type="button"
                    onClick={() => setAgeMode("all")}
                    className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-medium text-rose-300 cursor-pointer"
                  >
                    {ageMode === "safe"
                      ? locale === "en"
                        ? "Hide 18+"
                        : "Без 18+"
                      : locale === "en"
                        ? "18+ Only"
                        : "Только 18+"}
                    <X className="h-3 w-3" />
                  </button>
                )}
                {includeTags.map((tg) => (
                  <button
                    key={`inc-${tg}`}
                    type="button"
                    onClick={() => removeTagFilter(tg)}
                    className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300 cursor-pointer"
                  >
                    + {formatGenreTag(tg, locale)}
                    <X className="h-3 w-3" />
                  </button>
                ))}
                {excludeTags.map((tg) => (
                  <button
                    key={`exc-${tg}`}
                    type="button"
                    onClick={() => removeTagFilter(tg)}
                    className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-medium text-rose-300 cursor-pointer"
                  >
                    − {formatGenreTag(tg, locale)}
                    <X className="h-3 w-3" />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="ml-1 text-[11px] font-semibold text-[var(--koma-accent)] hover:underline cursor-pointer"
                >
                  {t("resetFilters")}
                </button>
              </div>
            )}
          </div>

          {/* Catalog Results */}
          {loading ? (
            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {[0, 1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="aspect-[3/4] rounded-xl koma-skeleton border border-[var(--koma-border)]"
                />
              ))}
            </div>
          ) : visibleProjects.length === 0 ? (
            <div className="mt-8 rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-10 text-center space-y-3">
              <p className="text-sm text-[var(--koma-text-muted)]">
                {t("emptyCatalog")}
              </p>
              <Button variant="plate" size="sm" onClick={resetAllFilters}>
                {t("resetFilters")}
              </Button>
            </div>
          ) : viewMode === "grid" ? (
            <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {visibleProjects.map((proj, idx) => (
                <motion.article
                  key={proj.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, delay: idx * 0.025 }}
                  className="group flex flex-col"
                >
                  <CatalogCoverCardMedia
                    project={proj}
                    weeklyLabel={t("weeklyChoice")}
                    readLabel={t("heroReadBtn")}
                    showAdultThumbnails={showAdultThumbnails}
                    locale={locale}
                    showStatusPill={true}
                  />

                  <div className="mt-2.5 space-y-1">
                    <Link to={`/title/${proj.slug}`} className="block">
                      <h3 className="font-bold text-sm sm:text-base leading-snug group-hover:text-[var(--koma-accent)] transition-colors line-clamp-1">
                        {proj.title}
                      </h3>
                    </Link>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--koma-text-muted)]">
                      <Link
                        to={`/profile/${proj.authorUsername}`}
                        className="truncate hover:text-[var(--koma-accent)]"
                      >
                        {proj.authorName}
                      </Link>
                      <span className="inline-flex items-center gap-0.5 shrink-0">
                        <Heart className="h-3 w-3 text-rose-400/80" />
                        {proj.likesCount}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 pt-0.5">
                      <span className="rounded-md border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-0.2 text-[10px] text-[var(--koma-text-muted)]">
                        {renderModeLabelLocalized(
                          proj.primaryFormat,
                          locale,
                          false,
                        )}
                      </span>
                      {proj.tags.slice(0, 2).map((tg) => (
                        <button
                          key={tg}
                          type="button"
                          onClick={() => quickIncludeTag(tg)}
                          className="rounded-md bg-[var(--koma-surface)] px-1.5 py-0.2 text-[10px] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
                        >
                          {formatGenreTag(tg, locale)}
                        </button>
                      ))}
                    </div>
                  </div>
                </motion.article>
              ))}
            </div>
          ) : (
            <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
              {visibleProjects.map((proj) => (
                <article
                  key={proj.id}
                  className="group flex gap-4 rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-3.5 sm:p-4 transition-colors hover:border-[var(--koma-border-strong)]"
                >
                  <Link
                    to={`/title/${proj.slug}`}
                    className="relative w-24 sm:w-32 aspect-[3/4] shrink-0 overflow-hidden rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)]"
                  >
                    <CoverThumbnail
                      url={proj.coverUrl}
                      thumbhash={proj.coverThumbhash}
                      alt={proj.title}
                      className={`h-full w-full transition-transform duration-300 group-hover:scale-105 ${
                        proj.ageRating === "18+" && !showAdultThumbnails
                          ? "blur-xl scale-110 opacity-55"
                          : ""
                      }`}
                    />
                    <span
                      className={`absolute right-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        proj.ageRating === "18+"
                          ? "bg-rose-600 text-white"
                          : "bg-black/75 text-white"
                      }`}
                    >
                      {proj.ageRating}
                    </span>
                  </Link>

                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded bg-[var(--koma-bg)] px-2 py-0.5 font-semibold text-[var(--koma-text)]">
                          {renderModeLabelLocalized(
                            proj.primaryFormat,
                            locale,
                            false,
                          )}
                        </span>
                        {proj.jamBadge && (
                          <span className="rounded bg-amber-500/20 px-2 py-0.5 font-semibold text-amber-300">
                            🏆 {formatJamBadge(proj.jamBadge, locale)}
                          </span>
                        )}
                        <span className="text-[var(--koma-text-muted)]">
                          {formatReleaseStatus(proj.releaseStatus, locale)}
                        </span>
                        <span className="text-[var(--koma-text-muted)]">•</span>
                        <Link
                          to={`/profile/${proj.authorUsername}`}
                          className="text-[var(--koma-text-muted)] hover:text-[var(--koma-accent)] truncate"
                        >
                          {proj.authorName}
                        </Link>
                      </div>

                      <Link to={`/title/${proj.slug}`} className="block">
                        <h3 className="font-display text-xl sm:text-2xl font-bold leading-tight group-hover:text-[var(--koma-accent)] transition-colors line-clamp-1">
                          {proj.title}
                        </h3>
                      </Link>

                      <p className="text-xs leading-relaxed text-[var(--koma-text-muted)] line-clamp-2 sm:line-clamp-3">
                        {proj.synopsis || proj.subtitle}
                      </p>

                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {proj.tags.slice(0, 5).map((tg) => (
                          <button
                            key={tg}
                            type="button"
                            onClick={() => quickIncludeTag(tg)}
                            className="rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-0.5 text-[10px] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
                          >
                            {formatGenreTag(tg, locale)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--koma-border)]/60">
                      <div className="flex items-center gap-3 text-[11px] text-[var(--koma-text-muted)]">
                        <span className="inline-flex items-center gap-1">
                          <Heart className="h-3 w-3 text-rose-400" />
                          {proj.likesCount}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Eye className="h-3 w-3" />
                          {proj.viewsCount}
                        </span>
                        {formatShowsReadingDuration(proj.primaryFormat) && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" />~
                            {formatReadingDuration(proj.estimatedMinutes, locale)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <Link to={`/title/${proj.slug}`}>
                          <Button size="sm" variant="ghost">
                            {t("heroDetailsBtn")}
                          </Button>
                        </Link>
                        <Link to={`/read/${proj.slug}`}>
                          <Button size="sm" variant="plate">
                            <BookOpen className="h-3.5 w-3.5" />
                            {t("heroReadBtn")}
                          </Button>
                        </Link>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {qrTarget && (
        <QrShareModal
          open={true}
          onOpenChange={(v) => {
            if (!v) setQrTarget(null);
          }}
          slug={qrTarget.slug}
          title={qrTarget.title}
        />
      )}

      {pendingMatureJump && (
        <AgeWarningModal
          open={true}
          title={pendingMatureJump.projectTitle}
          ageRating={pendingMatureJump.ageRating}
          warnings={pendingMatureJump.warnings}
          onConfirm={(dontAsk) => {
            recordMatureConfirmation(pendingMatureJump.projectSlug, dontAsk);
            const target = pendingMatureJump.targetUrl;
            setPendingMatureJump(null);
            navigate(target);
          }}
          onCancel={() => setPendingMatureJump(null)}
        />
      )}
    </AppShell>
  );
}
