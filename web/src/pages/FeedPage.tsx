import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Award,
  BarChart3,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GitBranch,
  Heart,
  LayoutGrid,
  MessageSquare,
  Play,
  Plus,
  Send,
  Share2,
  Smartphone,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  createFeedPostCommentApi,
  deleteFeedPostApi,
  fetchFeedFrames,
  fetchFeedPostComments,
  fetchFeedPosts,
  toggleFeedPostLikeApi,
  toggleFollowAuthor,
  toggleProjectLike,
  trackFeedPostClickApi,
  updateLibraryShelf,
} from "@/lib/api";
import { useDominantColor } from "@/lib/dominantColor";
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

interface UnifiedSlide {
  key: string;
  kind: "post" | "frame";
  postId?: string;
  projectSlug: string;
  projectTitle: string;
  primaryFormat: RenderMode;
  ageRating: string;
  contentWarnings: string[];
  isAdult: boolean;
  authorUsername: string;
  authorName: string;
  authorAvatarUrl?: string | null;
  chapterSlug: string;
  chapterTitle: string;
  nodeId: string;
  authorQuote?: string;
  excerptText?: string | null;
  speaker?: string | null;
  choicePreview?: string | null;
  imageUrl?: string | null;
  coverUrl?: string | null;
  spriteUrl?: string | null;
  audioUrl?: string | null;
  thumbhash?: string | null;
  jamBadge?: string | null;
  likesCount: number;
  viewerLiked: boolean;
  commentsCount: number;
  impressionsCount?: number;
  clicksCount?: number;
  isOwner?: boolean;
  canDelete?: boolean;
}

function renderInlineBookText(raw: string) {
  return parseInlineMarkdownRuns(raw).map((r, i) => {
    if (r.bold && r.italic) {
      return (
        <strong key={i} className="italic">
          {r.text}
        </strong>
      );
    }
    if (r.bold) return <strong key={i}>{r.text}</strong>;
    if (r.italic) return <em key={i}>{r.text}</em>;
    return <span key={i}>{r.text}</span>;
  });
}

function formatCtaLabel(fmt: RenderMode, tr: (ru: string, en: string) => string) {
  if (fmt === "visualNovel") {
    return tr("Открыть сцену", "Open scene");
  }
  return tr("Читать с этого места", "Read from here");
}

function cleanExcerptForDisplay(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (trimmed.length <= 540) return trimmed;
  const cut = trimmed.slice(0, 540);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 320 ? cut.slice(0, lastSpace) : cut).trimEnd() + "…";
}

