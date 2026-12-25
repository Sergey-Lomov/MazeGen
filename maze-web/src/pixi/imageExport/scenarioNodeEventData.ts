import type { MarkerFootprint } from "../../domain/markerScale";
import type { VectorByWallsSettings } from "../../store/imageExportTypes";
import { resolveScenarioVariable, type ScenarioVariableLook } from "../../store/scenarioNodeEventStyle";
import { scenarioMarkerLabels, scenarioSign, type ScenarioNodeEventMarker, type ScenarioLabelPlan } from "../../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { isSignColored, scenarioElementColors } from "../../domain/scenarioSignTargets";
import type { ScenarioNodeEventDrawable } from "../renderers/ScenarioNodeEventRenderer";

type ScenarioSettingsSource = Pick<VectorByWallsSettings, "scenarioNodeEvents" | "links">;

/** The event markers as drawn (GitHub issue #1157): each with the look of its variable (marker group and both labels, the variable's own overrides in place), its
 *  labels' texts and the colors of its elements, where an element colored by the sign has the color of the event's sign (the marker's own fill, border and pictogram
 *  colors are replaced in `style`). */
export function buildScenarioDrawables(markers: readonly ScenarioNodeEventMarker[], plan: ScenarioLabelPlan, settings: ScenarioSettingsSource): ScenarioNodeEventDrawable[] {
  const { value, repeat } = settings.scenarioNodeEvents;
  const looks = new Map<number, ScenarioVariableLook>();
  return markers.map((marker) => {
    let look = looks.get(marker.variable);
    if (!look) looks.set(marker.variable, (look = resolveScenarioVariable(settings, marker.variable)));
    const { style } = look;
    const labels = scenarioMarkerLabels(marker, plan, { signInText: value.signInText, hideSingleSign: value.hideSingleSign, hideSingleValue: value.hideSingleValue, showValue: value.enabled, showRepeat: repeat.enabled });
    const sign = scenarioSign(marker.delta);
    const colors = scenarioElementColors(look, style, sign, look.value.signColored);
    return {
      marker, sign, labels, colors,
      style: { ...style, fillColor: colors.markerFill, borderColor: colors.markerBorder, pictogramColor: colors.pictogram },
      valueLabel: look.value, repeatLabel: look.repeat,
      borderBySign: isSignColored(look.value.signColored, "markerBorder"),
    };
  });
}

/** Footprint radius of an event marker: fill, border and gap ring. */
export const scenarioFootprintRadius = (drawable: Pick<ScenarioNodeEventDrawable, "style">): number =>
  drawable.style.size / 2 + drawable.style.borderWidth + drawable.style.gapWidth;

/** The event markers' footprints for the marker scaler: scaled as a whole, like the vertical markers. `laidOut` are the layout's markers, in the order of `drawables`. */
export function footprintsOfEvents(drawables: readonly ScenarioNodeEventDrawable[], laidOut: readonly ScenarioNodeEventMarker[]): MarkerFootprint[] {
  return drawables.map((drawable, i) => ({
    pos: laidOut[i].pos,
    shape: drawable.style.shape,
    radius: drawable.style.size / 2,
    outset: drawable.style.borderWidth + drawable.style.gapWidth,
    outsetScales: true,
    adaptation: drawable.style.sizeAdaptation,
    layoutScale: laidOut[i].scale,
  }));
}
