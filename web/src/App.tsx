import { Component, lazy, Suspense, useEffect, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { useLocaleStore } from "@/lib/i18n";
import { LandingPage } from "@/pages/LandingPage";
import { FeedPage } from "@/pages/FeedPage";
import { JamsPage } from "@/pages/JamsPage";
import { CollabsPage } from "@/pages/CollabsPage";
import { TitlePage } from "@/pages/TitlePage";
import { ReaderPage } from "@/pages/ReaderPage";
import { ProfilePage } from "@/pages/ProfilePage";
import { AuthorDashboardPage } from "@/pages/AuthorDashboardPage";
import { AdminPage } from "@/pages/AdminPage";
import { HelpPage } from "@/pages/HelpPage";

const StudioPage = lazy(() => import("@/pages/StudioPage"));

class AppErrorBoundary extends Component<
  { children: ReactNode; isEn: boolean },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      const { isEn } = this.props;
      return (
        <div className="min-h-dvh flex flex-col items-center justify-center gap-3 bg-[var(--koma-bg)] p-6 text-center text-[var(--koma-text)]">
          <h1 className="font-display text-2xl font-bold">
            {isEn ? "Interface Error" : "Произошла ошибка интерфейса"}
          </h1>
          <p className="max-w-md text-xs text-[var(--koma-text-muted)]">
            {this.state.error.message}
          </p>
          <button
            type="button"
            onClick={() => {
              this.setState({ error: null });
              window.location.assign("/");
            }}
            className="rounded-lg bg-[var(--koma-accent)] px-4 py-2 text-xs font-bold text-white cursor-pointer"
          >
            {isEn ? "Back to Home" : "Вернуться на главную"}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const isEn = useLocaleStore((s) => s.locale === "en");

  useEffect(() => {
    document.documentElement.lang = isEn ? "en" : "ru";
    document.title = isEn
      ? "KOMA — Indie Manga, Manhwa & Interactive Visual Novels"
      : "KOMA — Авторская манга, манхва и интерактивные новеллы";
  }, [isEn]);

  return (
    <AppErrorBoundary isEn={isEn}>
      <BrowserRouter>
        <Suspense
          fallback={
            <div className="min-h-dvh flex items-center justify-center bg-[var(--koma-bg)] text-xs text-[var(--koma-text-muted)]">
              {isEn ? "Loading..." : "Загрузка..."}
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/catalog" element={<LandingPage catalogOnly />} />
            <Route path="/feed" element={<FeedPage />} />
            <Route path="/jams" element={<JamsPage />} />
            <Route path="/collabs" element={<CollabsPage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="/title/:slug" element={<TitlePage />} />
            <Route path="/read/:slug" element={<ReaderPage />} />
            <Route path="/read/:slug/:chapterSlug" element={<ReaderPage />} />
            <Route path="/profile/:username" element={<ProfilePage />} />
            <Route path="/u/:username" element={<ProfilePage />} />
            <Route path="/author" element={<AuthorDashboardPage />} />
            <Route path="/author/:slug" element={<AuthorDashboardPage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/studio" element={<Navigate to="/author" replace />} />
            <Route path="/studio/:slug" element={<StudioPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AppErrorBoundary>
  );
}

export default App;
