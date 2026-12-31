import type { StoreApi } from "zustand";
import type { MazeStore } from "./storeTypes";
import { sameTessellation, tessellationOf } from "./storeHelpers";
import { PANEL_BEHAVIOR } from "./panelBehavior";
import { mirrorWanted } from "./mirrorWanted";
import { hasPanelOfKind } from "./sidePanelSelectors";

/** An entry whose target no longer exists removes itself, with everything opened from it (GitHub issue
 *  #1116): a deleted composition element, a finished draft, a point that is no longer a split node. Checked
 *  after every state change of the open feature's stack, so a panel never has to watch its own target.
 *  Switching card validates the incoming stack too (`enterFeature`), before its panels mount. */
export function installPanelStaleSync(store: StoreApi<MazeStore>): void {
  let checking = false;
  // A split-node panel is drawn for one tessellation and orientation: when they change it addresses faces that no longer exist.
  store.subscribe((state, prev) => {
    if (state.hexOrientation === prev.hexOrientation && state.triOrientation === prev.triOrientation
      && state.tessellationKind === prev.tessellationKind && (state.tessellationParams === prev.tessellationParams
        || sameTessellation(tessellationOf(state), tessellationOf(prev)))) return;
    for (const stack of Object.values(state.panelStacks)) {
      for (const entry of stack ?? []) {
        if (entry.kind === "preset-split-nodes" || entry.kind === "post-edit-split-nodes") store.getState().closePanel(entry.uid, "stale");
      }
    }
  });
  // The mirror tool panel is shown while the shape tools are live with the mirror primitive picked (the field editor or a zone edit).
  store.subscribe((state) => {
    if (!mirrorWanted(state) || hasPanelOfKind(state, "mirror")) return;
    state.pushPanel("mirror", {});
  });
  store.subscribe((state) => {
    if (checking) return;
    const stack = state.panelStacks[state.openCard];
    if (!stack || stack.length === 0) return;
    const stale = stack.find((entry) => PANEL_BEHAVIOR[entry.kind].isValid?.(entry as never, state) === false);
    if (!stale) return;
    checking = true;
    try {
      // One at a time: closing an entry can end others and change what is still valid.
      let current = stale;
      for (let guard = 0; guard < 64; guard += 1) {
        store.getState().closePanel(current.uid, "stale");
        const s = store.getState();
        const next = (s.panelStacks[s.openCard] ?? []).find((entry) => PANEL_BEHAVIOR[entry.kind].isValid?.(entry as never, s) === false);
        if (!next) break;
        current = next;
      }
    } finally {
      checking = false;
    }
  });
}
