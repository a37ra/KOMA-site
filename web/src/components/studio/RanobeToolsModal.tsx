import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  BookOpen,
  BookText,
  Check,
  Download,
  FileText,
  FileUp,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import {
  bulkCreateChapters,
  exportProjectBundle,
  saveChapterGraph,
  uploadMediaInstant,
} from "@/lib/api";
import {
  buildCleanBookZip,
  buildDocxBlob,
  buildEpubBlob,
  buildFb2Blob,
  buildFullBookPlainText,
  buildRanobeChapterStoryGraph,
  parseImportedManuscriptFile,
  runTypographerOnGraph,
  type ImportedChapterDraft,
} from "@/lib/ranobeBookTools";
import { downloadBlob } from "@/lib/zipArchive";
import { useStudioLocale } from "@/lib/studioI18n";
import type {
  ChapterSummary,
  GlossaryEntry,
  Layer,
  StoryGraph,
} from "@/types/koma";

export type RanobeModalTab = "export" | "import" | "typographer";

interface RanobeToolsModalProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initialTab?: RanobeModalTab;
  projectId: string;
  projectSlug: string;
  projectTitle: string;
  chapterSlug: string;
  chapterTitle: string;
  chaptersList: ChapterSummary[];
  graph: StoryGraph;
  glossary: GlossaryEntry[];
  onChangeGlossary: (next: GlossaryEntry[]) => void;
  onApplyGraph: (nextGraph: StoryGraph, notice: string) => void;
  onChaptersCreated: (firstCreatedSlug?: string) => Promise<void>;
}

