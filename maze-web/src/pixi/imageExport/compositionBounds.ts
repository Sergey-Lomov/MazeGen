import type { MazeStore } from "../../store/storeTypes";
import type { CompositionElement } from "../../composition/compositionModel";
import { IMAGE_TYPE_ID } from "../../composition/imageData";
import { WALKTHROUGH_TYPE_ID } from "../../composition/walkthroughData";
import { TEXT_TYPE_ID, textFrameCorners, type TextData } from "../../composition/textData";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "../../composition/mazeAreaData";
import { CANVAS_EDITED_TYPE_IDS, SHAPE_TYPE_IDS, shapeBox, type CanvasEditedData, type Point } from "../../composition/shapeData";
import { pointInPolygon, shapeFrameBox, shapeHit } from "../../composition/shapeEdit";
import { boxCentre, boxCorners, isRotatable, toLocal, toWorld, worldBox, type RotationFrame } from "../../composition/elementRotation";
import { compositionShowsMaze } from "../../composition/elementTypes";
import { resolveMazeArea } from "../../composition/mazeArea";
import { areaFrameBox } from "../../composition/mazeAreaFrame";
import { cellBounds } from "../../domain/tessellationGeometry";
import { floorView } from "../floorView";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";
import { activeFloorNodes, resolveCutPlan } from "./exportContent";

/** A box in the main canvas's world units. */
export interface WorldBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** What the bounds read of the store. */
export type BoundsState = MazeStore;

/** Bounds of one element type's picture, or `null` when it draws nothing. One entry per element type id with a display
 *  (`COMPOSITION_ELEMENT_DISPLAYS`); a type without one has no bounds and does not take part in the fit. */
type ElementBounds = (data: unknown, state: BoundsState, margin: () => ExportMargin) => WorldBox | null;

