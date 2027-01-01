import { describe, it, expect, vi, beforeEach } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { encodePoint } from "../domain/tessellationProjection";
import { makeRule, baseStoreState, emptyFreePoints, TEST_FLOOR_ID, baseFloorFieldConfig } from "./storeTestHelpers";
import { autoGroupIdOf, autoZoneIdOf } from "../domain/autoZones";
import { buildZoneScopesWire, zoneScopeProblem } from "../domain/qcZoneScope";
import { validateQcRule } from "../store/projectExport/validateSections";
import { fieldOf } from "./fieldConfigFixtures";
import { fakeTessellationShapes } from "./tessellationShapesFake";
import { selectTessellationWouldLoseData } from "../store/tessellationLoss";
import { presetParams } from "../domain/fieldOps";
import { presetStartOf } from "../store/presetMarkers";
import { markersPatch } from "./presetMarkerHelpers";

vi.mock("../wasm/mazeService", async (importActual) => ({
  getTessellationCellTypes: (await importActual<typeof import("../wasm/mazeService")>()).getTessellationCellTypes,
  getFieldPreset: (await importActual<typeof import("../wasm/mazeService")>()).getFieldPreset,
  getFieldPresetTopology: (await importActual<typeof import("../wasm/mazeService")>()).getFieldPresetTopology,
  getFieldPresetCreases: (await importActual<typeof import("../wasm/mazeService")>()).getFieldPresetCreases,
  getFieldCapabilities: (await importActual<typeof import("../wasm/mazeService")>()).getFieldCapabilities,
  translateFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).translateFieldCells,
  reflectFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).reflectFieldCells,
  getTessellationShapes: vi.fn((config: Parameters<typeof fakeTessellationShapes>[0]) => fakeTessellationShapes(config)),
  generateMaze: vi.fn(),
  computeAnalytics: vi.fn(),
  getAvailableChecks: vi.fn(() => []),
  getAvailableStrategies: vi.fn(() => []),
  getGeometrySnapshot: (await importActual<typeof import("../wasm/mazeService")>()).getGeometrySnapshot,
  getCellAt: (await importActual<typeof import("../wasm/mazeService")>()).getCellAt,
  getCellsInRegion: (await importActual<typeof import("../wasm/mazeService")>()).getCellsInRegion,
}));
vi.mock("../wasm/wasmLoader", async (importActual) => ({
  ...(await importActual<typeof import("../wasm/wasmLoader")>()),
  initWasm: vi.fn(() => Promise.resolve()),
}));

beforeEach(() => {
  useMazeStore.setState({
    ...baseStoreState(),
    presetsDirty: false,
    mazeDirty: false,
    postEditDirty: false,
    fieldEditConfirmation: null,
    backgroundAutoFillPreview: null,
  });
});

/** The active floor's own FloorFieldConfig — the per-floor scoping point every field-editing
 *  test below reads through (GitHub issue #338). */
function activeField() {
  const s = useMazeStore.getState();
  return s.floorFields[s.activeFloorId];
}

/** Merges `patch` into `floorFields[TEST_FLOOR_ID]`, on top of whatever the current base state
 *  already has for that floor — used by tests that need to arrange floor-scoped fixture state
 *  alongside top-level `setState` fields. */
function setActiveField(patch: Partial<ReturnType<typeof baseFloorFieldConfig>>) {
  const s = useMazeStore.getState();
  useMazeStore.setState({
    floorFields: { ...s.floorFields, [TEST_FLOOR_ID]: { ...s.floorFields[TEST_FLOOR_ID], ...patch } },
  });
}

