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

export type LegalDocKind = "terms" | "rules" | "privacy" | "dmca";

interface LegalDocData {
  title: string;
  subtitle: string;
  points: Array<{ heading: string; text: string }>;
}

const LEGAL_CONTENT_RU: Record<LegalDocKind, LegalDocData> = {
  terms: {
    title: "Пользовательское соглашение",
    subtitle: "Условия использования платформы авторских комиксов, манги и новелл KOMA",
    points: [
      {
        heading: "1. Авторские права остаются у создателей",
        text: "Публикуя мангу, вебтун или визуальную новеллу на KOMA, автор полностью сохраняет все исключительные права на свои иллюстрации, тексты и мир. Площадка получает лишь неисключительное право отображать загруженные главы и тизер-кадры читателям.",
      },
      {
        heading: "2. Запрет чужих переводов без лицензии",
        text: "KOMA создана для оригинальных авторских историй и согласованных коллабораций. Загрузка пиратских сканлейтов коммерческих изданий без разрешения правообладателя запрещена.",
      },
      {
        heading: "3. Прямая поддержка авторов",
        text: "Ссылки Boosty, Tribute, DonationAlerts, Kaspi и Ko-fi в профилях и под главами ведут напрямую на реквизиты авторов без удержания комиссии со стороны KOMA.",
      },
    ],
  },
  rules: {
    title: "Правила сообщества",
    subtitle: "Здоровая среда для инди-художников, сценаристов и читателей",
    points: [
      {
        heading: "1. Обязательная маркировка 18+ и предупреждений",
        text: "Работы со сценами жестокости, психологического давления или откровенным контентом обязаны иметь рейтинг 18+. В публичном каталоге и ленте такие обложки автоматически размываются.",
      },
      {
        heading: "2. Конструктивная критика и уважение к авторам",
        text: "Запрещены травля, спам, оскорбления и слив сюжетных концовок без галочки «Спойлер» в комментариях.",
      },
      {
        heading: "3. Честные анкеты на Доске коллабораций",
        text: "В разделе /collabs указывайте реальные примеры своего лайна, покраса или логлайна, а также прозрачные условия участия (энтузиазм, 50/50 с донатов или оплата).",
      },
    ],
  },
  privacy: {
    title: "Политика конфиденциальности",
    subtitle: "Как хранятся аккаунты, сессии и прогресс чтения",
    points: [
      {
        heading: "1. Защита паролей и сессий",
        text: "Пароли хранятся исключительно в виде криптографических хешей Argon2id, а сессионные токены хешируются алгоритмом SHA-256 и защищены флагом HttpOnly.",
      },
      {
        heading: "2. Очистка метаданных изображений",
        text: "При загрузке страниц и аватаров Rust-пайплайн перекодирует растровые изображения в WebP, автоматически удаляя все EXIF- и геолокационные метаданные камеры или планшета.",
      },
      {
        heading: "3. Управление cookie и локальным хранилищем",
        text: "Вы в любой момент можете переключить режим «Только необходимые cookie» через ссылку «Настройки cookie» в подвале сайта.",
      },
    ],
  },
  dmca: {
    title: "Правообладателям (DMCA)",
    subtitle: "Порядок оперативного рассмотрения жалоб на нарушение авторских прав",
    points: [
      {
        heading: "1. Как подать обращение",
        text: "Нажмите кнопку «Пожаловаться» прямо на странице спорного произведения или отправьте обращение через форму поддержки / на почту support@koma.app с указанием ссылки на оригинал.",
      },
      {
        heading: "2. Сроки реакции модерации",
        text: "Команда модераторов рассматривает обращения правообладателей в приоритетном порядке в течение 24 часов и при подтверждении плагиата скрывает публикацию из каталога.",
      },
    ],
  },
};

const LEGAL_CONTENT_EN: Record<LegalDocKind, LegalDocData> = {
  terms: {
    title: "Terms of Service",
    subtitle: "Terms of use for the KOMA indie manga, webtoon, and visual novel platform",
    points: [
      {
        heading: "1. Creators Retain 100% Ownership",
        text: "When publishing manga, webtoons, or visual novels on KOMA, creators keep all exclusive rights to their artwork, writing, and worldbuilding. KOMA only receives a non-exclusive license to display uploaded chapters and teaser frames to readers.",
      },
      {
        heading: "2. Original Works & Authorized Collaborations Only",
        text: "KOMA is built for original indie stories and authorized collaborations. Uploading unlicensed scanlations of commercial publications without copyright permission is prohibited.",
      },
      {
        heading: "3. Direct Creator Support",
        text: "Boosty, Tribute, DonationAlerts, Kaspi, Patreon, and Ko-fi links on profiles and beneath chapters point directly to creators with 0% commission taken by KOMA.",
      },
    ],
  },
  rules: {
    title: "Community Rules",
    subtitle: "A welcoming space for indie artists, writers, and readers",
    points: [
      {
        heading: "1. Mandatory 18+ Rating & Content Warnings",
        text: "Works depicting graphic violence, psychological distress, or explicit adult scenes must carry an 18+ rating. Their covers are automatically blurred in public feeds unless opted in.",
      },
      {
        heading: "2. Constructive Feedback & Spoiler Etiquette",
        text: "Harassment, spam, personal attacks, and posting unmarked ending spoilers in comments are strictly prohibited.",
      },
      {
        heading: "3. Transparent Collaboration Listings",
        text: "On the /collabs board, share authentic samples of your linework, coloring, or script pitch and clearly state compensation terms (passion project, 50/50 revshare, or paid).",
      },
    ],
  },
  privacy: {
    title: "Privacy Policy",
    subtitle: "How accounts, sessions, and reading progress are protected",
    points: [
      {
        heading: "1. Password & Session Security",
        text: "Passwords are stored exclusively as Argon2id cryptographic hashes, and session tokens are SHA-256 hashed and protected with HttpOnly cookies.",
      },
      {
        heading: "2. Automatic Image EXIF Stripping",
        text: "When pages or avatars are uploaded, the Rust media pipeline re-encodes raster images to WebP/AVIF and strips camera/tablet EXIF and GPS metadata.",
      },
      {
        heading: "3. Cookie & Local Storage Controls",
        text: "You can switch to 'Essential Cookies Only' at any time via the Cookie Settings link in the footer.",
      },
    ],
  },
  dmca: {
    title: "Copyright & DMCA",
    subtitle: "Priority takedown procedure for copyright holders",
    points: [
      {
        heading: "1. Submitting a Notice",
        text: "Click 'Report' on the disputed title page or contact support@koma.app with a link to the original work and proof of authorship.",
      },
      {
        heading: "2. Response Timeframe",
        text: "Our moderation team reviews copyright notices within 24 hours and removes confirmed unauthorized uploads from the catalog.",
      },
    ],
  },
};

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
  const meta = isEn ? LEGAL_CONTENT_EN[doc] : LEGAL_CONTENT_RU[doc];

  return (
    <Dialog
      open={Boolean(doc)}
      onOpenChange={(v) => {
        if (!v) onClose();
      }}
    >
      <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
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
          {meta.points.map((pt) => (
            <div
              key={pt.heading}
              className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3.5 space-y-1.5"
            >
              <div className="font-bold text-[var(--koma-text)]">{pt.heading}</div>
              <p className="leading-relaxed text-[var(--koma-text-muted)]">
                {pt.text}
              </p>
            </div>
          ))}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--koma-border)] pt-3">
            <span className="text-[11px] text-[var(--koma-text-muted)]">
              {tr("Почта редакции и модерации:", "Moderation & editorial email:")}{" "}
              <strong>support@koma.app</strong>
            </span>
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
