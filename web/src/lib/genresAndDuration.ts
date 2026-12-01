import type { AppLocale } from "@/lib/i18n";
import type { LibraryShelf, RenderMode } from "@/types/koma";

export const EXHAUSTIVE_GENRE_TAGS = [
  "Романтика",
  "Драма",
  "Фэнтези",
  "Тёмное фэнтези",
  "Боевое фэнтези",
  "Академия магии",
  "Славянское фэнтези",
  "Городское фэнтези",
  "Исекай / Попаданцы",
  "Регрессия / Реинкарнация",
  "ЛитРПГ / Система",
  "Культивация / Уся",
  "Отомэ / Вилланесса",
  "Научная фантастика (Sci-Fi)",
  "Киберпанк",
  "Стимпанк",
  "Космоопера",
  "Постапокалипсис",
  "Антиутопия",
  "Мистика",
  "Хоррор",
  "Триллер",
  "Детективный триллер",
  "Психология",
  "Детектив",
  "Нуар",
  "Экшен",
  "Комедийный боевик",
  "Приключения",
  "Повседневность",
  "Комедия",
  "Сверхъестественное",
  "Школа / Студенчество",
  "Историческое",
  "Сёнэн",
  "Сёдзё",
  "Сэйнэн",
  "Дзёсэй",
  "Меха",
  "Музыка",
  "Спорт",
  "Трагедия",
  "Фольклор",
  "Атмосфера",
  "Тайна",
  "Фанфик / Додзинси",
  "Ваншот",
] as const;

const GENRE_EN_MAP: Record<string, string> = {
  "Романтика": "Romance",
  "Драма": "Drama",
  "Фэнтези": "Fantasy",
  "Тёмное фэнтези": "Dark Fantasy",
  "Боевое фэнтези": "Action Fantasy",
  "Академия магии": "Magic Academy",
  "Славянское фэнтези": "Slavic Fantasy",
  "Фольклор": "Folklore",
  "Городское фэнтези": "Urban Fantasy",
  "Научная фантастика (Sci-Fi)": "Sci-Fi",
  "Научная фантастика": "Sci-Fi",
  "Фантастика": "Sci-Fi",
  "Киберпанк": "Cyberpunk",
  "Стимпанк": "Steampunk",
  "Космоопера": "Space Opera",
  "Постапокалипсис": "Post-Apocalyptic",
  "Антиутопия": "Dystopia",
  "Исекай / Попаданцы": "Isekai / Portal",
  "Исекай": "Isekai",
  "Регрессия / Реинкарнация": "Regression / Reincarnation",
  "ЛитРПГ / Система": "LitRPG / System",
  "ЛитРПГ": "LitRPG",
  "Культивация / Уся": "Cultivation / Wuxia",
  "Отомэ / Вилланесса": "Otome / Villainess",
  "Мистика": "Mysticism",
  "Тайна": "Mystery",
  "Атмосфера": "Atmospheric",
  "Хоррор": "Horror",
  "Ужасы": "Horror",
  "Триллер": "Thriller",
  "Детективный триллер": "Mystery Thriller",
  "Психология": "Psychological",
  "Детектив": "Detective",
  "Нуар": "Noir",
  "Экшен": "Action",
  "Боевик": "Action",
  "Комедийный боевик": "Action Comedy",
  "Приключения": "Adventure",
  "Повседневность": "Slice of Life",
  "Комедия": "Comedy",
  "Юмор": "Comedy",
  "Сверхъестественное": "Supernatural",
  "Школа / Студенчество": "School / Campus",
  "Школа": "School",
  "Историческое": "Historical",
  "История": "History",
  "Меха": "Mecha",
  "Музыка": "Music",
  "Спорт": "Sports",
  "Трагедия": "Tragedy",
  "Фанфик / Додзинси": "Fanwork / Doujinshi",
  "Ваншот": "Oneshot",
  "Сёнен": "Shonen",
  "Сёнэн": "Shonen",
  "Сёдзё": "Shojo",
  "Сэйнэн": "Seinen",
  "Дзёсэй": "Josei",
};

const GENRE_EN_LOWER: Record<string, string> = Object.fromEntries(
  Object.entries(GENRE_EN_MAP).map(([k, v]) => [k.toLowerCase(), v]),
);

export function formatGenreTag(tag: string, locale: AppLocale = "ru"): string {
  if (locale === "en") {
    return (
      GENRE_EN_MAP[tag] ?? GENRE_EN_LOWER[tag.trim().toLowerCase()] ?? tag
    );
  }
  return tag;
}

