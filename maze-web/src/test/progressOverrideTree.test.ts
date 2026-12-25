import { describe, it, expect } from "vitest";
import { PROGRESS_OVERRIDE_ORDER, PROGRESS_OVERRIDE_TREE } from "../components/features/progressOverrideTree";
import { PROGRESS_OVERRIDE_FIELDS } from "../store/scenarioNodeEventStyle";

describe("progress override tree (GitHub issue #1157)", () => {
  it("lists every overridable parameter exactly once", () => {
    expect([...PROGRESS_OVERRIDE_ORDER].sort()).toEqual([...PROGRESS_OVERRIDE_FIELDS].sort());
    expect(new Set(PROGRESS_OVERRIDE_ORDER).size).toBe(PROGRESS_OVERRIDE_ORDER.length);
  });

  it("has the three top-level groups in the order of the settings panel", () => {
    expect(PROGRESS_OVERRIDE_TREE).toHaveLength(3);
    expect(PROGRESS_OVERRIDE_ORDER[0]).toBe("showBody");
    expect(PROGRESS_OVERRIDE_ORDER.indexOf("value.position")).toBeGreaterThan(PROGRESS_OVERRIDE_ORDER.indexOf("pictogramSize"));
    expect(PROGRESS_OVERRIDE_ORDER.indexOf("repeat.position")).toBeGreaterThan(PROGRESS_OVERRIDE_ORDER.indexOf("value.borderColor"));
  });
});
