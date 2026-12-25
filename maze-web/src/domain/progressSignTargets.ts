import type { ScenarioNodeEventSettings, ProgressMarkerStyle, ProgressRepeatSettings, ProgressValueSettings } from "../store/imageExportTypes";

import type { ProgressMarkerLabels, ProgressSign } from "./selectors/mazeSelectors/scenarioNodeEvents";

// The colors of a progress event marker that the sign of the change can replace (GitHub issue #1157). See `Specs/scenario-node-events.md`.

/** The colors the sign can take over, in the order of the panel. The repeatability text color is not one of them. */
export const PROGRESS_SIGN_TARGETS = [
  "markerFill", "markerBorder", "pictogram", "valueText", "valuePlateFill", "valuePlateBorder", "repeatPlateFill", "repeatPlateBorder",
] as const;

export type ProgressSignTarget = (typeof PROGRESS_SIGN_TARGETS)[number];

/** The targets the sign colors for `variable`: the common list, the variable's own decisions about each color on top (GitHub issue #1157). */
export function progressVariableSignColored(progress: Pick<ScenarioNodeEventSettings, "value" | "variableOverrides">, variable: number): ProgressSignTarget[] {
  const own = progress.variableOverrides[String(variable)]?.signColored;
  if (!own) return progress.value.signColored;
  return PROGRESS_SIGN_TARGETS.filter((target) => own[target] ?? progress.value.signColored.includes(target));
}

/** The colors of one event's elements as drawn: each is the sign's color while its target is in the event's variable's `signColored`, else its own. */
export type ProgressElementColors = Record<ProgressSignTarget, number>;

/** The color a change of `sign` takes over the elements it colors. */
export const progressSignColor = (value: Pick<ProgressValueSettings, "positiveColor" | "negativeColor">, sign: ProgressSign): number =>
  sign === "negative" ? value.negativeColor : value.positiveColor;

/** Whether `target` is colored by the sign. */
export const isSignColored = (signColored: readonly ProgressSignTarget[], target: ProgressSignTarget): boolean => signColored.includes(target);

/** The colors of the elements of an event of `sign` whose marker looks like `style` (the variable's resolved marker group). */
export function progressElementColors(
  progress: Pick<ScenarioNodeEventSettings, "value" | "repeat">,
  style: Pick<ProgressMarkerStyle, "fillColor" | "borderColor" | "pictogramColor">,
  sign: ProgressSign,
  signColored: readonly ProgressSignTarget[] = progress.value.signColored,
): ProgressElementColors {
  const own: ProgressElementColors = {
    markerFill: style.fillColor, markerBorder: style.borderColor, pictogram: style.pictogramColor,
    valueText: progress.value.textColor, valuePlateFill: progress.value.fillColor, valuePlateBorder: progress.value.borderColor,
    repeatPlateFill: progress.repeat.fillColor, repeatPlateBorder: progress.repeat.borderColor,
  };
  const signColor = progressSignColor(progress.value, sign);
  return Object.fromEntries(PROGRESS_SIGN_TARGETS.map((target) => [target, isSignColored(signColored, target) ? signColor : own[target]])) as ProgressElementColors;
}

type DrawnLabel = Pick<ProgressValueSettings | ProgressRepeatSettings, "enabled" | "backgroundShape" | "borderWidth">;

/** What of an event marker is drawn at all: the settings of its marker group (the variable's own, resolved) and of the two labels. */
export interface SignTargetView extends Pick<ProgressMarkerStyle, "showBody" | "borderWidth" | "pictogram" | "pictogramSize"> {
  value: DrawnLabel;
  repeat: DrawnLabel;
}

/** Which label of an event an element belongs to; `null` for the marker's own. */
const LABEL_OF: Record<ProgressSignTarget, "value" | "repeat" | null> = {
  markerFill: null, markerBorder: null, pictogram: null,
  valueText: "value", valuePlateFill: "value", valuePlateBorder: "value",
  repeatPlateFill: "repeat", repeatPlateBorder: "repeat",
};

/** Whether the element `target` colors is drawn: the marker's fill needs its body, the borders a width, the pictogram a size, a plate its shape. */
export function isSignTargetDrawn(target: ProgressSignTarget, view: SignTargetView): boolean {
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
  progress: Pick<ScenarioNodeEventSettings, "value" | "repeat">,
  view: SignTargetView,
  labels: Pick<ProgressMarkerLabels, "value" | "repeat">,
  signColored: readonly ProgressSignTarget[] = progress.value.signColored,
): boolean {
  if (progress.value.positiveColor === progress.value.negativeColor) return false;
  return signColored.some((target) => {
    const label = LABEL_OF[target];
    return (label === null || labels[label] !== null) && isSignTargetDrawn(target, view);
  });
}
