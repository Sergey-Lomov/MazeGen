import type { EdgeDto, NodeDto } from "../../wasm/types";
import type { FieldConfig } from "../../fieldConfig";
import type { VectorByWallsSettings } from "../../store/imageExportTypes";
import type { TeleportEdge, VerticalConnectionMarker, WallEdge } from "../../domain/renderers/types";
import { getCellCenter } from "../../domain/tessellationGeometry";
import { buildScenarioNodeEventMarkers, type ScenarioNodeEvent, type ScenarioNodeEventMarker } from "../../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { placeScenarioPassageEvents, scenarioPassageEventMarkers, type PassageObstacle, type ScenarioPassagePlacement } from "../../domain/selectors/mazeSelectors/scenarioPassageEvents";
import { navigationLabelFootprint, type NavigationLabel } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { resolveScenarioVariable } from "../../store/scenarioNodeEventStyle";
import { wallsOneWayObstacles } from "./navigationObstacles";

export interface FloorScenarioInput {
  /** The events of the whole maze (node events and passage events, `fromNode` set on the latter). */
  events: readonly ScenarioNodeEvent[];
  nodeById: Map<number, NodeDto>;
  edges: EdgeDto[];
  cfg: FieldConfig;
  /** The cells of the floor's nodes: the ones a callout may sit in. */
  fieldCells: readonly (readonly [number, number])[];
  /** The start and finish nodes, whose markers occupy their cells. */
  endpointNodes: readonly (number | null | undefined)[];
  teleportEdges: readonly Pick<TeleportEdge, "from" | "to">[];
  verticalMarkers: readonly Pick<VerticalConnectionMarker, "pos">[];
  wallEdges: WallEdge[];
  settings: VectorByWallsSettings;
  /** The navigation labels of the floor (`settings.navigation`): what a side carries, so the callout line keeps clear of them and a side one covers is crowded. */
  navigationLabels?: readonly NavigationLabel[];
  /** The passage condition plates (`conditionEventInput`): an event on a side with a plate goes to a callout, which ends clear of the plate. */
  conditionObstacles?: readonly PassageObstacle[];
  /** Points across the plates (`conditionEventInput`): the cells they fall in are occupied, so no callout sits where a plate reaches. */
  conditionPoints?: readonly (readonly [number, number])[];
}

/** The scenario events of a floor placed (GitHub issue #1159): the node events on their nodes, then the passage events on their sides or in callout cells.
 *  Shared by the renderer and the warnings, so both judge the same placement. The marker layout runs on the result. */
export function placeFloorScenarioEvents(input: FloorScenarioInput): { markers: ScenarioNodeEventMarker[]; placements: ScenarioPassagePlacement[] } {
  const { cfg, settings } = input;
  const nodeMarkers = buildScenarioNodeEventMarkers(input.events, input.nodeById, input.edges, cfg);
  if (!input.events.some((event) => event.fromNode !== undefined)) return { markers: nodeMarkers, placements: [] };
  const endpointPositions = input.endpointNodes.flatMap((id): [number, number][] => {
    const node = id == null ? undefined : input.nodeById.get(id);
    if (!node) return [];
    const center = getCellCenter(node.x, node.y, cfg);
    return [[center.x, center.y]];
  });
  const labels = input.navigationLabels ?? [];
  const { w, h } = navigationLabelFootprint(settings.navigation);
  const navigationObstacles = labels.map((label): PassageObstacle => ({ x: label.pos[0], y: label.pos[1], r: Math.max(w, h) / 2 }));
  const placements = placeScenarioPassageEvents({
    events: input.events,
    nodeCell: (id) => { const node = input.nodeById.get(id); return node ? [node.x, node.y] : undefined; },
    cfg,
    fieldCells: input.fieldCells,
    occupied: [
      ...endpointPositions,
      ...input.teleportEdges.flatMap((edge) => [edge.from, edge.to]),
      ...input.verticalMarkers.map((marker) => marker.pos),
      ...nodeMarkers.map((marker) => marker.pos),
      ...(input.conditionPoints ?? []),
      ...(settings.navigation.mode === "node" ? labels.map((label) => label.pos) : []),
    ],
    obstacles: [...wallsOneWayObstacles(input.wallEdges, cfg, settings).filter((o): o is PassageObstacle => "r" in o), ...navigationObstacles, ...(input.conditionObstacles ?? [])],
    settings: settings.scenarioNodeEvents.passage,
    markerRadius: (event) => {
      const { style } = resolveScenarioVariable(settings, event.variable);
      return style.size / 2 + style.borderWidth + style.gapWidth;
    },
  });
  return { markers: [...nodeMarkers, ...scenarioPassageEventMarkers(placements, settings.scenarioNodeEvents.passage.scaling)], placements };
}
