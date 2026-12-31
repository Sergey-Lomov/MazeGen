import type { MazeState } from "./storeTypes";
import { isKindActive } from "./sidePanelSelectors";

type MazeViewState = Pick<MazeState, "openCard" | "panelStacks" | "overlays">;

/** Whether the scenario map shows the maze instead of its own canvas (GitHub issue #1166): while a panel that works on the maze is on top
 *  (picking a position, a zone). The one place that decides it, so a later map or scheme mode of the feature plugs in here and nowhere else. */
export function scenarioMazeShown(state: MazeViewState): boolean {
  return state.openCard === "scenario_map"
    && (isKindActive(state, "scenario-position-pick") || isKindActive(state, "scenario-zone-target"));
}

/** Whether the preset connections view (the field with its presets) is on screen: its own card, or the scenario map while it shows the maze. */
export function presetViewShown(state: MazeViewState): boolean {
  return state.openCard === "preset_connections" || scenarioMazeShown(state);
}

/** The component the panels of the scenario map are working on, while the map shows the maze: the one to frame there. */
export function scenarioEditedComponentId(state: MazeViewState): string | null {
  if (!scenarioMazeShown(state)) return null;
  const stack = state.panelStacks.scenario_map ?? [];
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i];
    if (entry.kind === "scenario-position-pick" || entry.kind === "scenario-zone-target" || entry.kind === "scenario-component") return entry.params.componentId;
  }
  return null;
}
