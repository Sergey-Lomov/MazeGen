import { describe, expect, it } from "vitest";
import { fieldOf } from "./fieldConfigFixtures";
import {
  anchorPoint, gridOriginOf, readCompositionGrid, resolveGridOrigin, snapFrameShift, snapPoint, DEFAULT_COMPOSITION_GRID, type CompositionGrid, type SnapKind,
} from "../composition/compositionGrid";

const { getCellCenter, cellBounds } = await import("../domain/tessellationGeometry");

const cfg = fieldOf("square", { shape: "rect", cols: 4, rows: 4 });
const zero = { x: 0, y: 0 };
const ALL: SnapKind[] = ["cell_center", "node", "side_center"];

describe("composition grid origin (GitHub issue #1104)", () => {
  const sources = { sheet: { minX: 10, minY: 20, maxX: 110, maxY: 220 }, areaOffsets: new Map([["a", { x: 5, y: 6 }]]) };
  const grid = (binding: CompositionGrid["binding"]): CompositionGrid => ({ offset: { x: 1, y: 2 }, binding });

  it("takes the manual offset, a sheet corner or a maze area's offset", () => {
    expect(resolveGridOrigin(grid({ kind: "manual" }), sources)).toEqual({ x: 1, y: 2 });
    expect(resolveGridOrigin(grid({ kind: "sheet_corner", corner: "bottom_right" }), sources)).toEqual({ x: 110, y: 220 });
    expect(resolveGridOrigin(grid({ kind: "sheet_corner", corner: "top_left" }), sources)).toEqual({ x: 10, y: 20 });
    expect(resolveGridOrigin(grid({ kind: "maze_area", elementId: "a" }), sources)).toEqual({ x: 5, y: 6 });
  });

  it("falls back to the manual offset when the bound source is missing", () => {
    expect(resolveGridOrigin(grid({ kind: "maze_area", elementId: "gone" }), sources)).toEqual({ x: 1, y: 2 });
    expect(resolveGridOrigin(grid({ kind: "sheet_corner", corner: "top_left" }), { ...sources, sheet: null })).toEqual({ x: 1, y: 2 });
    expect(resolveGridOrigin(DEFAULT_COMPOSITION_GRID, sources)).toEqual({ x: 0, y: 0 });
  });
});

describe("snapping to the composition grid", () => {
  it("snaps to the centre of the cell under the point", () => {
    const c = getCellCenter(1, 1, cfg);
    const snapped = snapPoint({ x: c.x + 2, y: c.y - 1 }, cfg, zero, ["cell_center"], 5)!;
    expect(snapped.x).toBeCloseTo(c.x);
    expect(snapped.y).toBeCloseTo(c.y);
  });

  it("keeps the point where no target is within the radius, and with no kinds", () => {
    const c = getCellCenter(1, 1, cfg);
    expect(snapPoint({ x: c.x + 8, y: c.y }, cfg, zero, ["cell_center"], 3)).toBeNull();
    expect(snapPoint(c, cfg, zero, [], 100)).toBeNull();
  });

  it("snaps to a node and to a side centre of a square cell", () => {
    const c = getCellCenter(1, 1, cfg);
    const half = Math.abs(getCellCenter(2, 1, cfg).x - c.x) / 2;
    const node = snapPoint({ x: c.x + half + 1, y: c.y + half - 1 }, cfg, zero, ["node"], 5)!;
    expect(Math.abs(node.x - c.x)).toBeCloseTo(half);
    expect(Math.abs(node.y - c.y)).toBeCloseTo(half);
    const side = snapPoint({ x: c.x + half - 1, y: c.y + 1 }, cfg, zero, ["side_center"], 5)!;
    expect(Math.abs(side.x - c.x)).toBeCloseTo(half);
    expect(side.y).toBeCloseTo(c.y);
  });

  it("follows the origin of the grid and picks the nearest kind", () => {
    const origin = { x: 7, y: -3 };
    const c = getCellCenter(1, 1, cfg);
    const snapped = snapPoint({ x: c.x + origin.x + 1, y: c.y + origin.y }, cfg, origin, ALL, 4)!;
    expect(snapped.x).toBeCloseTo(c.x + origin.x);
    expect(snapped.y).toBeCloseTo(c.y + origin.y);
  });

  it("shifts a frame so the chosen anchor lands on a target", () => {
    const c = getCellCenter(1, 1, cfg);
    const box = { minX: c.x - 30, minY: c.y - 10, maxX: c.x + 30 + 2, maxY: c.y + 10 };
    expect(anchorPoint(box, "bottom_right")).toEqual({ x: c.x + 32, y: c.y + 10 });
    const shift = snapFrameShift(box, "center", cfg, zero, ["cell_center"], 5)!;
    expect(shift.x).toBeCloseTo(-1);
    expect(shift.y).toBeCloseTo(0);
    expect(snapFrameShift(box, "top_left", cfg, zero, ["cell_center"], 1)).toBeNull();
  });
});

