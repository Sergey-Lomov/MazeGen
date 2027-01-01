import { generateMaze, startGenerateMaze } from "../../wasm/mazeService";
import type { GenerateMazeResult } from "../../wasm/mazeService";
import type { GenerateConfig, WasmTessellationConfig, StrategyConfig, QcRuleConfig } from "../../wasm/types";
import type { Zone } from "../../wasm/mazeService";
import type { FieldConfig } from "../../fieldConfig";
import { topologyKey } from "../topologyWire";
import { presetTeleportEntryToState, presetVerticalPassageDirectionToDto } from "../../domain/fieldEditUtils";
import { computeInvalidKeys, computeInvalidTeleportIds, computeInvalidLockedNodeKeys, computeInvalidEndpoint, computeInvalidSplitPoints, computeInvalidVerticalPassageIds, computeInvalidElevatorIds, filterZonesToField } from "../../domain/fieldValidity";
import { buildZoneOverrideWire } from "../../domain/zoneOverrides";
import { presetEndpointFromKey, presetEndpointToDto } from "../../domain/presetEndpoint";
import { scenarioGenerationInputOf } from "../scenarioGenerationInput";
import { scenarioBaselineComponents } from "../../scenario/scenarioPostEdit";
import type { ScenarioEntrySources } from "../../scenario/scenarioPresets";
import type { ScenarioComponent, ScenarioVariable } from "../../scenario/scenarioModel";
import { configAllCells, resolveFieldConfig } from "../../domain/tessellationCells";
import { postEditTeleportsToDto } from "../../domain/postEditUtils";
import { derivedStateToLegacyFields as legacyFieldsFor, nextPostEditIdCounters, nextSplitSlotIdCounters } from "./postEditSliceHelpers";
import { buildMultiFloorPostEditDraft, buildPostEditBaseline } from "./postEditBaselineBuilders";
import { MAX_NESTED_STRATEGY_DEPTH, sendableChecks, strategyUnavailable } from "../storeTypes";
import { buildZoneScopesWire } from "../../domain/qcZoneScope";
import { ruleIsSendable } from "../qcDerivedProblems";
import type { MazeStore, PostEditTool, QcRuleState, NestedStrategyState, DebugArenaHandle } from "../storeTypes";
import { activeFloorTessellationOf, activeFloorField, floorTessellationOf, resolveFieldAtOf, relevantRuleParams } from "../storeHelpers";
import { warmCartesianCache } from "../../domain/cartesianCache";
import { parseTape, topLevelSourceScopes, sourceContentStart } from "../../debug/eventTape";
import { adapterForKind } from "../../debug/algorithmRegistry";
import { notify } from "../../notifications/notificationStore";
import { registerNotificationCode } from "../../notifications/notificationRegistry";
import * as m from "~/paraglide/messages";
import { MAX_SIZE_PARAM_ID } from "../sizeThresholdIntervals";

let activeGeneration: import("../../wasm/workerPool").WorkerJob<GenerateMazeResult> | null = null;

/** Cancelling terminates the worker, so no partial WASM state can leak into the next run. */
export function cancelActiveGeneration(): void {
  activeGeneration?.cancel(new Error("Generation cancelled"));
  activeGeneration = null;
}

const GENERATION_FREE_FIELD_TOO_SMALL = "generation.free_field_too_small";
const GENERATION_RUN_FAILED = "generation.run_failed";
registerNotificationCode(GENERATION_FREE_FIELD_TOO_SMALL, { severity: "error", message: () => m["generation.error_free_field_too_small"]() });
registerNotificationCode(GENERATION_RUN_FAILED, { severity: "error", message: () => m[GENERATION_RUN_FAILED]() });

export type StoreSet = (partial: Partial<MazeStore> | ((s: MazeStore) => Partial<MazeStore>)) => void;
export type StoreGet = () => MazeStore;

