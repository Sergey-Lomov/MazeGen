import type { NodeDto, EdgeDto } from "../../wasm/types";
import type { FieldConfig } from "../../fieldConfig";
import type { VectorByWallsSettings } from "../../store/storeTypes";
import {
  buildTeleportEdges,
  selectNodeLevelResolver,
  selectVerticalPassagePairSet,
  buildVerticalConnectionMarkers,
  selectFloorScopedMaze,
} from "../../domain/selectors/mazeSelectors";
import type { TeleportFloorContext } from "../../domain/selectors/mazeSelectors";
import type { TeleportEdge } from "../../domain/renderers/types";
import { nearestCellCoord } from "../../domain/tessellationGeometry";
import { textOverflows, type TextFitItem } from "../textFit";
import { formatIndexLabel } from "../../domain/renderers/indexLabel";
import { DEFAULT_LABEL_FONT, plainLabelFont } from "../../domain/renderers/fontChoice";
import { floorLabelText } from "../renderers/FloorLabelRenderer";
import { buildMarkerIndexLabels } from "../../domain/selectors/mazeSelectors/markerIndex";
import { buildNavigationLabels, effectiveNavigation } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { DEFAULT_MARKER_TEXT_SIZE, DEFAULT_TEXT_MARGIN } from "../../domain/renderConstants";
import type { ExportWarning, ExportWarningId, WarningFloor } from "./exportWarnings";
import type { TeleportGroup } from "../../domain/selectors/teleportGroups";
import { getProjectTeleportGroups } from "./projectTeleportGroups";
import { trackedMemo } from "./trackedMemo";

/** Which size control a text label belongs to — one per independent font-size field (GitHub issue
 *  #707). Auto-fit resolves a size per kind; the overflow warnings group start/finish together. */
export type TextFitKind = "start" | "finish" | "elevator" | "teleport" | "markerIndex" | "floorLabel" | "navigation";

export type TextFitSettings = Pick<VectorByWallsSettings, "startMarker" | "finishMarker" | "elevatorBadges" | "teleportFloorBadge" | "teleportConnectorStyle" | "markerIndex" | "floorLabel" | "navigation" | "teleportMergeMode" | "teleportAvoidFieldExit">;

export type TextFitEntry = TextFitItem & {
  kind: TextFitKind;
  /** Font size currently configured for the owning field (px). */
  fontSize: number;
  nodes: number[];
  cells?: { x: number; y: number; floorIndex: number }[];
  crossFloorTargets?: { nodeId: number; targetFloorIndex: number }[];
  /** Floor the label is on, for a label with no node or cell to point at (the floor label). */
  floorIndex?: number;
};

/** Every label checked on one floor, with the plate it must fit and the elements to highlight when it
 *  does not. Start/finish captions belong only to enabled markers and honor `textEnabled`; elevator
 *  badges need `enabled`, and teleport floor badges need a visible connector (`teleportConnectorStyle`). */
