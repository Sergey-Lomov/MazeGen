import type { NodeDto, EdgeDto } from "../../wasm/types";
import type { FieldConfig } from "../../fieldConfig";
import type { MarkerLayoutSettingsFields, NavigationSettings, MarkerSettings, TeleportSettingsFields } from "../../store/storeTypes";
import type { TeleportEdge, VerticalConnectionMarker, VerticalConnectionStyle } from "../../domain/renderers/types";
import { buildMazeMarkers } from "../../domain/selectors/mazeSelectors";
import { markerFootprint } from "../../domain/selectors/mazeSelectors/markerLayout";
import {
  buildNavigationLabels, groupNavigationHosts, navigationOverlaps, navigationRunsOutOfSymbols, effectiveNavigation,
  type NavigationHostMarker, type NavigationLabel,
} from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { verticalMarkerFootprint, verticalMarkerGap } from "../renderers/VerticalConnectionRenderer";
import { buildMarkerStyle } from "./exportStyleBuilders";
import { corridorCellId, corridorTileTargets, type CorridorSegmentInput, type CorridorTargetCache } from "./vectorByCorridorsContour";
import { getCellCenter } from "../../domain/tessellationGeometry";

/** Settings the navigation labels of both vector export modes read (GitHub issue #1137). */
export type NavigationSettingsSource = MarkerLayoutSettingsFields
  & Pick<TeleportSettingsFields, "teleportMarker" | "teleportMergeMode">
  & { navigation: NavigationSettings; startMarker: MarkerSettings; finishMarker: MarkerSettings };

export interface NavigationInput {
  /** The whole project: indices run across floors. */
  nodes: readonly NodeDto[];
  edges: readonly EdgeDto[];
  /** The nodes of the displayed floor, by id (marker anchors). */
  floorNodeById: Map<number, NodeDto>;
  cfg: FieldConfig;
  settings: NavigationSettingsSource;
  /** The route endpoints of the project: always navigation nodes. */
  start: number | null;
  finish: number | null;
  /** The endpoints drawn on the displayed floor. */
  floorStart: number | null;
  floorFinish: number | null;
  floorEdges: readonly EdgeDto[];
  activeFloorIndex: number;
  teleportEdges: readonly TeleportEdge[];
  verticalMarkers: readonly VerticalConnectionMarker[];
  verticalStyle: VerticalConnectionStyle;
  /** Where the corridor line crosses a node's cell, for a node that hosts no marker (see `corridorLineAnchors`). */
  lineAnchors?: ReadonlyMap<number, { x: number; y: number }>;
}

/** The point of each node's cell the drawn corridor passes through, for "Vector by corridors" in contour style: its lines are not
 *  always through the cell center. A node without a plain corridor tile (a split point) is absent. */
export function corridorLineAnchors(nodes: Iterable<NodeDto>, segments: readonly CorridorSegmentInput[], cfg: FieldConfig, width: number, junctionRadius?: number, targetCache?: CorridorTargetCache): Map<number, { x: number; y: number }> {
  const targets = corridorTileTargets(segments, width, junctionRadius, targetCache);
  const anchors = new Map<number, { x: number; y: number }>();
  for (const node of nodes) {
    const target = targets.get(corridorCellId(getCellCenter(node.x, node.y, cfg)));
    if (target) anchors.set(node.id, target);
  }
  return anchors;
}

export interface NavigationData {
  /** Labels of the displayed floor. */
  labels: NavigationLabel[];
  /** Distinct colors or symbols are needed beyond what the marking offers. */
  outOfSymbols: boolean;
  /** Nodes of the displayed floor whose label overlaps a marker hosted by the same node. */
  overlapNodes: number[];
}

/** Footprints of the markers a node hosts on the displayed floor (start/finish, teleport ends, vertical passages and elevators),
 *  which a navigation label has to keep clear of. */
function hostMarkers(input: NavigationInput): NavigationHostMarker[] {
  const { settings } = input;
  const hosts: NavigationHostMarker[] = [];
  const endpoint = (node: number | null, which: "start" | "finish") => {
    if (node === null) return;
    const [marker] = buildMazeMarkers(
      input.floorNodeById, which === "start" ? node : null, which === "finish" ? node : null, input.cfg,
      buildMarkerStyle(settings.startMarker, 0), buildMarkerStyle(settings.finishMarker, 0), [...input.floorEdges],
    );
    if (marker) hosts.push({ nodeId: node, radius: markerFootprint(marker), gap: marker.gapWidth ?? 0 });
  };
  endpoint(input.floorStart, "start");
  endpoint(input.floorFinish, "finish");

  const tm = settings.teleportMarker;
  const teleportRadius = tm.size / 2 + (tm.borderWidth ?? 0) + (tm.gapWidth ?? 0);
  const seen = new Set<number>();
  for (const edge of input.teleportEdges) {
    for (const node of [edge.fromNode, edge.toNode]) {
      if (node === undefined || (settings.teleportMergeMode && seen.has(node))) continue;
      seen.add(node);
      hosts.push({ nodeId: node, radius: teleportRadius, gap: tm.gapWidth ?? 0 });
    }
  }
  for (const marker of input.verticalMarkers) hosts.push({ nodeId: marker.fromNode, radius: verticalMarkerFootprint(input.verticalStyle, marker), gap: verticalMarkerGap(input.verticalStyle, marker) });
  return hosts;
}

/** The navigation labels of the displayed floor with the facts the warnings need; `null` while navigation is off. One function
 *  for the renderers and the warnings, so what is flagged is what is drawn. */
export function computeNavigationData(input: NavigationInput): NavigationData | null {
  const style = input.settings.navigation;
  if (style.mode === "none") return null;
  const layout = { markerLayout: input.settings.markerLayout, markerScale: input.settings.markerScale };
  const hosts = groupNavigationHosts(hostMarkers(input));
  const set = buildNavigationLabels(input.nodes, input.edges, input.cfg, style, { pinned: [input.start, input.finish], hosts, lineAnchors: input.lineAnchors });
  const labels = set.all.filter((label) => label.level === input.activeFloorIndex);
  return {
    labels,
    outOfSymbols: navigationRunsOutOfSymbols(set),
    overlapNodes: navigationOverlaps(labels, effectiveNavigation(style), hosts, layout),
  };
}
