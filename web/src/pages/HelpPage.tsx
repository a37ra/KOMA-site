import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  BookCheck,
  ChevronDown,
  CircleHelp,
  EyeOff,
  Gavel,
  Heart,
  LifeBuoy,
  Megaphone,
  MessageSquareHeart,
  Scale,
  ScrollText,
  ShieldAlert,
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

interface RuleSectionItem {
  badge: string;
  title: string;
  points: string[];
  icon: "copyright" | "age" | "quality" | "comments" | "fair" | "moderation";
}

const COMMUNITY_RULES_RU: RuleSectionItem[] = [
  {
    badge: "Раздел 01",
    title: "Авторские права и допустимые публикации",
    icon: "copyright",
    points: [
      "На KOMA разрешена публикация собственных авторских работ (манга, манхва/вебтуны, комиксы, стрипы, ранобэ/текстовые новеллы, интерактивные комиксы и визуальные новеллы), совместных работ соавторов, а также переводов и адаптаций при наличии разрешения автора или открытой лицензии.",
      "Запрещено выдавать чужие иллюстрации, сценарии или коммерческие переводы за свои, а также перезаливать страницы со сторонних сайтов с чужими рекламными водяными знаками.",
      "Фан-комиксы (додзинси) по известным вселенным разрешены при честном указании первоисточника в описании и отсутствии коммерческого обмана читателей.",
      "При поступлении обоснованной жалобы от правообладателя спорная глава или тайтл скрывается либо удаляется редакцией KOMA с обязательным уведомлением автора.",
    ],
  },
  {
    badge: "Раздел 02",
    title: "Возрастные рейтинги (0+ / 12+ / 16+ / 18+) и контент-предупреждения",
    icon: "age",
    points: [
      "0+ и 12+: спокойные приключенческие, повседневные, комедийные и фэнтезийные истории без откровенных сцен и натуралистичной жестокости.",
      "16+: умеренная боевая жестокость, мрачная драма, психологическое напряжение, редкая грубая лексика в речи персонажей.",
      "18+ (обязательная маркировка): любые откровенные или эротические сцены, жёсткий боди-хоррор, расчленёнка, тяжёлые психологические триггеры (суицидальные мотивы, насилие). Автор обязан выставить рейтинг 18+ и соответствующие теги предупреждений.",
      "Категорически запрещён контент, нарушающий законодательство (эксплуатация несовершеннолетних в любом виде, реальные призывы к насилию, терроризму, суициду или разжиганию ненависти) - такие публикации удаляются немедленно с бессрочной блокировкой аккаунта.",
    ],
  },
  {
    badge: "Раздел 03",
    title: "Качество оформления тайтлов, обложек и глав",
    icon: "quality",
    points: [
      "Обложка должна соответствовать содержанию произведения, иметь читаемое разрешение и не содержать шок-контента или агрессивного кликбейта.",
      "Запрещена публикация пустых глав-заглушек («скоро залью», 1 белый лист, реклама стороннего канала вместо главы) ради искусственного подъёма в ленте обновлений.",
      "Название, синопсис и жанровые теги должны честно описывать произведение: намеренный спам всеми жанрами подряд модерируется.",
    ],
  },
  {
    badge: "Раздел 04",
    title: "Культура комментариев, форматирование и анти-спойлер этикет",
    icon: "comments",
    points: [
      "Любые сюжетные спойлеры (смерти героев, твисты будущих глав, развязки и секретные концовки) обязательно скрывайте тегом ||спойлер|| (как в Telegram, либо через кнопку «Спойлер» над полем ввода). Открытые спойлеры удаляются.",
      "Поддерживается живое форматирование: **жирный**, *курсив*, __подчёркнутый__, ~~зачёркнутый~~, `моноширинный` и ||спойлер|| - используйте его для выразительных рецензий, а не для визуального мусора.",
      "Конструктивная критика рисовки, темпа и сюжета приветствуется! Запрещены личные оскорбления автора или читателей, травля, доксинг, переход на личности, политические провокации и агрессивный флуд.",
      "В комментариях запрещены спам, фишинговые ссылки, казино, несогласованная реклама сторонних площадок и попрошайничество.",
    ],
  },
  {
    badge: "Раздел 05",
    title: "Честные оценки (зелёное и разбитое сердце), рейтинги и джемы",
    icon: "fair",
    points: [
      "Оценивайте комментарии по делу: зелёное сердечко поднимает полезные отзывы и теории в сортировке «Популярные», а красное разбитое сердечко сигнализирует о нерелевантном флуде.",
      "Строго запрещено создание мультиаккаунтов (твинков) и использование скриптов для накрутки просмотров, лайков тайтлов, сердечек в комментариях или голосов в комикс-джемах.",
      "При обнаружении накрутки на джеме работа снимается с голосования, а связанные твинк-аккаунты блокируются.",
    ],
  },
  {
    badge: "Раздел 06",
    title: "Модерация KOMA, уведомления о причинах и апелляции",
    icon: "moderation",
    points: [
      "Модерацию каталога, проведение комикс-джемов и разбор обращений ведёт редакция KOMA. Сотрудники редакции никогда не запрашивают ваш пароль в личных сообщениях.",
      "Прозрачность решений: если модератор удаляет отдельную главу, скрывает или удаляет произведение целиком либо удаляет комментарий, автору автоматически приходит системное уведомление в колокольчик с точной причиной.",
      "При блокировке (бане) аккаунта все активные сессии пользователя мгновенно завершаются, а при попытке входа отображается причина блокировки.",
      "Если вы устранили нарушение или считаете решение ошибочным, напишите через кнопку «Написать в поддержку» на этой странице - каждое обращение рассматривается человеком.",
    ],
  },
];

