import { beforeEach, describe, expect, it } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { parseAndValidate } from "../store/projectExport";
import { openScenarioComponentId, scenarioProjectState, scenarioTransientUi } from "../store/slices/scenarioSlice";
import { defaultScenarioMap, canAddComponent, componentPictogram, NO_VARIABLE, defaultComponentSettings, withComponentAdded, type ScenarioComponent, type ScenarioCondition } from "../scenario/scenarioModel";
import { buildScenarioGenerationInput, conditionToDto, scenarioPresetOf } from "../scenario/scenarioPresets";
import { WHOLE_MAZE_TARGET } from "../domain/scenarioZones";
import { makeState, toJson } from "./projectExportKit";
import { presetStartOf } from "../store/presetMarkers";
import { markersPatch } from "./presetMarkerHelpers";

const cell = (x: number, y: number, level = 0) => ({ x, y, level });

function component(id: string, kind: ScenarioComponent["kind"], over: Partial<ScenarioComponent> = {}): ScenarioComponent {
  // A component of a test names variable 0 unless it says otherwise: a new one has none chosen.
  const settings = defaultComponentSettings(kind);
  const chosen = { ...settings, ...(settings.event ? { event: { ...settings.event, variable: 0 } } : {}), ...(settings.condition ? { condition: { type: "compare" as const, variable: 0, op: "ge" as const, value: 1 } } : {}) };
  const merged = { id, kind, name: id, x: 0, y: 0, ...chosen, ...over };
  // An unplaced component always has a zone: the whole maze unless the test names one.
  return merged.unplaced && !("zone" in over) ? { ...merged, zone: WHOLE_MAZE_TARGET } : merged;
}

const everywhere = () => true;
const defined = (...ids: number[]) => ids.map((id) => ({ id, name: `v${id}`, initial: id, icon: "none" as const }));

