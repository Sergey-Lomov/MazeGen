import { describe, expect, it } from "vitest";
import { ScenarioError, editScenario, generateMaze } from "../wasm/mazeService";
import type { ScenarioOp } from "../wasm/mazeService";
import type { ConditionDto, ScenarioConfig, GenerateConfig } from "../wasm/types";

// Runs against the real `maze-core` module loaded by `setup.ts`.
const compare = (variable: number, value: number): ConditionDto => ({
  nodes: [{ type: "compare", var: variable, op: "ge", value }],
  root: 0,
});

/** Applies the ops one after another, each on the config of the previous answer. */
function run(ops: ScenarioOp[], start: ScenarioConfig = {}) {
  let config = start;
  const results = ops.map((op) => {
    const result = editScenario(config, op);
    config = result.scenario;
    return result;
  });
  // Every answer carries the whole config, so after one op at least every field is set.
  return { config: config as Required<ScenarioConfig>, results };
}

function refusal(config: ScenarioConfig, op: ScenarioOp): ScenarioError {
  try {
    editScenario(config, op);
  } catch (error) {
    expect(error).toBeInstanceOf(ScenarioError);
    return error as ScenarioError;
  }
  throw new Error("the edit was expected to be refused");
}

describe("scenario edit over wasm", () => {
  it("hands out ids and returns the whole canonical config", () => {
    const { config, results } = run([
      { type: "add_variable", initial: 3 },
      { type: "add_event", node: { point: [1, 0] }, var: 0, delta: 2, apply: "every_visit" },
      { type: "set_passage_condition", from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", condition: compare(0, 1) },
    ]);
    expect(results[0].variable).toBe(0);
    expect(results[1].event).toBe(0);
    expect(config.variables).toEqual([{ id: 0, initial: 3 }]);
    expect(config.node_events[0].events).toEqual([{ id: 0, var: 0, delta: 2, apply: "every_visit" }]);
    expect(config.passage_conditions).toHaveLength(1);
    expect(config.next_variable_id).toBe(1);
    expect(config.next_event_id).toBe(1);
  });

  it("removes a variable together with its events and the scenario that mention it", () => {
    const { config } = run([
      { type: "add_variable", initial: 0 },
      { type: "add_variable", initial: 0 },
      { type: "add_event", node: { point: [1, 0] }, var: 1, delta: 1, apply: "every_visit" },
      { type: "set_passage_condition", from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", condition: compare(1, 1) },
      { type: "set_passage_condition", from: { point: [1, 0] }, to: { point: [2, 0] }, kind: "basic", condition: compare(0, 1) },
    ]);
    const result = editScenario(config, { type: "remove_variable", id: 1 });
    expect(result.removed_events).toEqual([0]);
    expect(result.removed_passages).toEqual([{ from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic" }]);
    expect(result.scenario.variables).toEqual([{ id: 0, initial: 0 }]);
    expect(result.scenario.node_events).toEqual([]);
    expect(result.scenario.passage_conditions).toHaveLength(1);
    // Ids stay spent: the next variable is not 1 again.
    expect(editScenario(result.scenario, { type: "add_variable", initial: 0 }).variable).toBe(2);
  });

  it("updates and removes an event by its id", () => {
    const { config } = run([
      { type: "add_variable", initial: 0 },
      { type: "add_event", node: { point: [1, 0] }, var: 0, delta: 2, apply: "every_visit" },
      { type: "update_event", id: 0, delta: -5, apply: "first_visit" },
    ]);
    expect(config.node_events[0].events).toEqual([{ id: 0, var: 0, delta: -5, apply: "first_visit" }]);
    expect(editScenario(config, { type: "remove_event", id: 0 }).scenario.node_events).toEqual([]);
  });

  it("gives ids to a config saved without them", () => {
    const legacy: ScenarioConfig = {
      variables: [{ id: 0, initial: 0 }],
      node_events: [{ node: { point: [1, 0] }, events: [{ var: 0, delta: 1, apply: "every_visit" }] }],
    };
    const result = editScenario(legacy, { type: "set_variable_initial", id: 0, initial: 4 });
    expect(result.scenario.node_events[0].events[0].id).toBe(0);
    expect(result.scenario.next_event_id).toBe(1);
  });

  it("raises a ScenarioError with core's code and leaves the config alone", () => {
    const { config } = run([{ type: "add_variable", initial: 0 }]);
    const before = structuredClone(config);
    expect(refusal(config, { type: "remove_event", id: 7 }).problem).toEqual({ code: "unknown_event", id: 7 });
    expect(refusal(config, { type: "remove_variable", id: 9 }).problem).toEqual({ code: "unknown_variable", var: 9 });
    expect(refusal(config, { type: "remove_passage_condition", from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic" }).problem).toEqual({
      code: "unknown_passage",
    });
    expect(config).toEqual(before);
  });

  it("edits passage events with the same ids and cascade as node events", () => {
    const { config, results } = run([
      { type: "add_variable", initial: 0 },
      { type: "add_event", node: { point: [1, 0] }, var: 0, delta: 1, apply: "every_visit" },
      { type: "add_passage_event", from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", var: 0, delta: 5, apply: "first_visit" },
      { type: "update_event", id: 1, delta: -2, apply: "every_visit" },
    ]);
    expect(results[2].event).toBe(1);
    expect(config.passage_events).toEqual([
      { from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", events: [{ id: 1, var: 0, delta: -2, apply: "every_visit" }] },
    ]);
    const removed = editScenario(config, { type: "remove_variable", id: 0 });
    expect(removed.removed_events).toEqual([0, 1]);
    expect(removed.scenario.passage_events).toEqual([]);
  });

  it("wraps a request that is not an op as an internal error", () => {
    const error = refusal({}, { type: "explode" } as unknown as ScenarioOp);
    expect(error.problem.code).toBe("internal");
  });
});

describe("scenario read back after generation over wasm", () => {
  const row = (n: number): [number, number][] => Array.from({ length: n }, (_, x) => [x, 0]);
  const declared: ScenarioConfig = {
    variables: [{ id: 0, initial: 3 }],
    node_events: [{ node: { point: [1, 0] }, events: [{ var: 0, delta: -1, apply: "every_visit" }] }],
    passage_conditions: [{ from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", condition: compare(0, 1) }],
  };

  function generateWith(scenario: ScenarioConfig | undefined) {
    return generateMaze(1, {
      tessellation: { kind: "square", params: {} },
      level_fields: [row(3)],
      stages: [],
      initial: { method: "custom_vertex_based" },
      elements: { one_way_chance: 0 },
      preset_connections: [
        { from: { point: [0, 0] }, to: { point: [1, 0] }, state: "passage" },
        { from: { point: [1, 0] }, to: { point: [2, 0] }, state: "passage" },
      ],
      ...(scenario && { scenario }),
    } as GenerateConfig);
  }

  it("returns what was declared, with ids and counters filled in", () => {
    const scenario = generateWith(declared).scenario;
    expect(scenario?.variables).toEqual([{ id: 0, initial: 3 }]);
    expect(scenario?.node_events).toEqual([
      { node: { point: [1, 0] }, events: [{ id: 0, var: 0, delta: -1, apply: "every_visit" }] },
    ]);
    expect(scenario?.passage_conditions).toHaveLength(1);
    expect(scenario?.passage_events).toEqual([]);
    expect(scenario?.next_variable_id).toBe(1);
    expect(scenario?.next_event_id).toBe(1);
  });

  it("returns an empty config when nothing was declared", () => {
    const scenario = generateWith(undefined).scenario;
    expect(scenario).toMatchObject({ variables: [], node_events: [], passage_conditions: [], passage_events: [] });
  });

  it("hands over a config the editor takes on from, and generation accepts back", () => {
    const first = generateWith(declared).scenario as ScenarioConfig;
    const added = editScenario(first, { type: "add_variable", initial: 0 });
    expect(added.variable).toBe(1);
    expect(generateWith(added.scenario).scenario?.variables).toHaveLength(2);
  });
});
