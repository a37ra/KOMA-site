import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Flag,
  LifeBuoy,
  MessageSquareText,
  Send,
  ShieldAlert,
} from "lucide-react";
import {
  fetchMySupportTickets,
  submitSupportTicket,
  submitTitleReport,
} from "@/lib/api";
import { formatContentWarning } from "@/lib/genresAndDuration";
import { useStudioLocale } from "@/lib/studioI18n";
import { useAuthStore } from "@/store/authStore";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import type { SupportTicketDto } from "@/types/koma";

const DONT_ASK_18PLUS_KEY = "koma-18plus-dont-ask-v1";

export function isMatureConfirmedForSlug(slug: string): boolean {
  try {
    if (localStorage.getItem(DONT_ASK_18PLUS_KEY) === "1") return true;
    if (sessionStorage.getItem(`koma-18plus-ok-${slug}`) === "1") return true;
  } catch {
    // ignore storage restrictions
  }
  return false;
}

export function recordMatureConfirmation(slug: string, dontAskAgain: boolean): void {
  try {
    sessionStorage.setItem(`koma-18plus-ok-${slug}`, "1");
    if (dontAskAgain) {
      localStorage.setItem(DONT_ASK_18PLUS_KEY, "1");
    }
  } catch {
    // ignore
  }
}

// ============================================================================
// 1. CUSTOM 18+ CONTENT GATE MODAL
// ============================================================================