describe("scenario presets", () => {
  it("makes exactly one preset per component, start and finish included (GitHub issue #1172)", () => {
    expect(scenarioPresetOf(component("a", "start"))).toMatchObject({ kind: "waypoint", waypoint: "start" });
    expect(scenarioPresetOf(component("b", "finish"))).toMatchObject({ kind: "waypoint", waypoint: "finish" });
    expect(scenarioPresetOf(component("c", "node_event"))?.kind).toBe("node_event");
    expect(scenarioPresetOf(component("d", "passage_event"))?.kind).toBe("passage");
    expect(scenarioPresetOf(component("e", "passage_condition"))?.kind).toBe("passage");
  });

  it("lists the components behind each request in the order the stage tries them (GitHub issue #1178)", () => {
    const input = buildScenarioGenerationInput([
      component("free-a", "node_event", { unplaced: true }),
      component("fixed-a", "node_event", { cell: cell(1, 1) }),
      component("fixed-b", "node_event", { cell: cell(1, 1) }),
      component("free-b", "node_event", { unplaced: true }),
      component("s", "start", { unplaced: true }),
      component("f", "finish", { cell: cell(2, 2) }),
      component("cond", "passage_condition", { unplaced: true }),
    ], everywhere, defined(0));
    // Fixed entries come first, each holding every component merged into it, then the free ones.
    expect(input.sources.nodeEvents).toEqual([["fixed-a", "fixed-b"], ["free-a"], ["free-b"]]);
    expect(input.components?.node_events).toHaveLength(3);
    expect(input.sources.passageConditions).toEqual([["cond"]]);
    expect(input.sources.passageEvents).toEqual([]);
    // A start left to the stage still names its component.
    expect(input.sources.start).toBe("s");
    expect(input.sources.finish).toBe("f");
  });

  it("asks for the start and finish at their cell, in a zone, or nowhere in particular (GitHub issue #1172)", () => {
    const fixed = buildScenarioGenerationInput([component("s", "start", { cell: cell(2, 3) }), component("f", "finish", { unplaced: true })], everywhere);
    expect(fixed.start).toEqual({ node: { point: [2, 3] } });
    expect(fixed.finish).toBeUndefined();
    expect(fixed.components?.start).toEqual({ node: { point: [2, 3] } });
    expect(fixed.components?.finish).toBeUndefined();
    const zoned = buildScenarioGenerationInput([component("s", "start", { unplaced: true, zone: { kind: "zone", id: 1 } })], everywhere, [], () => [[1, 1, 0], [2, 1, 0]]);
    expect(zoned.start).toEqual({ zone_cells: [[1, 1, 0], [2, 1, 0]] });
  });

  it("skips a start outside the field with a warning", () => {
    const input = buildScenarioGenerationInput([component("s", "start", { cell: cell(9, 9) })], (c) => c.x < 5);
    expect(input.start).toBeUndefined();
    expect(input.warnings).toEqual([{ componentId: "s", code: "outside_field" }]);
  });

  it("skips a preset outside the field with a warning and keeps the others", () => {
    const input = buildScenarioGenerationInput(
      [component("in", "node_event", { cell: cell(1, 1) }), component("out", "node_event", { cell: cell(9, 9) }), component("edge", "passage_event", { from: cell(1, 1), to: cell(9, 9) })],
      (c) => c.x < 5,
      defined(0),
    );
    expect(input.warnings).toEqual([{ componentId: "out", code: "outside_field" }, { componentId: "edge", code: "outside_field" }]);
    expect(input.components?.node_events).toHaveLength(1);
    expect(input.connections).toEqual([]);
  });

  it("puts several events of one node into one entry, in map order", () => {
    const input = buildScenarioGenerationInput([
      component("a", "node_event", { cell: cell(2, 3), event: { variable: 0, delta: 3, apply: "every_visit" } }),
      component("b", "node_event", { cell: cell(2, 3), event: { variable: 0, delta: -2, apply: "first_visit" } }),
    ], everywhere, defined(0));
    expect(input.warnings).toEqual([]);
    expect(input.components?.node_events).toEqual([{ node: { point: [2, 3] }, events: [{ var: 0, delta: 3, apply: "every_visit" }, { var: 0, delta: -2, apply: "first_visit" }] }]);
    expect(input.scenario?.variables).toEqual([{ id: 0, initial: 0 }]);
  });

  it("forces the link of a passage by its link type, once per passage; a basic passage forces none: the core opens it (#1176)", () => {
    const passage = (id: string, passageKind: ScenarioComponent["passageKind"], to = cell(1, 0)) => component(id, "passage_event", { from: cell(0, 0), to, passageKind });
    const input = buildScenarioGenerationInput([
      passage("a", "basic"), passage("a2", "basic"), passage("t", "teleport", cell(4, 4)), passage("v", "vertical_passage", cell(0, 0, 1)), passage("e", "elevator", cell(0, 0, 1)),
    ], everywhere, defined(0));
    expect(input.connections).toEqual([
      { from: { point: [0, 0] }, to: { point: [4, 4] }, state: "teleport_forward" },
    ]);
    expect(input.verticalPassages).toEqual([{ from: { point: [0, 0] }, to: { point: [0, 0], level: 1 }, one_way: "forward" }]);
    expect(input.elevators).toEqual([{ floors: [{ point: [0, 0] }, { point: [0, 0], level: 1 }] }]);
    expect(input.components?.passage_events?.find((p) => p.kind === "basic")?.events).toHaveLength(2);
  });

  it("shares one entry between components naming a passage from either side (#1167)", () => {
    const input = buildScenarioGenerationInput([
      component("a", "passage_event", { from: cell(0, 0), to: cell(1, 0), event: { variable: 0, delta: 1, apply: "every_visit" } }),
      component("b", "passage_event", { from: cell(1, 0), to: cell(0, 0), event: { variable: 0, delta: 2, apply: "every_visit" } }),
      component("c", "passage_condition", { from: cell(0, 0), to: cell(1, 0) }),
      component("d", "passage_condition", { from: cell(1, 0), to: cell(0, 0) }),
    ], everywhere, defined(0));
    expect(input.components?.passage_events).toHaveLength(1);
    expect(input.components?.passage_events?.[0].events).toHaveLength(2);
    expect(input.components?.passage_conditions).toHaveLength(1);
    expect(input.components?.passage_conditions?.[0].condition.nodes.at(-1)).toMatchObject({ type: "all" });
  });

  it("plants a link once whichever side names it, in the direction of the first component", () => {
    const passage = (id: string, passageKind: ScenarioComponent["passageKind"], from: ReturnType<typeof cell>, to: ReturnType<typeof cell>) => component(id, "passage_event", { from, to, passageKind });
    const input = buildScenarioGenerationInput([
      passage("b1", "basic", cell(0, 0), cell(1, 0)), passage("b2", "basic", cell(1, 0), cell(0, 0)),
      passage("e1", "elevator", cell(0, 0), cell(0, 0, 1)), passage("e2", "elevator", cell(0, 0, 1), cell(0, 0)),
      passage("t1", "teleport", cell(0, 0), cell(4, 4)), passage("t2", "teleport", cell(4, 4), cell(0, 0)),
    ], everywhere, defined(0));
    expect(input.connections.filter((c) => c.state === "passage")).toHaveLength(0);
    expect(input.elevators).toHaveLength(1);
    expect(input.connections.filter((c) => c.state === "teleport_forward")).toEqual([{ from: { point: [0, 0] }, to: { point: [4, 4] }, state: "teleport_forward" }]);
  });

  it("tells a basic passage from a teleport between the same cells", () => {
    const input = buildScenarioGenerationInput([
      component("a", "passage_event", { passageKind: "basic" }), component("b", "passage_event", { passageKind: "teleport" }),
    ], everywhere, defined(0));
    expect(input.components?.passage_events?.map((p) => p.kind)).toEqual(["basic", "teleport"]);
  });

  it("flattens a condition tree with the root last and requires all conditions of one passage", () => {
    const tree: ScenarioCondition = { type: "all", children: [{ type: "compare", variable: 2, op: "ge", value: 3 }, { type: "not", child: { type: "any", children: [] } }] };
    expect(conditionToDto(tree)).toEqual({
      nodes: [{ type: "compare", var: 2, op: "ge", value: 3 }, { type: "any", children: [] }, { type: "not", child: 1 }, { type: "all", children: [0, 2] }],
      root: 3,
    });
    const input = buildScenarioGenerationInput([
      component("a", "passage_condition", { condition: tree }), component("b", "passage_condition", { condition: { type: "compare", variable: 0, op: "eq", value: 1 } }),
    ], everywhere, defined(0, 2));
    expect(input.components?.passage_conditions).toHaveLength(1);
    expect(input.components?.passage_conditions?.[0].condition.nodes.at(-1)).toMatchObject({ type: "all" });
    expect(input.scenario?.variables?.map((v) => v.id)).toEqual([0, 2]);
    expect(input.scenario?.variables?.map((v) => v.initial)).toEqual([0, 2]);
  });

  it("skips a preset naming a removed variable and declares unused defined variables", () => {
    const input = buildScenarioGenerationInput([component("a", "node_event", { event: { variable: 5, delta: 1, apply: "first_visit" } })], everywhere, defined(0));
    expect(input.warnings).toEqual([{ componentId: "a", code: "unknown_variable" }]);
    expect(input.scenario).toEqual({ variables: [{ id: 0, initial: 0 }] });
    expect(input.components).toBeUndefined();
  });

  it("sends every allowed kind of an unplaced passage, two-way only unless one-way is allowed (#1169)", () => {
    const free = (id: string, over: Partial<ScenarioComponent>) => component(id, "passage_event", { unplaced: true, ...over });
    const input = buildScenarioGenerationInput([
      free("a", {}),
      free("b", { passageKinds: ["basic", "elevator"], passageKind: "basic", oneWay: true }),
    ], everywhere, defined(0));
    expect(input.components?.passage_events).toMatchObject([
      { kind: "basic", kinds: ["basic"], one_way: false },
      { kind: "basic", kinds: ["basic", "elevator"], one_way: true },
    ]);
    expect(input.connections).toEqual([]);
  });

  it("sends an unplaced component without a position and plants no passage link for it (GitHub issue #1164)", () => {
    const input = buildScenarioGenerationInput([
      component("n", "node_event", { unplaced: true, cell: cell(9, 9) }),
      component("p", "passage_event", { unplaced: true, passageKind: "teleport", from: cell(9, 9), to: cell(8, 8) }),
      component("c", "passage_condition", { unplaced: true, passageKind: "basic" }),
    ], (c) => c.x < 5, defined(0));
    expect(input.warnings).toEqual([]);
    expect(input.connections).toEqual([]);
    expect(input.components?.node_events).toEqual([{ events: [{ var: 0, delta: 1, apply: "first_visit" }] }]);
    expect(input.components?.passage_events?.map((p) => [p.kind, p.from, p.to])).toEqual([["teleport", undefined, undefined]]);
    expect(input.components?.passage_conditions?.map((p) => [p.kind, p.from, p.to])).toEqual([["basic", undefined, undefined]]);
  });

  it("sends no scenario while nothing is valid", () => {
    expect(buildScenarioGenerationInput([component("s", "start")], everywhere).scenario).toBeUndefined();
    expect(buildScenarioGenerationInput([component("x", "node_event")], () => false).scenario).toBeUndefined();
  });
});

