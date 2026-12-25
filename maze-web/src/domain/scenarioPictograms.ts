/** The pictograms a scenario variable's event marker can carry (GitHub issue #1157): a curated set of Lucide icons.
 *  Only the ids live here; the drawing data is in `pixi/renderers/scenarioPictogramSvg.ts`, so settings and
 *  validation never pull the icon package in. `"none"` draws no pictogram (the default). */
export const SCENARIO_PICTOGRAMS = [
  "none",
  "coins", "key", "heart", "star", "gem", "zap", "shield", "flag", "skull", "swords",
  "crown", "lock", "flame", "droplet", "clock", "bomb", "package", "gift", "trophy", "target",
  "sparkles", "leaf", "moon", "sun", "snowflake", "footprints", "eye", "hammer", "scroll", "apple",
] as const;

export type ScenarioPictogram = (typeof SCENARIO_PICTOGRAMS)[number];

export const DEFAULT_SCENARIO_PICTOGRAM: ScenarioPictogram = "none";

export function isScenarioPictogram(value: unknown): value is ScenarioPictogram {
  return typeof value === "string" && (SCENARIO_PICTOGRAMS as readonly string[]).includes(value);
}
