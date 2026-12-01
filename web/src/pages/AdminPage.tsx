import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  Ban,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Flag,
  KeyRound,
  LogOut,
  Mail,
  MessageSquare,
  RefreshCw,
  ScrollText,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import {
  adminBanUserApi,
  adminDeleteChapterApi,
  adminDeleteCommentApi,
  adminDeleteProjectApi,
  adminRevokeUserSessionsApi,
  adminSetProjectVisibilityApi,
  adminSetUserRoleApi,
  changeMyPassword,
  fetchAdminOverview,
  replySupportTicketApi,
  resolveModerationReportApi,
  revokeMyOtherSessions,
  setFeaturedProject,
} from "@/lib/api";
import { renderModeLabelLocalized, useStudioLocale } from "@/lib/studioI18n";
import { useAuthStore } from "@/store/authStore";
import { AppShell } from "@/components/AppShell";
import { CoverThumbnail } from "@/components/TiledArtwork";
import { UserAvatar } from "@/components/UserAvatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import type {
  AdminOverviewResponse,
  AdminProjectItemDto,
  AdminUserRowDto,
} from "@/types/koma";

type AdminTab = "works" | "users" | "comments" | "reports" | "audit";

type ReasonModalTarget =
  | {
      kind: "delete_project";
      slug: string;
      title: string;
      authorUsername: string;
    }
  | {
      kind: "delete_chapter";
      slug: string;
      projectTitle: string;
      chapterSlug: string;
      chapterNumber: number;
      chapterTitle: string;
      authorUsername: string;
    }
  | {
      kind: "hide_project";
      slug: string;
      title: string;
      authorUsername: string;
      reportId?: string;
    }
  | {
      kind: "ban_user";
      userId: string;
      username: string;
      displayName: string;
    }
  | {
      kind: "delete_comment";
      commentId: string;
      username: string;
      projectTitle: string;
      preview: string;
    };

const REASON_PRESETS_RU: Record<ReasonModalTarget["kind"], string[]> = {
  delete_project: [
    "Нарушение авторских прав: чужая работа или несогласованный перевод",
    "Публикация откровенного 18+ контента без обязательной плашки и предупреждений",
    "Запрещённый контент, нарушающий правила платформы и законодательство",
    "Тестовая / пустая заливка или дубликат произведения",
  ],
  delete_chapter: [
    "Пустая или повреждённая глава без страниц",
    "Нарушение правил возрастной маркировки 18+ в главе",
    "Загрузка чужих страниц без разрешения правообладателя",
    "Дубликат главы или спам-заливка",
  ],
  hide_project: [
    "Пожалуйста, добавьте корректный возрастной рейтинг 18+ и теги предупреждений",
    "Временное скрытие до замены обложки или исправления битых страниц",
    "Проверка авторства по обращению правообладателя",
  ],
  ban_user: [
    "Систематические оскорбления, травля авторов и токсичное поведение",
    "Массовый спам, фишинговые ссылки или накрутка",
    "Неоднократная загрузка пиратского или запрещённого контента",
    "Попытка обхода модерации или создания мультиаккаунтов",
  ],
  delete_comment: [
    "Сюжетный спойлер без тега ||спойлер||",
    "Оскорбления автора или участников обсуждения",
    "Спам, реклама или посторонние ссылки",
  ],
};

const REASON_PRESETS_EN: Record<ReasonModalTarget["kind"], string[]> = {
  delete_project: [
    "Copyright infringement: unauthorized repost or unlicensed translation",
    "Explicit 18+ content published without mandatory rating and warnings",
    "Prohibited content violating platform rules and applicable law",
    "Empty test upload or duplicate title",
  ],
  delete_chapter: [
    "Blank or corrupted chapter with no readable pages",
    "Missing mandatory 18+ rating for mature content in chapter",
    "Unauthorized upload of copyrighted pages",
    "Duplicate chapter or spam upload",
  ],
  hide_project: [
    "Please set the 18+ age rating and appropriate content warning tags",
    "Temporarily hidden until broken pages or cover image are fixed",
    "Ownership verification following a copyright report",
  ],
  ban_user: [
    "Repeated harassment, personal insults, and toxic behavior",
    "Mass spam, phishing links, or vote manipulation",
    "Repeated uploads of pirated or prohibited material",
    "Ban evasion or multi-account abuse",
  ],
  delete_comment: [
    "Unmarked major plot spoiler without ||spoiler|| tags",
    "Personal insults or harassment toward author or readers",
    "Spam, ads, or external promotional links",
  ],
};

type ConfirmQuickAction =
  | { kind: "toggle_mod"; user: AdminUserRowDto }
  | { kind: "revoke_sessions"; user: AdminUserRowDto }
  | { kind: "revoke_my_other_sessions" };

const ADMIN_PAGE_SIZE = 20;

function PaginationBar({
  page,
  totalItems,
  onPageChange,
  tr,
}: {
  page: number;
  totalItems: number;
  onPageChange: (next: number) => void;
  tr: (ru: string, en: string) => string;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / ADMIN_PAGE_SIZE));
  if (totalPages <= 1) return null;
  const safePage = Math.min(page, totalPages);
  return (
    <div className="flex items-center justify-between gap-2 pt-2 text-xs text-[var(--koma-text-muted)]">
      <span>
        {tr(
          `Страница ${safePage} из ${totalPages} (всего: ${totalItems})`,
          `Page ${safePage} of ${totalPages} (total: ${totalItems})`,
        )}
      </span>
      <div className="flex items-center gap-1.5">
        <Button
          size="sm"
          variant="outline"
          disabled={safePage <= 1}
          onClick={() => onPageChange(safePage - 1)}
        >
          {tr("Назад", "Prev")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(safePage + 1)}
        >
          {tr("Далее", "Next")}
        </Button>
      </div>
    </div>
  );
}

function formatActionBadge(action: string, isEn: boolean): {
  label: string;
  cls: string;
} {
  switch (action) {
    case "delete_project":
      return {
        label: isEn ? "Deleted Title" : "Удаление тайтла",
        cls: "bg-rose-500/20 text-rose-300 border-rose-500/40",
      };
    case "delete_chapter":
      return {
        label: isEn ? "Deleted Chapter" : "Удаление главы",
        cls: "bg-orange-500/20 text-orange-300 border-orange-500/40",
      };
    case "hide_project":
      return {
        label: isEn ? "Unpublished Title" : "Скрытие тайтла",
        cls: "bg-amber-500/20 text-amber-300 border-amber-500/40",
      };
    case "publish_project":
      return {
        label: isEn ? "Published Title" : "Возврат в каталог",
        cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
      };
    case "ban_user":
      return {
        label: isEn ? "Banned Account" : "Бан аккаунта",
        cls: "bg-rose-600/25 text-rose-200 border-rose-500/50",
      };
    case "unban_user":
      return {
        label: isEn ? "Unbanned Account" : "Разбан аккаунта",
        cls: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
      };
    case "grant_admin":
      return {
        label: isEn ? "Granted Moderator" : "Выдана роль модератора",
        cls: "bg-sky-500/20 text-sky-300 border-sky-500/40",
      };
    case "revoke_admin":
      return {
        label: isEn ? "Revoked Moderator" : "Снята роль модератора",
        cls: "bg-amber-500/20 text-amber-300 border-amber-500/40",
      };
    case "delete_comment":
      return {
        label: isEn ? "Deleted Comment" : "Удаление комментария",
        cls: "bg-purple-500/20 text-purple-300 border-purple-500/40",
      };
    case "revoke_sessions":
      return {
        label: isEn ? "Revoked Sessions" : "Сброс сессий",
        cls: "bg-sky-500/20 text-sky-300 border-sky-500/40",
      };
    default:
      return {
        label: action,
        cls: "bg-white/10 text-[var(--koma-text-muted)] border-[var(--koma-border)]",
      };
  }
}

