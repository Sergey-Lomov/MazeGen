/** The synchronous generation and analytics calls into the WASM module, with validation of what
 *  comes back. Worker entry points import this module (not `mazeService.ts`), so a worker does not
 *  load the main-thread worker clients. */
import { getWasm } from "./wasmLoader";
import type { NodeDto, EdgeDto, NavNodeDto, NavEdgeDto, IssueDto, MazeSnapshot, GenerateConfig, ComputeAnalyticsConfig, ScenarioConfig, ScenarioStageWarning, ScenarioStagePlacement } from "./types";
import type { DebugValueDescriptor, DebugValueKind } from "../debug/eventTape";

function isNodeDto(v: unknown): v is NodeDto {
  return typeof v === "object" && v !== null &&
    typeof (v as NodeDto).id === "number" &&
    typeof (v as NodeDto).x === "number" &&
    typeof (v as NodeDto).y === "number" &&
    typeof (v as NodeDto).i === "number";
}

function isEdgeDto(v: unknown): v is EdgeDto {
  return typeof v === "object" && v !== null &&
    typeof (v as EdgeDto).from === "number" &&
    typeof (v as EdgeDto).to === "number";
}

function isNavNodeDto(v: unknown): v is NavNodeDto {
  return typeof v === "object" && v !== null &&
    typeof (v as NavNodeDto).node_id === "number";
}

function isNavEdgeDto(v: unknown): v is NavEdgeDto {
  return typeof v === "object" && v !== null &&
    typeof (v as NavEdgeDto).from === "number" &&
    typeof (v as NavEdgeDto).to === "number" &&
    Array.isArray((v as NavEdgeDto).path) &&
    (v as NavEdgeDto).path.every((n: unknown) => typeof n === "number");
}

function isIssueDto(v: unknown): v is IssueDto {
  return typeof v === "object" && v !== null &&
    typeof (v as IssueDto).kind === "string";
}

/** Debug event tape (GitHub issue #124) — node table + payload byte arena, both eagerly copied
 *  out of WASM linear memory at read time. The WASM-side buffers are zero-copy views that get
 *  invalidated by the next call into the WASM module (see `GenerateResult` doc comments in
 *  `maze-wasm/src/result.rs`), so this is the point where that constraint is discharged — every
 *  consumer downstream of `generateMaze` gets a plain owned `Uint8Array`, safe to hold onto.
 *
 *  Intermediate snapshot checkpoints (GitHub issue #128) are computed entirely on the web side
 *  from this tape (see `eventTape.ts`'s `resolveDebugArenaMetadata`) — the core has no notion of
 *  "snapshot" and never crosses the WASM boundary with one. */
export interface DebugTape {
  nodeTable: Uint8Array;
  payload: Uint8Array;
  /** Name of each top-level source scope in the merged tape's tree (GitHub issue #169), same
   *  order as `sourceEventKinds`, sourced from `GenerateResult::sourceScopeNames()` — e.g.
   *  `["generation"]` today. */
  sourceScopeNames: string[];
  /** Parallel to `sourceScopeNames` — which concrete event enum each source scope's subtree was
   *  encoded from (GitHub issue #146, generalized by #169), sourced from
   *  `GenerateResult::sourceEventKinds()`. Tells downstream consumers
   *  (`generateConfigBuilder.ts`, `debugSelectors.ts`, `DebugEventTree.tsx`) which decoder/apply/
   *  narration function to dispatch to — see `DebugArenaHandle.sources` in `storeTypes.ts` (GitHub
   *  issue #147: a merged tape may now carry more than one top-level source, e.g. `"generation"`
   *  + `"quality_control"`). */
  sourceEventKinds: EventedEventKind[];
  /** Debug values (GitHub issue #131, e.g. `"recursion_stack"`) declared by the instrumented
   *  algorithm, each with its rendering `kind` — the static list from
   *  `GenerateResult::debugValueNames()`/`debugValueKinds()` (zipped together, see
   *  `generateMaze()` below), not derived from what this particular run happened to emit (a
   *  trivial run that never triggers a delta would otherwise silently omit a name the algorithm
   *  still supports). Empty when the algorithm isn't instrumented for debug values yet. Plain
   *  array, not a WASM buffer — no copy-before-free concern like `nodeTable`/`payload`. */
  debugValueNames: DebugValueDescriptor[];
  /** Nodes minted mid-run (preset split, pattern-mode split, QC/repair mint), including ones
   *  later removed or replaced by QC/repair (GitHub issue #271) — sourced from
   *  `GenerateResult::debugAllNodes()`. Not itself a full "every node that ever existed" union —
   *  see `DebugArenaHandle.allNodes` in `storeTypes.ts` for the full rationale and what consumers
   *  must do to get the actual union. Separate from `MazeSnapshot.nodes` (final survivors only). */
  allNodes: NodeDto[];
}

