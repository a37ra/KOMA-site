import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  ImagePlus,
  Palette,
  PenTool,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Trophy,
  User,
  Users,
  X,
} from "lucide-react";
import {
  createCollabPostApi,
  deleteCollabPostApi,
  fetchCollabPosts,
  fetchProfile,
  uploadMediaInstant,
} from "@/lib/api";
import { EXHAUSTIVE_GENRE_TAGS, formatGenreTag } from "@/lib/genresAndDuration";
import { useT } from "@/lib/i18n";
import { renderModeLabelLocalized, useStudioLocale } from "@/lib/studioI18n";
import { useAuthStore } from "@/store/authStore";
import {
  type CollabPostDto,
  type ProjectRecord,
} from "@/types/koma";
import { AppShell } from "@/components/AppShell";
import { SocialBrandIcon } from "@/components/SocialBrandIcon";
import { CoverThumbnail, pickBestUrl } from "@/components/TiledArtwork";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";

function getRoleMeta(
  role: string,
  isEn: boolean,
): { label: string; badgeClass: string; icon: "artist" | "writer" | "colorist" } {
  switch (role) {
    case "writer":
      return {
        label: isEn ? "Looking for Writer" : "Ищу сценариста",
        badgeClass: "border-sky-500/40 bg-sky-500/15 text-sky-300",
        icon: "writer",
      };
    case "colorist_typer":
      return {
        label: isEn
          ? "Looking for Colorist / Typesetter"
          : "Ищу колориста / тайпера",
        badgeClass: "border-amber-500/40 bg-amber-500/15 text-amber-300",
        icon: "colorist",
      };
    case "editor_proofreader":
      return {
        label: isEn
          ? "Looking for Editor / Beta-reader"
          : "Ищу редактора / бета-ридера",
        badgeClass: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
        icon: "writer",
      };
    default:
      return {
        label: isEn ? "Looking for Artist / Illustrator" : "Ищу художника / иллюстратора",
        badgeClass: "border-rose-500/40 bg-rose-500/15 text-rose-300",
        icon: "artist",
      };
  }
}

function getScaleLabel(scale: string, isEn: boolean): string {
  if (scale === "oneshot_jam") return isEn ? "Oneshot / Jam" : "Ваншот / Джем";
  if (scale === "series") return isEn ? "Series" : "Серия";
  return scale;
}

function getCompMeta(
  comp: string,
  isEn: boolean,
): { label: string; className: string } {
  switch (comp) {
    case "revshare_50_50":
      return {
        label: isEn ? "50/50 Revshare" : "50 / 50 с донатов",
        className: "border-emerald-500/35 bg-emerald-500/10 text-emerald-300",
      };
    case "paid":
      return {
        label: isEn ? "Paid" : "Оплата",
        className:
          "border-amber-500/40 bg-amber-500/15 text-amber-200 font-bold",
      };
    default:
      return {
        label: isEn ? "Passion / Indie" : "Энтузиазм",
        className:
          "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)]",
      };
  }
}

const COLLAB_GENRES = [...EXHAUSTIVE_GENRE_TAGS];

