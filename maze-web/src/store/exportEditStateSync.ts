import type { StoreApi } from "zustand";
import type { MazeStore } from "./storeTypes";

/** Canvas edit modes (connector editing on the Rendering card, floor-label drag on the export card) end when another
 * card opens, so returning to export starts with them off (GitHub issue #947). */
export function installExportEditStateSync(store: StoreApi<MazeStore>): void {
  store.subscribe((state, prev) => {
    if (state.openCard === prev.openCard) return;
    // The connector editor belongs to the Rendering card (the renderer's settings), the floor-label drag to the export card.
    if (state.openCard !== "rendering" && state.teleportConnectorEdit !== null) state.finishTeleportConnectorEdit();
    if (state.openCard === "image_export") return;
    if (state.floorLabelDrag !== null) state.finishFloorLabelDrag();
  });
}
