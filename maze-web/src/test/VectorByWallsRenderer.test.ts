import { DEFAULT_CREASE_STYLE, DEFAULT_GLUE_TAB_STYLE, DEFAULT_EDGE_MARKER_STYLE } from "../store/slices/imageExportDefaults";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { nodeEndpoint, splitEndpoint } from "../domain/postEditEndpoint";
import type { NodeDto } from "../wasm/types";
import { splitSlotColor } from "../domain/colorUtils";
import { canvas } from "../domain/colorTokens";
import type { VectorByWallsSettings } from "../store/storeTypes";
import { buildTeleportEdges } from "../domain/selectors/mazeSelectors";
import { DEFAULT_VECTOR_BY_WALLS_LINKS } from "../store/slices/parameterLinksDefaults";
import { useMazeStore } from "../store/mazeStore";
import { DEFAULT_FLOOR_LABEL_SETTINGS, DEFAULT_NAVIGATION_SETTINGS, DEFAULT_SCENARIO_NODE_EVENT_SETTINGS, DEFAULT_SCENARIO_CONDITION_SETTINGS } from "../store/slices/imageExportDefaults";
import { fieldOf } from "./fieldConfigFixtures";

// Minimal stand-in for Pixi v8's `Bounds` (`getRequiredExportMargin`'s pixel-accurate path only
// ever reads `.minX/.minY/.maxX/.maxY` and calls `.clone()`/`.addBounds()`) — same convention as
// `vbcMocks.ts`'s own `FakeBounds`.
interface FakeBounds { minX: number; minY: number; maxX: number; maxY: number; clone(): FakeBounds; addBounds(b: FakeBounds): void }
function makeBounds(minX: number, minY: number, maxX: number, maxY: number): FakeBounds {
  return {
    minX, minY, maxX, maxY,
    clone() { return makeBounds(this.minX, this.minY, this.maxX, this.maxY); },
    addBounds(b: FakeBounds) {
      this.minX = Math.min(this.minX, b.minX);
      this.minY = Math.min(this.minY, b.minY);
      this.maxX = Math.max(this.maxX, b.maxX);
      this.maxY = Math.max(this.maxY, b.maxY);
    },
  };
}
function makeEmptyBounds(): FakeBounds {
  return makeBounds(Infinity, Infinity, -Infinity, -Infinity);
}

vi.mock("../domain/selectors/mazeSelectors", () => ({
  buildMazeWalls: vi.fn(() => []),
  buildMazeMarkers: vi.fn(() => []),
  buildWaypointOpenings: vi.fn(() => []),
  isOpeningWall: vi.fn(() => false),
  buildTeleportEdges: vi.fn(() => []),
  buildTeleportFloorInputs: vi.fn((opts: { unscopedEdges: unknown; allowOutOfField: boolean; fieldCells?: unknown }) => ({
    floorContext: { resolveNodeLevel: () => undefined, unscopedNodeById: new Map(), unscopedEdges: opts.unscopedEdges, activeFloorIndex: 0 },
    spread: { blockedCellsByFloor: new Map(), allowOutOfField: opts.allowOutOfField, ...(opts.fieldCells ? { fieldCells: opts.fieldCells } : {}) },
  })),
  buildClosedCells: vi.fn(() => []),
  buildSplitPassages: vi.fn(() => ({ passages: [], wallFaces: [], specialShapes: [] })),
  maxSplitNodeCount: vi.fn(() => 0),
  buildVerticalConnectionMarkers: vi.fn(() => []),
  buildTeleportAvoidanceWaypoints: vi.fn(() => []),
  selectNodeLevelResolver: vi.fn(() => () => undefined),
  selectVerticalPassagePairSet: vi.fn(() => new Set()),
  selectFloorScopedMaze: vi.fn((nodes: unknown[], edges: unknown[], _floors: unknown, _activeFloorId: unknown, start: number | null = null, finish: number | null = null) => ({
    nodes, edges, start, finish,
  })),
}));

vi.mock("../pixi/renderers/WallRenderer", () => ({
  WallRenderer: vi.fn().mockImplementation(function (this: { render: () => void; destroy: () => void }) {
    this.render = vi.fn();
    this.destroy = vi.fn();
  }),
  chainSegmentsAtSharedVertices: vi.fn(() => []),
}));

vi.mock("../pixi/renderers/CellFillRenderer", () => ({
  CellFillRenderer: vi.fn().mockImplementation(function (this: { render: () => void; destroy: () => void }) {
    this.render = vi.fn();
    this.destroy = vi.fn();
  }),
}));

vi.mock("../pixi/renderers/SplitJunctionRenderer", () => ({
  SplitJunctionRenderer: vi.fn().mockImplementation(function (this: { render: () => void; destroy: () => void }) {
    this.render = vi.fn();
    this.destroy = vi.fn();
  }),
  collectSplitWallPaths: vi.fn().mockReturnValue({ paths: [], noCapPoints: [] }),
}));

vi.mock("../pixi/renderers/TeleportRenderer", () => ({
  TeleportRenderer: vi.fn().mockImplementation(function (this: { render: () => void; destroy: () => void }) {
    this.render = vi.fn();
    this.destroy = vi.fn();
  }),
}));

vi.mock("../pixi/renderers/VerticalConnectionRenderer", () => ({
  VerticalConnectionRenderer: vi.fn().mockImplementation(function (this: { render: () => void; destroy: () => void }) {
    this.render = vi.fn();
    this.destroy = vi.fn();
  }),
}));