export function RanobeToolsModal({
  open,
  onOpenChange,
  initialTab = "export",
  projectId,
  projectSlug,
  projectTitle,
  chapterTitle,
  chaptersList,
  graph,
  glossary,
  onChangeGlossary,
  onApplyGraph,
  onChaptersCreated,
}: RanobeToolsModalProps) {
  const { locale, tr } = useStudioLocale();
  const [tab, setTab] = useState<RanobeModalTab>(initialTab);
  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  // Volume filter for single-file .docx export ("all" or volume number)
  const [docxVolumeScope, setDocxVolumeScope] = useState<string>("all");

  // Import state
  const [importedFileName, setImportedFileName] = useState<string>("");
  const [importedDrafts, setImportedDrafts] = useState<ImportedChapterDraft[]>(
    [],
  );
  const [importDragActive, setImportDragActive] = useState(false);

  // Glossary quick add state
  const [newTerm, setNewTerm] = useState("");
  const [newCategory, setNewCategory] = useState("Термин");
  const [newDesc, setNewDesc] = useState("");

  const availableVolumes = useMemo(() => {
    const vols = new Set<number>();
    for (const ch of chaptersList) {
      vols.add(ch.volumeNumber ?? 1);
    }
    return Array.from(vols).sort((a, b) => a - b);
  }, [chaptersList]);

  const safeBookName = useMemo(
    () =>
      (projectTitle || projectSlug)
        .replace(/[\\/:*?"<>|]+/g, "")
        .replace(/\s+/g, "_")
        .slice(0, 60) || projectSlug,
    [projectTitle, projectSlug],
  );

  const runExport = async (
    kind: "zip" | "docx" | "epub" | "fb2" | "txt",
  ) => {
    setBusyAction(kind);
    setStatusMsg(null);
    try {
      const bundle = await exportProjectBundle(projectSlug);
      // Merge current unsaved graph glossary into current chapter if needed
      if (bundle.chapters.length === 0) {
        setStatusMsg({
          kind: "err",
          text: tr("В книге пока нет глав для экспорта.", "No chapters to export yet."),
        });
        return;
      }

      if (kind === "zip") {
        const blob = await buildCleanBookZip(bundle);
        downloadBlob(`${safeBookName}_book.zip`, blob);
      } else if (kind === "docx") {
        const targetChapters =
          docxVolumeScope === "all"
            ? bundle.chapters
            : bundle.chapters.filter(
                (c) => String(c.volumeNumber ?? 1) === docxVolumeScope,
              );
        const docTitle =
          docxVolumeScope === "all"
            ? bundle.project.title
            : `${bundle.project.title} — ${tr(`Том ${docxVolumeScope}`, `Volume ${docxVolumeScope}`)}`;
        const blob = buildDocxBlob(
          docTitle,
          bundle.project.authorName,
          targetChapters.length > 0 ? targetChapters : bundle.chapters,
        );
        const suffix =
          docxVolumeScope === "all" ? "" : `_Vol${docxVolumeScope}`;
        downloadBlob(`${safeBookName}${suffix}.docx`, blob);
      } else if (kind === "epub") {
        const blob = await buildEpubBlob(bundle);
        downloadBlob(`${safeBookName}.epub`, blob);
      } else if (kind === "fb2") {
        const blob = await buildFb2Blob(bundle);
        downloadBlob(`${safeBookName}.fb2`, blob);
      } else {
        const txt = buildFullBookPlainText(bundle);
        downloadBlob(
          `${safeBookName}.txt`,
          new Blob([txt], { type: "text/plain;charset=utf-8" }),
        );
      }

      setStatusMsg({
        kind: "ok",
        text: tr("Файл успешно собран и скачан!", "File built and downloaded!"),
      });
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : tr("Ошибка сборки экспорта.", "Export failed."),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePickImportFile = async (file: File) => {
    setBusyAction("parse");
    setStatusMsg(null);
    try {
      const parsed = await parseImportedManuscriptFile(file);
      setImportedFileName(file.name);
      setImportedDrafts(parsed.chapters);
      setStatusMsg({
        kind: "ok",
        text: tr(
          `Файл прочитан: найдено глав — ${parsed.chapters.length}. Проверьте названия и выберите действие ниже.`,
          `Parsed file: ${parsed.chapters.length} chapter(s) detected. Review titles and choose an action below.`,
        ),
      });
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : tr("Не удалось прочитать файл.", "Failed to parse file."),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const uploadDraftImagesAsLayers = async (
    files: File[],
    startZ: number,
  ): Promise<Layer[]> => {
    const out: Layer[] = [];
    for (let i = 0; i < files.length; i++) {
      try {
        const ev = await uploadMediaInstant(files[i], {
          projectId,
          maxTileHeight: 1600,
        });
        if (ev.manifest) {
          const m = ev.manifest;
          out.push({
            id: `imp-img-${m.assetId.slice(0, 6)}-${i}`,
            zIndex: startZ + i,
            content: {
              type: "tiledImage",
              assetId: m.assetId,
              totalWidth: m.totalWidth,
              totalHeight: m.totalHeight,
              tiles: m.tiles,
              parallaxFactor: 0,
              objectFit: "contain",
            },
          });
        }
      } catch {
        // skip unsupported embedded image
      }
    }
    return out;
  };

  const handleImportIntoCurrentChapter = async () => {
    if (importedDrafts.length === 0) return;
    setBusyAction("import-current");
    setStatusMsg(null);
    try {
      const allParas = importedDrafts.flatMap((d) => d.paragraphs);
      const allImages = importedDrafts.flatMap((d) => d.images);
      const imgLayers = await uploadDraftImagesAsLayers(allImages, 2);
      const nextNode = graph.nodes[0] ?? {
        id: "scene-1",
        title: chapterTitle || tr("Текст главы", "Chapter text"),
        kind: "ending" as const,
        editorPos: { x: 80, y: 120 },
        layers: [],
        onEnterActions: [],
        viewportTriggers: [],
      };
      const nextGraph: StoryGraph = {
        ...graph,
        renderMode: "lightNovel",
        entryNodeId: nextNode.id,
        edges: [],
        nodes: [
          {
            ...nextNode,
            kind: "ending",
            layers: [
              {
                id: `prose-${Math.random().toString(36).slice(2, 7)}`,
                zIndex: 1,
                content: {
                  type: "dialogue",
                  text: allParas.join("\n\n"),
                  style: "narrationBox",
                  anchorX: 0.5,
                  anchorY: 0.5,
                  typingSpeedCps: 0,
                },
              },
              ...imgLayers,
            ],
          },
        ],
      };
      onApplyGraph(
        nextGraph,
        tr(
          `Текст из «${importedFileName}» вставлен в текущую главу.`,
          `Imported “${importedFileName}” into current chapter.`,
        ),
      );
      setImportedDrafts([]);
      onOpenChange(false);
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : tr("Ошибка импорта в главу.", "Failed to import into chapter."),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleBulkCreateImportedChapters = async () => {
    if (importedDrafts.length === 0) return;
    setBusyAction("import-bulk");
    setStatusMsg(null);
    try {
      const payloadChapters: Array<{
        title: string;
        volumeNumber: number;
        storyGraph: StoryGraph;
      }> = [];
      for (const draft of importedDrafts) {
        const g = buildRanobeChapterStoryGraph(draft);
        if (draft.images.length > 0 && g.nodes[0]) {
          const imgLayers = await uploadDraftImagesAsLayers(draft.images, 2);
          g.nodes[0].layers.push(...imgLayers);
        }
        payloadChapters.push({
          title: draft.title.trim() || tr("Новая глава", "New Chapter"),
          volumeNumber: Math.max(1, draft.volumeNumber || 1),
          storyGraph: g,
        });
      }
      const created = await bulkCreateChapters(projectSlug, payloadChapters);
      await onChaptersCreated(created[0]?.slug);
      setImportedDrafts([]);
      setStatusMsg({
        kind: "ok",
        text: tr(
          `Создано новых глав: ${created.length}!`,
          `Created ${created.length} new chapter(s)!`,
        ),
      });
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : tr("Не удалось создать главы.", "Bulk chapter creation failed."),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleTypographerWholeBook = async () => {
    setBusyAction("typo-all");
    setStatusMsg(null);
    try {
      const bundle = await exportProjectBundle(projectSlug);
      let cleanedCount = 0;
      for (const ch of bundle.chapters) {
        const sourceG = ch.draftStoryGraph ?? ch.storyGraph;
        const cleaned = runTypographerOnGraph(sourceG, locale);
        await saveChapterGraph(projectSlug, ch.slug, cleaned, true);
        cleanedCount++;
      }
      // Also apply to active in-memory chapter
      onApplyGraph(
        runTypographerOnGraph(graph, locale),
        tr(
          `Автотипограф применён ко всем главам книги (${cleanedCount} шт.)!`,
          `Auto-typographer applied to all ${cleanedCount} chapter(s)!`,
        ),
      );
      setStatusMsg({
        kind: "ok",
        text: tr(
          `Почищено глав: ${cleanedCount}. Кавычки, тире и лишние пробелы приведены к книжному стандарту.`,
          `Cleaned ${cleanedCount} chapter(s). Quotes, dialogue dashes, and spacing normalized.`,
        ),
      });
    } catch (err) {
      setStatusMsg({
        kind: "err",
        text:
          err instanceof Error
            ? err.message
            : tr("Ошибка автотипографа.", "Typographer failed."),
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddGlossaryItem = () => {
    if (!newTerm.trim()) return;
    onChangeGlossary([
      ...glossary,
      {
        id: `gl-${Math.random().toString(36).slice(2, 7)}`,
        term: newTerm.trim(),
        category: newCategory.trim() || tr("Термин", "Term"),
        description: newDesc.trim(),
      },
    ]);
    setNewTerm("");
    setNewDesc("");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-[var(--koma-accent)]" />
            {tr(
              "Инструменты ранобэ: Экспорт, Импорт и Типограф",
              "Light Novel Tools: Export, Import & Typographer",
            )}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "Забирайте рукопись в чистом виде (.zip, .docx, .epub, .fb2), импортируйте книги из Word / Google Docs / FB2 / EPUB и чистите текст в 1 клик.",
              "Export clean manuscripts (.zip, .docx, .epub, .fb2), import from Word / Google Docs / FB2 / EPUB, and auto-clean typography.",
            )}
          </DialogDescription>
        </DialogHeader>

        {/* Tabs */}
        <div className="mt-2 grid grid-cols-3 gap-1 rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-1 text-xs font-semibold">
          {(
            [
              ["export", Archive, tr("Экспорт книги", "Book Export")],
              ["import", FileUp, tr("Импорт рукописи", "Manuscript Import")],
              ["typographer", Wand2, tr("Типограф и глоссарий", "Typographer & Glossary")],
            ] as const
          ).map(([id, Icon, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setStatusMsg(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 transition-colors cursor-pointer ${
                tab === id
                  ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)] shadow-xs"
                  : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>

        {statusMsg && (
          <div
            className={`mt-2 rounded-lg border px-3 py-2 text-xs ${
              statusMsg.kind === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/40 bg-rose-500/10 text-rose-300"
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        <div className="mt-3 flex-1 overflow-y-auto space-y-4 pr-1 text-xs">
          {/* ================================================================
              TAB 1: BOOK EXPORT (ZIP, DOCX, EPUB, FB2, TXT)
              ================================================================ */}
          {tab === "export" && (
            <div className="space-y-3">
              {/* 1. Clean ZIP Archive */}
              <div className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="font-bold text-sm flex items-center gap-1.5">
                      <Archive className="h-4 w-4 text-[var(--koma-accent)]" />
                      {tr(
                        "Чистый ZIP-архив по томам (.txt + .docx + иллюстрации + glossary.csv)",
                        "Clean Book ZIP by Volumes (.txt + .docx + illustrations + glossary.csv)",
                      )}
                    </div>
                    <p className="text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
                      {tr(
                        "Собирает папки Том_01/01_Глава.txt и .docx без технического JSON-мусора, плюс папку illustrations/ и таблицу glossary.csv. Удобно для переноса на Author.Today, Литнет, RoyalRoad или редактору.",
                        "Packages Volume folders with clean .txt and .docx chapters (zero JSON clutter), plus illustrations/ and glossary.csv.",
                      )}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="plate"
                    disabled={busyAction !== null}
                    onClick={() => runExport("zip")}
                    className="shrink-0"
                  >
                    {busyAction === "zip" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    {tr("Скачать ZIP", "Download ZIP")}
                  </Button>
                </div>
              </div>

              {/* 2. Single-file DOCX Manuscript */}
              <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-4 space-y-2.5">
                <div className="font-bold text-sm flex items-center gap-1.5">
                  <FileText className="h-4 w-4 text-sky-400" />
                  {tr(
                    "Единый файл рукописи (.docx для издательства и корректора)",
                    "Single Manuscript File (.docx for publishers & editors)",
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={docxVolumeScope}
                    onChange={(e) => setDocxVolumeScope(e.target.value)}
                    className="h-9 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-3 text-xs font-semibold"
                  >
                    <option value="all">
                      {tr(
                        `Вся книга целиком (${chaptersList.length} гл.)`,
                        `Entire Book (${chaptersList.length} ch.)`,
                      )}
                    </option>
                    {availableVolumes.map((v) => (
                      <option key={v} value={String(v)}>
                        {tr(`Только Том ${v}`, `Volume ${v} Only`)}
                      </option>
                    ))}
                  </select>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyAction !== null}
                    onClick={() => runExport("docx")}
                  >
                    {busyAction === "docx" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    {tr("Скачать .docx", "Download .docx")}
                  </Button>
                </div>
              </div>

              {/* 3. e-Books: EPUB, FB2, TXT */}
              <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-4 space-y-3">
                <div className="space-y-1">
                  <div className="font-bold text-sm flex items-center gap-1.5">
                    <BookText className="h-4 w-4 text-emerald-400" />
                    {tr(
                      "Сборка электронной книги (.epub / .fb2 / .txt)",
                      "Build e-Book (.epub / .fb2 / .txt)",
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--koma-text-muted)]">
                    {tr(
                      "Готовая книга с обложкой, аннотацией, оглавлением по томам и вшитыми иллюстрациями для читалок на телефоне.",
                      "Ready-to-read e-book with cover, synopsis, TOC, and embedded illustrations.",
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyAction !== null}
                    onClick={() => runExport("epub")}
                  >
                    {busyAction === "epub" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    EPUB (.epub)
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyAction !== null}
                    onClick={() => runExport("fb2")}
                  >
                    {busyAction === "fb2" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    FB2 (.fb2)
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyAction !== null}
                    onClick={() => runExport("txt")}
                  >
                    {busyAction === "txt" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    {tr("Чистый текст (.txt)", "Plain Text (.txt)")}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================
              TAB 2: OMNIVOROUS IMPORT (.docx, .fb2, .epub, .md, .txt)
              ================================================================ */}
          {tab === "import" && (
            <div className="space-y-4">
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setImportDragActive(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setImportDragActive(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setImportDragActive(false);
                  const f = e.dataTransfer?.files?.[0];
                  if (f) void handlePickImportFile(f);
                }}
                className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors cursor-pointer ${
                  importDragActive
                    ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/12 scale-[1.01]"
                    : "border-[var(--koma-border-strong)] bg-[var(--koma-bg)] hover:border-[var(--koma-accent)]"
                }`}
              >
                <FileUp className="h-7 w-7 text-[var(--koma-accent)]" />
                <div className="font-bold text-sm">
                  {busyAction === "parse"
                    ? tr("Читаем рукопись...", "Parsing manuscript...")
                    : importDragActive
                      ? tr("Отпустите файл, чтобы загрузить!", "Drop file here to import!")
                      : tr(
                          "Перетащите сюда или выберите файл рукописи (.docx, .fb2, .epub, .md, .txt)",
                          "Drag & drop or choose manuscript file (.docx, .fb2, .epub, .md, .txt)",
                        )}
                </div>
                <p className="max-w-md text-[11px] text-[var(--koma-text-muted)]">
                  {tr(
                    "Просто перетащите файл мышкой из проводника. Сохраняет курсив (*мысли*), жирный текст, встроенные картинки из Word и автоматически распознаёт заголовки «Том X» / «Глава N» / Heading 1 для нарезки книги на главы.",
                    "Drag & drop directly from Explorer/Finder. Preserves italics, bold text, embedded Word images, and auto-splits chapters by Heading 1 / Chapter N / Volume X.",
                  )}
                </p>
                <input
                  type="file"
                  accept=".docx,.fb2,.epub,.md,.txt,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void handlePickImportFile(f);
                  }}
                />
              </label>

              {importedDrafts.length > 0 && (
                <div className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-sm">
                      {tr(
                        `Распознано глав: ${importedDrafts.length}`,
                        `Detected chapters: ${importedDrafts.length}`,
                      )}{" "}
                      <span className="text-[var(--koma-text-muted)] font-normal">
                        ({importedFileName})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setImportedDrafts([])}
                      className="text-[11px] text-rose-400 hover:underline cursor-pointer"
                    >
                      {tr("Очистить", "Clear")}
                    </button>
                  </div>

                  <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                    {importedDrafts.map((dr, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] p-2"
                      >
                        <select
                          value={dr.volumeNumber}
                          onChange={(e) =>
                            setImportedDrafts((prev) =>
                              prev.map((x, i) =>
                                i === idx
                                  ? {
                                      ...x,
                                      volumeNumber: Number(e.target.value),
                                    }
                                  : x,
                              ),
                            )
                          }
                          className="h-7 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-1.5 font-mono-tech text-[11px]"
                        >
                          {Array.from({ length: 20 }, (_, i) => i + 1).map(
                            (v) => (
                              <option key={v} value={v}>
                                {tr(`Том ${v}`, `Vol ${v}`)}
                              </option>
                            ),
                          )}
                        </select>
                        <input
                          type="text"
                          value={dr.title}
                          onChange={(e) =>
                            setImportedDrafts((prev) =>
                              prev.map((x, i) =>
                                i === idx
                                  ? { ...x, title: e.target.value }
                                  : x,
                              ),
                            )
                          }
                          className="h-7 min-w-0 flex-1 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2 text-xs font-semibold"
                        />
                        <span className="text-[10px] text-[var(--koma-text-muted)] shrink-0">
                          {dr.paragraphs.length} {tr("абз.", "para.")}
                          {dr.images.length > 0
                            ? ` · ${dr.images.length} img`
                            : ""}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap justify-end gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyAction !== null}
                      onClick={handleImportIntoCurrentChapter}
                    >
                      {busyAction === "import-current" && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      {tr("Вставить в текущую главу", "Insert into Current Chapter")}
                    </Button>
                    <Button
                      size="sm"
                      variant="plate"
                      disabled={busyAction !== null}
                      onClick={handleBulkCreateImportedChapters}
                    >
                      {busyAction === "import-bulk" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      {tr(
                        `Нарезать и создать глав (${importedDrafts.length})`,
                        `Split & Create ${importedDrafts.length} Chapter(s)`,
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================================================================
              TAB 3: AUTO-TYPOGRAPHER & GLOSSARY
              ================================================================ */}
          {tab === "typographer" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] p-4 space-y-3">
                <div className="space-y-1">
                  <div className="font-bold text-sm flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-[var(--koma-accent)]" />
                    {tr("Автотипограф и чистка текста", "1-Click Auto-Typographer")}
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
                    {tr(
                      "Убирает невидимый мусор из буфера обмена, лишние пробелы перед запятыми и тройные пустые строки; меняет дефисы в начале реплик на длинное тире «— » и приводит кавычки к «ёлочкам» (RU) / “quotes” (EN).",
                      "Removes clipboard junk, extra spaces before punctuation, and triple blank lines; turns leading hyphens into em-dashes and normalizes quotation marks.",
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="plate"
                    disabled={busyAction !== null}
                    onClick={() => {
                      onApplyGraph(
                        runTypographerOnGraph(graph, locale),
                        tr(
                          "Автотипограф почистил текущую главу!",
                          "Auto-typographer cleaned current chapter!",
                        ),
                      );
                      setStatusMsg({
                        kind: "ok",
                        text: tr("Текущая глава очищена.", "Current chapter cleaned."),
                      });
                    }}
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    {tr("Почистить текущую главу", "Clean Current Chapter")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyAction !== null}
                    onClick={handleTypographerWholeBook}
                  >
                    {busyAction === "typo-all" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {tr(
                      `Почистить всю книгу (${chaptersList.length} гл.)`,
                      `Clean Whole Book (${chaptersList.length} ch.)`,
                    )}
                  </Button>
                </div>
              </div>

              {/* Glossary Manager */}
              <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-4 space-y-3">
                <div>
                  <div className="font-bold text-sm">
                    {tr(
                      `Глоссарий терминов и лора (${glossary.length})`,
                      `Glossary & Lore Terms (${glossary.length})`,
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--koma-text-muted)]">
                    {tr(
                      "Автоматически попадает в файл glossary.csv при экспорте чистого ZIP-архива книги.",
                      "Automatically included in glossary.csv when exporting your Clean Book ZIP.",
                    )}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <input
                    type="text"
                    value={newTerm}
                    onChange={(e) => setNewTerm(e.target.value)}
                    placeholder={tr("Термин / локация / артефакт", "Term / place / item")}
                    className="sm:col-span-4 h-8 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    placeholder={tr("Категория", "Category")}
                    className="sm:col-span-3 h-8 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddGlossaryItem();
                      }
                    }}
                    placeholder={tr("Короткое пояснение", "Short description")}
                    className="sm:col-span-4 h-8 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 text-xs"
                  />
                  <Button
                    size="sm"
                    variant="plate"
                    className="sm:col-span-1 h-8"
                    onClick={handleAddGlossaryItem}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>

                {glossary.length > 0 && (
                  <div className="max-h-44 overflow-y-auto divide-y divide-[var(--koma-border)] rounded-lg border border-[var(--koma-border)] bg-[var(--koma-surface)]">
                    {glossary.map((g) => (
                      <div
                        key={g.id}
                        className="flex items-start justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold">{g.term}</span>
                            {g.category && (
                              <span className="rounded bg-[var(--koma-bg)] px-1.5 py-0.5 text-[10px] text-[var(--koma-accent)]">
                                {g.category}
                              </span>
                            )}
                          </div>
                          {g.description && (
                            <p className="text-[11px] text-[var(--koma-text-muted)]">
                              {g.description}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onChangeGlossary(
                              glossary.filter((x) => x.id !== g.id),
                            )
                          }
                          className="p-1 text-[var(--koma-text-muted)] hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
