import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Award,
  BarChart3,
  BookOpen,
  Eye,
  EyeOff,
  GitBranch,
  Heart,
  LayoutGrid,
  MessageSquare,
  Play,
  Send,
  Smartphone,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  createFeedPostCommentApi,
  deleteFeedPostApi,
  fetchFeedFrames,
  fetchFeedPostComments,
  fetchFeedPosts,
  toggleFeedPostLikeApi,
  trackFeedPostClickApi,
} from "@/lib/api";
import { useT } from "@/lib/i18n";
import { parseInlineMarkdownRuns } from "@/lib/ranobeBookTools";
import { renderModeLabelLocalized, useStudioLocale } from "@/lib/studioI18n";
import { useAuthStore } from "@/store/authStore";
import {
  type FeedFrameDto,
  type FeedPostCommentDto,
  type FeedPostDto,
  type RenderMode,
} from "@/types/koma";
import { AppShell } from "@/components/AppShell";
import { CoverThumbnail } from "@/components/TiledArtwork";
import { UserAvatar } from "@/components/UserAvatar";
import {
  AgeWarningModal,
  isMatureConfirmedForSlug,
  recordMatureConfirmation,
} from "@/components/SafetyAndSupportModals";
import { Button } from "@/components/ui/Button";

type FormatFilter = "all" | RenderMode;
type FeedLayoutMode = "stream" | "grid";

function renderInlineBookText(raw: string) {
  return parseInlineMarkdownRuns(raw).map((r, i) => {
    if (r.bold && r.italic)
      return (
        <strong key={i}>
          <em>{r.text}</em>
        </strong>
      );
    if (r.bold) return <strong key={i}>{r.text}</strong>;
    if (r.italic) return <em key={i}>{r.text}</em>;
    return <span key={i}>{r.text}</span>;
  });
}

