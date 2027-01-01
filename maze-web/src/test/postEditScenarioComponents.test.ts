import { describe, it, expect } from "vitest";
import { applyPostEditCommand, replayPostEditCommands, type PostEditBaseline, type PostEditDerivedState } from "../domain/postEditReplay";
import { edgeKey } from "../domain/postEditEndpoint";
import { compactPostEditCommands } from "../domain/postEditCompaction";
import { deleteCommandAt, filterCommandsForPoint, isCreateCommand, lifelineKeysOf } from "../domain/postEditLifelines";
import { entityIdOf, postEditCommandLabel, buildNodeByIdMap } from "../domain/postEditCommandLabels";
import type { PostEditCommand } from "../store/postEditCommandTypes";
import { validatePostEditCommand } from "../store/projectExport/validateSections";
import {
  defaultPostEditSettings, indexedPostEditComponentName, isPostEditScenarioKind, postEditKindsFor, scenarioBaselineComponents,
  scenarioWithComponents, settingsUseVariable,
  type PostEditScenarioComponent, type PostEditScenarioPosition, type PostEditScenarioSettings,
} from "../scenario/scenarioPostEdit";
import { DEFAULT_SCENARIO_PICTOGRAM } from "../domain/scenarioPictograms";
import type { ScenarioComponent, ScenarioVariable } from "../scenario/scenarioModel";
import type { ScenarioConfig, ScenarioStagePlacement, NodeDto } from "../wasm/types";

const cellAt = (x: number, y: number): PostEditScenarioPosition => ({ target: "cell", cell: { x, y, level: 0 } });
const passageAt = (x: number, y: number): PostEditScenarioPosition => ({
  target: "passage", from: { x, y, level: 0 }, to: { x: x + 1, y, level: 0 }, passageKind: "basic",
});

const settings = (name: string): PostEditScenarioSettings => defaultPostEditSettings("node_event", name);
const entry = (id: string, position: PostEditScenarioPosition, name = id): PostEditScenarioComponent =>
  ({ id, kind: position.target === "cell" ? "node_event" : "passage_event", settings: settings(name), position });
const variable = (id: number, name = `v${id}`): ScenarioVariable => ({ id, name, initial: 0, icon: DEFAULT_SCENARIO_PICTOGRAM });

function derived(scenarioComponents: PostEditScenarioComponent[] = [], scenarioVariables: ScenarioVariable[] = []): PostEditDerivedState {
  return {
    edges: {}, teleports: [], meta: { start: null, finish: null }, splitPoints: {}, splitPointIds: {},
    verticalPassages: [], elevators: [], scenarioComponents, scenarioVariables,
  };
}

function baseline(scenarioComponents: PostEditScenarioComponent[] = [], scenarioVariables: ScenarioVariable[] = []): PostEditBaseline {
  return { revision: 0, context: { nodes: [], edges: [], resolveSplit: () => undefined }, derived: derived(scenarioComponents, scenarioVariables) };
}

const add = (id: string, to: PostEditScenarioPosition, name = id): PostEditCommand =>
  ({ kind: "addScenarioComponent", id, component: { kind: to.target === "cell" ? "node_event" : "passage_event", settings: settings(name) }, to });
const kindAt = (position: PostEditScenarioPosition) => (position.target === "cell" ? "node_event" as const : "passage_event" as const);
const configure = (id: string, from: string, to: string, position: PostEditScenarioPosition = cellAt(0, 0)): PostEditCommand =>
  ({ kind: "configureScenarioComponent", id, componentKind: kindAt(position), position, from: settings(from), to: settings(to) });
const move = (id: string, from: PostEditScenarioPosition, to: PostEditScenarioPosition): PostEditCommand => ({ kind: "moveScenarioComponent", id, componentKind: kindAt(from), from, to });
const remove = (id: string, from: PostEditScenarioPosition): PostEditCommand => ({ kind: "removeScenarioComponent", id, componentKind: kindAt(from), from });

