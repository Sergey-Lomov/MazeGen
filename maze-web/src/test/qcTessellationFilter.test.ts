import { describe, it, expect, vi } from "vitest";
import { fakeTessellationShapes } from "./tessellationShapesFake";
import { qcForTessellation } from "../store/slices/qcTessellationFilter";
import { selectTessellationWouldLoseData } from "../store/tessellationLoss";
import { getTessellationShapes, getTessellationCellTypes, getTessellationNodeShapes } from "../wasm/mazeService";
import type { CheckDescriptor, RuleParamDescriptor, StrategyDescriptor } from "../wasm/types";
import type { QcRuleState } from "../store/storeTypes";
import { tessellationConfigOf, type FieldConfig } from "../fieldConfig";

vi.mock("../wasm/mazeService", async (importActual) => ({
  getFieldPreset: (await importActual<typeof import("../wasm/mazeService")>()).getFieldPreset, getTessellationShapes: vi.fn((config: Parameters<typeof fakeTessellationShapes>[0]) => fakeTessellationShapes(config)),
  getTessellationTraits: vi.fn((config: { kind: string }) => ({ irregular: config.kind === "voronoi", maxCellSides: config.kind === "truncated_trihexagonal" ? 12 : 6 })),
  getTessellationCellTypes: vi.fn(() => ({ keys: ["square", "octagon"] })),
  getTessellationNodeShapes: vi.fn(() => [{ cellType: "regular:6", exampleCell: [0, 0], faceRanks: [], shapes: ["dead_end", "straight", "turn_60"] }]) }));

const HEX = tessellationConfigOf("hex");

const square = { shape: "regular:4", node_count: 1, faces: [[]], weight: 1 };
const hex = { shape: "regular:6", node_count: 1, faces: [[]], weight: 1 };

const checks: CheckDescriptor[] = [
  { id: "split_pattern_shape", label: "", description: "", issue_kinds: ["invalid_split_tile"], params: [{ id: "patterns", label: "", kind: { type: "pattern_list", with_weights: false } }] },
  { id: "split_count", label: "", description: "", issue_kinds: ["missing_split_tiles"], params: [] },
];
const strategies: StrategyDescriptor[] = [
  { id: "add_split", handles: "missing_split_tiles", experimental: false, nested_slots: [], params: [{ id: "split_config", label: "", kind: { type: "add_split_config", max_split_nodes_default: 2 } }] },
  { id: "missing_loops_split", handles: "missing_loops", experimental: false, nested_slots: [], params: [{ id: "split_config", label: "", kind: { type: "split_generation_config" } }] },
];
const ruleParams: RuleParamDescriptor[] = [
  { id: "split_patterns", label: "", kind: { type: "pattern_list", with_weights: false }, applies_to: ["split_count", "split_density", "add_split"] },
];

function rule(id: string, patch: Partial<QcRuleState>): QcRuleState {
  return {
    id, name: null, kind: "k", checks: [], nextLocalCheckId: 1, strategyId: null, disabled: false,
    ruleDisabled: false, nestedStrategies: [], params: {}, strategyParams: {}, collapsed: false, ...patch,
  };
}

function qcState(rules: QcRuleState[]) {
  return { rules, availableChecks: checks, availableStrategies: strategies, availableRuleParams: ruleParams };
}

