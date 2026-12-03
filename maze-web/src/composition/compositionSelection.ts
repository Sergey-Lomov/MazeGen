import type { MazeStore } from "../store/storeTypes";
import { compositionActive } from "./elementTypes";

/** Whether a composition panel (the element list or an element's edit panel) is the one shown on the side panel stack. */
export function compositionPanelOnTop(state: Pick<MazeStore, "compositionListOnTop" | "compositionEditOnTop">): boolean {
  return state.compositionListOnTop || state.compositionEditOnTop;
}

/** The selected element's id while the canvas lets it act: on the export card with a composition panel on top; else `null`. With
 *  another panel on top the selection is kept but dormant: not outlined, not edited, not changed by clicks. */
export function activeSelectedElementId(state: Pick<MazeStore, "openCard" | "selectedCompositionElementId" | "compositionListOnTop" | "compositionEditOnTop">): string | null {
  return compositionActive(state) && compositionPanelOnTop(state) ? state.selectedCompositionElementId : null;
}
