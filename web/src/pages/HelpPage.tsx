import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft,
  ChevronDown,
  CircleHelp,
  Heart,
  LifeBuoy,
  Megaphone,
  ScrollText,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { useStudioLocale } from "@/lib/studioI18n";
import { AppShell } from "@/components/AppShell";
import { SupportPlatformModal } from "@/components/CookieAndSupportWidgets";
import { SupportCenterModal } from "@/components/SafetyAndSupportModals";
import { Button } from "@/components/ui/Button";

type HelpTopicTab = "rules" | "changelog" | "team";

const FAQ_ITEMS_RU: Array<{ q: string; a: string }> = [
  {
    q: "Я только зашёл на KOMA. С чего начать читателю?",
    a: "На главной странице нажмите «Случайный тайтл», полистайте живые фреймы в «Ленте кадров» (/feed) или загляните в активный «Ваншот-джем» (/jams) — там собраны законченные короткие истории на 8–14 страниц. Добавляйте прочитанные работы на свою «Личную полку» и собирайте витрину из 6 любимых обложек со своими заметками!",
  },
  {
    q: "Как выложить свою мангу или вертикальный вебтун за 30 секунд?",
    a: "Нажмите «Новый тайтл» в верхней шапке, выберите формат «Манга» или «Вебтун / Манхва» и прямо на экран студии перетащите папку со страницами (01.png, 02.png...). Движок сам пронумерует кадры, нарежет адаптивные WebP-тайлы без потери чёткости, поставит обложку и покажет кнопку «Опубликовать главу» в один клик.",
  },
  {
    q: "Чем «Личная полка» в профиле отличается от «Тир-листа»?",
    a: "Личная полка — это лицо вашего профиля в духе Steam и Letterboxd: сверху висит «Витрина любимого» (до 6 главных тайтлов с вашей личной подписью, чем зацепила история), а ниже — коллекционная полка прочитанного с редкими бейджами («Первая сотня читателей», «Читал на джеме»). Тир-лист вынесен в отдельную вкладку с тёплой нетоксичной шкалой («Шедевр», «Зацепило», «Годно», «Под настроение») и скачиванием PNG-карточки для чатов.",
  },
  {
    q: "Что такое комикс-джемы и зачем в них участвовать?",
    a: "Двухнедельные тематические челленджи коротких историй (по модели itch.io). Вместо того чтобы выгорать на первой главе огромного сериала на 200 глав, вы выпускаете законченный ваншот на 8–14 страниц, гарантированно получаете читателей, открытое голосование и закреп на главной витрине.",
  },
  {
    q: "Я сценарист без художника (или художник без истории). Где найти соавтора?",
    a: "Откройте «Доску коллабораций» (/collabs). Там можно отфильтровать заявки по роли («Ищу художника», «Ищу сценариста», «Ищу колориста / тайпера»), формату (короткий джем или серия) и бюджету (энтузиазм, 50/50 с донатов или оплата), посмотреть примеры рисовки или логлайн и сразу списаться в Telegram или Discord.",
  },
  {
    q: "Как автору подключить донаты и берёт ли KOMA комиссию?",
    a: "Комиссия площадки — 0%. Откройте свой профиль → «Редактировать профиль» и вставьте прямые ссылки на Boosty, Tribute (Telegram), DonationAlerts, Kaspi или Ko-fi. Кнопки поддержки автоматически появятся на странице ваших тайтлов и сразу под каждой главой в читалке.",
  },
  {
    q: "Как спрятать спойлер в комментариях к главе?",
    a: "Перед отправкой комментария под главой или на странице тайтла отметьте галочку «Спойлер под блюр». Текст будет аккуратно размыт и откроется только тем читателям, которые сами нажмут на него.",
  },
  {
    q: "Почему некоторые обложки размыты и помечены 18+?",
    a: "Для комфортного просмотра сайта в транспорте, на учёбе или на работе все обложки и кадры с рейтингом 18+ размыты по умолчанию. При желании вы можете включить показ обложек без размытия в меню «Оформление» в правой части верхней шапки.",
  },
];

