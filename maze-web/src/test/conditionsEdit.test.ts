import { describe, expect, it } from "vitest";
import { ConditionsError, editConditions, generateMaze } from "../wasm/mazeService";
import type { ConditionsOp } from "../wasm/mazeService";
import type { ConditionDto, ConditionsConfig, GenerateConfig } from "../wasm/types";

// Runs against the real `maze-core` module loaded by `setup.ts`.
const compare = (variable: number, value: number): ConditionDto => ({
  nodes: [{ type: "compare", var: variable, op: "ge", value }],
  root: 0,
});

/** Applies the ops one after another, each on the config of the previous answer. */
function run(ops: ConditionsOp[], start: ConditionsConfig = {}) {
  let config = start;
  const results = ops.map((op) => {
    const result = editConditions(config, op);
    config = result.conditions;
    return result;
  });
  // Every answer carries the whole config, so after one op at least every field is set.
  return { config: config as Required<ConditionsConfig>, results };
}

function refusal(config: ConditionsConfig, op: ConditionsOp): ConditionsError {
  try {
    editConditions(config, op);
  } catch (error) {
    expect(error).toBeInstanceOf(ConditionsError);
    return error as ConditionsError;
  }
  throw new Error("the edit was expected to be refused");
}

describe("conditions edit over wasm", () => {
  it("hands out ids and returns the whole canonical config", () => {
    const { config, results } = run([
      { type: "add_variable", initial: 3 },
      { type: "add_effect", node: { point: [1, 0] }, var: 0, delta: 2, apply: "every_visit" },
      { type: "set_passage_condition", from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", condition: compare(0, 1) },
    ]);
    expect(results[0].variable).toBe(0);
    expect(results[1].effect).toBe(0);
    expect(config.variables).toEqual([{ id: 0, initial: 3 }]);
    expect(config.node_effects[0].effects).toEqual([{ id: 0, var: 0, delta: 2, apply: "every_visit" }]);
    expect(config.passages).toHaveLength(1);
    expect(config.next_variable_id).toBe(1);
    expect(config.next_effect_id).toBe(1);
  });

  it("removes a variable together with its effects and the conditions that mention it", () => {
    const { config } = run([
      { type: "add_variable", initial: 0 },
      { type: "add_variable", initial: 0 },
      { type: "add_effect", node: { point: [1, 0] }, var: 1, delta: 1, apply: "every_visit" },
      { type: "set_passage_condition", from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", condition: compare(1, 1) },
      { type: "set_passage_condition", from: { point: [1, 0] }, to: { point: [0, 0] }, kind: "basic", condition: compare(0, 1) },
    ]);
    const result = editConditions(config, { type: "remove_variable", id: 1 });
    expect(result.removed_effects).toEqual([0]);
    expect(result.removed_passages).toEqual([{ from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic" }]);
    expect(result.conditions.variables).toEqual([{ id: 0, initial: 0 }]);
    expect(result.conditions.node_effects).toEqual([]);
    expect(result.conditions.passages).toHaveLength(1);
    // Ids stay spent: the next variable is not 1 again.
    expect(editConditions(result.conditions, { type: "add_variable", initial: 0 }).variable).toBe(2);
  });

  it("updates and removes an effect by its id", () => {
    const { config } = run([
      { type: "add_variable", initial: 0 },
      { type: "add_effect", node: { point: [1, 0] }, var: 0, delta: 2, apply: "every_visit" },
      { type: "update_effect", id: 0, delta: -5, apply: "first_visit" },
    ]);
    expect(config.node_effects[0].effects).toEqual([{ id: 0, var: 0, delta: -5, apply: "first_visit" }]);
    expect(editConditions(config, { type: "remove_effect", id: 0 }).conditions.node_effects).toEqual([]);
  });

  it("gives ids to a config saved without them", () => {
    const legacy: ConditionsConfig = {
      variables: [{ id: 0, initial: 0 }],
      node_effects: [{ node: { point: [1, 0] }, effects: [{ var: 0, delta: 1, apply: "every_visit" }] }],
    };
    const result = editConditions(legacy, { type: "set_variable_initial", id: 0, initial: 4 });
    expect(result.conditions.node_effects[0].effects[0].id).toBe(0);
    expect(result.conditions.next_effect_id).toBe(1);
  });

  it("raises a ConditionsError with core's code and leaves the config alone", () => {
    const { config } = run([{ type: "add_variable", initial: 0 }]);
    const before = structuredClone(config);
    expect(refusal(config, { type: "remove_effect", id: 7 }).problem).toEqual({ code: "unknown_effect", id: 7 });
    expect(refusal(config, { type: "remove_variable", id: 9 }).problem).toEqual({ code: "unknown_variable", var: 9 });
    expect(refusal(config, { type: "remove_passage_condition", from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic" }).problem).toEqual({
      code: "unknown_passage",
    });
    expect(config).toEqual(before);
  });

  it("edits passage effects with the same ids and cascade as node effects", () => {
    const { config, results } = run([
      { type: "add_variable", initial: 0 },
      { type: "add_effect", node: { point: [1, 0] }, var: 0, delta: 1, apply: "every_visit" },
      { type: "add_passage_effect", from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", var: 0, delta: 5, apply: "first_visit" },
      { type: "update_effect", id: 1, delta: -2, apply: "every_visit" },
    ]);
    expect(results[2].effect).toBe(1);
    expect(config.passage_effects).toEqual([
      { from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", effects: [{ id: 1, var: 0, delta: -2, apply: "every_visit" }] },
    ]);
    const removed = editConditions(config, { type: "remove_variable", id: 0 });
    expect(removed.removed_effects).toEqual([0, 1]);
    expect(removed.conditions.passage_effects).toEqual([]);
  });

  it("wraps a request that is not an op as an internal error", () => {
    const error = refusal({}, { type: "explode" } as unknown as ConditionsOp);
    expect(error.problem.code).toBe("internal");
  });
});

describe("conditions read back after generation over wasm", () => {
  const row = (n: number): [number, number][] => Array.from({ length: n }, (_, x) => [x, 0]);
  const declared: ConditionsConfig = {
    variables: [{ id: 0, initial: 3 }],
    node_effects: [{ node: { point: [1, 0] }, effects: [{ var: 0, delta: -1, apply: "every_visit" }] }],
    passages: [{ from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", condition: compare(0, 1) }],
  };

  function generateWith(conditions: ConditionsConfig | undefined) {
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
      ...(conditions && { conditions }),
    } as GenerateConfig);
  }

  it("returns what was declared, with ids and counters filled in", () => {
    const conditions = generateWith(declared).conditions;
    expect(conditions?.variables).toEqual([{ id: 0, initial: 3 }]);
    expect(conditions?.node_effects).toEqual([
      { node: { point: [1, 0] }, effects: [{ id: 0, var: 0, delta: -1, apply: "every_visit" }] },
    ]);
    expect(conditions?.passages).toHaveLength(1);
    expect(conditions?.passage_effects).toEqual([]);
    expect(conditions?.next_variable_id).toBe(1);
    expect(conditions?.next_effect_id).toBe(1);
  });

  it("returns an empty config when nothing was declared", () => {
    const conditions = generateWith(undefined).conditions;
    expect(conditions).toMatchObject({ variables: [], node_effects: [], passages: [], passage_effects: [] });
  });

  it("hands over a config the editor takes on from, and generation accepts back", () => {
    const first = generateWith(declared).conditions as ConditionsConfig;
    const added = editConditions(first, { type: "add_variable", initial: 0 });
    expect(added.variable).toBe(1);
    expect(generateWith(added.conditions).conditions?.variables).toHaveLength(2);
  });
});
