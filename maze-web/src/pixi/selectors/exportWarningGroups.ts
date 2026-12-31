import type { NodeDto, EdgeDto } from "../../wasm/types";
import type { FieldConfig } from "../../fieldConfig";
import type { VectorByWallsSettings, VectorByCorridorsSettings } from "../../store/storeTypes";
import type { WaypointOpeningMode } from "../../domain/waypointOpeningMode";
import {
  buildTeleportEdges, buildCorridorSegments, shortestCorridorFace, selectNodeLevelResolver,
  selectVerticalPassagePairSet, buildVerticalConnectionMarkers,
} from "../../domain/selectors/mazeSelectors";
import { withMarkerVisibility, isWaypointVisible } from "../../domain/selectors/mazeSelectors/markers";
import { endpointOuterFaces, floorCellSet } from "../../domain/selectors/mazeSelectors/waypointOpening";
import type { TeleportFloorContext } from "../../domain/selectors/mazeSelectors";
import type { TeleportEdge } from "../../domain/renderers/types";
import { chevronRowStep } from "../renderers/wallUtils";
import { computeElevatorBadgeLayout, elevatorBadgesOverlap, formatElevatorBadgeLabel } from "../renderers/elevatorBadgeLayout";
import { labelInkOverlaps } from "../textFit";
import { plainLabelFont } from "../../domain/renderers/fontChoice";
import { TILE_SIZE } from "../../domain/constants";
import { buildMarkerIndexEndpointResolver, buildTeleportLineStyle, buildVerticalConnectionStyle } from "../imageExport/exportStyleBuilders";
import { oneWayStopLineShape, stopLineOverlapsRoundedRect, type RoundedRectGeometry } from "../../domain/renderers/verticalConnectionGeometry";
import type { VerticalConnectionStyle } from "../../domain/renderers/types";
import { buildMarkerIndexLabels, markerIndexPlateFootprint } from "../../domain/selectors/mazeSelectors/markerIndex";
import type { TeleportGroup } from "../../domain/selectors/teleportGroups";
import { getProjectTeleportGroups } from "./projectTeleportGroups";
import { buildColorVisibility, visibleColor, unownedColor, type ColorVisibilityContext, type ColorVisibilityMaze } from "./colorFieldRegistry";
import type { ColorFieldKey } from "../colorFieldKeys";
import { withLazyResolvedGroupOverrides } from "../../store/teleportGroupLinks";
import { computeTeleportConnectorCoversOneWayWarning } from "./teleportOneWayCoverage";
import { computeTeleportConnectorWarnings } from "./teleportConnectorWarnings";
import { buildTeleportConnectorContext, type TeleportConnectorInput } from "./teleportConnectorContext";
import { collectTextFitEntries, pushTextOverflowWarnings } from "./exportTextFit";
import { textMetricsKey } from "../textFit";
import {
  pushContrastWarningEntries, pushContrastWarning, teleportConnectorEntries, splitContrastData, splitColorEntries, pushSplitPairwiseWarning,
  buildContrastFloorEnv, COMMON_CONTRAST_CHECKS, type ContrastFloorEnv,
} from "./exportContrastWarnings";
import {
  computeTeleportMarkerInvisibleWarning, computeTeleportMergedWithoutConnectorsWarning, computeTeleportGroupAmbiguousWarning,
  computeTeleportWaypointOverlapWarning, computeElevatorIndistinguishableWarning,
} from "./exportTeleportWarnings";
import { computeMarkerExtensionHitsCorridorWarning, computeTeleportMarkerOverlapsOneWayWarning } from "./exportCorridorWarnings";
import { markersLookAlikeWarningOf, projectMarkerLooks } from "./exportMarkerLookAlike";
import type { ExportWarning, ExportWarningId, WarningFloor } from "./exportWarnings";
import { computeNavigationData, corridorLineAnchors, type NavigationData } from "../imageExport/navigationData";
import { effectiveNavigation, navigationColorOf, navigationLabelFootprint, navigationShapeOf, type NavigationLabel, type NavigationObstacle } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { hasLowContrast } from "../colorContrast";
import { resolveScenarioNodeEvents, type ScenarioNodeEvent } from "../../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { computeScenarioConditionWarnings, computeScenarioWarnings, SCENARIO_CONDITION_WARNING_IDS, SCENARIO_WARNING_IDS, warningTarget, type ScenarioWarningInput, type WarningTarget } from "./exportScenarioWarnings";
import { corridorsOneWayObstacles, wallsDoorOneWayShifts, wallsOneWayObstacles } from "../imageExport/navigationObstacles";
import { cellsFillBounds, getCellCenter, nearestCellCoord } from "../../domain/tessellationGeometry";
import { placeFloorScenarioEvents } from "../imageExport/scenarioPassageData";
import { buildMazeWalls } from "../../domain/selectors/mazeSelectors";
import { inputMemo } from "./trackedMemo";
import { navigationManualKey } from "../colorFieldKeys";

/** The export warnings of one render mode as independent groups (GitHub issue #928). A group is a pure
 *  function of one floor's maze data (`WarningFloorEnv`) and of the settings fields it reads; it owns a fixed
 *  set of warning ids, and no id belongs to two groups. `exportWarnings.ts` caches each group per floor under
 *  `trackedMemo`, which records the settings fields the group actually reads — a group never lists its own
 *  dependencies, and a change to a field it does not read cannot recompute it. Rules for a group:
 *  - read settings only through the `settings` argument, maze data only through `env`;
 *  - never keep a settings sub-object in the result (the tracker rejects it);
 *  - emit only the ids it declares (a test checks), and add a new id to exactly one group. */
export interface WarningGroup<S extends AnySettings = AnySettings> {
  readonly name: string;
  readonly ids: readonly ExportWarningId[];
  readonly run: (env: WarningFloorEnv, settings: S) => ExportWarning[];
  /** Cache inputs of this group beyond the maze, the settings and `hasGlues`: per-floor options and state no settings field
   *  carries (a floor title, loaded fonts). Listing one the group reads is the group author's job; a test guards the known ones. */
  readonly hiddenInputs?: (env: WarningFloorEnv) => readonly unknown[];
}

export type AnySettings = VectorByWallsSettings | VectorByCorridorsSettings;
export type WarningMode = "walls" | "corridors";

export interface ScopedFloor {
  nodes: NodeDto[];
  edges: EdgeDto[];
  start: number | null;
  finish: number | null;
  unscopedNodes: NodeDto[];
  floorContext?: TeleportFloorContext;
}

export interface WarningEnvOptions {
  cfg: FieldConfig;
  /** Whether some floor has a glue (glue tab fields are hidden without one). */
  hasGlues: boolean;
  /** Whether a share mirrored onto a seam partner highlights the partner's node (off when a cut line separates the two). */
  highlightSeamMirrors: boolean;
  floorTitle?: string;
  /** The shortest corridor face of the whole project; defaults to this floor's own. */
  corridorFaceLimit?: () => number;
  /** Project-wide teleport groups the marker index numbers by; derived from the settings and `project` when omitted. */
  teleportGroups?: TeleportGroup[];
  project?: { nodes: NodeDto[]; edges: EdgeDto[]; floors: WarningFloor[]; start: number | null; finish: number | null };
  /** The scenario variables of the maze (GitHub issue #1157); omitted for a maze with none. */
  scenario?: ScenarioWarningInput;
}

/** Project-wide teleport groups the marker index numbers by (GitHub issue #871); empty when the
 *  index is off, so nothing is built needlessly. */
function projectGroupsForMarkerIndex(project: NonNullable<WarningEnvOptions["project"]>, cfg: FieldConfig, settings: AnySettings): TeleportGroup[] {
  if (!settings.markerIndex.enabled) return [];
  return getProjectTeleportGroups({
    nodes: project.nodes, edges: project.edges, cfg, floors: project.floors, avoidFieldExit: settings.teleportAvoidFieldExit,
    start: project.start, finish: project.finish, mergeTeleports: settings.teleportMergeMode,
  });
}