describe("scenario component commands: replay", () => {
  it("adds, configures, moves and removes a component", () => {
    const base = baseline();
    const commands = [add("sc1", cellAt(0, 0)), configure("sc1", "sc1", "renamed"), move("sc1", cellAt(0, 0), cellAt(2, 1))];
    expect(replayPostEditCommands(base, commands).scenarioComponents).toEqual([entry("sc1", cellAt(2, 1), "renamed")]);
    expect(replayPostEditCommands(base, [...commands, remove("sc1", cellAt(2, 1))]).scenarioComponents).toEqual([]);
  });

  it("refuses to add a component twice, or to configure, move or remove one that is not in the maze", () => {
    const inMaze = derived([entry("sc1", cellAt(0, 0))]);
    const context = baseline().context;
    expect(applyPostEditCommand(context, inMaze, add("sc1", cellAt(1, 1))).applied).toBe(false);
    expect(applyPostEditCommand(context, derived(), configure("sc1", "a", "b")).applied).toBe(false);
    expect(applyPostEditCommand(context, derived(), move("sc1", cellAt(0, 0), cellAt(1, 1))).applied).toBe(false);
    expect(applyPostEditCommand(context, derived(), remove("sc1", cellAt(0, 0))).applied).toBe(false);
  });

  it("adds, patches and removes a variable of the scenario", () => {
    const base = baseline([], [variable(0)]);
    const added: PostEditCommand = { kind: "addScenarioVariable", variable: variable(1) };
    const patched: PostEditCommand = { kind: "patchScenarioVariable", id: 1, from: variable(1), to: { ...variable(1), initial: 5 } };
    const removed: PostEditCommand = { kind: "removeScenarioVariable", variable: { ...variable(1), initial: 5 } };
    expect(replayPostEditCommands(base, [added]).scenarioVariables.map((v) => v.id)).toEqual([0, 1]);
    expect(replayPostEditCommands(base, [added, patched]).scenarioVariables[1].initial).toBe(5);
    expect(replayPostEditCommands(base, [added, patched, removed]).scenarioVariables.map((v) => v.id)).toEqual([0]);
    const context = base.context;
    expect(applyPostEditCommand(context, base.derived, { kind: "addScenarioVariable", variable: variable(0) }).applied).toBe(false);
    expect(applyPostEditCommand(context, base.derived, patched).applied).toBe(false);
    expect(applyPostEditCommand(context, base.derived, removed).applied).toBe(false);
  });
});

describe("scenario components under a wall", () => {
  const a = { kind: "node" as const, id: 0 };
  const b = { kind: "node" as const, id: 1 };
  const nodes = [
    { id: 0, x: 0, y: 0, i: 0 }, { id: 1, x: 1, y: 0, i: 0 },
  ] as unknown as NodeDto[];
  const base: PostEditBaseline = {
    revision: 0,
    context: { nodes, edges: [], resolveSplit: () => undefined },
    derived: {
      ...derived([entry("sc1", passageAt(0, 0)), entry("sc2", cellAt(0, 0))]),
      edges: { [edgeKey(a, b)]: { from: a, to: b, kind: "basic" }, [edgeKey(b, a)]: { from: b, to: a, kind: "basic" } },
    },
  };

  it("a wall on the side takes the passage component away, a node event on the cell stays", () => {
    const wall: PostEditCommand = { kind: "setEdgePair", a, b, aToB: { from: a, to: b, kind: "wall" }, bToA: { from: b, to: a, kind: "wall" } };
    const state = replayPostEditCommands(base, [wall]);
    expect(state.scenarioComponents.map((c) => c.id)).toEqual(["sc2"]);
    // The state is rebuilt from the log, so dropping the wall command brings the component back.
    expect(replayPostEditCommands(base, []).scenarioComponents.map((c) => c.id)).toEqual(["sc1", "sc2"]);
  });

  it("a one-way edge keeps the component", () => {
    const oneWay: PostEditCommand = { kind: "setEdgePair", a, b, aToB: { from: a, to: b, kind: "basic" }, bToA: { from: b, to: a, kind: "wall" } };
    expect(replayPostEditCommands(base, [oneWay]).scenarioComponents.map((c) => c.id)).toEqual(["sc1", "sc2"]);
  });
});

