import initWasm, {
  validate_graph_json,
  WasmStorySession,
} from "../wasm/koma-core/koma_core.js";
import wasmUrl from "../wasm/koma-core/koma_core_bg.wasm?url";
import type {
  BranchMapSnapshot,
  RuntimeSnapshot,
  SessionSaveData,
  StateValue,
  StoryGraph,
  TriggerFiredResult,
  ValidationReport,
} from "@/types/koma";

let initPromise: Promise<void> | null = null;
let wasmReadyFlag = false;

export function isWasmReady(): boolean {
  return wasmReadyFlag;
}

export async function ensureWasmInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = initWasm({ module_or_path: wasmUrl }).then(() => {
      wasmReadyFlag = true;
    });
  }
  return initPromise;
}

export interface TimedValidationResult {
  report: ValidationReport;
  elapsedMs: number;
}

export async function validateStoryGraphWasm(
  graph: StoryGraph,
): Promise<TimedValidationResult> {
  await ensureWasmInitialized();
  const t0 = performance.now();
  const reportJson = validate_graph_json(JSON.stringify(graph));
  const elapsedMs = performance.now() - t0;
  return {
    report: JSON.parse(reportJson) as ValidationReport,
    elapsedMs,
  };
}

export class KomaRuntimeSession {
  private inner: WasmStorySession;

  private constructor(inner: WasmStorySession) {
    this.inner = inner;
  }

  static async create(
    graph: StoryGraph,
    locale?: string,
  ): Promise<KomaRuntimeSession> {
    await ensureWasmInitialized();
    const inner = new WasmStorySession(JSON.stringify(graph));
    if (locale) {
      inner.set_locale(locale);
    }
    return new KomaRuntimeSession(inner);
  }

  snapshot(): RuntimeSnapshot {
    return JSON.parse(this.inner.snapshot_json()) as RuntimeSnapshot;
  }

  setLocale(locale?: string): RuntimeSnapshot {
    return JSON.parse(this.inner.set_locale(locale ?? undefined)) as RuntimeSnapshot;
  }

  advanceNext(): RuntimeSnapshot {
    return JSON.parse(this.inner.advance_next()) as RuntimeSnapshot;
  }

  choose(edgeId: string): RuntimeSnapshot {
    return JSON.parse(this.inner.choose(edgeId)) as RuntimeSnapshot;
  }

  resolvePuzzle(passed: boolean): RuntimeSnapshot {
    return JSON.parse(this.inner.resolve_puzzle(passed)) as RuntimeSnapshot;
  }

  fireTrigger(triggerId: string): TriggerFiredResult {
    return JSON.parse(this.inner.fire_trigger(triggerId)) as TriggerFiredResult;
  }

  stepBack(): RuntimeSnapshot {
    return JSON.parse(this.inner.step_back()) as RuntimeSnapshot;
  }

  jumpToNode(targetNodeId: string, allowUnvisited = true): RuntimeSnapshot {
    return JSON.parse(
      this.inner.jump_to_node_checked(targetNodeId, allowUnvisited),
    ) as RuntimeSnapshot;
  }

  branchMap(): BranchMapSnapshot {
    return JSON.parse(this.inner.branch_map_json()) as BranchMapSnapshot;
  }

  exportSave(): SessionSaveData {
    return JSON.parse(this.inner.export_save_json()) as SessionSaveData;
  }

  restoreSave(save: SessionSaveData): RuntimeSnapshot {
    return JSON.parse(
      this.inner.restore_save_json(JSON.stringify(save)),
    ) as RuntimeSnapshot;
  }

  setVariable(name: string, value: StateValue): RuntimeSnapshot {
    return JSON.parse(
      this.inner.set_variable_json(name, JSON.stringify(value)),
    ) as RuntimeSnapshot;
  }

  dispose(): void {
    try {
      this.inner.free();
    } catch {
      // already freed
    }
  }
}
