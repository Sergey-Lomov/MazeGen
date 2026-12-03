import type { MazeStore } from "../store/storeTypes";
import * as m from "~/paraglide/messages";
import type { CompositionElement } from "./compositionModel";
import { IMAGE_TYPE_ID, type ImageData } from "./imageData";
import { imageStatus, isLocalImageUrl } from "./imageSource";
import { mazeAreaProblem } from "./mazeArea";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "./mazeAreaData";

/** Why an image's picture cannot be drawn, `null` while it loads or is fine. A local file and a URL fail for different reasons, so
 *  they get different messages. */
export function imageProblemMessage(url: string): string | null {
  if (imageStatus(url) !== "failed") return null;
  return isLocalImageUrl(url) ? m["composition.image.problem.local"]() : m["composition.image.problem.url"]();
}

/** The reason an element cannot be drawn right now, shown as a warning in the list; `null` while it is fine. Elements
 *  whose data depends on the project (a maze area on its floor and part) can turn invalid after edits or regeneration:
 *  they stay in the list, marked, and are not rendered (GitHub issue #1100). */
export function elementProblem(element: CompositionElement, state: MazeStore): string | null {
  if (element.type === IMAGE_TYPE_ID) return imageProblemMessage((element.data as ImageData).url);
  if (element.type !== MAZE_AREA_TYPE_ID) return null;
  switch (mazeAreaProblem(state, element.data as MazeAreaData)) {
    case "floor_missing": return m["composition.area.problem.floor_missing"]();
    case "unavailable": return m["composition.area.problem.unavailable"]();
    case "part_missing": return m["composition.area.problem.part_missing"]();
    case null: return null;
  }
}
