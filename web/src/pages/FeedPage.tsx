import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowUpRight,
  Award,
  BookOpen,
  EyeOff,
  GitBranch,
  Heart,
  LayoutGrid,
  Play,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { fetchFeedFrames } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { renderModeLabelLocalized, useStudioLocale } from "@/lib/studioI18n";
import { useReaderSettingsStore } from "@/store/readerSettingsStore";
import {
  type FeedFrameDto,
  type RenderMode,
} from "@/types/koma";
import { AppShell } from "@/components/AppShell";
import { CoverThumbnail } from "@/components/TiledArtwork";
import {
  AgeWarningModal,
  isMatureConfirmedForSlug,
  recordMatureConfirmation,
} from "@/components/SafetyAndSupportModals";
import { Button } from "@/components/ui/Button";

type FormatFilter = "all" | RenderMode;
type FeedLayoutMode = "masonry" | "swipe";

export function FeedPage() {
  const navigate = useNavigate();
  const { t } = useT();
  const { locale, tr } = useStudioLocale();
  const showAdultThumbnails = useReaderSettingsStore((s) => s.showAdultThumbnails);
  const [rawFrames, setRawFrames] = useState<FeedFrameDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [format, setFormat] = useState<FormatFilter>("all");
  const [hideAdult, setHideAdult] = useState(false);
  const [layoutMode, setLayoutMode] = useState<FeedLayoutMode>(() =>
    typeof window !== "undefined" && window.innerWidth < 768
      ? "swipe"
      : "masonry",
  );
  const [rounds, setRounds] = useState(2);

  const [pendingGateFrame, setPendingGateFrame] = useState<{
    frame: FeedFrameDto;
    targetUrl: string;
  } | null>(null);
  const [, setAdultRefreshTick] = useState(0);

  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchFeedFrames({ format, hideAdult })
      .then((list) => {
        if (!cancelled) {
          setRawFrames(list);
          setRounds(2);
        }
      })
      .catch(() => {
        if (!cancelled) setRawFrames([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [format, hideAdult]);

  useEffect(() => {
    if (layoutMode !== "masonry" || rawFrames.length === 0) return;
    const el = loadMoreRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setRounds((r) => Math.min(8, r + 1));
        }
      },
      { rootMargin: "320px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [layoutMode, rawFrames.length]);

  const streamFrames = useMemo(() => {
    if (rawFrames.length === 0) return [];
    if (rawFrames.length >= 12 || rounds <= 1) return rawFrames;
    const expanded: Array<{ key: string; item: FeedFrameDto }> = [];
    for (let r = 0; r < rounds; r++) {
      for (const f of rawFrames) {
        expanded.push({ key: `${r}-${f.id}`, item: f });
      }
    }
    return expanded;
  }, [rawFrames, rounds]);

  const normalizedStream = useMemo(() => {
    return streamFrames.map((entry, idx) =>
      "key" in entry
        ? entry
        : { key: `0-${entry.id}-${idx}`, item: entry as FeedFrameDto },
    );
  }, [streamFrames]);

  const openFrameTarget = (frame: FeedFrameDto, targetUrl: string) => {
    if (
      frame.ageRating === "18+" &&
      !isMatureConfirmedForSlug(frame.projectSlug)
    ) {
      setPendingGateFrame({ frame, targetUrl });
      return;
    }
    navigate(targetUrl);
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-8 sm:py-7 space-y-5">
        {/* Header & Layout Controls */}
        <div className="flex flex-col gap-4 border-b border-[var(--koma-border)] pb-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--koma-accent)]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t("feedEyebrow")}</span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold">
              {t("feedTitle")}
            </h1>
            <p className="max-w-2xl text-xs sm:text-sm text-[var(--koma-text-muted)]">
              {t("feedSubtitle")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setHideAdult((v) => !v)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold cursor-pointer ${
                hideAdult
                  ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/15 text-[var(--koma-accent)]"
                  : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              <EyeOff className="h-3.5 w-3.5" />
              <span>{t("feedHide18")}</span>
            </button>

            <div className="inline-flex h-9 items-center rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] p-0.5">
              <button
                type="button"
                onClick={() => setLayoutMode("masonry")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold cursor-pointer ${
                  layoutMode === "masonry"
                    ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                    : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>{tr("Сетка кадров", "Masonry")}</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode("swipe")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold cursor-pointer ${
                  layoutMode === "swipe"
                    ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                    : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>{tr("Вертикальный поток", "Vertical Swipe")}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Format Filter Strip */}
        <div className="koma-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
          {(
            [
              ["all", t("filterAll")],
              ["manhwaScroll", t("filterManhwa")],
              ["mangaPagedRtl", t("filterManga")],
              ["comicPagedLtr", t("filterComic")],
              ["lightNovel", t("filterLightNovel")],
              ["visualNovel", t("filterNovel")],
              ["hybridComic", t("filterHybrid")],
            ] as [FormatFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFormat(id)}
              className={`shrink-0 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                format === id
                  ? "border-[var(--koma-ink-plate)] bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                  : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Feed Body */}
        {loading ? (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="aspect-[3/4] rounded-xl koma-skeleton border border-[var(--koma-border)]"
              />
            ))}
          </div>
        ) : normalizedStream.length === 0 ? (
          <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-10 text-center text-xs text-[var(--koma-text-muted)]">
            {tr(
              "Для выбранного фильтра пока нет кадров.",
              "No frames available for the selected filter yet.",
            )}
          </div>
        ) : layoutMode === "masonry" ? (
          <>
            <div className="columns-1 gap-4 sm:columns-2 lg:columns-3 xl:columns-4 space-y-4">
              {normalizedStream.map(({ key, item }) => {
                const lockedMature =
                  item.ageRating === "18+" && !showAdultThumbnails;
                const firstChUrl = `/read/${item.projectSlug}/${item.firstChapterSlug}`;

                return (
                  <article
                    key={key}
                    onClick={() => openFrameTarget(item, firstChUrl)}
                    className="group break-inside-avoid overflow-hidden rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] shadow-sm transition-all hover:border-[var(--koma-accent)]/60 hover:shadow-lg cursor-pointer"
                  >
                    <div
                      className="relative w-full overflow-hidden bg-[#0a0f17]"
                      style={{
                        aspectRatio:
                          item.width > 0 && item.height > 0
                            ? `${item.width} / ${Math.min(
                                Math.max(item.height, Math.round(item.width * 0.65)),
                                Math.round(item.width * 1.55),
                              )}`
                            : "3 / 4",
                      }}
                    >
                      <CoverThumbnail
                        url={item.imageUrl}
                        thumbhash={item.thumbhash}
                        alt={item.projectTitle}
                        className={`h-full w-full transition-transform duration-500 group-hover:scale-[1.03] ${
                          lockedMature ? "blur-xl scale-110 opacity-55" : ""
                        }`}
                      />

                      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2.5">
                        <span className="rounded-md bg-black/80 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
                          {renderModeLabelLocalized(
                            item.primaryFormat,
                            locale,
                            false,
                          )}
                        </span>
                        <div className="flex items-center gap-1">
                          {item.jamBadge && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/95 px-2 py-0.5 text-[10px] font-bold text-black">
                              <Award className="h-3 w-3" />
                              {tr("Джем", "Jam")}
                            </span>
                          )}
                          {item.ageRating === "18+" && (
                            <span className="rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              18+
                            </span>
                          )}
                        </div>
                      </div>

                      {lockedMature && (
                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/45 p-4 text-center text-white">
                          <span className="rounded bg-rose-600 px-2.5 py-0.5 text-xs font-bold">
                            18+
                          </span>
                          <span className="text-xs font-semibold">
                            {tr(
                              "Нажмите для подтверждения возраста",
                              "Click to confirm age",
                            )}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="p-3.5 space-y-2.5 text-xs">
                      {!lockedMature && (item.hookText || item.choicePreview) && (
                        <div className="space-y-1.5 border-l-2 border-[var(--koma-accent)]/60 pl-2.5">
                          {item.hookText && (
                            <p className="line-clamp-3 text-xs leading-relaxed text-[var(--koma-text)]/90">
                              {item.speaker ? (
                                <strong className="text-[var(--koma-accent)]">
                                  {item.speaker}:{" "}
                                </strong>
                              ) : null}
                              «{item.hookText}»
                            </p>
                          )}
                          {item.choicePreview && (
                            <div className="inline-flex items-center gap-1 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                              <GitBranch className="h-3 w-3" />
                              {tr("Выбор", "Choice")}: {item.choicePreview}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link
                            to={`/title/${item.projectSlug}`}
                            onClick={(e) => e.stopPropagation()}
                            className="block truncate font-display text-lg font-bold leading-tight hover:text-[var(--koma-accent)]"
                          >
                            {item.projectTitle}
                          </Link>
                          <Link
                            to={`/profile/${item.authorUsername}`}
                            onClick={(e) => e.stopPropagation()}
                            className="text-[11px] text-[var(--koma-text-muted)] hover:text-[var(--koma-accent)]"
                          >
                            {item.authorName}
                          </Link>
                        </div>

                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--koma-text-muted)]">
                          <Heart className="h-3 w-3 text-rose-400" />
                          {item.likesCount}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-[var(--koma-border)]/70 pt-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--koma-text-muted)] transition-colors group-hover:text-[var(--koma-accent)]">
                          <Play className="h-3 w-3 fill-current" />
                          {t("feedReadBtn")}
                        </span>
                        <Link
                          to={`/title/${item.projectSlug}`}
                          onClick={(e) => e.stopPropagation()}
                          title={t("feedTitleBtn")}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 text-[10px] font-medium text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)]"
                        >
                          <span>{t("feedTitleBtn")}</span>
                          <ArrowUpRight className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <div ref={loadMoreRef} className="flex justify-center py-4">
              {rounds < 8 && rawFrames.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setRounds((r) => r + 1)}
                >
                  {tr("Показать ещё кадры", "Load More Frames")}
                </Button>
              )}
            </div>
          </>
        ) : (
          <div className="mx-auto max-w-md h-[calc(100dvh-13.5rem)] min-h-[500px] snap-y snap-mandatory overflow-y-auto rounded-2xl border border-[var(--koma-border-strong)] bg-[#070b12] shadow-2xl">
            {normalizedStream.map(({ key, item }) => {
              const lockedMature =
                item.ageRating === "18+" && !showAdultThumbnails;
              const firstChUrl = `/read/${item.projectSlug}/${item.firstChapterSlug}`;

              return (
                <section
                  key={`swipe-${key}`}
                  className="relative flex h-full w-full snap-start snap-always flex-col justify-between overflow-hidden border-b border-white/10"
                >
                  <CoverThumbnail
                    url={item.imageUrl}
                    thumbhash={item.thumbhash}
                    alt={item.projectTitle}
                    className={`absolute inset-0 h-full w-full ${
                      lockedMature ? "blur-2xl scale-110 opacity-45" : ""
                    }`}
                  />

                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        "linear-gradient(180deg, rgba(6,10,16,0.72) 0%, rgba(6,10,16,0.08) 38%, rgba(6,10,16,0.94) 100%)",
                    }}
                  />

                  <div className="relative z-10 flex items-center justify-between gap-2 p-4 text-xs text-white">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-md bg-black/75 px-2.5 py-1 font-semibold backdrop-blur-xs">
                        {renderModeLabelLocalized(
                          item.primaryFormat,
                          locale,
                          false,
                        )}
                      </span>
                      {item.jamBadge && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2 py-1 text-[11px] font-bold text-black">
                          <Award className="h-3 w-3" />
                          {tr("Джем", "Jam")}
                        </span>
                      )}
                    </div>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                        item.ageRating === "18+"
                          ? "bg-rose-600 text-white"
                          : "bg-black/65 text-white"
                      }`}
                    >
                      {item.ageRating}
                    </span>
                  </div>

                  <div className="relative z-10 p-4 sm:p-5 space-y-3 text-white">
                    {lockedMature ? (
                      <div className="rounded-xl border border-rose-500/40 bg-black/75 p-4 text-center space-y-2 backdrop-blur-md">
                        <div className="text-sm font-bold text-rose-300">
                          {tr("Контент 18+ скрыт", "18+ Content Hidden")}
                        </div>
                        <p className="text-xs text-white/80">
                          {tr(
                            `Подтвердите возраст, чтобы просматривать кадры и читать «${item.projectTitle}».`,
                            `Confirm your age to view frames and read “${item.projectTitle}”.`,
                          )}
                        </p>
                      </div>
                    ) : (
                      <>
                        {item.hookText && (
                          <div className="rounded-xl border border-white/15 bg-black/65 p-3 text-xs leading-relaxed backdrop-blur-xs">
                            {item.speaker && (
                              <span className="font-bold text-amber-300">
                                {item.speaker}:{" "}
                              </span>
                            )}
                            «{item.hookText}»
                          </div>
                        )}
                      </>
                    )}

                    <div className="flex items-end justify-between gap-3">
                      <div className="min-w-0">
                        <h2 className="font-display text-2xl font-bold leading-tight truncate">
                          {item.projectTitle}
                        </h2>
                        <Link
                          to={`/profile/${item.authorUsername}`}
                          className="text-xs text-white/75 hover:underline"
                        >
                          {tr("Автор", "By")}: {item.authorName}
                        </Link>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs text-white/85 shrink-0">
                        <Heart className="h-4 w-4 text-rose-400" />
                        {item.likesCount}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openFrameTarget(item, firstChUrl)}
                        className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-bold uppercase tracking-wider text-[#0a0e14] shadow-lg hover:bg-[var(--koma-accent)] hover:text-white cursor-pointer"
                      >
                        <BookOpen className="h-4 w-4" />
                        {tr("Читать 1-ю главу", "Read Chapter 1")}
                      </button>
                      <Link
                        to={`/title/${item.projectSlug}`}
                        className="inline-flex h-11 items-center justify-center rounded-xl border border-white/30 bg-white/10 px-3.5 text-xs font-semibold text-white backdrop-blur-xs hover:bg-white hover:text-[#0a0e14]"
                      >
                        {tr("О тайтле", "Details")}
                      </Link>
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      {pendingGateFrame && (
        <AgeWarningModal
          open={true}
          title={pendingGateFrame.frame.projectTitle}
          ageRating={pendingGateFrame.frame.ageRating}
          warnings={pendingGateFrame.frame.contentWarnings}
          onConfirm={(dontAsk) => {
            recordMatureConfirmation(
              pendingGateFrame.frame.projectSlug,
              dontAsk,
            );
            const target = pendingGateFrame.targetUrl;
            setPendingGateFrame(null);
            setAdultRefreshTick((t) => t + 1);
            navigate(target);
          }}
          onCancel={() => setPendingGateFrame(null)}
        />
      )}
    </AppShell>
  );
}