describe("component pictogram and the variable choice", () => {
  const vars = [{ id: 0, name: "a", initial: 0, icon: "coins" as const }, { id: 1, name: "b", initial: 0, icon: "none" as const }, { id: 2, name: "c", initial: 0, icon: "key" as const }];
  const compare = (variable: number): ScenarioCondition => ({ type: "compare", variable, op: "ge", value: 1 });

  it("shows the icon of the variable of an event, nothing for none or an unchosen variable", () => {
    const event = (variable: number) => component("e", "node_event", { event: { variable, delta: 1, apply: "first_visit" } });
    expect(componentPictogram(event(0), vars)).toBe("coins");
    expect(componentPictogram(event(1), vars)).toBeNull();
    expect(componentPictogram(event(NO_VARIABLE), vars)).toBeNull();
    expect(componentPictogram(component("s", "start"), vars)).toBeNull();
  });

  it("shows the icon of a restriction only for one variable, a lock otherwise", () => {
    const cond = (condition: ScenarioCondition) => component("c", "passage_condition", { condition });
    expect(componentPictogram(cond(compare(2)), vars)).toBe("key");
    expect(componentPictogram(cond({ type: "all", children: [compare(2), compare(2)] }), vars)).toBe("key");
    expect(componentPictogram(cond({ type: "all", children: [compare(0), compare(2)] }), vars)).toBe("lock");
    expect(componentPictogram(cond(compare(NO_VARIABLE)), vars)).toBe("lock");
  });

  it("starts a new event without a variable and skips its preset with a warning", () => {
    const fresh = component("n", "node_event", defaultComponentSettings("node_event"));
    expect(fresh.event?.variable).toBe(NO_VARIABLE);
    const input = buildScenarioGenerationInput([fresh], everywhere, defined(0));
    expect(input.warnings).toEqual([{ componentId: "n", code: "no_variable" }]);
  });
});

