import type { FieldConfig } from "../fieldConfig";
import {
  getCellCenter,

  getCellNeighborOffsets,
  getFaceEdgeSegment,
  nearestCellCoord,
} from "../domain/tessellationGeometry";
import type { Point } from "./shapeData";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "./mazeAreaData";
import { bottomGridElement, type GridData } from "./gridData";

/** The composition grid and the snapping to it (GitHub issue #1104, `Specs/composition.md`).
 *
 *  The grid is the selected tessellation's own lattice (a `FieldConfig`), translated by an origin that is independent of the
 *  floors' own positions. Only the origin is configurable: set by hand, bound to a corner of the sheet, or bound to the grid of
 *  a maze area element. */

export const GRID_SHEET_CORNERS = ["top_left", "top_right", "bottom_left", "bottom_right"] as const;
export type GridSheetCorner = (typeof GRID_SHEET_CORNERS)[number];

/** Where the grid's origin comes from. */
export type GridOriginBinding =
  | { kind: "manual" }
  | { kind: "sheet_corner"; corner: GridSheetCorner }
  | { kind: "maze_area"; elementId: string };

export interface CompositionGrid {
  /** The translation of the lattice, in world units; the origin of a `manual` binding. */
  offset: Point;
  binding: GridOriginBinding;
}

export const DEFAULT_COMPOSITION_GRID: CompositionGrid = { offset: { x: 0, y: 0 }, binding: { kind: "manual" } };

/** A box in world units. */
export interface GridBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** What the grid origin may be resolved from: the sheet's box, and the offset of each maze area element by element id. */
export interface GridOriginSources {
  sheet: GridBox | null;
  areaOffsets: ReadonlyMap<string, Point>;
}

/** The translation of the lattice. A binding whose source is not there (no sheet, a removed or non-area element) falls back
 *  to the grid's own `offset`, so the grid never disappears. */
export function resolveGridOrigin(grid: CompositionGrid, sources: GridOriginSources): Point {
  const { binding } = grid;
  if (binding.kind === "sheet_corner" && sources.sheet) {
    const { minX, minY, maxX, maxY } = sources.sheet;
    return { x: binding.corner.endsWith("left") ? minX : maxX, y: binding.corner.startsWith("top") ? minY : maxY };
  }
  if (binding.kind === "maze_area") {
    const offset = sources.areaOffsets.get(binding.elementId);
    if (offset) return offset;
  }
  return grid.offset;
}

/** What a dragged point may snap to: the centre of a cell, a node (a corner where sides meet) or the centre of a side. */
export const SNAP_KINDS = ["cell_center", "node", "side_center"] as const;
export type SnapKind = (typeof SNAP_KINDS)[number];

/** The point of an element's frame that snaps while the element is moved whole. */
export const FRAME_ANCHORS = [
  "top_left", "top_center", "top_right",
  "middle_left", "center", "middle_right",
  "bottom_left", "bottom_center", "bottom_right",
] as const;
export type FrameAnchor = (typeof FRAME_ANCHORS)[number];

/** Snapping is on while `kinds` is not empty: each target kind is its own switch. */
export interface SnapSettings {
  kinds: SnapKind[];
  anchor: FrameAnchor;
}

export const DEFAULT_SNAP_SETTINGS: SnapSettings = { kinds: [], anchor: "center" };

/** The anchor's point of a frame box. */
export function anchorPoint(box: GridBox, anchor: FrameAnchor): Point {
  const x = anchor.endsWith("left") ? box.minX : anchor.endsWith("right") ? box.maxX : (box.minX + box.maxX) / 2;
  const y = anchor.startsWith("top") ? box.minY : anchor.startsWith("bottom") ? box.maxY : (box.minY + box.maxY) / 2;
  return { x, y };
}

/** The snap targets of one cell, in the lattice's own coordinates. */
function cellTargets(cell: [number, number], cfg: FieldConfig, kinds: ReadonlySet<SnapKind>): Point[] {
  const targets: Point[] = [];
  if (kinds.has("cell_center")) targets.push(getCellCenter(cell[0], cell[1], cfg));
  if (kinds.has("node") || kinds.has("side_center")) {
    const faces = getCellNeighborOffsets(cfg, cell[0], cell[1]).length;
    for (let face = 0; face < faces; face++) {
      const edge = getFaceEdgeSegment(cell, face, cfg);
      if (!edge) continue;
      if (kinds.has("node")) targets.push(edge.v0, edge.v1);
      if (kinds.has("side_center")) targets.push(edge.contact);
    }
  }
  return targets;
}

/** Most cells `snapTargetsInRect` visits; a larger rect (zoomed far out) shows no points. */
const MAX_TARGET_CELLS = 6000;

