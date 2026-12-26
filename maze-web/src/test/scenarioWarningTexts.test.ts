import { describe, expect, it } from "vitest";
import { groupScenarioWarnings } from "../components/features/scenarioWarningTexts";

describe("groupScenarioWarnings", () => {
  it("makes one warning per kind of problem, naming every component", () => {
    const warnings = groupScenarioWarnings([
      { name: "Node event 1", kind: "node_event", code: "no_variable" },
      { name: "Node event 3", kind: "node_event", code: "no_variable" },
      { name: "Restriction 1", kind: "passage_condition", code: "no_variable" },
      { name: "Node event 2", kind: "node_event", code: "outside_field" },
      { name: "Passage 1", kind: "passage_event", code: "outside_field" },
    ], ["Gold", "Keys"]);
    expect(warnings).toHaveLength(4);
    expect(warnings.some((w) => w.includes("Node event 1, Node event 3"))).toBe(true);
    expect(warnings.some((w) => w.includes("Node event 2, Passage 1"))).toBe(true);
    expect(warnings.some((w) => w.endsWith("Gold, Keys"))).toBe(true);
  });

  it("makes none while nothing is wrong", () => {
    expect(groupScenarioWarnings([], [])).toEqual([]);
  });
});