vi.mock("../pixi/renderers/WaypointsRenderer", () => ({
  WaypointsRenderer: vi.fn().mockImplementation(function (this: { render: () => void; destroy: () => void }) {
    this.render = vi.fn();
    this.destroy = vi.fn();
  }),
}));

vi.mock("../pixi/renderers/GridRenderer", () => ({
  GridRenderer: vi.fn().mockImplementation(function (this: { render: () => void; destroy: () => void; setDeferRebuilds: () => void }) {
    this.render = vi.fn();
    this.setDeferRebuilds = vi.fn();
    this.destroy = vi.fn();
  }),
}));

vi.mock("../pixi/renderers/RegionHighlightRenderer", () => ({
  RegionHighlightRenderer: vi.fn().mockImplementation(function (this: { render: () => void; clear: () => void; destroy: () => void }) {
    this.render = vi.fn();
    this.clear = vi.fn();
    this.destroy = vi.fn();
  }),
}));

let currentState: Record<string, unknown>;

vi.mock("../store/mazeStore", () => ({
  useMazeStore: {
    getState: vi.fn(() => currentState),
    subscribe: vi.fn((_cb: (state: unknown) => void) => {
      return () => {};
    }),
  },
}));

vi.mock("pixi.js", () => ({
  Container: vi.fn().mockImplementation(function (this: { addChild: () => void; addChildAt: () => void; removeChildren: () => unknown[]; destroy: () => void; visible: boolean; getLocalBounds: () => unknown }) {
    this.addChild = vi.fn();
    this.addChildAt = vi.fn();
    this.removeChildren = vi.fn(() => []);
    this.destroy = vi.fn();
    this.visible = false;
    // Empty by default (Infinity/-Infinity, pixi's own "nothing drawn" convention) — tests that
    // care about `getRequiredExportMargin`'s pixel-accurate path override this per-container.
    this.getLocalBounds = vi.fn(() => makeEmptyBounds());
  }),
  Graphics: vi.fn().mockImplementation(function (this: { clear: () => void; moveTo: () => unknown; lineTo: () => unknown; arcTo: () => unknown; quadraticCurveTo: () => unknown; bezierCurveTo: () => unknown; closePath: () => unknown; stroke: () => unknown; circle: () => unknown; poly: () => unknown; rect: () => unknown; fill: () => unknown; setStrokeStyle: () => unknown; addChild: () => void; removeChildren: () => unknown[]; destroy: () => void }) {
    this.clear = vi.fn();
    this.moveTo = vi.fn(() => this);
    this.lineTo = vi.fn(() => this);
    this.arcTo = vi.fn(() => this);
    this.quadraticCurveTo = vi.fn(() => this);
    this.bezierCurveTo = vi.fn(() => this);
    this.closePath = vi.fn(() => this);
    this.stroke = vi.fn(() => this);
    this.circle = vi.fn(() => this);
    this.poly = vi.fn(() => this);
    this.rect = vi.fn(() => this);
    this.fill = vi.fn(() => this);
    this.setStrokeStyle = vi.fn(() => this);
    this.addChild = vi.fn();
    this.removeChildren = vi.fn(() => []);
    this.destroy = vi.fn();
  }),
  AlphaFilter: vi.fn(),
}));

const {
  VectorByWallsRenderer, BackgroundGridLayer,
  viewportWorldRect, buildWallStyle, buildOneWayStyle, buildTeleportLineStyle, buildEffectiveSplitNodeColors, buildMarkerStyle, resolveEffectiveEndpoints,
} = await import("../pixi/imageExport/VectorByWallsRenderer");