export function AdminPage() {
  const { locale, isEn, tr } = useStudioLocale();
  const user = useAuthStore((s) => s.user);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);

  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<AdminTab>("works");
  const [notice, setNotice] = useState<{
    text: string;
    tone: "ok" | "err";
  } | null>(null);

  // Works filter & expanded chapters
  const [workQuery, setWorkQuery] = useState("");
  const [workVisFilter, setWorkVisFilter] = useState<"all" | "published" | "draft">("all");
  const [expandedSlugs, setExpandedSlugs] = useState<Record<string, boolean>>({});

  // Users filter
  const [userQuery, setUserQuery] = useState("");
  const [userStatusFilter, setUserStatusFilter] = useState<"all" | "banned" | "admins">("all");

  // Support reply drafts
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  // Mandatory Reason Modal state
  const [modalTarget, setModalTarget] = useState<ReasonModalTarget | null>(null);
  const [reasonInput, setReasonInput] = useState("");
  const [confirmSlugInput, setConfirmSlugInput] = useState("");
  const [submittingAction, setSubmittingAction] = useState(false);
  const [confirmQuick, setConfirmQuick] = useState<ConfirmQuickAction | null>(
    null,
  );
  const [busyAction, setBusyAction] = useState(false);

  // Pagination state per section
  const [pages, setPages] = useState({
    works: 1,
    users: 1,
    comments: 1,
    reports: 1,
    tickets: 1,
    audit: 1,
  });
  const setSectionPage = (
    key: keyof typeof pages,
    next: number,
  ) => setPages((prev) => ({ ...prev, [key]: Math.max(1, next) }));

  // Admin Account Security state
  const [currPw, setCurrPw] = useState("");
  const [nextPw, setNextPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [savingPw, setSavingPw] = useState(false);

  const isRootCurator = Boolean(user?.isRoot);

  const showToast = (text: string, tone: "ok" | "err" = "ok") => {
    setNotice({ text, tone });
    window.setTimeout(() => setNotice(null), 3800);
  };

  const runAction = async (fn: () => Promise<void>) => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      await fn();
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : tr("Ошибка выполнения действия", "Action failed"),
        "err",
      );
    } finally {
      setBusyAction(false);
    }
  };

  const reloadOverview = async () => {
    if (!user?.isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchAdminOverview();
      setData(res);
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : tr("Не удалось загрузить данные админ-панели", "Failed to load admin overview"),
        "err",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reloadOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.isAdmin]);

  const filteredProjects = useMemo(() => {
    const list = data?.projects ?? [];
    const q = workQuery.trim().toLowerCase();
    return list.filter((item) => {
      if (workVisFilter === "published" && !item.project.isPublished) return false;
      if (workVisFilter === "draft" && item.project.isPublished) return false;
      if (!q) return true;
      return (
        item.project.title.toLowerCase().includes(q) ||
        item.project.slug.toLowerCase().includes(q) ||
        item.project.authorUsername.toLowerCase().includes(q) ||
        item.project.authorName.toLowerCase().includes(q)
      );
    });
  }, [data?.projects, workQuery, workVisFilter]);

  const filteredUsers = useMemo(() => {
    const list = data?.users ?? [];
    const q = userQuery.trim().toLowerCase();
    return list.filter((u) => {
      if (userStatusFilter === "banned" && !u.isBanned) return false;
      if (userStatusFilter === "admins" && !u.isAdmin) return false;
      if (!q) return true;
      return (
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q)
      );
    });
  }, [data?.users, userQuery, userStatusFilter]);

  const openReasonDialog = (target: ReasonModalTarget) => {
    setModalTarget(target);
    setReasonInput("");
    setConfirmSlugInput("");
  };

  const handleConfirmReasonAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalTarget) return;
    if (reasonInput.trim().length < 3) {
      showToast(
        tr("Укажите причину (минимум 3 символа).", "Please enter a reason (min. 3 chars)."),
        "err",
      );
      return;
    }
    if (
      modalTarget.kind === "delete_project" &&
      confirmSlugInput.trim() !== modalTarget.slug
    ) {
      showToast(
        tr(
          `Введите точный slug «${modalTarget.slug}» для подтверждения удаления.`,
          `Type exact slug '${modalTarget.slug}' to confirm deletion.`,
        ),
        "err",
      );
      return;
    }
    setSubmittingAction(true);
    try {
      let msg = "";
      if (modalTarget.kind === "delete_project") {
        const res = await adminDeleteProjectApi(modalTarget.slug, reasonInput.trim());
        msg = res.message;
      } else if (modalTarget.kind === "delete_chapter") {
        const res = await adminDeleteChapterApi(
          modalTarget.slug,
          modalTarget.chapterSlug,
          reasonInput.trim(),
        );
        msg = res.message;
      } else if (modalTarget.kind === "hide_project") {
        const res = await adminSetProjectVisibilityApi(modalTarget.slug, {
          isPublished: false,
          reason: reasonInput.trim(),
        });
        if (modalTarget.reportId) {
          await resolveModerationReportApi(modalTarget.reportId, {
            status: "resolved",
            hideProject: true,
            moderatorNote: reasonInput.trim(),
          });
        }
        msg = res.message;
      } else if (modalTarget.kind === "ban_user") {
        const res = await adminBanUserApi(modalTarget.userId, {
          banned: true,
          reason: reasonInput.trim(),
        });
        msg = res.message;
      } else if (modalTarget.kind === "delete_comment") {
        const res = await adminDeleteCommentApi(modalTarget.commentId, reasonInput.trim());
        msg = res.message;
      }
      setModalTarget(null);
      setReasonInput("");
      setConfirmSlugInput("");
      showToast(msg, "ok");
      await reloadOverview();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : tr("Ошибка выполнения действия", "Action failed"),
        "err",
      );
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleUnbanUser = (u: AdminUserRowDto) =>
    runAction(async () => {
      const res = await adminBanUserApi(u.id, { banned: false, reason: "" });
      showToast(res.message, "ok");
      await reloadOverview();
    });

  const handleConfirmQuickAction = () => {
    if (!confirmQuick) return;
    const target = confirmQuick;
    setConfirmQuick(null);
    void runAction(async () => {
      if (target.kind === "toggle_mod") {
        const u = target.user;
        const res = await adminSetUserRoleApi(u.id, {
          isAdmin: !u.isAdmin,
          reason: !u.isAdmin ? "Назначен модератором" : "Права модератора сняты",
        });
        showToast(res.message, "ok");
        await reloadOverview();
      } else if (target.kind === "revoke_sessions") {
        const res = await adminRevokeUserSessionsApi(target.user.id);
        showToast(res.message, "ok");
        await reloadOverview();
      } else if (target.kind === "revoke_my_other_sessions") {
        const res = await revokeMyOtherSessions();
        showToast(
          tr(
            `Завершено чужих сессий: ${res.revokedSessions}`,
            `Revoked other sessions: ${res.revokedSessions}`,
          ),
        );
        await reloadOverview();
      }
    });
  };

  const handleQuickPublishProject = (item: AdminProjectItemDto) =>
    runAction(async () => {
      const res = await adminSetProjectVisibilityApi(item.project.slug, {
        isPublished: true,
        reason: tr("Возвращено в каталог модерацией", "Restored by moderation"),
      });
      showToast(res.message, "ok");
      await reloadOverview();
    });

  const handleFeatureProject = (slug: string) =>
    runAction(async () => {
      await setFeaturedProject(slug);
      showToast(
        tr("Тайтл закреплён главным на витрине!", "Title pinned as Featured!"),
        "ok",
      );
      await reloadOverview();
    });

  return (
    <AppShell>
      <div className="mx-auto max-w-[1400px] px-4 py-6 sm:px-8 sm:py-8 space-y-6">
        {/* Toast Notice */}
        {notice && (
          <div
            role="status"
            aria-live="polite"
            className={`fixed bottom-20 right-4 md:bottom-6 md:right-6 z-50 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-semibold shadow-2xl backdrop-blur-md ${
              notice.tone === "err"
                ? "border-rose-500/50 bg-[var(--koma-surface-elevated)] text-rose-200"
                : "border-emerald-500/50 bg-[var(--koma-surface-elevated)] text-emerald-200"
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

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--koma-border)] pb-5">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--koma-accent)]/40 bg-[var(--koma-accent)]/12 px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[var(--koma-accent)]">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>
                {tr("Кураторский пульт KOMA", "KOMA Editorial & Security Console")}
              </span>
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-bold">
              {tr("Админ-панель и модерация", "Admin Panel & Moderation")}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--koma-text-muted)]">
              {tr(
                "Управление тайтлами и главами с уведомлением авторов, блокировка нарушителей, аудит действий и защита аккаунтов.",
                "Manage works & chapters with author notifications, ban violating accounts, inspect audit logs, and secure sessions.",
              )}
            </p>
          </div>

          {user?.isAdmin && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 font-mono-tech text-xs font-semibold text-emerald-300">
                @{user.username} · {isRootCurator ? "ROOT CURATOR" : "MODERATOR"}
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void reloadOverview()}
                disabled={loading}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                {tr("Обновить", "Refresh")}
              </Button>
            </div>
          )}
        </div>

        {/* Guard for guests or non-admins */}
        {!user ? (
          <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-10 text-center space-y-4">
            <ShieldAlert className="mx-auto h-10 w-10 text-[var(--koma-accent)]" />
            <h2 className="font-display text-2xl font-bold">
              {tr("Требуется авторизация администратора", "Admin Sign-In Required")}
            </h2>
            <p className="mx-auto max-w-md text-xs sm:text-sm text-[var(--koma-text-muted)]">
              {tr(
                "Войдите под учётной записью администратора или модератора редакции, чтобы открыть панель управления платформой.",
                "Sign in with a platform administrator or moderator account to access the moderation console.",
              )}
            </p>
            <Button variant="plate" onClick={() => setAuthModalOpen(true)}>
              <KeyRound className="h-3.5 w-3.5" />
              {tr("Войти в аккаунт", "Sign In")}
            </Button>
          </div>
        ) : !user.isAdmin ? (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-10 text-center space-y-3">
            <ShieldAlert className="mx-auto h-10 w-10 text-rose-400" />
            <h2 className="font-display text-2xl font-bold text-rose-200">
              {tr("Доступ запрещён (403 RBAC)", "Access Denied (403 RBAC)")}
            </h2>
            <p className="mx-auto max-w-md text-xs text-rose-200/80">
              {tr(
                "Эта панель доступна только администраторам и назначенным модераторам редакции KOMA.",
                "This console is restricted to authorized KOMA platform administrators and moderators.",
              )}
            </p>
          </div>
        ) : loading && !data ? (
          <div className="h-80 rounded-2xl koma-skeleton border border-[var(--koma-border)]" />
        ) : data ? (
          <>
            {/* KPI Summary Cards */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                {
                  label: tr("Тайтлов (в каталоге)", "Works (Published)"),
                  val: `${data.stats.projectsCount} (${data.stats.publishedProjectsCount})`,
                },
                {
                  label: tr("Всего глав", "Total Chapters"),
                  val: String(data.stats.chaptersCount),
                },
                {
                  label: tr("Пользователей", "Users"),
                  val: String(data.stats.usersCount),
                },
                {
                  label: tr("Заблокировано", "Banned Accounts"),
                  val: String(data.stats.bannedUsersCount),
                  alert: data.stats.bannedUsersCount > 0,
                },
                {
                  label: tr("Открытых жалоб / тикетов", "Open Reports / Tickets"),
                  val: `${data.stats.openReportsCount} / ${data.stats.openTicketsCount}`,
                  alert:
                    data.stats.openReportsCount + data.stats.openTicketsCount > 0,
                },
                {
                  label: tr("Активных сессий", "Active Sessions"),
                  val: String(data.stats.activeSessionsCount),
                },
              ].map((kpi, idx) => (
                <div
                  key={idx}
                  className={`rounded-xl border p-3.5 ${
                    kpi.alert
                      ? "border-rose-500/45 bg-rose-500/10"
                      : "border-[var(--koma-border)] bg-[var(--koma-surface)]"
                  }`}
                >
                  <div className="text-[11px] text-[var(--koma-text-muted)]">
                    {kpi.label}
                  </div>
                  <div className="mt-1 font-display text-2xl font-bold">
                    {kpi.val}
                  </div>
                </div>
              ))}
            </div>

            {/* Navigation Tabs */}
            <div className="flex flex-wrap gap-1.5 rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-1.5 text-xs font-bold">
              {(
                [
                  [
                    "works",
                    BookOpen,
                    tr(
                      `Произведения и главы (${data.projects.length})`,
                      `Works & Chapters (${data.projects.length})`,
                    ),
                  ],
                  [
                    "users",
                    Users,
                    tr(
                      `Аккаунты и баны (${data.users.length})`,
                      `Users & Bans (${data.users.length})`,
                    ),
                  ],
                  [
                    "comments",
                    MessageSquare,
                    tr(
                      `Комментарии (${data.recentComments.length})`,
                      `Comments (${data.recentComments.length})`,
                    ),
                  ],
                  [
                    "reports",
                    Flag,
                    tr(
                      `Жалобы и поддержка (${data.stats.openReportsCount + data.stats.openTicketsCount})`,
                      `Reports & Support (${data.stats.openReportsCount + data.stats.openTicketsCount})`,
                    ),
                  ],
                  [
                    "audit",
                    ScrollText,
                    tr(
                      `Журнал аудита и защита (${data.auditLogs.length})`,
                      `Audit Log & Security (${data.auditLogs.length})`,
                    ),
                  ],
                ] as const
              ).map(([id, Icon, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 transition-colors cursor-pointer ${
                    tab === id
                      ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] shadow-xs"
                      : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* ==============================================================
                TAB 1: WORKS & CHAPTERS MANAGER
                ============================================================== */}
            {tab === "works" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-3.5 text-xs">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--koma-text-muted)]" />
                    <input
                      type="search"
                      value={workQuery}
                      onChange={(e) => {
                        setWorkQuery(e.target.value);
                        setSectionPage("works", 1);
                      }}
                      placeholder={tr(
                        "Поиск по названию, slug или @автору...",
                        "Search by title, slug, or @author...",
                      )}
                      className="h-8.5 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] pl-8.5 pr-3 text-xs focus:border-[var(--koma-accent)] focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        ["all", tr("Все", "All")],
                        ["published", tr("В каталоге", "Published")],
                        ["draft", tr("Черновики / скрытые", "Drafts / Hidden")],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          setWorkVisFilter(k);
                          setSectionPage("works", 1);
                        }}
                        className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                          workVisFilter === k
                            ? "bg-[var(--koma-accent)] text-white"
                            : "border border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)]"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredProjects.length === 0 ? (
                  <div className="rounded-2xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-10 text-center text-xs text-[var(--koma-text-muted)]">
                    {tr(
                      "Произведений по выбранному фильтру пока нет.",
                      "No works match the current filter.",
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredProjects
                      .slice(
                        (pages.works - 1) * ADMIN_PAGE_SIZE,
                        pages.works * ADMIN_PAGE_SIZE,
                      )
                      .map((item) => {
                      const p = item.project;
                      const expanded = Boolean(expandedSlugs[p.slug]);
                      return (
                        <div
                          key={p.id}
                          className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-4 space-y-3 text-xs"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-4">
                            <div className="flex items-start gap-3.5 min-w-0">
                              <Link
                                to={`/title/${p.slug}`}
                                className="h-20 w-15 shrink-0 overflow-hidden rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)]"
                              >
                                <CoverThumbnail
                                  url={p.coverUrl}
                                  thumbhash={p.coverThumbhash}
                                  alt={p.title}
                                  className="h-full w-full"
                                />
                              </Link>

                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Link
                                    to={`/title/${p.slug}`}
                                    className="font-display text-xl font-bold hover:text-[var(--koma-accent)]"
                                  >
                                    {p.title}
                                  </Link>
                                  <span
                                    className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                                      p.isPublished
                                        ? "bg-emerald-500/20 text-emerald-300"
                                        : p.hiddenByModeration
                                          ? "bg-rose-500/20 text-rose-300"
                                          : "bg-amber-500/20 text-amber-300"
                                    }`}
                                  >
                                    {p.isPublished
                                      ? tr("Опубликован", "Published")
                                      : p.hiddenByModeration
                                        ? tr(
                                            "Скрыт модерацией",
                                            "Hidden by Moderation",
                                          )
                                        : tr("Личный черновик", "Author Draft")}
                                  </span>
                                  <span className="rounded bg-black/35 px-1.5 py-0.5 text-[10px] font-bold">
                                    {p.ageRating}
                                  </span>
                                  {p.isFeatured && (
                                    <span className="rounded bg-[var(--koma-accent)] px-2 py-0.5 text-[10px] font-bold text-white">
                                      {tr("На главной", "Featured")}
                                    </span>
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--koma-text-muted)]">
                                  <span>
                                    {tr("Автор:", "Author:")}{" "}
                                    <Link
                                      to={`/profile/${p.authorUsername}`}
                                      className="font-semibold text-[var(--koma-text)] hover:underline"
                                    >
                                      {p.authorName} (@{p.authorUsername})
                                    </Link>
                                  </span>
                                  <span>·</span>
                                  <span>
                                    {renderModeLabelLocalized(
                                      p.primaryFormat,
                                      locale,
                                      false,
                                    )}
                                  </span>
                                  <span>·</span>
                                  <span>
                                    {tr("Глав:", "Chapters:")}{" "}
                                    <strong className="text-[var(--koma-text)]">
                                      {item.chapters.length}
                                    </strong>
                                  </span>
                                  <span>·</span>
                                  <span>
                                    {tr("Комментариев:", "Comments:")}{" "}
                                    <strong className="text-[var(--koma-text)]">
                                      {item.commentsCount}
                                    </strong>
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setExpandedSlugs((prev) => ({
                                    ...prev,
                                    [p.slug]: !prev[p.slug],
                                  }))
                                }
                              >
                                {expanded ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                                {tr(
                                  `Главы (${item.chapters.length})`,
                                  `Chapters (${item.chapters.length})`,
                                )}
                              </Button>

                              {p.isPublished && !p.isFeatured && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => void handleFeatureProject(p.slug)}
                                >
                                  <Sparkles className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                                  {tr("На главную", "Pin Featured")}
                                </Button>
                              )}

                              {p.isPublished ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={busyAction}
                                  onClick={() =>
                                    openReasonDialog({
                                      kind: "hide_project",
                                      slug: p.slug,
                                      title: p.title,
                                      authorUsername: p.authorUsername,
                                    })
                                  }
                                >
                                  <EyeOff className="h-3.5 w-3.5 text-amber-400" />
                                  {tr("Скрыть", "Hide")}
                                </Button>
                              ) : p.hiddenByModeration ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={busyAction}
                                  onClick={() => handleQuickPublishProject(item)}
                                >
                                  <Eye className="h-3.5 w-3.5 text-emerald-400" />
                                  {tr("Вернуть в каталог", "Restore to Catalog")}
                                </Button>
                              ) : null}

                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() =>
                                  openReasonDialog({
                                    kind: "delete_project",
                                    slug: p.slug,
                                    title: p.title,
                                    authorUsername: p.authorUsername,
                                  })
                                }
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                {tr("Удалить тайтл", "Delete Work")}
                              </Button>
                            </div>
                          </div>

                          {/* Chapters Breakdown with Per-Chapter Deletion + Reason */}
                          {expanded && (
                            <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] divide-y divide-[var(--koma-border)] overflow-hidden">
                              {item.chapters.length === 0 ? (
                                <div className="p-3 text-center text-[var(--koma-text-muted)]">
                                  {tr("У произведения нет глав.", "No chapters in this work.")}
                                </div>
                              ) : (
                                item.chapters.map((ch) => (
                                  <div
                                    key={ch.id}
                                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                                  >
                                    <div className="flex flex-wrap items-center gap-2.5">
                                      <span className="font-mono-tech font-bold text-[var(--koma-text-muted)]">
                                        #{ch.chapterNumber.toString().padStart(2, "0")}
                                      </span>
                                      <Link
                                        to={`/read/${p.slug}/${ch.slug}`}
                                        className="font-semibold hover:text-[var(--koma-accent)]"
                                      >
                                        {ch.title}
                                      </Link>
                                      <span className="text-[11px] text-[var(--koma-text-muted)]">
                                        ({ch.pageCount} {tr("стр./сцен", "pages/scenes")})
                                      </span>
                                      {!ch.isPublished && (
                                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                          {tr("Черновик", "Draft")}
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-2">
                                      <Link
                                        to={`/read/${p.slug}/${ch.slug}`}
                                        className="text-[11px] font-semibold text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                                      >
                                        {tr("Открыть", "Read")}
                                      </Link>
                                      <Button
                                        size="sm"
                                        variant="danger"
                                        onClick={() =>
                                          openReasonDialog({
                                            kind: "delete_chapter",
                                            slug: p.slug,
                                            projectTitle: p.title,
                                            chapterSlug: ch.slug,
                                            chapterNumber: ch.chapterNumber,
                                            chapterTitle: ch.title,
                                            authorUsername: p.authorUsername,
                                          })
                                        }
                                      >
                                        <Trash2 className="h-3 w-3" />
                                        {tr("Удалить главу", "Delete Chapter")}
                                      </Button>
                                    </div>
                                  </div>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    <PaginationBar
                      page={pages.works}
                      totalItems={filteredProjects.length}
                      onPageChange={(n) => setSectionPage("works", n)}
                      tr={tr}
                    />
                  </div>
                )}
              </div>
            )}

            {/* ==============================================================
                TAB 2: USERS, ACCOUNT BANS & SESSION PROTECTION
                ============================================================== */}
            {tab === "users" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-surface)] p-3.5 text-xs">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--koma-text-muted)]" />
                    <input
                      type="search"
                      value={userQuery}
                      onChange={(e) => {
                        setUserQuery(e.target.value);
                        setSectionPage("users", 1);
                      }}
                      placeholder={tr(
                        "Поиск аккаунта по @username, имени или e-mail...",
                        "Search user by @username, name, or email...",
                      )}
                      className="h-8.5 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] pl-8.5 pr-3 text-xs focus:border-[var(--koma-accent)] focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        ["all", tr("Все аккаунты", "All Users")],
                        ["banned", tr("Заблокированные", "Banned")],
                        ["admins", tr("Админы и модераторы", "Admins & Mods")],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          setUserStatusFilter(k);
                          setSectionPage("users", 1);
                        }}
                        className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                          userStatusFilter === k
                            ? "bg-[var(--koma-accent)] text-white"
                            : "border border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)]"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5">
                  {filteredUsers
                    .slice(
                      (pages.users - 1) * ADMIN_PAGE_SIZE,
                      pages.users * ADMIN_PAGE_SIZE,
                    )
                    .map((u) => {
                    const isTargetRoot = Boolean(u.isRoot);
                    const isSelf = u.id === user.id;
                    const canActOn =
                      !isTargetRoot && !isSelf && (isRootCurator || !u.isAdmin);
                    return (
                      <div
                        key={u.id}
                        className={`rounded-xl border p-4 text-xs flex flex-wrap items-center justify-between gap-4 ${
                          u.isBanned
                            ? "border-rose-500/45 bg-rose-500/10"
                            : "border-[var(--koma-border-strong)] bg-[var(--koma-surface)]"
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <UserAvatar
                            src={u.avatarUrl}
                            name={u.displayName}
                            className="h-9 w-9 rounded-full border border-[var(--koma-border)] shrink-0 mt-0.5"
                          />
                          <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              to={`/profile/${u.username}`}
                              className="font-bold text-sm hover:text-[var(--koma-accent)]"
                            >
                              {u.displayName}
                            </Link>
                            <span className="font-mono-tech text-[11px] text-[var(--koma-text-muted)]">
                              @{u.username}
                            </span>
                            <span className="text-[11px] text-[var(--koma-text-muted)]">
                              · {u.email}
                            </span>

                            {isTargetRoot && (
                              <span className="rounded bg-[var(--koma-accent)] px-2 py-0.5 text-[10px] font-bold text-white">
                                {tr("КУРАТОР KOMA", "LEAD CURATOR")}
                              </span>
                            )}
                            {u.isAdmin && !isTargetRoot && (
                              <span className="rounded bg-sky-500/20 border border-sky-500/40 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                                {tr("МОДЕРАТОР", "MODERATOR")}
                              </span>
                            )}
                            {u.isBanned && (
                              <span className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                {tr("ЗАБАНЕН", "BANNED")}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--koma-text-muted)]">
                            <span>
                              {tr("Тайтлов:", "Works:")}{" "}
                              <strong className="text-[var(--koma-text)]">
                                {u.projectsCount}
                              </strong>
                            </span>
                            <span>·</span>
                            <span>
                              {tr("Комментариев:", "Comments:")}{" "}
                              <strong className="text-[var(--koma-text)]">
                                {u.commentsCount}
                              </strong>
                            </span>
                            <span>·</span>
                            <span>
                              {tr("Активных сессий:", "Active sessions:")}{" "}
                              <strong className="text-[var(--koma-text)]">
                                {u.activeSessionsCount}
                              </strong>
                            </span>
                            <span>·</span>
                            <span>
                              {tr("Регистрация:", "Joined:")}{" "}
                              {new Date(u.createdAt).toLocaleDateString(
                                isEn ? "en-US" : "ru-RU",
                              )}
                            </span>
                          </div>

                          {u.isBanned && u.banReason && (
                            <p className="text-[11px] text-rose-200 font-medium pt-0.5">
                              {tr("Причина блокировки:", "Ban reason:")} {u.banReason}
                            </p>
                          )}
                          </div>
                        </div>

                        {canActOn && (
                          <div className="flex flex-wrap items-center gap-2">
                            {u.activeSessionsCount > 0 && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyAction}
                                onClick={() =>
                                  setConfirmQuick({
                                    kind: "revoke_sessions",
                                    user: u,
                                  })
                                }
                                title={tr(
                                  "Экстренно завершить все открытые сессии пользователя",
                                  "Force revoke all active sessions for this user",
                                )}
                              >
                                <LogOut className="h-3.5 w-3.5" />
                                {tr("Сбросить сессии", "Revoke Sessions")}
                              </Button>
                            )}

                            {isRootCurator && !u.isBanned && (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={busyAction}
                                onClick={() =>
                                  setConfirmQuick({
                                    kind: "toggle_mod",
                                    user: u,
                                  })
                                }
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                {u.isAdmin
                                  ? tr("Снять модератора", "Revoke Mod")
                                  : tr("Сделать модератором", "Grant Mod")}
                              </Button>
                            )}

                            {u.isBanned ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busyAction}
                                onClick={() => void handleUnbanUser(u)}
                              >
                                <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
                                {tr("Разбанить", "Unban")}
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={busyAction}
                                onClick={() =>
                                  openReasonDialog({
                                    kind: "ban_user",
                                    userId: u.id,
                                    username: u.username,
                                    displayName: u.displayName,
                                  })
                                }
                              >
                                <Ban className="h-3.5 w-3.5" />
                                {tr("Забанить аккаунт", "Ban Account")}
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <PaginationBar
                    page={pages.users}
                    totalItems={filteredUsers.length}
                    onPageChange={(n) => setSectionPage("users", n)}
                    tr={tr}
                  />
                </div>
              </div>
            )}

            {/* ==============================================================
                TAB 3: RECENT COMMENTS MODERATION
                ============================================================== */}
            {tab === "comments" && (
              <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 space-y-3 text-xs">
                <h2 className="font-display text-2xl font-bold">
                  {tr("Последние комментарии на платформе", "Recent Platform Comments")}
                </h2>
                {data.recentComments.length === 0 ? (
                  <p className="py-8 text-center text-[var(--koma-text-muted)]">
                    {tr("Комментариев пока нет.", "No comments posted yet.")}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {data.recentComments
                      .slice(
                        (pages.comments - 1) * ADMIN_PAGE_SIZE,
                        pages.comments * ADMIN_PAGE_SIZE,
                      )
                      .map((c) => (
                      <div
                        key={c.id}
                        className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3.5 flex flex-wrap items-start justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--koma-text-muted)]">
                            <Link
                              to={`/profile/${c.username}`}
                              className="font-bold text-[var(--koma-text)] hover:text-[var(--koma-accent)]"
                            >
                              {c.displayName} (@{c.username})
                            </Link>
                            <span>→</span>
                            <Link
                              to={`/title/${c.projectSlug}?tab=comments`}
                              className="font-semibold text-[var(--koma-accent-soft)] hover:underline"
                            >
                              {c.projectTitle}
                            </Link>
                            <span>
                              {new Date(c.createdAt).toLocaleString(
                                isEn ? "en-US" : "ru-RU",
                              )}
                            </span>
                          </div>
                          <p className="text-xs text-[var(--koma-text)] whitespace-pre-wrap break-words">
                            {c.body}
                          </p>
                        </div>

                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() =>
                            openReasonDialog({
                              kind: "delete_comment",
                              commentId: c.id,
                              username: c.username,
                              projectTitle: c.projectTitle,
                              preview: c.body.slice(0, 80),
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {tr("Удалить с причиной", "Delete with Reason")}
                        </Button>
                      </div>
                    ))}
                    <PaginationBar
                      page={pages.comments}
                      totalItems={data.recentComments.length}
                      onPageChange={(n) => setSectionPage("comments", n)}
                      tr={tr}
                    />
                  </div>
                )}
              </div>
            )}

            {/* ==============================================================
                TAB 4: CONTENT REPORTS & SUPPORT TICKETS
                ============================================================== */}
            {tab === "reports" && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 space-y-4 text-xs">
                  <h2 className="flex items-center gap-2 font-display text-2xl font-bold">
                    <Flag className="h-5 w-5 text-rose-400" />
                    {tr(
                      `Жалобы на контент (${data.reports.length})`,
                      `Content Reports (${data.reports.length})`,
                    )}
                  </h2>

                  {data.reports.length === 0 ? (
                    <p className="py-8 text-center text-[var(--koma-text-muted)]">
                      {tr("Жалоб пока нет.", "No content reports submitted.")}
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {data.reports
                        .slice(
                          (pages.reports - 1) * ADMIN_PAGE_SIZE,
                          pages.reports * ADMIN_PAGE_SIZE,
                        )
                        .map((rep) => (
                        <div
                          key={rep.id}
                          className={`rounded-xl border p-3.5 space-y-2 ${
                            rep.status === "open"
                              ? "border-rose-500/40 bg-[var(--koma-bg)]"
                              : "border-[var(--koma-border)] bg-[var(--koma-bg)]/60 opacity-75"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Link
                              to={`/title/${rep.projectSlug}`}
                              className="font-bold text-sm hover:text-[var(--koma-accent)] underline"
                            >
                              {rep.projectTitle}
                            </Link>
                            <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase">
                              {rep.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--koma-text-muted)]">
                            {tr("Причина:", "Reason:")} <strong>{rep.reason}</strong> ·{" "}
                            {rep.reporterUsername ? `@${rep.reporterUsername}` : tr("Гость", "Guest")}
                          </div>
                          {rep.details && <p>{rep.details}</p>}
                          {rep.status === "open" && (
                            <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--koma-border)]">
                              <Button
                                size="sm"
                                variant="danger"
                                disabled={busyAction}
                                onClick={() =>
                                  openReasonDialog({
                                    kind: "hide_project",
                                    slug: rep.projectSlug,
                                    title: rep.projectTitle,
                                    authorUsername: rep.authorUsername,
                                    reportId: rep.id,
                                  })
                                }
                              >
                                <EyeOff className="h-3.5 w-3.5" />
                                {tr("Скрыть тайтл", "Hide Work")}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busyAction}
                                onClick={() =>
                                  void runAction(async () => {
                                    await resolveModerationReportApi(rep.id, {
                                      status: "dismissed",
                                      hideProject: false,
                                      moderatorNote: tr(
                                        "Нарушений не выявлено",
                                        "No policy violation found",
                                      ),
                                    });
                                    showToast(tr("Жалоба отклонена.", "Report dismissed."));
                                    await reloadOverview();
                                  })
                                }
                              >
                                {tr("Отклонить", "Dismiss")}
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                      <PaginationBar
                        page={pages.reports}
                        totalItems={data.reports.length}
                        onPageChange={(n) => setSectionPage("reports", n)}
                        tr={tr}
                      />
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 space-y-4 text-xs">
                  <h2 className="flex items-center gap-2 font-display text-2xl font-bold">
                    <Mail className="h-5 w-5 text-[var(--koma-accent)]" />
                    {tr(
                      `Обращения в поддержку (${data.tickets.length})`,
                      `Support Tickets (${data.tickets.length})`,
                    )}
                  </h2>

                  {data.tickets.length === 0 ? (
                    <p className="py-8 text-center text-[var(--koma-text-muted)]">
                      {tr("Обращений пока нет.", "No support tickets yet.")}
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {data.tickets
                        .slice(
                          (pages.tickets - 1) * ADMIN_PAGE_SIZE,
                          pages.tickets * ADMIN_PAGE_SIZE,
                        )
                        .map((tk) => (
                        <div
                          key={tk.id}
                          className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-sm">{tk.subject}</span>
                            <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase">
                              {tk.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--koma-text-muted)]">
                            {tk.username ? `@${tk.username}` : tk.contactEmail} ·{" "}
                            {tk.category}
                          </div>
                          <p className="whitespace-pre-wrap">{tk.message}</p>
                          {tk.moderatorReply && (
                            <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-200">
                              <strong>
                                @{tk.repliedByUsername || tr("модерация", "moderator")}:
                              </strong>{" "}
                              {tk.moderatorReply}
                            </div>
                          )}
                          {tk.status === "open" && (
                            <div className="flex gap-2 pt-1">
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
                                  "Write reply to user...",
                                )}
                                className="h-8.5 flex-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 text-xs"
                              />
                              <Button
                                size="sm"
                                variant="plate"
                                disabled={busyAction}
                                onClick={() => {
                                  const reply = (replyDrafts[tk.id] ?? "").trim();
                                  if (!reply) return;
                                  void runAction(async () => {
                                    await replySupportTicketApi(tk.id, { reply });
                                    setReplyDrafts((prev) => ({ ...prev, [tk.id]: "" }));
                                    showToast(tr("Ответ отправлен!", "Reply sent!"));
                                    await reloadOverview();
                                  });
                                }}
                              >
                                <Send className="h-3.5 w-3.5" />
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                      <PaginationBar
                        page={pages.tickets}
                        totalItems={data.tickets.length}
                        onPageChange={(n) => setSectionPage("tickets", n)}
                        tr={tr}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ==============================================================
                TAB 5: IMMUTABLE AUDIT LOG & ADMIN PASSWORD SECURITY
                ============================================================== */}
            {tab === "audit" && (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
                <div className="lg:col-span-8 rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 space-y-3 text-xs">
                  <h2 className="font-display text-2xl font-bold">
                    {tr(
                      "Журнал действий модерации (Audit Log)",
                      "Moderation Audit Log",
                    )}
                  </h2>
                  {data.auditLogs.length === 0 ? (
                    <p className="py-8 text-center text-[var(--koma-text-muted)]">
                      {tr(
                        "Записей в журнале аудита пока нет.",
                        "No audit log entries recorded yet.",
                      )}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {data.auditLogs
                        .slice(
                          (pages.audit - 1) * ADMIN_PAGE_SIZE,
                          pages.audit * ADMIN_PAGE_SIZE,
                        )
                        .map((log) => {
                        const badge = formatActionBadge(log.actionType, isEn);
                        return (
                          <div
                            key={log.id}
                            className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`rounded border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                                >
                                  {badge.label}
                                </span>
                                <span className="font-semibold text-[var(--koma-text)]">
                                  {log.targetLabel}
                                </span>
                              </div>
                              <span className="font-mono-tech text-[10px] text-[var(--koma-text-muted)]">
                                @{log.adminUsername} ·{" "}
                                {new Date(log.createdAt).toLocaleString(
                                  isEn ? "en-US" : "ru-RU",
                                )}
                              </span>
                            </div>
                            {log.reason && (
                              <p className="text-[11px] text-[var(--koma-text-muted)]">
                                {tr("Причина:", "Reason:")}{" "}
                                <span className="text-[var(--koma-text)]">
                                  {log.reason}
                                </span>
                              </p>
                            )}
                          </div>
                        );
                      })}
                      <PaginationBar
                        page={pages.audit}
                        totalItems={data.auditLogs.length}
                        onPageChange={(n) => setSectionPage("audit", n)}
                        tr={tr}
                      />
                    </div>
                  )}
                </div>

                {/* Admin Account Security Card */}
                <div className="lg:col-span-4 rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-5 space-y-4 text-xs">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
                      <KeyRound className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="font-display text-xl font-bold leading-tight">
                        {tr("Безопасность аккаунта", "Admin Account Security")}
                      </h3>
                      <p className="text-[11px] text-[var(--koma-text-muted)]">
                        {tr(
                          "Argon2id + HttpOnly сессии + отзыв чужих устройств",
                          "Argon2id + HttpOnly cookies + session revocation",
                        )}
                      </p>
                    </div>
                  </div>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (nextPw !== confirmPw) {
                        showToast(
                          tr("Пароли не совпадают.", "Passwords do not match."),
                          "err",
                        );
                        return;
                      }
                      setSavingPw(true);
                      try {
                        const res = await changeMyPassword({
                          currentPassword: currPw,
                          newPassword: nextPw,
                        });
                        setCurrPw("");
                        setNextPw("");
                        setConfirmPw("");
                        showToast(
                          tr(
                            `Пароль обновлён! Отозвано других сессий: ${res.revokedSessions}`,
                            `Password updated! Revoked sessions: ${res.revokedSessions}`,
                          ),
                        );
                      } catch (err) {
                        showToast(
                          err instanceof Error ? err.message : "Error",
                          "err",
                        );
                      } finally {
                        setSavingPw(false);
                      }
                    }}
                    className="space-y-2.5"
                  >
                    <div>
                      <label className="block font-semibold mb-1">
                        {tr("Текущий пароль", "Current Password")}
                      </label>
                      <input
                        type="password"
                        required
                        value={currPw}
                        onChange={(e) => setCurrPw(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">
                        {tr("Новый пароль (мин. 8 симв.)", "New Password (min. 8)")}
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={nextPw}
                        onChange={(e) => setNextPw(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">
                        {tr("Подтвердите новый пароль", "Confirm New Password")}
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={confirmPw}
                        onChange={(e) => setConfirmPw(e.target.value)}
                        className="h-9 w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5"
                      />
                    </div>
                    <Button
                      type="submit"
                      variant="plate"
                      size="sm"
                      disabled={savingPw}
                      className="w-full"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {tr("Обновить пароль админа", "Update Admin Password")}
                    </Button>
                  </form>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busyAction}
                    className="w-full"
                    onClick={() =>
                      setConfirmQuick({ kind: "revoke_my_other_sessions" })
                    }
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {tr(
                      "Выйти на всех других устройствах",
                      "Revoke All Other Sessions",
                    )}
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : null}
      </div>

      {/* Confirmation Dialog for Role Changes & Session Revocations */}
      <Dialog
        open={Boolean(confirmQuick)}
        onOpenChange={(v) => {
          if (!v) setConfirmQuick(null);
        }}
      >
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>
              {confirmQuick?.kind === "toggle_mod" &&
                (confirmQuick.user.isAdmin
                  ? tr("Снять права модератора?", "Revoke Moderator Role?")
                  : tr("Назначить модератором?", "Grant Moderator Role?"))}
              {confirmQuick?.kind === "revoke_sessions" &&
                tr("Сбросить активные сессии?", "Revoke User Sessions?")}
              {confirmQuick?.kind === "revoke_my_other_sessions" &&
                tr(
                  "Завершить другие сессии?",
                  "Revoke All Other Sessions?",
                )}
            </DialogTitle>
            <DialogDescription>
              {confirmQuick?.kind === "toggle_mod" &&
                (confirmQuick.user.isAdmin
                  ? tr(
                      `Пользователь @${confirmQuick.user.username} потеряет доступ к панели модерации.`,
                      `User @${confirmQuick.user.username} will lose access to the moderation console.`,
                    )
                  : tr(
                      `Пользователь @${confirmQuick.user.username} получит доступ к модерации контента, комментариев и жалоб.`,
                      `User @${confirmQuick.user.username} will be able to moderate content, comments, and reports.`,
                    ))}
              {confirmQuick?.kind === "revoke_sessions" &&
                tr(
                  `Все открытые сессии @${confirmQuick.user.username} (${confirmQuick.user.activeSessionsCount}) будут немедленно завершены.`,
                  `All active sessions for @${confirmQuick.user.username} (${confirmQuick.user.activeSessionsCount}) will be terminated immediately.`,
                )}
              {confirmQuick?.kind === "revoke_my_other_sessions" &&
                tr(
                  "Вы останетесь в системе на текущем устройстве, а вход на всех остальных устройствах будет сброшен.",
                  "You will stay signed in on this device while all other active sessions are revoked.",
                )}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirmQuick(null)}
            >
              {tr("Отмена", "Cancel")}
            </Button>
            <Button
              type="button"
              variant="plate"
              disabled={busyAction}
              onClick={handleConfirmQuickAction}
            >
              {tr("Подтвердить", "Confirm")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Mandatory Reason Confirmation Dialog */}
      <Dialog
        open={Boolean(modalTarget)}
        onOpenChange={(v) => {
          if (!v) {
            setModalTarget(null);
            setConfirmSlugInput("");
          }
        }}
      >
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle>
              {modalTarget?.kind === "delete_project" &&
                tr("Удаление произведения с уведомлением автора", "Delete Work & Notify Author")}
              {modalTarget?.kind === "delete_chapter" &&
                tr("Удаление главы с уведомлением автора", "Delete Chapter & Notify Author")}
              {modalTarget?.kind === "hide_project" &&
                tr("Скрытие произведения в черновик", "Unpublish Work to Draft")}
              {modalTarget?.kind === "ban_user" &&
                tr("Блокировка аккаунта пользователя", "Ban User Account")}
              {modalTarget?.kind === "delete_comment" &&
                tr("Удаление комментария модерацией", "Delete Comment with Reason")}
            </DialogTitle>
            <DialogDescription>
              {modalTarget?.kind === "delete_project" &&
                tr(
                  `Тайтл «${modalTarget.title}» (@${modalTarget.authorUsername}) будет безвозвратно удалён, а автор получит уведомление с указанной ниже причиной.`,
                  `Work “${modalTarget.title}” (@${modalTarget.authorUsername}) will be deleted and the author will receive a notification with your reason.`,
                )}
              {modalTarget?.kind === "delete_chapter" &&
                tr(
                  `Глава #${modalTarget.chapterNumber} «${modalTarget.chapterTitle}» из «${modalTarget.projectTitle}» будет удалена, а автор @${modalTarget.authorUsername} получит уведомление с причиной.`,
                  `Chapter #${modalTarget.chapterNumber} “${modalTarget.chapterTitle}” will be deleted and @${modalTarget.authorUsername} will be notified.`,
                )}
              {modalTarget?.kind === "hide_project" &&
                tr(
                  `Тайтл «${modalTarget.title}» будет снят с витрины в черновики, автор @${modalTarget.authorUsername} получит причину для исправления.`,
                  `Work “${modalTarget.title}” will be moved to drafts and @${modalTarget.authorUsername} will be notified.`,
                )}
              {modalTarget?.kind === "ban_user" &&
                tr(
                  `Аккаунт @${modalTarget.username} (${modalTarget.displayName}) потеряет доступ ко входу, а все его активные сессии будут немедленно сброшены.`,
                  `Account @${modalTarget.username} will be blocked from signing in and all active sessions will be revoked immediately.`,
                )}
              {modalTarget?.kind === "delete_comment" &&
                tr(
                  `Комментарий от @${modalTarget.username} к «${modalTarget.projectTitle}» будет удалён с отправкой уведомления.`,
                  `Comment by @${modalTarget.username} will be deleted and the user will be notified.`,
                )}
            </DialogDescription>
          </DialogHeader>

          {modalTarget && (
            <form onSubmit={handleConfirmReasonAction} className="space-y-3 text-xs">
              <div className="space-y-1.5">
                <div className="font-semibold text-[var(--koma-text-muted)]">
                  {tr("Быстрые шаблоны причин:", "Quick reason presets:")}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(isEn ? REASON_PRESETS_EN : REASON_PRESETS_RU)[
                    modalTarget.kind
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setReasonInput(preset)}
                      className="rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2.5 py-1 text-left text-[11px] hover:border-[var(--koma-accent)] cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">
                  {tr(
                    "Обязательная причина (придёт в уведомлении):",
                    "Mandatory reason (sent in notification):",
                  )}
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  placeholder={tr(
                    "Опишите причину удаления или блокировки...",
                    "Describe the reason for deletion or ban...",
                  )}
                  className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 text-xs focus:border-[var(--koma-accent)] focus:outline-none"
                />
              </div>

              {modalTarget.kind === "delete_project" && (
                <div>
                  <label className="block font-semibold mb-1 text-rose-300">
                    {tr(
                      `Для подтверждения полного удаления введите slug «${modalTarget.slug}»:`,
                      `Type exact slug '${modalTarget.slug}' to confirm permanent deletion:`,
                    )}
                  </label>
                  <input
                    type="text"
                    required
                    value={confirmSlugInput}
                    onChange={(e) => setConfirmSlugInput(e.target.value)}
                    placeholder={modalTarget.slug}
                    className="h-9 w-full rounded-lg border border-rose-500/45 bg-[var(--koma-bg)] px-2.5 font-mono-tech text-xs focus:border-rose-400 focus:outline-none"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setModalTarget(null);
                    setConfirmSlugInput("");
                  }}
                >
                  {tr("Отмена", "Cancel")}
                </Button>
                <Button
                  type="submit"
                  variant="danger"
                  disabled={
                    submittingAction ||
                    (modalTarget.kind === "delete_project" &&
                      confirmSlugInput.trim() !== modalTarget.slug)
                  }
                >
                  {submittingAction
                    ? tr("Выполнение...", "Applying...")
                    : tr("Подтвердить действие", "Confirm Action")}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