/** Values derived from a floor's scoped maze alone, kept while that scoped maze lives: an env is built per call, so without this a
 *  settings change that reruns one group (a navigation size, GitHub issue #1140) derives them again on every floor. */
const derivedByScoped = new WeakMap<ScopedFloor, Map<string, { inputs: readonly unknown[]; value: unknown }>>();

function derivedOf<T>(scoped: ScopedFloor, key: string, inputs: readonly unknown[], compute: () => T): T {
  let entries = derivedByScoped.get(scoped);
  if (!entries) derivedByScoped.set(scoped, entries = new Map());
  const cached = entries.get(key);
  if (cached && cached.inputs.length === inputs.length && cached.inputs.every((input, i) => Object.is(input, inputs[i]))) return cached.value as T;
  const value = compute();
  entries.set(key, { inputs, value });
  return value;
}

/** Everything a warning group needs about one floor that no settings field feeds. Cheap to create: the
 *  floor's scoped maze and every derived structure are computed on first read, so a floor whose groups
 *  all hit the cache costs nothing. */
export class WarningFloorEnv {
  private readonly memo = new Map<string, unknown>();

  constructor(
    readonly mode: WarningMode,
    private readonly load: () => ScopedFloor,
    private readonly options: WarningEnvOptions,
  ) {}

  private once<T>(key: string, compute: () => T): T {
    if (!this.memo.has(key)) this.memo.set(key, compute());
    return this.memo.get(key) as T;
  }

  get cfg(): FieldConfig { return this.options.cfg; }
  /** The whole project this floor belongs to, when the caller gave it. */
  get project(): WarningEnvOptions["project"] { return this.options.project; }
  get floorTitle(): string | undefined { return this.options.floorTitle; }
  get highlightSeamMirrors(): boolean { return this.options.highlightSeamMirrors; }
  get scoped(): ScopedFloor { return this.once("scoped", this.load); }
  get nodes(): NodeDto[] { return this.scoped.nodes; }
  get edges(): EdgeDto[] { return this.scoped.edges; }
  get start(): number | null { return this.scoped.start; }
  get finish(): number | null { return this.scoped.finish; }
  get unscopedNodes(): NodeDto[] { return this.scoped.unscopedNodes; }
  get unscopedEdges(): EdgeDto[] { return this.scoped.floorContext?.unscopedEdges ?? this.scoped.edges; }
  get activeFloorIndex(): number { return this.scoped.floorContext?.activeFloorIndex ?? this.scoped.nodes[0]?.level ?? 0; }
  get nodeById(): Map<number, NodeDto> { return this.once("nodeById", () => new Map(this.nodes.map((node) => [node.id, node]))); }
  get allNodes(): NodeDto[] { return this.once("allNodes", () => Array.from(this.nodeById.values())); }
  get resolveNodeLevel(): ReturnType<typeof selectNodeLevelResolver> {
    return this.once("resolveNodeLevel", () => this.scoped.floorContext?.resolveNodeLevel ?? selectNodeLevelResolver(this.unscopedNodes));
  }
  get teleportEdges(): TeleportEdge[] {
    return this.once("teleportEdges", () => derivedOf(this.scoped, "teleportEdges", [this.cfg], () => buildTeleportEdges(this.nodeById, this.edges, this.cfg, this.scoped.floorContext)));
  }
  /** The vertical passage markers of this floor, the ones the renderers draw. */
  verticalMarkers(replaceTwoFloorElevatorsWithStairs: boolean): ReturnType<typeof buildVerticalConnectionMarkers> {
    return derivedOf(this.scoped, "verticalMarkers", [this.cfg, replaceTwoFloorElevatorsWithStairs], () => buildVerticalConnectionMarkers(
      this.nodeById, this.edges, this.cfg, selectNodeLevelResolver(this.unscopedNodes), this.activeFloorIndex,
      selectVerticalPassagePairSet(this.unscopedEdges), this.unscopedEdges, replaceTwoFloorElevatorsWithStairs,
    ));
  }
  get corridorSegments(): ReturnType<typeof buildCorridorSegments> {
    return this.once("corridorSegments", () => buildCorridorSegments(this.nodes, this.edges, this.cfg));
  }
  get corridorFaceLimit(): number {
    return this.once("corridorFaceLimit", () => this.options.corridorFaceLimit?.() ?? shortestCorridorFace(this.corridorSegments));
  }
  get contrast(): ContrastFloorEnv {
    return this.once("contrast", () => buildContrastFloorEnv({
      nodes: this.nodes, edges: this.edges, teleportEdges: this.teleportEdges, allNodesForWarnings: this.unscopedNodes,
      allEdgesForWarnings: this.unscopedEdges, start: this.start, finish: this.finish, displayFloorIndex: this.activeFloorIndex, cfg: this.cfg,
    }));
  }
  /** Keys (`"x,y"`) of the split points drawn as a special shape; the groups apply `splitSpecialShapes` themselves. */
  /** The visibility context the color checks read through. A minimal floor array keeps project-wide
   *  visibility for the floor-label colors; the maze is the *unscoped* graph (a floor-scoped edge list
   *  can't tell a two-way passage from a one-way one — its reverse half lives on another floor). */
  colors(settings: AnySettings): ColorVisibilityContext {
    const maze = this.once<ColorVisibilityMaze>("visibilityMaze", () => {
      const count = this.scoped.floorContext?.floorCount ?? new Set(this.unscopedNodes.map((node) => node.level ?? 0)).size;
      const floors = Array.from({ length: count }, (_, i) => ({ id: String(i) })) as unknown as ColorVisibilityMaze["floors"];
      return { nodes: this.unscopedNodes, edges: this.unscopedEdges, floors, hasGlues: this.options.hasGlues, scenarioVariableCount: this.options.scenario?.scenario?.variables?.length ?? 0 };
    });
    return buildColorVisibility(maze, settings);
  }

  /** The node events of the scenario variables over the whole maze, resolved to nodes. */
  get scenarioNodeEvents(): ScenarioNodeEvent[] {
    const { scenario: input } = this.options;
    if (!input?.scenario) return NO_SCENARIO_EVENTS;
    return inputMemo("scenarioNodeEvents", [input.scenario, this.unscopedNodes, input.splitPoints], () => resolveScenarioNodeEvents(input.scenario, this.unscopedNodes, input.splitPoints));
  }

  /** The conditions of the basic passages of the scenario over the whole maze, resolved to nodes (GitHub issue #1173). */
  get scenarioPassageConditions(): ScenarioPassageCondition[] {
    const { scenario: input } = this.options;
    if (!input?.scenario) return NO_SCENARIO_CONDITIONS;
    return inputMemo("scenarioPassageConditions", [input.scenario, this.unscopedNodes, input.splitPoints], () => resolveScenarioPassageConditions(input.scenario, this.unscopedNodes, input.splitPoints));
  }

  projectTeleportGroups(settings: AnySettings): TeleportGroup[] {
    if (this.options.teleportGroups) return this.options.teleportGroups;
    return this.options.project ? projectGroupsForMarkerIndex(this.options.project, this.cfg, settings) : [];
  }
}

/** The events of a maze with no scenario variables: one shared list, so a group that keys its cache on it hits. */
const NO_SCENARIO_EVENTS: ScenarioNodeEvent[] = [];
const NO_SCENARIO_CONDITIONS: ScenarioPassageCondition[] = [];

import { resolveScenarioPassageConditions, type ScenarioPassageCondition } from "../../domain/selectors/mazeSelectors/scenarioPassageConditions";
import { conditionEventInput, doorOneWayClearances, layoutScenarioConditions, oneWaySidesOfSegments, wallsConditionLayoutInput, withoutConditionedOneWays, withoutConditionedOneWaySegments } from "../imageExport/scenarioConditionData";
import { buildScenarioDrawables, scenarioFootprintRadius } from "../imageExport/scenarioNodeEventData";