/** Every snap target of the enabled `kinds` in the rect (the lattice's own coordinates), each once: a node or a side centre is shared by
 *  neighbouring cells. Empty for no kinds or a rect with too many cells. */
export function snapTargetsInRect(rect: GridBox, cfg: FieldConfig, kinds: readonly SnapKind[]): Point[] {
  if (kinds.length === 0) return [];
  const corners = [[rect.minX, rect.minY], [rect.maxX, rect.minY], [rect.minX, rect.maxY], [rect.maxX, rect.maxY]].map(([x, y]) => nearestCellCoord(x, y, cfg));
  const c0 = Math.min(...corners.map((c) => c[0])) - 1;
  const c1 = Math.max(...corners.map((c) => c[0])) + 1;
  const r0 = Math.min(...corners.map((c) => c[1])) - 1;
  const r1 = Math.max(...corners.map((c) => c[1])) + 1;
  if ((c1 - c0 + 1) * (r1 - r0 + 1) > MAX_TARGET_CELLS) return [];
  const set = new Set(kinds);
  const seen = new Set<string>();
  const targets: Point[] = [];
  for (let c = c0; c <= c1; c++) {
    for (let r = r0; r <= r1; r++) {
      for (const t of cellTargets([c, r], cfg, set)) {
        if (t.x < rect.minX || t.x > rect.maxX || t.y < rect.minY || t.y > rect.maxY) continue;
        const key = `${Math.round(t.x * 100)},${Math.round(t.y * 100)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        targets.push(t);
      }
    }
  }
  return targets;
}

/** `snapTargetsInRect` for a view that pans and zooms: the targets are found over a rect grown by half its size on every side and kept
 *  while later rects stay inside it (and are not much smaller), so panning does not walk the cells every frame. The key is the
 *  tessellation and the kinds (by reference). */
export class SnapTargetCache {
  private cfg: FieldConfig | null = null;
  private kinds: readonly SnapKind[] | null = null;
  private box: GridBox | null = null;
  private points: Point[] = [];

  /** The targets of `kinds` within `rect` (and possibly some just outside it). */
  get(rect: GridBox, cfg: FieldConfig, kinds: readonly SnapKind[]): Point[] {
    const area = (b: GridBox) => (b.maxX - b.minX) * (b.maxY - b.minY);
    const inside = this.box && rect.minX >= this.box.minX && rect.maxX <= this.box.maxX && rect.minY >= this.box.minY && rect.maxY <= this.box.maxY;
    if (this.cfg === cfg && this.kinds === kinds && inside && area(this.box!) <= 16 * area(rect)) return this.points;
    const grow = { x: (rect.maxX - rect.minX) / 2, y: (rect.maxY - rect.minY) / 2 };
    let box: GridBox = { minX: rect.minX - grow.x, maxX: rect.maxX + grow.x, minY: rect.minY - grow.y, maxY: rect.maxY + grow.y };
    let points = snapTargetsInRect(box, cfg, kinds);
    // A grown rect with too many cells gives nothing; the plain one may still fit.
    if (points.length === 0 && kinds.length > 0) {
      box = rect;
      points = snapTargetsInRect(box, cfg, kinds);
    }
    this.cfg = cfg;
    this.kinds = kinds;
    this.box = box;
    this.points = points;
    return points;
  }
}

/** The snap target nearest to `p` within `radius` (world units), or `null` when none is that close. Targets come from the cell
 *  under the point and its neighbours, which hold every target a point of that cell can be close to. */
export function snapPoint(p: Point, cfg: FieldConfig, origin: Point, kinds: readonly SnapKind[], radius: number): Point | null {
  if (kinds.length === 0) return null;
  const set = new Set(kinds);
  const local = { x: p.x - origin.x, y: p.y - origin.y };
  const home = nearestCellCoord(local.x, local.y, cfg);
  const cells: [number, number][] = [home, ...getCellNeighborOffsets(cfg, home[0], home[1]).map(([dx, dy]): [number, number] => [home[0] + dx, home[1] + dy])];
  let best: Point | null = null;
  let bestDistance = radius;
  for (const cell of cells) {
    for (const target of cellTargets(cell, cfg, set)) {
      const distance = Math.hypot(target.x - local.x, target.y - local.y);
      if (distance <= bestDistance) {
        bestDistance = distance;
        best = target;
      }
    }
  }
  return best && { x: best.x + origin.x, y: best.y + origin.y };
}

/** The shift that puts the frame's anchor on the nearest snap target, or `null` when the anchor is not near one. */
export function snapFrameShift(box: GridBox, anchor: FrameAnchor, cfg: FieldConfig, origin: Point, kinds: readonly SnapKind[], radius: number): Point | null {
  const point = anchorPoint(box, anchor);
  const target = snapPoint(point, cfg, origin, kinds, radius);
  return target && { x: target.x - point.x, y: target.y - point.y };
}

/** The lattice translations that map the grid onto itself, as two vectors: the cell step along each axis when that step keeps the
 *  cell's shape and the next step of the same kind (square, brick-like rows), else the double step. */
function latticePeriods(cfg: FieldConfig): [Point, Point] {
  const center = (c: number, r: number) => getCellCenter(c, r, cfg);
  const origin = center(0, 0);
  const near = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6;
  const step = (dc: number, dr: number): Point => {
    const single = { x: center(dc, dr).x - origin.x, y: center(dc, dr).y - origin.y };
    const next = center(2 * dc, 2 * dr);
    const doubled = { x: next.x - origin.x, y: next.y - origin.y };
    const sameShape = getCellNeighborOffsets(cfg, dc, dr).length === getCellNeighborOffsets(cfg, 0, 0).length;
    const consistent = near(doubled, { x: 2 * single.x, y: 2 * single.y });
    // A step into a row or column of another parity (hex, triangles) is not a period alone: the pair of steps is.
    return sameShape && consistent && near(center(dc + 1, dr + 1), { x: center(1, 1).x + single.x, y: center(1, 1).y + single.y })
      ? single
      : doubled;
  };
  return [step(1, 0), step(0, 1)];
}

/** The grid origin that puts the centre of cell (0, 0) on the box's centre, shifted by whole lattice periods to lie nearest to
 *  `current`: some cell is then centred in the box and the grid is symmetric about it, with the smallest move. */
export function alignGridOriginToBox(box: GridBox, cfg: FieldConfig, current: Point): Point {
  const centre = getCellCenter(0, 0, cfg);
  const target = { x: (box.minX + box.maxX) / 2 - centre.x, y: (box.minY + box.maxY) / 2 - centre.y };
  const [u, v] = latticePeriods(cfg);
  const det = u.x * v.y - u.y * v.x;
  if (Math.abs(det) < 1e-9) return target;
  const dx = current.x - target.x;
  const dy = current.y - target.y;
  const a = (dx * v.y - dy * v.x) / det;
  const b = (u.x * dy - u.y * dx) / det;
  let best = target;
  let bestDistance = Infinity;
  for (const k1 of [Math.floor(a), Math.ceil(a)]) {
    for (const k2 of [Math.floor(b), Math.ceil(b)]) {
      const p = { x: target.x + k1 * u.x + k2 * v.x, y: target.y + k1 * u.y + k2 * v.y };
      const distance = Math.hypot(p.x - current.x, p.y - current.y);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = p;
      }
    }
  }
  return best;
}

/** Reads a grid from a project file leniently: a missing or invalid part takes its default, so a file with a bad value still
 *  opens. Anything that is not an object gives the default grid. */
export function readCompositionGrid(raw: unknown): CompositionGrid {
  if (typeof raw !== "object" || raw === null) return DEFAULT_COMPOSITION_GRID;
  const obj = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const offset = typeof obj.offset === "object" && obj.offset !== null ? (obj.offset as Record<string, unknown>) : {};
  const b = typeof obj.binding === "object" && obj.binding !== null ? (obj.binding as Record<string, unknown>) : {};
  let binding: GridOriginBinding = { kind: "manual" };
  if (b.kind === "sheet_corner" && (GRID_SHEET_CORNERS as readonly unknown[]).includes(b.corner)) binding = { kind: "sheet_corner", corner: b.corner as GridSheetCorner };
  else if (b.kind === "maze_area" && typeof b.elementId === "string") binding = { kind: "maze_area", elementId: b.elementId };
  return { offset: { x: num(offset.x), y: num(offset.y) }, binding };
}

/** The grid origin of a composition: its `grid` (the default when absent) resolved against the maze areas among its elements. */
export function gridOriginOf(composition: { grid?: CompositionGrid; elements: readonly { id: string; type: string; data: unknown }[] } | undefined, sheet: GridBox | null): Point {
  const areaOffsets = new Map<string, Point>();
  for (const e of composition?.elements ?? []) if (e.type === MAZE_AREA_TYPE_ID) areaOffsets.set(e.id, (e.data as MazeAreaData).offset);
  return resolveGridOrigin(composition?.grid ?? DEFAULT_COMPOSITION_GRID, { sheet, areaOffsets });
}

/** The origin of the control grid, the one snapping uses: with `sync` on and a grid element among the composition's, that of the
 *  bottom-most visible one, else the composition's own `grid` (`gridOriginOf`). */
export function controlGridOrigin(composition: Parameters<typeof gridOriginOf>[0], sync: boolean, sheet: GridBox | null = null): Point {
  const element = sync ? bottomGridElement(composition?.elements ?? []) : undefined;
  return element ? (element.data as GridData).offset : gridOriginOf(composition, sheet);
}
