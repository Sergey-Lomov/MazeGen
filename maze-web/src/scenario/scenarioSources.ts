import type { ScenarioComponent } from "./scenarioModel";
import type { ScenarioEntrySources } from "./scenarioPresets";

/** The ids of the components behind the entry of `kind` (a placement kind of the core: `start`, `finish`, `node_event`, `passage_event`, `passage_condition`)
 *  at `index` of the generation request; empty for an unknown entry. */
export function sourceIdsOf(sources: ScenarioEntrySources, kind: string, index: number): readonly string[] {
  switch (kind) {
    case "start": return sources.start ? [sources.start] : [];
    case "finish": return sources.finish ? [sources.finish] : [];
    case "node_event": return sources.nodeEvents[index] ?? [];
    case "passage_event": return sources.passageEvents[index] ?? [];
    case "passage_condition": return sources.passageConditions[index] ?? [];
    default: return [];
  }
}

/** The scenario component a placement event names (GitHub issue #1178): its name on the map (several components behind one entry are joined by commas)
 *  and, when it is one component, the zone it is limited to. `undefined` when the map no longer holds it. `sources` is read on the first use only. */
export function scenarioComponentLookup(components: readonly ScenarioComponent[], sources: () => ScenarioEntrySources) {
  let cached: ScenarioEntrySources | undefined;
  return (kind: string, index: number): { name: string; zone: ScenarioComponent["zone"] } | undefined => {
    cached ??= sources();
    const found = sourceIdsOf(cached, kind, index).flatMap((id) => components.find((c) => c.id === id) ?? []);
    if (found.length === 0) return undefined;
    return { name: found.map((c) => c.name).join(", "), zone: found.length === 1 ? found[0].zone : undefined };
  };
}