/** Mirrors `event_kind_wire_str` in `maze-wasm/src/result.rs` — which concrete event enum a
 *  tape's bytes were encoded from. */
export type EventedEventKind = "preset_setup" | "recursive_backtracker" | "kruskal" | "wilson" | "vertex_based" | "quality_control";

function toEventedEventKind(raw: string): EventedEventKind {
  if (
    raw !== "preset_setup" && raw !== "recursive_backtracker" && raw !== "kruskal" && raw !== "wilson" &&
    raw !== "vertex_based" && raw !== "quality_control"
  ) {
    throw new Error(`unknown event kind "${raw}"`);
  }
  return raw;
}

export interface GenerateMazeResult {
  snapshot: MazeSnapshot;
  debugTape: DebugTape | undefined;
  /** The variables, events and conditions the finished maze kept (GitHub issue #1156), from
   *  `GenerateResult::scenario()` — whoever created them, so conditions made during generation
   *  show up too. Canonical: ids and counters are filled in, so it can go straight into
   *  `editScenario` or back into `GenerateConfig.scenario`. Always set by `generateMaze`;
   *  optional only so a mocked result need not carry it. */
  scenario?: ScenarioConfig;
  /** Components the scenario stage skipped for lack of a suitable cell or passage (GitHub issue #1164). */
  scenarioWarnings?: ScenarioStageWarning[];
  /** Where the scenario stage put each component (GitHub issue #1177). */
  scenarioPlacements?: ScenarioStagePlacement[];
}

/** Zips `GenerateResult::debugValueNames()`/`debugValueKinds()`'s parallel arrays (see
 *  `maze-wasm/src/result.rs`'s `kind_wire_str`) into `DebugValueDescriptor`s. Both arrays are
 *  always the same length by construction on the Rust side — asserted here so a mismatch (e.g.
 *  a future wire-format change on one side but not the other) fails loudly instead of silently
 *  truncating or misaligning names against kinds. */
function zipDebugValueNames(names: string[], kinds: string[]): DebugValueDescriptor[] {
  if (names.length !== kinds.length) {
    throw new Error(`debugValueNames/debugValueKinds length mismatch: ${names.length} vs ${kinds.length}`);
  }
  return names.map((name, i) => {
    const kind = kinds[i];
    if (kind !== "region" && kind !== "sequence" && kind !== "map" && kind !== "vertex") {
      throw new Error(`unknown debug value kind "${kind}" for "${name}"`);
    }
    return { name, kind: kind as DebugValueKind };
  });
}

export function validateSnapshot(raw: unknown): MazeSnapshot {
  if (typeof raw !== "object" || raw === null) throw new Error("WASM returned invalid snapshot");
  const s = raw as Record<string, unknown>;
  if (!Array.isArray(s.nodes) || !s.nodes.every(isNodeDto))
    throw new Error("WASM snapshot: invalid nodes");
  if (!Array.isArray(s.edges) || !s.edges.every(isEdgeDto))
    throw new Error("WASM snapshot: invalid edges");
  if (!Array.isArray(s.issues) || !s.issues.every(isIssueDto))
    throw new Error("WASM snapshot: invalid issues");
  if (!Array.isArray(s.nav_nodes) || !s.nav_nodes.every(isNavNodeDto))
    throw new Error("WASM snapshot: invalid nav_nodes");
  if (!Array.isArray(s.nav_edges) || !s.nav_edges.every(isNavEdgeDto))
    throw new Error("WASM snapshot: invalid nav_edges");
  const nodeIds = new Set<number>((s.nodes as NodeDto[]).map(n => n.id));
  for (const e of s.edges as EdgeDto[]) {
    if (!nodeIds.has(e.from)) throw new Error(`WASM snapshot: edge.from ${e.from} not in nodes`);
    if (!nodeIds.has(e.to)) throw new Error(`WASM snapshot: edge.to ${e.to} not in nodes`);
  }
  return s as unknown as MazeSnapshot;
}

