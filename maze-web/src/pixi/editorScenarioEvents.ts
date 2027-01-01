import type { NodeDto, EdgeDto, ScenarioConfig } from "../wasm/types";
import type { FieldConfig } from "../fieldConfig";
import type { TeleportEdge, VerticalConnectionMarker, WallEdge } from "../domain/renderers/types";
import { resolveScenarioNodeEvents, type ScenarioNodeEvent, type ScenarioNodeEventMarker } from "../domain/selectors/mazeSelectors/scenarioNodeEvents";
import type { ScenarioVariableOverride, VectorByWallsSettings } from "../store/imageExportTypes";
import type { ScenarioVariable } from "../scenario/scenarioModel";
import { scenarioVariableKey } from "../store/scenarioNodeEventStyle";
import { DEFAULT_VECTOR_BY_WALLS_SETTINGS } from "../store/slices/imageExportDefaults";
import { placeFloorScenarioEvents, type FloorScenarioInput } from "./imageExport/scenarioPassageData";
import { buildScenarioDrawables, scenarioCalloutColor, scenarioFootprintRadius } from "./imageExport/scenarioNodeEventData";
import type { Container } from "pixi.js";
import { passageKey, type DebugScenarioPending } from "../store/debugSelectors";
import { resolveScenarioPassageConditions, type ScenarioPassageCondition } from "../domain/selectors/mazeSelectors/scenarioPassageConditions";
import { conditionEventInput, layoutScenarioConditions, wallsConditionLayoutInput } from "./imageExport/scenarioConditionData";
import { wallsOneWayObstacles } from "./imageExport/navigationObstacles";
import { buildWallStyle } from "./imageExport/exportStyleBuilders";
import { ScenarioConditionRenderer, type ScenarioConditionRenderData } from "./renderers/ScenarioConditionRenderer";
import { ScenarioEventRenderer, type ScenarioNodeEventDrawable, type ScenarioNodeEventRenderData } from "./renderers/ScenarioEventRenderer";

/** Scenario variable events (GitHub issue #1164 follow-up) for the editor canvases (`GenerationRenderer`, `PostEditRenderer`, `MazeOverlayRenderer`).
 *  They expose no scenario settings, so the default look of the image export applies: `DEFAULT_VECTOR_BY_WALLS_SETTINGS`, with the same placement
 *  and drawables as the Vector by walls export. */
const EDITOR_SCENARIO_SETTINGS = DEFAULT_VECTOR_BY_WALLS_SETTINGS;

/** The marker symbol of a variable (its icon) is the one thing the editor canvases take from the scenario; they always show the icons of the variables
 *  (GitHub issue #1177), whatever the rendering settings override. */
type VariableOverrides = Record<string, ScenarioVariableOverride>;
const iconOverridesOf = new WeakMap<readonly ScenarioVariable[], VariableOverrides>();
/** The icon overrides of `variables`, the same object for the same array (the renderers compare them by identity). */
export function variableIconOverrides(variables: readonly ScenarioVariable[]): VariableOverrides {
  let icons = iconOverridesOf.get(variables);
  if (!icons) {
    icons = {};
    for (const v of variables) if (v.icon !== "none") icons[scenarioVariableKey(v.id)] = { pictogram: v.icon };
    iconOverridesOf.set(variables, icons);
  }
  return icons;
}
let settingsFor: { overrides: VariableOverrides | undefined; settings: VectorByWallsSettings } = { overrides: undefined, settings: EDITOR_SCENARIO_SETTINGS };
function editorSettings(overrides: VariableOverrides | undefined): VectorByWallsSettings {
  if (settingsFor.overrides === overrides) return settingsFor.settings;
  const icons: VariableOverrides = overrides ?? {};
  const { scenarioNodeEvents } = EDITOR_SCENARIO_SETTINGS;
  const settings = { ...EDITOR_SCENARIO_SETTINGS, scenarioNodeEvents: { ...scenarioNodeEvents, variableOverrides: { ...scenarioNodeEvents.variableOverrides, ...icons } } };
  settingsFor = { overrides, settings };
  return settings;
}

const NO_WALL = { color: 0, width: 0, cap: "round", join: "round", plateWall: true } as const;

export interface EditorScenarioEvents {
  /** The markers before the marker layout (it runs together with the other markers, see `layoutEditorMarkersOnHosts`). */
  markers: ScenarioNodeEventMarker[];
  drawables: ScenarioNodeEventDrawable[];
  /** Footprint radius of a marker, for the marker layout. */
  radius: (marker: ScenarioNodeEventMarker) => number;
  /** The passage conditions of the drawn floor with the default look of the export (GitHub issue #1173); `null` for the preset view, which resolves its own events. */
  conditions: ScenarioConditionRenderData | null;
}

interface PlaceArgs {
  /** The nodes and edges of the drawn floor. */
  nodeById: Map<number, NodeDto>;
  edges: EdgeDto[];
  cfg: FieldConfig;
  fieldCells: readonly (readonly [number, number])[];
  endpointNodes: readonly (number | null | undefined)[];
  teleportEdges: readonly Pick<TeleportEdge, "from" | "to">[];
  verticalMarkers: readonly Pick<VerticalConnectionMarker, "pos">[];
  wallEdges: WallEdge[];
  /** The icon overrides of the variables (`variableIconOverrides`). */
  variableOverrides?: VariableOverrides;
}