describe("composition grid data", () => {
  it("reads a file's grid leniently", () => {
    expect(readCompositionGrid(undefined)).toEqual(DEFAULT_COMPOSITION_GRID);
    expect(readCompositionGrid({ offset: { x: 3, y: "bad" }, binding: { kind: "sheet_corner", corner: "nowhere" } })).toEqual({ offset: { x: 3, y: 0 }, binding: { kind: "manual" } });
    expect(readCompositionGrid({ offset: { x: 1, y: 2 }, binding: { kind: "maze_area", elementId: "e" } }).binding).toEqual({ kind: "maze_area", elementId: "e" });
  });

  it("binds the origin to a maze area element of the composition", () => {
    const composition = {
      grid: { offset: { x: 0, y: 0 }, binding: { kind: "maze_area", elementId: "e" } } as const,
      elements: [{ id: "e", type: "maze_area", data: { floorId: "f", area: null, offset: { x: 9, y: 8 } } }],
    };
    expect(gridOriginOf(composition, null)).toEqual({ x: 9, y: 8 });
    expect(gridOriginOf(undefined, null)).toEqual({ x: 0, y: 0 });
  });
});

describe("composition grid store", () => {
  it("changes the active composition's grid and the snap settings", async () => {
    const { useMazeStore } = await import("../store/mazeStore");
    useMazeStore.setState({ autoCompositions: false } as never);
    const id = useMazeStore.getState().activeCompositionId;
    useMazeStore.getState().setCompositionGrid({ offset: { x: 4, y: 5 } });
    expect(useMazeStore.getState().compositions.find((c) => c.id === id)!.grid).toEqual({ offset: { x: 4, y: 5 }, binding: { kind: "manual" } });
    useMazeStore.getState().setCompositionSnap({ kinds: ["node"], anchor: "bottom_center" });
    expect(useMazeStore.getState().compositionSnap).toMatchObject({ kinds: ["node"], anchor: "bottom_center" });
    expect(useMazeStore.getState().compositionGridSync).toBe(true);
    useMazeStore.getState().setCompositionControlGrid(true);
    useMazeStore.getState().setCompositionGridSync(false);
    expect(useMazeStore.getState()).toMatchObject({ compositionControlGrid: true, compositionGridSync: false });
    useMazeStore.setState({ autoCompositions: true } as never);
    useMazeStore.getState().setCompositionGrid({ offset: { x: 1, y: 1 } });
    expect(useMazeStore.getState().compositions.find((c) => c.id === id)!.grid!.offset).toEqual({ x: 4, y: 5 });
  });
});

describe("grid edges drawn once", () => {
  it("drops an edge that two chunks both return, whichever way it runs", async () => {
    const { distinctEdges } = await import("../pixi/imageExport/CompositionLayer");
    const edge = (a: [number, number], b: [number, number]) => [{ op: "move_to" as const, to: a }, { op: "line_to" as const, to: b }];
    const edges = distinctEdges([
      [...edge([0, 0], [10, 0]), ...edge([10, 0], [10, 10])],
      [...edge([10, 0], [0, 0]), ...edge([10, 10], [20, 10])],
    ]);
    expect(edges).toHaveLength(3);
  });
});