const maybe = (warning: ExportWarning | null): ExportWarning[] => (warning ? [warning] : []);

function collect(fill: (out: ExportWarning[]) => void): ExportWarning[] {
  const out: ExportWarning[] = [];
  fill(out);
  return out;
}

function group<S extends AnySettings = AnySettings>(
  name: string, ids: readonly ExportWarningId[], run: WarningGroup<S>["run"], hiddenInputs?: WarningGroup<S>["hiddenInputs"],
): WarningGroup<S> {
  return { name, ids, run, hiddenInputs };
}

/** Footprints of every marker-index plate on the displayed floor (body plus border), as the mode
 *  renderers place them — `[]` while `markerIndex` is off. Plate placement depends only on each
 *  endpoint marker's outer radius, never on its colors, so the teleport gap color and group
 *  customization are irrelevant here. */
function markerIndexPlates(env: WarningFloorEnv, settings: AnySettings, verticalStyle: VerticalConnectionStyle): RoundedRectGeometry[] {
  const index = settings.markerIndex;
  if (!index.enabled) return [];
  const resolveEndpointVisual = buildMarkerIndexEndpointResolver({
    teleportEdges: env.teleportEdges, teleportStyle: buildTeleportLineStyle(settings, 0), groupCustomization: false, mergeTeleports: settings.teleportMergeMode, groupOverrides: {}, verticalStyle,
  });
  const { labels } = buildMarkerIndexLabels(env.unscopedNodes, env.unscopedEdges, env.cfg, env.activeFloorIndex, index, resolveEndpointVisual, undefined, env.projectTeleportGroups(settings));
  return labels.map((label) => markerIndexPlateFootprint(label, index));
}

/** `marker_index_covers_stop_line` (GitHub issue #744): on the displayed floor, every one-way
 *  vertical passage marker whose stop line (wall tick) is overlapped by any marker-index plate —
 *  its body plus border, never its floor-colored gap ring, which is drawn under the markers. The
 *  plate body is drawn above the markers, so an overlap hides part of the stop line. Mirrors both
 *  mode renderers: markers from `buildVerticalConnectionMarkers`, plates from
 *  `markerIndexPlates`. Highlights the affected markers. */
function computeMarkerIndexStopLineWarning(
  env: WarningFloorEnv,
  settings: AnySettings,
  verticalStyle: VerticalConnectionStyle,
): ExportWarning | null {
  const index = settings.markerIndex;
  if (!index.enabled) return null;
  const markers = env.verticalMarkers(settings.replaceTwoFloorElevatorsWithStairs);
  const stopLines = markers.flatMap((marker) => {
    const shape = oneWayStopLineShape(marker, verticalStyle);
    return shape ? [{ node: marker.fromNode, shape }] : [];
  });
  if (stopLines.length === 0) return null;

  const plates = markerIndexPlates(env, settings, verticalStyle);
  const flagged = stopLines
    .filter(({ shape }) => plates.some((plate) => stopLineOverlapsRoundedRect(shape, plate)))
    .map(({ node }) => node);
  if (flagged.length === 0) return null;
  return { id: "marker_index_covers_stop_line", key: "marker_index_covers_stop_line", nodes: Array.from(new Set(flagged)), edges: [] };
}

/** Navigation markers (GitHub issue #1137) on the displayed floor: labels overlapping a marker of their own node (highlighted), a marking that
 *  runs out of distinct colors or shapes, and the label colors against their plate and the surface. Built by the function the renderers use. */
function computeNavigationWarnings(env: WarningFloorEnv, settings: AnySettings, verticalStyle: VerticalConnectionStyle): ExportWarning[] {
  const data = navigationDataOf(env, settings, verticalStyle);
  if (!data || data.labels.length === 0) return [];
  const out: ExportWarning[] = [];
  const nodes = data.labels.map((label) => label.nodeId);
  if (data.overlapNodes.length > 0) out.push({ id: "navigation_overlaps_markers", key: "navigation_overlaps_markers", nodes: data.overlapNodes, edges: [] });
  if (data.outOfSymbols) out.push({ id: "navigation_not_enough_distinct", key: "navigation_not_enough_distinct", nodes, edges: [] });
  pushManualPaletteWarnings(out, effectiveNavigation(settings.navigation), data);
  const colors = env.colors(settings);
  const color = (key: ColorFieldKey) => visibleColor(colors, key);
  pushContrastWarningEntries(out, "navigation_text_low_contrast", [{ foreground: color("navigationText"), background: color("navigationFill"), nodes }]);
  const surface = color(colors.mode === "walls" ? "tilesFloor" : "corridorFill");
  if (effectiveNavigation(settings.navigation).marking === "color") {
    // Every color of the marking, as drawn, against the surface (one warning per color, the nodes that carry it).
    const byColor = new Map<number, number[]>();
    for (const label of data.labels) if (label.color !== undefined) (byColor.get(label.color) ?? byColor.set(label.color, []).get(label.color)!).push(label.nodeId);
    pushContrastWarningEntries(out, "navigation_symbol_low_contrast", [...byColor].map(([value, ids]) => ({ foreground: unownedColor(value), background: surface, nodes: ids })));
  } else {
    pushContrastWarningEntries(out, "navigation_symbol_low_contrast", [{ foreground: color("navigationSymbol"), background: surface, nodes }]);
  }
  return out;
}

/** Manual palette (GitHub issue #1139): the picked colors of the indices in use must differ (`hasLowContrast`, the shared color
 *  similarity check) and the picked shapes must be pairwise different. Each warning highlights the nodes whose index clashes. */
function pushManualPaletteWarnings(out: ExportWarning[], style: ReturnType<typeof effectiveNavigation>, data: NavigationData): void {
  if (!(style.marking === "color" ? style.paletteMode === "manual" : style.marking === "symbol" && style.shapeLayout === "manual")) return;
  const used = [...new Set(data.labels.map((label) => label.index))].sort((a, b) => a - b);
  const clashing = new Set<number>();
  let first: [number, number] | undefined;
  const value = (index: number) => (style.marking === "color" ? navigationColorOf(style, index) : navigationShapeOf(style, index));
  for (let a = 0; a < used.length; a++) {
    for (let b = a + 1; b < used.length; b++) {
      const same = style.marking === "color"
        ? hasLowContrast(value(used[a]) as number, value(used[b]) as number)
        : value(used[a]) === value(used[b]);
      if (same) { clashing.add(used[a]); clashing.add(used[b]); first ??= [used[a], used[b]]; }
    }
  }
  if (!first) return;
  const nodes = data.labels.filter((label) => clashing.has(label.index)).map((label) => label.nodeId);
  if (style.marking !== "color") {
    out.push({ id: "navigation_manual_shapes_equal", key: "navigation_manual_shapes_equal", nodes, edges: [] });
    return;
  }
  // One warning for the palette; each clashing slot's picker shows it, like the split colors against each other.
  out.push({
    id: "navigation_manual_colors_low_contrast", key: "navigation_manual_colors_low_contrast", nodes, edges: [],
    colorValues: [value(first[0]) as number, value(first[1]) as number],
    colorFields: [navigationManualKey(first[0]), navigationManualKey(first[1])],
    fields: [...clashing].map(navigationManualKey),
  });
}

