import { ui } from "../styles/theme";
import type { ScenarioComponentKind } from "./scenarioModel";
import * as m from "~/paraglide/messages";

/** The look of a card by component type (GitHub issue #1158): its type label and accent color. */
export const SCENARIO_KIND_UI: Record<ScenarioComponentKind, { label: () => string; addLabel: () => string; accent: string }> = {
  start: { label: m["scenario_map.kind_start"], addLabel: m["scenario_map.add_start"], accent: ui.text.success },
  finish: { label: m["scenario_map.kind_finish"], addLabel: m["scenario_map.add_finish"], accent: ui.text.error },
  node_event: { label: m["scenario_map.kind_node_event"], addLabel: m["scenario_map.add_node_event"], accent: ui.text.info },
  passage_event: { label: m["scenario_map.kind_passage_event"], addLabel: m["scenario_map.add_passage_event"], accent: ui.text.warning },
  passage_condition: { label: m["scenario_map.kind_passage_condition"], addLabel: m["scenario_map.add_passage_condition"], accent: ui.text.secondary },
};