describe("aligning the grid to a box", () => {
  it("puts the centre of cell (0, 0) on the box centre, choosing the period nearest to the current origin", async () => {
    const { alignGridOriginToBox } = await import("../composition/compositionGrid");
    const cell = cellBounds([[0, 0]], cfg);
    const size = cell.maxX - cell.minX;
    const box = { minX: 10, minY: 20, maxX: 500, maxY: 400 };
    const centre = getCellCenter(0, 0, cfg);
    const base = { x: (box.minX + box.maxX) / 2 - centre.x, y: (box.minY + box.maxY) / 2 - centre.y };
    expect(alignGridOriginToBox(box, cfg, base)).toEqual(base);
    const moved = alignGridOriginToBox(box, cfg, { x: base.x + 3 * size + 1, y: base.y - 2 * size - 1 });
    expect(moved.x).toBeCloseTo(base.x + 3 * size);
    expect(moved.y).toBeCloseTo(base.y - 2 * size);
  });
});

describe("grid layer pixel snapping", () => {
  it("puts straight vertical and horizontal runs on pixel centres and leaves diagonals alone", async () => {
    const { snapEdgeToPixels } = await import("../pixi/imageExport/CompositionGridLayer");
    const view = { x: 7.2, y: 3.9, scale: 2 };
    const origin = { x: 1.3, y: -0.4 };
    const vertical = snapEdgeToPixels([{ op: "move_to", to: [10.3, 0] }, { op: "line_to", to: [10.3, 40] }], origin, view);
    const sx = (vertical[0] as { to: number[] }).to[0];
    expect(((sx + origin.x) * 2 + view.x) % 1).toBeCloseTo(0.5);
    expect((vertical[1] as { to: number[] }).to[0]).toBeCloseTo(sx);
    expect((vertical[1] as { to: number[] }).to[1]).toBe(40);
    const diagonal = [{ op: "move_to" as const, to: [0, 0] as [number, number] }, { op: "line_to" as const, to: [3, 4] as [number, number] }];
    expect(snapEdgeToPixels(diagonal, origin, view)).toEqual(diagonal);
  });
});

