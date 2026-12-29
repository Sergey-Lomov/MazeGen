import { DEFAULT_CREASE_STYLE, DEFAULT_GLUE_TAB_STYLE, DEFAULT_EDGE_MARKER_STYLE } from "../store/slices/imageExportDefaults";
import { describe, it, expect, vi } from "vitest";
import { computeVectorByWallsWarnings, computeNavigationSlots } from "../pixi/selectors/exportWarnings";
import { selectNodeLevelResolver } from "../domain/selectors/mazeSelectors/state";
import type { NodeDto, EdgeDto } from "../wasm/types";
import type { FieldConfig } from "../fieldConfig";
import type { VectorByWallsSettings, MarkerSettings, NavigationSettings } from "../store/storeTypes";
import { canvas } from "../domain/colorTokens";
import { DEFAULT_SHARED_STYLE_SOURCE, DEFAULT_VERTICAL_SETTINGS, DEFAULT_VERTICAL_DECORATIVE_SETTINGS, DEFAULT_VERTICAL_SHARED_STYLE, DEFAULT_MARKER_INDEX_SETTINGS, DEFAULT_NAVIGATION_SETTINGS, DEFAULT_SCENARIO_NODE_EVENT_SETTINGS, DEFAULT_SCENARIO_CONDITION_SETTINGS, DEFAULT_FLOOR_LABEL_SETTINGS } from "../store/slices/imageExportSlice";
import { DEFAULT_VECTOR_BY_WALLS_LINKS } from "../store/slices/parameterLinksDefaults";
import { fieldOf } from "./fieldConfigFixtures";

// GitHub issue #1137 — navigation color marking contrast.

vi.mock("../wasm/mazeService", async (importActual) => ({
  getFieldPreset: (await importActual<typeof import("../wasm/mazeService")>()).getFieldPreset,
  getFieldCapabilities: (await importActual<typeof import("../wasm/mazeService")>()).getFieldCapabilities,
  translateFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).translateFieldCells,
  reflectFieldCells: (await importActual<typeof import("../wasm/mazeService")>()).reflectFieldCells,
  getGeometrySnapshot: (await importActual<typeof import("../wasm/mazeService")>()).getGeometrySnapshot,
  getCellAt: (await importActual<typeof import("../wasm/mazeService")>()).getCellAt,
  getCellsInRegion: (await importActual<typeof import("../wasm/mazeService")>()).getCellsInRegion,
}));

const n = (id: number, x: number, y: number, level?: number): NodeDto => ({ id, x, y, i: 0, level });
const squareCfg: FieldConfig = fieldOf("square", { shape: "rect", cols: 6, rows: 6 });

const defaultMarker: MarkerSettings = {
  shape: "circle", cornerStyle: "miter", fillColor: canvas.node.start, borderColor: canvas.node.start,
  borderWidth: 0, gapWidth: 0, size: 12, sizeAdaptation: 0, text: "",
};