function SlideStageCard({
  slide,
  isStream,
  isActive,
  isAdultHidden,
  isLiked,
  likesCount,
  isBookmarked,
  isFollowed,
  isMuted,
  copiedKey,
  onRevealAdult,
  onToggleLike,
  onToggleBookmark,
  onToggleFollow,
  onToggleMute,
  onShare,
  onOpenComments,
  onOpenMoment,
  onDeletePost,
  onStepSlide,
  canStepPrev,
  canStepNext,
}: {
  slide: UnifiedSlide;
  isStream: boolean;
  isActive: boolean;
  isAdultHidden: boolean;
  isLiked: boolean;
  likesCount: number;
  isBookmarked: boolean;
  isFollowed: boolean;
  isMuted: boolean;
  copiedKey: string | null;
  onRevealAdult: () => void;
  onToggleLike: () => void;
  onToggleBookmark: () => void;
  onToggleFollow: () => void;
  onToggleMute: () => void;
  onShare: () => void;
  onOpenComments?: () => void;
  onOpenMoment: (url: string) => void;
  onDeletePost?: () => void;
  onStepSlide?: (dir: -1 | 1) => void;
  canStepPrev?: boolean;
  canStepNext?: boolean;
}) {
  const { locale, tr } = useStudioLocale();
  const artworkForColor = slide.imageUrl || slide.coverUrl || undefined;
  const palette = useDominantColor(artworkForColor, slide.projectSlug);

  const isRanobe = slide.primaryFormat === "lightNovel";
  const isVn = slide.primaryFormat === "visualNovel";
  const isWebtoon = slide.primaryFormat === "manhwaScroll";
  const isManga =
    slide.primaryFormat === "mangaPagedRtl" ||
    slide.primaryFormat === "comicPagedLtr" ||
    slide.primaryFormat === "hybridComic";

  const targetReadUrl = `/read/${slide.projectSlug}/${slide.chapterSlug}${
    slide.nodeId && slide.nodeId !== "entry"
      ? `?node=${encodeURIComponent(slide.nodeId)}`
      : ""
  }`;
  const titleUrl = `/title/${slide.projectSlug}`;

  const displayExcerpt = cleanExcerptForDisplay(slide.excerptText);
  const needsFadeMask = displayExcerpt.length > 330;

  const hasVisualBg = Boolean(slide.imageUrl && slide.imageUrl.trim().length > 0);
  const vnBgUrl = hasVisualBg ? slide.imageUrl! : slide.coverUrl || "";

  const cardBody = (
    <article
      style={{
        boxShadow: isStream
          ? `0 24px 70px -18px ${palette.glow(0.45)}, 0 0 0 1px ${palette.border(0.28)}`
          : undefined,
      }}
      className={`koma-dark-surface relative flex flex-col overflow-hidden border border-[var(--koma-border-strong)] bg-[#0c111a] text-white transition-all duration-300 ${
        isStream
          ? "h-[86%] sm:h-[88%] w-full max-w-[520px] rounded-3xl"
          : "h-[480px] w-full rounded-2xl hover:-translate-y-1 hover:border-[var(--koma-accent)]/60 shadow-lg"
      }`}
    >
      {/* 1. DEDICATED FLEX TOP HEADER (NEVER overlaps text or panels!) */}
      <div className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#0d131e]/95 px-4 py-2.5 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2">
          <span
            style={{
              backgroundColor: palette.tint(0.26),
              borderColor: palette.border(0.55),
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold text-white"
          >
            {isRanobe && <BookOpen className="h-3 w-3 shrink-0" />}
            {isVn && <GitBranch className="h-3 w-3 shrink-0" />}
            {renderModeLabelLocalized(slide.primaryFormat, locale, false)}
          </span>
          {slide.kind === "post" && (
            <span className="hidden sm:inline-flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white/85">
              <Sparkles className="h-2.5 w-2.5 text-amber-300" />
              {tr("От автора", "Creator pick")}
            </span>
          )}
          {slide.jamBadge && (
            <span className="hidden sm:inline-flex max-w-[140px] truncate items-center gap-1 rounded-full bg-amber-500/20 border border-amber-400/40 px-2 py-0.5 text-[10px] font-bold text-amber-200">
              <Award className="h-2.5 w-2.5 shrink-0" />
              <span className="truncate">{slide.jamBadge}</span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {slide.isAdult && (
            <span className="koma-badge-18 rounded px-1.5 py-0.5 font-graphic text-[10px] font-bold">
              18+
            </span>
          )}
          <span className="max-w-[130px] truncate text-[11px] font-medium text-white/75">
            {slide.chapterTitle}
          </span>
          {slide.canDelete && onDeletePost && (
            <button
              type="button"
              onClick={onDeletePost}
              title={tr("Удалить отрывок", "Delete post")}
              className="rounded-md p-1 text-white/60 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 2. CENTRAL STAGE AREA (Full Height, Format-Specific Rendering) */}
      <div className="relative flex-1 min-h-0 overflow-hidden">
        {/* Ambient dominant color backdrop behind stage */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(circle at 50% 35%, ${palette.glow(0.28)} 0%, rgba(10,14,22,0.96) 76%)`,
          }}
        />

        {/* 2A. 18+ BLURRED FULL-HEIGHT CURTAIN (never collapses!) */}
        {isAdultHidden ? (
          <div className="relative flex h-full w-full flex-col items-center justify-center p-6 text-center">
            {vnBgUrl ? (
              <img
                src={vnBgUrl}
                alt=""
                aria-hidden
                className="pointer-events-none absolute inset-0 h-full w-full scale-115 object-cover blur-[28px] brightness-[0.38]"
              />
            ) : (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 blur-2xl opacity-70"
                style={{
                  background: `radial-gradient(circle at 50% 45%, ${palette.glow(0.55)}, #080b12 75%)`,
                }}
              />
            )}
            <div className="relative z-10 flex max-w-xs flex-col items-center gap-3.5 rounded-2xl border border-amber-400/35 bg-[#0c111a]/80 px-6 py-6 backdrop-blur-md shadow-2xl">
              <span className="koma-badge-18 rounded-md px-3 py-1 font-graphic text-xs font-bold tracking-wider">
                18+
              </span>
              <p className="text-sm font-semibold leading-snug text-white">
                {tr(
                  "Сцена содержит материалы для взрослых (18+)",
                  "This scene contains mature content (18+)",
                )}
              </p>
              <p className="text-xs text-white/75">
                {tr(
                  "Нажмите, чтобы снять размытие — при переходе в главу окно больше не побеспокоит.",
                  "Tap to unblur — jumping to the chapter will skip the warning.",
                )}
              </p>
              <Button
                size="sm"
                variant="plate"
                onClick={onRevealAdult}
                className="mt-1 font-bold"
              >
                <Eye className="h-3.5 w-3.5" />
                {tr("Показать сцену", "Reveal scene")}
              </Button>
            </div>
          </div>
        ) : isRanobe ? (
          /* 2B. RANOBE (BOOK PAGE SLIDE — centered serif + smooth fade mask) */
          <div
            className="relative flex h-full w-full flex-col justify-center overflow-hidden px-6 py-6 sm:px-8"
            style={{
              background: `linear-gradient(165deg, rgba(20,25,35,0.96) 0%, rgba(13,17,25,0.99) 100%)`,
            }}
          >
            {/* Subtle book spine accent line */}
            <div
              className="pointer-events-none absolute left-0 top-6 bottom-6 w-[3px] rounded-r-full opacity-75"
              style={{ backgroundColor: palette.border(0.9) }}
            />
            {slide.imageUrl && slide.imageUrl !== slide.coverUrl && (
              <div className="mb-4 max-h-[34%] shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/40">
                <img
                  src={slide.imageUrl}
                  alt={slide.projectTitle}
                  className="h-full w-full object-contain"
                />
              </div>
            )}
            <div
              className={`relative my-auto max-h-full overflow-hidden font-serif text-[#eef1f6] ${
                isStream
                  ? "text-[18px] sm:text-[19px] leading-[1.68]"
                  : "text-[15px] leading-[1.62]"
              } ${needsFadeMask ? "koma-text-fade-bottom pb-4" : ""}`}
            >
              {displayExcerpt ? (
                <div className="space-y-3.5">
                  {displayExcerpt.split(/\n+/).map((para, idx) => (
                    <p key={idx} className="whitespace-pre-wrap">
                      {renderInlineBookText(para)}
                    </p>
                  ))}
                </div>
              ) : (
                <p className="italic text-white/70">
                  {tr(
                    "Отрывок из главы — откройте книгу, чтобы читать целиком.",
                    "Chapter excerpt — open the book to read in full.",
                  )}
                </p>
              )}
            </div>
          </div>
        ) : isVn ? (
          /* 2C. VISUAL NOVEL (blurred cover fallback + character sprite + VN dialogue box) */
          <div className="relative flex h-full w-full flex-col justify-end overflow-hidden bg-[#0a0f18]">
            {vnBgUrl ? (
              <img
                src={vnBgUrl}
                alt={slide.projectTitle}
                className={`absolute inset-0 h-full w-full object-cover transition-transform duration-700 ${
                  hasVisualBg
                    ? "scale-100 brightness-[0.88]"
                    : "scale-110 blur-xl brightness-[0.45]"
                }`}
              />
            ) : (
              <div
                className="absolute inset-0"
                style={{
                  background: `radial-gradient(circle at 50% 32%, ${palette.glow(0.5)}, #0a0f18 76%)`,
                }}
              />
            )}

            {/* Character Sprite Layer */}
            {slide.spriteUrl && (
              <div className="pointer-events-none absolute inset-x-0 bottom-16 top-6 flex items-end justify-center px-6">
                <img
                  src={slide.spriteUrl}
                  alt={slide.speaker || slide.projectTitle}
                  className="max-h-full max-w-[82%] object-contain drop-shadow-[0_14px_30px_rgba(0,0,0,0.75)]"
                />
              </div>
            )}

            {/* Signature VN Dialogue Box inside the scene */}
            <div className="relative z-10 m-3.5 sm:m-4 rounded-2xl border border-white/20 bg-[#0b101a]/88 p-4 backdrop-blur-md shadow-2xl">
              {slide.speaker && (
                <div
                  style={{ backgroundColor: palette.border(0.92) }}
                  className="mb-1.5 inline-flex items-center rounded-md px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-white shadow"
                >
                  {slide.speaker}
                </div>
              )}
              {displayExcerpt ? (
                <p className="line-clamp-4 text-sm sm:text-[15px] leading-relaxed text-white/95">
                  {displayExcerpt}
                </p>
              ) : (
                <p className="text-xs italic text-white/75">
                  {tr(
                    "Интерактивная сцена визуальной новеллы",
                    "Interactive visual novel scene",
                  )}
                </p>
              )}
              {slide.choicePreview && (
                <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200">
                  <GitBranch className="h-3 w-3 shrink-0" />
                  <span className="truncate">{slide.choicePreview}</span>
                </div>
              )}
            </div>
          </div>
        ) : isWebtoon ? (
          /* 2D. WEBTOON / MANHWA (vertical scrollable strip preview) */
          <div className="relative h-full w-full overflow-y-auto bg-[#070a10] koma-no-scrollbar">
            {slide.imageUrl ? (
              <img
                src={slide.imageUrl}
                alt={slide.projectTitle}
                className="w-full min-h-full object-cover object-top"
              />
            ) : (
              <CoverThumbnail
                url={slide.coverUrl}
                thumbhash={slide.thumbhash}
                alt={slide.projectTitle}
                className="h-full w-full"
              />
            )}
          </div>
        ) : isManga ? (
          /* 2E. MANGA / COMIC (object-contain on dark mat so bubbles NEVER crop) */
          <div className="relative flex h-full w-full items-center justify-center bg-[#080b11] p-2">
            {slide.imageUrl ? (
              <img
                src={slide.imageUrl}
                alt={slide.projectTitle}
                className="max-h-full max-w-full object-contain rounded-lg"
              />
            ) : (
              <CoverThumbnail
                url={slide.coverUrl}
                thumbhash={slide.thumbhash}
                alt={slide.projectTitle}
                className="h-full w-full"
              />
            )}
          </div>
        ) : null}

        {/* Mobile Floating Right Action Rail inside card (only in Stream mode `< md`) */}
        {isStream && (
          <div className="md:hidden absolute right-2.5 bottom-3 z-20 flex flex-col items-center gap-2.5">
            <div className="relative">
              <Link to={`/profile/${slide.authorUsername}`}>
                <UserAvatar
                  src={slide.authorAvatarUrl}
                  name={slide.authorName}
                  className="h-10 w-10 rounded-full border-2 border-white/80 shadow-lg"
                />
              </Link>
              <button
                type="button"
                onClick={onToggleFollow}
                aria-label={tr("Подписаться", "Follow")}
                className={`absolute -bottom-1.5 left-1/2 -translate-x-1/2 flex h-5 w-5 items-center justify-center rounded-full text-white shadow cursor-pointer ${
                  isFollowed ? "bg-emerald-500" : "bg-[var(--koma-accent)]"
                }`}
              >
                {isFollowed ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Plus className="h-3 w-3" />
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleLike}
              className="flex flex-col items-center gap-0.5 text-white drop-shadow cursor-pointer"
            >
              <span
                className={`flex h-10 w-10 items-center justify-center rounded-full backdrop-blur-md ${
                  isLiked
                    ? "bg-[var(--koma-accent)] text-white"
                    : "bg-black/55 text-white"
                }`}
              >
                <Heart className={`h-4.5 w-4.5 ${isLiked ? "fill-current" : ""}`} />
              </span>
              <span className="text-[10px] font-bold">{likesCount}</span>
            </button>

            <button
              type="button"
              onClick={onToggleBookmark}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md cursor-pointer"
              aria-label={tr("В библиотеку", "Bookmark")}
            >
              {isBookmarked ? (
                <BookmarkCheck className="h-4.5 w-4.5 text-emerald-400" />
              ) : (
                <Bookmark className="h-4.5 w-4.5" />
              )}
            </button>

            {slide.audioUrl && (
              <button
                type="button"
                onClick={onToggleMute}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md cursor-pointer"
                aria-label={isMuted ? tr("Включить звук", "Unmute") : tr("Выключить звук", "Mute")}
              >
                {isMuted ? (
                  <VolumeX className="h-4.5 w-4.5 text-white/75" />
                ) : (
                  <Volume2 className="h-4.5 w-4.5 text-emerald-400" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onShare}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md cursor-pointer"
              aria-label={tr("Поделиться", "Share")}
            >
              {copiedKey === slide.key ? (
                <Check className="h-4.5 w-4.5 text-emerald-400" />
              ) : (
                <Share2 className="h-4.5 w-4.5" />
              )}
            </button>
          </div>
        )}
      </div>

      {/* 3. CONCISE BOTTOM OVERLAY / FOOTER (NO "Карточка ↗" clutter!) */}
      <div className="relative z-20 shrink-0 border-t border-white/10 bg-gradient-to-t from-[#090d14] via-[#0d131e]/95 to-[#0d131e]/85 px-4 py-3.5 space-y-2.5">
        {slide.authorQuote && (
          <div className="flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2">
            <Link to={`/profile/${slide.authorUsername}`} className="shrink-0 mt-0.5">
              <UserAvatar
                src={slide.authorAvatarUrl}
                name={slide.authorName}
                className="h-6 w-6 rounded-full"
              />
            </Link>
            <p className="text-xs leading-snug text-white/90 line-clamp-2">
              <span className="font-bold text-white">{slide.authorName}: </span>
              {slide.authorQuote}
            </p>
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onOpenMoment(titleUrl)}
              className="block max-w-full truncate text-left font-display text-lg font-bold leading-tight text-white hover:text-[var(--koma-accent-soft)] transition-colors cursor-pointer"
            >
              {slide.projectTitle}
            </button>
            <div className="mt-0.5 flex items-center gap-2 text-xs text-white/75">
              <Link
                to={`/profile/${slide.authorUsername}`}
                className="truncate hover:text-white"
              >
                {slide.authorName}
              </Link>
              <span className="opacity-40">·</span>
              <span className="truncate">{slide.chapterTitle}</span>
            </div>
          </div>

          <Button
            size="sm"
            variant="plate"
            onClick={() => onOpenMoment(targetReadUrl)}
            className="shrink-0 font-bold shadow-md"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>{formatCtaLabel(slide.primaryFormat, tr)}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Author-only conversion stats + compact Grid micro-bar */}
        <div className="flex items-center justify-between gap-2 text-[11px] text-white/70">
          {!isStream ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onToggleLike}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold transition-colors cursor-pointer ${
                  isLiked
                    ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/20 text-white"
                    : "border-white/15 bg-white/5 text-white/80 hover:border-white/35"
                }`}
              >
                <Heart className={`h-3 w-3 ${isLiked ? "fill-current text-rose-400" : ""}`} />
                {likesCount}
              </button>
              <button
                type="button"
                onClick={onToggleBookmark}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold transition-colors cursor-pointer ${
                  isBookmarked
                    ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                    : "border-white/15 bg-white/5 text-white/80 hover:border-white/35"
                }`}
              >
                {isBookmarked ? (
                  <BookmarkCheck className="h-3 w-3" />
                ) : (
                  <Bookmark className="h-3 w-3" />
                )}
                {isBookmarked ? tr("В списке", "Saved") : tr("Буду читать", "Save")}
              </button>
              {slide.kind === "post" && onOpenComments && (
                <button
                  type="button"
                  onClick={onOpenComments}
                  className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 font-semibold text-white/80 hover:border-white/35 cursor-pointer"
                >
                  <MessageSquare className="h-3 w-3" />
                  {slide.commentsCount}
                </button>
              )}
            </div>
          ) : (
            <span className="text-[11px] text-white/55">
              {slide.audioUrl
                ? isMuted
                  ? tr("♪ У сцены есть саундтрек (нажмите динамик)", "♪ Scene has BGM (tap speaker)")
                  : isActive
                    ? tr("♪ Играет саундтрек сцены", "♪ Playing scene soundtrack")
                    : ""
                : ""}
            </span>
          )}

          {slide.isOwner && slide.impressionsCount !== undefined && (
            <span className="inline-flex items-center gap-1 font-mono-tech text-[10px] text-emerald-300">
              <BarChart3 className="h-3 w-3" />
              {slide.impressionsCount} {tr("показов", "views")} →{" "}
              {slide.clicksCount ?? 0} {tr("переходов", "clicks")}
            </span>
          )}
        </div>
      </div>
    </article>
  );

  if (!isStream) {
    return cardBody;
  }

  return (
    <div className="relative flex h-full w-full items-center justify-center gap-4">
      {/* Ambient full-slide dominant glow */}
      <div
        className="pointer-events-none absolute inset-0 -z-10 transition-opacity duration-700"
        style={{
          background: `radial-gradient(ellipse 55% 60% at 50% 50%, ${palette.glow(0.22)}, transparent 74%)`,
        }}
      />

      {cardBody}

      {/* DESKTOP RIGHT TIKTOK ACTION RAIL (adjacent right outside card frame) */}
      <aside className="hidden md:flex flex-col items-center justify-center gap-4 self-center">
        {/* 1. Author Avatar + 1-click Follow `+` */}
        <div className="flex flex-col items-center gap-1">
          <div className="relative">
            <Link
              to={`/profile/${slide.authorUsername}`}
              title={slide.authorName}
              className="block rounded-full p-0.5 transition-transform hover:scale-105"
              style={{
                background: `linear-gradient(135deg, ${palette.border(0.9)}, var(--koma-accent))`,
              }}
            >
              <UserAvatar
                src={slide.authorAvatarUrl}
                name={slide.authorName}
                className="h-12 w-12 rounded-full border-2 border-[#0b1019]"
              />
            </Link>
            <button
              type="button"
              onClick={onToggleFollow}
              title={
                isFollowed
                  ? tr("Вы подписаны на автора", "Following author")
                  : tr("Подписаться на автора", "Follow author")
              }
              className={`absolute -bottom-1.5 left-1/2 -translate-x-1/2 flex h-5.5 w-5.5 items-center justify-center rounded-full border-2 border-[#0b1019] text-white shadow-md transition-transform hover:scale-110 cursor-pointer ${
                isFollowed ? "bg-emerald-500" : "bg-[var(--koma-accent)]"
              }`}
            >
              {isFollowed ? (
                <Check className="h-3 w-3" />
              ) : (
                <Plus className="h-3 w-3 stroke-[2.6]" />
              )}
            </button>
          </div>
          <span className="mt-1 max-w-[68px] truncate text-[11px] font-medium text-[var(--koma-text-muted)]">
            @{slide.authorUsername}
          </span>
        </div>

        {/* 2. Heart (Like with counter) */}
        <button
          type="button"
          onClick={onToggleLike}
          className="group flex flex-col items-center gap-1 cursor-pointer"
          title={tr("Нравится", "Like")}
        >
          <span
            className={`flex h-12 w-12 items-center justify-center rounded-full border transition-all group-hover:scale-105 ${
              isLiked
                ? "border-[var(--koma-accent)] bg-[var(--koma-accent)] text-white shadow-lg"
                : "border-[var(--koma-border-strong)] bg-[var(--koma-surface)] text-[var(--koma-text)] hover:border-[var(--koma-accent)]"
            }`}
          >
            <Heart className={`h-5 w-5 ${isLiked ? "fill-current" : ""}`} />
          </span>
          <span className="font-mono-tech text-xs font-bold text-[var(--koma-text)]">
            {likesCount}
          </span>
        </button>

        {/* 3. Bookmark (Add title to library "Planned" in 1 click) */}
        <button
          type="button"
          onClick={onToggleBookmark}
          className="group flex flex-col items-center gap-1 cursor-pointer"
          title={
            isBookmarked
              ? tr("Добавлено в «Буду читать»", "Saved to library")
              : tr("Добавить в «Буду читать»", "Add to library")
          }
        >
          <span
            className={`flex h-12 w-12 items-center justify-center rounded-full border transition-all group-hover:scale-105 ${
              isBookmarked
                ? "border-emerald-500 bg-emerald-500/20 text-emerald-400"
                : "border-[var(--koma-border-strong)] bg-[var(--koma-surface)] text-[var(--koma-text)] hover:border-[var(--koma-accent)]"
            }`}
          >
            {isBookmarked ? (
              <BookmarkCheck className="h-5 w-5" />
            ) : (
              <Bookmark className="h-5 w-5" />
            )}
          </span>
          <span className="text-[11px] font-medium text-[var(--koma-text-muted)]">
            {isBookmarked ? tr("В списке", "Saved") : tr("В закладки", "Save")}
          </span>
        </button>

        {/* 4. Comments Drawer (for Author-Curated Posts) */}
        {slide.kind === "post" && onOpenComments && (
          <button
            type="button"
            onClick={onOpenComments}
            className="group flex flex-col items-center gap-1 cursor-pointer"
            title={tr("Комментарии", "Comments")}
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] text-[var(--koma-text)] transition-all group-hover:scale-105 group-hover:border-[var(--koma-accent)]">
              <MessageSquare className="h-5 w-5" />
            </span>
            <span className="font-mono-tech text-xs font-bold text-[var(--koma-text)]">
              {slide.commentsCount}
            </span>
          </button>
        )}

        {/* 5. Speaker Mute / Unmute (Scene BGM) */}
        <button
          type="button"
          onClick={onToggleMute}
          disabled={!slide.audioUrl}
          className="group flex flex-col items-center gap-1 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          title={
            !slide.audioUrl
              ? tr("У этой сцены нет музыки", "No BGM attached")
              : isMuted
                ? tr("Включить музыку сцены", "Unmute scene music")
                : tr("Выключить звук", "Mute sound")
          }
        >
          <span
            className={`flex h-12 w-12 items-center justify-center rounded-full border transition-all group-hover:scale-105 ${
              slide.audioUrl && !isMuted
                ? "border-emerald-500 bg-emerald-500/20 text-emerald-400"
                : "border-[var(--koma-border-strong)] bg-[var(--koma-surface)] text-[var(--koma-text)]"
            }`}
          >
            {isMuted || !slide.audioUrl ? (
              <VolumeX className="h-5 w-5" />
            ) : (
              <Volume2 className="h-5 w-5" />
            )}
          </span>
          <span className="text-[11px] font-medium text-[var(--koma-text-muted)]">
            {tr("Звук", "BGM")}
          </span>
        </button>

        {/* 6. Share Direct Link */}
        <button
          type="button"
          onClick={onShare}
          className="group flex flex-col items-center gap-1 cursor-pointer"
          title={tr("Скопировать ссылку на момент", "Copy moment link")}
        >
          <span
            className={`flex h-12 w-12 items-center justify-center rounded-full border transition-all group-hover:scale-105 ${
              copiedKey === slide.key
                ? "border-emerald-500 bg-emerald-500/20 text-emerald-400"
                : "border-[var(--koma-border-strong)] bg-[var(--koma-surface)] text-[var(--koma-text)] hover:border-[var(--koma-accent)]"
            }`}
          >
            {copiedKey === slide.key ? (
              <Check className="h-5 w-5" />
            ) : (
              <Share2 className="h-5 w-5" />
            )}
          </span>
          <span className="text-[11px] font-medium text-[var(--koma-text-muted)]">
            {copiedKey === slide.key
              ? tr("Скопировано", "Copied")
              : tr("Ссылка", "Share")}
          </span>
        </button>

        {/* Desktop Up/Down Stepper */}
        {onStepSlide && (
          <div className="mt-1 flex flex-col gap-1.5 border-t border-[var(--koma-border)] pt-3">
            <button
              type="button"
              disabled={!canStepPrev}
              onClick={() => onStepSlide(-1)}
              aria-label={tr("Предыдущая сцена", "Previous scene")}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text)] hover:border-[var(--koma-accent)] disabled:opacity-25 cursor-pointer"
            >
              <ChevronUp className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={!canStepNext}
              onClick={() => onStepSlide(1)}
              aria-label={tr("Следующая сцена", "Next scene")}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text)] hover:border-[var(--koma-accent)] disabled:opacity-25 cursor-pointer"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}

