import { Container } from "pixi.js";
import { CellFillRenderer } from "./renderers/CellFillRenderer";
import { WallRenderer } from "./renderers/WallRenderer";
import { EditorMarkerScene } from "./EditorMarkerScene";
import { SplitJunctionRenderer, collectSplitWallPaths } from "./renderers/SplitJunctionRenderer";
import { buildSplitHostKeys } from "../domain/selectors/mazeSelectors/markerLayout";
import { placeEditorScenarioEvents } from "./editorScenarioEvents";
import { buildMazeWalls, buildMazeMarkers, buildTeleportEdges, buildClosedCells, buildSplitPassages, type TeleportFloorContext, type TeleportBadgeSpreadOptions } from "../domain/selectors/mazeSelectors";
import type { VerticalConnectionMarker } from "../domain/renderers/types";
import type { NodeDto, EdgeDto, ScenarioConfig } from "../wasm/types";
import type { FieldConfig } from "../fieldConfig";
import type { ScenarioVariableOverride } from "../store/imageExportTypes";
import { canvas } from "../domain/colorTokens";

export interface MazeOverlayData {
  nodes: NodeDto[];
  edges: EdgeDto[];
  start: number | null;
  finish: number | null;
  cfg: FieldConfig;
  /** Cross-floor teleport badge resolution (GitHub issue #337) — omitted by a caller with no
   *  unscoped node/edge list in hand, same as `buildTeleportEdges`'s own optional param. */
  teleportFloorContext?: TeleportFloorContext;
  /** Wires click-to-switch-floor on cross-floor teleport badges (see `TeleportRenderer.render`'s
   *  own `floorNavigable` doc comment). Defaults to `false`. */
  teleportFloorNavigable?: boolean;
  /** Unscoped edge list (GitHub issue #359 follow-up), passed through to `buildClosedCells` —
   *  needed so a cell whose only connection is a vertical passage/elevator arrival/departure end
   *  isn't mistaken for having no connection at all: that edge kind is absent from the floor-scoped
   *  `edges` above by construction (see `selectFloorScopedMaze`'s own doc comment), so without this
   *  the cell would be wrongly rendered as a closed wall. Omitted by a caller with no unscoped list
   *  in hand, same fallback `buildClosedCells`'s own optional param already has. */
  allEdges?: EdgeDto[];
  /** Vertical passage/elevator markers, laid out with the other markers and avoided by teleport connectors. Required: pass `[]` for none. */
  verticalMarkers: VerticalConnectionMarker[];
  /** Cross-floor teleport badge collision-relocation inputs (GitHub issue #480) — forwarded to
   *  `buildTeleportEdges`. Omitted → badges only avoid each other, not maze markers. */
  teleportBadgeSpread?: TeleportBadgeSpreadOptions;
  /** The scenario whose variable events are drawn (see `editorScenarioEvents.ts`): resolved over `allNodes` (every floor), drawn on `nodes`.
   *  Omitted → no events. */
  scenario?: { config: ScenarioConfig | null; allNodes: readonly NodeDto[]; splitPoints: Readonly<Record<string, number[]>>; variableOverrides?: Record<string, ScenarioVariableOverride> };
}

export interface MazeOverlayContainers {
  floor: Container;
  closedCells: Container;
  walls: Container;
  splitJunctions: Container;
  teleports: Container;
  verticals: Container;
  markers: Container;
  /** Omitted by a caller that draws no scenario events. */
  scenarioEvents?: Container;
}

export class MazeOverlayRenderer {
  private readonly floor: CellFillRenderer;
  private readonly closedCells: CellFillRenderer;
  private readonly walls: WallRenderer;
  private readonly splitJunctions: SplitJunctionRenderer;
  private readonly markerScene: EditorMarkerScene;
  /** Whether the canvas draws scenario events: it was given a layer for them. */
  private readonly drawsScenarioEvents: boolean;

  constructor(containers: MazeOverlayContainers) {
    this.floor = new CellFillRenderer(containers.floor);
    this.closedCells = new CellFillRenderer(containers.closedCells);
    this.walls = new WallRenderer(containers.walls);
    this.splitJunctions = new SplitJunctionRenderer(containers.splitJunctions);
    this.markerScene = new EditorMarkerScene({ teleports: containers.teleports, verticals: containers.verticals, waypoints: containers.markers, events: containers.scenarioEvents });
    this.drawsScenarioEvents = containers.scenarioEvents !== undefined;
  }

  render(data: MazeOverlayData): void {
    const { nodes, edges, start, finish, cfg, teleportFloorContext, teleportFloorNavigable, allEdges, teleportBadgeSpread, scenario } = data;

    const cells: [number, number][] = nodes.map(n => [n.x, n.y]);
    this.floor.render({ cells, color: canvas.floor.default, alpha: 1 }, cfg);

    const closed = buildClosedCells(nodes, edges, allEdges);
    this.closedCells.render({ cells: closed, color: canvas.wall.default, alpha: 1 }, cfg);

    // A split node carrying a start/finish marker or a teleport endpoint always keeps its hub
    // point (see buildSplitPassages's straightening exception) — see PostEditRenderer's identical
    // specialNodeIds construction.
    const specialNodeIds = new Set<number>();
    if (start !== null) specialNodeIds.add(start);
    if (finish !== null) specialNodeIds.add(finish);
    for (const e of edges) {
      if (e.kind === "teleport") { specialNodeIds.add(e.from); specialNodeIds.add(e.to); }
    }
    const { passages: splitPassages, wallFaces, specialShapes } = buildSplitPassages(nodes, edges, cfg, specialNodeIds);

    const wallEdges = buildMazeWalls(nodes, edges, cfg);
    const { paths: extraWalls, noCapPoints } = collectSplitWallPaths(wallFaces, specialShapes);
    this.walls.render({ edges: wallEdges }, cfg, undefined, undefined, extraWalls, noCapPoints);

    this.splitJunctions.render({ passages: splitPassages, wallFaces, specialShapes });

    const nodeById = new Map(nodes.map(n => [n.id, n]));
    const rawTeleportEdges = buildTeleportEdges(nodeById, edges, cfg, teleportFloorContext, teleportBadgeSpread);
    const scenarioEvents = this.drawsScenarioEvents && scenario
      ? placeEditorScenarioEvents({
        scenario: scenario.config, allNodes: scenario.allNodes, splitPoints: scenario.splitPoints, variableOverrides: scenario.variableOverrides, nodeById, edges, cfg, fieldCells: cells,
        endpointNodes: [start, finish], teleportEdges: rawTeleportEdges, verticalMarkers: data.verticalMarkers, wallEdges,
      })
      : undefined;
    // Keeps orthogonal teleport connectors from cutting through any marker (GitHub issues #300, #516, #518), one-way wall indicators included.
    this.markerScene.render({
      cfg,
      waypoints: buildMazeMarkers(nodeById, start, finish, cfg, undefined, undefined, edges),
      teleportEdges: rawTeleportEdges,
      verticalMarkers: data.verticalMarkers,
      events: scenarioEvents,
      splitHostKeys: buildSplitHostKeys(nodeById, edges, cfg),
      oneWayWallEdges: wallEdges,
      splitPassages,
      floorColor: canvas.floor.default,
      teleportNavigable: teleportFloorNavigable ?? false,
      verticalInteractive: true,
    });
  }

  destroy(): void {
    this.floor.destroy();
    this.closedCells.destroy();
    this.walls.destroy();
    this.splitJunctions.destroy();
    this.markerScene.destroy();
  }
}
