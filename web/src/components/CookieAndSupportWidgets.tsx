import { useEffect, useState } from "react";
import {
  Check,
  Cookie,
  ExternalLink,
  Heart,
  Scale,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { SocialBrandIcon } from "@/components/SocialBrandIcon";
import { useStudioLocale } from "@/lib/studioI18n";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";

const COOKIE_STORAGE_KEY = "koma-cookie-consent-v1";
const OPEN_COOKIE_EVENT = "koma:open-cookie-settings";

interface CookieConsentPrefs {
  necessary: true;
  analytics: boolean;
  personalization: boolean;
  savedAt: number;
}

export function triggerOpenCookieSettings() {
  window.dispatchEvent(new CustomEvent(OPEN_COOKIE_EVENT));
}

export function CookieConsentBanner() {
  const { tr } = useStudioLocale();
  const [visible, setVisible] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const [analytics, setAnalytics] = useState(true);
  const [personalization, setPersonalization] = useState(true);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(COOKIE_STORAGE_KEY);
      if (!raw) {
        setVisible(true);
      } else {
        const parsed = JSON.parse(raw) as Partial<CookieConsentPrefs>;
        if (typeof parsed.analytics === "boolean") setAnalytics(parsed.analytics);
        if (typeof parsed.personalization === "boolean") {
          setPersonalization(parsed.personalization);
        }
      }
    } catch {
      setVisible(true);
    }

    const onOpen = () => {
      setCustomizing(true);
      setVisible(true);
    };
    window.addEventListener(OPEN_COOKIE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_COOKIE_EVENT, onOpen);
  }, []);

  const persistChoice = (allowAnalytics: boolean, allowPersonalization: boolean) => {
    const payload: CookieConsentPrefs = {
      necessary: true,
      analytics: allowAnalytics,
      personalization: allowPersonalization,
      savedAt: Date.now(),
    };
    try {
      window.localStorage.setItem(COOKIE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
    setAnalytics(allowAnalytics);
    setPersonalization(allowPersonalization);
    setCustomizing(false);
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div
      role="region"
      aria-label={tr("Настройки файлов cookie", "Cookie preferences")}
      className={`fixed bottom-16 md:bottom-4 right-3 md:right-5 z-50 w-[calc(100vw-1.5rem)] ${
        customizing ? "sm:w-[460px]" : "sm:w-[360px]"
      } rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)]/98 p-3.5 sm:p-4 shadow-[0_18px_48px_rgba(0,0,0,0.55)] backdrop-blur-xl transition-all`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[var(--koma-text)]">
            <Cookie className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
            <span>{tr("Файлы cookie", "Cookies")}</span>
          </div>
          <p className="text-[11px] leading-snug text-[var(--koma-text-muted)]">
            {tr(
              "Сохраняем закладки глав, слоты новелл и выбранную палитру интерфейса.",
              "We save chapter bookmarks, visual novel save slots, and your selected UI theme.",
            )}
          </p>
        </div>
        <button
          type="button"
          aria-label={tr(
            "Закрыть и оставить только необходимые",
            "Close and keep essential cookies only",
          )}
          onClick={() => persistChoice(false, false)}
          className="rounded-lg p-1 text-[var(--koma-text-muted)] hover:bg-[var(--koma-bg)] hover:text-[var(--koma-text)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {customizing && (
        <div className="mt-3 space-y-1.5 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 text-[11px]">
          <label className="flex items-start gap-2 rounded-md p-1 opacity-85">
            <input
              type="checkbox"
              checked
              disabled
              className="mt-0.5 h-3.5 w-3.5 accent-[var(--koma-accent)]"
            />
            <div>
              <div className="font-semibold">
                {tr("Необходимые", "Essential")}
              </div>
              <div className="text-[10px] text-[var(--koma-text-muted)]">
                {tr(
                  "Сессия входа, возрастной экран 18+ и сохранения глав.",
                  "Sign-in session, 18+ age confirmation, and chapter saves.",
                )}
              </div>
            </div>
          </label>

          <label className="flex items-start gap-2 rounded-md p-1 cursor-pointer">
            <input
              type="checkbox"
              checked={analytics}
              onChange={(e) => setAnalytics(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-[var(--koma-accent)]"
            />
            <div>
              <div className="font-semibold">
                {tr("Аналитика глав", "Chapter Analytics")}
              </div>
              <div className="text-[10px] text-[var(--koma-text-muted)]">
                {tr(
                  "Анонимная статистика дочитываний и выборов для авторов.",
                  "Anonymous completion & choice statistics for indie creators.",
                )}
              </div>
            </div>
          </label>

          <label className="flex items-start gap-2 rounded-md p-1 cursor-pointer">
            <input
              type="checkbox"
              checked={personalization}
              onChange={(e) => setPersonalization(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-[var(--koma-accent)]"
            />
            <div>
              <div className="font-semibold">
                {tr("Персонализация", "Personalization")}
              </div>
              <div className="text-[10px] text-[var(--koma-text-muted)]">
                {tr(
                  "Палитра темы, вид каталога и рекомендации.",
                  "Theme palette, catalog layout mode, and recommendations.",
                )}
              </div>
            </div>
          </label>
        </div>
      )}

      <div className="mt-3 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => persistChoice(true, true)}
          className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-full bg-[var(--koma-accent)] px-3 text-[11px] font-bold text-[var(--koma-accent-fg)] transition-opacity hover:opacity-90 cursor-pointer"
        >
          <Check className="h-3 w-3" />
          {tr("Принять все", "Accept All")}
        </button>

        <button
          type="button"
          onClick={() =>
            customizing
              ? persistChoice(analytics, personalization)
              : persistChoice(false, false)
          }
          className="inline-flex h-8 items-center justify-center rounded-full border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-3 text-[11px] font-semibold text-[var(--koma-text)] hover:border-[var(--koma-accent)] cursor-pointer"
        >
          {customizing
            ? tr("Сохранить", "Save")
            : tr("Необходимые", "Essential Only")}
        </button>

        <button
          type="button"
          onClick={() => setCustomizing((v) => !v)}
          title={tr("Настроить категории cookie", "Customize cookie categories")}
          aria-label={tr(
            "Настроить категории cookie",
            "Customize cookie categories",
          )}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

export function SupportPlatformModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { tr } = useStudioLocale();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-2xl">
            <Heart className="h-5 w-5 fill-rose-500 text-rose-500" />
            {tr("Поддержать развитие KOMA", "Support KOMA")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Независимая библиотека и инкубатор для авторов манги, вебтунов и интерактивных новелл.",
              "An independent library and incubator for creators of manga, webtoons, and interactive visual novels.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 space-y-4 text-xs">
          <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3.5 space-y-2 leading-relaxed">
            <div className="inline-flex items-center gap-1.5 font-bold text-[var(--koma-accent)]">
              <Sparkles className="h-3.5 w-3.5" />
              {tr(
                "0% комиссии с авторов и никакой навязчивой рекламы",
                "0% creator commission and zero intrusive ads",
              )}
            </div>
            <p className="text-[var(--koma-text-muted)]">
              {tr(
                "Все донат-ссылки под главами ведут напрямую авторам работ. Поддержка самой площадки целиком уходит на быстрые медиа-серверы для WebP-тайлов, призовой фонд двухнедельных ваншот-джемов и развитие открытого движка.",
                "All donation links beneath chapters go 100% directly to the creators. Platform support funds fast WebP/AVIF media servers, biweekly oneshot jam prize pools, and KOMA engine development.",
              )}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <a
              href="https://boosty.to/koma_editorial"
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface-elevated)] p-3 font-semibold hover:border-[var(--koma-accent)]"
            >
              <span className="inline-flex items-center gap-2">
                <SocialBrandIcon kind="boosty" className="h-4 w-4 text-[var(--koma-accent)]" />
                {tr("Boosty редакции", "Editorial Boosty")}
              </span>
              <ExternalLink className="h-3.5 w-3.5 opacity-60" />
            </a>

            <a
              href="https://t.me/tribute/app?startapp=s_koma_editorial"
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface-elevated)] p-3 font-semibold hover:border-[var(--koma-accent)]"
            >
              <span className="inline-flex items-center gap-2">
                <SocialBrandIcon kind="tribute" className="h-4 w-4 text-[var(--koma-accent)]" />
                {tr("Tribute в Telegram", "Telegram Tribute")}
              </span>
              <ExternalLink className="h-3.5 w-3.5 opacity-60" />
            </a>

            <a
              href="https://www.donationalerts.com/r/koma_editorial"
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 font-semibold hover:border-[var(--koma-accent)]"
            >
              <span className="inline-flex items-center gap-2">
                <SocialBrandIcon kind="donationalerts" className="h-4 w-4 text-[var(--koma-accent)]" />
                DonationAlerts
              </span>
              <ExternalLink className="h-3.5 w-3.5 opacity-60" />
            </a>

            <a
              href="https://t.me/koma_editorial"
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 font-semibold hover:border-[var(--koma-accent)]"
            >
              <span className="inline-flex items-center gap-2">
                <SocialBrandIcon kind="telegram" className="h-4 w-4 text-[var(--koma-accent)]" />
                {tr("Канал сообщества", "Community Channel")}
              </span>
              <ExternalLink className="h-3.5 w-3.5 opacity-60" />
            </a>
          </div>

          <div className="flex justify-end pt-1">
            <Button size="sm" variant="ghost" onClick={() => onOpenChange(false)}>
              {tr("Закрыть", "Close")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

import {
  LEGAL_DOCS_EN,
  LEGAL_DOCS_RU,
  SUPPORT_EMAIL,
  type LegalDocKind,
} from "@/lib/legalContent";

export type { LegalDocKind };

export function LegalDocModal({
  doc,
  onClose,
  onOpenSupport,
}: {
  doc: LegalDocKind | null;
  onClose: () => void;
  onOpenSupport: () => void;
}) {
  const { isEn, tr } = useStudioLocale();
  if (!doc) return null;
  const meta = isEn ? LEGAL_DOCS_EN[doc] : LEGAL_DOCS_RU[doc];

  return (
    <Dialog
      open={Boolean(doc)}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="max-w-2xl max-h-[86vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display text-2xl">
            {doc === "rules" ? (
              <ShieldCheck className="h-5 w-5 text-[var(--koma-accent)]" />
            ) : (
              <Scale className="h-5 w-5 text-[var(--koma-accent)]" />
            )}
            {meta.title}
          </DialogTitle>
          <DialogDescription>{meta.subtitle}</DialogDescription>
        </DialogHeader>

        <div className="mt-2 space-y-3 text-xs">
          {meta.sections.map((sec) => (
            <div
              key={sec.badge}
              className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3.5 space-y-2"
            >
              <div className="flex items-center gap-2">
                <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--koma-accent)]">
                  {sec.badge}
                </span>
                <div className="font-bold text-[var(--koma-text)]">
                  {sec.heading}
                </div>
              </div>
              <ul className="space-y-1.5 leading-relaxed text-[var(--koma-text-muted)]">
                {sec.points.map((pt, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--koma-accent)]" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          {meta.kzSummary && (
            <div className="rounded-xl border border-sky-500/35 bg-sky-500/5 p-3.5 space-y-1.5">
              <div className="font-bold text-sky-300">{meta.kzSummary.title}</div>
              <ul className="space-y-1 leading-relaxed text-[var(--koma-text-muted)]">
                {meta.kzSummary.points.map((pt, idx) => (
                  <li key={idx}>• {pt}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--koma-border)] pt-3">
            <div className="space-y-0.5 text-[11px] text-[var(--koma-text-muted)]">
              <div>
                {tr("Почта редакции и модерации:", "Moderation & legal email:")}{" "}
                <strong className="text-[var(--koma-text)]">{SUPPORT_EMAIL}</strong>
              </div>
              <div className="text-[10px] opacity-80">{meta.updatedAt}</div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  onClose();
                  onOpenSupport();
                }}
              >
                {tr("Написать в поддержку", "Contact Support")}
              </Button>
              <Button size="sm" variant="plate" onClick={onClose}>
                {tr("Понятно", "Got It")}
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
