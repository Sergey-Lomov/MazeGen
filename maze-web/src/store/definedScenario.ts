import type { ScenarioConfig } from "../wasm/types";
import type { ScenarioVariable } from "../scenario/scenarioModel";

/** The scenario of the variables defined on the scenario map (GitHub issue #1162): the variables alone, as predefined ones, even when no component uses them yet.
 *  `undefined` while none is defined. */
export function buildDefinedScenario(variables: readonly ScenarioVariable[]): ScenarioConfig | undefined {
  if (variables.length === 0) return undefined;
  return { variables: variables.map((v) => ({ id: v.id, initial: v.initial })) };
}