export function FeedPage() {
  const navigate = useNavigate();
  const { t } = useT();
  const { locale, tr } = useStudioLocale();
  const user = useAuthStore((s) => s.user);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);

  const [posts, setPosts] = useState<FeedPostDto[]>([]);
  const [frames, setFrames] = useState<FeedFrameDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [format, setFormat] = useState<FormatFilter>("all");
  const [hideAdult, setHideAdult] = useState(false);
  const [layoutMode, setLayoutMode] = useState<FeedLayoutMode>(() =>
    typeof window !== "undefined" && window.innerWidth < 768
      ? "stream"
      : "grid",
  );

  // Per-post inline comments drawer state
  const [openCommentsId, setOpenCommentsId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<
    Record<string, FeedPostCommentDto[]>
  >({});
  const [commentDraft, setCommentDraft] = useState("");
  const [sendingComment, setSendingComment] = useState(false);

  // 18+ reveal / age gate state (remembers confirmed slugs via recordMatureConfirmation!)
  const [revealedSlugsTick, setRevealedSlugsTick] = useState(0);
  const [pendingGate, setPendingGate] = useState<{
    slug: string;
    title: string;
    ageRating: string;
    warnings: string[];
    targetUrl: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      fetchFeedPosts({ format }).catch(() => [] as FeedPostDto[]),
      fetchFeedFrames({ format, hideAdult }).catch(() => [] as FeedFrameDto[]),
    ])
      .then(([postList, frameList]) => {
        if (!cancelled) {
          setPosts(postList);
          setFrames(frameList);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [format, hideAdult]);

  const visiblePosts = useMemo(
    () => (hideAdult ? posts.filter((p) => !p.isAdult) : posts),
    [posts, hideAdult],
  );

  const openWithAgeCheck = (
    slug: string,
    title: string,
    ageRating: string,
    warnings: string[],
    targetUrl: string,
    postIdForClick?: string,
  ) => {
    if (postIdForClick) {
      void trackFeedPostClickApi(postIdForClick);
    }
    if (ageRating === "18+" && !isMatureConfirmedForSlug(slug)) {
      setPendingGate({ slug, title, ageRating, warnings, targetUrl });
      return;
    }
    navigate(targetUrl);
  };

  const handleToggleLike = async (post: FeedPostDto) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await toggleFeedPostLikeApi(post.id);
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? { ...p, viewerLiked: res.liked, likesCount: res.likesCount }
            : p,
        ),
      );
    } catch {
      // ignore
    }
  };

  const handleDeletePost = async (postId: string) => {
    try {
      await deleteFeedPostApi(postId);
      setPosts((prev) => prev.filter((p) => p.id !== postId));
    } catch {
      // ignore
    }
  };

  const handleToggleComments = async (postId: string) => {
    if (openCommentsId === postId) {
      setOpenCommentsId(null);
      return;
    }
    setOpenCommentsId(postId);
    setCommentDraft("");
    if (!commentsByPost[postId]) {
      try {
        const list = await fetchFeedPostComments(postId);
        setCommentsByPost((prev) => ({ ...prev, [postId]: list }));
      } catch {
        setCommentsByPost((prev) => ({ ...prev, [postId]: [] }));
      }
    }
  };

  const handleSendComment = async (postId: string) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    const clean = commentDraft.trim();
    if (!clean) return;
    setSendingComment(true);
    try {
      const updated = await createFeedPostCommentApi(postId, clean);
      setCommentsByPost((prev) => ({ ...prev, [postId]: updated }));
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId ? { ...p, commentsCount: updated.length } : p,
        ),
      );
      setCommentDraft("");
    } finally {
      setSendingComment(false);
    }
  };

  // Trigger dependency read so TS knows revealedSlugsTick refreshes blur check
  void revealedSlugsTick;

  return (
    <AppShell>
      <div className="mx-auto max-w-[1380px] px-4 py-5 sm:px-8 sm:py-7 space-y-6">
        {/* Header & Layout Controls */}
        <div className="flex flex-col gap-4 border-b border-[var(--koma-border)] pb-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--koma-accent)]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t("feedEyebrow")}</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold">
              {t("feedTitle")}
            </h1>
            <p className="max-w-2xl text-xs sm:text-sm text-[var(--koma-text-muted)]">
              {t("feedSubtitle")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user && (
              <Link to="/author">
                <Button size="sm" variant="plate" className="h-9 text-xs">
                  <Send className="h-3.5 w-3.5" />
                  <span>{tr("Поделиться из студии", "Share from Studio")}</span>
                </Button>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setHideAdult((v) => !v)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold cursor-pointer ${
                hideAdult
                  ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/15 text-[var(--koma-accent)]"
                  : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              <EyeOff className="h-3.5 w-3.5" />
              <span>{t("feedHide18")}</span>
            </button>

            <div className="inline-flex h-9 items-center rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setLayoutMode("grid")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 cursor-pointer ${
                  layoutMode === "grid"
                    ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                    : "text-[var(--koma-text-muted)]"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{tr("Сетка", "Grid")}</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode("stream")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 cursor-pointer ${
                  layoutMode === "stream"
                    ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                    : "text-[var(--koma-text-muted)]"
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{tr("Поток", "Stream")}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Format Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {(
            [
              ["all", tr("Все форматы", "All Formats")],
              ["lightNovel", tr("Ранобэ", "Light Novels")],
              ["mangaPagedRtl", tr("Манга", "Manga")],
              ["manhwaScroll", tr("Вебтуны / Манхва", "Webtoons")],
              ["visualNovel", tr("Визуальные новеллы", "Visual Novels")],
              ["comicPagedLtr", tr("Комиксы", "Comics")],
            ] as [FormatFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFormat(id)}
              className={`rounded-full border px-3.5 py-1.5 font-semibold transition-colors cursor-pointer ${
                format === id
                  ? "border-[var(--koma-accent)] bg-[var(--koma-accent)] text-white"
                  : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((k) => (
              <div
                key={k}
                className="h-72 rounded-2xl koma-skeleton border border-[var(--koma-border)]"
              />
            ))}
          </div>
        ) : visiblePosts.length === 0 && frames.length === 0 ? (
          <div className="rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-10 text-center space-y-3">
            <BookOpen className="mx-auto h-8 w-8 text-[var(--koma-accent)]" />
            <h2 className="font-display text-2xl font-bold">
              {tr("Лента пока пуста", "The Feed is quiet right now")}
            </h2>
            <p className="mx-auto max-w-md text-xs text-[var(--koma-text-muted)]">
              {tr(
                "Авторы могут отправлять яркие отрывки ранобэ, кадры манги или сцены новелл в ленту прямо из редактора кнопкой «В ленту».",
                "Creators can share compelling book excerpts, manga frames, or visual novel moments directly from the Studio via “To Feed”.",
              )}
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {/* ================================================================
                1. AUTHOR-CURATED 2-TIER PROMOTION POSTS (with Likes, Comments & Metrics)
                ================================================================ */}
            {visiblePosts.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xl sm:text-2xl font-bold">
                    {tr("Отрывки от авторов", "Author-Curated Excerpts")}
                  </h2>
                  <span className="font-mono-tech text-[11px] text-[var(--koma-text-muted)]">
                    {visiblePosts.length} {tr("публикаций", "posts")}
                  </span>
                </div>

                <div
                  className={
                    layoutMode === "stream"
                      ? "mx-auto max-w-xl space-y-5"
                      : "grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3 items-start"
                  }
                >
                  {visiblePosts.map((post) => {
                    const isBlurred18 =
                      post.isAdult &&
                      !isMatureConfirmedForSlug(post.projectSlug);
                    const isBook = post.primaryFormat === "lightNovel";
                    const chapterUrl = `/read/${post.projectSlug}/${post.chapterSlug}${
                      post.nodeId
                        ? `?node=${encodeURIComponent(post.nodeId)}`
                        : ""
                    }`;
                    const postComments = commentsByPost[post.id] ?? [];
                    const commentsOpen = openCommentsId === post.id;

                    return (
                      <article
                        key={post.id}
                        className="overflow-hidden rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] shadow-md flex flex-col"
                      >
                        {/* TIER 1: Author Header + Optional Live Intro Note */}
                        <div className="p-4 pb-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <Link
                              to={`/profile/${post.authorUsername}`}
                              className="flex items-center gap-2.5 min-w-0 group"
                            >
                              <UserAvatar
                                src={post.authorAvatarUrl ?? undefined}
                                name={post.authorName}
                                className="h-8 w-8 rounded-full border border-[var(--koma-border)] shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="truncate text-xs font-bold group-hover:text-[var(--koma-accent)]">
                                  {post.authorName}
                                </div>
                                <div className="text-[10px] text-[var(--koma-text-muted)]">
                                  {renderModeLabelLocalized(
                                    post.primaryFormat,
                                    locale,
                                    false,
                                  )}
                                  {post.chapterTitle
                                    ? ` · ${post.chapterTitle}`
                                    : ""}
                                </div>
                              </div>
                            </Link>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {post.isAdult && (
                                <span className="rounded bg-rose-600 px-1.5 py-0.5 font-graphic text-[10px] font-bold text-white">
                                  18+
                                </span>
                              )}
                              {post.canDelete && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeletePost(post.id)}
                                  title={tr("Удалить пост", "Delete post")}
                                  className="p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {post.authorQuote && (
                            <p className="text-xs sm:text-sm font-medium leading-snug text-[var(--koma-text)]">
                              {post.authorQuote}
                            </p>
                          )}
                        </div>

                        {/* TIER 2: Native Content Presentation (Book Page / Comic Frame) + Feed 18+ Blur */}
                        <div className="relative mx-3.5 mb-3 overflow-hidden rounded-xl border border-[var(--koma-border)]">
                          <div
                            className={
                              isBlurred18
                                ? "blur-xl scale-105 opacity-45 pointer-events-none select-none"
                                : ""
                            }
                          >
                            {post.previewImageUrl && (
                              <div className="relative bg-black/25">
                                <img
                                  src={post.previewImageUrl}
                                  alt={post.projectTitle}
                                  className={`w-full object-cover ${
                                    isBook ? "max-h-44" : "max-h-[420px] object-contain"
                                  }`}
                                />
                                {isBook && post.excerptText && (
                                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#191c24] to-transparent" />
                                )}
                              </div>
                            )}

                            {post.excerptText && (
                              <div
                                style={{
                                  fontFamily: isBook
                                    ? "'Georgia', 'Cambria', 'Times New Roman', serif"
                                    : undefined,
                                }}
                                className={`p-4 text-sm leading-relaxed whitespace-pre-line ${
                                  isBook
                                    ? "bg-[#f8f3e6] text-[#221d15] dark:bg-[#191c24] dark:text-[#ebedf3]"
                                    : "bg-[var(--koma-bg)] text-[var(--koma-text)] text-xs"
                                }`}
                              >
                                {renderInlineBookText(post.excerptText)}
                              </div>
                            )}
                          </div>

                          {/* 18+ Feed Gate Overlay */}
                          {isBlurred18 && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 p-4 text-center text-white backdrop-blur-xs">
                              <span className="rounded bg-rose-600 px-2.5 py-0.5 font-graphic text-xs font-bold">
                                18+
                              </span>
                              <p className="max-w-xs text-xs font-semibold">
                                {tr(
                                  "Отрывок содержит материалы 18+",
                                  "This excerpt is rated 18+",
                                )}
                              </p>
                              <Button
                                size="sm"
                                variant="plate"
                                onClick={() => {
                                  recordMatureConfirmation(post.projectSlug, false);
                                  setRevealedSlugsTick((v) => v + 1);
                                }}
                              >
                                <Eye className="h-3.5 w-3.5" />
                                {tr("Мне есть 18, показать", "I am 18+, reveal")}
                              </Button>
                            </div>
                          )}
                        </div>

                        {/* Two Entry Points + Like / Comment Bar */}
                        <div className="border-t border-[var(--koma-border)] bg-[var(--koma-bg)]/50 px-4 py-3 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                openWithAgeCheck(
                                  post.projectSlug,
                                  post.projectTitle,
                                  post.ageRating,
                                  [],
                                  `/title/${post.projectSlug}`,
                                  post.id,
                                )
                              }
                              className="min-w-0 truncate text-left font-display text-base font-bold hover:text-[var(--koma-accent)] cursor-pointer"
                            >
                              {post.projectTitle}
                            </button>

                            <Button
                              size="sm"
                              variant="plate"
                              className="h-8 text-[11px] shrink-0"
                              onClick={() =>
                                openWithAgeCheck(
                                  post.projectSlug,
                                  post.projectTitle,
                                  post.ageRating,
                                  [],
                                  chapterUrl,
                                  post.id,
                                )
                              }
                            >
                              <span>{tr("Открыть этот момент", "Open moment")}</span>
                              <ArrowRight className="h-3 w-3" />
                            </Button>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--koma-text-muted)]">
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => void handleToggleLike(post)}
                                className={`inline-flex items-center gap-1 font-semibold transition-colors cursor-pointer ${
                                  post.viewerLiked
                                    ? "text-rose-400"
                                    : "hover:text-[var(--koma-text)]"
                                }`}
                              >
                                <Heart
                                  className={`h-3.5 w-3.5 ${
                                    post.viewerLiked ? "fill-current" : ""
                                  }`}
                                />
                                <span>{post.likesCount}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => void handleToggleComments(post.id)}
                                className={`inline-flex items-center gap-1 font-semibold transition-colors cursor-pointer ${
                                  commentsOpen
                                    ? "text-[var(--koma-accent)]"
                                    : "hover:text-[var(--koma-text)]"
                                }`}
                              >
                                <MessageSquare className="h-3.5 w-3.5" />
                                <span>{post.commentsCount}</span>
                              </button>
                            </div>

                            {/* Author Conversion Metric */}
                            {post.isOwner && (
                              <span
                                className="inline-flex items-center gap-1 rounded-md border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-0.5 font-mono-tech text-[10px] text-[var(--koma-accent)]"
                                title={tr(
                                  "Конверсия вашего отрывка в ленте (видно только вам)",
                                  "Your excerpt conversion in the Feed (visible only to you)",
                                )}
                              >
                                <BarChart3 className="h-3 w-3" />
                                {tr(
                                  `${post.impressionsCount} показов → ${post.clicksCount} переходов`,
                                  `${post.impressionsCount} views → ${post.clicksCount} reads`,
                                )}
                              </span>
                            )}
                          </div>

                          {/* Expandable Inline Comments */}
                          {commentsOpen && (
                            <div className="border-t border-[var(--koma-border)] pt-2.5 space-y-2.5 text-xs">
                              <div className="max-h-44 overflow-y-auto space-y-2">
                                {postComments.length === 0 ? (
                                  <p className="text-[11px] text-[var(--koma-text-muted)]">
                                    {tr(
                                      "Комментариев пока нет — оставьте первый отклик!",
                                      "No comments yet — be the first to reply!",
                                    )}
                                  </p>
                                ) : (
                                  postComments.map((c) => (
                                    <div
                                      key={c.id}
                                      className="rounded-lg bg-[var(--koma-surface)] p-2 space-y-0.5"
                                    >
                                      <div className="flex items-center justify-between text-[10px]">
                                        <span className="font-bold text-[var(--koma-text)]">
                                          {c.displayName}
                                        </span>
                                        <span className="text-[var(--koma-text-muted)]">
                                          {new Date(c.createdAt).toLocaleDateString(
                                            locale === "en" ? "en-US" : "ru-RU",
                                          )}
                                        </span>
                                      </div>
                                      <p className="text-xs text-[var(--koma-text)]/90">
                                        {c.body}
                                      </p>
                                    </div>
                                  ))
                                )}
                              </div>

                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  void handleSendComment(post.id);
                                }}
                                className="flex gap-1.5"
                              >
                                <input
                                  type="text"
                                  value={commentDraft}
                                  onChange={(e) => setCommentDraft(e.target.value)}
                                  placeholder={tr(
                                    "Написать комментарий...",
                                    "Write a comment...",
                                  )}
                                  className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 text-xs focus:border-[var(--koma-accent)] focus:outline-none"
                                />
                                <Button
                                  type="submit"
                                  size="sm"
                                  variant="plate"
                                  disabled={sendingComment || !commentDraft.trim()}
                                  className="h-8 px-2.5"
                                >
                                  <Send className="h-3 w-3" />
                                </Button>
                              </form>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {/* ================================================================
                2. LIVE DISCOVERY STREAM (Frames & Auto-Extracted Ranobe Excerpts)
                ================================================================ */}
            {frames.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xl sm:text-2xl font-bold">
                    {tr("Подборка сцен и книжных отрывков", "Featured Scenes & Book Excerpts")}
                  </h2>
                </div>

                <div
                  className={
                    layoutMode === "stream"
                      ? "mx-auto max-w-xl space-y-5"
                      : "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 items-start"
                  }
                >
                  {frames.map((item) => {
                    const isAdultFrame =
                      item.ageRating === "18+" &&
                      !isMatureConfirmedForSlug(item.projectSlug);
                    const isBook = item.primaryFormat === "lightNovel";
                    const chapterUrl = `/read/${item.projectSlug}/${item.chapterSlug}`;

                    return (
                      <article
                        key={item.id}
                        className="overflow-hidden rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] shadow-sm hover:border-[var(--koma-border-strong)] transition-all flex flex-col"
                      >
                        <div className="relative">
                          <div
                            className={
                              isAdultFrame
                                ? "blur-xl scale-105 opacity-45 pointer-events-none select-none"
                                : ""
                            }
                          >
                            {isBook ? (
                              <div className="space-y-0">
                                {item.imageUrl && (
                                  <div className="relative h-36 overflow-hidden bg-black/20">
                                    <CoverThumbnail
                                      url={item.imageUrl}
                                      thumbhash={item.thumbhash}
                                      alt={item.projectTitle}
                                      className="h-full w-full"
                                    />
                                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#191c24] to-transparent" />
                                  </div>
                                )}
                                <div
                                  style={{
                                    fontFamily:
                                      "'Georgia', 'Cambria', 'Times New Roman', serif",
                                  }}
                                  className="bg-[#f8f3e6] text-[#221d15] dark:bg-[#191c24] dark:text-[#ebedf3] p-4 sm:p-5 text-sm leading-relaxed whitespace-pre-line"
                                >
                                  {renderInlineBookText(
                                    item.hookText || item.nodeTitle,
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="relative aspect-[4/3] w-full overflow-hidden bg-black/30">
                                <CoverThumbnail
                                  url={item.imageUrl}
                                  thumbhash={item.thumbhash}
                                  alt={item.projectTitle}
                                  className="h-full w-full"
                                />
                                {item.hookText && (
                                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent p-3 pt-8 text-xs text-white">
                                    {item.speaker && (
                                      <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--koma-accent-soft)]">
                                        {item.speaker}
                                      </div>
                                    )}
                                    <p className="line-clamp-2">{item.hookText}</p>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          {isAdultFrame && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 p-4 text-center text-white">
                              <span className="rounded bg-rose-600 px-2 py-0.5 font-graphic text-xs font-bold">
                                18+
                              </span>
                              <Button
                                size="sm"
                                variant="plate"
                                onClick={() => {
                                  recordMatureConfirmation(item.projectSlug, false);
                                  setRevealedSlugsTick((v) => v + 1);
                                }}
                              >
                                <Eye className="h-3.5 w-3.5" />
                                {tr("Показать 18+", "Reveal 18+")}
                              </Button>
                            </div>
                          )}

                          <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
                            <span className="rounded bg-black/75 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur-xs">
                              {renderModeLabelLocalized(
                                item.primaryFormat,
                                locale,
                                false,
                              )}
                            </span>
                            {item.jamBadge && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-black">
                                <Award className="h-2.5 w-2.5" />
                                {item.jamBadge}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="p-3.5 space-y-2.5 bg-[var(--koma-surface)]">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() =>
                                  openWithAgeCheck(
                                    item.projectSlug,
                                    item.projectTitle,
                                    item.ageRating,
                                    item.contentWarnings,
                                    `/title/${item.projectSlug}`,
                                  )
                                }
                                className="block truncate text-left font-display text-base font-bold hover:text-[var(--koma-accent)] cursor-pointer"
                              >
                                {item.projectTitle}
                              </button>
                              <div className="truncate text-[11px] text-[var(--koma-text-muted)]">
                                {item.authorName} · {item.chapterTitle}
                              </div>
                            </div>
                            {item.choicePreview && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[var(--koma-accent)]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--koma-accent)]">
                                <GitBranch className="h-3 w-3" />
                              </span>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                openWithAgeCheck(
                                  item.projectSlug,
                                  item.projectTitle,
                                  item.ageRating,
                                  item.contentWarnings,
                                  `/title/${item.projectSlug}`,
                                )
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
                            >
                              <span>{t("feedTitleBtn")}</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </button>

                            <Button
                              size="sm"
                              variant="plate"
                              className="h-8 text-[11px]"
                              onClick={() =>
                                openWithAgeCheck(
                                  item.projectSlug,
                                  item.projectTitle,
                                  item.ageRating,
                                  item.contentWarnings,
                                  chapterUrl,
                                )
                              }
                            >
                              <Play className="h-3 w-3 fill-current" />
                              <span>
                                {isBook
                                  ? tr("Читать с этого места", "Read from here")
                                  : tr("Открыть этот момент", "Open moment")}
                              </span>
                            </Button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {pendingGate && (
        <AgeWarningModal
          open={Boolean(pendingGate)}
          title={pendingGate.title}
          ageRating={pendingGate.ageRating}
          warnings={pendingGate.warnings}
          onConfirm={(dontAskAgain) => {
            const target = pendingGate.targetUrl;
            recordMatureConfirmation(pendingGate.slug, dontAskAgain);
            setPendingGate(null);
            navigate(target);
          }}
          onCancel={() => setPendingGate(null)}
        />
      )}
    </AppShell>
  );
}