export function collectTextFitEntries(
  nodeById: Map<number, NodeDto>,
  edges: EdgeDto[],
  cfg: FieldConfig,
  teleportEdges: TeleportEdge[],
  settings: TextFitSettings,
  start: number | null,
  finish: number | null,
  resolveNodeLevel: ReturnType<typeof selectNodeLevelResolver>,
  displayFloorIndex: number,
  unscoped: { nodes: NodeDto[]; edges: EdgeDto[] },
  displayFloorTitle?: string,
  teleportGroups: TeleportGroup[] = [],
): TextFitEntry[] {
  const entries: TextFitEntry[] = [];
  const addMarker = (kind: "start" | "finish", id: number | null, marker: TextFitSettings["startMarker"]) => {
    if (id === null || marker.markerEnabled === false || !marker.text || marker.textEnabled === false) return;
    entries.push({
      kind, text: marker.text, font: plainLabelFont(marker.textFont ?? DEFAULT_LABEL_FONT), shape: marker.shape, plateSize: marker.size,
      fontSize: marker.textSize ?? DEFAULT_MARKER_TEXT_SIZE, margin: marker.textMargin ?? DEFAULT_TEXT_MARGIN, nodes: [id],
    });
  };
  addMarker("start", start, settings.startMarker);
  addMarker("finish", finish, settings.finishMarker);

  const badges = settings.elevatorBadges;
  if (badges.enabled) {
    const verticalPairs = selectVerticalPassagePairSet(edges);
    const markers = buildVerticalConnectionMarkers(nodeById, edges, cfg, resolveNodeLevel, 0, verticalPairs, edges);
    for (const marker of markers) {
      if (marker.kind !== "elevator" || !marker.targetFloorIndices) continue;
      for (const [i, floorIndex] of marker.targetFloorIndices.entries()) {
        entries.push({
          kind: "elevator", text: formatIndexLabel(floorIndex, badges.labelType), font: plainLabelFont(badges.textFont),
          shape: badges.shape, plateSize: badges.size, fontSize: badges.textSize, margin: badges.textMargin, nodes: [marker.fromNode],
          crossFloorTargets: [{ nodeId: marker.fromNode, targetFloorIndex: marker.targetFloorIndices[i] }],
        });
      }
    }
  }

  if (settings.teleportConnectorStyle !== "none") {
    const badge = settings.teleportFloorBadge;
    const addTeleport = (point: [number, number], floorIndex: number) => {
      const [x, y] = nearestCellCoord(point[0], point[1], cfg);
      entries.push({
        kind: "teleport", text: formatIndexLabel(floorIndex, badge.labelType), font: plainLabelFont(badge.textFont),
        shape: badge.shape, plateSize: badge.size, fontSize: badge.textSize, margin: badge.textMargin, nodes: [], cells: [{ x, y, floorIndex: displayFloorIndex }],
      });
    };
    for (const edge of teleportEdges) {
      if (edge.toFloor !== undefined) addTeleport(edge.to, edge.toFloor);
      if (edge.fromFloor !== undefined) addTeleport(edge.from, edge.fromFloor);
    }
  }

  // Marker-index plates (GitHub issue #725): fixed-size rectangles, labels of the displayed floor.
  const index = settings.markerIndex;
  if (index.enabled) {
    const { labels } = buildMarkerIndexLabels(unscoped.nodes, unscoped.edges, cfg, displayFloorIndex, index, NO_ENDPOINT_VISUAL, undefined, teleportGroups);
    for (const label of labels) {
      const [x, y] = nearestCellCoord(label.pos[0], label.pos[1], cfg);
      entries.push({
        kind: "markerIndex", text: label.label, font: plainLabelFont(index.textFont), shape: "circle", plateSize: 0,
        plateWidth: index.width, plateHeight: index.height, fontSize: index.textSize, margin: index.textMargin, nodes: [], cells: [{ x, y, floorIndex: displayFloorIndex }],
      });
    }
  }

  // Navigation labels (GitHub issue #1137): a text marking on a plate, labels of the displayed floor.
  const navigation = effectiveNavigation(settings.navigation);
  if (navigation.mode !== "none" && navigation.marking !== "color" && navigation.marking !== "symbol" && navigation.backgroundShape !== "none") {
    const { all } = buildNavigationLabels(unscoped.nodes, unscoped.edges, cfg, navigation, { pinned: [start, finish] });
    for (const label of all) {
      if (label.level !== displayFloorIndex) continue;
      const [x, y] = nearestCellCoord(label.pos[0], label.pos[1], cfg);
      entries.push({
        kind: "navigation", text: label.text, font: plainLabelFont(navigation.textFont), shape: "square", plateSize: 0,
        plateWidth: navigation.width, plateHeight: navigation.height, plateShape: navigation.backgroundShape, plateSkew: navigation.skew,
        fontSize: navigation.textSize, margin: navigation.textMargin, nodes: [], cells: [{ x, y, floorIndex: displayFloorIndex }],
      });
    }
  }

  // The floor label is a fixed rectangular/parallelogram/capsule plate centered on every floor. Its
  // parallelogram geometry is passed through to text-fit checks so slanted edges are respected.
  const floorLabel = settings.floorLabel;
  if (floorLabel.enabled && floorLabel.backgroundShape !== "none") {
    entries.push({
      kind: "floorLabel",
      text: floorLabelText(floorLabel, displayFloorIndex, displayFloorTitle),
      font: plainLabelFont(floorLabel.textFont),
      shape: "square",
      plateSize: 0,
      plateWidth: floorLabel.width,
      plateHeight: floorLabel.height,
      plateShape: floorLabel.backgroundShape,
      plateSkew: floorLabel.skew,
      fontSize: floorLabel.textSize,
      margin: floorLabel.textMargin,
      nodes: [],
      floorIndex: displayFloorIndex,
    });
  }
  return entries;
}

/** Endpoint visual stand-in: the text-fit passes need the index strings and cells, not plate colors. */
const NO_ENDPOINT_VISUAL = () => ({ outerRadius: 0, fillRadius: 0, sizeAdaptation: 0, borderWidth: 0, borderMatchColor: 0 });

/** The overflow warning raised for a label of each kind. */
export const TEXT_OVERFLOW_WARNING_ID: Record<TextFitKind, ExportWarningId> = {
  start: "marker_text_overflow",
  finish: "marker_text_overflow",
  elevator: "elevator_badge_text_overflow",
  teleport: "teleport_badge_text_overflow",
  markerIndex: "marker_index_text_overflow",
  floorLabel: "floor_label_text_overflow",
  navigation: "navigation_text_overflow",
};

