import type { ScenarioComponentKind } from "../../scenario/scenarioModel";
import type { ScenarioStageWarning } from "../../wasm/types";
import * as m from "~/paraglide/messages";

/** A skipped preset as the store reports it: the component, its kind and why it is skipped. */
export interface ScenarioWarningEntry {
  name: string;
  kind: ScenarioComponentKind;
  code: "outside_field" | "no_variable" | "unknown_variable" | "zone_deleted";
}

const NO_VARIABLE_TEXT: Partial<Record<ScenarioComponentKind, (names: string) => string>> = {
  node_event: (names) => m["scenario_map.warning_no_variable_node_event"]({ names }),
  passage_event: (names) => m["scenario_map.warning_no_variable_passage_event"]({ names }),
  passage_condition: (names) => m["scenario_map.warning_no_variable_passage_condition"]({ names }),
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

const STAGE_KIND_TEXT: Record<ScenarioStageWarning["kind"], () => string> = {
  start: () => m["scenario_map.kind_start"](),
  finish: () => m["scenario_map.kind_finish"](),
  node_event: () => m["scenario_map.kind_node_event"](),
  passage_event: () => m["scenario_map.kind_passage_event"](),
  passage_condition: () => m["scenario_map.kind_passage_condition"](),
};

/** The components the scenario stage skipped at the last generation, as one warning: "Node event x2, Finish". */
export function stageSkippedWarning(skipped: readonly ScenarioStageWarning[]): string[] {
  if (skipped.length === 0) return [];
  const counts = new Map<ScenarioStageWarning["kind"], number>();
  for (const w of skipped) counts.set(w.kind, (counts.get(w.kind) ?? 0) + 1);
  const names = [...counts].map(([kind, n]) => (n > 1 ? `${STAGE_KIND_TEXT[kind]()} x${n}` : STAGE_KIND_TEXT[kind]())).join(", ");
  return [m["scenario_map.warning_stage_skipped"]({ names })];
}

/** One warning per kind of problem, each naming everything it concerns: "No component uses the variables: a, b". The warnings section of the
 *  scenario card lists these. */
export function groupScenarioWarnings(entries: readonly ScenarioWarningEntry[], unusedVariables: readonly string[]): string[] {
  const out: string[] = [];
  const names = (list: readonly string[]) => list.join(", ");
  const of = (pick: (e: ScenarioWarningEntry) => boolean) => entries.filter(pick).map((e) => e.name);

  const outside = of((e) => e.code === "outside_field");
  if (outside.length > 0) out.push(m["scenario_map.warning_skipped"]({ names: names(outside) }));
  for (const kind of ["node_event", "passage_event", "passage_condition"] as const) {
    const unchosen = of((e) => e.code === "no_variable" && e.kind === kind);
    if (unchosen.length > 0) out.push(NO_VARIABLE_TEXT[kind]!(names(unchosen)));
  }
  const zoneGone = of((e) => e.code === "zone_deleted");
  if (zoneGone.length > 0) out.push(m["scenario_map.warning_zones_deleted"]({ names: names(zoneGone) }));
  const removed = of((e) => e.code === "unknown_variable");
  if (removed.length > 0) out.push(m["scenario_map.warning_unknown_variable"]({ names: names(removed) }));
  if (unusedVariables.length > 0) out.push(m["scenario_map.warning_unused_variables"]({ names: names(unusedVariables) }));
  return out;
}
