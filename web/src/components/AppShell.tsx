import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Bell,
  BookOpen,
  Bug,
  CircleHelp,
  Compass,
  Flame,
  Heart,
  Images,
  LogOut,
  Mail,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trophy,
  User,
  Users,
  X,
} from "lucide-react";
import {
  fetchGlobalSearch,
  fetchNotifications,
  markNotificationsRead,
} from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useAuthStore } from "@/store/authStore";
import { useReaderSettingsStore } from "@/store/readerSettingsStore";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { AmbientThemeBackdrop } from "@/components/AmbientThemeBackdrop";
import { AuthModal } from "@/components/AuthModal";
import { CreateProjectModal } from "@/components/CreateProjectModal";
import { SupportCenterModal } from "@/components/SafetyAndSupportModals";
import {
  CookieConsentBanner,
  LegalDocModal,
  SupportPlatformModal,
  triggerOpenCookieSettings,
  type LegalDocKind,
} from "@/components/CookieAndSupportWidgets";
import { SocialBrandIcon } from "@/components/SocialBrandIcon";
import { CoverThumbnail } from "@/components/TiledArtwork";
import { UserAvatar } from "@/components/UserAvatar";
import { Button } from "@/components/ui/Button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/Popover";
import { renderModeLabelLocalized } from "@/lib/studioI18n";
import {
  type GlobalSearchResponseDto,
  type NotificationDto,
  type ProjectDetailResponse,
} from "@/types/koma";

interface AppShellProps {
  children: React.ReactNode;
  activeStudioSlug?: string;
  onProjectCreated?: (detail: ProjectDetailResponse) => void;
  hideFooter?: boolean;
  noMainPadding?: boolean;
}

