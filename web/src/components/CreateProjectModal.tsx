import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ImagePlus, Plus, Sparkles, X } from "lucide-react";
import { createProject, uploadMediaInstant } from "@/lib/api";
import {
  EXHAUSTIVE_GENRE_TAGS,
  formatContentWarning,
  formatGenreTag,
  formatReadingDuration,
  formatShowsReadingDuration,
  getContentWarningsForFormat,
} from "@/lib/genresAndDuration";
import { renderModeLabelLocalized, useStudioLocale } from "@/lib/studioI18n";
import { CoverThumbnail, pickBestUrl } from "@/components/TiledArtwork";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import {
  RENDER_MODE_FULL_LABELS,
  type ProjectDetailResponse,
  type RenderMode,
} from "@/types/koma";

interface CreateProjectModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (detail: ProjectDetailResponse) => void;
}

function slugifyTitle(raw: string): string {
  const map: Record<string, string> = {
    а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh",
    з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o",
    п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts",
    ч: "ch", ш: "sh", щ: "sch", ы: "y", э: "e", ю: "yu", я: "ya",
  };
  return raw
    .toLowerCase()
    .split("")
    .map((ch) => map[ch] ?? ch)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42);
}

function getFormatDescription(mode: RenderMode, isEn: boolean): string {
  if (isEn) {
    switch (mode) {
      case "mangaPagedRtl":
        return "Created as a private draft and listed in the catalog only after publishing Chapter 1. Opens the Manga Storyboard (Right-to-Left spreads and crisp screentones).";
      case "comicPagedLtr":
        return "Created as a private draft and listed after publishing Issue 1. Opens the Comic & Strip Storyboard (Left-to-Right pages, 1:1 / 4:5 swipe carousel, and Guided View zoom).";
      case "manhwaScroll":
        return "Created as a private draft and listed after publishing Episode 1. Opens the gapless Webtoon strip editor with automatic long-strip slicing and scroll triggers.";
      case "hybridComic":
        return "Created as a private draft. Opens the Interactive Comic builder with clickable hotspots directly on panels, progressive frame reveals, and branching paths.";
      case "visualNovel":
        return "Created as a private draft. Opens the Visual Novel studio with a 3-layer stage (background + character PNG sprites with speaker focus), weather, and typewriter voice.";
      case "lightNovel":
        return "Created as a private draft and listed after publishing Chapter 1. Opens the Light Novel book editor with clean prose typography, inline chapter illustrations, ambient BGM, and optional story choices.";
    }
  }
  switch (mode) {
    case "mangaPagedRtl":
      return "Тайтл создаётся как личный черновик и попадёт в каталог только после публикации первой главы. Откроется раскадровка манги (справа налево, развороты и режим чётких скринтонов).";
    case "comicPagedLtr":
      return "Тайтл создаётся как личный черновик и попадёт в каталог после публикации первого выпуска. Откроется раскадровка комикса и стрипов (слева направо, свайп-карусель 1:1 / 4:5 и умный зум по кадрам Guided View).";
    case "manhwaScroll":
      return "Тайтл создаётся как личный черновик и попадёт в каталог только после публикации первого эпизода. Откроется бесшовная лента вебтуна с умной авто-нарезкой длинных полос, блоками-воздухом и пипеткой фона.";
    case "hybridComic":
      return "Тайтл создаётся как личный черновик. Откроется конструктор интерактивного комикса с кликабельными хотспотами прямо на рисунке, пошаговым открытием кадров и развилками.";
    case "visualNovel":
      return "Тайтл создаётся как личный черновик. Откроется студия визуальной новеллы с 3-слойной сценой (фон + PNG-спрайты персонажей с авто-подсветкой говорящего), погодой и голосом печатной машинки.";
    case "lightNovel":
      return "Тайтл создаётся как личный черновик и попадёт в каталог после публикации первой главы. Откроется чистый книжный редактор ранобэ: вставка готового текста с авто-абзацами, иллюстрации внутри глав, фоновая музыка и необязательные развилки.";
  }
}