describe("scenario component settings", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...scenarioProjectState(defaultScenarioMap()), ...scenarioTransientUi, openCard: "scenario_map", panelStacks: {} });
  });

  it("refuses a second start or finish", () => {
    expect(canAddComponent(defaultScenarioMap(), "start")).toBe(false);
    expect(canAddComponent(defaultScenarioMap(), "node_event")).toBe(true);
    useMazeStore.getState().addScenarioComponent("start", 10, 10);
    useMazeStore.getState().addScenarioComponent("finish", 10, 10);
    expect(useMazeStore.getState().scenarioComponents).toHaveLength(2);
  });

  it("gives a new component the settings of its kind and patches them", () => {
    useMazeStore.getState().addScenarioComponent("passage_event", 10, 10);
    const added = useMazeStore.getState().scenarioComponents[2];
    expect(added).toMatchObject({ passageKind: "basic", event: { variable: NO_VARIABLE, delta: 1, apply: "first_visit" } });
    useMazeStore.getState().patchScenarioComponentSettings(added.id, { passageKind: "teleport", from: cell(3, 4) });
    expect(useMazeStore.getState().scenarioComponents[2]).toMatchObject({ passageKind: "teleport", from: cell(3, 4) });
  });

  it("opens the settings panel of a component", () => {
    useMazeStore.getState().addScenarioComponent("node_event", 10, 10);
    const id = useMazeStore.getState().scenarioComponents[2].id;
    useMazeStore.getState().openScenarioComponentPanel(id);
    expect(useMazeStore.getState().scenarioSelection).toEqual({ kind: "component", id });
    expect(openScenarioComponentId(useMazeStore.getState())).toBe(id);
  });

  it("focuses a new component and opens its panel at once", () => {
    useMazeStore.getState().addScenarioComponent("node_event", 10, 10);
    const id = useMazeStore.getState().scenarioComponents[2].id;
    expect(openScenarioComponentId(useMazeStore.getState())).toBe(id);
  });

  it("removes a component only after the confirmation", () => {
    const s = () => useMazeStore.getState();
    s().addScenarioComponent("node_event", 10, 10);
    const id = s().scenarioComponents[2].id;
    s().requestRemoveScenarioComponent(id);
    expect(s().scenarioRemovalRequest).toBe(id);
    expect(s().scenarioComponents).toHaveLength(3);
    s().cancelRemoveScenarioComponent();
    expect(s().scenarioRemovalRequest).toBeNull();
    expect(s().scenarioComponents).toHaveLength(3);
    s().requestRemoveScenarioComponent(id);
    s().confirmRemoveScenarioComponent();
    expect(s().scenarioComponents).toHaveLength(2);
    expect(s().scenarioRemovalRequest).toBeNull();
  });

  it("does not ask to remove the last start or finish", () => {
    const start = useMazeStore.getState().scenarioComponents[0].id;
    useMazeStore.getState().requestRemoveScenarioComponent(start);
    expect(useMazeStore.getState().scenarioRemovalRequest).toBeNull();
  });

  it("saves the settings with the project and fills a legacy map with defaults", () => {
    const { map } = withComponentAdded(defaultScenarioMap(), "passage_condition", "Gate", 5, 5);
    const state = makeState({ ...scenarioProjectState(map) });
    const loaded = parseAndValidate(toJson(state));
    expect(loaded.scenarioMap).toEqual(map);
    const raw = structuredClone(toJson(state)) as any;
    delete raw.scenarioMap.components[2].condition;
    delete raw.scenarioMap.components[2].from;
    const legacy = parseAndValidate(raw).scenarioMap!.components[2];
    expect(legacy.condition).toEqual(defaultComponentSettings("passage_condition").condition);
    expect(legacy.from).toEqual(defaultComponentSettings("passage_condition").from);
    raw.scenarioMap.components[2].condition = { type: "bogus" };
    expect(() => parseAndValidate(raw)).toThrow();
  });

  it("shares start and finish coordinates with the preset markers", () => {
    const { setPresetStartEndpoint } = useMazeStore.getState();
    expect(presetStartOf(useMazeStore.getState())).toBeNull();
    setPresetStartEndpoint({ point: [3, 4] });
    expect(presetStartOf(useMazeStore.getState())).toEqual({ point: [3, 4] });
    setPresetStartEndpoint(null);
    expect(presetStartOf(useMazeStore.getState())).toBeNull();
  });
});