/** Picks `DebugArenaHandle.algorithmKind` out of a resolved `sources` list — the generation
 *  source's own kind, *not* necessarily `sources[0]` (GitHub issue #225's "preset setup" source,
 *  when present, is always merged before generation — Contract A, `Specs/event_log.md`'s #147
 *  section). Falls back to `sources[sources.length - 1].kind` (always "quality_control", per
 *  Contract A's fixed source order) only for `qc_experiment` runs (GitHub issue #173), which have
 *  no generation source at all — a preset setup source can still precede it there (it's
 *  independent of `qc_experiment`, see `runner.rs`'s `preset_setup_log` doc comment). Requires
 *  `sources` non-empty (call sites only reach this once `sources.length > 0` is already known). */
export function resolveAlgorithmKind(sources: DebugArenaHandle["sources"]): DebugArenaHandle["algorithmKind"] {
  const generationSource = sources.find((s) => s.kind !== "preset_setup" && s.kind !== "quality_control");
  return generationSource?.kind ?? sources[sources.length - 1].kind;
}

export function fieldConfigToWasm(cfg: FieldConfig): WasmTessellationConfig {
  return cfg.tessellation;
}

// Recursively builds one nested `StrategyConfig` from a `NestedStrategyState` — mirrors
// `ruleToConfig`'s param-filtering (only descriptor-known param ids are forwarded), plus its own
// `slot_id` and recursively-built `nested` list. Unlike top-level strategies, nested params are
// per-node (`n.params`), not looked up from another rule — see
// `NestedStrategyState`'s doc comment for why (two rules must be able to configure the same
// nested strategy independently). `depth` guards against a pathologically deep tree (e.g. loaded
// from a project file) blowing the call stack on every `generate()` call — see
// `MAX_NESTED_STRATEGY_DEPTH`'s doc comment.
//
// `NESTED_STRATEGY_WEIGHT_PARAM_ID` is forwarded unconditionally, alongside whatever the
// descriptor declares — a dispatcher like `weighted_region_merge` reads a nested entry's weight
// straight out of its own `param_overrides["weight"]` (`Specs/repair.md`'s "WeightedRegionMerge-
// Strategy" section), deliberately NOT as a declared `StrategyParam` of the nested strategy
// itself (weight is the *dispatcher's* convention, not the nested strategy's own knob) — so the
// normal "only descriptor-known ids" filter would silently drop it.
export const NESTED_STRATEGY_WEIGHT_PARAM_ID = "weight";

// Same forwarding rule for `size_threshold_region_merge`'s per-candidate size bound
// (`max_size`, maze-core `SIZE_THRESHOLD_REGION_MERGE_PARAM_MAX_SIZE`).
export const NESTED_STRATEGY_MAX_SIZE_PARAM_ID = MAX_SIZE_PARAM_ID;

function nestedToConfig(state: MazeStore, n: NestedStrategyState, depth = 0): StrategyConfig {
  const descriptor = state.availableStrategies.find((s) => s.id === n.strategyId);
  const params: Record<string, string> = {};
  if (descriptor) {
    for (const p of descriptor.params) {
      if (n.params[p.id] !== undefined) params[p.id] = n.params[p.id];
    }
  }
  if (n.params[NESTED_STRATEGY_WEIGHT_PARAM_ID] !== undefined) {
    params[NESTED_STRATEGY_WEIGHT_PARAM_ID] = n.params[NESTED_STRATEGY_WEIGHT_PARAM_ID];
  }
  if (n.params[NESTED_STRATEGY_MAX_SIZE_PARAM_ID] !== undefined) {
    params[NESTED_STRATEGY_MAX_SIZE_PARAM_ID] = n.params[NESTED_STRATEGY_MAX_SIZE_PARAM_ID];
  }
  return {
    id: n.strategyId,
    params,
    slot_id: n.slotId,
    nested: depth >= MAX_NESTED_STRATEGY_DEPTH ? [] : n.nested.map((child) => nestedToConfig(state, child, depth + 1)),
  };
}