/** The skipped scenario components of a result; `[]` for a build that predates the getter or an unexpected shape. */
function readScenarioWarnings(result: object): ScenarioStageWarning[] {
  const raw = (result as { scenarioWarnings?: () => unknown }).scenarioWarnings?.();
  if (!Array.isArray(raw)) return [];
  return raw.filter((w): w is ScenarioStageWarning => typeof w === "object" && w !== null && typeof (w as ScenarioStageWarning).kind === "string" && typeof (w as ScenarioStageWarning).index === "number");
}

/** Where the scenario stage put each component; `[]` for a build that predates the getter or an unexpected shape. */
function readScenarioPlacements(result: object): ScenarioStagePlacement[] {
  const raw = (result as { scenarioPlacements?: () => unknown }).scenarioPlacements?.();
  if (!Array.isArray(raw)) return [];
  return raw.filter((p): p is ScenarioStagePlacement => typeof p === "object" && p !== null && typeof (p as ScenarioStagePlacement).kind === "string" && typeof (p as ScenarioStagePlacement).index === "number");
}

function validateScenario(raw: unknown): ScenarioConfig {
  if (typeof raw !== "object" || raw === null) throw new Error("WASM returned invalid scenario");
  const c = raw as Record<string, unknown>;
  for (const key of ["variables", "node_events", "passage_conditions", "passage_events"]) {
    if (!Array.isArray(c[key])) throw new Error(`WASM scenario: invalid ${key}`);
  }
  return raw as ScenarioConfig;
}

export function generateMaze(seed: number, config: GenerateConfig, onProgress?: (progress: number) => void): GenerateMazeResult {
  const wasm = getWasm();
  const result = onProgress
    ? wasm.generate_with_progress(BigInt(seed), config, onProgress)
    : wasm.generate(BigInt(seed), config);
  try {
    const snapshot = validateSnapshot(result.snapshot());

    // Copy the debug tape buffers out of WASM linear memory now — the WASM-side views are
    // invalidated by the next call into the module (see `GenerateResult` doc comments in
    // `maze-wasm/src/result.rs`), so this is the only safe place to read them.
    const nodeTable = result.debugTapeNodeTable();
    const payload = result.debugTapePayload();
    let debugTape: DebugTape | undefined;
    if (nodeTable && payload) {
      const sourceScopeNames = result.sourceScopeNames();
      const rawSourceEventKinds = result.sourceEventKinds();
      if (sourceScopeNames.length === 0 || rawSourceEventKinds.length === 0) {
        throw new Error("generateMaze: debug tape present but sourceScopeNames/sourceEventKinds is empty");
      }
      if (sourceScopeNames.length !== rawSourceEventKinds.length) {
        throw new Error(`generateMaze: sourceScopeNames/sourceEventKinds length mismatch: ${sourceScopeNames.length} vs ${rawSourceEventKinds.length}`);
      }
      const rawAllNodes = result.debugAllNodes();
      const allNodes = Array.isArray(rawAllNodes) && rawAllNodes.every(isNodeDto) ? rawAllNodes : [];
      debugTape = {
        nodeTable: nodeTable.slice(),
        payload: payload.slice(),
        sourceScopeNames,
        sourceEventKinds: rawSourceEventKinds.map(toEventedEventKind),
        debugValueNames: zipDebugValueNames(result.debugValueNames(), result.debugValueKinds()),
        allNodes,
      };
    }

    return { snapshot, debugTape, scenario: validateScenario(result.scenario()), scenarioWarnings: readScenarioWarnings(result), scenarioPlacements: readScenarioPlacements(result) };
  } finally {
    // `GenerateResult` is a wasm-bindgen class — its Rust-side allocation (including the debug
    // tape buffers) is only released on an explicit `free()`, not by JS garbage collection.
    result.free();
  }
}

export function computeAnalytics(config: ComputeAnalyticsConfig): MazeSnapshot {
  const raw = getWasm().compute_analytics(config);
  return validateSnapshot(raw);
}
