import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  ExternalLink,
  Flag,
  FolderKanban,
  GitBranch,
  Heart,
  MessageSquare,
  Play,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  UserPlus,
} from "lucide-react";
import {
  adminDeleteChapterApi,
  adminDeleteProjectApi,
  fetchComments,
  fetchProject,
  toggleFollowAuthor,
  toggleProjectLike,
  updateLibraryShelf,
} from "@/lib/api";
import {
  formatContentWarning,
  formatGenreTag,
  formatJamBadge,
  formatReadingDuration,
  formatReleaseStatus,
  formatShelfLabel,
  formatShowsReadingDuration,
} from "@/lib/genresAndDuration";
import { renderModeLabelLocalized, useStudioLocale } from "@/lib/studioI18n";
import { useAuthStore } from "@/store/authStore";
import { useReadingProgressStore } from "@/store/readingProgressStore";
import {
  SHELF_LABELS,
  type LibraryShelf,
  type ProjectDetailResponse,
  type RenderMode,
  type SocialLinks,
} from "@/types/koma";
import { AppShell } from "@/components/AppShell";
import {
  formatSocialBrandLabel,
  SocialBrandIcon,
} from "@/components/SocialBrandIcon";
import { CoverThumbnail } from "@/components/TiledArtwork";
import { UserAvatar } from "@/components/UserAvatar";
import { QrShareModal } from "@/components/QrShareModal";
import { RanobeDownloadMenu } from "@/components/RanobeDownloadMenu";
import {
  AgeWarningModal,
  isMatureConfirmedForSlug,
  recordMatureConfirmation,
  ReportTitleModal,
} from "@/components/SafetyAndSupportModals";
import { CommentsSection } from "@/components/title/CommentsSection";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";

const EMPTY_ENDINGS_OBJ: Record<
  string,
  { chapterSlug: string; nodeTitle: string }
> = {};

const DONATE_PLATFORMS: (keyof SocialLinks)[] = [
  "boosty",
  "tribute",
  "donationalerts",
  "kaspi",
  "patreon",
  "kofi",
];

const CHANNEL_PLATFORMS: (keyof SocialLinks)[] = [
  "telegram",
  "website",
  "github",
];

function formatUnitCount(
  count: number | undefined,
  mode: RenderMode,
  isEn: boolean,
): string | null {
  if (!count || count <= 0) return null;
  if (isEn) {
    if (mode === "mangaPagedRtl") return `${count} p.`;
    if (mode === "manhwaScroll") return `${count} strips`;
    if (mode === "lightNovel") return null;
    if (mode === "comicPagedLtr" || mode === "hybridComic")
      return `${count} panels`;
    return `${count} scenes`;
  }
  if (mode === "mangaPagedRtl") return `${count} стр.`;
  if (mode === "manhwaScroll") return `${count} полос`;
  if (mode === "lightNovel") return null;
  if (mode === "comicPagedLtr" || mode === "hybridComic") return `${count} кадр.`;
  return `${count} сцен`;
}

