import { useMemo, useState } from "react";
import {
  Archive,
  CheckCircle2,
  Code2,
  Download,
  FileArchive,
  FileSpreadsheet,
  History,
  Replace,
  RotateCcw,
  Save,
  Upload,
} from "lucide-react";
import { fetchChapter } from "@/api/client";
import {
  buildZipBlob,
  downloadBlob,
  downloadTextFile,
  fetchAssetBytes,
  type ZipEntryInput,
} from "@/lib/zipArchive";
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
  ChapterSummary,
  Condition,
  ImageVariant,
  StateAction,
  StoryGraph,
} from "@/types/koma";

export interface LocalGraphSnapshot {
  id: string;
  label: string;
  createdAt: string;
  nodeCount: number;
  wordCount: number;
  graph: StoryGraph;
}

interface VNProductionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectSlug?: string;
  projectTitle: string;
  chapterSlug?: string;
  chapterTitle: string;
  chaptersList?: ChapterSummary[];
  coverUrl?: string | null;
  graph: StoryGraph;
  snapshots: LocalGraphSnapshot[];
  onApplyGraph: (nextGraph: StoryGraph, notice: string) => void;
  onCreateSnapshot: (label: string) => void;
  onRestoreSnapshot: (snap: LocalGraphSnapshot) => void;
}

type ProdTab = "export" | "localize" | "replace" | "history";

function sanitizeIdent(raw: string, fallback: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!clean) return fallback;
  return /^[0-9]/.test(clean) ? `n_${clean}` : clean;
}

function pickHighestResVariant(variants: ImageVariant[]): ImageVariant | null {
  if (!variants || variants.length === 0) return null;
  const webps = variants
    .filter((v) => v.format === "webp")
    .sort((a, b) => b.width - a.width);
  if (webps.length > 0) return webps[0];
  const sorted = [...variants].sort((a, b) => b.width - a.width);
  return sorted[0] ?? null;
}

function guessExtFromUrl(url: string, fallbackExt: string): string {
  const clean = url.split("?")[0].split("#")[0];
  const m = clean.match(/\.([a-zA-Z0-9]{2,5})$/);
  return m ? m[1].toLowerCase() : fallbackExt;
}

function escapeRenpyStr(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, "\\n");
}

function formatRenpyCondition(cond: Condition | undefined): string {
  if (!cond) return "";
  switch (cond.type) {
    case "compare": {
      const v = sanitizeIdent(cond.var, "var_x");
      const val =
        typeof cond.value === "boolean"
          ? cond.value
            ? "True"
            : "False"
          : typeof cond.value === "number"
            ? String(cond.value)
            : `"${escapeRenpyStr(String(cond.value))}"`;
      const opMap: Record<string, string> = {
        eq: "==",
        neq: "!=",
        gt: ">",
        gte: ">=",
        lt: "<",
        lte: "<=",
      };
      return `${v} ${opMap[cond.op] || "=="} ${val}`;
    }
    case "and":
      return `(${cond.conditions.map(formatRenpyCondition).filter(Boolean).join(" and ")})`;
    case "or":
      return `(${cond.conditions.map(formatRenpyCondition).filter(Boolean).join(" or ")})`;
    case "not":
      return `(not ${formatRenpyCondition(cond.condition)})`;
  }
}

function formatRenpyAction(act: StateAction): string {
  const v = sanitizeIdent(act.var, "var_x");
  switch (act.type) {
    case "set": {
      const lit =
        typeof act.value === "boolean"
          ? act.value
            ? "True"
            : "False"
          : typeof act.value === "number"
            ? String(act.value)
            : `"${escapeRenpyStr(String(act.value))}"`;
      return `$ ${v} = ${lit}`;
    }
    case "add":
      return `$ ${v} += ${act.delta}`;
    case "sub":
      return `$ ${v} -= ${act.delta}`;
    case "toggle":
      return `$ ${v} = not ${v}`;
  }
}

interface RenpyAssetRef {
  sourceUrl: string;
  relPath: string; // e.g. "images/bg_scene_1.webp" or "audio/bgm_1.mp3"
}

function generateRenpyScriptAndAssets(
  projectTitle: string,
  chapterTitle: string,
  graph: StoryGraph,
): { script: string; assets: RenpyAssetRef[] } {
  const lines: string[] = [];
  const assetMap = new Map<string, string>(); // sourceUrl -> relPath inside game/
  const assets: RenpyAssetRef[] = [];

  const registerAsset = (
    sourceUrl: string,
    folder: "images" | "audio",
    stem: string,
    fallbackExt: string,
  ): string => {
    const existing = assetMap.get(sourceUrl);
    if (existing) return existing;
    const ext = guessExtFromUrl(sourceUrl, fallbackExt);
    let candidate = `${folder}/${stem}.${ext}`;
    let idx = 2;
    const usedPaths = new Set(assetMap.values());
    while (usedPaths.has(candidate)) {
      candidate = `${folder}/${stem}_${idx}.${ext}`;
      idx++;
    }
    assetMap.set(sourceUrl, candidate);
    assets.push({ sourceUrl, relPath: candidate });
    return candidate;
  };

  lines.push(`# Generated by KOMA Visual Novel Studio`);
  lines.push(`# Title: ${projectTitle} - ${chapterTitle}`);
  lines.push("");
  lines.push(`# Built-in white flash transition so 'with flash' works out of the box`);
  lines.push(`define flash = Fade(0.1, 0.0, 0.5, color="#ffffff")`);
  lines.push("");

  // Characters (both explicit roster + auto-discovered speakers from dialogue lines)
  const charVarMap = new Map<string, string>();
  const usedCharIdents = new Set<string>(["flash", "start", "ending_return"]);

  const allocIdent = (base: string, fallback: string): string => {
    const stem = sanitizeIdent(base, fallback);
    let ident = stem;
    let n = 2;
    while (usedCharIdents.has(ident)) {
      ident = `${stem}_${n}`;
      n++;
    }
    usedCharIdents.add(ident);
    return ident;
  };

  (graph.characters ?? []).forEach((ch, i) => {
    const key = ch.name.trim().toLowerCase();
    if (!key || charVarMap.has(key)) return;
    const ident = allocIdent(ch.name, `char_${i + 1}`);
    charVarMap.set(key, ident);
    const col = ch.color || "#38bdf8";
    lines.push(
      `define ${ident} = Character("${escapeRenpyStr(ch.name)}", color="${col}")`,
    );
  });

  let adHocIdx = 1;
  for (const node of graph.nodes) {
    for (const l of node.layers) {
      if (l.content.type === "dialogue") {
        const spk = l.content.speaker?.trim();
        if (spk && !charVarMap.has(spk.toLowerCase())) {
          const ident = allocIdent(spk, `speaker_${adHocIdx++}`);
          charVarMap.set(spk.toLowerCase(), ident);
          lines.push(
            `define ${ident} = Character("${escapeRenpyStr(spk)}", color="#e2e8f0")`,
          );
        }
      }
    }
  }
  if (charVarMap.size > 0) lines.push("");

  // Image declarations (backgrounds + character emotion sprites)
  const imageDecls: string[] = [];
  const declaredImages = new Set<string>();

  for (const ch of graph.characters ?? []) {
    const charTag = sanitizeIdent(ch.name, `hero_${ch.id}`);
    for (const [emo, url] of Object.entries(ch.emotions ?? {})) {
      if (!url || url === "placeholder") continue;
      const emoTag = sanitizeIdent(emo, "neutral");
      const imgKey = `${charTag} ${emoTag}`;
      if (declaredImages.has(imgKey)) continue;
      declaredImages.add(imgKey);
      const rel = registerAsset(url, "images", `spr_${charTag}_${emoTag}`, "png");
      imageDecls.push(`image ${imgKey} = "${rel}"`);
    }
  }

  for (const node of graph.nodes) {
    const bgLayer = node.layers.find((l) => l.content.type === "tiledImage");
    if (bgLayer && bgLayer.content.type === "tiledImage") {
      const tile = bgLayer.content.tiles[0];
      const best = tile ? pickHighestResVariant(tile.variants) : null;
      if (best?.url) {
        const bgTag = `bg_${sanitizeIdent(node.id, "scene")}`;
        if (!declaredImages.has(bgTag)) {
          declaredImages.add(bgTag);
          const rel = registerAsset(best.url, "images", bgTag, "webp");
          imageDecls.push(`image ${bgTag} = "${rel}"`);
        }
      }
    }
    for (const sp of node.sprites ?? []) {
      const charTag = sanitizeIdent(sp.characterName, "hero");
      const emoTag = sanitizeIdent(sp.emotion || "default", "default");
      const imgKey = `${charTag} ${emoTag}`;
      if (!declaredImages.has(imgKey) && sp.imageUrl && sp.imageUrl !== "placeholder") {
        declaredImages.add(imgKey);
        const rel = registerAsset(
          sp.imageUrl,
          "images",
          `spr_${charTag}_${emoTag}`,
          "png",
        );
        imageDecls.push(`image ${imgKey} = "${rel}"`);
      }
    }
  }

  if (imageDecls.length > 0) {
    lines.push("# Image asset declarations (place files inside game/images/)");
    lines.push(...imageDecls);
    lines.push("");
  }

  // Variables
  for (const [k, def] of Object.entries(graph.variables ?? {})) {
    const ident = sanitizeIdent(k, "state_var");
    const init =
      typeof def.initial === "boolean"
        ? def.initial
          ? "True"
          : "False"
        : typeof def.initial === "number"
          ? String(def.initial)
          : `"${escapeRenpyStr(String(def.initial))}"`;
    lines.push(`default ${ident} = ${init}`);
  }
  if (Object.keys(graph.variables ?? {}).length > 0) lines.push("");

  const labelMap = new Map<string, string>();
  graph.nodes.forEach((n, idx) => {
    labelMap.set(n.id, `scene_${idx + 1}_${sanitizeIdent(n.id, "node")}`);
  });

  const entryLabel = labelMap.get(graph.entryNodeId) || "scene_1";
  lines.push(`label start:`);
  lines.push(`    jump ${entryLabel}`);
  lines.push("");

  let audIdx = 1;
  for (const node of graph.nodes) {
    const lbl = labelMap.get(node.id)!;
    lines.push(`label ${lbl}:`);
    lines.push(`    # ${node.title}`);

    for (const act of node.onEnterActions ?? []) {
      lines.push(`    ${formatRenpyAction(act)}`);
    }

    const bgLayer = node.layers.find((l) => l.content.type === "tiledImage");
    if (bgLayer && bgLayer.content.type === "tiledImage") {
      const transition =
        node.sceneEffect === "crossfade"
          ? " with dissolve"
          : node.sceneEffect === "fadeBlack"
            ? " with fade"
            : node.sceneEffect === "flashWhite"
              ? " with flash"
              : node.sceneEffect === "screenShake"
                ? " with hpunch"
                : "";
      const bgTag = `bg_${sanitizeIdent(node.id, "scene")}`;
      if (declaredImages.has(bgTag)) {
        lines.push(`    scene ${bgTag}${transition}`);
      }
    }

    for (const sp of node.sprites ?? []) {
      const pos =
        sp.slot === "left"
          ? " at left"
          : sp.slot === "right"
            ? " at right"
            : " at center";
      const charTag = sanitizeIdent(sp.characterName, "hero");
      const emoTag = sanitizeIdent(sp.emotion || "default", "default");
      const imgKey = `${charTag} ${emoTag}`;
      if (declaredImages.has(imgKey)) {
        lines.push(`    show ${imgKey}${pos}`);
      }
    }

    for (const l of node.layers) {
      if (l.content.type === "audio") {
        const ch =
          l.content.channel === "bgm" || l.content.channel === "ambient"
            ? "music"
            : "sound";
        if (l.content.action === "stop" || l.content.action === "fadeOut") {
          lines.push(
            `    stop ${ch} fadeout ${(l.content.crossfadeMs / 1000).toFixed(1)}`,
          );
        } else if (l.content.url) {
          const relAud = registerAsset(
            l.content.url,
            "audio",
            `${l.content.channel}_${audIdx++}`,
            "mp3",
          );
          lines.push(`    play ${ch} "${relAud}"`);
        }
      } else if (l.content.type === "dialogue") {
        const condExpr = formatRenpyCondition(l.visibleIf);
        const indent = condExpr ? "        " : "    ";
        if (condExpr) lines.push(`    if ${condExpr}:`);
        const spk = l.content.speaker?.trim();
        if (spk) {
          const knownVar = charVarMap.get(spk.toLowerCase());
          if (knownVar) {
            lines.push(`${indent}${knownVar} "${escapeRenpyStr(l.content.text)}"`);
          } else {
            lines.push(
              `${indent}"${escapeRenpyStr(spk)}" "${escapeRenpyStr(l.content.text)}"`,
            );
          }
        } else {
          lines.push(`${indent}"${escapeRenpyStr(l.content.text)}"`);
        }
      }
    }

    if (node.autoAdvanceMs && node.autoAdvanceMs > 0) {
      lines.push(`    pause ${(node.autoAdvanceMs / 1000).toFixed(2)}`);
    }

    const out = graph.edges.filter((e) => e.from === node.id);
    const choices = out.filter((e) => e.trigger.type === "choice");
    const nexts = out.filter((e) => e.trigger.type === "next");

    if (choices.length > 0) {
      lines.push(`    menu:`);
      for (const chEdge of choices) {
        if (chEdge.trigger.type !== "choice") continue;
        const cExpr = formatRenpyCondition(chEdge.condition);
        const condSuffix = cExpr ? ` if ${cExpr}` : "";
        lines.push(
          `        "${escapeRenpyStr(chEdge.trigger.label)}"${condSuffix}:`,
        );
        for (const a of chEdge.actions ?? []) {
          lines.push(`            ${formatRenpyAction(a)}`);
        }
        lines.push(
          `            jump ${labelMap.get(chEdge.to) || "ending_return"}`,
        );
      }
    } else if (nexts.length > 0) {
      for (const nx of nexts) {
        const cExpr = formatRenpyCondition(nx.condition);
        if (cExpr) {
          lines.push(`    if ${cExpr}:`);
          for (const a of nx.actions ?? []) {
            lines.push(`        ${formatRenpyAction(a)}`);
          }
          lines.push(`        jump ${labelMap.get(nx.to) || "ending_return"}`);
        } else {
          for (const a of nx.actions ?? []) {
            lines.push(`    ${formatRenpyAction(a)}`);
          }
          lines.push(`    jump ${labelMap.get(nx.to) || "ending_return"}`);
          break;
        }
      }
    } else {
      lines.push(`    return`);
    }
    lines.push("");
  }

  lines.push(`label ending_return:`);
  lines.push(`    return`);
  return { script: lines.join("\n"), assets };
}

