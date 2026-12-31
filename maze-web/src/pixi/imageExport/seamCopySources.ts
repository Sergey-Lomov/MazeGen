import type { MarkerIndexSettings } from "../../store/imageExportTypes";
import type { MarkerIndexLabel } from "../../domain/selectors/mazeSelectors/markerIndex";
import { markerIndexPlateFootprint } from "../../domain/selectors/mazeSelectors";
import type { SeamDisk } from "../selectors/seamCopies";
import type { MarkerData, VerticalConnectionMarker, VerticalConnectionStyle } from "../../domain/renderers/types";
import { MarkerIndexRenderer, type MarkerIndexRenderData } from "../renderers/MarkerIndexRenderer";
import { NavigationRenderer, type NavigationRenderData } from "../renderers/NavigationRenderer";
import { navigationLabelSize } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { VerticalConnectionRenderer, verticalMarkerFootprint, type VerticalConnectionRenderData } from "../renderers/VerticalConnectionRenderer";
import { WaypointsRenderer } from "../renderers/WaypointsRenderer";
import { ScenarioEventRenderer, type ScenarioNodeEventRenderData } from "../renderers/ScenarioEventRenderer";
import { ScenarioConditionRenderer, type ScenarioConditionRenderData } from "../renderers/ScenarioConditionRenderer";
import type { SeamCopySource } from "../renderers/SeamCopyRenderer";
import { DEFAULT_MARKER_TEXT_SIZE } from "../../domain/renderConstants";
import { NO_MARKER_SCALING, type MarkerScaler } from "../../domain/markerScale";

/// The free-standing artwork that can reach past a glued face, as `SeamCopySource`s for `SeamCopyRenderer`
/// (GitHub issue #981, `Specs/topology.md`, "Elements that cross a seam"). Adding a kind is a bound per
/// element and a way to draw a subset of them. The bounds are generous: an element that is listed but does
/// not really cross shows nothing, as the copy is masked to the far side of the face.

/** The circle bounding a marker index plate, gap ring included. */
export function markerIndexDisks(labels: readonly MarkerIndexLabel[], style: MarkerIndexSettings): SeamDisk[] {
  return labels.map((label) => {
    const plate = markerIndexPlateFootprint(label, style);
    const outset = Math.max(0, style.gap) * (label.scale ?? 1) + 1;
    return { x: plate.x + plate.w / 2, y: plate.y + plate.h / 2, r: Math.hypot(plate.w, plate.h) / 2 + outset };
  });
}

/** The circle bounding a navigation label, gap ring included. */
export function navigationDisks(data: NavigationRenderData): SeamDisk[] {
  const { w, h } = navigationLabelSize(data.style);
  const outset = Math.max(0, data.style.gap) + Math.max(0, data.style.borderWidth) + 1;
  return data.labels.map((label) => ({ x: label.pos[0], y: label.pos[1], r: Math.hypot(w, h) / 2 + outset }));
}

/** The circle bounding a vertical-connection marker and, for an elevator, its floor badges. */
export function verticalMarkerDisks(markers: readonly VerticalConnectionMarker[], style: VerticalConnectionStyle, scaler: MarkerScaler = NO_MARKER_SCALING): SeamDisk[] {
  const badges = style.elevatorBadges;
  return markers.map((marker) => {
    const factor = scaler.maxFactor * Math.max(1, marker.scale ?? 1);
    let reach = verticalMarkerFootprint(style, marker);
    const count = marker.targetFloorIndices?.length ?? 0;
    if (badges.enabled && marker.kind === "elevator" && count > 0) {
      const badgeRadius = badges.size / 2 + badges.borderWidth + badges.gapWidth;
      reach += badges.distance + count * (2 * badgeRadius + badges.gap) + badgeRadius;
    }
    return { x: marker.pos[0], y: marker.pos[1], r: reach * factor + 1 };
  });
}

/** The circle bounding a start/finish marker: its corners and ring, or its label if that is wider. */
export function waypointDisks(markers: readonly MarkerData[], scaler: MarkerScaler = NO_MARKER_SCALING): SeamDisk[] {
  return markers.map((marker) => {
    const corner = (marker.shape ?? "circle") === "circle" ? 1 : Math.SQRT2;
    const body = marker.radius * corner + (marker.borderWidth ?? 0) + (marker.gapWidth ?? 0);
    const text = marker.text ? ((marker.textSize ?? DEFAULT_MARKER_TEXT_SIZE) * marker.text.length) / 2 : 0;
    return { x: marker.pos[0], y: marker.pos[1], r: Math.max(body, text) * scaler.maxFactor + 1 };
  });
}

/** The circle bounding a scenario event marker: its corners, border and gap ring, or its widest label if that reaches further. */
export function scenarioNodeEventDisks(data: ScenarioNodeEventRenderData): SeamDisk[] {
  const scaler = data.scaler ?? NO_MARKER_SCALING;
  return data.markers.map(({ marker, style, labels, valueLabel, repeatLabel }) => {
    const corner = style.shape === "circle" ? 1 : Math.SQRT2;
    const body = style.size / 2 * corner + style.borderWidth + style.gapWidth;
    const labelReach = (text: string | null, label: { backgroundShape: string; width: number; height: number; textSize: number }) => text === null ? 0
      : label.backgroundShape === "none" ? (label.textSize * text.length) / 2 : Math.hypot(label.width, label.height) / 2;
    const reach = Math.max(body, labelReach(labels.value, valueLabel), labelReach(labels.repeat, repeatLabel));
    return { x: marker.pos[0], y: marker.pos[1], r: reach * scaler.maxFactor * Math.max(1, marker.scale ?? 1) + 1 };
  });
}

