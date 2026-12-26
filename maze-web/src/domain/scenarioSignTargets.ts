import type { ScenarioNodeEventSettings, ScenarioMarkerStyle, ScenarioRepeatSettings, ScenarioValueSettings } from "../store/imageExportTypes";

import type { ScenarioMarkerLabels, ScenarioSign } from "./selectors/mazeSelectors/scenarioNodeEvents";

// The colors of a scenario event marker that the sign of the change can replace (GitHub issue #1157). See `Specs/scenario-node-events.md`.

/** The colors the sign can take over, in the order of the panel. The repeatability text color is not one of them. */
export const SCENARIO_SIGN_TARGETS = [
  "markerFill", "markerBorder", "pictogram", "valueText", "valuePlateFill", "valuePlateBorder", "repeatPlateFill", "repeatPlateBorder",
] as const;

export type ScenarioSignTarget = (typeof SCENARIO_SIGN_TARGETS)[number];

/** The targets the sign colors for `variable`: the common list, the variable's own decisions about each color on top (GitHub issue #1157). */
export function scenarioVariableSignColored(scenario: Pick<ScenarioNodeEventSettings, "value" | "variableOverrides">, variable: number): ScenarioSignTarget[] {
  const own = scenario.variableOverrides[String(variable)]?.signColored;
  if (!own) return scenario.value.signColored;
  return SCENARIO_SIGN_TARGETS.filter((target) => own[target] ?? scenario.value.signColored.includes(target));
}

/** The colors of one event's elements as drawn: each is the sign's color while its target is in the event's variable's `signColored`, else its own. */
export type ScenarioElementColors = Record<ScenarioSignTarget, number>;

/** The color a change of `sign` takes over the elements it colors. */
export const scenarioSignColor = (value: Pick<ScenarioValueSettings, "positiveColor" | "negativeColor">, sign: ScenarioSign): number =>
  sign === "negative" ? value.negativeColor : value.positiveColor;

/** Whether `target` is colored by the sign. */
export const isSignColored = (signColored: readonly ScenarioSignTarget[], target: ScenarioSignTarget): boolean => signColored.includes(target);

/** The colors of the elements of an event of `sign` whose marker looks like `style` (the variable's resolved marker group). */
export function scenarioElementColors(
  scenario: Pick<ScenarioNodeEventSettings, "value" | "repeat">,
  style: Pick<ScenarioMarkerStyle, "fillColor" | "borderColor" | "pictogramColor">,
  sign: ScenarioSign,
  signColored: readonly ScenarioSignTarget[] = scenario.value.signColored,
): ScenarioElementColors {
  const own: ScenarioElementColors = {
    markerFill: style.fillColor, markerBorder: style.borderColor, pictogram: style.pictogramColor,
    valueText: scenario.value.textColor, valuePlateFill: scenario.value.fillColor, valuePlateBorder: scenario.value.borderColor,
    repeatPlateFill: scenario.repeat.fillColor, repeatPlateBorder: scenario.repeat.borderColor,
  };
  const signColor = scenarioSignColor(scenario.value, sign);
  return Object.fromEntries(SCENARIO_SIGN_TARGETS.map((target) => [target, isSignColored(signColored, target) ? signColor : own[target]])) as ScenarioElementColors;
}

type DrawnLabel = Pick<ScenarioValueSettings | ScenarioRepeatSettings, "enabled" | "backgroundShape" | "borderWidth">;

/** What of an event marker is drawn at all: the settings of its marker group (the variable's own, resolved) and of the two labels. */
export interface SignTargetView extends Pick<ScenarioMarkerStyle, "showBody" | "borderWidth" | "pictogram" | "pictogramSize"> {
  value: DrawnLabel;
  repeat: DrawnLabel;
}

/** Which label of an event an element belongs to; `null` for the marker's own. */
const LABEL_OF: Record<ScenarioSignTarget, "value" | "repeat" | null> = {
  markerFill: null, markerBorder: null, pictogram: null,
  valueText: "value", valuePlateFill: "value", valuePlateBorder: "value",
  repeatPlateFill: "repeat", repeatPlateBorder: "repeat",
};

/** Whether the element `target` colors is drawn: the marker's fill needs its body, the borders a width, the pictogram a size, a plate its shape. */
export function isSignTargetDrawn(target: ScenarioSignTarget, view: SignTargetView): boolean {
  const plated = (label: DrawnLabel) => label.enabled && label.backgroundShape !== "none";
  switch (target) {
    case "markerFill": return view.showBody;
    // Colored by the sign, the border stays visible without the body (as a ring).
    case "markerBorder": return view.borderWidth > 0;
    case "pictogram": return view.pictogram !== "none" && view.pictogramSize > 0;
    case "valueText": return view.value.enabled;
    case "valuePlateFill": return plated(view.value);
    case "valuePlateBorder": return plated(view.value) && view.value.borderWidth > 0;
    case "repeatPlateFill": return plated(view.repeat);
    case "repeatPlateBorder": return plated(view.repeat) && view.repeat.borderWidth > 0;
  }
}

/** Whether the sign of an event reaches the viewer through a color: an element colored by the sign is drawn for it (a label's, only where the event has that
 *  label) and the two sign colors differ. */
export function isSignShownByColor(
  scenario: Pick<ScenarioNodeEventSettings, "value" | "repeat">,
  view: SignTargetView,
  labels: Pick<ScenarioMarkerLabels, "value" | "repeat">,
  signColored: readonly ScenarioSignTarget[] = scenario.value.signColored,
): boolean {
  if (scenario.value.positiveColor === scenario.value.negativeColor) return false;
  return signColored.some((target) => {
    const label = LABEL_OF[target];
    return (label === null || labels[label] !== null) && isSignTargetDrawn(target, view);
  });
}