function baseSettings(overrides: Partial<VectorByWallsSettings> = {}): VectorByWallsSettings {
  return {
    background: 0, showGrid: true, gridColor: 0x808080, showCutLines: true, cutLinesGlueColor: true, cutLinesColor: 0x808080, creases: DEFAULT_CREASE_STYLE, glueTabs: DEFAULT_GLUE_TAB_STYLE, edgeMarkers: DEFAULT_EDGE_MARKER_STYLE, showInnerGrid: false, innerGridColor: 0x808080, floorColor: 0, showFloor: true, simulateGaps: true, backdropUrl: "", backdropFit: "fit", wallColor: 0, randomWallColorMode: "off", randomColorPrototype: 0xef8080, randomHueMin: 0, randomHueMax: 360, wallJoin: "round", wallThickness: 4,
    oneWayPattern: "triangle", oneWayColor: 0, oneWayGapWidth: 3, oneWayGeometry: { triangle: { size: 12 }, chevron: { size: 12, thickness: 4 }, arrow: { length: 12, headWidth: 3, thickness: 4 } }, oneWayJoin: "round", markerLayout: "auto", markerScale: 1,
    startMarker: defaultMarker, finishMarker: defaultMarker,
    startOpening: { mode: "none", pattern: "triangle", color: 0, geometry: { triangle: { size: 12 }, chevron: { size: 12, thickness: 4 }, arrow: { length: 12, headWidth: 3, thickness: 4 } }, gapWidth: 3, join: "round" }, finishOpening: { mode: "none", pattern: "triangle", color: 0, geometry: { triangle: { size: 12 }, chevron: { size: 12, thickness: 4 }, arrow: { length: 12, headWidth: 3, thickness: 4 } }, gapWidth: 3, join: "round" },
    teleportMarker: { sizeAdaptation: 0, cornerStyle: "round", shape: "diamond", size: 6.4, fillColor: 0xff0000, borderColor: 0xff0000, borderWidth: 3, gapWidth: 3 },
    teleportConnectorColor: 0xff0000, teleportConnectorWidth: 3, teleportConnectorStyle: "orthogonal",
    teleportAvoidFieldExit: false, teleportMergeMode: true, teleportArrowMode: "periodic", teleportArrowPeriod: 5, teleportArrowSize: 10,
    teleportConnectorGapWidth: 3, teleportFloorBadge: { sizeAdaptation: 0, shape: "circle", labelType: "arabic", cornerStyle: "round", gapWidth: 3, size: 6.4, fillColor: 0x123456, borderColor: 0x123456, borderWidth: 3, textColor: 0x123456, textFont: { family: "", weight: 700 }, textSize: 12, textMargin: 1 }, teleportGroupCustomization: false, teleportGroupOverrides: {},
    ...DEFAULT_VERTICAL_SETTINGS,
    ...DEFAULT_VERTICAL_DECORATIVE_SETTINGS,
    ...DEFAULT_VERTICAL_SHARED_STYLE,
    verticalDecorativeLineColor: 0,
    verticalDecorativeLineWidth: 2,
    verticalDecorativeSize: 8.8, verticalDecorativeSizeAdaptation: 0, verticalSizeAdaptation: 0,
    verticalDecorativeArrowSize: 0.75,
    splitNodeColors: [], splitSpecialShapes: true,
    ...DEFAULT_SHARED_STYLE_SOURCE,
    links: DEFAULT_VECTOR_BY_WALLS_LINKS,
    markerIndex: DEFAULT_MARKER_INDEX_SETTINGS,
    navigation: DEFAULT_NAVIGATION_SETTINGS,
    scenarioNodeEvents: DEFAULT_SCENARIO_NODE_EVENT_SETTINGS,
    scenarioConditions: DEFAULT_SCENARIO_CONDITION_SETTINGS,
    floorLabel: DEFAULT_FLOOR_LABEL_SETTINGS,
    ...overrides,
  };
}

const ID = "navigation_symbol_low_contrast";
// A path: only its two ends are navigation nodes, the rest are passages folded into the corridor.
const pathNodes = [0, 1, 2, 3, 4].map((i) => n(i, i, 0, 0));
const basic = (from: number, to: number): EdgeDto => ({ from, to, kind: "basic" });
const pathEdges = [0, 1, 2, 3].flatMap((i) => [basic(i, i + 1), basic(i + 1, i)]);
const context = {
  resolveNodeLevel: selectNodeLevelResolver(pathNodes),
  unscopedNodeById: new Map(pathNodes.map((x) => [x.id, x])),
  unscopedEdges: pathEdges,
  activeFloorIndex: 0,
  floorCount: 1,
};
const colorMarking = (symbolColor: number) => ({ ...DEFAULT_NAVIGATION_SETTINGS, mode: "node" as const, indexing: "minimal" as const, marking: "color" as const, coverage: "all" as const, symbolColor });

function run(settings: VectorByWallsSettings) {
  return computeVectorByWallsWarnings(pathNodes, pathEdges, squareCfg, settings, null, null, pathNodes, context).filter((w) => w.id === ID);
}

