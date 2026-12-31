import { describe, it, expect, vi } from "vitest";
import { buildCorridorSegments, shortestCorridorFaceAcrossFloors } from "../domain/selectors/mazeSelectors";
import type { FieldConfig } from "../fieldConfig";
import type { VectorByCorridorsSettings } from "../store/storeTypes";
import { getCellCenter } from "../domain/tessellationGeometry";
import { fieldOf } from "./fieldConfigFixtures";
import { settingsA, settingsB, baseState, stableCfg, tilesOf, tileAt, corridorsOf, turn, makeRenderer, useRendererReset } from "./vbcKit";

import { mockStore } from "./vbcMocks";

vi.mock("../domain/selectors/mazeSelectors", async () => (await import("./vbcMocks")).mazeSelectorsMock());
vi.mock("../pixi/renderers/WallRenderer", async () => (await import("./vbcMocks")).wallRendererMock());
vi.mock("../pixi/renderers/TeleportRenderer", async () => (await import("./vbcMocks")).teleportRendererMock());
vi.mock("../pixi/renderers/VerticalConnectionRenderer", async () => (await import("./vbcMocks")).verticalConnectionRendererMock());
vi.mock("../pixi/renderers/GridRenderer", async () => (await import("./vbcMocks")).gridRendererMock());
vi.mock("../store/mazeStore", async () => (await import("./vbcMocks")).mazeStoreMock());
vi.mock("pixi.js", async () => (await import("./vbcMocks")).pixiMock());

useRendererReset();