const COMMUNITY_RULES_EN: RuleSectionItem[] = [
  {
    badge: "Section 01",
    title: "Copyright & Allowed Publications",
    icon: "copyright",
    points: [
      "KOMA welcomes original indie manga, manhwa/webtoons, comics, strips, light novels, hybrid comics, and visual novels, co-authored works, and authorized translations with creator permission.",
      "Do not impersonate other artists or re-upload unlicensed commercial rips or pages watermarked by third-party aggregators.",
      "Fan comics (doujinshi) are welcome when clearly credited in the synopsis without misleading readers.",
      "Valid copyright reports are reviewed by the KOMA moderation team; infringing chapters or titles are removed with a reason notification sent to the uploader.",
    ],
  },
  {
    badge: "Section 02",
    title: "Age Ratings (0+ / 12+ / 16+ / 18+) & Content Warnings",
    icon: "age",
    points: [
      "0+ and 12+: general slice-of-life, adventure, comedy, and fantasy suitable for broad audiences.",
      "16+: moderate action violence, dark drama, psychological tension, or mild profanity.",
      "18+ (mandatory tag): explicit mature themes, graphic gore/body horror, or heavy psychological triggers. Creators must set the 18+ rating and appropriate content warning tags.",
      "Illegal content (any depiction of minor exploitation, real-world violence incitement, terrorism, self-harm encouragement, or hate speech) results in immediate removal and permanent account ban.",
    ],
  },
  {
    badge: "Section 03",
    title: "Cover, Chapter & Metadata Standards",
    icon: "quality",
    points: [
      "Covers must accurately represent the work in crisp PNG/JPG/WebP resolution without shock imagery.",
      "Empty placeholder chapters ('coming soon', single blank image, or pure ad banners) meant to bump Recent Releases are removed.",
      "Use accurate genre tags rather than spamming unrelated tags for search visibility.",
    ],
  },
  {
    badge: "Section 04",
    title: "Comment Etiquette, Formatting & Spoiler Rules",
    icon: "comments",
    points: [
      "Always wrap plot twists, major reveals, and endings inside Telegram-style ||spoiler|| bars (or use the Spoiler button in the toolbar). Unmarked spoilers are deleted.",
      "Inline formatting (**bold**, *italic*, __underline__, ~~strikethrough~~, `code`, ||spoiler||) is provided for expressive reviews - do not abuse it for visual spam.",
      "Constructive critique of art and pacing is encouraged; personal insults, creator harassment, doxxing, and political flamewars are strictly forbidden.",
      "Spam, phishing URLs, gambling ads, and unsolicited channel promotions are removed.",
    ],
  },
  {
    badge: "Section 05",
    title: "Fair Voting (Green Heart & Red Broken Heart) & Jams",
    icon: "fair",
    points: [
      "Use the Green Heart to highlight thoughtful comments in Popular sort, and the Red Broken Heart for off-topic noise.",
      "Creating alt accounts or scripts to manipulate views, title likes, comment hearts, or Comic Jam votes is strictly prohibited.",
    ],
  },
  {
    badge: "Section 06",
    title: "Moderation, Reason Notifications & Appeals",
    icon: "moderation",
    points: [
      "Official platform curation and moderation is handled by the KOMA editorial team. Moderators will never ask for your password.",
      "Every chapter deletion, title removal/hiding, or comment removal includes a mandatory reason delivered straight to the author's notification bell.",
      "Account bans immediately revoke all active sessions and display the exact ban reason on sign-in. You may submit an appeal anytime via 'Contact Support'.",
    ],
  },
];

