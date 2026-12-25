import { describe, it, expect, vi, beforeEach } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { encodePoint } from "../domain/tessellationProjection";
import { fieldConfigToWasm, resolveAlgorithmKind } from "../store/slices/generationSlice";
import { configAllCells } from "../domain/tessellationCells";
import { baseStoreState, emptyFreePoints, mockSnapshot, mockGenerateMazeResult, resetGenerationMocks, makeRule, TEST_FLOOR_ID, baseFloorFieldConfig } from "./storeTestHelpers";
import type { DebugArenaHandle } from "../store/storeTypes";
import { resetNotifications } from "../notifications/notificationStore";
import { errorCards, errorDetails } from "./notificationTestHelpers";

vi.mock("../wasm/mazeService", async (importActual) => ({
  getFieldPreset: (await importActual<typeof import("../wasm/mazeService")>()).getFieldPreset,
  getFieldCapabilities: (await importActual<typeof import("../wasm/mazeService")>()).getFieldCapabilities,
  translateFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).translateFieldCells,
  reflectFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).reflectFieldCells,
  generateMaze: vi.fn(),
  computeAnalytics: vi.fn(),
  getAvailableChecks: vi.fn(() => []),
  getAvailableStrategies: vi.fn(() => []),
  getAvailableRuleParams: vi.fn(() => []),
  getGeometrySnapshot: (await importActual<typeof import("../wasm/mazeService")>()).getGeometrySnapshot,
  getCellAt: (await importActual<typeof import("../wasm/mazeService")>()).getCellAt,
  getCellsInRegion: (await importActual<typeof import("../wasm/mazeService")>()).getCellsInRegion,
}));
vi.mock("../wasm/wasmLoader", async (importActual) => ({
  ...(await importActual<typeof import("../wasm/wasmLoader")>()),
  initWasm: vi.fn(() => Promise.resolve()),
}));

import { generateMaze, computeAnalytics } from "../wasm/mazeService";
import { initWasm } from "../wasm/wasmLoader";
import { fieldOf } from "./fieldConfigFixtures";

beforeEach(() => {
  useMazeStore.setState(baseStoreState());
  resetGenerationMocks(vi.mocked(generateMaze), vi.mocked(computeAnalytics), vi.mocked(initWasm));
  resetNotifications();
});

function source(kind: DebugArenaHandle["algorithmKind"]): DebugArenaHandle["sources"][number] {
  return { scopeName: kind, kind, nodeIndex: 0, startStep: 0, endStep: 0, checkpointFroms: [] };
}

describe("resolveAlgorithmKind", () => {
  it("returns the only source's kind when there's no preset setup or QC", () => {
    expect(resolveAlgorithmKind([source("kruskal")])).toBe("kruskal");
  });

  it("GitHub issue #227: skips a preceding preset_setup source and returns generation's own kind", () => {
    expect(resolveAlgorithmKind([source("preset_setup"), source("kruskal")])).toBe("kruskal");
  });

  it("skips both a preceding preset_setup source and a trailing QC source", () => {
    expect(resolveAlgorithmKind([source("preset_setup"), source("wilson"), source("quality_control")])).toBe("wilson");
  });

  it("qc_experiment run (GitHub issue #173, no generation source): falls back to quality_control, not the first source", () => {
    expect(resolveAlgorithmKind([source("preset_setup"), source("quality_control")])).toBe("quality_control");
  });

  it("qc_experiment run with no preset setup either: single quality_control source", () => {
    expect(resolveAlgorithmKind([source("quality_control")])).toBe("quality_control");
  });
});