// Builds a rule's `StrategyConfig` from its own `strategyId`/`strategyParams` (the rule's
// real, user-configured weights) — shared by `ruleToConfig` (generation) and `confirmPostEdit`
// (GitHub issue #532, so post-edit's route score is computed from the same real weights generation
// uses, never defaults — see `AnalyticsRuleGroupConfig.strategy` on the wasm side).
export function ruleStrategyToConfig(state: MazeStore, g: QcRuleState): StrategyConfig | null {
  if (!g.strategyId || g.disabled || strategyUnavailable(g)) return null;
  const descriptor = state.availableStrategies.find((s) => s.id === g.strategyId);
  const paramOverrides = g.strategyParams;
  const params: Record<string, string> = {};
  if (descriptor) {
    for (const p of descriptor.params) {
      if (paramOverrides[p.id] !== undefined) params[p.id] = paramOverrides[p.id];
    }
  }
  const nested = g.nestedStrategies.map((n) => nestedToConfig(state, n));
  return { id: g.strategyId, params, ...(nested.length > 0 ? { nested } : {}) };
}

// Builds one `QcRuleConfig` from a `QcRuleState` — `ruleDisabled` filtering happens in
// `buildGenerateConfig` before this is called (per-stage, per rule), not here.
function ruleToConfig(state: MazeStore, g: QcRuleState, fieldZones: readonly Zone[]): QcRuleConfig {
  const strategy = ruleStrategyToConfig(state, g);
  // Order preserved from `QcRuleState.checks` — no resorting, so serialization/test
  // determinism doesn't depend on Map/object iteration order at this layer. A `disabled` check
  // (see `CheckInstance.disabled`'s doc comment) is omitted entirely, as if never selected.
  const checks = sendableChecks(g).map((c) => ({ local_id: c.localId.toString(), type_id: c.typeId, params: c.params }));
  // Rule-level parameters (e.g. `protect_route`, GitHub issue #253) — only descriptor-known ids
  // relevant to this rule's own composition are forwarded, same relevance rule `RuleParamsSection`
  // uses for display (`relevantRuleParams`), same "only descriptor-known ids" spirit
  // `nestedToConfig`/the strategy branch above use.
  const activeCheckTypeIds = sendableChecks(g).map((c) => c.typeId);
  const ruleParams: Record<string, string> = {};
  for (const p of relevantRuleParams(state.availableRuleParams, activeCheckTypeIds, g.disabled ? null : g.strategyId)) {
    if (g.params[p.id] !== undefined) ruleParams[p.id] = g.params[p.id];
  }
  const zone_scopes = buildZoneScopesWire(g, fieldZones, state.zoneGroups);
  return { id: g.id, checks, strategy, params: ruleParams, ...(zone_scopes ? { zone_scopes } : {}) };
}

/** The project's currently-valid preset connections (regular + teleport), converted to wire DTOs
 *  — shared by `buildGenerateConfig` (generation, every floor at once — GitHub issue #340) and
 *  `confirmPostEdit` (GitHub issue #245's `ComputeAnalyticsConfig.preset_connections`, which only
 *  ever resolves against floor 0 — `Specs/floors.md`'s "Non-goals" — hence `floorZeroOnly`). An
 *  "undefined"-state or geometrically-invalid entry (removed cell, shrunk tessellation, on any
 *  floor) is excluded, same as `buildGenerateConfig` already excluded them before this was
 *  extracted. */
export function buildValidPresetConnections(state: MazeStore, floorZeroOnly = false): import("../../wasm/types").PresetConnection[] {
  const resolveFieldAt = resolveFieldAtOf(state);
  const invalidKeys = computeInvalidKeys(state.presetConnections, resolveFieldAt);
  const onFloorZero = (level: number | undefined) => !floorZeroOnly || (level ?? 0) === 0;
  const validPresets = Array.from(state.presetConnections.entries())
    .filter(([key, e]) => e.state !== "undefined" && !invalidKeys.has(key) && onFloorZero(e.from.level) && onFloorZero(e.to.level))
    .map(([, e]) => ({
      from: presetEndpointToDto(e.from), to: presetEndpointToDto(e.to),
      state: e.state as import("../../wasm/types").PresetConnectionState,
    }));
  const invalidTeleportIds = computeInvalidTeleportIds(state.presetTeleports, resolveFieldAt);
  const validTeleportPresets = state.presetTeleports
    .filter(t => !invalidTeleportIds.has(t.id) && onFloorZero(t.from.level) && onFloorZero(t.to.level))
    .map(t => ({ from: presetEndpointToDto(t.from), to: presetEndpointToDto(t.to), state: presetTeleportEntryToState(t.direction) }));
  return [...validPresets, ...validTeleportPresets];
}

