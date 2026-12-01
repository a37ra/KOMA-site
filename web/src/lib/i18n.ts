import { create } from "zustand";
import { persist } from "zustand/middleware";

export type AppLocale = "ru" | "en";

interface LocaleState {
  locale: AppLocale;
  setLocale: (locale: AppLocale) => void;
  toggleLocale: () => void;
}

export const useLocaleStore = create<LocaleState>()(
  persist(
    (set, get) => ({
      locale: "ru",
      setLocale: (locale) => {
        document.documentElement.lang = locale;
        set({ locale });
      },
      toggleLocale: () => {
        const next: AppLocale = get().locale === "ru" ? "en" : "ru";
        document.documentElement.lang = next;
        set({ locale: next });
      },
    }),
    { name: "koma-locale-v1" },
  ),
);

const DICT = {
  ru: {
    navCatalog: "Каталог",
    navFeed: "Лента кадров",
    navFeedShort: "Лента",
    navJams: "Джемы",
    navCollabs: "Коллабы",
    navStudio: "Конструктор",
    navAuthorHub: "Кабинет автора",
    navProfile: "Профиль",
    navNewTitle: "Новый тайтл",
    navCreateShort: "Создать",
    navSignIn: "Войти",
    footerTagline: "Манга, вебтуны, ранобэ и интерактивные визуальные новеллы",
    footerEdition: "KOMA · 2026",

    heroBadge: "Выбор редакции недели",
    heroSpotlightBadge: "В центре внимания",
    heroEyebrow: "Рекомендуемый релиз",
    heroOverviewLabel: "Описание",
    heroAuthorPrefix: "Автор",
    heroNonlinearHint:
      "Интерактивное повествование: выборы влияют на развитие сцен и открывают разные финалы.",
    heroReadBtn: "Читать",
    heroReadFirstChBtn: "Читать с первой главы",
    heroAddToLibBtn: "В библиотеку",
    heroSavedInLibBtn: "В библиотеке",
    heroAboutBtn: "Страница тайтла",
    heroDetailsBtn: "О тайтле",
    heroQrTitle: "Открыть на смартфоне по QR",
    searchOpenAria: "Открыть поиск",

    randomEyebrow: "Случайный тайтл",
    randomHeading: "Не знаете, что почитать?",
    randomBtn: "Выбрать историю",
    startReadingHeading: "Начните читать",
    continueReadingHint:
      "Вернитесь ровно на ту сцену или место скролла, где остановились.",
    startReadingHint:
      "Выберите тайтл — мы запомним главу, развилку и место чтения.",
    openCatalogBtn: "Открыть каталог",
    trendingEyebrow: "Что читают сейчас",
    trendingHeading: "В тренде",
    allCatalogLink: "Весь каталог",
    freshEyebrow: "Только что вышло",
    freshHeading: "Свежие главы",
    allUpdatesLink: "Все обновления",
    framesEyebrowShort: "Живая раскадровка",
    shelvesEyebrow: "Личный выбор сообщества",
    shelvesHeading: "Витрины и полки читателей",
    collectionsEyebrow: "Не знаешь, с чего начать",
    collectionsHeading: "Коллекции",
    goToCatalogLink: "Перейти в каталог",

    continueReading: "Продолжить чтение",
    stoppedAt: "Остановились на",

    catalogMetaPrefix: "Найдено тайтлов",
    catalogMetaSuffix: "",
    catalogHeading: "Каталог произведений",
    searchPlaceholder: "Название, автор или жанр...",
    filterAll: "Все",
    filterManga: "Манга",
    filterComic: "Комиксы",
    filterManhwa: "Манхва",
    filterNovel: "Новеллы",
    filterLightNovel: "Ранобэ",
    filterHybrid: "Интерактив",
    filterFiltersBtn: "Жанры и фильтры",
    filterStatusAll: "Все статусы",
    filterStatusOngoing: "Онгоинг",
    filterStatusCompleted: "Завершён",
    filterStatusOneshot: "Ваншот",
    filterDurationAll: "Любая длина",
    filterDurationShort: "До 10 мин",
    filterDurationMedium: "15–30 мин",
    filterDurationLong: "Вечернее чтение",
    filterSortFeatured: "Рекомендуемое",
    filterSortPopular: "Популярное",
    filterSortNewest: "Новинки",
    filterSortDuration: "По времени чтения",
    tagsIncludeHint: "Нажмите 1 раз, чтобы включить жанр (+), второй раз — исключить (−), третий — сбросить",
    emptyCatalog: "По выбранным фильтрам произведений не найдено.",
    resetFilters: "Сбросить фильтры",
    weeklyChoice: "Выбор недели",

    appearanceBtn: "Оформление",
    appearanceTitle: "Оформление и интерфейс",
    appearanceThemeDark: "Тёмная",
    appearanceThemeLight: "Светлая",
    appearanceLangLabel: "Язык интерфейса",
    appearanceAdultThumbLabel: "Обложки 18+ без размытия",
    appearanceAdultThumbHint: "По умолчанию 18+ карточки размыты в общественных местах",

    homeFramesEyebrow: "Живая витрина сцен",
    homeFramesTitle: "Кадры и завязки из свежих глав",
    homeOpenFeed: "Открыть всю ленту →",
    homeJamBannerChip: "Идёт приём работ",
    homeJamBannerSub: "Короткие законченные истории на 8–14 страниц · открытое голосование читателей",
    homeJamOpenBtn: "Смотреть работы и правила",
    homeCollabFindBtn: "Найти художника / сценариста",
    viewGrid: "Плитка",
    viewList: "Список",
    readFromCh1: "С 1-й главы →",

    feedEyebrow: "Живая витрина отрывков и кадров",
    feedTitle: "Лента сцен и отрывков",
    feedSubtitle:
      "Листайте кадры манги и вебтунов, реплики новелл и цепляющие отрывки ранобэ без спойлеров — и переходите к чтению в один клик.",
    feedHide18: "Скрыть 18+",
    feedJamsLink: "Стори-джемы",
    feedReadBtn: "Открыть этот момент",
    feedTitleBtn: "Карточка",

    jamsEyebrow: "Инкубатор коротких историй",
    jamsTitle: "Стори-джемы и ваншоты",
    jamsSubtitle:
      "Законченные истории за две недели: ваншоты на 8–14 страниц, короткие новеллы на 15–20 минут или повести до 20 000 знаков — идеальный формат для релиза без выгорания.",
    jamsFindCoauthor: "Найти соавтора на джем",
    jamsSubmitBtn: "Подать свою работу",
    jamsCreateAdmin: "Создать джем (Админ)",
    jamsTabActive: "Активные и скорые",
    jamsTabArchive: "Архив и победители",

    collabsEyebrow: "Сообщество авторов СНГ",
    collabsTitle: "Доска коллабораций",
    collabsSubtitle: "Сценаристы и авторы ранобэ находят художников и редакторов, а мангаки — колористов, тайперов и соавторов под ваншот или сериал.",
    collabsToJams: "К текущему ваншот-джему",
    collabsCreateBtn: "Разместить анкету",
    collabsLookingAll: "Кого ищут: Все",
    collabsLookingArtist: "Ищу художника",
    collabsLookingWriter: "Ищу сценариста",
    collabsLookingColorist: "Ищу колориста / тайпера",
    collabsLookingEditor: "Ищу редактора / бету",
    collabsScriptSample: "Логлайн / структура сценария",
    collabsProfileBtn: "Профиль",

    footerAbout: "Платформа авторской манги, вертикальных вебтунов, ранобэ, визуальных новелл и интерактивных комиксов.",
    footerColDiscover: "Открытия и форматы",
    footerColCommunity: "Сообщество авторов",
    footerColSupport: "Помощь и правила",
    footerSupportText: "Заметили ошибку, плагиат или отсутствие маркировки 18+? Напишите в поддержку или отправьте жалобу со страницы тайтла.",
    footerSupportBtn: "Написать в поддержку",
    footerCopyright: "© KOMA — библиотека авторских комиксов, манги и новелл",
    footerAdultNote: "Материалы 18+ защищены возрастным предупреждением при переходе к тайтлу",
  },
  en: {
    navCatalog: "Catalog",
    navFeed: "Frame Feed",
    navFeedShort: "Feed",
    navJams: "Jams",
    navCollabs: "Collabs",
    navStudio: "Studio",
    navAuthorHub: "Creator Hub",
    navProfile: "Profile",
    navNewTitle: "New Title",
    navCreateShort: "Create",
    navSignIn: "Sign In",
    footerTagline: "Manga, webtoons, light novels, and interactive visual novels",
    footerEdition: "KOMA · 2026",

    heroBadge: "Editorial Pick of the Week",
    heroSpotlightBadge: "Featured",
    heroEyebrow: "Featured Release",
    heroOverviewLabel: "Synopsis",
    heroAuthorPrefix: "Creator",
    heroNonlinearHint:
      "Interactive narrative: your choices shape scenes and unlock alternate endings.",
    heroReadBtn: "Read",
    heroReadFirstChBtn: "Read from Chapter 1",
    heroAddToLibBtn: "To Library",
    heroSavedInLibBtn: "In Library",
    heroAboutBtn: "Title Page",
    heroDetailsBtn: "Details",
    heroQrTitle: "Open on mobile via QR",
    searchOpenAria: "Open search",

    randomEyebrow: "Random Pick",
    randomHeading: "Not sure what to read?",
    randomBtn: "Roll a Story",
    startReadingHeading: "Start Reading",
    continueReadingHint:
      "Pick up right at the exact scene or scroll position where you left off.",
    startReadingHint:
      "Pick any title — we automatically save your chapter, branch, and scroll spot.",
    openCatalogBtn: "Browse Catalog",
    trendingEyebrow: "Popular Right Now",
    trendingHeading: "Trending",
    allCatalogLink: "Full Catalog",
    freshEyebrow: "Just Released",
    freshHeading: "Latest Chapters",
    allUpdatesLink: "All Updates",
    framesEyebrowShort: "Live Storyboards",
    shelvesEyebrow: "Curated by Readers",
    shelvesHeading: "Community Shelves",
    collectionsEyebrow: "Where to Begin",
    collectionsHeading: "Collections",
    goToCatalogLink: "Go to Catalog",

    continueReading: "Continue Reading",
    stoppedAt: "Paused at",

    catalogMetaPrefix: "Titles found",
    catalogMetaSuffix: "",
    catalogHeading: "Catalog",
    searchPlaceholder: "Search title, creator, or genre...",
    filterAll: "All",
    filterManga: "Manga",
    filterComic: "Comics",
    filterManhwa: "Manhwa",
    filterNovel: "Novels",
    filterLightNovel: "Light Novels",
    filterHybrid: "Interactive",
    filterFiltersBtn: "Genres & Filters",
    filterStatusAll: "All Statuses",
    filterStatusOngoing: "Ongoing",
    filterStatusCompleted: "Completed",
    filterStatusOneshot: "Oneshot",
    filterDurationAll: "Any Length",
    filterDurationShort: "Under 10 min",
    filterDurationMedium: "15–30 min",
    filterDurationLong: "Long read",
    filterSortFeatured: "Featured",
    filterSortPopular: "Popular",
    filterSortNewest: "Newest",
    filterSortDuration: "By Length",
    tagsIncludeHint: "1st click: include (+), 2nd click: exclude (−), 3rd click: clear",
    emptyCatalog: "No titles match the selected filters.",
    resetFilters: "Reset Filters",
    weeklyChoice: "Weekly Pick",

    appearanceBtn: "Appearance",
    appearanceTitle: "Appearance & Preferences",
    appearanceThemeDark: "Dark",
    appearanceThemeLight: "Light",
    appearanceLangLabel: "Interface Language",
    appearanceAdultThumbLabel: "Unblur 18+ Covers",
    appearanceAdultThumbHint: "18+ thumbnails stay blurred by default for safe public browsing",

    homeFramesEyebrow: "Live Panel Showcase",
    homeFramesTitle: "Frames & Hooks from Latest Chapters",
    homeOpenFeed: "Explore Full Feed →",
    homeJamBannerChip: "Submissions Open",
    homeJamBannerSub: "Complete 8–14 page oneshots · open community voting",
    homeJamOpenBtn: "Entries & Rules",
    homeCollabFindBtn: "Find Artist / Writer",
    viewGrid: "Grid",
    viewList: "List",
    readFromCh1: "Read Ch. 1 →",

    feedEyebrow: "Live Scenes & Excerpts",
    feedTitle: "Scene & Excerpt Feed",
    feedSubtitle:
      "Browse manga panels, webtoon frames, visual novel lines, and light novel book excerpts spoiler-free — jump into reading in one click.",
    feedHide18: "Hide 18+",
    feedJamsLink: "Story Jams",
    feedReadBtn: "Open this moment",
    feedTitleBtn: "Details",

    jamsEyebrow: "Short-Form Story Jams",
    jamsTitle: "Story Jams & Oneshots",
    jamsSubtitle:
      "Complete stories in two weeks: 8–14 page oneshots, 15–20 min visual novels, or novellas up to 20,000 chars — ship without burnout.",
    jamsFindCoauthor: "Find Jam Teammate",
    jamsSubmitBtn: "Submit Entry",
    jamsCreateAdmin: "Create Jam (Admin)",
    jamsTabActive: "Active & Upcoming",
    jamsTabArchive: "Archive & Winners",

    collabsEyebrow: "Creator Co-op Board",
    collabsTitle: "Collaborations Board",
    collabsSubtitle: "Writers and light novelists team up with manga artists, illustrators, colorists, letterers, and editors for oneshots and series.",
    collabsToJams: "View Active Jam",
    collabsCreateBtn: "Post Listing",
    collabsLookingAll: "Looking for: All",
    collabsLookingArtist: "Looking for Artist",
    collabsLookingWriter: "Looking for Writer",
    collabsLookingColorist: "Looking for Colorist / Letterer",
    collabsLookingEditor: "Looking for Editor / Beta",
    collabsScriptSample: "Script Logline & Breakdown",
    collabsProfileBtn: "Profile",

    footerAbout: "Indie platform for original manga, vertical webtoons, light novels, visual novels, and interactive comics.",
    footerColDiscover: "Discover & Formats",
    footerColCommunity: "Creator Community",
    footerColSupport: "Safety & Support",
    footerSupportText: "Spotted a bug, copyright issue, or missing 18+ tag? Contact support or report directly from any title page.",
    footerSupportBtn: "Contact Support",
    footerCopyright: "© KOMA — Indie Manga, Webtoon & Visual Novel Library",
    footerAdultNote: "18+ titles display a mandatory age warning gate before reading",
  },
} as const;

export type TranslationKey = keyof typeof DICT.ru;

export function useT() {
  const locale = useLocaleStore((s) => s.locale);
  const toggleLocale = useLocaleStore((s) => s.toggleLocale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  return {
    locale,
    setLocale,
    toggleLocale,
    t: (key: TranslationKey): string => DICT[locale][key],
  };
}
