import { describe, it, expect } from "vitest";
import { SCENARIO_OVERRIDE_ORDER, SCENARIO_OVERRIDE_TREE } from "../components/features/scenarioOverrideTree";
import { SCENARIO_OVERRIDE_FIELDS } from "../store/scenarioNodeEventStyle";

describe("progress override tree (GitHub issue #1157)", () => {
  it("lists every overridable parameter exactly once", () => {
    expect([...SCENARIO_OVERRIDE_ORDER].sort()).toEqual([...SCENARIO_OVERRIDE_FIELDS].sort());
    expect(new Set(SCENARIO_OVERRIDE_ORDER).size).toBe(SCENARIO_OVERRIDE_ORDER.length);
  });

  it("has the three top-level groups in the order of the settings panel", () => {
    expect(SCENARIO_OVERRIDE_TREE).toHaveLength(3);
    expect(SCENARIO_OVERRIDE_ORDER[0]).toBe("showBody");
    expect(SCENARIO_OVERRIDE_ORDER.indexOf("value.position")).toBeGreaterThan(SCENARIO_OVERRIDE_ORDER.indexOf("pictogramSize"));
    expect(SCENARIO_OVERRIDE_ORDER.indexOf("repeat.position")).toBeGreaterThan(SCENARIO_OVERRIDE_ORDER.indexOf("value.borderColor"));
  });
});
