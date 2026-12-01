import type { MazeStore } from "../store/storeTypes";
import * as m from "~/paraglide/messages";
import type { CompositionElement } from "./compositionModel";
import { mazeAreaCellCount } from "./mazeArea";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "./mazeAreaData";
import { TEST_TEXT_TYPE, type TestTextData } from "./elementTypes";

/** The muted second line of an element's list cell: its kind, then what tells one element of that kind from another
 *  (the size in cells of a maze area, the text itself in quotes). An area that does not resolve shows only its kind. */
export function elementSummary(element: CompositionElement, state: MazeStore): string {
  switch (element.type) {
    case MAZE_AREA_TYPE_ID: {
      const cells = mazeAreaCellCount(state, element.data as MazeAreaData);
      return cells === null ? m["composition.type.maze_area"]() : m["composition.summary.maze_area"]({ cells });
    }
    case TEST_TEXT_TYPE.id:
      return m["composition.summary.text"]({ text: (element.data as TestTextData).text });
    default:
      return "";
  }
}
