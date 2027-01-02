import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useMazeStore } from "../store/mazeStore";
import { parseAndValidate } from "../store/projectExport";
import { withVariablePictogram, withoutVariableOverrides } from "../store/scenarioNodeEventStyle";
import { scenarioMapOf, scenarioProjectState, scenarioTransientUi } from "../store/slices/scenarioSlice";
import {
  defaultScenarioMap, indexedVariableName, variableNameProblem, variableUsage, withComponentAdded, withVariableAdded, withVariableRemoved,
} from "../scenario/scenarioModel";
import { ScenarioVariableEditPanel, ScenarioVariablesPanel } from "../components/features/ScenarioVariablesPanel";
import { ScenarioCanvas } from "../components/features/ScenarioCanvas";
import { makeState, toJson } from "./projectExportKit";
import { renderPanelView } from "./panelRender";

vi.mock("../components/features/ToolGlyph", () => ({ ToolGlyph: () => null }));

const s = () => useMazeStore.getState();

/** A map with variable 0 used by a node event and two passage events, and variable 1 used by nobody. */
function mapWithUsers() {
  let map = defaultScenarioMap();
  map = withVariableAdded(map, "Gold").map;
  map = withVariableAdded(map, "Keys").map;
  const users: string[] = [];
  for (const kind of ["node_event", "passage_event", "passage_event"] as const) {
    const added = withComponentAdded(map, kind, `${kind} ${users.length}`, 10 * users.length, 10);
    map = { ...added.map, components: added.map.components.map((c) => (c.id === added.id ? { ...c, variableIds: [0] } : c)) };
    users.push(added.id);
  }
  return { map, users };
}

beforeEach(() => {
  useMazeStore.setState({ ...scenarioProjectState(defaultScenarioMap()), ...scenarioTransientUi, panelStacks: {}, openCard: "scenario_map" });
});

describe("scenario variables model", () => {
  it("counts the components of a variable by type", () => {
    const { map } = mapWithUsers();
    expect(variableUsage(map.components, 0)).toEqual({ total: 3, nodeEvents: 1, passageEvents: 2, passageConditions: 0 });
    expect(variableUsage(map.components, 1).total).toBe(0);
  });

  it("gives ids that are never reused and the smallest free default name", () => {
    let map = withVariableAdded(defaultScenarioMap(), indexedVariableName(defaultScenarioMap(), "Variable")).map;
    expect(map.variables.map((v) => v.name)).toEqual(["Variable 1"]);
    map = withVariableRemoved(map, 0);
    const next = withVariableAdded(map, indexedVariableName(map, "Variable"));
    expect(next.id).toBe(1);
    expect(next.map.variables[0].name).toBe("Variable 1");
  });

  it("refuses empty and duplicate names but lets a variable keep its own", () => {
    const { map } = mapWithUsers();
    expect(variableNameProblem(map.variables, "  ", 0)).toBe("empty");
    expect(variableNameProblem(map.variables, "Keys", 0)).toBe("duplicate");
    expect(variableNameProblem(map.variables, "Gold", 0)).toBeNull();
    expect(variableNameProblem(map.variables, "Gold", null)).toBe("duplicate");
  });

  it("removes the components that use a removed variable", () => {
    const { map, users } = mapWithUsers();
    const removed = withVariableRemoved(map, 0);
    expect(removed.variables.map((v) => v.id)).toEqual([1]);
    expect(removed.components.some((c) => users.includes(c.id))).toBe(false);
    expect(removed.components).toHaveLength(2);
  });
});

describe("scenario variables store", () => {
  it("adding a variable creates it and opens its live edit panel", () => {
    s().addScenarioVariable();
    expect(s().scenarioVariables).toEqual([{ id: 0, name: "Variable 1", initial: 0, icon: "none" }]);
    expect(s().panelStacks.scenario_map?.at(-1)).toMatchObject({ kind: "scenario-variable-edit", params: { variableId: 0 } });
  });

  it("changes a variable at once, the name trimmed", () => {
    s().addScenarioVariable();
    s().patchScenarioVariable(0, { name: " Gold ", initial: -5, icon: "coins" });
    expect(s().scenarioVariables[0]).toEqual({ id: 0, name: "Gold", initial: -5, icon: "coins" });
  });

  it("ignores an empty or duplicate name", () => {
    s().addScenarioVariable();
    s().addScenarioVariable();
    s().patchScenarioVariable(1, { name: "Variable 1", initial: 3 });
    s().patchScenarioVariable(1, { name: " " });
    expect(s().scenarioVariables[1]).toMatchObject({ name: "Variable 2", initial: 0 });
  });

  it("selects one variable at a time and clears it on a second click", () => {
    s().selectScenarioVariable(3);
    s().selectScenarioVariable(4);
    expect(s().scenarioSelectedVariable).toBe(4);
    s().selectScenarioVariable(4);
    expect(s().scenarioSelectedVariable).toBeNull();
  });

  it("removing a variable deletes its components and drops their selection", () => {
    const { map, users } = mapWithUsers();
    useMazeStore.setState({ ...scenarioProjectState(map), scenarioSelection: { kind: "component", id: users[0] }, scenarioSelectedVariable: 0 });
    s().removeScenarioVariable(0);
    expect(s().scenarioComponents.some((c) => users.includes(c.id))).toBe(false);
    expect(s().scenarioSelection).toBeNull();
    expect(s().scenarioSelectedVariable).toBeNull();
  });
});

