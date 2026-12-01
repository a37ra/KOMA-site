import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, RotateCcw, Sliders } from "lucide-react";
import { useStudioLocale } from "@/lib/studioI18n";
import { KomaRuntimeSession } from "@/lib/wasmCore";
import type { RuntimeSnapshot, StateValue, StoryGraph } from "@/types/koma";
import { ReaderViewport } from "@/components/reader/ReaderViewport";
import { Dialog, DialogContent } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";

interface StudioPlaytestModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  graph: StoryGraph;
  startNodeId?: string | null;
}

export function StudioPlaytestModal({
  open,
  onOpenChange,
  graph,
  startNodeId,
}: StudioPlaytestModalProps) {
  const { tr } = useStudioLocale();
  const sessionRef = useRef<KomaRuntimeSession | null>(null);
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [debugOpen, setDebugOpen] = useState(false);

  const launch = async (customEntry?: string | null) => {
    setError(null);
    sessionRef.current?.dispose();
    sessionRef.current = null;
    try {
      const session = await KomaRuntimeSession.create(graph);
      sessionRef.current = session;
      const snap = customEntry
        ? session.jumpToNode(customEntry)
        : session.snapshot();
      setSnapshot(snap);
    } catch (err) {
      setSnapshot(null);
      setError(
        err instanceof Error
          ? err.message
          : tr("Не удалось запустить предпросмотр", "Failed to launch preview"),
      );
    }
  };

  useEffect(() => {
    if (open) {
      launch(startNodeId);
    } else {
      sessionRef.current?.dispose();
      sessionRef.current = null;
    }
    return () => {
      sessionRef.current?.dispose();
      sessionRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startNodeId]);

  const mutateVar = (key: string, nextVal: StateValue) => {
    if (!sessionRef.current) return;
    try {
      setSnapshot(sessionRef.current.setVariable(key, nextVal));
    } catch {
      // ignore invalid cast
    }
  };

  const stateEntries = snapshot ? Object.entries(snapshot.state) : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={tr("Предпросмотр истории", "Story Preview")}
        description={tr(
          "Проверка сцен, реплик, анимации, переменных и выборов без сохранения на сервер",
          "Test scenes, dialogue, animations, variables, and choices live",
        )}
        className="max-w-4xl max-h-[92dvh] overflow-y-auto rounded-md"
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--koma-border)] pb-3">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-[var(--koma-text-muted)]">
                {tr("Текущая сцена:", "Current scene:")}
              </span>
              <span className="font-semibold">{snapshot?.title ?? "—"}</span>
              {snapshot && (
                <span className="font-mono-tech text-[10px] text-[var(--koma-text-muted)]">
                  #{snapshot.currentNodeId.slice(-4)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {stateEntries.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDebugOpen((v) => !v)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold cursor-pointer ${
                    debugOpen
                      ? "border-[var(--koma-accent)] bg-[var(--koma-accent)]/15 text-[var(--koma-accent)]"
                      : "border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text)]"
                  }`}
                >
                  <Sliders className="h-3.5 w-3.5" />
                  <span>
                    {tr("Память", "Memory")} ({stateEntries.length})
                  </span>
                  {debugOpen ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              )}

              {startNodeId && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => launch(startNodeId)}
                >
                  {tr("Повторить сцену", "Replay scene")}
                </Button>
              )}

              <Button size="sm" variant="outline" onClick={() => launch(null)}>
                <RotateCcw className="h-3.5 w-3.5" />
                {tr("С начала главы", "From chapter start")}
              </Button>
            </div>
          </div>

          {debugOpen && stateEntries.length > 0 && (
            <div className="rounded-lg border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] p-3 space-y-2 text-xs">
              <div className="text-[10px] font-mono-tech uppercase tracking-wider text-[var(--koma-text-muted)]">
                {tr(
                  "Живая отладка переменных (условия развилок пересчитываются мгновенно)",
                  "Live variable debugger (branch conditions recalculate immediately)",
                )}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                {stateEntries.map(([k, v]) => (
                  <div
                    key={k}
                    className="flex items-center justify-between gap-2 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 py-1.5"
                  >
                    <span className="truncate font-mono-tech text-[11px] font-semibold">
                      {k}
                    </span>

                    {typeof v === "boolean" ? (
                      <button
                        type="button"
                        onClick={() => mutateVar(k, !v)}
                        className={`rounded px-2 py-0.5 font-mono-tech text-[10px] font-bold cursor-pointer ${
                          v
                            ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/50"
                            : "bg-rose-500/15 text-rose-300 border border-rose-400/40"
                        }`}
                      >
                        {v ? tr("Да", "Yes") : tr("Нет", "No")}
                      </button>
                    ) : typeof v === "number" ? (
                      <div className="inline-flex items-center rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] font-mono-tech text-[11px]">
                        <button
                          type="button"
                          onClick={() => mutateVar(k, v - 1)}
                          className="px-2 py-0.5 hover:bg-[var(--koma-surface-elevated)] cursor-pointer"
                        >
                          −
                        </button>
                        <span className="border-x border-[var(--koma-border)] px-2 font-bold">
                          {v}
                        </span>
                        <button
                          type="button"
                          onClick={() => mutateVar(k, v + 1)}
                          className="px-2 py-0.5 hover:bg-[var(--koma-surface-elevated)] cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    ) : (
                      <input
                        type="text"
                        value={String(v)}
                        onChange={(e) => mutateVar(k, e.target.value)}
                        className="w-24 rounded border border-[var(--koma-border)] bg-[var(--koma-bg)] px-1.5 py-0.5 font-mono-tech text-[11px]"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {error ? (
            <div className="border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-300">
              {error}
            </div>
          ) : snapshot ? (
            <ReaderViewport
              embedded
              allowAudio
              snapshot={snapshot}
              chapterGraph={graph}
              onAdvanceNext={() => {
                if (!sessionRef.current) return;
                setSnapshot(sessionRef.current.advanceNext());
              }}
              onChoose={(edgeId) => {
                if (!sessionRef.current) return;
                setSnapshot(sessionRef.current.choose(edgeId));
              }}
              onResolvePuzzle={(passed) => {
                if (!sessionRef.current) return;
                setSnapshot(sessionRef.current.resolvePuzzle(passed));
              }}
              onStepBack={() => {
                if (!sessionRef.current) return;
                setSnapshot(sessionRef.current.stepBack());
              }}
              onFireTrigger={(triggerId) => {
                if (!sessionRef.current) return;
                setSnapshot(sessionRef.current.fireTrigger(triggerId).snapshot);
              }}
              onJumpToNode={(nodeId) => {
                if (!sessionRef.current) return;
                setSnapshot(sessionRef.current.jumpToNode(nodeId));
              }}
              onRestart={() => launch(null)}
            />
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
