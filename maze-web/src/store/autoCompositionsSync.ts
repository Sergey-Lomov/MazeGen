import type { StoreApi } from "zustand";
import type { MazeStore } from "./storeTypes";

/** Keeps auto compositions (GitHub issue #1106) in step with the floors: added, removed, reordered or renamed floors, and floors whose enclosed parts change, reshape
 *  the compositions while they are on. */
export function installAutoCompositionsSync(store: StoreApi<MazeStore>): void {
  store.subscribe((state, prev) => {
    if (state.autoCompositions && (state.floors !== prev.floors || state.floorTopology !== prev.floorTopology || state.floorFields !== prev.floorFields)) state.updateAutoCompositions();
  });
}
