import { useEffect, useMemo, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  AlertCircle,
  Archive,
  ArrowDown,
  ArrowUp,
  BarChart3,
  BookOpen,
  Bug,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  ExternalLink,
  Flag,
  GitBranch,
  Headphones,
  Heart,
  ImagePlus,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Star,
  TrendingUp,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  createChapter,
  deleteChapterApi,
  deleteProject,
  exportProjectBundle,
  fetchChapterAnalytics,
  fetchModerationOverview,
  fetchProfile,
  fetchProject,
  fetchProjectIssues,
  fetchProjects,
  importProjectBundle,
  patchChapterApi,
  publishChapter,
  replySupportTicketApi,
  resolveModerationReportApi,
  resolveProjectIssue,
  setFeaturedProject,
  updateProject,
  uploadAudioAsset,
  uploadMediaInstant,
} from "@/lib/api";
import {
  EXHAUSTIVE_GENRE_TAGS,
  formatContentWarning,
  formatGenreTag,
  formatReadingDuration,
  formatReleaseStatus,
  formatShowsReadingDuration,
  getContentWarningsForFormat,
} from "@/lib/genresAndDuration";
import { renderModeLabelLocalized, useStudioLocale } from "@/lib/studioI18n";
import {
  buildZipBlob,
  downloadBlob,
  extractAllZipEntries,
  fetchAssetBytes,
} from "@/lib/zipArchive";
import { useAuthStore } from "@/store/authStore";
import { AppShell } from "@/components/AppShell";
import { CoverThumbnail, pickBestUrl } from "@/components/TiledArtwork";
import { Button } from "@/components/ui/Button";
import {
  type AnalyticsSummaryResponse,
  type ChapterReleaseStatus,
  type ContentReportDto,
  type ProjectDetailResponse,
  type ProjectExportBundle,
  type ProjectRecord,
  type RenderMode,
  type SceneIssueReportDto,
  type SupportTicketDto,
} from "@/types/koma";

type HubSection = "projects" | "moderation";

function formatReportReasonLabel(reason: string, isEn: boolean): string {
  if (isEn) {
    switch (reason) {
      case "missing_18_plus":
        return "Missing 18+ age rating";
      case "copyright":
        return "Plagiarism / copyright";
      case "prohibited_content":
        return "Prohibited content or spam";
      case "harassment":
        return "Harassment / hate speech";
      case "broken_content":
        return "Broken chapters / won't open";
      case "other":
        return "Other reason";
      default:
        return reason;
    }
  }
  switch (reason) {
    case "missing_18_plus":
      return "Отсутствует маркировка 18+";
    case "copyright":
      return "Плагиат / авторские права";
    case "prohibited_content":
      return "Запрещённый контент или спам";
    case "harassment":
      return "Оскорбления / травля";
    case "broken_content":
      return "Битые главы / не открывается";
    case "other":
      return "Другая причина";
    default:
      return reason;
  }
}

function unitPluralLocalized(
  count: number,
  mode: RenderMode,
  isEn: boolean,
): string {
  if (isEn) {
    if (mode === "mangaPagedRtl") return `${count} ${count === 1 ? "p." : "pp."}`;
    if (mode === "manhwaScroll")
      return `${count} ${count === 1 ? "strip" : "strips"}`;
    if (mode === "lightNovel")
      return `${count} ${count === 1 ? "ep." : "eps."}`;
    if (mode === "comicPagedLtr" || mode === "hybridComic")
      return `${count} ${count === 1 ? "panel" : "panels"}`;
    return `${count} ${count === 1 ? "scene" : "scenes"}`;
  }
  const n = Math.abs(count) % 100;
  const n1 = n % 10;
  if (mode === "mangaPagedRtl") return `${count} стр.`;
  if (mode === "manhwaScroll") {
    if (n > 10 && n < 20) return `${count} полос`;
    if (n1 === 1) return `${count} полоса`;
    if (n1 >= 2 && n1 <= 4) return `${count} полосы`;
    return `${count} полос`;
  }
  if (mode === "lightNovel") {
    if (n > 10 && n < 20) return `${count} блоков`;
    if (n1 === 1) return `${count} блок`;
    if (n1 >= 2 && n1 <= 4) return `${count} блока`;
    return `${count} блоков`;
  }
  if (mode === "comicPagedLtr" || mode === "hybridComic") {
    if (n > 10 && n < 20) return `${count} кадров`;
    if (n1 === 1) return `${count} кадр`;
    if (n1 >= 2 && n1 <= 4) return `${count} кадра`;
    return `${count} кадров`;
  }
  if (n > 10 && n < 20) return `${count} сцен`;
  if (n1 === 1) return `${count} сцена`;
  if (n1 >= 2 && n1 <= 4) return `${count} сцены`;
  return `${count} сцен`;
}

function funnelTitleForFormat(mode: RenderMode, isEn: boolean): string {
  if (isEn) {
    switch (mode) {
      case "mangaPagedRtl":
        return "Page Read-Through Funnel";
      case "comicPagedLtr":
        return "Panel & Strip Read-Through";
      case "manhwaScroll":
        return "Scroll Strip Retention";
      case "lightNovel":
        return "Light Novel Chapter Read-Through";
      default:
        return "Scene Retention Funnel";
    }
  }
  switch (mode) {
    case "mangaPagedRtl":
      return "Дочитываемость по страницам";
    case "comicPagedLtr":
      return "Дочитываемость по кадрам и стрипам";
    case "manhwaScroll":
      return "Дочитываемость по полосам скролла";
    case "lightNovel":
      return "Дочитываемость глав ранобэ";
    default:
      return "Воронка удержания по сценам";
  }
}