const WARNING_EN_MAP: Record<string, string> = {
  "Жестокость": "Violence",
  "Психологическое давление": "Psychological Distress",
  "Кровь / боди-хоррор": "Gore / Body Horror",
  "Ненормативная лексика": "Strong Language",
  "Мигающие эффекты": "Flashing Lights",
  "Громкие звуки": "Loud Sounds",
  "Скримеры": "Jumpscares",
  "Высота и открытые конструкции": "Heights & Vertigo",
  "Шторм и стихия": "Storm & Extreme Weather",
};

export function formatContentWarning(
  warning: string,
  locale: AppLocale = "ru",
): string {
  if (locale === "en") {
    return WARNING_EN_MAP[warning] ?? warning;
  }
  return warning;
}

export function getContentWarningsForFormat(mode?: RenderMode): string[] {
  const isLinear =
    mode === "mangaPagedRtl" ||
    mode === "comicPagedLtr" ||
    mode === "manhwaScroll" ||
    mode === "lightNovel";
  if (isLinear) {
    return [
      "Жестокость",
      "Психологическое давление",
      "Кровь / боди-хоррор",
      "Ненормативная лексика",
    ];
  }
  return [
    "Жестокость",
    "Психологическое давление",
    "Мигающие эффекты",
    "Громкие звуки",
    "Скримеры",
  ];
}

export function formatReleaseStatus(
  status: string,
  locale: AppLocale = "ru",
): string {
  if (locale === "en") {
    switch (status) {
      case "ongoing":
        return "Ongoing";
      case "completed":
        return "Completed";
      case "oneshot":
        return "Oneshot";
      default:
        return status;
    }
  }
  switch (status) {
    case "ongoing":
      return "Онгоинг";
    case "completed":
      return "Завершён";
    case "oneshot":
      return "Ваншот";
    default:
      return status;
  }
}

export function formatShelfLabel(
  shelf: LibraryShelf | string,
  locale: AppLocale = "ru",
): string {
  if (locale === "en") {
    switch (shelf) {
      case "none":
        return "Not in Lists";
      case "reading":
        return "Reading";
      case "planned":
        return "Plan to Read";
      case "completed":
        return "Completed";
      case "dropped":
        return "On Hold";
      default:
        return String(shelf);
    }
  }
  switch (shelf) {
    case "none":
      return "Не в списках";
    case "reading":
      return "Читаю";
    case "planned":
      return "В планах";
    case "completed":
      return "Прочитано";
    case "dropped":
      return "Отложено";
    default:
      return String(shelf);
  }
}

const RANK_EN_MAP: Record<string, string> = {
  "Новый читатель": "New Reader",
  "Любитель историй": "Story Fan",
  "Постоянный читатель": "Regular Reader",
  "Книголюб": "Bookworm",
  "Хранитель библиотеки": "Library Keeper",
  "Искатель историй": "Story Fan",
  "Хранитель томов": "Regular Reader",
  "Магистр свитков": "Bookworm",
  "Архивариус миров": "Library Keeper",
  "Легенда KOMA": "KOMA Legend",
};

export function formatReaderRank(
  rankTitle: string | null | undefined,
  locale: AppLocale = "ru",
): string {
  if (!rankTitle) return "";
  if (locale === "en") {
    return RANK_EN_MAP[rankTitle] ?? rankTitle;
  }
  return rankTitle;
}

const PLATFORM_ACHIEVEMENT_EN: Record<
  string,
  { title: string; description: string }
> = {
  read_1: {
    title: "First Chapter",
    description: "Open and start reading your first work on KOMA.",
  },
  read_3: {
    title: "Personal Shelf",
    description: "Read 3 different manga, manhwa, light novels, or visual novels.",
  },
  read_5: {
    title: "Regular Reader",
    description: "Read 5 works from the KOMA catalog.",
  },
  read_10: {
    title: "Story Collector",
    description: "Read 10 distinct works on the platform.",
  },
  streak_3: {
    title: "Ongoing Rhythm · 3 Days",
    description: "Read works 3 days in a row without a break.",
  },
  streak_7: {
    title: "Weekly Streak · 7 Days",
    description: "Maintain your daily reading streak for a full week.",
  },
  patron_heart: {
    title: "Author Support",
    description: "Support an indie work with your first like.",
  },
  curator: {
    title: "Library Keeper",
    description: "Add at least 3 works to your personal library.",
  },
  ending_hunter: {
    title: "All Branches",
    description: "Unlock 3 story endings across interactive works.",
  },
  frame_keeper: {
    title: "Saved Moment",
    description: "Save a favorite scene or panel bookmark.",
  },
};