/** The text's frame (before the element's rotation). The text itself may run outside the frame. */
function textBounds(raw: unknown): WorldBox {
  const corners = textFrameCorners(raw as TextData);
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** The box of the area's picture in the floor's own coordinates, the offset not applied: the cells of the area (the cut sheet's
 *  region for a whole floor with cut lines), grown by the mode's margin. An unresolved area has none. */
export function mazeAreaPictureBox(data: MazeAreaData, state: BoundsState, margin: () => ExportMargin): WorldBox | null {
  const area = resolveMazeArea(state, data);
  if (!area.ok || area.cells.length === 0) return null;
  const floor = floorView(state, data.floorId);
  const plan = area.whole && floor && floor.nodes.length > 0
    ? resolveCutPlan({
      cfg: floor.activeFieldConfig,
      floorId: data.floorId,
      topology: floor.floorTopology[data.floorId],
      cuts: floor.pngExportSettings.cuts,
      floorNodes: activeFloorNodes(floor),
      margin,
    })
    : null;
  if (plan) {
    const b = plan.bounds;
    return { minX: b.minX, minY: b.minY, maxX: b.maxX, maxY: b.maxY };
  }
  const box = cellBounds(area.cells, area.cfg);
  const m = margin();
  return { minX: box.minX - m.left, minY: box.minY - m.top, maxX: box.maxX + m.right, maxY: box.maxY + m.bottom };
}

/** The area's frame in the floor's own coordinates: its picture box, or the frame's size around that box's centre. */
export function mazeAreaFrameBox(data: MazeAreaData, picture: WorldBox): WorldBox {
  return areaFrameBox(picture, data.frame);
}

/** The area's box on the canvas: its frame moved by the element's offset. An unresolved area draws nothing. */
function mazeAreaBounds(raw: unknown, state: BoundsState, margin: () => ExportMargin): WorldBox | null {
  const data = raw as MazeAreaData;
  const picture = mazeAreaPictureBox(data, state, margin);
  if (!picture) return null;
  const f = mazeAreaFrameBox(data, picture);
  const { offset } = data;
  return { minX: f.minX + offset.x, minY: f.minY + offset.y, maxX: f.maxX + offset.x, maxY: f.maxY + offset.y };
}

const ELEMENT_BOUNDS: Record<string, ElementBounds> = {
  [TEXT_TYPE_ID]: textBounds,
  ...Object.fromEntries([...SHAPE_TYPE_IDS, IMAGE_TYPE_ID, WALKTHROUGH_TYPE_ID].map((id): [string, ElementBounds] => [id, (data) => shapeBox(id, data)])),
  maze_area: mazeAreaBounds,
};

/** Boxes computed during the running `withBoxCache` scope, by the identity of the element's data (a maze area's box resolves its cells and
 *  the cut plan, which is the dear part, and one pass asks for it several times). */
let boxCache: Map<unknown, WorldBox | null> | null = null;

/** Runs `work` with element boxes cached for its duration. The state and the margin must not change while it runs; a nested scope starts
 *  a cache of its own, as the work it runs may change the store. */
export function withBoxCache<T>(work: () => T): T {
  const outer = boxCache;
  boxCache = new Map();
  try {
    return work();
  } finally {
    boxCache = outer;
  }
}

/** What a maze area's box is computed from besides its data: the floors, their topology and cuts, the tessellation, and what the mode's
 *  margin is measured from (the margin itself is not called, the scene measures it off the drawn geometry). */
export function mazeAreaEnvironment(state: BoundsState): unknown[] {
  return [
    state.activeRenderMode, state.vectorByWallsSettings, state.vectorByCorridorsSettings, state.edges, state.routeInfo,
    state.floorFields, state.floorTopology, state.tessellationKind, state.tessellationParams,
    state.hexOrientation, state.triOrientation, state.smoothPrimitives, state.pngExportSettings, state.nodes, state.activeFloorId,
  ];
}

/** The boxes of the maze areas, by the identity of their data, kept across scopes until their environment changes: resolving an area's
 *  cells and cut plan is O(cells), and every store update (a drag of a shape's point, say) asks for the box of every area. */
let areaBoxes = new WeakMap<object, WorldBox | null>();
let areaBoxesEnvironment: unknown[] = [];

function syncAreaBoxes(state: BoundsState): void {
  const environment = mazeAreaEnvironment(state);
  if (environment.every((ref, i) => ref === areaBoxesEnvironment[i])) return;
  areaBoxesEnvironment = environment;
  areaBoxes = new WeakMap();
}

function boundsOf(type: string, data: unknown, state: BoundsState, margin: () => ExportMargin): WorldBox | null {
  const compute = ELEMENT_BOUNDS[type];
  if (!compute) return null;
  const key = data as object;
  if (boxCache?.has(key)) return boxCache.get(key)!;
  let box: WorldBox | null;
  if (type === MAZE_AREA_TYPE_ID) {
    syncAreaBoxes(state);
    if (areaBoxes.has(key)) box = areaBoxes.get(key)!;
    else areaBoxes.set(key, (box = compute(data, state, margin) ?? null));
  } else {
    box = compute(data, state, margin) ?? null;
  }
  boxCache?.set(key, box);
  return box;
}

/** The box of one element's picture, `null` when it draws nothing or its type has no bounds. */
export function elementBox(type: string, data: unknown, state: BoundsState, margin: () => ExportMargin): WorldBox | null {
  return boundsOf(type, data, state, margin);
}

/** The box whose anchor the element turns about, in its own frame (before its rotation): the box its anchor lies on for what the
 *  canvas edits (`shapeFrameBox`: the geometry, not the stroke, so editing the stroke never moves the element), the picture's box
 *  for any other. `null` when the element draws nothing. */
export function rotationBox(element: CompositionElement, state: BoundsState, margin: () => ExportMargin): WorldBox | null {
  if (CANVAS_EDITED_TYPE_IDS.includes(element.type)) return shapeFrameBox(element.type, element.data as CanvasEditedData);
  return boundsOf(element.type, element.data, state, margin) ?? null;
}

/** How the element is turned on the canvas; `null` while it is upright (or cannot be turned, or draws nothing). */
export function rotationFrame(element: CompositionElement, state: BoundsState, margin: () => ExportMargin): RotationFrame | null {
  if (element.rotation === 0 || !isRotatable(element.type)) return null;
  const box = rotationBox(element, state, margin);
  return box ? { centre: boxCentre(box), rotation: element.rotation } : null;
}

/** How far above the top edge of the element's frame the rotation handle sits, in screen pixels. */
const ROTATION_HANDLE_OFFSET_PX = 26;

/** The rotation handle of an unlocked, rotatable element, on the canvas: the middle of its frame's top edge (`edge`), the handle
 *  a fixed screen distance above it along the frame's own up (`handle`), and the centre it turns about. `scale` is the viewport's
 *  zoom, which keeps the distance constant on screen. `null` for a locked element, a type that cannot be turned and one with no box. */
export function rotationHandle(element: CompositionElement, state: BoundsState, margin: () => ExportMargin, scale: number): { edge: Point; handle: Point; centre: Point } | null {
  if (element.locked || !isRotatable(element.type)) return null;
  const box = rotationBox(element, state, margin);
  if (!box) return null;
  const frame: RotationFrame = { centre: boxCentre(box), rotation: element.rotation };
  const edge = { x: frame.centre.x, y: box.minY };
  const handle = { x: frame.centre.x, y: box.minY - ROTATION_HANDLE_OFFSET_PX / Math.max(scale, 1e-9) };
  return { edge: toWorld(frame, edge), handle: toWorld(frame, handle), centre: frame.centre };
}

/** The outline of the element's own frame, as a closed polygon in world units: a text's frame, the box of any other
 *  element except a shape, which has no frame, turned by the element's rotation. `null` when the element draws nothing. It is what the
 *  canvas marks around the element selected in the list. */
export function elementFrame(element: CompositionElement, state: BoundsState, margin: () => ExportMargin): { x: number; y: number }[] | null {
  const frame = rotationFrame(element, state, margin);
  if (element.type === TEXT_TYPE_ID) return textFrameCorners(element.data as TextData).map((p) => toWorld(frame, p));
  // A shape is outlined by its own line instead (`CompositionLayer`), not by a frame.
  if (CANVAS_EDITED_TYPE_IDS.includes(element.type)) return null;
  const box = boundsOf(element.type, element.data, state, margin);
  if (!box) return null;
  return boxCorners(box).map((p) => toWorld(frame, p));
}

/** Whether a world point (with a grab tolerance in world units) lies on the element's picture: on a shape's line or inside a
 *  closed one, inside a text's frame, inside any other element's box. The point is turned back into the element's own frame first. */
function elementHit(element: CompositionElement, state: BoundsState, margin: () => ExportMargin, world: { x: number; y: number }, tolerance: number): boolean {
  const p = toLocal(rotationFrame(element, state, margin), world);
  if (CANVAS_EDITED_TYPE_IDS.includes(element.type)) return shapeHit(element.type, element.data as CanvasEditedData, p, tolerance);
  if (element.type === TEXT_TYPE_ID) return pointInPolygon(p, textFrameCorners(element.data as TextData));
  const box = boundsOf(element.type, element.data, state, margin);
  return !!box && p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
}

/** The top-most visible element of the active composition under a world point, or `null` when the point misses them all. Later
 *  elements draw above earlier ones, so the search runs from the end. A locked element is skipped, so what lies under it can be picked. */
export function pickCompositionElement(state: BoundsState, margin: () => ExportMargin, p: { x: number; y: number }, tolerance: number): string | null {
  const elements = state.compositions.find((c) => c.id === state.activeCompositionId)?.elements ?? [];
  for (let i = elements.length - 1; i >= 0; i--) {
    const element = elements[i];
    if (element.visible && !element.locked && elementHit(element, state, margin, p, tolerance)) return element.id;
  }
  return null;
}

/** The box the whole active composition occupies on the main canvas: the union of its visible elements' pictures, turned ones included. `null`
 *  when no element draws anything, and also while the composition still shows the active floor's own picture
 *  (`compositionShowsMaze`), which the editor's own fit and export frame already measure. */
export function compositionBounds(state: BoundsState, margin: () => ExportMargin): WorldBox | null {
  if (compositionShowsMaze(state)) return null;
  const composition = state.compositions.find((c) => c.id === state.activeCompositionId);
  let union: WorldBox | null = null;
  for (const element of composition?.elements ?? []) {
    if (!element.visible) continue;
    const local = boundsOf(element.type, element.data, state, margin);
    if (!local) continue;
    // A turned element takes the box of its turned picture.
    const box = worldBox(rotationFrame(element, state, margin), local);
    union = union
      ? { minX: Math.min(union.minX, box.minX), minY: Math.min(union.minY, box.minY), maxX: Math.max(union.maxX, box.maxX), maxY: Math.max(union.maxY, box.maxY) }
      : box;
  }
  return union;
}
