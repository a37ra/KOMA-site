import {
  buildZipBlob,
  extractAllZipEntries,
  fetchAssetBytes,
  type ZipEntryInput,
} from "@/lib/zipArchive";
import type {
  ChapterRecord,
  Layer,
  ProjectExportBundle,
  StoryGraph,
} from "@/types/koma";

// ============================================================================
// 1. Typographer & Text Cleanup (1-Click Auto-Typographer + Live Auto-Dash)
// ============================================================================

export function applyLiveAutoDash(raw: string): string {
  // Replace leading "- " or "-- " at start of string or right after a newline with "—\u00A0"
  return raw.replace(/(^|\n)[ \t]*(?:--|–|-)[ \t]+/g, "$1—\u00A0");
}

export function runRanobeTypographer(
  raw: string,
  locale: "ru" | "en" = "ru",
): string {
  let text = raw
    // Strip invisible clipboard garbage (soft hyphens, zero-width spaces, BOM)
    .replace(/[\u00AD\u200B\u200C\u200D\uFEFF]/g, "")
    // Normalize CRLF -> LF
    .replace(/\r\n?/g, "\n")
    // Normalize tabs to spaces & collapse multiple inline spaces
    .replace(/[ \t]+/g, " ")
    // Remove trailing spaces on lines
    .replace(/[ \t]+\n/g, "\n")
    // Remove accidental space before punctuation
    .replace(/ ([,.!?:;…])/g, "$1")
    // Collapse 3+ newlines into double newline
    .replace(/\n{3,}/g, "\n\n")
    // Normalize ellipsis
    .replace(/\.{3}/g, "…")
    // Convert leading dialogue dashes (- , -- , – ) into em-dash + non-breaking space
    .replace(/(^|\n)[ \t]*(?:—|--|–|-)[ \t]+/g, "$1—\u00A0");

  // Normalize straight quotes to guillemets («...») for RU or curly quotes (“...”) for EN
  const openQ = locale === "en" ? "“" : "«";
  const closeQ = locale === "en" ? "”" : "»";
  text = text.replace(/"([^"\n]+)"/g, `${openQ}$1${closeQ}`);

  // Space-dash-space inside prose -> em-dash
  text = text.replace(/ - /g, " — ");

  return text.trim();
}

export function runTypographerOnGraph(
  graph: StoryGraph,
  locale: "ru" | "en" = "ru",
): StoryGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((node) => ({
      ...node,
      layers: node.layers.map((layer) => {
        if (layer.content.type === "dialogue") {
          return {
            ...layer,
            content: {
              ...layer.content,
              text: runRanobeTypographer(layer.content.text, locale),
            },
          };
        }
        if (layer.content.type === "portraitQuote") {
          return {
            ...layer,
            content: {
              ...layer.content,
              text: runRanobeTypographer(layer.content.text, locale),
            },
          };
        }
        if (layer.content.type === "chatThread") {
          return {
            ...layer,
            content: {
              ...layer.content,
              messages: layer.content.messages.map((m) => ({
                ...m,
                text: runRanobeTypographer(m.text, locale),
              })),
            },
          };
        }
        if (layer.content.type === "proseHeading") {
          return {
            ...layer,
            content: {
              ...layer.content,
              text: runRanobeTypographer(layer.content.text, locale),
            },
          };
        }
        if (layer.content.type === "systemBox") {
          return {
            ...layer,
            content: {
              ...layer.content,
              text: runRanobeTypographer(layer.content.text, locale),
            },
          };
        }
        return layer;
      }),
    })),
  };
}

// ============================================================================
// 2. Clean Prose Extraction from StoryGraph
// ============================================================================

export interface ExtractedBookBlock {
  kind:
    | "paragraph"
    | "heading"
    | "image"
    | "portraitQuote"
    | "chatThread"
    | "systemBox"
    | "sceneBreak";
  text?: string;
  speaker?: string;
  imageUrl?: string;
  messages?: Array<{ sender: string; side: string; text: string }>;
}

export function extractChapterBlocks(graph: StoryGraph): ExtractedBookBlock[] {
  const blocks: ExtractedBookBlock[] = [];
  for (const node of graph.nodes) {
    for (const layer of node.layers) {
      const c = layer.content;
      if (c.type === "proseHeading") {
        if (c.text.trim()) {
          blocks.push({ kind: "heading", text: c.text.trim() });
        }
      } else if (c.type === "dialogue") {
        const normalized = c.text.replace(/\r\n?/g, "\n");
        const parts = normalized
          .split(/\n+/)
          .map((p) => p.trim())
          .filter(Boolean);
        for (const p of parts) {
          blocks.push({
            kind: "paragraph",
            speaker: c.speaker?.trim() || undefined,
            text: p,
          });
        }
      } else if (c.type === "portraitQuote") {
        if (c.text.trim()) {
          blocks.push({
            kind: "portraitQuote",
            speaker: c.speaker.trim() || undefined,
            text: c.text.trim(),
          });
        }
      } else if (c.type === "chatThread") {
        const msgs = c.messages.filter((m) => m.text.trim());
        if (msgs.length > 0) {
          blocks.push({
            kind: "chatThread",
            text: c.title?.trim() || undefined,
            messages: msgs.map((m) => ({
              sender: m.sender,
              side: m.side,
              text: m.text.trim(),
            })),
          });
        }
      } else if (c.type === "systemBox") {
        if (c.text.trim()) {
          blocks.push({
            kind: "systemBox",
            speaker: c.title?.trim() || "СИСТЕМА",
            text: c.text.trim(),
          });
        }
      } else if (c.type === "sceneBreak") {
        blocks.push({
          kind: "sceneBreak",
          text: c.symbol?.trim() || "* * *",
        });
      } else if (c.type === "tiledImage" && c.tiles.length > 0) {
        const tile = c.tiles[0];
        const best =
          tile.variants.find((v) => v.format === "webp" && v.width >= 1200) ??
          tile.variants[tile.variants.length - 1];
        if (best?.url) {
          blocks.push({ kind: "image", imageUrl: best.url });
        }
      }
    }
  }
  return blocks;
}

