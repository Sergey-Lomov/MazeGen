import type { MazeStore } from "../../store/storeTypes";
import type { CompositionElement } from "../../composition/compositionModel";
import { IMAGE_TYPE_ID } from "../../composition/imageData";
import { WALKTHROUGH_TYPE_ID } from "../../composition/walkthroughData";
import { TEXT_TYPE_ID, textFrameCorners, type TextData } from "../../composition/textData";
import type { MazeAreaData } from "../../composition/mazeAreaData";
import { CANVAS_EDITED_TYPE_IDS, SHAPE_TYPE_IDS, shapeBox, type CanvasEditedData } from "../../composition/shapeData";
import { pointInPolygon, shapeHit } from "../../composition/shapeEdit";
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

/** The text's frame, turned by its rotation: the box of its corners. The text itself may run outside the frame. */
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

/** The box of one element's picture, `null` when it draws nothing or its type has no bounds. */
export function elementBox(type: string, data: unknown, state: BoundsState, margin: () => ExportMargin): WorldBox | null {
  return ELEMENT_BOUNDS[type]?.(data, state, margin) ?? null;
}

/** The outline of the element's own frame, as a closed polygon in world units: a text's turned frame, the box of any other
 *  element except a shape, which has no frame. `null` when the element draws nothing. It is what the canvas marks around the element selected in the list. */
export function elementFrame(element: CompositionElement, state: BoundsState, margin: () => ExportMargin): { x: number; y: number }[] | null {
  if (element.type === TEXT_TYPE_ID) return textFrameCorners(element.data as TextData);
  // A shape is outlined by its own line instead (`CompositionLayer`), not by a frame.
  if (CANVAS_EDITED_TYPE_IDS.includes(element.type)) return null;
  const box = ELEMENT_BOUNDS[element.type]?.(element.data, state, margin);
  if (!box) return null;
  return [{ x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY }, { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY }];
}

/** Whether a world point (with a grab tolerance in world units) lies on the element's picture: on a shape's line or inside a
 *  closed one, inside a text's turned frame, inside any other element's box. */
function elementHit(element: CompositionElement, state: BoundsState, margin: () => ExportMargin, p: { x: number; y: number }, tolerance: number): boolean {
  if (CANVAS_EDITED_TYPE_IDS.includes(element.type)) return shapeHit(element.type, element.data as CanvasEditedData, p, tolerance);
  if (element.type === TEXT_TYPE_ID) return pointInPolygon(p, textFrameCorners(element.data as TextData));
  const box = ELEMENT_BOUNDS[element.type]?.(element.data, state, margin);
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

/** The box the whole active composition occupies on the main canvas: the union of its visible elements' pictures. `null`
 *  when no element draws anything, and also while the composition still shows the active floor's own picture
 *  (`compositionShowsMaze`), which the editor's own fit and export frame already measure. */
export function compositionBounds(state: BoundsState, margin: () => ExportMargin): WorldBox | null {
  if (compositionShowsMaze(state)) return null;
  const composition = state.compositions.find((c) => c.id === state.activeCompositionId);
  let union: WorldBox | null = null;
  for (const element of composition?.elements ?? []) {
    if (!element.visible) continue;
    const box = ELEMENT_BOUNDS[element.type]?.(element.data, state, margin);
    if (!box) continue;
    union = union
      ? { minX: Math.min(union.minX, box.minX), minY: Math.min(union.minY, box.minY), maxX: Math.max(union.maxX, box.maxX), maxY: Math.max(union.maxY, box.maxY) }
      : box;
  }
  return union;
}