describe("mazeStore preview/confirm flow", () => {
  it("warns before dropping incompatible placement keys and preserves shared types", () => {
    const store = useMazeStore.getState();
    const restrictions = { start: { triangle: false, square: true }, elevator: { triangle: true }, split: { square: false } };
    store.setElementCellTypeRestrictions(restrictions);
    store.setPreviewKind("square_octagon");
    expect(selectTessellationWouldLoseData(useMazeStore.getState())).toBe(true);
    expect(useMazeStore.getState().elementsConfig.cell_type_restrictions?.elevator).toEqual({ triangle: true });
    store.confirmTessellation();
    expect(useMazeStore.getState().elementsConfig.cell_type_restrictions).toEqual({
      start: { square: true }, split: { square: false },
    });
    expect(selectTessellationWouldLoseData(useMazeStore.getState())).toBe(false);
  });

  it("clears obsolete placement rows on a direct switch to a single cell type", () => {
    const store = useMazeStore.getState();
    store.setElementCellTypeRestrictions({ teleport: { triangle: false } });
    store.setTessellationKind("hex");
    expect(useMazeStore.getState().elementsConfig.cell_type_restrictions).toBeUndefined();
  });

  it("keeps dirty flags on reconfirmation so the next change still warns", () => {
    const store = useMazeStore.getState();
    store.syncPreviewToConfirmed();
    useMazeStore.setState({ presetsDirty: true, mazeDirty: true, postEditDirty: true });
    store.confirmTessellation();
    expect(useMazeStore.getState()).toMatchObject({ presetsDirty: true, mazeDirty: true, postEditDirty: true });
    store.setPreviewKind("hex");
    expect(selectTessellationWouldLoseData(useMazeStore.getState())).toBe(true);
  });

  it("invalidates coordinates when a field config switches the maze-wide tessellation", () => {
    const store = useMazeStore.getState();
    store.setElementCellTypeRestrictions({ start: { triangle: false } });
    useMazeStore.setState({
      floorFields: { ...store.floorFields, other: baseFloorFieldConfig() },
      presetGenSource: { point: [1, 1] },
    });
    store.setFieldConfig(fieldOf("hex", { shape: "hexagon", radius: 5 }, "pointy_top"));
    const s = useMazeStore.getState();
    expect(s.elementsConfig.cell_type_restrictions).toBeUndefined();
    expect(s.presetGenSource).toBeNull();
    expect(s.floorFields.other.fieldConfig).toMatchObject({ tessellation: { kind: "hex" }, orientation: "pointy_top" });
    expect(s.floorFields[s.activeFloorId].fieldConfig.shape).toMatchObject({ radius: 5 });
  });

  it("follows type keys across reordered auto zones and blocks an index reused for another type", () => {
    const store = useMazeStore.getState();
    store.setTessellationKind("square_octagon");
    const octagon = autoGroupIdOf("type", 0);
    const square = autoZoneIdOf("type:1:1")!;
    useMazeStore.setState({ rules: [
      makeRule({ zoneScope: { kind: "zone", id: square } }),
      makeRule({ id: "g2", zoneScope: { kind: "group", id: octagon, mode: "iteration" } }),
    ] });
    store.setTessellationKind("truncated_trihexagonal");
    const [moved, missing] = useMazeStore.getState().rules;
    expect(moved.zoneScope?.id).toBe(autoZoneIdOf("type:1:0"));
    const saved = validateQcRule(JSON.parse(JSON.stringify(missing)), "rule");
    const zones = [{ id: autoZoneIdOf("type:0:0")!, name: "square", kind: "auto" as const, cells: [[0, 1, 2] as [number, number, number]] }];
    const groups = [{ id: octagon, name: "square", zoneIds: [zones[0].id] }];
    expect(zoneScopeProblem(saved, zones, groups)).toBe("missing");
    expect(buildZoneScopesWire(saved, zones, groups)).toEqual([]);
    store.setTessellationKind("square_octagon");
    expect(useMazeStore.getState().rules[1].zoneScope).toEqual({ kind: "group", id: octagon, mode: "iteration" });
  });

  it("keeps missing rule scopes from binding to new manual zones and groups", () => {
    useMazeStore.setState({ rules: [
      makeRule({ zoneScope: { kind: "zone", id: 1 } }),
      makeRule({ id: "g2", zoneScope: { kind: "group", id: 3, mode: "union" } }),
    ] });
    useMazeStore.getState().setTessellationKind("hex");
    const s = useMazeStore.getState();
    expect(s.nextZoneId).toBeGreaterThan(1);
    expect(s.nextZoneGroupId).toBeGreaterThan(3);
  });

  it("confirmTessellation keeps only split patterns whose shape template the new kind provides", () => {
    const square = { shape: "regular:4", node_count: 1, faces: [[]], weight: 1 };
    const hex = { shape: "regular:6", node_count: 1, faces: [[]], weight: 1 };
    useMazeStore.setState({ tessellationKind: "square", splitPatterns: [square, hex] });
    useMazeStore.getState().setPreviewKind("hex");
    useMazeStore.getState().confirmTessellation();
    expect(useMazeStore.getState().splitPatterns).toEqual([hex]);
  });

  it("setTessellationKind keeps only split patterns whose shape template the new kind provides", () => {
    const square = { shape: "regular:4", node_count: 1, faces: [[]], weight: 1 };
    const tri = { shape: "regular:3", node_count: 1, faces: [[]], weight: 1 };
    useMazeStore.setState({ tessellationKind: "square", splitPatterns: [square, tri] });
    useMazeStore.getState().setTessellationKind("tri");
    expect(useMazeStore.getState().splitPatterns).toEqual([tri]);
  });

  it("warns about manual zone loss even on a clean field and resets zones on a direct switch", () => {
    useMazeStore.setState({
      zones: [{ id: 4, name: "Old zone", kind: "manual", cells: [[0, 1, 2]] }],
      nextZoneId: 5,
    });

    useMazeStore.getState().setPreviewKind("hex");
    expect(selectTessellationWouldLoseData(useMazeStore.getState())).toBe(true);
    useMazeStore.getState().setTessellationKind("hex");

    const s = useMazeStore.getState();
    expect(s.zones).toEqual([]);
    expect(s.nextZoneId).toBe(1);
  });

  it("confirmTessellation lets quality control drop split patterns the new kind cannot hold", () => {
    const square = { shape: "regular:4", node_count: 1, faces: [[]], weight: 1 };
    const hex = { shape: "regular:6", node_count: 1, faces: [[]], weight: 1 };
    useMazeStore.setState({
      tessellationKind: "square",
      availableChecks: [{ id: "split_pattern_shape", label: "", description: "", issue_kinds: ["invalid_split_tile"], params: [{ id: "patterns", label: "", kind: { type: "pattern_list", with_weights: false } }] }],
      rules: [{
        id: "r", name: null, kind: "invalid_split_tile", nextLocalCheckId: 1, strategyId: null, strategyParams: {}, disabled: false,
        ruleDisabled: false, nestedStrategies: [], params: {}, collapsed: false,
        checks: [{ localId: 0, typeId: "split_pattern_shape", params: { patterns: JSON.stringify([square, hex]) }, disabled: false }],
      }],
    });
    useMazeStore.getState().setPreviewKind("hex");
    useMazeStore.getState().confirmTessellation();
    expect(JSON.parse(useMazeStore.getState().rules[0].checks[0].params.patterns)).toEqual([hex]);
  });

  it("setPreviewKind does not reset orientation", () => {
    useMazeStore.setState({ previewHexOrientation: "pointy_top", previewTriOrientation: "r90" });
    useMazeStore.getState().setPreviewKind("hex");
    const s = useMazeStore.getState();
    expect(s.previewKind).toBe("hex");
    expect(s.previewHexOrientation).toBe("pointy_top");
    expect(s.previewTriOrientation).toBe("r90");
  });

  it("setPreviewKind updates previewFieldConfig", () => {
    useMazeStore.getState().setPreviewKind("tri");
    expect([useMazeStore.getState().previewFieldConfig.tessellation.kind, useMazeStore.getState().previewFieldConfig.shape.shape]).toEqual(["tri", "rect"]);
  });

  it("syncPreviewToConfirmed copies all confirmed values atomically", () => {
    useMazeStore.setState({
      tessellationKind: "hex",
      hexOrientation: "pointy_top",
      triOrientation: "r180",
      previewKind: "tri",
      previewHexOrientation: "flat_top",
      previewTriOrientation: "r0",
    });
    useMazeStore.getState().syncPreviewToConfirmed();
    const s = useMazeStore.getState();
    expect(s.previewKind).toBe("hex");
    expect(s.previewHexOrientation).toBe("pointy_top");
    expect(s.previewTriOrientation).toBe("r180");
    expect(s.previewFieldConfig).toMatchObject({ tessellation: { kind: "hex" }, orientation: "pointy_top", shape: { shape: "parallelogram" } });
  });

  it("confirmTessellation copies preview into confirmed", () => {
    useMazeStore.setState({
      previewKind: "hex",
      previewHexOrientation: "pointy_top",
      previewTriOrientation: "r0",
      tessellationKind: "square",
    });
    useMazeStore.getState().confirmTessellation();
    const s = useMazeStore.getState();
    expect(s.tessellationKind).toBe("hex");
    expect(s.hexOrientation).toBe("pointy_top");
    expect(s.tessellationConfirmed).toBe(true);
  });

  it("confirmTessellation syncs preview fields to confirmed", () => {
    useMazeStore.setState({
      previewKind: "tri",
      previewHexOrientation: "flat_top",
      previewTriOrientation: "r90",
      tessellationKind: "square",
    });
    useMazeStore.getState().confirmTessellation();
    const s = useMazeStore.getState();
    expect(s.previewKind).toBe("tri");
    expect(s.previewTriOrientation).toBe("r90");
    expect([s.previewFieldConfig.tessellation.kind, s.previewFieldConfig.shape.shape]).toEqual(["tri", "rect"]);
  });

  it("confirmTessellation with same kind does not clear maze", () => {
    useMazeStore.setState({
      tessellationKind: "square",
      previewKind: "square",
      previewHexOrientation: "flat_top",
      previewTriOrientation: "r0",
      nodes: [{ id: 0, x: 0, y: 0, i: 0 }],
      edges: [],
    });
    useMazeStore.getState().confirmTessellation();
    expect(useMazeStore.getState().nodes.length).toBe(1);
  });

  it("confirmTessellation with different kind clears maze", () => {
    useMazeStore.setState({
      tessellationKind: "square",
      previewKind: "hex",
      previewHexOrientation: "flat_top",
      previewTriOrientation: "r0",
      nodes: [{ id: 0, x: 0, y: 0, i: 0 }],
      edges: [{ from: 0, to: 0, kind: "basic" }],
      start: 0,
      finish: 0,
      _generatedStart: 0, _generatedFinish: 0,
      scenarioStageWarnings: [{ kind: "start", index: 0 }],
      pngExportSettings: {
        ...useMazeStore.getState().pngExportSettings,
        print: { ...useMazeStore.getState().pngExportSettings.print, scaleAutoFit: false },
      },
    });
    useMazeStore.getState().confirmTessellation();
    const s = useMazeStore.getState();
    expect(s.nodes).toHaveLength(0);
    expect(s.edges).toHaveLength(0);
    expect(s.start).toBeNull();
    expect(s.finish).toBeNull();
    expect(s._generatedStart).toBeNull();
    expect(s._generatedFinish).toBeNull();
    expect(s.scenarioStageWarnings).toEqual([]);
    expect(s.pngExportSettings.print.scaleAutoFit).toBe(false);
  });

  it("confirmTessellation with changed settings resets manual zones", () => {
    useMazeStore.setState({
      tessellationKind: "square",
      previewKind: "hex",
      zones: [{ id: 4, name: "Old zone", kind: "manual", cells: [[0, 1, 2]] }],
      nextZoneId: 5,
      zoneGroups: [{ id: 7, name: "Old group", zoneIds: [4] }],
      nextZoneGroupId: 8,
      zoneColorOverrides: { 4: 0x123456 },
      zoneEditDraft: { id: 4, name: "Old zone", kind: "manual", cells: [[0, 1, 2]] },
    });

    useMazeStore.getState().confirmTessellation();

    const s = useMazeStore.getState();
    expect(s.zones).toEqual([]);
    expect(s.nextZoneId).toBe(1);
    expect(s.zoneGroups).toEqual([]);
    expect(s.nextZoneGroupId).toBe(1);
    expect(s.zoneColorOverrides).toEqual({});
    expect(s.zoneEditDraft).toBeNull();
  });

  it("confirmTessellation with different kind clears all incompatible presets", () => {
    useMazeStore.setState({
      tessellationKind: "square",
      previewKind: "hex",
      presetTeleports: [{ id: 7, from: { point: [0, 0] }, to: { point: [1, 0] }, direction: "two_way" }],
      presetVerticalPassages: [{ id: 8, from: { point: [0, 0] }, to: { point: [0, 0], level: 1 }, direction: "two_way" }],
      presetElevators: [{ id: 9, floors: [{ point: [0, 0] }, { point: [0, 0], level: 1 }] }],
      _nextPresetTeleportId: 10,
      _nextPresetVerticalPassageId: 11,
      _nextPresetElevatorId: 12,
    });
    useMazeStore.getState().confirmTessellation();
    const s = useMazeStore.getState();
    expect(s.presetTeleports).toEqual([]);
    expect(s.presetVerticalPassages).toEqual([]);
    expect(s.presetElevators).toEqual([]);
    expect(s._nextPresetTeleportId).toBe(1);
    expect(s._nextPresetVerticalPassageId).toBe(1);
    expect(s._nextPresetElevatorId).toBe(1);
  });

  it("confirmTessellation resets every floor's FloorFieldConfig, not just the active one", () => {
    const otherFloorId = "floor_2";
    const s0 = useMazeStore.getState();
    useMazeStore.setState({
      tessellationKind: "square",
      previewKind: "hex",
      previewHexOrientation: "pointy_top",
      previewTriOrientation: "r0",
      floorFields: {
        ...s0.floorFields,
        [otherFloorId]: baseFloorFieldConfig({ isEditingField: true, fieldPoints: new Set([1, 2, 3]) }),
      },
    });
    useMazeStore.getState().confirmTessellation();
    const s = useMazeStore.getState();
    // kind/orientation are maze-wide -- every floor's field config gets rebuilt against the newly
    // confirmed kind, so both the active and the other floor should land on a fresh, non-editing
    // hex config (GitHub issue #338).
    expect(s.floorFields[TEST_FLOOR_ID].isEditingField).toBe(false);
    expect([s.floorFields[TEST_FLOOR_ID].fieldConfig.tessellation.kind, s.floorFields[TEST_FLOOR_ID].fieldConfig.shape.shape]).toEqual(["hex", "hexagon"]);
    expect(s.floorFields[otherFloorId].isEditingField).toBe(false);
    expect([s.floorFields[otherFloorId].fieldConfig.tessellation.kind, s.floorFields[otherFloorId].fieldConfig.shape.shape]).toEqual(["hex", "hexagon"]);
  });

  it("confirmTessellation with an unchanged tessellation keeps every floor's field (GitHub issue #881)", () => {
    const otherFloorId = "floor_2";
    const s0 = useMazeStore.getState();
    const other = baseFloorFieldConfig({ isEditingField: true, fieldPoints: new Set([1, 2, 3]) });
    useMazeStore.setState({
      previewKind: s0.tessellationKind,
      previewParams: s0.tessellationParams,
      previewHexOrientation: s0.hexOrientation,
      previewTriOrientation: s0.triOrientation,
      floorFields: { ...s0.floorFields, [otherFloorId]: other },
    });
    useMazeStore.getState().confirmTessellation();
    const s = useMazeStore.getState();
    expect(s.floorFields[TEST_FLOOR_ID]).toBe(s0.floorFields[TEST_FLOOR_ID]);
    expect(s.floorFields[otherFloorId]).toBe(other);
  });

  it("confirmTessellation with a changed orientation still rebuilds the field", () => {
    const s0 = useMazeStore.getState();
    useMazeStore.setState({
      tessellationKind: "hex",
      previewKind: "hex",
      hexOrientation: "flat_top",
      previewHexOrientation: "pointy_top",
    });
    useMazeStore.getState().confirmTessellation();
    expect(useMazeStore.getState().floorFields[TEST_FLOOR_ID]).not.toBe(s0.floorFields[TEST_FLOOR_ID]);
  });

  it("a changed orientation reports data loss and clears the maze and presets", () => {
    useMazeStore.setState({
      tessellationKind: "hex",
      previewKind: "hex",
      hexOrientation: "flat_top",
      previewHexOrientation: "pointy_top",
      presetsDirty: true,
      mazeDirty: true,
      ...markersPatch({ start: { point: [0, 0] } }),
    });
    expect(selectTessellationWouldLoseData(useMazeStore.getState())).toBe(true);
    useMazeStore.getState().confirmTessellation();
    const s = useMazeStore.getState();
    expect(presetStartOf(s)).toBeNull();
    expect(s.mazeDirty).toBe(false);
  });

  it("a params change reports data loss and clears the maze and presets", () => {
    useMazeStore.getState().setPreviewKind("radial");
    useMazeStore.getState().confirmTessellation();
    useMazeStore.setState({ presetsDirty: true, mazeDirty: true, ...markersPatch({ start: { point: [0, 0] } })});
    useMazeStore.getState().setPreviewParams({ first_ring_cells: 15, ring_layout: "classic", max_cells: 3000 });
    expect(selectTessellationWouldLoseData(useMazeStore.getState())).toBe(true);
    useMazeStore.getState().confirmTessellation();
    const s = useMazeStore.getState();
    expect(presetStartOf(s)).toBeNull();
    expect(s.mazeDirty).toBe(false);
  });

  it("an orientation of an unused slot does not count as a change", () => {
    useMazeStore.setState({ tessellationKind: "square", previewKind: "square", presetsDirty: true, previewHexOrientation: "pointy_top", hexOrientation: "flat_top" });
    expect(selectTessellationWouldLoseData(useMazeStore.getState())).toBe(false);
  });
});