/** The navigation labels of the displayed floor, as the renderers build them; `null` while navigation is off. */
function navigationDataOf(env: WarningFloorEnv, settings: AnySettings, verticalStyle: VerticalConnectionStyle): NavigationData | null {
  if (settings.navigation.mode === "none") return null;
  const project = env.project;
  return computeNavigationData({
    nodes: project?.nodes ?? env.unscopedNodes, edges: project?.edges ?? env.unscopedEdges, floorNodeById: env.nodeById, cfg: env.cfg, settings,
    start: project ? project.start : env.start, finish: project ? project.finish : env.finish, floorStart: env.start, floorFinish: env.finish,
    floorEdges: env.edges, activeFloorIndex: env.activeFloorIndex, teleportEdges: env.teleportEdges, verticalStyle,
    verticalMarkers: env.verticalMarkers(settings.replaceTwoFloorElevatorsWithStairs),
  });
}

/** How many distinct indices the navigation of this floor's pass uses: the number of slots a manual palette shows (GitHub issue #1139). */
export function computeNavigationDistinct(env: WarningFloorEnv, settings: AnySettings): number {
  return navigationDataForSettings(env, settings)?.distinct ?? 0;
}

/** The navigation labels of this floor's pass as the renderer builds them (GitHub issue #1141: the walkthrough by marks reads their
 *  indices and looks); empty while navigation is off. */
export function computeNavigationLabels(env: WarningFloorEnv, settings: AnySettings): NavigationLabel[] {
  return navigationDataForSettings(env, settings)?.labels ?? [];
}

function navigationDataForSettings(env: WarningFloorEnv, settings: AnySettings): NavigationData | null {
  if (env.mode === "walls") {
    const resolved = withLazyResolvedGroupOverrides(settings as VectorByWallsSettings);
    return navigationDataOf(env, resolved, buildVerticalConnectionStyle(resolved, resolved.floorColor, resolved));
  }
  const resolved = withLazyResolvedGroupOverrides(settings as VectorByCorridorsSettings);
  return navigationDataOf(env, resolved, buildVerticalConnectionStyle(resolved, resolved.color));
}

const NAVIGATION_IDS: readonly ExportWarningId[] = [
  "navigation_overlaps_markers", "navigation_not_enough_distinct", "navigation_manual_colors_low_contrast", "navigation_manual_shapes_equal",
  "navigation_text_low_contrast", "navigation_symbol_low_contrast",
];

const wallsNavigation = group<VectorByWallsSettings>("navigation", NAVIGATION_IDS, (env, s) => {
  const resolved = withLazyResolvedGroupOverrides(s);
  return computeNavigationWarnings(env, resolved, buildVerticalConnectionStyle(resolved, resolved.floorColor, resolved));
});

const corridorsNavigation = group<VectorByCorridorsSettings>("navigation", NAVIGATION_IDS, (env, s) => {
  const resolved = withLazyResolvedGroupOverrides(s);
  return computeNavigationWarnings(env, resolved, buildVerticalConnectionStyle(resolved, resolved.color));
});

/** What the scenario groups share of one floor under one settings object: computed once, by the first group that asks (the walls, the laid-out plates, the placed events). */
const envScenarioCache = new WeakMap<WarningFloorEnv, WeakMap<object, Map<string, unknown>>>();
function sharedForEnv<T>(env: WarningFloorEnv, s: object, key: string, compute: () => T): T {
  let bySettings = envScenarioCache.get(env);
  if (!bySettings) envScenarioCache.set(env, bySettings = new WeakMap());
  let values = bySettings.get(s);
  if (!values) bySettings.set(s, values = new Map());
  if (!values.has(key)) values.set(key, compute());
  return values.get(key) as T;
}

const envWallEdges = (env: WarningFloorEnv, s: VectorByWallsSettings) => sharedForEnv(env, s, "walls", () => buildMazeWalls(env.nodes, env.edges, env.cfg));
/** Where the corridor line passes through each node's cell, as the corridors renderer reads it (contour style, join not miter); undefined elsewhere. */
const envLineAnchors = (env: WarningFloorEnv, s: AnySettings): Map<number, { x: number; y: number }> | undefined => sharedForEnv(env, s, "lineAnchors", () => {
  const c = s as VectorByCorridorsSettings;
  if (env.mode !== "corridors" || c.renderStyle !== "contour" || c.join === "miter") return undefined;
  return corridorLineAnchors(env.nodeById.values(), env.corridorSegments, env.cfg, Math.min(c.thickness, env.corridorFaceLimit), c.junctionRadius);
});
const envConditionPlates = (env: WarningFloorEnv, s: AnySettings) => sharedForEnv(env, s, "plates", () => (
  layoutScenarioConditions({
    conditions: env.scenarioPassageConditions, nodeById: env.nodeById, cfg: env.cfg, settings: s,
    ...(env.mode === "walls"
      ? wallsConditionLayoutInput(envWallEdges(env, s as VectorByWallsSettings))
      : { oneWaySides: oneWaySidesOfSegments(env.corridorSegments, env.nodeById), corridorWidth: Math.min((s as VectorByCorridorsSettings).thickness, env.corridorFaceLimit), lineAnchors: envLineAnchors(env, s) }),
  })
));
/** The one-way indicators of the floor that are drawn: a conditioned one-way passage draws none (its direction arrows stand for it). */
const envOneWayObstacles = (env: WarningFloorEnv, s: AnySettings): NavigationObstacle[] => {
  const plates = envConditionPlates(env, s);
  return env.mode === "walls"
    ? wallsOneWayObstacles(withoutConditionedOneWays(envWallEdges(env, s as VectorByWallsSettings), plates, wallsDoorOneWayShifts(plates, s as VectorByWallsSettings)), env.cfg, s as VectorByWallsSettings)
    : corridorsOneWayObstacles(withoutConditionedOneWaySegments(env.corridorSegments, plates), s as VectorByCorridorsSettings, doorOneWayClearances(plates, s.scenarioConditions.doorThickness, true));
};

/** The scenario events of the floor placed as the renderer places them: the passage condition plates laid out first, the events keeping clear of them. */
function placeEnvScenarioEvents(env: WarningFloorEnv, s: AnySettings): ReturnType<typeof placeFloorScenarioEvents> {
  return sharedForEnv(env, s, "events", () => computeEnvScenarioEvents(env, s));
}

function computeEnvScenarioEvents(env: WarningFloorEnv, s: AnySettings): ReturnType<typeof placeFloorScenarioEvents> {
  const plates = envConditionPlates(env, s);
  const events = env.scenarioNodeEvents;
  const verticalMarkers = env.verticalMarkers(s.replaceTwoFloorElevatorsWithStairs);
  // As in the corridors renderer: a node event sits where its corridor passes through the cell, unless the node hosts another marker.
  let nodeAnchors: Map<number, { x: number; y: number }> | undefined;
  const anchors = events.some((event) => event.fromNode === undefined) ? envLineAnchors(env, s) : undefined;
  if (anchors) {
    const hosts = new Set<number>([env.start, env.finish, ...env.teleportEdges.flatMap((edge) => [edge.fromNode, edge.toNode]), ...verticalMarkers.map((marker) => marker.fromNode)].filter((id): id is number => id != null));
    nodeAnchors = new Map([...anchors].filter(([id]) => !hosts.has(id)));
  }
  return placeFloorScenarioEvents({
    nodeAnchors,
    navigationLabels: s.scenarioNodeEvents.passage.calloutMode !== "never" && events.some((event) => event.fromNode !== undefined) ? computeNavigationLabels(env, s) : undefined,
    events, nodeById: env.nodeById, edges: env.edges, cfg: env.cfg, fieldCells: env.nodes.map((node): [number, number] => [node.x, node.y]), endpointNodes: [env.start, env.finish],
    teleportEdges: env.teleportEdges, verticalMarkers, oneWayObstacles: envOneWayObstacles(env, s), settings: s, ...conditionEventInput(plates),
  });
}

