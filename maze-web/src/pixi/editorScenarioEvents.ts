import type { NodeDto, EdgeDto, ScenarioConfig } from "../wasm/types";
import type { FieldConfig } from "../fieldConfig";
import type { TeleportEdge, VerticalConnectionMarker, WallEdge } from "../domain/renderers/types";
import { resolveScenarioNodeEvents, type ScenarioNodeEvent, type ScenarioNodeEventMarker } from "../domain/selectors/mazeSelectors/scenarioNodeEvents";
import type { ScenarioVariableOverride, VectorByWallsSettings } from "../store/imageExportTypes";
import { DEFAULT_VECTOR_BY_WALLS_SETTINGS } from "../store/slices/imageExportDefaults";
import { placeFloorScenarioEvents } from "./imageExport/scenarioPassageData";
import { buildScenarioDrawables, scenarioCalloutColor, scenarioFootprintRadius } from "./imageExport/scenarioNodeEventData";
import type { Container } from "pixi.js";
import { ScenarioNodeEventRenderer, type ScenarioNodeEventDrawable, type ScenarioNodeEventRenderData } from "./renderers/ScenarioNodeEventRenderer";

/** Scenario variable events (GitHub issue #1164 follow-up) for the editor canvases (`GenerationRenderer`, `PostEditRenderer`, `MazeOverlayRenderer`).
 *  They expose no scenario settings, so the default look of the image export applies: `DEFAULT_VECTOR_BY_WALLS_SETTINGS`, with the same placement
 *  and drawables as the Vector by walls export. */
const EDITOR_SCENARIO_SETTINGS = DEFAULT_VECTOR_BY_WALLS_SETTINGS;

/** The marker symbol of a variable (its icon) is project data kept as an override of the export settings, not a look: it is the one thing taken from them. */
type VariableOverrides = Record<string, ScenarioVariableOverride>;
let settingsFor: { overrides: VariableOverrides | undefined; settings: VectorByWallsSettings } = { overrides: undefined, settings: EDITOR_SCENARIO_SETTINGS };
function editorSettings(overrides: VariableOverrides | undefined): VectorByWallsSettings {
  if (settingsFor.overrides === overrides) return settingsFor.settings;
  const icons: VariableOverrides = {};
  for (const [key, override] of Object.entries(overrides ?? {})) if (override.pictogram !== undefined) icons[key] = { pictogram: override.pictogram };
  const { scenarioNodeEvents } = EDITOR_SCENARIO_SETTINGS;
  const settings = { ...EDITOR_SCENARIO_SETTINGS, scenarioNodeEvents: { ...scenarioNodeEvents, variableOverrides: { ...scenarioNodeEvents.variableOverrides, ...icons } } };
  settingsFor = { overrides, settings };
  return settings;
}

export interface EditorScenarioEvents {
  /** The markers before the marker layout (it runs together with the other markers, see `layoutEditorMarkers`). */
  markers: ScenarioNodeEventMarker[];
  drawables: ScenarioNodeEventDrawable[];
  /** Footprint radius of a marker, for the marker layout. */
  radius: (marker: ScenarioNodeEventMarker) => number;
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
  /** `vectorByWallsSettings.scenarioNodeEvents.variableOverrides`: where the variables' icons are kept. */
  variableOverrides?: VariableOverrides;
}

export function placeEditorScenarioEvents(args: PlaceArgs & {
  scenario: ScenarioConfig | null | undefined;
  /** Every node of the maze (all floors): the events are resolved across them. */
  allNodes: readonly NodeDto[];
  splitPoints: Readonly<Record<string, number[]>>;
}): EditorScenarioEvents {
  return placeResolvedEditorScenarioEvents(resolveScenarioNodeEvents(args.scenario, args.allNodes, args.splitPoints), args);
}

/** The same for events already resolved to nodes (the preset view resolves its own, GitHub issue #1166). */
export function placeResolvedEditorScenarioEvents(events: readonly ScenarioNodeEvent[], args: PlaceArgs): EditorScenarioEvents {
  const settings = editorSettings(args.variableOverrides);
  const { markers } = placeFloorScenarioEvents({
    events, nodeById: args.nodeById, edges: args.edges, cfg: args.cfg, fieldCells: args.fieldCells, endpointNodes: args.endpointNodes,
    teleportEdges: args.teleportEdges, verticalMarkers: args.verticalMarkers, wallEdges: args.wallEdges, settings,
  });
  const drawables = buildScenarioDrawables(markers, settings);
  const radii = new Map(markers.map((marker, i) => [marker, scenarioFootprintRadius(drawables[i])]));
  return { markers, drawables, radius: (marker) => radii.get(marker) ?? 0 };
}

/** The render data of `ScenarioNodeEventRenderer` for the laid-out markers (`MarkerLayoutResult.eventMarkers`). */
function editorScenarioRenderData(events: EditorScenarioEvents, laidOut: readonly ScenarioNodeEventMarker[], floorColor: number): ScenarioNodeEventRenderData {
  const { passage } = EDITOR_SCENARIO_SETTINGS.scenarioNodeEvents;
  return {
    markers: events.drawables.map((drawable, i) => ({ ...drawable, marker: laidOut[i] })),
    floorColor,
    callout: { width: passage.lineWidth, cornerStyle: passage.cornerStyle, colorOf: (drawable) => scenarioCalloutColor(drawable, passage) },
  };
}

/** The layer a feature renderer owns for the events: the base renderer on the feature's own container, fed with the laid-out markers. */
export class EditorScenarioEventsLayer {
  private readonly renderer: ScenarioNodeEventRenderer;

  constructor(container: Container) {
    this.renderer = new ScenarioNodeEventRenderer(container);
  }

  /** Draws `events` at the positions the marker layout gave them (`MarkerLayoutResult.eventMarkers`); no events clears the layer. */
  draw(events: EditorScenarioEvents | undefined, laidOut: readonly ScenarioNodeEventMarker[], floorColor: number): void {
    this.renderer.render(events ? editorScenarioRenderData(events, laidOut, floorColor) : { markers: [], floorColor });
  }

  clear(): void {
    this.renderer.clear();
  }

  destroy(): void {
    this.renderer.destroy();
  }
}
