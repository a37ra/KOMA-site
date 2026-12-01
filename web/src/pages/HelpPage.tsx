import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ChevronDown,
  CircleHelp,
  FileText,
  Heart,
  LifeBuoy,
  Lock,
  Scale,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import {
  LEGAL_DOCS_EN,
  LEGAL_DOCS_RU,
  SUPPORT_EMAIL,
} from "@/lib/legalContent";
import { useStudioLocale } from "@/lib/studioI18n";
import { AppShell } from "@/components/AppShell";
import { SupportPlatformModal } from "@/components/CookieAndSupportWidgets";
import { SupportCenterModal } from "@/components/SafetyAndSupportModals";
import { Button } from "@/components/ui/Button";

type HelpTopicTab = "rules" | "terms" | "privacy" | "team";

const FAQ_ITEMS_RU: Array<{ q: string; a: string }> = [
  {
    q: "Я только зашёл на KOMA. С чего начать читателю?",
    a: "Откройте свежие релизы в каталоге, полистайте живые фреймы в «Ленте кадров» (/feed) или загляните в активный «Ваншот-джем» (/jams). Добавляйте прочитанные работы на свою «Личную полку» и собирайте витрину «Фавориты» в профиле.",
  },
  {
    q: "Как выложить свою мангу, вебтун или ранобэ?",
    a: "Нажмите «Новый тайтл» в верхней шапке, выберите формат и перейдите в студию. Для манги и манхвы просто перетащите страницы или .zip-архив (главы можно распределять по томам), а для ранобэ — вставьте готовый текст или импортируйте .docx, .fb2, .epub, .md или .txt с автонарезкой на главы.",
  },
  {
    q: "Могут ли читатели скачать ранобэ на телефон в EPUB или FB2?",
    a: "Да! На странице любого опубликованного ранобэ и прямо в читалке доступна кнопка «Скачать книгу» — любой пользователь может бесплатно скачать опубликованные главы в форматах EPUB, FB2, DOCX или TXT.",
  },
  {
    q: "Кому принадлежат права на загруженные произведения?",
    a: "Исключительные права на тексты, иллюстрации, спрайты, музыку и персонажей на 100% остаются за их авторами. Автор вправе в любой момент выгрузить свои работы в чистом виде (ZIP, DOCX, EPUB, HTML5, Ren'Py) и публиковать их на других площадках.",
  },
  {
    q: "Как спрятать спойлер и отформатировать текст в комментариях?",
    a: "В комментариях работает разметка как в Telegram: оберните спойлер в двойные палочки ||вот так||, выделите **жирным** или *курсивом*, либо выделите текст и нажмите кнопку «Спойлер» на панели над полем ввода.",
  },
  {
    q: "Как работают возрастные рейтинги и 18+ предупреждения?",
    a: "Обложки в каталоге отображаются без размытия, поэтому даже для работ 18+ обложка и тизер должны быть без откровенной наготы и шок-контента. При переходе на произведение 18+ всегда показывается обязательный экран возрастного предупреждения.",
  },
  {
    q: "Как автору подключить донаты и берёт ли KOMA комиссию?",
    a: "Комиссия площадки по прямым ссылкам — 0%. Откройте свой профиль → «Редактировать профиль» и добавьте ссылки на Boosty, Tribute (Telegram), DonationAlerts, Kaspi или Ko-fi.",
  },
  {
    q: "Как удалить свой аккаунт или оспорить решение модерации?",
    a: "Удалить аккаунт можно мгновенно в один клик в настройках вашего профиля (блок «Безопасность аккаунта»). Для апелляций и запросов по персональным данным напишите через форму поддержки или на почту support_koma@proton.me.",
  },
];

