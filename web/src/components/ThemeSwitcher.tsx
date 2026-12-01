import { Check, EyeOff, Languages, Moon, SlidersHorizontal, Sun } from "lucide-react";
import { PALETTES, useThemeStore } from "@/store/themeStore";
import { useReaderSettingsStore } from "@/store/readerSettingsStore";
import { useT } from "@/lib/i18n";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/Popover";
import { Switch } from "@/components/ui/Switch";

const RU_NAMES: Record<string, string> = {
  "midnight-berry": "Индиго и Рубин",
  "wind-atrium": "Небесный Атриум",
  "quiet-grove": "Тихая Роща",
};

const EN_NAMES: Record<string, string> = {
  "midnight-berry": "Midnight Berry",
  "wind-atrium": "Wind Atrium",
  "quiet-grove": "Quiet Grove",
};

export function ThemeSwitcher() {
  const { palette, mode, setPalette, setMode } = useThemeStore();
  const showAdultThumbnails = useReaderSettingsStore((s) => s.showAdultThumbnails);
  const setShowAdultThumbnails = useReaderSettingsStore((s) => s.setShowAdultThumbnails);
  const { locale, setLocale, t } = useT();
  const activeMeta = PALETTES.find((p) => p.id === palette) ?? PALETTES[0];
  const paletteLabel =
    locale === "en"
      ? (EN_NAMES[activeMeta.id] ?? activeMeta.name)
      : (RU_NAMES[activeMeta.id] ?? activeMeta.name);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("appearanceBtn")}
          title={`${t("appearanceBtn")}: ${paletteLabel} · ${locale.toUpperCase()}`}
          className="inline-flex h-9 w-9 md:h-8 md:w-auto items-center justify-center md:justify-start gap-1.5 rounded-lg md:rounded-[3px] border border-[var(--koma-border)] bg-[var(--koma-surface)] px-0 md:px-2 text-xs font-medium hover:border-[var(--koma-border-strong)] cursor-pointer shrink-0"
        >
          <SlidersHorizontal className="h-4 w-4 md:h-3.5 md:w-3.5 text-[var(--koma-text-muted)]" />
          <span className="hidden md:flex items-center gap-0.5">
            {activeMeta.swatches.slice(0, 3).map((hex) => (
              <span
                key={hex}
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: hex }}
              />
            ))}
          </span>
          <span className="hidden md:inline font-mono-tech text-[10px] font-bold uppercase text-[var(--koma-text-muted)]">
            {locale.toUpperCase()}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[calc(100vw-24px)] max-w-80 rounded-xl md:rounded-[3px] p-3.5 space-y-3.5"
      >
        <div className="flex items-center justify-between border-b border-[var(--koma-border)] pb-2.5">
          <span className="text-xs font-semibold uppercase tracking-wider">
            {t("appearanceTitle")}
          </span>
          <div className="inline-flex rounded-[3px] border border-[var(--koma-border)] bg-[var(--koma-bg)] p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setMode("dark")}
              className={`inline-flex items-center gap-1 rounded-[2px] px-2 py-1 cursor-pointer ${
                mode === "dark"
                  ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              <Moon className="h-3 w-3" />
              {t("appearanceThemeDark")}
            </button>
            <button
              type="button"
              onClick={() => setMode("light")}
              className={`inline-flex items-center gap-1 rounded-[2px] px-2 py-1 cursor-pointer ${
                mode === "light"
                  ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              <Sun className="h-3 w-3" />
              {t("appearanceThemeLight")}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          {PALETTES.map((p) => {
            const selected = p.id === palette;
            const title =
              locale === "en" ? (EN_NAMES[p.id] ?? p.name) : (RU_NAMES[p.id] ?? p.name);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPalette(p.id)}
                className={`w-full rounded-[3px] border p-2 text-left transition-colors cursor-pointer ${
                  selected
                    ? "border-[var(--koma-accent)] bg-[var(--koma-surface-elevated)]"
                    : "border-[var(--koma-border)] hover:bg-[var(--koma-surface-elevated)]/60"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold">
                    {title}{" "}
                    <span className="ml-1 font-normal text-[var(--koma-text-muted)]">
                      {p.japanese}
                    </span>
                  </div>
                  {selected && <Check className="h-3.5 w-3.5 text-[var(--koma-accent)]" />}
                </div>
                <div className="mt-1.5 flex gap-1">
                  {p.swatches.map((hex) => (
                    <div
                      key={hex}
                      className="h-2 flex-1"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--koma-border)] pt-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium">
            <Languages className="h-3.5 w-3.5 text-[var(--koma-text-muted)]" />
            {t("appearanceLangLabel")}
          </span>
          <div className="inline-flex rounded-[3px] border border-[var(--koma-border)] bg-[var(--koma-bg)] p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setLocale("ru")}
              className={`rounded-[2px] px-2.5 py-0.5 cursor-pointer ${
                locale === "ru"
                  ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              RU
            </button>
            <button
              type="button"
              onClick={() => setLocale("en")}
              className={`rounded-[2px] px-2.5 py-0.5 cursor-pointer ${
                locale === "en"
                  ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              EN
            </button>
          </div>
        </div>

        <div className="flex items-start justify-between gap-3 border-t border-[var(--koma-border)] pt-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium">
              <EyeOff className="h-3.5 w-3.5 text-[var(--koma-text-muted)] shrink-0" />
              <span>{t("appearanceAdultThumbLabel")}</span>
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--koma-text-muted)] leading-snug">
              {t("appearanceAdultThumbHint")}
            </p>
          </div>
          <Switch
            checked={showAdultThumbnails}
            onCheckedChange={setShowAdultThumbnails}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