describe("mazeStore.generate", () => {
  it("maps Cairo generation config and standard cells to the WASM contract", () => {
    const config = fieldOf("cairo", { shape: "rect", cols: 2, rows: 2 });
    expect(fieldConfigToWasm(config)).toEqual({ kind: "cairo" as const, params: {} });
    // Core returns preset cells sorted by cell id (x, then y).
    expect(configAllCells(config)).toEqual([
      [-3, 2], [-2, -3], [-2, -1], [-1, 2],
      [1, -2], [2, 1], [2, 3], [3, -2],
    ]);
  });

  it("keeps Cairo rectangle cells in their canonical fundamental-square blocks", () => {
    expect(configAllCells(fieldOf("cairo", { shape: "rect", cols: 3, rows: 2 }))).toEqual([
      [-3, 2], [-2, -3], [-2, -1], [-1, 2],
      [1, -2], [2, 1], [2, 3], [3, -2],
      [5, 2], [6, -3], [6, -1], [7, 2],
    ]);
  });

  it("stores snapshot on success", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.getState().generate();
    const s = useMazeStore.getState();
    expect(s.nodes).toEqual(mockSnapshot.nodes);
    expect(s.edges).toEqual(mockSnapshot.edges);
    expect(s.start).toBe(0);
    expect(s.finish).toBe(1);
    expect(s.error).toBeNull();
    expect(s.selectedNode).toBeNull();
  });

  it("clears a stale post-edit refresh error on a new generation (GitHub issue #769)", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({ postEditRefreshError: "analytics failed" });
    useMazeStore.getState().generate();
    expect(useMazeStore.getState().postEditRefreshError).toBeNull();
  });

  it("normalizes the generated field for runtime consumers", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    const config = fieldOf("hex", { shape: "triangle", side: 4 }, "pointy_top");
    useMazeStore.setState({
      floorFields: { [TEST_FLOOR_ID]: baseFloorFieldConfig({ fieldConfig: config }) },
      rules: [],
    });

    useMazeStore.getState().generate();

    expect(generateMaze).toHaveBeenCalledWith(
      expect.any(Number),
      expect.objectContaining({ level_fields: [configAllCells(config, true)] }),
    );
    expect(useMazeStore.getState().activeFieldConfig).toEqual(fieldOf("hex", { shape: "custom", points: configAllCells(config, true) }, "pointy_top"));
  });

  it("derives postEditDraftSplitPoints from a snapshot with an auto-split point (GitHub issue #222)", () => {
    vi.mocked(generateMaze).mockReturnValue({
      snapshot: {
        ...mockSnapshot,
        nodes: [{ id: 0, x: 0, y: 0, i: 0 }, { id: 1, x: 1, y: 0, i: 0 }, { id: 2, x: 1, y: 0, i: 1 }],
      },
      debugTape: undefined,
    });
    useMazeStore.getState().generate();
    const s = useMazeStore.getState();
    expect(s.postEditDraftSplitPoints).toEqual({ "1,0": [0] });
  });

  it("calls generateMaze with current seed and fieldConfig", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({
      seed: 7,
      floorFields: { [TEST_FLOOR_ID]: baseFloorFieldConfig({ fieldConfig: fieldOf("square", { shape: "rect", cols: 3, rows: 4 }) }) },
      rules: [],
    });
    useMazeStore.getState().generate();
    expect(generateMaze).toHaveBeenCalledWith(7, {
      tessellation: fieldConfigToWasm(fieldOf("square", { shape: "rect", cols: 3, rows: 4 })),
      level_fields: [configAllCells(fieldOf("square", { shape: "rect", cols: 3, rows: 4 }))],
      stages: [{ id: "stage_1", name: "Stage 1", rules: [] }],
      repair_max_iterations: 100,
      repair_time_budget_secs: 10,
      initial: expect.objectContaining({ method: "custom_vertex_based" }),
      elements: { one_way_chance: 0.0, teleport_chance: 0, teleport_one_way_chance: 0, split_chance: 0 },
      preset_connections: [],
      preset_vertical_passages: [],
      preset_elevators: [],
      locked_nodes: [],
      split_points: [],
      split_generation: { pattern_mode: false, max_split_nodes: 2, patterns: [] },
      generation_source_mode: "random",
      scenario: expect.anything(),
    });
  });

  it("sends a locked node as a PresetEndpointDto-shaped point, not a nested object", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({
      seed: 7,
      floorFields: { [TEST_FLOOR_ID]: baseFloorFieldConfig({ fieldConfig: fieldOf("square", { shape: "rect", cols: 3, rows: 4 }) }) },
      rules: [],
      lockedNodes: new Map([["0,0", "both"]]),
    });
    useMazeStore.getState().generate();
    expect(generateMaze).toHaveBeenCalledWith(7, expect.objectContaining({
      locked_nodes: [{ point: { point: [0, 0] }, kind: "both" }],
    }));
    useMazeStore.setState({ lockedNodes: new Map() });
  });

  it("sends a split-node lock with its slot in the PresetEndpointDto", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({
      seed: 7,
      floorFields: { [TEST_FLOOR_ID]: baseFloorFieldConfig({ fieldConfig: fieldOf("square", { shape: "rect", cols: 3, rows: 4 }) }) },
      rules: [],
      lockedNodes: new Map([["0,0:3", "out"]]),
    });
    useMazeStore.getState().generate();
    expect(generateMaze).toHaveBeenCalledWith(7, expect.objectContaining({
      locked_nodes: [{ point: { point: [0, 0], slot: 3 }, kind: "out" }],
    }));
    useMazeStore.setState({ lockedNodes: new Map() });
  });

  it("omits a locked node outside its floor's field from the payload", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({
      seed: 7,
      floorFields: { [TEST_FLOOR_ID]: baseFloorFieldConfig({ fieldConfig: fieldOf("square", { shape: "rect", cols: 3, rows: 4 }) }) },
      rules: [],
      lockedNodes: new Map([["0,0", "both"], ["99,99", "both"]]),
    });
    useMazeStore.getState().generate();
    expect(generateMaze).toHaveBeenCalledWith(7, expect.objectContaining({
      locked_nodes: [{ point: { point: [0, 0] }, kind: "both" }],
    }));
    useMazeStore.setState({ lockedNodes: new Map() });
  });

  it("calls generateMaze with hex_parallelogram fieldConfig", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({
      seed: 7,
      floorFields: { [TEST_FLOOR_ID]: baseFloorFieldConfig({ fieldConfig: fieldOf("hex", { shape: "parallelogram", cols: 5, rows: 6 }, "flat_top") }) },
      rules: [],
    });
    useMazeStore.getState().generate();
    expect(generateMaze).toHaveBeenCalledWith(7, {
      tessellation: fieldConfigToWasm(fieldOf("hex", { shape: "parallelogram", cols: 5, rows: 6 }, "flat_top")),
      level_fields: [configAllCells(fieldOf("hex", { shape: "parallelogram", cols: 5, rows: 6 }, "flat_top"))],
      stages: [{ id: "stage_1", name: "Stage 1", rules: [] }],
      repair_max_iterations: 100,
      repair_time_budget_secs: 10,
      initial: expect.objectContaining({ method: "custom_vertex_based" }),
      elements: { one_way_chance: 0.0, teleport_chance: 0, teleport_one_way_chance: 0, split_chance: 0 },
      preset_connections: [],
      preset_vertical_passages: [],
      preset_elevators: [],
      locked_nodes: [],
      split_points: [],
      split_generation: { pattern_mode: false, max_split_nodes: 2, patterns: [] },
      generation_source_mode: "random",
      scenario: expect.anything(),
    });
  });

  it("calls generateMaze with hex_hexagon fieldConfig", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({
      seed: 7,
      floorFields: { [TEST_FLOOR_ID]: baseFloorFieldConfig({ fieldConfig: fieldOf("hex", { shape: "hexagon", radius: 3 }, "pointy_top") }) },
      rules: [],
    });
    useMazeStore.getState().generate();
    expect(generateMaze).toHaveBeenCalledWith(7, {
      tessellation: fieldConfigToWasm(fieldOf("hex", { shape: "hexagon", radius: 3 }, "pointy_top")),
      level_fields: [configAllCells(fieldOf("hex", { shape: "hexagon", radius: 3 }, "pointy_top"))],
      stages: [{ id: "stage_1", name: "Stage 1", rules: [] }],
      repair_max_iterations: 100,
      repair_time_budget_secs: 10,
      initial: expect.objectContaining({ method: "custom_vertex_based" }),
      elements: { one_way_chance: 0.0, teleport_chance: 0, teleport_one_way_chance: 0, split_chance: 0 },
      preset_connections: [],
      preset_vertical_passages: [],
      preset_elevators: [],
      locked_nodes: [],
      split_points: [],
      split_generation: { pattern_mode: false, max_split_nodes: 2, patterns: [] },
      generation_source_mode: "random",
      scenario: expect.anything(),
    });
  });

  it("uses buildFreeConfig when isEditingField", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    const pts = new Set([encodePoint(0, 0), encodePoint(1, 0), encodePoint(0, 1)]);
    useMazeStore.setState({
      seed: 5,
      tessellationKind: "square",
      hexOrientation: "flat_top",
      triOrientation: "r0",
      floorFields: { [TEST_FLOOR_ID]: baseFloorFieldConfig({
        isEditingField: true, fieldPoints: pts, freeFieldPoints: { ...emptyFreePoints(), square: pts },
      }) },
      rules: [],
    });
    useMazeStore.getState().generate();
    const call = vi.mocked(generateMaze).mock.calls[0];
    expect(call[1].tessellation).toEqual({ kind: "square", params: {} });
    expect(call[1].level_fields[0]).toHaveLength(3);
  });

  it("sets error when isEditingField and fieldPoints.size < 2", () => {
    useMazeStore.setState({
      tessellationKind: "square",
      floorFields: { [TEST_FLOOR_ID]: baseFloorFieldConfig({
        isEditingField: true, fieldPoints: new Set([encodePoint(0, 0)]),
        freeFieldPoints: { ...emptyFreePoints(), square: new Set([encodePoint(0, 0)]) },
      }) },
    });
    useMazeStore.getState().generate();
    expect(useMazeStore.getState().error).toEqual({ kind: "free_field_too_small" });
    expect(useMazeStore.getState().generationStatus).toBe("error");
    expect(generateMaze).not.toHaveBeenCalled();
    expect(errorCards()).toEqual(["generation/generation.free_field_too_small"]);
  });

  it("sets error when isEditingField and fieldPoints.size === 0", () => {
    useMazeStore.setState({
      tessellationKind: "square",
      floorFields: { [TEST_FLOOR_ID]: baseFloorFieldConfig({
        isEditingField: true, fieldPoints: new Set<number>(), freeFieldPoints: emptyFreePoints(),
      }) },
    });
    useMazeStore.getState().generate();
    expect(useMazeStore.getState().error).toBeTruthy();
    expect(generateMaze).not.toHaveBeenCalled();
  });

  it("stores error string on Error throw", () => {
    vi.mocked(generateMaze).mockImplementation(() => { throw new Error("bad wasm"); });
    useMazeStore.getState().generate();
    expect(useMazeStore.getState().error).toEqual({ kind: "run_failed", message: "bad wasm" });
    expect(errorCards()).toEqual(["generation/generation.run_failed"]);
    expect(errorDetails("generation.run_failed")).toBe("bad wasm");
  });

  it("stores string error when non-Error thrown", () => {
    vi.mocked(generateMaze).mockImplementation(() => { throw "raw error"; });
    useMazeStore.getState().generate();
    expect(useMazeStore.getState().error).toEqual({ kind: "run_failed", message: "raw error" });
  });

  it("clears selectedNode on generate", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({ selectedNode: 5 });
    useMazeStore.getState().generate();
    expect(useMazeStore.getState().selectedNode).toBeNull();
  });

  it("passes strategyParams overrides to generateMaze", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({
      floorFields: { [TEST_FLOOR_ID]: baseFloorFieldConfig({ fieldConfig: fieldOf("square", { shape: "rect", cols: 10, rows: 10 }) }) },
      rules: [makeRule({ id: "g1", name: "Rule 1", kind: "k1", checks: [{ localId: 0, typeId: "missing_endpoints", params: {}, disabled: false }], nextLocalCheckId: 1, strategyId: "scored_endpoints", strategyParams: { path_weight: "2", junction_weight: "6" } })],
      stages: [{ id: "stage_1", name: "Stage 1", ruleIds: ["g1"], disabled: false, collapsed: false }],
      availableStrategies: [{
        id: "scored_endpoints",
        handles: "missing_endpoints",
        params: [
          { id: "path_weight", label: "Path length weight", kind: { type: "float", default: 1, min: 0, max: 100 } },
          { id: "junction_weight", label: "Junction weight", kind: { type: "float", default: 3, min: 0, max: 100 } },
        ],
        experimental: false,
        nested_slots: [],
      }],
    });
    useMazeStore.getState().generate();
    expect(generateMaze).toHaveBeenCalledWith(42, {
      tessellation: fieldConfigToWasm(fieldOf("square", { shape: "rect", cols: 10, rows: 10 })),
      level_fields: [configAllCells(fieldOf("square", { shape: "rect", cols: 10, rows: 10 }))],
      stages: [{
        id: "stage_1",
        name: "Stage 1",
        rules: [{
          id: "g1",
          checks: [{ local_id: "0", type_id: "missing_endpoints", params: {} }],
          strategy: { id: "scored_endpoints", params: { path_weight: "2", junction_weight: "6" } },
          params: {},
        }],
      }],
      repair_max_iterations: 100,
      repair_time_budget_secs: 10,
      initial: expect.objectContaining({ method: "custom_vertex_based" }),
      elements: { one_way_chance: 0.0, teleport_chance: 0, teleport_one_way_chance: 0, split_chance: 0 },
      preset_connections: [],
      preset_vertical_passages: [],
      preset_elevators: [],
      locked_nodes: [],
      split_points: [],
      split_generation: { pattern_mode: false, max_split_nodes: 2, patterns: [] },
      generation_source_mode: "random",
      scenario: expect.anything(),
    });
  });

  it("omits strategyParams not in descriptor from generateMaze call", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({
      rules: [makeRule({ id: "g1", name: "Rule 1", kind: "k1", checks: [{ localId: 0, typeId: "missing_endpoints", params: {}, disabled: false }], nextLocalCheckId: 1, strategyId: "scored_endpoints", strategyParams: { unknown_param: "99" } })],
      stages: [{ id: "stage_1", name: "Stage 1", ruleIds: ["g1"], disabled: false, collapsed: false }],
      availableStrategies: [{
        id: "scored_endpoints",
        handles: "missing_endpoints",
        params: [
          { id: "path_weight", label: "Path length weight", kind: { type: "float", default: 1, min: 0, max: 100 } },
        ],
        experimental: false,
        nested_slots: [],
      }],
    });
    useMazeStore.getState().generate();
    const call = vi.mocked(generateMaze).mock.calls[0];
    const rule = call[1].stages.flatMap((s) => s.rules).find((g) => g.id === "g1")!;
    expect(rule.strategy!.params).not.toHaveProperty("unknown_param");
    expect(rule.strategy!.params).not.toHaveProperty("path_weight");
  });

  it("forwards a nested strategy's weight param_override even though it's not a declared param", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({
      rules: [{
        id: "g1", name: "Rule 1", kind: "region_needs_expansion",
        checks: [{ localId: 0, typeId: "min_region_size", params: {}, disabled: false }], nextLocalCheckId: 1,
        strategyId: "weighted_region_merge", strategyParams: {}, disabled: false, ruleDisabled: false,
        params: {}, nestedStrategies: [
          { slotId: "merge_target", strategyId: "expand_region_passage", params: { target_mode: "largest", weight: "3.0" }, nested: [] },
          { slotId: "merge_target", strategyId: "teleport_region_merge", params: { weight: "1.0" }, nested: [] },
        ],
        collapsed: false,
      }],
      stages: [{ id: "stage_1", name: "Stage 1", ruleIds: ["g1"], disabled: false, collapsed: false }],
      availableStrategies: [
        {
          id: "weighted_region_merge",
          handles: "region_needs_expansion",
          params: [],
          experimental: false,
          nested_slots: [{ slot_id: "merge_target", kind: "region_needs_expansion", min: 1, max: null, dispatch_kind: "weighted" }],
        },
        {
          id: "expand_region_passage",
          handles: "region_needs_expansion",
          params: [{ id: "target_mode", label: "Target mode", kind: { type: "enum", options: ["largest", "smallest"], default: "largest" } }],
          experimental: false,
          nested_slots: [],
        },
        {
          id: "teleport_region_merge",
          handles: "region_needs_expansion",
          params: [],
          experimental: false,
          nested_slots: [],
        },
      ],
    });
    useMazeStore.getState().generate();
    const call = vi.mocked(generateMaze).mock.calls[0];
    const rule = call[1].stages.flatMap((s) => s.rules).find((g) => g.id === "g1")!;
    expect(rule.strategy!.nested).toEqual([
      { id: "expand_region_passage", params: { target_mode: "largest", weight: "3.0" }, slot_id: "merge_target", nested: [] },
      { id: "teleport_region_merge", params: { weight: "1.0" }, slot_id: "merge_target", nested: [] },
    ]);
  });

  it("sends rules with no strategy or disabled as strategy: null, not omitted", () => {
    vi.mocked(generateMaze).mockReturnValue(mockGenerateMazeResult);
    useMazeStore.setState({
      rules: [
        makeRule({ id: "g1", name: "Rule 1", kind: "k1", checks: [{ localId: 0, typeId: "check_a", params: {}, disabled: false }], nextLocalCheckId: 1, strategyId: null, strategyParams: {} }),
        { id: "g2", name: "Rule 2", kind: "k1", checks: [{ localId: 0, typeId: "check_b", params: {}, disabled: false }], nextLocalCheckId: 1, strategyId: "some_strategy", strategyParams: {}, disabled: true, ruleDisabled: false, params: {}, nestedStrategies: [], collapsed: false },
      ],
      stages: [{ id: "stage_1", name: "Stage 1", ruleIds: ["g1", "g2"], disabled: false, collapsed: false }],
    });
    useMazeStore.getState().generate();
    const call = vi.mocked(generateMaze).mock.calls[0];
    expect(call[1].stages.flatMap((s) => s.rules)).toEqual([
      { id: "g1", checks: [{ local_id: "0", type_id: "check_a", params: {} }], strategy: null, params: {} },
      { id: "g2", checks: [{ local_id: "0", type_id: "check_b", params: {} }], strategy: null, params: {} },
    ]);
  });
});