export function pushTextOverflowWarnings(warnings: ExportWarning[], entries: readonly TextFitEntry[]): void {
  const byId = new Map<ExportWarningId, ExportWarning>();
  for (const entry of entries) {
    if (!textOverflows(entry, entry.fontSize)) continue;
    const id = TEXT_OVERFLOW_WARNING_ID[entry.kind];
    let warning = byId.get(id);
    if (!warning) {
      warning = { id, key: id, nodes: [], edges: [] };
      byId.set(id, warning);
      warnings.push(warning);
    }
    warning.nodes.push(...entry.nodes);
    if (entry.cells) warning.cells = [...(warning.cells ?? []), ...entry.cells];
    if (entry.crossFloorTargets) warning.crossFloorTargets = [...(warning.crossFloorTargets ?? []), ...entry.crossFloorTargets];
    if (entry.floorIndex !== undefined) warning.floors = [...(warning.floors ?? []), entry.floorIndex];
  }
}

/** Every label across all floors, grouped by size control — the input of the "Auto-fit" buttons
 *  (GitHub issue #707). Empty array for a kind with nothing to fit. Cached on the settings fields it reads
 *  (GitHub issue #928), so unrelated settings edits (a connector control point) return the same object. */
export function computeTextFitItemsAcrossFloors(
  nodes: NodeDto[], edges: EdgeDto[], floors: WarningFloor[], cfg: FieldConfig,
  settings: TextFitSettings, start: number | null, finish: number | null,
  owns?: TextFitOwner,
): Record<TextFitKind, TextFitItem[]> {
  return trackedMemo("textFitItems", [nodes, edges, floors, cfg, start, finish, owns], settings, (tracked) => (
    computeTextFitItems(nodes, edges, floors, cfg, tracked, start, finish, owns)
  ));
}

/** Which labels one fit pass counts (GitHub issue #1040): `owns(floorIndex, cells)` says whether the cells a label stands on
 *  belong to the part of the maze being fitted. A label with no cell (the floor label) is always counted. */
export type TextFitOwner = (floorIndex: number, cells: readonly (readonly [number, number])[]) => boolean;

/** The font size `settings` configures for the labels of `kind`. */
export function textSizeOf(kind: TextFitKind, settings: TextFitSettings): number {
  switch (kind) {
    case "start": return settings.startMarker.textSize ?? DEFAULT_MARKER_TEXT_SIZE;
    case "finish": return settings.finishMarker.textSize ?? DEFAULT_MARKER_TEXT_SIZE;
    case "elevator": return settings.elevatorBadges.textSize;
    case "teleport": return settings.teleportFloorBadge.textSize;
    case "markerIndex": return settings.markerIndex.textSize;
    case "floorLabel": return settings.floorLabel.textSize;
    case "navigation": return settings.navigation.textSize;
  }
}

function computeTextFitItems(
  nodes: NodeDto[], edges: EdgeDto[], floors: WarningFloor[], cfg: FieldConfig,
  settings: TextFitSettings, start: number | null, finish: number | null,
  owns?: TextFitOwner,
): Record<TextFitKind, TextFitItem[]> {
  const result: Record<TextFitKind, TextFitItem[]> = { start: [], finish: [], elevator: [], teleport: [], markerIndex: [], floorLabel: [], navigation: [] };
  const resolveNodeLevel = selectNodeLevelResolver(nodes);
  const teleportGroups = settings.markerIndex.enabled
    ? getProjectTeleportGroups({ nodes, edges, cfg, floors, avoidFieldExit: settings.teleportAvoidFieldExit, start, finish, mergeTeleports: settings.teleportMergeMode })
    : [];
  for (const [index, floor] of floors.entries()) {
    const scoped = selectFloorScopedMaze(nodes, edges, floors, floor.id, start, finish);
    const floorContext: TeleportFloorContext = {
      resolveNodeLevel,
      unscopedNodeById: new Map(nodes.map((node) => [node.id, node])),
      unscopedEdges: edges,
      activeFloorIndex: index,
      floorCount: floors.length,
    };
    const nodeById = new Map(scoped.nodes.map((node) => [node.id, node]));
    const teleportEdges = buildTeleportEdges(nodeById, scoped.edges, cfg, floorContext);
    for (const entry of collectTextFitEntries(nodeById, scoped.edges, cfg, teleportEdges, settings, scoped.start, scoped.finish, resolveNodeLevel, index, { nodes, edges }, floor.title, teleportGroups)) {
      if (owns && entry.kind !== "floorLabel") {
        const cells: (readonly [number, number])[] = entry.cells
          ? entry.cells.map((cell) => [cell.x, cell.y] as const)
          : entry.nodes.flatMap((id) => { const node = nodeById.get(id); return node ? [[node.x, node.y] as const] : []; });
        if (!owns(index, cells)) continue;
      }
      result[entry.kind].push({
        text: entry.text, font: entry.font, shape: entry.shape, plateSize: entry.plateSize,
        plateWidth: entry.plateWidth, plateHeight: entry.plateHeight, plateShape: entry.plateShape, plateSkew: entry.plateSkew, margin: entry.margin,
      });
    }
  }
  return result;
}
