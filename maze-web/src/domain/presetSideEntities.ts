import type { PresetPointEntityDescriptor } from "./pointEntities";
import { isUserOneWay, type FieldEdge, type PresetConnectionEntry } from "./fieldEditUtils";
import { presetEndpoint, type PresetEndpoint } from "./presetEndpoint";
import { presetEdgeKey, resolvePresetActiveEndpoint } from "./presetSplitResolve";
import { formatTargetLabel } from "./targetLabel";
import type { ScenarioComponent } from "../scenario/scenarioModel";
import { passageComponentsOnSide } from "../scenario/scenarioPlacement";
import * as m from "~/paraglide/messages";

/** The store fields `presetSideEntities` reads. */
export interface PresetSideEntitySource {
  scenarioComponents: readonly ScenarioComponent[];
  presetConnections: Map<string, PresetConnectionEntry>;
  presetActiveSplitNode: Record<string, PresetEndpoint>;
}

/** The key of the face `edge` in `presetConnections`, resolved through the active split nodes like the edge tools do. */
export function presetFaceKey(edge: FieldEdge, activeMap: Record<string, PresetEndpoint>, level: number | undefined): string {
  return presetEdgeKey(resolvePresetActiveEndpoint(edge.from, activeMap, level), resolvePresetActiveEndpoint(edge.to, activeMap, level));
}

/** What the move and settings tools can pick on a side (GitHub issue #1176): its passage events and restrictions, and a one-way edge the user set. A basic
 *  passage component and a one-way edge can share a side, so the list can hold several elements. The descriptors carry the dialog bubbles. */
export function presetSideEntities(source: PresetSideEntitySource, edge: FieldEdge, level: number | undefined): PresetPointEntityDescriptor[] {
  const floor = level ?? 0;
  const endpoint = presetEndpoint(edge.from, undefined, level);
  const bubble = (point: readonly [number, number]) => formatTargetLabel([point[0], point[1]], floor, false, undefined);
  const out: PresetPointEntityDescriptor[] = passageComponentsOnSide(source.scenarioComponents, edge.from, edge.to, floor).map((c) => ({
    kind: "scenario_component", id: c.id, endpoint, nodeIndex: 0, title: c.name,
    bubbles: [bubble([c.from!.x, c.from!.y]), bubble([c.to!.x, c.to!.y])], showArrow: true, arrow: "<->",
  }));
  const key = presetFaceKey(edge, source.presetActiveSplitNode, level);
  const entry = source.presetConnections.get(key);
  if (isUserOneWay(entry)) {
    out.push({
      kind: "edge", id: key, endpoint, nodeIndex: 0, title: m["preset.one_way"](),
      bubbles: [bubble(entry.from.point), bubble(entry.to.point)], showArrow: true, arrow: entry.state === "one_way_forward" ? "->" : "<-",
    });
  }
  return out;
}
