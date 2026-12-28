import { beforeEach, describe, expect, it } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { scenarioProjectState, scenarioTransientUi } from "../store/slices/scenarioSlice";
import { defaultScenarioMap } from "../scenario/scenarioModel";

const s = () => useMazeStore.getState();
const topUid = () => s().panelStacks.scenario_map!.at(-1)!.uid;

beforeEach(() => {
  useMazeStore.setState({ ...scenarioProjectState(defaultScenarioMap()), ...scenarioTransientUi, openCard: "scenario_map", panelStacks: {}, panelUi: {}, overlays: [] });
});

describe("scenario variable edit panel (GitHub issue #1166)", () => {
  it("the cross removes a variable created by the panel", () => {
    s().addScenarioVariable();
    expect(s().scenarioVariables).toHaveLength(1);
    s().requestClosePanel(topUid());
    expect(s().scenarioVariables).toHaveLength(0);
    expect(s().scenarioVariableEditBase).toBeNull();
  });

  it("the cross puts an edited variable back, Confirm keeps the edits", () => {
    s().addScenarioVariable();
    s().finishPanel(topUid());
    const { id, name, initial } = s().scenarioVariables[0];
    s().editScenarioVariable(id);
    s().patchScenarioVariable(id, { name: "Changed", initial: initial + 5 });
    expect(s().scenarioVariables[0].name).toBe("Changed");
    s().requestClosePanel(topUid());
    expect(s().scenarioVariables[0]).toMatchObject({ name, initial });
    s().editScenarioVariable(id);
    s().patchScenarioVariable(id, { name: "Kept" });
    s().finishPanel(topUid());
    expect(s().scenarioVariables[0].name).toBe("Kept");
  });
});

describe("opening an edit panel over another one (GitHub issue #1166)", () => {
  it("the cross still takes back the second variable when the first one's panel is replaced", () => {
    s().addScenarioVariable();
    s().finishPanel(topUid());
    s().addScenarioVariable();
    s().finishPanel(topUid());
    const [first, second] = s().scenarioVariables;
    s().editScenarioVariable(first.id);
    s().editScenarioVariable(second.id);
    s().patchScenarioVariable(second.id, { initial: second.initial + 9 });
    s().requestClosePanel(topUid());
    expect(s().scenarioVariables[1].initial).toBe(second.initial);
  });

  it("the cross removes a new variable created while another variable's panel was open", () => {
    s().addScenarioVariable();
    s().finishPanel(topUid());
    s().editScenarioVariable(s().scenarioVariables[0].id);
    s().addScenarioVariable();
    expect(s().scenarioVariables).toHaveLength(2);
    s().requestClosePanel(topUid());
    expect(s().scenarioVariables).toHaveLength(1);
  });
});

describe("scenario component settings panel (GitHub issue #1166)", () => {
  it("the cross removes a component created by the panel, and Confirm keeps it", () => {
    const before = s().scenarioComponents.length;
    s().addScenarioComponent("node_event", 10, 10);
    expect(s().scenarioComponents).toHaveLength(before + 1);
    s().requestClosePanel(topUid());
    expect(s().scenarioComponents).toHaveLength(before);
    s().addScenarioComponent("node_event", 10, 10);
    s().finishPanel(topUid());
    expect(s().scenarioComponents).toHaveLength(before + 1);
  });

  it("the cross restores the settings of an existing component", () => {
    s().addScenarioComponent("node_event", 10, 10);
    const id = s().scenarioComponents.at(-1)!.id;
    s().finishPanel(topUid());
    const original = s().scenarioComponents.find((c) => c.id === id)!;
    s().openScenarioComponentPanel(id);
    s().patchScenarioComponentSettings(id, { unplaced: undefined, cell: { x: 7, y: 7, level: 0 } });
    s().renameScenarioComponent(id, "Renamed");
    s().requestClosePanel(topUid());
    expect(s().scenarioComponents.find((c) => c.id === id)).toEqual(original);
  });
});