export function AuthorDashboardPage() {
  const { slug: paramSlug } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const { locale, isEn, tr } = useStudioLocale();
  const user = useAuthStore((s) => s.user);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);

  const [section, setSection] = useState<HubSection>(
    searchParams.get("tab") === "moderation" ? "moderation" : "projects",
  );

  const [myProjects, setMyProjects] = useState<ProjectRecord[]>([]);
  const [projectFilter, setProjectFilter] = useState("");
  const [selectedSlug, setSelectedSlug] = useState<string>(paramSlug ?? "");
  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsSummaryResponse | null>(
    null,
  );
  const [issues, setIssues] = useState<SceneIssueReportDto[]>([]);
  const [selectedChapterSlug, setSelectedChapterSlug] = useState<string>("");

  const [notice, setNotice] = useState<{
    text: string;
    tone: "ok" | "err";
  } | null>(null);
  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(
    null,
  );
  const [backupMenuOpen, setBackupMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  // Inline / Modal Project Metadata Editor State
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaTitle, setMetaTitle] = useState("");
  const [metaSubtitle, setMetaSubtitle] = useState("");
  const [metaSynopsis, setMetaSynopsis] = useState("");
  const [metaStatus, setMetaStatus] = useState("ongoing");
  const [metaRating, setMetaRating] = useState("12+");
  const [metaMinutes, setMetaMinutes] = useState(15);
  const [metaCustomDuration, setMetaCustomDuration] = useState(false);
  const [metaTags, setMetaTags] = useState<string[]>([]);
  const [metaCustomTag, setMetaCustomTag] = useState("");
  const [metaWarnings, setMetaWarnings] = useState<string[]>([]);
  const [savingMeta, setSavingMeta] = useState(false);

  // Per-chapter controls: rename, timer popover, delete confirm
  const [renamingChSlug, setRenamingChSlug] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [schedulingChSlug, setSchedulingChSlug] = useState<string | null>(null);
  const [scheduleDateDraft, setScheduleDateDraft] = useState("");
  const [deletingChSlug, setDeletingChSlug] = useState<string | null>(null);

  // Moderator & Support Queue State (`user.isAdmin`)
  const [reports, setReports] = useState<ContentReportDto[]>([]);
  const [tickets, setTickets] = useState<SupportTicketDto[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [loadingMod, setLoadingMod] = useState(false);

  useEffect(() => {
    if (searchParams.get("tab") === "moderation" && user?.isAdmin) {
      setSection("moderation");
    }
  }, [searchParams, user?.isAdmin]);

  const loadModerationQueue = () => {
    if (!user?.isAdmin) return;
    setLoadingMod(true);
    fetchModerationOverview()
      .then((res) => {
        setReports(res.reports);
        setTickets(res.tickets);
      })
      .catch(() => {})
      .finally(() => setLoadingMod(false));
  };

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    if (user.isAdmin) {
      loadModerationQueue();
    }

    const load = user.isAdmin
      ? Promise.all([
          fetchProfile(user.username),
          fetchProjects({ includeDrafts: true }),
        ]).then(([prof, all]) => {
          const byId = new Map<string, ProjectRecord>();
          for (const p of prof.authoredProjects) byId.set(p.id, p);
          for (const p of all) byId.set(p.id, p);
          return Array.from(byId.values());
        })
      : fetchProfile(user.username).then((prof) => prof.authoredProjects);

    load
      .then((projects) => {
        setMyProjects(projects);
        const initial = paramSlug || projects[0]?.slug || "";
        setSelectedSlug(initial);
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, paramSlug]);

  useEffect(() => {
    if (!user || !selectedSlug) {
      setDetail(null);
      return;
    }
    setEditingMeta(false);
    setBackupMenuOpen(false);
    setRenamingChSlug(null);
    setSchedulingChSlug(null);
    setDeletingChSlug(null);

    fetchProject(selectedSlug)
      .then(async (d) => {
        setDetail(d);
        const firstCh = d.chapters[0]?.slug ?? "";
        setSelectedChapterSlug(firstCh);
        if (d.viewer.canManage) {
          const [iss, an] = await Promise.all([
            fetchProjectIssues(selectedSlug).catch(() => []),
            firstCh
              ? fetchChapterAnalytics(selectedSlug, firstCh).catch(() => null)
              : Promise.resolve(null),
          ]);
          setIssues(iss);
          setAnalytics(an);
        }
      })
      .catch(() => setDetail(null));
  }, [user, selectedSlug]);

  useEffect(() => {
    if (!detail?.viewer.canManage || !selectedChapterSlug) return;
    fetchChapterAnalytics(detail.project.slug, selectedChapterSlug)
      .then(setAnalytics)
      .catch(() => setAnalytics(null));
  }, [detail?.project.slug, detail?.viewer.canManage, selectedChapterSlug]);

  const showNotice = (text: string, tone: "ok" | "err" = "ok") => {
    setNotice({ text, tone });
    setTimeout(() => setNotice(null), 4000);
  };

  const openMetaEditor = () => {
    if (!detail) return;
    const p = detail.project;
    setMetaTitle(p.title);
    setMetaSubtitle(p.subtitle || "");
    setMetaSynopsis(p.synopsis || "");
    setMetaStatus(p.releaseStatus || "ongoing");
    setMetaRating(p.ageRating || "12+");
    setMetaMinutes(p.estimatedMinutes || 15);
    setMetaCustomDuration((p.estimatedMinutes || 15) > 90);
    setMetaTags(p.tags ?? []);
    setMetaWarnings(p.contentWarnings ?? []);
    setEditingMeta(true);
  };

  const handleSaveMetadata = async () => {
    if (!detail) return;
    if (!metaTitle.trim()) {
      showNotice(
        tr("Укажите название произведения.", "Please enter a title."),
        "err",
      );
      return;
    }
    setSavingMeta(true);
    try {
      const updated = await updateProject(detail.project.slug, {
        title: metaTitle.trim(),
        subtitle: metaSubtitle.trim(),
        synopsis: metaSynopsis.trim(),
        releaseStatus: metaStatus,
        ageRating: metaRating,
        estimatedMinutes: Math.max(1, Math.min(6000, metaMinutes)),
        tags: metaTags,
        contentWarnings: metaWarnings,
      });
      setDetail({ ...detail, project: updated });
      setMyProjects((prev) =>
        prev.map((x) => (x.slug === updated.slug ? updated : x)),
      );
      setEditingMeta(false);
      showNotice(
        tr(
          "Описание, жанры и параметры релиза сохранены.",
          "Synopsis, genres, and release settings saved.",
        ),
      );
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : tr("Не удалось сохранить описание.", "Failed to save metadata."),
        "err",
      );
    } finally {
      setSavingMeta(false);
    }
  };

  const handleCoverUpload = async (file: File) => {
    if (!detail) return;
    try {
      const ev = await uploadMediaInstant(file, {
        projectId: detail.project.id,
        maxTileHeight: 1600,
      });
      const tile = ev.manifest?.tiles[0];
      const url = tile ? pickBestUrl(tile, 1280) : undefined;
      if (url) {
        const updated = await updateProject(detail.project.slug, {
          coverUrl: url,
          coverThumbhash: tile?.thumbhash,
        });
        setDetail({ ...detail, project: updated });
        setMyProjects((prev) =>
          prev.map((x) => (x.slug === updated.slug ? updated : x)),
        );
        showNotice(
          tr("Обложка произведения обновлена.", "Work cover updated."),
        );
      }
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : tr("Ошибка загрузки обложки.", "Cover upload failed."),
        "err",
      );
    }
  };

  const [zipBusy, setZipBusy] = useState(false);

  const handleExportZip = async () => {
    if (!detail || zipBusy) return;
    setZipBusy(true);
    try {
      const bundle = await exportProjectBundle(detail.project.slug);
      let json = JSON.stringify(bundle, null, 2);
      const urls = Array.from(
        new Set(json.match(/\/media\/[A-Za-z0-9_\-./%]+/g) ?? []),
      );
      const entries: { path: string; data: Uint8Array | string }[] = [];
      let missing = 0;
      for (const url of urls) {
        const bytes = await fetchAssetBytes(url);
        if (!bytes) {
          missing++;
          continue;
        }
        const rel = `media/${url.replace(/^\/media\//, "")}`;
        entries.push({ path: rel, data: bytes });
        json = json.split(url).join(`./${rel}`);
      }
      entries.unshift({ path: "project-backup.json", data: json });
      downloadBlob(
        `${detail.project.slug}-koma-backup.zip`,
        buildZipBlob(entries),
      );
      setBackupMenuOpen(false);
      showNotice(
        tr(
          `Полный бэкап с медиа готов (${urls.length - missing} файлов).`,
          `Full media backup ready (${urls.length - missing} files).`,
        ),
      );
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : tr("Ошибка выгрузки архива.", "Failed to export backup."),
        "err",
      );
    } finally {
      setZipBusy(false);
    }
  };

  const handleExportJson = async () => {
    if (!detail) return;
    try {
      const bundle = await exportProjectBundle(detail.project.slug);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: "application/json",
      });
      downloadBlob(`${detail.project.slug}-koma-backup.json`, blob);
      setBackupMenuOpen(false);
      showNotice(
        tr(
          "Бэкап проекта (.json) успешно выгружен.",
          "Project backup (.json) exported.",
        ),
      );
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : tr("Ошибка выгрузки архива.", "Failed to export backup."),
        "err",
      );
    }
  };

  const handleImportJson = async (file: File) => {
    try {
      let jsonText: string;
      let restoredFiles = 0;

      if (file.name.toLowerCase().endsWith(".zip")) {
        setZipBusy(true);
        showNotice(
          tr(
            "Распаковка архива и загрузка медиафайлов...",
            "Unpacking archive & uploading media assets...",
          ),
        );
        const entries = await extractAllZipEntries(file);
        const jsonBytes =
          entries.get("project-backup.json") ??
          entries.get("project-bundle.json") ??
          Array.from(entries.entries()).find(([k]) => k.endsWith(".json"))?.[1];
        if (!jsonBytes) {
          throw new Error(
            tr(
              "В ZIP-архиве не найден файл project-backup.json.",
              "project-backup.json not found inside ZIP archive.",
            ),
          );
        }
        jsonText = new TextDecoder("utf-8").decode(jsonBytes);

        for (const [entryPath, bytes] of entries.entries()) {
          if (!entryPath.startsWith("media/")) continue;
          const localTokenA = `./${entryPath}`;
          const localTokenB = `/${entryPath}`;
          if (
            !jsonText.includes(localTokenA) &&
            !jsonText.includes(localTokenB)
          ) {
            continue;
          }
          const baseName = entryPath.split("/").pop() || "asset.webp";
          const lower = baseName.toLowerCase();
          const copyBuf = new Uint8Array(bytes.byteLength);
          copyBuf.set(bytes);

          let liveUrl: string | undefined;
          if (/\.(png|jpe?g|webp|gif|avif)$/.test(lower)) {
            const mime = lower.endsWith(".png")
              ? "image/png"
              : lower.endsWith(".webp")
                ? "image/webp"
                : lower.endsWith(".gif")
                  ? "image/gif"
                  : "image/jpeg";
            const ev = await uploadMediaInstant(
              new File([copyBuf], baseName, { type: mime }),
              { maxTileHeight: 4096 },
            );
            const tile = ev.manifest?.tiles[0];
            liveUrl = tile ? pickBestUrl(tile, 1920) : undefined;
          } else {
            const uploaded = await uploadAudioAsset(
              new File([copyBuf], baseName),
            );
            liveUrl = uploaded.audioUrl ?? undefined;
          }

          if (liveUrl) {
            jsonText = jsonText
              .split(localTokenA)
              .join(liveUrl)
              .split(localTokenB)
              .join(liveUrl);
            restoredFiles++;
          }
        }
      } else {
        jsonText = await file.text();
      }

      const bundle = JSON.parse(jsonText) as ProjectExportBundle;
      const imported = await importProjectBundle(bundle);
      setMyProjects((prev) => [imported, ...prev]);
      setSelectedSlug(imported.slug);
      setSection("projects");
      setBackupMenuOpen(false);
      navigate(`/author/${imported.slug}`);
      showNotice(
        restoredFiles > 0
          ? tr(
              `Проект «${imported.title}» восстановлен из ZIP (${restoredFiles} медиафайлов).`,
              `Project “${imported.title}” restored from ZIP (${restoredFiles} media files).`,
            )
          : tr(
              `Проект «${imported.title}» импортирован.`,
              `Project “${imported.title}” imported.`,
            ),
      );
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : tr(
              "Некорректный файл бэкапа (.json / .zip).",
              "Invalid project backup (.json / .zip).",
            ),
        "err",
      );
    } finally {
      setZipBusy(false);
    }
  };

  const refreshDetailAndList = async (slug: string) => {
    const refreshed = await fetchProject(slug);
    setDetail(refreshed);
    setMyProjects((prev) =>
      prev.map((p) => (p.slug === slug ? refreshed.project : p)),
    );
  };

  const handleChapterRelease = async (
    chSlug: string,
    status: ChapterReleaseStatus,
    explicitDate?: string,
  ) => {
    if (!detail) return;
    try {
      let pubAt: string | null = null;
      if (status === "scheduled") {
        if (!explicitDate) {
          showNotice(
            tr(
              "Выберите дату и время отложенного выхода главы.",
              "Select a date and time for scheduled chapter release.",
            ),
            "err",
          );
          return;
        }
        pubAt = new Date(explicitDate).toISOString();
      }
      await publishChapter(detail.project.slug, chSlug, {
        releaseStatus: status,
        publishAt: pubAt,
      });
      await refreshDetailAndList(detail.project.slug);
      setSchedulingChSlug(null);
      showNotice(
        status === "published"
          ? tr(
              "Глава опубликована в каталоге!",
              "Chapter published to catalog!",
            )
          : status === "scheduled"
            ? tr(
                "Выход главы запланирован по таймеру.",
                "Chapter scheduled for automatic release.",
              )
            : tr(
                "Глава возвращена в личные черновики.",
                "Chapter moved back to private drafts.",
              ),
      );
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : tr(
              "Не удалось изменить статус главы.",
              "Failed to update chapter release status.",
            ),
        "err",
      );
    }
  };

  const handleRenameChapter = async (chSlug: string) => {
    if (!detail || !renameDraft.trim()) return;
    try {
      await patchChapterApi(detail.project.slug, chSlug, {
        title: renameDraft.trim(),
      });
      await refreshDetailAndList(detail.project.slug);
      setRenamingChSlug(null);
      showNotice(tr("Название главы обновлено.", "Chapter title updated."));
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : tr("Не удалось переименовать главу.", "Failed to rename chapter."),
        "err",
      );
    }
  };

  const handleChangeChapterVolume = async (
    chSlug: string,
    volumeNumber: number,
  ) => {
    if (!detail) return;
    try {
      await patchChapterApi(detail.project.slug, chSlug, { volumeNumber });
      await refreshDetailAndList(detail.project.slug);
      showNotice(
        tr(`Глава перенесена в Том ${volumeNumber}.`, `Chapter moved to Volume ${volumeNumber}.`),
      );
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : tr("Не удалось изменить том.", "Failed to update chapter volume."),
        "err",
      );
    }
  };

  const handleMoveChapter = async (chSlug: string, dir: -1 | 1) => {
    if (!detail) return;
    try {
      await patchChapterApi(detail.project.slug, chSlug, {
        moveDirection: dir,
      });
      await refreshDetailAndList(detail.project.slug);
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : tr("Не удалось изменить порядок.", "Failed to reorder chapters."),
        "err",
      );
    }
  };

  const handleDeleteChapter = async (chSlug: string) => {
    if (!detail) return;
    try {
      await deleteChapterApi(detail.project.slug, chSlug);
      await refreshDetailAndList(detail.project.slug);
      setDeletingChSlug(null);
      showNotice(tr("Глава удалена.", "Chapter deleted."));
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : tr("Не удалось удалить главу.", "Failed to delete chapter."),
        "err",
      );
    }
  };

  const filteredProjects = useMemo(() => {
    const q = projectFilter.trim().toLowerCase();
    if (!q) return myProjects;
    return myProjects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.authorUsername.toLowerCase().includes(q),
    );
  }, [myProjects, projectFilter]);

  const openReportsCount = reports.filter((r) => r.status === "open").length;
  const openTicketsCount = tickets.filter((t) => t.status === "open").length;
  const totalOpenModCount = openReportsCount + openTicketsCount;

  const isLinearFormat =
    detail?.project.primaryFormat === "mangaPagedRtl" ||
    detail?.project.primaryFormat === "comicPagedLtr" ||
    detail?.project.primaryFormat === "manhwaScroll" ||
    detail?.project.primaryFormat === "lightNovel";

  const portfolio = useMemo(() => {
    const own = user?.isAdmin
      ? myProjects.filter((p) => p.authorUsername === user.username)
      : myProjects;
    const views = own.reduce((s, p) => s + p.viewsCount, 0);
    const likes = own.reduce((s, p) => s + p.likesCount, 0);
    return {
      works: own.length,
      published: own.filter((p) => p.isPublished).length,
      views,
      likes,
      conversion: views > 0 ? (likes / views) * 100 : 0,
      best: [...own].sort((a, b) => b.viewsCount - a.viewsCount).slice(0, 3),
    };
  }, [myProjects, user]);

  const chapterStats = useMemo(() => {
    const chs = detail?.chapters ?? [];
    const pub = chs.filter((c) => c.releaseStatus === "published").length;
    const sched = chs.filter((c) => c.releaseStatus === "scheduled").length;
    const units = chs.reduce((s, c) => s + (c.pageCount ?? 0), 0);
    return { total: chs.length, pub, sched, draft: chs.length - pub - sched, units };
  }, [detail?.chapters]);
  const showChoiceAnalytics =
    !isLinearFormat || (analytics?.choiceDistribution?.length ?? 0) > 0;

  return (
    <AppShell>
      <div className="mx-auto max-w-[1320px] px-4 py-6 sm:px-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--koma-border)] pb-5">
          <div>
            <p className="text-xs font-semibold text-[var(--koma-text-muted)]">
              {tr(
                "Кабинет автора · релизы, главы и читательская статистика",
                "Creator Hub · releases, chapters & reader analytics",
              )}
            </p>
            <h1 className="mt-1 font-display text-3xl sm:text-4xl font-bold">
              {tr("Мастерская произведений", "Creator Workshop")}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user?.isAdmin && (
              <div className="inline-flex rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setSection("projects");
                    setSearchParams({});
                  }}
                  className={`rounded-md px-3 py-1.5 cursor-pointer ${
                    section === "projects"
                      ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                      : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  {tr("Произведения", "Works")} ({myProjects.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSection("moderation");
                    setSearchParams({ tab: "moderation" });
                    loadModerationQueue();
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 cursor-pointer ${
                    section === "moderation"
                      ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                      : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                  <span>
                    {tr("Модерация и поддержка", "Moderation & Support")}
                  </span>
                  {totalOpenModCount > 0 && (
                    <span className="rounded-full bg-rose-600 px-1.5 py-0.2 text-[10px] font-bold text-white">
                      {totalOpenModCount}
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>

        {notice && (
          <div
            role="status"
            aria-live="polite"
            className={`fixed bottom-20 right-4 md:bottom-6 md:right-6 z-50 flex items-center gap-2.5 rounded-lg border px-4 py-2.5 text-xs font-semibold shadow-2xl backdrop-blur-md ${
              notice.tone === "err"
                ? "border-rose-500/60 bg-[var(--koma-surface-elevated)] text-rose-200"
                : "border-emerald-500/50 bg-[var(--koma-surface-elevated)] text-emerald-300"
            }`}
          >
            {notice.tone === "err" ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {!user ? (
          <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-10 text-center space-y-4">
            <p className="text-sm text-[var(--koma-text-muted)]">
              {tr(
                "Войдите в аккаунт автора, чтобы управлять своими тайтлами, отложенными главами, бета-ссылками и дочитываемостью.",
                "Sign in to your creator account to manage your titles, scheduled chapters, beta preview links, and retention analytics.",
              )}
            </p>
            <Button variant="plate" onClick={() => setAuthModalOpen(true)}>
              {tr("Войти или зарегистрироваться", "Sign In or Register")}
            </Button>
          </div>
        ) : section === "moderation" && user.isAdmin ? (
          /* ==================================================================
             ADMIN MODERATION & SUPPORT QUEUE
             ================================================================== */
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--koma-accent)]/40 bg-[var(--koma-accent)]/10 p-4 text-xs">
              <div className="space-y-0.5">
                <div className="font-bold text-sm text-[var(--koma-text)]">
                  {tr(
                    "Расширенная админ-панель KOMA",
                    "Full KOMA Admin Console",
                  )}
                </div>
                <p className="text-[var(--koma-text-muted)]">
                  {tr(
                    "Удаление отдельных глав и тайтлов с причиной и уведомлением автору, блокировка аккаунтов и журнал аудита.",
                    "Delete chapters or titles with mandatory reason & author notifications, ban accounts, and inspect audit logs.",
                  )}
                </p>
              </div>
              <Link to="/admin">
                <Button size="sm" variant="plate">
                  {tr("Открыть полную Админ-панель →", "Open Full Admin Panel →")}
                </Button>
              </Link>
            </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* LEFT: Content Reports on Titles */}
            <div className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-display text-2xl font-bold">
                  <Flag className="h-5 w-5 text-rose-400" />
                  {tr(
                    `Жалобы на произведения (${reports.length})`,
                    `Content Reports (${reports.length})`,
                  )}
                </h2>
                <Button size="sm" variant="ghost" onClick={loadModerationQueue}>
                  {tr("Обновить", "Refresh")}
                </Button>
              </div>

              {loadingMod ? (
                <div className="h-40 rounded-lg koma-skeleton" />
              ) : reports.length === 0 ? (
                <p className="py-8 text-center text-[var(--koma-text-muted)]">
                  {tr(
                    "Жалоб на произведения пока не поступало.",
                    "No content reports submitted yet.",
                  )}
                </p>
              ) : (
                <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                  {reports.map((rep) => (
                    <div
                      key={rep.id}
                      className={`rounded-lg border p-3.5 space-y-2.5 ${
                        rep.status === "open"
                          ? "border-rose-500/40 bg-[var(--koma-bg)]"
                          : "border-[var(--koma-border)] bg-[var(--koma-bg)]/50 opacity-75"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Link
                          to={`/title/${rep.projectSlug}`}
                          className="font-bold text-sm hover:text-[var(--koma-accent)] underline underline-offset-2"
                        >
                          {rep.projectTitle}
                        </Link>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            rep.status === "open"
                              ? "bg-rose-500/20 text-rose-300"
                              : rep.status === "resolved"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-white/10 text-[var(--koma-text-muted)]"
                          }`}
                        >
                          {rep.status === "open"
                            ? tr("Открыта", "Open")
                            : rep.status === "resolved"
                              ? tr("Приняты меры", "Action Taken")
                              : tr("Отклонена", "Dismissed")}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--koma-text-muted)]">
                        <span className="rounded bg-[var(--koma-surface)] px-2 py-0.5 font-semibold text-[var(--koma-text)]">
                          {formatReportReasonLabel(rep.reason, isEn)}
                        </span>
                        <span>
                          {tr("От:", "From:")}{" "}
                          {rep.reporterUsername
                            ? `@${rep.reporterUsername}`
                            : tr("Гость", "Guest")}
                        </span>
                      </div>

                      {rep.details && (
                        <p className="leading-relaxed text-[var(--koma-text)]">
                          {rep.details}
                        </p>
                      )}

                      {rep.status === "open" && (
                        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[var(--koma-border)]">
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={async () => {
                              await resolveModerationReportApi(rep.id, {
                                status: "resolved",
                                hideProject: true,
                                moderatorNote: tr(
                                  "Произведение скрыто модератором",
                                  "Work hidden by moderator",
                                ),
                              });
                              showNotice(
                                tr(
                                  `Тайтл «${rep.projectTitle}» скрыт с витрины, жалоба закрыта.`,
                                  `Title “${rep.projectTitle}” hidden from catalog, report closed.`,
                                ),
                              );
                              loadModerationQueue();
                            }}
                          >
                            <EyeOff className="h-3.5 w-3.5" />
                            {tr("Скрыть тайтл", "Hide Title")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              await resolveModerationReportApi(rep.id, {
                                status: "resolved",
                                hideProject: false,
                                moderatorNote: tr(
                                  "Обработано модератором",
                                  "Reviewed by moderator",
                                ),
                              });
                              showNotice(
                                tr(
                                  "Жалоба отмечена как решённая.",
                                  "Report marked as resolved.",
                                ),
                              );
                              loadModerationQueue();
                            }}
                          >
                            <Check className="h-3.5 w-3.5" />
                            {tr("Решено", "Resolve")}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              await resolveModerationReportApi(rep.id, {
                                status: "dismissed",
                                hideProject: false,
                              });
                              showNotice(
                                tr("Жалоба отклонена.", "Report dismissed."),
                              );
                              loadModerationQueue();
                            }}
                          >
                            {tr("Отклонить", "Dismiss")}
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* RIGHT: User Support Tickets */}
            <div className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-display text-2xl font-bold">
                  <Headphones className="h-5 w-5 text-[var(--koma-accent)]" />
                  {tr(
                    `Обращения в поддержку (${tickets.length})`,
                    `Support Tickets (${tickets.length})`,
                  )}
                </h2>
              </div>

              {loadingMod ? (
                <div className="h-40 rounded-lg koma-skeleton" />
              ) : tickets.length === 0 ? (
                <p className="py-8 text-center text-[var(--koma-text-muted)]">
                  {tr(
                    "Новых обращений в службу поддержки нет.",
                    "No open support tickets.",
                  )}
                </p>
              ) : (
                <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                  {tickets.map((tk) => (
                    <div
                      key={tk.id}
                      className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm">{tk.subject}</span>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            tk.status === "answered"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-amber-500/20 text-amber-300"
                          }`}
                        >
                          {tk.status === "answered"
                            ? tr("Отвечено", "Answered")
                            : tr("Ожидает ответа", "Awaiting Reply")}
                        </span>
                      </div>

                      <div className="text-[11px] text-[var(--koma-text-muted)]">
                        {tr("Пользователь:", "User:")}{" "}
                        <strong>
                          {tk.username
                            ? `@${tk.username}`
                            : tk.contactEmail || tr("Гость", "Guest")}
                        </strong>
                      </div>

                      <p className="leading-relaxed text-[var(--koma-text)]">
                        {tk.message}
                      </p>

                      {tk.moderatorReply && (
                        <div className="rounded border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-emerald-100">
                          <span className="font-semibold text-emerald-300">
                            {tr("Ответ поддержки:", "Support reply:")}{" "}
                          </span>
                          {tk.moderatorReply}
                        </div>
                      )}

                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={replyDrafts[tk.id] ?? ""}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({
                              ...prev,
                              [tk.id]: e.target.value,
                            }))
                          }
                          placeholder={tr(
                            "Написать ответ пользователю...",
                            "Write a reply to the user...",
                          )}
                          className="h-8 flex-1 rounded-md border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 text-xs"
                        />
                        <Button
                          size="sm"
                          variant="plate"
                          disabled={!(replyDrafts[tk.id] ?? "").trim()}
                          onClick={async () => {
                            const text = (replyDrafts[tk.id] ?? "").trim();
                            if (!text) return;
                            await replySupportTicketApi(tk.id, {
                              reply: text,
                            });
                            setReplyDrafts((prev) => ({ ...prev, [tk.id]: "" }));
                            showNotice(
                              tr(
                                "Ответ отправлен пользователю.",
                                "Reply sent to user.",
                              ),
                            );
                            loadModerationQueue();
                          }}
                        >
                          <Send className="h-3 w-3" />
                          {tr("Ответить", "Reply")}
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          </div>
        ) : loading ? (
          <div className="h-72 rounded-xl koma-skeleton border border-[var(--koma-border)]" />
        ) : myProjects.length === 0 ? (
          <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-10 text-center space-y-4">
            <p className="text-sm text-[var(--koma-text-muted)]">
              {tr(
                "У вас пока нет созданных произведений. Нажмите «Создать» в верхней панели или восстановите проект из JSON-бэкапа.",
                "You have no works yet. Click “+ New Title” in the top bar or restore a project from a JSON backup.",
              )}
            </p>
            <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-4 text-xs font-semibold hover:border-[var(--koma-accent)]">
              <Upload className="h-3.5 w-3.5" />
              <span>
                {tr(
                  "Восстановить из бэкапа (.json / .zip)",
                  "Restore from Backup (.json / .zip)",
                )}
              </span>
              <input
                type="file"
                accept=".json,.zip,application/json,application/zip"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleImportJson(f);
                  e.target.value = "";
                }}
                className="hidden"
              />
            </label>
          </div>
        ) : (
          <div className="space-y-6">
            {/* ==============================================================
               1. MINI-CARD PROJECT SWITCHER (Thumbnail + Title + @slug + Status)
               ============================================================== */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--koma-text-muted)]">
                  {tr("Выберите произведение", "Select Work")} ({myProjects.length})
                </span>
                {myProjects.length > 4 && (
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--koma-text-muted)]" />
                    <input
                      type="text"
                      value={projectFilter}
                      onChange={(e) => setProjectFilter(e.target.value)}
                      placeholder={tr(
                        "Фильтр по названию или slug...",
                        "Filter by title or slug...",
                      )}
                      className="h-8 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] pl-8 pr-3 text-xs focus:border-[var(--koma-accent)] focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="flex gap-2.5 overflow-x-auto pb-1.5">
                {filteredProjects.map((p) => {
                  const active = selectedSlug === p.slug;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedSlug(p.slug);
                        navigate(`/author/${p.slug}`);
                      }}
                      className={`group flex w-60 shrink-0 items-center gap-3 rounded-xl border p-2 text-left transition cursor-pointer ${
                        active
                          ? "border-[var(--koma-accent)] bg-[var(--koma-surface-elevated)] shadow-md"
                          : "border-[var(--koma-border)] bg-[var(--koma-surface)] hover:border-[var(--koma-border-strong)]"
                      }`}
                    >
                      <div className="h-14 w-10.5 shrink-0 overflow-hidden rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)]">
                        <CoverThumbnail
                          url={p.coverUrl}
                          thumbhash={p.coverThumbhash}
                          alt={p.title}
                          className="h-full w-full"
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="truncate text-xs font-bold text-[var(--koma-text)]">
                          {p.title}
                        </div>
                        <div className="truncate font-mono-tech text-[10px] text-[var(--koma-text-muted)]">
                          /{p.slug} ·{" "}
                          {renderModeLabelLocalized(p.primaryFormat, locale, false)}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                              p.isPublished
                                ? "bg-emerald-500/15 text-emerald-400"
                                : "bg-amber-500/15 text-amber-300"
                            }`}
                          >
                            {p.isPublished
                              ? tr("В каталоге", "Published")
                              : tr("Черновик", "Draft")}
                          </span>
                          {p.ageRating === "18+" && (
                            <span className="rounded bg-rose-500/20 px-1 py-0.5 text-[9px] font-bold text-rose-300">
                              18+
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {detail && (
              <>
                {/* ==============================================================
                   2. ACTIVE PROJECT CONTROL CARD (Rich Metadata + Inline Editor)
                   ============================================================== */}
                <div className="grid grid-cols-1 gap-6 rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 md:grid-cols-12">
                  <div className="md:col-span-3 space-y-2.5">
                    <div className="aspect-[3/4] overflow-hidden rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)]">
                      <CoverThumbnail
                        url={detail.project.coverUrl}
                        thumbhash={detail.project.coverThumbhash}
                        alt={detail.project.title}
                        className="h-full w-full"
                      />
                    </div>
                    <label className="flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] text-xs font-medium hover:border-[var(--koma-accent)]">
                      <ImagePlus className="h-3.5 w-3.5" />
                      <span>{tr("Заменить обложку", "Replace Cover")}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleCoverUpload(f);
                          e.target.value = "";
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <div className="md:col-span-9 flex flex-col justify-between space-y-5">
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                detail.project.isPublished
                                  ? "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30"
                                  : "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                              }`}
                            >
                              {detail.project.isPublished
                                ? tr("В общем каталоге", "Public in Catalog")
                                : tr(
                                    "Личный черновик · виден только вам",
                                    "Private Draft · visible only to you",
                                  )}
                            </span>
                            <span className="rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--koma-text-muted)]">
                              {renderModeLabelLocalized(
                                detail.project.primaryFormat,
                                locale,
                                true,
                              )}
                            </span>
                            <span className="rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--koma-text-muted)]">
                              {formatReleaseStatus(
                                detail.project.releaseStatus,
                                locale,
                              )}
                            </span>
                            <span
                              className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                detail.project.ageRating === "18+"
                                  ? "bg-rose-500/20 text-rose-300"
                                  : "border border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)]"
                              }`}
                            >
                              {detail.project.ageRating}
                            </span>
                          </div>

                          <h2 className="font-display text-3xl font-bold leading-tight">
                            {detail.project.title}
                          </h2>
                          {detail.project.subtitle && (
                            <p className="text-sm font-medium text-[var(--koma-text-muted)]">
                              {detail.project.subtitle}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Link to={`/studio/${detail.project.slug}`}>
                            <Button variant="plate" size="sm">
                              <GitBranch className="h-3.5 w-3.5" />
                              {tr("Открыть редактор", "Open Studio")}
                            </Button>
                          </Link>
                          <Link to={`/title/${detail.project.slug}`}>
                            <Button variant="outline" size="sm">
                              <ExternalLink className="h-3.5 w-3.5" />
                              {detail.project.isPublished
                                ? tr("Страница тайтла", "Title Page")
                                : tr("Предпросмотр", "Preview")}
                            </Button>
                          </Link>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={openMetaEditor}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            {tr("Описание и жанры", "Synopsis & Genres")}
                          </Button>

                          {/* Discreet Backup & Admin Menu */}
                          <div className="relative">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setBackupMenuOpen((v) => !v)}
                              title={tr(
                                "Бэкап проекта и дополнительные действия",
                                "Project backup & extra actions",
                              )}
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                            {backupMenuOpen && (
                              <div className="absolute right-0 top-10 z-30 w-60 rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface-elevated)] p-1.5 text-xs shadow-2xl space-y-1">
                                <button
                                  type="button"
                                  onClick={handleExportJson}
                                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left font-medium hover:bg-[var(--koma-surface)] cursor-pointer"
                                >
                                  <Download className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                                  <span>
                                    {tr(
                                      "Скачать бэкап (.json)",
                                      "Download Backup (.json)",
                                    )}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  disabled={zipBusy}
                                  onClick={handleExportZip}
                                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left font-medium hover:bg-[var(--koma-surface)] disabled:opacity-50 cursor-pointer"
                                >
                                  <Archive className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                                  <span>
                                    {zipBusy
                                      ? tr("Собираем архив...", "Building archive...")
                                      : tr(
                                          "Полный бэкап с медиа (.zip)",
                                          "Full Backup with Media (.zip)",
                                        )}
                                  </span>
                                </button>
                                <label className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left font-medium hover:bg-[var(--koma-surface)]">
                                  <Upload className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                                  <span>
                                    {tr(
                                      "Импортировать бэкап (.json / .zip)",
                                      "Import Backup (.json / .zip)",
                                    )}
                                  </span>
                                  <input
                                    type="file"
                                    accept=".json,.zip,application/json,application/zip"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      if (f) handleImportJson(f);
                                      e.target.value = "";
                                    }}
                                    className="hidden"
                                  />
                                </label>
                                {user.isAdmin && (
                                  <button
                                    type="button"
                                    disabled={detail.project.isFeatured}
                                    onClick={async () => {
                                      const updated = await setFeaturedProject(
                                        detail.project.slug,
                                      );
                                      setDetail({ ...detail, project: updated });
                                      setMyProjects((prev) =>
                                        prev.map((p) => ({
                                          ...p,
                                          isFeatured: p.slug === updated.slug,
                                        })),
                                      );
                                      setBackupMenuOpen(false);
                                      showNotice(
                                        tr(
                                          "Установлено как «Выбор редакции недели»!",
                                          "Set as Editorial Pick of the Week!",
                                        ),
                                      );
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left font-medium hover:bg-[var(--koma-surface)] disabled:opacity-50 cursor-pointer"
                                  >
                                    <Star className="h-3.5 w-3.5 text-amber-400" />
                                    <span>
                                      {detail.project.isFeatured
                                        ? tr(
                                            "Уже на главной витрине",
                                            "Already Featured on Home",
                                          )
                                        : tr(
                                            "Сделать выбором недели (Админ)",
                                            "Set as Featured Pick (Admin)",
                                          )}
                                    </span>
                                  </button>
                                )}
                                <div className="my-1 border-t border-[var(--koma-border)]" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBackupMenuOpen(false);
                                    setConfirmDeleteSlug(detail.project.slug);
                                  }}
                                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left font-medium text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>
                                    {tr("Удалить произведение", "Delete Work")}
                                  </span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {editingMeta ? (
                        /* INLINE METADATA EDITOR */
                        <div className="rounded-xl border border-[var(--koma-accent)]/50 bg-[var(--koma-bg)] p-4 space-y-3.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-sm">
                              {tr(
                                "Редактирование описания, жанров и возрастной маркировки",
                                "Edit Synopsis, Genres & Age Rating",
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditingMeta(false)}
                              className="text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <label className="space-y-1">
                              <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                                {tr("Название произведения", "Work Title")}
                              </span>
                              <input
                                type="text"
                                value={metaTitle}
                                onChange={(e) => setMetaTitle(e.target.value)}
                                className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-3 text-xs"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                                {tr(
                                  "Короткий подзаголовок / слоган",
                                  "Short Subtitle / Tagline",
                                )}
                              </span>
                              <input
                                type="text"
                                value={metaSubtitle}
                                onChange={(e) => setMetaSubtitle(e.target.value)}
                                placeholder={tr("Необязательно", "Optional")}
                                className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-3 text-xs"
                              />
                            </label>
                          </div>

                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <label className="space-y-1">
                              <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                                {tr("Статус выпуска", "Release Status")}
                              </span>
                              <select
                                value={metaStatus}
                                onChange={(e) => setMetaStatus(e.target.value)}
                                className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 text-xs"
                              >
                                <option value="ongoing">
                                  {tr("Онгоинг", "Ongoing")}
                                </option>
                                <option value="completed">
                                  {tr("Завершён", "Completed")}
                                </option>
                                <option value="oneshot">
                                  {tr("Ваншот", "Oneshot")}
                                </option>
                              </select>
                            </label>
                            <label className="space-y-1">
                              <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                                {tr("Возрастной рейтинг", "Age Rating")}
                              </span>
                              <select
                                value={metaRating}
                                onChange={(e) => setMetaRating(e.target.value)}
                                className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 text-xs"
                              >
                                <option value="0+">0+</option>
                                <option value="6+">6+</option>
                                <option value="12+">12+</option>
                                <option value="16+">16+</option>
                                <option value="18+">
                                  {tr(
                                    "18+ (с возрастным экраном)",
                                    "18+ (with age gate)",
                                  )}
                                </option>
                              </select>
                            </label>
                            {formatShowsReadingDuration(
                              detail.project.primaryFormat,
                            ) && (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                                  {tr("Время чтения:", "Est. duration:")}{" "}
                                  <strong className="text-[var(--koma-accent)]">
                                    {formatReadingDuration(metaMinutes, locale)}
                                  </strong>
                                </span>
                                <label className="inline-flex items-center gap-1 text-[10px] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={metaCustomDuration || metaMinutes > 90}
                                    onChange={(e) => {
                                      const on = e.target.checked;
                                      setMetaCustomDuration(on);
                                      if (!on && metaMinutes > 90) {
                                        setMetaMinutes(90);
                                      }
                                    }}
                                    className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
                                  />
                                  <span>{tr("Свой вариант", "Custom")}</span>
                                </label>
                              </div>
                              {metaCustomDuration || metaMinutes > 90 ? (
                                <div className="flex items-center gap-2">
                                  <input
                                    type="number"
                                    min={1}
                                    max={6000}
                                    value={metaMinutes}
                                    onChange={(e) =>
                                      setMetaMinutes(
                                        Math.max(
                                          1,
                                          Math.min(6000, Number(e.target.value) || 1),
                                        ),
                                      )
                                    }
                                    className="h-9 flex-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-3 font-mono-tech text-xs font-bold"
                                  />
                                  <span className="text-[11px] text-[var(--koma-text-muted)] shrink-0">
                                    {tr("мин", "min")} (
                                    {formatReadingDuration(metaMinutes, locale)})
                                  </span>
                                </div>
                              ) : (
                                <select
                                  value={
                                    [5, 10, 15, 25, 45, 60, 90].includes(
                                      metaMinutes,
                                    )
                                      ? metaMinutes
                                      : 15
                                  }
                                  onChange={(e) =>
                                    setMetaMinutes(Number(e.target.value))
                                  }
                                  className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 text-xs"
                                >
                                  {[5, 10, 15, 25, 45, 60, 90].map((m) => (
                                    <option key={m} value={m}>
                                      ~{m} {tr("мин", "min")}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                            )}
                          </div>

                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                              {tr(
                                "Синопсис (о чём история)",
                                "Synopsis (what the story is about)",
                              )}
                            </span>
                            <textarea
                              rows={3}
                              value={metaSynopsis}
                              onChange={(e) => setMetaSynopsis(e.target.value)}
                              placeholder={tr(
                                "Расскажите завязку истории без спойлеров...",
                                "Describe the premise of your story without spoilers...",
                              )}
                              className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] p-3 text-xs leading-relaxed"
                            />
                          </label>

                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                                {tr(
                                  "Жанровые теги и сеттинг",
                                  "Genres & Setting Tags",
                                )}{" "}
                                ({metaTags.length})
                              </span>
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  value={metaCustomTag}
                                  onChange={(e) => setMetaCustomTag(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") {
                                      e.preventDefault();
                                      const clean = metaCustomTag.trim();
                                      if (clean && !metaTags.includes(clean)) {
                                        setMetaTags([...metaTags, clean]);
                                      }
                                      setMetaCustomTag("");
                                    }
                                  }}
                                  placeholder={tr(
                                    "+ Свой жанр / тег...",
                                    "+ Custom genre / tag...",
                                  )}
                                  className="h-7 w-36 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 text-[11px]"
                                />
                                {metaCustomTag.trim() && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const clean = metaCustomTag.trim();
                                      if (clean && !metaTags.includes(clean)) {
                                        setMetaTags([...metaTags, clean]);
                                      }
                                      setMetaCustomTag("");
                                    }}
                                    className="rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-1.5 text-[var(--koma-accent)] cursor-pointer"
                                  >
                                    <Plus className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)]/40 p-2">
                              {Array.from(
                                new Set([...EXHAUSTIVE_GENRE_TAGS, ...metaTags]),
                              ).map((tag) => {
                                const on = metaTags.includes(tag);
                                return (
                                  <button
                                    key={tag}
                                    type="button"
                                    onClick={() =>
                                      setMetaTags((prev) =>
                                        on
                                          ? prev.filter((x) => x !== tag)
                                          : [...prev, tag],
                                      )
                                    }
                                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                                      on
                                        ? "border-[var(--koma-accent)] bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                                        : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)]"
                                    }`}
                                  >
                                    {formatGenreTag(tag, locale)}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                              {tr(
                                "Предупреждения о контенте (необязательно)",
                                "Content warnings (optional)",
                              )}
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {getContentWarningsForFormat(
                                detail.project.primaryFormat,
                              ).map((w) => {
                                const on = metaWarnings.includes(w);
                                return (
                                  <button
                                    key={w}
                                    type="button"
                                    onClick={() =>
                                      setMetaWarnings((prev) =>
                                        on
                                          ? prev.filter((x) => x !== w)
                                          : [...prev, w],
                                      )
                                    }
                                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                                      on
                                        ? "border-rose-500/50 bg-rose-500/15 text-rose-200"
                                        : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)]"
                                    }`}
                                  >
                                    {formatContentWarning(w, locale)}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="flex justify-end gap-2 pt-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setEditingMeta(false)}
                            >
                              {tr("Отмена", "Cancel")}
                            </Button>
                            <Button
                              size="sm"
                              variant="plate"
                              disabled={savingMeta}
                              onClick={handleSaveMetadata}
                            >
                              <Check className="h-3.5 w-3.5" />
                              {tr("Сохранить изменения", "Save Changes")}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {detail.project.synopsis ? (
                            <p className="text-sm leading-relaxed text-[var(--koma-text)]">
                              {detail.project.synopsis}
                            </p>
                          ) : (
                            <button
                              type="button"
                              onClick={openMetaEditor}
                              className="rounded-lg border border-dashed border-[var(--koma-border-strong)] bg-[var(--koma-bg)]/50 px-3.5 py-2.5 text-left text-xs text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] cursor-pointer"
                            >
                              {tr(
                                "+ Добавьте описание сюжета и жанры, чтобы читателям было проще найти вашу историю в каталоге",
                                "+ Add a synopsis and genre tags so readers can easily discover your story in the catalog",
                              )}
                            </button>
                          )}

                          {(detail.project.tags.length > 0 ||
                            detail.project.contentWarnings.length > 0) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {detail.project.tags.map((t) => (
                                <span
                                  key={t}
                                  className="rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--koma-text)]"
                                >
                                  {formatGenreTag(t, locale)}
                                </span>
                              ))}
                              {detail.project.contentWarnings.map((w) => (
                                <span
                                  key={w}
                                  className="rounded-md border border-rose-500/25 bg-rose-500/10 px-2 py-0.5 text-[11px] text-rose-300"
                                >
                                  {formatContentWarning(w, locale)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 border-y border-[var(--koma-border)] py-3 text-center">
                        <div>
                          <div className="font-graphic text-xl font-bold">
                            {detail.project.viewsCount}
                          </div>
                          <div className="text-[11px] text-[var(--koma-text-muted)]">
                            {tr("Просмотров", "Views")}
                          </div>
                        </div>
                        <div>
                          <div className="font-graphic text-xl font-bold">
                            {detail.bookmarksCount ?? 0}
                          </div>
                          <div className="text-[11px] text-[var(--koma-text-muted)]">
                            {tr("В списках читателей", "In Reader Lists")}
                          </div>
                        </div>
                        <div>
                          <div className="font-graphic text-xl font-bold">
                            {detail.project.likesCount}
                          </div>
                          <div className="text-[11px] text-[var(--koma-text-muted)]">
                            {tr("Лайков", "Likes")}
                          </div>
                        </div>
                        <div>
                          <div className="font-graphic text-xl font-bold">
                            {analytics?.totalSessions ?? 0}
                          </div>
                          <div className="text-[11px] text-[var(--koma-text-muted)]">
                            {tr("Сессий чтения", "Read Sessions")}
                          </div>
                        </div>
                      </div>

                      {confirmDeleteSlug === detail.project.slug && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/50 bg-rose-500/10 px-3.5 py-2 text-xs">
                          <span className="font-semibold text-rose-200">
                            {tr(
                              `Удалить произведение «${detail.project.title}» со всеми главами безвозвратно?`,
                              `Permanently delete “${detail.project.title}” and all of its chapters?`,
                            )}
                          </span>
                          <div className="flex items-center gap-2">
                            <Button
                              size="sm"
                              variant="danger"
                              onClick={async () => {
                                const slugToDelete = detail.project.slug;
                                const titleDeleted = detail.project.title;
                                await deleteProject(slugToDelete);
                                const remaining = myProjects.filter(
                                  (p) => p.slug !== slugToDelete,
                                );
                                setMyProjects(remaining);
                                setConfirmDeleteSlug(null);
                                const nextSlug = remaining[0]?.slug ?? "";
                                setSelectedSlug(nextSlug);
                                navigate(
                                  nextSlug ? `/author/${nextSlug}` : "/author",
                                );
                                showNotice(
                                  tr(
                                    `Проект «${titleDeleted}» удалён.`,
                                    `Project “${titleDeleted}” deleted.`,
                                  ),
                                );
                              }}
                            >
                              {tr("Да, удалить", "Yes, Delete")}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setConfirmDeleteSlug(null)}
                            >
                              {tr("Отмена", "Cancel")}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* ==============================================================
                   2b. CREATOR ANALYTICS (portfolio + selected work)
                   ============================================================== */}
                <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-4 sm:p-5 space-y-4 text-xs">
                  <h3 className="flex items-center gap-2 font-display text-xl sm:text-2xl font-bold">
                    <TrendingUp className="h-5 w-5 text-[var(--koma-accent)]" />
                    {tr("Авторская статистика", "Creator Analytics")}
                  </h3>

                  <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                    {[
                      {
                        icon: <Eye className="h-3.5 w-3.5" />,
                        label: tr("Просмотры (все работы)", "Views (all works)"),
                        value: portfolio.views.toLocaleString(isEn ? "en-US" : "ru-RU"),
                      },
                      {
                        icon: <Heart className="h-3.5 w-3.5" />,
                        label: tr("Лайки (все работы)", "Likes (all works)"),
                        value: portfolio.likes.toLocaleString(isEn ? "en-US" : "ru-RU"),
                      },
                      {
                        icon: <BarChart3 className="h-3.5 w-3.5" />,
                        label: tr("Лайков на 100 просмотров", "Likes per 100 views"),
                        value: portfolio.conversion.toFixed(1),
                      },
                      {
                        icon: <BookOpen className="h-3.5 w-3.5" />,
                        label: tr("В каталоге / всего", "Published / total"),
                        value: `${portfolio.published} / ${portfolio.works}`,
                      },
                    ].map((k) => (
                      <div
                        key={k.label}
                        className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3"
                      >
                        <div className="flex items-center gap-1.5 text-[11px] text-[var(--koma-text-muted)]">
                          <span className="text-[var(--koma-accent)]">{k.icon}</span>
                          <span className="truncate">{k.label}</span>
                        </div>
                        <div className="mt-1 font-graphic text-xl sm:text-2xl font-bold">
                          {k.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 space-y-2">
                      <div className="font-semibold">
                        {tr("Выбранная работа: главы", "Selected work: chapters")}
                      </div>
                      <div className="flex flex-wrap gap-2 text-[11px]">
                        <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-400">
                          {tr("Опубликовано", "Published")}: {chapterStats.pub}
                        </span>
                        <span className="rounded bg-sky-500/15 px-2 py-0.5 text-sky-300">
                          {tr("По таймеру", "Scheduled")}: {chapterStats.sched}
                        </span>
                        <span className="rounded bg-[var(--koma-surface)] px-2 py-0.5 text-[var(--koma-text-muted)]">
                          {tr("Черновики", "Drafts")}: {chapterStats.draft}
                        </span>
                      </div>
                      <div className="text-[var(--koma-text-muted)]">
                        {tr("Объём всего:", "Total volume:")}{" "}
                        <strong className="text-[var(--koma-text)]">
                          {unitPluralLocalized(
                            chapterStats.units,
                            detail.project.primaryFormat,
                            isEn,
                          )}
                        </strong>
                        {" · "}
                        {tr("глав", "chapters")}: {chapterStats.total}
                      </div>
                    </div>

                    <div className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 space-y-2">
                      <div className="font-semibold">
                        {tr("Топ работ по просмотрам", "Top works by views")}
                      </div>
                      {portfolio.best.length === 0 ? (
                        <p className="text-[var(--koma-text-muted)]">
                          {tr("Пока нет данных.", "No data yet.")}
                        </p>
                      ) : (
                        portfolio.best.map((p) => {
                          const top = Math.max(1, portfolio.best[0].viewsCount);
                          return (
                            <div key={p.id} className="space-y-1">
                              <div className="flex justify-between gap-2">
                                <span className="truncate">{p.title}</span>
                                <span className="shrink-0 font-mono-tech text-[var(--koma-text-muted)]">
                                  {p.viewsCount}
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--koma-surface)]">
                                <div
                                  className="h-full bg-[var(--koma-accent)]"
                                  style={{ width: `${(p.viewsCount / top) * 100}%` }}
                                />
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>

                {/* ==============================================================
                   3. SMART CHAPTER MANAGEMENT LIST (Rename, Reorder, Timer, Safe Publish)
                   ============================================================== */}
                <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-display text-2xl font-bold">
                        {tr("Главы и выпуски", "Chapters & Releases")} (
                        {detail.chapters.length})
                      </h3>
                      <p className="text-xs text-[var(--koma-text-muted)]">
                        {tr(
                          "Публикуйте готовые главы сразу, ставьте выход по таймеру или делитесь приватной бета-ссылкой до релиза.",
                          "Publish finished chapters immediately, schedule timed releases, or share a private beta link before launch.",
                        )}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="plate"
                      onClick={async () => {
                        const nextNum = detail.chapters.length + 1;
                        const chTitle = isEn
                          ? `Chapter ${nextNum}`
                          : `Глава ${nextNum}`;
                        await createChapter(detail.project.slug, {
                          title: chTitle,
                        });
                        await refreshDetailAndList(detail.project.slug);
                        showNotice(
                          tr(
                            `Создан черновик «${chTitle}».`,
                            `Created draft “${chTitle}”.`,
                          ),
                        );
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {tr("Новая глава", "New Chapter")}
                    </Button>
                  </div>

                  <div className="overflow-hidden rounded-lg divide-y divide-[var(--koma-border)] border border-[var(--koma-border)] bg-[var(--koma-bg)] text-xs">
                    {detail.chapters.map((ch, idx) => {
                      const betaUrl = `${window.location.origin}/read/${detail.project.slug}/${ch.slug}?preview=${ch.previewToken}`;
                      const isPub = ch.releaseStatus === "published";
                      const isSched = ch.releaseStatus === "scheduled";
                      const hasArt = ch.hasArtwork !== false;
                      const isRenaming = renamingChSlug === ch.slug;
                      const isScheduling = schedulingChSlug === ch.slug;
                      const isDeleting = deletingChSlug === ch.slug;

                      return (
                        <div key={ch.id} className="p-3.5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            {/* Left: Number, Title, Rename, Order, Status & Page Count */}
                            <div className="min-w-0 flex-1 space-y-1">
                              {isRenaming ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-mono-tech font-bold text-[var(--koma-text-muted)]">
                                    #{ch.chapterNumber}
                                  </span>
                                  <input
                                    type="text"
                                    value={renameDraft}
                                    onChange={(e) =>
                                      setRenameDraft(e.target.value)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter")
                                        handleRenameChapter(ch.slug);
                                      if (e.key === "Escape")
                                        setRenamingChSlug(null);
                                    }}
                                    autoFocus
                                    className="h-8 w-full sm:w-64 rounded-md border border-[var(--koma-accent)] bg-[var(--koma-surface)] px-2.5 text-xs font-semibold"
                                  />
                                  <Button
                                    size="sm"
                                    variant="plate"
                                    onClick={() => handleRenameChapter(ch.slug)}
                                  >
                                    {tr("Сохранить", "Save")}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setRenamingChSlug(null)}
                                  >
                                    {tr("Отмена", "Cancel")}
                                  </Button>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center gap-2">
                                  <select
                                    value={ch.volumeNumber ?? 1}
                                    onChange={(e) =>
                                      handleChangeChapterVolume(
                                        ch.slug,
                                        Number(e.target.value),
                                      )
                                    }
                                    title={tr("Номер тома", "Volume number")}
                                    className="h-6 rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-1.5 font-mono-tech text-[11px] font-semibold text-[var(--koma-accent)] cursor-pointer focus:border-[var(--koma-accent)] focus:outline-none"
                                  >
                                    {Array.from({ length: 30 }, (_, i) => i + 1).map(
                                      (v) => (
                                        <option key={v} value={v}>
                                          {tr(`Том ${v}`, `Vol. ${v}`)}
                                        </option>
                                      ),
                                    )}
                                  </select>
                                  <span className="font-bold text-sm text-[var(--koma-text)]">
                                    {tr("Гл.", "Ch.")} {ch.chapterNumber} · {ch.title}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRenameDraft(ch.title);
                                      setRenamingChSlug(ch.slug);
                                    }}
                                    title={tr(
                                      "Переименовать главу",
                                      "Rename chapter",
                                    )}
                                    className="rounded p-1 text-[var(--koma-text-muted)] hover:bg-[var(--koma-surface)] hover:text-[var(--koma-text)] cursor-pointer"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </button>
                                  {detail.chapters.length > 1 && (
                                    <div className="inline-flex items-center rounded border border-[var(--koma-border)] bg-[var(--koma-surface)]">
                                      <button
                                        type="button"
                                        disabled={idx === 0}
                                        onClick={() =>
                                          handleMoveChapter(ch.slug, -1)
                                        }
                                        title={tr(
                                          "Поднять главу выше",
                                          "Move chapter up",
                                        )}
                                        className="p-1 text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] disabled:opacity-30 cursor-pointer"
                                      >
                                        <ArrowUp className="h-3 w-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={
                                          idx === detail.chapters.length - 1
                                        }
                                        onClick={() =>
                                          handleMoveChapter(ch.slug, 1)
                                        }
                                        title={tr(
                                          "Опустить главу ниже",
                                          "Move chapter down",
                                        )}
                                        className="p-1 text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] disabled:opacity-30 cursor-pointer"
                                      >
                                        <ArrowDown className="h-3 w-3" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}

                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span
                                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-semibold ${
                                    isPub
                                      ? "bg-emerald-500/15 text-emerald-400"
                                      : isSched
                                        ? "bg-sky-500/15 text-sky-300"
                                        : "bg-[var(--koma-surface)] text-[var(--koma-text-muted)]"
                                  }`}
                                >
                                  {isPub
                                    ? tr("Опубликована ✓", "Published ✓")
                                    : isSched
                                      ? `${tr("По таймеру", "Scheduled")} · ${
                                          ch.publishAt
                                            ? new Date(
                                                ch.publishAt,
                                              ).toLocaleString(
                                                isEn ? "en-US" : "ru-RU",
                                                {
                                                  day: "2-digit",
                                                  month: "short",
                                                  hour: "2-digit",
                                                  minute: "2-digit",
                                                },
                                              )
                                            : ""
                                        }`
                                      : tr("Черновик", "Draft")}
                                </span>

                                <span className="text-[var(--koma-text-muted)]">
                                  {unitPluralLocalized(
                                    ch.pageCount ?? 0,
                                    detail.project.primaryFormat,
                                    isEn,
                                  )}
                                </span>

                                {!hasArt && (
                                  <span className="rounded bg-amber-500/15 px-2 py-0.5 font-medium text-amber-300">
                                    {detail.project.primaryFormat ===
                                      "lightNovel" ||
                                    detail.project.primaryFormat ===
                                      "visualNovel"
                                      ? tr(
                                          "Добавьте текст или сцену главы",
                                          "Add chapter text or scene",
                                        )
                                      : tr(
                                          "Нет загруженных иллюстраций",
                                          "No artwork uploaded",
                                        )}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Right: Actions */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  navigator.clipboard.writeText(betaUrl);
                                  showNotice(
                                    tr(
                                      "Приватная ссылка для бета-ридеров скопирована!",
                                      "Private beta preview link copied!",
                                    ),
                                  );
                                }}
                                title={tr(
                                  "Скопировать ссылку предпросмотра для бета-ридера или соавтора",
                                  "Copy preview link for beta readers or collaborators",
                                )}
                              >
                                <Copy className="h-3.5 w-3.5" />
                                {tr("Бета-ссылка", "Beta Link")}
                              </Button>

                              <Link
                                to={`/studio/${detail.project.slug}?chapter=${ch.slug}`}
                              >
                                <Button size="sm" variant="secondary">
                                  {tr("Редактор", "Studio")}
                                </Button>
                              </Link>

                              {!isPub && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={!hasArt}
                                  title={
                                    hasArt
                                      ? tr(
                                          "Запланировать автоматический выход главы по дате и времени",
                                          "Schedule automatic chapter release by date and time",
                                        )
                                      : tr(
                                          "Сначала загрузите страницы в редакторе",
                                          "Upload pages in the Studio first",
                                        )
                                  }
                                  onClick={() => {
                                    if (isScheduling) {
                                      setSchedulingChSlug(null);
                                    } else {
                                      setSchedulingChSlug(ch.slug);
                                      setScheduleDateDraft(
                                        ch.publishAt
                                          ? ch.publishAt.slice(0, 16)
                                          : "",
                                      );
                                    }
                                  }}
                                >
                                  <CalendarClock className="h-3.5 w-3.5" />
                                  {tr("По таймеру", "Schedule")}
                                </Button>
                              )}

                              {(isPub || isSched) && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() =>
                                    handleChapterRelease(ch.slug, "draft")
                                  }
                                >
                                  {tr("В черновик", "To Draft")}
                                </Button>
                              )}

                              {!isPub && (
                                <Button
                                  size="sm"
                                  variant="plate"
                                  disabled={!hasArt}
                                  title={
                                    hasArt
                                      ? tr(
                                          "Опубликовать главу и уведомить подписчиков",
                                          "Publish chapter and notify followers",
                                        )
                                      : tr(
                                          "Нельзя опубликовать пустую главу без иллюстраций",
                                          "Cannot publish an empty chapter without artwork",
                                        )
                                  }
                                  onClick={() =>
                                    handleChapterRelease(ch.slug, "published")
                                  }
                                >
                                  {tr("Опубликовать", "Publish")}
                                </Button>
                              )}

                              {detail.chapters.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeletingChSlug(
                                      isDeleting ? null : ch.slug,
                                    )
                                  }
                                  title={tr("Удалить главу", "Delete chapter")}
                                  className="rounded-md p-1.5 text-[var(--koma-text-muted)] hover:bg-rose-500/10 hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Explicit Labeled Per-Chapter Schedule Bar */}
                          {isScheduling && (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--koma-accent)]/40 bg-[var(--koma-surface)] px-3.5 py-2.5">
                              <label className="flex flex-wrap items-center gap-2.5 text-xs">
                                <CalendarClock className="h-4 w-4 text-[var(--koma-accent)]" />
                                <span className="font-semibold">
                                  {tr(
                                    `Дата и время автоматического выхода «${ch.title}»:`,
                                    `Automatic release date & time for “${ch.title}”:`,
                                  )}
                                </span>
                                <input
                                  type="datetime-local"
                                  value={scheduleDateDraft}
                                  onChange={(e) =>
                                    setScheduleDateDraft(e.target.value)
                                  }
                                  className="h-8 rounded-md border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2.5 text-xs"
                                />
                              </label>
                              <div className="flex items-center gap-2">
                                <Button
                                  size="sm"
                                  variant="plate"
                                  disabled={!scheduleDateDraft}
                                  onClick={() =>
                                    handleChapterRelease(
                                      ch.slug,
                                      "scheduled",
                                      scheduleDateDraft,
                                    )
                                  }
                                >
                                  {tr("Запланировать релиз", "Schedule Release")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setSchedulingChSlug(null)}
                                >
                                  {tr("Отмена", "Cancel")}
                                </Button>
                              </div>
                            </div>
                          )}

                          {/* Inline Chapter Delete Confirmation */}
                          {isDeleting && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2">
                              <span className="font-semibold text-rose-200">
                                {tr(
                                  `Удалить «#${ch.chapterNumber} · ${ch.title}»?`,
                                  `Delete “#${ch.chapterNumber} · ${ch.title}”?`,
                                )}
                              </span>
                              <div className="flex items-center gap-2">
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() => handleDeleteChapter(ch.slug)}
                                >
                                  {tr("Удалить главу", "Delete Chapter")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setDeletingChSlug(null)}
                                >
                                  {tr("Отмена", "Cancel")}
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* ==============================================================
                   4. FORMAT-AWARE ANALYTICS & READER FEEDBACK
                   ============================================================== */}
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                  <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-5 space-y-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="flex items-center gap-2 font-display text-2xl font-bold">
                        <BarChart3 className="h-5 w-5 text-[var(--koma-accent)]" />
                        {funnelTitleForFormat(detail.project.primaryFormat, isEn)}
                      </h3>
                      <select
                        value={selectedChapterSlug}
                        onChange={(e) => setSelectedChapterSlug(e.target.value)}
                        className="rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1 text-xs"
                      >
                        {detail.chapters.map((c) => (
                          <option key={c.id} value={c.slug}>
                            #{c.chapterNumber} · {c.title}
                          </option>
                        ))}
                      </select>
                    </div>

                    {(analytics?.sceneFunnel ?? []).length === 0 ? (
                      <p className="py-6 text-center text-[var(--koma-text-muted)]">
                        {tr(
                          "Статистика появится после первых прочтений главы читателями.",
                          "Retention stats will appear after the first reader sessions.",
                        )}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {(analytics?.sceneFunnel ?? []).map((item) => {
                          const maxEntered = Math.max(
                            1,
                            ...(analytics?.sceneFunnel.map(
                              (x) => x.enteredSessions,
                            ) ?? [1]),
                          );
                          const barWidth = Math.round(
                            (item.enteredSessions / maxEntered) * 100,
                          );
                          return (
                            <div key={item.nodeId} className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-semibold">
                                  {item.nodeTitle}
                                </span>
                                <span className="shrink-0 font-mono-tech text-[11px] text-[var(--koma-text-muted)]">
                                  {tr("Открыли", "Entered")}: {item.enteredSessions} ·{" "}
                                  {tr("Ушли", "Drop-off")}: {item.dropoffPercent}%
                                </span>
                              </div>
                              <div className="h-2 w-full rounded-full bg-[var(--koma-bg)] overflow-hidden">
                                <div
                                  style={{ width: `${barWidth}%` }}
                                  className="h-full bg-[var(--koma-accent)]"
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="space-y-6">
                    {showChoiceAnalytics && (
                      <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-5 space-y-3 text-xs">
                        <h3 className="font-display text-2xl font-bold">
                          {tr(
                            "Распределение выборов читателей",
                            "Reader Choice Distribution",
                          )}
                        </h3>
                        {(analytics?.choiceDistribution ?? []).length === 0 ? (
                          <p className="text-[var(--koma-text-muted)]">
                            {tr(
                              "В этой главе пока нет записанных выборов читателей.",
                              "No reader choices recorded for this chapter yet.",
                            )}
                          </p>
                        ) : (
                          <div className="space-y-2.5">
                            {analytics?.choiceDistribution.map((ch) => (
                              <div key={ch.edgeId} className="space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate font-medium">
                                    {ch.label}
                                  </span>
                                  <span className="font-mono-tech font-bold">
                                    {ch.percent}% ({ch.picks})
                                  </span>
                                </div>
                                <div className="h-2 w-full rounded-full bg-[var(--koma-bg)] overflow-hidden">
                                  <div
                                    style={{ width: `${ch.percent}%` }}
                                    className="h-full bg-[var(--koma-accent-soft)]"
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-5 space-y-3 text-xs">
                      <h3 className="flex items-center gap-2 font-display text-2xl font-bold">
                        <Bug className="h-4 w-4 text-[var(--koma-accent)]" />
                        {tr(
                          `Замечания читателей к главам (${issues.length})`,
                          `Reader Chapter Reports (${issues.length})`,
                        )}
                      </h3>
                      {issues.length === 0 ? (
                        <p className="py-4 text-[var(--koma-text-muted)]">
                          {tr(
                            "Сообщений об опечатках, битых тайлах или ошибках верстки нет.",
                            "No reader reports about typos, broken tiles, or layout issues.",
                          )}
                        </p>
                      ) : (
                        <div className="space-y-2 max-h-64 overflow-y-auto">
                          {issues.map((iss) => (
                            <div
                              key={iss.id}
                              className="flex items-start justify-between gap-3 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3"
                            >
                              <div className="space-y-1">
                                <div className="text-[11px] font-semibold text-[var(--koma-accent-soft)]">
                                  {iss.chapterSlug} · {iss.nodeId} ·{" "}
                                  {iss.status === "resolved"
                                    ? tr("Решено", "Resolved")
                                    : tr("Открыто", "Open")}
                                </div>
                                <p>{iss.description}</p>
                              </div>
                              {iss.status !== "resolved" && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={async () => {
                                    await resolveProjectIssue(
                                      detail.project.slug,
                                      iss.id,
                                    );
                                    setIssues((prev) =>
                                      prev.map((x) =>
                                        x.id === iss.id
                                          ? { ...x, status: "resolved" }
                                          : x,
                                      ),
                                    );
                                  }}
                                >
                                  <Check className="h-3 w-3" />
                                  {tr("Решено", "Resolve")}
                                </Button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