/** The project's currently-valid preset `VerticalPassage` links, converted to wire DTOs (GitHub
 *  issue #357) — kept as their own top-level `GenerateConfig.preset_vertical_passages` field (not
 *  folded into `preset_connections`), mirroring `PresetVerticalPassage`'s own Rust-side rationale. */
export function buildValidPresetVerticalPassages(state: MazeStore): import("../../wasm/types").PresetVerticalPassageDto[] {
  const resolveFieldAt = resolveFieldAtOf(state);
  const invalidIds = computeInvalidVerticalPassageIds(state.presetVerticalPassages, resolveFieldAt);
  return state.presetVerticalPassages
    .filter((p) => !invalidIds.has(p.id))
    .map((p) => ({
      from: presetEndpointToDto(p.from), to: presetEndpointToDto(p.to),
      one_way: presetVerticalPassageDirectionToDto(p.direction),
    }));
}

/** The project's currently-valid preset `Elevator` links, converted to wire DTOs (GitHub issue #357). */
export function buildValidPresetElevators(state: MazeStore): import("../../wasm/types").PresetElevatorDto[] {
  const resolveFieldAt = resolveFieldAtOf(state);
  const invalidIds = computeInvalidElevatorIds(state.presetElevators, resolveFieldAt);
  return state.presetElevators
    .filter((e) => !invalidIds.has(e.id))
    .map((e) => ({ floors: e.floors.map(presetEndpointToDto) }));
}