export function formatAchievementRarity(
  rarity: string,
  locale: AppLocale = "ru",
): string {
  if (locale === "en") {
    switch (rarity) {
      case "common":
        return "Common";
      case "rare":
        return "Rare";
      case "epic":
        return "Epic";
      case "legendary":
        return "Legendary";
      default:
        return rarity;
    }
  }
  switch (rarity) {
    case "common":
      return "Обычное";
    case "rare":
      return "Редкое";
    case "epic":
      return "Эпическое";
    case "legendary":
      return "Легендарное";
    default:
      return rarity;
  }
}

export function formatPlatformAchievement(
  ach: {
    code: string;
    title: string;
    description: string;
    rarity: string;
  },
  locale: AppLocale = "ru",
): { title: string; description: string; rarityLabel: string } {
  if (locale === "en") {
    const mapped = PLATFORM_ACHIEVEMENT_EN[ach.code];
    return {
      title: mapped?.title ?? ach.title,
      description: mapped?.description ?? ach.description,
      rarityLabel: formatAchievementRarity(ach.rarity, "en"),
    };
  }
  return {
    title: ach.title,
    description: ach.description,
    rarityLabel: formatAchievementRarity(ach.rarity, "ru"),
  };
}

const STORY_ACHIEVEMENT_EN: Record<
  string,
  { title: string; description: string }
> = {
  "mirror-stars": {
    title: "Reflection of Distant Stars",
    description:
      "Spot night constellations in still water beneath the artificial noon.",
  },
  "true-sky-opened": {
    title: "Unsealed Dome",
    description:
      "Shut down the crane projector and restore the true night sky to the city.",
  },
  "wind-atrium-step": {
    title: "Breath of the Upper Atrium",
    description: "Scroll the vertical strip down to the lower city lights.",
  },
  "sector-07-dive": {
    title: "Dive into Sector 07",
    description:
      "Pass through the mirrored iris and uncover the city erased from maps.",
  },
};

export function formatStoryAchievementText(
  ach: {
    achId?: string;
    id?: string;
    title: string;
    description: string;
  },
  locale: AppLocale = "ru",
): { title: string; description: string } {
  if (locale === "en") {
    const key = ach.achId ?? ach.id ?? "";
    const mapped = STORY_ACHIEVEMENT_EN[key];
    if (mapped) return mapped;
  }
  return { title: ach.title, description: ach.description };
}

const JAM_TITLE_EN_MAP: Record<string, string> = {
  "Зимний Ваншот-Джем #04": "Winter Oneshot Jam #04",
  "Осенний Мистик-Спринт #03": "Autumn Noir Sprint #03",
  "Спринт Вебтун-Стрипов и 4-комы": "Webtoon & 4-Koma Strip Sprint",
};

export function formatJamBadge(
  badge: string | null | undefined,
  locale: AppLocale = "ru",
): string {
  if (!badge) return "";
  if (locale !== "en") return badge;
  if (badge.startsWith("Победитель · ")) {
    const rest = badge.slice("Победитель · ".length);
    return `Winner · ${JAM_TITLE_EN_MAP[rest] ?? rest}`;
  }
  return JAM_TITLE_EN_MAP[badge] ?? badge;
}

function pluralizeHoursRu(hours: number): string {
  const mod100 = Math.abs(hours) % 100;
  const mod10 = mod100 % 10;
  if (mod100 >= 11 && mod100 <= 19) return `${hours} часов`;
  if (mod10 === 1) return `${hours} час`;
  if (mod10 >= 2 && mod10 <= 4) return `${hours} часа`;
  return `${hours} часов`;
}

/**
 * Formats estimated reading / playthrough minutes:
 * - < 120 min -> "45 мин" / "45 min"
 * - >= 120 min -> converts into hours ("2 часа", "2 ч 30 мин", "5 часов" / "2 hrs", "2h 30m")
 */
export function formatReadingDuration(
  minutes: number | undefined,
  locale: AppLocale = "ru",
): string {
  const mins = Math.max(1, Math.round(minutes || 15));
  if (mins < 120) {
    return locale === "en" ? `${mins} min` : `${mins} мин`;
  }
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (locale === "en") {
    if (rem === 0) return `${hrs} ${hrs === 1 ? "hr" : "hrs"}`;
    return `${hrs}h ${rem}m`;
  }
  if (rem === 0) {
    return pluralizeHoursRu(hrs);
  }
  return `${hrs} ч ${rem} мин`;
}

/**
 * Reading duration slider & badge are shown only for interactive formats
 * (Visual Novels and Interactive Hybrid Comics), NOT Manga, Comics, Manhwa, or Light Novels.
 */
export function formatShowsReadingDuration(mode: RenderMode): boolean {
  return mode === "visualNovel" || mode === "hybridComic";
}
