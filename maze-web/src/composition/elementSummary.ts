import type { MazeStore } from "../store/storeTypes";
import * as m from "~/paraglide/messages";
import type { CompositionElement } from "./compositionModel";
import { mazeAreaCellCount } from "./mazeArea";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "./mazeAreaData";
import { IMAGE_TYPE_ID } from "./imageData";
import { GRID_TYPE_ID, type GridData } from "./gridData";
import { WALKTHROUGH_TYPE_ID } from "./walkthroughData";
import { TEXT_TYPE_ID, type TextData } from "./textData";
import {
  CIRCLE_TYPE_ID, CURVE_TYPE_ID, LINE_TYPE_ID, POLYGON_TYPE_ID, RECTANGLE_TYPE_ID, REGULAR_POLYGON_TYPE_ID,
  type PolygonData, type RegularPolygonData,
} from "./shapeData";

/** The muted second line of an element's list cell: its kind, then what tells one element of that kind from another
 *  (the size in cells of a maze area, the text itself in quotes). An area that does not resolve shows only its kind. */
export function elementSummary(element: CompositionElement, state: MazeStore): string {
  switch (element.type) {
    case MAZE_AREA_TYPE_ID: {
      const cells = mazeAreaCellCount(state, element.data as MazeAreaData);
      return cells === null ? m["composition.type.maze_area"]() : m["composition.summary.maze_area"]({ cells });
    }
    case TEXT_TYPE_ID:
      return m["composition.summary.text"]({ text: (element.data as TextData).text.replace(/\s*\n\s*/g, " ") });
    case REGULAR_POLYGON_TYPE_ID:
      return m["composition.summary.regular_polygon"]({ sides: (element.data as RegularPolygonData).sides });
    case POLYGON_TYPE_ID:
      return m["composition.summary.polygon"]({ points: (element.data as PolygonData).points.length });
    case LINE_TYPE_ID:
      return m["composition.type.line"]();
    case CURVE_TYPE_ID:
      return m["composition.type.curve"]();
    case CIRCLE_TYPE_ID:
      return m["composition.type.circle"]();
    case RECTANGLE_TYPE_ID:
      return m["composition.type.rectangle"]();
    case IMAGE_TYPE_ID:
      return m["composition.type.image"]();
    case WALKTHROUGH_TYPE_ID:
      return m["composition.type.walkthrough"]();
    case GRID_TYPE_ID:
      return gridSummary(element.data as GridData);
    default:
      return "";
  }
}

/** A grid's offset, or that it has none. */
function gridSummary(data: GridData): string {
  const { x, y } = data.offset;
  return x === 0 && y === 0
    ? m["composition.summary.grid_no_offset"]()
    : m["composition.summary.grid_offset"]({ x: Math.trunc(x), y: Math.trunc(y) });
}