describe("scenario variables in the project file and generation", () => {
  it("round-trips variables, uses and the id counter", () => {
    const { map } = mapWithUsers();
    const loaded = parseAndValidate(toJson(makeState({ ...scenarioProjectState(map) })));
    expect(loaded.scenarioMap).toEqual(map);
  });

  it("loads a map saved without variables and drops uses of unknown ones", () => {
    const raw = toJson(makeState());
    delete raw.scenarioMap.variables;
    delete raw.scenarioMap.nextVariableId;
    raw.scenarioMap.components[0].variableIds = [7];
    const loaded = parseAndValidate(raw).scenarioMap!;
    expect(loaded.variables).toEqual([]);
    expect(loaded.nextVariableId).toBe(0);
    expect(loaded.components[0].variableIds).toBeUndefined();
  });
});

describe("scenario variable icons in rendering", () => {
  const overrides = () => s().vectorByWallsSettings.scenarioNodeEvents.variableOverrides;
  const corridorsOverrides = () => s().vectorByCorridorsSettings.scenarioNodeEvents.variableOverrides;
  beforeEach(() => {
    s().patchVectorByWallsScenarioNodeEvents({ variableOverrides: {} });
    s().patchVectorByCorridorsScenarioNodeEvents({ variableOverrides: {} });
  });

  it("sets the pictogram override of the variable when its icon is applied, and removes it with the icon", () => {
    s().addScenarioVariable();
    expect(overrides()["0"]).toBeUndefined();
    s().patchScenarioVariable(0, { icon: "coins" });
    expect(overrides()["0"]).toEqual({ pictogram: "coins" });
    expect(corridorsOverrides()["0"]).toEqual({ pictogram: "coins" });
    s().patchScenarioVariable(0, { icon: "none" });
    expect(overrides()["0"]).toBeUndefined();
    expect(corridorsOverrides()["0"]).toBeUndefined();
  });

  it("leaves the rendering override alone while the synchronization is off", () => {
    s().patchVectorByWallsScenarioNodeEvents({ syncVariableIcons: false });
    s().addScenarioVariable();
    s().patchScenarioVariable(0, { icon: "key" });
    expect(overrides()["0"]).toBeUndefined();
    s().patchVectorByWallsScenarioNodeEvents({ variableOverrides: { "0": { pictogram: "star" } } });
    s().patchScenarioVariable(0, { initial: 4 });
    expect(overrides()["0"]).toEqual({ pictogram: "star" });
    // Turning it on replaces the icon set by hand with the icon of the variable.
    s().patchVectorByWallsScenarioNodeEvents({ syncVariableIcons: true });
    expect(overrides()["0"]).toEqual({ pictogram: "key" });
  });

  it("keeps a separate switch per export renderer", () => {
    s().patchVectorByCorridorsScenarioNodeEvents({ syncVariableIcons: false });
    s().addScenarioVariable();
    s().patchScenarioVariable(0, { icon: "key" });
    expect(overrides()["0"]).toEqual({ pictogram: "key" });
    expect(corridorsOverrides()["0"]).toBeUndefined();
    s().patchVectorByCorridorsScenarioNodeEvents({ syncVariableIcons: true });
    expect(corridorsOverrides()["0"]).toEqual({ pictogram: "key" });
  });

  it("gives every new variable its own icon override while the synchronization is on", () => {
    s().patchVectorByWallsScenarioNodeEvents({ syncVariableIcons: true });
    s().addScenarioVariable();
    s().addScenarioVariable();
    s().patchScenarioVariable(1, { icon: "star" });
    expect(overrides()["1"]).toEqual({ pictogram: "star" });
    s().removeScenarioVariable(1);
    expect(overrides()["1"]).toBeUndefined();
  });
});

