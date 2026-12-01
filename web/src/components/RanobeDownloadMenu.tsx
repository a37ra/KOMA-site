import { useEffect, useRef, useState } from "react";
import { BookDown, ChevronDown, Download, FileText, Loader2 } from "lucide-react";
import { fetchPublicBook } from "@/lib/api";
import {
  buildDocxBlob,
  buildEpubBlob,
  buildFb2Blob,
  buildFullBookPlainText,
} from "@/lib/ranobeBookTools";
import { downloadBlob } from "@/lib/zipArchive";
import { useStudioLocale } from "@/lib/studioI18n";
import type { ProjectExportBundle } from "@/types/koma";

type DownloadFormat = "epub" | "fb2" | "docx" | "txt";

export function RanobeDownloadMenu({
  slug,
  title,
  compact = false,
}: {
  slug: string;
  title: string;
  compact?: boolean;
}) {
  const { tr } = useStudioLocale();
  const [open, setOpen] = useState(false);
  const [busyFmt, setBusyFmt] = useState<DownloadFormat | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const bundleCacheRef = useRef<ProjectExportBundle | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bundleCacheRef.current = null;
  }, [slug]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const handleDownload = async (fmt: DownloadFormat) => {
    setBusyFmt(fmt);
    setErrorMsg(null);
    try {
      let bundle = bundleCacheRef.current;
      if (!bundle) {
        bundle = await fetchPublicBook(slug);
        bundleCacheRef.current = bundle;
      }
      if (!bundle.chapters.length) {
        setErrorMsg(
          tr(
            "В книге пока нет опубликованных глав.",
            "No published chapters available to download yet.",
          ),
        );
        return;
      }
      const safeSlug =
        (title || slug)
          .replace(/[\\/:*?"<>|]+/g, "")
          .replace(/\s+/g, "_")
          .slice(0, 60) || slug;

      if (fmt === "epub") {
        const blob = await buildEpubBlob(bundle);
        downloadBlob(`${safeSlug}.epub`, blob);
      } else if (fmt === "fb2") {
        const blob = await buildFb2Blob(bundle);
        downloadBlob(`${safeSlug}.fb2`, blob);
      } else if (fmt === "docx") {
        const blob = buildDocxBlob(
          bundle.project.title,
          bundle.project.authorName,
          bundle.chapters,
        );
        downloadBlob(`${safeSlug}.docx`, blob);
      } else {
        const txt = buildFullBookPlainText(bundle);
        downloadBlob(
          `${safeSlug}.txt`,
          new Blob([txt], { type: "text/plain;charset=utf-8" }),
        );
      }
      setOpen(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : tr("Не удалось собрать книгу.", "Failed to build book file."),
      );
    } finally {
      setBusyFmt(null);
    }
  };

  return (
    <div ref={rootRef} className="relative inline-block">
      {compact ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          title={tr("Скачать книгу (.epub, .fb2, .docx, .txt)", "Download book (.epub, .fb2, .docx, .txt)")}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 text-xs font-semibold text-white hover:bg-white/15 transition-colors cursor-pointer"
        >
          <BookDown className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
          <span className="hidden md:inline">{tr("Скачать", "Download")}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex h-11 items-center gap-2 rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-4 text-sm font-semibold text-[var(--koma-text)] hover:border-[var(--koma-accent)] hover:text-[var(--koma-accent)] transition-colors cursor-pointer"
        >
          <BookDown className="h-4 w-4 text-[var(--koma-accent)]" />
          <span>{tr("Скачать книгу", "Download Book")}</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-70" />
        </button>
      )}

      {open && (
        <div className="absolute right-0 mt-2 z-50 w-64 rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-surface-elevated)] p-2 text-xs text-[var(--koma-text)] shadow-2xl space-y-1">
          <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--koma-text-muted)]">
            {tr(
              "Скачать бесплатно в читалку",
              "Free offline e-book download",
            )}
          </div>

          {(
            [
              {
                fmt: "epub" as const,
                label: "EPUB (.epub)",
                sub: tr("Для телефона, Apple Books, Kindle", "Phones, Apple Books, e-readers"),
              },
              {
                fmt: "fb2" as const,
                label: "FB2 (.fb2)",
                sub: tr("Для ReadEra, CoolReader, PocketBook", "ReadEra, CoolReader, PocketBook"),
              },
              {
                fmt: "docx" as const,
                label: "Word (.docx)",
                sub: tr("Единый документ рукописи", "Single Word manuscript"),
              },
              {
                fmt: "txt" as const,
                label: "Текст (.txt)",
                sub: tr("Чистый текст без разметки", "Clean plain text"),
              },
            ] as const
          ).map((item) => (
            <button
              key={item.fmt}
              type="button"
              disabled={busyFmt !== null}
              onClick={() => handleDownload(item.fmt)}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-[var(--koma-surface)] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <div className="min-w-0">
                <div className="font-semibold text-[var(--koma-text)] flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-[var(--koma-accent)] shrink-0" />
                  <span>{item.label}</span>
                </div>
                <div className="text-[10px] text-[var(--koma-text-muted)] truncate">
                  {item.sub}
                </div>
              </div>
              {busyFmt === item.fmt ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--koma-accent)] shrink-0" />
              ) : (
                <Download className="h-3.5 w-3.5 text-[var(--koma-text-muted)] shrink-0" />
              )}
            </button>
          ))}

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300">
              {errorMsg}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
