import { describe, it, expect } from "vitest";
import { buildTestProgressConditions } from "../store/testProgressConditions";

const grid = (width: number, height: number): [number, number][] =>
  Array.from({ length: width * height }, (_, i): [number, number] => [i % width, Math.floor(i / width)]);

describe("buildTestProgressConditions", () => {
  it("makes two variables with three effects each: +1 -1 +1 and +1 -2 +2", () => {
    const conditions = buildTestProgressConditions([grid(6, 6)], new Set())!;
    expect(conditions.variables).toEqual([{ id: 0, initial: 0 }, { id: 1, initial: 0 }]);
    const deltasOf = (variable: number) => conditions.node_effects!.flatMap((entry) => entry.effects).filter((effect) => effect.var === variable).map((effect) => effect.delta);
    expect(deltasOf(0)).toEqual([1, -1, 1]);
    expect(deltasOf(1)).toEqual([1, -2, 2]);
  });

  it("puts every effect on its own cell, spread over the field", () => {
    const nodes = buildTestProgressConditions([grid(6, 6)], new Set())!.node_effects!.map((entry) => entry.node.point);
    expect(new Set(nodes.map((point) => point.join(","))).size).toBe(6);
    expect(new Set(nodes.map((point) => point[1])).size).toBeGreaterThan(3);
  });

  it("skips excluded cells and addresses cells of upper floors by level", () => {
    const first = buildTestProgressConditions([grid(3, 3), grid(3, 3)], new Set())!;
    const skipped = new Set(first.node_effects!.map((entry) => `${entry.node.point.join(",")}${entry.node.level ? `@${entry.node.level}` : ""}`));
    const second = buildTestProgressConditions([grid(3, 3), grid(3, 3)], skipped)!;
    for (const entry of second.node_effects!) {
      expect(skipped.has(`${entry.node.point.join(",")}${entry.node.level ? `@${entry.node.level}` : ""}`)).toBe(false);
    }
    expect(first.node_effects!.some((entry) => entry.node.level === 1)).toBe(true);
    expect(first.node_effects!.every((entry) => entry.node.level !== 0)).toBe(true);
  });

  it("makes nothing for a maze with too few cells", () => {
    expect(buildTestProgressConditions([grid(2, 2)], new Set())).toBeUndefined();
  });
});