const FAQ_ITEMS_RU: Array<{ q: string; a: string }> = [
  {
    q: "Я только зашёл на KOMA. С чего начать читателю?",
    a: "Откройте свежие релизы в каталоге, полистайте живые фреймы в «Ленте кадров» (/feed) или загляните в активный «Ваншот-джем» (/jams). Добавляйте прочитанные работы на свою «Личную полку» и собирайте витрину из 6 любимых обложек со своими заметками!",
  },
  {
    q: "Как выложить свою мангу или вертикальный вебтун за 30 секунд?",
    a: "Нажмите «Новый тайтл» в верхней шапке, выберите формат «Манга» или «Вебтун / Манхва» и перетащите папку со страницами (01.png, 02.png...) прямо на экран студии. Движок сам пронумерует кадры, нарежет адаптивные WebP-тайлы без потери чёткости, поставит обложку и позволит опубликовать главу в один клик.",
  },
  {
    q: "Как опубликовать ранобэ или текстовую новеллу?",
    a: "Нажмите «Новый тайтл» и выберите формат «Ранобэ / Текстовая новелла». В студии откроется чистый книжный редактор без лишних кнопок: вставляйте готовый текст (он сам аккуратно разобьётся по абзацам), при желании прикрепляйте книжные иллюстрации и музыку, а читатели получат настройки шрифта с засечками, отступов и бумажных тем (Сепия, Бумага, Тёмная).",
  },
  {
    q: "Какие инструменты есть для авторов манхвы и вебтунов?",
    a: "Загружайте целые главы одним .zip-архивом или сверхдлинные холсты до 85 000px — умный слайсер сам ищет однотонные зазоры между кадрами, чтобы не разрезать реплики и лица. Доступны пипетка HEX-фона с края рисунка, блоки-воздух с плавным градиентом, звук на скролле, рамка смартфона 390×844, командные пины правок и кросс-пост экспорт под Webtoon (800×1280) и Tapas (940px).",
  },
  {
    q: "Как перейти к следующей главе в читалке?",
    a: "Как на привычных манга-площадках: когда вы дочитали до последней страницы главы на телефоне или компьютере, просто нажмите на край экрана вперёд (или на плашку «Следующая глава» внизу вебтуна) - читалка сразу откроет следующую главу.",
  },
  {
    q: "Как спрятать спойлер и отформатировать текст в комментариях?",
    a: "В комментариях работает разметка как в Telegram: оберните спойлер в двойные палочки ||вот так||, выделите **жирным** или *курсивом*, либо просто выделите фразу мышкой / пальцем и нажмите кнопку «Спойлер» на панели над полем ввода.",
  },
  {
    q: "Как работают сердечки под комментариями?",
    a: "Зелёное сердечко поднимает полезные и остроумные комментарии в сортировке «Популярные», а красное разбитое сердечко показывает несогласие или оффтоп. Нажатие повторно снимает вашу оценку.",
  },
  {
    q: "Как автору подключить донаты и берёт ли KOMA комиссию?",
    a: "Комиссия площадки - 0%. Откройте свой профиль -> «Редактировать профиль» и вставьте прямые ссылки на Boosty, Tribute (Telegram), DonationAlerts, Kaspi или Ko-fi. Кнопки поддержки появятся на странице ваших тайтлов и в конце каждой главы.",
  },
  {
    q: "Что делать, если мою главу или тайтл скрыли модераторы?",
    a: "Проверьте иконку колокольчика в верхней шапке: при любом действии модерации вам приходит уведомление с точной причиной (например, забыли поставить рейтинг 18+ или загрузилась пустая глава). После исправления напишите в поддержку.",
  },
  {
    q: "Почему некоторые обложки размыты и помечены 18+?",
    a: "Для комфортного просмотра сайта в транспорте, на учёбе или на работе обложки с рейтингом 18+ размыты по умолчанию. Переключить показ можно в меню «Оформление» в правой части верхней шапки.",
  },
];

