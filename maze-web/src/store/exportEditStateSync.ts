import type { StoreApi } from "zustand";
import type { MazeStore } from "./storeTypes";

/** The floor-label drag (export card) has no panel to restore, so it ends when another card opens (GitHub issue #947).
 * The connector editor is not touched: its panel stays in the Rendering stack and the canvas gates its input by card. */
export function installExportEditStateSync(store: StoreApi<MazeStore>): void {
  store.subscribe((state, prev) => {
    if (state.openCard === prev.openCard) return;
    if (state.openCard === "image_export") return;
    if (state.floorLabelDrag !== null) state.finishFloorLabelDrag();
  });
}
