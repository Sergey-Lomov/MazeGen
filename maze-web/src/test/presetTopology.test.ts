import { describe, it, expect, vi, beforeEach } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { initialTopologyState } from "../store/slices/topologySlice";
import { clearTopologyInfoMemo, floorTopologyInfo } from "../store/topologyInfo";
import { getFieldPresetCreases, getFieldPresetTopology } from "../wasm/mazeService";
import { tessellationConfigOf } from "../fieldConfig";
import { presetCreasesOf, presetTopologyOf } from "../store/presetTopology";
import { fieldOf } from "./fieldConfigFixtures";
import { resolveMazeArea } from "../composition/mazeArea";
import { cellBounds } from "../domain/tessellationGeometry";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import { baseStoreState, TEST_FLOOR_ID } from "./storeTestHelpers";
import { setCompositionPlacementMargin } from "../pixi/imageExport/compositionPlacement";
import { NO_MARGIN } from "../pixi/imageExport/exportContent";
import { mazeAreaOverlapWarnings } from "../pixi/imageExport/mazeAreaOverlap";
import { fakeTessellationShapes } from "./tessellationShapesFake";

vi.mock("../wasm/mazeService", async (importActual) => {
  const actual = await importActual<typeof import("../wasm/mazeService")>();
  return {
    getFieldPreset: actual.getFieldPreset,
    getFieldPresetTopology: actual.getFieldPresetTopology,
    getFieldPresetCreases: actual.getFieldPresetCreases,
    getFieldCapabilities: actual.getFieldCapabilities,
    translateFieldCells: actual.translateFieldCells,
    reflectFieldCells: actual.reflectFieldCells,
    getTopologyInfo: actual.getTopologyInfo,
    editTopology: actual.editTopology,
    TopologyError: actual.TopologyError,
    getTessellationShapes: vi.fn((config: Parameters<typeof fakeTessellationShapes>[0]) => fakeTessellationShapes(config)),
    generateMaze: vi.fn(),
    computeAnalytics: vi.fn(),
    getAvailableChecks: vi.fn(() => []),
    getAvailableStrategies: vi.fn(() => []),
    getGeometrySnapshot: actual.getGeometrySnapshot,
    getCellAt: actual.getCellAt,
    getCellsInRegion: actual.getCellsInRegion,
  };
});
vi.mock("../wasm/wasmLoader", async (importActual) => ({
  ...(await importActual<typeof import("../wasm/wasmLoader")>()),
  initWasm: vi.fn(() => Promise.resolve()),
}));

// Runs against the real `maze-core` module loaded by `setup.ts`.
const square = tessellationConfigOf("square");

beforeEach(() => {
  clearTopologyInfoMemo();
  useMazeStore.setState({ ...baseStoreState(), ...initialTopologyState, floorTopology: {} });
});

const get = () => useMazeStore.getState();
const topologyOf = () => get().floorTopology[TEST_FLOOR_ID];

describe("topology presets over wasm", () => {
  it("the box defines seven groups of folds; a shape-only preset defines none", () => {
    const box = getFieldPresetTopology(square, "box", { width: 3, height: 3, depth: 3, net: 0, mode: 0 });
    expect(box?.fingerprint).toBe("square{}");
    expect(box?.folds).toHaveLength(21);
    expect(box?.groups).toHaveLength(7);
    expect(getFieldPresetTopology(square, "rect", { cols: 3, rows: 2 })).toBeNull();
  });
});

describe("polyhedron topology presets over wasm", () => {
  const tri = tessellationConfigOf("tri");

  it.each([
    ["tetrahedron", 6, 3],
    ["octahedron", 12, 5],
    ["icosahedron", 30, 11],
  ])("the %s net glues the %i edges it does not join, by faces glues all", (shape, edges, netGroups) => {
    const folds = (mode: number) => getFieldPresetTopology(tri, shape, { side: 2, net: 0, mode });
    expect(folds(0)?.groups).toHaveLength(netGroups);
    expect(folds(1)?.groups).toHaveLength(edges);
    expect(folds(1)?.folds).toHaveLength(2 * edges);
  });
});