async function inlineAssetUrlAsDataUri(
  url: string,
  cache: Map<string, string>,
): Promise<string> {
  if (!url || url.startsWith("data:") || url === "placeholder") return url;
  const cached = cache.get(url);
  if (cached) return cached;
  try {
    const abs = url.startsWith("/") ? `${window.location.origin}${url}` : url;
    const res = await fetch(abs);
    if (!res.ok) return abs;
    const blob = await res.blob();
    const dataUri = await new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
    cache.set(url, dataUri);
    return dataUri;
  } catch {
    return url.startsWith("/") ? `${window.location.origin}${url}` : url;
  }
}

interface StandaloneChapterPack {
  slug: string;
  title: string;
  graph: StoryGraph;
}

async function rewriteGraphAssets(
  rawGraph: StoryGraph,
  resolveAsset: (url: string, stem: string, fallbackExt: string) => Promise<string>,
): Promise<StoryGraph> {
  const graph: StoryGraph = structuredClone(rawGraph);

  if (graph.dialogueTheme?.frameImageUrl) {
    graph.dialogueTheme.frameImageUrl = await resolveAsset(
      graph.dialogueTheme.frameImageUrl,
      "dlg_frame",
      "png",
    );
  }
  if (graph.dialogueTheme?.customFontUrl) {
    graph.dialogueTheme.customFontUrl = await resolveAsset(
      graph.dialogueTheme.customFontUrl,
      "dlg_font",
      "woff2",
    );
  }

  for (const ch of graph.characters ?? []) {
    for (const [emo, u] of Object.entries(ch.emotions ?? {})) {
      if (u && u !== "placeholder") {
        ch.emotions[emo] = await resolveAsset(
          u,
          `char_${sanitizeIdent(ch.name, "hero")}_${sanitizeIdent(emo, "emo")}`,
          "png",
        );
      }
    }
    if (ch.voiceBlipUrl) {
      ch.voiceBlipUrl = await resolveAsset(
        ch.voiceBlipUrl,
        `blip_${sanitizeIdent(ch.name, "hero")}`,
        "wav",
      );
    }
  }

  for (const node of graph.nodes) {
    if (node.voiceBlipUrl) {
      node.voiceBlipUrl = await resolveAsset(
        node.voiceBlipUrl,
        `blip_${sanitizeIdent(node.id, "node")}`,
        "wav",
      );
    }
    for (const sp of node.sprites ?? []) {
      if (sp.imageUrl && sp.imageUrl !== "placeholder") {
        sp.imageUrl = await resolveAsset(
          sp.imageUrl,
          `spr_${sanitizeIdent(sp.characterName, "sp")}`,
          "png",
        );
      }
    }
    for (const layer of node.layers) {
      if (layer.content.type === "tiledImage") {
        const t = layer.content.tiles[0];
        if (t && t.variants.length > 0) {
          // Pick HIGHEST desktop resolution variant (1920w / 1280w WebP) instead of 480w!
          const best = pickHighestResVariant(t.variants);
          if (best) {
            const clonedBest = { ...best };
            clonedBest.url = await resolveAsset(
              clonedBest.url,
              `bg_${sanitizeIdent(node.id, "scene")}`,
              "webp",
            );
            t.variants = [clonedBest];
          }
        }
      } else if (layer.content.type === "audio" && layer.content.url) {
        layer.content.url = await resolveAsset(
          layer.content.url,
          `aud_${sanitizeIdent(node.id, "scene")}_${layer.content.channel}`,
          "mp3",
        );
      }
    }
  }

  return graph;
}

