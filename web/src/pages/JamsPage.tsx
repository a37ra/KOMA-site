import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Award,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  Clock,
  Flame,
  Heart,
  Plus,
  Sparkles,
  Trophy,
  Users,
} from "lucide-react";
import {
  createComicJamApi,
  fetchComicJams,
  fetchProfile,
  submitProjectToJamApi,
  toggleJamSubmissionVoteApi,
} from "@/lib/api";
import {
  formatReadingDuration,
  formatShowsReadingDuration,
} from "@/lib/genresAndDuration";
import { useT } from "@/lib/i18n";
import { renderModeLabelLocalized, useStudioLocale } from "@/lib/studioI18n";
import { useAuthStore } from "@/store/authStore";
import { useReaderSettingsStore } from "@/store/readerSettingsStore";
import {
  type ComicJamDto,
  type ProjectRecord,
} from "@/types/koma";
import { AppShell } from "@/components/AppShell";
import { CoverThumbnail } from "@/components/TiledArtwork";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";

const SEEDED_JAMS_EN: Record<
  string,
  {
    title: string;
    theme: string;
    tagline: string;
    description: string;
    rulesSummary: string;
    prizePool: string;
  }
> = {
  "winter-oneshot-jam-04": {
    title: "Winter Oneshot Jam #04",
    theme: "Signal from Beyond the Dome",
    tagline: "A complete 8–14 page comic, short visual novel, or light novel in 14 days",
    description:
      "No abandoned 200-chapter epics: craft a self-contained oneshot with a vivid hook and a decisive ending. Join solo or pair up as writer + artist on the Collab Board.",
    rulesSummary:
      "Original self-contained work · 8–14 pages (or up to 15 min playthrough / prose oneshot) · complete ending required.",
    prizePool:
      "14-day KOMA Front-Page Spotlight + Editorial Review + Finalist Profile Badge",
  },
  "autumn-noir-sprint-03": {
    title: "Autumn Noir Sprint #03",
    theme: "Lanterns by the Night Steps",
    tagline: "Ten-day marathon of atmospheric mystery & noir short stories",
    description:
      "Archive of our completed autumn jam: every entry is finished end-to-end and ready to read in a single evening.",
    rulesSummary:
      "Self-contained mystery or chamber story · under 25 minutes.",
    prizePool: "Editorial Pick & Golden Oneshot Collection Feature",
  },
  "spring-webtoon-4koma": {
    title: "Webtoon & 4-Koma Strip Sprint",
    theme: "Last Train to the Outskirts",
    tagline: "Perfect entry point for your first release: 4 to 8 vertical screens",
    description:
      "A short weekend jam designed to help creators publish their very first finished vertical webtoon without burnout.",
    rulesSummary: "Smartphone vertical scroll · 4 to 8 panels/screens.",
    prizePool: "Featured placement in the Frame Feed top carousel",
  },
};

function localizeJam(jam: ComicJamDto, isEn: boolean) {
  if (!isEn) return jam;
  const mapped = SEEDED_JAMS_EN[jam.slug];
  if (!mapped) return jam;
  return {
    ...jam,
    title: mapped.title,
    theme: mapped.theme,
    tagline: mapped.tagline,
    description: mapped.description,
    rulesSummary: mapped.rulesSummary,
    prizePool: mapped.prizePool,
  };
}

function formatRemainingTime(
  endsAtIso: string,
  startsAtIso: string,
  status: string,
  isEn: boolean,
): string {
  const now = Date.now();
  if (status === "completed") {
    return isEn
      ? "Jam completed · all entries open"
      : "Джем завершён · все финалы открыты";
  }
  if (status === "upcoming") {
    const diffStart = Math.max(0, new Date(startsAtIso).getTime() - now);
    const days = Math.ceil(diffStart / (1000 * 60 * 60 * 24));
    return isEn ? `Starts in ${days}d` : `Старт через ${days} дн.`;
  }
  const diff = new Date(endsAtIso).getTime() - now;
  if (diff <= 0)
    return isEn ? "Submissions closing" : "Приём работ закрывается";
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  return isEn
    ? `Time left: ${days}d ${hours}h`
    : `До дедлайна: ${days} дн. ${hours} ч.`;
}