export function placeEditorScenarioEvents(args: PlaceArgs & {
  scenario: ScenarioConfig | null | undefined;
  /** The components the scenario stage has not placed yet at the debug step being shown (GitHub issue #1178); they are left out. */
  pending?: DebugScenarioPending | null;
  /** Every node of the maze (all floors): the events are resolved across them. */
  allNodes: readonly NodeDto[];
  splitPoints: Readonly<Record<string, number[]>>;
}): EditorScenarioEvents {
  // The plates go first: the passage events keep clear of them.
  const { pending } = args;
  const placedConditions = resolveScenarioPassageConditions(args.scenario, args.allNodes, args.splitPoints)
    .filter((c) => !pending?.passageConditions.has(passageKey(c.fromNode, c.nodeId)));
  const placedEvents = resolveScenarioNodeEvents(args.scenario, args.allNodes, args.splitPoints)
    .filter((e) => !pending || !(e.fromNode === undefined ? pending.nodeEvents.has(e.nodeId) : pending.passageEvents.has(passageKey(e.fromNode, e.nodeId))));
  const conditions = placeEditorScenarioConditions(args, placedConditions);
  const events = placeResolvedEditorScenarioEvents(placedEvents, args, conditions ? conditionEventInput(conditions.drawables) : {});
  return { ...events, conditions };
}

/** The passage conditions laid out as the Vector by walls export lays them out, with its default settings; `floorColor` is taken from the canvas when drawn. */
export function placeEditorScenarioConditions(args: PlaceArgs, conditions: readonly ScenarioPassageCondition[]): ScenarioConditionRenderData | null {
  if (conditions.length === 0) return null;
  const settings = editorSettings(args.variableOverrides);
  const drawables = layoutScenarioConditions({ conditions, nodeById: args.nodeById, cfg: args.cfg, settings, ...wallsConditionLayoutInput(args.wallEdges) });
  if (drawables.length === 0) return null;
  const wallStyle = buildWallStyle(settings);
  return {
    drawables, style: settings.scenarioConditions, floorColor: 0,
    wall: { color: wallStyle.color ?? settings.wallColor, width: wallStyle.width ?? settings.wallThickness, cap: wallStyle.cap ?? "round", join: wallStyle.join === "miter" ? "miter" : "round", plateWall: true },
  };
}

/** The same for events already resolved to nodes (the preset view resolves its own, GitHub issue #1166). */
export function placeResolvedEditorScenarioEvents(events: readonly ScenarioNodeEvent[], args: PlaceArgs, plates: Pick<FloorScenarioInput, "conditionObstacles" | "conditionPoints"> = {}): EditorScenarioEvents {
  const settings = editorSettings(args.variableOverrides);
  const { markers } = placeFloorScenarioEvents({
    events, nodeById: args.nodeById, edges: args.edges, cfg: args.cfg, fieldCells: args.fieldCells, endpointNodes: args.endpointNodes,
    teleportEdges: args.teleportEdges, verticalMarkers: args.verticalMarkers, oneWayObstacles: wallsOneWayObstacles(args.wallEdges, args.cfg, settings), settings, ...plates,
  });
  const drawables = buildScenarioDrawables(markers, settings);
  const radii = new Map(markers.map((marker, i) => [marker, scenarioFootprintRadius(drawables[i])]));
  return { markers, drawables, radius: (marker) => radii.get(marker) ?? 0, conditions: null };
}

/** The render data of `ScenarioEventRenderer` for the laid-out markers (`MarkerLayoutResult.eventMarkers`). */
function editorScenarioRenderData(events: EditorScenarioEvents, laidOut: readonly ScenarioNodeEventMarker[], floorColor: number): ScenarioNodeEventRenderData {
  const { passage } = EDITOR_SCENARIO_SETTINGS.scenarioNodeEvents;
  return {
    markers: events.drawables.map((drawable, i) => ({ ...drawable, marker: laidOut[i] })),
    floorColor,
    callout: { width: passage.lineWidth, cornerStyle: passage.cornerStyle, colorOf: (drawable) => scenarioCalloutColor(drawable, passage) },
  };
}

/** The layer a feature renderer owns for the events and the passage conditions: the base renderers on the feature's own container, the conditions under the events,
 *  fed with the laid-out markers. */
export class EditorScenarioEventsLayer {
  private readonly conditions: ScenarioConditionRenderer;
  private readonly renderer: ScenarioEventRenderer;

  constructor(container: Container) {
    this.conditions = new ScenarioConditionRenderer(container);
    this.renderer = new ScenarioEventRenderer(container);
  }

  /** Draws `events` at the positions the marker layout gave them (`MarkerLayoutResult.eventMarkers`); no events clears the layer. */
  draw(events: EditorScenarioEvents | undefined, laidOut: readonly ScenarioNodeEventMarker[], floorColor: number): void {
    this.conditions.render(events?.conditions ? { ...events.conditions, floorColor } : { drawables: [], style: EDITOR_SCENARIO_SETTINGS.scenarioConditions, wall: NO_WALL, floorColor });
    this.renderer.render(events ? editorScenarioRenderData(events, laidOut, floorColor) : { markers: [], floorColor });
  }

  clear(): void {
    this.conditions.clear();
    this.renderer.clear();
  }

  destroy(): void {
    this.conditions.destroy();
    this.renderer.destroy();
  }
}