function renderStandalonePlayerHtml(
  gameId: string,
  projectTitle: string,
  chapters: StandaloneChapterPack[],
): string {
  const safeChaptersJson = JSON.stringify(chapters).replace(/</g, "\\u003c");
  const safeGameId = JSON.stringify(gameId);
  const firstTitle = chapters[0]?.title ?? "";
  const escTitle = `${projectTitle}${firstTitle ? ` - ${firstTitle}` : ""}`
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${escTitle}</title>
<style id="customFontStyle"></style>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#05080f;color:#f1f5f9;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:12px;overflow-x:hidden}
  body.fs-mode{padding:0;background:#000}
  .wrap{width:100%;max-width:min(1180px,calc(85dvh * 1.7778));display:flex;flex-direction:column;gap:10px}
  body.fs-mode .wrap{max-width:min(100vw,calc(100dvh * 1.7778));gap:0}
  body.fs-mode .hud{display:none}
  .stage{position:relative;width:100%;aspect-ratio:16/9;background:#090e18;border:1px solid rgba(255,255,255,.18);border-radius:12px;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,.78);cursor:pointer;user-select:none}
  body.fs-mode .stage{border:none;border-radius:0;max-height:100dvh}
  .cam{position:absolute;inset:0;width:100%;height:100%}
  .bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  .bg-contain{object-fit:contain;background:#070b12}
  .bg-blur{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;transform:scale(1.1);filter:blur(24px) brightness(.5)}
  .sprites{position:absolute;inset:0;pointer-events:none}
  .sp{position:absolute;height:84%;width:auto;transform:translateX(-50%);transform-origin:bottom center;object-fit:contain;object-position:bottom;transition:opacity .22s,filter .25s}
  .sp.dim{filter:brightness(.62)}
  #weatherCv{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:12}
  #flashOv{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none;z-index:25;transition:opacity .55s ease-out}
  .box{position:absolute;left:3%;right:3%;bottom:18px;z-index:20;background:rgba(9,13,20,.9);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.22);border-radius:10px;padding:14px 18px;min-height:104px;display:flex;flex-direction:column}
  .spk-row{display:flex;width:100%;margin-bottom:7px}
  .spk{display:inline-block;background:#38bdf8;color:#06090f;font-weight:800;font-size:12px;letter-spacing:.06em;text-transform:uppercase;padding:3px 10px;border-radius:5px}
  .txt{font-size:16px;line-height:1.55;white-space:pre-wrap}
  .choices{position:absolute;inset:0;z-index:30;background:rgba(5,8,15,.62);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px}
  .ch-btn{width:100%;max-width:540px;background:rgba(15,23,42,.95);color:#f8fafc;border:1px solid rgba(56,189,248,.55);border-radius:10px;padding:12px 18px;font-size:14px;font-weight:600;cursor:pointer;text-align:left;transition:.15s}
  .ch-btn:hover{background:#0284c7;border-color:#fff}
  .hud{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;font-size:12px;color:#94a3b8}
  .btn{background:#111827;color:#e2e8f0;border:1px solid rgba(255,255,255,.18);border-radius:7px;padding:6px 11px;font-size:12px;font-weight:600;cursor:pointer}
  .btn:hover{border-color:#38bdf8;color:#fff}
  .log{position:fixed;inset:0;z-index:60;background:rgba(3,6,12,.88);display:none;align-items:center;justify-content:center;padding:20px}
  .log-card{width:100%;max-width:680px;max-height:80dvh;overflow-y:auto;background:#0f172a;border:1px solid rgba(255,255,255,.2);border-radius:12px;padding:18px;display:flex;flex-direction:column;gap:10px}
  @keyframes fxCrossfade{from{opacity:0}to{opacity:1}}
  @keyframes fxFadeBlack{0%{filter:brightness(0)}100%{filter:brightness(1)}}
  @keyframes fxZoomIn{from{opacity:0;transform:scale(1.07)}to{opacity:1;transform:scale(1)}}
  @keyframes fxZoomOut{from{opacity:0;transform:scale(.93)}to{opacity:1;transform:scale(1)}}
  @keyframes fxSlideLeft{from{opacity:0;transform:translateX(36px)}to{opacity:1;transform:translateX(0)}}
  @keyframes fxShake{0%,100%{transform:translateX(0)}20%{transform:translateX(-10px)}40%{transform:translateX(10px)}60%{transform:translateX(-6px)}80%{transform:translateX(6px)}}
  @keyframes fxKenBurns{from{transform:scale(1) translateX(0)}to{transform:scale(1.08) translateX(-12px)}}
  .fx-crossfade{animation:fxCrossfade .28s ease-out}
  .fx-fadeBlack{animation:fxFadeBlack .45s ease-out}
  .fx-zoomIn{animation:fxZoomIn .5s cubic-bezier(.22,1,.36,1)}
  .fx-zoomOut{animation:fxZoomOut .46s cubic-bezier(.22,1,.36,1)}
  .fx-slideLeft{animation:fxSlideLeft .3s cubic-bezier(.22,1,.36,1)}
  .fx-screenShake{animation:fxShake .44s ease-in-out}
  .fx-kenBurns .bg{animation:fxKenBurns 12s linear forwards}
</style>
</head>
<body>
<div class="wrap">
  <div class="hud">
    <span id="hudTitle">${escTitle}</span>
    <div style="display:flex;flex-wrap:wrap;gap:6px">
      <button class="btn" id="btnBack">← Назад</button>
      <button class="btn" id="btnHide" title="Клавиша H">Скрыть окно (H)</button>
      <button class="btn" id="btnSave">Сохранить</button>
      <button class="btn" id="btnLoad">Загрузить</button>
      <button class="btn" id="btnLog">История</button>
      <button class="btn" id="btnFs" title="Клавиша F">Полный экран</button>
      <button class="btn" id="btnRestart">Сначала</button>
    </div>
  </div>
  <div class="stage" id="stage">
    <div class="cam" id="camWrap">
      <img id="bgBlur" class="bg-blur" style="display:none" alt=""/>
      <img id="bgImg" class="bg" style="display:none" alt=""/>
      <div class="sprites" id="sprites"></div>
    </div>
    <canvas id="weatherCv"></canvas>
    <div id="flashOv"></div>
    <div class="box" id="dlgBox" style="display:none">
      <div class="spk-row" id="spkRow" style="display:none"><span id="spkBadge" class="spk"></span></div>
      <div id="dlgText" class="txt"></div>
    </div>
    <div class="choices" id="choicesWrap" style="display:none"></div>
  </div>
</div>
<div class="log" id="logModal" onclick="this.style.display='none'">
  <div class="log-card" onclick="event.stopPropagation()">
    <strong>История диалогов</strong>
    <div id="logList" style="display:flex;flex-direction:column;gap:8px;font-size:13px"></div>
  </div>
</div>
<script>
const GAME_ID = ${safeGameId};
const SAVE_KEY = "koma_standalone_save_" + GAME_ID;
const CHAPTERS = ${safeChaptersJson};
let chIdx = 0;
let GRAPH = CHAPTERS[0].graph;
let state = {};
let history = [];
let backlog = [];
let lastLoggedKey = "";
let nodeId = GRAPH.entryNodeId;
let lineIdx = 0;
let typed = 0;
let boxHidden = false;
let typeTimer = null;
let autoTimer = null;
let bgmEl = null;
let bgmUrl = "";
let ambientEl = null;
let ambientUrl = "";
let activeSfx = [];
let weatherRaf = 0;
let weatherKind = "none";
let weatherParticles = [];

function hexToRgba(hex, alpha) {
  if (!hex || typeof hex !== "string" || !hex.startsWith("#")) return hex || "rgba(9,13,20," + alpha + ")";
  let c = hex.slice(1);
  if (c.length === 3) c = c[0]+c[0]+c[1]+c[1]+c[2]+c[2];
  const n = parseInt(c, 16);
  if (isNaN(n)) return "rgba(9,13,20," + alpha + ")";
  return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + alpha + ")";
}

function applyDialogueTheme(spkColorOverride) {
  const th = GRAPH.dialogueTheme || {};
  const box = document.getElementById("dlgBox");
  const spkRow = document.getElementById("spkRow");
  const spk = document.getElementById("spkBadge");
  const txt = document.getElementById("dlgText");
  const stage = document.getElementById("stage");
  const aspect = GRAPH.stageAspect === "16:10" ? "16/10" : GRAPH.stageAspect === "4:3" ? "4/3" : "16/9";
  stage.style.aspectRatio = aspect;

  if (th.customFontUrl) {
    document.getElementById("customFontStyle").textContent =
      "@font-face{font-family:'KomaCustomVNFont';src:url('" + th.customFontUrl + "');font-display:swap;}";
  }

  const alpha = Math.max(0, Math.min(1, (th.bgOpacity ?? 90) / 100));
  const c1 = hexToRgba(th.bgColor || "#090d14", alpha);
  const c2 = hexToRgba(th.bgColorEnd || "#1e293b", alpha);

  box.style.backgroundImage = "none";
  if (th.bgType === "gradient") {
    box.style.background = "linear-gradient(135deg, " + c1 + ", " + c2 + ")";
    box.style.backdropFilter = "blur(8px)";
  } else if (th.bgType === "glass") {
    box.style.background = c1;
    box.style.backdropFilter = "blur(18px) saturate(140%)";
  } else if (th.bgType === "imageFrame" && th.frameImageUrl) {
    box.style.backgroundColor = c1;
    box.style.backgroundImage = "url('" + th.frameImageUrl + "')";
    box.style.backgroundSize = "100% 100%";
    box.style.backdropFilter = "none";
  } else {
    box.style.background = c1;
    box.style.backdropFilter = "blur(6px)";
  }

  box.style.border = (th.borderWidth ?? 1) + "px solid " + (th.borderColor || "rgba(255,255,255,.22)");
  box.style.borderRadius = (th.borderRadius ?? 10) + "px";
  box.style.bottom = (th.bottomOffset ?? 18) + "px";

  const ff = th.fontFamily === "custom" && th.customFontUrl
    ? "'KomaCustomVNFont', sans-serif"
    : th.fontFamily === "serif"
      ? "Georgia, 'Times New Roman', serif"
      : th.fontFamily === "mono"
        ? "ui-monospace, SFMono-Regular, Consolas, monospace"
        : "system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  txt.style.fontFamily = ff;
  txt.style.fontSize = (th.fontSize || 16) + "px";
  txt.style.color = th.textColor || "#f1f5f9";

  const pos = th.nameplatePos || "left";
  spkRow.style.justifyContent = pos === "center" ? "center" : pos === "right" ? "flex-end" : "flex-start";
  spk.style.background = spkColorOverride || th.nameplateBg || "#38bdf8";
  spk.style.color = th.nameplateText || "#06090f";
  spk.style.fontFamily = ff;
}

function startWeather(kind, params) {
  cancelAnimationFrame(weatherRaf);
  const cv = document.getElementById("weatherCv");
  const ctx = cv.getContext("2d");
  weatherKind = kind || "none";
  if (!weatherKind || weatherKind === "none") {
    ctx.clearRect(0, 0, cv.width, cv.height);
    return;
  }
  const p = params || {};
  const intensity = p.intensity ?? 1;
  const speedMul = p.speed ?? 1;
  const wind = p.wind ?? 0;
  const alphaMul = p.opacity ?? 1;
  const count = Math.max(12, Math.min(180, Math.round(65 * intensity)));
  cv.width = 960; cv.height = 540;
  weatherParticles = Array.from({ length: count }, () => ({
    x: Math.random() * cv.width,
    y: Math.random() * cv.height,
    r: 1.5 + Math.random() * 3.2 * (p.scale ?? 1),
    vy: (1.5 + Math.random() * 3.5) * speedMul,
    vx: wind * 2 + (Math.random() - 0.5) * 1.2,
    ph: Math.random() * Math.PI * 2,
  }));
  let flashTick = 0;
  function loop() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (weatherKind === "rain") {
      ctx.strokeStyle = "rgba(180,215,255," + (0.42 * alphaMul) + ")";
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (const d of weatherParticles) {
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x + wind * 5, d.y + 14);
        d.x += d.vx + wind * 2.5; d.y += d.vy * 4.2;
        if (d.y > cv.height) { d.y = -15; d.x = Math.random() * cv.width; }
        if (d.x > cv.width) d.x = 0; else if (d.x < 0) d.x = cv.width;
      }
      ctx.stroke();
    } else if (weatherKind === "snow" || weatherKind === "petals" || weatherKind === "sparks") {
      ctx.fillStyle = weatherKind === "petals"
        ? "rgba(255,182,205," + (0.72 * alphaMul) + ")"
        : weatherKind === "sparks"
          ? "rgba(255,190,92," + (0.8 * alphaMul) + ")"
          : "rgba(245,250,255," + (0.72 * alphaMul) + ")";
      for (const d of weatherParticles) {
        d.ph += 0.03;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
        d.x += d.vx + Math.sin(d.ph) * 0.7;
        d.y += weatherKind === "sparks" ? -d.vy * 0.9 : d.vy * 0.85;
        if (weatherKind === "sparks" && d.y < -10) { d.y = cv.height + 8; d.x = Math.random() * cv.width; }
        else if (d.y > cv.height + 10) { d.y = -8; d.x = Math.random() * cv.width; }
      }
    } else if (weatherKind === "fog" || weatherKind === "sunbeams") {
      const g = ctx.createLinearGradient(0, 0, cv.width, cv.height);
      if (weatherKind === "sunbeams") {
        g.addColorStop(0, "rgba(255,228,165," + (0.22 * alphaMul) + ")");
        g.addColorStop(1, "rgba(255,228,165,0)");
      } else {
        g.addColorStop(0, "rgba(205,220,235," + (0.12 * alphaMul) + ")");
        g.addColorStop(0.6, "rgba(205,220,235," + (0.24 * alphaMul) + ")");
        g.addColorStop(1, "rgba(205,220,235,0.06)");
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cv.width, cv.height);
    } else if (weatherKind === "lightning") {
      flashTick++;
      if (flashTick % 160 < 4) {
        ctx.fillStyle = "rgba(235,245,255," + (0.55 * alphaMul) + ")";
        ctx.fillRect(0, 0, cv.width, cv.height);
      }
    } else if (weatherKind === "filmGrain") {
      ctx.fillStyle = "rgba(255,255,255," + (0.06 * alphaMul) + ")";
      for (let i = 0; i < 240; i++) {
        ctx.fillRect(Math.random() * cv.width, Math.random() * cv.height, 2, 2);
      }
    }
    weatherRaf = requestAnimationFrame(loop);
  }
  weatherRaf = requestAnimationFrame(loop);
}

function stopAllAudio() {
  if (bgmEl) { bgmEl.pause(); bgmEl = null; bgmUrl = ""; }
  if (ambientEl) { ambientEl.pause(); ambientEl = null; ambientUrl = ""; }
  for (const s of activeSfx) { try { s.pause(); } catch {} }
  activeSfx = [];
}

function initVars() {
  state = {};
  for (const [k, d] of Object.entries(GRAPH.variables || {})) state[k] = d.initial;
}
function evalCond(c) {
  if (!c) return true;
  if (c.type === "compare") {
    const v = state[c.var];
    if (c.op === "eq") return v === c.value;
    if (c.op === "neq") return v !== c.value;
    if (c.op === "gt") return Number(v) > Number(c.value);
    if (c.op === "gte") return Number(v) >= Number(c.value);
    if (c.op === "lt") return Number(v) < Number(c.value);
    if (c.op === "lte") return Number(v) <= Number(c.value);
  }
  if (c.type === "and") return (c.conditions || []).every(evalCond);
  if (c.type === "or") return (c.conditions || []).some(evalCond);
  if (c.type === "not") return !evalCond(c.condition);
  return true;
}
function runActions(acts) {
  for (const a of (acts || [])) {
    if (a.type === "set") state[a.var] = a.value;
    if (a.type === "add") state[a.var] = Number(state[a.var] ?? 0) + a.delta;
    if (a.type === "sub") state[a.var] = Number(state[a.var] ?? 0) - a.delta;
    if (a.type === "toggle") state[a.var] = !state[a.var];
  }
}
function getNode(id) { return (GRAPH.nodes || []).find(n => n.id === id); }
function getDialogues(node) {
  return (node.layers || []).filter(l => l.content.type === "dialogue" && evalCond(l.visibleIf));
}
function playBlip(pitch, blipUrl) {
  try {
    if (blipUrl) {
      const b = new Audio(blipUrl);
      b.volume = 0.25;
      b.play().catch(()=>{});
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    window._ac = window._ac || new Ctx();
    const ctx = window._ac;
    const base = pitch === "deep" ? 220 : pitch === "bright" ? 460 : 330;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "triangle"; o.frequency.value = base + (Math.random() - 0.5) * 30;
    g.gain.setValueAtTime(0.05, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.035);
    o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.038);
  } catch {}
}

function syncSceneAudio(n) {
  for (const s of activeSfx) { try { s.pause(); } catch {} }
  activeSfx = [];
  for (const l of (n.layers || [])) {
    if (l.content.type !== "audio") continue;
    const ch = l.content.channel;
    const act = l.content.action || "play";
    const vol = Math.max(0, Math.min(1, l.content.volume ?? 0.6));
    if (act === "stop" || act === "fadeOut") {
      if (ch === "bgm" && bgmEl) { bgmEl.pause(); bgmEl = null; bgmUrl = ""; }
      else if (ch === "ambient" && ambientEl) { ambientEl.pause(); ambientEl = null; ambientUrl = ""; }
      continue;
    }
    if (!l.content.url) continue;
    if (ch === "bgm") {
      if (bgmEl && bgmUrl === l.content.url) { bgmEl.volume = vol; continue; }
      if (bgmEl) bgmEl.pause();
      bgmEl = new Audio(l.content.url);
      bgmUrl = l.content.url;
      bgmEl.loop = l.content.loopTrack ?? true;
      bgmEl.volume = vol;
      bgmEl.play().catch(()=>{});
    } else if (ch === "ambient") {
      if (ambientEl && ambientUrl === l.content.url) { ambientEl.volume = vol; continue; }
      if (ambientEl) ambientEl.pause();
      ambientEl = new Audio(l.content.url);
      ambientUrl = l.content.url;
      ambientEl.loop = l.content.loopTrack ?? true;
      ambientEl.volume = vol;
      ambientEl.play().catch(()=>{});
    } else {
      const s = new Audio(l.content.url);
      s.loop = Boolean(l.content.loopTrack);
      s.volume = vol;
      s.play().catch(()=>{});
      activeSfx.push(s);
    }
  }
}

function triggerSceneEffect(effect) {
  const cam = document.getElementById("camWrap");
  const flash = document.getElementById("flashOv");
  cam.className = "cam";
  void cam.offsetWidth;
  if (effect === "flashWhite") {
    flash.style.transition = "none";
    flash.style.opacity = "0.88";
    requestAnimationFrame(() => {
      flash.style.transition = "opacity .6s ease-out";
      flash.style.opacity = "0";
    });
  } else if (effect && effect !== "none") {
    cam.className = "cam fx-" + effect;
  }
}

function enterNode(id, pushHist = true) {
  const n = getNode(id);
  if (!n) return;
  if (pushHist) history.push({ chIdx, nodeId, lineIdx, state: JSON.parse(JSON.stringify(state)) });
  nodeId = id;
  lineIdx = 0;
  boxHidden = false;
  runActions(n.onEnterActions);
  syncSceneAudio(n);
  startWeather(n.weatherEffect, n.weatherParams);
  triggerSceneEffect(n.sceneEffect);
  render(false);
}

function loadChapter(targetIdx, pushHist = false) {
  if (targetIdx < 0 || targetIdx >= CHAPTERS.length) return;
  if (pushHist) history.push({ chIdx, nodeId, lineIdx, state: JSON.parse(JSON.stringify(state)) });
  stopAllAudio();
  chIdx = targetIdx;
  GRAPH = CHAPTERS[chIdx].graph;
  initVars();
  enterNode(GRAPH.entryNodeId, false);
}

function render(isSteppingBack) {
  clearInterval(typeTimer); clearTimeout(autoTimer);
  const n = getNode(nodeId);
  if (!n) return;
  const chPrefix = CHAPTERS.length > 1 ? (CHAPTERS[chIdx].title + " · ") : "";
  document.getElementById("hudTitle").textContent = chPrefix + (n.title || "");
  const bgL = (n.layers || []).find(l => l.content.type === "tiledImage");
  const bgImg = document.getElementById("bgImg");
  const bgBlur = document.getElementById("bgBlur");
  const bgUrl = bgL && bgL.content.tiles && bgL.content.tiles[0] && bgL.content.tiles[0].variants[0] ? bgL.content.tiles[0].variants[0].url : "";
  if (bgUrl) {
    bgImg.src = bgUrl;
    bgImg.style.display = "block";
    if (n.bgFit === "containBlur") {
      bgBlur.src = bgUrl;
      bgBlur.style.display = "block";
      bgImg.className = "bg bg-contain";
    } else if (n.bgFit === "contain") {
      bgBlur.style.display = "none";
      bgImg.className = "bg bg-contain";
    } else {
      bgBlur.style.display = "none";
      bgImg.className = "bg";
    }
  } else {
    bgImg.style.display = "none";
    bgBlur.style.display = "none";
  }

  const dlgs = getDialogues(n);
  const curDlg = dlgs[lineIdx];
  const activeSpk = curDlg && curDlg.content.speaker ? curDlg.content.speaker.trim().toLowerCase() : "";
  const activeEmo = curDlg ? curDlg.content.speakerEmotion : "";
  const spkCharDef = activeSpk ? (GRAPH.characters || []).find(c => c.name.trim().toLowerCase() === activeSpk) : null;
  applyDialogueTheme(spkCharDef ? spkCharDef.color : null);

  const spWrap = document.getElementById("sprites");
  spWrap.innerHTML = "";
  for (const sp of (n.sprites || [])) {
    const chDef = (GRAPH.characters || []).find(c => c.id === sp.characterId || c.name.trim().toLowerCase() === sp.characterName.trim().toLowerCase());
    const isSpk = activeSpk && sp.characterName.trim().toLowerCase() === activeSpk;
    let url = sp.imageUrl;
    if (chDef) {
      if (isSpk && activeEmo && chDef.emotions && chDef.emotions[activeEmo]) url = chDef.emotions[activeEmo];
      else if (sp.emotion && chDef.emotions && chDef.emotions[sp.emotion]) url = chDef.emotions[sp.emotion];
    }
    if (!url || url === "placeholder") continue;
    const img = document.createElement("img");
    img.src = url;
    img.className = "sp" + (activeSpk && !isSpk ? " dim" : "");
    const x = sp.x != null ? sp.x : (sp.slot === "left" ? 0.24 : sp.slot === "right" ? 0.76 : 0.5);
    const scale = sp.scale != null ? sp.scale : 1;
    const flip = sp.flipX ? -1 : 1;
    img.style.left = (x * 100) + "%";
    img.style.bottom = ((1 - (sp.y != null ? sp.y : 1)) * 100) + "%";
    img.style.transform = "translateX(-50%) scale(" + (scale * flip) + "," + scale + ")";
    if (sp.opacity != null) img.style.opacity = String(sp.opacity);
    spWrap.appendChild(img);
  }

  const box = document.getElementById("dlgBox");
  const spkRow = document.getElementById("spkRow");
  const spkEl = document.getElementById("spkBadge");
  const txtEl = document.getElementById("dlgText");
  const chWrap = document.getElementById("choicesWrap");
  chWrap.style.display = "none";

  if (curDlg) {
    box.style.display = boxHidden ? "none" : "flex";
    if (curDlg.content.speaker) {
      spkRow.style.display = "flex";
      spkEl.textContent = curDlg.content.speaker;
    } else {
      spkRow.style.display = "none";
    }
    const full = curDlg.content.text || "";
    const logKey = chIdx + ":" + nodeId + ":" + lineIdx;
    if (!isSteppingBack && lastLoggedKey !== logKey) {
      lastLoggedKey = logKey;
      backlog.push({ spk: curDlg.content.speaker, text: full });
    }
    const cps = curDlg.content.typingSpeedCps != null ? curDlg.content.typingSpeedCps : (n.typingSpeedCps != null ? n.typingSpeedCps : 48);
    const pitch = curDlg.content.voicePitch || (spkCharDef ? spkCharDef.voicePitch : null);
    const blipUrl = (spkCharDef && spkCharDef.voiceBlipUrl) || n.voiceBlipUrl || "";
    if (cps === 0 || isSteppingBack) {
      typed = full.length;
      txtEl.textContent = full;
      scheduleChoicesOrAuto(n, dlgs);
    } else {
      typed = 0;
      txtEl.textContent = "";
      typeTimer = setInterval(() => {
        typed++;
        txtEl.textContent = full.slice(0, typed);
        if ((pitch && pitch !== "none") || blipUrl) playBlip(pitch, blipUrl);
        if (typed >= full.length) {
          clearInterval(typeTimer);
          scheduleChoicesOrAuto(n, dlgs);
        }
      }, Math.max(12, Math.round(1000 / Math.max(10, cps))));
    }
  } else {
    box.style.display = "none";
    scheduleChoicesOrAuto(n, dlgs);
  }
}

function scheduleChoicesOrAuto(n, dlgs) {
  const isLastLine = lineIdx >= dlgs.length - 1;
  if (!isLastLine) {
    if (n.autoAdvanceMs > 0) autoTimer = setTimeout(advance, n.autoAdvanceMs);
    return;
  }
  const out = (GRAPH.edges || []).filter(e => e.from === n.id && evalCond(e.condition));
  const choices = out.filter(e => e.trigger.type === "choice");
  if (choices.length > 0) {
    const chWrap = document.getElementById("choicesWrap");
    chWrap.innerHTML = "";
    chWrap.style.display = boxHidden ? "none" : "flex";
    choices.forEach((c, idx) => {
      const b = document.createElement("button");
      b.className = "ch-btn";
      b.textContent = (idx + 1) + ". " + c.trigger.label;
      b.onclick = (ev) => { ev.stopPropagation(); runActions(c.actions); enterNode(c.to); };
      chWrap.appendChild(b);
    });
  } else if (n.autoAdvanceMs > 0) {
    autoTimer = setTimeout(advance, n.autoAdvanceMs);
  }
}

function advance() {
  if (boxHidden) {
    boxHidden = false;
    document.getElementById("dlgBox").style.display = "flex";
    return;
  }
  const n = getNode(nodeId);
  if (!n) return;
  const dlgs = getDialogues(n);
  const curDlg = dlgs[lineIdx];
  if (curDlg && typed < (curDlg.content.text || "").length) {
    clearInterval(typeTimer);
    typed = curDlg.content.text.length;
    document.getElementById("dlgText").textContent = curDlg.content.text;
    scheduleChoicesOrAuto(n, dlgs);
    return;
  }
  if (lineIdx < dlgs.length - 1) {
    history.push({ chIdx, nodeId, lineIdx, state: JSON.parse(JSON.stringify(state)) });
    lineIdx++;
    render(false);
    return;
  }
  const out = (GRAPH.edges || []).filter(e => e.from === n.id && evalCond(e.condition));
  if (out.some(e => e.trigger.type === "choice")) return;
  const nx = out.find(e => e.trigger.type === "next");
  if (nx) {
    runActions(nx.actions);
    enterNode(nx.to);
  } else if (chIdx + 1 < CHAPTERS.length) {
    loadChapter(chIdx + 1, true);
  }
}

function stepBack() {
  const prev = history.pop();
  if (!prev) return;
  if (prev.chIdx !== chIdx) {
    stopAllAudio();
    chIdx = prev.chIdx;
    GRAPH = CHAPTERS[chIdx].graph;
  }
  state = prev.state;
  nodeId = prev.nodeId;
  lineIdx = prev.lineIdx;
  const n = getNode(nodeId);
  if (n) { syncSceneAudio(n); startWeather(n.weatherEffect, n.weatherParams); }
  render(true);
}

function toggleHideBox() {
  boxHidden = !boxHidden;
  const n = getNode(nodeId);
  const dlgs = n ? getDialogues(n) : [];
  if (dlgs[lineIdx]) {
    document.getElementById("dlgBox").style.display = boxHidden ? "none" : "flex";
  }
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(()=>{});
  else document.documentElement.requestFullscreen().catch(()=>{});
}

document.addEventListener("fullscreenchange", () => {
  document.body.classList.toggle("fs-mode", Boolean(document.fullscreenElement));
});

window.addEventListener("keydown", (e) => {
  if (document.getElementById("logModal").style.display === "flex") {
    if (e.key === "Escape") document.getElementById("logModal").style.display = "none";
    return;
  }
  if (e.key === " " || e.key === "Enter" || e.key === "ArrowRight") {
    e.preventDefault();
    advance();
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    stepBack();
  } else if (e.key.toLowerCase() === "h") {
    e.preventDefault();
    toggleHideBox();
  } else if (e.key.toLowerCase() === "f") {
    e.preventDefault();
    toggleFullscreen();
  } else if (["1","2","3","4"].includes(e.key)) {
    const btns = document.querySelectorAll("#choicesWrap .ch-btn");
    const target = btns[Number(e.key) - 1];
    if (target && document.getElementById("choicesWrap").style.display === "flex") {
      e.preventDefault();
      target.click();
    }
  }
});

document.getElementById("stage").onclick = advance;
document.getElementById("btnBack").onclick = stepBack;
document.getElementById("btnHide").onclick = toggleHideBox;
document.getElementById("btnFs").onclick = toggleFullscreen;
document.getElementById("btnRestart").onclick = () => {
  history = []; backlog = []; lastLoggedKey = "";
  loadChapter(0, false);
};
document.getElementById("btnSave").onclick = () => {
  localStorage.setItem(SAVE_KEY, JSON.stringify({ chIdx, nodeId, lineIdx, state, backlog: backlog.slice(-50) }));
  alert("Прогресс сохранён!");
};
document.getElementById("btnLoad").onclick = () => {
  const raw = localStorage.getItem(SAVE_KEY);
  if (!raw) return alert("Нет сохранений для этой новеллы.");
  const d = JSON.parse(raw);
  chIdx = d.chIdx || 0;
  GRAPH = (CHAPTERS[chIdx] || CHAPTERS[0]).graph;
  nodeId = d.nodeId; lineIdx = d.lineIdx || 0; state = d.state || {};
  backlog = Array.isArray(d.backlog) ? d.backlog : backlog;
  const n = getNode(nodeId);
  if (n) { syncSceneAudio(n); startWeather(n.weatherEffect, n.weatherParams); }
  render(true);
};
document.getElementById("btnLog").onclick = () => {
  const list = document.getElementById("logList");
  list.innerHTML = backlog.slice(-50).map(b => "<div>" + (b.spk ? "<b>" + b.spk + ":</b> " : "") + b.text + "</div>").join("");
  document.getElementById("logModal").style.display = "flex";
};
initVars();
enterNode(GRAPH.entryNodeId, false);
</script>
</body>
</html>`;
}

async function buildSingleFileHtml5Bundle(
  gameId: string,
  projectTitle: string,
  chapters: StandaloneChapterPack[],
): Promise<string> {
  const cache = new Map<string, string>();
  const resolvedChapters: StandaloneChapterPack[] = [];
  for (const ch of chapters) {
    const rewritten = await rewriteGraphAssets(ch.graph, (u) =>
      inlineAssetUrlAsDataUri(u, cache),
    );
    resolvedChapters.push({ slug: ch.slug, title: ch.title, graph: rewritten });
  }
  return renderStandalonePlayerHtml(gameId, projectTitle, resolvedChapters);
}

async function buildZipWebBundle(
  gameId: string,
  projectTitle: string,
  chapters: StandaloneChapterPack[],
): Promise<Blob> {
  const entries: ZipEntryInput[] = [];
  const urlToRelPath = new Map<string, string>();
  let assetCounter = 1;

  const resolveExternalAsset = async (
    url: string,
    stem: string,
    fallbackExt: string,
  ): Promise<string> => {
    if (!url || url.startsWith("data:") || url === "placeholder") return url;
    const cached = urlToRelPath.get(url);
    if (cached) return cached;
    const bytes = await fetchAssetBytes(url);
    if (!bytes) return url;
    const ext = guessExtFromUrl(url, fallbackExt);
    const rel = `assets/${String(assetCounter++).padStart(3, "0")}_${stem}.${ext}`;
    urlToRelPath.set(url, rel);
    entries.push({ path: rel, data: bytes });
    return rel;
  };

  const resolvedChapters: StandaloneChapterPack[] = [];
  for (const ch of chapters) {
    const rewritten = await rewriteGraphAssets(ch.graph, resolveExternalAsset);
    resolvedChapters.push({ slug: ch.slug, title: ch.title, graph: rewritten });
  }

  const indexHtml = renderStandalonePlayerHtml(
    gameId,
    projectTitle,
    resolvedChapters,
  );
  entries.unshift({ path: "index.html", data: indexHtml });
  return buildZipBlob(entries);
}

function collectGraphMediaUrls(graph: StoryGraph, bucket: Set<string>): void {
  const add = (u?: string | null) => {
    if (u && u.startsWith("/media/")) bucket.add(u);
  };
  add(graph.afterwordImageUrl);
  add(graph.chapterThumbUrl);
  add(graph.dialogueTheme?.frameImageUrl);
  add(graph.dialogueTheme?.customFontUrl);
  for (const ch of graph.characters ?? []) {
    add(ch.voiceBlipUrl);
    for (const u of Object.values(ch.emotions ?? {})) add(u);
  }
  for (const n of graph.nodes) {
    add(n.voiceBlipUrl);
    add(n.animatedLoopUrl);
    for (const sp of n.sprites ?? []) add(sp.imageUrl);
    for (const l of n.layers) {
      if (l.content.type === "tiledImage") {
        for (const tile of l.content.tiles) {
          for (const v of tile.variants) add(v.url);
        }
      } else if (l.content.type === "audio") {
        add(l.content.url);
      }
    }
  }
}

function csvEscape(s: string): string {
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function VNProductionModal({
  open,
  onOpenChange,
  projectSlug,
  projectTitle,
  chapterSlug,
  chapterTitle,
  chaptersList,
  coverUrl,
  graph,
  snapshots,
  onApplyGraph,
  onCreateSnapshot,
  onRestoreSnapshot,
}: VNProductionModalProps) {
  const { tr } = useStudioLocale();
  const [tab, setTab] = useState<ProdTab>("export");
  const [busyTask, setBusyTask] = useState<string | null>(null);
  const [includeAllChapters, setIncludeAllChapters] = useState(
    (chaptersList?.length ?? 1) > 1,
  );

  // Localization state
  const [targetLangCode, setTargetLangCode] = useState("en");

  // Search & Replace state
  const [replaceScope, setReplaceScope] = useState<
    "character" | "variable" | "dialogue" | "asset"
  >("character");
  const [findVal, setFindVal] = useState("");
  const [replaceVal, setReplaceVal] = useState("");

  // Snapshot label
  const [snapLabel, setSnapLabel] = useState("");

  const metrics = useMemo(() => {
    let words = 0;
    let lines = 0;
    let choices = 0;
    let csvRows = 0;
    for (const n of graph.nodes) {
      csvRows++; // node title
      if (n.puzzle) csvRows += 2;
      for (const l of n.layers) {
        if (l.content.type === "dialogue") {
          lines++;
          csvRows++;
          words += l.content.text.trim().split(/\s+/).filter(Boolean).length;
        }
      }
    }
    for (const e of graph.edges) {
      if (e.trigger.type === "choice") {
        choices++;
        csvRows++;
      }
    }
    return {
      words,
      lines,
      choices,
      csvRows,
      minutes: Math.max(1, Math.round(words / 180)),
    };
  }, [graph]);

  const loadChaptersForExport = async (): Promise<StandaloneChapterPack[]> => {
    if (
      !includeAllChapters ||
      !projectSlug ||
      !chaptersList ||
      chaptersList.length <= 1
    ) {
      return [
        {
          slug: chapterSlug || "ch-1",
          title: chapterTitle,
          graph,
        },
      ];
    }
    const sorted = [...chaptersList].sort(
      (a, b) => a.chapterNumber - b.chapterNumber,
    );
    const packs: StandaloneChapterPack[] = [];
    for (const meta of sorted) {
      if (meta.slug === chapterSlug) {
        packs.push({ slug: meta.slug, title: meta.title, graph });
      } else {
        try {
          const full = await fetchChapter(projectSlug, meta.slug);
          packs.push({
            slug: full.slug,
            title: full.title,
            graph: full.storyGraph,
          });
        } catch {
          // skip unreadable draft chapter
        }
      }
    }
    return packs.length > 0
      ? packs
      : [{ slug: chapterSlug || "ch-1", title: chapterTitle, graph }];
  };

  const gameId = `${sanitizeIdent(projectSlug || projectTitle, "koma")}_${sanitizeIdent(
    includeAllChapters ? "all" : chapterSlug || chapterTitle,
    "ch1",
  )}`;

  const handleExportCsv = () => {
    const pack = graph.locales?.[targetLangCode];
    const rows: string[] = [
      "string_id,kind,scene_id,speaker_original,text_original,speaker_translated,text_translated",
    ];
    for (const node of graph.nodes) {
      const trTitle = pack?.nodeTitles?.[node.id] ?? "";
      rows.push(
        [
          `title::${node.id}`,
          "node_title",
          node.id,
          "",
          node.title,
          "",
          trTitle,
        ]
          .map(csvEscape)
          .join(","),
      );
      for (const layer of node.layers) {
        if (layer.content.type !== "dialogue") continue;
        const trDlg = pack?.dialogues?.[layer.id];
        rows.push(
          [
            `dlg::${layer.id}`,
            "dialogue",
            node.id,
            layer.content.speaker ?? "",
            layer.content.text,
            trDlg?.speaker ?? "",
            trDlg?.text ?? "",
          ]
            .map(csvEscape)
            .join(","),
        );
      }
      if (node.puzzle) {
        const trPuz = pack?.puzzles?.[node.id];
        rows.push(
          [
            `puzzle_prompt::${node.id}`,
            "puzzle_prompt",
            node.id,
            "",
            node.puzzle.prompt,
            "",
            trPuz?.prompt ?? "",
          ]
            .map(csvEscape)
            .join(","),
        );
        if (node.puzzle.hint) {
          rows.push(
            [
              `puzzle_hint::${node.id}`,
              "puzzle_hint",
              node.id,
              "",
              node.puzzle.hint,
              "",
              trPuz?.hint ?? "",
            ]
              .map(csvEscape)
              .join(","),
          );
        }
      }
    }
    for (const edge of graph.edges) {
      if (edge.trigger.type !== "choice") continue;
      const trCh = pack?.choices?.[edge.id];
      rows.push(
        [
          `choice::${edge.id}`,
          "choice",
          edge.from,
          edge.trigger.hint ?? "",
          edge.trigger.label,
          trCh?.hint ?? "",
          trCh?.label ?? "",
        ]
          .map(csvEscape)
          .join(","),
      );
    }

    const csvBody = "\uFEFF" + rows.join("\r\n");
    downloadTextFile(
      `${sanitizeIdent(projectTitle, "koma")}-${targetLangCode}-localization.csv`,
      csvBody,
      "text/csv;charset=utf-8",
    );
  };

  const handleImportCsv = async (file: File) => {
    const text = await file.text();
    const parsed = parseCsvRows(text.replace(/^\uFEFF/, ""));
    if (parsed.length < 2) return;

    const next: StoryGraph = structuredClone(graph);
    const locales = { ...(next.locales ?? {}) };
    const pack = {
      nodeTitles: { ...(locales[targetLangCode]?.nodeTitles ?? {}) },
      dialogues: { ...(locales[targetLangCode]?.dialogues ?? {}) },
      choices: { ...(locales[targetLangCode]?.choices ?? {}) },
      puzzles: { ...(locales[targetLangCode]?.puzzles ?? {}) },
    };

    let importedCount = 0;
    for (let i = 1; i < parsed.length; i++) {
      const r = parsed[i];
      const id = (r[0] || "").trim();
      const trSpk = (r[5] || "").trim();
      const trTxt = (r[6] || "").trim();
      if (!id || (!trTxt && !trSpk)) continue;

      if (id.startsWith("title::") && trTxt) {
        pack.nodeTitles[id.slice(7)] = trTxt;
        importedCount++;
      } else if (id.startsWith("dlg::") && trTxt) {
        pack.dialogues[id.slice(5)] = {
          speaker: trSpk || undefined,
          text: trTxt,
        };
        importedCount++;
      } else if (id.startsWith("choice::") && trTxt) {
        pack.choices[id.slice(8)] = {
          label: trTxt,
          hint: trSpk || undefined,
        };
        importedCount++;
      } else if (id.startsWith("puzzle_prompt::") && trTxt) {
        const nid = id.slice(15);
        pack.puzzles[nid] = { ...(pack.puzzles[nid] ?? {}), prompt: trTxt };
        importedCount++;
      } else if (id.startsWith("puzzle_hint::") && trTxt) {
        const nid = id.slice(13);
        pack.puzzles[nid] = { ...(pack.puzzles[nid] ?? {}), hint: trTxt };
        importedCount++;
      }
    }

    locales[targetLangCode] = pack;
    next.locales = locales;
    onApplyGraph(
      next,
      tr(
        `Импортировано переведённых строк (${targetLangCode.toUpperCase()}): ${importedCount}`,
        `Imported ${importedCount} translated strings (${targetLangCode.toUpperCase()})`,
      ),
    );
  };

  const handleExportPortableBackupZip = async () => {
    setBusyTask("backup-zip");
    try {
      const packs = await loadChaptersForExport();
      const mediaUrls = new Set<string>();
      if (coverUrl && coverUrl.startsWith("/media/")) {
        mediaUrls.add(coverUrl);
      }
      for (const ch of packs) {
        collectGraphMediaUrls(ch.graph, mediaUrls);
      }

      const zipEntries: ZipEntryInput[] = [];
      for (const mUrl of mediaUrls) {
        const bytes = await fetchAssetBytes(mUrl);
        if (bytes) {
          zipEntries.push({
            path: mUrl.replace(/^\/+/, ""),
            data: bytes,
          });
        }
      }

      const manifest = {
        format: "koma-portable-project-backup",
        exportedAt: new Date().toISOString(),
        projectSlug: projectSlug ?? sanitizeIdent(projectTitle, "koma-project"),
        projectTitle,
        coverUrl: coverUrl ?? null,
        bundledMediaCount: zipEntries.length,
        chapters: packs,
      };

      zipEntries.unshift(
        {
          path: "project-backup.json",
          data: JSON.stringify(manifest, null, 2),
        },
        {
          path: "README.txt",
          data: [
            `KOMA Portable Project Archive — ${projectTitle}`,
            `Exported: ${manifest.exportedAt}`,
            `Chapters included: ${packs.length}`,
            `Media files bundled offline: ${zipEntries.length}`,
            ``,
            `1. project-backup.json contains the complete open StoryGraph JSON for every chapter.`,
            `2. media/ contains all original WebP/PNG/Audio/Font files referenced by the project.`,
          ].join("\r\n"),
        },
      );

      const blob = buildZipBlob(zipEntries);
      downloadBlob(
        `${sanitizeIdent(projectTitle, "koma")}-portable-backup.zip`,
        blob,
      );
    } finally {
      setBusyTask(null);
    }
  };

  const handleRunMassReplace = () => {
    const from = findVal.trim();
    const to = replaceVal.trim();
    if (!from) return;

    const next: StoryGraph = structuredClone(graph);
    let count = 0;

    if (replaceScope === "character") {
      for (const ch of next.characters ?? []) {
        if (ch.name.trim() === from) {
          ch.name = to;
          count++;
        }
      }
      for (const n of next.nodes) {
        for (const sp of n.sprites ?? []) {
          if (sp.characterName.trim() === from) {
            sp.characterName = to;
            count++;
          }
        }
        for (const l of n.layers) {
          if (
            l.content.type === "dialogue" &&
            l.content.speaker?.trim() === from
          ) {
            l.content.speaker = to || undefined;
            count++;
          }
        }
      }
    } else if (replaceScope === "variable") {
      if (next.variables[from] && to) {
        next.variables[to] = next.variables[from];
        delete next.variables[from];
        count++;
      }
      const patchCond = (c?: Condition) => {
        if (!c) return;
        if (c.type === "compare" && c.var === from) {
          c.var = to;
          count++;
        } else if (c.type === "and" || c.type === "or") {
          c.conditions.forEach(patchCond);
        } else if (c.type === "not") {
          patchCond(c.condition);
        }
      };
      const patchActs = (acts?: StateAction[]) => {
        for (const a of acts ?? []) {
          if (a.var === from) {
            a.var = to;
            count++;
          }
        }
      };
      for (const n of next.nodes) {
        patchActs(n.onEnterActions);
        if (n.puzzle?.rewardVar === from) {
          n.puzzle.rewardVar = to;
          count++;
        }
        for (const l of n.layers) patchCond(l.visibleIf);
        for (const vt of n.viewportTriggers) {
          patchCond(vt.condition);
          if (vt.effect.type === "mutateState") patchActs(vt.effect.actions);
        }
      }
      for (const e of next.edges) {
        patchCond(e.condition);
        patchActs(e.actions);
      }
    } else if (replaceScope === "dialogue") {
      for (const n of next.nodes) {
        for (const l of n.layers) {
          if (l.content.type === "dialogue" && l.content.text.includes(from)) {
            l.content.text = l.content.text.split(from).join(to);
            count++;
          }
        }
      }
      for (const e of next.edges) {
        if (e.trigger.type === "choice" && e.trigger.label.includes(from)) {
          e.trigger.label = e.trigger.label.split(from).join(to);
          count++;
        }
      }
    } else if (replaceScope === "asset") {
      for (const ch of next.characters ?? []) {
        for (const [emo, u] of Object.entries(ch.emotions ?? {})) {
          if (u === from) {
            ch.emotions[emo] = to;
            count++;
          }
        }
        if (ch.voiceBlipUrl === from) {
          ch.voiceBlipUrl = to || undefined;
          count++;
        }
      }
      for (const n of next.nodes) {
        if (n.voiceBlipUrl === from) {
          n.voiceBlipUrl = to || undefined;
          count++;
        }
        for (const sp of n.sprites ?? []) {
          if (sp.imageUrl === from) {
            sp.imageUrl = to;
            count++;
          }
        }
        for (const l of n.layers) {
          if (l.content.type === "audio" && l.content.url === from) {
            l.content.url = to;
            count++;
          }
        }
      }
    }

    onApplyGraph(
      next,
      tr(
        `Массовая замена выполнена (обновлено вхождений: ${count}).`,
        `Mass replace complete (${count} occurrences updated).`,
      ),
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Archive className="h-4 w-4 text-[var(--koma-accent)]" />
            {tr(
              "Экспорт билда, бэкап с ассетами, локализация и версии",
              "Production Export, Portable Backup, Localization & History",
            )}
          </DialogTitle>
          <DialogDescription>
            {tr(
              `Сцен: ${graph.nodes.length} · Реплик: ${metrics.lines} · Слов: ${metrics.words} (~${metrics.minutes} мин чтения) · Выборов: ${metrics.choices}`,
              `Scenes: ${graph.nodes.length} · Lines: ${metrics.lines} · Words: ${metrics.words} (~${metrics.minutes} min read) · Choices: ${metrics.choices}`,
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          {/* Tabs */}
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] p-1 sm:grid-cols-4">
            {(
              [
                ["export", Download, tr("Экспорт и ZIP", "Export & ZIP")],
                ["localize", FileSpreadsheet, tr("Локализация CSV", "CSV Localize")],
                ["replace", Replace, tr("Поиск и замена", "Search & Replace")],
                ["history", History, tr("Откат версий", "Version History")],
              ] as const
            ).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 font-semibold cursor-pointer ${
                  tab === id
                    ? "bg-[var(--koma-ink-plate)] text-[var(--koma-ink-plate-fg)]"
                    : "text-[var(--koma-text-muted)] hover:text-[var(--koma-text)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* TAB 1: INDEPENDENT EXPORT */}
          {tab === "export" && (
            <div className="space-y-3">
              {/* 1. HTML5 Web Build (Single File + itch.io External Assets ZIP) */}
              <div className="rounded-xl border border-[var(--koma-border-strong)] bg-[var(--koma-bg)] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-sm">
                    {tr(
                      "1. Автономный веб-билд HTML5 (для itch.io и своего сайта)",
                      "1. Standalone HTML5 Web Build (itch.io ready)",
                    )}
                  </div>
                  {(chaptersList?.length ?? 0) > 1 && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--koma-accent-soft)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeAllChapters}
                        onChange={(e) => setIncludeAllChapters(e.target.checked)}
                        className="accent-amber-500"
                      />
                      <span>
                        {tr(
                          `Включить все главы (${chaptersList?.length})`,
                          `Include all chapters (${chaptersList?.length})`,
                        )}
                      </span>
                    </label>
                  )}
                </div>

                <p className="text-[11px] leading-relaxed text-[var(--koma-text-muted)]">
                  {tr(
                    "Полная поддержка темы диалогового окна, погоды на холсте, переходов сцен, фонов высокого разрешения (до 1920px), зацикленного эмбиента, клавиш Space/Enter/H/F и изолированных сохранений. Для больших новелл (50+ сцен) используйте ZIP-сборку без раздувания base64.",
                    "Includes full dialogue theme, weather canvas, scene effects, HD 1920px backgrounds, ambient audio looping, Space/Enter/H/F hotkeys, and isolated saves. Use ZIP Web Build for large VNs (zero base64 bloat).",
                  )}
                </p>

                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="plate"
                    disabled={busyTask !== null}
                    onClick={async () => {
                      setBusyTask("web-zip");
                      try {
                        const packs = await loadChaptersForExport();
                        const zip = await buildZipWebBundle(
                          gameId,
                          projectTitle,
                          packs,
                        );
                        downloadBlob(
                          `${sanitizeIdent(projectTitle, "koma-vn")}-web-build.zip`,
                          zip,
                        );
                      } finally {
                        setBusyTask(null);
                      }
                    }}
                  >
                    <FileArchive className="h-3.5 w-3.5" />
                    {busyTask === "web-zip"
                      ? tr("Сборка ZIP для itch.io...", "Building itch.io ZIP...")
                      : tr(
                          "Скачать ZIP веб-билд (index.html + assets/)",
                          "Download ZIP Web Build (itch.io)",
                        )}
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busyTask !== null}
                    onClick={async () => {
                      setBusyTask("html-single");
                      try {
                        const packs = await loadChaptersForExport();
                        const html = await buildSingleFileHtml5Bundle(
                          gameId,
                          projectTitle,
                          packs,
                        );
                        downloadTextFile(
                          `${sanitizeIdent(projectTitle, "koma-vn")}-standalone.html`,
                          html,
                          "text/html;charset=utf-8",
                        );
                      } finally {
                        setBusyTask(null);
                      }
                    }}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {busyTask === "html-single"
                      ? tr("Упаковка в один HTML...", "Packing single HTML...")
                      : tr("Одним HTML-файлом", "Single-File HTML")}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* 2. Ren'Py Export (script.rpy + Full game/ ZIP) */}
                <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3.5 space-y-2">
                  <div className="font-bold">
                    {tr("2. Проект для движка Ren'Py", "2. Ren'Py Engine Export")}
                  </div>
                  <p className="text-[11px] text-[var(--koma-text-muted)]">
                    {tr(
                      "Генерирует script.rpy с объявлением всех персонажей, переходов (включая flash) и путей image/audio, а также собирает готовый архив папки game/ со всеми картинками и звуком.",
                      "Generates script.rpy with Character, flash, and image declarations, or a full game/ ZIP archive with all images and audio.",
                    )}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="plate"
                      disabled={busyTask !== null}
                      onClick={async () => {
                        setBusyTask("renpy-zip");
                        try {
                          const { script, assets } = generateRenpyScriptAndAssets(
                            projectTitle,
                            chapterTitle,
                            graph,
                          );
                          const entries: ZipEntryInput[] = [
                            { path: "game/script.rpy", data: script },
                          ];
                          for (const a of assets) {
                            const bytes = await fetchAssetBytes(a.sourceUrl);
                            if (bytes) {
                              entries.push({
                                path: `game/${a.relPath}`,
                                data: bytes,
                              });
                            }
                          }
                          downloadBlob(
                            `${sanitizeIdent(projectTitle, "koma-vn")}-renpy.zip`,
                            buildZipBlob(entries),
                          );
                        } finally {
                          setBusyTask(null);
                        }
                      }}
                    >
                      <FileArchive className="h-3.5 w-3.5" />
                      {busyTask === "renpy-zip"
                        ? tr("Сборка Ren'Py...", "Packing Ren'Py...")
                        : tr("Ren'Py + ассеты (.zip)", "Ren'Py Bundle (.zip)")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const { script } = generateRenpyScriptAndAssets(
                          projectTitle,
                          chapterTitle,
                          graph,
                        );
                        downloadTextFile(
                          "script.rpy",
                          script,
                          "text/plain;charset=utf-8",
                        );
                      }}
                    >
                      <Code2 className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                      script.rpy
                    </Button>
                  </div>
                </div>

                {/* 3. Full Offline Backup ZIP + Clean JSON */}
                <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-3.5 space-y-2">
                  <div className="font-bold">
                    {tr(
                      "3. Автономный бэкап проекта (.zip / .json)",
                      "3. Portable Offline Backup (.zip / .json)",
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--koma-text-muted)]">
                    {tr(
                      "Упаковывает JSON всех глав вместе с физическими файлами иллюстраций, спрайтов и музыки (/media/...) в единый офлайн-архив.",
                      "Bundles chapter JSON alongside every physical image, sprite, and audio file (/media/...) into an offline ZIP.",
                    )}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="plate"
                      disabled={busyTask !== null}
                      onClick={() => void handleExportPortableBackupZip()}
                    >
                      <Archive className="h-3.5 w-3.5" />
                      {busyTask === "backup-zip"
                        ? tr("Архивация медиа...", "Archiving media...")
                        : tr("Полный бэкап (.zip)", "Full Backup (.zip)")}
                    </Button>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        downloadTextFile(
                          `${sanitizeIdent(projectTitle, "koma")}-graph.json`,
                          JSON.stringify(graph, null, 2),
                          "application/json;charset=utf-8",
                        )
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      JSON
                    </Button>

                    <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-2.5 text-xs font-semibold hover:border-[var(--koma-accent)]">
                      <Upload className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                      <span>{tr("Импорт JSON", "Import JSON")}</span>
                      <input
                        type="file"
                        accept=".json,application/json"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = "";
                          if (!f) return;
                          try {
                            const raw = JSON.parse(await f.text()) as
                              | StoryGraph
                              | { chapters?: Array<{ graph?: StoryGraph; storyGraph?: StoryGraph }> };
                            if ("nodes" in raw && Array.isArray(raw.nodes) && raw.entryNodeId) {
                              onApplyGraph(
                                raw,
                                tr("Граф из JSON успешно загружен!", "Graph JSON imported!"),
                              );
                            } else if (
                              "chapters" in raw &&
                              Array.isArray(raw.chapters) &&
                              raw.chapters[0]
                            ) {
                              const firstG =
                                raw.chapters[0].graph ?? raw.chapters[0].storyGraph;
                              if (firstG && Array.isArray(firstG.nodes)) {
                                onApplyGraph(
                                  firstG,
                                  tr(
                                    "Глава из архива проекта загружена!",
                                    "Chapter restored from project backup!",
                                  ),
                                );
                              }
                            }
                          } catch {
                            // ignore malformed json
                          }
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: CSV LOCALIZATION */}
          {tab === "localize" && (
            <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-sm">
                    {tr(
                      "Таблица перевода (CSV для Excel / Google Sheets)",
                      "Localization Table (CSV for Excel / Sheets)",
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--koma-text-muted)]">
                    {tr(
                      `Готово к выгрузке строк: ${metrics.csvRows} (названия сцен, реплики, выборы и загадки). Кодировка UTF-8 с BOM — открывается в Excel без кракозябр.`,
                      `Strings ready to export: ${metrics.csvRows} (scene titles, dialogue, choices, and puzzles). UTF-8 BOM included for Excel.`,
                    )}
                  </p>
                </div>

                <label className="inline-flex items-center gap-1.5 font-semibold">
                  <span>{tr("Язык:", "Locale:")}</span>
                  <input
                    type="text"
                    value={targetLangCode}
                    onChange={(e) =>
                      setTargetLangCode(
                        e.target.value.trim().toLowerCase().slice(0, 8) || "en",
                      )
                    }
                    className="w-16 rounded border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2 py-1 font-mono-tech uppercase"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button size="sm" variant="plate" onClick={handleExportCsv}>
                  <Download className="h-3.5 w-3.5" />
                  {tr(
                    `Выгрузить CSV (${metrics.csvRows} строк)`,
                    `Export Strings CSV (${metrics.csvRows} rows)`,
                  )}
                </Button>

                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-[var(--koma-border-strong)] bg-[var(--koma-surface)] px-3 text-xs font-semibold hover:border-[var(--koma-accent)]">
                  <Upload className="h-3.5 w-3.5 text-[var(--koma-accent)]" />
                  <span>{tr("Загрузить переведённый CSV", "Import Translated CSV")}</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void handleImportCsv(f);
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              {graph.locales && Object.keys(graph.locales).length > 0 && (
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>
                    {tr("Подключённые переводы в главе:", "Active locales in chapter:")}{" "}
                    {Object.keys(graph.locales).join(", ").toUpperCase()}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: SMART MASS SEARCH & REPLACE */}
          {tab === "replace" && (
            <div className="rounded-xl border border-[var(--koma-border)] bg-[var(--koma-bg)] p-4 space-y-3">
              <div>
                <label className="block font-semibold mb-1">
                  {tr("Что заменяем по всей главе", "Target across entire chapter")}
                </label>
                <select
                  value={replaceScope}
                  onChange={(e) =>
                    setReplaceScope(
                      e.target.value as
                        | "character"
                        | "variable"
                        | "dialogue"
                        | "asset",
                    )
                  }
                  className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 py-1.5 text-xs"
                >
                  <option value="character">
                    {tr(
                      "Имя персонажа (в картотеке, на сценах и во всех репликах)",
                      "Character name (roster, stage sprites & all dialogue)",
                    )}
                  </option>
                  <option value="variable">
                    {tr(
                      "Имя переменной (в памяти, условиях развилок и действиях)",
                      "Variable name (declarations, conditions & actions)",
                    )}
                  </option>
                  <option value="dialogue">
                    {tr(
                      "Текст или термин внутри всех реплик и кнопок выбора",
                      "Phrase inside all dialogue lines & choice buttons",
                    )}
                  </option>
                  <option value="asset">
                    {tr(
                      "Ссылка на звуковой файл или спрайт (/media/...)",
                      "Audio or sprite asset URL (/media/...)",
                    )}
                  </option>
                </select>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold mb-1">
                    {tr("Найти (точное значение)", "Find")}
                  </label>
                  <input
                    type="text"
                    value={findVal}
                    onChange={(e) => setFindVal(e.target.value)}
                    placeholder={
                      replaceScope === "character"
                        ? "Анна"
                        : replaceScope === "variable"
                          ? "Доверие"
                          : replaceScope === "asset"
                            ? "/media/audio/old.wav"
                            : tr("Старое слово...", "Old text...")
                    }
                    className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">
                    {tr("Заменить на", "Replace with")}
                  </label>
                  <input
                    type="text"
                    value={replaceVal}
                    onChange={(e) => setReplaceVal(e.target.value)}
                    placeholder={
                      replaceScope === "character"
                        ? "Аой"
                        : replaceScope === "variable"
                          ? "Симпатия"
                          : replaceScope === "asset"
                            ? "/media/audio/new.wav"
                            : tr("Новое слово...", "New text...")
                    }
                    className="w-full rounded-md border border-[var(--koma-border)] bg-[var(--koma-surface)] px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              <Button
                size="sm"
                variant="plate"
                disabled={!findVal.trim()}
                onClick={handleRunMassReplace}
              >
                <Replace className="h-3.5 w-3.5" />
                {tr("Заменить во всём проекте в 1 клик", "Replace Across Chapter")}
              </Button>
            </div>
          )}

          {/* TAB 4: VERSION SNAPSHOTS & ROLLBACK */}
          {tab === "history" && (
            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={snapLabel}
                  onChange={(e) => setSnapLabel(e.target.value)}
                  placeholder={tr(
                    "Название контрольной точки (например: До правки финала)...",
                    "Checkpoint label (e.g. Before rewriting ending)...",
                  )}
                  className="flex-1 rounded-md border border-[var(--koma-border)] bg-[var(--koma-bg)] px-2.5 py-1.5 text-xs"
                />
                <Button
                  size="sm"
                  variant="plate"
                  onClick={() => {
                    onCreateSnapshot(
                      snapLabel.trim() ||
                        tr("Ручная точка сохранения", "Manual checkpoint"),
                    );
                    setSnapLabel("");
                  }}
                >
                  <Save className="h-3.5 w-3.5" />
                  {tr("Создать точку", "Save Point")}
                </Button>
              </div>

              {snapshots.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[var(--koma-border)] p-4 text-center text-[var(--koma-text-muted)]">
                  {tr(
                    "Контрольные точки создаются автоматически при работе и вручную кнопкой выше.",
                    "Checkpoints are saved automatically while editing and manually above.",
                  )}
                </p>
              ) : (
                <div className="max-h-60 space-y-1.5 overflow-y-auto">
                  {snapshots.map((sn) => (
                    <div
                      key={sn.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--koma-border)] bg-[var(--koma-bg)] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{sn.label}</div>
                        <div className="text-[10px] text-[var(--koma-text-muted)]">
                          {new Date(sn.createdAt).toLocaleString()} ·{" "}
                          {tr("Сцен:", "Scenes:")} {sn.nodeCount} ·{" "}
                          {tr("Слов:", "Words:")} {sn.wordCount}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onRestoreSnapshot(sn)}
                      >
                        <RotateCcw className="h-3 w-3" />
                        {tr("Откатиться", "Restore")}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