describe("VectorByCorridorsRenderer tiles", () => {
  it("uses the active floor's tessellation config for rendered geometry", () => {
    const secondFloorCfg = fieldOf("square", { shape: "rect", cols: 9, rows: 2 });
    mockStore.current = baseState({
      floors: [{ id: "floor_1", title: "Floor 1" }, { id: "floor_2", title: "Floor 2" }],
      activeFloorId: "floor_2",
      activeFieldConfig: secondFloorCfg,
      floorFields: {
        floor_1: { fieldConfig: stableCfg },
        floor_2: { fieldConfig: secondFloorCfg },
      },
    });

    const renderer = makeRenderer();
    const internals = renderer as unknown as {
      backgroundGrid: { render: (settings: VectorByCorridorsSettings, cfg: FieldConfig) => void };
      renderAll: (state: typeof mockStore.current) => void;
    };
    const renderGrid = vi.spyOn(internals.backgroundGrid, "render");
    internals.renderAll(mockStore.current);

    expect(renderGrid).toHaveBeenCalledWith(settingsA, secondFloorCfg);
  });

  it("round contour style fills one tinted contour tile per cell (no per-segment stroke)", () => {
    turn({ x: 0, y: 20 }, { x: 60, y: 20 }, { x: 60, y: 80 });
    mockStore.current = baseState({ vectorByCorridorsSettings: settingsA }); // join: "round"
    const renderer = makeRenderer();
    const tiles = tilesOf(renderer);
    expect(tiles).toHaveLength(3);
    for (const tile of tiles) {
      expect(tile.key.startsWith("contour/")).toBe(true);
      expect(tile.graphics.tint).toBe(settingsA.color);
      expect(tile.graphics.context.closePath).toHaveBeenCalled();
      expect(tile.graphics.context.fill).toHaveBeenCalledWith(0xffffff);
      expect(tile.graphics.context.stroke).not.toHaveBeenCalled();
    }
    expect(corridorsOf(renderer).stroke).not.toHaveBeenCalled();
  });

  it("clamps the contour width to the shortest passage face of the whole maze, across floors", () => {
    turn({ x: 0, y: 20 }, { x: 60, y: 20 }, { x: 60, y: 80 });
    vi.mocked(shortestCorridorFaceAcrossFloors).mockReturnValue(6);
    mockStore.current = baseState({ vectorByCorridorsSettings: settingsA }); // thickness 10
    const renderer = makeRenderer();
    for (const tile of tilesOf(renderer)) expect(tile.key.startsWith("contour/3/")).toBe(true);
    vi.mocked(shortestCorridorFaceAcrossFloors).mockReturnValue(Infinity);
  });

  it("does not recompute the maze-wide face limit when only the thickness changes", () => {
    makeRenderer();
    vi.mocked(shortestCorridorFaceAcrossFloors).mockClear();
    mockStore.subscribeCallback?.(baseState({ vectorByCorridorsSettings: settingsB }));
    expect(shortestCorridorFaceAcrossFloors).not.toHaveBeenCalled();
  });

  it("shares one context per tile shape, recolors by tint and updates only changed cells", () => {
    // A straight 4-cell run: two dead ends (mirror shapes) and two identical straight tiles.
    const pts = [0, 40, 80, 120].map((x) => ({ x, y: 20 }));
    const segs = [0, 1, 2].map((i) => ({ v0: pts[i], v1: pts[i + 1], fromNode: i + 1, toNode: i + 2 }));
    vi.mocked(buildCorridorSegments).mockReturnValueOnce(segs as never);
    mockStore.current = baseState({ vectorByCorridorsSettings: settingsA });
    const renderer = makeRenderer();
    const before = new Map(tilesOf(renderer).map((tile) => [tile.offset.x, tile.graphics]));
    expect(before.size).toBe(4);
    expect(new Set([...before.values()].map((g) => g.context)).size).toBe(3);
    expect(before.get(40)!.context).toBe(before.get(80)!.context);

    // Same maze data, new color: the geometry cache hits, so the tiles are only re-tinted.
    const renderAll = (state: unknown) => (renderer as unknown as { renderAll: (state: unknown) => void }).renderAll(state);
    renderAll({ ...mockStore.current, vectorByCorridorsSettings: { ...settingsA, color: 0xabcdef } });
    for (const tile of tilesOf(renderer)) {
      expect(tile.graphics).toBe(before.get(tile.offset.x));
      expect(tile.graphics.tint).toBe(0xabcdef);
    }

    // Extend the run by one cell: untouched cells keep their objects, the former dead end at 120
    // switches to the shared straight context in place, and only the new cell is created.
    const extended = [...pts, { x: 160, y: 20 }];
    vi.mocked(buildCorridorSegments).mockReturnValueOnce([0, 1, 2, 3].map((i) => ({ v0: extended[i], v1: extended[i + 1], fromNode: i + 1, toNode: i + 2 })) as never);
    renderAll({ ...mockStore.current, nodes: [...(mockStore.current.nodes as unknown[])], vectorByCorridorsSettings: { ...settingsA, color: 0xabcdef } });
    const after = new Map(tilesOf(renderer).map((tile) => [tile.offset.x, tile.graphics]));
    expect(after.size).toBe(5);
    for (const x of [0, 40, 80, 120]) expect(after.get(x)).toBe(before.get(x));
    expect(after.get(120)!.context).toBe(before.get(40)!.context);
    expect(after.get(160)!.tint).toBe(0xabcdef);
  });

  it("round contour style still renders a corridor whose far end touches a split point (drawSplitPassages owns that end)", () => {
    vi.mocked(buildCorridorSegments).mockReturnValueOnce([{
      v0: { x: 0, y: 20 }, v1: { x: 40, y: 20 }, fromNode: 1, toNode: 2, v1TouchesSplit: true,
    }] as never);
    mockStore.current = baseState({ vectorByCorridorsSettings: settingsA });
    const renderer = makeRenderer();
    // Only the free end's cell gets a tile; the split cell is drawn by `drawSplitPassages`.
    expect(tilesOf(renderer).map((tile) => tile.offset)).toEqual([{ x: 0, y: 20 }]);
    expect(tilesOf(renderer)[0].graphics.context.fill).toHaveBeenCalledWith(0xffffff);
  });

  it("tints the cells of a zone with the zone's own corridor colour (GitHub issue #1040)", () => {
    const a = getCellCenter(0, 0, stableCfg);
    const b = getCellCenter(1, 0, stableCfg);
    vi.mocked(buildCorridorSegments).mockReturnValueOnce([{ v0: a, v1: b, fromNode: 1, toNode: 2 }] as never);
    mockStore.current = baseState({
      nodes: [{ id: 1, x: 0, y: 0 }, { id: 2, x: 1, y: 0 }],
      zones: [{ id: 1, name: "Z", kind: "manual", cells: [[0, 0, 0]] }],
      exportZoneOverrides: [{ id: 1, mode: "corridors", zoneIds: [1], groupIds: [], params: { color: 0x123456 } }],
    });
    const renderer = makeRenderer();
    expect(tileAt(renderer, a).graphics.tint).toBe(0x123456);
    expect(tileAt(renderer, b).graphics.tint).toBe(settingsA.color);
  });

  it("random corridor color 'per_cell' tints every cell's tile with its own color (GitHub issue #1171)", () => {
    turn({ x: 0, y: 20 }, { x: 60, y: 20 }, { x: 60, y: 80 });
    mockStore.current = baseState({ vectorByCorridorsSettings: { ...settingsA, randomCorridorColorMode: "per_cell" } });
    const tints = tilesOf(makeRenderer()).map((tile) => tile.graphics.tint);
    expect(tints).toHaveLength(3);
    // Neighbouring cells get different colors.
    expect(tints[0]).not.toBe(tints[1]);
    expect(tints[1]).not.toBe(tints[2]);
    expect(tints).not.toContain(settingsA.color);
  });

  it("random corridor color 'per_segment' keeps the contour tiles and gives the cells of one navigation edge, dead ends included, one color (GitHub issue #1171)", () => {
    // A straight run of five cells is one navigation edge between its two dead ends.
    const centres = [0, 1, 2, 3, 4].map((x) => getCellCenter(x, 0, stableCfg));
    vi.mocked(buildCorridorSegments).mockReturnValueOnce(centres.slice(1).map((v1, i) => ({ v0: centres[i], v1, fromNode: i + 1, toNode: i + 2 })) as never);
    const nodes = [1, 2, 3, 4, 5].map((id) => ({ id, x: id - 1, y: 0 }));
    const edges = [1, 2, 3, 4].flatMap((id) => [{ from: id, to: id + 1, kind: "basic" }, { from: id + 1, to: id, kind: "basic" }]);
    mockStore.current = baseState({ nodes, edges, vectorByCorridorsSettings: { ...settingsA, randomCorridorColorMode: "per_segment" } });
    const renderer = makeRenderer();
    const tiles = tilesOf(renderer);
    expect(tiles).toHaveLength(5);
    expect(tiles.every((tile) => tile.key.startsWith("contour/"))).toBe(true);
    const tint = (index: number) => tileAt(renderer, centres[index]).graphics.tint;
    expect(new Set([0, 1, 2, 3, 4].map(tint)).size).toBe(1);
    expect(tint(1)).not.toBe(settingsA.color);
  });

  it("random corridor color 'per_segment': a fork joins the first navigation edge that reaches it (GitHub issue #1171)", () => {
    // A T: the fork (node 1) with three two-cell arms ending in dead ends; the fork takes the first arm's color and each dead end its arm's.
    const cells = [[2, 2], [1, 2], [0, 2], [3, 2], [4, 2], [2, 1], [2, 0]].map(([x, y]) => getCellCenter(x, y, stableCfg));
    const links = [[0, 1], [1, 2], [0, 3], [3, 4], [0, 5], [5, 6]];
    vi.mocked(buildCorridorSegments).mockReturnValueOnce(links.map(([a, b]) => ({ v0: cells[a], v1: cells[b], fromNode: a + 1, toNode: b + 1 })) as never);
    const nodes = [[2, 2], [1, 2], [0, 2], [3, 2], [4, 2], [2, 1], [2, 0]].map(([x, y], i) => ({ id: i + 1, x, y }));
    const edges = links.flatMap(([a, b]) => [{ from: a + 1, to: b + 1, kind: "basic" }, { from: b + 1, to: a + 1, kind: "basic" }]);
    mockStore.current = baseState({ nodes, edges, vectorByCorridorsSettings: { ...settingsA, randomCorridorColorMode: "per_segment" } });
    const renderer = makeRenderer();
    const tint = (index: number) => tileAt(renderer, cells[index]).graphics.tint;
    expect(tint(0)).toBe(tint(1));
    expect(tint(2)).toBe(tint(1));
    expect(tint(4)).toBe(tint(3));
    expect(tint(6)).toBe(tint(5));
    expect(new Set([tint(0), tint(3), tint(5)]).size).toBe(3);
  });

  it("random corridor color 'per_segment': a dead end right next to a fork takes the fork's color, never its own (GitHub issue #1171)", () => {
    // A T whose right arm is a single dead-end cell: that link has no cells of its own, so it must not become a one-cell edge.
    const points = [[2, 2], [1, 2], [0, 2], [3, 2], [2, 1], [2, 0]];
    const cells = points.map(([x, y]) => getCellCenter(x, y, stableCfg));
    const links = [[0, 1], [1, 2], [0, 3], [0, 4], [4, 5]];
    vi.mocked(buildCorridorSegments).mockReturnValueOnce(links.map(([a, b]) => ({ v0: cells[a], v1: cells[b], fromNode: a + 1, toNode: b + 1 })) as never);
    const nodes = points.map(([x, y], i) => ({ id: i + 1, x, y }));
    const edges = links.flatMap(([a, b]) => [{ from: a + 1, to: b + 1, kind: "basic" }, { from: b + 1, to: a + 1, kind: "basic" }]);
    mockStore.current = baseState({ nodes, edges, vectorByCorridorsSettings: { ...settingsA, randomCorridorColorMode: "per_segment" } });
    const renderer = makeRenderer();
    const tint = (index: number) => tileAt(renderer, cells[index]).graphics.tint;
    expect(tint(3)).toBe(tint(0));
    expect([tint(1), tint(4)]).toContain(tint(0));
  });

  it("random corridor color applies per zone and leaves the other cells in the corridor color (GitHub issue #1171)", () => {
    const a = getCellCenter(0, 0, stableCfg);
    const b = getCellCenter(1, 0, stableCfg);
    vi.mocked(buildCorridorSegments).mockReturnValueOnce([{ v0: a, v1: b, fromNode: 1, toNode: 2 }] as never);
    mockStore.current = baseState({
      nodes: [{ id: 1, x: 0, y: 0 }, { id: 2, x: 1, y: 0 }],
      zones: [{ id: 1, name: "Z", kind: "manual", cells: [[0, 0, 0]] }],
      exportZoneOverrides: [{ id: 1, mode: "corridors", zoneIds: [1], groupIds: [], params: { randomCorridorColorMode: "per_cell" } }],
    });
    const renderer = makeRenderer();
    expect(tileAt(renderer, a).graphics.tint).not.toBe(settingsA.color);
    expect(tileAt(renderer, b).graphics.tint).toBe(settingsA.color);
  });

  it("shapes the cells of a zone with the zone's own junction radius and keeps the rest (GitHub issue #1040)", () => {
    const a = getCellCenter(0, 0, stableCfg);
    const b = getCellCenter(1, 0, stableCfg);
    const segments = [{ v0: a, v1: b, fromNode: 1, toNode: 2 }] as never;
    const nodes = [{ id: 1, x: 0, y: 0 }, { id: 2, x: 1, y: 0 }];
    const state = (params: Record<string, unknown>) => baseState({
      nodes,
      zones: [{ id: 1, name: "Z", kind: "manual", cells: [[0, 0, 0]] }],
      exportZoneOverrides: [{ id: 1, mode: "corridors", zoneIds: [1], groupIds: [], params }],
    });
    vi.mocked(buildCorridorSegments).mockReturnValueOnce(segments);
    mockStore.current = state({ color: 0x123456 });
    const renderer = makeRenderer();
    const plainKeys = [tileAt(renderer, a).key, tileAt(renderer, b).key];

    // Recolour only: both cells keep their shape.
    expect([tileAt(renderer, a).key, tileAt(renderer, b).key]).toEqual(plainKeys);

    const renderAll = (next: unknown) => (renderer as unknown as { renderAll: (s: unknown) => void }).renderAll(next);
    renderAll(state({ junctionRadius: settingsA.junctionRadius + 4 }));
    expect(tileAt(renderer, a).key).not.toBe(plainKeys[0]);
    expect(tileAt(renderer, b).key).toBe(plainKeys[1]);
  });

  it("rebuilds tiles in place when the shape settings change, keeping each cell's object", () => {
    const pts = [0, 40, 80].map((x) => ({ x, y: 20 }));
    vi.mocked(buildCorridorSegments).mockReturnValueOnce([0, 1].map((i) => ({ v0: pts[i], v1: pts[i + 1], fromNode: i + 1, toNode: i + 2 })) as never);
    mockStore.current = baseState({ vectorByCorridorsSettings: settingsA });
    const renderer = makeRenderer();
    const renderAll = (settings: VectorByCorridorsSettings) =>
      (renderer as unknown as { renderAll: (state: unknown) => void }).renderAll({ ...mockStore.current, vectorByCorridorsSettings: settings });
    const snapshot = () => new Map(tilesOf(renderer).map((tile) => [tile.offset.x, { key: tile.key, graphics: tile.graphics, context: tile.graphics.context }]));
    const before = snapshot();

    // Same segments (geometry cache hit): a new junction radius still reshapes every contour tile.
    renderAll({ ...settingsA, junctionRadius: settingsA.junctionRadius + 2 });
    const radius = snapshot();
    for (const [x, tile] of radius) {
      expect(tile.graphics).toBe(before.get(x)!.graphics);
      expect(tile.key).not.toBe(before.get(x)!.key);
      expect(tile.context).not.toBe(before.get(x)!.context);
    }

    // Switching to miter swaps every cell to a miter line tile, again in place.
    renderAll({ ...settingsA, join: "miter" });
    for (const [x, tile] of snapshot()) {
      expect(tile.graphics).toBe(before.get(x)!.graphics);
      expect(tile.key.startsWith("miter/")).toBe(true);
    }
  });

  it("miter join draws a turn cell as one miter-joined butt polyline through the cell centre", () => {
    const a = { x: 20, y: 20 }, b = { x: 40, y: 20 }, c = { x: 40, y: 40 };
    turn(a, b, c);
    mockStore.current = baseState({ vectorByCorridorsSettings: settingsB }); // join: "miter"
    const renderer = makeRenderer();
    const context = tileAt(renderer, b).graphics.context;
    // Ports are the segment midpoints, relative to the centre `b`.
    expect(context.lineTo).toHaveBeenCalledWith(0, 0);
    expect(context.moveTo.mock.calls.concat(context.lineTo.mock.calls)).toEqual(expect.arrayContaining([[-10, 0], [0, 10]]));
    expect(context.stroke).toHaveBeenCalledWith(expect.objectContaining({ join: "miter", cap: "butt", width: settingsB.thickness }));
    // A dead end gets a square cap patch, filled.
    expect(tileAt(renderer, a).graphics.context.fill).toHaveBeenCalledWith(0xffffff);
  });

  // GitHub issue #510 — the "Line" rendering mode (`renderStyle: "legacy_line"`) keeps the pre-#493
  // look. These assert the legacy branch is actually wired (a regression that fell through to the
  // contour shape, or dropped the centre disc, would otherwise pass CI).
});
