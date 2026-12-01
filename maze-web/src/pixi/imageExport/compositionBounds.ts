import type { MazeStore } from "../../store/storeTypes";
import type { TestTextData } from "../../composition/elementTypes";
import type { MazeAreaData } from "../../composition/mazeAreaData";
import { compositionShowsMaze } from "../../composition/elementTypes";
import { resolveMazeArea } from "../../composition/mazeArea";
import { cellBounds } from "../../domain/tessellationGeometry";
import { floorView } from "../floorView";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";
import { activeFloorNodes, resolveCutPlan } from "./exportContent";
import { testTextLayout } from "./testTextLayout";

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

/** The glyph ink of the line, as the display draws it (`testTextLayout`). */
function testTextBounds(raw: unknown): WorldBox {
  const d = raw as TestTextData;
  const { width, height } = testTextLayout(d);
  return { minX: d.x, minY: d.y, maxX: d.x + width, maxY: d.y + height };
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
  test_text: testTextBounds,
  maze_area: mazeAreaBounds,
};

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
