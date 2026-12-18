import type { CompositionElement } from "../../composition/compositionModel";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "../../composition/mazeAreaData";
import { resolveMazeArea } from "../../composition/mazeArea";
import { boxCorners, toLocal, toWorld, type RotationFrame } from "../../composition/elementRotation";
import { cellBounds, getCellVertices } from "../../domain/tessellationGeometry";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";
import * as m from "~/paraglide/messages";
import { elementBox, mazeAreaEnvironment, rotationFrame, withBoxCache, type BoundsState, type WorldBox } from "./compositionBounds";

type Pt = { x: number; y: number };

/** The scene's margin provider (set with the placement margin), which the boxes of the areas are measured with. */
let overlapMargin: (() => ExportMargin) | null = null;

export function setMazeAreaOverlapMargin(margin: (() => ExportMargin) | null): void {
  overlapMargin = margin;
}

/** The part of the canvas a maze area paints, in the area's own unrotated frame: the frame, or, with a backdrop radius, the cells
 *  grown by that radius within the frame. */
interface DrawnArea {
  element: CompositionElement;
  box: WorldBox;
  frame: RotationFrame | null;
  reach: number;
  polygons: { box: WorldBox; points: Pt[] }[] | null;
  cellSide: number;
}

const MAX_SAMPLES = 40000;
const EPSILON = 1e-6;

function drawnArea(element: CompositionElement, state: BoundsState, margin: () => ExportMargin): DrawnArea | null {
  const data = element.data as MazeAreaData;
  const box = elementBox(element.type, data, state, margin);
  const area = resolveMazeArea(state, data);
  if (!box || !area.ok || area.cells.length === 0) return null;
  const one = cellBounds([area.cells[0]], area.cfg);
  const cellSide = one.maxX - one.minX;
  const frame = rotationFrame(element, state, margin);
  if (data.backdropRadius === undefined) return { element, box, frame, reach: 0, polygons: null, cellSide };
  const polygons = area.cells.map(([x, y]) => {
    const points = getCellVertices(x, y, area.cfg).map((v) => ({ x: v.x + data.offset.x, y: v.y + data.offset.y }));
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    return { box: { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }, points };
  });
  return { element, box, frame, reach: data.backdropRadius * cellSide, polygons, cellSide };
}

function segmentDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function insidePolygon(p: Pt, points: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Whether a canvas point is painted by the area: inside its frame and, with a radius, within the radius of one of its cells. */
function paints(drawn: DrawnArea, world: Pt): boolean {
  const p = toLocal(drawn.frame, world);
  const { box } = drawn;
  if (p.x < box.minX || p.x > box.maxX || p.y < box.minY || p.y > box.maxY) return false;
  if (!drawn.polygons) return true;
  const { reach } = drawn;
  for (const polygon of drawn.polygons) {
    const b = polygon.box;
    if (p.x < b.minX - reach || p.x > b.maxX + reach || p.y < b.minY - reach || p.y > b.maxY + reach) continue;
    if (insidePolygon(p, polygon.points)) return true;
    if (reach <= EPSILON) continue;
    for (let i = 0, j = polygon.points.length - 1; i < polygon.points.length; j = i++) {
      if (segmentDistance(p, polygon.points[i], polygon.points[j]) < reach - EPSILON) return true;
    }
  }
  return false;
}

function worldBounds(drawn: DrawnArea): WorldBox {
  const corners = boxCorners(drawn.box).map((c) => toWorld(drawn.frame, c));
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

function overlap(a: DrawnArea, b: DrawnArea): boolean {
  const wa = worldBounds(a);
  const wb = worldBounds(b);
  const minX = Math.max(wa.minX, wb.minX);
  const maxX = Math.min(wa.maxX, wb.maxX);
  const minY = Math.max(wa.minY, wb.minY);
  const maxY = Math.min(wa.maxY, wb.maxY);
  if (minX >= maxX || minY >= maxY) return false;
  const step = Math.max(Math.min(a.cellSide, b.cellSide) / 4, Math.sqrt(((maxX - minX) * (maxY - minY)) / MAX_SAMPLES));
  for (let y = minY + step / 2; y < maxY; y += step) {
    for (let x = minX + step / 2; x < maxX; x += step) {
      if (paints(a, { x, y }) && paints(b, { x, y })) return true;
    }
  }
  return false;
}

/** Pairs of visible maze areas whose painted regions share a canvas point (GitHub issue #1122): a frame backdrop paints its whole
 *  frame, a radius backdrop only the cells and the radius around them (within the frame). Sampled at a quarter of a cell side, so a
 *  sliver thinner than that may go unnoticed. Empty while the scene is not up. */
export function mazeAreaOverlaps(state: BoundsState, elements: readonly CompositionElement[]): [CompositionElement, CompositionElement][] {
  const margin = overlapMargin;
  if (!margin) return [];
  syncCaches(state, margin);
  const areas = elements.filter((e) => e.visible && e.type === MAZE_AREA_TYPE_ID);
  if (areas.length < 2) return [];
  return withBoxCache(() => {
    const drawn = areas.flatMap((e) => drawnOf(e, state, margin) ?? []);
    const found: [CompositionElement, CompositionElement][] = [];
    for (let i = 0; i < drawn.length; i++) {
      for (let j = i + 1; j < drawn.length; j++) {
        if (overlapOf(drawn[i], drawn[j])) found.push([drawn[i].element, drawn[j].element]);
      }
    }
    return found;
  });
}

/** What the painted regions depend on besides the elements themselves: the floors, their topology and cuts, the tessellation and the
 *  margin. The warnings are asked for on every store update, and sampling the pairs is the dear part, so the results are kept until
 *  one of these changes; an element that is replaced (edited, moved, turned) is a new object and is measured again. */
let envRefs: unknown[] = [];
let drawnCache = new WeakMap<CompositionElement, DrawnArea | null>();
let pairCache = new WeakMap<CompositionElement, WeakMap<CompositionElement, boolean>>();

function syncCaches(state: BoundsState, margin: () => ExportMargin): void {
  const refs = [margin, ...mazeAreaEnvironment(state)];
  if (refs.length === envRefs.length && refs.every((ref, i) => ref === envRefs[i])) return;
  envRefs = refs;
  drawnCache = new WeakMap();
  pairCache = new WeakMap();
}

function drawnOf(element: CompositionElement, state: BoundsState, margin: () => ExportMargin): DrawnArea | null {
  if (drawnCache.has(element)) return drawnCache.get(element)!;
  const drawn = drawnArea(element, state, margin);
  drawnCache.set(element, drawn);
  return drawn;
}

function overlapOf(a: DrawnArea, b: DrawnArea): boolean {
  let row = pairCache.get(a.element);
  if (!row) pairCache.set(a.element, (row = new WeakMap()));
  const known = row.get(b.element);
  if (known !== undefined) return known;
  const result = overlap(a, b);
  row.set(b.element, result);
  return result;
}

/** The overlap warnings of the active composition, in the shape of `compositionWarnings` (GitHub issue #1122): reported on the later area, naming
 *  the earlier one. */
export function mazeAreaOverlapWarnings(state: BoundsState): { elementId: string; name: string; message: string }[] {
  const composition = state.compositions.find((c) => c.id === state.activeCompositionId);
  return mazeAreaOverlaps(state, composition?.elements ?? []).map(([earlier, later]) => (
    { elementId: later.id, name: later.name, message: m["composition.area.problem.overlap"]({ other: earlier.name }) }
  ));
}