export function buildGenerateConfig(state: MazeStore): GenerateConfig | null {
  const activeField = activeFloorField(state);
  if (activeField.isEditingField && activeField.fieldPoints.size < 2) return null;
  const ruleById = new Map(state.rules.map((g) => [g.id, g]));
  const resolveFieldAt = resolveFieldAtOf(state);
  // Zone scopes of rules (GitHub issue #1039) and zone overrides read the zones cut to the field.
  const fieldZones = filterZonesToField(state.zones, resolveFieldAt);
  // A `disabled` stage is omitted entirely — as if it didn't exist for this run, same as a
  // `ruleDisabled` rule being omitted from its stage's `rules` below (not sent with an empty
  // `rules: []`, which would still be a real, dispatchable-if-non-empty stage entry).
  // `ruleDisabled` filtering happens here, per stage, before any config crosses the wasm
  // boundary — a disabled rule is simply absent from `stage.rules`, not sent as `strategy: null`
  // (that shape is reserved for a rule that legitimately has no strategy assigned). Every
  // remaining rule is sent, including ones with no strategy — `strategy: null` for those, not an
  // omitted entry. The wasm layer still needs the rule's check composition to merge/attribute
  // issues correctly even when nothing repairs them (see Specs/repair.md). An empty stage after
  // this filtering is sent as-is (`rules: []`) — core handles a stage with no dispatchable rules
  // as a trivial degenerate case (see Specs/repair.md's "Stages" section).
  const stages = state.stages
    .filter((s) => !s.disabled)
    .map((s) => ({
      id: s.id,
      name: s.name,
      ...(s.scenario ? { scenario: true } : {}),
      rules: s.scenario ? [] : s.ruleIds
        .map((id) => ruleById.get(id))
        // A rule with zero *effective* checks (every member disabled, or the rule left with no
        // members at all — see `QcRuleState.checks`'s "can become empty" doc comment) is omitted
        // the same way a `ruleDisabled` rule is: core's `build_qc_and_repair` rejects an empty
        // `checks` array outright ("rule <id> has no checks"), so it must never cross the wasm
        // boundary with one.
        .filter((g): g is QcRuleState => g !== undefined && !g.ruleDisabled && ruleIsSendable(g, state.zones, state.zoneGroups))
        .map((g) => ruleToConfig(state, g, fieldZones)),
    }));
  const activeTessellation = activeFloorTessellationOf(state);
  const lockedEntries = new Map(state.lockedNodes);
  for (const key of state.autoLockedNodes) {
    if (!lockedEntries.has(key)) lockedEntries.set(key, "both");
  }
  // Key is "x,y" (floor 0) or "x,y@level" (GitHub issue #340) — parsed back into (point, level)
  // for the wire DTO, same convention `presetEndpointKey`/`splitPointsCore.ts`'s `pointKey` use.
  // A lock outside its floor's field is dropped here: the Rust side rejects an unresolvable endpoint.
  const invalidLockKeys = computeInvalidLockedNodeKeys(lockedEntries, resolveFieldAt);
  const locked_nodes = Array.from(lockedEntries.entries()).flatMap(([key, kind]) => {
    if (invalidLockKeys.has(key)) return [];
    const endpoint = presetEndpointFromKey(key);
    return endpoint === null ? [] : [{ point: presetEndpointToDto(endpoint), kind }];
  });
  const invalidGenSource = computeInvalidEndpoint(state.presetGenSource, resolveFieldAt);
  const invalidSplitKeys = computeInvalidSplitPoints(state.presetSplitPoints, resolveFieldAt);
  const split_points: [[number, number], number, number][] = Object.entries(state.presetSplitPoints)
    .filter(([key]) => !invalidSplitKeys.has(key))
    .flatMap(([key, slots]) => {
      const [pointPart, levelPart] = key.split("@");
      const [x, y] = pointPart.split(",").map(Number) as [number, number];
      const level = levelPart === undefined ? 0 : Number(levelPart);
      return slots.map((slotId): [[number, number], number, number] => [[x, y], slotId, level]);
    });
  const zone_overrides = state.initialConfig.method === "custom_vertex_based"
    ? buildZoneOverrideWire(state.zoneOverrides, fieldZones, state.zoneGroups)
    : [];
  const level_fields = state.floors.map((floor) => configAllCells(floorTessellationOf(state, floor.id), state.smoothPrimitives));
  const scenarioInput = scenarioGenerationInputOf(state);
  return {
    tessellation: fieldConfigToWasm(activeTessellation),
    level_fields,
    ...topologyKey(state),
    stages,
    ...(state.repairMaxIterations != null ? { repair_max_iterations: state.repairMaxIterations } : {}),
    ...(state.repairTimeBudgetSecs != null ? { repair_time_budget_secs: state.repairTimeBudgetSecs } : {}),
    initial: state.initialConfig,
    elements: state.elementsConfig,
    // Teleports of the scenario force their links; a basic passage does not, the core opens an undefined side itself (GitHub issue #1176).
    preset_connections: [...buildValidPresetConnections(state), ...scenarioInput.connections],
    preset_vertical_passages: [...buildValidPresetVerticalPassages(state), ...scenarioInput.verticalPassages],
    preset_elevators: [...buildValidPresetElevators(state), ...scenarioInput.elevators],
    locked_nodes,
    split_points,
    split_generation: {
      pattern_mode: state.splitPatternMode,
      max_split_nodes: state.splitMaxNodes,
      patterns: state.splitPatterns,
    },
    ...(state.presetGenSource && !invalidGenSource ? { preset_gen_source: presetEndpointToDto(state.presetGenSource) } : {}),
    generation_source_mode: state.generationSourceMode,
    ...(zone_overrides.length > 0 ? { zone_overrides } : {}),
    ...(scenarioInput.scenario ? { scenario: scenarioInput.scenario } : {}),
    ...(scenarioInput.components ? { scenario_components: scenarioInput.components } : {}),
  };
}

/** Applies QC experiment mode's config overrides in place — no preset protection at all
 *  (including locked nodes, manual or auto-computed): the whole point is letting QC/repair
 *  freely rework a hand-crafted preset setup. Shared by `generateWithSeed` (the real call) and
 *  `buildExactGenerateCallPayload` (the debug-export call), so both stay in sync. */
function applyQcExperimentOverrides(config: GenerateConfig): void {
  config.qc_experiment = true;
  config.locked_nodes = [];
}

