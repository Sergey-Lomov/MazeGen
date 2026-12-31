import type { FieldConfig } from "../fieldConfig";
import { alignGridOriginToBox, type GridBox } from "./compositionGrid";
import type { MazeAreaData } from "./mazeAreaData";
import type { Point } from "./shapeData";

/** The grid origin that puts the grid's cell (0, 0) on a maze area's cell (0, 0): the area draws its floor's cells moved by its
 *  offset, so the grid moved by the same offset lines up with it. */
export function gridOriginByArea(area: { data: unknown }): Point {
  return { ...(area.data as MazeAreaData).offset };
}

/** The grid origin that centres a cell on the sheet with the least move from `current`, or `null` while the sheet's box is unknown. */
export function gridOriginBySheet(sheet: GridBox | null, cfg: FieldConfig, current: Point): Point | null {
  return sheet && alignGridOriginToBox(sheet, cfg, current);
}
