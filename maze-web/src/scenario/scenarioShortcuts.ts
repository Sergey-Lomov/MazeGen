import type { ScenarioTool } from "../store/scenarioTypes";

/** Hotkeys of the scenario map tools (GitHub issue #1158); S and F match the preset editor's start and finish tools. */
const SCENARIO_TOOL_SHORTCUTS: Record<NonNullable<ScenarioTool>, string> = {
  start: "S",
  finish: "F",
  node_event: "N",
  passage_event: "P",
  passage_condition: "C",
  route_constraint: "L",
};

export function scenarioToolShortcut(tool: NonNullable<ScenarioTool>): readonly string[] {
  return [SCENARIO_TOOL_SHORTCUTS[tool]];
}

/** The tool a key press picks; `undefined` for other keys. */
export function scenarioToolForShortcut(e: Pick<KeyboardEvent, "code">): NonNullable<ScenarioTool> | undefined {
  return (Object.keys(SCENARIO_TOOL_SHORTCUTS) as NonNullable<ScenarioTool>[]).find((tool) => e.code === `Key${SCENARIO_TOOL_SHORTCUTS[tool]}`);
}
