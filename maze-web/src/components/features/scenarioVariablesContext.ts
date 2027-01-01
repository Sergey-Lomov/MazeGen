import { createContext, useContext } from "react";
import type { ScenarioVariable } from "../../scenario/scenarioModel";

/** The variables the scenario rows pick from, when they are not the map's: post-edit has its own copy (GitHub issue #1177). `null` means the map's. */
export const ScenarioVariablesContext = createContext<readonly ScenarioVariable[] | null>(null);

export function useScenarioVariableOverride(): readonly ScenarioVariable[] | null {
  return useContext(ScenarioVariablesContext);
}