export function CollabsPage() {
  const { t } = useT();
  const { locale, isEn, tr } = useStudioLocale();
  const me = useAuthStore((s) => s.user);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);

  const [posts, setPosts] = useState<CollabPostDto[]>([]);
  const [loading, setLoading] = useState(true);

  const [role, setRole] = useState("all");
  const [scale, setScale] = useState("all");
  const [compensation, setCompensation] = useState("all");
  const [genre, setGenre] = useState("all");
  const [query, setQuery] = useState("");

  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [myProjects, setMyProjects] = useState<ProjectRecord[]>([]);
  const [formRole, setFormRole] = useState("artist");
  const [formSpecialty, setFormSpecialty] = useState("");
  const [formHeadline, setFormHeadline] = useState("");
  const [formSynopsis, setFormSynopsis] = useState("");
  const [formScale, setFormScale] = useState("oneshot_jam");
  const [formComp, setFormComp] = useState("revshare_50_50");
  const [formGenres, setFormGenres] = useState<string[]>(["Фантастика"]);
  const [formSamples, setFormSamples] = useState<string[]>([]);
  const [formSlugs, setFormSlugs] = useState<string[]>([]);
  const [formTelegram, setFormTelegram] = useState("");
  const [formDiscord, setFormDiscord] = useState("");
  const [uploadingSample, setUploadingSample] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3200);
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchCollabPosts({ role, scale, compensation, genre, q: query })
      .then((list) => {
        if (!cancelled) setPosts(list);
      })
      .catch(() => {
        if (!cancelled) setPosts([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [role, scale, compensation, genre, query]);

  const handleOpenCreate = async () => {
    if (!me) {
      setAuthModalOpen(true);
      return;
    }
    setFormErr(null);
    setFormTelegram(me.socialLinks?.telegram ?? "");
    setCreateOpen(true);
    try {
      const prof = await fetchProfile(me.username);
      setMyProjects(prof.authoredProjects);
    } catch {
      setMyProjects([]);
    }
  };

  const handleUploadSampleImage = async (file: File) => {
    if (formSamples.length >= 3) return;
    setUploadingSample(true);
    try {
      const ev = await uploadMediaInstant(file, { maxTileHeight: 1200 });
      const tile = ev.manifest?.tiles[0];
      const url = tile ? pickBestUrl(tile, 800) : undefined;
      if (url) {
        setFormSamples((prev) => [...prev.slice(0, 2), url]);
      }
    } finally {
      setUploadingSample(false);
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormErr(null);
    try {
      const updated = await createCollabPostApi({
        lookingForRole: formRole,
        authorSpecialty: formSpecialty,
        headline: formHeadline,
        pitchSynopsis: formSynopsis,
        projectScale: formScale,
        compensation: formComp,
        genres: formGenres,
        sampleImages: formSamples,
        attachedSlugs: formSlugs,
        telegramUrl: formTelegram,
        discordHandle: formDiscord,
      });
      setPosts(updated);
      setCreateOpen(false);
      setFormHeadline("");
      setFormSynopsis("");
      setFormSamples([]);
      showNotice(
        tr(
          "Объявление опубликовано на доске коллабораций!",
          "Collaboration listing published!",
        ),
      );
    } catch (err) {
      setFormErr(
        err instanceof Error
          ? err.message
          : tr("Ошибка публикации объявления", "Failed to publish listing"),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetFilters = () => {
    setRole("all");
    setScale("all");
    setCompensation("all");
    setGenre("all");
    setQuery("");
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-[1360px] px-4 py-6 sm:px-8 sm:py-8 space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--koma-border)] pb-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--koma-accent)]">
              <Users className="h-3.5 w-3.5" />
              <span>{t("collabsEyebrow")}</span>
            </div>
            <h1 className="font-display text-3xl sm:text-5xl font-bold">
              {t("collabsTitle")}
            </h1>
            <p className="max-w-2xl text-xs sm:text-sm text-[var(--koma-text-muted)]">
              {t("collabsSubtitle")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link to="/jams">
              <Button variant="outline" size="md">
                <Trophy className="h-4 w-4 text-amber-400" />
                {t("collabsToJams")}
              </Button>
            </Link>
            <Button variant="plate" size="md" onClick={handleOpenCreate}>
              <Plus className="h-4 w-4" />
              {t("collabsCreateBtn")}
            </Button>
          </div>
        </div>

        {notice && (
          <div className="fixed bottom-20 right-4 md:bottom-6 md:right-6 z-50 flex items-center gap-2 rounded-lg border border-emerald-500/50 bg-[var(--koma-surface-elevated)] px-4 py-2.5 text-xs font-semibold text-emerald-300 shadow-2xl">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>{notice}</span>
          </div>
        )}

        {/* 4-Axis Filter Bar */}
        <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-4 space-y-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["all", t("collabsLookingAll")],
                  ["artist", t("collabsLookingArtist")],
                  ["writer", t("collabsLookingWriter")],
                  ["colorist_typer", t("collabsLookingColorist")],
                  ["editor_proofreader", t("collabsLookingEditor")],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setRole(val)}
                  className={`rounded-lg px-3 py-2 font-semibold transition-colors cursor-pointer ${
                    role === val
                      ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] shadow-sm"
                      : "bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--koma-text-muted)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={tr(
                  "Поиск по навыкам или сюжету...",
                  "Search by skills or story pitch...",
                )}
                className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] pl-8 pr-3 text-xs focus:outline-none focus:border-[var(--koma-accent)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 border-t border-[var(--koma-border)] pt-3 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-semibold mb-1 text-[var(--koma-text-muted)]">
                {tr("Формат проекта", "Project Scope")}
              </label>
              <select
                value={scale}
                onChange={(e) => setScale(e.target.value)}
                className="h-8 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs"
              >
                <option value="all">
                  {tr(
                    "Любой объём (ваншоты и серии)",
                    "Any scope (oneshots & series)",
                  )}
                </option>
                <option value="oneshot_jam">
                  {tr("Короткий ваншот / Джем", "Short Oneshot / Jam")}
                </option>
                <option value="series">
                  {tr("Серия / Долгий проект", "Ongoing Series")}
                </option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1 text-[var(--koma-text-muted)]">
                {tr("Условия участия", "Terms & Compensation")}
              </label>
              <select
                value={compensation}
                onChange={(e) => setCompensation(e.target.value)}
                className="h-8 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs"
              >
                <option value="all">
                  {tr("Любые условия", "Any terms")}
                </option>
                <option value="enthusiasm">
                  {tr("Энтузиазм / портфолио", "Passion / Portfolio")}
                </option>
                <option value="revshare_50_50">
                  {tr("50 на 50 с донатов", "50/50 Tip Revshare")}
                </option>
                <option value="paid">
                  {tr("Оплачиваемая работа", "Paid Commission")}
                </option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold mb-1 text-[var(--koma-text-muted)]">
                {tr("Жанр", "Genre")}
              </label>
              <select
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className="h-8 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 text-xs"
              >
                <option value="all">{tr("Все жанры", "All genres")}</option>
                {COLLAB_GENRES.map((g) => (
                  <option key={g} value={g}>
                    {formatGenreTag(g, locale)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Visual Cards Grid */}
        {loading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-72 rounded-xl koma-skeleton border border-[var(--koma-border)]"
              />
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-10 text-center space-y-3 text-xs">
            <p className="text-[var(--koma-text-muted)]">
              {tr(
                "По выбранным параметрам объявлений пока нет.",
                "No collaboration listings match your filters yet.",
              )}
            </p>
            <Button size="sm" variant="outline" onClick={resetFilters}>
              {tr("Сбросить фильтры", "Reset Filters")}
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2 xl:grid-cols-3">
            {posts.map((post) => {
              const rMeta = getRoleMeta(post.lookingForRole, isEn);
              const cMeta = getCompMeta(post.compensation, isEn);
              const canDelete = Boolean(
                me && (me.id === post.userId || me.isAdmin),
              );

              return (
                <article
                  key={post.id}
                  className="flex flex-col justify-between rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-5 shadow-sm transition-colors hover:border-[var(--koma-border-strong)]"
                >
                  <div className="space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-bold ${rMeta.badgeClass}`}
                      >
                        {rMeta.icon === "artist" ? (
                          <Palette className="h-3.5 w-3.5" />
                        ) : rMeta.icon === "writer" ? (
                          <PenTool className="h-3.5 w-3.5" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        {rMeta.label}
                      </span>

                      <div className="flex items-center gap-1.5">
                        <span className="rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-0.5 font-medium text-[var(--koma-text)]">
                          {getScaleLabel(post.projectScale, isEn)}
                        </span>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] ${cMeta.className}`}
                        >
                          {cMeta.label}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <Link
                        to={`/profile/${post.username}`}
                        className="group flex items-center gap-2.5 min-w-0"
                      >
                        <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] flex items-center justify-center">
                          {post.avatarUrl ? (
                            <img
                              src={post.avatarUrl}
                              alt={post.displayName}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <User className="h-4 w-4 text-[var(--koma-text-muted)]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold group-hover:text-[var(--koma-accent)]">
                            {post.displayName}{" "}
                            <span className="font-normal text-[var(--koma-text-muted)]">
                              @{post.username}
                            </span>
                          </div>
                          {post.authorSpecialty && (
                            <div className="truncate text-[11px] text-[var(--koma-text-muted)]">
                              {post.authorSpecialty}
                            </div>
                          )}
                        </div>
                      </Link>

                      {canDelete && (
                        <button
                          type="button"
                          title={tr("Удалить объявление", "Delete listing")}
                          onClick={async () => {
                            await deleteCollabPostApi(post.id);
                            setPosts((prev) =>
                              prev.filter((x) => x.id !== post.id),
                            );
                            showNotice(
                              tr(
                                "Объявление снято с публикации.",
                                "Listing removed.",
                              ),
                            );
                          }}
                          className="p-1.5 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <h2 className="font-display text-xl font-bold leading-snug">
                        {post.headline}
                      </h2>
                      <p className="text-xs leading-relaxed text-[var(--koma-text-muted)]">
                        {post.pitchSynopsis}
                      </p>
                    </div>

                    {post.sampleImages.length > 0 ? (
                      <div className="space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--koma-text-muted)]">
                          {tr(
                            "Примеры рисовки и стиля",
                            "Art & Style Samples",
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {post.sampleImages.slice(0, 3).map((imgUrl, idx) => (
                            <button
                              key={`${post.id}-s-${idx}`}
                              type="button"
                              onClick={() => setLightboxUrl(imgUrl)}
                              className="group relative aspect-[4/3] overflow-hidden rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] cursor-pointer"
                            >
                              <img
                                src={imgUrl}
                                alt=""
                                loading="lazy"
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : post.authorSpecialty ? (
                      <div className="rounded-lg border border-[var(--koma-border)] border-l-2 border-l-[var(--koma-accent)] bg-[var(--koma-bg)]/80 px-3 py-2 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[var(--koma-text)]">
                          <span className="inline-flex items-center gap-1.5">
                            <PenTool className="h-3 w-3 text-[var(--koma-accent)]" />
                            <span>{post.authorSpecialty}</span>
                          </span>
                          <span className="font-mono-tech text-[10px] text-[var(--koma-text-muted)]">
                            {getScaleLabel(post.projectScale, isEn)}
                          </span>
                        </div>
                      </div>
                    ) : null}

                    {post.attachedProjects.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--koma-text-muted)]">
                          {tr(
                            "Опубликованные работы автора на сайте",
                            "Published works on KOMA",
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {post.attachedProjects.map((ap) => (
                            <Link
                              key={ap.slug}
                              to={`/title/${ap.slug}`}
                              className="inline-flex items-center gap-2 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-1.5 pr-2.5 text-[11px] hover:border-[var(--koma-accent)]"
                            >
                              <CoverThumbnail
                                url={ap.coverUrl}
                                thumbhash={ap.coverThumbhash}
                                alt={ap.title}
                                className="h-7 w-5 shrink-0 rounded-xs"
                              />
                              <span className="truncate max-w-[160px] font-semibold">
                                {ap.title}
                              </span>
                            </Link>
                          ))}
                        </div>
                      </div>
                    )}

                    {post.genres.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {post.genres.map((g) => (
                          <button
                            key={g}
                            type="button"
                            onClick={() => setGenre(g)}
                            className="rounded bg-[var(--koma-bg)] px-2 py-0.5 text-[10px] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
                          >
                            {formatGenreTag(g, locale)}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex flex-nowrap items-center gap-1.5 min-w-0 border-t border-[var(--koma-border)] pt-3.5 text-[11px]">
                    {post.telegramUrl && (
                      <a
                        href={
                          post.telegramUrl.startsWith("https://t.me/")
                            ? post.telegramUrl
                            : `https://t.me/${post.telegramUrl.replace(/^@/, "")}`
                        }
                        target="_blank"
                        rel="noreferrer"
                        className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--koma-ink-plate)] px-2.5 font-bold text-[var(--koma-ink-plate-fg)] transition-colors hover:bg-[var(--koma-accent)] hover:text-white ${
                          post.discordHandle ? "shrink-0" : "flex-1"
                        }`}
                      >
                        <SocialBrandIcon kind="telegram" className="h-3.5 w-3.5 shrink-0" />
                        <span>Telegram</span>
                        <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
                      </a>
                    )}

                    {post.discordHandle && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(post.discordHandle);
                          setCopiedId(post.id);
                          window.setTimeout(() => setCopiedId(null), 2000);
                        }}
                        title={tr(
                          `Скопировать Discord: ${post.discordHandle}`,
                          `Copy Discord: ${post.discordHandle}`,
                        )}
                        className="inline-flex h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2 font-semibold hover:border-[var(--koma-accent)] cursor-pointer"
                      >
                        <SocialBrandIcon
                          kind="discord"
                          className="h-3.5 w-3.5 shrink-0 text-[#7289da]"
                        />
                        {copiedId === post.id ? (
                          <span className="inline-flex items-center gap-1 truncate text-emerald-300">
                            <Check className="h-3 w-3 shrink-0" />
                            OK
                          </span>
                        ) : (
                          <span className="truncate">
                            {post.discordHandle}
                          </span>
                        )}
                        <Copy className="h-3 w-3 shrink-0 opacity-60" />
                      </button>
                    )}

                    <Link
                      to={`/profile/${post.username}`}
                      className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 font-semibold text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)]"
                    >
                      {t("collabsProfileBtn")}
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Lightbox */}
      <Dialog
        open={Boolean(lightboxUrl)}
        onOpenChange={(v) => {
          if (!v) setLightboxUrl(null);
        }}
      >
        <DialogContent className="max-w-3xl p-2 bg-[#090d14]">
          <DialogHeader className="sr-only">
            <DialogTitle>
              {tr("Пример работы автора", "Creator Art Sample")}
            </DialogTitle>
            <DialogDescription>
              {tr("Увеличенное превью иллюстрации", "Full-size sample preview")}
            </DialogDescription>
          </DialogHeader>
          {lightboxUrl && (
            <img
              src={lightboxUrl}
              alt=""
              className="max-h-[82dvh] w-full rounded-lg object-contain"
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Create Collaboration Card Modal */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {tr(
                "Новое объявление о поиске соавтора",
                "Post a Collaboration Listing",
              )}
            </DialogTitle>
            <DialogDescription>
              {tr(
                "Опишите задачу, условия, прикрепите примеры работ или готовый синопсис и укажите прямой контакт.",
                "Describe the role, terms, attach art samples or your story pitch, and share a direct contact.",
              )}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreatePost} className="mt-2 space-y-3.5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-semibold mb-1">
                  {tr("Кого вы ищете?", "Who are you looking for?")}
                </label>
                <select
                  value={formRole}
                  onChange={(e) => setFormRole(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                >
                  <option value="artist">
                    {tr("Ищу художника", "Looking for Artist")}
                  </option>
                  <option value="writer">
                    {tr("Ищу сценариста", "Looking for Writer")}
                  </option>
                  <option value="colorist_typer">
                    {tr(
                      "Ищу колориста / тайпера",
                      "Looking for Colorist / Typesetter",
                    )}
                  </option>
                  <option value="editor_proofreader">
                    {tr(
                      "Ищу редактора / бета-ридера",
                      "Looking for Editor / Beta-reader",
                    )}
                  </option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {tr("Ваша роль / навыки", "Your Role / Specialty")}
                </label>
                <input
                  type="text"
                  value={formSpecialty}
                  onChange={(e) => setFormSpecialty(e.target.value)}
                  placeholder={tr(
                    "Сценарист / Лайн-художник...",
                    "Writer / Line Artist...",
                  )}
                  className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-semibold mb-1">
                  {tr("Формат объёма", "Project Scope")}
                </label>
                <select
                  value={formScale}
                  onChange={(e) => setFormScale(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                >
                  <option value="oneshot_jam">
                    {tr("Короткий ваншот / Джем", "Short Oneshot / Jam")}
                  </option>
                  <option value="series">
                    {tr("Серия / Долгий проект", "Ongoing Series")}
                  </option>
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">
                  {tr("Условия", "Compensation")}
                </label>
                <select
                  value={formComp}
                  onChange={(e) => setFormComp(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                >
                  <option value="enthusiasm">
                    {tr("Энтузиазм / портфолио", "Passion / Portfolio")}
                  </option>
                  <option value="revshare_50_50">
                    {tr("50 на 50 с донатов", "50/50 Tip Revshare")}
                  </option>
                  <option value="paid">{tr("Оплата", "Paid")}</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold mb-1">
                {tr("Заголовок заявки", "Headline")}
              </label>
              <input
                type="text"
                required
                value={formHeadline}
                onChange={(e) => setFormHeadline(e.target.value)}
                placeholder={tr(
                  "Готов сценарий мистического ваншота на 10 страниц — ищу художника",
                  "10-page mystery oneshot script ready — looking for a line artist",
                )}
                className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">
                {tr(
                  "Логлайн сценария или описание вашего опыта и темпа",
                  "Story pitch or summary of your style & schedule",
                )}
              </label>
              <textarea
                rows={3}
                required
                value={formSynopsis}
                onChange={(e) => setFormSynopsis(e.target.value)}
                placeholder={tr(
                  "Коротко опишите сюжет, референсы, объём работы и чего ждёте от соавтора...",
                  "Briefly describe the story, visual references, page count, and what you're looking for...",
                )}
                className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1.5">
                {tr("Жанры (до 4)", "Genres (up to 4)")}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {COLLAB_GENRES.map((g) => {
                  const active = formGenres.includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() =>
                        setFormGenres((prev) =>
                          active
                            ? prev.filter((x) => x !== g)
                            : prev.length < 4
                              ? [...prev, g]
                              : prev,
                        )
                      }
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                        active
                          ? "border-[var(--koma-accent)] bg-[var(--koma-accent)] text-white"
                          : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)]"
                      }`}
                    >
                      {formatGenreTag(g, locale)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-semibold">
                  {tr(
                    `Примеры рисовки / референсы (${formSamples.length}/3, необязательно)`,
                    `Art samples / references (${formSamples.length}/3, optional)`,
                  )}
                </label>
                {formSamples.length < 3 && (
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--koma-accent)] hover:border-[var(--koma-accent)]">
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>
                      {uploadingSample
                        ? tr("Загрузка...", "Uploading...")
                        : tr("+ Добавить арт", "+ Add Art")}
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadSampleImage(f);
                        e.target.value = "";
                      }}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              {formSamples.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {formSamples.map((url, idx) => (
                    <div
                      key={url}
                      className="relative aspect-[4/3] overflow-hidden rounded-lg border border-[var(--koma-border)]"
                    >
                      <img
                        src={url}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setFormSamples((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                        className="absolute right-1 top-1 rounded bg-black/80 p-0.5 text-white hover:text-rose-400 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {myProjects.length > 0 && (
              <div className="space-y-1.5">
                <label className="block font-semibold">
                  {tr(
                    "Прикрепить ваши тайтлы на KOMA",
                    "Attach your published KOMA works",
                  )}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {myProjects.map((p) => {
                    const checked = formSlugs.includes(p.slug);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setFormSlugs((prev) =>
                            checked
                              ? prev.filter((s) => s !== p.slug)
                              : [...prev, p.slug],
                          )
                        }
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                          checked
                            ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                            : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)]"
                        }`}
                      >
                        {checked ? "✓ " : "+ "}
                        {p.title} (
                        {renderModeLabelLocalized(
                          p.primaryFormat,
                          locale,
                          false,
                        )}
                        )
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 border-t border-[var(--koma-border)] pt-3">
              <div>
                <label className="mb-1 flex items-center gap-1.5 font-semibold">
                  <SocialBrandIcon kind="telegram" className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                  {tr("Telegram (ссылка или @ник)", "Telegram (URL or @handle)")}
                </label>
                <input
                  type="text"
                  value={formTelegram}
                  onChange={(e) => setFormTelegram(e.target.value)}
                  placeholder="@username / https://t.me/username"
                  className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                />
              </div>
              <div>
                <label className="mb-1 flex items-center gap-1.5 font-semibold">
                  <SocialBrandIcon kind="discord" className="h-3.5 w-3.5 text-[#7289da]" />
                  {tr("Discord (ник без #0000)", "Discord username")}
                </label>
                <input
                  type="text"
                  value={formDiscord}
                  onChange={(e) => setFormDiscord(e.target.value)}
                  placeholder="rin_ink"
                  className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                />
              </div>
            </div>

            {formErr && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-300">
                {formErr}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setCreateOpen(false)}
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
                  ? tr("Публикация...", "Publishing...")
                  : tr("Опубликовать анкету", "Publish Listing")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