function prepareGeneration(get: StoreGet, set: StoreSet, qcExperiment: boolean) {
  const state = get();
  const activeField = activeFloorField(state);
  if (activeField.isEditingField && activeField.fieldPoints.size < 2) {
    set({ error: { kind: "free_field_too_small" }, generationStatus: "error" });
    notify({ source: "generation", code: GENERATION_FREE_FIELD_TOO_SMALL });
    return null;
  }
  const activeTessellation = activeFloorTessellationOf(state);
  const debugMode = state.debugMode;
  const config = buildGenerateConfig(state);
  if (!config) return null;
  if (qcExperiment) {
    applyQcExperimentOverrides(config);
    if (debugMode) config.debug_events = true;
  } else if (debugMode) {
    config.debug_events = true;
  }
  // The components behind each entry of the config, kept with it: the stage reports where it put them by entry index (GitHub issue #1177).
  const scenarioPlan = { sources: scenarioGenerationInputOf(state).sources, components: state.scenarioComponents, variables: state.scenarioVariables };
  return { activeTessellation, debugMode, config, scenarioPlan };
}

/** What `applyGenerationResult` needs to tell which scenario component the stage put where. */
interface ScenarioPlanSnapshot {
  sources: ScenarioEntrySources;
  components: readonly ScenarioComponent[];
  variables: readonly ScenarioVariable[];
}

