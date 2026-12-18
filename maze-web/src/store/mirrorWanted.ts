import type { MazeStore } from "./storeTypes";
import { fieldToolsActive } from "./fieldEditTarget";

/** Whether the mirror tool is live: the shape tools are on (the custom field editor or a zone edit) with the mirror primitive picked. */
export function mirrorWanted(state: MazeStore): boolean {
  return fieldToolsActive(state) && state.floorFields[state.activeFloorId]?.fieldPrimitive === "mirror";
}