describe("scenario component commands: lifelines and labels", () => {
  it("shares one lifeline per component and treats add as the create", () => {
    expect(lifelineKeysOf(add("sc1", cellAt(0, 0)))).toEqual(["scenario:sc1"]);
    expect(lifelineKeysOf(configure("sc1", "a", "b"))).toEqual(["scenario:sc1"]);
    expect(lifelineKeysOf(move("sc1", cellAt(0, 0), cellAt(1, 0)))).toEqual(["scenario:sc1"]);
    expect(lifelineKeysOf(remove("sc1", cellAt(0, 0)))).toEqual(["scenario:sc1"]);
    expect(isCreateCommand(add("sc1", cellAt(0, 0)))).toBe(true);
    expect(isCreateCommand(remove("sc1", cellAt(0, 0)))).toBe(false);
    expect(lifelineKeysOf({ kind: "addScenarioVariable", variable: variable(3) })).toEqual(["scenarioVariable:3"]);
    expect(isCreateCommand({ kind: "addScenarioVariable", variable: variable(3) })).toBe(true);
  });

  it("a point reset takes the commands of the components that stand or stood on the cell", () => {
    const base = baseline([entry("sc1", cellAt(0, 0)), entry("sc2", cellAt(5, 5))]);
    const commands = [move("sc1", cellAt(0, 0), cellAt(1, 1)), move("sc2", cellAt(5, 5), cellAt(6, 6))];
    expect(filterCommandsForPoint(base, commands, [1, 1], 0)).toEqual([commands[1]]);
    expect(filterCommandsForPoint(base, commands, [0, 0], 0)).toEqual([commands[1]]);
  });

  it("deleting the removal of a baseline component keeps it, and the rows of the Changes panel carry its id", () => {
    const base = baseline([entry("sc1", cellAt(0, 0))]);
    const commands = [move("sc1", cellAt(0, 0), cellAt(1, 0)), remove("sc1", cellAt(1, 0))];
    expect(deleteCommandAt(base, commands, 1)).toEqual([commands[0]]);
    expect(entityIdOf(commands[1])).toBe("sc1");
    const nodes: NodeDto[] = [];
    const label = postEditCommandLabel(commands[1], buildNodeByIdMap(nodes), false, null);
    expect(label.entityId).toBe("sc1");
    expect(label.bubbles).toHaveLength(1);
    expect(postEditCommandLabel(add("sc1", passageAt(0, 0)), buildNodeByIdMap(nodes), false, null).bubbles).toHaveLength(2);
    expect(postEditCommandLabel(configure("sc1", "a", "b"), buildNodeByIdMap(nodes), false, null).entityId).toBe("sc1");
  });
});

describe("scenario component commands: compaction", () => {
  const base = baseline([entry("sc1", cellAt(0, 0))]);

  it("folds a chain of moves into the last one", () => {
    const commands = [move("sc1", cellAt(0, 0), cellAt(1, 0)), move("sc1", cellAt(1, 0), cellAt(2, 0))];
    expect(compactPostEditCommands(base, commands)).toEqual([move("sc1", cellAt(0, 0), cellAt(2, 0))]);
  });

  it("folds a chain of reconfigurations into the last one", () => {
    const commands = [configure("sc1", "a", "b"), configure("sc1", "b", "c")];
    expect(compactPostEditCommands(base, commands)).toEqual([commands[1]]);
  });

  it("drops the edits before the removal of a component of the baseline and keeps the removal", () => {
    const commands = [move("sc1", cellAt(0, 0), cellAt(1, 0)), configure("sc1", "a", "b"), remove("sc1", cellAt(1, 0))];
    expect(compactPostEditCommands(base, commands)).toEqual([remove("sc1", cellAt(0, 0))]);
  });

  it("drops a component added and removed within the log altogether", () => {
    const empty = baseline();
    const commands = [add("sc2", cellAt(0, 0)), move("sc2", cellAt(0, 0), cellAt(1, 0)), remove("sc2", cellAt(1, 0))];
    expect(compactPostEditCommands(empty, commands)).toEqual([]);
  });

  it("drops a variable added and removed within the log altogether, keeps the removal of one of the baseline", () => {
    const withVariable = baseline([], [variable(0)]);
    const addedAndRemoved: PostEditCommand[] = [{ kind: "addScenarioVariable", variable: variable(1) }, { kind: "removeScenarioVariable", variable: variable(1) }];
    expect(compactPostEditCommands(withVariable, addedAndRemoved)).toEqual([]);
    const removal: PostEditCommand = { kind: "removeScenarioVariable", variable: variable(0) };
    expect(compactPostEditCommands(withVariable, [{ kind: "patchScenarioVariable", id: 0, from: variable(0), to: { ...variable(0), initial: 2 } }, removal])).toEqual([removal]);
  });
});

describe("scenario component commands: project file validation", () => {
  it("round trips every command", () => {
    const commands: PostEditCommand[] = [
      add("sc1", cellAt(0, 0)), configure("sc1", "a", "b"), move("sc1", cellAt(0, 0), passageAt(1, 1)), remove("sc1", passageAt(1, 1)),
      { kind: "addScenarioVariable", variable: variable(2) },
      { kind: "patchScenarioVariable", id: 2, from: variable(2), to: { ...variable(2), initial: 3 } },
      { kind: "removeScenarioVariable", variable: variable(2) },
    ];
    for (const command of commands) {
      expect(validatePostEditCommand(JSON.parse(JSON.stringify(command)), "cmd")).toEqual(command);
    }
  });

  it("refuses a position of an unknown target or passage kind, and a component of a kind post-edit has no use for", () => {
    expect(() => validatePostEditCommand({ kind: "removeScenarioComponent", id: "sc1", componentKind: "node_event", from: { target: "zone" } }, "cmd")).toThrow();
    expect(() => validatePostEditCommand({ kind: "removeScenarioComponent", id: "sc1", componentKind: "node_event", from: { target: "passage", from: { x: 0, y: 0, level: 0 }, to: { x: 1, y: 0, level: 0 }, passageKind: "portal" } }, "cmd")).toThrow();
    expect(() => validatePostEditCommand({ ...add("sc1", cellAt(0, 0)), component: { kind: "start", settings: settings("a") } }, "cmd")).toThrow();
  });
});