describe("a floor on a topology preset", () => {
  it("takes the box's gluings with the shape and drops them on another shape", () => {
    get().setSelectedShape("box");
    expect(get().floorFields[TEST_FLOOR_ID].fieldConfig.shape).toMatchObject({ shape: "box" });
    expect(topologyOf()?.groups).toHaveLength(7);

    get().setSelectedShape("rect");
    expect(topologyOf()).toBeUndefined();
  });

  it("every fold of the box is active on its field", () => {
    get().setSelectedShape("box");
    const info = floorTopologyInfo(get(), TEST_FLOOR_ID);
    if (!info.ok) throw new Error(info.error);
    expect(info.info.activity.length).toBeGreaterThan(0);
    expect(info.info.activity.every((a) => a.state === "active")).toBe(true);
  });

  it("follows the size parameters", () => {
    get().setFieldConfig(fieldOf("square", { shape: "box", width: 2, height: 2, depth: 2, net: 0, mode: 0 }));
    expect(topologyOf()?.folds).toHaveLength(14);
    get().setFieldConfig(fieldOf("square", { shape: "box", width: 5, height: 5, depth: 5, net: 0, mode: 0 }));
    expect(topologyOf()?.folds).toHaveLength(35);
    expect(get().floorFields[TEST_FLOOR_ID].selectedShape).toBe("box");
  });

  it("by-faces mode has twelve gluings for either net; a zero mode/net is a valid value", () => {
    for (const net of [0, 1] as const) {
      const cfg = fieldOf("square", { shape: "box", width: 2, height: 3, depth: 4, net, mode: 1 });
      expect(presetTopologyOf(cfg)?.groups).toHaveLength(12);
      expect(presetTopologyOf(fieldOf("square", { shape: "box", width: 2, height: 3, depth: 4, net, mode: 0 }))?.groups).toHaveLength(7);
    }
  });

  it("keeps the gluings when the field becomes custom and drops them when it returns to a shape", () => {
    get().setSelectedShape("box");
    const box = topologyOf();
    get().setFieldEditMode("custom");
    expect(topologyOf()).toBe(box);

    get().setSelectedShape("rect");
    get().setFieldEditMode("default");
    expect(topologyOf()).toBeUndefined();
  });

  it("returns to the box's gluings from a custom field", () => {
    get().setSelectedShape("box");
    get().setFieldEditMode("custom");
    get().setFieldEditMode("default");
    expect(topologyOf()?.groups).toHaveLength(7);
  });
});

describe("presetTopologyOf", () => {
  it("is undefined for a custom field and for a size below the minimum", () => {
    expect(presetTopologyOf(fieldOf("square", { shape: "custom", points: [[0, 0]] }))).toBeUndefined();
    expect(presetTopologyOf(fieldOf("square", { shape: "box", width: 0, height: 0, depth: 0, net: 0, mode: 0 }))).toBeUndefined();
  });

  it("is undefined for a size core refuses as too large", () => {
    expect(presetTopologyOf(fieldOf("square", { shape: "box", width: 409, height: 409, depth: 409, net: 0, mode: 0 }))).toBeUndefined();
  });

  it("shares one object between calls for the same shape", () => {
    const cfg = fieldOf("square", { shape: "box", width: 4, height: 4, depth: 4, net: 0, mode: 0 });
    expect(presetTopologyOf(cfg)).toBe(presetTopologyOf(cfg));
  });
});

describe("crease presets over wasm", () => {
  const tri = tessellationConfigOf("tri");

  it("a net joins five box edges, the by-faces modes and shape-only presets have none", () => {
    const box = (net: number, mode: number) => getFieldPresetCreases(square, "box", { width: 3, height: 3, depth: 3, net, mode });
    expect(box(0, 0)).toHaveLength(5);
    expect(box(1, 0)).toHaveLength(5);
    expect(box(1, 1)).toHaveLength(0);
    expect(getFieldPresetCreases(square, "rect", { cols: 3, rows: 2 })).toHaveLength(0);
  });

  it.each([
    ["tetrahedron", 3],
    ["octahedron", 7],
    ["icosahedron", 19],
  ])("the %s net has %i creases", (shape, count) => {
    expect(getFieldPresetCreases(tri, shape, { side: 2, net: 0, mode: 0 })).toHaveLength(count);
    expect(getFieldPresetCreases(tri, shape, { side: 2, net: 0, mode: 1 })).toHaveLength(0);
  });
});