const FAQ_ITEMS_EN: Array<{ q: string; a: string }> = [
  {
    q: "I'm new to KOMA. Where should I start?",
    a: "Browse the catalog, explore live frames in the Frame Feed (/feed), or join an active Oneshot Jam (/jams). Save titles to your shelf and curate your Favorites showcase on your profile.",
  },
  {
    q: "How do I publish my manga, webtoon, or light novel?",
    a: "Click '+ New Title' in the header, choose your format, and open the Studio. Organize chapters into volumes, drag-and-drop pages or a .zip archive for comics/webtoons, or import .docx / .fb2 / .epub / .md / .txt manuscripts with automatic chapter splitting for light novels.",
  },
  {
    q: "Can any reader download a light novel as EPUB or FB2?",
    a: "Yes! Every published light novel features a public 'Download Book' menu on its title page and inside the reader, allowing anyone to export published chapters as EPUB, FB2, DOCX, or TXT.",
  },
  {
    q: "Who owns the copyright to uploaded works?",
    a: "Creators retain 100% ownership of all prose, scripts, illustrations, sprites, music, and characters, and may freely export their works (ZIP, DOCX, EPUB, HTML5, Ren'Py) anytime.",
  },
  {
    q: "How do inline spoilers and comment formatting work?",
    a: "Use Telegram-style syntax: wrap spoilers inside ||double pipes||, write **bold** or *italic*, or highlight text and click the Spoiler button.",
  },
  {
    q: "How do age ratings and 18+ warnings work?",
    a: "Covers are displayed unblurred in the catalog (so covers and teasers must stay clean even for 18+ works), while entering any 18+ title shows a mandatory age confirmation gate.",
  },
  {
    q: "How do creator tips work?",
    a: "KOMA takes 0% commission on direct creator links (Boosty, Tribute, DonationAlerts, Kaspi, Patreon, Ko-fi) added in Profile Settings.",
  },
  {
    q: "How do I delete my account or appeal a moderation action?",
    a: "You can permanently delete your account in one click inside Profile Settings → Account Security. For appeals or privacy inquiries, email support_koma@proton.me or use the Support form.",
  },
];

