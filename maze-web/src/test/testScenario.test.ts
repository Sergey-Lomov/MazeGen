import { describe, it, expect } from "vitest";
import { buildTestScenario } from "../store/testScenario";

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
});
