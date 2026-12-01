import { useState } from "react";
import {
  Bug,
  Check,
  GitBranch,
  History,
  Lock,
  Play,
  Save,
  Sliders,
  Trash2,
  Volume2,
  VolumeX,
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
  type PageFitMode,
} from "@/store/readerSettingsStore";
import type {
  BranchMapSnapshot,
  DialogueLogEntry,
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
                    {tr("Выбор", "Choice")}: {entry.choiceLabel}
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
                      {node.isVisited ? (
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
// 4. READER GEOMETRY, AUDIO & VISUAL COMFORT MODAL
// ============================================================================

export function ReaderSettingsModal({
  open,
  onOpenChange,
  allowAudio = true,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  allowAudio?: boolean;
}) {
  const { tr } = useStudioLocale();
  const settings = useReaderSettingsStore();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-[var(--koma-accent)]" />
            {allowAudio
              ? tr("Настройки чтения и звука", "Reading & Audio Settings")
              : tr("Настройки экрана и чтения", "Display & Reading Settings")}
          </DialogTitle>
          <DialogDescription>
            {allowAudio
              ? tr(
                  "Подстройте направление листания, ширину полосы для больших мониторов, шрифт и громкость.",
                  "Customize page direction, strip width for large monitors, dialogue text size, and volume.",
                )
              : tr(
                  "Подстройте направление листания, ширину полосы для больших мониторов и размер шрифта.",
                  "Customize page direction, strip width for large monitors, and text size.",
                )}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-3 space-y-4 text-xs">
          <div>
            <label className="block font-semibold mb-1.5">
              {tr(
                "Стиль и направление чтения манги / комикса",
                "Reading Direction & Mode",
              )}
            </label>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {(
                [
                  [
                    "ltr",
                    tr(
                      "Веб-манга (слева → направо)",
                      "Comic / Web Manga (Left → Right)",
                    ),
                    tr(
                      "Клик справа открывает следующую страницу",
                      "Tap right side for next page",
                    ),
                  ],
                  [
                    "rtl",
                    tr(
                      "Классическая манга (справа ← налево)",
                      "Traditional Manga (Right ← Left)",
                    ),
                    tr(
                      "Японский танкобон: следующая страница слева",
                      "Tankobon layout: tap left side for next page",
                    ),
                  ],
                  [
                    "scroll",
                    tr(
                      "Вебтун-лента (сверху ↓ вниз)",
                      "Webtoon Strip (Vertical ↓ Scroll)",
                    ),
                    tr(
                      "Бесшовный вертикальный скролл всех страниц",
                      "Continuous gapless vertical scroll",
                    ),
                  ],
                  [
                    "auto",
                    tr("По формату релиза", "Creator Default"),
                    tr(
                      "Исходная настройка автора произведения",
                      "Original format set by the creator",
                    ),
                  ],
                ] as [DirectionOverride, string, string][]
              ).map(([id, label, hint]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => settings.setDirectionOverride(id)}
                  className={`border px-2.5 py-2 text-left cursor-pointer transition-colors ${
                    settings.directionOverride === id
                      ? "border-[var(--koma-accent)] bg-[var(--koma-accent)] text-white"
                      : "border-[var(--koma-border)] bg-[var(--koma-bg)] hover:border-[var(--koma-accent)]"
                  }`}
                >
                  <div className="text-[11px] font-semibold">{label}</div>
                  <div
                    className={`mt-0.5 text-[10px] ${
                      settings.directionOverride === id
                        ? "text-white/85"
                        : "text-[var(--koma-text-muted)]"
                    }`}
                  >
                    {hint}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">
                {tr("Макс. ширина полосы (ПК)", "Max Strip Width (Desktop)")}
              </label>
              <select
                value={settings.maxStripWidth}
                onChange={(e) => settings.setMaxStripWidth(Number(e.target.value))}
                className="w-full border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5 text-xs"
              >
                <option value={680}>{tr("Узкая (680 px)", "Compact (680 px)")}</option>
                <option value={800}>{tr("Комфорт (800 px)", "Comfort (800 px)")}</option>
                <option value={980}>{tr("Широкая (980 px)", "Wide (980 px)")}</option>
                <option value={1280}>{tr("Киноэкран (1280 px)", "Cinema (1280 px)")}</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold mb-1">
                {tr("Подгонка кадра", "Page Fit")}
              </label>
              <select
                value={settings.pageFit}
                onChange={(e) => settings.setPageFit(e.target.value as PageFitMode)}
                className="w-full border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5 text-xs"
              >
                <option value="width">
                  {tr("По ширине колонки", "Fit to Column Width")}
                </option>
                <option value="height">
                  {tr("Вписать по высоте экрана", "Fit to Viewport Height")}
                </option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-semibold mb-1.5">
              {tr(
                `Размер текста реплик (${settings.fontSize} px)`,
                `Dialogue Font Size (${settings.fontSize} px)`,
              )}
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {[14, 16, 19, 22].map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => settings.setFontSize(sz)}
                  className={`border py-1.5 font-semibold cursor-pointer ${
                    settings.fontSize === sz
                      ? "border-[var(--koma-accent)] bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                      : "border-[var(--koma-border)] bg-[var(--koma-bg)]"
                  }`}
                >
                  {sz}px
                </button>
              ))}
            </div>
          </div>

          {allowAudio && (
            <div className="space-y-2.5 border-t border-[var(--koma-border)] pt-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  {tr("Звуковое сопровождение", "Audio & Soundtrack")}
                </span>
                <Button
                  size="sm"
                  variant={settings.isMuted ? "danger" : "outline"}
                  onClick={settings.toggleMute}
                >
                  {settings.isMuted ? (
                    <>
                      <VolumeX className="h-3.5 w-3.5" />
                      {tr("Без звука", "Muted")}
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5" />
                      {tr("Звук включён", "Audio On")}
                    </>
                  )}
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--koma-text-muted)]">
                    {tr(
                      `Эмбиент / Фоновая музыка: ${Math.round(settings.ambientVolume * 100)}%`,
                      `Ambient / BGM: ${Math.round(settings.ambientVolume * 100)}%`,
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
                    className="w-full accent-[var(--koma-accent)]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--koma-text-muted)]">
                    {tr(
                      `Звуковые эффекты: ${Math.round(settings.sfxVolume * 100)}%`,
                      `Sound Effects (SFX): ${Math.round(settings.sfxVolume * 100)}%`,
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
                    className="w-full accent-[var(--koma-accent)]"
                  />
                </label>
              </div>
            </div>
          )}

          <div className="space-y-2 border-t border-[var(--koma-border)] pt-3">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>
                {tr(
                  "Чистый чёрный фон (#000000 для OLED-экранов)",
                  "Pure black background (#000000 for OLED)",
                )}
              </span>
              <input
                type="checkbox"
                checked={settings.oledBlack}
                onChange={(e) => settings.setOledBlack(e.target.checked)}
                className="h-4 w-4 accent-[var(--koma-accent)]"
              />
            </label>

            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>
                {tr(
                  "Отключить плавные анимации (Reduced motion)",
                  "Reduce animations (Reduced motion)",
                )}
              </span>
              <input
                type="checkbox"
                checked={settings.reducedMotion}
                onChange={(e) => settings.setReducedMotion(e.target.checked)}
                className="h-4 w-4 accent-[var(--koma-accent)]"
              />
            </label>
          </div>

          <div className="border-t border-[var(--koma-border)] pt-2.5 text-[11px] text-[var(--koma-text-muted)]">
            {tr("Горячие клавиши на ПК: ", "Desktop shortcuts: ")}
            <strong>{tr("← / → / Пробел", "← / → / Space")}</strong> —{" "}
            {tr("листание, ", "advance, ")}
            <strong>1–4</strong> — {tr("выбор ответа, ", "pick choice, ")}
            <strong>F</strong> — {tr("полный экран.", "fullscreen.")}
          </div>
        </div>
      </DialogContent>
    </Dialog>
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
