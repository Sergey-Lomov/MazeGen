import type { NodeDto, EdgeDto } from "../../wasm/types";
import type { FieldConfig } from "../../fieldConfig";
import type { MarkerLayoutSettingsFields, NavigationSettings, MarkerSettings, TeleportSettingsFields } from "../../store/storeTypes";
import type { TeleportEdge, VerticalConnectionMarker, VerticalConnectionStyle } from "../../domain/renderers/types";
import { buildMazeMarkers } from "../../domain/selectors/mazeSelectors";
import { markerFootprint } from "../../domain/selectors/mazeSelectors/markerLayout";
import {
  buildNavigationLabels, groupNavigationHosts, navigationOverlaps, navigationRunsOutOfSymbols, effectiveNavigation,
  type NavigationHostMarker, type NavigationLabel, type NavigationObstacle,
} from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { verticalMarkerFootprint, verticalMarkerGap } from "../renderers/VerticalConnectionRenderer";
import { computeElevatorBadgePositions } from "../renderers/elevatorBadgeLayout";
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
  /** Edge navigation, adaptive positioning: the one-way indicators and edge alignment marks of the displayed floor a label moves clear of. */
  edgeObstacles?: readonly NavigationObstacle[];
  /** Edge navigation: the line of each drawn teleport connector from the marker of `node` toward `partner`; the label of that hop sits where the line crosses the marker's orbit. */
  connectorLeaves?: readonly { node: number; partner: number; points: readonly number[] }[];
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
  /** How many distinct indices the navigation uses (across floors): the slots of a manual palette. */
  distinct: number;
  /** Nodes of the displayed floor whose label overlaps a marker hosted by its node (edge mode: by an end of its side) or an edge marker. */
  overlapNodes: number[];
}

/** The offsets of an elevator's floor badges from its center for a marker laid out at `markerRadius`, where `baseRadius` is its size at the style:
 *  the badges follow the marker's scale like in the renderer. */
function elevatorBadgeSpots(style: VerticalConnectionStyle, marker: VerticalConnectionMarker, baseRadius: number): ((markerRadius: number) => [number, number][]) | undefined {
  const badges = style.elevatorBadges;
  const count = marker.targetFloorIndices?.length ?? 0;
  if (!badges.enabled || marker.kind !== "elevator" || count === 0 || baseRadius <= 0) return undefined;
  return (markerRadius) => {
    const factor = markerRadius / baseRadius;
    const badgeRadius = (badges.size / 2 + badges.borderWidth) * factor;
    return computeElevatorBadgePositions(0, 0, markerRadius, count, badgeRadius, badges.distance * factor, badges.gap * factor, badges.placement, badges.evenDistribution, undefined, badges.startAngle).map((p): [number, number] => [p.x, p.y]);
  };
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
  const teleports = new Map<number, NavigationHostMarker & { partners: number[]; partnerPaths: Map<number, readonly number[]> }>();
  const pathOf = new Map((input.connectorLeaves ?? []).map((c) => [`${c.node}>${c.partner}`, c.points]));
  for (const edge of input.teleportEdges) {
    for (const [node, partner] of [[edge.fromNode, edge.toNode], [edge.toNode, edge.fromNode]] as const) {
      if (node === undefined) continue;
      const merged = settings.teleportMergeMode ? teleports.get(node) : undefined;
      if (merged) {
        if (partner !== undefined) {
          merged.partners.push(partner);
          const path = pathOf.get(`${node}>${partner}`);
          if (path) merged.partnerPaths.set(partner, path);
        }
        continue;
      }
      const path = partner === undefined ? undefined : pathOf.get(`${node}>${partner}`);
      const host = { nodeId: node, radius: teleportRadius, gap: tm.gapWidth ?? 0, kind: "teleport" as const, partners: partner === undefined ? [] : [partner], partnerPaths: new Map<number, readonly number[]>(partner !== undefined && path ? [[partner, path]] : []) };
      if (settings.teleportMergeMode) teleports.set(node, host);
      hosts.push(host);
    }
  }
  for (const marker of input.verticalMarkers) {
    const radius = verticalMarkerFootprint(input.verticalStyle, marker);
    const gap = verticalMarkerGap(input.verticalStyle, marker);
    hosts.push({ nodeId: marker.fromNode, radius, gap, kind: "vertical", fan: marker.kind === "elevator", badgeSpots: elevatorBadgeSpots(input.verticalStyle, marker, radius - gap) });
  }
  return hosts;
}

/** The navigation labels of the displayed floor with the facts the warnings need; `null` while navigation is off. One function
 *  for the renderers and the warnings, so what is flagged is what is drawn. */
export function computeNavigationData(input: NavigationInput): NavigationData | null {
  const style = input.settings.navigation;
  if (style.mode === "none") return null;
  const layout = { markerLayout: input.settings.markerLayout, markerScale: input.settings.markerScale };
  const hosts = groupNavigationHosts(hostMarkers(input));
  const set = buildNavigationLabels(input.nodes, input.edges, input.cfg, style, { pinned: [input.start, input.finish], hosts, lineAnchors: input.lineAnchors, layout, obstacles: input.edgeObstacles });
  const labels = set.all.filter((label) => label.level === input.activeFloorIndex);
  return {
    labels,
    outOfSymbols: navigationRunsOutOfSymbols(set),
    distinct: set.distinct,
    // Edge labels of hops sit on their marker's orbit by design, and nothing else of theirs is checked against markers.
    overlapNodes: style.mode === "edge" ? [] : navigationOverlaps(labels, effectiveNavigation(style), hosts, layout),
  };
}