describe("qcForTessellation", () => {
  it("returns the same references when every pattern survives", () => {
    const state = qcState(
      [rule("r", { strategyId: "missing_loops_split", strategyParams: { split_config: JSON.stringify({ pattern_mode: true, max_split_nodes: 2, patterns: [hex] }) }, checks: [{ localId: 0, typeId: "split_pattern_shape", params: { patterns: JSON.stringify([hex]) }, disabled: false }] })],
    );
    const result = qcForTessellation(state, HEX);
    expect(result.rules).toBe(state.rules);
  });

  it("keeps only patterns of the new kind's shapes in check params", () => {
    const state = qcState([rule("r", { checks: [{ localId: 0, typeId: "split_pattern_shape", params: { patterns: JSON.stringify([square, hex]) }, disabled: false }] })]);
    const result = qcForTessellation(state, HEX);
    expect(JSON.parse(result.rules[0].checks[0].params.patterns)).toEqual([hex]);
  });

  it("keeps a check whose non-empty pattern filter loses every pattern and flags it", () => {
    const state = qcState([rule("r", { checks: [
      { localId: 0, typeId: "split_pattern_shape", params: { patterns: JSON.stringify([square]) }, disabled: false },
      { localId: 1, typeId: "split_pattern_shape", params: { patterns: "[]" }, disabled: false },
    ] })]);
    const result = qcForTessellation(state, HEX);
    expect(result.rules[0].checks.map((c) => c.localId)).toEqual([0, 1]);
    expect(result.rules[0].checks[0].params.patterns).toBe("[]");
    expect(result.rules[0].problems).toEqual([{ code: "patterns_emptied", scope: "check", localId: 0, paramId: "patterns" }]);
  });

  it("flags a partial pattern drop as needing reconfiguration", () => {
    const state = qcState([rule("r", { checks: [{ localId: 0, typeId: "split_pattern_shape", params: { patterns: JSON.stringify([square, hex]) }, disabled: false }] })]);
    expect(qcForTessellation(state, HEX).rules[0].problems).toEqual([{ code: "patterns_dropped", scope: "check", localId: 0, paramId: "patterns" }]);
  });

  it("is idempotent: a second pass over flagged rules returns the same references", () => {
    const state = qcState([rule("r", { checks: [{ localId: 0, typeId: "split_pattern_shape", params: { patterns: JSON.stringify([square]) }, disabled: false }] })]);
    const once = qcForTessellation(state, HEX);
    expect(qcForTessellation({ ...state, rules: once.rules }, HEX).rules).toBe(once.rules);
  });

  it("filters rule-level patterns and re-indexes the rule strategy's weights", () => {
    const state = qcState(
      [rule("r", {
        strategyId: "add_split",
        params: { split_patterns: JSON.stringify([square, hex]) },
        strategyParams: { split_config: "[0.5,3]" }, checks: [{ localId: 0, typeId: "split_count", params: {}, disabled: false }],
      })],
    );
    const result = qcForTessellation(state, HEX);
    expect(JSON.parse(result.rules[0].params.split_patterns)).toEqual([hex]);
    expect(result.rules[0].checks).toHaveLength(1);
    expect(result.rules[0].strategyParams.split_config).toBe("[3]");
  });

  it("re-indexes each rule's strategy weights independently", () => {
    const state = qcState(
      [
        rule("a", { strategyId: "add_split", strategyParams: { split_config: "[1,2,3]" }, params: { split_patterns: JSON.stringify([square, hex, hex]) } }),
        rule("b", { strategyId: "add_split", strategyParams: { split_config: "[4,5,6]" }, params: { split_patterns: JSON.stringify([square, hex, hex]) } }),
      ],
    );
    const result = qcForTessellation(state, HEX);
    expect(result.rules.map((r) => r.strategyParams.split_config)).toEqual(["[2,3]", "[5,6]"]);
  });

  it("flags rule-filtered checks and resets weights when every rule-level pattern is lost", () => {
    const state = qcState(
      [rule("r", {
        strategyId: "add_split",
        params: { split_patterns: JSON.stringify([square]) },
        strategyParams: { split_config: "[0.5]" }, checks: [{ localId: 0, typeId: "split_count", params: {}, disabled: false }],
      })],
    );
    const result = qcForTessellation(state, HEX);
    expect(result.rules[0].params.split_patterns).toBe("[]");
    expect(result.rules[0].checks).toHaveLength(1);
    expect(result.rules[0].problems).toEqual(expect.arrayContaining([
      { code: "patterns_emptied", scope: "check", localId: 0, paramId: "split_patterns" },
      { code: "patterns_emptied", scope: "strategy", paramId: "split_patterns" },
    ]));
    expect(result.rules[0].strategyParams.split_config).toBe("2");
  });

  it("filters split generation config patterns in top-level and nested strategy params", () => {
    const config = JSON.stringify({ pattern_mode: true, max_split_nodes: 2, patterns: [square, hex] });
    const state = qcState(
      [rule("r", { strategyId: "missing_loops_split", strategyParams: { split_config: config }, nestedStrategies: [{ slotId: "s", strategyId: "missing_loops_split", params: { split_config: config }, nested: [] }] })],
    );
    const result = qcForTessellation(state, HEX);
    expect(JSON.parse(result.rules[0].strategyParams.split_config).patterns).toEqual([hex]);
    expect(JSON.parse(result.rules[0].nestedStrategies[0].params.split_config).patterns).toEqual([hex]);
    expect(result.rules[0].problems).toEqual(expect.arrayContaining([
      { code: "patterns_dropped", scope: "strategy", paramId: "split_config" },
      { code: "patterns_dropped", scope: "nested", paramId: "split_config" },
    ]));
  });
});

