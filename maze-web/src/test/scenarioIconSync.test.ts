import { describe, it, expect } from "vitest";
import { withSyncedVariableIcons, hasManualIconOverrides, iconSourceVariables } from "../store/scenarioIconSync";
import type { ScenarioVariable } from "../scenario/scenarioModel";

const variable = (id: number, icon: ScenarioVariable["icon"]): ScenarioVariable => ({ id, name: `V${id}`, initial: 0, icon });

describe("scenario icon sync (GitHub issue #1177)", () => {
  it("sets the icon override of every variable, drops those of gone variables and keeps other overrides", () => {
    const next = withSyncedVariableIcons({ "0": { fillColor: 1 }, "5": { pictogram: "star" } }, [variable(0, "key"), variable(1, "none")]);
    expect(next).toEqual({ "0": { fillColor: 1, pictogram: "key" } });
  });

  it("returns the same object when everything is in step", () => {
    const overrides = { "0": { pictogram: "key" as const } };
    expect(withSyncedVariableIcons(overrides, [variable(0, "key"), variable(1, "none")])).toBe(overrides);
    expect(hasManualIconOverrides(overrides, [variable(0, "key")])).toBe(false);
    expect(hasManualIconOverrides(overrides, [variable(0, "star")])).toBe(true);
  });

  it("follows the post-edit copy of the variables while post-edit is open", () => {
    const map = [variable(0, "key")];
    const draft = [variable(0, "star")];
    const state = { postEditBaseline: null, postEditDraftScenarioVariables: draft, scenarioVariables: map };
    expect(iconSourceVariables(state)).toBe(map);
    expect(iconSourceVariables({ ...state, postEditBaseline: {} as never })).toBe(draft);
  });
});
