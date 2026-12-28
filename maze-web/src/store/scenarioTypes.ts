import type { ScenarioView } from "../scenario/scenarioGeometry";
import type { PresetEndpoint } from "../domain/presetEndpoint";
import type { PickedScenarioPosition } from "../scenario/scenarioPositionPick";
import type { PanelCloseReason } from "./sidePanelTypes";
import type { PendingScenarioEdit } from "./scenarioEditGuard";
import type { ScenarioComponent, ScenarioComponentKind, ScenarioComponentSettingsPatch, ScenarioRouteConstraint, ScenarioVariable } from "../scenario/scenarioModel";

export type ScenarioTool = ScenarioComponentKind | "route_constraint" | null;

/** What is selected on the scenario map. */
export type ScenarioSelection = { kind: "component" | "route_constraint"; id: string } | null;

export interface ScenarioState {
  /** Saved with the project (GitHub issue #1158). */
  scenarioComponents: ScenarioComponent[];
  scenarioRouteConstraints: ScenarioRouteConstraint[];
  nextScenarioComponentNumber: number;
  nextScenarioRouteConstraintNumber: number;
  /** The variables of the scenario (GitHub issue #1162), sent to generation. */
  scenarioVariables: ScenarioVariable[];
  nextScenarioVariableId: number;
  /** The variable picked in the list: the components using it are highlighted on the map. */
  scenarioSelectedVariable: number | null;
  scenarioSelection: ScenarioSelection;
  /** Route constraint tool: the component picked as the constraint's source, waiting for the target; `null` while the tool is off. */
  scenarioRouteConstraintSource: string | null;
  /** The picked tool: a component type is placed by the next click on the map, `"route_constraint"` joins two clicked components; `null` is selection. */
  scenarioTool: ScenarioTool;
  /** The component whose removal waits for the user's confirmation; `null` while none does. */
  scenarioRemovalRequest: string | null;
  /** The route constraint whose removal waits for the confirmation of the user; `null` while none does. */
  scenarioRouteConstraintRemovalRequest: string | null;
  /** The variable as it was when its edit panel opened (`isNew`: just created), for the cross of the panel to go back to (GitHub issue #1166); `null` while none is edited. */
  scenarioVariableEditBase: { variable: ScenarioVariable; isNew: boolean } | null;
  /** The same for the component of the open settings panel. */
  scenarioComponentEditBase: { component: ScenarioComponent; isNew: boolean } | null;
  /** A scenario edit waiting for the confirmation that it discards the generation; `null` while none does. */
  scenarioEditConfirmation: PendingScenarioEdit | null;
  /** Dragging a card snaps its borders to the borders of the other cards. */
  scenarioSnap: boolean;
  /** Bumped by the fit-to-screen button; the scenario canvas fits the whole map into view on each change. */
  scenarioRefitTick: number;
  /** Bumped by the zoom readout of the status bar; the scenario canvas goes back to 100% around its center on each change. */
  scenarioZoomResetTick: number;
  /** Pan and zoom of the scenario canvas; its zoom is read by the status bar. */
  scenarioView: ScenarioView;
}

export interface ScenarioActions {
  /** Adds a component named by its type and the next free number ("Passage event 2"), and selects it. A second start or finish is refused. */
  addScenarioComponent: (kind: ScenarioComponentKind, x: number, y: number) => void;
  /** Ignored for the last start and the last finish. */
  removeScenarioComponent: (id: string) => void;
  /** Trims the name; a blank one is ignored. */
  renameScenarioComponent: (id: string, name: string) => void;
  /** Edits the placement and event settings of a component (GitHub issue #1160). */
  patchScenarioComponentSettings: (id: string, patch: ScenarioComponentSettingsPatch) => void;
  /** Commits a position picked on the maze to the component of the open `scenario-position-pick` panel and closes the panel (GitHub issue #1166). */
  completeScenarioPositionPick: (position: PickedScenarioPosition) => void;
  /** Opens the settings side panel of a component (an open one is retargeted). */
  openScenarioComponentPanel: (id: string, isNew?: boolean) => void;
  moveScenarioComponent: (id: string, x: number, y: number) => void;
  addScenarioRouteConstraint: (from: string, to: string) => void;
  removeScenarioRouteConstraint: (id: string) => void;
  selectScenario: (selection: ScenarioSelection) => void;
  /** Picks a tool (or drops it with `null`); the pending route constraint source is dropped either way. */
  setScenarioTool: (tool: ScenarioTool) => void;
  setScenarioSnap: (on: boolean) => void;
  /** Route constraint tool click on a component: the first sets the source, the second adds the constraint from it. */
  pickScenarioRouteConstraintComponent: (id: string) => void;
  /** Adds a variable with a free default name and opens its edit panel. */
  addScenarioVariable: () => void;
  /** Removes the variable and the components that use it. */
  removeScenarioVariable: (id: number) => void;
  /** Picks the variable in the list (`null`, or the picked one again, clears it). */
  selectScenarioVariable: (id: number | null) => void;
  /** Starts a draft of the variable and opens its edit panel. */
  editScenarioVariable: (id: number, isNew?: boolean) => void;
  /** The edit panel of a variable closed: a cancel puts the variable back as it was when the panel opened, or removes it when it was created by that panel. */
  endScenarioVariableEdit: (reason: PanelCloseReason) => void;
  /** The same for the settings panel of a component. */
  endScenarioComponentEdit: (reason: PanelCloseReason) => void;
  /** Changes a variable at once (the edit panel is live); a name that is empty or taken is ignored. */
  patchScenarioVariable: (id: number, patch: Partial<Omit<ScenarioVariable, "id">>) => void;
  /** Asks to remove a component: it is removed once confirmed. Ignored for the last start and the last finish. */
  requestRemoveScenarioComponent: (id: string) => void;
  confirmRemoveScenarioComponent: () => void;
  cancelRemoveScenarioComponent: () => void;
  requestScenarioRefit: () => void;
  requestScenarioZoomReset: () => void;
  setScenarioView: (view: ScenarioView | ((view: ScenarioView) => ScenarioView)) => void;
  /** Places the start or the finish marker of the maze (or removes it with `null`): the same entity as in Preset connections. */
  setScenarioWaypointMarker: (kind: "start" | "finish", endpoint: PresetEndpoint | null) => void;
  confirmScenarioEdit: () => void;
  cancelScenarioEdit: () => void;
  requestRemoveScenarioRouteConstraint: (id: string) => void;
  confirmRemoveScenarioRouteConstraint: () => void;
  cancelRemoveScenarioRouteConstraint: () => void;
  /** Asks to remove the selected route constraint, or asks to remove the component whose settings panel is open. */
  removeScenarioSelection: () => void;
}