/** Scenario variable event markers (GitHub issue #1157). The events belong to the whole maze, so the maze's scenario is a hidden input of the group. */
const scenarioEventsGroup = group("scenarioNodeEvents", SCENARIO_WARNING_IDS, (env, s) => {
  const events = env.scenarioNodeEvents;
  if (events.length === 0) return [];
  // The passage events are placed as the renderer places them (GitHub issue #1159): a marker in a callout cell is highlighted by that cell, one on the side by the side.
  const { placements } = placeEnvScenarioEvents(env, s);
  const calloutTargets = new Map<ScenarioNodeEvent, WarningTarget>();
  for (const placement of placements) {
    if (!placement.anchor) continue;
    const [x, y] = nearestCellCoord(placement.pos[0], placement.pos[1], env.cfg);
    calloutTargets.set(placement.event, { nodes: env.nodes.filter((node) => node.x === x && node.y === y).map((node) => node.id), edges: [] });
  }
  const out = computeScenarioWarnings(events, new Set(env.nodeById.keys()), s, env.colors(s), (event) => calloutTargets.get(event) ?? warningTarget(event));
  // A callout wanted for a passage event but no cell available for it (GitHub issue #1159): judged on the same placement the renderer draws.
  const stuck = placements.filter((placement) => placement.noFreeCell);
  if (stuck.length > 0) out.push({ id: "scenario_callout_no_available_cell", key: "scenario_callout_no_available_cell", nodes: [], edges: stuck.map((placement): [number, number] => [placement.event.fromNode!, placement.event.nodeId]) });
  return out;
}, (env) => [env.scenarioNodeEvents]);

/** Passage conditions (GitHub issue #1173): the plates are laid out as the renderer lays them out and judged against what lies near. */
const scenarioConditionsGroup = group("scenarioConditions", SCENARIO_CONDITION_WARNING_IDS, (env, s) => {
  const conditions = env.scenarioPassageConditions;
  if (conditions.length === 0) return [];
  const drawables = envConditionPlates(env, s);
  // A one-way passage with a condition draws no indicator.
  const obstacles: NavigationObstacle[] = [...envOneWayObstacles(env, s)];
  // Edge labels with adaptive positioning move off the plates themselves, so only the other labels are judged.
  if (s.navigation.mode !== "none" && !(s.navigation.mode === "edge" && s.navigation.positioning === "adaptive")) {
    const { w, h } = navigationLabelFootprint(s.navigation);
    obstacles.push(...computeNavigationLabels(env, s).map((label): NavigationObstacle => ({ x: label.pos[0], y: label.pos[1], r: Math.max(w, h) / 2 })));
  }
  const point = (pos: readonly [number, number], r: number): NavigationObstacle => ({ x: pos[0], y: pos[1], r });
  for (const edge of env.teleportEdges) obstacles.push(point(edge.from, s.teleportMarker.size / 2), point(edge.to, s.teleportMarker.size / 2));
  for (const marker of env.verticalMarkers(s.replaceTwoFloorElevatorsWithStairs)) obstacles.push(point(marker.pos, s.verticalSize / 2));
  for (const id of [env.start, env.finish]) {
    const node = id == null ? undefined : env.nodeById.get(id);
    if (node) obstacles.push({ ...getCellCenter(node.x, node.y, env.cfg), r: Math.max(s.startMarker.size, s.finishMarker.size) / 2 });
  }
  // The event markers (node events and passage events, in a callout cell or on the side), as placed with the plates kept clear of.
  const { markers } = placeEnvScenarioEvents(env, s);
  buildScenarioDrawables(markers, s).forEach((drawable, i) => obstacles.push(point(markers[i].pos, scenarioFootprintRadius(drawable))));
  return computeScenarioConditionWarnings(drawables, obstacles, s, env.colors(s));
}, (env) => [env.scenarioPassageConditions, env.scenarioNodeEvents]);

// --- Groups shared by both modes ---

const teleportMarkerInvisible = group("teleportMarkerInvisible", ["teleport_marker_invisible"], (env, s) => (
  maybe(computeTeleportMarkerInvisibleWarning(env.teleportEdges, s))
));

const teleportMergedWithoutConnectors = group("teleportMergedWithoutConnectors", ["teleport_merged_without_connectors"], (env, s) => (
  maybe(computeTeleportMergedWithoutConnectorsWarning(env.teleportEdges, s))
));

const teleportGroupAmbiguous = group("teleportGroupAmbiguous", ["teleport_group_ambiguous"], (env, s) => (
  maybe(computeTeleportGroupAmbiguousWarning(env.teleportEdges, withLazyResolvedGroupOverrides(s)))
));

function waypointExtent(marker: VectorByWallsSettings["startMarker"]): { size: number; borderWidth: number } {
  const { size, borderWidth } = withMarkerVisibility(marker);
  return { size, borderWidth };
}

const teleportWaypointOverlap = group("teleportWaypointOverlap", ["teleport_waypoint_overlap"], (env, s) => (
  maybe(computeTeleportWaypointOverlapWarning(
    env.teleportEdges, withLazyResolvedGroupOverrides(s),
    { id: env.start, ...waypointExtent(s.startMarker) },
    { id: env.finish, ...waypointExtent(s.finishMarker) },
    env.allNodes, env.cfg, env.edges,
  ))
));

/** Whether `node`'s external passage (GitHub issue #330) is switched on and has an outer wall to work on, i.e. it is drawn. */
function openingDrawn(env: { nodes: readonly { x: number; y: number }[]; nodeById: ReadonlyMap<number, { x: number; y: number }>; cfg: FieldConfig }, node: number | null, opening: { mode: WaypointOpeningMode } | undefined): boolean {
  const cell = node === null ? undefined : env.nodeById.get(node);
  if (!opening || opening.mode === "none" || !cell) return false;
  return endpointOuterFaces(cell, floorCellSet(env.nodes), env.cfg).length > 0;
}

/** `start_invisible` / `finish_invisible` (GitHub issue #963): a start/finish with neither a visible marker nor a caption.
 *  A drawn external passage (GitHub issue #330, "Vector by walls" only) makes the endpoint visible. */
const waypointInvisible = group("waypointInvisible", ["start_invisible", "finish_invisible"], (env, s) => {
  const out: ExportWarning[] = [];
  const check = (id: "start_invisible" | "finish_invisible", node: number | null, marker: AnySettings["startMarker"], opening: { mode: WaypointOpeningMode } | undefined) => {
    if (node === null || !env.nodeById.has(node) || isWaypointVisible(marker) || openingDrawn(env, node, opening)) return;
    out.push({ id, key: id, nodes: [node], edges: [] });
  };
  check("start_invisible", env.start, s.startMarker, "startOpening" in s ? s.startOpening : undefined);
  check("finish_invisible", env.finish, s.finishMarker, "finishOpening" in s ? s.finishOpening : undefined);
  return out;
});

/** `start_opening_no_outer_wall` / `finish_opening_no_outer_wall` (GitHub issue #330): an external passage is on but the endpoint's cell has no outer wall. */
const wallsWaypointOpening = group<VectorByWallsSettings>("waypointOpeningNoOuterWall", ["start_opening_no_outer_wall", "finish_opening_no_outer_wall"], (env, s) => {
  const out: ExportWarning[] = [];
  const check = (id: "start_opening_no_outer_wall" | "finish_opening_no_outer_wall", node: number | null, opening: { mode: WaypointOpeningMode }) => {
    if (node === null || !env.nodeById.has(node) || opening.mode === "none" || openingDrawn(env, node, opening)) return;
    out.push({ id, key: id, nodes: [node], edges: [] });
  };
  check("start_opening_no_outer_wall", env.start, s.startOpening);
  check("finish_opening_no_outer_wall", env.finish, s.finishOpening);
  return out;
});

/** `floor_hidden_gaps_simulated`: "Show floor" is off while "Simulate gaps" is on. */
const wallsFloorHiddenGaps = group<VectorByWallsSettings>("floorHiddenGapsSimulated", ["floor_hidden_gaps_simulated"], (_env, s) => (
  !s.showFloor && s.simulateGaps ? [{ id: "floor_hidden_gaps_simulated", key: "floor_hidden_gaps_simulated", nodes: [], edges: [] }] : []
));