function applyGenerationResult(
  result: GenerateMazeResult,
  get: StoreGet,
  set: StoreSet,
  activeTessellation: ReturnType<typeof activeFloorTessellationOf>,
  debugMode: boolean,
  scenarioPlan: ScenarioPlanSnapshot,
): void {
  const { snapshot, debugTape, scenario, scenarioWarnings, scenarioPlacements } = result;
  {
    warmCartesianCache(activeTessellation, get().floorTopology[get().activeFloorId] ?? null);
    let debugArena: DebugArenaHandle | null = null;
    let lastStep = 0;
    if (debugMode && debugTape) {
      const tape = parseTape(debugTape.nodeTable, debugTape.payload);
      // One entry per top-level source scope (GitHub issue #147/#169/#225) — preset setup (when
      // present) always first, then generation, then QC, per Contract A (`Specs/event_log.md`'s
      // #147 section). Checkpoints (GitHub issue #128, generalized past Recursive Backtracker) are computed on
      // the web side (`resolveDebugArenaMetadata`) per source — each source's own opaque
      // `checkpointFroms` lives on its own `sources[]` entry (see `DebugArenaHandle.sources`'s doc
      // comment), since every adapter's snapshot shape differs.
      const topLevelScopes = topLevelSourceScopes(tape);
      let runningStep = 0;
      const sources: DebugArenaHandle["sources"] = [];
      for (let i = 0; i < topLevelScopes.length; i++) {
        const scope = topLevelScopes[i];
        const kind = debugTape.sourceEventKinds[i];
        // See `sourceContentStart`'s doc comment (GitHub issue #147) for why this isn't just
        // `scope.nodeIndex`/`topLevelScopes[i + 1].nodeIndex`.
        const startIndex = sourceContentStart(tape, scope.nodeIndex);
        const endIndex = i + 1 < topLevelScopes.length
          ? sourceContentStart(tape, topLevelScopes[i + 1].nodeIndex)
          : tape.nodeCount;
        const metadata = adapterForKind(kind).resolveMetadata(tape, startIndex, endIndex);
        const startStep = runningStep;
        runningStep += metadata.totalSteps;
        sources.push({ scopeName: scope.scopeName, kind, nodeIndex: scope.nodeIndex, startStep, endStep: runningStep, checkpointFroms: metadata.checkpointFroms });
      }
      const totalSteps = runningStep;
      // `sources.length > 0` (not `totalSteps > 0`, GitHub issue #173) — a qc_experiment run with
      // zero repair mutations (e.g. an empty field, no preset connections, no strategy able to
      // act) still has a "quality_control" scope to show, just with nothing to scrub through: the
      // debug panel should render a single static frame (the graph as-is) rather than not appear
      // at all. `lastStep` stays 0 in that case (nothing to advance to).
      if (sources.length > 0) {
        // debugValueNames (GitHub issue #131) comes from the WASM response's static declaration
        // (GenerateResult::debug_value_names()), not from scanning the tape — see
        // resolveDebugArenaMetadata's doc comment for why.
        debugArena = {
          tape, algorithmKind: resolveAlgorithmKind(sources), sources, nodes: snapshot.nodes, totalSteps,
          debugValueNames: debugTape.debugValueNames, allNodes: debugTape.allNodes,
        };
        lastStep = Math.max(0, totalSteps - 1);
      }
    }
    // GitHub issue #222: the generator can now mint extra nodes at a point during its own run
    // (automatic split), with no corresponding slot ever registered on the web side — derive one
    // fresh from the snapshot itself so `ManageSplitNodesDialog`/`postEditActiveSplitNode`-based
    // resolution (and rendering) see every resulting node, not just the point's original one.
    // `buildMultiFloorPostEditDraft` is shared with `resetPostEdit`'s identical rebuild in
    // `postEditSlice.ts` (GitHub issue #425 — the two used to duplicate this per-level logic, and
    // this path's own copy used a single global, level-unaware node/point grouping across every
    // floor combined, silently breaking every split point on any floor above the first).
    const { draftTeleports: generatedTeleports } = buildMultiFloorPostEditDraft(snapshot.nodes, snapshot.edges);
    // Fresh baseline at a bumped revision (GitHub issue #543 plan section 4) — a new generation is
    // the one case that changes the revision; every other post-edit mutation replays on top of the
    // same one. Command log resets to empty (no draft edits survive a fresh generate()).
    const revision = (get().postEditBaseline?.revision ?? 0) + 1;
    const baseline = buildPostEditBaseline(snapshot.nodes, snapshot.edges, revision, snapshot.start, snapshot.finish, scenarioBaselineComponents(scenarioPlacements ?? [], scenarioPlan.sources, scenarioPlan.components), [...scenarioPlan.variables]);
    const draftEdges = baseline.derived.edges;
    const draftMeta = baseline.derived.meta;
    set({
      nodes: snapshot.nodes,
      edges: snapshot.edges,
      start: snapshot.start,
      finish: snapshot.finish,
      scenario: scenario ?? null,
      scenarioStageWarnings: scenarioWarnings ?? [],
      navNodes: snapshot.nav_nodes,
      navEdges: snapshot.nav_edges,
      statistics: snapshot.statistics,
      selectedNode: null,
      issues: snapshot.issues,
      error: null,
      activeFieldConfig: resolveFieldConfig(activeTessellation, get().smoothPrimitives),
      routeInfo: snapshot.route_info,
      timing: snapshot.timing,
      generationStatus: "done",
      debugArena,
      debugStep: lastStep,
      debugStale: false,
      debugValueToggles: new Set(),
      showKruskalDsuGroups: false,
      debugSearchQuery: "",
      debugFocusNodeIndex: null,
      postEditBaseline: baseline,
      postEditDerived: baseline.derived,
      postEditCommands: [],
      ...legacyFieldsFor(baseline.derived),
      ...nextPostEditIdCounters(baseline.derived),
      postEditActiveSplitNode: {},
      _nextSplitSlotId: nextSplitSlotIdCounters(baseline.derived.splitPoints),
      postEditTeleportPendingFrom: null,
      postEditChangesEntityFilter: null,
      // Filled directly from the just-computed `snapshot` (same graph, same analytics) instead
      // of re-running `confirmPostEdit`'s own `computeAnalytics` wasm call, which would recompute
      // an identical result from scratch (see GitHub issue #138 profiling).
      postEditEdges: draftEdges,
      // Every teleport endpoint here is already a real, resolved `NodeId` (wasm reports one
      // regardless of which of a point's nodes it is) — a plain node endpoint, not a `split` one,
      // so `resolveSplit` is never actually invoked even though `generatedSplitPoints` may be
      // non-empty.
      postEditTeleportEdges: postEditTeleportsToDto(generatedTeleports, () => undefined),
      postEditMeta: draftMeta,
      postEditRefreshError: null,
      postEditAnalytics: {
        statistics: snapshot.statistics,
        routeInfo: snapshot.route_info,
        navNodes: snapshot.nav_nodes,
        navEdges: snapshot.nav_edges,
        issues: snapshot.issues,
      },
      postEditTool: "wall" as PostEditTool,
      postEditDirty: false,
      mazeDirty: true,
      _generatedStart: snapshot.start,
      _generatedFinish: snapshot.finish,
      _generatedNodes: snapshot.nodes,
      _generatedEdges: snapshot.edges,
      // Pending placement UI state (GitHub issue #341) has no generation-time counterpart to seed
      // from — a fresh generate() clears it, same as it clears every other post-edit draft
      // collection above. The vertical-passage/elevator id counters themselves are seeded by
      // `nextPostEditIdCounters` above, past whatever generation-baked entries the baseline just
      // extracted (GitHub issue #564) — no longer hardcoded back to `1`.
      postEditVerticalPassagePending: null,
      postEditElevatorPending: null,
      postEditSplitTargetPrompt: null,
    });
  }
}