describe("navigation color marking contrast", () => {
  it("warns about generated colors too close to the floor", () => {
    const warnings = run(baseSettings({ floorColor: 0xffffff, navigation: colorMarking(0xffffff) }));
    expect(warnings.length).toBeGreaterThan(0);
    expect(new Set(warnings.flatMap((w) => w.nodes ?? []))).toEqual(new Set([0, 4]));
  });

  it("stays quiet when the colors stand out from the floor", () => {
    expect(run(baseSettings({ floorColor: 0x000000, navigation: colorMarking(0xffffff) }))).toEqual([]);
  });

  it("is silent while navigation is off", () => {
    expect(run(baseSettings({ floorColor: 0xffffff, navigation: { ...colorMarking(0xffffff), mode: "none" } }))).toEqual([]);
  });

  describe("edge mode", () => {
    // A fork 0 with three sides: the three generated colors are what the surface is checked against.
    const forkNodes = [n(0, 2, 2), n(1, 3, 2), n(2, 1, 2), n(3, 2, 3)];
    const forkEdges = [1, 2, 3].flatMap((i) => [basic(0, i), basic(i, 0)]);
    const forkContext = {
      resolveNodeLevel: selectNodeLevelResolver(forkNodes), unscopedNodeById: new Map(forkNodes.map((x) => [x.id, x])),
      unscopedEdges: forkEdges, activeFloorIndex: 0, floorCount: 1,
    };
    const runEdge = (settings: VectorByWallsSettings) => computeVectorByWallsWarnings(forkNodes, forkEdges, squareCfg, settings, null, null, forkNodes, forkContext).filter((w) => w.id === ID);
    const edgeMarking = (symbolColor: number) => ({ ...colorMarking(symbolColor), mode: "edge" as const });

    it("warns about side colors too close to the floor and stays quiet otherwise", () => {
      expect(runEdge(baseSettings({ floorColor: 0xffffff, navigation: edgeMarking(0xffffff) })).length).toBeGreaterThan(0);
      expect(runEdge(baseSettings({ floorColor: 0x000000, navigation: edgeMarking(0xffffff) }))).toEqual([]);
    });
  });
});

// GitHub issue #1139 — manual palette: picked colors must differ, picked shapes must be pairwise different.
describe("navigation manual palette", () => {
  const runIds = (settings: VectorByWallsSettings) => computeVectorByWallsWarnings(pathNodes, pathEdges, squareCfg, settings, null, null, pathNodes, context).map((w) => w.id);
  const manualColor = (manualColors: number[]) => baseSettings({ floorColor: 0x000000, navigation: { ...colorMarking(0xffffff), paletteMode: "manual", manualColors } });
  const manualSymbol = (manualShapes: NavigationSettings["manualShapes"]) => baseSettings({ floorColor: 0x000000, navigation: { ...colorMarking(0xffffff), marking: "symbol", shapeLayout: "manual", manualShapes } });

  it("warns about picked colors that are too similar and stays quiet for distinct ones", () => {
    const similar = computeVectorByWallsWarnings(pathNodes, pathEdges, squareCfg, manualColor([0xff0000, 0xff0101]), null, null, pathNodes, context).filter((w) => w.id === "navigation_manual_colors_low_contrast");
    expect(similar).toHaveLength(1);
    expect(new Set(similar[0].nodes)).toEqual(new Set([0, 4]));
    // Shown in the picker of every clashing slot, and counted as a color warning (the "Color problems" toggle).
    expect(new Set(similar[0].fields)).toEqual(new Set(["navigationManual:0", "navigationManual:1"]));
    expect(runIds(manualColor([0xff0000, 0x00ff00]))).not.toContain("navigation_manual_colors_low_contrast");
  });

  it("warns about a repeated picked shape and stays quiet for different ones", () => {
    expect(runIds(manualSymbol(["star", "star"]))).toContain("navigation_manual_shapes_equal");
    expect(runIds(manualSymbol(["star", "circle"]))).not.toContain("navigation_manual_shapes_equal");
  });

  it("raises no manual warning in automatic mode", () => {
    const auto = baseSettings({ floorColor: 0x000000, navigation: { ...colorMarking(0xffffff), manualColors: [0xff0000, 0xff0000] } });
    expect(runIds(auto)).not.toContain("navigation_manual_colors_low_contrast");
  });

  it("reports the number of slots in use", () => {
    expect(computeNavigationSlots("walls", pathNodes, pathEdges, [{ id: "f", title: "" }], squareCfg, manualColor([]), null, null)).toBe(2);
  });
});