function baseSettings(overrides: Partial<VectorByWallsSettings> = {}): VectorByWallsSettings {
  return {
    floorLabel: DEFAULT_FLOOR_LABEL_SETTINGS,
    replaceTwoFloorElevatorsWithStairs: true,
    background: 0x111111,
    showGrid: true,
    gridColor: 0x222222, showCutLines: true, cutLinesGlueColor: true, cutLinesColor: 0x808080, creases: DEFAULT_CREASE_STYLE, glueTabs: DEFAULT_GLUE_TAB_STYLE, edgeMarkers: DEFAULT_EDGE_MARKER_STYLE,
    showInnerGrid: false,
    innerGridColor: 0x222222,
    floorColor: 0x333333,
    showFloor: true,
    simulateGaps: false,
    
    backdropUrl: "",
    backdropFit: "fit",
    wallColor: 0x444444,
    randomWallColorMode: "off", randomColorPrototype: 0xef8080, randomHueMin: 0, randomHueMax: 360,
    wallJoin: "round",
    wallThickness: 3,
    oneWayPattern: "triangle",
    oneWayColor: 0x555555,
    oneWayGapWidth: 3,
    oneWayGeometry: { triangle: { size: 0.3 }, chevron: { size: 0.3, thickness: 4 }, arrow: { length: 0.3, headWidth: 3, thickness: 4 } },
    oneWayJoin: "round",
    markerLayout: "auto", markerScale: 1,
    startMarker: { sizeAdaptation: 0, shape: "circle", cornerStyle: "miter", fillColor: 0, borderColor: 0, borderWidth: 0, gapWidth: 0, size: 0.225, text: "S" },
    finishMarker: { sizeAdaptation: 0, shape: "circle", cornerStyle: "miter", fillColor: 0, borderColor: 0, borderWidth: 0, gapWidth: 0, size: 0.225, text: "F" },
    startOpening: { mode: "none", pattern: "triangle", color: 0, geometry: { triangle: { size: 12 }, chevron: { size: 12, thickness: 4 }, arrow: { length: 12, headWidth: 3, thickness: 4 } }, gapWidth: 3, join: "round" }, finishOpening: { mode: "none", pattern: "triangle", color: 0, geometry: { triangle: { size: 12 }, chevron: { size: 12, thickness: 4 }, arrow: { length: 12, headWidth: 3, thickness: 4 } }, gapWidth: 3, join: "round" },
    teleportMarker: { sizeAdaptation: 0, cornerStyle: "miter", shape: "square", size: 0.3, fillColor: 0, borderColor: 0, borderWidth: 3, gapWidth: 0 },
    teleportConnectorColor: 0,
    teleportConnectorWidth: 3,
    teleportConnectorStyle: "straight",
    teleportAvoidFieldExit: false, teleportMergeMode: true,
    teleportArrowMode: "center",
    teleportArrowPeriod: 5,
    teleportArrowSize: 6,
    teleportConnectorGapWidth: 0,
    teleportFloorBadge: { sizeAdaptation: 0, shape: "circle", labelType: "arabic", cornerStyle: "round", gapWidth: 3, size: 0.16, fillColor: 0x123456, borderColor: 0x123456, borderWidth: 3, textColor: 0x123456, textFont: { family: "", weight: 700 }, textSize: 12, textMargin: 1 },
    teleportGroupCustomization: false,
    teleportGroupOverrides: {},
    verticalStyle: "abstract",
    twoWayPassageMarker: { sizeAdaptation: 0, shape: "square", cornerStyle: "round", fillColor: 0x33bbff, borderColor: 0x33bbff, borderWidth: 0, gapWidth: 3, size: 0.2, text: "" },
    oneWayPassageMarker: { sizeAdaptation: 0, shape: "square", cornerStyle: "round", fillColor: 0x111111, borderColor: 0x33bbff, borderWidth: 0, gapWidth: 3, size: 0.2, text: "" },
    elevatorMarker: { sizeAdaptation: 0, shape: "hexagon", cornerStyle: "round", fillColor: 0x9955ff, borderColor: 0x9955ff, borderWidth: 0, gapWidth: 3, size: 0.2, text: "" },
    twoWayArrowColor: 0x111111,
    twoWayArrowSize: 0.6,
    twoWayArrowStyle: "triangle",
    twoWayArrowCornerStyle: "round",
    oneWayArrowColor: 0x111111,
    oneWayArrowSize: 0.6,
    oneWayArrowStyle: "triangle",
    oneWayArrowCornerStyle: "round",
    elevatorArrowColor: 0x111111,
    elevatorArrowSize: 0.6,
    elevatorArrowStyle: "triangle",
    elevatorArrowCornerStyle: "round",
    decorativeStairsTwoWay: { sizeAdaptation: 0, lineColor: 0x33bbff, lineWidth: 3, size: 0.22 },
    decorativeStairsOneWay: { sizeAdaptation: 0, lineColor: 0x33bbff, lineWidth: 3, size: 0.22 },
    decorativeElevator: { sizeAdaptation: 0, lineColor: 0x9955ff, lineWidth: 3, size: 0.22 },
    decorativeStairsArrowColor: 0x111111,
    decorativeStairsArrowSize: 0.6,
    decorativeStairsOneWayArrowColor: 0x2a2a2a,
    decorativeStairsOneWayArrowSize: 0.6,
    elevatorBadges: { enabled: false, labelType: "arabic", size: 0.5, placement: "left_right", distance: 4, gap: 1, gapWidth: 0, cornerStyle: "round", evenDistribution: true, shape: "circle", fillColor: 0x555555, borderColor: 0x555555, borderWidth: 0, textColor: 0x666666, textFont: { family: "", weight: 700 }, textSize: 16.66, textMargin: 1 },
    splitNodeColors: [],
    splitSpecialShapes: false,
    navigation: DEFAULT_NAVIGATION_SETTINGS,
    scenarioNodeEvents: DEFAULT_SCENARIO_NODE_EVENT_SETTINGS,
    scenarioConditions: DEFAULT_SCENARIO_CONDITION_SETTINGS,
    markerIndex: { enabled: false, labelStyle: "roman", height: 14, offset: 0, cornerRadius: 1.2, width: 16, textSize: 10, textMargin: 1, gap: 0, fillColor: 0xf0c900, textColor: 0x333333, borderColor: 0x444444, borderColorFromMarker: false, borderWidthFromMarker: false, borderWidth: 0, textFont: { family: "", weight: 700 }, coverage: { singleFloorTeleport: true, crossFloorTeleport: true, verticalPassage: true, elevator: true } },
    cornerStyle: "round",
    markerSize: 0.16,
    markerBorderWidth: 3, markerShape: "circle", markerFillColor: 0, markerBorderColor: 0,
    gapWidth: 3, markerTextMargin: 1, floorLabelType: "letters",
    verticalCornerStyle: "round",
    verticalShape: "circle",
    verticalSize: 0.2,
    verticalBorderWidth: 0,
    verticalGapWidth: 3,
    verticalFillColor: 0x33bbff,
    verticalBorderColor: 0x33bbff,
    verticalArrowColor: 0x111111,
    verticalArrowSize: 0.6,
    verticalArrowStyle: "triangle",
    verticalArrowCornerStyle: "round",
    verticalDecorativeLineColor: 0x33bbff,
    verticalDecorativeLineWidth: 3,
    verticalDecorativeSize: 0.22, verticalDecorativeSizeAdaptation: 0, verticalSizeAdaptation: 0, markerSizeAdaptation: 0,
    verticalDecorativeArrowSize: 0.75,
    links: DEFAULT_VECTOR_BY_WALLS_LINKS,
    ...overrides,
  };
}

