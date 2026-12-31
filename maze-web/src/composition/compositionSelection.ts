import type { MazeStore } from "../store/storeTypes";
import { compositionEditing } from "./elementTypes";

/** The selected element's id while the canvas lets it act: on the Compositions card; else `null`. The element list may be closed.
 *  A picked element tool does not pause it: the element just placed stays selected and editable until a press that misses it
 *  starts the next one. */
export function activeSelectedElementId(state: Pick<MazeStore, "openCard" | "selectedCompositionElementId">): string | null {
  return compositionEditing(state) ? state.selectedCompositionElementId : null;
}
