import type { FieldConfig } from "../fieldConfig";
import { cellBounds, getCellCenter } from "../domain/tessellationGeometry";
import type { CompositionElement } from "./compositionModel";
import { COMPACT_GAP_CELLS, packRectangles, packTriangles, type FaceTurn } from "./compactLayout";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "./mazeAreaData";
import { resolveMazeArea, type MazeAreaInputs } from "./mazeArea";

/** Compact composition (GitHub issue #1122, `Specs/composition.md`): the maze areas already in a composition, moved and turned so that
 *  they fill the least sheet. Triangular faces of a polyhedron stand between each other; every other area is a rectangle, its frame. */

/** How a standard shape's faces are packed: boxes are rectangles, polyhedra are triangles that stand between each other. */
export type CompactKind = "rectangles" | "triangles";

/** The way the faces of a floor are packed, `null` for a field with no faces to pack. Triangles are packed with their bases
 *  horizontal, so a field turned a quarter (`r90`, `r270`) is not offered. */
export function compactKindOf(config: Pick<FieldConfig, "shape" | "orientation">): CompactKind | null {
  switch (config.shape.shape) {
    case "box": return "rectangles";
    case "tetrahedron":
    case "octahedron":
    case "icosahedron": return config.orientation === undefined || config.orientation === "r0" || config.orientation === "r180" ? "triangles" : null;
    default: return null;
  }
}

export interface CompactUpdate {
  elementId: string;
  offset: { x: number; y: number };
  rotation: FaceTurn;
  /** Set for interlocked triangles: their square backdrops would paint over the neighbours, so they get a radius one. */
  backdropRadius?: number;
}

/** The backdrop radius, in cell sides, of faces packed as interlocked triangles. */
export const TRIANGLE_BACKDROP_RADIUS = 0.5;

/** Why a composition cannot be made compact: fewer than two areas to arrange. */
export type CompactProblem = "no_faces";

export type CompactPlan = { ok: true; updates: CompactUpdate[] } | { ok: false; problem: CompactProblem };

export interface WorldBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The areas a compaction moves: the visible, unlocked maze areas of `elements` that resolve. */
export function compactableAreas(elements: readonly CompositionElement[]): CompositionElement[] {
  return elements.filter((e) => e.type === MAZE_AREA_TYPE_ID && e.visible && !e.locked);
}

/** Whether `elements` hold areas to arrange, or why not (a cheap check of the element data). */
export function compactProblem(elements: readonly CompositionElement[]): CompactProblem | null {
  return compactableAreas(elements).length >= 2 ? null : "no_faces";
}

interface Face {
  element: CompositionElement;
  data: MazeAreaData;
  /** Where the area's frame (or, for a triangle, its cells' box) lies on the canvas now, the offset applied. */
  box: WorldBox;
  apexUp: boolean;
  triangle: boolean;
}

/** The area's cells' box on the canvas, its side of one cell, and whether it is a face of a polyhedron whose bases are horizontal. */
function faceOf(state: MazeAreaInputs, element: CompositionElement, boxOf: (element: CompositionElement) => WorldBox | null): (Face & { cellSide: number }) | null {
  const data = element.data as MazeAreaData;
  const resolved = resolveMazeArea(state, data);
  if (!resolved.ok || resolved.cells.length === 0) return null;
  const own = cellBounds(resolved.cells, resolved.cfg);
  const one = cellBounds([resolved.cells[0]], resolved.cfg);
  const triangle = data.area !== null && compactKindOf(resolved.cfg) === "triangles";
  const mid = (own.minY + own.maxY) / 2;
  const meanY = resolved.cells.reduce((sum, [x, y]) => sum + getCellCenter(x, y, resolved.cfg).y, 0) / resolved.cells.length;
  const cells = { minX: own.minX + data.offset.x, maxX: own.maxX + data.offset.x, minY: own.minY + data.offset.y, maxY: own.maxY + data.offset.y };
  const frame = boxOf(element);
  if (!frame) return null;
  return {
    element,
    data,
    // A triangle is placed by its cells (its apex and base set the slots); anything else by its frame.
    box: triangle ? cells : frame,
    // The mass of an up-pointing triangle lies low (screen Y grows downward).
    apexUp: meanY > mid,
    triangle,
    cellSide: one.maxX - one.minX,
  };
}

/** Where the areas are arranged to: the shape of the area they should fill (its width to height) and, when it lies somewhere fixed (the printable
 *  area of the shown paper layout), the point the arrangement is centred at; without it, where the areas lie now. */
export interface CompactTarget {
  aspect: number;
  centre?: { x: number; y: number };
}

/** The new offset and rotation of every area. `target` is the sheet's printable area; `boxOf` gives an area's frame on the canvas (the
 *  offset applied). When every area is a face of a polyhedron with horizontal bases the triangles are packed between each other, otherwise
 *  every area is a rectangle, its frame. The packing is centred where the areas lie now. */
export function planCompactComposition(state: MazeAreaInputs, elements: readonly CompositionElement[], target: CompactTarget, boxOf: (element: CompositionElement) => WorldBox | null): CompactPlan {
  const faces = compactableAreas(elements).flatMap((element) => faceOf(state, element, boxOf) ?? []);
  if (faces.length < 2) return { ok: false, problem: "no_faces" };
  const gap = COMPACT_GAP_CELLS * faces[0].cellSide;
  const triangles = faces.every((f) => f.triangle);
  const packing = triangles
    ? packTriangles(faces.map((f) => ({ apexUp: f.apexUp })), Math.max(...faces.map((f) => f.box.maxX - f.box.minX)), gap, target.aspect)
    : packRectangles(faces.map((f) => ({ width: f.box.maxX - f.box.minX, height: f.box.maxY - f.box.minY })), gap, target.aspect);
  const union = {
    minX: Math.min(...faces.map((f) => f.box.minX)), maxX: Math.max(...faces.map((f) => f.box.maxX)),
    minY: Math.min(...faces.map((f) => f.box.minY)), maxY: Math.max(...faces.map((f) => f.box.maxY)),
  };
  const centre = target.centre ?? { x: (union.minX + union.maxX) / 2, y: (union.minY + union.maxY) / 2 };
  const originX = centre.x - packing.width / 2;
  const originY = centre.y - packing.height / 2;
  const updates = faces.map((face, i): CompactUpdate => {
    const placed = packing.faces[i];
    const centreX = (face.box.minX + face.box.maxX) / 2;
    const centreY = (face.box.minY + face.box.maxY) / 2;
    return {
      elementId: face.element.id,
      offset: { x: face.data.offset.x + originX + placed.cx - centreX, y: face.data.offset.y + originY + placed.cy - centreY },
      rotation: placed.turn,
      ...(triangles && { backdropRadius: TRIANGLE_BACKDROP_RADIUS }),
    };
  });
  return { ok: true, updates };
}