const stableNodes: NodeDto[] = [];
const stableEdges: never[] = [];
const stableCfg = fieldOf("square", { shape: "rect", cols: 4, rows: 4 });

function baseState(overrides: Record<string, unknown> = {}) {
  return {
    zones: [],
    zoneGroups: [],
    exportZoneOverrides: [],
    openCard: "image_export",
    nodes: stableNodes,
    edges: stableEdges,
    activeFieldConfig: stableCfg,
    vectorByWallsSettings: baseSettings(),
    vectorByWallsSectionsExpanded: {},
    start: null,
    finish: null,
    postEditMeta: null,
    postEditDraftSplitPoints: {},
    hoveredExportWarningKey: null,
    floors: [{ id: "floor_1", title: "Floor 1" }],
    activeFloorId: "floor_1",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  currentState = baseState();
});

describe("viewportWorldRect", () => {
  it("inverts the viewport's screen-space offset and scale into world-space", () => {
    expect(viewportWorldRect({ x: 100, y: 50, w: 800, h: 600, scale: 2 })).toEqual({ x: -50, y: -25, w: 400, h: 300 });
  });
});

describe("buildWallStyle", () => {
  it("maps color/width straight through and derives cap from join", () => {
    expect(buildWallStyle(baseSettings({ wallColor: 0xabc, wallThickness: 7, wallJoin: "round" })))
      .toEqual({ color: 0xabc, width: 7, join: "round", cap: "round" });
  });

  it("derives a square cap for a miter join", () => {
    expect(buildWallStyle(baseSettings({ wallJoin: "miter" })).cap).toBe("square");
  });
});

describe("buildOneWayStyle", () => {
  const geometry = { triangle: { size: 20 }, chevron: { size: 30, thickness: 8 }, arrow: { length: 40, headWidth: 9, thickness: 6 } };

  it("maps pattern/color/gapWidth straight through, and size/thickness from the selected pattern's own set", () => {
    const style = buildOneWayStyle(baseSettings({ oneWayPattern: "chevron", oneWayColor: 0xaaa, oneWayGapWidth: 5, oneWayGeometry: geometry }));
    expect(style.pattern).toBe("chevron");
    expect(style.color).toBe(0xaaa);
    expect(style.gapWidth).toBe(5);
    expect(style.size).toBe(30);
    expect(style.thickness).toBe(8);
  });

  it("reads the arrow's length as size, plus its own head width and thickness (GitHub issue #993)", () => {
    const style = buildOneWayStyle(baseSettings({ oneWayPattern: "arrow", oneWayGeometry: geometry }));
    expect(style.size).toBe(40);
    expect(style.headWidth).toBe(9);
    expect(style.thickness).toBe(6);
  });

  it("mirrors floorColor as the gap color, independent of oneWayColor", () => {
    const style = buildOneWayStyle(baseSettings({ floorColor: 0xdead00, oneWayColor: 0xbeef00 }));
    expect(style.gapColor).toBe(0xdead00);
  });

  it("passes the triangle's size through unchanged — already in world-space px (GitHub issue #681)", () => {
    const style = buildOneWayStyle(baseSettings({ oneWayPattern: "triangle", oneWayGeometry: geometry }));
    expect(style.size).toBe(20);
  });

  it("derives a square cap for a miter join, round for round", () => {
    expect(buildOneWayStyle(baseSettings({ oneWayJoin: "miter" })).cap).toBe("square");
    expect(buildOneWayStyle(baseSettings({ oneWayJoin: "round" })).cap).toBe("round");
  });
});

