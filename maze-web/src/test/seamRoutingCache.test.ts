import { describe, expect, it } from "vitest";
import { blocked, blockedByCell, portAxes, routeAll, type Point, type Port, type RouteMemory } from "../domain/selectors/seamRouting";

const CELL = 40;

/// A square grid of `size` x `size` cells, without the cells in `without`.
function gridOf(size: number, without: [number, number][] = [], cell = CELL): Point[][] {
  const skipped = new Set(without.map(([x, y]) => `${x},${y}`));
  const polygons: Point[][] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (skipped.has(`${x},${y}`)) continue;
      polygons.push([[x * cell, y * cell], [(x + 1) * cell, y * cell], [(x + 1) * cell, (y + 1) * cell], [x * cell, (y + 1) * cell]]);
    }
  }
  return polygons;
}

/// Seams from the left wall to the right wall of the grid, one per row in `rows`.
function seamsOf(size: number, rows: number[], cell = CELL): [Port, Port][] {
  return rows.map((row): [Port, Port] => [
    { contact: [0, (row + 0.5) * cell], out: [-1, 0] },
    { contact: [size * cell, (row + 0.5) * cell], out: [1, 0] },
  ]);
}

const route = (polygons: Point[][], size: number, rows: number[], cell = CELL): Point[][] => {
  const seams = seamsOf(size, rows, cell);
  return routeAll(seams, polygons, cell, portAxes(seams.flat()));
};

describe("seam routing cell lookup", () => {
  it("finds the cells a segment runs through as a pass over every cell does", () => {
    const polygons = gridOf(12, [[4, 4], [7, 2]]);
    let seed = 7;
    const random = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const point = (): Point => [random() * 14 * CELL - CELL, random() * 14 * CELL - CELL];
    const onGrid = (): Point => [Math.round(random() * 13) * CELL - CELL / 2 * Math.round(random()), Math.round(random() * 13) * CELL];
    for (let i = 0; i < 600; i++) {
      // Random slants, and axis-aligned runs along cell borders and through cell middles, where the verdicts are the most delicate.
      const from = i % 3 === 0 ? onGrid() : point();
      const to: Point = i % 3 === 1 ? [from[0], random() * 14 * CELL - CELL] : i % 3 === 2 ? [random() * 14 * CELL - CELL, from[1]] : point();
      expect(blocked(from, to, polygons), `${from} -> ${to}`).toBe(polygons.some((polygon) => blockedByCell(from, to, polygon)));
    }
  });

  it("is clear far outside the field", () => {
    expect(blocked([-500, -500], [-500, 900], gridOf(12))).toBe(false);
    expect(blocked([-500, 100], [900, 100], gridOf(12))).toBe(true);
  });
});

describe("seam routing across field edits", () => {
  // A field of another scale, far from every cell of the ones compared: routing it leaves no remembered verdict that matters.
  const flush = (): void => { route(gridOf(9, [], 25), 9, [1, 4], 25); };

  const rows = [1, 3, 5, 8, 10];

  it("routes an edited field as it routes it from scratch", () => {
    flush();
    const fresh = route(gridOf(12, [[5, 5]]), 12, rows);

    flush();
    route(gridOf(12), 12, rows);
    expect(route(gridOf(12, [[5, 5]]), 12, rows)).toEqual(fresh);
  });

  it("routes a field with a cell added and with a cell next to a wall removed as from scratch", () => {
    flush();
    const freshAdded = route(gridOf(12), 12, rows);
    flush();
    const freshEdge = route(gridOf(12, [[0, 5], [11, 3]]), 12, rows);

    flush();
    route(gridOf(12, [[5, 5]]), 12, rows);
    expect(route(gridOf(12), 12, rows)).toEqual(freshAdded);
    expect(route(gridOf(12, [[0, 5], [11, 3]]), 12, rows)).toEqual(freshEdge);
  });

  it("keeps the routes away from an edit as they were", () => {
    const seams = seamsOf(12, rows);
    const axes = portAxes(seams.flat());
    const memory: RouteMemory = { last: null };
    const first = routeAll(seams, gridOf(12, [[5, 5]]), CELL, axes, [], memory);
    // A cell filled in the middle of the grid is far from every route, which run round the field: all stay as they were.
    const second = routeAll(seams, gridOf(12), CELL, axes, [], memory);
    second.forEach((path, i) => expect(path).toBe(first[i]));
  });

  describe("a field with a corridor along row 3", () => {
    // Row 3 is left empty, so its seam runs straight through; the other seams go round the field.
    const corridor = (filled: [number, number][] = []): Point[][] => gridOf(12, Array.from({ length: 12 }, (_, x): [number, number] => [x, 3]).filter(([x]) => !filled.some(([fx]) => fx === x)));
    const rowIndex = rows.indexOf(3);

    it("lays again the route a new cell lands on, clear of the cells, and keeps the others", () => {
      const seams = seamsOf(12, rows);
      const axes = portAxes(seams.flat());
      const memory: RouteMemory = { last: null };
      const first = routeAll(seams, corridor(), CELL, axes, [], memory);
      expect(first[rowIndex]).toHaveLength(2);
      const field = corridor([[5, 3]]);
      const second = routeAll(seams, field, CELL, axes, [], memory);
      expect(second[rowIndex]).not.toBe(first[rowIndex]);
      const inner = second[rowIndex].slice(1, -1);
      inner.slice(1).forEach((point, i) => expect(blocked(inner[i], point, field)).toBe(false));
      second.forEach((path, i) => { if (i !== rowIndex) expect(path).toBe(first[i]); });
    });

    it("lays again the route a new contour runs along", () => {
      const seams = seamsOf(12, rows);
      const axes = portAxes(seams.flat());
      const memory: RouteMemory = { last: null };
      const first = routeAll(seams, corridor(), CELL, axes, [], memory);
      const contour: Point[] = [[2 * CELL, 3.5 * CELL], [8 * CELL, 3.5 * CELL]];
      const second = routeAll(seams, corridor(), CELL, axes, [contour], memory);
      expect(second[rowIndex]).not.toBe(first[rowIndex]);
    });

    it("lays everything as from scratch when many cells changed", () => {
      const seams = seamsOf(12, rows);
      const axes = portAxes(seams.flat());
      const memory: RouteMemory = { last: null };
      // Three rows empty, then filled in: 36 cells, past what is kept.
      const open = gridOf(12, [3, 4, 5].flatMap((y) => Array.from({ length: 12 }, (_, x): [number, number] => [x, y])));
      routeAll(seams, open, CELL, axes, [], memory);
      const afterMemory = routeAll(seams, gridOf(12), CELL, axes, [], memory);
      flush();
      expect(afterMemory).toEqual(routeAll(seams, gridOf(12), CELL, axes));
    });
  });

  it("lays everything again when the field grows past its lanes", () => {
    const seams = seamsOf(12, rows);
    const axes = portAxes(seams.flat());
    const memory: RouteMemory = { last: null };
    routeAll(seams, gridOf(12), CELL, axes, [], memory);
    const wider = [...gridOf(12), [[-3 * CELL, 0], [-2 * CELL, 0], [-2 * CELL, CELL], [-3 * CELL, CELL]] as Point[]];
    flush();
    const fresh = routeAll(seams, wider, CELL, axes);
    const again = routeAll(seams, wider, CELL, axes, [], memory);
    expect(again).toEqual(fresh);
  });

  it("routes the same field again as the first time", () => {
    flush();
    const first = route(gridOf(12, [[6, 6]]), 12, rows);
    expect(route(gridOf(12, [[6, 6]]), 12, rows)).toEqual(first);
  });
});
