import { Container } from "pixi.js";
import type { MazeStore } from "../../store/storeTypes";
import type { FieldConfig } from "../../fieldConfig";
import type { TeleportEdge, TeleportGroupOverride, VerticalConnectionMarker } from "../../domain/renderers/types";
import type { WalkthroughStep } from "../../composition/walkthroughSteps";
import {
  buildTeleportEdges, buildTeleportFloorInputs, buildVerticalConnectionMarkers, selectFloorScopedMaze, selectNodeLevelResolver,
  selectVerticalPassagePairSet,
} from "../../domain/selectors/mazeSelectors";
import { buildTeleportGroups } from "../../domain/selectors/teleportGroups";
import { withResolvedGroupOverrides } from "../../store/teleportGroupLinks";
import { resolveRendererGroupOverrides } from "../selectors/projectTeleportGroups";
import type { AnySettings } from "../selectors/exportWarningGroups";
import { floorView } from "../floorView";
import { resolveBackgroundColor } from "../../domain/imageExport/exportMargins";
import { TeleportRenderer } from "../renderers/TeleportRenderer";
import { VerticalConnectionRenderer, drawElevatorCornerBadge, verticalMarkerFootprint } from "../renderers/VerticalConnectionRenderer";
import { buildTeleportLineStyle, buildVerticalConnectionStyle, resolveEffectiveEndpoints } from "./exportStyleBuilders";

/** What one floor's markers are drawn from, read the way the active render mode's renderer reads it. */
interface FloorMarkers {
  cfg: FieldConfig;
  teleportEdges: TeleportEdge[];
  verticalMarkers: VerticalConnectionMarker[];
  groupOverrides: Record<string, TeleportGroupOverride>;
}

/** The settings of the render mode the canvas shows: what its renderer draws every marker with. */
function activeSettings(state: MazeStore): AnySettings {
  return withResolvedGroupOverrides(state.activeRenderMode === "vector_by_corridors" ? state.vectorByCorridorsSettings : state.vectorByWallsSettings);
}

/** Draws the entry icon of a jump with the renderers and settings the maze itself is drawn with (GitHub issue #1103): the marker of
 *  the end the route enters the connection at, in the look of the active render mode, a teleport group's customization and an
 *  elevator's floor badge included (the marker index plate is left out: there is no room for it in a symbol). A one-way teleport shows its entry marker, a vertical passage its departure
 *  marker (the direction arrow and the stop line of the FROM side). Returns a function that builds the icon of a step, `null` for a
 *  step it has nothing to draw for. The icon lies in the maze's world units, centred wherever its marker stands: fit it to the symbol. */
