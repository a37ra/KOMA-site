import { useEffect, useState } from "react";
import { FolderOpen, Layers, Music, UploadCloud } from "lucide-react";
import {
  fetchProjectMedia,
  uploadAudioAsset,
  uploadMediaInstant,
} from "@/lib/api";
import { extractImagesFromZip, naturalCompareFilenames } from "@/lib/zipArchive";
import { useStudioLocale } from "@/lib/studioI18n";
import { CoverThumbnail, pickBestUrl } from "@/components/TiledArtwork";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import type { MediaAssetRecord, MediaManifest, RenderMode } from "@/types/koma";

// ============================================================================
// 1. BULK PAGE / STRIP UPLOADER MODAL (1..50 Heavy Pages Sorted Automatically)
// ============================================================================

export function BulkUploadModal({
  open,
  onOpenChange,
  projectId,
  renderMode = "mangaPagedRtl",
  maxTileHeight,
  onCompletedChain,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  projectId: string;
  renderMode?: RenderMode;
  maxTileHeight: number;
  onCompletedChain: (
    items: Array<{ filename: string; manifest: MediaManifest }>,
  ) => void;
}) {
  const { tr } = useStudioLocale();
  const [files, setFiles] = useState<File[]>([]);
  const [appendMode, setAppendMode] = useState(false);
  const [autoTrim, setAutoTrim] = useState(false);
  const [autoLevels, setAutoLevels] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [doneCount, setDoneCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const isManhwa = renderMode === "manhwaScroll";
  const isComic = renderMode === "comicPagedLtr";

  const handleSelectFiles = async (list: FileList | null) => {
    if (!list) return;
    setError(null);
    const collected: File[] = [];
    try {
      for (const f of Array.from(list)) {
        const low = f.name.toLowerCase();
        if (
          low.endsWith(".zip") ||
          low.endsWith(".cbz") ||
          f.type === "application/zip" ||
          f.type === "application/vnd.comicbook+zip"
        ) {
          const unzipped = await extractImagesFromZip(f);
          collected.push(...unzipped);
        } else if (
          !low.endsWith(".svg") &&
          (f.type.startsWith("image/") ||
            low.endsWith(".png") ||
            low.endsWith(".jpg") ||
            low.endsWith(".jpeg") ||
            low.endsWith(".webp"))
        ) {
          collected.push(f);
        }
      }
      collected.sort((a, b) => naturalCompareFilenames(a.name, b.name));
      setFiles(collected);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr("Не удалось распаковать ZIP/CBZ-архив", "Failed to unpack ZIP/CBZ archive"),
      );
    }
  };

  const handleStartBulk = async () => {
    if (files.length === 0) return;
    setUploading(true);
    setDoneCount(0);
    setError(null);

    try {
      const results: Array<{ filename: string; manifest: MediaManifest }> = [];
      for (let i = 0; i < files.length; i += 2) {
        const batch = files.slice(i, i + 2);
        const batchRes = await Promise.all(
          batch.map(async (file) => {
            const ev = await uploadMediaInstant(file, {
              projectId,
              maxTileHeight,
              autoTrim,
              autoLevels,
            });
            setDoneCount((prev) => prev + 1);
            if (!ev.manifest) {
              throw new Error(
                tr(
                  `Ошибка обработки файла ${file.name}`,
                  `Failed to process file ${file.name}`,
                ),
              );
            }
            return { filename: file.name, manifest: ev.manifest };
          }),
        );
        results.push(...batchRes);
      }

      // Pass append flag via custom property on array if needed, or let caller handle
      (results as Array<{ filename: string; manifest: MediaManifest }> & {
        append?: boolean;
      }).append = appendMode;
      onCompletedChain(results);
      setFiles([]);
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : tr("Ошибка пакетной загрузки", "Batch upload failed"),
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[var(--koma-accent)]" />
            {isManhwa
              ? tr(
                  "Пакетная загрузка полос вебтуна",
                  "Batch Upload Webtoon Strips",
                )
              : isComic
                ? tr(
                    "Пакетная загрузка кадров комикса",
                    "Batch Upload Comic Panels",
                  )
                : tr(
                    "Пакетная загрузка страниц главы",
                    "Batch Upload Chapter Pages",
                  )}
          </DialogTitle>
          <DialogDescription>
            {isManhwa
              ? tr(
                  "Выберите длинные вертикальные полосы эпизода — сервер автоматически нарежет их на бесшовные тайлы и склеит в единую ленту.",
                  "Select long vertical episode strips — the server will automatically slice them into seamless tiles and stitch them into a single scroll.",
                )
              : tr(
                  "Выберите пронумерованные сканы страниц (01, 02, ... 40) — они автоматически отсортируются и соберутся в готовую главу.",
                  "Select numbered page scans (01, 02, ... 40) — they will be sorted automatically and assembled into a ready chapter.",
                )}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-3 space-y-4 text-xs">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragActive(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              setDragActive(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragActive(false);
              if (e.dataTransfer?.files?.length) {
                void handleSelectFiles(e.dataTransfer.files);
              }
            }}
            className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center cursor-pointer transition-colors ${
              dragActive
                ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/12"
                : "border-[var(--koma-border-strong)] bg-[var(--koma-bg)] hover:border-[var(--koma-accent)]"
            }`}
          >
            <UploadCloud className="h-7 w-7 text-[var(--koma-accent)]" />
            <span className="font-semibold">
              {dragActive
                ? tr("Отпустите файлы или архив .zip / .cbz!", "Drop images or .zip / .cbz archive!")
                : tr(
                    "Перетащите сюда или выберите картинки / архив (.png, .jpg, .webp, .zip, .cbz)",
                    "Drag & drop or select images / archive (.png, .jpg, .webp, .zip, .cbz)",
                  )}
            </span>
            <span className="text-[11px] text-[var(--koma-text-muted)]">
              {tr(
                "Естественная сортировка (1, 2, ... 10), распаковка .zip/.cbz и очистка __MACOSX / .DS_Store",
                "Natural number sorting (1, 2, ... 10), .zip/.cbz unpacking & automatic OS junk cleanup",
              )}
            </span>
            <input
              type="file"
              multiple
              accept="image/png,image/jpeg,image/webp,.zip,.cbz,application/zip,application/vnd.comicbook+zip"
              onChange={(e) => void handleSelectFiles(e.target.files)}
              className="hidden"
            />
          </label>

          <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)]/60 p-3">
            <label className="flex items-center gap-2 text-xs text-[var(--koma-text-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={appendMode}
                onChange={(e) => setAppendMode(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
              />
              <span>
                {tr(
                  "Добавить в конец текущих страниц (не заменять главу целиком)",
                  "Append to the end of existing pages (do not replace the chapter)",
                )}
              </span>
            </label>
            {!isManhwa && (
              <>
                <label className="flex items-center gap-2 text-xs text-[var(--koma-text)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoTrim}
                    onChange={(e) => setAutoTrim(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
                  />
                  <span>
                    {tr(
                      "Обрезать пустые белые поля вокруг фреймов (Rust-бэкенд)",
                      "Auto-trim blank white page margins (Rust backend)",
                    )}
                  </span>
                </label>
                <label className="flex items-center gap-2 text-xs text-[var(--koma-text)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoLevels}
                    onChange={(e) => setAutoLevels(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--koma-accent)]"
                  />
                  <span>
                    {tr(
                      "Автоконтраст и выбеливание ч/б сканов (Levels)",
                      "Auto-contrast & paper whitening for B&W scans (Levels)",
                    )}
                  </span>
                </label>
              </>
            )}
          </div>

          {files.length > 0 && (
            <div className="space-y-2 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3">
              <div className="flex items-center justify-between font-semibold">
                <span>
                  {tr(
                    `Выбрано файлов: ${files.length}`,
                    `Selected files: ${files.length}`,
                  )}
                </span>
                {uploading && (
                  <span className="font-mono-tech text-[var(--koma-accent)]">
                    {doneCount} / {files.length}
                  </span>
                )}
              </div>

              {uploading && (
                <div className="h-2 w-full rounded-full bg-[var(--koma-surface)] overflow-hidden">
                  <div
                    style={{
                      width: `${Math.round((doneCount / files.length) * 100)}%`,
                    }}
                    className="h-full bg-[var(--koma-accent)] transition-all"
                  />
                </div>
              )}

              <div className="max-h-36 overflow-y-auto text-[11px] text-[var(--koma-text-muted)] space-y-0.5">
                {files.map((f, idx) => (
                  <div key={`${f.name}-${idx}`} className="flex justify-between">
                    <span className="truncate">
                      {idx + 1}. {f.name}
                    </span>
                    <span className="font-mono-tech">
                      {Math.round(f.size / 1024)} KB
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={uploading}
              onClick={() => onOpenChange(false)}
            >
              {tr("Отмена", "Cancel")}
            </Button>
            <Button
              variant="plate"
              size="sm"
              disabled={files.length === 0 || uploading}
              onClick={handleStartBulk}
            >
              {uploading
                ? tr(
                    `Обработка ${doneCount}/${files.length}...`,
                    `Processing ${doneCount}/${files.length}...`,
                  )
                : tr(`Загрузить (${files.length})`, `Upload (${files.length})`)}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// 2. PROJECT MEDIA LIBRARY MODAL (Audio Hidden in Manga & Manhwa Formats!)
// ============================================================================

export function MediaLibraryModal({
  open,
  onOpenChange,
  projectSlug,
  projectId,
  allowAudio = true,
  onSelectImage,
  onSelectAudio,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  projectSlug: string;
  projectId: string;
  allowAudio?: boolean;
  onSelectImage: (manifest: MediaManifest) => void;
  onSelectAudio: (audioUrl: string) => void;
}) {
  const { tr } = useStudioLocale();
  const [assets, setAssets] = useState<MediaAssetRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    fetchProjectMedia(projectSlug)
      .then(setAssets)
      .catch(() => setAssets([]))
      .finally(() => setLoading(false));
  }, [open, projectSlug]);

  const images = assets.filter(
    (a) => a.assetKind !== "audio" && a.assetKind !== "font",
  );
  const audios = assets.filter((a) => a.assetKind === "audio");

  const handleUploadAudio = async (file: File) => {
    setUploadingAudio(true);
    try {
      const created = await uploadAudioAsset(file, projectId);
      setAssets((prev) => [created, ...prev]);
    } finally {
      setUploadingAudio(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-[var(--koma-accent)]" />
            {tr("Медиатека проекта", "Project Media Library")}
          </DialogTitle>
          <DialogDescription>
            {allowAudio
              ? tr(
                  "Переиспользуйте загруженные фоны, иллюстрации и звуковые дорожки в разных сценах без повторной заливки.",
                  "Reuse uploaded backgrounds, artwork, and audio tracks across scenes without re-uploading.",
                )
              : tr(
                  "Все загруженные страницы, сканы и полосы этого произведения.",
                  "All uploaded pages, scans, and strips for this work.",
                )}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 flex-1 overflow-y-auto space-y-5 pr-1 text-xs">
          {/* Audio section ONLY for Visual Novels & Interactive Comics */}
          {allowAudio && (
            <div className="space-y-2 border-b border-[var(--koma-border)] pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold uppercase tracking-wider text-[11px] text-[var(--koma-text-muted)]">
                  {tr(
                    `Музыка и звуковые эффекты (${audios.length})`,
                    `Music & Sound Effects (${audios.length})`,
                  )}
                </span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1 text-[11px] font-semibold hover:border-[var(--koma-accent)]">
                  <Music className="h-3 w-3" />
                  <span>
                    {uploadingAudio
                      ? tr("Загрузка...", "Uploading...")
                      : tr(
                          "+ Загрузить .mp3 / .ogg / .wav",
                          "+ Upload .mp3 / .ogg / .wav",
                        )}
                  </span>
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUploadAudio(f);
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              {audios.length === 0 ? (
                <p className="text-[11px] text-[var(--koma-text-muted)]">
                  {tr("Звуковых дорожек пока нет.", "No audio tracks yet.")}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {audios.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        if (a.audioUrl) {
                          onSelectAudio(a.audioUrl);
                          onOpenChange(false);
                        }
                      }}
                      className="flex items-center justify-between rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2 text-left hover:border-[var(--koma-accent)] cursor-pointer"
                    >
                      <span className="truncate font-medium">
                        {a.originalFilename}
                      </span>
                      <span className="text-[10px] text-[var(--koma-accent-soft)]">
                        {tr("В сцену →", "Use in scene →")}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Images section */}
          <div className="space-y-2">
            <div className="font-bold uppercase tracking-wider text-[11px] text-[var(--koma-text-muted)]">
              {tr(
                `Иллюстрации и страницы (${images.length})`,
                `Artwork & Pages (${images.length})`,
              )}
            </div>

            {loading ? (
              <div className="h-32 rounded-lg koma-skeleton border border-[var(--koma-border)]" />
            ) : images.length === 0 ? (
              <p className="py-6 text-center text-[11px] text-[var(--koma-text-muted)]">
                {tr(
                  "В медиатеке пока нет загруженных изображений.",
                  "No images uploaded to the media library yet.",
                )}
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {images.map((asset) => {
                  const tile = asset.manifest.tiles[0];
                  const url = tile ? pickBestUrl(tile, 480) : undefined;
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => {
                        onSelectImage(asset.manifest);
                        onOpenChange(false);
                      }}
                      className="group flex flex-col overflow-hidden rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] text-left hover:border-[var(--koma-accent)] cursor-pointer"
                    >
                      <div className="aspect-[4/3] w-full overflow-hidden">
                        <CoverThumbnail
                          url={url}
                          thumbhash={tile?.thumbhash}
                          alt={asset.originalFilename}
                          className="h-full w-full group-hover:scale-105 transition-transform"
                        />
                      </div>
                      <div className="p-1.5">
                        <div className="truncate text-[11px] font-medium">
                          {asset.originalFilename}
                        </div>
                        <div className="font-mono-tech text-[9px] text-[var(--koma-text-muted)]">
                          {asset.originalWidth}×{asset.originalHeight}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