describe("scenario variables UI", () => {
  it("lists a variable with its usage and its unused warning, and picks it", () => {
    useMazeStore.setState({ ...scenarioProjectState(mapWithUsers().map) });
    renderPanelView(ScenarioVariablesPanel, "scenario_map", "scenario-variables", {});
    const cells = screen.getAllByTestId("scenario-variable-cell");
    expect(cells).toHaveLength(2);
    expect(cells[0].textContent).toContain("Gold");
    expect(cells[0].textContent).toContain("Used by 3");
    expect(cells[0].textContent).toContain("(1 / 2 / 0)");
    // Only the unused variable carries the warning icon (its tooltip is the reason); the list has no warning strip.
    const warningIcon = (cell: HTMLElement) => cell.querySelector("svg.lucide-triangle-alert, svg.lucide-alert-triangle");
    expect(warningIcon(cells[0])).toBeNull();
    expect(warningIcon(cells[1])).not.toBeNull();
    fireEvent.click(cells[0]);
    expect(s().scenarioSelectedVariable).toBe(0);
  });

  it("highlights the components of the picked variable on the map", () => {
    const { map, users } = mapWithUsers();
    useMazeStore.setState({ ...scenarioProjectState(map), scenarioSelectedVariable: 0 });
    render(<ScenarioCanvas />);
    const highlighted = screen.getAllByTestId("scenario-card").filter((card) => card.hasAttribute("data-variable-highlight"));
    expect(highlighted).toHaveLength(users.length);
  });

  it("shows the field hint and does not store a duplicate or empty name", () => {
    useMazeStore.setState({ ...scenarioProjectState(mapWithUsers().map) });
    renderPanelView(ScenarioVariableEditPanel, "scenario_map", "scenario-variable-edit", { variableId: 1 });
    const input = screen.getByLabelText("Name");
    fireEvent.change(input, { target: { value: "Gold" } });
    expect(screen.getByText("A variable with this name already exists.")).toBeTruthy();
    fireEvent.change(input, { target: { value: "" } });
    expect(screen.getByText("The name cannot be empty.")).toBeTruthy();
    expect(scenarioMapOf(s()).variables[1].name).toBe("Keys");
  });
});

describe("scenario variables validation", () => {
  const load = (mutate: (map: any) => void) => {
    const raw = toJson(makeState({ ...scenarioProjectState(mapWithUsers().map) }));
    mutate(raw.scenarioMap);
    return () => parseAndValidate(raw);
  };

  it("rejects a negative id, a fractional initial value, an empty or a repeated name, and a bad counter", () => {
    expect(load((m) => { m.variables[0].id = -1; })).toThrow();
    expect(load((m) => { m.variables[0].initial = 1.5; })).toThrow();
    expect(load((m) => { m.variables[0].name = " "; })).toThrow();
    expect(load((m) => { m.variables[1].name = m.variables[0].name; })).toThrow();
    expect(load((m) => { m.variables[1].id = m.variables[0].id; })).toThrow();
    expect(load((m) => { m.nextVariableId = -1; })).toThrow();
  });

  it("falls back to no icon for an unknown one and never lets the counter fall below the ids", () => {
    const raw = toJson(makeState({ ...scenarioProjectState(mapWithUsers().map) }));
    raw.scenarioMap.variables[0].icon = "no-such-icon";
    raw.scenarioMap.nextVariableId = 0;
    const loaded = parseAndValidate(raw).scenarioMap!;
    expect(loaded.variables[0].icon).toBe("none");
    expect(loaded.nextVariableId).toBe(2);
  });
});

describe("scenario variable override helpers", () => {
  it("sets and clears the pictogram of one variable without touching the others", () => {
    const set = withVariablePictogram({ "1": { pictogram: "key" } }, 0, "coins");
    expect(set).toEqual({ "0": { pictogram: "coins" }, "1": { pictogram: "key" } });
    expect(withVariablePictogram(set, 0, "none")).toEqual({ "1": { pictogram: "key" } });
  });

  it("keeps the other overrides of a variable when only its pictogram is cleared", () => {
    const cleared = withVariablePictogram({ "0": { pictogram: "coins", markerSize: 9 } as never }, 0, "none");
    expect(cleared["0"]).toEqual({ markerSize: 9 });
  });

  it("drops the entry of a variable", () => {
    expect(withoutVariableOverrides({ "0": { pictogram: "coins" }, "1": { pictogram: "key" } }, 0)).toEqual({ "1": { pictogram: "key" } });
  });

  it("removing a variable also removes its rendering override", () => {
    s().addScenarioVariable();
    s().patchScenarioVariable(0, { icon: "coins" });
    s().removeScenarioVariable(0);
    expect(s().vectorByWallsSettings.scenarioNodeEvents.variableOverrides["0"]).toBeUndefined();
  });
});

describe("scenario variables UI flows", () => {
  it("changes the variable live from the edit panel and keeps the stored name while the typed one is refused", () => {
    useMazeStore.setState({ ...scenarioProjectState(mapWithUsers().map) });
    renderPanelView(ScenarioVariableEditPanel, "scenario_map", "scenario-variable-edit", { variableId: 1 });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Silver" } });
    expect(s().scenarioVariables[1].name).toBe("Silver");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Gold" } });
    expect(s().scenarioVariables[1].name).toBe("Silver");
    fireEvent.blur(screen.getByLabelText("Name"));
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Silver");
  });

  it("asks before deleting and removes the variable with its users on confirm", () => {
    useMazeStore.setState({ ...scenarioProjectState(mapWithUsers().map) });
    renderPanelView(ScenarioVariablesPanel, "scenario_map", "scenario-variables", {});
    fireEvent.click(screen.getAllByRole("button", { name: "Delete variable" })[0]);
    expect(s().scenarioVariables).toHaveLength(2);
    expect(screen.getByText(/3 components/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ok" }));
    expect(s().scenarioVariables.map((v) => v.id)).toEqual([1]);
    expect(s().scenarioComponents.some((c) => c.variableIds?.includes(0))).toBe(false);
  });
});
