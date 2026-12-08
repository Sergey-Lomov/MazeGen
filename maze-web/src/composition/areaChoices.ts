import * as m from "~/paraglide/messages";
import { listFloorAreas, type MazeAreaInputs } from "./mazeArea";

/** One area a maze area element can show: the whole floor (`index` null) or one enclosed part of it, with its list label. */
export interface AreaChoice {
  floorId: string;
  floorTitle: string;
  index: number | null;
  /** Number of the part from 1; 0 for the whole floor. */
  part: number;
  label: string;
}

/** Every floor's whole and its enclosed parts, floor by floor, for the add dialog and the edit panel (GitHub issues #1100, #1105). */
export function listAreaChoices(state: MazeAreaInputs): AreaChoice[] {
  return listFloorAreas(state).flatMap((floor) => [
    { floorId: floor.floorId, floorTitle: floor.title, index: null, part: 0, label: m["composition.area_dialog.whole_floor"]() },
    ...floor.parts.map((part) => ({
      floorId: floor.floorId,
      floorTitle: floor.title,
      index: part.index,
      part: part.part,
      label: m["composition.area_dialog.part"]({ part: part.part, cells: part.cells }),
    })),
  ]);
}
