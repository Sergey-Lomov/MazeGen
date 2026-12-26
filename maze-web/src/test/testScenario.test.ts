import { describe, it, expect } from "vitest";
import { buildTestScenario, withTestPassageEvents } from "../store/testScenario";
import type { EdgeDto, NodeDto } from "../wasm/types";

const grid = (width: number, height: number): [number, number][] =>
  Array.from({ length: width * height }, (_, i): [number, number] => [i % width, Math.floor(i / width)]);

describe("buildTestScenario", () => {
  it("makes two variables with three events each: +1 -1 +1 and +1 -2 +2", () => {
    const scenario = buildTestScenario([grid(6, 6)], new Set())!;
    expect(scenario.variables).toEqual([{ id: 0, initial: 0 }, { id: 1, initial: 0 }]);
    const deltasOf = (variable: number) => scenario.node_events!.flatMap((entry) => entry.events).filter((event) => event.var === variable).map((event) => event.delta);
    expect(deltasOf(0)).toEqual([1, -1, 1]);
    expect(deltasOf(1)).toEqual([1, -2, 2]);
  });

  it("puts every event on its own cell, spread over the field", () => {
    const nodes = buildTestScenario([grid(6, 6)], new Set())!.node_events!.map((entry) => entry.node.point);
    expect(new Set(nodes.map((point) => point.join(","))).size).toBe(6);
    expect(new Set(nodes.map((point) => point[1])).size).toBeGreaterThan(3);
  });

  it("skips excluded cells and addresses cells of upper floors by level", () => {
    const first = buildTestScenario([grid(3, 3), grid(3, 3)], new Set())!;
    const skipped = new Set(first.node_events!.map((entry) => `${entry.node.point.join(",")}${entry.node.level ? `@${entry.node.level}` : ""}`));
    const second = buildTestScenario([grid(3, 3), grid(3, 3)], skipped)!;
    for (const entry of second.node_events!) {
      expect(skipped.has(`${entry.node.point.join(",")}${entry.node.level ? `@${entry.node.level}` : ""}`)).toBe(false);
    }
    expect(first.node_events!.some((entry) => entry.node.level === 1)).toBe(true);
    expect(first.node_events!.every((entry) => entry.node.level !== 0)).toBe(true);
  });

  it("makes nothing for a maze with too few cells", () => {
    expect(buildTestScenario([grid(2, 2)], new Set())).toBeUndefined();
  });

  it("puts passage events on existing basic passages, two on one and one on another, and only between nodes alone at their point", () => {
    const scenario = buildTestScenario([grid(6, 6)], new Set())!;
    const nodes = grid(6, 1).map(([x, y], id) => ({ id, x, y, i: id })) as NodeDto[];
    const edges: EdgeDto[] = nodes.slice(1).map((node) => ({ from: node.id - 1, to: node.id, kind: "basic" }));
    const passages = withTestPassageEvents(scenario, nodes, edges)!.passage_events!;
    expect(passages.map((entry) => entry.events.length)).toEqual([2, 1]);
    expect(passages.every((entry) => entry.kind === "basic")).toBe(true);
    expect(new Set(passages.map((entry) => entry.from.point.join(","))).size).toBe(2);
    const split = [...nodes, { id: 9, x: 0, y: 0, i: 9 } as NodeDto];
    expect(withTestPassageEvents(scenario, split, [{ from: 0, to: 9, kind: "basic" }, { from: 1, to: 2, kind: "teleport" }])).toBe(scenario);
    expect(withTestPassageEvents(null, nodes, edges)).toBeNull();
  });
});
