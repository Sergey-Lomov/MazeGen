import { useMazeStore } from "../../store/mazeStore";
import { scenarioWarningDetailKey, unusedVariablesKey } from "../../store/scenarioGenerationInput";
import { groupScenarioWarnings, parseWarningDetails, stageSkippedWarning, type ScenarioWarning } from "./scenarioWarningTexts";

/** The warnings of the scenario map, grouped by kind of problem: the warnings section of its card lists them and its feature card counts them. */
export function useScenarioWarnings(): ScenarioWarning[] {
  const components = useMazeStore((s) => s.scenarioComponents);
  const skippedKey = useMazeStore((s) => scenarioWarningDetailKey(s));
  const unusedKey = useMazeStore((s) => unusedVariablesKey(s));
  const stageSkipped = useMazeStore((s) => s.scenarioStageWarnings);
  const componentById = new Map(components.map((c) => [c.id, c]));
  const grouped = groupScenarioWarnings(
    parseWarningDetails(skippedKey).flatMap(([id, code]) => {
      const component = componentById.get(id);
      return component ? [{ name: component.name, kind: component.kind, code }] : [];
    }),
    unusedKey === "" ? [] : unusedKey.split("\u0000"),
  );
  return [...grouped, ...stageSkippedWarning(stageSkipped)];
}
