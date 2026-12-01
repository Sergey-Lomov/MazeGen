import { useMazeStore } from "../store/mazeStore";
import type { MazeStore } from "../store/storeTypes";
import type { FieldConfig } from "../fieldConfig";
import { floorTessellationOf } from "../store/storeHelpers";
import { resolveFieldConfig } from "../domain/tessellationCells";

/** Where a renderer or an overlay reads the state it draws. The live store state draws the active floor; a floor view
 *  (`floorStateSource`) draws another floor the same way, so one drawing code serves both (GitHub issue #1100). */
export type StateSource = () => MazeStore;

export const liveState: StateSource = () => useMazeStore.getState();

/** Maps the live store state to the state a consumer draws. */
export type StateView = (state: MazeStore) => MazeStore;

export const liveView: StateView = (state) => state;

const resolved = new WeakMap<FieldConfig, Map<boolean, MazeStore["activeFieldConfig"]>>();

function resolvedConfig(cfg: FieldConfig, smooth: boolean): MazeStore["activeFieldConfig"] {
  let bySmooth = resolved.get(cfg);
  if (!bySmooth) resolved.set(cfg, (bySmooth = new Map()));
  let value = bySmooth.get(smooth);
  if (!value) bySmooth.set(smooth, (value = resolveFieldConfig(cfg, smooth)));
  return value;
}

const views = new WeakMap<MazeStore, Map<string, MazeStore>>();

/** `state` seen as if `floorId` were the active floor: the fields the drawing code reads for "the active floor"
 *  (`activeFloorId`, `activeFieldConfig`) name that floor, the rest is shared. The same object is returned for the
 *  same state and floor, and the active floor's own view is the state itself, so change checks by reference keep working.
 *  `null` for a floor that does not exist. */
export function floorView(state: MazeStore, floorId: string): MazeStore | null {
  if (!state.floorFields[floorId]) return null;
  if (floorId === state.activeFloorId) return state;
  let byFloor = views.get(state);
  if (!byFloor) views.set(state, (byFloor = new Map()));
  let view = byFloor.get(floorId);
  if (!view) {
    view = { ...state, activeFloorId: floorId, activeFieldConfig: resolvedConfig(floorTessellationOf(state, floorId), state.smoothPrimitives) };
    byFloor.set(floorId, view);
  }
  return view;
}

/** The view of `floorId`. A floor that no longer exists keeps the live state: its consumers are expected to be gone
 *  by then (the element is invalid and not drawn). */
export function floorViewOf(floorId: string): StateView {
  return (state) => floorView(state, floorId) ?? state;
}

/** A state source drawing `floorId`. */
export function floorStateSource(floorId: string): StateSource {
  const view = floorViewOf(floorId);
  return () => view(useMazeStore.getState());
}
