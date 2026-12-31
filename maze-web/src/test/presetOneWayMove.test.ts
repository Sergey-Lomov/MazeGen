import { describe, expect, it } from "vitest";
import { moveOneWayEdge, type PresetConnectionEntry } from "../domain/fieldEditUtils";
import { presetEndpoint } from "../domain/presetEndpoint";
import { presetEdgeKey } from "../domain/presetSplitResolve";
import { presetSideEntities } from "../domain/presetSideEntities";
import { withComponentAdded, withComponentPatched, defaultScenarioMap } from "../scenario/scenarioModel";

const ep = (x: number, y: number) => presetEndpoint([x, y]);
const keyOf = (a: [number, number], b: [number, number]) => presetEdgeKey(ep(...a), ep(...b));
const oneWay = (a: [number, number], b: [number, number], state: "one_way_forward" | "one_way_backward"): [string, PresetConnectionEntry] =>
  [keyOf(a, b), { from: ep(...a), to: ep(...b), state, source: "user" }];

describe("moving a one-way edge (GitHub issue #1176)", () => {
  it("moves the edge to the target face and keeps its travel direction", () => {
    const connections = new Map([oneWay([0, 0], [1, 0], "one_way_forward")]);
    const moved = moveOneWayEdge(connections, keyOf([0, 0], [1, 0]), { key: "", from: [3, 2], to: [4, 2] });
    expect(moved.has(keyOf([0, 0], [1, 0]))).toBe(false);
    expect(moved.get(keyOf([3, 2], [4, 2]))).toMatchObject({ state: "one_way_forward", source: "user" });
  });

  it("flips the stored state when the target is oriented against the direction", () => {
    const connections = new Map([oneWay([0, 0], [1, 0], "one_way_forward")]);
    const moved = moveOneWayEdge(connections, keyOf([0, 0], [1, 0]), { key: "", from: [4, 2], to: [3, 2] });
    expect(moved.get(keyOf([3, 2], [4, 2]))).toMatchObject({ from: ep(4, 2), state: "one_way_backward" });
  });

  it("ignores a face that is not a user one-way edge and the same face", () => {
    const passage = new Map<string, PresetConnectionEntry>([[keyOf([0, 0], [1, 0]), { from: ep(0, 0), to: ep(1, 0), state: "passage", source: "user" }]]);
    expect(moveOneWayEdge(passage, keyOf([0, 0], [1, 0]), { key: "", from: [2, 0], to: [3, 0] })).toBe(passage);
    const connections = new Map([oneWay([0, 0], [1, 0], "one_way_forward")]);
    expect(moveOneWayEdge(connections, keyOf([0, 0], [1, 0]), { key: "", from: [1, 0], to: [0, 0] })).toBe(connections);
  });
});

describe("what the move tool can pick on a side (GitHub issue #1176)", () => {
  it("lists every passage component and a one-way edge of the side", () => {
    const first = withComponentAdded(defaultScenarioMap(), "passage_event", "Event", 0, 0);
    const second = withComponentAdded(first.map, "passage_condition", "Condition", 0, 0);
    let map = second.map;
    for (const id of [first.id, second.id]) {
      map = withComponentPatched(map, id, { unplaced: undefined, passageKind: "basic", from: { x: 0, y: 0, level: 0 }, to: { x: 1, y: 0, level: 0 } });
    }
    const source = { scenarioComponents: map.components, presetConnections: new Map([oneWay([0, 0], [1, 0], "one_way_forward")]), presetActiveSplitNode: {} };
    const entities = presetSideEntities(source, { key: "", from: [1, 0], to: [0, 0] }, undefined);
    expect(entities.map((e) => e.kind)).toEqual(["scenario_component", "scenario_component", "edge"]);
    expect(presetSideEntities(source, { key: "", from: [5, 5], to: [6, 5] }, undefined)).toEqual([]);
  });
});