export function JamsPage() {
  const { t } = useT();
  const { locale, isEn, tr } = useStudioLocale();
  const showAdultThumbnails = useReaderSettingsStore((s) => s.showAdultThumbnails);
  const user = useAuthStore((s) => s.user);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);

  const [jams, setJams] = useState<ComicJamDto[]>([]);
  const [jamFormatFilter, setJamFormatFilter] = useState<
    "all" | "lightNovel" | "visualNovel" | "comics"
  >("all");
  const [selectedSlug, setSelectedSlug] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [submitOpen, setSubmitOpen] = useState(false);
  const [myProjects, setMyProjects] = useState<ProjectRecord[]>([]);
  const [pickSlug, setPickSlug] = useState("");
  const [pitchNote, setPitchNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);

  const [createJamOpen, setCreateJamOpen] = useState(false);
  const [jamTitle, setJamTitle] = useState("");
  const [jamSlug, setJamSlug] = useState("");
  const [jamTheme, setJamTheme] = useState("");
  const [jamTagline, setJamTagline] = useState("");
  const [jamTrack, setJamTrack] = useState<
    "any" | "lightNovel" | "visualNovel" | "comics"
  >("any");
  const [jamMinP, setJamMinP] = useState(8);
  const [jamMaxP, setJamMaxP] = useState(14);
  const [jamDays, setJamDays] = useState(14);
  const [jamPrize, setJamPrize] = useState(() =>
    isEn
      ? "Featured pin on KOMA home showcase + Finalist badge"
      : "Закреп на главной витрине KOMA + значок финалиста",
  );
  const [creatingJam, setCreatingJam] = useState(false);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3400);
  };

  useEffect(() => {
    setLoading(true);
    fetchComicJams()
      .then((list) => {
        setJams(list);
        if (list[0]) setSelectedSlug(list[0].slug);
      })
      .catch(() => setJams([]))
      .finally(() => setLoading(false));
  }, [user?.id]);

  const filteredJams = useMemo(() => {
    if (jamFormatFilter === "all") return jams;
    return jams.filter((j) => {
      const fmts = j.allowedFormats ?? [];
      if (fmts.length === 0) return true;
      if (jamFormatFilter === "lightNovel") return fmts.includes("lightNovel");
      if (jamFormatFilter === "visualNovel")
        return fmts.includes("visualNovel") || fmts.includes("hybridComic");
      return (
        fmts.includes("mangaPagedRtl") ||
        fmts.includes("manhwaScroll") ||
        fmts.includes("comicPagedLtr")
      );
    });
  }, [jams, jamFormatFilter]);

  const rawActiveJam = useMemo(
    () =>
      filteredJams.find((j) => j.slug === selectedSlug) ??
      filteredJams[0] ??
      null,
    [filteredJams, selectedSlug],
  );
  const activeJam = useMemo(
    () => (rawActiveJam ? localizeJam(rawActiveJam, isEn) : null),
    [rawActiveJam, isEn],
  );

  const handleOpenSubmitModal = async () => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    setSubmitErr(null);
    setSubmitOpen(true);
    try {
      const prof = await fetchProfile(user.username);
      setMyProjects(prof.authoredProjects);
      if (prof.authoredProjects[0]) {
        setPickSlug(prof.authoredProjects[0].slug);
      }
    } catch {
      setMyProjects([]);
    }
  };

  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeJam || !pickSlug) return;
    setSubmitting(true);
    setSubmitErr(null);
    try {
      const updated = await submitProjectToJamApi(activeJam.slug, {
        projectSlug: pickSlug,
        pitchNote,
      });
      setJams(updated);
      setSubmitOpen(false);
      setPitchNote("");
      showNotice(
        tr(
          "Ваша работа успешно заявлена на джем!",
          "Your entry has been submitted to the jam!",
        ),
      );
    } catch (err) {
      setSubmitErr(
        err instanceof Error
          ? err.message
          : tr("Не удалось отправить заявку", "Failed to submit entry"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleVote = async (submissionId: string) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    const prevSnapshot = jams;
    setJams((prev) =>
      prev.map((j) => ({
        ...j,
        submissions: j.submissions.map((s) =>
          s.id === submissionId
            ? {
                ...s,
                viewerVoted: !s.viewerVoted,
                votesCount: Math.max(0, s.votesCount + (s.viewerVoted ? -1 : 1)),
              }
            : s,
        ),
      })),
    );
    try {
      const res = await toggleJamSubmissionVoteApi(submissionId);
      setJams((prev) =>
        prev.map((j) => ({
          ...j,
          submissions: j.submissions.map((s) =>
            s.id === submissionId
              ? { ...s, viewerVoted: res.voted, votesCount: res.votesCount }
              : s,
          ),
        })),
      );
    } catch {
      setJams(prevSnapshot);
    }
  };

  const handleCreateJam = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingJam(true);
    try {
      const cleanSlug =
        jamSlug.trim() ||
        `jam-${Math.random().toString(36).slice(2, 7)}`;
      const allowedFormatsForTrack =
        jamTrack === "lightNovel"
          ? (["lightNovel"] as const)
          : jamTrack === "visualNovel"
            ? (["visualNovel", "hybridComic"] as const)
            : jamTrack === "comics"
              ? (["mangaPagedRtl", "manhwaScroll", "comicPagedLtr"] as const)
              : ([
                  "mangaPagedRtl",
                  "comicPagedLtr",
                  "manhwaScroll",
                  "visualNovel",
                  "lightNovel",
                  "hybridComic",
                ] as const);
      const unitLabelRu =
        jamTrack === "lightNovel"
          ? "тыс. знаков"
          : jamTrack === "visualNovel"
            ? "минут / сцен"
            : "страниц / полос";
      const unitLabelEn =
        jamTrack === "lightNovel"
          ? "k chars"
          : jamTrack === "visualNovel"
            ? "min / scenes"
            : "pages / strips";
      const updated = await createComicJamApi({
        slug: cleanSlug,
        title: jamTitle,
        theme: jamTheme,
        tagline: jamTagline,
        rulesSummary: isEn
          ? `Original self-contained story · ${jamMinP}–${jamMaxP} ${unitLabelEn}.`
          : `Оригинальная законченная история · ${jamMinP}–${jamMaxP} ${unitLabelRu}.`,
        pageLimitMin: jamMinP,
        pageLimitMax: jamMaxP,
        allowedFormats: [...allowedFormatsForTrack],
        durationDays: jamDays,
        prizePool: jamPrize,
      });
      setJams(updated);
      setSelectedSlug(cleanSlug);
      setCreateJamOpen(false);
      setJamTitle("");
      setJamSlug("");
      setJamTheme("");
      setJamTagline("");
      showNotice(tr("Новый комикс-джем запущен!", "New comic jam launched!"));
    } finally {
      setCreatingJam(false);
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-[1320px] overflow-x-hidden px-3.5 py-5 sm:px-8 sm:py-8 space-y-5 sm:space-y-8">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end justify-between gap-3.5 sm:gap-4 border-b border-[var(--koma-border)] pb-4 sm:pb-5">
          <div className="space-y-1.5 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
              <Trophy className="h-3.5 w-3.5 shrink-0" />
              <span>{t("jamsEyebrow")}</span>
            </div>
            <h1 className="font-display text-2xl sm:text-5xl font-bold leading-tight break-words">
              {t("jamsTitle")}
            </h1>
            <p className="max-w-2xl text-xs sm:text-sm text-[var(--koma-text-muted)] leading-relaxed">
              {t("jamsSubtitle")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            {/* Format Filter Pills (left of Find Coauthor) */}
            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-1 text-[11px] font-semibold">
              {(
                [
                  ["all", tr("Все", "All")],
                  ["lightNovel", tr("Ранобэ", "Light Novels")],
                  ["visualNovel", tr("Новеллы", "VNs")],
                  ["comics", tr("Манга и вебтуны", "Manga & Webtoons")],
                ] as const
              ).map(([fId, lbl]) => (
                <button
                  key={fId}
                  type="button"
                  onClick={() => setJamFormatFilter(fId)}
                  className={`rounded-lg px-2.5 py-1 transition-colors cursor-pointer ${
                    jamFormatFilter === fId
                      ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                      : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <Link to="/collabs" className="flex-1 sm:flex-initial min-w-[140px]">
              <Button
                size="sm"
                variant="outline"
                className="w-full sm:w-auto justify-center px-2.5 sm:px-3 text-[11px] sm:text-xs"
              >
                <Users className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t("jamsFindCoauthor")}</span>
              </Button>
            </Link>
            {user?.isAdmin && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setCreateJamOpen(true)}
                className="flex-1 sm:flex-initial min-w-[140px] justify-center px-2.5 sm:px-3 text-[11px] sm:text-xs"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t("jamsCreateAdmin")}</span>
              </Button>
            )}
          </div>
        </div>

        {notice && (
          <div className="fixed bottom-20 left-4 right-4 sm:left-auto md:bottom-6 md:right-6 z-50 flex items-center gap-2 rounded-lg border border-emerald-500/50 bg-[var(--koma-surface-elevated)] px-4 py-2.5 text-xs font-semibold text-emerald-300 shadow-2xl">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <div className="h-80 rounded-xl koma-skeleton border border-[var(--koma-border)]" />
        ) : !activeJam ? (
          <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-8 sm:p-10 text-center text-xs text-[var(--koma-text-muted)]">
            {tr("Пока нет запущенных джемов.", "No comic jams launched yet.")}
          </div>
        ) : (
          <>
            {/* Horizontal Jam Switcher Pills (Clean, Scrollbar-Free) */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {filteredJams.map((rawJam) => {
                const j = localizeJam(rawJam, isEn);
                const selected = j.slug === activeJam.slug;
                return (
                  <button
                    key={j.id}
                    type="button"
                    onClick={() => setSelectedSlug(j.slug)}
                    className={`flex max-w-[78vw] sm:max-w-none shrink-0 items-center gap-2 rounded-xl border px-3 py-2 sm:px-4 sm:py-2.5 text-left text-xs transition-colors cursor-pointer ${
                      selected
                        ? "border-[var(--koma-accent)] bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] shadow-md"
                        : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                    }`}
                  >
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        j.status === "active"
                          ? "bg-emerald-400"
                          : j.status === "upcoming"
                            ? "bg-amber-400"
                            : "bg-slate-400"
                      }`}
                    />
                    <span className="truncate font-bold">{j.title}</span>
                    <span className="shrink-0 opacity-75">
                      ({j.submissionsCount})
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Active Jam Hero Card (Mobile-Safe, Zero Overflow) */}
            <div className="overflow-hidden rounded-2xl border border-[var(--koma-border-strong)] bg-gradient-to-br from-[#121d2d] via-[#0e1623] to-[#1d111e] p-4 sm:p-8 text-white shadow-2xl space-y-4 sm:space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 sm:px-3 font-bold uppercase tracking-wider ${
                      activeJam.status === "active"
                        ? "bg-emerald-500 text-black"
                        : activeJam.status === "upcoming"
                          ? "bg-amber-400 text-black"
                          : "bg-white/15 text-white"
                    }`}
                  >
                    <Flame className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {activeJam.status === "active"
                        ? tr("Идёт приём работ", "Open for Submissions")
                        : activeJam.status === "upcoming"
                          ? tr("Скоро старт", "Upcoming Jam")
                          : tr("Завершённый архив", "Completed Archive")}
                    </span>
                  </span>

                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 sm:px-3 font-semibold">
                    <CalendarClock className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                    <span>
                      {formatRemainingTime(
                        activeJam.endsAt,
                        activeJam.startsAt,
                        activeJam.status,
                        isEn,
                      )}
                    </span>
                  </span>

                  <span className="rounded-full border border-white/15 bg-black/30 px-2.5 py-1 sm:px-3 text-white/85">
                    {(() => {
                      const fmts = activeJam.allowedFormats ?? [];
                      const onlyLn =
                        fmts.length === 1 && fmts[0] === "lightNovel";
                      const onlyVn =
                        fmts.length > 0 &&
                        fmts.every(
                          (f) => f === "visualNovel" || f === "hybridComic",
                        );
                      const unit = onlyLn
                        ? tr("тыс. зн.", "k chars")
                        : onlyVn
                          ? tr("мин./сцен", "min/scenes")
                          : tr("стр./полос", "pp./strips");
                      return tr(
                        `Объём: ${activeJam.pageLimitMin}–${activeJam.pageLimitMax} ${unit}`,
                        `Length: ${activeJam.pageLimitMin}–${activeJam.pageLimitMax} ${unit}`,
                      );
                    })()}
                  </span>

                  <span className="rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 sm:px-3 font-semibold text-amber-200">
                    {(() => {
                      const fmts = activeJam.allowedFormats ?? [];
                      if (fmts.length === 0 || fmts.length >= 4) {
                        return tr("Любой формат", "Any Format");
                      }
                      if (fmts.length === 1 && fmts[0] === "lightNovel") {
                        return tr("Ранобэ", "Light Novel");
                      }
                      if (
                        fmts.every(
                          (f) => f === "visualNovel" || f === "hybridComic",
                        )
                      ) {
                        return tr("Визуальная новелла", "Visual Novel");
                      }
                      return tr("Манга / Вебтун", "Manga / Webtoon");
                    })()}
                  </span>
                </div>

                {activeJam.status === "active" && (
                  <Button
                    variant="plate"
                    size="md"
                    onClick={handleOpenSubmitModal}
                    className="hidden sm:inline-flex max-w-full whitespace-normal text-center"
                  >
                    <Sparkles className="h-4 w-4 shrink-0" />
                    <span>
                      {tr("Подать работу на джем", "Submit Your Entry")}
                    </span>
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-12 lg:items-center">
                <div className="lg:col-span-8 space-y-2.5 sm:space-y-3 min-w-0">
                  <h2 className="font-display text-2xl sm:text-5xl font-bold leading-tight break-words">
                    {activeJam.title}
                  </h2>
                  {activeJam.tagline && (
                    <p className="text-xs sm:text-base font-medium text-white/90 leading-snug">
                      {activeJam.tagline}
                    </p>
                  )}
                  <p className="text-xs sm:text-sm leading-relaxed text-white/75 max-w-2xl">
                    {activeJam.description}
                  </p>

                  {activeJam.status === "active" && (
                    <div className="pt-1 sm:hidden">
                      <Button
                        variant="plate"
                        size="md"
                        onClick={handleOpenSubmitModal}
                        className="w-full justify-center whitespace-normal text-center h-auto min-h-10 py-2.5 px-4 text-xs leading-snug"
                      >
                        <Sparkles className="h-4 w-4 shrink-0" />
                        <span>
                          {tr("Подать работу на джем", "Submit Your Entry")}
                        </span>
                      </Button>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-4 rounded-xl border border-white/15 bg-black/40 p-3.5 sm:p-4 space-y-2.5 sm:space-y-3 text-xs backdrop-blur-sm min-w-0">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                      {tr("Тема джема", "Jam Theme")}
                    </div>
                    <div className="mt-1 font-display text-lg sm:text-xl font-bold text-white leading-snug break-words">
                      {isEn ? `“${activeJam.theme}”` : `«${activeJam.theme}»`}
                    </div>
                  </div>

                  {activeJam.rulesSummary && (
                    <div className="border-t border-white/10 pt-2.5 text-white/80 leading-relaxed break-words">
                      {activeJam.rulesSummary}
                    </div>
                  )}

                  {activeJam.prizePool && (
                    <div className="rounded-lg border border-amber-400/30 bg-amber-500/10 p-2.5 text-amber-100 leading-relaxed break-words">
                      <strong className="text-amber-300">
                        {tr("Награда: ", "Prizes: ")}
                      </strong>
                      {activeJam.prizePool}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-3.5 sm:space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
                <h3 className="font-display text-xl sm:text-3xl font-bold">
                  {tr(
                    `Участники и работы (${activeJam.submissions.length})`,
                    `Submitted Works (${activeJam.submissions.length})`,
                  )}
                </h3>
                <span className="text-xs text-[var(--koma-text-muted)]">
                  {tr(
                    "Поддержите лучшие короткие истории голосом читателя",
                    "Vote for your favorite short stories",
                  )}
                </span>
              </div>

              {activeJam.submissions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--koma-border)] bg-[var(--koma-surface)]/50 p-6 sm:p-10 text-center space-y-3 text-xs text-[var(--koma-text-muted)]">
                  <p>
                    {tr(
                      "Приём работ скоро начнётся — самое время собрать команду на доске коллабораций или подготовить раскадровку!",
                      "Submissions open soon — team up on the Collab Board or start sketching your storyboard!",
                    )}
                  </p>
                  <Link to="/collabs" className="inline-block max-w-full">
                    <Button
                      size="sm"
                      variant="outline"
                      className="max-w-full whitespace-normal h-auto min-h-8 py-1.5"
                    >
                      {tr(
                        "Найти соавтора на этот джем",
                        "Find a Jam Co-Creator",
                      )}
                    </Button>
                  </Link>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {activeJam.submissions.map((sub, idx) => (
                    <article
                      key={sub.id}
                      className={`flex gap-3 sm:gap-4 rounded-xl border p-3 sm:p-4 transition-colors min-w-0 ${
                        sub.isWinner
                          ? "border-amber-500/60 bg-[var(--koma-surface)] shadow-lg"
                          : "border-[var(--koma-border)] bg-[var(--koma-surface)] hover:border-[var(--koma-border-strong)]"
                      }`}
                    >
                      <Link
                        to={`/title/${sub.projectSlug}`}
                        className="relative w-20 sm:w-28 aspect-[3/4] shrink-0 overflow-hidden rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)]"
                      >
                        <CoverThumbnail
                          url={sub.coverUrl}
                          thumbhash={sub.coverThumbhash}
                          alt={sub.projectTitle}
                          className={`h-full w-full ${
                            sub.ageRating === "18+" && !showAdultThumbnails
                              ? "blur-xl scale-110 opacity-55"
                              : ""
                          }`}
                        />
                        <span className="absolute left-1.5 top-1.5 rounded bg-black/80 px-1.5 py-0.5 font-mono-tech text-[10px] font-bold text-white">
                          #{idx + 1}
                        </span>
                      </Link>

                      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 text-xs">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {sub.isWinner && (
                              <span className="inline-flex items-center gap-1 rounded bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-black">
                                <Award className="h-3 w-3 shrink-0" />
                                {tr("Победитель", "Winner")}
                              </span>
                            )}
                            <span className="rounded bg-[var(--koma-bg)] px-2 py-0.5 text-[10px] font-semibold">
                              {renderModeLabelLocalized(
                                sub.primaryFormat,
                                locale,
                                false,
                              )}
                            </span>
                            {formatShowsReadingDuration(sub.primaryFormat) && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] text-[var(--koma-text-muted)]">
                                <Clock className="h-2.5 w-2.5 shrink-0" />~
                                {formatReadingDuration(
                                  sub.estimatedMinutes,
                                  locale,
                                )}
                              </span>
                            )}
                          </div>

                          <Link
                            to={`/title/${sub.projectSlug}`}
                            className="block font-display text-lg sm:text-xl font-bold leading-tight hover:text-[var(--koma-accent)] line-clamp-1"
                          >
                            {sub.projectTitle}
                          </Link>

                          <Link
                            to={`/profile/${sub.authorUsername}`}
                            className="block truncate text-[11px] text-[var(--koma-text-muted)] hover:text-[var(--koma-accent)]"
                          >
                            {tr("Автор", "By")}: {sub.authorName}
                          </Link>

                          {sub.pitchNote && (
                            <p className="line-clamp-2 sm:line-clamp-3 text-[11px] leading-relaxed text-[var(--koma-text-muted)] break-words">
                              {sub.pitchNote}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 border-t border-[var(--koma-border)] pt-2">
                          <button
                            type="button"
                            onClick={() => handleVote(sub.id)}
                            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                              sub.viewerVoted
                                ? "border-rose-500/60 bg-rose-500/15 text-rose-300"
                                : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text)] hover:border-rose-400"
                            }`}
                          >
                            <Heart
                              className={`h-3.5 w-3.5 shrink-0 ${
                                sub.viewerVoted
                                  ? "fill-rose-400 text-rose-400"
                                  : "text-rose-400"
                              }`}
                            />
                            <span>{sub.votesCount}</span>
                          </button>

                          <Link to={`/read/${sub.projectSlug}`}>
                            <Button size="sm" variant="plate" className="px-2.5 sm:px-3">
                              <BookOpen className="h-3.5 w-3.5 shrink-0" />
                              {tr("Читать", "Read")}
                            </Button>
                          </Link>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      <Dialog open={submitOpen} onOpenChange={setSubmitOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {tr(
                `Подать работу на «${activeJam?.title}»`,
                `Submit Entry to “${activeJam?.title}”`,
              )}
            </DialogTitle>
            <DialogDescription>
              {tr(
                `Выберите ваше опубликованное произведение и кратко опишите, как оно раскрывает тему «${activeJam?.theme}».`,
                `Select your published work and briefly describe how it explores the theme “${activeJam?.theme}”.`,
              )}
            </DialogDescription>
          </DialogHeader>

          {myProjects.length === 0 ? (
            <div className="space-y-3 py-3 text-xs text-[var(--koma-text-muted)]">
              <p>
                {tr(
                  "У вас пока нет опубликованных произведений. Создайте новый тайтл в шапке сайта («Новый тайтл») со статусом «Ваншот», соберите главу и подайте её сюда!",
                  "You have no published works yet. Click '+ New Title' in the header with 'Oneshot' status, publish a chapter, and submit it here!",
                )}
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmitEntry} className="mt-2 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold mb-1">
                  {tr("Ваше произведение", "Your Work")}
                </label>
                <select
                  value={pickSlug}
                  onChange={(e) => setPickSlug(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs"
                >
                  {myProjects.map((p) => (
                    <option key={p.id} value={p.slug}>
                      {p.title} (
                      {renderModeLabelLocalized(p.primaryFormat, locale, false)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  {tr(
                    "Короткая заметка участника (логлайн для жюри и читателей)",
                    "Creator pitch note (short logline for readers & judges)",
                  )}
                </label>
                <textarea
                  rows={3}
                  required
                  value={pitchNote}
                  onChange={(e) => setPitchNote(e.target.value)}
                  placeholder={tr(
                    "О чём ваш ваншот и как обыграна тема джема...",
                    "What is your oneshot about and how does it play on the jam theme...",
                  )}
                  className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 text-xs"
                />
              </div>

              {submitErr && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-300">
                  {submitErr}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setSubmitOpen(false)}
                >
                  {tr("Отмена", "Cancel")}
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  variant="plate"
                  disabled={submitting}
                >
                  {submitting
                    ? tr("Отправка...", "Submitting...")
                    : tr("Заявить работу", "Submit Entry")}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={createJamOpen} onOpenChange={setCreateJamOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {tr("Запустить новый комикс-джем", "Launch New Comic Jam")}
            </DialogTitle>
            <DialogDescription>
              {tr(
                "Создайте новый тематический спринт коротких историй для сообщества авторов.",
                "Create a new themed short-story sprint for the creator community.",
              )}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateJam} className="mt-2 space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-semibold mb-1">
                  {tr("Название джема", "Jam Title")}
                </label>
                <input
                  type="text"
                  required
                  value={jamTitle}
                  onChange={(e) => setJamTitle(e.target.value)}
                  placeholder={tr(
                    "Весенний Ваншот-Джем #05",
                    "Spring Oneshot Jam #05",
                  )}
                  className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">URL slug</label>
                <input
                  type="text"
                  value={jamSlug}
                  onChange={(e) => setJamSlug(e.target.value)}
                  placeholder="spring-jam-05"
                  className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">
                {tr("Тема джема", "Theme")}
              </label>
              <input
                type="text"
                required
                value={jamTheme}
                onChange={(e) => setJamTheme(e.target.value)}
                placeholder={tr(
                  "Письмо, пришедшее на десять лет позже",
                  "A letter delivered ten years late",
                )}
                className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">
                {tr("Короткий подзаголовок", "Short Tagline")}
              </label>
              <input
                type="text"
                value={jamTagline}
                onChange={(e) => setJamTagline(e.target.value)}
                placeholder={tr(
                  "Законченная история за две недели",
                  "A complete story in two weeks",
                )}
                className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">
                {tr("Допустимый формат и единица объёма", "Allowed Format Track & Unit")}
              </label>
              <select
                value={jamTrack}
                onChange={(e) =>
                  setJamTrack(
                    e.target.value as
                      | "any"
                      | "lightNovel"
                      | "visualNovel"
                      | "comics",
                  )
                }
                className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs"
              >
                <option value="any">
                  {tr("Любой формат (манга, вебтун, новелла, ранобэ)", "Any format (all tracks)")}
                </option>
                <option value="lightNovel">
                  {tr("Ранобэ (объём в тыс. знаков)", "Light Novel (length in k chars)")}
                </option>
                <option value="visualNovel">
                  {tr("Визуальная новелла (объём в минутах / сценах)", "Visual Novel (min / scenes)")}
                </option>
                <option value="comics">
                  {tr("Манга / Вебтун (объём в страницах / полосах)", "Manga / Webtoon (pages / strips)")}
                </option>
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-semibold mb-1">
                  {jamTrack === "lightNovel"
                    ? tr("Мин. (тыс. зн.)", "Min (k chars)")
                    : jamTrack === "visualNovel"
                      ? tr("Мин. (мин/сцен)", "Min (min)")
                      : tr("Мин. стр.", "Min. pages")}
                </label>
                <input
                  type="number"
                  min={1}
                  value={jamMinP}
                  onChange={(e) => setJamMinP(Number(e.target.value) || 4)}
                  className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {tr("Макс. стр.", "Max. pages")}
                </label>
                <input
                  type="number"
                  min={2}
                  value={jamMaxP}
                  onChange={(e) => setJamMaxP(Number(e.target.value) || 16)}
                  className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {tr("Дней на приём", "Duration (days)")}
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={jamDays}
                  onChange={(e) => setJamDays(Number(e.target.value) || 14)}
                  className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">
                {tr("Призы и продвижение", "Prizes & Featuring")}
              </label>
              <input
                type="text"
                value={jamPrize}
                onChange={(e) => setJamPrize(e.target.value)}
                className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setCreateJamOpen(false)}
              >
                {tr("Отмена", "Cancel")}
              </Button>
              <Button
                type="submit"
                size="sm"
                variant="plate"
                disabled={creatingJam}
              >
                {creatingJam
                  ? tr("Запуск...", "Launching...")
                  : tr("Опубликовать джем", "Publish Jam")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