describe("buildTeleportLineStyle", () => {
  it("maps line-pattern settings straight through", () => {
    const style = buildTeleportLineStyle(baseSettings({
      startOpening: { mode: "none", pattern: "triangle", color: 0, geometry: { triangle: { size: 12 }, chevron: { size: 12, thickness: 4 }, arrow: { length: 12, headWidth: 3, thickness: 4 } }, gapWidth: 3, join: "round" }, finishOpening: { mode: "none", pattern: "triangle", color: 0, geometry: { triangle: { size: 12 }, chevron: { size: 12, thickness: 4 }, arrow: { length: 12, headWidth: 3, thickness: 4 } }, gapWidth: 3, join: "round" },
      teleportMarker: { sizeAdaptation: 0, cornerStyle: "round", shape: "star", size: 0.4, fillColor: 0x111, borderColor: 0x112, borderWidth: 5, gapWidth: 6 },
      teleportConnectorColor: 0x222,
      teleportConnectorWidth: 7,
      teleportConnectorStyle: "orthogonal",
      teleportArrowMode: "periodic",
      teleportArrowPeriod: 8,
      teleportArrowSize: 11,
      teleportConnectorGapWidth: 9,
    }), 0x999);
    expect(style).toEqual({
      shape: "star", cornerStyle: "round", size: 0.4, sizeAdaptation: 0, edgeColor: 0x111, edgeBorderColor: 0x112, borderWidth: 5, edgeGapWidth: 6,
      connectorColor: 0x222, connectorWidth: 7, connectorStyle: "orthogonal", connectorCornerStyle: "round", curveDirection: "inward", curveStrength: 0.25,
      arrowMode: "periodic", arrowPeriod: 8, arrowSize: 11, connectorGapWidth: 9, floorColor: 0x999,
      floorBadge: { shape: "circle", cornerStyle: "round", gapWidth: 3, labelType: "arabic", size: 0.16, sizeAdaptation: 0, fillColor: 0x123456, borderColor: 0x123456, borderWidth: 3, textColor: 0x123456, textFont: { family: "", weight: 700 }, textSize: 12, textMargin: 1 },
    });
  });

  it("passes explicit curved connector settings through the shared renderer style", () => {
    const style = buildTeleportLineStyle(baseSettings({
      teleportConnectorStyle: "curved",
      teleportCurveDirection: "outward",
      teleportCurveStrength: 0.6,
    }), 0x999);
    expect(style).toMatchObject({ connectorStyle: "curved", curveDirection: "outward", curveStrength: 0.6 });
  });
});

describe("buildMarkerStyle", () => {
  it("spreads MarkerSettings straight through and sets gapColor to the given floorColor", () => {
    const settings = { shape: "star" as const, cornerStyle: "round" as const, fillColor: 0x111, borderColor: 0x222, borderWidth: 4, gapWidth: 3, size: 0.5, text: "S", sizeAdaptation: 0 };
    const style = buildMarkerStyle(settings, 0xdead00);
    expect(style).toEqual({ ...settings, gapColor: 0xdead00 });
  });

  it("gapColor tracks floorColor independently of the marker's own fillColor/borderColor", () => {
    const settings = { shape: "circle" as const, cornerStyle: "miter" as const, fillColor: 0xaaa, borderColor: 0xbbb, borderWidth: 0, gapWidth: 0, size: 0.225, text: "", sizeAdaptation: 0 };
    expect(buildMarkerStyle(settings, 0x111).gapColor).toBe(0x111);
    expect(buildMarkerStyle(settings, 0x222).gapColor).toBe(0x222);
  });
});

describe("buildEffectiveSplitNodeColors", () => {
  it("an untouched (empty) splitNodeColors falls back to splitSlotColor's own default palette — GitHub issue: colors mismatched panel vs. canvas until first edit", () => {
    const result = buildEffectiveSplitNodeColors([], 2);
    expect(result).toEqual([splitSlotColor(0, canvas.node.splitSlots), splitSlotColor(1, canvas.node.splitSlots)]);
  });

  it("a user-set slot overrides the default, untouched slots still fall back", () => {
    const result = buildEffectiveSplitNodeColors([0xabcdef], 3);
    expect(result).toEqual([0xabcdef, splitSlotColor(1, canvas.node.splitSlots), splitSlotColor(2, canvas.node.splitSlots)]);
  });

  it("returns at least splitNodeColors.length entries even when maxSplit is smaller (e.g. after a maze regenerate shrinks the point)", () => {
    const result = buildEffectiveSplitNodeColors([0x111, 0x222, 0x333], 1);
    expect(result).toEqual([0x111, 0x222, 0x333]);
  });
});

describe("resolveEffectiveEndpoints", () => {
  const nodes: NodeDto[] = [
    { id: 1, x: 0, y: 0, i: 0 },
    { id: 2, x: 1, y: 0, i: 0 },
    { id: 3, x: 2, y: 0, i: 0 },
  ];

  it("falls back to state.start/finish when post-edit was never confirmed", () => {
    expect(resolveEffectiveEndpoints({ nodes, start: 1, finish: 2, postEditMeta: null, postEditDraftSplitPoints: {} }))
      .toEqual({ start: 1, finish: 2 });
  });

  it("uses postEditMeta's endpoints once post-edit has confirmed, ignoring the stale generated start/finish — GitHub issue #303", () => {
    expect(resolveEffectiveEndpoints({
      nodes,
      start: 1,
      finish: 2,
      postEditMeta: { start: nodeEndpoint(3), finish: nodeEndpoint(2) },
      postEditDraftSplitPoints: {},
    })).toEqual({ start: 3, finish: 2 });
  });

  it("resolves a null postEditMeta endpoint (cleared marker) to null even though state.start/finish still holds the generated id", () => {
    expect(resolveEffectiveEndpoints({
      nodes,
      start: 1,
      finish: 2,
      postEditMeta: { start: null, finish: nodeEndpoint(2) },
      postEditDraftSplitPoints: {},
    })).toEqual({ start: null, finish: 2 });
  });

  it("resolves a split-endpoint start to its confirmed slot node, not the point's original node", () => {
    const splitNodes: NodeDto[] = [
      { id: 1, x: 0, y: 0, i: 0 },
      { id: 4, x: 0, y: 0, i: 1 }, // confirmed slot 7 at the same point
      { id: 2, x: 1, y: 0, i: 0 },
    ];
    expect(resolveEffectiveEndpoints({
      nodes: splitNodes,
      start: 1,
      finish: 2,
      postEditMeta: { start: splitEndpoint([0, 0], 7), finish: nodeEndpoint(2) },
      postEditDraftSplitPoints: { "0,0": [7] },
    })).toEqual({ start: 4, finish: 2 });
  });

  it("resolves an unconfirmed split-endpoint start to null rather than falling back to the stale generated id", () => {
    expect(resolveEffectiveEndpoints({
      nodes,
      start: 1,
      finish: 2,
      postEditMeta: { start: splitEndpoint([0, 0], 7), finish: nodeEndpoint(2) },
      postEditDraftSplitPoints: { "0,0": [7] },
    })).toEqual({ start: null, finish: 2 });
  });
});

