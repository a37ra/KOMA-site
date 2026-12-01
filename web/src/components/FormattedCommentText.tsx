import { useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import {
  Bold,
  Code,
  EyeOff,
  Italic,
  Quote,
  Strikethrough,
  Underline,
} from "lucide-react";
import { useStudioLocale } from "@/lib/studioI18n";

export type TelegramFormatAction =
  | "bold"
  | "italic"
  | "underline"
  | "strike"
  | "quote"
  | "mono"
  | "spoiler";

export function hasTelegramFormatting(text: string): boolean {
  if (!text) return false;
  return (
    /\|\|[\s\S]+?\|\|/.test(text) ||
    /\*\*[\s\S]+?\*\*/.test(text) ||
    /__[\s\S]+?__/.test(text) ||
    /~~[\s\S]+?~~/.test(text) ||
    /`[^`\n]+`/.test(text) ||
    /(?<!\*)\*(?!\*)[^*\n]+?(?<!\*)\*(?!\*)/.test(text) ||
    /(?<![a-zA-Z0-9а-яА-ЯёЁ_])_[^_\n]+?_(?![a-zA-Z0-9а-яА-ЯёЁ_])/.test(text) ||
    /^\s*>\s?\S/m.test(text)
  );
}

export function applyFormatToInput(
  el: HTMLTextAreaElement | HTMLInputElement | null,
  currentValue: string,
  action: TelegramFormatAction,
  isEn: boolean,
  onChange: (nextValue: string) => void,
) {
  const start = el?.selectionStart ?? currentValue.length;
  const end = el?.selectionEnd ?? currentValue.length;
  const selected = currentValue.slice(start, end);
  const before = currentValue.slice(0, start);
  const after = currentValue.slice(end);

  if (action === "quote") {
    const placeholder = isEn ? "quote" : "цитата";
    const rawTarget = selected || placeholder;
    const quoted = rawTarget
      .split("\n")
      .map((line) => (line.startsWith("> ") ? line : `> ${line}`))
      .join("\n");
    const prefix = before.length > 0 && !before.endsWith("\n") ? "\n" : "";
    const next = `${before}${prefix}${quoted}${after}`;
    onChange(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      const selStart = before.length + prefix.length + 2;
      const selEnd = before.length + prefix.length + quoted.length;
      el.setSelectionRange(selStart, selEnd);
    });
    return;
  }

  const meta: Record<
    Exclude<TelegramFormatAction, "quote">,
    { wrap: string; sampleRu: string; sampleEn: string }
  > = {
    bold: { wrap: "**", sampleRu: "жирный", sampleEn: "bold" },
    italic: { wrap: "*", sampleRu: "курсив", sampleEn: "italic" },
    underline: { wrap: "__", sampleRu: "подчёркнутый", sampleEn: "underline" },
    strike: { wrap: "~~", sampleRu: "зачёркнутый", sampleEn: "strikethrough" },
    mono: { wrap: "`", sampleRu: "код", sampleEn: "code" },
    spoiler: { wrap: "||", sampleRu: "спойлер", sampleEn: "spoiler" },
  };

  const { wrap, sampleRu, sampleEn } = meta[action];
  const inner = selected || (isEn ? sampleEn : sampleRu);
  const next = `${before}${wrap}${inner}${wrap}${after}`;
  onChange(next);

  requestAnimationFrame(() => {
    if (!el) return;
    el.focus();
    const selStart = before.length + wrap.length;
    const selEnd = selStart + inner.length;
    el.setSelectionRange(selStart, selEnd);
  });
}

export function handleTelegramFormatKeyDown(
  e: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>,
  currentValue: string,
  isEn: boolean,
  onChange: (nextValue: string) => void,
) {
  const mod = e.ctrlKey || e.metaKey;
  if (!mod) return;

  const key = e.key.toLowerCase();
  const code = e.code;

  if (!e.shiftKey && !e.altKey) {
    if (key === "b" || code === "KeyB") {
      e.preventDefault();
      applyFormatToInput(e.currentTarget, currentValue, "bold", isEn, onChange);
      return;
    }
    if (key === "i" || code === "KeyI") {
      e.preventDefault();
      applyFormatToInput(e.currentTarget, currentValue, "italic", isEn, onChange);
      return;
    }
    if (key === "u" || code === "KeyU") {
      e.preventDefault();
      applyFormatToInput(
        e.currentTarget,
        currentValue,
        "underline",
        isEn,
        onChange,
      );
      return;
    }
  }

  if (e.shiftKey && !e.altKey) {
    if (key === "x" || code === "KeyX") {
      e.preventDefault();
      applyFormatToInput(e.currentTarget, currentValue, "strike", isEn, onChange);
      return;
    }
    if (key === "." || key === ">" || code === "Period") {
      e.preventDefault();
      applyFormatToInput(e.currentTarget, currentValue, "quote", isEn, onChange);
      return;
    }
    if (key === "m" || code === "KeyM") {
      e.preventDefault();
      applyFormatToInput(e.currentTarget, currentValue, "mono", isEn, onChange);
      return;
    }
    if (key === "p" || code === "KeyP") {
      e.preventDefault();
      applyFormatToInput(
        e.currentTarget,
        currentValue,
        "spoiler",
        isEn,
        onChange,
      );
    }
  }
}