describe("scenario edit guard", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...scenarioProjectState(defaultScenarioMap()), ...scenarioTransientUi, openCard: "scenario_map", panelStacks: {}, mazeDirty: false, postEditDirty: false, ...markersPatch({ start: null })});
  });

  it("applies an edit at once while nothing is generated", () => {
    useMazeStore.getState().addScenarioComponent("node_event", 10, 10);
    expect(useMazeStore.getState().scenarioComponents).toHaveLength(3);
    expect(useMazeStore.getState().scenarioEditConfirmation).toBeNull();
  });

  it("holds every scenario edit until the loss of the generation is confirmed", () => {
    const s = () => useMazeStore.getState();
    s().addScenarioComponent("node_event", 10, 10);
    const id = s().scenarioComponents[2].id;
    useMazeStore.setState({ mazeDirty: true });
    s().patchScenarioComponentSettings(id, { cell: cell(2, 2) });
    s().patchScenarioComponentSettings(s().scenarioComponents[0].id, { cell: cell(1, 1), unplaced: undefined });
    expect(s().scenarioEditConfirmation).not.toBeNull();
    expect(s().scenarioComponents[2].cell).not.toEqual(cell(2, 2));
    expect(presetStartOf(s())).toBeNull();
    s().cancelScenarioEdit();
    s().addScenarioRouteConstraint(id, s().scenarioComponents[0].id);
    expect(s().scenarioRouteConstraints).toHaveLength(1);
    s().confirmScenarioEdit();
    expect(s().scenarioRouteConstraints).toHaveLength(2);
    expect(s().mazeDirty).toBe(false);
    s().patchScenarioComponentSettings(id, { cell: cell(2, 2) });
    expect(s().scenarioComponents[2].cell).toEqual(cell(2, 2));
  });

  it("holds a variable change until the loss of the generation is confirmed", () => {
    const s = () => useMazeStore.getState();
    s().addScenarioVariable();
    useMazeStore.setState({ mazeDirty: true });
    s().patchScenarioVariable(0, { name: "Gold", initial: 5 });
    expect(s().scenarioVariables[0]).toMatchObject({ name: "Variable 1", initial: 0 });
    s().confirmScenarioEdit();
    expect(s().scenarioVariables[0]).toMatchObject({ name: "Gold", initial: 5 });
  });

  it("lets moving and renaming a card through", () => {
    useMazeStore.setState({ mazeDirty: true });
    const id = useMazeStore.getState().scenarioComponents[0].id;
    useMazeStore.getState().moveScenarioComponent(id, 77, 88);
    useMazeStore.getState().renameScenarioComponent(id, "Go");
    expect(useMazeStore.getState().scenarioEditConfirmation).toBeNull();
    expect(useMazeStore.getState().scenarioComponents[0]).toMatchObject({ x: 77, y: 88, name: "Go" });
  });
});