describe("mazeStore tessellation misc actions", () => {
  it("setPreviewHexOrientation updates preview config", () => {
    useMazeStore.setState({ previewKind: "hex" });
    useMazeStore.getState().setPreviewHexOrientation("pointy_top");
    const s = useMazeStore.getState();
    expect(s.previewHexOrientation).toBe("pointy_top");
    expect(s.previewFieldConfig).toMatchObject({ tessellation: { kind: "hex" }, orientation: "pointy_top", shape: { shape: "parallelogram" } });
  });

  it("setPreviewTriOrientation updates preview config", () => {
    useMazeStore.setState({ previewKind: "tri" });
    useMazeStore.getState().setPreviewTriOrientation("r270");
    const s = useMazeStore.getState();
    expect(s.previewTriOrientation).toBe("r270");
    expect(s.previewFieldConfig).toMatchObject({ tessellation: { kind: "tri" }, orientation: "r270", shape: { shape: "rect" } });
  });

  it("addFieldPoints adds multiple cells and marks fieldDirty", () => {
    useMazeStore.setState({ tessellationKind: "square" });
    setActiveField({ fieldPoints: new Set<number>(), freeFieldPoints: emptyFreePoints() });
    useMazeStore.getState().addFieldPoints([[0, 0], [1, 0], [0, 1]]);
    const field = activeField();
    expect(field.fieldPoints.size).toBe(3);
    expect(field.fieldDirty).toBe(true);
  });

  it("locks field mutations while the auto-fill preview is active", () => {
    const originalPoints = new Set([encodePoint(0, 0), encodePoint(1, 0)]);
    setActiveField({
      fieldEditMode: "custom",
      fieldPoints: originalPoints,
      freeFieldPoints: { ...emptyFreePoints(), square: originalPoints },
      fieldPrimitive: "point",
      fieldOperation: "add",
      fieldConfig: fieldOf("square", { shape: "custom", points: [[0, 0], [1, 0]] }),
    });
    useMazeStore.setState({ backgroundAutoFillPreview: new Set([encodePoint(4, 4)]) });

    const store = useMazeStore.getState();
    store.setFieldOperation("remove");
    store.setFieldPrimitive("polygon");
    store.addFieldPoints([[2, 0]]);
    store.removeFieldPoints([[0, 0]]);
    store.moveFieldPoints([[0, 0]], [3, 3]);
    store.clearFieldPoints();
    store.setFieldConfig(fieldOf("square", { shape: "rect", cols: 8, rows: 8 }));
    store.setFieldEditMode("default");

    const field = activeField();
    expect(field.fieldPoints).toEqual(originalPoints);
    expect(field.fieldPrimitive).toBe("point");
    expect(field.fieldOperation).toBe("add");
    expect(field.fieldConfig).toEqual(fieldOf("square", { shape: "custom", points: [[0, 0], [1, 0]] }));
    expect(field.fieldEditMode).toBe("custom");
    expect(useMazeStore.getState().fieldEditConfirmation).toBeNull();
  });

  it("addFieldPoints is no-op when all cells already present", () => {
    const pts = new Set([encodePoint(0, 0)]);
    useMazeStore.setState({ tessellationKind: "square" });
    setActiveField({ fieldPoints: pts, freeFieldPoints: { ...emptyFreePoints(), square: pts }, fieldDirty: false });
    useMazeStore.getState().addFieldPoints([[0, 0]]);
    expect(activeField().fieldDirty).toBe(false);
  });

  it("removeFieldPoints removes multiple cells", () => {
    const pts = new Set([encodePoint(0, 0), encodePoint(1, 0), encodePoint(0, 1)]);
    useMazeStore.setState({ tessellationKind: "square" });
    setActiveField({ fieldPoints: pts, freeFieldPoints: { ...emptyFreePoints(), square: pts } });
    useMazeStore.getState().removeFieldPoints([[0, 0], [1, 0]]);
    expect(activeField().fieldPoints.size).toBe(1);
  });

  it("queues a field move for confirmation without changing the field immediately", () => {
    const points = new Set([encodePoint(0, 0)]);
    useMazeStore.setState({
      mazeDirty: true,
      tessellationKind: "square",
      floorFields: {
        ...useMazeStore.getState().floorFields,
        [TEST_FLOOR_ID]: baseFloorFieldConfig({ fieldEditMode: "custom", fieldPoints: points }),
      },
    });

    useMazeStore.getState().moveFieldPoints([[0, 0]], [1, 0]);

    expect(activeField().fieldPoints).toEqual(points);
    expect(useMazeStore.getState().fieldEditConfirmation).toEqual({
      kind: "moveFieldPoints",
      cells: [[0, 0]],
      vector: [1, 0],
    });
  });


  it("clearFieldPoints empties the set", () => {
    const pts = new Set([encodePoint(0, 0), encodePoint(1, 0)]);
    useMazeStore.setState({ tessellationKind: "square" });
    setActiveField({ fieldPoints: pts, freeFieldPoints: { ...emptyFreePoints(), square: pts } });
    useMazeStore.getState().clearFieldPoints();
    expect(activeField().fieldPoints.size).toBe(0);
  });

  it("clearFieldPoints is no-op on already-empty set", () => {
    setActiveField({ fieldPoints: new Set<number>(), fieldDirty: false });
    useMazeStore.getState().clearFieldPoints();
    expect(activeField().fieldDirty).toBe(false);
  });

  it("setShowFieldOverlay toggles flag", () => {
    useMazeStore.getState().setShowFieldOverlay(false);
    expect(useMazeStore.getState().showFieldOverlay).toBe(false);
  });

  it("setShowFieldOrigin toggles flag", () => {
    useMazeStore.getState().setShowFieldOrigin(false);
    expect(useMazeStore.getState().showFieldOrigin).toBe(false);
  });

  it("setFieldPrimitive updates primitive", () => {
    useMazeStore.getState().setFieldPrimitive("hexagon");
    expect(activeField().fieldPrimitive).toBe("hexagon");
  });

  it("setFieldEditMode('custom') derives fieldPoints from predefined config cells", () => {
    useMazeStore.setState({ tessellationKind: "square" });
    setActiveField({ fieldConfig: fieldOf("square", { shape: "rect", cols: 3, rows: 3 }), freeFieldPoints: emptyFreePoints() });
    useMazeStore.getState().setFieldEditMode("custom");
    const field = activeField();
    expect(field.fieldEditMode).toBe("custom");
    expect(field.isEditingField).toBe(true);
    expect(field.fieldPoints.size).toBe(9);
    expect([field.fieldConfig.tessellation.kind, field.fieldConfig.shape.shape]).toEqual(["square", "custom"]);
  });

  it("setFieldEditMode('default') rebuilds predefined config", () => {
    useMazeStore.setState({ tessellationKind: "square" });
    setActiveField({
      selectedShape: "rect",
      fieldEditMode: "custom",
      savedShapes: {},
    });
    useMazeStore.getState().setFieldEditMode("default");
    const field = activeField();
    expect(field.fieldEditMode).toBe("default");
    expect(field.isEditingField).toBe(false);
    expect([field.fieldConfig.tessellation.kind, field.fieldConfig.shape.shape]).toEqual(["square", "rect"]);
  });
});

