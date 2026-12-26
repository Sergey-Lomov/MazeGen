import { useMazeStore } from "../../store/mazeStore";
import { scenarioWarningDetailKey, unusedVariablesKey } from "../../store/scenarioGenerationInput";
import { groupScenarioWarnings, parseWarningDetails } from "./scenarioWarningTexts";

/** The warnings of the scenario map, grouped by kind of problem: the warnings section of its card lists them and its feature card counts them. */
export function useScenarioWarnings(): string[] {
  const components = useMazeStore((s) => s.scenarioComponents);
  const skippedKey = useMazeStore((s) => scenarioWarningDetailKey(s));
  const unusedKey = useMazeStore((s) => unusedVariablesKey(s));
  const componentById = new Map(components.map((c) => [c.id, c]));
  return groupScenarioWarnings(
    parseWarningDetails(skippedKey).flatMap(([id, code]) => {
      const component = componentById.get(id);
      return component ? [{ name: component.name, kind: component.kind, code }] : [];
    }),
    unusedKey === "" ? [] : unusedKey.split("\u0000"),
  );
}
