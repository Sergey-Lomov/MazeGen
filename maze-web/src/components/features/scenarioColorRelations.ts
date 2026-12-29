import { PC, type ProjectColorEntry } from "../../pixi/selectors/projectColorsSelector";

/** The colors of the scenario node event markers (GitHub issue #1157) and of the callout line of their passage events (#1159) that the color pickers list as related to each other. */
export type ScenarioColorKey =
  | "markerFill" | "markerBorder" | "pictogram"
  | "valueText" | "valuePlateFill" | "valuePlateBorder"
  | "repeatText" | "repeatPlateFill" | "repeatPlateBorder"
  | "positive" | "negative"
  | "passageLine";

/** What a picker lists after the colors a color is paired with, in this order. */
const CANONICAL_ORDER: readonly ScenarioColorKey[] = [
  "markerFill", "markerBorder", "pictogram",
  "valueText", "valuePlateFill", "valuePlateBorder",
  "repeatText", "repeatPlateFill", "repeatPlateBorder",
  "positive", "negative", "passageLine",
];

/** The colors a color is read together with come first: a fill with its border, a border with its fill, a text with its plate's fill and border, a plate's fill with
 *  its text, a plate's border with its fill and text. */
const FIRST: Record<ScenarioColorKey, readonly ScenarioColorKey[]> = {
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
  // The callout line leads to the marker and takes its color in the adaptive mode, so it is read with the marker's colors.
  passageLine: ["markerFill", "markerBorder", "pictogram"],
};

/** The colors as the settings hold them: the marker group, the two labels and the two sign colors (the shape of the common settings; a variable's look has the
 *  same fields). */
interface ScenarioColorSource {
  style: { fillColor: number; borderColor: number; pictogramColor: number };
  value: { textColor: number; fillColor: number; borderColor: number; positiveColor: number; negativeColor: number };
  repeat: { textColor: number; fillColor: number; borderColor: number };
  /** The callout line of a passage event. */
  passage: { lineColor: number };
}

/** The picker entry of every color of the markers (borders included whatever their width, like their rows in the settings panel). */
export function scenarioColorEntries({ style, value, repeat, passage }: ScenarioColorSource): Record<ScenarioColorKey, ProjectColorEntry> {
  return {
    markerFill: PC.scenarioFill.at(style.fillColor),
    markerBorder: PC.scenarioBorder.at(style.borderColor),
    pictogram: PC.scenarioPictogram.at(style.pictogramColor),
    valueText: PC.scenarioValueText.at(value.textColor),
    valuePlateFill: PC.scenarioValueFill.at(value.fillColor),
    valuePlateBorder: PC.scenarioValueBorder.at(value.borderColor),
    repeatText: PC.scenarioRepeatText.at(repeat.textColor),
    repeatPlateFill: PC.scenarioRepeatFill.at(repeat.fillColor),
    repeatPlateBorder: PC.scenarioRepeatBorder.at(repeat.borderColor),
    positive: PC.scenarioPositive.at(value.positiveColor),
    negative: PC.scenarioNegative.at(value.negativeColor),
    passageLine: PC.scenarioPassageLine.at(passage.lineColor),
  };
}

/** The priority colors of the picker of `self`: every other color of the markers (the picker drops the ones that are not shown: a sign color no element uses), the colors it is read together with first, then `base` (the background and, always last, the floor). */
export function relatedScenarioColors(self: ScenarioColorKey, entries: Record<ScenarioColorKey, ProjectColorEntry>, base: ProjectColorEntry[]): ProjectColorEntry[] {
  const keys = [...FIRST[self], ...CANONICAL_ORDER].filter((key, index, all) => key !== self && all.indexOf(key) === index);
  return [...keys.map((key) => entries[key]), ...base];
}

/** The colors of the passage conditions (GitHub issue #1173). They are related to each other only, not to the event markers' colors. */
export type ConditionColorKey = "text" | "plateFill" | "plateBorder" | "arrow";

const CONDITION_ORDER: readonly ConditionColorKey[] = ["text", "plateFill", "plateBorder", "arrow"];

/** The arrows are one body with the plate (they share its gap), and by default take its border color, so they come with the border first. */
const CONDITION_FIRST: Record<ConditionColorKey, readonly ConditionColorKey[]> = {
  text: ["plateFill", "plateBorder", "arrow"],
  plateFill: ["text", "plateBorder", "arrow"],
  plateBorder: ["plateFill", "text", "arrow"],
  arrow: ["plateBorder", "plateFill", "text"],
};

/** The picker entry of every color of the passage conditions. */
export function conditionColorEntries(c: { textColor: number; fillColor: number; borderColor: number; arrowColor: number }): Record<ConditionColorKey, ProjectColorEntry> {
  return {
    text: PC.scenarioConditionText.at(c.textColor),
    plateFill: PC.scenarioConditionFill.at(c.fillColor),
    plateBorder: PC.scenarioConditionBorder.at(c.borderColor),
    arrow: PC.scenarioConditionArrow.at(c.arrowColor),
  };
}

/** The priority colors of the picker of `self`: the other colors of the conditions (the picker drops the ones not shown), the ones it is read together with first, then `base`. */
export function relatedConditionColors(self: ConditionColorKey, entries: Record<ConditionColorKey, ProjectColorEntry>, base: ProjectColorEntry[]): ProjectColorEntry[] {
  const keys = [...CONDITION_FIRST[self], ...CONDITION_ORDER].filter((key, index, all) => key !== self && all.indexOf(key) === index);
  return [...keys.map((key) => entries[key]), ...base];
}