export function generateWithSeed(seed: number, get: StoreGet, set: StoreSet, qcExperiment = false): void {
  const prepared = prepareGeneration(get, set, qcExperiment);
  if (!prepared) return;
  try {
    applyGenerationResult(generateMaze(seed, prepared.config), get, set, prepared.activeTessellation, prepared.debugMode, prepared.scenarioPlan);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    set({ error: { kind: "run_failed", message: msg }, generationStatus: "error" });
    notify({ source: "generation", code: GENERATION_RUN_FAILED, details: msg });
  }
}

export async function generateWithSeedAsync(seed: number, get: StoreGet, set: StoreSet, qcExperiment = false): Promise<void> {
  const prepared = prepareGeneration(get, set, qcExperiment);
  if (!prepared) return;
  set({ generationProgress: 0 });
  // A worker normally reports progress asynchronously, but keep the callback safe for a client
  // that reports eagerly as well (including alternate worker implementations).
  let job: import("../../wasm/workerPool").WorkerJob<GenerateMazeResult> | null = null;
  job = startGenerateMaze(seed, prepared.config, (progress) => {
    if (activeGeneration === job) set({ generationProgress: Math.max(0, Math.min(100, progress)) });
  });
  activeGeneration = job;
  try {
    const result = await job.promise;
    if (activeGeneration !== job) return;
    applyGenerationResult(result, get, set, prepared.activeTessellation, prepared.debugMode, prepared.scenarioPlan);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === "Generation cancelled") {
      // A replacement run may have started after the cancellation retired this worker. Do not
      // let the old promise erase that run's overlay or status.
      if (activeGeneration === null) set({ generationProgress: null, generationStatus: "idle" });
      return;
    }
    set({ error: { kind: "run_failed", message: msg }, generationStatus: "error" });
    notify({ source: "generation", code: GENERATION_RUN_FAILED, details: msg });
  } finally {
    if (activeGeneration === job) activeGeneration = null;
    if (activeGeneration === null) set({ generationProgress: null });
  }
}

/**
 * Builds the exact `{ seed, config }` payload that the last actual `generateWithSeed` call sent
 * into `generateMaze` -- same `buildGenerateConfig(state)` call, same seed resolution (the last
 * seed actually used, falling back to the configured one), and `lastUsedQcExperiment` (not the
 * live `qcExperiment` toggle, which may have been flipped since without a new run happening) --
 * but instead of calling the wasm core, returns it for download. Lets a bug report attach the
 * literal input the core received, without anyone hand-reconstructing the JS->wasm config-building
 * logic (tessellation point centering/ordering, rule composition, etc.) by hand and risking drift
 * from the real code path. Returns `null` under the same precondition `generateWithSeed` bails out on.
 */
export function buildExactGenerateCallPayload(get: StoreGet): { seed: number; config: GenerateConfig } | null {
  const state = get();
  const field = activeFloorField(state);
  if (field.isEditingField && field.fieldPoints.size < 2) return null;
  const seed = state.lastUsedSeed ?? state.seed;
  const config = buildGenerateConfig(state);
  if (!config) return null;
  if (state.lastUsedQcExperiment) {
    applyQcExperimentOverrides(config);
  }
  return { seed, config };
}
