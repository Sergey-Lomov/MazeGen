import { PC, type ProjectColorEntry } from "../../pixi/selectors/projectColorsSelector";

/** The colors of the scenario node event markers (GitHub issue #1157) that the color pickers list as related to each other. */
export type ProgressColorKey =
  | "markerFill" | "markerBorder" | "pictogram"
  | "valueText" | "valuePlateFill" | "valuePlateBorder"
  | "repeatText" | "repeatPlateFill" | "repeatPlateBorder"
  | "positive" | "negative";

/** What a picker lists after the colors a color is paired with, in this order. */
const CANONICAL_ORDER: readonly ProgressColorKey[] = [
  "markerFill", "markerBorder", "pictogram",
  "valueText", "valuePlateFill", "valuePlateBorder",
  "repeatText", "repeatPlateFill", "repeatPlateBorder",
  "positive", "negative",
];

/** The colors a color is read together with come first: a fill with its border, a border with its fill, a text with its plate's fill and border, a plate's fill with
 *  its text, a plate's border with its fill and text. */
const FIRST: Record<ProgressColorKey, readonly ProgressColorKey[]> = {
  markerFill: ["markerBorder"],
  markerBorder: ["markerFill"],
  pictogram: ["markerFill", "markerBorder"],
  valueText: ["valuePlateFill", "valuePlateBorder"],
  valuePlateFill: ["valueText", "valuePlateBorder"],
  valuePlateBorder: ["valuePlateFill", "valueText"],
  repeatText: ["repeatPlateFill", "repeatPlateBorder"],
  repeatPlateFill: ["repeatText", "repeatPlateBorder"],
  repeatPlateBorder: ["repeatPlateFill", "repeatText"],
  positive: [],
  negative: [],
};

/** The colors as the settings hold them: the marker group, the two labels and the two sign colors (the shape of the common settings; a variable's look has the
 *  same fields). */
interface ProgressColorSource {
  style: { fillColor: number; borderColor: number; pictogramColor: number };
  value: { textColor: number; fillColor: number; borderColor: number; positiveColor: number; negativeColor: number };
  repeat: { textColor: number; fillColor: number; borderColor: number };
}

/** The picker entry of every color of the markers (borders included whatever their width, like their rows in the settings panel). */
export function progressColorEntries({ style, value, repeat }: ProgressColorSource): Record<ProgressColorKey, ProjectColorEntry> {
  return {
    markerFill: PC.progressFill.at(style.fillColor),
    markerBorder: PC.progressBorder.at(style.borderColor),
    pictogram: PC.progressPictogram.at(style.pictogramColor),
    valueText: PC.progressValueText.at(value.textColor),
    valuePlateFill: PC.progressValueFill.at(value.fillColor),
    valuePlateBorder: PC.progressValueBorder.at(value.borderColor),
    repeatText: PC.progressRepeatText.at(repeat.textColor),
    repeatPlateFill: PC.progressRepeatFill.at(repeat.fillColor),
    repeatPlateBorder: PC.progressRepeatBorder.at(repeat.borderColor),
    positive: PC.progressPositive.at(value.positiveColor),
    negative: PC.progressNegative.at(value.negativeColor),
  };
}

/** The priority colors of the picker of `self`: every other color of the markers (the picker drops the ones that are not shown: a sign color no element uses), the colors it is read together with first, then `base` (the background and, always last, the floor). */
export function relatedProgressColors(self: ProgressColorKey, entries: Record<ProgressColorKey, ProjectColorEntry>, base: ProjectColorEntry[]): ProjectColorEntry[] {
  const keys = [...FIRST[self], ...CANONICAL_ORDER].filter((key, index, all) => key !== self && all.indexOf(key) === index);
  return [...keys.map((key) => entries[key]), ...base];
}