/** `backdrop_covered_by_floor`: a backdrop is chosen and shown floor cells fill the frame the picture is drawn over, so it is hidden entirely. */
const wallsBackdropCovered = group<VectorByWallsSettings>("backdropCoveredByFloor", ["backdrop_covered_by_floor"], (env, s) => (
  s.backdropUrl !== "" && s.showFloor && cellsFillBounds(env.nodes.map((node): [number, number] => [node.x, node.y]), env.cfg)
    ? [{ id: "backdrop_covered_by_floor", key: "backdrop_covered_by_floor", nodes: [], edges: [] }]
    : []
));

/** `markers_look_alike` (GitHub issue #959): markers of different kinds on the floor that render the same. */
const markersLookAlike = group("markersLookAlike", ["markers_look_alike"], (env, s) => {
  // Markers of every floor are compared with one another, so the warning is computed once, on the first floor, and only where the
  // whole project is known (the across-floors entry points; the single-floor ones have nothing to compare against).
  const project = env.project;
  return project && env.activeFloorIndex === 0 ? maybe(markersLookAlikeWarningOf(projectMarkerLooks(s, project, env.cfg))) : [];
});

const contrastGroups = COMMON_CONTRAST_CHECKS.map(({ name, ids, check }) => (
  group(`contrast.${name}`, ids, (env, s) => collect((out) => check(out, env.contrast, env.colors(s))))
));

export const TEXT_OVERFLOW_GROUP = "textOverflow";

const textOverflow = group(
  TEXT_OVERFLOW_GROUP,
  ["marker_text_overflow", "elevator_badge_text_overflow", "marker_index_text_overflow", "teleport_badge_text_overflow", "floor_label_text_overflow", "navigation_text_overflow"],
  (env, s) => collect((out) => pushTextOverflowWarnings(out, collectTextFitEntries(
    env.nodeById, env.edges, env.cfg, env.teleportEdges, s, env.start, env.finish, env.resolveNodeLevel,
    env.activeFloorIndex, { nodes: env.unscopedNodes, edges: env.unscopedEdges }, env.floorTitle, env.projectTeleportGroups(s),
  ))),
  // The floor label shows the floor's title; overflow is judged against the loaded bitmap font, which no settings field feeds.
  (env) => [env.floorTitle, textMetricsKey()],
);

const elevatorIndistinguishable = group("elevatorIndistinguishable", ["elevator_indistinguishable"], (env, s) => (
  maybe(computeElevatorIndistinguishableWarning(env.nodes, env.edges, s.markerIndex.enabled && s.markerIndex.coverage.elevator, s.elevatorBadges.enabled))
));

// --- "Vector by walls" ---

/** Name of the group of the connector geometry warnings in both modes (`computeTeleportConnectorWarningsAcrossFloors` picks it). */
export const TELEPORT_CONNECTORS_GROUP = "teleportConnectors";
/** Warnings about the drawn teleport connectors (GitHub issue #862, #945): one group, so the connectors are laid out and routed once. */
const TELEPORT_CONNECTOR_IDS: readonly ExportWarningId[] = [
  "teleport_connector_covers_one_way", "teleport_connectors_overlap", "teleport_connector_endpoint_detached", "teleport_connector_leaves_field",
  "teleport_connector_crosses_marker", "teleport_connector_arrow_sticks_out", "teleport_connector_too_short_for_arrow", "teleport_connector_covers_arrow", "teleport_connector_degenerate",
];
function connectorWarnings(input: TeleportConnectorInput): ExportWarning[] {
  if (input.settings.teleportConnectorStyle === "none" || input.teleportEdges.length === 0) return [];
  const context = buildTeleportConnectorContext(input);
  return [...maybe(computeTeleportConnectorCoversOneWayWarning(input, context)), ...computeTeleportConnectorWarnings(input, context)];
}

const wallsTeleportConnectors = group<VectorByWallsSettings>(TELEPORT_CONNECTORS_GROUP, TELEPORT_CONNECTOR_IDS, (env, s) => (
  connectorWarnings({
    mode: "walls", settings: withLazyResolvedGroupOverrides(s), nodes: env.nodes, edges: env.edges, cfg: env.cfg, start: env.start, finish: env.finish,
    teleportEdges: env.teleportEdges, unscopedNodes: env.unscopedNodes, unscopedEdges: env.unscopedEdges, activeFloorIndex: env.activeFloorIndex,
  })
));

const wallsTeleportConnectorContrast = group<VectorByWallsSettings>(
  "teleportConnectorContrast", ["teleport_connector_low_contrast_floor", "teleport_connector_low_contrast_wall"],
  (env, s) => collect((out) => {
    if (env.teleportEdges.length === 0) return;
    const ctx = env.colors(s);
    pushContrastWarningEntries(out, "teleport_connector_low_contrast_floor", teleportConnectorEntries(env.teleportEdges, ctx, visibleColor(ctx, "tilesFloor")));
    if (s.teleportConnectorGapWidth === 0) {
      pushContrastWarningEntries(out, "teleport_connector_low_contrast_wall", teleportConnectorEntries(env.teleportEdges, ctx, visibleColor(ctx, "tilesWall")));
    }
  }),
);

const wallsSplitContrast = group<VectorByWallsSettings>(
  "splitContrast", ["split_low_contrast_floor", "split_colors_low_contrast_each_other"],
  (env, s) => collect((out) => {
    const ctx = env.colors(s);
    const split = splitContrastData(env.nodes, env.edges, env.cfg, ctx, env.highlightSeamMirrors);
    pushContrastWarningEntries(out, "split_low_contrast_floor", splitColorEntries(split, visibleColor(ctx, "tilesFloor")));
    pushSplitPairwiseWarning(out, split);
  }),
  (env) => [env.highlightSeamMirrors],
);

/** Split points recognized as a dedicated "special shape" (bridge/diagonal, `SplitSpecialShapeKind`)
 *  — only these draw noticeably different geometry from a generic split point, and only when
 *  `splitSpecialShapes` is actually on (off, every split point draws the plain per-node reading,
 *  which a waypoint/teleport endpoint handles fine — see GitHub issue #298 follow-up). A start/finish,
 *  teleport endpoint or vertical marker landing there can visually collide with that geometry. */
/** `true` when the unjoined ends of a circular run are closer than its ordinary neighbours. Center
 * distance is sufficient because all elevator badges in a run have the same radius. */
function elevatorBadgeEndGapTooSmall(positions: readonly { x: number; y: number }[]): boolean {
  if (positions.length < 2) return false;
  const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const ordinaryGap = Math.min(...positions.slice(1).map((position, i) => distance(positions[i], position)));
  return distance(positions[0], positions.at(-1)!) < ordinaryGap - 1e-6;
}

/** `elevator_badges_overlap` / `elevator_badges_merged_end_gap_too_small` /
 * `elevator_badges_gap_falls_back_to_even_distribution` / `elevator_badges_too_many`: an Elevator marker's own floor-number
 *  badge ring either visually overlaps itself, or has more floors on one side than that side's
 *  single row can hold (GitHub issue #430, #430 follow-ups). Slots under a marker-index plate are
 *  unavailable (GitHub issue #964), exactly as the renderers lay badges out, so a plate shrinks a
 *  side's capacity instead of hiding a badge. One warning total per id, covering
 *  every affected marker. The warning is scoped to the floor on which its marker is rendered;
 *  aggregation derives that floor from the flagged node rather than listing every destination
 *  floor the elevator reaches. Mirrors `VerticalConnectionRenderer.drawElevatorBadges`'s own
 *  `markerRadius`/`badgeRadius` computation. */
