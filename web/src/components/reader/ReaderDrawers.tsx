import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Bug,
  Check,
  ChevronRight,
  GitBranch,
  History,
  Keyboard,
  Lock,
  Play,
  Save,
  Sliders,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { useStudioLocale } from "@/lib/studioI18n";
import {
  useReaderSettingsStore,
  type DirectionOverride,
  type LnFontFamily,
  type LnPaperTheme,
  type PageFitMode,
  type ReaderThemeMode,
  type TapZoneScope,
  type VnTextSpeedPreset,
} from "@/store/readerSettingsStore";
import type {
  BranchMapSnapshot,
  DialogueLogEntry,
  RenderMode,
  SaveSlotDto,
} from "@/types/koma";

// ============================================================================
// 1. DIALOGUE BACKLOG MODAL
// ============================================================================

export function BacklogModal({
  open,
  onOpenChange,
  entries,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  entries: DialogueLogEntry[];
}) {
  const { tr } = useStudioLocale();
  const formatChoiceTag = (raw: string) => {
    if (raw === "__koma_puzzle_ok__") {
      return tr("Загадка решена", "Puzzle solved");
    }
    if (raw === "__koma_puzzle_fail__") {
      return tr("Провал загадки", "Puzzle failed");
    }
    if (raw === "__koma_map_jump__") {
      return tr("Переход по карте", "Map jump");
    }
    return `${tr("Выбор", "Choice")}: ${raw}`;
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[82vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="h-4 w-4 text-[var(--koma-accent)]" />
            {tr("История диалогов (Backlog)", "Dialogue Backlog")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Все пройденные реплики и сделанные выборы в текущем прохождении.",
              "All dialogue lines and choices made in your current playthrough.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
          {entries.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--koma-text-muted)]">
              {tr("История реплик пока пуста.", "Dialogue log is empty so far.")}
            </p>
          ) : (
            entries.map((entry) => (
              <div
                key={`${entry.step}-${entry.nodeId}`}
                className="border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3 text-xs space-y-1.5"
              >
                {entry.choiceLabel && (
                  <div className="inline-block bg-[var(--koma-accent)]/15 border border-[var(--koma-accent)]/40 px-2 py-0.5 font-mono-tech text-[10px] text-[var(--koma-accent-soft)]">
                    {formatChoiceTag(entry.choiceLabel)}
                  </div>
                )}
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--koma-text-muted)]">
                  <span className="font-bold uppercase tracking-wider text-[var(--koma-text)]">
                    {entry.speaker ?? entry.nodeTitle}
                  </span>
                  <span className="font-mono-tech">#{entry.step}</span>
                </div>
                <p className="text-sm text-[var(--koma-text)]">{entry.text}</p>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// 2. DETROIT-STYLE INTERACTIVE BRANCH MAP MODAL
// ============================================================================

export function BranchMapModal({
  open,
  onOpenChange,
  map,
  onJumpToNode,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  map: BranchMapSnapshot | null;
  onJumpToNode: (nodeId: string) => void;
}) {
  const { tr } = useStudioLocale();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[84vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-[var(--koma-accent)]" />
            {tr("Карта развилок главы", "Chapter Branch Map")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Переходите к любой уже открытой точке сюжета — накопленные флаги и переменные восстановятся автоматически. Неоткрытые сцены скрыты от спойлеров.",
              "Jump back to any previously visited scene — your flags and variables restore automatically. Unvisited scenes stay hidden from spoilers.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
          {!map ? null : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {map.nodes.map((node, idx) => {
                const outgoing = map.edges.filter((e) => e.from === node.id);
                return (
                  <div
                    key={node.id}
                    className={`flex flex-col justify-between border p-3 transition-colors ${
                      node.isCurrent
                        ? "border-[var(--koma-accent)] bg-[var(--koma-surface-elevated)]"
                        : node.isVisited
                          ? "border-[var(--koma-border-strong)] bg-[var(--koma-bg)]"
                          : "border-dashed border-[var(--koma-border)] bg-[var(--koma-surface)]/50 opacity-70"
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tech uppercase tracking-wider text-[var(--koma-text-muted)]">
                        <span>
                          {(idx + 1).toString().padStart(2, "0")} //{" "}
                          {node.kind === "ending"
                            ? tr("ФИНАЛ", "ENDING")
                            : node.kind === "choiceHub"
                              ? tr("РАЗВИЛКА", "CHOICE")
                              : node.kind === "puzzle"
                                ? tr("ЗАГАДКА", "PUZZLE")
                                : tr("СЦЕНА", "SCENE")}
                        </span>
                        {node.isCurrent && (
                          <span className="bg-[var(--koma-accent)] px-1.5 py-0.5 text-[9px] font-bold text-white">
                            {tr("ВЫ ЗДЕСЬ", "CURRENT")}
                          </span>
                        )}
                      </div>

                      <div className="text-sm font-bold">
                        {node.isVisited
                          ? node.title
                          : tr("??? Неоткрытая ветка", "??? Unvisited Branch")}
                      </div>

                      {node.isVisited && outgoing.length > 0 && (
                        <div className="pt-1 flex flex-wrap gap-1">
                          {outgoing.map((e) => (
                            <span
                              key={e.id}
                              className={`px-1.5 py-0.5 text-[10px] border ${
                                e.isUnlocked
                                  ? "border-[var(--koma-border-strong)] text-[var(--koma-text)]"
                                  : "border-[var(--koma-border)] text-[var(--koma-text-muted)]"
                              }`}
                            >
                              {e.isUnlocked
                                ? (e.label ?? tr("Далее →", "Next →"))
                                : tr("Неизведанный выбор", "Unexplored choice")}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="mt-3 pt-2 border-t border-[var(--koma-border)] flex justify-end">
                      {node.isVisited && node.hasCheckpoint ? (
                        <Button
                          size="sm"
                          variant={node.isCurrent ? "secondary" : "plate"}
                          disabled={node.isCurrent}
                          onClick={() => {
                            onJumpToNode(node.id);
                            onOpenChange(false);
                          }}
                        >
                          <Play className="h-3 w-3" />
                          {node.isCurrent
                            ? tr("Текущая сцена", "Current Scene")
                            : tr("Перейти к сцене", "Jump to Scene")}
                        </Button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--koma-text-muted)]">
                          <Lock className="h-3 w-3" />
                          {tr("Закрыто", "Locked")}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// 3. SAVE SLOTS MODAL (6 SLOTS)
// ============================================================================

export function SaveSlotsModal({
  open,
  onOpenChange,
  slots,
  onSaveToSlot,
  onLoadSlot,
  onDeleteSlot,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  slots: SaveSlotDto[];
  onSaveToSlot: (slotNumber: number) => void;
  onLoadSlot: (slot: SaveSlotDto) => void;
  onDeleteSlot: (slotNumber: number) => void;
}) {
  const { isEn, tr } = useStudioLocale();
  const byNumber = new Map(slots.map((s) => [s.slotNumber, s]));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[84vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Save className="h-4 w-4 text-[var(--koma-accent)]" />
            {tr("Слоты сохранений", "Save Slots")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Сохранитесь перед важной развилкой, чтобы вернуться ровно в этот кадр со всеми переменными.",
              "Save before a key decision to return to this exact scene with all story variables intact.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 overflow-y-auto pr-1">
          {[1, 2, 3, 4, 5, 6].map((num) => {
            const slot = byNumber.get(num);
            return (
              <div
                key={num}
                className="flex flex-col justify-between border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] p-3 text-xs"
              >
                <div>
                  <div className="flex items-center justify-between text-[10px] font-mono-tech uppercase tracking-wider text-[var(--koma-text-muted)]">
                    <span>
                      {tr(`СЛОТ 0${num}`, `SLOT 0${num}`)}
                    </span>
                    {slot && (
                      <span>
                        {new Date(slot.updatedAt).toLocaleDateString(
                          isEn ? "en-US" : "ru-RU",
                          {
                            day: "2-digit",
                            month: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          },
                        )}
                      </span>
                    )}
                  </div>
                  {slot ? (
                    <div className="mt-1.5 space-y-0.5">
                      <div className="font-bold text-sm truncate">
                        {slot.nodeTitle}
                      </div>
                      <div className="text-[11px] text-[var(--koma-text-muted)]">
                        {tr("Глава", "Chapter")}: {slot.chapterSlug}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 py-2 text-[var(--koma-text-muted)]">
                      {tr("Пустой слот", "Empty slot")}
                    </div>
                  )}
                </div>

                <div className="mt-3 flex items-center gap-1.5 pt-2 border-t border-[var(--koma-border)]">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="flex-1 text-[11px]"
                    onClick={() => onSaveToSlot(num)}
                  >
                    {tr("Записать", "Save")}
                  </Button>
                  {slot && (
                    <>
                      <Button
                        size="sm"
                        variant="plate"
                        className="flex-1 text-[11px]"
                        onClick={() => {
                          onLoadSlot(slot);
                          onOpenChange(false);
                        }}
                      >
                        {tr("Загрузить", "Load")}
                      </Button>
                      <button
                        type="button"
                        onClick={() => onDeleteSlot(num)}
                        className="p-1.5 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                        title={tr("Очистить слот", "Clear slot")}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// 4. MANGALIB-INSPIRED RIGHT SLIDE-OVER READER SETTINGS DRAWER
// ============================================================================

export function ReaderSettingsModal({
  open,
  onOpenChange,
  allowAudio = true,
  effectiveFormat,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  allowAudio?: boolean;
  effectiveFormat?: RenderMode;
}) {
  const { tr } = useStudioLocale();
  const settings = useReaderSettingsStore();
  const [hotkeysOpen, setHotkeysOpen] = useState(false);

  const isVisualNovel = effectiveFormat === "visualNovel";
  const isLightNovel = effectiveFormat === "lightNovel";
  const isComicOrManga = !isVisualNovel && !isLightNovel;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  const widthPct = Math.round(((settings.maxStripWidth - 520) / (1440 - 520)) * 60 + 40);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* Subtle click-away backdrop keeping content clearly visible on the left */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => onOpenChange(false)}
            className="fixed inset-0 bg-black/35"
          />

          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 flex h-full w-[88vw] max-w-[360px] flex-col border-l border-white/12 bg-[#16181f] text-[#f1f3f9] shadow-[-24px_0_60px_rgba(0,0,0,0.7)]"
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
              <div>
                <div className="flex items-center gap-2 font-bold text-sm">
                  <Sliders className="h-4 w-4 text-[var(--koma-accent)]" />
                  <span>
                    {isVisualNovel
                      ? tr("Настройки новеллы", "Visual Novel Settings")
                      : isLightNovel
                        ? tr("Настройки ранобэ", "Light Novel Settings")
                        : tr("Настройки читалки", "Reader Settings")}
                  </span>
                </div>
                <div className="mt-0.5 text-[10px] text-white/50">
                  {isVisualNovel
                    ? tr("Текст, авточтение, прозрачность окна и звук", "Text speed, auto-play, dialogue box, and audio")
                    : isLightNovel
                      ? tr("Книжная вёрстка, шрифт, интервал и бумага", "Book typography, font, spacing, and paper")
                      : tr("Режим листания, масштаб страниц и яркость", "Page direction, fit mode, and brightness")}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label={tr("Закрыть настройки", "Close settings")}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white/65 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Controls Body */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 text-xs">
              {/* ============================================================
                  A. VISUAL NOVEL DEDICATED SETTINGS
                  ============================================================ */}
              {isVisualNovel && (
                <>
                  {/* VN 1. Text Typing Speed */}
                  <div className="space-y-1.5">
                    <span className="block font-semibold text-white/85">
                      {tr("Скорость вывода текста", "Text Typing Speed")}
                    </span>
                    <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#20232d] p-1">
                      {(
                        [
                          ["instant", tr("Мгнов.", "Instant")],
                          ["fast", tr("Быстро", "Fast")],
                          ["normal", tr("Обычная", "Normal")],
                          ["slow", tr("Плавно", "Slow")],
                        ] as [VnTextSpeedPreset, string][]
                      ).map(([spId, lbl]) => {
                        const active = settings.vnTextSpeed === spId;
                        return (
                          <button
                            key={spId}
                            type="button"
                            onClick={() => settings.setVnTextSpeed(spId)}
                            className={`rounded-lg py-2 px-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                              active
                                ? "bg-[#353a4a] text-white shadow-xs"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* VN 2. Auto-Read Mode + Delay */}
                  <div className="rounded-xl bg-[#20232d] p-3 space-y-2.5">
                    <label className="flex items-center justify-between font-semibold cursor-pointer">
                      <span>{tr("Авточтение реплик", "Auto-Advance Dialogue")}</span>
                      <input
                        type="checkbox"
                        checked={settings.vnAutoPlay}
                        onChange={(e) => settings.setVnAutoPlay(e.target.checked)}
                        className="h-4 w-4 accent-amber-500 cursor-pointer"
                      />
                    </label>
                    <div className="space-y-1 border-t border-white/10 pt-2">
                      <div className="flex items-center justify-between text-[11px] text-white/70">
                        <span>{tr("Пауза после реплики", "Auto-advance delay")}</span>
                        <span className="font-mono-tech text-white">
                          {settings.vnAutoDelaySec.toFixed(1)}{tr(" сек", "s")}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={8}
                        step={0.5}
                        value={settings.vnAutoDelaySec}
                        onChange={(e) =>
                          settings.setVnAutoDelaySec(Number(e.target.value))
                        }
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* VN 3. Dialogue Font Size & Box Opacity */}
                  <div className="rounded-xl bg-[#20232d] p-3 space-y-3">
                    <div>
                      <div className="font-semibold mb-1.5">
                        {tr(
                          `Размер текста реплик (${settings.fontSize}px)`,
                          `Dialogue Font Size (${settings.fontSize}px)`,
                        )}
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {[14, 16, 19, 22].map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => settings.setFontSize(sz)}
                            className={`rounded-lg py-1.5 font-semibold cursor-pointer ${
                              settings.fontSize === sz
                                ? "bg-[var(--koma-accent)] text-white"
                                : "bg-[#16181f] text-white/70"
                            }`}
                          >
                            {sz}px
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="border-t border-white/10 pt-2.5 space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-white/75">
                        <span>
                          {tr("Плотность плашки диалога", "Dialogue Box Opacity")}
                        </span>
                        <span className="font-mono-tech text-white">
                          {settings.vnBoxOpacity}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={35}
                        max={100}
                        value={settings.vnBoxOpacity}
                        onChange={(e) =>
                          settings.setVnBoxOpacity(Number(e.target.value))
                        }
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* VN 4. Backdrop Theme & Brightness */}
                  <div className="space-y-1.5">
                    <span className="block font-semibold text-white/85">
                      {tr("Фон вокруг окна сцены", "Backdrop Theme")}
                    </span>
                    <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#20232d] p-1">
                      {(
                        [
                          ["dark", tr("Тёмная", "Dark")],
                          ["oled", "OLED"],
                          ["site", tr("Тема сайта", "Site")],
                        ] as [ReaderThemeMode, string][]
                      ).map(([thId, lbl]) => {
                        const active = settings.readerTheme === thId;
                        return (
                          <button
                            key={thId}
                            type="button"
                            onClick={() => settings.setReaderTheme(thId)}
                            className={`rounded-lg py-2 px-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                              active
                                ? "bg-[#353a4a] text-white shadow-xs"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#20232d] p-3 space-y-2">
                    <div className="flex items-center justify-between font-semibold">
                      <span>
                        {tr(
                          `Яркость сцены ${settings.brightness}%`,
                          `Stage Brightness ${settings.brightness}%`,
                        )}
                      </span>
                      {settings.brightness !== 100 && (
                        <button
                          type="button"
                          onClick={() => settings.setBrightness(100)}
                          className="text-[10px] text-amber-400 hover:underline cursor-pointer"
                        >
                          100%
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      min={35}
                      max={100}
                      value={settings.brightness}
                      onChange={(e) =>
                        settings.setBrightness(Number(e.target.value))
                      }
                      className="w-full accent-amber-500 cursor-pointer"
                    />
                  </div>

                  <label className="flex items-center justify-between rounded-xl bg-[#20232d] px-3.5 py-3 font-semibold cursor-pointer">
                    <span>
                      {tr("Упростить анимации и погоду", "Reduce Motion & Weather")}
                    </span>
                    <input
                      type="checkbox"
                      checked={settings.reducedMotion}
                      onChange={(e) => settings.setReducedMotion(e.target.checked)}
                      className="h-4 w-4 accent-amber-500 cursor-pointer"
                    />
                  </label>
                </>
              )}

              {/* ============================================================
                  B. LIGHT NOVEL / RANOBE DEDICATED SETTINGS (RanobeLib-style)
                  ============================================================ */}
              {isLightNovel && (
                <>
                  {/* LN 1. Color Theme Circles (6 presets + custom HEX pickers) */}
                  <div className="space-y-3 rounded-xl bg-[#20232d] p-3">
                    <span className="block font-semibold text-white/90">
                      {tr("Цветовая схема", "Color Scheme")}
                    </span>
                    <div className="grid grid-cols-6 gap-2">
                      {(
                        [
                          { id: "white" as LnPaperTheme, bg: "#ffffff", fg: "#18191c", title: tr("Белый", "White") },
                          { id: "sage" as LnPaperTheme, bg: "#dce5e2", fg: "#182420", title: tr("Мята", "Sage") },
                          { id: "paper" as LnPaperTheme, bg: "#f5efe0", fg: "#2a241b", title: tr("Бумага", "Paper") },
                          { id: "sepia" as LnPaperTheme, bg: "#dfcba0", fg: "#2b2013", title: tr("Сепия", "Sepia") },
                          { id: "dark" as LnPaperTheme, bg: "#363940", fg: "#eceef4", title: tr("Тёмная", "Dark") },
                          { id: "oled" as LnPaperTheme, bg: "#0c0d10", fg: "#e5e7eb", title: "OLED" },
                        ] as const
                      ).map((preset) => {
                        const active = settings.lnPaperTheme === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            title={preset.title}
                            onClick={() => settings.setLnPaperTheme(preset.id)}
                            style={{ backgroundColor: preset.bg, color: preset.fg }}
                            className={`flex h-9 w-9 mx-auto items-center justify-center rounded-full text-sm font-bold transition-transform cursor-pointer ${
                              active
                                ? "ring-2 ring-amber-400 ring-offset-2 ring-offset-[#20232d] scale-105"
                                : "border border-white/15 hover:scale-105"
                            }`}
                          >
                            A
                          </button>
                        );
                      })}
                    </div>

                    {/* Custom Background & Text HEX Pickers */}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <label className="space-y-1">
                        <span className="block text-[11px] text-white/65">
                          {tr("Цвет фона", "Background")}
                        </span>
                        <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#16181f] px-2 py-1">
                          <input
                            type="color"
                            value={settings.lnCustomBg}
                            onChange={(e) => settings.setLnCustomBg(e.target.value)}
                            className="h-5 w-5 shrink-0 rounded border-0 bg-transparent cursor-pointer"
                          />
                          <input
                            type="text"
                            value={settings.lnCustomBg}
                            onChange={(e) => settings.setLnCustomBg(e.target.value)}
                            className="w-full bg-transparent font-mono-tech text-[11px] text-white focus:outline-none"
                          />
                        </div>
                      </label>
                      <label className="space-y-1">
                        <span className="block text-[11px] text-white/65">
                          {tr("Цвет текста", "Text Color")}
                        </span>
                        <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#16181f] px-2 py-1">
                          <input
                            type="color"
                            value={settings.lnCustomText}
                            onChange={(e) => settings.setLnCustomText(e.target.value)}
                            className="h-5 w-5 shrink-0 rounded border-0 bg-transparent cursor-pointer"
                          />
                          <input
                            type="text"
                            value={settings.lnCustomText}
                            onChange={(e) => settings.setLnCustomText(e.target.value)}
                            className="w-full bg-transparent font-mono-tech text-[11px] text-white focus:outline-none"
                          />
                        </div>
                      </label>
                    </div>
                  </div>

                  {/* LN 2. Paragraph First-Line Indent */}
                  <div className="space-y-1.5">
                    <span className="block font-semibold text-white/85">
                      {tr("Отступ (красная строка)", "First-Line Indent")}
                    </span>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#20232d] p-1">
                      <button
                        type="button"
                        onClick={() => settings.setLnTextIndent(true)}
                        className={`rounded-lg py-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                          settings.lnTextIndent
                            ? "bg-[#353a4a] text-white"
                            : "text-white/65 hover:text-white"
                        }`}
                      >
                        {tr("Включён", "Enabled")}
                      </button>
                      <button
                        type="button"
                        onClick={() => settings.setLnTextIndent(false)}
                        className={`rounded-lg py-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                          !settings.lnTextIndent
                            ? "bg-[#353a4a] text-white"
                            : "text-white/65 hover:text-white"
                        }`}
                      >
                        {tr("Выключен", "Disabled")}
                      </button>
                    </div>
                  </div>

                  {/* LN 3. Text Alignment */}
                  <div className="space-y-1.5">
                    <span className="block font-semibold text-white/85">
                      {tr("Выравнивание текста", "Text Alignment")}
                    </span>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#20232d] p-1">
                      <button
                        type="button"
                        onClick={() => settings.setLnTextAlign("left")}
                        className={`rounded-lg py-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                          settings.lnTextAlign === "left"
                            ? "bg-[#353a4a] text-white"
                            : "text-white/65 hover:text-white"
                        }`}
                      >
                        {tr("По левому краю", "Left")}
                      </button>
                      <button
                        type="button"
                        onClick={() => settings.setLnTextAlign("justify")}
                        className={`rounded-lg py-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                          settings.lnTextAlign === "justify"
                            ? "bg-[#353a4a] text-white"
                            : "text-white/65 hover:text-white"
                        }`}
                      >
                        {tr("По ширине", "Justify")}
                      </button>
                    </div>
                  </div>

                  {/* LN 4. Book Font Dropdown */}
                  <div className="space-y-1.5">
                    <span className="block font-semibold text-white/85">
                      {tr("Шрифт", "Font")}
                    </span>
                    <select
                      value={settings.lnFontFamily}
                      onChange={(e) =>
                        settings.setLnFontFamily(e.target.value as LnFontFamily)
                      }
                      className="h-10 w-full rounded-xl border border-white/10 bg-[#20232d] px-3 text-xs font-semibold text-white cursor-pointer focus:border-amber-400 focus:outline-none"
                    >
                      <option value="default" className="bg-[#16181f]">
                        {tr("По умолчанию (книжный)", "Default (Book)")}
                      </option>
                      <option value="serif" className="bg-[#16181f]">
                        {tr("Антиква (Times / PT Serif)", "Classic Serif")}
                      </option>
                      <option value="georgia" className="bg-[#16181f]">
                        Georgia
                      </option>
                      <option value="sans" className="bg-[#16181f]">
                        {tr("Без засечек (Sans)", "Sans-serif")}
                      </option>
                      <option value="mono" className="bg-[#16181f]">
                        {tr("Моноширинный (Mono)", "Monospace")}
                      </option>
                    </select>
                  </div>

                  {/* LN 5. Reading Toggles */}
                  <div className="space-y-2">
                    <label className="flex items-center justify-between gap-2 rounded-xl bg-[#20232d] px-3.5 py-2.5 text-[11px] font-semibold cursor-pointer">
                      <span className="text-white/85">
                        {tr(
                          "Отключить изображения для экономии трафика",
                          "Disable images to save data",
                        )}
                      </span>
                      <input
                        type="checkbox"
                        checked={settings.lnHideImages}
                        onChange={(e) => settings.setLnHideImages(e.target.checked)}
                        className="h-4 w-4 shrink-0 accent-amber-500 cursor-pointer"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2 rounded-xl bg-[#20232d] px-3.5 py-2.5 text-[11px] font-semibold cursor-pointer">
                      <span className="text-white/85">
                        {tr(
                          "Отключить номер и название главы",
                          "Hide chapter number and title",
                        )}
                      </span>
                      <input
                        type="checkbox"
                        checked={settings.lnHideChapterHeader}
                        onChange={(e) =>
                          settings.setLnHideChapterHeader(e.target.checked)
                        }
                        className="h-4 w-4 shrink-0 accent-amber-500 cursor-pointer"
                      />
                    </label>
                  </div>

                  {/* LN 6. Typography & Layout Sliders */}
                  <div className="rounded-xl bg-[#20232d] p-3 space-y-3.5">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between font-semibold">
                        <span>{tr("Размер шрифта", "Font Size")}</span>
                        <span className="font-mono-tech text-amber-400">
                          {settings.lnFontSize}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={13}
                        max={28}
                        step={1}
                        value={settings.lnFontSize}
                        onChange={(e) => settings.setLnFontSize(Number(e.target.value))}
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between font-semibold">
                        <span>{tr("Высота строк", "Line Height")}</span>
                        <span className="font-mono-tech text-amber-400">
                          {settings.lnLineHeight.toFixed(1)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1.2}
                        max={2.2}
                        step={0.1}
                        value={settings.lnLineHeight}
                        onChange={(e) =>
                          settings.setLnLineHeight(Number(e.target.value))
                        }
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between font-semibold">
                        <span>{tr("Отступ между абзацами", "Paragraph Gap")}</span>
                        <span className="font-mono-tech text-amber-400">
                          {settings.lnParagraphGap}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={32}
                        step={2}
                        value={settings.lnParagraphGap}
                        onChange={(e) =>
                          settings.setLnParagraphGap(Number(e.target.value))
                        }
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between font-semibold">
                        <span>{tr("Ширина контейнера", "Container Width")}</span>
                        <span className="font-mono-tech text-amber-400">
                          {settings.lnContainerWidthPct}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={35}
                        max={95}
                        step={1}
                        value={settings.lnContainerWidthPct}
                        onChange={(e) =>
                          settings.setLnContainerWidthPct(Number(e.target.value))
                        }
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>

                    <div className="space-y-1.5 border-t border-white/10 pt-2.5">
                      <div className="flex items-center justify-between font-semibold">
                        <span>{tr("Яркость", "Brightness")}</span>
                        <span className="font-mono-tech text-amber-400">
                          {settings.brightness}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={35}
                        max={100}
                        value={settings.brightness}
                        onChange={(e) =>
                          settings.setBrightness(Number(e.target.value))
                        }
                        className="w-full accent-amber-500 cursor-pointer"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* ============================================================
                  C. MANGA / COMIC / WEBTOON / HYBRID SETTINGS
                  ============================================================ */}
              {isComicOrManga && (
                <>
                  {/* 1. Reading Mode */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white/85">
                        {tr("Режим чтения", "Reading Mode")}
                      </span>
                      {settings.directionOverride !== "auto" && (
                        <button
                          type="button"
                          onClick={() => settings.setDirectionOverride("auto")}
                          className="text-[11px] font-semibold text-[var(--koma-accent-soft)] hover:underline cursor-pointer"
                        >
                          {tr("Сбросить (Авто)", "Reset (Auto)")}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#20232d] p-1">
                      {(
                        [
                          ["ltr", tr("Горизонт.", "Horizontal")],
                          ["rtl", tr("Манга RTL", "Manga RTL")],
                          ["scroll", tr("Полоса", "Webtoon")],
                        ] as [DirectionOverride, string][]
                      ).map(([modeId, lbl]) => {
                        const active = settings.directionOverride === modeId;
                        return (
                          <button
                            key={modeId}
                            type="button"
                            onClick={() => settings.setDirectionOverride(modeId)}
                            className={`rounded-lg py-2 px-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                              active
                                ? "bg-[#353a4a] text-white shadow-xs"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 2. Reader Theme */}
                  <div className="space-y-1.5">
                    <span className="block font-semibold text-white/85">
                      {tr("Тема чтения", "Reader Theme")}
                    </span>
                    <div className="grid grid-cols-4 gap-1 rounded-xl bg-[#20232d] p-1">
                      {(
                        [
                          ["dark", tr("Тёмная", "Dark")],
                          ["light", tr("Светлая", "Light")],
                          ["oled", "OLED"],
                          ["site", tr("Тема сайта", "Site")],
                        ] as [ReaderThemeMode, string][]
                      ).map(([thId, lbl]) => {
                        const active = settings.readerTheme === thId;
                        return (
                          <button
                            key={thId}
                            type="button"
                            onClick={() => settings.setReaderTheme(thId)}
                            className={`rounded-lg py-2 px-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                              active
                                ? "bg-[#353a4a] text-white shadow-xs"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 3. Page Switch Tap Area */}
                  <div className="space-y-1.5">
                    <span className="block font-semibold text-white/85">
                      {tr("Область переключения страниц", "Page Tap Area")}
                    </span>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#20232d] p-1">
                      {(
                        [
                          ["image", tr("Изображение", "Image")],
                          ["screen", tr("Весь экран", "Full Screen")],
                        ] as [TapZoneScope, string][]
                      ).map(([scopeId, lbl]) => {
                        const active = settings.tapZoneScope === scopeId;
                        return (
                          <button
                            key={scopeId}
                            type="button"
                            onClick={() => settings.setTapZoneScope(scopeId)}
                            className={`rounded-lg py-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                              active
                                ? "bg-[#353a4a] text-white shadow-xs"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 4. Fit Images */}
                  <div className="space-y-1.5">
                    <span className="block font-semibold text-white/85">
                      {tr("Вместить изображения", "Image Fit")}
                    </span>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#20232d] p-1">
                      {(
                        [
                          ["width", tr("По ширине", "Fit Width")],
                          ["height", tr("По высоте экрана", "Fit Screen Height")],
                        ] as [PageFitMode, string][]
                      ).map(([fitId, lbl]) => {
                        const active = settings.pageFit === fitId;
                        return (
                          <button
                            key={fitId}
                            type="button"
                            onClick={() => settings.setPageFit(fitId)}
                            className={`rounded-lg py-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                              active
                                ? "bg-[#353a4a] text-white shadow-xs"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 5. Upscale Small Images */}
                  <div className="space-y-1.5">
                    <span className="block font-semibold text-white/85">
                      {tr("Увеличение изображений", "Upscale Images")}
                    </span>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#20232d] p-1">
                      {(
                        [
                          [false, tr("Не увеличивать", "Original")],
                          [true, tr("Растягивать", "Upscale")],
                        ] as [boolean, string][]
                      ).map(([val, lbl]) => {
                        const active = settings.upscaleImages === val;
                        return (
                          <button
                            key={String(val)}
                            type="button"
                            onClick={() => settings.setUpscaleImages(val)}
                            className={`rounded-lg py-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                              active
                                ? "bg-[#353a4a] text-white shadow-xs"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {lbl}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 6. Brightness Slider */}
                  <div className="rounded-xl bg-[#20232d] p-3 space-y-2">
                    <div className="flex items-center justify-between font-semibold">
                      <span>
                        {tr(`Яркость ${settings.brightness}%`, `Brightness ${settings.brightness}%`)}
                      </span>
                      {settings.brightness !== 100 && (
                        <button
                          type="button"
                          onClick={() => settings.setBrightness(100)}
                          className="text-[10px] text-amber-400 hover:underline cursor-pointer"
                        >
                          100%
                        </button>
                      )}
                    </div>
                    <input
                      type="range"
                      min={35}
                      max={100}
                      value={settings.brightness}
                      onChange={(e) => settings.setBrightness(Number(e.target.value))}
                      className="w-full accent-amber-500 cursor-pointer"
                    />
                  </div>

                  {/* 7. Container Width Slider */}
                  <div className="rounded-xl bg-[#20232d] p-3 space-y-2">
                    <div className="flex items-center justify-between font-semibold">
                      <span>
                        {tr(
                          `Ширина контейнера ${widthPct}% (${settings.maxStripWidth}px)`,
                          `Container Width ${widthPct}% (${settings.maxStripWidth}px)`,
                        )}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={520}
                      max={1440}
                      step={20}
                      value={settings.maxStripWidth}
                      onChange={(e) => settings.setMaxStripWidth(Number(e.target.value))}
                      className="w-full accent-amber-500 cursor-pointer"
                    />
                  </div>

                  {/* 8. Hide Page Numbers Switch */}
                  <label className="flex items-center justify-between rounded-xl bg-[#20232d] px-3.5 py-3 font-semibold cursor-pointer">
                    <span>{tr("Скрыть номер страниц", "Hide Page Counter")}</span>
                    <input
                      type="checkbox"
                      checked={settings.hidePageNumbers}
                      onChange={(e) => settings.setHidePageNumbers(e.target.checked)}
                      className="h-4 w-4 accent-amber-500 cursor-pointer"
                    />
                  </label>
                </>
              )}

              {/* Shared Audio Block (VN, Light Novel, Hybrid, or Webtoon with BGM) */}
              {allowAudio && (
                <div className="rounded-xl bg-[#20232d] p-3 space-y-3">
                  {effectiveFormat === "hybridComic" && (
                    <div>
                      <div className="font-semibold mb-1.5">
                        {tr(
                          `Размер текста реплик (${settings.fontSize}px)`,
                          `Dialogue Font Size (${settings.fontSize}px)`,
                        )}
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {[14, 16, 19, 22].map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => settings.setFontSize(sz)}
                            className={`rounded-lg py-1.5 font-semibold cursor-pointer ${
                              settings.fontSize === sz
                                ? "bg-[var(--koma-accent)] text-white"
                                : "bg-[#16181f] text-white/70"
                            }`}
                          >
                            {sz}px
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <span className="font-semibold">
                      {tr("Звук и атмосфера", "Scene Audio")}
                    </span>
                    <Button
                      size="sm"
                      variant={settings.isMuted ? "danger" : "outline"}
                      onClick={settings.toggleMute}
                    >
                      {settings.isMuted ? (
                        <>
                          <VolumeX className="h-3.5 w-3.5" />
                          {tr("Выкл", "Muted")}
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5" />
                          {tr("Вкл", "On")}
                        </>
                      )}
                    </Button>
                  </div>

                  <div className="space-y-2 border-t border-white/10 pt-2.5">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-white/65">
                        {tr(
                          `Фоновая музыка: ${Math.round(settings.ambientVolume * 100)}%`,
                          `BGM: ${Math.round(settings.ambientVolume * 100)}%`,
                        )}
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(settings.ambientVolume * 100)}
                        onChange={(e) =>
                          settings.setAmbientVolume(Number(e.target.value) / 100)
                        }
                        className="w-full accent-amber-500"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-white/65">
                        {tr(
                          `Эффекты и звук печати: ${Math.round(settings.sfxVolume * 100)}%`,
                          `SFX & Typing Blips: ${Math.round(settings.sfxVolume * 100)}%`,
                        )}
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(settings.sfxVolume * 100)}
                        onChange={(e) =>
                          settings.setSfxVolume(Number(e.target.value) / 100)
                        }
                        className="w-full accent-amber-500"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* Hotkeys Reference Accordion (Format-Specific!) */}
              <div className="rounded-xl bg-[#20232d] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setHotkeysOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-3.5 py-3 font-semibold cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Keyboard className="h-3.5 w-3.5 text-sky-400" />
                    {tr("Горячие клавиши", "Keyboard Shortcuts")}
                  </span>
                  <ChevronRight
                    className={`h-4 w-4 text-white/60 transition-transform ${
                      hotkeysOpen ? "rotate-90" : ""
                    }`}
                  />
                </button>
                {hotkeysOpen && (
                  <div className="border-t border-white/10 px-3.5 py-2.5 space-y-1.5 text-[11px] text-white/75">
                    {isVisualNovel ? (
                      <>
                        <div className="flex justify-between">
                          <span>{tr("След. реплика / сцена", "Next line / scene")}</span>
                          <kbd className="font-mono-tech text-white">Space / Enter / →</kbd>
                        </div>
                        <div className="flex justify-between">
                          <span>{tr("Предыдущая реплика", "Previous line")}</span>
                          <kbd className="font-mono-tech text-white">←</kbd>
                        </div>
                        <div className="flex justify-between">
                          <span>{tr("Скрыть окно диалога (CG)", "Hide dialogue box")}</span>
                          <kbd className="font-mono-tech text-white">H</kbd>
                        </div>
                        <div className="flex justify-between">
                          <span>{tr("Выбор варианта", "Pick choice")}</span>
                          <kbd className="font-mono-tech text-white">1 - 4</kbd>
                        </div>
                        <div className="flex justify-between">
                          <span>{tr("Полный экран 16:9", "Fullscreen 16:9")}</span>
                          <kbd className="font-mono-tech text-white">F</kbd>
                        </div>
                      </>
                    ) : isLightNovel ? (
                      <>
                        <div className="flex justify-between">
                          <span>{tr("След. эпизод / глава", "Next episode / ch.")}</span>
                          <kbd className="font-mono-tech text-white">→</kbd>
                        </div>
                        <div className="flex justify-between">
                          <span>{tr("Назад", "Back")}</span>
                          <kbd className="font-mono-tech text-white">←</kbd>
                        </div>
                        <div className="flex justify-between">
                          <span>{tr("Выбор ветки", "Pick choice")}</span>
                          <kbd className="font-mono-tech text-white">1 - 4</kbd>
                        </div>
                        <div className="flex justify-between">
                          <span>{tr("Полноэкранный режим", "Fullscreen")}</span>
                          <kbd className="font-mono-tech text-white">F</kbd>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex justify-between">
                          <span>{tr("Листание / след. глава", "Turn page / next ch.")}</span>
                          <kbd className="font-mono-tech text-white">← / → / Space</kbd>
                        </div>
                        <div className="flex justify-between">
                          <span>{tr("Полноэкранный режим", "Fullscreen")}</span>
                          <kbd className="font-mono-tech text-white">F</kbd>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

// ============================================================================
// 5. REPORT SCENE ISSUE / BROKEN BRANCH MODAL
// ============================================================================

export function ReportIssueModal({
  open,
  onOpenChange,
  nodeTitle,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  nodeTitle: string;
  onSubmit: (category: string, description: string) => Promise<void>;
}) {
  const { isEn, tr } = useStudioLocale();
  const [category, setCategory] = useState("broken_branch");
  const [description, setDescription] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) return;
    setSending(true);
    try {
      await onSubmit(category, description.trim());
      setSent(true);
      setDescription("");
      setTimeout(() => {
        setSent(false);
        onOpenChange(false);
      }, 1100);
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bug className="h-4 w-4 text-[var(--koma-accent)]" />
            {tr("Сообщить о проблеме в сцене", "Report Scene Issue")}
          </DialogTitle>
          <DialogDescription>
            {isEn ? (
              <>
                Scene: <strong>{nodeTitle}</strong>. Your report is sent directly
                to the creator&apos;s dashboard.
              </>
            ) : (
              <>
                Сцена: <strong>{nodeTitle}</strong>. Отчёт сразу сохранится в
                кабинете автора.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {sent ? (
          <div className="py-6 text-center text-xs text-emerald-400 flex flex-col items-center gap-2">
            <Check className="h-6 w-6" />
            <span>
              {tr(
                "Спасибо! Сообщение отправлено автору произведения.",
                "Thank you! Issue report sent to the creator.",
              )}
            </span>
          </div>
        ) : (
          <form onSubmit={handleSend} className="mt-3 space-y-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">
                {tr("Тип ошибки", "Issue Type")}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-2 text-xs"
              >
                <option value="broken_branch">
                  {tr("Битая развилка / тупик", "Broken branch / dead end")}
                </option>
                <option value="typo">
                  {tr(
                    "Опечатка или съехавший текст",
                    "Typo or overlapping text",
                  )}
                </option>
                <option value="missing_image">
                  {tr(
                    "Проблема с картинкой или звуком",
                    "Missing image or audio issue",
                  )}
                </option>
              </select>
            </div>

            <div>
              <label className="block font-semibold mb-1">
                {tr("Что пошло не так?", "What went wrong?")}
              </label>
              <textarea
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={tr(
                  "Коротко опишите ошибку...",
                  "Briefly describe the issue...",
                )}
                className="w-full border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-2 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onOpenChange(false)}
              >
                {tr("Отмена", "Cancel")}
              </Button>
              <Button type="submit" variant="plate" size="sm" disabled={sending}>
                {sending
                  ? tr("Отправка...", "Sending...")
                  : tr("Отправить репорт", "Send Report")}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