function stripInlineMd(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1");
}

function escapeXml(raw: string): string {
  return raw
    // Strip illegal XML 1.0 control characters so strict XHTML 1.1 parsers never choke
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function sanitizeFilename(raw: string): string {
  return (
    raw
      .replace(/[\\/:*?"<>|]+/g, "")
      .replace(/\s+/g, "_")
      .slice(0, 60) || "Chapter"
  );
}

interface InlineRun {
  text: string;
  bold: boolean;
  italic: boolean;
}

export function parseInlineMarkdownRuns(raw: string): InlineRun[] {
  const runs: InlineRun[] = [];
  const regex = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIdx) {
      runs.push({
        text: raw.slice(lastIdx, match.index),
        bold: false,
        italic: false,
      });
    }
    const token = match[0];
    if (token.startsWith("***") && token.endsWith("***")) {
      runs.push({ text: token.slice(3, -3), bold: true, italic: true });
    } else if (token.startsWith("**") && token.endsWith("**")) {
      runs.push({ text: token.slice(2, -2), bold: true, italic: false });
    } else if (token.startsWith("*") && token.endsWith("*")) {
      runs.push({ text: token.slice(1, -1), bold: false, italic: true });
    }
    lastIdx = regex.lastIndex;
  }
  if (lastIdx < raw.length) {
    runs.push({ text: raw.slice(lastIdx), bold: false, italic: false });
  }
  return runs.length > 0 ? runs : [{ text: raw, bold: false, italic: false }];
}

// ============================================================================
// 3. Pure TXT Export
// ============================================================================

export function buildChapterPlainText(ch: ChapterRecord): string {
  const blocks = extractChapterBlocks(ch.storyGraph);
  const lines: string[] = [
    `Том ${ch.volumeNumber ?? 1}. ${ch.title}`,
    "",
  ];
  for (const b of blocks) {
    if (b.kind === "heading" && b.text) {
      lines.push("", `### ${stripInlineMd(b.text)}`, "");
    } else if (b.kind === "paragraph" && b.text) {
      const prefix = b.speaker ? `${b.speaker}: ` : "";
      lines.push(`${prefix}${stripInlineMd(b.text)}`, "");
    } else if (b.kind === "portraitQuote" && b.text) {
      const prefix = b.speaker ? `${b.speaker}: ` : "— ";
      lines.push(`${prefix}${stripInlineMd(b.text)}`, "");
    } else if (b.kind === "chatThread" && b.messages) {
      if (b.text) lines.push(`[${b.text}]`);
      for (const m of b.messages) {
        lines.push(
          m.side === "system"
            ? `[СИСТЕМА] ${stripInlineMd(m.text)}`
            : `[${m.sender || "Чат"}]: ${stripInlineMd(m.text)}`,
        );
      }
      lines.push("");
    } else if (b.kind === "systemBox" && b.text) {
      lines.push(`[${b.speaker || "СИСТЕМА"}]`, stripInlineMd(b.text), "");
    } else if (b.kind === "sceneBreak") {
      lines.push("", `        ${b.text || "* * *"}`, "");
    }
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export function buildFullBookPlainText(bundle: ProjectExportBundle): string {
  const header = [
    bundle.project.title,
    `Автор: ${bundle.project.authorName}`,
    bundle.project.synopsis ? `\n${bundle.project.synopsis}` : "",
    "\n========================================\n",
  ]
    .filter(Boolean)
    .join("\n");
  const body = bundle.chapters.map(buildChapterPlainText).join("\n\n---\n\n");
  return `${header}\n${body}`;
}

// ============================================================================
// 4. Valid OOXML .docx Generator (Single Chapter or Full Volume/Book)
// ============================================================================

function renderDocxParagraphXml(text: string, isHeading = false): string {
  const runs = parseInlineMarkdownRuns(text)
    .map((r) => {
      const rPrParts: string[] = [];
      if (r.bold || isHeading) rPrParts.push("<w:b/>");
      if (r.italic) rPrParts.push("<w:i/>");
      if (isHeading) rPrParts.push('<w:sz w:val="32"/>');
      const rPr = rPrParts.length ? `<w:rPr>${rPrParts.join("")}</w:rPr>` : "";
      return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(r.text)}</w:t></w:r>`;
    })
    .join("");
  const pPr = isHeading
    ? '<w:pPr><w:pStyle w:val="Heading1"/><w:spacing w:before="240" w:after="120"/></w:pPr>'
    : '<w:pPr><w:spacing w:after="120"/><w:ind w:firstLine="420"/></w:pPr>';
  return `<w:p>${pPr}${runs}</w:p>`;
}

export function buildDocxBlob(
  title: string,
  author: string,
  chapters: ChapterRecord[],
): Blob {
  const pXml: string[] = [];
  pXml.push(renderDocxParagraphXml(title, true));
  if (author) {
    pXml.push(
      `<w:p><w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">${escapeXml(author)}</w:t></w:r></w:p>`,
    );
  }

  for (const ch of chapters) {
    pXml.push(
      renderDocxParagraphXml(
        `Том ${ch.volumeNumber ?? 1}. ${ch.title}`,
        true,
      ),
    );
    const blocks = extractChapterBlocks(ch.storyGraph);
    for (const b of blocks) {
      if (b.kind === "heading" && b.text) {
        pXml.push(renderDocxParagraphXml(b.text, true));
      } else if (b.kind === "paragraph" && b.text) {
        const prefix = b.speaker ? `**${b.speaker}:** ` : "";
        pXml.push(renderDocxParagraphXml(`${prefix}${b.text}`, false));
      } else if (b.kind === "portraitQuote" && b.text) {
        const prefix = b.speaker ? `**${b.speaker}:** ` : "";
        pXml.push(renderDocxParagraphXml(`${prefix}${b.text}`, false));
      } else if (b.kind === "chatThread" && b.messages) {
        if (b.text) {
          pXml.push(renderDocxParagraphXml(`**[${b.text}]**`, false));
        }
        for (const m of b.messages) {
          const line =
            m.side === "system"
              ? `**[СИСТЕМА]** ${m.text}`
              : `**${m.sender || "Чат"}:** ${m.text}`;
          pXml.push(renderDocxParagraphXml(line, false));
        }
      } else if (b.kind === "systemBox" && b.text) {
        pXml.push(
          renderDocxParagraphXml(`**[${b.speaker || "СИСТЕМА"}]**`, false),
        );
        for (const line of b.text.split("\n")) {
          if (line.trim()) {
            pXml.push(renderDocxParagraphXml(line.trim(), false));
          }
        }
      } else if (b.kind === "sceneBreak") {
        pXml.push(
          `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="180" w:after="180"/></w:pPr><w:r><w:t>${escapeXml(b.text || "* * *")}</w:t></w:r></w:p>`,
        );
      }
    }
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${pXml.join("\n    ")}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
</w:styles>`;

  const zipBlob = buildZipBlob([
    { path: "[Content_Types].xml", data: contentTypesXml },
    { path: "_rels/.rels", data: relsXml },
    { path: "word/_rels/document.xml.rels", data: docRelsXml },
    { path: "word/styles.xml", data: stylesXml },
    { path: "word/document.xml", data: documentXml },
  ]);
  return new Blob([zipBlob], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

// ============================================================================
// 5. Clean Book ZIP Export (Volumes folders .txt + .docx + illustrations + glossary.csv)
// ============================================================================

export async function buildCleanBookZip(
  bundle: ProjectExportBundle,
): Promise<Blob> {
  const entries: ZipEntryInput[] = [];
  const imgUrlToName = new Map<string, string>();
  const glossaryRows: Array<[string, string, string]> = [];
  const seenGlossary = new Set<string>();

  if (bundle.project.coverUrl) {
    const bytes = await fetchAssetBytes(bundle.project.coverUrl);
    if (bytes) {
      const ext = bundle.project.coverUrl.split(".").pop()?.split("?")[0] || "webp";
      entries.push({ path: `illustrations/cover.${ext}`, data: bytes });
    }
  }

  for (let i = 0; i < bundle.chapters.length; i++) {
    const ch = bundle.chapters[i];
    const vol = String(ch.volumeNumber ?? 1).padStart(2, "0");
    const num = String(ch.chapterNumber ?? i + 1).padStart(2, "0");
    const safeName = sanitizeFilename(ch.title);

    entries.push({
      path: `Том_${vol}/${num}_${safeName}.txt`,
      data: buildChapterPlainText(ch),
    });

    const chDocx = buildDocxBlob(ch.title, bundle.project.authorName, [ch]);
    entries.push({
      path: `Том_${vol}/${num}_${safeName}.docx`,
      data: new Uint8Array(await chDocx.arrayBuffer()),
    });

    // Collect characters & glossary entries
    for (const c of ch.storyGraph.characters ?? []) {
      const key = `char:${c.name.toLowerCase()}`;
      if (!seenGlossary.has(key) && c.name.trim()) {
        seenGlossary.add(key);
        glossaryRows.push([c.name.trim(), "Персонаж", c.color ?? ""]);
      }
    }
    for (const g of ch.storyGraph.glossary ?? []) {
      const key = `term:${g.term.toLowerCase()}`;
      if (!seenGlossary.has(key) && g.term.trim()) {
        seenGlossary.add(key);
        glossaryRows.push([
          g.term.trim(),
          g.category?.trim() || "Термин",
          g.description?.trim() || "",
        ]);
      }
    }

    // Collect illustrations
    const blocks = extractChapterBlocks(ch.storyGraph);
    for (const b of blocks) {
      if (b.kind === "image" && b.imageUrl && !imgUrlToName.has(b.imageUrl)) {
        const bytes = await fetchAssetBytes(b.imageUrl);
        if (bytes) {
          const ext = b.imageUrl.split(".").pop()?.split("?")[0] || "webp";
          const fname = `illustrations/vol${vol}_ch${num}_${imgUrlToName.size + 1}.${ext}`;
          imgUrlToName.set(b.imageUrl, fname);
          entries.push({ path: fname, data: bytes });
        }
      }
    }
  }

  // glossary.csv with UTF-8 BOM for Excel
  const csvEsc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const csvLines = [
    "\uFEFFTerm,Category,Description",
    ...glossaryRows.map(([t, c, d]) => `${csvEsc(t)},${csvEsc(c)},${csvEsc(d)}`),
  ];
  entries.push({ path: "glossary.csv", data: csvLines.join("\r\n") });

  return buildZipBlob(entries);
}

// ============================================================================
// 6. Real EPUB e-Book Generator (.epub)
// ============================================================================

function inlineMarkdownToXhtml(raw: string): string {
  return parseInlineMarkdownRuns(raw)
    .map((r) => {
      const esc = escapeXml(r.text);
      if (r.bold && r.italic) return `<strong><em>${esc}</em></strong>`;
      if (r.bold) return `<strong>${esc}</strong>`;
      if (r.italic) return `<em>${esc}</em>`;
      return esc;
    })
    .join("");
}

export async function buildEpubBlob(
  bundle: ProjectExportBundle,
): Promise<Blob> {
  const entries: ZipEntryInput[] = [];
  entries.push({ path: "mimetype", data: "application/epub+zip" });
  entries.push({
    path: "META-INF/container.xml",
    data: `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`,
  });

  const manifestItems: string[] = [
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="style" href="style.css" media-type="text/css"/>',
  ];
  const spineItems: string[] = [];
  const navPoints: string[] = [];
  const imgMap = new Map<string, { href: string; id: string; mime: string }>();

  const registerImage = async (
    url: string,
    prefix: string,
  ): Promise<{ href: string; id: string; mime: string } | null> => {
    if (imgMap.has(url)) return imgMap.get(url)!;
    const bytes = await fetchAssetBytes(url);
    if (!bytes) return null;
    const rawExt = (url.split(".").pop()?.split("?")[0] || "webp").toLowerCase();
    const mime =
      rawExt === "png"
        ? "image/png"
        : rawExt === "jpg" || rawExt === "jpeg"
          ? "image/jpeg"
          : "image/webp";
    const id = `${prefix}_${imgMap.size + 1}`;
    const href = `images/${id}.${rawExt}`;
    entries.push({ path: `OEBPS/${href}`, data: bytes });
    manifestItems.push(`<item id="${id}" href="${href}" media-type="${mime}"/>`);
    const meta = { href, id, mime };
    imgMap.set(url, meta);
    return meta;
  };

  let coverMetaTag = "";
  if (bundle.project.coverUrl) {
    const cov = await registerImage(bundle.project.coverUrl, "cover");
    if (cov) {
      coverMetaTag = `<meta name="cover" content="${cov.id}"/>`;
    }
  }

  entries.push({
    path: "OEBPS/style.css",
    data: `body{font-family:Georgia,serif;line-height:1.65;margin:1.2em;color:#1a1a1a;}
h1,h2{font-family:sans-serif;margin-top:1.4em;}
p{text-indent:1.5em;margin:0.5em 0;}
.quote{border-left:3px solid #999;padding:0.4em 0.8em;margin:0.8em 0;text-indent:0;}
.chat{border:1px solid #ccc;border-radius:8px;padding:0.6em;margin:0.8em 0;}
.chat p{text-indent:0;margin:0.3em 0;}
img{max-width:100%;height:auto;display:block;margin:1em auto;}`,
  });

  for (let i = 0; i < bundle.chapters.length; i++) {
    const ch = bundle.chapters[i];
    const chId = `ch_${i + 1}`;
    const href = `${chId}.xhtml`;
    const blocks = extractChapterBlocks(ch.storyGraph);
    const bodyParts: string[] = [
      `<h1>${escapeXml(`Том ${ch.volumeNumber ?? 1}. ${ch.title}`)}</h1>`,
    ];

    for (const b of blocks) {
      if (b.kind === "heading" && b.text) {
        bodyParts.push(`<h2>${inlineMarkdownToXhtml(b.text)}</h2>`);
      } else if (b.kind === "paragraph" && b.text) {
        const sp = b.speaker
          ? `<strong>${escapeXml(b.speaker)}:</strong> `
          : "";
        const subLines = b.text
          .replace(/\r\n?/g, "\n")
          .split(/\n+/)
          .map((s) => s.trim())
          .filter(Boolean);
        for (let li = 0; li < subLines.length; li++) {
          const prefix = li === 0 ? sp : "";
          bodyParts.push(`<p>${prefix}${inlineMarkdownToXhtml(subLines[li])}</p>`);
        }
      } else if (b.kind === "portraitQuote" && b.text) {
        const sp = b.speaker
          ? `<strong>${escapeXml(b.speaker)}:</strong> `
          : "";
        const qLines = b.text
          .replace(/\r\n?/g, "\n")
          .split(/\n+/)
          .map((s) => s.trim())
          .filter(Boolean);
        const inner = qLines
          .map((l, idx) => `<p>${idx === 0 ? sp : ""}${inlineMarkdownToXhtml(l)}</p>`)
          .join("");
        bodyParts.push(`<div class="quote">${inner}</div>`);
      } else if (b.kind === "chatThread" && b.messages) {
        const inner = b.messages
          .map(
            (m) =>
              `<p><strong>${escapeXml(m.side === "system" ? "СИСТЕМА" : m.sender || "Чат")}:</strong> ${inlineMarkdownToXhtml(m.text)}</p>`,
          )
          .join("");
        bodyParts.push(`<div class="chat">${inner}</div>`);
      } else if (b.kind === "systemBox" && b.text) {
        const innerLines = b.text
          .replace(/\r\n?/g, "\n")
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => `<p>${inlineMarkdownToXhtml(l)}</p>`)
          .join("");
        bodyParts.push(
          `<div class="chat"><p><strong>[${escapeXml(b.speaker || "СИСТЕМА")}]</strong></p>${innerLines}</div>`,
        );
      } else if (b.kind === "sceneBreak") {
        bodyParts.push(
          `<p style="text-align:center;text-indent:0;letter-spacing:0.35em;margin:1.4em 0;">${escapeXml(b.text || "* * *")}</p>`,
        );
      } else if (b.kind === "image" && b.imageUrl) {
        const img = await registerImage(b.imageUrl, "ill");
        if (img) {
          bodyParts.push(`<p><img src="${img.href}" alt=""/></p>`);
        }
      }
    }

    let xhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ru">
<head><title>${escapeXml(ch.title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
${bodyParts.join("\n")}
</body>
</html>`;

    // Strict XHTML 1.1 self-check in browser so readers (Apple Books / KOReader / Moon+) never hit XML Parsing Error
    if (typeof DOMParser !== "undefined") {
      const parsedCheck = new DOMParser().parseFromString(
        xhtml,
        "application/xhtml+xml",
      );
      if (parsedCheck.getElementsByTagName("parsererror").length > 0) {
        const fallbackBody = [
          `<h1>${escapeXml(`Том ${ch.volumeNumber ?? 1}. ${ch.title}`)}</h1>`,
          ...blocks
            .map((b) => (b.text ? `<p>${escapeXml(stripInlineMd(b.text))}</p>` : ""))
            .filter(Boolean),
        ].join("\n");
        xhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ru">
<head><title>${escapeXml(ch.title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
${fallbackBody}
</body>
</html>`;
      }
    }

    entries.push({ path: `OEBPS/${href}`, data: xhtml });
    manifestItems.push(
      `<item id="${chId}" href="${href}" media-type="application/xhtml+xml"/>`,
    );
    spineItems.push(`<itemref idref="${chId}"/>`);
    navPoints.push(
      `<navPoint id="nav_${i + 1}" playOrder="${i + 1}"><navLabel><text>${escapeXml(`Том ${ch.volumeNumber ?? 1}. ${ch.title}`)}</text></navLabel><content src="${href}"/></navPoint>`,
    );
  }

  const uid = `koma-${bundle.project.id}`;
  entries.push({
    path: "OEBPS/toc.ncx",
    data: `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="${escapeXml(uid)}"/></head>
  <docTitle><text>${escapeXml(bundle.project.title)}</text></docTitle>
  <navMap>${navPoints.join("\n")}</navMap>
</ncx>`,
  });

  entries.push({
    path: "OEBPS/content.opf",
    data: `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="BookId" version="2.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf">
    <dc:title>${escapeXml(bundle.project.title)}</dc:title>
    <dc:creator>${escapeXml(bundle.project.authorName)}</dc:creator>
    <dc:description>${escapeXml(bundle.project.synopsis || "")}</dc:description>
    <dc:language>ru</dc:language>
    <dc:identifier id="BookId">${escapeXml(uid)}</dc:identifier>
    ${coverMetaTag}
  </metadata>
  <manifest>${manifestItems.join("\n    ")}</manifest>
  <spine toc="ncx">${spineItems.join("\n    ")}</spine>
</package>`,
  });

  const zip = buildZipBlob(entries);
  return new Blob([zip], { type: "application/epub+zip" });
}

// ============================================================================
// 7. FictionBook 2.0 (.fb2) Generator
// ============================================================================

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function inlineMarkdownToFb2(raw: string): string {
  return parseInlineMarkdownRuns(raw)
    .map((r) => {
      const esc = escapeXml(r.text);
      if (r.bold) return `<strong>${esc}</strong>`;
      if (r.italic) return `<emphasis>${esc}</emphasis>`;
      return esc;
    })
    .join("");
}

export async function buildFb2Blob(
  bundle: ProjectExportBundle,
): Promise<Blob> {
  const binaries: Array<{ id: string; mime: string; b64: string }> = [];
  const imgMap = new Map<string, string>();

  const registerBin = async (
    url: string,
    prefix: string,
  ): Promise<string | null> => {
    if (imgMap.has(url)) return imgMap.get(url)!;
    const bytes = await fetchAssetBytes(url);
    if (!bytes) return null;
    const ext = (url.split(".").pop()?.split("?")[0] || "jpg").toLowerCase();
    const mime =
      ext === "png"
        ? "image/png"
        : ext === "webp"
          ? "image/webp"
          : "image/jpeg";
    const id = `${prefix}_${binaries.length + 1}.${ext}`;
    binaries.push({ id, mime, b64: bytesToBase64(bytes) });
    imgMap.set(url, id);
    return id;
  };

  let coverTag = "";
  if (bundle.project.coverUrl) {
    const cid = await registerBin(bundle.project.coverUrl, "cover");
    if (cid) {
      coverTag = `<coverpage><image l:href="#${cid}"/></coverpage>`;
    }
  }

  const sections: string[] = [];
  for (const ch of bundle.chapters) {
    const parts: string[] = [
      `<title><p>${escapeXml(`Том ${ch.volumeNumber ?? 1}. ${ch.title}`)}</p></title>`,
    ];
    for (const b of extractChapterBlocks(ch.storyGraph)) {
      if (b.kind === "heading" && b.text) {
        parts.push(`<subtitle>${inlineMarkdownToFb2(b.text)}</subtitle>`);
      } else if (b.kind === "paragraph" && b.text) {
        const sp = b.speaker
          ? `<strong>${escapeXml(b.speaker)}:</strong> `
          : "";
        parts.push(`<p>${sp}${inlineMarkdownToFb2(b.text)}</p>`);
      } else if (b.kind === "portraitQuote" && b.text) {
        const sp = b.speaker
          ? `<strong>${escapeXml(b.speaker)}:</strong> `
          : "";
        parts.push(`<p>${sp}${inlineMarkdownToFb2(b.text)}</p>`);
      } else if (b.kind === "chatThread" && b.messages) {
        if (b.text) parts.push(`<subtitle>${escapeXml(b.text)}</subtitle>`);
        for (const m of b.messages) {
          parts.push(
            `<p><strong>${escapeXml(m.side === "system" ? "СИСТЕМА" : m.sender || "Чат")}:</strong> ${inlineMarkdownToFb2(m.text)}</p>`,
          );
        }
      } else if (b.kind === "systemBox" && b.text) {
        parts.push(`<subtitle>[${escapeXml(b.speaker || "СИСТЕМА")}]</subtitle>`);
        for (const line of b.text.split("\n")) {
          if (line.trim()) {
            parts.push(`<p>${inlineMarkdownToFb2(line.trim())}</p>`);
          }
        }
      } else if (b.kind === "sceneBreak") {
        parts.push(`<subtitle>${escapeXml(b.text || "* * *")}</subtitle>`);
      } else if (b.kind === "image" && b.imageUrl) {
        const bid = await registerBin(b.imageUrl, "ill");
        if (bid) parts.push(`<image l:href="#${bid}"/>`);
      }
    }
    sections.push(`<section>\n${parts.join("\n")}\n</section>`);
  }

  const fb2Xml = `<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
  <description>
    <title-info>
      <author><nickname>${escapeXml(bundle.project.authorName)}</nickname></author>
      <book-title>${escapeXml(bundle.project.title)}</book-title>
      <annotation><p>${escapeXml(bundle.project.synopsis || "")}</p></annotation>
      ${coverTag}
      <lang>ru</lang>
    </title-info>
  </description>
  <body>
    <title><p>${escapeXml(bundle.project.title)}</p></title>
    ${sections.join("\n    ")}
  </body>
  ${binaries.map((b) => `<binary id="${b.id}" content-type="${b.mime}">${b.b64}</binary>`).join("\n  ")}
</FictionBook>`;

  return new Blob([fb2Xml], { type: "application/x-fictionbook+xml;charset=utf-8" });
}

// ============================================================================
// 8. Smart Clipboard Paste (Ctrl+V from Google Docs / Word) & Multi-Format Import
// ============================================================================

export function parsePastedHtmlToRanobeText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const lines: string[] = [];

  const serializeInline = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.textContent ?? "").replace(/\u00A0/g, " ");
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === "br") return "\n";
    if (tag === "script" || tag === "style") return "";
    const inner = Array.from(el.childNodes).map(serializeInline).join("");
    if (!inner.trim()) return inner;
    const style = el.getAttribute("style") || "";
    const isBold =
      tag === "strong" ||
      tag === "b" ||
      /font-weight:\s*(bold|[6-9]00)/i.test(style);
    const isItalic =
      tag === "em" || tag === "i" || /font-style:\s*italic/i.test(style);
    if (isBold && isItalic) return `***${inner.trim()}***`;
    if (isBold) return `**${inner.trim()}**`;
    if (isItalic) return `*${inner.trim()}*`;
    return inner;
  };

  const walkBlocks = (root: Element) => {
    for (const child of Array.from(root.children)) {
      const tag = child.tagName.toLowerCase();
      if (["p", "div", "h1", "h2", "h3", "h4", "li", "blockquote"].includes(tag)) {
        const hasBlockChildren = Array.from(child.children).some((c) =>
          ["p", "div", "h1", "h2", "h3", "li"].includes(c.tagName.toLowerCase()),
        );
        if (hasBlockChildren) {
          walkBlocks(child);
        } else {
          const txt = serializeInline(child).trim();
          if (txt) lines.push(txt);
        }
      } else {
        walkBlocks(child);
      }
    }
  };

  walkBlocks(doc.body);
  const joined =
    lines.length > 0 ? lines.join("\n\n") : (doc.body.textContent ?? "").trim();
  return joined.replace(/\n{3,}/g, "\n\n").trim();
}

export interface ImportedChapterDraft {
  title: string;
  volumeNumber: number;
  paragraphs: string[];
  images: File[];
}

export interface ImportedManuscriptResult {
  bookTitle?: string;
  chapters: ImportedChapterDraft[];
}

const CHAPTER_HEADING_RE =
  /^(?:(?:Том|Volume|Vol\.?)\s*(\d+)[\s.,:\-—]*)?(?:Глава|Chapter|Пролог|Эпилог|Интерлюдия|Prologue|Epilogue|Часть|Part)\b.*$/i;

export function splitParagraphsIntoChapters(
  items: Array<{ text: string; isHeading?: boolean }>,
  fallbackTitle = "Глава 1",
): ImportedChapterDraft[] {
  const chapters: ImportedChapterDraft[] = [];
  let currentVol = 1;
  let current: ImportedChapterDraft | null = null;

  for (const item of items) {
    const clean = item.text.trim();
    if (!clean) continue;

    const volOnlyMatch = clean.match(/^(?:Том|Volume|Vol\.?)\s*(\d+)\b/i);
    const isChapterHeader = item.isHeading || CHAPTER_HEADING_RE.test(clean);

    if (isChapterHeader) {
      if (volOnlyMatch) {
        currentVol = Math.max(1, parseInt(volOnlyMatch[1], 10) || currentVol);
      }
      if (current && current.paragraphs.length > 0) {
        chapters.push(current);
      }
      current = {
        title: clean.replace(/^#+\s*/, "").slice(0, 140),
        volumeNumber: currentVol,
        paragraphs: [],
        images: [],
      };
    } else {
      if (!current) {
        current = {
          title: fallbackTitle,
          volumeNumber: currentVol,
          paragraphs: [],
          images: [],
        };
      }
      current.paragraphs.push(clean);
    }
  }

  if (current && (current.paragraphs.length > 0 || chapters.length === 0)) {
    chapters.push(current);
  }
  return chapters;
}

export async function parseImportedManuscriptFile(
  file: File,
): Promise<ImportedManuscriptResult> {
  const lower = file.name.toLowerCase();
  const baseTitle = file.name.replace(/\.[^.]+$/, "");

  if (lower.endsWith(".txt") || lower.endsWith(".md")) {
    const text = await file.text();
    const lines = text
      .replace(/\r\n?/g, "\n")
      .split(/\n{2,}/)
      .flatMap((chunk) => {
        const trimmed = chunk.trim();
        if (!trimmed) return [];
        const firstLine = trimmed.split("\n")[0].trim();
        if (firstLine.startsWith("# ") || CHAPTER_HEADING_RE.test(firstLine)) {
          const rest = trimmed.slice(firstLine.length).trim();
          return [
            { text: firstLine, isHeading: true },
            ...(rest ? [{ text: rest, isHeading: false }] : []),
          ];
        }
        return [{ text: trimmed, isHeading: false }];
      });
    return {
      bookTitle: baseTitle,
      chapters: splitParagraphsIntoChapters(lines, baseTitle),
    };
  }

  if (lower.endsWith(".docx")) {
    const entries = await extractAllZipEntries(file);
    const docXmlBytes = entries.get("word/document.xml");
    if (!docXmlBytes) {
      throw new Error("Некорректный .docx файл (word/document.xml не найден).");
    }
    const xmlStr = new TextDecoder("utf-8").decode(docXmlBytes);
    const xmlDoc = new DOMParser().parseFromString(xmlStr, "application/xml");
    const paragraphs: Array<{ text: string; isHeading?: boolean }> = [];

    const pEls = Array.from(xmlDoc.getElementsByTagName("*")).filter(
      (el) => el.localName === "p",
    );
    for (const p of pEls) {
      let isHeading = false;
      const pStyle = Array.from(p.getElementsByTagName("*")).find(
        (el) => el.localName === "pStyle",
      );
      const styleVal =
        pStyle?.getAttribute("w:val") || pStyle?.getAttribute("val") || "";
      if (/heading\s*1|title|заголовок\s*1/i.test(styleVal)) {
        isHeading = true;
      }

      const runTexts: string[] = [];
      for (const child of Array.from(p.childNodes)) {
        if (child.nodeType !== Node.ELEMENT_NODE) continue;
        const rEl = child as Element;
        if (rEl.localName !== "r") continue;
        const rPr = Array.from(rEl.children).find((c) => c.localName === "rPr");
        const isBold = Boolean(
          rPr && Array.from(rPr.children).some((c) => c.localName === "b"),
        );
        const isItalic = Boolean(
          rPr && Array.from(rPr.children).some((c) => c.localName === "i"),
        );
        const tText = Array.from(rEl.getElementsByTagName("*"))
          .filter((el) => el.localName === "t" || el.localName === "br")
          .map((el) => (el.localName === "br" ? "\n" : el.textContent ?? ""))
          .join("");
        if (!tText) continue;
        if (isBold && tText.trim()) runTexts.push(`**${tText}**`);
        else if (isItalic && tText.trim()) runTexts.push(`*${tText}*`);
        else runTexts.push(tText);
      }

      const combined = runTexts.join("").trim();
      if (combined) {
        paragraphs.push({ text: combined, isHeading });
      }
    }

    // Extract embedded media images from word/media/*
    const mediaImages: File[] = [];
    for (const [path, bytes] of entries.entries()) {
      if (!path.startsWith("word/media/")) continue;
      const name = path.split("/").pop() || "image.png";
      if (!/\.(png|jpe?g|webp|gif)$/i.test(name)) continue;
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const mime = name.endsWith(".png")
        ? "image/png"
        : name.endsWith(".webp")
          ? "image/webp"
          : "image/jpeg";
      mediaImages.push(new File([copy], name, { type: mime }));
    }

    const chapters = splitParagraphsIntoChapters(paragraphs, baseTitle);
    if (chapters[0] && mediaImages.length > 0) {
      chapters[0].images.push(...mediaImages);
    }
    return { bookTitle: baseTitle, chapters };
  }

  if (lower.endsWith(".fb2")) {
    const xmlStr = await file.text();
    const xmlDoc = new DOMParser().parseFromString(xmlStr, "application/xml");
    const bookTitleEl = xmlDoc.getElementsByTagName("book-title")[0];
    const bookTitle = bookTitleEl?.textContent?.trim() || baseTitle;
    const bodyEl = xmlDoc.getElementsByTagName("body")[0];
    const chapters: ImportedChapterDraft[] = [];

    if (bodyEl) {
      const sections = Array.from(bodyEl.getElementsByTagName("section"));
      const targetSections = sections.length > 0 ? sections : [bodyEl];
      let vol = 1;
      for (let i = 0; i < targetSections.length; i++) {
        const sec = targetSections[i];
        // Skip wrapper sections that only contain sub-sections
        const directSubSections = Array.from(sec.children).filter(
          (c) => c.localName === "section",
        );
        if (directSubSections.length > 0) {
          const tEl = Array.from(sec.children).find((c) => c.localName === "title");
          const m = tEl?.textContent?.match(/(\d+)/);
          if (m) vol = Math.max(1, parseInt(m[1], 10) || vol);
          continue;
        }
        const titleEl = Array.from(sec.children).find(
          (c) => c.localName === "title",
        );
        const chTitle =
          titleEl?.textContent?.replace(/\s+/g, " ").trim() ||
          `Глава ${chapters.length + 1}`;
        const paras: string[] = [];
        for (const child of Array.from(sec.children)) {
          if (child.localName === "p" || child.localName === "subtitle") {
            const pTxt = Array.from(child.childNodes)
              .map((n) => {
                if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? "";
                if (n.nodeType === Node.ELEMENT_NODE) {
                  const el = n as Element;
                  const inner = el.textContent ?? "";
                  if (el.localName === "emphasis") return `*${inner}*`;
                  if (el.localName === "strong") return `**${inner}**`;
                  return inner;
                }
                return "";
              })
              .join("")
              .trim();
            if (pTxt) paras.push(pTxt);
          }
        }
        if (paras.length > 0) {
          chapters.push({
            title: chTitle,
            volumeNumber: vol,
            paragraphs: paras,
            images: [],
          });
        }
      }
    }

    return {
      bookTitle,
      chapters:
        chapters.length > 0
          ? chapters
          : [
              {
                title: bookTitle,
                volumeNumber: 1,
                paragraphs: [(xmlDoc.documentElement.textContent ?? "").trim()],
                images: [],
              },
            ],
    };
  }

  if (lower.endsWith(".epub")) {
    const entries = await extractAllZipEntries(file);
    const decoder = new TextDecoder("utf-8");
    const htmlEntries = Array.from(entries.entries())
      .filter(
        ([path]) =>
          /\.(x?html|htm)$/i.test(path) &&
          !/nav\.xhtml|toc\.xhtml|cover\.xhtml/i.test(path),
      )
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }));

    const chapters: ImportedChapterDraft[] = [];
    for (const [, bytes] of htmlEntries) {
      const htmlStr = decoder.decode(bytes);
      const doc = new DOMParser().parseFromString(htmlStr, "text/html");
      const hEl = doc.querySelector("h1, h2, title");
      const chTitle =
        hEl?.textContent?.trim() || `Глава ${chapters.length + 1}`;
      const paras = Array.from(doc.querySelectorAll("p"))
        .map((p) => parsePastedHtmlToRanobeText(p.outerHTML).trim())
        .filter(Boolean);
      if (paras.length > 0) {
        chapters.push({
          title: chTitle,
          volumeNumber: 1,
          paragraphs: paras,
          images: [],
        });
      }
    }

    return { bookTitle: baseTitle, chapters };
  }

  throw new Error(
    "Поддерживаются форматы .docx, .fb2, .epub, .md и .txt.",
  );
}

export function buildRanobeChapterStoryGraph(
  chapter: ImportedChapterDraft,
): StoryGraph {
  const layers: Layer[] = [
    {
      id: `prose-${Math.random().toString(36).slice(2, 8)}`,
      zIndex: 1,
      content: {
        type: "dialogue",
        text: chapter.paragraphs.join("\n\n"),
        style: "narrationBox",
        anchorX: 0.5,
        anchorY: 0.5,
        typingSpeedCps: 0,
      },
    },
  ];

  return {
    schemaVersion: 1,
    entryNodeId: "scene-1",
    renderMode: "lightNovel",
    variables: {},
    nodes: [
      {
        id: "scene-1",
        title: chapter.title || "Текст главы",
        kind: "ending",
        editorPos: { x: 80, y: 120 },
        layers,
        onEnterActions: [],
        viewportTriggers: [],
      },
    ],
    edges: [],
  };
}