export function AppShell({
  children,
  onProjectCreated,
  hideFooter = false,
  noMainPadding = false,
}: AppShellProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { locale, t } = useT();
  const showAdultThumbnails = useReaderSettingsStore((s) => s.showAdultThumbnails);

  const user = useAuthStore((s) => s.user);
  const currentStreak = useAuthStore((s) => s.currentStreak);
  const initialized = useAuthStore((s) => s.initialized);
  const unreadNotifications = useAuthStore((s) => s.unreadNotifications);
  const setUnreadNotifications = useAuthStore((s) => s.setUnreadNotifications);
  const refreshMe = useAuthStore((s) => s.refreshMe);
  const logout = useAuthStore((s) => s.logout);
  const setAuthModalOpen = useAuthStore((s) => s.setAuthModalOpen);
  const pendingAction = useAuthStore((s) => s.pendingAction);
  const clearPendingAction = useAuthStore((s) => s.clearPendingAction);

  const [createOpen, setCreateOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [donatePlatformOpen, setDonatePlatformOpen] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocKind | null>(null);

  const [notifs, setNotifs] = useState<NotificationDto[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);

  // Global Omnibox Search (Ctrl+K / header search)
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<GlobalSearchResponseDto | null>(
    null,
  );
  const [searching, setSearching] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const mobileSearchWrapRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("support") === "1") {
      setSupportOpen(true);
    }
  }, [location.search]);

  useEffect(() => {
    if (!initialized) {
      refreshMe();
    }
  }, [initialized, refreshMe]);

  useEffect(() => {
    if (!user || !pendingAction) return;
    const action = pendingAction;
    clearPendingAction();
    if (action === "author-hub") {
      navigate("/author");
    } else if (action === "create-title") {
      setCreateOpen(true);
    }
  }, [user, pendingAction, clearPendingAction, navigate]);

  // Ctrl+K / Cmd+K global search shortcut + click outside close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => {
          if (window.innerWidth < 768) {
            mobileSearchInputRef.current?.focus();
          } else {
            searchInputRef.current?.focus();
          }
        }, 20);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!(e.target instanceof Node)) return;
      const insideDesktop = searchWrapRef.current?.contains(e.target) ?? false;
      const insideMobile =
        mobileSearchWrapRef.current?.contains(e.target) ?? false;
      if (!insideDesktop && !insideMobile) {
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
    };
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      fetchGlobalSearch(searchQuery)
        .then((res) => {
          if (!cancelled) setSearchResults(res);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchOpen, searchQuery]);

  const handleOpenNotifs = async (open: boolean) => {
    setNotifOpen(open);
    if (open && user) {
      try {
        const list = await fetchNotifications();
        setNotifs(list);
        if (unreadNotifications > 0) {
          await markNotificationsRead();
          setUnreadNotifications(0);
        }
      } catch {
        // ignore
      }
    }
  };

  const handleNewTitleClick = () => {
    if (!user) {
      setAuthModalOpen(true, "create-title");
      return;
    }
    setCreateOpen(true);
  };

  const handleAuthorHubClick = (e: React.MouseEvent) => {
    if (!user) {
      e.preventDefault();
      setAuthModalOpen(true, "author-hub");
    }
  };

  const isHome = location.pathname === "/";
  const isCatalog = location.pathname.startsWith("/catalog");
  const isFeed = location.pathname.startsWith("/feed");
  const isJams = location.pathname.startsWith("/jams");
  const isCollabs = location.pathname.startsWith("/collabs");
  const isAuthor = location.pathname.startsWith("/author");
  const isAdmin = location.pathname.startsWith("/admin");
  const isHelp = location.pathname.startsWith("/help");
  const isProfile =
    location.pathname.startsWith("/profile") || location.pathname.startsWith("/u/");

  const renderOmniboxResults = () => {
    if (searching && !searchResults) {
      return (
        <div className="py-6 text-center text-[var(--koma-text-muted)]">
          {locale === "en" ? "Searching..." : "Поиск..."}
        </div>
      );
    }
    if (
      !searchResults ||
      (searchResults.projects.length === 0 &&
        searchResults.users.length === 0 &&
        searchResults.jams.length === 0 &&
        searchResults.collabs.length === 0)
    ) {
      return (
        <div className="py-6 text-center text-[var(--koma-text-muted)]">
          {locale === "en"
            ? `Nothing found for "${searchQuery}"`
            : `Ничего не найдено по запросу «${searchQuery}»`}
        </div>
      );
    }

    return (
      <div className="space-y-3">
        {searchResults.projects.length > 0 && (
          <div className="space-y-1">
            <div className="px-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--koma-text-muted)]">
              {searchQuery.trim()
                ? locale === "en"
                  ? "Titles"
                  : "Произведения"
                : locale === "en"
                  ? "Popular Titles"
                  : "Популярные тайтлы"}
            </div>
            {searchResults.projects.map((p) => {
              const blur = p.ageRating === "18+" && !showAdultThumbnails;
              return (
                <Link
                  key={p.id}
                  to={`/title/${p.slug}`}
                  onClick={() => setSearchOpen(false)}
                  className="flex items-center gap-2.5 rounded-xl p-1.5 hover:bg-[var(--koma-surface-elevated)]"
                >
                  <div className="h-11 w-8 shrink-0 overflow-hidden rounded border border-[var(--koma-border)] bg-[var(--koma-bg)]">
                    <CoverThumbnail
                      url={p.coverUrl}
                      thumbhash={p.coverThumbhash}
                      alt={p.title}
                      className={`h-full w-full ${blur ? "blur-md scale-110" : ""}`}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold">{p.title}</div>
                    <div className="truncate text-[11px] text-[var(--koma-text-muted)]">
                      {renderModeLabelLocalized(p.primaryFormat, locale, false)} ·{" "}
                      {p.authorName}
                    </div>
                  </div>
                  {p.ageRating === "18+" && (
                    <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                      18+
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        )}

        {searchResults.users.length > 0 && (
          <div className="space-y-1 border-t border-[var(--koma-border)] pt-2">
            <div className="px-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--koma-text-muted)]">
              {locale === "en" ? "Creators & Readers" : "Авторы и читатели"}
            </div>
            {searchResults.users.map((u) => (
              <Link
                key={u.username}
                to={`/profile/${u.username}`}
                onClick={() => setSearchOpen(false)}
                className="flex items-center gap-2.5 rounded-xl p-1.5 hover:bg-[var(--koma-surface-elevated)]"
              >
                <UserAvatar
                  src={u.avatarUrl}
                  name={u.displayName}
                  className="h-8 w-8 shrink-0 rounded-full border border-[var(--koma-border)]"
                  iconClassName="h-3.5 w-3.5"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold">
                    {u.displayName}{" "}
                    <span className="font-normal text-[var(--koma-text-muted)]">
                      @{u.username}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}

        {searchResults.jams.length > 0 && (
          <div className="space-y-1 border-t border-[var(--koma-border)] pt-2">
            <div className="px-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--koma-text-muted)]">
              {locale === "en" ? "Comic Jams" : "Комикс-джемы"}
            </div>
            {searchResults.jams.map((j) => (
              <Link
                key={j.id}
                to="/jams"
                onClick={() => setSearchOpen(false)}
                className="flex items-center gap-2 rounded-xl p-1.5 hover:bg-[var(--koma-surface-elevated)]"
              >
                <Trophy className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold">{j.title}</div>
                  <div className="truncate text-[11px] text-[var(--koma-text-muted)]">
                    {locale === "en" ? `Theme: "${j.theme}"` : `Тема: «${j.theme}»`}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}

        {searchResults.collabs.length > 0 && (
          <div className="space-y-1 border-t border-[var(--koma-border)] pt-2">
            <div className="px-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--koma-text-muted)]">
              {locale === "en" ? "Collaborations" : "Доска коллабораций"}
            </div>
            {searchResults.collabs.map((c) => (
              <Link
                key={c.id}
                to="/collabs"
                onClick={() => setSearchOpen(false)}
                className="flex items-center gap-2 rounded-xl p-1.5 hover:bg-[var(--koma-surface-elevated)]"
              >
                <Users className="h-3.5 w-3.5 shrink-0 text-[var(--koma-accent)]" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold">{c.headline}</div>
                  <div className="truncate text-[11px] text-[var(--koma-text-muted)]">
                    @{c.username} · {c.authorSpecialty}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}

        <div className="border-t border-[var(--koma-border)] pt-2 flex justify-between items-center px-1">
          <Link
            to={
              searchQuery.trim()
                ? `/catalog?q=${encodeURIComponent(searchQuery.trim())}`
                : "/catalog"
            }
            onClick={() => setSearchOpen(false)}
            className="text-[11px] font-semibold text-[var(--koma-accent)] hover:underline"
          >
            {locale === "en"
              ? "Open full catalog & filters →"
              : "Открыть расширенный каталог и фильтры →"}
          </Link>
        </div>
      </div>
    );
  };

  return (
    <div className="koma-ambient-page relative min-h-dvh flex flex-col bg-[var(--koma-bg)] text-[var(--koma-text)]">
      <AmbientThemeBackdrop intensity="home" />
      <header className="sticky top-0 z-40 border-b border-[var(--koma-border)] bg-[var(--koma-header-bg)] pt-safe backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-1.5 md:gap-2.5 px-3 sm:px-6 xl:px-8">
          {/* Brand + Desktop Omnibox Search (`>= md`) */}
          <div className="flex items-center gap-3 sm:gap-4 min-w-0 md:flex-1 md:max-w-lg">
            <Link to="/" className="flex items-center gap-2 shrink-0 group">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] font-display text-base font-bold transition-all duration-200 group-hover:scale-105 group-hover:bg-[var(--koma-accent)] group-hover:text-[var(--koma-accent-fg)]">
                駒
              </span>
              <span className="font-graphic text-xs sm:text-sm font-bold tracking-[0.14em] sm:tracking-[0.18em]">
                KOMA
              </span>
            </Link>

            {/* Desktop Inline Omnibox Search (`>= md`) */}
            <div
              ref={searchWrapRef}
              className="hidden md:block relative flex-1 min-w-[180px] max-w-[320px]"
            >
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--koma-text-muted)]" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onFocus={() => setSearchOpen(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                  }}
                  placeholder={
                    locale === "en"
                      ? "Search KOMA..."
                      : "Поиск по KOMA..."
                  }
                  className="h-8.5 w-full rounded-full border border-[var(--koma-border)] bg-[var(--koma-surface)]/90 pl-8.5 pr-16 text-xs placeholder:text-[var(--koma-text-muted)] transition-colors focus:border-[var(--koma-accent)] focus:outline-none"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label={locale === "en" ? "Clear" : "Очистить"}
                    className="absolute right-2.5 text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <kbd className="pointer-events-none hidden lg:inline-flex absolute right-2.5 items-center rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-1.5 py-0.2 font-mono-tech text-[9px] text-[var(--koma-text-muted)]">
                    Ctrl K
                  </kbd>
                )}
              </div>

              {searchOpen && (
                <div className="absolute left-0 right-0 sm:w-[410px] top-10 z-50 max-h-[75vh] overflow-y-auto rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-3 text-xs shadow-2xl">
                  {renderOmniboxResults()}
                </div>
              )}
            </div>
          </div>

          {/* Mobile Spacer (`flex-1` on `< md`) */}
          <div className="flex-1 md:hidden" />

          {/* Center-Right Navigation Pills */}
          <nav className="hidden xl:flex items-center gap-1 text-xs font-semibold whitespace-nowrap">
            <Link
              to="/"
              className={`rounded-full px-3 py-1.5 transition-colors ${
                isHome
                  ? "bg-[var(--koma-surface-elevated)] text-[var(--koma-text)]"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              {locale === "en" ? "Home" : "Главная"}
            </Link>

            <Link
              to="/catalog"
              className={`rounded-full px-3 py-1.5 transition-colors ${
                isCatalog
                  ? "bg-[var(--koma-surface-elevated)] text-[var(--koma-text)]"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              {t("navCatalog")}
            </Link>

            <Link
              to="/feed"
              className={`rounded-full px-3 py-1.5 transition-colors ${
                isFeed
                  ? "bg-[var(--koma-surface-elevated)] text-[var(--koma-text)]"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              {t("navFeedShort")}
            </Link>

            <Link
              to="/jams"
              className={`rounded-full px-3 py-1.5 transition-colors ${
                isJams
                  ? "bg-[var(--koma-surface-elevated)] text-[var(--koma-text)]"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              {t("navJams")}
            </Link>

            <Link
              to="/collabs"
              className={`rounded-full px-3 py-1.5 transition-colors ${
                isCollabs
                  ? "bg-[var(--koma-surface-elevated)] text-[var(--koma-text)]"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              {t("navCollabs")}
            </Link>

            <Link
              to="/author"
              onClick={handleAuthorHubClick}
              className={`rounded-full px-3 py-1.5 transition-colors ${
                isAuthor
                  ? "bg-[var(--koma-surface-elevated)] text-[var(--koma-text)]"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              {locale === "en" ? "Studio" : "Авторам"}
            </Link>
          </nav>

          {/* Compact Right Utilities:
              Mobile (< md): [🔍] [⚙] [+] [🔔] [Avatar+🔥]  (or Guest: [🔍] [⚙] [+] [Войти])
              Desktop (>= md): [?] [ThemeSwitcher] [🔔] [+ Новый тайтл] [Profile / Войти] */}
          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
            {/* Mobile Compact Search Trigger (`36x36px`, `< md`) */}
            <button
              type="button"
              onClick={() => {
                setSearchOpen(true);
                window.setTimeout(
                  () => mobileSearchInputRef.current?.focus(),
                  30,
                );
              }}
              aria-label={t("searchOpenAria")}
              title={t("searchOpenAria")}
              className="md:hidden inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)] cursor-pointer"
            >
              <Search className="h-4 w-4" />
            </button>

            {user?.isAdmin && (
              <Link
                to="/admin"
                title={
                  locale === "en"
                    ? "Admin & Moderation Console"
                    : "Админ-панель и модерация"
                }
                aria-label={locale === "en" ? "Admin Panel" : "Админ-панель"}
                className={`inline-flex h-9 w-9 md:h-8 md:w-8 items-center justify-center rounded-lg md:rounded-full border text-xs font-medium transition-colors ${
                  isAdmin
                    ? "border-[var(--koma-border-strong)] bg-[var(--koma-surface-elevated)] text-[var(--koma-text)]"
                    : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:border-[var(--koma-border-strong)] hover:text-[var(--koma-text)]"
                }`}
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
              </Link>
            )}

            <Link
              to="/help"
              title={
                locale === "en"
                  ? "Help, rules & FAQ"
                  : "Помощь, правила и частые вопросы"
              }
              aria-label={locale === "en" ? "Help & FAQ" : "Помощь и FAQ"}
              className={`hidden md:inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors ${
                isHelp
                  ? "border-[var(--koma-accent)] bg-[var(--koma-surface-elevated)] text-[var(--koma-accent)]"
                  : "border-[var(--koma-border)] bg-[var(--koma-surface)] text-[var(--koma-text-muted)] hover:border-[var(--koma-border-strong)] hover:text-[var(--koma-text)]"
              }`}
            >
              <CircleHelp className="h-4 w-4" />
            </Link>

            <ThemeSwitcher />

            {/* Mobile Compact "+ Новый тайтл" Button (`36x36px`, `< md`) */}
            <button
              type="button"
              onClick={handleNewTitleClick}
              aria-label={t("navNewTitle")}
              title={t("navNewTitle")}
              className="md:hidden inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] transition-colors hover:bg-[var(--koma-accent)] hover:text-[var(--koma-accent-fg)] cursor-pointer"
            >
              <Plus className="h-4 w-4 stroke-[2.4]" />
            </button>

            {user && (
              <Popover open={notifOpen} onOpenChange={handleOpenNotifs}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label={
                      locale === "en" ? "Notifications" : "Уведомления"
                    }
                    className="relative inline-flex h-9 w-9 md:h-8 md:w-8 shrink-0 items-center justify-center rounded-lg md:rounded-[3px] border border-[var(--koma-border)] bg-[var(--koma-surface)] hover:border-[var(--koma-accent)] cursor-pointer"
                  >
                    <Bell className="h-4 w-4" />
                    {unreadNotifications > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-xs bg-[var(--koma-accent)] px-1 font-mono-tech text-[9px] font-bold text-white">
                        {unreadNotifications}
                      </span>
                    )}
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  className="w-[calc(100vw-24px)] max-w-80 p-3 text-xs"
                >
                  <div className="mb-2 font-bold uppercase tracking-wider">
                    {locale === "en" ? "Notifications" : "Уведомления"}
                  </div>
                  {notifs.length === 0 ? (
                    <p className="py-4 text-center text-[var(--koma-text-muted)]">
                      {locale === "en"
                        ? "No new notifications yet. Follow creators to get chapter updates."
                        : "Пока нет новых уведомлений. Подпишитесь на авторов, чтобы не пропускать выход глав."}
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {notifs.map((n) => (
                        <Link
                          key={n.id}
                          to={n.linkUrl}
                          onClick={() => setNotifOpen(false)}
                          className="block rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2.5 hover:border-[var(--koma-accent)]"
                        >
                          <div className="font-semibold">{n.title}</div>
                          <div className="mt-0.5 text-[11px] text-[var(--koma-text-muted)]">
                            {n.body}
                          </div>
                        </Link>
                      ))}
                    </div>
                  )}
                </PopoverContent>
              </Popover>
            )}

            <Button
              variant="plate"
              size="sm"
              onClick={handleNewTitleClick}
              className="hidden md:inline-flex px-2.5 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              {t("navNewTitle")}
            </Button>

            {user ? (
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label={locale === "en" ? "Account menu" : "Меню профиля"}
                    className={`inline-flex h-9 md:h-8 shrink-0 items-center gap-1.5 md:gap-2 rounded-lg md:rounded-[3px] border px-2 md:px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                      isProfile
                        ? "border-[var(--koma-accent)] bg-[var(--koma-surface-elevated)]"
                        : "border-[var(--koma-border-strong)] bg-[var(--koma-surface)] hover:border-[var(--koma-accent)]"
                    }`}
                  >
                    <UserAvatar
                      src={user.avatarUrl}
                      name={user.displayName}
                      className="h-5 w-5 rounded-full shrink-0"
                      iconClassName="h-3.5 w-3.5"
                    />
                    <span className="hidden md:inline max-w-[130px] truncate">
                      {user.displayName}
                    </span>
                    {currentStreak > 0 && (
                      <span
                        title={
                          locale === "en"
                            ? `Daily streak: ${currentStreak}d`
                            : `Ежедневный огонёк: ${currentStreak} дн.`
                        }
                        className="inline-flex items-center gap-0.5 font-mono-tech text-[10px] font-bold text-amber-400"
                      >
                        <Flame className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {currentStreak}
                      </span>
                    )}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="end" className="w-56 p-1.5 text-xs space-y-0.5">
                  <div className="px-2.5 py-2 border-b border-[var(--koma-border)] mb-1">
                    <div className="truncate font-bold text-[var(--koma-text)]">
                      {user.displayName}
                    </div>
                    <div className="truncate font-mono-tech text-[11px] text-[var(--koma-text-muted)]">
                      @{user.username}
                    </div>
                  </div>
                  <Link
                    to={`/profile/${user.username}`}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 font-medium text-[var(--koma-text)] hover:bg-[var(--koma-surface-elevated)]"
                  >
                    <User className="h-3.5 w-3.5 text-[var(--koma-text-muted)]" />
                    {locale === "en" ? "My Profile" : "Мой профиль"}
                  </Link>
                  <Link
                    to="/author"
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 font-medium text-[var(--koma-text)] hover:bg-[var(--koma-surface-elevated)]"
                  >
                    <BookOpen className="h-3.5 w-3.5 text-[var(--koma-text-muted)]" />
                    {locale === "en" ? "Author Studio" : "Кабинет автора"}
                  </Link>
                  <Link
                    to={`/profile/${user.username}?settings=1`}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-2 font-medium text-[var(--koma-text)] hover:bg-[var(--koma-surface-elevated)]"
                  >
                    <Settings className="h-3.5 w-3.5 text-[var(--koma-text-muted)]" />
                    {locale === "en" ? "Profile Settings" : "Настройки профиля"}
                  </Link>
                  <div className="my-1 border-t border-[var(--koma-border)]" />
                  <button
                    type="button"
                    onClick={logout}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 font-medium text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {locale === "en" ? "Sign Out" : "Выйти из аккаунта"}
                  </button>
                </PopoverContent>
              </Popover>
            ) : (
              <Button
                variant="primary"
                size="sm"
                className="h-9 md:h-8 shrink-0 rounded-full px-3.5 text-xs font-bold"
                onClick={() => setAuthModalOpen(true)}
              >
                {t("navSignIn")}
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Omnibox Search Modal (`< md`) */}
      {searchOpen && (
        <div
          onClick={() => setSearchOpen(false)}
          className="fixed inset-0 z-50 bg-black/65 p-3 pt-safe backdrop-blur-xs md:hidden"
        >
          <div
            ref={mobileSearchWrapRef}
            onClick={(e) => e.stopPropagation()}
            className="mx-auto mt-1 flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] p-3 text-xs shadow-2xl"
          >
            <div className="relative flex items-center gap-2 border-b border-[var(--koma-border)] pb-2.5">
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--koma-text-muted)]" />
              <input
                ref={mobileSearchInputRef}
                type="search"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  locale === "en"
                    ? "Search titles, creators, jams..."
                    : "Искать тайтлы, авторов, джемы..."
                }
                className="h-9 flex-1 rounded-full border border-[var(--koma-border)] bg-[var(--koma-bg)] pl-9 pr-8 text-xs focus:border-[var(--koma-accent)] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label={locale === "en" ? "Clear" : "Очистить"}
                  className="absolute right-11 text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label={locale === "en" ? "Close search" : "Закрыть поиск"}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2.5 flex-1 overflow-y-auto">
              {renderOmniboxResults()}
            </div>
          </div>
        </div>
      )}

      <main
        className={`relative z-10 flex-1 ${noMainPadding ? "" : "pb-24 md:pb-14"}`}
      >
        {children}
      </main>

      {/* Editorial & Legal Footer (hidden in fullscreen Feed Stream mode) */}
      {!hideFooter && (
        <footer className="relative z-10 border-t border-[var(--koma-border)] bg-[var(--koma-surface)]/85 pb-24 pt-9 md:pb-10 text-xs text-[var(--koma-text-muted)] backdrop-blur-xs">
          <div className="mx-auto max-w-[1400px] px-4 sm:px-8 space-y-7">
            <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-2.5">
                <Link to="/" className="inline-flex items-center gap-2.5 text-[var(--koma-text)]">
                  <span className="flex h-6 w-6 items-center justify-center rounded bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] font-display text-sm font-bold">
                    駒
                  </span>
                  <span className="font-graphic text-sm font-bold tracking-[0.14em]">
                    KOMA
                  </span>
                </Link>
                <p className="max-w-xs leading-relaxed text-[var(--koma-text-muted)]">
                  {t("footerAbout")}
                </p>
              </div>

              <div className="space-y-2">
                <div className="font-semibold text-[var(--koma-text)]">{t("footerColDiscover")}</div>
                <ul className="space-y-1.5">
                  <li>
                    <Link to="/catalog" className="hover:text-[var(--koma-text)]">
                      {t("navCatalog")}
                    </Link>
                  </li>
                  <li>
                    <Link to="/feed" className="hover:text-[var(--koma-text)]">
                      {t("navFeed")}
                    </Link>
                  </li>
                  <li>
                    <Link to="/jams" className="hover:text-[var(--koma-text)]">
                      {t("jamsTitle")}
                    </Link>
                  </li>
                  <li>
                    <Link to="/help" className="hover:text-[var(--koma-text)]">
                      {locale === "en" ? "Help & FAQ" : "Помощь и частые вопросы"}
                    </Link>
                  </li>
                </ul>
              </div>

              <div className="space-y-2">
                <div className="font-semibold text-[var(--koma-text)]">{t("footerColCommunity")}</div>
                <ul className="space-y-1.5">
                  <li>
                    <Link to="/collabs" className="hover:text-[var(--koma-text)]">
                      {t("collabsTitle")}
                    </Link>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={handleNewTitleClick}
                      className="hover:text-[var(--koma-text)] cursor-pointer"
                    >
                      {t("navNewTitle")}
                    </button>
                  </li>
                  <li>
                    <Link
                      to="/author"
                      onClick={handleAuthorHubClick}
                      className="hover:text-[var(--koma-text)]"
                    >
                      {t("navAuthorHub")}
                    </Link>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => setSupportOpen(true)}
                      className="inline-flex items-center gap-1.5 hover:text-[var(--koma-text)] cursor-pointer"
                    >
                      <Bug className="h-3.5 w-3.5" />
                      {locale === "en" ? "Report bug or idea" : "Сообщить о баге или идее"}
                    </button>
                  </li>
                </ul>
              </div>

              <div className="space-y-2.5">
                <div className="font-semibold text-[var(--koma-text)]">
                  {locale === "en" ? "Support KOMA" : "Поддержка проекта"}
                </div>
                <p className="leading-relaxed text-[var(--koma-text-muted)]">
                  {locale === "en"
                    ? "KOMA runs ad-free with 0% creator commission. Support our servers and story jam prize pools."
                    : "KOMA работает без навязчивой рекламы и берёт 0% комиссии с авторов. Поддержите серверы и призовые фонды джемов."}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="plate"
                    onClick={() => setDonatePlatformOpen(true)}
                  >
                    <Heart className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                    {locale === "en" ? "Support KOMA" : "Поддержать проект"}
                  </Button>
                  <a
                    href="https://t.me/koma_editorial"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--koma-border-strong)] px-2.5 text-xs font-medium text-[var(--koma-text)] hover:border-[var(--koma-accent)]"
                  >
                    <SocialBrandIcon kind="telegram" className="h-3.5 w-3.5" />
                    Telegram
                  </a>
                </div>
              </div>
            </div>

            {/* Clean Single-Row Legal & Copyright Strip (no duplicate links) */}
            <div className="flex flex-col items-center justify-between gap-3 border-t border-[var(--koma-border)] pt-5 text-xs sm:flex-row">
              <div className="flex flex-wrap items-center justify-center gap-2 font-semibold text-[var(--koma-text)]">
                <span>© 2026 KOMA</span>
                <span className="rounded border border-[var(--koma-border-strong)] px-1.5 py-0.2 text-[10px] font-medium text-[var(--koma-text-muted)]">
                  {locale === "en" ? "16+ / 18+ rated" : "16+ / 18+ по маркировке"}
                </span>
                <a
                  href="mailto:support_koma@proton.me"
                  className="inline-flex items-center gap-1 font-normal text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                >
                  <Mail className="h-3 w-3" />
                  support_koma@proton.me
                </a>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[var(--koma-text-muted)]">
                <button
                  type="button"
                  onClick={() => setLegalDoc("terms")}
                  className="hover:text-[var(--koma-text)] cursor-pointer"
                >
                  {locale === "en" ? "Terms" : "Соглашение"}
                </button>
                <span className="opacity-35">·</span>
                <button
                  type="button"
                  onClick={() => setLegalDoc("rules")}
                  className="hover:text-[var(--koma-text)] cursor-pointer"
                >
                  {locale === "en" ? "Rules" : "Правила"}
                </button>
                <span className="opacity-35">·</span>
                <button
                  type="button"
                  onClick={() => setLegalDoc("privacy")}
                  className="hover:text-[var(--koma-text)] cursor-pointer"
                >
                  {locale === "en" ? "Privacy" : "Конфиденциальность"}
                </button>
                <span className="opacity-35">·</span>
                <button
                  type="button"
                  onClick={() => setLegalDoc("dmca")}
                  className="hover:text-[var(--koma-text)] cursor-pointer"
                >
                  {locale === "en" ? "DMCA" : "Правообладателям"}
                </button>
                <span className="opacity-35">·</span>
                <button
                  type="button"
                  onClick={triggerOpenCookieSettings}
                  className="hover:text-[var(--koma-text)] cursor-pointer"
                >
                  {locale === "en" ? "Cookies" : "Cookie"}
                </button>
              </div>
            </div>
          </div>
        </footer>
      )}

      {/* Mobile bottom bar with safe-area padding (5 core destinations) */}
      <nav className="fixed bottom-0 inset-x-0 z-40 grid grid-cols-5 border-t border-[var(--koma-border)] bg-[var(--koma-header-bg)] xl:hidden pb-safe backdrop-blur-md">
        <Link
          to="/"
          className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-medium ${
            isHome
              ? "text-[var(--koma-accent)] font-semibold"
              : "text-[var(--koma-text-muted)]"
          }`}
        >
          <Compass className="h-4 w-4" />
          <span>{locale === "en" ? "Home" : "Главная"}</span>
        </Link>
        <Link
          to="/catalog"
          className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-medium ${
            isCatalog
              ? "text-[var(--koma-accent)] font-semibold"
              : "text-[var(--koma-text-muted)]"
          }`}
        >
          <BookOpen className="h-4 w-4" />
          <span>{t("navCatalog")}</span>
        </Link>
        <Link
          to="/feed"
          className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-medium ${
            isFeed
              ? "text-[var(--koma-accent)] font-semibold"
              : "text-[var(--koma-text-muted)]"
          }`}
        >
          <Images className="h-4 w-4" />
          <span>{t("navFeedShort")}</span>
        </Link>
        <Link
          to="/jams"
          className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-medium ${
            isJams
              ? "text-[var(--koma-accent)] font-semibold"
              : "text-[var(--koma-text-muted)]"
          }`}
        >
          <Trophy className="h-4 w-4" />
          <span>{t("navJams")}</span>
        </Link>
        {user ? (
          <Link
            to={`/profile/${user.username}`}
            className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-medium ${
              isProfile
                ? "text-[var(--koma-accent)] font-semibold"
                : "text-[var(--koma-text-muted)]"
            }`}
          >
            <User className="h-4 w-4" />
            <span>{t("navProfile")}</span>
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="flex flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-medium text-[var(--koma-text-muted)] cursor-pointer"
          >
            <User className="h-4 w-4" />
            <span>{t("navSignIn")}</span>
          </button>
        )}
      </nav>

      <CookieConsentBanner />

      <AuthModal />

      <CreateProjectModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={onProjectCreated}
      />

      <SupportCenterModal open={supportOpen} onOpenChange={setSupportOpen} />

      <SupportPlatformModal
        open={donatePlatformOpen}
        onOpenChange={setDonatePlatformOpen}
      />

      <LegalDocModal
        doc={legalDoc}
        onClose={() => setLegalDoc(null)}
        onOpenSupport={() => setSupportOpen(true)}
      />
    </div>
  );
}
