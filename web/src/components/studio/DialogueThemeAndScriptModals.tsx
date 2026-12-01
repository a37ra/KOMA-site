import { useMemo, useState } from "react";
import {
  FileText,
  Palette,
  Sparkles,
  Trash2,
  Type,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import {
  DEFAULT_BUBBLE_STYLE,
  DEFAULT_DIALOGUE_THEME,
  formatEmotionLabel,
  MAX_SPRITES_PER_SCENE,
  pickContrastingInk,
  STANDARD_EMOTIONS,
  StyledNovelDialogueBox,
  StyledSpeechBubbleContent,
} from "@/lib/stageRenderer";
import { useStudioLocale } from "@/lib/studioI18n";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import type {
  BubblePreset,
  BubbleShape,
  BubbleStyle,
  BubbleTailSide,
  CharacterDef,
  DialogueBoxTheme,
  DialogueStyle,
  Layer,
} from "@/types/koma";

const SPEAKER_SWATCHES = [
  "#f8fafc",
  "#38bdf8",
  "#f472b6",
  "#fbbf24",
  "#34d399",
  "#a78bfa",
  "#fb7185",
  "#fb923c",
];

// ============================================================================
// 1. GLOBAL DIALOGUE WINDOW THEME, CUSTOM FONT & BUBBLE PRESETS MODAL
// ============================================================================

export function DialogueStyleStudioModal({
  open,
  onOpenChange,
  dialogueTheme,
  bubblePresets,
  onChangeTheme,
  onChangePresets,
  onUploadFramePng,
  onUploadCustomFont,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  dialogueTheme?: DialogueBoxTheme;
  bubblePresets: BubblePreset[];
  onChangeTheme: (next: DialogueBoxTheme | undefined) => void;
  onChangePresets: (next: BubblePreset[]) => void;
  onUploadFramePng?: (file: File) => Promise<string | undefined>;
  onUploadCustomFont?: (
    file: File,
  ) => Promise<{ url: string; name: string } | undefined>;
}) {
  const { tr, isEn } = useStudioLocale();
  const [tab, setTab] = useState<"novel" | "bubbles">("novel");
  const [uploadingFrame, setUploadingFrame] = useState(false);
  const [uploadingFont, setUploadingFont] = useState(false);

  const [draftBubble, setDraftBubble] = useState<BubbleStyle>(
    DEFAULT_BUBBLE_STYLE,
  );
  const [presetName, setPresetName] = useState(() =>
    isEn ? "Classic Bubble" : "Классическое облачко",
  );

  const theme: DialogueBoxTheme = {
    ...DEFAULT_DIALOGUE_THEME,
    ...(dialogueTheme ?? {}),
  };

  const patchTheme = (patch: Partial<DialogueBoxTheme>) => {
    onChangeTheme({ ...theme, ...patch });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-[var(--koma-accent)]" />
            {tr(
              "Стиль окна реплик, свой шрифт и пресеты облачков",
              "Dialogue Box Style, Custom Font & Bubble Presets",
            )}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Единое оформление диалогового окна новеллы, загрузка собственного шрифта (.TTF / .OTF / .WOFF2) и авторские пресеты бабблов.",
              "Configure your novel dialogue box, upload your own font (.TTF / .OTF / .WOFF2), and save reusable comic speech bubble presets.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-1 font-semibold">
            <button
              type="button"
              onClick={() => setTab("novel")}
              className={`rounded-md py-1.5 cursor-pointer ${
                tab === "novel"
                  ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              {tr("Окно визуальной новеллы", "Visual Novel Window")}
            </button>
            <button
              type="button"
              onClick={() => setTab("bubbles")}
              className={`rounded-md py-1.5 cursor-pointer ${
                tab === "bubbles"
                  ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              {tr("Пресеты облачков", "Bubble Presets")} ({bubblePresets.length})
            </button>
          </div>

          {tab === "novel" ? (
            <div className="space-y-4">
              {/* Real-Time Stage Preview */}
              <div className="relative h-44 w-full overflow-hidden rounded-xl border border-[var(--koma-border-strong)] bg-gradient-to-br from-[#132338] via-[#0c1422] to-[#231426] p-3">
                <div className="text-[10px] font-mono-tech uppercase tracking-wider text-white/45">
                  {tr("Предпросмотр в реальном времени", "Real-Time Preview")}
                </div>
                <StyledNovelDialogueBox
                  compactPreview
                  speaker={tr("Сиори", "Shiori")}
                  text={tr(
                    "В стоячей воде отражаются созвездия, хотя над городом искусственный полдень.",
                    "Constellations shimmer in the still water even under the artificial noon sky.",
                  )}
                  stepLabel="2 / 4"
                  theme={theme}
                />
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                    {tr("Тип подложки", "Backdrop")}
                  </span>
                  <select
                    value={theme.bgType}
                    onChange={(e) => patchTheme({ bgType: e.target.value })}
                    className="h-8 w-full rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2"
                  >
                    <option value="glass">{tr("Стекло с блюром", "Frosted Glass")}</option>
                    <option value="solid">{tr("Сплошной цвет", "Solid Color")}</option>
                    <option value="gradient">{tr("Градиент", "Gradient")}</option>
                    <option value="imageFrame">{tr("Своя PNG-рамка", "Custom PNG Frame")}</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                    {tr("Шрифт текста", "Font Family")}
                  </span>
                  <select
                    value={theme.fontFamily}
                    onChange={(e) => patchTheme({ fontFamily: e.target.value })}
                    className="h-8 w-full rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2"
                  >
                    <option value="sans">{tr("Современный (Sans)", "Modern (Sans)")}</option>
                    <option value="serif">{tr("Книжный (Serif)", "Book (Serif)")}</option>
                    <option value="display">{tr("Акцентный (Display)", "Display")}</option>
                    <option value="mono">{tr("Терминал (Mono)", "Monospace")}</option>
                    <option value="custom">
                      {theme.customFontName
                        ? `★ ${theme.customFontName}`
                        : tr("★ Свой шрифт (.TTF/.WOFF2)", "★ Custom Font")}
                    </option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                    {tr("Плашка имени", "Nameplate Pos")}
                  </span>
                  <select
                    value={theme.nameplatePos}
                    onChange={(e) =>
                      patchTheme({ nameplatePos: e.target.value })
                    }
                    className="h-8 w-full rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2"
                  >
                    <option value="left">{tr("Слева", "Left")}</option>
                    <option value="center">{tr("По центру", "Center")}</option>
                    <option value="right">{tr("Справа", "Right")}</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                    {tr("Кегль", "Size")}: {theme.fontSize ?? 17}px
                  </span>
                  <input
                    type="range"
                    min={14}
                    max={24}
                    value={theme.fontSize ?? 17}
                    onChange={(e) =>
                      patchTheme({ fontSize: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--koma-accent)]"
                  />
                </label>
              </div>

              {/* Author Custom Font Upload Bar (.ttf / .otf / .woff / .woff2) */}
              {onUploadCustomFont && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--koma-border-strong)] bg-[var(--koma-bg)] p-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <Type className="h-4 w-4 text-[var(--koma-accent)] shrink-0" />
                    <div className="truncate text-[11px]">
                      {theme.customFontUrl ? (
                        <span>
                          {tr("Загружен шрифт:", "Active custom font:")}{" "}
                          <strong className="text-[var(--koma-accent)]">
                            {theme.customFontName || "CustomFont"}
                          </strong>
                        </span>
                      ) : (
                        <span className="text-[var(--koma-text-muted)]">
                          {tr(
                            "Свой шрифт для этой новеллы (.TTF, .OTF, .WOFF, .WOFF2)",
                            "Upload custom font for this novel (.TTF, .OTF, .WOFF, .WOFF2)",
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {theme.customFontUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          patchTheme({
                            fontFamily: "sans",
                            customFontUrl: undefined,
                            customFontName: undefined,
                          })
                        }
                        className="text-[10px] text-rose-400 hover:underline cursor-pointer"
                      >
                        {tr("Убрать", "Remove")}
                      </button>
                    )}
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--koma-accent)] hover:border-[var(--koma-accent)]">
                      <Upload className="h-3 w-3" />
                      <span>
                        {uploadingFont
                          ? tr("Загрузка...", "Uploading...")
                          : tr("Загрузить шрифт", "Upload Font")}
                      </span>
                      <input
                        type="file"
                        accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          if (!f) return;
                          setUploadingFont(true);
                          try {
                            const res = await onUploadCustomFont(f);
                            if (res) {
                              patchTheme({
                                fontFamily: "custom",
                                customFontUrl: res.url,
                                customFontName: res.name,
                              });
                            }
                          } finally {
                            setUploadingFont(false);
                          }
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              )}

              {theme.bgType === "imageFrame" && onUploadFramePng && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--koma-border-strong)] bg-[var(--koma-bg)] p-2.5">
                  <span className="truncate text-[11px] text-[var(--koma-text-muted)]">
                    {theme.frameImageUrl
                      ? `${tr("Рамка загружена:", "Frame uploaded:")} ${theme.frameImageUrl}`
                      : tr(
                          "Загрузите прозрачную PNG-рамку диалогового окна",
                          "Upload transparent PNG dialogue box frame",
                        )}
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded bg-[var(--koma-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--koma-accent)] border border-[var(--koma-border)]">
                    <Upload className="h-3 w-3" />
                    <span>{uploadingFrame ? "..." : tr("PNG-рамка", "PNG Frame")}</span>
                    <input
                      type="file"
                      accept="image/png,image/webp"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (!f) return;
                        setUploadingFrame(true);
                        try {
                          const url = await onUploadFramePng(f);
                          if (url) patchTheme({ frameImageUrl: url });
                        } finally {
                          setUploadingFrame(false);
                        }
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="flex items-center justify-between gap-2 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5">
                  <span>{tr("Фон окна", "Box Fill")}</span>
                  <input
                    type="color"
                    value={
                      theme.bgColor.startsWith("#") ? theme.bgColor : "#090d14"
                    }
                    onChange={(e) => patchTheme({ bgColor: e.target.value })}
                    className="h-6 w-8 cursor-pointer bg-transparent"
                  />
                </label>

                {theme.bgType === "gradient" && (
                  <label className="flex items-center justify-between gap-2 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5">
                    <span>{tr("Градиент 2", "End Color")}</span>
                    <input
                      type="color"
                      value={theme.bgColorEnd || "#1d283a"}
                      onChange={(e) =>
                        patchTheme({ bgColorEnd: e.target.value })
                      }
                      className="h-6 w-8 cursor-pointer bg-transparent"
                    />
                  </label>
                )}

                <label className="flex items-center justify-between gap-2 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5">
                  <span>{tr("Текст", "Text")}</span>
                  <input
                    type="color"
                    value={
                      theme.textColor.startsWith("#")
                        ? theme.textColor
                        : "#f8fafc"
                    }
                    onChange={(e) => patchTheme({ textColor: e.target.value })}
                    className="h-6 w-8 cursor-pointer bg-transparent"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5">
                  <span>{tr("Граница", "Border")}</span>
                  <input
                    type="color"
                    value={
                      theme.borderColor.startsWith("#")
                        ? theme.borderColor
                        : "#475569"
                    }
                    onChange={(e) =>
                      patchTheme({ borderColor: e.target.value })
                    }
                    className="h-6 w-8 cursor-pointer bg-transparent"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5">
                  <span title={tr("Цвет по умолчанию (если у персонажа не задан свой цвет)", "Default badge color when character has no custom color")}>
                    {tr("Плашка общ.", "Default Badge")}
                  </span>
                  <input
                    type="color"
                    value={
                      theme.nameplateBg.startsWith("#")
                        ? theme.nameplateBg
                        : "#f8fafc"
                    }
                    onChange={(e) =>
                      patchTheme({ nameplateBg: e.target.value })
                    }
                    className="h-6 w-8 cursor-pointer bg-transparent"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--koma-text-muted)]">
                    {tr("Непрозрачность", "Opacity")}: {Math.round(theme.bgOpacity * 100)}%
                  </span>
                  <input
                    type="range"
                    min={25}
                    max={100}
                    step={5}
                    value={Math.round(theme.bgOpacity * 100)}
                    onChange={(e) =>
                      patchTheme({ bgOpacity: Number(e.target.value) / 100 })
                    }
                    className="w-full accent-[var(--koma-accent)]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--koma-text-muted)]">
                    {tr("Толщина рамки", "Border")}: {theme.borderWidth}px
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={6}
                    value={theme.borderWidth}
                    onChange={(e) =>
                      patchTheme({ borderWidth: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--koma-accent)]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--koma-text-muted)]">
                    {tr("Скругление", "Radius")}: {theme.borderRadius}px
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={28}
                    value={theme.borderRadius}
                    onChange={(e) =>
                      patchTheme({ borderRadius: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--koma-accent)]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-[var(--koma-text-muted)]">
                    {tr("Отступ снизу", "Bottom Offset")}: {theme.bottomOffset}px
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={56}
                    step={4}
                    value={theme.bottomOffset}
                    onChange={(e) =>
                      patchTheme({ bottomOffset: Number(e.target.value) })
                    }
                    className="w-full accent-[var(--koma-accent)]"
                  />
                </label>
              </div>

              <div className="flex justify-between pt-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onChangeTheme(undefined)}
                >
                  {tr("Сбросить к стандарту", "Reset to Default")}
                </Button>
                <Button
                  size="sm"
                  variant="plate"
                  onClick={() => onOpenChange(false)}
                >
                  {tr("Готово", "Done")}
                </Button>
              </div>
            </div>
          ) : (
            /* Tab 2: Speech Bubble Designer & Project Presets */
            <div className="space-y-4">
              <div className="flex h-44 items-center justify-center rounded-xl border border-[var(--koma-border-strong)] bg-gradient-to-br from-[#16202e] to-[#0a0f18] p-5">
                <StyledSpeechBubbleContent
                  speaker={tr("Герой", "Hero")}
                  text={tr(
                    "Берегись! Этот кабель всё ещё под напряжением!",
                    "Watch out! That cable is still live!",
                  )}
                  dialogueStyle="speechBubble"
                  bubbleStyle={draftBubble}
                  customFontUrl={theme.customFontUrl}
                />
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                    {tr("Форма облачка", "Bubble Shape")}
                  </span>
                  <select
                    value={draftBubble.shape}
                    onChange={(e) =>
                      setDraftBubble({
                        ...draftBubble,
                        shape: e.target.value as BubbleShape,
                      })
                    }
                    className="h-8 w-full rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2"
                  >
                    <option value="oval">{tr("Овал (классика)", "Oval (Classic)")}</option>
                    <option value="roundedRect">{tr("Прямоугольник", "Rounded Box")}</option>
                    <option value="thought">{tr("Облако мыслей", "Thought Cloud")}</option>
                    <option value="shout">{tr("Крик с шипами (взрыв)", "Spiky Shout Burst")}</option>
                    <option value="frameless">{tr("Без рамки", "Frameless")}</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                    {tr("Положение хвостика", "Tail Side")}
                  </span>
                  <select
                    value={draftBubble.tailSide}
                    onChange={(e) =>
                      setDraftBubble({
                        ...draftBubble,
                        tailSide: e.target.value as BubbleTailSide,
                      })
                    }
                    className="h-8 w-full rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2"
                  >
                    <option value="bottom">{tr("Снизу", "Bottom")}</option>
                    <option value="top">{tr("Сверху", "Top")}</option>
                    <option value="left">{tr("Слева", "Left")}</option>
                    <option value="right">{tr("Справа", "Right")}</option>
                    <option value="none">{tr("Без хвостика", "No Tail")}</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-[var(--koma-text-muted)]">
                    {tr("Наклон хвостика", "Tail Angle")}: {draftBubble.tailAngle}°
                  </span>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    value={draftBubble.tailAngle}
                    onChange={(e) =>
                      setDraftBubble({
                        ...draftBubble,
                        tailAngle: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[var(--koma-accent)]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="flex items-center justify-between gap-2 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5">
                  <span>{tr("Заливка", "Fill")}</span>
                  <input
                    type="color"
                    value={draftBubble.fillColor}
                    onChange={(e) =>
                      setDraftBubble({
                        ...draftBubble,
                        fillColor: e.target.value,
                      })
                    }
                    className="h-6 w-8 cursor-pointer bg-transparent"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5">
                  <span>{tr("Обводка", "Stroke")}</span>
                  <input
                    type="color"
                    value={draftBubble.strokeColor}
                    onChange={(e) =>
                      setDraftBubble({
                        ...draftBubble,
                        strokeColor: e.target.value,
                      })
                    }
                    className="h-6 w-8 cursor-pointer bg-transparent"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5">
                  <span>{tr("Текст", "Text")}</span>
                  <input
                    type="color"
                    value={draftBubble.textColor}
                    onChange={(e) =>
                      setDraftBubble({
                        ...draftBubble,
                        textColor: e.target.value,
                      })
                    }
                    className="h-6 w-8 cursor-pointer bg-transparent"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5 cursor-pointer">
                  <span>{tr("Тень", "Shadow")}</span>
                  <input
                    type="checkbox"
                    checked={draftBubble.shadow}
                    onChange={(e) =>
                      setDraftBubble({
                        ...draftBubble,
                        shadow: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-[var(--koma-accent)]"
                  />
                </label>
              </div>

              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder={tr(
                    "Название пресета (напр. Крик злодея)...",
                    "Preset name (e.g. Villain Shout)...",
                  )}
                  className="h-9 flex-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3"
                />
                <Button
                  size="sm"
                  variant="plate"
                  onClick={() => {
                    const clean =
                      presetName.trim() || tr("Пресет облачка", "Bubble Preset");
                    const next: BubblePreset = {
                      id: `bp-${Math.random().toString(36).slice(2, 7)}`,
                      name: clean,
                      style: structuredClone(draftBubble),
                    };
                    onChangePresets([...bubblePresets, next]);
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {tr("Сохранить как пресет проекта", "Save Project Preset")}
                </Button>
              </div>

              {bubblePresets.length > 0 && (
                <div className="space-y-1.5 border-t border-[var(--koma-border)] pt-3">
                  <div className="text-[11px] font-bold text-[var(--koma-text-muted)]">
                    {tr(
                      "Сохранённые пресеты проекта:",
                      "Saved Project Presets:",
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {bubblePresets.map((bp) => (
                      <div
                        key={bp.id}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] px-2.5 py-1"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setDraftBubble(structuredClone(bp.style))
                          }
                          className="font-semibold hover:text-[var(--koma-accent)] cursor-pointer"
                        >
                          {bp.name}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onChangePresets(
                              bubblePresets.filter((x) => x.id !== bp.id),
                            )
                          }
                          className="text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// 2. FAST SCRIPT-TO-DIALOGUE PARSER MODAL ("Вставить диалог списком")
// ============================================================================

export function BatchDialogueImportModal({
  open,
  onOpenChange,
  defaultStyle,
  onImportLayers,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  defaultStyle: DialogueStyle;
  onImportLayers: (newLayers: Layer[], replaceExisting: boolean) => void;
}) {
  const { tr } = useStudioLocale();
  const [scriptText, setScriptText] = useState("");
  const [replaceExisting, setReplaceExisting] = useState(true);

  const parsedLines = useMemo(() => {
    return scriptText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line, idx) => {
        const m = line.match(/^([^:]{1,40}?)(?:\s*\[([^\]]+)\])?\s*:\s*(.+)$/);
        if (m) {
          return {
            speaker: m[1].trim(),
            emotion: m[2]?.trim() || undefined,
            text: m[3].trim(),
            idx,
          };
        }
        return {
          speaker: undefined,
          emotion: undefined,
          text: line,
          idx,
        };
      });
  }, [scriptText]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[var(--koma-accent)]" />
            {tr("Быстрый ввод диалога списком", "Batch Script Import")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Каждая строка станет отдельной репликой. Формат: Имя: реплика или Имя [Улыбка]: реплика. Строки без двоеточия станут авторским нарративом.",
              "Each line becomes a dialogue step. Format: Name: line or Name [Smile]: line. Lines without a colon become narration.",
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          <textarea
            rows={8}
            value={scriptText}
            onChange={(e) => setScriptText(e.target.value)}
            placeholder={tr(
              "Сиори [Улыбка]: Посмотри на воду у старой опоры.\nСмотритель: Там отражаются ночные созвездия...\nВетер тихо качнул провода над куполом.",
              "Shiori [Улыбка]: Look at the water near the old pillar.\nKeeper: Night constellations are reflected there...\nA quiet wind swayed the cables overhead.",
            )}
            className="w-full rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] p-3 font-sans text-xs leading-relaxed focus:border-[var(--koma-accent)] focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
              />
              <span>
                {tr(
                  "Заменить текущие реплики этой сцены",
                  "Replace existing lines in this scene",
                )}
              </span>
            </label>

            <span className="font-mono-tech text-[11px] text-[var(--koma-accent-soft)]">
              {tr("Распознано реплик:", "Parsed lines:")} {parsedLines.length}
            </span>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              {tr("Отмена", "Cancel")}
            </Button>
            <Button
              size="sm"
              variant="plate"
              disabled={parsedLines.length === 0}
              onClick={() => {
                const built: Layer[] = parsedLines.map((item, i) => ({
                  id: `dlg-${Date.now().toString(36)}-${i}`,
                  zIndex: 2 + i,
                  content: {
                    type: "dialogue",
                    speaker: item.speaker,
                    speakerEmotion: item.emotion,
                    text: item.text,
                    style: item.speaker
                      ? defaultStyle
                      : defaultStyle === "novelBox"
                        ? "novelBox"
                        : "narrationBox",
                    anchorX: 0.5,
                    anchorY:
                      defaultStyle === "novelBox"
                        ? 0.84
                        : Math.min(0.85, 0.22 + (i % 3) * 0.24),
                    typingSpeedCps: 48,
                  },
                }));
                onImportLayers(built, replaceExisting);
                setScriptText("");
                onOpenChange(false);
              }}
            >
              {tr("Нарезать на реплики", "Import Lines")} ({parsedLines.length})
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// 3. CHARACTER CARDS, NAMEPLATE COLOR & EMOTION SPRITE-SHEET SIDEBAR SECTION
// ============================================================================

export function CharacterRosterSidebarSection({
  characters,
  currentSceneSpriteCount = 0,
  onChangeCharacters,
  onUploadEmotionPng,
  onSpawnCharacterIntoScene,
}: {
  characters: CharacterDef[];
  currentSceneSpriteCount?: number;
  onChangeCharacters: (next: CharacterDef[]) => void;
  onUploadEmotionPng?: (file: File) => Promise<string | undefined>;
  onSpawnCharacterIntoScene?: (charDef: CharacterDef, emotion?: string) => void;
}) {
  const { tr, locale } = useStudioLocale();
  const [newName, setNewName] = useState("");
  const [expandedCharId, setExpandedCharId] = useState<string | null>(null);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const spriteLimitReached = currentSceneSpriteCount >= MAX_SPRITES_PER_SCENE;

  return (
    <div className="p-3.5 space-y-2.5 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--koma-text-muted)]">
          <Users className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
          <span>
            {tr("Персонажи и эмоции", "Characters & Emotions")} ({characters.length})
          </span>
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
        {tr(
          "У каждого героя — свой цвет плашки имени в диалогах и набор PNG-эмоций для смены в 1 клик.",
          "Each character gets their own nameplate badge color and 1-click emotion PNG sprites.",
        )}
      </p>

      <div className="space-y-2">
        {characters.map((ch) => {
          const isExpanded = expandedCharId === ch.id;
          const emotionCount = Object.keys(ch.emotions ?? {}).length;
          const firstThumb = Object.values(ch.emotions ?? {})[0];
          const badgeHex = ch.color || "#38bdf8";

          const patchChar = (patch: Partial<CharacterDef>) => {
            onChangeCharacters(
              characters.map((c) => (c.id === ch.id ? { ...c, ...patch } : c)),
            );
          };

          return (
            <div
              key={ch.id}
              className="rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-2 space-y-2"
            >
              <div className="flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() => setExpandedCharId(isExpanded ? null : ch.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                >
                  {firstThumb ? (
                    <img
                      src={firstThumb}
                      alt={ch.name}
                      className="h-7 w-7 shrink-0 rounded object-cover bg-black/40 border border-white/15"
                    />
                  ) : (
                    <span
                      style={{ backgroundColor: badgeHex }}
                      className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/25"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        style={{
                          backgroundColor: badgeHex,
                          color: pickContrastingInk(badgeHex),
                        }}
                        className="truncate rounded px-1.5 py-0.2 font-graphic text-[10px] font-bold uppercase tracking-wider"
                      >
                        {ch.name}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] text-[var(--koma-text-muted)]">
                      {tr("Эмоций", "Emotions")}: {emotionCount} ·{" "}
                      {isExpanded
                        ? tr("Свернуть", "Collapse")
                        : tr("Цвет и эмоции", "Color & Emotions")}
                    </div>
                  </div>
                </button>

                {onSpawnCharacterIntoScene && firstThumb && (
                  <button
                    type="button"
                    disabled={spriteLimitReached}
                    onClick={() => onSpawnCharacterIntoScene(ch)}
                    title={
                      spriteLimitReached
                        ? tr("Лимит 20 спрайтов на сцену", "Max 20 sprites per scene")
                        : tr("Поставить персонажа на текущую сцену", "Add character to scene")
                    }
                    className="rounded border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2 py-1 text-[10px] font-bold text-[var(--koma-accent)] hover:border-[var(--koma-accent)] disabled:opacity-40 cursor-pointer"
                  >
                    {tr("+ В сцену", "+ Stage")}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    onChangeCharacters(
                      characters.filter((x) => x.id !== ch.id),
                    )
                  }
                  className="p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>

              {isExpanded && (
                <div className="space-y-2 border-t border-[var(--koma-border)] pt-2">
                  {/* Personal Character Nameplate Color Picker */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[10px] text-[var(--koma-text-muted)]">
                      {tr("Цвет плашки имени:", "Nameplate color:")}
                    </span>
                    <div className="flex items-center gap-1">
                      {SPEAKER_SWATCHES.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => patchChar({ color: hex })}
                          style={{ backgroundColor: hex }}
                          className={`h-3.5 w-3.5 rounded-full border cursor-pointer ${
                            badgeHex.toLowerCase() === hex.toLowerCase()
                              ? "ring-2 ring-[var(--koma-accent)] border-white"
                              : "border-white/25"
                          }`}
                        />
                      ))}
                      <input
                        type="color"
                        value={badgeHex.startsWith("#") ? badgeHex : "#38bdf8"}
                        onChange={(e) => patchChar({ color: e.target.value })}
                        title={tr("Выбрать любой свой оттенок плашки", "Pick custom color")}
                        className="h-5 w-6 cursor-pointer bg-transparent"
                      />
                    </div>
                  </div>

                  {/* Emotion Sprite Slots */}
                  <div className="grid grid-cols-2 gap-1.5">
                    {STANDARD_EMOTIONS.map((emo) => {
                      const imgUrl = ch.emotions?.[emo];
                      const uKey = `${ch.id}:${emo}`;
                      return (
                        <div
                          key={emo}
                          className="flex items-center justify-between gap-1 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-1.5 py-1 text-[10px]"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            {imgUrl && (
                              <img
                                src={imgUrl}
                                alt={emo}
                                className="h-5 w-5 shrink-0 rounded object-cover bg-black/30"
                              />
                            )}
                            <span className="truncate font-medium">
                              {formatEmotionLabel(emo, locale)}
                            </span>
                          </div>

                          {onUploadEmotionPng && (
                            <label className="shrink-0 cursor-pointer font-bold text-[var(--koma-accent)] hover:underline">
                              <span>
                                {uploadingKey === uKey
                                  ? "..."
                                  : imgUrl
                                    ? tr("Зам.", "Swap")
                                    : "+PNG"}
                              </span>
                              <input
                                type="file"
                                accept="image/png,image/webp,image/jpeg"
                                onChange={async (e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = "";
                                  if (!f) return;
                                  setUploadingKey(uKey);
                                  try {
                                    const url = await onUploadEmotionPng(f);
                                    if (url) {
                                      patchChar({
                                        emotions: {
                                          ...(ch.emotions ?? {}),
                                          [emo]: url,
                                        },
                                      });
                                    }
                                  } finally {
                                    setUploadingKey(null);
                                  }
                                }}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const clean = newName.trim();
          if (!clean) return;
          if (
            characters.some(
              (c) => c.name.trim().toLowerCase() === clean.toLowerCase(),
            )
          ) {
            setNewName("");
            return;
          }
          const next: CharacterDef = {
            id: `char-${Math.random().toString(36).slice(2, 7)}`,
            name: clean,
            color:
              SPEAKER_SWATCHES[(characters.length + 1) % SPEAKER_SWATCHES.length],
            emotions: {},
          };
          onChangeCharacters([...characters, next]);
          setExpandedCharId(next.id);
          setNewName("");
        }}
        className="flex gap-1"
      >
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder={tr(
            "Новый персонаж (напр. Сиори)...",
            "New character (e.g. Shiori)...",
          )}
          className="min-w-0 flex-1 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 py-1.5 text-xs"
        />
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          title={tr("Добавить карточку героя", "Add character card")}
        >
          <UserPlus className="h-3.5 w-3.5" />
        </Button>
      </form>
    </div>
  );
}