describe("background grid pixel edge", () => {
  it("moves a stroke one world unit wide so its left edge is a whole pixel", async () => {
    const { snapStrokeToPixelEdge } = await import("../pixi/imageExport/CompositionBackgroundGrid");
    for (const [world, offset, scale] of [[20, 0.3, 1], [20, 7.77, 2.5], [-13.2, 100.4, 0.5]]) {
      const w = snapStrokeToPixelEdge(world, offset, scale);
      const left = w * scale + offset - scale / 2;
      expect(left).toBeCloseTo(Math.round(left), 6);
      expect(Math.abs(w - world) * scale).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  });
});

describe("grid element (GitHub issue #1104)", () => {
  it("validates its offset, defaulting what is missing or not finite", async () => {
    const { validateGridData } = await import("../composition/gridData");
    expect(validateGridData({ offset: { x: 3, y: -2 } }, "d")).toEqual({ offset: { x: 3, y: -2 } });
    expect(validateGridData({}, "d")).toEqual({ offset: { x: 0, y: 0 } });
    expect(validateGridData({ offset: { x: "a", y: null } }, "d")).toEqual({ offset: { x: 0, y: 0 } });
    expect(() => validateGridData(null, "d")).toThrow();
  });

  it("is followed by the control grid from the bottom-most visible grid element, while sync is on", async () => {
    const { controlGridOrigin } = await import("../composition/compositionGrid");
    const el = (id: string, type: string, x: number, visible = true) => ({ id, type, visible, data: { offset: { x, y: 0 } } });
    const composition = { grid: { offset: { x: 9, y: 9 }, binding: { kind: "manual" as const } }, elements: [el("a", "text", 1), el("b", "grid", 2, false), el("c", "grid", 3), el("d", "grid", 4)] };
    expect(controlGridOrigin(composition, true)).toEqual({ x: 3, y: 0 });
    expect(controlGridOrigin(composition, false)).toEqual({ x: 9, y: 9 });
    expect(controlGridOrigin({ ...composition, elements: [] }, true)).toEqual({ x: 9, y: 9 });
  });
});

describe("snap target dots", () => {
  it("lists only the enabled kinds, each target once, inside the rect", async () => {
    const { snapTargetsInRect } = await import("../composition/compositionGrid");
    const rect = { minX: 0, minY: 0, maxX: 120, maxY: 120 };
    expect(snapTargetsInRect(rect, cfg, [])).toEqual([]);
    const centres = snapTargetsInRect(rect, cfg, ["cell_center"]);
    expect(centres.length).toBeGreaterThan(0);
    const nodes = snapTargetsInRect(rect, cfg, ["node"]);
    const keys = nodes.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(nodes.every((p) => p.x >= 0 && p.x <= 120 && p.y >= 0 && p.y <= 120)).toBe(true);
    expect(snapTargetsInRect({ minX: 0, minY: 0, maxX: 1e6, maxY: 1e6 }, cfg, ["node"])).toEqual([]);
  });
});

describe("grid element presentation (GitHub issue #1104)", () => {
  it("names the first grid plainly and numbers the next ones", async () => {
    const { GRID_TYPE } = await import("../composition/elementTypes");
    expect(GRID_TYPE.defaultName(1)).toBe("Grid");
    expect(GRID_TYPE.defaultName(2)).toBe("Grid 2");
  });

  it("summarises the offset, or its absence", async () => {
    const { elementSummary } = await import("../composition/elementSummary");
    const el = (x: number, y: number) => ({ id: "e", type: "grid", name: "Grid", visible: true, locked: false, data: { offset: { x, y } } });
    expect(elementSummary(el(0, 0), {} as never)).toBe("No offset");
    expect(elementSummary(el(3, -4), {} as never)).toBe("Offset: 3, -4");
  });

  it("creates data that passes its own validation", async () => {
    const { GRID_TYPE } = await import("../composition/elementTypes");
    expect(GRID_TYPE.validateData(GRID_TYPE.createData(1), "d")).toEqual({ offset: { x: 0, y: 0 } });
  });
});

describe("snap target cache and grid offsets", () => {
  it("reuses the targets while the view stays inside the grown rect, and finds them again outside it", async () => {
    const { SnapTargetCache } = await import("../composition/compositionGrid");
    const cache = new SnapTargetCache();
    const kinds = ["node"] as const;
    const first = cache.get({ minX: 0, minY: 0, maxX: 100, maxY: 100 }, cfg, kinds);
    expect(first.length).toBeGreaterThan(0);
    expect(cache.get({ minX: 20, minY: 10, maxX: 120, maxY: 110 }, cfg, kinds)).toBe(first);
    expect(cache.get({ minX: 500, minY: 500, maxX: 600, maxY: 600 }, cfg, kinds)).not.toBe(first);
    expect(cache.get({ minX: 500, minY: 500, maxX: 600, maxY: 600 }, cfg, ["node", "cell_center"])).not.toBe(first);
  });

  it("offsets by an area and by the sheet", async () => {
    const { gridOriginByArea, gridOriginBySheet } = await import("../composition/gridOffsets");
    expect(gridOriginByArea({ data: { offset: { x: 3, y: 4 } } })).toEqual({ x: 3, y: 4 });
    expect(gridOriginBySheet(null, cfg, { x: 0, y: 0 })).toBeNull();
    const box = { minX: 0, minY: 0, maxX: 200, maxY: 100 };
    const origin = gridOriginBySheet(box, cfg, { x: 0, y: 0 })!;
    const centre = getCellCenter(0, 0, cfg);
    const half = Math.abs(getCellCenter(1, 0, cfg).x - centre.x);
    // Some cell centre lies on the sheet centre: the distance to it is a whole number of cells.
    const cells = (100 - centre.x - origin.x) / half;
    expect(Math.abs(cells - Math.round(cells))).toBeLessThan(1e-6);
  });
});