export function CommentFormattingToolbar({
  inputRef,
  value,
  onChange,
}: {
  inputRef: RefObject<HTMLTextAreaElement | HTMLInputElement | null>;
  value: string;
  onChange: (nextValue: string) => void;
}) {
  const { isEn, tr } = useStudioLocale();

  const trigger = (action: TelegramFormatAction) => {
    applyFormatToInput(inputRef.current, value, action, isEn, onChange);
  };

  return (
    <div className="flex flex-wrap items-center gap-1">
      <button
        type="button"
        onClick={() => trigger("bold")}
        title={tr("Жирный (Ctrl+B) · **текст**", "Bold (Ctrl+B) · **text**")}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:border-[var(--koma-border-strong)] hover:text-[var(--koma-text)] cursor-pointer"
      >
        <Bold className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => trigger("italic")}
        title={tr("Курсив (Ctrl+I) · *текст*", "Italic (Ctrl+I) · *text*")}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:border-[var(--koma-border-strong)] hover:text-[var(--koma-text)] cursor-pointer"
      >
        <Italic className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => trigger("underline")}
        title={tr(
          "Подчёркнутый (Ctrl+U) · __текст__",
          "Underline (Ctrl+U) · __text__",
        )}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:border-[var(--koma-border-strong)] hover:text-[var(--koma-text)] cursor-pointer"
      >
        <Underline className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => trigger("strike")}
        title={tr(
          "Зачёркнутый (Ctrl+Shift+X) · ~~текст~~",
          "Strikethrough (Ctrl+Shift+X) · ~~text~~",
        )}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:border-[var(--koma-border-strong)] hover:text-[var(--koma-text)] cursor-pointer"
      >
        <Strikethrough className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => trigger("quote")}
        title={tr(
          "Цитата (Ctrl+Shift+.) · > текст",
          "Quote (Ctrl+Shift+.) · > text",
        )}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:border-[var(--koma-border-strong)] hover:text-[var(--koma-text)] cursor-pointer"
      >
        <Quote className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => trigger("mono")}
        title={tr(
          "Моноширинный (Ctrl+Shift+M) · `код`",
          "Monospace (Ctrl+Shift+M) · `code`",
        )}
        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] text-[var(--koma-text-muted)] hover:border-[var(--koma-border-strong)] hover:text-[var(--koma-text)] cursor-pointer"
      >
        <Code className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => trigger("spoiler")}
        title={tr(
          "Скрыть фрагмент под спойлер (Ctrl+Shift+P) · ||спойлер||",
          "Hide fragment as spoiler (Ctrl+Shift+P) · ||spoiler||",
        )}
        className="inline-flex h-7 items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 text-[11px] font-semibold text-amber-300 hover:border-amber-400 hover:bg-amber-500/20 cursor-pointer"
      >
        <EyeOff className="h-3 w-3" />
        <span>{tr("Спойлер ||...||", "Spoiler ||...||")}</span>
      </button>
    </div>
  );
}

function InlineSpoilerSpan({ children }: { children: ReactNode }) {
  const [revealed, setRevealed] = useState(false);
  const { tr } = useStudioLocale();

  return (
    <span
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        setRevealed((v) => !v);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          setRevealed((v) => !v);
        }
      }}
      title={
        revealed
          ? tr("Нажмите, чтобы снова скрыть спойлер", "Click to hide spoiler")
          : tr("Спойлер · нажмите, чтобы показать", "Spoiler · click to reveal")
      }
      style={
        !revealed
          ? {
              backgroundImage:
                "radial-gradient(rgba(255,255,255,0.38) 1px, transparent 0)",
              backgroundSize: "4px 4px",
            }
          : undefined
      }
      className={
        revealed
          ? "inline rounded-[4px] bg-[var(--koma-accent)]/15 px-1 py-0.5 text-[var(--koma-text)] transition-all cursor-pointer"
          : "inline rounded-[4px] bg-[var(--koma-text-muted)]/35 px-1.5 py-0.5 cursor-pointer select-none transition-all hover:bg-[var(--koma-text-muted)]/45"
      }
    >
      <span
        className={
          revealed
            ? "transition-all duration-200"
            : "blur-[5px] opacity-20 select-none pointer-events-none transition-all duration-200"
        }
      >
        {children}
      </span>
    </span>
  );
}

interface TokenMatch {
  index: number;
  fullLength: number;
  kind: "code" | "spoiler" | "bold" | "underline" | "strike" | "italic";
  inner: string;
}