describe("a floor on a crease preset", () => {
  const creasesOf = () => get().floorCreases[TEST_FLOOR_ID];

  it("takes the shape's creases with the shape and drops them on another shape", () => {
    get().setSelectedShape("box");
    expect(creasesOf()).toHaveLength(5);
    expect(creasesOf().map((c) => c.id)).toEqual([0, 1, 2, 3, 4]);
    get().setSelectedShape("rect");
    expect(creasesOf()).toBeUndefined();
  });

  it("follows the parameters and keeps the creases when the field becomes custom", () => {
    get().setFieldConfig(fieldOf("square", { shape: "box", width: 2, height: 2, depth: 2, net: 0, mode: 1 }));
    expect(creasesOf()).toBeUndefined();
    get().setFieldConfig(fieldOf("square", { shape: "box", width: 2, height: 2, depth: 2, net: 0, mode: 0 }));
    const creases = creasesOf();
    expect(creases).toHaveLength(5);
    get().setFieldEditMode("custom");
    expect(creasesOf()).toBe(creases);
  });

  it("presetCreasesOf is undefined for a custom field", () => {
    expect(presetCreasesOf(fieldOf("square", { shape: "custom", points: [[0, 0]] }))).toBeUndefined();
  });
});

describe("compact arrangement of the areas of a composition (GitHub issue #1122)", () => {
  /** The cells' box of an area on the canvas, as the scene's frame box is for an area with no margin. */
  const boxOf = (element: { data: unknown }) => {
    const data = element.data as { offset: { x: number; y: number } } & Parameters<typeof resolveMazeArea>[1];
    const area = resolveMazeArea(get(), data);
    if (!area.ok) return null;
    const box = cellBounds(area.cells, area.cfg);
    return { minX: box.minX + data.offset.x, maxX: box.maxX + data.offset.x, minY: box.minY + data.offset.y, maxY: box.maxY + data.offset.y };
  };
  const areaCount = () => get().compositions[0].elements.filter((e) => e.type === "maze_area").length;
  const addAreas = (areas: (number | null)[]) => {
    for (const area of areas) get().addCompositionElement("maze_area", { data: { floorId: TEST_FLOOR_ID, area, offset: { x: 0, y: 0 } }, name: "a" });
  };
  const apart = (boxes: NonNullable<ReturnType<typeof boxOf>>[]) => {
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) expect(Math.max(b.minX - a.maxX, a.minX - b.maxX, b.minY - a.maxY, a.minY - b.maxY)).toBeGreaterThan(0);
    }
  };

  it("arranges the faces of a by-faces box without overlap and adds nothing", () => {
    get().setFieldConfig(fieldOf("square", { shape: "box", width: 2, height: 2, depth: 2, net: 0, mode: 1 }));
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false });
    addAreas([0, 1, 2, 3, 4, 5]);
    const before = areaCount();
    get().compactCompositionFaces({ aspect: 1 }, boxOf);
    const areas = get().compositions[0].elements.filter((e) => e.type === "maze_area");
    expect(areas).toHaveLength(before);
    apart(areas.map((e) => boxOf(e)!));
  });

  it("arranges areas of any shape by their frames", () => {
    get().setFieldConfig(fieldOf("square", { shape: "rect", cols: 3, rows: 3 }));
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false });
    addAreas([null, null, null]);
    get().compactCompositionFaces({ aspect: 1 }, boxOf);
    apart(get().compositions[0].elements.filter((e) => e.type === "maze_area").map((e) => boxOf(e)!));
  });

  it("gives interlocked triangles a radius backdrop of half a cell and keeps rectangles on frames", () => {
    get().setFieldConfig(fieldOf("tri", { shape: "tetrahedron", side: 2, net: 0, mode: 1 }));
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false });
    addAreas([0, 1, 2, 3]);
    get().compactCompositionFaces({ aspect: 1 }, boxOf);
    const radii = () => get().compositions[0].elements.filter((e) => e.type === "maze_area").map((e) => (e.data as { backdropRadius?: number }).backdropRadius);
    expect(radii()).toEqual([0.5, 0.5, 0.5, 0.5]);
    get().setFieldConfig(fieldOf("square", { shape: "rect", cols: 3, rows: 3 }));
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false });
    addAreas([null, null]);
    get().compactCompositionFaces({ aspect: 1 }, boxOf);
    expect(radii()).toEqual([undefined, undefined]);
  });

  it("warns about maze areas whose painted regions overlap, by the backdrop mode", () => {
    setCompositionPlacementMargin(() => NO_MARGIN);
    try {
      get().setFieldConfig(fieldOf("square", { shape: "rect", cols: 3, rows: 3 }));
      useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false });
      const resolved = resolveMazeArea(get(), { floorId: TEST_FLOOR_ID, area: null });
      if (!resolved.ok) throw new Error("floor");
      const width = cellBounds(resolved.cells, resolved.cfg).maxX - cellBounds(resolved.cells, resolved.cfg).minX;
      const add = (shift: number, radius?: number) => get().addCompositionElement("maze_area", {
        data: {
          floorId: TEST_FLOOR_ID, area: null, offset: { x: shift * width, y: 0 },
          frame: { width: 5 * width, height: 5 * width }, ...(radius !== undefined && { backdropRadius: radius }),
        },
        name: "a",
      });
      const overlaps = () => mazeAreaOverlapWarnings(get()).filter((w) => w.message.includes("overlaps")).length;
      const reset = () => useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false });
      // Wide frames overlap, so a frame backdrop warns while a radius backdrop paints only around the cells.
      add(0);
      add(2);
      expect(overlaps()).toBe(1);
      reset();
      add(0, 0);
      add(2, 0);
      expect(overlaps()).toBe(0);
      reset();
      add(0, 0.5);
      add(2, 0.5);
      expect(overlaps()).toBe(0);
      reset();
      add(0, 0.5);
      add(1.2, 0.5);
      expect(overlaps()).toBe(1);
    } finally {
      setCompositionPlacementMargin(null);
    }
  });

  it("centres the arrangement on the target's centre and shapes it to the target's aspect", () => {
    get().setFieldConfig(fieldOf("square", { shape: "rect", cols: 3, rows: 3 }));
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false });
    addAreas([null, null, null, null]);
    const union = () => {
      const boxes = get().compositions[0].elements.filter((e) => e.type === "maze_area").map((e) => boxOf(e)!);
      return { minX: Math.min(...boxes.map((b) => b.minX)), maxX: Math.max(...boxes.map((b) => b.maxX)), minY: Math.min(...boxes.map((b) => b.minY)), maxY: Math.max(...boxes.map((b) => b.maxY)) };
    };
    get().compactCompositionFaces({ aspect: 4, centre: { x: 0, y: 0 } }, boxOf);
    const wide = union();
    expect((wide.minX + wide.maxX) / 2).toBeCloseTo(0, 5);
    expect((wide.minY + wide.maxY) / 2).toBeCloseTo(0, 5);
    expect((wide.maxX - wide.minX) / (wide.maxY - wide.minY)).toBeGreaterThan(2.5);
    get().compactCompositionFaces({ aspect: 0.25, centre: { x: 0, y: 0 } }, boxOf);
    const tall = union();
    expect((tall.maxX - tall.minX) / (tall.maxY - tall.minY)).toBeLessThan(0.4);
  });

  it("is refused while auto compositions are on", () => {
    get().setFieldConfig(fieldOf("square", { shape: "rect", cols: 3, rows: 3 }));
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, autoCompositions: false });
    addAreas([null, null]);
    useMazeStore.setState({ autoCompositions: true });
    const before = JSON.stringify(get().compositions);
    get().compactCompositionFaces({ aspect: 1 }, boxOf);
    expect(JSON.stringify(get().compositions)).toBe(before);
  });
});