describe("VectorByWallsRenderer", () => {
  it("uses the active floor's tessellation config for rendered geometry", () => {
    const secondFloorCfg = fieldOf("square", { shape: "rect", cols: 9, rows: 2 });
    currentState = baseState({
      floors: [{ id: "floor_1", title: "Floor 1" }, { id: "floor_2", title: "Floor 2" }],
      activeFloorId: "floor_2",
      activeFieldConfig: secondFloorCfg,
      floorFields: {
        floor_1: { fieldConfig: stableCfg },
        floor_2: { fieldConfig: secondFloorCfg },
      },
    });

    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    const floor = (renderer as unknown as { floor: { renderers: { render: ReturnType<typeof vi.fn> }[] } }).floor.renderers[0];

    expect(floor.render).toHaveBeenCalledWith(expect.anything(), secondFloorCfg);
  });

  it("stacks the external-passage pointers above the walls, which are created lazily after them", () => {
    currentState = baseState();
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    const { ink, wallsContainer, openingsContainer } = renderer as unknown as {
      ink: { addChild: ReturnType<typeof vi.fn> };
      wallsContainer: unknown;
      openingsContainer: unknown;
    };
    const order = ink.addChild.mock.calls.map(([child]) => child);
    expect(order.indexOf(openingsContainer)).toBeGreaterThan(order.indexOf(wallsContainer));
    expect(order.indexOf(wallsContainer)).toBeGreaterThanOrEqual(0);
  });

  it("draws the cells of a zone with that zone's own settings (GitHub issue #1040)", () => {
    const nodes: NodeDto[] = [
      { id: 10, x: 0, y: 0, i: 0 },
      { id: 11, x: 2, y: -1, i: 0 },
    ];
    currentState = baseState({
      nodes,
      zones: [{ id: 1, name: "Z1", kind: "manual", cells: [[0, 0, 0]] }],
      exportZoneOverrides: [{ id: 1, mode: "walls", zoneIds: [1], groupIds: [], params: { floorColor: 0x123456 } }],
    });
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    const [global, zoned] = (renderer as unknown as { floor: { renderers: { render: ReturnType<typeof vi.fn> }[] } }).floor.renderers;
    expect(global.render).toHaveBeenCalledWith({ cells: [[2, -1]], color: baseSettings().floorColor, alpha: 1 }, stableCfg);
    expect(zoned.render).toHaveBeenCalledWith({ cells: [[0, 0]], color: 0x123456, alpha: 1 }, stableCfg);
  });

  it("hides the background and the grid together with the floor", () => {
    const nodes: NodeDto[] = [{ id: 10, x: 0, y: 0, i: 0 }];
    currentState = baseState({ nodes, vectorByWallsSettings: baseSettings({ showFloor: false, showGrid: true }) });
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    const layer = (renderer as unknown as { backgroundGrid: { backgroundContainer: { visible: boolean }; gridContainer: { visible: boolean } } }).backgroundGrid;
    expect(layer.backgroundContainer.visible).toBe(false);
    expect(layer.gridContainer.visible).toBe(false);
  });

  it("fills no floor cells when the floor is hidden", () => {
    const nodes: NodeDto[] = [
      { id: 10, x: 0, y: 0, i: 0 },
      { id: 11, x: 2, y: -1, i: 0 },
    ];
    currentState = baseState({ nodes, vectorByWallsSettings: baseSettings({ showFloor: false }) });
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    const [floor] = (renderer as unknown as { floor: { renderers: { render: ReturnType<typeof vi.fn> }[] } }).floor.renderers;
    expect(floor.render).toHaveBeenCalledWith({ cells: [], color: baseSettings().floorColor, alpha: 1 }, stableCfg);
  });

  it("keeps the original background grid separate from the optional inner grid", () => {
    const nodes: NodeDto[] = [
      { id: 10, x: 0, y: 0, i: 0 },
      { id: 11, x: 2, y: -1, i: 0 },
    ];
    currentState = baseState({ nodes });
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    const asAny = renderer as unknown as {
      backgroundGrid: InstanceType<typeof BackgroundGridLayer>;
      innerGrids: { renderers: { render: ReturnType<typeof vi.fn> }[] };
    };
    const backgroundGrid = asAny.backgroundGrid;
    const background = (backgroundGrid as unknown as { grid: { render: ReturnType<typeof vi.fn> } }).grid;

    expect(background.render).toHaveBeenCalledWith(
      { viewport: { x: 0, y: 0, w: 0, h: 0, scale: 1 }, color: baseSettings().gridColor },
      stableCfg,
    );
    expect(asAny.innerGrids.renderers).toEqual([]);

    currentState = baseState({ nodes, vectorByWallsSettings: baseSettings({ showInnerGrid: true, innerGridColor: 0xabcdef }) });
    const innerRenderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    const innerGrid = (innerRenderer as unknown as { innerGrids: { renderers: { render: ReturnType<typeof vi.fn> }[] } }).innerGrids.renderers[0];
    expect(innerGrid.render).toHaveBeenCalledWith(
      { viewport: { x: 0, y: 0, w: 0, h: 0, scale: 1 }, color: 0xabcdef },
      stableCfg,
      [[0, 0], [2, -1]],
    );
  });

  it("prepareForExport makes the background grid draw every viewport change at once", () => {
    currentState = baseState();
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    const grid = (renderer as unknown as { backgroundGrid: { grid: { setDeferRebuilds: ReturnType<typeof vi.fn> } } }).backgroundGrid.grid;
    expect(grid.setDeferRebuilds).not.toHaveBeenCalled();
    renderer.prepareForExport();
    expect(grid.setDeferRebuilds).toHaveBeenCalledWith(false);
  });

  it("getRequiredExportMargin returns zero margin when this maze has no nodes (nothing drawn)", () => {
    currentState = baseState();
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    expect(renderer.getRequiredExportMargin()).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
  });

  it("getRequiredExportMargin reads the actual drawn content's pixel bounds, not a settings-derived approximation (GitHub issue #324 follow-up)", () => {
    // TILE_SIZE=40, 3x3 grid — exactCellBounds for this grid is minX=0,minY=-120,maxX=120,maxY=0
    // (verified directly against the tessellation's own cell-polygon math).
    const nodes: NodeDto[] = [];
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) nodes.push({ id: y * 3 + x, x, y, i: 0 });
    currentState = baseState({ nodes, activeFieldConfig: fieldOf("square", { shape: "rect", cols: 3, rows: 3 }) });
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);

    const asAny = renderer as unknown as {
      floorContainer: { getLocalBounds: () => FakeBounds };
      closedCellsContainer: { getLocalBounds: () => FakeBounds };
      wallsContainer: { getLocalBounds: () => FakeBounds };
      splitJunctionContainer: { getLocalBounds: () => FakeBounds };
      teleportContainer: { getLocalBounds: () => FakeBounds };
      markersContainer: { getLocalBounds: () => FakeBounds };
    };
    // Simulate a start marker's own bulge drawn past the floor fill's own bbox on the left edge
    // only (screen minX) — every other container stays at the plain cell-polygon bbox, the marker
    // pokes 15px past it on the left alone.
    asAny.floorContainer.getLocalBounds = () => makeBounds(0, -120, 120, 0);
    asAny.closedCellsContainer.getLocalBounds = () => makeEmptyBounds();
    asAny.wallsContainer.getLocalBounds = () => makeEmptyBounds();
    asAny.splitJunctionContainer.getLocalBounds = () => makeEmptyBounds();
    asAny.teleportContainer.getLocalBounds = () => makeEmptyBounds();
    asAny.markersContainer.getLocalBounds = () => makeBounds(-15, -120, 120, 0);

    const margin = renderer.getRequiredExportMargin();
    expect(margin).toEqual({ left: 15, right: 0, top: 0, bottom: 0 });
  });

  it("includes glue tabs in the export margin (GitHub issue #1109)", () => {
    const nodes: NodeDto[] = [];
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) nodes.push({ id: y * 3 + x, x, y, i: 0 });
    currentState = baseState({ nodes, activeFieldConfig: fieldOf("square", { shape: "rect", cols: 3, rows: 3 }) });
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    const asAny = renderer as unknown as {
      floorContainer: { getLocalBounds: () => FakeBounds };
      backgroundGrid: { glueTabs: { getLocalBounds: () => FakeBounds } };
    };
    asAny.floorContainer.getLocalBounds = () => makeBounds(0, -120, 120, 0);
    asAny.backgroundGrid.glueTabs.getLocalBounds = () => makeBounds(0, -150, 120, 0);

    expect(renderer.getRequiredExportMargin()).toEqual({ left: 0, right: 0, top: 30, bottom: 0 });
  });
  it("answers a repeated margin query from the memo and redraws only after an input changes", () => {
    const nodes: NodeDto[] = [{ id: 0, x: 0, y: 0, i: 0 }];
    currentState = baseState({ nodes });
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    const renderAll = vi.spyOn(renderer as unknown as { renderAll: () => void }, "renderAll");

    renderer.getRequiredExportMargin();
    renderer.getRequiredExportMargin();
    expect(renderAll).not.toHaveBeenCalled();

    currentState = baseState({ nodes: [...nodes] });
    renderer.getRequiredExportMargin();
    expect(renderAll).toHaveBeenCalledTimes(1);
    renderer.getRequiredExportMargin();
    expect(renderAll).toHaveBeenCalledTimes(1);
  });

  it("a backdrop-only renderer draws the backdrop and never builds the floor content", () => {
    currentState = baseState({ nodes: [{ id: 0, x: 0, y: 0, i: 0 }] });
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never, undefined, undefined, { backdropOnly: true });
    const floor = (renderer as unknown as { floor: { renderers: { render: ReturnType<typeof vi.fn> }[] } }).floor;
    const backgroundGrid = (renderer as unknown as { backgroundGrid: { render: () => void } }).backgroundGrid;
    const gridRender = vi.spyOn(backgroundGrid, "render");
    (renderer as unknown as { renderAll: (s: unknown) => void }).renderAll(currentState);
    expect(gridRender).toHaveBeenCalled();
    for (const r of floor.renderers) expect(r.render).not.toHaveBeenCalled();
  });

  it("getBackgroundColor resolves to the mode's own configurable background", () => {
    currentState = baseState({ vectorByWallsSettings: baseSettings({ background: 0xabcdef }) });
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    expect(renderer.getBackgroundColor()).toBe(0xabcdef);
  });

  it("passes allowOutOfField to buildTeleportEdges as the negation of teleportAvoidFieldExit", () => {
    currentState = baseState({ vectorByWallsSettings: baseSettings({ teleportAvoidFieldExit: true }) });
    new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    expect(buildTeleportEdges).toHaveBeenLastCalledWith(
      expect.any(Map), expect.any(Array), stableCfg,
      expect.any(Object),
      expect.objectContaining({ allowOutOfField: false }),
    );

    vi.mocked(buildTeleportEdges).mockClear();
    currentState = baseState({ vectorByWallsSettings: baseSettings({ teleportAvoidFieldExit: false }) });
    new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    expect(buildTeleportEdges).toHaveBeenLastCalledWith(
      expect.any(Map), expect.any(Array), stableCfg,
      expect.any(Object),
      expect.objectContaining({ allowOutOfField: true }),
    );
  });

  it("redraws only the navigation layer for a dragged navigation size and restores the committed one afterwards (GitHub issue #1140)", () => {
    currentState = baseState({ navigationSizeDraft: null, pngExportSettings: { cuts: [] } });
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    const emit = vi.mocked(useMazeStore.subscribe).mock.calls.at(-1)![0] as (state: unknown) => void;
    const internals = renderer as unknown as { navigation: { render: (data: { style: { size: number } }) => void }; floor: { renderers: { render: ReturnType<typeof vi.fn> }[] } };
    const navigationRender = vi.spyOn(internals.navigation, "render");
    const floorRender = internals.floor.renderers[0].render;
    floorRender.mockClear();

    currentState = { ...currentState, navigationSizeDraft: { mode: "vector_by_corridors", size: 9 } } as typeof currentState;
    emit(currentState);
    expect(navigationRender).not.toHaveBeenCalled();

    currentState = { ...currentState, navigationSizeDraft: { mode: "vector_by_walls", size: 21 } } as typeof currentState;
    emit(currentState);
    expect(navigationRender).toHaveBeenCalledTimes(1);
    expect(navigationRender.mock.calls[0][0].style.size).toBe(21);
    expect(floorRender).not.toHaveBeenCalled();

    currentState = { ...currentState, navigationSizeDraft: null } as typeof currentState;
    emit(currentState);
    expect(navigationRender).toHaveBeenCalledTimes(2);
    expect(navigationRender.mock.calls[1][0].style.size).toBe(DEFAULT_NAVIGATION_SETTINGS.size);
    expect(floorRender).not.toHaveBeenCalled();
  });

  it("leaves the navigation layer as it was while a teleport connector is dragged and redraws it once on release (GitHub issue #1149)", () => {
    currentState = baseState({ teleportConnectorDragging: false, pngExportSettings: { cuts: [] } });
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    const emit = vi.mocked(useMazeStore.subscribe).mock.calls.at(-1)![0] as (state: unknown) => void;
    const internals = renderer as unknown as { navigation: { render: (data: unknown) => void }; floor: { renderers: { render: ReturnType<typeof vi.fn> }[] } };
    const navigationRender = vi.spyOn(internals.navigation, "render");
    const floorRender = internals.floor.renderers[0].render;
    floorRender.mockClear();

    currentState = { ...currentState, teleportConnectorDragging: true } as typeof currentState;
    emit(currentState);
    expect(floorRender).not.toHaveBeenCalled();

    for (let step = 0; step < 3; step++) {
      currentState = { ...currentState, vectorByWallsSettings: { ...(currentState.vectorByWallsSettings as object) } } as typeof currentState;
      emit(currentState);
    }
    expect(floorRender).toHaveBeenCalledTimes(3);
    expect(navigationRender).not.toHaveBeenCalled();

    currentState = { ...currentState, teleportConnectorDragging: false } as typeof currentState;
    emit(currentState);
    expect(navigationRender).toHaveBeenCalledTimes(1);

    currentState = { ...currentState, teleportConnectorDragging: false } as typeof currentState;
    emit(currentState);
    expect(navigationRender).toHaveBeenCalledTimes(1);
  });

  it("wires cross-floor teleport badges and vertical-passage markers as always-on click-to-switch-floor (GitHub issue #478)", () => {
    currentState = baseState();
    const renderer = new VectorByWallsRenderer({ addChild: vi.fn() } as never);
    const teleports = (renderer as unknown as { teleports: { renderers: { render: ReturnType<typeof vi.fn> }[] } }).teleports.renderers[0];
    const verticalConnections = (renderer as unknown as { verticalConnections: { renderers: { render: ReturnType<typeof vi.fn> }[] } }).verticalConnections.renderers[0];
    expect(teleports.render).toHaveBeenCalledWith(expect.objectContaining({ floorNavigable: true }));
    expect(verticalConnections.render).toHaveBeenCalledWith(expect.objectContaining({ interactive: true }));
  });
});
