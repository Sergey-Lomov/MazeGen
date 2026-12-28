import { describe, it, expect } from "vitest";
import type { NodeDto, ScenarioConfig } from "../wasm/types";
import { warmCartesianCache } from "../domain/cartesianCache";
import { fieldOf } from "./fieldConfigFixtures";
import { placeEditorScenarioEvents } from "../pixi/editorScenarioEvents";
import { layoutEditorMarkersOnHosts } from "../pixi/editorMarkerLayout";
import type { ScenarioPictogram } from "../domain/scenarioPictograms";
import { DEFAULT_SCENARIO_NODE_EVENT_SETTINGS } from "../store/slices/imageExportDefaults";

const cells: [number, number][] = [[0, 0], [1, 0], [2, 0]];
const cfg = fieldOf("square", { shape: "custom", points: cells });
warmCartesianCache(cfg, null);
const nodes = cells.map(([x, y], id) => ({ id, x, y, level: 0 }) as NodeDto);
const nodeById = new Map(nodes.map((n) => [n.id, n]));
const scenario: ScenarioConfig = {
  variables: [{ id: 0, initial: 0 }],
  node_events: [{ node: { point: [1, 0] }, events: [{ var: 0, delta: 2, apply: "first_visit" }] }],
};

const place = (config: ScenarioConfig | null, variableOverrides?: Record<string, { pictogram?: ScenarioPictogram; fillColor?: number }>) => placeEditorScenarioEvents({
  variableOverrides,
  scenario: config, allNodes: nodes, splitPoints: {}, nodeById, edges: [], cfg, fieldCells: cells,
  endpointNodes: [0, 2], teleportEdges: [], verticalMarkers: [], wallEdges: [],
});

describe("editor scenario events", () => {
  it("places a node event as a drawable with the default export look", () => {
    const events = place(scenario);
    expect(events.markers).toHaveLength(1);
    expect(events.drawables).toHaveLength(1);
    expect(events.drawables[0].style.size).toBe(DEFAULT_SCENARIO_NODE_EVENT_SETTINGS.size);
    expect(events.radius(events.markers[0])).toBeGreaterThan(0);
  });

  it("takes the icon of a variable from the export overrides, and nothing else of them", () => {
    const events = place(scenario, { "0": { pictogram: "lock", fillColor: 0x123456 } });
    expect(events.drawables[0].style.pictogram).toBe("lock");
    expect(events.drawables[0].style.fillColor).not.toBe(0x123456);
  });

  it("has no markers without a scenario", () => {
    expect(place(null).markers).toEqual([]);
  });

  it("lays the events out with the other markers, one laid-out copy per event", () => {
    const events = place(scenario);
    const layout = layoutEditorMarkersOnHosts({ markers: [], teleportEdges: [], splitHostKeys: new Set(), events });
    expect(layout.eventMarkers).toHaveLength(events.drawables.length);
  });
});
