import type { ScenarioComponent, ScenarioComponentKind, ScenarioLink, ScenarioVariable } from "../scenario/scenarioModel";

export type ScenarioTool = ScenarioComponentKind | "link" | null;

/** What is selected on the scenario map. */
export type ScenarioSelection = { kind: "component" | "link"; id: string } | null;

export interface ScenarioState {
  /** Saved with the project (GitHub issue #1158). */
  scenarioComponents: ScenarioComponent[];
  scenarioLinks: ScenarioLink[];
  nextScenarioComponentNumber: number;
  nextScenarioLinkNumber: number;
  /** The variables of the scenario (GitHub issue #1162), sent to generation. */
  scenarioVariables: ScenarioVariable[];
  nextScenarioVariableId: number;
  /** The variable being edited in the edit panel: a copy, applied by `commitScenarioVariableDraft`. */
  scenarioVariableDraft: ScenarioVariable | null;
  /** The variable picked in the list: the components using it are highlighted on the map. */
  scenarioSelectedVariable: number | null;
  scenarioSelection: ScenarioSelection;
  /** Link tool: the component picked as the link's source, waiting for the target; `null` while the tool is off. */
  scenarioLinkSource: string | null;
  /** The picked tool: a component type is placed by the next click on the map, `"link"` links two clicked components; `null` is selection. */
  scenarioTool: ScenarioTool;
  /** Dragging a card snaps its borders to the borders of the other cards. */
  scenarioSnap: boolean;
}

export interface ScenarioActions {
  /** Adds a component named by its type and the next free number ("Passage event 2"), and selects it. */
  addScenarioComponent: (kind: ScenarioComponentKind, x: number, y: number) => void;
  /** Ignored for the last start and the last finish. */
  removeScenarioComponent: (id: string) => void;
  /** Trims the name; a blank one is ignored. */
  renameScenarioComponent: (id: string, name: string) => void;
  moveScenarioComponent: (id: string, x: number, y: number) => void;
  addScenarioLink: (from: string, to: string) => void;
  removeScenarioLink: (id: string) => void;
  selectScenario: (selection: ScenarioSelection) => void;
  /** Picks a tool (or drops it with `null`); the pending link source is dropped either way. */
  setScenarioTool: (tool: ScenarioTool) => void;
  setScenarioSnap: (on: boolean) => void;
  /** Link tool click on a component: the first sets the source, the second links source to it. */
  pickScenarioLinkComponent: (id: string) => void;
  /** Adds a variable with a free default name and opens its edit panel. */
  addScenarioVariable: () => void;
  /** Removes the variable and the components that use it. */
  removeScenarioVariable: (id: number) => void;
  /** Picks the variable in the list (`null`, or the picked one again, clears it). */
  selectScenarioVariable: (id: number | null) => void;
  /** Starts a draft of the variable and opens its edit panel. */
  editScenarioVariable: (id: number) => void;
  patchScenarioVariableDraft: (patch: Partial<Omit<ScenarioVariable, "id">>) => void;
  /** Applies the draft; `false` (nothing applied) while its name is empty or taken. */
  commitScenarioVariableDraft: () => boolean;
  cancelScenarioVariableDraft: () => void;
  /** Removes the selected component or link. */
  removeScenarioSelection: () => void;
}
