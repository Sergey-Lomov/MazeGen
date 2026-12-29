import { describe, expect, it } from "vitest";
import { groupScenarioWarnings, skippedComponentNames, stageSkippedWarning } from "../components/features/scenarioWarningTexts";

describe("groupScenarioWarnings", () => {
  it("makes one warning per kind of problem, listing every component in its details only", () => {
    const warnings = groupScenarioWarnings([
      { name: "Node event 1", kind: "node_event", code: "no_variable" },
      { name: "Node event 3", kind: "node_event", code: "no_variable" },
      { name: "Restriction 1", kind: "passage_condition", code: "no_variable" },
      { name: "Node event 2", kind: "node_event", code: "outside_field" },
      { name: "Passage 1", kind: "passage_event", code: "outside_field" },
    ], ["Gold", "Keys"]);
    expect(warnings).toHaveLength(4);
    expect(warnings.some((w) => w.components === "Node event 1, Node event 3")).toBe(true);
    expect(warnings.some((w) => w.components === "Node event 2, Passage 1")).toBe(true);
    expect(warnings.some((w) => w.message.endsWith("Gold, Keys") && w.components === undefined)).toBe(true);
    expect(warnings.filter((w) => w.components !== undefined).every((w) => !w.message.includes("Node event"))).toBe(true);
  });

  it("makes none while nothing is wrong", () => {
    expect(groupScenarioWarnings([], [])).toEqual([]);
  });
});

describe("stageSkippedWarning", () => {
  it("merges every skipped component into one warning, each named once", () => {
    const warnings = stageSkippedWarning([
      { kind: "node_event", index: 0 },
      { kind: "node_event", index: 0 },
      { kind: "passage_event", index: 1 },
    ]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0].components?.split(", ")).toHaveLength(2);
  });

  it("names the components of the analytics issue by kind and a number counted from 1", () => {
    expect(skippedComponentNames("")).toBe("");
    const names = skippedComponentNames("finish:0,node_event:2").split(", ");
    expect(names).toHaveLength(2);
    expect(names[0]).toMatch(/ 1$/);
    expect(names[1]).toMatch(/ 3$/);
  });
});