const FAQ_ITEMS_EN: Array<{ q: string; a: string }> = [
  {
    q: "I'm new to KOMA. Where should I start as a reader?",
    a: "Tap 'Roll a Story' on the Home page, browse live interior panels in the Frame Feed (/feed), or explore an active Oneshot Jam (/jams) for complete 8–14 page stories. Add finished works to your Personal Shelf and curate up to 6 favorite covers with personal notes on your Showcase!",
  },
  {
    q: "How do I publish my manga or vertical webtoon in 30 seconds?",
    a: "Click '+ New Title' in the header, choose 'Manga' or 'Webtoon / Manhwa', and drag-and-drop your page files (01.png, 02.png...) straight onto the studio storyboard. KOMA automatically orders pages, slices responsive WebP/AVIF tiles, sets the cover, and lets you publish Chapter 1 in one click.",
  },
  {
    q: "How is the Personal Shelf different from the Tier List?",
    a: "Your Personal Shelf is the centerpiece of your profile (inspired by Steam and Letterboxd): at the top sits your Favorites Showcase (up to 6 signature works with personal notes), followed by your Completed Bookshelf with collector badges ('First 100 Readers', 'Jam Reader'). The Tier List lives on its own tab with a warm, indie-friendly S–C scale ('Masterpiece', 'Captivating', 'Solid Pick', 'Cozy Mood') and PNG export.",
  },
  {
    q: "What are Comic Jams and why join them?",
    a: "Biweekly themed short-story sprints inspired by itch.io jams. Instead of burning out on Chapter 1 of a 200-chapter epic, you ship a complete 8–14 page oneshot, get immediate reader feedback, community voting, and front-page featuring.",
  },
  {
    q: "I'm a writer looking for an artist (or an artist looking for a script). Where do I find a co-creator?",
    a: "Open the Collaborations Board (/collabs). Filter listings by role (Artist, Writer, Colorist/Typesetter), scope (Oneshot Jam or Series), and terms (Passion, 50/50 Revshare, or Paid), inspect art samples, and connect directly via Telegram or Discord.",
  },
  {
    q: "How do creator tips work and does KOMA take a cut?",
    a: "KOMA takes 0% commission. Go to your Profile -> Profile Settings and add direct links to Boosty, Tribute, DonationAlerts, Kaspi, Patreon, or Ko-fi. Support buttons appear automatically on your title pages and at the end of every chapter.",
  },
  {
    q: "How do I hide spoilers in chapter comments?",
    a: "Check 'Blur as Spoiler' before posting your comment. Your message stays safely blurred until another reader chooses to reveal it.",
  },
  {
    q: "Why are 18+ covers blurred by default?",
    a: "So you can browse KOMA comfortably in public, at school, or at work, 18+ covers and frames are blurred by default. You can toggle unblurred 18+ thumbnails anytime in the Theme & Language menu in the top bar.",
  },
];

