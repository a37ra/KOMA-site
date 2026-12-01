import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpDown,
  Heart,
  HeartCrack,
  MessageSquare,
  Reply,
  ScrollText,
  ShieldCheck,
  Trash2,
  User,
} from "lucide-react";
import {
  fetchComments,
  postComment,
  removeComment,
  voteCommentApi,
} from "@/lib/api";
import { useStudioLocale } from "@/lib/studioI18n";
import { useAuthStore } from "@/store/authStore";
import {
  CommentFormattingToolbar,
  FormattedCommentText,
  handleTelegramFormatKeyDown,
  hasTelegramFormatting,
} from "@/components/FormattedCommentText";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import type { ChapterSummary, CommentDto, SceneNode } from "@/types/koma";

export type CommentSortMode = "newest" | "popular" | "oldest";

export function CommentVoteBar({
  comment,
  onVote,
}: {
  comment: CommentDto;
  onVote: (commentId: string, vote: 1 | -1) => void;
}) {
  const { tr } = useStudioLocale();
  const liked = comment.viewerVote === 1;
  const disliked = comment.viewerVote === -1;
  const likes = comment.likesCount ?? 0;
  const dislikes = comment.dislikesCount ?? 0;

  return (
    <div className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => onVote(comment.id, 1)}
        title={tr("Нравится (зелёное сердце)", "Like (green heart)")}
        className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold transition-all active:scale-90 cursor-pointer ${
          liked
            ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.22)]"
            : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:border-emerald-500/50 hover:text-emerald-400"
        }`}
      >
        <Heart
          className={`h-3.5 w-3.5 transition-transform ${
            liked
              ? "fill-emerald-400 text-emerald-400 scale-110"
              : "text-emerald-400/85"
          }`}
        />
        <span className="font-mono-tech">{likes}</span>
      </button>

      <button
        type="button"
        onClick={() => onVote(comment.id, -1)}
        title={tr("Не нравится (разбитое сердце)", "Dislike (broken heart)")}
        className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold transition-all active:scale-90 cursor-pointer ${
          disliked
            ? "border-rose-500/60 bg-rose-500/20 text-rose-300 shadow-[0_0_12px_rgba(244,63,94,0.22)]"
            : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:border-rose-500/50 hover:text-rose-400"
        }`}
      >
        <HeartCrack
          className={`h-3.5 w-3.5 transition-transform ${
            disliked ? "text-rose-400 scale-110" : "text-rose-400/85"
          }`}
        />
        <span className="font-mono-tech">{dislikes}</span>
      </button>
    </div>
  );
}