const wallsElevatorBadges = group<VectorByWallsSettings>(
  "elevatorBadges", ["elevator_badges_overlap", "elevator_badges_merged_labels_overlap", "elevator_badges_merged_end_gap_too_small", "elevator_badges_gap_falls_back_to_even_distribution", "elevator_badges_too_many"],
  (env, s) => collect((out) => {
    if (!s.elevatorBadges.enabled) return;
    const verticalPairs = selectVerticalPassagePairSet(env.edges);
    const markers = buildVerticalConnectionMarkers(env.nodeById, env.edges, env.cfg, env.resolveNodeLevel, 0, verticalPairs, env.edges);
    const resolved = withLazyResolvedGroupOverrides(s);
    const obstacles = markerIndexPlates(env, resolved, buildVerticalConnectionStyle(resolved, resolved.floorColor, resolved));
    const markerRadius = s.elevatorMarker.size / 2;
    const badgeRadius = s.elevatorBadges.size / 2 + s.elevatorBadges.borderWidth;
    const overlappingNodeIds: number[] = [];
    const overlappingTargets: { nodeId: number; targetFloorIndex: number }[] = [];
    const mergedLabelNodeIds: number[] = [];
    const mergedLabelTargets: { nodeId: number; targetFloorIndex: number }[] = [];
    const tightEndGapNodeIds: number[] = [];
    const tightEndGapTargets: { nodeId: number; targetFloorIndex: number }[] = [];
    const fallbackNodeIds: number[] = [];
    const fallbackTargets: { nodeId: number; targetFloorIndex: number }[] = [];
    const tooManyNodeIds: number[] = [];
    const tooManyTargets: { nodeId: number; targetFloorIndex: number }[] = [];
    for (const marker of markers) {
      if (marker.kind !== "elevator" || !marker.targetFloorIndices || marker.targetFloorIndices.length < 2) continue;
      const count = marker.targetFloorIndices.length;
      const { positions, overflow, usedEvenDistributionFallback } = computeElevatorBadgeLayout({
        cx: marker.pos[0], cy: marker.pos[1], markerRadius, count, radius: badgeRadius,
        distance: s.elevatorBadges.distance, gap: s.elevatorBadges.gap, placement: s.elevatorBadges.placement,
        evenDistribution: s.elevatorBadges.evenDistribution, obstacles, startAngle: s.elevatorBadges.startAngle,
      });
      // Merged bands replace the individual bodies. Their only independently colliding content is
      // the floor label, so report its glyph ink under a distinct warning.
      const merged = (s.elevatorBadges.backing ?? "individual") !== "individual";
      const overlaps = merged
        ? positions.some((position, i) => {
          return positions.slice(i + 1).some((other, j) => {
            return labelInkOverlaps(
              { text: formatElevatorBadgeLabel(marker.targetFloorIndices![i], s.elevatorBadges.labelType), font: plainLabelFont(s.elevatorBadges.textFont), fontSize: s.elevatorBadges.textSize, x: position.x, y: position.y },
              { text: formatElevatorBadgeLabel(marker.targetFloorIndices![i + j + 1], s.elevatorBadges.labelType), font: plainLabelFont(s.elevatorBadges.textFont), fontSize: s.elevatorBadges.textSize, x: other.x, y: other.y },
            );
          });
        })
        : elevatorBadgesOverlap(positions, badgeRadius);
      if (overlaps) {
        const nodes = merged ? mergedLabelNodeIds : overlappingNodeIds;
        const targets = merged ? mergedLabelTargets : overlappingTargets;
        nodes.push(marker.fromNode);
        targets.push({ nodeId: marker.fromNode, targetFloorIndex: env.resolveNodeLevel(marker.fromNode) ?? 0 });
      }
      if (
        (s.elevatorBadges.backing ?? "individual") !== "individual"
        && s.elevatorBadges.placement === "full_circle"
        && !s.elevatorBadges.evenDistribution
        && elevatorBadgeEndGapTooSmall(positions)
      ) {
        tightEndGapNodeIds.push(marker.fromNode);
        tightEndGapTargets.push({ nodeId: marker.fromNode, targetFloorIndex: env.resolveNodeLevel(marker.fromNode) ?? 0 });
      }
      if (usedEvenDistributionFallback) {
        fallbackNodeIds.push(marker.fromNode);
        fallbackTargets.push({ nodeId: marker.fromNode, targetFloorIndex: env.resolveNodeLevel(marker.fromNode) ?? 0 });
      }
      if (overflow) {
        tooManyNodeIds.push(marker.fromNode);
        tooManyTargets.push({ nodeId: marker.fromNode, targetFloorIndex: env.resolveNodeLevel(marker.fromNode) ?? 0 });
      }
    }
    if (overlappingNodeIds.length > 0) {
      out.push({ id: "elevator_badges_overlap", key: "elevator_badges_overlap", nodes: overlappingNodeIds, edges: [], crossFloorTargets: overlappingTargets });
    }
    if (mergedLabelNodeIds.length > 0) {
      out.push({ id: "elevator_badges_merged_labels_overlap", key: "elevator_badges_merged_labels_overlap", nodes: mergedLabelNodeIds, edges: [], crossFloorTargets: mergedLabelTargets });
    }
    if (tightEndGapNodeIds.length > 0) {
      out.push({ id: "elevator_badges_merged_end_gap_too_small", key: "elevator_badges_merged_end_gap_too_small", nodes: tightEndGapNodeIds, edges: [], crossFloorTargets: tightEndGapTargets });
    }
    if (fallbackNodeIds.length > 0) {
      out.push({ id: "elevator_badges_gap_falls_back_to_even_distribution", key: "elevator_badges_gap_falls_back_to_even_distribution", nodes: fallbackNodeIds, edges: [], crossFloorTargets: fallbackTargets });
    }
    if (tooManyNodeIds.length > 0) {
      out.push({ id: "elevator_badges_too_many", key: "elevator_badges_too_many", nodes: tooManyNodeIds, edges: [], crossFloorTargets: tooManyTargets });
    }
  }),
);

const wallsMarkerIndexStopLine = group<VectorByWallsSettings>("markerIndexStopLine", ["marker_index_covers_stop_line"], (env, s) => {
  const resolved = withLazyResolvedGroupOverrides(s);
  return maybe(computeMarkerIndexStopLineWarning(env, resolved, buildVerticalConnectionStyle(resolved, resolved.floorColor, resolved)));
});

/** Every warning group of "Vector by walls", in the order their warnings are listed. */
export const WALLS_WARNING_GROUPS: readonly WarningGroup<VectorByWallsSettings>[] = [
  teleportMarkerInvisible, teleportMergedWithoutConnectors, teleportGroupAmbiguous, teleportWaypointOverlap, markersLookAlike, waypointInvisible, wallsWaypointOpening, wallsFloorHiddenGaps, wallsBackdropCovered, wallsTeleportConnectors,
  ...contrastGroups,
  wallsTeleportConnectorContrast, wallsSplitContrast, wallsElevatorBadges,
  textOverflow, wallsMarkerIndexStopLine, elevatorIndistinguishable, wallsNavigation, scenarioEventsGroup, scenarioConditionsGroup,
];

// --- "Vector by corridors" ---

const corridorsTeleportConnectors = group<VectorByCorridorsSettings>(TELEPORT_CONNECTORS_GROUP, TELEPORT_CONNECTOR_IDS, (env, s) => (
  connectorWarnings({
    mode: "corridors", settings: withLazyResolvedGroupOverrides(s), nodes: env.nodes, edges: env.edges, cfg: env.cfg, start: env.start, finish: env.finish,
    teleportEdges: env.teleportEdges, unscopedNodes: env.unscopedNodes, unscopedEdges: env.unscopedEdges, activeFloorIndex: env.activeFloorIndex,
  })
));

