/** The pictograms a progress variable's effect marker can carry (GitHub issue #1157): a curated set of Lucide icons.
 *  Only the ids live here; the drawing data is in `pixi/renderers/progressPictogramSvg.ts`, so settings and
 *  validation never pull the icon package in. `"none"` draws no pictogram (the default). */
export const PROGRESS_PICTOGRAMS = [
  "none",
  "coins", "key", "heart", "star", "gem", "zap", "shield", "flag", "skull", "swords",
  "crown", "lock", "flame", "droplet", "clock", "bomb", "package", "gift", "trophy", "target",
  "sparkles", "leaf", "moon", "sun", "snowflake", "footprints", "eye", "hammer", "scroll", "apple",
] as const;

export type ProgressPictogram = (typeof PROGRESS_PICTOGRAMS)[number];

export const DEFAULT_PROGRESS_PICTOGRAM: ProgressPictogram = "none";

export function isProgressPictogram(value: unknown): value is ProgressPictogram {
  return typeof value === "string" && (PROGRESS_PICTOGRAMS as readonly string[]).includes(value);
}