export function CreateProjectModal({
  open,
  onOpenChange,
  onCreated,
}: CreateProjectModalProps) {
  const navigate = useNavigate();
  const { locale, isEn, tr } = useStudioLocale();
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [synopsis, setSynopsis] = useState("");
  const [primaryFormat, setPrimaryFormat] = useState<RenderMode>("mangaPagedRtl");
  const [releaseStatus, setReleaseStatus] = useState("ongoing");
  const [releaseSchedule, setReleaseSchedule] = useState("Еженедельно");
  const [ageRating, setAgeRating] = useState("12+");
  const [estimatedMinutes, setEstimatedMinutes] = useState(15);
  const [customDuration, setCustomDuration] = useState(false);
  const [tags, setTags] = useState<string[]>(["Драма"]);
  const [customTagDraft, setCustomTagDraft] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [coverUrl, setCoverUrl] = useState<string | undefined>(undefined);
  const [coverThumbhash, setCoverThumbhash] = useState<string | undefined>(
    undefined,
  );
  const [uploadingCover, setUploadingCover] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSerialComic =
    primaryFormat === "mangaPagedRtl" ||
    primaryFormat === "comicPagedLtr" ||
    primaryFormat === "manhwaScroll" ||
    primaryFormat === "lightNovel";

  const toggleItem = (
    list: string[],
    setList: (v: string[]) => void,
    item: string,
  ) => {
    setList(
      list.includes(item) ? list.filter((x) => x !== item) : [...list, item],
    );
  };

  const handleUploadCover = async (file: File) => {
    setUploadingCover(true);
    setError(null);
    try {
      const ev = await uploadMediaInstant(file, { maxTileHeight: 1200 });
      const tile = ev.manifest?.tiles[0];
      const best = tile ? pickBestUrl(tile, 800) : undefined;
      if (!best)
        throw new Error(
          tr(
            "Не удалось обработать изображение обложки",
            "Failed to process cover image",
          ),
        );
      setCoverUrl(best);
      setCoverThumbhash(tile?.thumbhash);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr("Ошибка загрузки обложки", "Cover upload error"),
      );
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalSlug =
      slug.trim() ||
      slugifyTitle(title) ||
      `story-${Math.random().toString(36).slice(2, 7)}`;

    setSubmitting(true);
    setError(null);
    try {
      const created = await createProject({
        title: title.trim(),
        slug: finalSlug,
        subtitle: subtitle.trim(),
        synopsis: synopsis.trim(),
        primaryFormat,
        releaseStatus,
        ageRating,
        estimatedMinutes,
        tags,
        contentWarnings: warnings,
        coverUrl,
        coverThumbhash,
      });
      onCreated?.(created);
      onOpenChange(false);
      navigate(`/studio/${created.project.slug}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr("Ошибка создания проекта", "Failed to create project"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[86dvh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="shrink-0 border-b border-[var(--koma-border)] px-5 pt-5 pb-3.5">
          <DialogTitle className="flex items-center gap-2 pr-7 text-base sm:text-lg leading-snug">
            <Sparkles className="h-4 w-4 shrink-0 text-[var(--koma-accent)]" />
            {tr("Новое произведение (черновик)", "New Work (Draft)")}
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            {getFormatDescription(primaryFormat, isEn)}
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col min-h-0 overflow-hidden text-xs"
        >
          <div className="flex-1 overflow-y-auto px-5 py-3.5 space-y-3">
            {/* Optional Cover Upload + Title/Slug */}
            <div className="flex items-start gap-3.5">
              <div className="relative h-28 w-21 shrink-0 overflow-hidden rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)]">
                {coverUrl ? (
                  <>
                    <CoverThumbnail
                      url={coverUrl}
                      thumbhash={coverThumbhash}
                      alt={title || tr("Обложка", "Cover")}
                      className="h-full w-full"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setCoverUrl(undefined);
                        setCoverThumbhash(undefined);
                      }}
                      title={tr("Убрать обложку", "Remove cover")}
                      className="absolute right-1 top-1 rounded bg-black/75 p-0.5 text-white hover:bg-rose-600 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </>
                ) : (
                  <label className="flex h-full w-full flex-col items-center justify-center gap-1 p-1.5 text-center text-[10px] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer">
                    <ImagePlus className="h-4 w-4 text-[var(--koma-accent)]" />
                    <span>
                      {uploadingCover
                        ? tr("Сжатие...", "Compressing...")
                        : tr("Обложка 3:4", "Cover 3:4")}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadCover(f);
                        e.target.value = "";
                      }}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="block font-semibold mb-1">
                      {tr("Название", "Title")}
                    </label>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        if (!slug) setSlug(slugifyTitle(e.target.value));
                      }}
                      placeholder={tr(
                        "Эхо седьмого этажа",
                        "Echoes of the Seventh Floor",
                      )}
                      className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5 text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold mb-1">
                      {tr("Адрес (URL slug)", "URL Slug")}
                    </label>
                    <input
                      type="text"
                      required
                      value={slug}
                      onChange={(e) => setSlug(e.target.value.toLowerCase())}
                      placeholder="echo-floor-7"
                      className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5 text-xs font-mono-tech"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold mb-1">
                    {tr("Короткий слоган", "Short Tagline")}
                  </label>
                  <input
                    type="text"
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.target.value)}
                    placeholder={
                      isSerialComic
                        ? tr(
                            "Авторская история о небесных архивах и забытых городах",
                            "An original story of sky archives and forgotten cities",
                          )
                        : tr(
                            "Интерактивная история с развилками и живыми выборами",
                            "An interactive story with branching paths and live choices",
                          )
                    }
                    className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="col-span-2">
                <label className="block font-semibold mb-1">
                  {tr("Формат", "Format")}
                </label>
                <select
                  value={primaryFormat}
                  onChange={(e) => {
                    const nextFmt = e.target.value as RenderMode;
                    setPrimaryFormat(nextFmt);
                    const allowedWarnings = getContentWarningsForFormat(nextFmt);
                    setWarnings((prev) =>
                      prev.filter((w) => allowedWarnings.includes(w)),
                    );
                  }}
                  className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-1.5 text-xs"
                >
                  {(Object.keys(RENDER_MODE_FULL_LABELS) as RenderMode[]).map(
                    (k) => (
                      <option key={k} value={k}>
                        {renderModeLabelLocalized(k, locale, true)}
                      </option>
                    ),
                  )}
                </select>
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  {tr("Статус", "Status")}
                </label>
                <select
                  value={releaseStatus}
                  onChange={(e) => setReleaseStatus(e.target.value)}
                  className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-1.5 text-xs"
                >
                  <option value="ongoing">{tr("Выходит", "Ongoing")}</option>
                  <option value="completed">
                    {tr("Завершён", "Completed")}
                  </option>
                  <option value="oneshot">{tr("Ваншот", "Oneshot")}</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  {tr("Рейтинг", "Age Rating")}
                </label>
                <select
                  value={ageRating}
                  onChange={(e) => setAgeRating(e.target.value)}
                  className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-1.5 text-xs"
                >
                  <option value="0+">0+</option>
                  <option value="6+">6+</option>
                  <option value="12+">12+</option>
                  <option value="16+">16+</option>
                  <option value="18+">18+</option>
                </select>
              </div>
            </div>

            {isSerialComic && (
              <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)]/70 p-2.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">
                    {tr(
                      "Формат выпуска: по главам и томам",
                      "Release format: volumes & chapters",
                    )}
                  </span>
                  {releaseStatus === "ongoing" && (
                    <select
                      value={releaseSchedule}
                      onChange={(e) => setReleaseSchedule(e.target.value)}
                      className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-0.5 text-[11px]"
                    >
                      <option value="Еженедельно">
                        {tr("Выход: еженедельно", "Schedule: Weekly")}
                      </option>
                      <option value="Раз в 2 недели">
                        {tr("Выход: раз в 2 недели", "Schedule: Biweekly")}
                      </option>
                      <option value="Ежемесячно">
                        {tr("Выход: ежемесячно", "Schedule: Monthly")}
                      </option>
                      <option value="Свободный график">
                        {tr("Свободный график", "Flexible schedule")}
                      </option>
                    </select>
                  )}
                </div>
                <p className="text-[11px] text-[var(--koma-text-muted)] leading-snug">
                  {tr(
                    "Если не загружать обложку сейчас, она автоматически возьмётся с первой страницы главы.",
                    "If you skip uploading a cover now, KOMA will automatically use the first page of Chapter 1.",
                  )}
                </p>
              </div>
            )}

            {formatShowsReadingDuration(primaryFormat) && (
            <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)]/70 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  {tr(
                    "Примерное время чтения:",
                    "Estimated reading time:",
                  )}{" "}
                  <strong className="text-[var(--koma-accent)]">
                    {formatReadingDuration(estimatedMinutes, locale)}
                  </strong>
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={customDuration || estimatedMinutes > 90}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setCustomDuration(checked);
                      if (!checked && estimatedMinutes > 90) {
                        setEstimatedMinutes(90);
                      }
                    }}
                    className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
                  />
                  <span>{tr("Свой вариант", "Custom duration")}</span>
                </label>
              </div>

              {customDuration || estimatedMinutes > 90 ? (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={6000}
                    value={estimatedMinutes}
                    onChange={(e) =>
                      setEstimatedMinutes(
                        Math.max(1, Math.min(6000, Number(e.target.value) || 1)),
                      )
                    }
                    className="h-8 w-28 rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2.5 font-mono-tech text-xs font-bold"
                  />
                  <span className="text-[11px] text-[var(--koma-text-muted)]">
                    {tr("минут", "min")} →{" "}
                    <strong className="text-[var(--koma-text)]">
                      {formatReadingDuration(estimatedMinutes, locale)}
                    </strong>
                  </span>
                </div>
              ) : (
                <input
                  type="range"
                  min={5}
                  max={90}
                  step={5}
                  value={estimatedMinutes}
                  onChange={(e) => setEstimatedMinutes(Number(e.target.value))}
                  className="w-full accent-[var(--koma-accent)]"
                />
              )}
            </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block font-semibold">
                  {tr("Жанровые теги и сеттинг", "Genres & Setting")} ({tags.length})
                </label>
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={customTagDraft}
                    onChange={(e) => setCustomTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        const clean = customTagDraft.trim();
                        if (clean && !tags.includes(clean)) {
                          setTags([...tags, clean]);
                        }
                        setCustomTagDraft("");
                      }
                    }}
                    placeholder={tr("+ Свой тег...", "+ Custom tag...")}
                    className="h-6 w-32 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 text-[10px]"
                  />
                  {customTagDraft.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        const clean = customTagDraft.trim();
                        if (clean && !tags.includes(clean)) {
                          setTags([...tags, clean]);
                        }
                        setCustomTagDraft("");
                      }}
                      className="rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-1 text-[var(--koma-accent)] cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
              <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)]/50 p-2">
                {Array.from(new Set([...EXHAUSTIVE_GENRE_TAGS, ...tags])).map(
                  (tag) => {
                    const active = tags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleItem(tags, setTags, tag)}
                        className={`rounded border px-2 py-0.5 text-[11px] cursor-pointer ${
                          active
                            ? "border-[var(--koma-accent)] bg-[var(--koma-accent)] text-white font-medium"
                            : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                        }`}
                      >
                        {formatGenreTag(tag, locale)}
                      </button>
                    );
                  },
                )}
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">
                {tr(
                  "Контент-предупреждения до старта (необязательно)",
                  "Content warnings (optional)",
                )}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {getContentWarningsForFormat(primaryFormat).map((w) => {
                  const active = warnings.includes(w);
                  return (
                    <button
                      key={w}
                      type="button"
                      onClick={() => toggleItem(warnings, setWarnings, w)}
                      className={`rounded border px-2 py-1 text-[11px] cursor-pointer ${
                        active
                          ? "border-amber-500/60 bg-amber-500/20 text-amber-300"
                          : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)]"
                      }`}
                    >
                      {formatContentWarning(w, locale)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">
                {tr("Синопсис", "Synopsis")}
              </label>
              <textarea
                rows={2}
                value={synopsis}
                onChange={(e) => setSynopsis(e.target.value)}
                placeholder={tr(
                  "О чём эта история...",
                  "What is this story about...",
                )}
                className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5 text-xs"
              />
            </div>

            {error && (
              <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}
          </div>

          <div className="shrink-0 flex items-center justify-end gap-2 border-t border-[var(--koma-border)] bg-[var(--koma-surface)] px-5 py-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              {tr("Отмена", "Cancel")}
            </Button>
            <Button
              type="submit"
              variant="plate"
              size="sm"
              disabled={submitting || uploadingCover}
            >
              {submitting
                ? tr("Создаём...", "Creating...")
                : isMangaFormat(primaryFormat)
                  ? tr(
                      "Создать и перейти к страницам",
                      "Create & Upload Pages",
                    )
                  : primaryFormat === "manhwaScroll"
                    ? tr(
                        "Создать и перейти к ленте",
                        "Create & Upload Strip",
                      )
                    : primaryFormat === "lightNovel"
                      ? tr(
                          "Создать и написать главу",
                          "Create & Write Chapter",
                        )
                      : tr(
                          "Создать и открыть студию",
                          "Create & Open Studio",
                        )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function isMangaFormat(mode: RenderMode): boolean {
  return mode === "mangaPagedRtl";
}
