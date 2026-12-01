import { pickBestUrl } from "@/components/TiledArtwork";
import type {
  Condition,
  SceneNode,
  StateValue,
  StoryEdge,
  StoryGraph,
} from "@/types/koma";

const MAX_IMAGE_CACHE = 48;
const MAX_AUDIO_CACHE = 16;

const imageCache = new Map<string, HTMLImageElement>();
const audioCache = new Map<string, HTMLAudioElement>();

function evalClientCondition(
  cond: Condition | undefined,
  state: Record<string, StateValue>,
): boolean {
  if (!cond) return true;
  switch (cond.type) {
    case "compare": {
      const curr = state[cond.var];
      if (curr === undefined) return false;
      switch (cond.op) {
        case "eq":
          return curr === cond.value;
        case "neq":
          return curr !== cond.value;
        case "gt":
          return typeof curr === "number" && typeof cond.value === "number"
            ? curr > cond.value
            : false;
        case "gte":
          return typeof curr === "number" && typeof cond.value === "number"
            ? curr >= cond.value
            : false;
        case "lt":
          return typeof curr === "number" && typeof cond.value === "number"
            ? curr < cond.value
            : false;
        case "lte":
          return typeof curr === "number" && typeof cond.value === "number"
            ? curr <= cond.value
            : false;
        default:
          return false;
      }
    }
    case "and":
      return cond.conditions.every((c) => evalClientCondition(c, state));
    case "or":
      return cond.conditions.some((c) => evalClientCondition(c, state));
    case "not":
      return !evalClientCondition(cond.condition, state);
  }
}

function touchImageLru(url: string) {
  if (!url || typeof window === "undefined") return;
  const existing = imageCache.get(url);
  if (existing) {
    imageCache.delete(url);
    imageCache.set(url, existing);
    return;
  }
  while (imageCache.size >= MAX_IMAGE_CACHE) {
    const oldest = imageCache.keys().next().value;
    if (oldest) imageCache.delete(oldest);
    else break;
  }
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  if (typeof img.decode === "function") {
    img.decode().catch(() => {
      // Ignore decode rejections on offscreen preloads
    });
  }
  imageCache.set(url, img);
}

function touchAudioLru(url: string) {
  if (!url || typeof window === "undefined") return;
  const existing = audioCache.get(url);
  if (existing) {
    audioCache.delete(url);
    audioCache.set(url, existing);
    return;
  }
  while (audioCache.size >= MAX_AUDIO_CACHE) {
    const oldestKey = audioCache.keys().next().value;
    if (oldestKey) {
      const oldEl = audioCache.get(oldestKey);
      if (oldEl) {
        try {
          oldEl.src = "";
        } catch {
          // ignore
        }
      }
      audioCache.delete(oldestKey);
    } else {
      break;
    }
  }
  try {
    const audio = new Audio();
    audio.preload = "auto";
    audio.src = url;
    audio.load();
    audioCache.set(url, audio);
  } catch {
    // Ignore audio preload restrictions
  }
}

/**
 * State-aware Branching Story Graph Preloader (Depth 3 BFS + Bounded LRU):
 * - Prioritizes outgoing edges whose `condition` is currently satisfied by `runtimeState`,
 *   followed by conditional/puzzle fallback branches so sudden choices never flash blank frames.
 * - Preloads & async-decodes:
 *   1) Viewport-matched `TiledImage` WebP backgrounds/pages,
 *   2) Transparent `SceneSprite` character PNGs (zero flicker on character entrance),
 *   3) Upcoming `BGM`, `Ambient`, and `SFX` audio tracks (`preload="auto"`).
 */
export function preloadUpcomingStoryAssets(
  graph: StoryGraph,
  currentNodeId: string,
  runtimeState: Record<string, StateValue>,
): void {
  if (typeof window === "undefined" || graph.nodes.length === 0) return;

  const byId = new Map<string, SceneNode>(graph.nodes.map((n) => [n.id, n]));
  const edgesByFrom = new Map<string, StoryEdge[]>();
  for (const edge of graph.edges) {
    const list = edgesByFrom.get(edge.from) ?? [];
    list.push(edge);
    edgesByFrom.set(edge.from, list);
  }

  const visited = new Set<string>([currentNodeId]);
  const queue: Array<{ id: string; depth: number }> = [
    { id: currentNodeId, depth: 0 },
  ];
  const prioritizedNodes: SceneNode[] = [];

  // Also include current node's sprites, character emotion sheets, and custom dialogue frame in warm decoded cache
  if (graph.dialogueTheme?.frameImageUrl) {
    touchImageLru(graph.dialogueTheme.frameImageUrl);
  }
  for (const ch of graph.characters ?? []) {
    for (const emoUrl of Object.values(ch.emotions ?? {})) {
      if (emoUrl) touchImageLru(emoUrl);
    }
  }
  const currNode = byId.get(currentNodeId);
  if (currNode) {
    for (const sp of currNode.sprites ?? []) {
      if (sp.imageUrl) touchImageLru(sp.imageUrl);
    }
  }

  while (queue.length > 0 && prioritizedNodes.length < 10) {
    const curr = queue.shift()!;
    if (curr.depth >= 3) continue;

    const outgoing = [...(edgesByFrom.get(curr.id) ?? [])].sort((a, b) => {
      const aMet = evalClientCondition(a.condition, runtimeState) ? 1 : 0;
      const bMet = evalClientCondition(b.condition, runtimeState) ? 1 : 0;
      if (bMet !== aMet) return bMet - aMet;
      return b.priority - a.priority;
    });

    for (const edge of outgoing) {
      if (visited.has(edge.to)) continue;
      visited.add(edge.to);
      const targetNode = byId.get(edge.to);
      if (!targetNode) continue;
      prioritizedNodes.push(targetNode);
      queue.push({ id: edge.to, depth: curr.depth + 1 });
      if (prioritizedNodes.length >= 10) break;
    }
  }

  if (prioritizedNodes.length === 0) return;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const idealWidth = Math.min(
    1280,
    Math.max(480, Math.round(window.innerWidth * dpr)),
  );

  prioritizedNodes.forEach((node, rankIdx) => {
    // 1. Preload & async-decode character PNG sprites
    for (const sp of node.sprites ?? []) {
      if (sp.imageUrl) {
        touchImageLru(sp.imageUrl);
      }
    }

    // 2. Preload & async-decode WebP scene backgrounds / comic pages / top Webtoon tiles
    for (const layer of node.layers) {
      if (layer.content.type === "tiledImage") {
        const maxTiles = rankIdx < 3 ? 3 : 1;
        for (const tile of layer.content.tiles.slice(0, maxTiles)) {
          const url = pickBestUrl(tile, idealWidth);
          if (url) touchImageLru(url);
        }
      } else if (
        layer.content.type === "audio" &&
        layer.content.url &&
        layer.content.action !== "fadeOut" &&
        rankIdx < 5
      ) {
        // 3. Warm upcoming BGM / Ambient / SFX audio buffers
        touchAudioLru(layer.content.url);
      }
    }
  });
}