const FAQ_ITEMS_EN: Array<{ q: string; a: string }> = [
  {
    q: "I'm new to KOMA. Where should I start as a reader?",
    a: "Browse the catalog, explore live interior panels in the Frame Feed (/feed), or check out an active Oneshot Jam (/jams). Save works to your Personal Shelf and curate up to 6 favorite covers on your profile Showcase!",
  },
  {
    q: "How do I publish my manga or vertical webtoon in 30 seconds?",
    a: "Click '+ New Title' in the header, choose 'Manga' or 'Webtoon / Manhwa', and drag-and-drop your page files (01.png, 02.png...) straight onto the studio storyboard. KOMA slices responsive WebP tiles automatically and lets you publish in one click.",
  },
  {
    q: "How do I publish a Light Novel or interactive prose book?",
    a: "Click '+ New Title' and select 'Light Novel'. The studio opens a clean book editor where pasted manuscripts split cleanly into paragraphs, with optional inline chapter illustrations, ambient music, choices, and reader controls for serif/sans fonts, line spacing, and Sepia/Paper/Dark book themes.",
  },
  {
    q: "What pro tools are available for Webtoon & Manhwa creators?",
    a: "Upload full episodes via .zip archive or ultra-tall canvases up to 85,000px — KOMA's smart gutter slicer avoids cutting through faces or speech bubbles. You also get an edge HEX eyedropper, gradient air spacers, scroll BGM/SFX triggers, a 390×844 phone preview frame, team review pins, and 1-click Webtoon (800×1280) & Tapas (940px) export.",
  },
  {
    q: "How do I jump to the next chapter while reading?",
    a: "When you reach the last page of a chapter on mobile or desktop, simply tap/click forward on the screen (or tap the Next Chapter banner at the bottom of a webtoon strip) to open the next chapter seamlessly.",
  },
  {
    q: "How do inline spoilers and formatting work in comments?",
    a: "Use Telegram-style syntax: wrap spoilers inside ||double pipes||, write **bold** or *italic*, or highlight text and click the 'Spoiler' button in the comment toolbar.",
  },
  {
    q: "How do the green heart and broken red heart comment votes work?",
    a: "The green heart boosts helpful reviews in 'Popular' sort, while the red broken heart marks off-topic posts. Click again anytime to toggle your vote off.",
  },
  {
    q: "How do creator tips work and does KOMA take a cut?",
    a: "KOMA takes 0% commission. Add your direct Boosty, Tribute, DonationAlerts, Kaspi, Patreon, or Ko-fi links in Profile Settings.",
  },
  {
    q: "What if my chapter or work was hidden or removed by moderation?",
    a: "Check the Notification Bell in the top bar: every moderation action includes the exact reason so you know what happened or how to appeal via Support.",
  },
  {
    q: "Why are 18+ covers blurred by default?",
    a: "18+ covers are blurred by default for safe browsing in public and can be toggled anytime in the Theme & Language menu.",
  },
];

function RuleIcon({ kind }: { kind: RuleSectionItem["icon"] }) {
  switch (kind) {
    case "copyright":
      return <Scale className="h-4 w-4 text-[var(--koma-accent)]" />;
    case "age":
      return <EyeOff className="h-4 w-4 text-rose-400" />;
    case "quality":
      return <BookCheck className="h-4 w-4 text-emerald-400" />;
    case "comments":
      return <MessageSquareHeart className="h-4 w-4 text-sky-400" />;
    case "fair":
      return <Heart className="h-4 w-4 text-emerald-400" />;
    case "moderation":
      return <Gavel className="h-4 w-4 text-amber-300" />;
  }
}

