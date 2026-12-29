import type { ScenarioComponentKind } from "../../scenario/scenarioModel";
import type { ScenarioStageWarning } from "../../wasm/types";
import * as m from "~/paraglide/messages";

/** A skipped preset as the store reports it: the component, its kind and why it is skipped. */
export interface ScenarioWarningEntry {
  name: string;
  kind: ScenarioComponentKind;
  code: "outside_field" | "no_variable" | "unknown_variable" | "zone_deleted";
}

const NO_VARIABLE_TEXT: Partial<Record<ScenarioComponentKind, () => string>> = {
  node_event: () => m["scenario_map.warning_no_variable_node_event"](),
  passage_event: () => m["scenario_map.warning_no_variable_passage_event"](),
  passage_condition: () => m["scenario_map.warning_no_variable_passage_condition"](),
};

/** The reason a component's preset is skipped, as the panel and the tooltip of its card say it. */
export function componentWarningText(code: ScenarioWarningEntry["code"]): string {
  switch (code) {
    case "no_variable": return m["scenario_map.warning_no_variable"]();
    case "unknown_variable": return m["scenario_map.warning_variable_removed"]();
    case "zone_deleted": return m["scenario_map.warning_zone_deleted"]();
    default: return m["scenario_map.warning_outside_field"]();
  }
}

/** The skipped components from `scenarioWarningDetailKey` as `[component id, code]`. */
export function parseWarningDetails(detailKey: string): [string, ScenarioWarningEntry["code"]][] {
  return detailKey === "" ? [] : detailKey.split(",").map((entry) => {
    const [id, code] = entry.split("|");
    return [id, code as ScenarioWarningEntry["code"]];
  });
}

/** The codes of every skipped component from `scenarioWarningDetailKey`, by component id: a component may have several problems. */
export function warningCodesById(detailKey: string): Map<string, ScenarioWarningEntry["code"][]> {
  const byId = new Map<string, ScenarioWarningEntry["code"][]>();
  for (const [id, code] of parseWarningDetails(detailKey)) byId.set(id, [...(byId.get(id) ?? []), code]);
  return byId;
}

export const STAGE_KIND_TEXT: Record<ScenarioStageWarning["kind"], () => string> = {
  start: () => m["scenario_map.kind_start"](),
  finish: () => m["scenario_map.kind_finish"](),
  node_event: () => m["scenario_map.kind_node_event"](),
  passage_event: () => m["scenario_map.kind_passage_event"](),
  passage_condition: () => m["scenario_map.kind_passage_condition"](),
};

/** A warning of the scenario card: the short `message` for its bubble, the `description` of the problem for its details and, when it concerns
 *  components, their `components` for the paragraph at the bottom of the details. */
export interface ScenarioWarning {
  message: string;
  description?: string;
  components?: string;
}

/** The skipped components of `scenario_placement_skipped`'s `components` detail (`kind:index` pairs, an index counts from 0) as "Node event 1, Finish 1". */
export function skippedComponentNames(list: string): string {
  return list === "" ? "" : list.split(",").map((entry) => {
    const [kind, index] = entry.split(":");
    const text = STAGE_KIND_TEXT[kind as ScenarioStageWarning["kind"]];
    return text ? `${text()} ${Number(index) + 1}` : entry;
  }).join(", ");
}

/** The components the scenario stage skipped at the last generation, as one warning whatever their number and kinds. */
export function stageSkippedWarning(skipped: readonly ScenarioStageWarning[]): ScenarioWarning[] {
  if (skipped.length === 0) return [];
  const unique = [...new Set(skipped.map((w) => `${w.kind}:${w.index}`))];
  return [{ message: m["scenario_map.warning_stage_skipped"](), description: m["issue.scenario_placement_skipped.description"](), components: skippedComponentNames(unique.join(",")) }];
}

/** One warning per kind of problem, with every component it concerns listed in the details. The warnings section of the scenario card lists
 *  these. */
export function groupScenarioWarnings(entries: readonly ScenarioWarningEntry[], unusedVariables: readonly string[]): ScenarioWarning[] {
  const out: ScenarioWarning[] = [];
  const of = (pick: (e: ScenarioWarningEntry) => boolean) => [...new Set(entries.filter(pick).map((e) => e.name))].join(", ");

  const outside = of((e) => e.code === "outside_field");
  if (outside !== "") out.push({ message: m["scenario_map.warning_skipped"](), description: componentWarningText("outside_field"), components: outside });
  for (const kind of ["node_event", "passage_event", "passage_condition"] as const) {
    const unchosen = of((e) => e.code === "no_variable" && e.kind === kind);
    if (unchosen !== "") out.push({ message: NO_VARIABLE_TEXT[kind]!(), description: componentWarningText("no_variable"), components: unchosen });
  }
  const zoneGone = of((e) => e.code === "zone_deleted");
  if (zoneGone !== "") out.push({ message: m["scenario_map.warning_zones_deleted"](), description: componentWarningText("zone_deleted"), components: zoneGone });
  const removed = of((e) => e.code === "unknown_variable");
  if (removed !== "") out.push({ message: m["scenario_map.warning_unknown_variable"](), description: componentWarningText("unknown_variable"), components: removed });
  // Variables are not components: their names stay in the text.
  if (unusedVariables.length > 0) out.push({ message: m["scenario_map.warning_unused_variables"]({ names: unusedVariables.join(", ") }) });
  return out;
}