describe("qcForTessellation node shape limits", () => {
  const limitsCheck: CheckDescriptor = {
    id: "node_shape_limits", label: "", description: "", issue_kinds: ["violated_node_shape_limits"],
    params: [{ id: "limits", label: "", kind: { type: "node_shape_limits" } }],
  };
  const state = (limits: string) => ({
    ...qcState([rule("r", { checks: [{ localId: 0, typeId: "node_shape_limits", params: { limits }, disabled: false }] })]),
    availableChecks: [limitsCheck],
  });

  it("drops limits whose cell type the new tessellation lacks", () => {
    const result = qcForTessellation(state('{"regular:4":{"turn_90":{"min":1,"max":null}}}'), HEX);
    expect(result.rules[0].checks[0].params.limits).toBe("{}");
    expect(result.rules[0].problems).toEqual([{ code: "limits_reset", scope: "check", localId: 0, paramId: "limits" }]);
  });

  it("keeps the limits whose cell type and shape the new tessellation has, dropping the rest", () => {
    const result = qcForTessellation(state(JSON.stringify({
      "regular:4": { turn_90: { min: 1, max: null } },
      "regular:6": { turn_60: { min: 2, max: null }, turn_120: { min: null, max: 3 } },
    })), HEX);
    expect(JSON.parse(result.rules[0].checks[0].params.limits)).toEqual({ "regular:6": { turn_60: { min: 2, max: null } } });
    expect(result.rules[0].problems).toEqual([{ code: "limits_reset", scope: "check", localId: 0, paramId: "limits" }]);
  });

  it("drops every limit and flags it when core cannot give the node shapes", () => {
    vi.mocked(getTessellationNodeShapes).mockImplementationOnce(() => { throw new Error("no shapes"); });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = qcForTessellation(state('{"regular:6":{"turn_60":{"min":2,"max":null}}}'), tessellationConfigOf("square"));
    spy.mockRestore();
    expect(result.rules[0].checks[0].params.limits).toBe("{}");
    expect(result.rules[0].problems).toEqual([{ code: "limits_reset", scope: "check", localId: 0, paramId: "limits" }]);
  });

  it("keeps the same references and flags nothing when every limit survives", () => {
    const kept = state('{"regular:6":{"turn_60":{"min":2,"max":null}}}');
    expect(qcForTessellation(kept, HEX).rules).toBe(kept.rules);
  });

  it("keeps the same references when no limit is configured", () => {
    const empty = state("{}");
    expect(qcForTessellation(empty, HEX).rules).toBe(empty.rules);
  });
});