export function CommentRulesModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { tr } = useStudioLocale();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--koma-accent)]" />
            {tr("Правила комментариев KOMA", "KOMA Comment Guidelines")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Соблюдайте эти простые правила, чтобы обсуждение оставалось комфортным и безопасным для всех читателей и авторов.",
              "Follow these guidelines to keep discussions welcoming and spoiler-safe for both readers and creators.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs leading-relaxed">
          <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 space-y-1">
            <div className="font-bold text-[var(--koma-text)]">
              1. {tr("Прячьте спойлеры под ||блюр||", "Hide spoilers inside ||blur||")}
            </div>
            <p className="text-[var(--koma-text-muted)]">
              {tr(
                "Любые сюжетные повороты, концовки и развязки оборачивайте в двойные палочки: ||вот так|| (или выделите текст и нажмите кнопку «Спойлер»). Открытые спойлеры удаляются модерацией.",
                "Wrap plot twists, character fates, and endings inside double pipes: ||like this|| (or highlight text and click 'Spoiler'). Unmarked spoilers are removed.",
              )}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 space-y-1">
            <div className="font-bold text-[var(--koma-text)]">
              2.{" "}
              {tr(
                "Конструктив вместо оскорблений и травли",
                "Constructive critique, zero harassment",
              )}
            </div>
            <p className="text-[var(--koma-text-muted)]">
              {tr(
                "Спорить о поступках героев и разбирать сценарий можно и нужно, но переходы на личности автора, художников или других читателей, травля и дискриминация строго запрещены.",
                "Debating characters and plot is welcome, but personal attacks against creators or fellow readers, harassment, and hate speech are strictly prohibited.",
              )}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 space-y-1">
            <div className="font-bold text-[var(--koma-text)]">
              3.{" "}
              {tr(
                "Честные оценки: зелёное и разбитое сердце",
                "Fair votes: green heart & broken heart",
              )}
            </div>
            <p className="text-[var(--koma-text-muted)]">
              {tr(
                "Поддерживайте интересные теории и отзывы зелёным сердечком, а оффтоп отмечайте разбитым красным сердечком. Накрутка оценок с твинков блокируется.",
                "Support insightful reviews with a green heart and flag low-effort off-topic posts with a red broken heart. Vote manipulation via alt accounts is banned.",
              )}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 space-y-1">
            <div className="font-bold text-[var(--koma-text)]">
              4.{" "}
              {tr(
                "Без спама, стороннего пиара и политики",
                "No spam, self-promo links, or politics",
              )}
            </div>
            <p className="text-[var(--koma-text-muted)]">
              {tr(
                "Запрещены фишинговые и рекламные ссылки, флуд однотипными сообщениями, капс-спам и политические провокации. Модерация ведётся куратором @kokoma.",
                "Spam, external promo/phishing links, flood, and political flamewars are removed by @kokoma moderation.",
              )}
            </p>
          </div>

          <div className="flex items-center justify-between pt-1">
            <Link
              to="/help?topic=rules"
              onClick={() => onOpenChange(false)}
              className="text-xs font-semibold text-[var(--koma-accent)] hover:underline"
            >
              {tr("Полный кодекс сообщества KOMA →", "Full KOMA Community Code →")}
            </Link>
            <Button size="sm" variant="plate" onClick={() => onOpenChange(false)}>
              {tr("Понятно", "Got it")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface CommentsSectionProps {
  projectSlug: string;
  chapters: ChapterSummary[];
  endingNodes: SceneNode[];
  canManageProject: boolean;
  embeddedInCard?: boolean;
  onCountChange?: (count: number) => void;
}

export function CommentsSection({
  projectSlug,
  chapters,
  endingNodes,
  canManageProject,
  embeddedInCard = false,
  onCountChange,
}: CommentsSectionProps) {
  const { isEn, tr } = useStudioLocale();
  const user = useAuthStore((s) => s.user);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);

  const [comments, setComments] = useState<CommentDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [chapterFilter, setChapterFilter] = useState<string>("all");
  const [branchFilter, setBranchFilter] = useState<string>("all");
  const [sortMode, setSortMode] = useState<CommentSortMode>("newest");
  const [rulesOpen, setRulesOpen] = useState(false);

  const [body, setBody] = useState("");
  const [targetChapter, setTargetChapter] = useState<string>(
    chapters[0]?.slug ?? "",
  );
  const [targetBranchId, setTargetBranchId] = useState<string>("");
  const [replyTo, setReplyTo] = useState<CommentDto | null>(null);
  const [posting, setPosting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchComments(projectSlug, {
      chapter: chapterFilter !== "all" ? chapterFilter : undefined,
      branch: branchFilter !== "all" ? branchFilter : undefined,
    })
      .then((list) => {
        if (!cancelled) {
          setComments(list);
          if (chapterFilter === "all" && branchFilter === "all") {
            onCountChange?.(list.length);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectSlug, chapterFilter, branchFilter, onCountChange]);

  const rootComments = useMemo(() => {
    const roots = comments.filter((c) => !c.parentId);
    const copy = [...roots];
    if (sortMode === "popular") {
      copy.sort((a, b) => {
        const scoreA = (a.likesCount ?? 0) * 2 - (a.dislikesCount ?? 0);
        const scoreB = (b.likesCount ?? 0) * 2 - (b.dislikesCount ?? 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      });
    } else if (sortMode === "oldest") {
      copy.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    } else {
      copy.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    }
    return copy;
  }, [comments, sortMode]);

  const repliesByParent = useMemo(() => {
    const map = new Map<string, CommentDto[]>();
    for (const c of comments) {
      if (!c.parentId) continue;
      const arr = map.get(c.parentId) ?? [];
      arr.push(c);
      map.set(c.parentId, arr);
    }
    for (const arr of map.values()) {
      arr.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    }
    return map;
  }, [comments]);

  const handleVote = async (commentId: string, vote: 1 | -1) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    setComments((prev) =>
      prev.map((c) => {
        if (c.id !== commentId) return c;
        const cur = c.viewerVote ?? 0;
        const nextVote = cur === vote ? 0 : vote;
        const nextLikes =
          (c.likesCount ?? 0) +
          (nextVote === 1 ? 1 : 0) -
          (cur === 1 ? 1 : 0);
        const nextDislikes =
          (c.dislikesCount ?? 0) +
          (nextVote === -1 ? 1 : 0) -
          (cur === -1 ? 1 : 0);
        return {
          ...c,
          likesCount: Math.max(0, nextLikes),
          dislikesCount: Math.max(0, nextDislikes),
          viewerVote: nextVote,
        };
      }),
    );

    try {
      const res = await voteCommentApi(commentId, vote);
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId
            ? {
                ...c,
                likesCount: res.likesCount,
                dislikesCount: res.dislikesCount,
                viewerVote: res.viewerVote,
              }
            : c,
        ),
      );
    } catch {
      // revert silently on network failure by refetching if needed
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!body.trim()) return;
    setPosting(true);
    try {
      const selectedEnding = endingNodes.find((n) => n.id === targetBranchId);
      const created = await postComment(projectSlug, {
        body: body.trim(),
        isSpoiler: false,
        chapterSlug: targetChapter || undefined,
        branchNodeId: selectedEnding?.id,
        branchLabel: selectedEnding?.title,
        parentId: replyTo?.id,
      });
      setComments((prev) => {
        const next = [created, ...prev];
        if (chapterFilter === "all" && branchFilter === "all") {
          onCountChange?.(next.length);
        }
        return next;
      });
      setBody("");
      setReplyTo(null);
    } finally {
      setPosting(false);
    }
  };

  const handleDelete = async (id: string) => {
    await removeComment(projectSlug, id);
    setComments((prev) => {
      const next = prev.filter((c) => c.id !== id && c.parentId !== id);
      if (chapterFilter === "all" && branchFilter === "all") {
        onCountChange?.(next.length);
      }
      return next;
    });
  };

  const renderCommentCard = (c: CommentDto, isReply = false) => {
    const canDelete =
      user && (user.id === c.userId || user.isAdmin || canManageProject);

    return (
      <div
        key={c.id}
        className={`rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3.5 text-xs space-y-2.5 transition-colors hover:border-[var(--koma-border-strong)] ${
          isReply ? "ml-4 sm:ml-6 mt-2 border-l-2 border-l-[var(--koma-accent)]" : ""
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/profile/${c.username}`}
              className="inline-flex items-center gap-1.5 font-bold hover:text-[var(--koma-accent)]"
            >
              {c.avatarUrl ? (
                <img
                  src={c.avatarUrl}
                  alt={c.displayName}
                  className="h-5 w-5 rounded-full object-cover"
                />
              ) : (
                <User className="h-3.5 w-3.5 text-[var(--koma-text-muted)]" />
              )}
              <span>{c.displayName}</span>
              <span className="font-mono-tech text-[10px] font-normal text-[var(--koma-text-muted)]">
                @{c.username}
              </span>
            </Link>

            {c.isProjectAuthor && (
              <span className="rounded bg-[var(--koma-accent)] px-1.5 py-0.2 font-mono-tech text-[9px] font-bold uppercase text-white">
                {tr("АВТОР", "CREATOR")}
              </span>
            )}

            {c.branchLabel && (
              <span className="rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-1.5 py-0.2 text-[10px] text-[var(--koma-accent-soft)]">
                {tr(`Ветка: ${c.branchLabel}`, `Branch: ${c.branchLabel}`)}
              </span>
            )}

            <span className="text-[10px] text-[var(--koma-text-muted)]">
              {new Date(c.createdAt).toLocaleDateString(isEn ? "en-US" : "ru-RU", {
                day: "2-digit",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </div>

          <CommentVoteBar comment={c} onVote={handleVote} />
        </div>

        <FormattedCommentText
          text={c.body}
          legacyWholeSpoiler={c.isSpoiler}
          className="text-xs sm:text-sm text-[var(--koma-text)]"
        />

        <div className="flex items-center gap-3 text-[11px] text-[var(--koma-text-muted)] pt-0.5">
          {!isReply && (
            <button
              type="button"
              onClick={() => {
                setReplyTo(c);
                textareaRef.current?.focus();
              }}
              className="inline-flex items-center gap-1 font-medium hover:text-[var(--koma-text)] cursor-pointer"
            >
              <Reply className="h-3 w-3" />
              {tr("ответить", "reply")}
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              onClick={() => handleDelete(c.id)}
              className="inline-flex items-center gap-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
              title={tr("Удалить комментарий", "Delete comment")}
            >
              <Trash2 className="h-3 w-3" />
              <span>{tr("удалить", "delete")}</span>
            </button>
          )}
        </div>

        {(repliesByParent.get(c.id) ?? []).map((rep) =>
          renderCommentCard(rep, true),
        )}
      </div>
    );
  };

  return (
    <section
      className={
        embeddedInCard
          ? "space-y-4"
          : "border-t border-[var(--koma-border)] pt-8 space-y-5"
      }
    >
      {/* Top Bar: Sort + Chapter/Branch Filter Left | ПРАВИЛА Button Right */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-display text-lg sm:text-xl font-bold pr-1">
            <MessageSquare className="h-4 w-4 text-[var(--koma-accent)]" />
            {tr("Обсуждение", "Discussion")} ({comments.length})
          </span>

          <div className="relative inline-flex items-center">
            <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--koma-text-muted)]" />
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as CommentSortMode)}
              aria-label={tr("Сортировка комментариев", "Sort comments")}
              className="h-8 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] pl-7 pr-3 text-xs font-semibold cursor-pointer focus:border-[var(--koma-accent)] focus:outline-none"
            >
              <option value="newest">{tr("Новые", "Newest")}</option>
              <option value="popular">{tr("Популярные", "Popular")}</option>
              <option value="oldest">{tr("Старые", "Oldest")}</option>
            </select>
          </div>

          {chapters.length > 1 && (
            <select
              value={chapterFilter}
              onChange={(e) => setChapterFilter(e.target.value)}
              className="h-8 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs"
            >
              <option value="all">{tr("Все главы", "All Chapters")}</option>
              {chapters.map((ch) => (
                <option key={ch.id} value={ch.slug}>
                  {ch.title}
                </option>
              ))}
            </select>
          )}

          {endingNodes.length > 1 && (
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="h-8 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs"
            >
              <option value="all">
                {tr("Все ветки и финалы", "All Branches & Endings")}
              </option>
              {endingNodes.map((en) => (
                <option key={en.id} value={en.id}>
                  {tr(`Обсуждение: ${en.title}`, `Ending: ${en.title}`)}
                </option>
              ))}
            </select>
          )}
        </div>

        <button
          type="button"
          onClick={() => setRulesOpen(true)}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-3 text-[11px] font-bold uppercase tracking-wider text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)] transition-colors cursor-pointer"
        >
          <ScrollText className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
          <span>{tr("ПРАВИЛА", "RULES")}</span>
        </button>
      </div>

      {/* Compose Form with Telegram-Style Rich Formatting */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] p-3.5 sm:p-4 space-y-3 text-xs"
      >
        {replyTo && (
          <div className="flex items-center justify-between rounded-md bg-[var(--koma-surface)] px-2.5 py-1.5 text-[11px]">
            <span>
              {tr("Ответ пользователю", "Replying to")}{" "}
              <strong>@{replyTo.username}</strong>
            </span>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="text-rose-400 cursor-pointer"
            >
              {tr("Отменить", "Cancel")}
            </button>
          </div>
        )}

        <CommentFormattingToolbar
          inputRef={textareaRef}
          value={body}
          onChange={setBody}
        />

        <textarea
          ref={textareaRef}
          rows={3}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => handleTelegramFormatKeyDown(e, body, isEn, setBody)}
          placeholder={
            user
              ? tr(
                  "Написать комментарий... Поддерживается *курсив*, **жирный** и ||спойлер||",
                  "Write a comment... Supports *italic*, **bold**, and ||spoiler||",
                )
              : tr(
                  "Войдите в аккаунт, чтобы оставить комментарий...",
                  "Sign in to leave a comment...",
                )
          }
          className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] p-2.5 text-xs leading-relaxed focus:outline-none focus:border-[var(--koma-accent)]"
        />

        {hasTelegramFormatting(body) && (
          <div className="rounded-lg border border-dashed border-[var(--koma-border-strong)] bg-[var(--koma-surface)]/70 px-3 py-2 space-y-1">
            <div className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--koma-text-muted)]">
              {tr(
                "Предпросмотр (нажмите на спойлер для проверки):",
                "Preview (tap spoiler to test):",
              )}
            </div>
            <FormattedCommentText
              text={body}
              className="text-xs text-[var(--koma-text)]"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {endingNodes.length > 0 && (
              <select
                value={targetBranchId}
                onChange={(e) => setTargetBranchId(e.target.value)}
                className="h-8 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 text-[11px]"
              >
                <option value="">
                  {tr("Общее обсуждение", "General Discussion")}
                </option>
                {endingNodes.map((en) => (
                  <option key={en.id} value={en.id}>
                    {tr(`К ветке: ${en.title}`, `Branch: ${en.title}`)}
                  </option>
                ))}
              </select>
            )}

            {chapters.length > 1 && (
              <select
                value={targetChapter}
                onChange={(e) => setTargetChapter(e.target.value)}
                className="h-8 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 text-[11px]"
              >
                {chapters.map((ch) => (
                  <option key={ch.id} value={ch.slug}>
                    {ch.title}
                  </option>
                ))}
              </select>
            )}
          </div>

          {user ? (
            <Button
              type="submit"
              variant="plate"
              size="sm"
              disabled={posting}
              className="ml-auto"
            >
              {posting
                ? tr("Публикация...", "Posting...")
                : tr("Отправить", "Post Comment")}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setAuthModalOpen(true)}
              className="ml-auto"
            >
              {tr("Войти для комментирования", "Sign In to Comment")}
            </Button>
          )}
        </div>
      </form>

      {/* Comment List */}
      {loading ? (
        <div className="h-28 rounded-lg koma-skeleton border border-[var(--koma-border)]" />
      ) : rootComments.length === 0 ? (
        <p className="py-6 text-center text-xs text-[var(--koma-text-muted)]">
          {tr(
            "Пока нет комментариев в этой ветке. Станьте первым!",
            "No comments in this thread yet. Be the first to share your thoughts!",
          )}
        </p>
      ) : (
        <div className="space-y-3">
          {rootComments.map((c) => renderCommentCard(c))}
        </div>
      )}

      <CommentRulesModal open={rulesOpen} onOpenChange={setRulesOpen} />
    </section>
  );
}