export function AgeWarningModal({
  open,
  title,
  ageRating = "18+",
  warnings = [],
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  ageRating?: string;
  warnings?: string[];
  onConfirm: (dontAskAgain: boolean) => void;
  onCancel: () => void;
}) {
  const { locale, isEn, tr } = useStudioLocale();
  const [dontAsk, setDontAsk] = useState(false);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <div className="mb-2 flex items-center gap-2.5">
            <span className="inline-flex h-8 items-center justify-center rounded bg-rose-600 px-2.5 font-graphic text-xs font-bold tracking-wider text-white">
              {ageRating}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-400">
              <ShieldAlert className="h-4 w-4" />
              {tr("Возрастное ограничение", "Age Restriction")}
            </span>
          </div>
          <DialogTitle className="text-xl">
            {tr(
              `Предупреждение о контенте ${ageRating}`,
              `${ageRating} Content Warning`,
            )}
          </DialogTitle>
          <DialogDescription className="leading-relaxed">
            {isEn ? (
              <>
                <strong>“{title}”</strong> is intended for adult readers only
                and may contain mature, intense, or disturbing scenes.
              </>
            ) : (
              <>
                Произведение <strong>«{title}»</strong> предназначено только для
                совершеннолетних читателей и может содержать откровенные,
                тревожные или жестокие сцены.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 space-y-4 text-xs">
          {warnings.length > 0 && (
            <div className="rounded-md border border-rose-500/30 bg-rose-500/10 p-3 space-y-1.5">
              <div className="text-[11px] font-semibold text-rose-300">
                {tr("Метки содержания от автора:", "Creator content warnings:")}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {warnings.map((w) => (
                  <span
                    key={w}
                    className="rounded bg-[var(--koma-bg)]/80 px-2 py-0.5 text-[11px] font-medium text-[var(--koma-text)] border border-rose-500/25"
                  >
                    {formatContentWarning(w, locale)}
                  </span>
                ))}
              </div>
            </div>
          )}

          <label className="flex items-start gap-2.5 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 cursor-pointer select-none hover:border-[var(--koma-border-strong)]">
            <input
              type="checkbox"
              checked={dontAsk}
              onChange={(e) => setDontAsk(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-[var(--koma-accent)]"
            />
            <span className="leading-snug text-[var(--koma-text)]">
              {isEn ? (
                <>
                  Remember my choice and <strong>don&apos;t ask again</strong>{" "}
                  for 18+ works on this device
                </>
              ) : (
                <>
                  Запомнить мой выбор и <strong>больше не спрашивать</strong>{" "}
                  для произведений 18+ на этом устройстве
                </>
              )}
            </span>
          </label>

          <div className="flex flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-end gap-2 pt-1">
            <Button variant="outline" size="sm" onClick={onCancel}>
              {tr("Вернуться в каталог", "Back to Catalog")}
            </Button>
            <Button
              variant="plate"
              size="sm"
              onClick={() => onConfirm(dontAsk)}
            >
              {tr("Мне есть 18 лет, продолжить", "I am 18+, Continue")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// 2. REPORT TITLE TO MODERATORS MODAL
// ============================================================================

const REPORT_REASONS: Array<{ ru: string; en: string }> = [
  {
    ru: "Отсутствует возрастная маркировка 18+",
    en: "Missing 18+ age rating",
  },
  {
    ru: "Плагиат или публикация без разрешения автора",
    en: "Plagiarism or unauthorized upload",
  },
  {
    ru: "Запрещённый контент или спам",
    en: "Prohibited content or spam",
  },
  {
    ru: "Оскорбления, травля или разжигание вражды",
    en: "Harassment, hate speech, or abuse",
  },
  {
    ru: "Битые главы или невозможность чтения",
    en: "Broken chapters or unreadable pages",
  },
  {
    ru: "Другая причина",
    en: "Other reason",
  },
];

export function ReportTitleModal({
  open,
  onOpenChange,
  slug,
  title,
  onReported,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  slug: string;
  title: string;
  onReported?: () => void;
}) {
  const { isEn, tr } = useStudioLocale();
  const [reason, setReason] = useState(REPORT_REASONS[0].ru);
  const [details, setDetails] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDone(false);
      setError(null);
      setDetails("");
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await submitTitleReport(slug, { reason, details });
      setDone(true);
      onReported?.();
      window.setTimeout(() => onOpenChange(false), 1400);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr("Не удалось отправить жалобу", "Failed to submit report"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Flag className="h-4 w-4 text-rose-400" />
            {tr("Пожаловаться на произведение", "Report Work")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              `Жалоба на «${title}» поступит напрямую модераторам платформы.`,
              `Your report on “${title}” will be sent directly to KOMA moderators.`,
            )}
          </DialogDescription>
        </DialogHeader>

        {done ? (
          <div className="my-4 flex flex-col items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-5 text-center text-xs text-emerald-300">
            <CheckCircle2 className="h-6 w-6 text-emerald-400" />
            <div className="font-bold text-sm">
              {tr(
                "Жалоба отправлена модераторам",
                "Report Sent to Moderators",
              )}
            </div>
            <p className="text-[var(--koma-text-muted)]">
              {tr(
                "Спасибо за помощь — модераторы проверят произведение и уведомят вас о решении.",
                "Thank you — moderators will review this work and notify you of the outcome.",
              )}
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-2 space-y-3 text-xs">
            <div className="space-y-1.5">
              <label className="block font-semibold">
                {tr("Причина жалобы", "Reason for report")}
              </label>
              <div className="space-y-1">
                {REPORT_REASONS.map((r) => (
                  <label
                    key={r.ru}
                    className={`flex items-center gap-2.5 rounded border px-3 py-2 cursor-pointer transition-colors ${
                      reason === r.ru
                        ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/12 text-[var(--koma-text)] font-medium"
                        : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                    }`}
                  >
                    <input
                      type="radio"
                      name="report-reason"
                      checked={reason === r.ru}
                      onChange={() => setReason(r.ru)}
                      className="accent-[var(--koma-accent)]"
                    />
                    <span>{isEn ? r.en : r.ru}</span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">
                {tr(
                  "Подробности для модератора (глава, страница, ссылка)",
                  "Details for moderators (chapter, page, or reference URL)",
                )}
              </label>
              <textarea
                rows={3}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder={tr(
                  "Опишите, что именно нарушает правила...",
                  "Describe the issue in detail...",
                )}
                className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 text-xs focus:outline-none focus:border-[var(--koma-accent)]"
              />
            </div>

            {error && (
              <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-300">
                {error}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onOpenChange(false)}
              >
                {tr("Отмена", "Cancel")}
              </Button>
              <Button type="submit" variant="danger" size="sm" disabled={submitting}>
                {submitting
                  ? tr("Отправка...", "Sending...")
                  : tr("Отправить модераторам", "Submit Report")}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// 3. SUPPORT CENTER MODAL (Submit Ticket + View Moderator Replies)
// ============================================================================

const SUPPORT_CATEGORIES: Array<{ ru: string; en: string }> = [
  {
    ru: "Вопрос по публикации манги / редактору",
    en: "Publishing & Studio Editor Question",
  },
  {
    ru: "Проблема с аккаунтом или профилем",
    en: "Account or Profile Issue",
  },
  {
    ru: "Предложение по улучшению сайта",
    en: "Feature Request / Idea",
  },
  {
    ru: "Вопрос по модерации / возрастному рейтингу",
    en: "Moderation or Age Rating Inquiry",
  },
  {
    ru: "Техническая ошибка",
    en: "Bug Report",
  },
];

export function SupportCenterModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { isEn, tr } = useStudioLocale();
  const user = useAuthStore((s) => s.user);
  const [tab, setTab] = useState<"new" | "my">("new");
  const [category, setCategory] = useState(SUPPORT_CATEGORIES[0].ru);
  const [contactEmail, setContactEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sentNotice, setSentNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [myTickets, setMyTickets] = useState<SupportTicketDto[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSentNotice(false);
    setError(null);
    if (user && tab === "my") {
      setLoadingTickets(true);
      fetchMySupportTickets()
        .then(setMyTickets)
        .catch(() => setMyTickets([]))
        .finally(() => setLoadingTickets(false));
    }
  }, [open, tab, user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const created = await submitSupportTicket({
        contactEmail: contactEmail || user?.email || "",
        category,
        subject,
        message,
      });
      setMyTickets((prev) => [created, ...prev]);
      setSubject("");
      setMessage("");
      setSentNotice(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr("Ошибка отправки обращения", "Failed to send support ticket"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LifeBuoy className="h-4 w-4 text-[var(--koma-accent)]" />
            {tr("Поддержка пользователей и авторов", "Reader & Creator Support")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Напишите команде модераторов KOMA — ответ придёт в уведомления вашего аккаунта.",
              "Message the KOMA team — replies arrive directly in your account notifications.",
            )}
          </DialogDescription>
        </DialogHeader>

        {user && (
          <div className="mt-1 grid grid-cols-2 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setTab("new");
                setSentNotice(false);
              }}
              className={`rounded-sm py-1.5 cursor-pointer ${
                tab === "new"
                  ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                  : "text-[var(--koma-text-muted)]"
              }`}
            >
              {tr("Новое обращение", "New Ticket")}
            </button>
            <button
              type="button"
              onClick={() => setTab("my")}
              className={`rounded-sm py-1.5 cursor-pointer ${
                tab === "my"
                  ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                  : "text-[var(--koma-text-muted)]"
              }`}
            >
              {tr("Мои обращения", "My Tickets")}
            </button>
          </div>
        )}

        {tab === "new" ? (
          sentNotice ? (
            <div className="my-4 space-y-3 rounded-md border border-emerald-500/40 bg-emerald-500/10 p-5 text-center text-xs">
              <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-400" />
              <div className="font-bold text-sm text-emerald-300">
                {tr("Обращение передано в поддержку", "Support Ticket Sent")}
              </div>
              <p className="text-[var(--koma-text-muted)]">
                {tr(
                  "Модераторы рассмотрят ваш вопрос и отправят ответ в колокольчик уведомлений.",
                  "Moderators will review your message and reply via your notification bell.",
                )}
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setSentNotice(false)}
              >
                {tr("Написать ещё", "Send Another")}
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-2 space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">
                  {tr("Раздел вопроса", "Category")}
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-2 text-xs"
                >
                  {SUPPORT_CATEGORIES.map((c) => (
                    <option key={c.ru} value={c.ru}>
                      {isEn ? c.en : c.ru}
                    </option>
                  ))}
                </select>
              </div>

              {!user && (
                <div>
                  <label className="block font-semibold mb-1">
                    {tr(
                      "E-mail или контакт для связи",
                      "Contact Email",
                    )}
                  </label>
                  <input
                    type="email"
                    required
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 text-xs"
                  />
                </div>
              )}

              <div>
                <label className="block font-semibold mb-1">
                  {tr("Тема", "Subject")}
                </label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder={tr(
                    "Коротко о сути вопроса",
                    "Brief summary of your question or idea",
                  )}
                  className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  {tr("Сообщение", "Message")}
                </label>
                <textarea
                  rows={4}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={tr(
                    "Опишите проблему или идею подробнее...",
                    "Describe the bug, question, or idea in detail...",
                  )}
                  className="w-full rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 text-xs"
                />
              </div>

              {error && (
                <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-300">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onOpenChange(false)}
                >
                  {tr("Закрыть", "Close")}
                </Button>
                <Button type="submit" variant="plate" size="sm" disabled={submitting}>
                  <Send className="h-3.5 w-3.5" />
                  {submitting
                    ? tr("Отправка...", "Sending...")
                    : tr("Отправить в поддержку", "Send Ticket")}
                </Button>
              </div>
            </form>
          )
        ) : (
          <div className="mt-2 space-y-2.5 text-xs">
            {loadingTickets ? (
              <div className="h-28 koma-skeleton rounded border border-[var(--koma-border)]" />
            ) : myTickets.length === 0 ? (
              <p className="py-8 text-center text-[var(--koma-text-muted)]">
                {tr(
                  "У вас пока нет обращений в поддержку.",
                  "You haven't submitted any support tickets yet.",
                )}
              </p>
            ) : (
              myTickets.map((t) => (
                <div
                  key={t.id}
                  className="rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">{t.subject}</span>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                        t.status === "answered"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {t.status === "answered"
                        ? tr("Есть ответ", "Answered")
                        : t.status === "closed"
                          ? tr("Закрыто", "Closed")
                          : tr("В работе", "Open")}
                    </span>
                  </div>
                  <p className="text-[var(--koma-text-muted)]">{t.message}</p>
                  {t.moderatorReply && (
                    <div className="rounded border border-[var(--koma-accent)]/40 bg-[var(--koma-surface)] p-2.5 space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--koma-accent)]">
                        <MessageSquareText className="h-3.5 w-3.5" />
                        {tr("Ответ модератора:", "Moderator reply:")}
                      </div>
                      <p>{t.moderatorReply}</p>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