export function createLinkIconBuilder(state: MazeStore): (step: WalkthroughStep) => Container | null {
  const settings = activeSettings(state);
  // The walkthrough lies on the export's background, not on the maze's floor: the gap rings of the markers and the badges
  // (floor-coloured on the canvas, so they read as cut-outs of the floor) take the background, or they would show as dark outlines.
  const floorColor = resolveBackgroundColor(state.activeRenderMode ?? "vector_by_walls", state);
  const endpoints = resolveEffectiveEndpoints(state);
  const resolveNodeLevel = selectNodeLevelResolver(state.nodes);
  const verticalPairs = selectVerticalPassagePairSet(state.edges);
  const teleportStyle = buildTeleportLineStyle(settings, floorColor);
  const verticalStyle = "floorColor" in settings ? buildVerticalConnectionStyle(settings, floorColor, settings) : buildVerticalConnectionStyle(settings, floorColor);
  const floors = new Map<number, FloorMarkers | null>();
  // The ring of floor badges has no room in a symbol: the marker is drawn without it, and the floor the jump leads to is one big
  // badge in the marker's bottom right corner.
  const markerStyle = { ...verticalStyle, elevatorBadges: { ...verticalStyle.elevatorBadges, enabled: false } };
  const drawVertical = (into: Container, marker: VerticalConnectionMarker): void => {
    new VerticalConnectionRenderer(into).render({ markers: [marker], style: markerStyle, interactive: false });
    const floorIndex = marker.targetFloorIndices?.[0];
    if (marker.kind === "elevator" && floorIndex !== undefined) {
      drawElevatorCornerBadge(into, marker.pos[0], marker.pos[1], verticalMarkerFootprint(verticalStyle, marker), floorIndex, verticalStyle.elevatorBadges, floorColor);
    }
  };

  const floorMarkers = (level: number): FloorMarkers | null => {
    if (floors.has(level)) return floors.get(level) ?? null;
    const floor = state.floors[level];
    const cfg = floor ? floorView(state, floor.id)?.activeFieldConfig : undefined;
    if (!floor || !cfg) { floors.set(level, null); return null; }
    const scoped = selectFloorScopedMaze(state.nodes, state.edges, state.floors, floor.id, endpoints.start, endpoints.finish);
    const nodeById = new Map(scoped.nodes.map((n) => [n.id, n]));
    const { floorContext, spread } = buildTeleportFloorInputs({
      unscopedNodes: state.nodes, unscopedEdges: state.edges, floors: state.floors, activeFloorId: floor.id,
      start: endpoints.start, finish: endpoints.finish, allowOutOfField: !settings.teleportAvoidFieldExit,
      fieldCells: state.nodes.map((n): [number, number] => [n.x, n.y]),
    });
    const teleportEdges = buildTeleportEdges(nodeById, scoped.edges, cfg, floorContext, spread);
    const projectArgs = {
      nodes: state.nodes, edges: state.edges, cfg, floors: state.floors, avoidFieldExit: settings.teleportAvoidFieldExit,
      start: endpoints.start, finish: endpoints.finish, mergeTeleports: settings.teleportMergeMode,
    };
    // The stored overrides are keyed by project-wide group keys: re-keyed onto this floor's groups, as the renderer does.
    const groupOverrides = settings.teleportGroupCustomization
      ? resolveRendererGroupOverrides(buildTeleportGroups(teleportEdges, settings.teleportMergeMode), settings.teleportGroupOverrides, projectArgs)
      : settings.teleportGroupOverrides;
    const verticalMarkers = buildVerticalConnectionMarkers(
      nodeById, scoped.edges, cfg, resolveNodeLevel, level, verticalPairs, state.edges, settings.replaceTwoFloorElevatorsWithStairs,
    );
    const found = { cfg, teleportEdges, verticalMarkers, groupOverrides };
    floors.set(level, found);
    return found;
  };

  /** The teleport end the route enters at: a single-point edge there carries the end's own fill state (a one-way entry is filled)
   *  and takes the customization of the group the end belongs to; no connector is drawn for it. */
  const teleportIcon = (step: WalkthroughStep, floor: FloorMarkers): { draw: (into: Container) => void } | null => {
    const real = floor.teleportEdges.find((e) => e.fromNode === step.nodeId || e.toNode === step.nodeId);
    if (!real) return null;
    const atFrom = real.fromNode === step.nodeId;
    const pos = atFrom ? real.from : real.to;
    if ((atFrom ? real.fromFloor : real.toFloor) !== undefined) return null;
    const entry: TeleportEdge = { from: pos, to: pos, oneWay: real.oneWay && atFrom, fromNode: step.nodeId, toNode: step.nodeId };
    const realGroup = buildTeleportGroups(floor.teleportEdges, settings.teleportMergeMode).find((g) => g.points.some(([x, y]) => x === pos[0] && y === pos[1]));
    const override = realGroup ? floor.groupOverrides[realGroup.key] : undefined;
    const entryGroup = buildTeleportGroups([entry], settings.teleportMergeMode)[0];
    return {
      draw: (into) => new TeleportRenderer(into).render({
        edges: [entry], lineStyle: teleportStyle, groupCustomization: settings.teleportGroupCustomization,
        groupOverrides: override && entryGroup ? { [entryGroup.key]: override } : {}, cfg: floor.cfg, waypoints: [],
        mergeTeleports: settings.teleportMergeMode,
      }),
    };
  };

  /** The departure marker of a vertical passage or elevator at the node the route leaves by. An elevator reaches several floors: its
   *  marker keeps only the floor this jump goes to, so the badge and the arrow are the ones of the needed floor. */
  const verticalIcon = (step: WalkthroughStep, floor: FloorMarkers): VerticalConnectionMarker | null => {
    const mine = floor.verticalMarkers.filter((m) => m.fromNode === step.nodeId && m.arrowFilled);
    const marker = mine.find((m) => (m.kind === "elevator") === (step.link === "elevator")) ?? mine[0];
    if (!marker) return null;
    const target = step.toNode === null ? undefined : resolveNodeLevel(step.toNode);
    if (marker.kind !== "elevator" || target === undefined) return marker;
    return { ...marker, targetFloorIndices: [target], direction: target > step.cell.level ? "up" : "down" };
  };

  return (step) => {
    if (step.angle !== null || !step.link) return null;
    const floor = floorMarkers(step.cell.level);
    if (!floor) return null;
    const root = new Container();
    if (step.link === "teleport_one_way" || step.link === "teleport_two_way") {
      const icon = teleportIcon(step, floor);
      if (!icon) return null;
      icon.draw(root);
    } else {
      const marker = verticalIcon(step, floor);
      if (!marker) return null;
      drawVertical(root, marker);
    }
    return root;
  };
}
