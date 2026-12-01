import type { MazeStore } from "../store/storeTypes";
import * as m from "~/paraglide/messages";
import type { CompositionElement } from "./compositionModel";
import { mazeAreaProblem } from "./mazeArea";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "./mazeAreaData";

/** The reason an element cannot be drawn right now, shown as a warning in the list; `null` while it is fine. Elements
 *  whose data depends on the project (a maze area on its floor and part) can turn invalid after edits or regeneration:
 *  they stay in the list, marked, and are not rendered (GitHub issue #1100). */
export function elementProblem(element: CompositionElement, state: MazeStore): string | null {
  if (element.type !== MAZE_AREA_TYPE_ID) return null;
  switch (mazeAreaProblem(state, element.data as MazeAreaData)) {
    case "floor_missing": return m["composition.area.problem.floor_missing"]();
    case "unavailable": return m["composition.area.problem.unavailable"]();
    case "part_missing": return m["composition.area.problem.part_missing"]();
    case null: return null;
  }
}