describe("qcForTessellation check availability", () => {
  const restricted: CheckDescriptor = {
    id: "node_shape_limits", label: "", description: "", issue_kinds: ["violated_node_shape_limits"], params: [],
    requires: [{ type: "regular_cells" }, { type: "max_cell_sides", max: 8 }],
  };
  const free = checks[1];
  const state = () => ({
    ...qcState([rule("r", { checks: [
      { localId: 0, typeId: "node_shape_limits", params: {}, disabled: false },
      { localId: 1, typeId: free.id, params: {}, disabled: false },
    ] })]),
    availableChecks: [restricted, free],
  });

  it("keeps the check on a tessellation that meets its requirements", () => {
    const kept = state();
    expect(qcForTessellation(kept, HEX).rules).toBe(kept.rules);
  });

  it("keeps the check an irregular tessellation rules out and flags it as not applicable", () => {
    const result = qcForTessellation(state(), { kind: "voronoi", params: {} });
    expect(result.rules[0].checks.map((c) => c.typeId)).toEqual(["node_shape_limits", free.id]);
    expect(result.rules[0].problems).toEqual([{ code: "irregular_tessellation", scope: "check", localId: 0 }]);
  });

  it("flags the check when a cell has too many sides", () => {
    const result = qcForTessellation(state(), tessellationConfigOf("truncated_trihexagonal"));
    expect(result.rules[0].problems).toEqual([{ code: "cell_sides_exceed", scope: "check", localId: 0 }]);
  });

  it("gives an unavailable check its availability problem only, even when a rule-level pattern list lost patterns", () => {
    const patternCheck: CheckDescriptor = { ...restricted, id: "split_count", issue_kinds: ["missing_split_tiles"], requires: [{ type: "regular_cells" }] };
    const base = qcState([rule("r", {
      params: { split_patterns: JSON.stringify([square, hex]) },
      checks: [{ localId: 0, typeId: "split_count", params: {}, disabled: false }, { localId: 1, typeId: "split_count", params: {}, disabled: false }],
    })]);
    const hexState = { ...base, availableChecks: [{ ...patternCheck, requires: [] }] };
    const flagged = qcForTessellation(hexState, HEX);
    expect(flagged.rules[0].problems).toHaveLength(2);
    const voronoi = qcForTessellation({ ...base, rules: flagged.rules, availableChecks: [patternCheck] }, { kind: "voronoi", params: {} });
    expect(voronoi.rules[0].problems).toEqual([
      { code: "irregular_tessellation", scope: "check", localId: 0 },
      { code: "irregular_tessellation", scope: "check", localId: 1 },
    ]);
  });

  it("flags a rule's strategy the tessellation rules out and keeps its params untouched", () => {
    const strategy: StrategyDescriptor = { ...strategies[0], requires: [{ type: "regular_cells" }] };
    const base = {
      ...qcState([rule("r", { strategyId: "add_split", strategyParams: { split_config: "[0.5]" }, params: { split_patterns: JSON.stringify([square, hex]) } })]),
      availableStrategies: [strategy],
    };
    const result = qcForTessellation(base, { kind: "voronoi", params: {} });
    expect(result.rules[0].problems).toEqual([{ code: "irregular_tessellation", scope: "strategy" }]);
    expect(result.rules[0].strategyParams.split_config).toBe("[0.5]");
    expect(qcForTessellation({ ...base, rules: result.rules }, { kind: "voronoi", params: {} }).rules).toBe(result.rules);
  });

  it("leaves nested strategies of an unavailable strategy untouched and unflagged", () => {
    const strategy: StrategyDescriptor = { ...strategies[1], requires: [{ type: "regular_cells" }] };
    const config = JSON.stringify({ pattern_mode: true, max_split_nodes: 2, patterns: [square, hex] });
    const base = {
      ...qcState([rule("r", {
        strategyId: "missing_loops_split",
        nestedStrategies: [{ slotId: "s", strategyId: "missing_loops_split", params: { split_config: config }, nested: [] }],
      })]),
      availableStrategies: [strategy],
    };
    const result = qcForTessellation(base, { kind: "voronoi", params: {} });
    expect(result.rules[0].problems).toEqual([{ code: "irregular_tessellation", scope: "strategy" }]);
    expect(result.rules[0].nestedStrategies).toBe(base.rules[0].nestedStrategies);
  });

  it("clears the availability problem once a later tessellation supports the check again", () => {
    const flagged = qcForTessellation(state(), { kind: "voronoi", params: {} });
    const back = qcForTessellation({ ...state(), rules: flagged.rules }, HEX);
    expect(back.rules[0].problems).toBeUndefined();
  });
});