export function FeedPage() {
  const { t } = useT();
  const { tr } = useStudioLocale();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);

  const [posts, setPosts] = useState<FeedPostDto[]>([]);
  const [frames, setFrames] = useState<FeedFrameDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [format, setFormat] = useState<FormatFilter>("all");
  const [includeAdult, setIncludeAdult] = useState(true);
  // Default to fullscreen TikTok Stream ("Поток")!
  const [layoutMode, setLayoutMode] = useState<FeedLayoutMode>("stream");
  const [revealedSlugsTick, setRevealedSlugsTick] = useState(0);

  // Interactive micro-action states
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [followedAuthors, setFollowedAuthors] = useState<Record<string, boolean>>({});
  const [bookmarkedSlugs, setBookmarkedSlugs] = useState<Record<string, boolean>>({});
  const [frameLikes, setFrameLikes] = useState<
    Record<string, { liked: boolean; count: number }>
  >({});

  // Slide-over Comments Drawer for Author Posts
  const [commentDrawerPostId, setCommentDrawerPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<
    Record<string, FeedPostCommentDto[]>
  >({});
  const [commentDraft, setCommentDraft] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);

  const [pendingGate, setPendingGate] = useState<{
    slug: string;
    title: string;
    ageRating: string;
    warnings: string[];
    targetUrl: string;
  } | null>(null);

  const streamRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      fetchFeedPosts({
        format: format === "all" ? undefined : format,
      }).catch(() => [] as FeedPostDto[]),
      fetchFeedFrames({
        format: format === "all" ? undefined : format,
        hideAdult: !includeAdult,
      }).catch(() => [] as FeedFrameDto[]),
    ])
      .then(([postList, frameList]) => {
        if (!active) return;
        setPosts(
          includeAdult
            ? postList
            : postList.filter((p) => !p.isAdult && p.ageRating !== "18+"),
        );
        setFrames(frameList);
        setActiveIndex(0);
        if (streamRef.current) {
          streamRef.current.scrollTo({ top: 0, behavior: "auto" });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [format, includeAdult]);

  // Merge author-curated posts + rich scene frames into a single TikTok slide deck
  const slides = useMemo<UnifiedSlide[]>(() => {
    const out: UnifiedSlide[] = [];

    for (const p of posts) {
      out.push({
        key: `post-${p.id}`,
        kind: "post",
        postId: p.id,
        projectSlug: p.projectSlug,
        projectTitle: p.projectTitle,
        primaryFormat: p.primaryFormat,
        ageRating: p.ageRating,
        contentWarnings: [],
        isAdult: p.isAdult || p.ageRating === "18+",
        authorUsername: p.authorUsername,
        authorName: p.authorName,
        authorAvatarUrl: p.authorAvatarUrl,
        chapterSlug: p.chapterSlug,
        chapterTitle: p.chapterTitle,
        nodeId: p.nodeId,
        authorQuote: p.authorQuote,
        excerptText: p.excerptText,
        imageUrl: p.previewImageUrl,
        coverUrl: p.coverUrl,
        likesCount: p.likesCount,
        viewerLiked: p.viewerLiked,
        commentsCount: p.commentsCount,
        impressionsCount: p.impressionsCount,
        clicksCount: p.clicksCount,
        isOwner: p.isOwner,
        canDelete: p.canDelete,
      });
    }

    for (const f of frames) {
      // Never show blank VN placeholder scenes
      if (
        f.primaryFormat === "visualNovel" &&
        !f.hookText?.trim() &&
        !f.spriteUrl &&
        !f.choicePreview
      ) {
        continue;
      }
      const likeState = frameLikes[f.projectSlug];
      out.push({
        key: `frame-${f.id}`,
        kind: "frame",
        projectSlug: f.projectSlug,
        projectTitle: f.projectTitle,
        primaryFormat: f.primaryFormat,
        ageRating: f.ageRating,
        contentWarnings: f.contentWarnings,
        isAdult: f.ageRating === "18+",
        authorUsername: f.authorUsername,
        authorName: f.authorName,
        chapterSlug: f.chapterSlug,
        chapterTitle: f.chapterTitle,
        nodeId: f.nodeId,
        excerptText: f.hookText,
        speaker: f.speaker,
        choicePreview: f.choicePreview,
        imageUrl: f.imageUrl || undefined,
        coverUrl: f.coverUrl,
        spriteUrl: f.spriteUrl,
        audioUrl: f.audioUrl,
        thumbhash: f.thumbhash,
        jamBadge: f.jamBadge,
        likesCount: likeState ? likeState.count : f.likesCount,
        viewerLiked: likeState ? likeState.liked : false,
        commentsCount: 0,
      });
    }
    return out;
  }, [posts, frames, frameLikes]);

  // Track active slide via IntersectionObserver in Stream mode
  useEffect(() => {
    if (layoutMode !== "stream" || slides.length === 0) return;
    const container = streamRef.current;
    if (!container) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.55) {
            const idx = Number((entry.target as HTMLElement).dataset.slideIndex);
            if (!Number.isNaN(idx)) {
              setActiveIndex(idx);
            }
          }
        }
      },
      { root: container, threshold: [0.55, 0.8] },
    );

    slideRefs.current.forEach((el) => {
      if (el) observer.observe(el);
    });
    return () => observer.disconnect();
  }, [layoutMode, slides.length]);

  const scrollToSlide = useCallback(
    (nextIdx: number) => {
      const clamped = Math.max(0, Math.min(slides.length - 1, nextIdx));
      const el = slideRefs.current[clamped];
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        setActiveIndex(clamped);
      }
    },
    [slides.length],
  );

  // Keyboard navigation: ArrowUp / ArrowDown / Space in Stream mode
  useEffect(() => {
    if (layoutMode !== "stream" || commentDrawerPostId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowDown" || e.key === " ") {
        e.preventDefault();
        scrollToSlide(activeIndex + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        scrollToSlide(activeIndex - 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [layoutMode, commentDrawerPostId, activeIndex, scrollToSlide]);

  // Smooth BGM playback for active slide when unmuted
  const activeSlide = slides[activeIndex];
  useEffect(() => {
    const audioUrl =
      layoutMode === "stream" && !isMuted ? activeSlide?.audioUrl : null;
    if (!audioUrl) {
      if (bgmAudioRef.current) {
        bgmAudioRef.current.pause();
        bgmAudioRef.current.src = "";
      }
      return;
    }
    if (!bgmAudioRef.current) {
      bgmAudioRef.current = new Audio();
      bgmAudioRef.current.loop = true;
    }
    const audio = bgmAudioRef.current;
    if (audio.src !== new URL(audioUrl, window.location.origin).href) {
      audio.src = audioUrl;
      audio.volume = 0.05;
    }
    audio.play().catch(() => {});
    const fadeTimer = window.setInterval(() => {
      if (audio.volume < 0.42) {
        audio.volume = Math.min(0.45, audio.volume + 0.05);
      } else {
        window.clearInterval(fadeTimer);
      }
    }, 90);
    return () => {
      window.clearInterval(fadeTimer);
    };
  }, [layoutMode, isMuted, activeSlide?.audioUrl]);

  useEffect(() => {
    return () => {
      if (bgmAudioRef.current) {
        bgmAudioRef.current.pause();
        bgmAudioRef.current = null;
      }
    };
  }, []);

  const handleOpenDestination = (slide: UnifiedSlide, targetUrl: string) => {
    if (slide.postId) {
      void trackFeedPostClickApi(slide.postId);
    }
    if (slide.isAdult && !isMatureConfirmedForSlug(slide.projectSlug)) {
      setPendingGate({
        slug: slide.projectSlug,
        title: slide.projectTitle,
        ageRating: "18+",
        warnings: slide.contentWarnings,
        targetUrl,
      });
      return;
    }
    navigate(targetUrl);
  };

  const handleToggleLike = async (slide: UnifiedSlide) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      if (slide.kind === "post" && slide.postId) {
        const res = await toggleFeedPostLikeApi(slide.postId);
        setPosts((prev) =>
          prev.map((p) =>
            p.id === slide.postId
              ? { ...p, viewerLiked: res.liked, likesCount: res.likesCount }
              : p,
          ),
        );
      } else {
        const res = await toggleProjectLike(slide.projectSlug);
        setFrameLikes((prev) => ({
          ...prev,
          [slide.projectSlug]: { liked: res.liked, count: res.likesCount },
        }));
      }
    } catch {
      // ignore
    }
  };

  const handleToggleFollow = async (username: string) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await toggleFollowAuthor(username);
      setFollowedAuthors((prev) => ({ ...prev, [username]: res.isFollowing }));
    } catch {
      // ignore
    }
  };

  const handleToggleBookmark = async (slug: string) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      await updateLibraryShelf(slug, "planned", false);
      setBookmarkedSlugs((prev) => ({ ...prev, [slug]: true }));
    } catch {
      // ignore
    }
  };

  const handleShareSlide = (slide: UnifiedSlide) => {
    const url = `${window.location.origin}/read/${slide.projectSlug}/${slide.chapterSlug}${
      slide.nodeId && slide.nodeId !== "entry"
        ? `?node=${encodeURIComponent(slide.nodeId)}`
        : ""
    }`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedKey(slide.key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === slide.key ? null : curr));
    }, 1800);
  };

  const handleOpenComments = async (postId: string) => {
    setCommentDrawerPostId(postId);
    if (!commentsByPost[postId]) {
      try {
        const list = await fetchFeedPostComments(postId);
        setCommentsByPost((prev) => ({ ...prev, [postId]: list }));
      } catch {
        // ignore
      }
    }
  };

  const handleSendComment = async () => {
    if (!commentDrawerPostId) return;
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    const body = commentDraft.trim();
    if (!body) return;
    setCommentBusy(true);
    try {
      const updated = await createFeedPostCommentApi(commentDrawerPostId, body);
      setCommentsByPost((prev) => ({ ...prev, [commentDrawerPostId]: updated }));
      setPosts((prev) =>
        prev.map((p) =>
          p.id === commentDrawerPostId
            ? { ...p, commentsCount: updated.length }
            : p,
        ),
      );
      setCommentDraft("");
    } catch {
      // ignore
    } finally {
      setCommentBusy(false);
    }
  };

  const handleDeletePost = async (postId: string) => {
    try {
      await deleteFeedPostApi(postId);
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      if (commentDrawerPostId === postId) setCommentDrawerPostId(null);
    } catch {
      // ignore
    }
  };

  const formatOptions: Array<{ key: FormatFilter; label: string }> = [
    { key: "all", label: tr("Все", "All") },
    { key: "lightNovel", label: tr("Ранобэ", "Light Novels") },
    { key: "visualNovel", label: tr("Новеллы", "Visual Novels") },
    { key: "mangaPagedRtl", label: tr("Манга", "Manga") },
    { key: "manhwaScroll", label: tr("Вебтуны", "Webtoons") },
    { key: "hybridComic", label: tr("Комиксы", "Comics") },
  ];

  // Compact 1-row floating filter & mode control bar
  const topControlBar = (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-6 py-2.5">
      <div className="flex items-center gap-1.5 overflow-x-auto koma-no-scrollbar">
        <span className="hidden lg:inline-flex items-center gap-1.5 mr-2 font-display text-lg font-bold tracking-tight text-[var(--koma-text)]">
          {t("feedTitle")}
        </span>
        {formatOptions.map((opt) => (
          <button
            key={opt.key}
            type="button"
            onClick={() => setFormat(opt.key)}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
              format === opt.key
                ? "bg-[var(--koma-accent)] text-[var(--koma-accent-fg)] shadow-xs"
                : "border border-[var(--koma-border)] bg-[var(--koma-surface)]/85 text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setIncludeAdult((v) => !v)}
          className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold cursor-pointer transition-colors ${
            includeAdult
              ? "border-[var(--koma-border)] bg-[var(--koma-surface)]/85 text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              : "border-amber-500/50 bg-amber-500/15 text-amber-300"
          }`}
          title={tr("Показывать или скрывать 18+", "Toggle 18+ content")}
        >
          {includeAdult ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">
            {includeAdult ? "18+" : tr("Без 18+", "No 18+")}
          </span>
        </button>

        <div className="inline-flex rounded-full border border-[var(--koma-border)] bg-[var(--koma-surface)]/85 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setLayoutMode("stream")}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold cursor-pointer transition-colors ${
              layoutMode === "stream"
                ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
            }`}
          >
            <Smartphone className="h-3 w-3" />
            {tr("Поток", "Stream")}
          </button>
          <button
            type="button"
            onClick={() => setLayoutMode("grid")}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold cursor-pointer transition-colors ${
              layoutMode === "grid"
                ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
            }`}
          >
            <LayoutGrid className="h-3 w-3" />
            {tr("Сетка", "Grid")}
          </button>
        </div>

        <Link to="/author" className="hidden sm:inline-flex">
          <Button size="sm" variant="plate" className="h-8 rounded-full px-3 text-[11px]">
            <Send className="h-3 w-3" />
            {tr("В ленту", "Share")}
          </Button>
        </Link>
      </div>
    </div>
  );

  const activeCommentsPost = commentDrawerPostId
    ? posts.find((p) => p.id === commentDrawerPostId) ?? null
    : null;

  return (
    <AppShell
      hideFooter={layoutMode === "stream"}
      noMainPadding={layoutMode === "stream"}
    >
      {layoutMode === "stream" ? (
        /* ==================================================================
           FULLSCREEN TIKTOK / SHORTS STREAM MODE (`100dvh - header`)
           ================================================================== */
        <div
          className="relative flex flex-col overflow-hidden h-[calc(100dvh-56px-56px)] xl:h-[calc(100dvh-56px)]"
          data-revealed-tick={revealedSlugsTick}
        >
          {/* Floating translucent 1-line top bar */}
          <div className="relative z-30 shrink-0 border-b border-[var(--koma-border)]/60 bg-[var(--koma-bg)]/75 backdrop-blur-md">
            <div className="mx-auto max-w-[1400px]">{topControlBar}</div>
          </div>

          {loading ? (
            <div className="flex flex-1 items-center justify-center p-6">
              <div className="h-[84%] w-full max-w-[520px] rounded-3xl koma-skeleton border border-[var(--koma-border)]" />
            </div>
          ) : slides.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
              <Sparkles className="h-8 w-8 text-[var(--koma-accent)]" />
              <div className="font-display text-2xl font-bold">
                {tr("В этом фильтре пока пусто", "No scenes in this filter yet")}
              </div>
              <p className="max-w-md text-xs text-[var(--koma-text-muted)]">
                {tr(
                  "Выберите другой формат или поделитесь первым отрывком прямо из Студии автора.",
                  "Pick another format or share your first excerpt directly from Author Studio.",
                )}
              </p>
              <Button size="sm" variant="plate" onClick={() => setFormat("all")}>
                {tr("Показать все форматы", "Show all formats")}
              </Button>
            </div>
          ) : (
            <div
              ref={streamRef}
              className="relative flex-1 snap-y snap-mandatory overflow-y-scroll koma-no-scrollbar"
            >
              {slides.map((slide, idx) => {
                const isAdultHidden =
                  slide.isAdult && !isMatureConfirmedForSlug(slide.projectSlug);
                return (
                  <div
                    key={slide.key}
                    data-slide-index={idx}
                    ref={(el) => {
                      slideRefs.current[idx] = el;
                    }}
                    className="snap-start h-full w-full shrink-0 flex items-center justify-center px-3 sm:px-6"
                  >
                    <SlideStageCard
                      slide={slide}
                      isStream
                      isActive={idx === activeIndex}
                      isAdultHidden={isAdultHidden}
                      isLiked={slide.viewerLiked}
                      likesCount={slide.likesCount}
                      isBookmarked={Boolean(bookmarkedSlugs[slide.projectSlug])}
                      isFollowed={Boolean(followedAuthors[slide.authorUsername])}
                      isMuted={isMuted}
                      copiedKey={copiedKey}
                      onRevealAdult={() => {
                        recordMatureConfirmation(slide.projectSlug, false);
                        setRevealedSlugsTick((v) => v + 1);
                      }}
                      onToggleLike={() => handleToggleLike(slide)}
                      onToggleBookmark={() => handleToggleBookmark(slide.projectSlug)}
                      onToggleFollow={() => handleToggleFollow(slide.authorUsername)}
                      onToggleMute={() => setIsMuted((m) => !m)}
                      onShare={() => handleShareSlide(slide)}
                      onOpenComments={
                        slide.postId
                          ? () => handleOpenComments(slide.postId!)
                          : undefined
                      }
                      onOpenMoment={(url) => handleOpenDestination(slide, url)}
                      onDeletePost={
                        slide.postId && slide.canDelete
                          ? () => handleDeletePost(slide.postId!)
                          : undefined
                      }
                      onStepSlide={(dir) => scrollToSlide(idx + dir)}
                      canStepPrev={idx > 0}
                      canStepNext={idx + 1 < slides.length}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* Subtle keyboard hint & slide counter */}
          {slides.length > 1 && (
            <div className="pointer-events-none hidden lg:flex fixed bottom-4 left-6 z-20 items-center gap-2 rounded-full border border-[var(--koma-border)] bg-[var(--koma-surface)]/80 px-3 py-1 text-[11px] text-[var(--koma-text-muted)] backdrop-blur-md">
              <span className="font-mono-tech font-bold text-[var(--koma-text)]">
                {activeIndex + 1} / {slides.length}
              </span>
              <span>·</span>
              <span>{tr("↑ ↓ или Space для листания", "↑ ↓ or Space to scroll")}</span>
            </div>
          )}
        </div>
      ) : (
        /* ==================================================================
           SECONDARY 3-COLUMN GRID OVERVIEW CATALOG ("Сетка")
           ================================================================== */
        <div
          className="mx-auto max-w-[1400px] px-4 py-6 sm:px-8 space-y-6"
          data-revealed-tick={revealedSlugsTick}
        >
          <div className="rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)]/75 backdrop-blur-md">
            {topControlBar}
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div
                  key={i}
                  className="h-[480px] rounded-2xl koma-skeleton border border-[var(--koma-border)]"
                />
              ))}
            </div>
          ) : slides.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-12 text-center space-y-3">
              <div className="font-display text-2xl font-bold">
                {tr("Пока нет сцен в этом фильтре", "No scenes in this filter yet")}
              </div>
              <Button size="sm" variant="plate" onClick={() => setFormat("all")}>
                {tr("Сбросить фильтр", "Reset filter")}
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
              {slides.map((slide) => {
                const isAdultHidden =
                  slide.isAdult && !isMatureConfirmedForSlug(slide.projectSlug);
                return (
                  <SlideStageCard
                    key={slide.key}
                    slide={slide}
                    isStream={false}
                    isActive={false}
                    isAdultHidden={isAdultHidden}
                    isLiked={slide.viewerLiked}
                    likesCount={slide.likesCount}
                    isBookmarked={Boolean(bookmarkedSlugs[slide.projectSlug])}
                    isFollowed={Boolean(followedAuthors[slide.authorUsername])}
                    isMuted={isMuted}
                    copiedKey={copiedKey}
                    onRevealAdult={() => {
                      recordMatureConfirmation(slide.projectSlug, false);
                      setRevealedSlugsTick((v) => v + 1);
                    }}
                    onToggleLike={() => handleToggleLike(slide)}
                    onToggleBookmark={() => handleToggleBookmark(slide.projectSlug)}
                    onToggleFollow={() => handleToggleFollow(slide.authorUsername)}
                    onToggleMute={() => setIsMuted((m) => !m)}
                    onShare={() => handleShareSlide(slide)}
                    onOpenComments={
                      slide.postId
                        ? () => handleOpenComments(slide.postId!)
                        : undefined
                    }
                    onOpenMoment={(url) => handleOpenDestination(slide, url)}
                    onDeletePost={
                      slide.postId && slide.canDelete
                        ? () => handleDeletePost(slide.postId!)
                        : undefined
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Slide-Over Comments Drawer (for Author Posts) */}
      {commentDrawerPostId && activeCommentsPost && (
        <div
          onClick={() => setCommentDrawerPostId(null)}
          className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col border-l border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-[var(--koma-border)] pb-3">
              <div className="min-w-0">
                <div className="truncate font-display text-lg font-bold">
                  {activeCommentsPost.projectTitle}
                </div>
                <div className="text-xs text-[var(--koma-text-muted)]">
                  {tr("Комментарии к отрывку", "Excerpt comments")} (
                  {activeCommentsPost.commentsCount})
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCommentDrawerPostId(null)}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--koma-border)] hover:border-[var(--koma-accent)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-2.5">
              {(commentsByPost[commentDrawerPostId] ?? []).length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--koma-text-muted)]">
                  {tr(
                    "Пока нет комментариев — напишите первым!",
                    "No comments yet — be the first!",
                  )}
                </p>
              ) : (
                (commentsByPost[commentDrawerPostId] ?? []).map((c) => (
                  <div
                    key={c.id}
                    className="flex items-start gap-2.5 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)]/80 p-3 text-xs"
                  >
                    <UserAvatar
                      src={c.avatarUrl}
                      name={c.displayName}
                      className="h-7 w-7 rounded-full shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="font-bold text-[var(--koma-text)]">
                        {c.displayName}
                      </span>
                      <p className="mt-0.5 leading-relaxed text-[var(--koma-text)]/90">
                        {c.body}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center gap-2 border-t border-[var(--koma-border)] pt-3">
              <input
                type="text"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleSendComment();
                  }
                }}
                placeholder={tr("Написать комментарий...", "Write a comment...")}
                className="h-9 flex-1 rounded-full border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3.5 text-xs focus:border-[var(--koma-accent)] focus:outline-none"
              />
              <Button
                size="sm"
                variant="primary"
                disabled={commentBusy || !commentDraft.trim()}
                onClick={() => void handleSendComment()}
              >
                <Send className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      )}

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