function mapComponent(id: string, kind: ScenarioComponent["kind"], over: Partial<ScenarioComponent> = {}): ScenarioComponent {
  return { id, kind, name: id, x: 0, y: 0, ...over } as ScenarioComponent;
}

describe("scenario components in the maze", () => {
  const node = { point: [2, 1] as [number, number] };

  it("builds the baseline from the placements of the stage by entry order, with ids of its own", () => {
    const placements: ScenarioStagePlacement[] = [
      { kind: "node_event", index: 0, node },
      { kind: "passage_event", index: 0, from: { point: [0, 0] }, to: { point: [1, 0] }, passage_kind: "basic" },
    ];
    const components = [mapComponent("a", "node_event", { name: "Alpha" }), mapComponent("b", "passage_event"), mapComponent("c", "node_event")];
    const result = scenarioBaselineComponents(placements, { nodeEvents: [["a"]], passageEvents: [["b"]], passageConditions: [] }, components);
    expect(result.map((c) => [c.id, c.kind, c.settings.name])).toEqual([["sc1", "node_event", "Alpha"], ["sc2", "passage_event", "b"]]);
    expect(result[0].position).toEqual({ target: "cell", cell: { x: 2, y: 1, level: 0 } });
    expect(result[1].position).toEqual({ target: "passage", from: { x: 0, y: 0, level: 0 }, to: { x: 1, y: 0, level: 0 }, passageKind: "basic" });
  });

  it("one entry of several merged components places all of them", () => {
    const placements: ScenarioStagePlacement[] = [{ kind: "node_event", index: 0, node }];
    const components = [mapComponent("a", "node_event"), mapComponent("b", "node_event")];
    const result = scenarioBaselineComponents(placements, { nodeEvents: [["a", "b"]], passageEvents: [], passageConditions: [] }, components);
    expect(result.map((c) => c.id)).toEqual(["sc1", "sc2"]);
  });

  it("knows the kinds post-edit has, and which fit a cell or a side", () => {
    expect(isPostEditScenarioKind("start")).toBe(false);
    expect(isPostEditScenarioKind("passage_condition")).toBe(true);
    expect(postEditKindsFor("cell")).toEqual(["node_event"]);
    expect(postEditKindsFor("passage")).toEqual(["passage_event", "passage_condition"]);
  });

  it("names a new component after the kind and the first free number", () => {
    expect(indexedPostEditComponentName([entry("sc1", cellAt(0, 0), "Event 1")], "Event")).toBe("Event 2");
  });

  it("finds the components that read a variable, in an event or in a nested restriction", () => {
    const event = { name: "e", event: { variable: 3, delta: 1, apply: "every_visit" as const } };
    const nested = { name: "r", condition: { type: "not" as const, child: { type: "compare" as const, variable: 4, op: "ge" as const, value: 1 } } };
    expect(settingsUseVariable(event, 3)).toBe(true);
    expect(settingsUseVariable(event, 4)).toBe(false);
    expect(settingsUseVariable(nested, 4)).toBe(true);
  });

  it("rebuilds the scenario with the events and variables of post-edit", () => {
    const base: ScenarioConfig = { variables: [{ id: 0, initial: 0 }], node_events: [], passage_events: [], passage_conditions: [] } as unknown as ScenarioConfig;
    const event = { variable: 0, delta: 2, apply: "every_visit" as const };
    const placed: PostEditScenarioComponent = { id: "sc1", kind: "node_event", settings: { name: "a", event }, position: cellAt(4, 2) };
    const moved = scenarioWithComponents(base, [placed], [variable(0), variable(1)]);
    expect(moved?.node_events).toHaveLength(1);
    expect(moved?.node_events?.[0].node.point).toEqual([4, 2]);
    expect(moved?.variables?.map((v) => v.id)).toEqual([0, 1]);
    expect(scenarioWithComponents(base, [], [])?.node_events).toEqual([]);
    expect(scenarioWithComponents(null, [placed], [])).toBeNull();
  });
});