const corridorsMarkerExtension = group<VectorByCorridorsSettings>("markerExtensionHitsCorridor", ["marker_extension_hits_corridor"], (env, s) => {
  if (s.markerWidenPadding <= 0) return [];
  return maybe(computeMarkerExtensionHitsCorridorWarning(env.corridorSegments, env.corridorFaceLimit, env.nodeById, env.cfg, env.edges, s, env.start, env.finish));
});

const corridorsTeleportOverlapsOneWay = group<VectorByCorridorsSettings>("teleportMarkerOverlapsOneWay", ["teleport_marker_overlaps_one_way"], (env, s) => (
  // A marker with no size and no border draws nothing, so it hides nothing.
  s.teleportMarker.size + s.teleportMarker.borderWidth <= 0 ? [] : maybe(computeTeleportMarkerOverlapsOneWayWarning(env.corridorSegments, env.teleportEdges, env.cfg))
));

const corridorsCorridorColors = group<VectorByCorridorsSettings>(
  "corridorContrast", ["corridor_low_contrast_background", "one_way_low_contrast_corridor"],
  (env, s) => collect((out) => {
    const segments = env.corridorSegments;
    const ctx = env.colors(s);
    if (segments.length > 0) {
      pushContrastWarning(out, "corridor_low_contrast_background", [[visibleColor(ctx, "corridorFill"), visibleColor(ctx, "bgFill")]]);
    }
    const oneWay = segments.filter((segment) => segment.oneWayDir);
    if (oneWay.length > 0) {
      pushContrastWarning(
        out,
        "one_way_low_contrast_corridor",
        [[visibleColor(ctx, "oneWaysMarker"), visibleColor(ctx, "corridorFill")]],
        oneWay.flatMap((segment) => [segment.fromNode, segment.toNode]),
        oneWay.map((segment) => [segment.fromNode, segment.toNode]),
      );
    }
  }),
);

const corridorsTeleportConnectorContrast = group<VectorByCorridorsSettings>(
  "teleportConnectorContrast", ["teleport_connector_low_contrast_corridor", "teleport_connector_low_contrast_background"],
  (env, s) => collect((out) => {
    if (env.teleportEdges.length === 0) return;
    const ctx = env.colors(s);
    pushContrastWarningEntries(out, "teleport_connector_low_contrast_corridor", teleportConnectorEntries(env.teleportEdges, ctx, visibleColor(ctx, "corridorFill")));
    if (s.teleportConnectorGapWidth === 0) {
      pushContrastWarningEntries(out, "teleport_connector_low_contrast_background", teleportConnectorEntries(env.teleportEdges, ctx, visibleColor(ctx, "bgFill")));
    }
  }),
);

const corridorsSplitContrast = group<VectorByCorridorsSettings>(
  "splitContrast", ["split_low_contrast_corridor", "split_low_contrast_background", "split_colors_low_contrast_each_other"],
  (env, s) => collect((out) => {
    const ctx = env.colors(s);
    const split = splitContrastData(env.nodes, env.edges, env.cfg, ctx, env.highlightSeamMirrors);
    pushContrastWarningEntries(out, "split_low_contrast_corridor", splitColorEntries(split, visibleColor(ctx, "corridorFill")));
    pushContrastWarningEntries(out, "split_low_contrast_background", splitColorEntries(split, visibleColor(ctx, "bgFill")));
    pushSplitPairwiseWarning(out, split);
  }),
  (env) => [env.highlightSeamMirrors],
);

const corridorsSplitGapMayShrink = group<VectorByCorridorsSettings>("splitGapMayShrink", ["split_gap_may_shrink"], (_env, s) => (
  s.thickness + 2 * s.splitGapWidth > 40 ? [{ id: "split_gap_may_shrink", key: "split_gap_may_shrink", nodes: [], edges: [] }] : []
));

/** `one_way_arrows_overflow_corridor`: the chevron row's own full visible extent exceeds a
 *  cell's own size along the corridor, or its width (oneWayWidth * thickness) exceeds the
 *  corridor's own thickness — GitHub issue #312, gap-accounts-for-thickness follow-up. Mirrors
 *  `VectorByCorridorsRenderer`'s own `oneWayLengthPx` (`oneWayLength` is a multiplier of the
 *  chevron's own full opening width, not an absolute pixel size) and `drawOneWayChevronRow`'s own
 *  `chevronRowStep` spacing exactly: `(count-1)` steps between chevron centers, plus the trailing
 *  chevron's own `length + thickness` overhang past its center. Checked once against the settings
 *  (every one-way passage draws the exact same row geometry), then applied via
 *  `buildCorridorSegments`' own `oneWayDir` — the same segments this mode's renderer actually draws
 *  a chevron row for (geometric neighbors, split points already excluded). */
const corridorsOneWayOverflow = group<VectorByCorridorsSettings>("oneWayArrowsOverflow", ["one_way_arrows_overflow_corridor"], (env, s) => {
  const oneWayFullWidth = s.oneWayWidth * s.thickness;
  const oneWayLengthPx = s.oneWayLength * oneWayFullWidth;
  const rowStep = chevronRowStep(oneWayLengthPx, s.oneWayGap, s.oneWayThickness);
  const rowLength = (s.oneWayCount - 1) * rowStep + oneWayLengthPx + s.oneWayThickness;
  if (!(rowLength > TILE_SIZE || s.oneWayWidth > 1)) return [];
  const oneWaySegments = env.corridorSegments.filter((seg) => seg.oneWayDir);
  if (oneWaySegments.length === 0) return [];
  const flaggedNodeIds = new Set<number>();
  const flaggedEdgePairs: [number, number][] = [];
  for (const seg of oneWaySegments) {
    flaggedNodeIds.add(seg.fromNode);
    flaggedNodeIds.add(seg.toNode);
    flaggedEdgePairs.push([seg.fromNode, seg.toNode]);
  }
  return [{ id: "one_way_arrows_overflow_corridor", key: "one_way_arrows_overflow_corridor", nodes: Array.from(flaggedNodeIds), edges: flaggedEdgePairs }];
});

const corridorsMarkerIndexStopLine = group<VectorByCorridorsSettings>("markerIndexStopLine", ["marker_index_covers_stop_line"], (env, s) => {
  const resolved = withLazyResolvedGroupOverrides(s);
  return maybe(computeMarkerIndexStopLineWarning(env, resolved, buildVerticalConnectionStyle(resolved, resolved.color)));
});

/** `random_corridor_color_simulated_gaps` (GitHub issue #1171): a random corridor color mode is on while "Simulate gaps" is on. */
const corridorsRandomColorSimulatedGaps = group<VectorByCorridorsSettings>("randomCorridorColorSimulatedGaps", ["random_corridor_color_simulated_gaps"], (_env, s) => (
  s.randomCorridorColorMode !== "off" && s.simulateGaps ? [{ id: "random_corridor_color_simulated_gaps", key: "random_corridor_color_simulated_gaps", nodes: [], edges: [] }] : []
));

/** Every warning group of "Vector by corridors", in the order their warnings are listed. */
export const CORRIDORS_WARNING_GROUPS: readonly WarningGroup<VectorByCorridorsSettings>[] = [
  teleportMarkerInvisible, teleportMergedWithoutConnectors, teleportGroupAmbiguous, teleportWaypointOverlap, markersLookAlike, waypointInvisible, corridorsTeleportConnectors,
  ...contrastGroups,
  corridorsMarkerExtension, corridorsTeleportOverlapsOneWay, corridorsCorridorColors, corridorsTeleportConnectorContrast, corridorsSplitContrast, corridorsSplitGapMayShrink,
  corridorsOneWayOverflow, corridorsRandomColorSimulatedGaps,
  textOverflow, corridorsMarkerIndexStopLine, elevatorIndistinguishable, corridorsNavigation, scenarioEventsGroup, scenarioConditionsGroup,
];
