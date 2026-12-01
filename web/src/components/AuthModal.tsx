import { useState } from "react";
import { Link } from "react-router-dom";
import { Eye, EyeOff, KeyRound, Lock, UserPlus } from "lucide-react";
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
  const oauthMockMode = useAuthStore((s) => s.oauthMockMode);
  const setOpen = useAuthStore((s) => s.setAuthModalOpen);
  const clearPendingAction = useAuthStore((s) => s.clearPendingAction);
  const login = useAuthStore((s) => s.login);
  const register = useAuthStore((s) => s.register);
  const oauthLogin = useAuthStore((s) => s.oauthLogin);

  const [tab, setTab] = useState<"login" | "register">("login");
  const [loginValue, setLoginValue] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (tab === "register" && !acceptedLegal) {
      setError(
        tr(
          "Подтвердите согласие с Пользовательским соглашением и Политикой конфиденциальности.",
          "Please accept the Terms of Service and Privacy Policy to continue.",
        ),
      );
      return;
    }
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

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) clearPendingAction();
        setOpen(next);
      }}
    >
      <DialogContent className="max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle>
            {tr(
              "Вход и синхронизация библиотеки",
              "Sign In & Sync Your Library",
            )}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Прогресс чтения, открытые концовки и закладки автоматически сохранятся в вашем защищённом профиле.",
              "Reading progress, unlocked endings, and scene bookmarks sync automatically to your protected profile.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 grid grid-cols-2 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setTab("login");
              setError(null);
            }}
            className={`rounded-lg py-2 transition-colors cursor-pointer ${
              tab === "login"
                ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] shadow-xs"
                : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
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
            className={`rounded-lg py-2 transition-colors cursor-pointer ${
              tab === "register"
                ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] shadow-xs"
                : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
            }`}
          >
            {tr("Регистрация", "Create Account")}
          </button>
        </div>

        {oauthMockMode && (
          <>
            <div className="space-y-2 pt-2">
              <div className="font-mono-tech text-[10px] uppercase tracking-widest text-[var(--koma-text-muted)]">
                {tr("Быстрый вход через соцсети", "Social Sign-In")}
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
                    className="flex h-9 items-center justify-center gap-2 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] font-semibold hover:border-[var(--koma-accent)] hover:text-[var(--koma-accent)] cursor-pointer disabled:opacity-50"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 py-1 text-[10px] uppercase tracking-widest text-[var(--koma-text-muted)]">
              <span className="h-px flex-1 bg-[var(--koma-border)]" />
              <span>
                {tab === "login"
                  ? tr("или вход по паролю", "or sign in with password")
                  : tr("или регистрация по почте", "or sign up with email")}
              </span>
              <span className="h-px flex-1 bg-[var(--koma-border)]" />
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 pt-1 text-xs">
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
                autoComplete="username"
                value={loginValue}
                onChange={(e) => setLoginValue(e.target.value)}
                placeholder={tr(
                  "@username или you@example.com",
                  "@username or you@example.com",
                )}
                className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2.5 text-xs focus:outline-none focus:border-[var(--koma-accent)]"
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
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="reader_01"
                    className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-2.5 text-xs font-mono-tech focus:outline-none focus:border-[var(--koma-accent)]"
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
                    className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-2.5 text-xs focus:outline-none focus:border-[var(--koma-accent)]"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">E-mail</label>
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2.5 text-xs focus:outline-none focus:border-[var(--koma-accent)]"
                />
              </div>
            </>
          )}

          <div>
            <label className="block font-semibold mb-1">
              {tr("Пароль (минимум 8 символов)", "Password (min. 8 characters)")}
            </label>
            <div className="relative flex items-center">
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete={tab === "login" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] pl-3 pr-9 py-2.5 text-xs focus:outline-none focus:border-[var(--koma-accent)]"
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowPassword((v) => !v)}
                aria-label={tr("Показать или скрыть пароль", "Show or hide password")}
                className="absolute right-2.5 text-[var(--koma-text-muted)] hover:text-[var(--koma-text)] cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          {tab === "register" && (
            <label className="flex items-start gap-2.5 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)]/70 p-2.5 text-[11px] leading-snug text-[var(--koma-text-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={acceptedLegal}
                onChange={(e) => setAcceptedLegal(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--koma-accent)] cursor-pointer"
              />
              <span>
                {tr("Я принимаю ", "I accept the ")}
                <Link
                  to="/help?topic=terms"
                  onClick={() => setOpen(false)}
                  className="font-semibold text-[var(--koma-accent)] hover:underline"
                >
                  {tr("Пользовательское соглашение", "Terms of Service")}
                </Link>
                {tr(
                  " и даю согласие на обработку персональных данных в соответствии с ",
                  " and consent to personal data processing under the ",
                )}
                <Link
                  to="/help?topic=privacy"
                  onClick={() => setOpen(false)}
                  className="font-semibold text-[var(--koma-accent)] hover:underline"
                >
                  {tr("Политикой конфиденциальности", "Privacy Policy")}
                </Link>
                .
              </span>
            </label>
          )}

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <Button
            type="submit"
            variant="plate"
            size="md"
            className="w-full rounded-lg"
            disabled={busy || (tab === "register" && !acceptedLegal)}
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

        <div className="flex items-center gap-2 border-t border-[var(--koma-border)] pt-2.5 text-[11px] text-[var(--koma-text-muted)]">
          <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>
            {tr(
              "Пароли хешируются Argon2id · сессии защищены HttpOnly cookie.",
              "Passwords hashed with Argon2id · sessions protected by HttpOnly cookies.",
            )}
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
