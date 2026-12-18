import type { MazeState } from "./storeTypes";
import { selectActivePanelUid, topEntryOfKind } from "./sidePanelSelectors";

type Slice = Pick<MazeState, "openCard" | "panelStacks" | "overlays">;

/** The point whose "Manage split nodes" panel is open on the preset stage (GitHub issue #1116: the panel
 *  entry is the single source of it), or `null`. */
export function selectPresetFocusedPoint(state: Slice): [number, number] | null {
  return topEntryOfKind(state, "preset-split-nodes", "preset_connections")?.params.point ?? null;
}

/** The point whose "Manage split nodes" panel is open in post-edit, or `null`. */
export function selectPostEditFocusedPoint(state: Slice): [number, number] | null {
  return topEntryOfKind(state, "post-edit-split-nodes", "post_edit")?.params.point ?? null;
}

/** True while that panel is covered by another panel on top of it: its cell outline is then hidden. */
export function selectPostEditFocusedPointCovered(state: Slice): boolean {
  const entry = topEntryOfKind(state, "post-edit-split-nodes", "post_edit");
  return entry !== null && !(state.openCard === "post_edit" && selectActivePanelUid(state) === entry.uid);
}
