import type { MarkerFootprint } from "../../domain/markerScale";
import type { MarkerData } from "../../domain/renderers/types";
import type { ScenarioPassageEventSettings, ScenarioStyleSource } from "../../store/imageExportTypes";
import { resolveScenarioVariable, type ScenarioVariableLook } from "../../store/scenarioNodeEventStyle";
import { scenarioMarkerLabels, scenarioSign, type ScenarioNodeEventMarker } from "../../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { isSignColored, scenarioElementColors } from "../../domain/scenarioSignTargets";
import type { ScenarioNodeEventDrawable } from "../renderers/ScenarioEventRenderer";

type ScenarioSettingsSource = Pick<ScenarioStyleSource, "scenarioNodeEvents" | "links">;

/** The event markers as drawn (GitHub issue #1157): each with the look of its variable (marker group and both labels, the variable's own overrides in place), its
 *  labels' texts and the colors of its elements, where an element colored by the sign has the color of the event's sign (the marker's own fill, border and pictogram
 *  colors are replaced in `style`). */
export function buildScenarioDrawables(markers: readonly ScenarioNodeEventMarker[], settings: ScenarioSettingsSource): ScenarioNodeEventDrawable[] {
  const { value, repeat } = settings.scenarioNodeEvents;
  const looks = new Map<number, ScenarioVariableLook>();
  return markers.map((marker) => {
    let look = looks.get(marker.variable);
    if (!look) looks.set(marker.variable, (look = resolveScenarioVariable(settings, marker.variable)));
    const { style } = look;
    const labels = scenarioMarkerLabels(marker, { signInText: value.signInText, hidePlus: value.hidePlus, hideOne: value.hideOne, showValue: value.enabled, showRepeat: repeat.enabled });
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

/** Footprint radius of an event marker: fill, border and gap ring, shrunk by the side of a passage event drawn on it. */
export const scenarioFootprintRadius = (drawable: Pick<ScenarioNodeEventDrawable, "style" | "marker">): number =>
  (drawable.style.size / 2 + drawable.style.borderWidth + drawable.style.gapWidth) * (drawable.marker.passage?.fit.marker ?? 1);

/** The color of a callout's line (GitHub issue #1159): the constant one, or what the marker is drawn with: its border while it has one, else its body, else its icon, else the constant color. */
export function scenarioCalloutColor(drawable: Pick<ScenarioNodeEventDrawable, "style" | "borderBySign">, passage: Pick<ScenarioPassageEventSettings, "colorMode" | "lineColor">): number {
  const { style } = drawable;
  if (passage.colorMode === "adaptive") {
    if (style.borderWidth > 0 && (style.showBody || drawable.borderBySign)) return style.borderColor;
    if (style.showBody) return style.fillColor;
    if (style.pictogram !== "none") return style.pictogramColor;
  }
  return passage.lineColor;
}

/** The event markers' footprints for the marker scaler: scaled as a whole, like the vertical markers. `laidOut` are the layout's markers, in the order of `drawables`. */
export function footprintsOfEvents(drawables: readonly ScenarioNodeEventDrawable[], laidOut: readonly ScenarioNodeEventMarker[]): MarkerFootprint[] {
  return drawables.map((drawable, i) => ({
    pos: laidOut[i].pos,
    shape: drawable.style.shape,
    radius: drawable.style.size / 2,
    outset: drawable.style.borderWidth + drawable.style.gapWidth,
    outsetScales: true,
    // A marker on a passage's side has its own scaling, no area adaptation.
    adaptation: drawable.marker.passage && !drawable.marker.passage.anchor ? 0 : drawable.style.sizeAdaptation,
    layoutScale: drawable.marker.passage ? (laidOut[i].scale ?? 1) * drawable.marker.passage.fit.marker : laidOut[i].scale,
  }));
}

/** The widen patches of the event markers for "Vector by corridors" (GitHub issue #1174), so the corridor is not swallowed by a marker on it. A node event sits on its
 *  corridor, a passage event on its side on the passage's corridor; a callout marker sits in a free cell off any corridor and gets none. `laidOut` are the layout's markers, in the order of `drawables`. */
export function buildScenarioWidenMarkers(drawables: readonly ScenarioNodeEventDrawable[], laidOut: readonly ScenarioNodeEventMarker[]): MarkerData[] {
  const out: MarkerData[] = [];
  drawables.forEach((drawable, i) => {
    const marker = laidOut[i];
    const { style } = drawable;
    if (marker.passage?.anchor) return;
    const onSide = marker.passage !== undefined;
    const factor = (marker.scale ?? 1) * (marker.passage?.fit.marker ?? 1);
    const radius = style.showBody ? style.size / 2 : style.pictogram !== "none" ? style.pictogramSize / 2 : 0;
    if (radius <= 0) return;
    out.push({
      pos: marker.pos, color: 0, radius: radius * factor, shape: style.shape, cornerStyle: style.cornerStyle,
      borderWidth: style.borderWidth * factor, gapWidth: style.gapWidth * factor, sizeAdaptation: onSide ? 0 : style.sizeAdaptation,
    });
  });
  return out;
}
