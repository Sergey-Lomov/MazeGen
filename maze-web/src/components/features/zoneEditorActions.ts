import { useMazeStore } from "../../store/mazeStore";

/** "Add zone" of the zones feature card (`"root"`: the manual list becomes the root of the stack) and of the
 *  manual zones list (`"push"`: the editor goes over the list that is already there). A new zone that is
 *  still being edited is kept (`addManualZone` changes nothing then) and its editor comes back on top. */
export function startNewZone(from: "root" | "push" = "root"): void {
  const s = useMazeStore.getState();
  s.setZonesListMode("manual");
  if (from === "root") s.replacePanels("zones", {});
  s.addManualZone();
}

/** "Add group" of the groups list: opens the editor of a new group over the list. A new group that is still being
 *  edited is kept (`addZoneGroup` changes nothing then) and its editor comes back on top. */
export function startNewGroup(): void {
  useMazeStore.getState().addZoneGroup();
}