function subset<T>(items: readonly T[], indices: readonly number[]): T[] {
  return indices.map((index) => items[index]);
}

/** `eraseGaps`: the copies cut their gap rings out of what lies below (the renderer's isolated group) instead of painting them in the floor color. */
export function markerIndexSource(data: MarkerIndexRenderData | null, eraseGaps = false): SeamCopySource | null {
  if (!data || !data.style.enabled) return null;
  return {
    disks: markerIndexDisks(data.labels, data.style),
    draw: (layers, indices) => {
      const renderer = new MarkerIndexRenderer(layers.indexGap, layers.indexBody, eraseGaps);
      renderer.render({ ...data, labels: subset(data.labels, indices) });
      return () => renderer.destroy();
    },
  };
}

export function navigationSource(data: NavigationRenderData | null, eraseGaps = false): SeamCopySource | null {
  if (!data || data.style.mode === "none" || data.labels.length === 0) return null;
  return {
    disks: navigationDisks(data),
    draw: (layers, indices) => {
      const renderer = new NavigationRenderer(layers.indexBody, eraseGaps);
      renderer.render({ ...data, labels: subset(data.labels, indices) });
      return () => renderer.destroy();
    },
  };
}

export function verticalSource(data: VerticalConnectionRenderData | null, eraseGaps = false): SeamCopySource | null {
  if (!data) return null;
  return {
    disks: verticalMarkerDisks(data.markers, data.style, data.scaler),
    draw: (layers, indices) => {
      const renderer = new VerticalConnectionRenderer(layers.vertical, eraseGaps);
      renderer.render({ ...data, markers: subset(data.markers, indices), interactive: false });
      return () => renderer.destroy();
    },
  };
}

export function waypointSource(data: { markers: MarkerData[]; scaler?: MarkerScaler } | null, eraseGaps = false): SeamCopySource | null {
  if (!data) return null;
  return {
    disks: waypointDisks(data.markers, data.scaler),
    draw: (layers, indices) => {
      const renderer = new WaypointsRenderer(layers.markers, eraseGaps);
      renderer.render({ ...data, markers: subset(data.markers, indices) });
      return () => renderer.destroy();
    },
  };
}

export function scenarioNodeEventSource(data: ScenarioNodeEventRenderData | null, eraseGaps = false): SeamCopySource | null {
  if (!data || data.markers.length === 0) return null;
  return {
    disks: scenarioNodeEventDisks(data),
    draw: (layers, indices) => {
      const renderer = new ScenarioEventRenderer(layers.markers, eraseGaps);
      renderer.render({ ...data, markers: subset(data.markers, indices) });
      return () => renderer.destroy();
    },
  };
}

/** The circle bounding a passage condition: its plate, or the wall it stands on for a door. */
export function scenarioConditionDisks(data: ScenarioConditionRenderData): SeamDisk[] {
  return data.drawables.map((drawable) => {
    // A door's symbol (padlock, bar, open leaf) reaches up to its size from the center, and may lie past a short wall.
    const reach = drawable.box ? Math.hypot(drawable.width, drawable.height) / 2 : drawable.door?.size ?? 0;
    const wall = Math.max(0, ...drawable.side.map(([x, y]) => Math.hypot(x - drawable.center[0], y - drawable.center[1])));
    return { x: drawable.center[0], y: drawable.center[1], r: Math.max(reach, wall) + data.style.gap + Math.max(data.wall.width, data.style.doorThickness) + 1 };
  });
}

export function scenarioConditionSource(data: ScenarioConditionRenderData | null, eraseGaps = false): SeamCopySource | null {
  if (!data || data.drawables.length === 0) return null;
  return {
    disks: scenarioConditionDisks(data),
    draw: (layers, indices) => {
      const renderer = new ScenarioConditionRenderer(layers.markers, eraseGaps);
      renderer.render({ ...data, drawables: subset(data.drawables, indices) });
      return () => renderer.destroy();
    },
  };
}

export interface SeamCopyInputs {
  markerIndex: MarkerIndexRenderData | null;
  navigation?: NavigationRenderData | null;
  vertical: VerticalConnectionRenderData | null;
  waypoints: { markers: MarkerData[]; scaler?: MarkerScaler } | null;
  /** Progress event markers (GitHub issue #1157); Vector by walls only. */
  scenarioNodeEvents?: ScenarioNodeEventRenderData | null;
  /** Passage conditions (GitHub issue #1173); Vector by walls only. */
  scenarioConditions?: ScenarioConditionRenderData | null;
  /** Cut the copies' gap rings out instead of painting them (Vector by walls). */
  eraseGaps?: boolean;
}

/** Every kind of artwork that may cross a seam on this floor, for `SeamCopyRenderer.render`. */
export function buildSeamCopySources({ markerIndex, navigation = null, vertical, waypoints, scenarioNodeEvents = null, scenarioConditions = null, eraseGaps = false }: SeamCopyInputs): SeamCopySource[] {
  return [markerIndexSource(markerIndex, eraseGaps), navigationSource(navigation, eraseGaps), verticalSource(vertical, eraseGaps), waypointSource(waypoints, eraseGaps), scenarioConditionSource(scenarioConditions, eraseGaps), scenarioNodeEventSource(scenarioNodeEvents, eraseGaps)].filter((source): source is SeamCopySource => source !== null);
}
