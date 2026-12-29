import { describe, expect, it } from "vitest";
import type { ConditionDto } from "../wasm/types";
import type { ScenarioCondition } from "../scenario/scenarioModel";
import { conditionFromDto, conditionLines, doorVariable, resolveScenarioPassageConditions, type ConditionPart } from "../domain/selectors/mazeSelectors/scenarioPassageConditions";

const cmp = (variable: number, op: "gt" | "ge" | "lt" | "eq" = "gt", value = 0): ScenarioCondition => ({ type: "compare", variable, op, value });
const text = (line: ConditionPart[]): string => line.map((p) => (p.kind === "text" ? p.text : `v${p.variable}${p.op}${p.value}`)).join(" ");
const opts = { wrap: false, upperCase: true };

describe("conditionFromDto", () => {
  it("rebuilds the nested tree from the flat nodes", () => {
    const dto = { nodes: [{ type: "compare", var: 0, op: "gt", value: 0 }, { type: "compare", var: 1, op: "lt", value: 3 }, { type: "any", children: [0, 1] }], root: 2 } as unknown as ConditionDto;
    expect(conditionFromDto(dto)).toEqual({ type: "any", children: [cmp(0), cmp(1, "lt", 3)] });
  });

  it("reads a malformed tree as null", () => {
    const dto = { nodes: [{ type: "any", children: [1] }, { type: "compare", var: 0, op: "gt", value: 0 }], root: 0 } as unknown as ConditionDto;
    expect(conditionFromDto(dto)).toBeNull();
    expect(conditionFromDto({ nodes: [], root: 0 } as unknown as ConditionDto)).toBeNull();
  });
});

describe("resolveScenarioPassageConditions", () => {
  it("is empty without a scenario", () => {
    expect(resolveScenarioPassageConditions(null, [], {})).toEqual([]);
  });
});

describe("conditionLines", () => {
  it("joins parts by the separator and parenthesizes a nested group", () => {
    const condition: ScenarioCondition = { type: "all", children: [cmp(0), { type: "any", children: [cmp(1), cmp(2)] }] };
    expect(conditionLines(condition, opts).map(text)).toEqual(["v0gt0 AND ( v1gt0 OR v2gt0 )"]);
  });

  it("writes the words in lower case on request", () => {
    expect(conditionLines({ type: "any", children: [cmp(0), cmp(1)] }, { wrap: false, upperCase: false }).map(text)).toEqual(["v0gt0 or v1gt0"]);
  });

  it("puts each top-level part on its own line when wrapping, the separator at the line end", () => {
    const condition: ScenarioCondition = { type: "all", children: [cmp(0), cmp(1), cmp(2)] };
    expect(conditionLines(condition, { wrap: true, upperCase: true }).map(text)).toEqual(["v0gt0 AND", "v1gt0 AND", "v2gt0"]);
  });

  it("reads a group of one part as the part and empty groups as constants", () => {
    expect(conditionLines({ type: "all", children: [cmp(0)] }, opts).map(text)).toEqual(["v0gt0"]);
    expect(conditionLines({ type: "all", children: [] }, opts).map(text)).toEqual(["TRUE"]);
    expect(conditionLines({ type: "any", children: [] }, opts).map(text)).toEqual(["FALSE"]);
  });

  it("puts NOT before its part", () => {
    expect(conditionLines({ type: "not", child: cmp(0) }, opts).map(text)).toEqual(["NOT v0gt0"]);
  });
});

describe("doorVariable", () => {
  it("accepts > 0 and >= 1 on a single comparison", () => {
    expect(doorVariable(cmp(3, "gt", 0))).toBe(3);
    expect(doorVariable(cmp(3, "ge", 1))).toBe(3);
  });

  it("rejects other checks, groups and the placeholder", () => {
    expect(doorVariable(cmp(3, "gt", 1))).toBeNull();
    expect(doorVariable(cmp(3, "eq", 0))).toBeNull();
    expect(doorVariable({ type: "all", children: [cmp(0), cmp(1)] })).toBeNull();
    expect(doorVariable(cmp(-1))).toBeNull();
  });
});
