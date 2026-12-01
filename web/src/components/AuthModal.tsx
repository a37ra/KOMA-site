import { useState } from "react";
import { KeyRound, ShieldCheck, Sparkles, UserPlus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { useStudioLocale } from "@/lib/studioI18n";
import { useAuthStore } from "@/store/authStore";

export function AuthModal() {
  const { tr } = useStudioLocale();
  const open = useAuthStore((s) => s.authModalOpen);
  const demoMode = useAuthStore((s) => s.demoMode);
  const oauthMockMode = useAuthStore((s) => s.oauthMockMode);
  const setOpen = useAuthStore((s) => s.setAuthModalOpen);
  const clearPendingAction = useAuthStore((s) => s.clearPendingAction);
  const login = useAuthStore((s) => s.login);
  const demoLogin = useAuthStore((s) => s.demoLogin);
  const register = useAuthStore((s) => s.register);
  const oauthLogin = useAuthStore((s) => s.oauthLogin);

  const [tab, setTab] = useState<"login" | "register">("login");
  const [loginValue, setLoginValue] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (tab === "login") {
        await login(loginValue, password);
      } else {
        await register({
          username,
          email,
          password,
          displayName: displayName || undefined,
        });
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr("Ошибка авторизации", "Authentication error"),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleOAuth = async (
    provider: "google" | "github" | "discord" | "telegram",
  ) => {
    setBusy(true);
    setError(null);
    try {
      await oauthLogin(provider);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr("Ошибка быстрого входа", "Quick sign-in error"),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async (role: "author" | "admin") => {
    setBusy(true);
    setError(null);
    try {
      await demoLogin(role);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr("Демо-вход недоступен", "Demo sign-in unavailable"),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) clearPendingAction();
        setOpen(next);
      }}
    >
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {tr(
              "Вход и синхронизация библиотеки",
              "Sign In & Sync Your Library",
            )}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Прогресс чтения, открытые концовки и закладки автоматически сохранятся в вашем профиле.",
              "Reading progress, unlocked endings, and scene bookmarks sync automatically to your profile.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 grid grid-cols-2 border border-[var(--koma-border)] bg-[var(--koma-bg)] p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setTab("login");
              setError(null);
            }}
            className={`py-2 cursor-pointer ${
              tab === "login"
                ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                : "text-[var(--koma-text-muted)]"
            }`}
          >
            {tr("Вход в аккаунт", "Sign In")}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("register");
              setError(null);
            }}
            className={`py-2 cursor-pointer ${
              tab === "register"
                ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                : "text-[var(--koma-text-muted)]"
            }`}
          >
            {tr("Регистрация", "Create Account")}
          </button>
        </div>

        {/* Fast Social Sign-In */}
        {oauthMockMode && (
          <>
            <div className="space-y-2 pt-2">
              <div className="font-mono-tech text-[10px] uppercase tracking-widest text-[var(--koma-text-muted)]">
                {tr("Быстрый вход в 1 клик", "One-Click Social Sign-In")}
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-xs">
                {(
                  [
                    ["google", "Google"],
                    ["github", "GitHub"],
                    ["discord", "Discord"],
                    ["telegram", "Telegram"],
                  ] as const
                ).map(([prov, label]) => (
                  <button
                    key={prov}
                    type="button"
                    disabled={busy}
                    onClick={() => handleOAuth(prov)}
                    className="flex h-9 items-center justify-center gap-2 border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] font-semibold hover:border-[var(--koma-accent)] hover:text-[var(--koma-accent)] cursor-pointer disabled:opacity-50"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 py-1 text-[10px] uppercase tracking-widest text-[var(--koma-text-muted)]">
              <span className="h-px flex-1 bg-[var(--koma-border)]" />
              <span>{tr("или вход по паролю", "or sign in with password")}</span>
              <span className="h-px flex-1 bg-[var(--koma-border)]" />
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          {tab === "login" ? (
            <div>
              <label className="block font-semibold mb-1">
                {tr(
                  "Имя пользователя (@username) или E-mail",
                  "Username (@username) or Email",
                )}
              </label>
              <input
                type="text"
                required
                value={loginValue}
                onChange={(e) => setLoginValue(e.target.value)}
                placeholder={tr(
                  "aira_art или aira@koma.app",
                  "aira_art or aira@koma.app",
                )}
                className="w-full border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 text-xs focus:outline-none focus:border-[var(--koma-accent)]"
              />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">@username</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={24}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="reader_01"
                    className="w-full border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-2 text-xs font-mono-tech focus:outline-none focus:border-[var(--koma-accent)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">
                    {tr("Имя в профиле", "Display Name")}
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={tr("Акира", "Akira")}
                    className="w-full border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-2 text-xs focus:outline-none focus:border-[var(--koma-accent)]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">E-mail</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 text-xs focus:outline-none focus:border-[var(--koma-accent)]"
                />
              </div>
            </>
          )}

          <div>
            <label className="block font-semibold mb-1">
              {tr("Пароль (минимум 8 символов)", "Password (min. 8 characters)")}
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 text-xs focus:outline-none focus:border-[var(--koma-accent)]"
            />
          </div>

          {error && (
            <div className="border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <Button
            type="submit"
            variant="plate"
            size="md"
            className="w-full"
            disabled={busy}
          >
            {tab === "login" ? (
              <>
                <KeyRound className="h-3.5 w-3.5" />
                {tr("Войти", "Sign In")}
              </>
            ) : (
              <>
                <UserPlus className="h-3.5 w-3.5" />
                {tr("Создать аккаунт", "Create Account")}
              </>
            )}
          </Button>
        </form>

        {/* Gated strictly behind server DEMO_MODE=true */}
        {demoMode && (
          <div className="border-t border-[var(--koma-border)] pt-2.5 space-y-1.5">
            <div className="font-mono-tech text-[10px] uppercase tracking-widest text-[var(--koma-text-muted)]">
              {tr("Демонстрационный стенд", "Demo Showcase Accounts")}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleDemo("author")}
                className="flex items-center justify-center gap-1.5 border border-dashed border-[var(--koma-border-strong)] px-2 py-2 text-[11px] font-medium text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)] cursor-pointer"
              >
                <Sparkles className="h-3 w-3 shrink-0 text-[var(--koma-accent)]" />
                <span className="truncate">
                  {tr("Автор (@aira_art)", "Creator (@aira_art)")}
                </span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => handleDemo("admin")}
                className="flex items-center justify-center gap-1.5 border border-dashed border-[var(--koma-border-strong)] px-2 py-2 text-[11px] font-medium text-[var(--koma-text-muted)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-text)] cursor-pointer"
              >
                <ShieldCheck className="h-3 w-3 shrink-0 text-[var(--koma-accent-soft)]" />
                <span className="truncate">
                  {tr("Админ (@koma_studio)", "Admin (@koma_studio)")}
                </span>
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
