import type { MazeStore } from "../../store/storeTypes";
import type { CompositionElement } from "../../composition/compositionModel";
import { TEXT_TYPE_ID, textFrameCorners, type TextData } from "../../composition/textData";
import type { MazeAreaData } from "../../composition/mazeAreaData";
import { compositionShowsMaze } from "../../composition/elementTypes";
import { resolveMazeArea } from "../../composition/mazeArea";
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

/** The cells of the area (the cut sheet's region for a whole floor with cut lines), grown by the mode's margin and moved
 *  by the element's offset. An unresolved area draws nothing. */
function mazeAreaBounds(raw: unknown, state: BoundsState, margin: () => ExportMargin): WorldBox | null {
  const data = raw as MazeAreaData;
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
  const { offset } = data;
  if (plan) {
    const b = plan.bounds;
    return { minX: b.minX + offset.x, minY: b.minY + offset.y, maxX: b.maxX + offset.x, maxY: b.maxY + offset.y };
  }
  const box = cellBounds(area.cells, area.cfg);
  const m = margin();
  return {
    minX: box.minX - m.left + offset.x,
    minY: box.minY - m.top + offset.y,
    maxX: box.maxX + m.right + offset.x,
    maxY: box.maxY + m.bottom + offset.y,
  };
}

const ELEMENT_BOUNDS: Record<string, ElementBounds> = {
  [TEXT_TYPE_ID]: textBounds,
  maze_area: mazeAreaBounds,
};

/** The outline of the element's own frame, as a closed polygon in world units: a text's turned frame, the box of any other
 *  element. `null` when the element draws nothing. It is what the canvas marks around the element selected in the list. */
export function elementFrame(element: CompositionElement, state: BoundsState, margin: () => ExportMargin): { x: number; y: number }[] | null {
  if (element.type === TEXT_TYPE_ID) return textFrameCorners(element.data as TextData);
  const box = ELEMENT_BOUNDS[element.type]?.(element.data, state, margin);
  if (!box) return null;
  return [{ x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY }, { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY }];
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