export function HelpPage() {
  const { isEn, tr } = useStudioLocale();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTopic, setActiveTopic] = useState<HelpTopicTab>("rules");
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [supportOpen, setSupportOpen] = useState(false);
  const [donateOpen, setDonateOpen] = useState(false);

  useEffect(() => {
    const topic = searchParams.get("topic");
    if (
      topic === "rules" ||
      topic === "terms" ||
      topic === "privacy" ||
      topic === "team"
    ) {
      setActiveTopic(topic);
    }
  }, [searchParams]);

  const selectTopic = (t: HelpTopicTab) => {
    setActiveTopic(t);
    setSearchParams({ topic: t }, { replace: true });
  };

  const faqItems = isEn ? FAQ_ITEMS_EN : FAQ_ITEMS_RU;
  const docs = isEn ? LEGAL_DOCS_EN : LEGAL_DOCS_RU;
  const activeDoc =
    activeTopic === "rules"
      ? docs.rules
      : activeTopic === "terms"
        ? docs.terms
        : activeTopic === "privacy"
          ? docs.privacy
          : null;

  return (
    <AppShell>
      <div className="mx-auto max-w-[1120px] px-4 py-6 sm:px-8 sm:py-9 space-y-8">
        <div>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {tr("Назад на главную", "Back to Home")}
          </Link>

          <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--koma-accent)]/40 bg-[var(--koma-accent)]/15 text-[var(--koma-accent)]">
                  <CircleHelp className="h-5 w-5" />
                </span>
                <h1 className="font-display text-3xl sm:text-5xl font-bold">
                  {tr(
                    "Помощь, правила и соглашения",
                    "Help, Rules & Legal",
                  )}
                </h1>
              </div>
              <p className="max-w-2xl text-xs sm:text-sm text-[var(--koma-text-muted)]">
                {tr(
                  "Правила сообщества, Пользовательское соглашение и дисклеймеры, Политика конфиденциальности (включая нормы РК), частые вопросы и связь с редакцией KOMA.",
                  "Community Rules, Terms of Service & disclaimers, Privacy Policy (including Republic of Kazakhstan provisions), FAQ, and direct support.",
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDonateOpen(true)}
              >
                <Heart className="h-3.5 w-3.5 text-rose-400" />
                {tr("Поддержать проект", "Support KOMA")}
              </Button>
              <Button
                size="sm"
                variant="plate"
                onClick={() => setSupportOpen(true)}
              >
                <LifeBuoy className="h-3.5 w-3.5" />
                {tr("Написать в поддержку", "Contact Support")}
              </Button>
            </div>
          </div>
        </div>

        {/* 4 Top Topic Switcher Cards */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => selectTopic("rules")}
            className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-all cursor-pointer ${
              activeTopic === "rules"
                ? "border-[var(--koma-accent)] bg-[var(--koma-surface-elevated)] shadow-md"
                : "border-[var(--koma-border)] bg-[var(--koma-surface)] hover:border-[var(--koma-border-strong)]"
            }`}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-400">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <div className="space-y-0.5">
              <div className="text-sm font-bold">
                {tr("Правила сообщества", "Community Rules")}
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
                {tr(
                  "Комментарии, 6+..18+, ИИ, честные оценки и лестница санкций.",
                  "Comments, 6+..18+, AI tags, fair play & sanction ladder.",
                )}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => selectTopic("terms")}
            className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-all cursor-pointer ${
              activeTopic === "terms"
                ? "border-[var(--koma-accent)] bg-[var(--koma-surface-elevated)] shadow-md"
                : "border-[var(--koma-border)] bg-[var(--koma-surface)] hover:border-[var(--koma-border-strong)]"
            }`}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-300">
              <Scale className="h-4 w-4" />
            </span>
            <div className="space-y-0.5">
              <div className="text-sm font-bold">
                {tr("Соглашение и дисклеймеры", "Terms & Disclaimers")}
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
                {tr(
                  "Права авторов, лицензия, «As Is», нормы РК и резюме на казахском.",
                  "Creator IP, license, As-Is disclaimer, RK law & KZ summary.",
                )}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => selectTopic("privacy")}
            className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-all cursor-pointer ${
              activeTopic === "privacy"
                ? "border-[var(--koma-accent)] bg-[var(--koma-surface-elevated)] shadow-md"
                : "border-[var(--koma-border)] bg-[var(--koma-surface)] hover:border-[var(--koma-border-strong)]"
            }`}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
              <Lock className="h-4 w-4" />
            </span>
            <div className="space-y-0.5">
              <div className="text-sm font-bold">
                {tr("Конфиденциальность", "Privacy Policy")}
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
                {tr(
                  "Какие данные собираются, cookies, локализация РК и удаление аккаунта.",
                  "Data categories, browser storage, RK localization & deletion.",
                )}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => selectTopic("team")}
            className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-all cursor-pointer ${
              activeTopic === "team"
                ? "border-[var(--koma-accent)] bg-[var(--koma-surface-elevated)] shadow-md"
                : "border-[var(--koma-border)] bg-[var(--koma-surface)] hover:border-[var(--koma-border-strong)]"
            }`}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-500/15 text-sky-300">
              <Users className="h-4 w-4" />
            </span>
            <div className="space-y-0.5">
              <div className="text-sm font-bold">
                {tr("Редакция и апелляции", "Editorial & Appeals")}
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
                {tr(
                  "Контакты для правообладателей, претензий и поддержки авторов.",
                  "Contacts for copyright claims, appeals, and creator support.",
                )}
              </p>
            </div>
          </button>
        </div>

        {/* Active Legal Document View */}
        {activeDoc && (
          <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 sm:p-7 space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--koma-border)] pb-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 font-mono-tech text-[10px] font-bold uppercase tracking-widest text-[var(--koma-accent)]">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>{activeDoc.updatedAt}</span>
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold">
                  {activeDoc.title}
                </h2>
                <p className="text-xs text-[var(--koma-text-muted)]">
                  {activeDoc.subtitle}
                </p>
              </div>
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-1.5 text-[11px] text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)]"
              >
                {tr("Официальная почта:", "Official email:")}{" "}
                <strong className="text-[var(--koma-accent)]">
                  {SUPPORT_EMAIL}
                </strong>
              </a>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {activeDoc.sections.map((sec) => (
                <div
                  key={sec.badge}
                  className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-4 space-y-2.5"
                >
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[var(--koma-accent)] shrink-0" />
                    <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--koma-text-muted)]">
                      {sec.badge}
                    </span>
                  </div>
                  <h3 className="font-display text-lg font-bold leading-snug text-[var(--koma-text)]">
                    {sec.heading}
                  </h3>
                  <ul className="space-y-2 text-xs leading-relaxed text-[var(--koma-text-muted)]">
                    {sec.points.map((pt, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--koma-accent)]" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            {activeDoc.kzSummary && (
              <div className="rounded-xl border border-sky-500/35 bg-sky-500/5 p-4 space-y-2">
                <div className="font-bold text-sm text-sky-300">
                  {activeDoc.kzSummary.title}
                </div>
                <ul className="space-y-1.5 text-xs leading-relaxed text-[var(--koma-text-muted)]">
                  {activeDoc.kzSummary.points.map((pt, i) => (
                    <li key={i}>• {pt}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {activeTopic === "team" && (
          <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 sm:p-6 space-y-3 text-xs">
            <h2 className="font-display text-2xl font-bold">
              {tr("Редакция, апелляции и поддержка", "Editorial, Appeals & Support")}
            </h2>
            <p className="text-[var(--koma-text-muted)] leading-relaxed">
              {tr(
                "Модерацию каталога, разбор жалоб и проведение комикс-джемов курирует редакция KOMA. По вопросам апелляций по модерации, претензий правообладателей (DMCA), запросов по персональным данным (Закон РК № 94-V) и предложений используйте кнопку «Написать в поддержку» или официальную почту ",
                "Catalog moderation, copyright review, and comic jams are handled by the KOMA Editorial Team. For moderation appeals, DMCA notices, privacy requests, or partnerships, click 'Contact Support' or email ",
              )}
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="font-bold text-[var(--koma-accent)] hover:underline"
              >
                {SUPPORT_EMAIL}
              </a>
              .
            </p>
            <p className="text-[var(--koma-text-muted)] leading-relaxed">
              {tr(
                "Для ускорения апелляции укажите ваш логин (@username), ссылку на произведение или комментарий и краткое пояснение.",
                "To speed up an appeal, include your @username, a link to the title or comment, and a brief explanation.",
              )}
            </p>
          </div>
        )}

        {/* FAQ Accordion */}
        <section className="space-y-3">
          <h2 className="inline-flex items-center gap-2 font-display text-2xl sm:text-3xl font-bold">
            <ScrollText className="h-5 w-5 text-[var(--koma-accent)]" />
            {tr("Частые вопросы", "Frequently Asked Questions")}
          </h2>

          <div className="space-y-2.5">
            {faqItems.map((item, idx) => {
              const expanded = openFaqIdx === idx;
              return (
                <div
                  key={item.q}
                  className="overflow-hidden rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] transition-colors hover:border-[var(--koma-border-strong)]"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(expanded ? null : idx)}
                    className="flex w-full items-center justify-between gap-3 p-4 text-left text-xs sm:text-sm font-bold cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Sparkles className="h-4 w-4 shrink-0 text-[var(--koma-accent)]" />
                      <span>{item.q}</span>
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-[var(--koma-text-muted)] transition-transform ${
                        expanded ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {expanded && (
                    <div className="border-t border-[var(--koma-border)] bg-[var(--koma-bg)]/60 px-4 py-3.5 text-xs sm:text-sm leading-relaxed text-[var(--koma-text-muted)]">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <SupportCenterModal open={supportOpen} onOpenChange={setSupportOpen} />
      <SupportPlatformModal open={donateOpen} onOpenChange={setDonateOpen} />
    </AppShell>
  );
}
