import type { ScenarioComponent } from "./scenarioModel";

/** What a tessellation change does to the scenario components: every exact position and every zone belongs to the old tessellation, so the
 *  components move to the automatic "Whole maze" location. `lost` tells whether any component had a position or a zone to lose (a start or finish
 *  counts through its preset marker, `markerSet`). */
export function withPositionsReset(components: readonly ScenarioComponent[], markerSet: (kind: "start" | "finish") => boolean): { components: ScenarioComponent[]; lost: boolean } {
  let lost = false;
  const reset = components.map((c) => {
    if (c.kind === "start" || c.kind === "finish") {
      if (markerSet(c.kind)) lost = true;
      return c;
    }
    const placed = c.unplaced !== true && (c.cell !== undefined || (c.from !== undefined && c.to !== undefined));
    if (!placed && c.zone === undefined) return c;
    lost = true;
    return { ...c, unplaced: true, zone: undefined, cell: undefined, from: undefined, to: undefined };
  });
  return { components: reset, lost };
}