describe("parameterized tessellation (radial)", () => {
  it("setPreviewKind starts a kind with its default params", () => {
    useMazeStore.getState().setPreviewKind("radial");
    const s = useMazeStore.getState();
    expect(s.previewParams).toEqual({ first_ring_cells: 9, ring_layout: "classic", max_cells: 3000 });
    expect(s.previewFieldConfig.tessellation).toEqual({ kind: "radial", params: s.previewParams });
  });

  it("setPreviewParams rebuilds the preview config with the new params", () => {
    useMazeStore.getState().setPreviewKind("radial");
    const params = { first_ring_cells: 12, ring_layout: "smooth", max_cells: 3000 };
    useMazeStore.getState().setPreviewParams(params);
    expect(useMazeStore.getState().previewFieldConfig.tessellation).toEqual({ kind: "radial", params });
  });

  it("confirmTessellation commits the params and every floor's field uses them", () => {
    useMazeStore.getState().setPreviewKind("radial");
    const params = { first_ring_cells: 12, ring_layout: "smooth", max_cells: 3000 };
    useMazeStore.getState().setPreviewParams(params);
    useMazeStore.getState().confirmTessellation();
    const s = useMazeStore.getState();
    expect(s.tessellationParams).toEqual(params);
    for (const field of Object.values(s.floorFields)) expect(field.fieldConfig.tessellation).toEqual({ kind: "radial", params });
  });

  it("caps the default circle radius at the radius core allows for a small cell limit", () => {
    useMazeStore.getState().setPreviewKind("radial");
    const params = { first_ring_cells: 24, ring_layout: "smooth", max_cells: 100 };
    useMazeStore.getState().setPreviewParams(params);
    const { shape, tessellation } = useMazeStore.getState().previewFieldConfig;
    const max = presetParams(tessellation, "circle").find((param) => param.name === "radius")!.max!;
    expect(max).toBeLessThan(4);
    expect(shape).toEqual({ shape: "circle", radius: max });
    useMazeStore.getState().confirmTessellation();
    for (const field of Object.values(useMazeStore.getState().floorFields)) {
      expect(field.fieldConfig.shape).toEqual({ shape: "circle", radius: max });
    }
  });

  it("a params change alone reports data loss for a dirty field", () => {
    useMazeStore.getState().setPreviewKind("radial");
    useMazeStore.getState().confirmTessellation();
    const [floorId] = Object.keys(useMazeStore.getState().floorFields);
    const fields = useMazeStore.getState().floorFields;
    useMazeStore.setState({ floorFields: { ...fields, [floorId]: { ...fields[floorId], fieldDirty: true } } });
    expect(selectTessellationWouldLoseData(useMazeStore.getState())).toBe(false);
    useMazeStore.getState().setPreviewParams({ first_ring_cells: 15, ring_layout: "classic", max_cells: 3000 });
    expect(selectTessellationWouldLoseData(useMazeStore.getState())).toBe(true);
  });
});