describe("selectTessellationWouldLoseData split patterns", () => {
  const clean = {
    lockedNodes: new Map(), presetGenSource: null, defaultEdgeState: "undefined" as const,
    elementsConfig: {}, zones: [], zoneGroups: [], zoneOverrides: [], exportZoneOverrides: [], zoneColorOverrides: {}, scenarioComponents: [],
    previewKind: "hex" as const, previewParams: {}, tessellationKind: "square" as const, tessellationParams: {}, floorFields: {},
    hexOrientation: "flat_top" as const, previewHexOrientation: "flat_top" as const,
    triOrientation: "r0" as const, previewTriOrientation: "r0" as const,
    previewFieldConfig: { tessellation: HEX, shape: { shape: "custom", points: [] } } as FieldConfig,
    presetsDirty: false, mazeDirty: false, postEditDirty: false,
  };

  it("warns about a lock even when no preset edit marked the field dirty", () => {
    expect(selectTessellationWouldLoseData({
      ...clean, ...qcState([]), splitPatterns: [], lockedNodes: new Map([["0,0", "both"]]),
    })).toBe(true);
  });

  it("reports loss when a generation split pattern has no template in the preview kind", () => {
    expect(selectTessellationWouldLoseData({ ...clean, ...qcState([]), splitPatterns: [square] })).toBe(true);
    expect(selectTessellationWouldLoseData({ ...clean, ...qcState([]), splitPatterns: [hex] })).toBe(false);
  });

  it("reports loss on a params-only config change that drops a template", () => {
    vi.mocked(getTessellationShapes).mockReturnValueOnce({ keys: [], point_shapes: [] });
    const previewParams = { variant: 1 };
    const sameKind = {
      ...clean, previewKind: "hex" as const, tessellationKind: "hex" as const, previewParams,
      previewFieldConfig: { tessellation: { kind: "hex", params: previewParams }, shape: { shape: "custom", points: [] } } as FieldConfig,
    };
    expect(selectTessellationWouldLoseData({ ...sameKind, ...qcState([]), splitPatterns: [hex] })).toBe(true);
  });

  it("reports loss when quality control would drop split patterns", () => {
    const rules = [rule("r", { checks: [{ localId: 0, typeId: "split_pattern_shape", params: { patterns: JSON.stringify([square, hex]) }, disabled: false }] })];
    expect(selectTessellationWouldLoseData({ ...clean, ...qcState(rules), splitPatterns: [] })).toBe(true);
  });
});

describe("qcForTessellation: cell_type-scoped params", () => {
  const cellTypeChecks: CheckDescriptor[] = [{
    id: "cross_element_cell_type", label: "", description: "", issue_kinds: ["invalid_cross_element"],
    params: ["square", "hexagon"].map((key) => ({
      id: `forbid_cell_type_${key}`, label: "", kind: { type: "bool" as const, default: false },
      visibility: { type: "cell_type" as const, key },
    })),
  }];
  const withParams = (params: Record<string, string>) => ({
    ...qcState([rule("r", { checks: [{ localId: 0, typeId: "cross_element_cell_type", params, disabled: false }] })]),
    availableChecks: cellTypeChecks,
  });

  it("switches off a forbidden type the new tessellation lacks and keeps the rest", () => {
    const state = withParams({ forbid_cell_type_square: "true", forbid_cell_type_hexagon: "true" });
    const result = qcForTessellation(state, tessellationConfigOf("square_octagon"));
    expect(result.rules[0].checks[0].params).toEqual({
      forbid_cell_type_square: "true", forbid_cell_type_hexagon: "false",
    });
    expect(result.rules[0].problems).toEqual([
      { code: "forbidden_cell_type_unavailable", scope: "check", localId: 0, paramId: "forbid_cell_type_hexagon" },
    ]);
    expect(qcForTessellation({ ...state, rules: result.rules }, tessellationConfigOf("square_octagon")).rules).toBe(result.rules);
  });

  it("returns the same references when every forbidden type exists", () => {
    const state = withParams({ forbid_cell_type_square: "true", forbid_cell_type_hexagon: "false" });
    expect(qcForTessellation(state, tessellationConfigOf("square_octagon")).rules).toBe(state.rules);
  });

  it("does not ask core for cell types when no param is cell_type-scoped", () => {
    vi.mocked(getTessellationCellTypes).mockClear();
    qcForTessellation(qcState([rule("r", { checks: [{ localId: 0, typeId: "split_count", params: {}, disabled: false }] })]), HEX);
    expect(getTessellationCellTypes).not.toHaveBeenCalled();
  });
});
