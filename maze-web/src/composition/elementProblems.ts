import type { MazeStore } from "../store/storeTypes";
import * as m from "~/paraglide/messages";
import type { CompositionElement } from "./compositionModel";
import { IMAGE_TYPE_ID, type ImageData } from "./imageData";
import { imageStatus, isLocalImageUrl } from "./imageSource";
import { WALKTHROUGH_TYPE_ID, type WalkthroughData } from "./walkthroughData";
import { walkthroughProblem } from "./walkthroughRoute";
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
  if (element.type === WALKTHROUGH_TYPE_ID) {
    switch (walkthroughProblem(state, element.data as WalkthroughData)) {
      case "no_route": return m["composition.walkthrough.problem.no_route"]();
      case "letters_not_square": return m["composition.walkthrough.problem.letters_not_square"]();
      case "overflow": return m["composition.walkthrough.problem.overflow"]();
      case "symbols_touch": return m["composition.walkthrough.problem.symbols_touch"]();
      case null: return null;
    }
  }
  if (element.type !== MAZE_AREA_TYPE_ID) return null;
  switch (mazeAreaProblem(state, element.data as MazeAreaData)) {
    case "floor_missing": return m["composition.area.problem.floor_missing"]();
    case "unavailable": return m["composition.area.problem.unavailable"]();
    case "part_missing": return m["composition.area.problem.part_missing"]();
    case null: return null;
  }
}

/** The visible walkthroughs of the active composition that are not fully drawn, with the reason (GitHub issue #1103). They are listed
 *  among the export warnings and counted in the Image Export card's status. */
export function walkthroughWarnings(state: MazeStore): { elementId: string; name: string; message: string }[] {
  const composition = state.compositions.find((c) => c.id === state.activeCompositionId);
  const result: { elementId: string; name: string; message: string }[] = [];
  for (const element of composition?.elements ?? []) {
    if (!element.visible || element.type !== WALKTHROUGH_TYPE_ID) continue;
    const message = elementProblem(element, state);
    if (message) result.push({ elementId: element.id, name: element.name, message });
  }
  return result;
}