export function HelpPage() {
  const { isEn, tr } = useStudioLocale();
  const [activeTopic, setActiveTopic] = useState<HelpTopicTab | null>(null);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [supportOpen, setSupportOpen] = useState(false);
  const [donateOpen, setDonateOpen] = useState(false);

  const faqItems = isEn ? FAQ_ITEMS_EN : FAQ_ITEMS_RU;

  return (
    <AppShell>
      <div className="mx-auto max-w-[1040px] px-4 py-6 sm:px-8 sm:py-9 space-y-8">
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
                  {tr("Помощь и гид по KOMA", "Help & Platform Guide")}
                </h1>
              </div>
              <p className="max-w-2xl text-xs sm:text-sm text-[var(--koma-text-muted)]">
                {tr(
                  "Как всё устроено: как собрать свою книжную полку и витрину, как выложить мангу за полминуты, как работают ваншот-джемы и прямая поддержка авторов.",
                  "How KOMA works: curating your bookshelf & showcase, publishing manga in 30 seconds, joining oneshot jams, and supporting indie creators directly.",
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

        {/* 3 Top Cards */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
          <button
            type="button"
            onClick={() =>
              setActiveTopic((prev) => (prev === "rules" ? null : "rules"))
            }
            className={`flex items-start gap-3.5 rounded-2xl border p-4 text-left transition-all cursor-pointer ${
              activeTopic === "rules"
                ? "border-[var(--koma-accent)] bg-[var(--koma-surface-elevated)] shadow-md"
                : "border-[var(--koma-border)] bg-[var(--koma-surface)] hover:border-[var(--koma-border-strong)]"
            }`}
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-500/15 text-rose-400">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <div className="text-sm font-bold">
                {tr("Правила сообщества", "Community Rules")}
              </div>
              <p className="text-xs leading-relaxed text-[var(--koma-text-muted)]">
                {tr(
                  "Оригинальное авторство, маркировка 18+, культура фидбека и защита от спойлеров.",
                  "Original authorship, 18+ labeling, constructive feedback, and spoiler protection.",
                )}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              setActiveTopic((prev) =>
                prev === "changelog" ? null : "changelog",
              )
            }
            className={`flex items-start gap-3.5 rounded-2xl border p-4 text-left transition-all cursor-pointer ${
              activeTopic === "changelog"
                ? "border-[var(--koma-accent)] bg-[var(--koma-surface-elevated)] shadow-md"
                : "border-[var(--koma-border)] bg-[var(--koma-surface)] hover:border-[var(--koma-border-strong)]"
            }`}
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-300">
              <Megaphone className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <div className="text-sm font-bold">
                {tr("Обновления сайта", "Platform Updates")}
              </div>
              <p className="text-xs leading-relaxed text-[var(--koma-text-muted)]">
                {tr(
                  "Что нового: Личная полка и витрина, Ваншот-джемы, Доска коллабораций и быстрый релиз глав.",
                  "What's new: Personal Shelf & Showcase, Oneshot Jams, Collab Board, and 30-second chapter releases.",
                )}
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              setActiveTopic((prev) => (prev === "team" ? null : "team"))
            }
            className={`flex items-start gap-3.5 rounded-2xl border p-4 text-left transition-all cursor-pointer ${
              activeTopic === "team"
                ? "border-[var(--koma-accent)] bg-[var(--koma-surface-elevated)] shadow-md"
                : "border-[var(--koma-border)] bg-[var(--koma-surface)] hover:border-[var(--koma-border-strong)]"
            }`}
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-500/15 text-sky-300">
              <Users className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <div className="text-sm font-bold">
                {tr("Команда и кураторы", "Editorial & Curators")}
              </div>
              <p className="text-xs leading-relaxed text-[var(--koma-text-muted)]">
                {tr(
                  "Кто проводит джемы, модерирует витрину недели и кому написать с идеей или багом.",
                  "Who hosts jams, curates weekly spotlights, and handles support or bug reports.",
                )}
              </p>
            </div>
          </button>
        </div>

        {activeTopic === "rules" && (
          <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 space-y-3 text-xs">
            <h2 className="font-display text-2xl font-bold">
              {tr("Кодекс сообщества KOMA", "KOMA Community Code")}
            </h2>
            <ul className="list-disc pl-5 space-y-1.5 text-[var(--koma-text-muted)]">
              <li>
                <strong className="text-[var(--koma-text)]">
                  {tr(
                    "Только авторские и разрешённые работы:",
                    "Original & authorized works only:",
                  )}
                </strong>{" "}
                {tr(
                  "не загружайте чужие комиксы и пиратские переводы без согласия авторов.",
                  "do not upload unlicensed comics or scanlations without creator permission.",
                )}
              </li>
              <li>
                <strong className="text-[var(--koma-text)]">
                  {tr("Честная плашка 18+:", "Honest 18+ rating:")}
                </strong>{" "}
                {tr(
                  "взрослые темы и жёсткий хоррор разрешены, но строго с возрастным рейтингом 18+ и тегами предупреждений.",
                  "mature themes and intense horror are welcome when properly labeled 18+ with content warnings.",
                )}
              </li>
              <li>
                <strong className="text-[var(--koma-text)]">
                  {tr(
                    "Бережное отношение к инди-авторам:",
                    "Respect indie creators:",
                  )}
                </strong>{" "}
                {tr(
                  "за живыми историями стоят реальные художники и сценаристы — конструктивный разбор приветствуется, токсичность и травля удаляются.",
                  "real artists and writers stand behind every work — constructive critique is welcome, harassment is removed.",
                )}
              </li>
            </ul>
          </div>
        )}

        {activeTopic === "changelog" && (
          <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 space-y-3 text-xs">
            <h2 className="font-display text-2xl font-bold">
              {tr("Свежие обновления платформы", "Recent Platform Highlights")}
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3">
                <div className="font-bold text-[var(--koma-accent)]">
                  {tr(
                    "Личная полка и витрина Топ-6",
                    "Personal Shelf & Top-6 Showcase",
                  )}
                </div>
                <p className="mt-1 text-[var(--koma-text-muted)]">
                  {tr(
                    "Оформите любимые обложки с личной заметкой вверху профиля и собирайте бейджи «Первая сотня читателей» и «Читал на джеме».",
                    "Feature favorite covers with personal quotes at the top of your profile and earn 'First 100 Readers' and 'Jam Reader' badges.",
                  )}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3">
                <div className="font-bold text-[var(--koma-accent)]">
                  {tr(
                    "Ваншот-джемы, /feed и /collabs",
                    "Oneshot Jams, /feed & /collabs",
                  )}
                </div>
                <p className="mt-1 text-[var(--koma-text-muted)]">
                  {tr(
                    "Живая лента сцен без спойлеров, двухнедельные конкурсы коротких комиксов и доска поиска соавторов.",
                    "Spoiler-free interior frame feed, biweekly short-comic sprints, and a co-creator matchmaking board.",
                  )}
                </p>
              </div>
            </div>
          </div>
        )}

        {activeTopic === "team" && (
          <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 space-y-3 text-xs">
            <h2 className="font-display text-2xl font-bold">
              {tr("Редакция и поддержка", "Editorial & Support")}
            </h2>
            <p className="text-[var(--koma-text-muted)] leading-relaxed">
              {tr(
                "Кураторский аккаунт редакции и проведения джемов: ",
                "Official editorial & jam curator account: ",
              )}
              <Link
                to="/profile/koma_studio"
                className="font-bold text-[var(--koma-accent)] hover:underline"
              >
                @koma_studio
              </Link>
              {tr(
                ". По вопросам партнёрства, предложений новых тем для джемов или модерации используйте кнопку «Написать в поддержку» или почту ",
                ". For partnerships, jam theme ideas, or moderation inquiries, click 'Contact Support' or email ",
              )}
              <strong>support@koma.app</strong>.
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
