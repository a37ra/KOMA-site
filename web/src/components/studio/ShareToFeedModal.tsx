import { useEffect, useState } from "react";
import { Loader2, Send, Sparkles } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { createFeedPostApi } from "@/lib/api";
import { useStudioLocale } from "@/lib/studioI18n";
import type { RenderMode } from "@/types/koma";

interface ShareToFeedModalProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  projectSlug: string;
  projectTitle: string;
  isPublished: boolean;
  primaryFormat: RenderMode;
  ageRating: string;
  chapterSlug: string;
  chapterTitle: string;
  nodeId: string;
  defaultExcerpt: string;
  defaultImageUrl?: string | null;
  onPublished?: () => void;
}

export function ShareToFeedModal({
  open,
  onOpenChange,
  projectSlug,
  projectTitle,
  isPublished,
  primaryFormat,
  ageRating,
  chapterSlug,
  chapterTitle,
  nodeId,
  defaultExcerpt,
  defaultImageUrl,
  onPublished,
}: ShareToFeedModalProps) {
  const { tr } = useStudioLocale();
  const [authorQuote, setAuthorQuote] = useState("");
  const [excerptText, setExcerptText] = useState(defaultExcerpt);
  const [isAdult, setIsAdult] = useState(ageRating === "18+");
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setExcerptText(defaultExcerpt.slice(0, 420));
      setIsAdult(ageRating === "18+");
      setErrorMsg(null);
      setDoneMsg(null);
    }
  }, [open, defaultExcerpt, ageRating]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPublished) {
      setErrorMsg(
        tr(
          "Сначала опубликуйте хотя бы одну главу, чтобы читатели из ленты могли открыть произведение.",
          "Publish at least one chapter first so readers from the Feed can open your work.",
        ),
      );
      return;
    }
    setSending(true);
    setErrorMsg(null);
    try {
      await createFeedPostApi({
        projectSlug,
        chapterSlug,
        chapterTitle,
        nodeId,
        authorQuote: authorQuote.trim().slice(0, 200),
        excerptText: excerptText.trim().slice(0, 420),
        previewImageUrl: defaultImageUrl ?? null,
        isAdult,
      });
      setDoneMsg(
        tr(
          "Отрывок опубликован в «Ленте сцен и отрывков»! Под постом будут видны показы и переходы к чтению.",
          "Excerpt published to the Feed! Impressions and read click-throughs will appear under your post.",
        ),
      );
      setAuthorQuote("");
      onPublished?.();
      window.setTimeout(() => onOpenChange(false), 1200);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tr("Не удалось отправить отрывок в ленту.", "Failed to publish feed post."),
      );
    } finally {
      setSending(false);
    }
  };

  const isLightNovel = primaryFormat === "lightNovel";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--koma-accent)]" />
            {tr("Отправить отрывок в ленту", "Share Excerpt to Feed")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              `Продвигайте «${projectTitle}» в ленте для читателей: добавьте короткую подводку и фрагмент сцены или текста. Антиспам-лимит: до 2 постов от тайтла в сутки.`,
              `Promote “${projectTitle}” in the discovery Feed with a short author note and snippet. Anti-spam limit: up to 2 posts per title per 24h.`,
            )}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="mt-2 space-y-3.5 text-xs">
          {/* Author Intro Quote (<= 200 chars) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-[var(--koma-text)]">
                {tr(
                  "Живая подводка автора (необязательно)",
                  "Author intro note (optional)",
                )}
              </label>
              <span
                className={`font-mono-tech text-[10px] ${
                  authorQuote.length > 180
                    ? "text-amber-400"
                    : "text-[var(--koma-text-muted)]"
                }`}
              >
                {authorQuote.length}/200
              </span>
            </div>
            <input
              type="text"
              maxLength={200}
              value={authorQuote}
              onChange={(e) => setAuthorQuote(e.target.value.slice(0, 200))}
              placeholder={tr(
                "Например: «Сцена, ради которой я вообще затеял этот том»",
                "e.g. “The exact scene I started this entire volume for”",
              )}
              className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 text-xs focus:border-[var(--koma-accent)] focus:outline-none"
            />
          </div>

          {/* Native Preview Image (Manga/Webtoon/VN/Illustration) */}
          {defaultImageUrl && (
            <div className="overflow-hidden rounded-xl border border-[var(--koma-border)] bg-black/20">
              <img
                src={defaultImageUrl}
                alt="Preview"
                className="max-h-48 w-full object-contain"
              />
            </div>
          )}

          {/* Excerpt Text (Book Snippet / VN Dialogue / Optional Caption) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="font-semibold text-[var(--koma-text)]">
                {isLightNovel
                  ? tr("Тизер-отрывок из главы", "Book teaser excerpt")
                  : tr("Цитата / реплика из сцены (необязательно)", "Scene quote / line (optional)")}
              </label>
              <span className="font-mono-tech text-[10px] text-[var(--koma-text-muted)]">
                {excerptText.length}/420
              </span>
            </div>
            <textarea
              rows={isLightNovel ? 5 : 3}
              maxLength={420}
              value={excerptText}
              onChange={(e) => setExcerptText(e.target.value.slice(0, 420))}
              placeholder={
                isLightNovel
                  ? tr(
                      "Вставьте яркий диалог или абзац (до 420 знаков)...",
                      "Paste a compelling dialogue or paragraph (up to 420 chars)...",
                    )
                  : tr(
                      "Яркая реплика из кадра или короткий тизер...",
                      "Key dialogue line or short teaser...",
                    )
              }
              style={
                isLightNovel
                  ? { fontFamily: "'Georgia', 'Cambria', serif" }
                  : undefined
              }
              className="w-full resize-y rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 text-xs leading-relaxed focus:border-[var(--koma-accent)] focus:outline-none"
            />
          </div>

          <label className="flex items-center justify-between gap-2 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 cursor-pointer">
            <span className="font-semibold text-[11px]">
              {tr(
                "Отрывок 18+ (поставить плашку 18+ и блюр в ленте)",
                "18+ Excerpt (apply 18+ badge & blur in Feed)",
              )}
            </span>
            <input
              type="checkbox"
              checked={isAdult}
              onChange={(e) => setIsAdult(e.target.checked)}
              className="h-4 w-4 accent-rose-500"
            />
          </label>

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-300">
              {errorMsg}
            </div>
          )}
          {doneMsg && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-emerald-300">
              {doneMsg}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              {tr("Отмена", "Cancel")}
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="plate"
              disabled={sending || (!excerptText.trim() && !defaultImageUrl)}
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              {tr("Опубликовать в ленту", "Publish to Feed")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