const INLINE_PATTERNS: Array<{
  kind: TokenMatch["kind"];
  regex: RegExp;
}> = [
  { kind: "code", regex: /`([^`\n]+)`/ },
  { kind: "spoiler", regex: /\|\|([\s\S]+?)\|\|/ },
  { kind: "bold", regex: /\*\*([\s\S]+?)\*\*/ },
  { kind: "underline", regex: /__([\s\S]+?)__/ },
  { kind: "strike", regex: /~~([\s\S]+?)~~/ },
  { kind: "italic", regex: /(?<!\*)\*(?!\*)([^*\n]+?)(?<!\*)\*(?!\*)/ },
  {
    kind: "italic",
    regex: /(?<![a-zA-Z0-9а-яА-ЯёЁ_])_([^_\n]+?)_(?![a-zA-Z0-9а-яА-ЯёЁ_])/,
  },
];

function findEarliestToken(input: string): TokenMatch | null {
  let best: TokenMatch | null = null;
  for (const p of INLINE_PATTERNS) {
    const m = p.regex.exec(input);
    if (!m) continue;
    const inner = m[1] ?? "";
    if (!inner.trim()) continue;
    if (!best || m.index < best.index) {
      best = {
        index: m.index,
        fullLength: m[0].length,
        kind: p.kind,
        inner,
      };
    }
  }
  return best;
}

function parseInlineNodes(input: string, keyPrefix: string, depth = 0): ReactNode[] {
  if (!input || depth > 8) return [input];
  const nodes: ReactNode[] = [];
  let remaining = input;
  let partIdx = 0;

  while (remaining.length > 0) {
    const match = findEarliestToken(remaining);
    if (!match) {
      nodes.push(remaining);
      break;
    }

    if (match.index > 0) {
      nodes.push(remaining.slice(0, match.index));
    }

    const k = `${keyPrefix}-${partIdx++}`;
    const cleanInner =
      match.kind === "spoiler" ? match.inner.trim() : match.inner;
    const children =
      match.kind === "code"
        ? cleanInner
        : parseInlineNodes(cleanInner, k, depth + 1);

    switch (match.kind) {
      case "code":
        nodes.push(
          <code
            key={k}
            className="rounded border border-[var(--koma-border)] bg-[var(--koma-surface-elevated)] px-1 py-0.5 font-mono-tech text-[0.92em]"
          >
            {cleanInner}
          </code>,
        );
        break;
      case "spoiler":
        nodes.push(<InlineSpoilerSpan key={k}>{children}</InlineSpoilerSpan>);
        break;
      case "bold":
        nodes.push(
          <strong key={k} className="font-bold text-[var(--koma-text)]">
            {children}
          </strong>,
        );
        break;
      case "underline":
        nodes.push(
          <u key={k} className="underline underline-offset-2">
            {children}
          </u>,
        );
        break;
      case "strike":
        nodes.push(
          <s key={k} className="line-through opacity-75">
            {children}
          </s>,
        );
        break;
      case "italic":
        nodes.push(
          <em key={k} className="italic">
            {children}
          </em>,
        );
        break;
    }

    remaining = remaining.slice(match.index + match.fullLength);
  }

  return nodes;
}

export function FormattedCommentText({
  text,
  legacyWholeSpoiler = false,
  className = "",
}: {
  text: string;
  legacyWholeSpoiler?: boolean;
  className?: string;
}) {
  // If an older DB comment was saved with `isSpoiler=true` before `||...||` syntax existed,
  // wrap it in an inline Telegram-style spoiler span rather than blurring the entire card.
  const normalized =
    legacyWholeSpoiler && !text.includes("||") ? `||${text}||` : text;

  const lines = normalized.split("\n");
  const blocks: Array<{ kind: "quote" | "text"; lines: string[] }> = [];

  for (const line of lines) {
    const quoteMatch = /^\s*>\s?(.*)$/.exec(line);
    if (quoteMatch) {
      const prev = blocks[blocks.length - 1];
      if (prev && prev.kind === "quote") {
        prev.lines.push(quoteMatch[1]);
      } else {
        blocks.push({ kind: "quote", lines: [quoteMatch[1]] });
      }
    } else {
      const prev = blocks[blocks.length - 1];
      if (prev && prev.kind === "text") {
        prev.lines.push(line);
      } else {
        blocks.push({ kind: "text", lines: [line] });
      }
    }
  }

  return (
    <div className={`space-y-1.5 break-words leading-relaxed ${className}`}>
      {blocks.map((block, bIdx) => {
        if (block.kind === "quote") {
          return (
            <blockquote
              key={`b-${bIdx}`}
              className="border-l-[3px] border-[var(--koma-accent)] bg-[var(--koma-accent)]/10 px-2.5 py-1 rounded-r-md text-[var(--koma-text)]/90 whitespace-pre-line"
            >
              {parseInlineNodes(block.lines.join("\n"), `q-${bIdx}`)}
            </blockquote>
          );
        }
        return (
          <p key={`b-${bIdx}`} className="whitespace-pre-line">
            {parseInlineNodes(block.lines.join("\n"), `p-${bIdx}`)}
          </p>
        );
      })}
    </div>
  );
}