export function TitlePage() {
  const { slug = "azure-dome" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { locale, isEn, tr } = useStudioLocale();

  const user = useAuthStore((s) => s.user);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);

  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [qrOpen, setQrOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [ageGateOpen, setAgeGateOpen] = useState(false);
  const [donatePopoverOpen, setDonatePopoverOpen] = useState(false);
  const [pendingReadUrl, setPendingReadUrl] = useState<string | null>(null);
  const [activeBottomTab, setActiveBottomTab] = useState<"chapters" | "comments">(
    () => (searchParams.get("tab") === "comments" ? "comments" : "chapters"),
  );
  const [chaptersExpanded, setChaptersExpanded] = useState(false);
  const [commentsCount, setCommentsCount] = useState<number>(0);
  const [adminDeleteTarget, setAdminDeleteTarget] = useState<
    | { kind: "project" }
    | { kind: "chapter"; chapterSlug: string; chapterTitle: string; chapterNumber: number }
    | null
  >(null);
  const [adminDeleteReason, setAdminDeleteReason] = useState("");
  const [adminDeleting, setAdminDeleting] = useState(false);

  const localBookmark = useReadingProgressStore((s) => s.bookmarks[slug]);
  const localEndingsObj = useReadingProgressStore(
    (s) => s.discoveredEndings[slug] ?? EMPTY_ENDINGS_OBJ,
  );

  useEffect(() => {
    setActiveBottomTab(
      searchParams.get("tab") === "comments" ? "comments" : "chapters",
    );
  }, [searchParams]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setPendingReadUrl(null);
    setDonatePopoverOpen(false);
    setChaptersExpanded(false);
    fetchComments(slug)
      .then((list) => {
        if (!cancelled) setCommentsCount(list.length);
      })
      .catch(() => {
        if (!cancelled) setCommentsCount(0);
      });
    fetchProject(slug)
      .then((d) => {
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
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, user?.id]);

  const unlockedCount = useMemo(() => {
    const s = new Set<string>(Object.keys(localEndingsObj));
    for (const id of detail?.viewer.unlockedEndingIds ?? []) {
      s.add(id);
    }
    return s.size;
  }, [localEndingsObj, detail?.viewer.unlockedEndingIds]);

  const endingNodes = useMemo(
    () =>
      detail?.activeChapter?.storyGraph.nodes.filter(
        (n) => n.kind === "ending",
      ) ?? [],
    [detail?.activeChapter],
  );

  const resumeInfo = detail?.viewer.progress ?? localBookmark ?? null;

  const effectiveShelf: LibraryShelf = useMemo(() => {
    const raw = detail?.viewer.shelf ?? "none";
    if (raw !== "none") return raw;
    if (unlockedCount > 0) return "completed";
    if (resumeInfo) return "reading";
    return "none";
  }, [detail?.viewer.shelf, unlockedCount, resumeInfo]);

  const donateLinks = useMemo(() => {
    const sl = detail?.authorSocialLinks;
    if (!sl) return [];
    return DONATE_PLATFORMS.filter((k) => Boolean(sl[k]));
  }, [detail?.authorSocialLinks]);

  const channelLinks = useMemo(() => {
    const sl = detail?.authorSocialLinks;
    if (!sl) return [];
    return CHANNEL_PLATFORMS.filter((k) => Boolean(sl[k]));
  }, [detail?.authorSocialLinks]);

  const handleToggleLike = async () => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!detail) return;
    const prev = detail;
    const optimisticLiked = !detail.viewer.liked;
    setDetail({
      ...detail,
      project: {
        ...detail.project,
        likesCount: Math.max(
          0,
          detail.project.likesCount + (optimisticLiked ? 1 : -1),
        ),
      },
      viewer: { ...detail.viewer, liked: optimisticLiked },
    });
    try {
      const res = await toggleProjectLike(detail.project.slug);
      setDetail((curr) =>
        curr
          ? {
              ...curr,
              project: { ...curr.project, likesCount: res.likesCount },
              viewer: { ...curr.viewer, liked: res.liked },
            }
          : curr,
      );
    } catch {
      setDetail(prev);
    }
  };

  const handleShelfChange = async (nextShelf: LibraryShelf) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!detail) return;
    const prev = detail;
    const wasListed =
      prev.viewer.shelf !== "none" || prev.viewer.isFavorite;
    const willBeListed =
      nextShelf !== "none" || prev.viewer.isFavorite;
    const delta =
      !wasListed && willBeListed ? 1 : wasListed && !willBeListed ? -1 : 0;

    setDetail({
      ...detail,
      bookmarksCount: Math.max(0, (detail.bookmarksCount ?? 0) + delta),
      viewer: { ...detail.viewer, shelf: nextShelf },
    });
    try {
      await updateLibraryShelf(
        detail.project.slug,
        nextShelf,
        detail.viewer.isFavorite,
      );
    } catch {
      setDetail(prev);
    }
  };

  const handleToggleFollow = async () => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!detail) return;
    const prev = detail;
    setDetail({
      ...detail,
      viewer: {
        ...detail.viewer,
        isFollowingAuthor: !detail.viewer.isFollowingAuthor,
      },
    });
    try {
      const res = await toggleFollowAuthor(detail.project.authorUsername);
      setDetail((curr) =>
        curr
          ? {
              ...curr,
              viewer: { ...curr.viewer, isFollowingAuthor: res.isFollowing },
            }
          : curr,
      );
    } catch {
      setDetail(prev);
    }
  };

  const startReading = (targetUrl: string) => {
    if (
      detail &&
      (detail.project.ageRating === "18+" ||
        (detail.project.ageRating === "16+" &&
          detail.project.contentWarnings.length > 0)) &&
      !isMatureConfirmedForSlug(detail.project.slug)
    ) {
      setPendingReadUrl(targetUrl);
      setAgeGateOpen(true);
      return;
    }
    navigate(targetUrl);
  };

  const resumeChapterObj = useMemo(
    () =>
      resumeInfo
        ? detail?.chapters.find((c) => c.slug === resumeInfo.chapterSlug)
        : null,
    [detail?.chapters, resumeInfo],
  );

  return (
    <AppShell>
      <div className="mx-auto max-w-[1180px] px-4 py-6 sm:px-8 sm:py-9">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
          <Link
            to="/catalog"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {tr("В каталог", "Back to Catalog")}
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {detail &&
              !detail.viewer.canManage &&
              user?.username !== detail.project.authorUsername && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-[var(--koma-text-muted)] hover:text-rose-400"
                  onClick={() => setReportOpen(true)}
                >
                  <Flag className="h-3.5 w-3.5" />
                  {tr("Пожаловаться", "Report")}
                </Button>
              )}
            {detail?.viewer.canManage && (
              <>
                <Link to={`/author/${detail.project.slug}`}>
                  <Button size="sm" variant="outline">
                    <FolderKanban className="h-3.5 w-3.5" />
                    {tr("Мастерская", "Author Hub")}
                  </Button>
                </Link>
                <Link to={`/studio/${detail.project.slug}`}>
                  <Button size="sm" variant="secondary">
                    <GitBranch className="h-3.5 w-3.5" />
                    {tr("Редактор", "Studio Editor")}
                  </Button>
                </Link>
              </>
            )}
            {detail && user?.isAdmin && (
              <>
                <Link to="/admin">
                  <Button size="sm" variant="outline">
                    <ShieldCheck className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                    {tr("Админка", "Admin")}
                  </Button>
                </Link>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    setAdminDeleteReason("");
                    setAdminDeleteTarget({ kind: "project" });
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {tr("Удалить тайтл", "Delete Title")}
                </Button>
              </>
            )}
          </div>
        </div>

        {loading || !detail ? (
          <div className="h-96 koma-skeleton rounded-xl border border-[var(--koma-border)]" />
        ) : (
          <div
            className={`space-y-10 transition-all ${
              ageGateOpen
                ? "pointer-events-none select-none blur-md opacity-40"
                : ""
            }`}
          >
            <div className="grid grid-cols-1 gap-8 md:grid-cols-12 md:items-start">
              {/* LEFT COLUMN: Cover + Unified Shelf & Like */}
              <div className="md:col-span-4 space-y-3">
                <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] shadow-lg">
                  <CoverThumbnail
                    url={detail.project.coverUrl}
                    thumbhash={detail.project.coverThumbhash}
                    alt={detail.project.title}
                    className="h-full w-full"
                  />
                  <div className="absolute left-3 top-3 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded px-2 py-0.5 font-graphic text-[10px] font-bold ${
                        detail.project.ageRating === "18+"
                          ? "bg-rose-600 text-white"
                          : "bg-white/95 text-[#0a0e14]"
                      }`}
                    >
                      {detail.project.ageRating}
                    </span>
                    {detail.project.isFeatured && (
                      <span className="rounded bg-[var(--koma-accent)] px-2 py-0.5 text-[10px] font-bold text-white">
                        {tr("Выбор недели", "Featured")}
                      </span>
                    )}
                    {detail.project.jamBadge && (
                      <Link
                        to="/jams"
                        className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-black hover:bg-amber-400"
                      >
                        🏆 {formatJamBadge(detail.project.jamBadge, locale)}
                      </Link>
                    )}
                  </div>
                </div>

                {/* Clean 2-Control Reader Bar: Like + Unified Shelf Select */}
                <div className="grid grid-cols-1 gap-2">
                  <div className="grid grid-cols-12 gap-2">
                    <button
                      type="button"
                      onClick={handleToggleLike}
                      className={`col-span-5 flex h-10 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                        detail.viewer.liked
                          ? "border-[var(--koma-accent)] bg-[var(--koma-accent)] text-white"
                          : "border-[var(--koma-border-strong)] bg-[var(--koma-surface)] hover:border-[var(--koma-accent)]"
                      }`}
                    >
                      <Heart
                        className={`h-3.5 w-3.5 ${
                          detail.viewer.liked ? "fill-current" : ""
                        }`}
                      />
                      <span>{detail.project.likesCount}</span>
                    </button>

                    <select
                      value={effectiveShelf}
                      onChange={(e) =>
                        handleShelfChange(e.target.value as LibraryShelf)
                      }
                      aria-label={tr(
                        "Статус чтения на полке профиля",
                        "Reading list status",
                      )}
                      className="col-span-7 h-10 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2.5 text-xs font-semibold cursor-pointer focus:border-[var(--koma-accent)] focus:outline-none"
                    >
                      {(Object.keys(SHELF_LABELS) as LibraryShelf[]).map(
                        (k) => (
                          <option key={k} value={k}>
                            {k === "none"
                              ? tr("+ В список чтения", "+ Add to Library")
                              : tr(
                                  `Список: ${formatShelfLabel(k, locale)}`,
                                  `List: ${formatShelfLabel(k, locale)}`,
                                )}
                          </option>
                        ),
                      )}
                    </select>
                  </div>

                  {/* Compact Live Stats Strip */}
                  <div className="flex items-center justify-around rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)]/70 px-3 py-2 text-[11px] text-[var(--koma-text-muted)]">
                    <span
                      className="inline-flex items-center gap-1"
                      title={tr("Просмотры", "Views")}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <strong className="text-[var(--koma-text)]">
                        {detail.project.viewsCount}
                      </strong>
                    </span>
                    <span className="opacity-40">·</span>
                    <span
                      className="inline-flex items-center gap-1"
                      title={tr("Добавили на полку чтения", "In reader libraries")}
                    >
                      <Bookmark className="h-3.5 w-3.5" />
                      <strong className="text-[var(--koma-text)]">
                        {detail.bookmarksCount ?? 0}
                      </strong>{" "}
                      {tr("в списках", "shelved")}
                    </span>
                  </div>

                  {/* Structured Manga Info Sidebar Card (Screenshot 6 style) */}
                  <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-4 space-y-2.5 text-xs">
                    {[
                      [
                        tr("Тип", "Format"),
                        renderModeLabelLocalized(
                          detail.project.primaryFormat,
                          locale,
                          false,
                        ),
                      ],
                      [
                        tr("Выпуск", "Release Year"),
                        isEn
                          ? String(new Date(detail.project.createdAt).getFullYear())
                          : `${new Date(detail.project.createdAt).getFullYear()} г.`,
                      ],
                      [tr("Глав", "Chapters"), String(detail.chapters.length)],
                      [
                        tr("Статус", "Status"),
                        formatReleaseStatus(detail.project.releaseStatus, locale),
                      ],
                      [
                        tr("Возрастной рейтинг", "Age Rating"),
                        detail.project.ageRating,
                      ],
                      ...(formatShowsReadingDuration(detail.project.primaryFormat)
                        ? [
                            [
                              tr("Время чтения", "Est. Reading Time"),
                              `~${formatReadingDuration(detail.project.estimatedMinutes, locale)}`,
                            ] as [string, string],
                          ]
                        : []),
                    ].map(([lbl, val]) => (
                      <div key={lbl} className="space-y-0.5">
                        <div className="text-[11px] text-[var(--koma-text-muted)]">
                          {lbl}
                        </div>
                        <div className="font-semibold text-[var(--koma-text)]">
                          {val}
                        </div>
                      </div>
                    ))}

                    <div className="space-y-0.5 pt-0.5 border-t border-[var(--koma-border)]">
                      <div className="text-[11px] text-[var(--koma-text-muted)]">
                        {tr("Автор и художник", "Author & Artist")}
                      </div>
                      <Link
                        to={`/profile/${detail.project.authorUsername}`}
                        className="inline-block font-semibold text-[var(--koma-text)] hover:text-[var(--koma-accent)]"
                      >
                        {detail.project.authorName} (@{detail.project.authorUsername})
                      </Link>
                    </div>

                    {detail.project.subtitle && (
                      <div className="space-y-0.5 pt-0.5 border-t border-[var(--koma-border)]">
                        <div className="text-[11px] text-[var(--koma-text-muted)]">
                          {tr("Подзаголовок / альт. название", "Subtitle / Alt Title")}
                        </div>
                        <div className="font-medium text-[var(--koma-text)]">
                          {detail.project.subtitle}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* RIGHT COLUMN */}
              <div className="md:col-span-8 flex flex-col space-y-6">
                <div className="space-y-4">
                  {/* 1. Compact Meta Strip */}
                  <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--koma-text-muted)]">
                    <span className="rounded-md border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 py-0.5 font-semibold text-[var(--koma-text)]">
                      {renderModeLabelLocalized(
                        detail.project.primaryFormat,
                        locale,
                        true,
                      )}
                    </span>
                    <span>·</span>
                    <span>
                      {formatReleaseStatus(
                        detail.project.releaseStatus,
                        locale,
                      )}
                    </span>
                    <span>·</span>
                    <span>
                      {tr(
                        `Глав: ${detail.chapters.length}`,
                        `Chapters: ${detail.chapters.length}`,
                      )}
                    </span>
                    {formatShowsReadingDuration(detail.project.primaryFormat) && (
                      <>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />~
                          {formatReadingDuration(
                            detail.project.estimatedMinutes,
                            locale,
                          )}
                        </span>
                      </>
                    )}
                  </div>

                  {/* 2. Title & Subtitle */}
                  <div className="space-y-1.5">
                    <h1 className="font-display text-4xl font-bold leading-tight sm:text-5xl">
                      {detail.project.title}
                    </h1>
                    {detail.project.subtitle && (
                      <p className="text-sm sm:text-base font-medium text-[var(--koma-accent-soft)]">
                        {detail.project.subtitle}
                      </p>
                    )}
                  </div>

                  {/* 3. Synopsis */}
                  {detail.project.synopsis ? (
                    <p className="max-w-2xl text-sm sm:text-base leading-relaxed text-[var(--koma-text)]/90 whitespace-pre-line">
                      {detail.project.synopsis}
                    </p>
                  ) : (
                    <p className="max-w-2xl text-xs sm:text-sm italic text-[var(--koma-text-muted)]">
                      {detail.viewer.canManage
                        ? tr(
                            "Описание сюжета пока не добавлено — вы можете заполнить синопсис в Мастерской автора.",
                            "No synopsis yet — you can add one anytime in the Author Hub.",
                          )
                        : tr(
                            "Автор пока не добавил описание сюжета.",
                            "The creator hasn't added a synopsis yet.",
                          )}
                    </p>
                  )}

                  {/* 4. Genre Chips + Content Note */}
                  <div className="space-y-2.5 pt-0.5">
                    {detail.project.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {detail.project.tags.map((tg) => (
                          <Link
                            key={tg}
                            to={`/catalog?tag=${encodeURIComponent(tg)}`}
                            className="rounded-md border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 py-1 text-xs font-medium hover:border-[var(--koma-accent)] transition-colors"
                          >
                            {formatGenreTag(tg, locale)}
                          </Link>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--koma-text-muted)]">
                      {detail.project.contentWarnings.length > 0 && (
                        <span className="inline-flex items-center gap-1.5">
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
                          <span>
                            {tr(
                              `Маркировка ${detail.project.ageRating}: `,
                              `Rated ${detail.project.ageRating}: `,
                            )}
                            {detail.project.contentWarnings
                              .map((w) => formatContentWarning(w, locale))
                              .join(", ")}
                          </span>
                        </span>
                      )}

                      {endingNodes.length > 1 && (
                        <span className="inline-flex items-center gap-1.5 text-[var(--koma-text)]">
                          <Sparkles className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                          <span>
                            {tr("Открыто финалов: ", "Endings unlocked: ")}
                            <strong>
                              {unlockedCount} {tr("из", "of")} {endingNodes.length}
                            </strong>
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-4 pt-2">
                  {/* 5. Primary CTA Row */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      {resumeInfo ? (
                        <>
                          <Button
                            variant="plate"
                            size="lg"
                            onClick={() =>
                              startReading(
                                `/read/${detail.project.slug}/${resumeInfo.chapterSlug}`,
                              )
                            }
                          >
                            <Play className="h-4 w-4 fill-current" />
                            {tr("Продолжить чтение", "Continue Reading")}
                          </Button>
                          <Button
                            variant="outline"
                            size="lg"
                            onClick={() =>
                              startReading(`/read/${detail.project.slug}?fresh=1`)
                            }
                          >
                            <BookOpen className="h-4 w-4" />
                            {tr("Сначала", "Start Over")}
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="plate"
                          size="lg"
                          onClick={() =>
                            startReading(`/read/${detail.project.slug}`)
                          }
                        >
                          <BookOpen className="h-4 w-4" />
                          {tr("Читать с 1-й главы", "Read from Chapter 1")}
                        </Button>
                      )}

                      {detail.project.primaryFormat === "lightNovel" && (
                        <RanobeDownloadMenu
                          slug={detail.project.slug}
                          title={detail.project.title}
                        />
                      )}

                      <Button
                        variant="outline"
                        size="icon"
                        className="h-11 w-11"
                        onClick={() => setQrOpen(true)}
                        title={tr(
                          "Открыть на телефоне по QR-коду",
                          "Open on smartphone via QR code",
                        )}
                      >
                        <QrCode className="h-4 w-4" />
                      </Button>
                    </div>

                    {resumeInfo && (
                      <p className="text-xs text-[var(--koma-text-muted)]">
                        {tr("Остановились на: ", "Stopped at: ")}
                        <span className="font-medium text-[var(--koma-text)]">
                          {resumeChapterObj
                            ? `#${resumeChapterObj.chapterNumber} ${resumeChapterObj.title} · `
                            : ""}
                          {resumeInfo.nodeTitle}
                        </span>
                      </p>
                    )}
                  </div>

                  {/* 6. Author Card + Direct Support Popover */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] px-4 py-3 text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      <Link
                        to={`/profile/${detail.project.authorUsername}`}
                        className="inline-flex items-center gap-2.5 group"
                      >
                        <UserAvatar
                          src={detail.authorAvatarUrl}
                          name={detail.project.authorName}
                          className="h-8 w-8 rounded-full border border-[var(--koma-border)] shrink-0"
                        />
                        <div>
                          <div className="font-bold text-[var(--koma-text)] group-hover:text-[var(--koma-accent)]">
                            {detail.project.authorName}
                          </div>
                          <div className="font-mono-tech text-[10px] text-[var(--koma-text-muted)]">
                            @{detail.project.authorUsername}
                          </div>
                        </div>
                      </Link>

                      {channelLinks.length > 0 && (
                        <div className="flex items-center gap-1.5 border-l border-[var(--koma-border)] pl-3">
                          {channelLinks.map((k) => (
                            <a
                              key={k}
                              href={detail.authorSocialLinks![k]!}
                              target="_blank"
                              rel="noreferrer"
                              title={tr(
                                `Канал / сайт автора: ${formatSocialBrandLabel(k, "ru")}`,
                                `Creator link: ${formatSocialBrandLabel(k, "en")}`,
                              )}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-1 text-[11px] font-medium text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)]"
                            >
                              <SocialBrandIcon kind={k} className="h-3 w-3" />
                              <span>{formatSocialBrandLabel(k, locale)}</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {donateLinks.length > 0 && (
                        <div className="relative">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setDonatePopoverOpen((v) => !v)}
                          >
                            <Heart className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                            <span>{tr("Поддержать автора", "Support Creator")}</span>
                            <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                          </Button>

                          {donatePopoverOpen && (
                            <div className="absolute right-0 bottom-10 z-30 w-64 rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface-elevated)] p-2.5 text-xs shadow-2xl space-y-1.5">
                              <div className="px-2 py-1 text-[10px] font-semibold text-[var(--koma-text-muted)]">
                                {tr(
                                  "Прямой донат автору (0% комиссии KOMA)",
                                  "Direct creator tip (0% KOMA fee)",
                                )}
                              </div>
                              {donateLinks.map((k) => (
                                <a
                                  key={k}
                                  href={detail.authorSocialLinks![k]!}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={() => setDonatePopoverOpen(false)}
                                  className="flex items-center justify-between rounded-lg px-2.5 py-2 font-semibold hover:bg-[var(--koma-surface)]"
                                >
                                  <span className="inline-flex items-center gap-2">
                                    <SocialBrandIcon
                                      kind={k}
                                      className="h-3.5 w-3.5 text-[var(--koma-accent)]"
                                    />
                                    <span>{formatSocialBrandLabel(k, locale)}</span>
                                  </span>
                                  <ExternalLink className="h-3 w-3 opacity-60" />
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {user?.username !== detail.project.authorUsername && (
                        <Button
                          size="sm"
                          variant={
                            detail.viewer.isFollowingAuthor
                              ? "secondary"
                              : "outline"
                          }
                          onClick={handleToggleFollow}
                        >
                          {detail.viewer.isFollowingAuthor ? (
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
                </div>
              </div>
            </div>

            {/* ==============================================================
                SEPARATE TABBED PLATES: CHAPTERS (COLLAPSIBLE > 10) & DISCUSSION
                ============================================================== */}
            <div className="space-y-4 border-t border-[var(--koma-border)] pt-6">
              {/* Segmented Tab Switcher ("Главы" | "Обсуждение") */}
              <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto gap-1.5 rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveBottomTab("chapters");
                    if (searchParams.get("tab")) {
                      setSearchParams({}, { replace: true });
                    }
                  }}
                  className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                    activeBottomTab === "chapters"
                      ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] shadow-sm"
                      : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  <BookOpen className="h-4 w-4 shrink-0" />
                  <span>{tr("Главы", "Chapters")}</span>
                  <span className="rounded-md bg-black/15 px-1.5 py-0.5 font-mono-tech text-[11px]">
                    {detail.chapters.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveBottomTab("comments");
                    setSearchParams({ tab: "comments" }, { replace: true });
                  }}
                  className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                    activeBottomTab === "comments"
                      ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] shadow-sm"
                      : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  <MessageSquare className="h-4 w-4 shrink-0" />
                  <span>{tr("Обсуждение", "Discussion")}</span>
                  <span className="rounded-md bg-black/15 px-1.5 py-0.5 font-mono-tech text-[11px]">
                    {commentsCount}
                  </span>
                </button>
              </div>

              {activeBottomTab === "chapters" ? (
                /* Dedicated Chapters Card Plate */
                <div className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-4 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-xl sm:text-2xl font-bold">
                      {tr("Главы", "Chapters")} ({detail.chapters.length})
                    </h2>
                    {detail.chapters.length > 10 && !chaptersExpanded && (
                      <span className="text-xs text-[var(--koma-text-muted)]">
                        {tr(
                          `Показано 10 из ${detail.chapters.length}`,
                          `Showing 10 of ${detail.chapters.length}`,
                        )}
                      </span>
                    )}
                  </div>

                  <div className="overflow-hidden rounded-xl divide-y divide-[var(--koma-border)] border border-[var(--koma-border)] bg-[var(--koma-bg)]">
                    {(() => {
                      const visibleChapters =
                        detail.chapters.length > 10 && !chaptersExpanded
                          ? detail.chapters.slice(0, 10)
                          : detail.chapters;
                      const showVolumes =
                        detail.project.primaryFormat === "lightNovel" ||
                        detail.project.primaryFormat === "mangaPagedRtl" ||
                        visibleChapters.some((c) => (c.volumeNumber ?? 1) > 1);
                      let lastVol: number | null = null;

                      return visibleChapters.map((ch) => {
                        const vol = ch.volumeNumber ?? 1;
                        const renderVolHeader = showVolumes && vol !== lastVol;
                        lastVol = vol;

                        const isCurrentResume = resumeInfo?.chapterSlug === ch.slug;
                        const isCompletedSingle =
                          unlockedCount > 0 && detail.chapters.length === 1;
                        const unitLabel = formatUnitCount(
                          ch.pageCount,
                          detail.project.primaryFormat,
                          isEn,
                        );

                        return (
                          <div key={ch.id}>
                            {renderVolHeader && (
                              <div className="bg-[var(--koma-surface)]/80 px-4 py-2 font-mono-tech text-[11px] font-bold uppercase tracking-wider text-[var(--koma-accent)] border-b border-[var(--koma-border)]">
                                {tr(`Том ${vol}`, `Volume ${vol}`)}
                              </div>
                            )}
                            <div
                              onClick={() =>
                                startReading(
                                  `/read/${detail.project.slug}/${ch.slug}`,
                                )
                              }
                              className="flex flex-wrap items-center justify-between gap-3 px-3.5 sm:px-4 py-3.5 hover:bg-[var(--koma-surface-elevated)]/60 transition-colors cursor-pointer"
                            >
                              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 min-w-0">
                                <span className="font-mono-tech text-xs font-semibold text-[var(--koma-text-muted)]">
                                  {tr("Гл.", "Ch.")}{" "}
                                  {ch.chapterNumber.toString().padStart(2, "0")}
                                </span>
                                <span className="text-sm font-semibold text-[var(--koma-text)]">
                                  {ch.title}
                                </span>

                                {ch.releaseStatus !== "published" && (
                                  <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                                    {ch.releaseStatus === "scheduled"
                                      ? tr("По таймеру", "Scheduled")
                                      : tr("Черновик", "Draft")}
                                  </span>
                                )}

                                {isCompletedSingle ? (
                                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-400">
                                    {tr("Прочитано ✓", "Completed ✓")}
                                  </span>
                                ) : isCurrentResume ? (
                                  <span className="rounded bg-[var(--koma-accent)]/15 px-2 py-0.5 text-[11px] font-semibold text-[var(--koma-accent-soft)]">
                                    {tr("Вы остановились здесь", "Last read here")}
                                  </span>
                                ) : null}
                              </div>

                              <div className="flex items-center gap-3 ml-auto text-xs text-[var(--koma-text-muted)]">
                                {unitLabel && <span>{unitLabel}</span>}
                                <span>
                                  {new Date(ch.updatedAt).toLocaleDateString(
                                    isEn ? "en-US" : "ru-RU",
                                    {
                                      day: "2-digit",
                                      month: "short",
                                      year: "numeric",
                                    },
                                  )}
                                </span>
                                <Button
                                  size="sm"
                                  variant={isCurrentResume ? "plate" : "secondary"}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    startReading(
                                      `/read/${detail.project.slug}/${ch.slug}`,
                                    );
                                  }}
                                >
                                  {isCurrentResume
                                    ? tr("Продолжить", "Resume")
                                    : tr("Читать", "Read")}
                                </Button>
                                {user?.isAdmin && (
                                  <button
                                    type="button"
                                    title={tr(
                                      "Удалить главу (модерация с причиной)",
                                      "Delete chapter (admin with reason)",
                                    )}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setAdminDeleteReason("");
                                      setAdminDeleteTarget({
                                        kind: "chapter",
                                        chapterSlug: ch.slug,
                                        chapterTitle: ch.title,
                                        chapterNumber: ch.chapterNumber,
                                      });
                                    }}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>

                  {detail.chapters.length > 10 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="md"
                      onClick={() => setChaptersExpanded((v) => !v)}
                      className="w-full justify-center"
                    >
                      {chaptersExpanded ? (
                        <>
                          <ChevronUp className="h-4 w-4" />
                          {tr("Свернуть список глав", "Show fewer chapters")}
                        </>
                      ) : (
                        <>
                          <ChevronDown className="h-4 w-4" />
                          {tr(
                            `Показать все главы (${detail.chapters.length})`,
                            `Show all chapters (${detail.chapters.length})`,
                          )}
                        </>
                      )}
                    </Button>
                  )}
                </div>
              ) : (
                /* Dedicated Discussion Card Plate */
                <div className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-4 sm:p-6">
                  <CommentsSection
                    projectSlug={detail.project.slug}
                    chapters={detail.chapters}
                    endingNodes={endingNodes}
                    canManageProject={detail.viewer.canManage}
                    embeddedInCard
                    onCountChange={setCommentsCount}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {detail && (
          <>
            <QrShareModal
              open={qrOpen}
              onOpenChange={setQrOpen}
              slug={detail.project.slug}
              title={detail.project.title}
            />

            <ReportTitleModal
              open={reportOpen}
              onOpenChange={setReportOpen}
              slug={detail.project.slug}
              title={detail.project.title}
            />

            <Dialog
              open={Boolean(adminDeleteTarget)}
              onOpenChange={(v) => {
                if (!v) setAdminDeleteTarget(null);
              }}
            >
              <DialogContent className="max-w-md rounded-2xl">
                <DialogHeader>
                  <DialogTitle>
                    {adminDeleteTarget?.kind === "project"
                      ? tr("Удалить произведение целиком", "Delete Entire Title")
                      : tr("Удалить главу модерацией", "Delete Chapter (Moderation)")}
                  </DialogTitle>
                  <DialogDescription>
                    {adminDeleteTarget?.kind === "project"
                      ? tr(
                          `Тайтл «${detail.project.title}» будет удалён, а автор @${detail.project.authorUsername} получит уведомление с указанной причиной.`,
                          `“${detail.project.title}” will be deleted and @${detail.project.authorUsername} will receive a notification with your reason.`,
                        )
                      : adminDeleteTarget
                        ? tr(
                            `Глава #${adminDeleteTarget.chapterNumber} «${adminDeleteTarget.chapterTitle}» будет удалена, автор @${detail.project.authorUsername} получит уведомление.`,
                            `Chapter #${adminDeleteTarget.chapterNumber} “${adminDeleteTarget.chapterTitle}” will be deleted and the author notified.`,
                          )
                        : ""}
                  </DialogDescription>
                </DialogHeader>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!adminDeleteTarget || adminDeleteReason.trim().length < 3) {
                      return;
                    }
                    setAdminDeleting(true);
                    try {
                      if (adminDeleteTarget.kind === "project") {
                        await adminDeleteProjectApi(
                          detail.project.slug,
                          adminDeleteReason.trim(),
                        );
                        setAdminDeleteTarget(null);
                        navigate("/catalog");
                      } else {
                        await adminDeleteChapterApi(
                          detail.project.slug,
                          adminDeleteTarget.chapterSlug,
                          adminDeleteReason.trim(),
                        );
                        setAdminDeleteTarget(null);
                        const refreshed = await fetchProject(detail.project.slug);
                        setDetail(refreshed);
                      }
                    } finally {
                      setAdminDeleting(false);
                    }
                  }}
                  className="space-y-3 text-xs"
                >
                  <div>
                    <label className="block font-semibold mb-1">
                      {tr(
                        "Причина удаления (придёт автору в уведомления):",
                        "Reason for deletion (sent to author):",
                      )}
                    </label>
                    <textarea
                      rows={3}
                      required
                      minLength={3}
                      value={adminDeleteReason}
                      onChange={(e) => setAdminDeleteReason(e.target.value)}
                      placeholder={tr(
                        "Например: нарушение авторских прав / пустая глава / отсутствие маркировки 18+",
                        "e.g. copyright infringement / empty chapter / missing 18+ rating",
                      )}
                      className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 text-xs focus:border-[var(--koma-accent)] focus:outline-none"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setAdminDeleteTarget(null)}
                    >
                      {tr("Отмена", "Cancel")}
                    </Button>
                    <Button
                      type="submit"
                      variant="danger"
                      disabled={adminDeleting}
                    >
                      {adminDeleting
                        ? tr("Удаление...", "Deleting...")
                        : tr("Подтвердить удаление", "Confirm Delete")}
                    </Button>
                  </div>
                </form>
              </DialogContent>
            </Dialog>

            <AgeWarningModal
              open={ageGateOpen}
              title={detail.project.title}
              ageRating={detail.project.ageRating}
              warnings={detail.project.contentWarnings}
              onConfirm={(dontAskAgain) => {
                recordMatureConfirmation(detail.project.slug, dontAskAgain);
                setAgeGateOpen(false);
                if (pendingReadUrl) {
                  const target = pendingReadUrl;
                  setPendingReadUrl(null);
                  navigate(target);
                }
              }}
              onCancel={() => {
                setAgeGateOpen(false);
                if (pendingReadUrl) {
                  setPendingReadUrl(null);
                } else {
                  navigate("/");
                }
              }}
            />
          </>
        )}
      </div>
    </AppShell>
  );
}
