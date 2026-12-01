import { useCallback } from "react";
import { useLocaleStore, type AppLocale } from "@/lib/i18n";
import type { RenderMode } from "@/types/koma";

export function useStudioLocale() {
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  const isEn = locale === "en";
  const tr = useCallback(
    (ru: string, en: string): string => (isEn ? en : ru),
    [isEn],
  );
  return { locale, setLocale, isEn, tr };
}

export function renderModeLabelLocalized(
  mode: RenderMode,
  locale: AppLocale,
  full = true,
): string {
  if (locale === "en") {
    switch (mode) {
      case "mangaPagedRtl":
        return full ? "Manga (Right-to-Left)" : "Manga";
      case "comicPagedLtr":
        return full ? "Comic / Strip (Left-to-Right)" : "Comic";
      case "manhwaScroll":
        return full ? "Webtoon / Manhwa (Scroll)" : "Webtoon";
      case "visualNovel":
        return full ? "Visual Novel" : "Novel";
      case "hybridComic":
        return full ? "Interactive Comic" : "Interactive";
      case "lightNovel":
        return full ? "Light Novel / Prose" : "Light Novel";
    }
  }
  switch (mode) {
    case "mangaPagedRtl":
      return full ? "Манга (справа налево)" : "Манга";
    case "comicPagedLtr":
      return full ? "Комикс / Стрип" : "Комикс";
    case "manhwaScroll":
      return full ? "Вебтун / Манхва" : "Манхва";
    case "visualNovel":
      return full ? "Визуальная новелла" : "Новелла";
    case "hybridComic":
      return full ? "Интерактивный комикс" : "Интерактив";
    case "lightNovel":
      return full ? "Ранобэ / Текстовая новелла" : "Ранобэ";
  }
}