export function HelpPage() {
  const { isEn, tr } = useStudioLocale();
  const [searchParams] = useSearchParams();
  const [activeTopic, setActiveTopic] = useState<HelpTopicTab | null>("rules");
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [supportOpen, setSupportOpen] = useState(false);
  const [donateOpen, setDonateOpen] = useState(false);

  useEffect(() => {
    const topic = searchParams.get("topic");
    if (topic === "rules" || topic === "changelog" || topic === "team") {
      setActiveTopic(topic);
    }
  }, [searchParams]);

  const faqItems = isEn ? FAQ_ITEMS_EN : FAQ_ITEMS_RU;
  const ruleSections = isEn ? COMMUNITY_RULES_EN : COMMUNITY_RULES_RU;

  return (
    <AppShell>
      <div className="mx-auto max-w-[1080px] px-4 py-6 sm:px-8 sm:py-9 space-y-8">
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
                  {tr("Помощь и правила KOMA", "Help & Community Rules")}
                </h1>
              </div>
              <p className="max-w-2xl text-xs sm:text-sm text-[var(--koma-text-muted)]">
                {tr(
                  "Полный кодекс сообщества, правила публикации манги и комментариев, ответы на частые вопросы и связь с редакцией KOMA.",
                  "Complete community guidelines, manga & comment rules, frequently asked questions, and direct contact with KOMA Support.",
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

        {/* 3 Top Topic Switcher Cards */}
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
                  "Авторские права, маркировка 0+..18+, правила комментариев, спойлеров и модерации.",
                  "Copyrights, 0+..18+ ratings, comment & spoiler rules, and moderation policy.",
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
                {tr("Возможности платформы", "Platform Highlights")}
              </div>
              <p className="text-xs leading-relaxed text-[var(--koma-text-muted)]">
                {tr(
                  "Боковая панель читалки, переход между главами в 1 тап, оценки-сердечки и личная полка.",
                  "Slide-over reader settings, 1-tap chapter transitions, heart votes, and personal shelf.",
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
                {tr("Редакция и модерация", "Editorial & Moderation")}
              </div>
              <p className="text-xs leading-relaxed text-[var(--koma-text-muted)]">
                {tr(
                  "Кто проводит джемы, модерирует каталог и куда обратиться по вопросам апелляций.",
                  "Who hosts jams, moderates the catalog, and handles support or appeals.",
                )}
              </p>
            </div>
          </button>
        </div>

        {/* Exhaustive Community Rules Block */}
        {activeTopic === "rules" && (
          <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 sm:p-7 space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--koma-border)] pb-4">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 font-mono-tech text-[10px] font-bold uppercase tracking-widest text-[var(--koma-accent)]">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>{tr("Официальный регламент", "Official Code of Conduct")}</span>
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold">
                  {tr("Кодекс и правила сообщества KOMA", "KOMA Community Code & Rules")}
                </h2>
              </div>
              <span className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-1.5 text-[11px] text-[var(--koma-text-muted)]">
                {tr("Модерация:", "Moderation:")}{" "}
                <strong className="text-[var(--koma-accent)]">
                  {tr("Редакция KOMA", "KOMA Editorial")}
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {ruleSections.map((sec) => (
                <div
                  key={sec.badge}
                  className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-4 space-y-2.5"
                >
                  <div className="flex items-center gap-2">
                    <RuleIcon kind={sec.icon} />
                    <span className="font-mono-tech text-[10px] uppercase tracking-wider text-[var(--koma-text-muted)]">
                      {sec.badge}
                    </span>
                  </div>
                  <h3 className="font-display text-lg font-bold leading-snug text-[var(--koma-text)]">
                    {sec.title}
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
          </div>
        )}

        {activeTopic === "changelog" && (
          <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 space-y-3 text-xs">
            <h2 className="font-display text-2xl font-bold">
              {tr("Ключевые возможности KOMA", "Key Platform Features")}
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3.5">
                <div className="font-bold text-[var(--koma-accent)]">
                  {tr(
                    "Удобная читалка с боковой панелью и переходом глав",
                    "Slide-Over Reader & 1-Tap Next Chapter",
                  )}
                </div>
                <p className="mt-1 text-[var(--koma-text-muted)] leading-relaxed">
                  {tr(
                    "Настраивайте режим чтения, яркость, ширину контейнера и область нажатия без закрытия страницы манги, а в конце главы переходите к следующей одним нажатием на экран.",
                    "Adjust reading mode, brightness, container width, and tap zones live beside your manga page, and advance to the next chapter with a single tap at chapter end.",
                  )}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3.5">
                <div className="font-bold text-[var(--koma-accent)]">
                  {tr(
                    "Живое обсуждение со спойлерами и сердечками",
                    "Rich Discussions with Inline Spoilers & Heart Votes",
                  )}
                </div>
                <p className="mt-1 text-[var(--koma-text-muted)] leading-relaxed">
                  {tr(
                    "Форматируйте комментарии как в Telegram (жирный, курсив, ||спойлер||), сортируйте по популярности и оценивайте зелёным или разбитым красным сердечком.",
                    "Format comments with Telegram-style syntax (**bold**, *italic*, ||spoiler||), sort by popularity, and react with green or broken red hearts.",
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
                "Модерацию каталога, обратную связь и проведение комикс-джемов курирует редакция KOMA. По вопросам партнёрства, апелляций по модерации, предложений тем для джемов или сообщений об ошибках используйте кнопку «Написать в поддержку» или почту ",
                "Catalog moderation, creator support, and comic jams are run by the KOMA Editorial Team. For partnerships, moderation appeals, jam theme ideas, or bug reports, click 'Contact Support' or email ",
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
