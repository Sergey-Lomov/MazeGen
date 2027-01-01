import { describe, it, expect } from "vitest";
import type { NodeDto, ScenarioConfig } from "../wasm/types";
import { warmCartesianCache } from "../domain/cartesianCache";
import { fieldOf } from "./fieldConfigFixtures";
import { placeEditorScenarioEvents, variableIconOverrides } from "../pixi/editorScenarioEvents";
import { placePresetScenarioEvents } from "../pixi/presetScenarioEvents";
import { layoutEditorMarkersOnHosts } from "../pixi/editorMarkerLayout";
import { passageKey, type DebugScenarioPending } from "../store/debugSelectors";
import type { ScenarioPictogram } from "../domain/scenarioPictograms";
import { DEFAULT_SCENARIO_NODE_EVENT_SETTINGS, DEFAULT_VECTOR_BY_WALLS_SETTINGS } from "../store/slices/imageExportDefaults";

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

  it("takes the icon of a variable from the variable itself", () => {
    const events = place(scenario, variableIconOverrides([{ id: 0, name: "Gold", initial: 0, icon: "lock" }]));
    expect(events.drawables[0].style.pictogram).toBe("lock");
    expect(variableIconOverrides([])).toEqual({});
  });

  it("gives the same overrides for the same variables, and none for a variable without an icon", () => {
    const variables = [{ id: 0, name: "Gold", initial: 0, icon: "lock" as const }, { id: 1, name: "Gem", initial: 0, icon: "none" as const }];
    expect(variableIconOverrides(variables)).toBe(variableIconOverrides(variables));
    expect(variableIconOverrides(variables)).toEqual({ "0": { pictogram: "lock" } });
  });

  it("lays the passage conditions out with the default look of the export", () => {
    const withCondition: ScenarioConfig = {
      ...scenario,
      passage_conditions: [{ from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", condition: { nodes: [{ type: "compare", var: 0, op: "gt", value: 1 }], root: 0 } }],
    } as ScenarioConfig;
    const { conditions } = place(withCondition);
    expect(conditions?.drawables).toHaveLength(1);
    expect(conditions?.style).toBe(DEFAULT_VECTOR_BY_WALLS_SETTINGS.scenarioConditions);
    expect(place(scenario).conditions).toBeNull();
  });

  it("moves a passage event off the side of a passage condition into a callout", () => {
    // A 3x3 block: free cells around the passage between the two top-left cells for the callout.
    const block: [number, number][] = [0, 1, 2].flatMap((y) => [0, 1, 2].map((x): [number, number] => [x, y]));
    const blockCfg = fieldOf("square", { shape: "custom", points: block });
    warmCartesianCache(blockCfg, null);
    const blockNodes = block.map(([x, y], id) => ({ id, x, y, level: 0 }) as NodeDto);
    const passageEvents = { passage_events: [{ from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", events: [{ var: 0, delta: 1 }] }] };
    const condition = { passage_conditions: [{ from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", condition: { nodes: [{ type: "compare", var: 0, op: "gt", value: 1 }], root: 0 } }] };
    const placed = (config: object) => placeEditorScenarioEvents({
      scenario: { variables: scenario.variables, ...config } as ScenarioConfig, allNodes: blockNodes, splitPoints: {}, nodeById: new Map(blockNodes.map((n) => [n.id, n])),
      edges: [], cfg: blockCfg, fieldCells: block, endpointNodes: [8, 7], teleportEdges: [], verticalMarkers: [], wallEdges: [],
    });
    const marker = (config: object) => placed(config).markers[0];
    const box = placed({ ...passageEvents, ...condition }).conditions!.drawables[0].box!;
    expect(marker(passageEvents).passage?.anchor).toBeUndefined();
    expect(marker({ ...passageEvents, ...condition }).passage?.anchor).toBeDefined();
    // The callout cell is not one the plate reaches into.
    const [x, y] = marker({ ...passageEvents, ...condition }).pos;
    expect(x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h).toBe(false);
  });

  it("draws the conditions of the placed components in the preset view, and none for an unplaced one", () => {
    const component = (over: object) => ({
      id: "c", kind: "passage_condition", name: "c", x: 0, y: 0, passageKind: "basic", from: { x: 0, y: 0, level: 0 }, to: { x: 1, y: 0, level: 0 },
      condition: { type: "compare", variable: 0, op: "gt", value: 1 }, ...over,
    }) as never;
    const args = { cfg, fieldCells: cells, teleportEdges: [], verticalMarkers: [] };
    expect(placePresetScenarioEvents([component({})], 0, args, new Set([0]), undefined).conditions?.drawables).toHaveLength(1);
    // A condition whose variable is not chosen yet still draws (a question mark in place of the icon).
    expect(placePresetScenarioEvents([component({ condition: { type: "compare", variable: -1, op: "ge", value: 1 } })], 0, args, new Set([0]), undefined).conditions?.drawables).toHaveLength(1);
    expect(placePresetScenarioEvents([component({ unplaced: true })], 0, args, new Set([0]), undefined).conditions).toBeNull();
    expect(placePresetScenarioEvents([component({ from: { x: 0, y: 0, level: 1 }, to: { x: 1, y: 0, level: 1 } })], 0, args, new Set([0]), undefined).conditions).toBeNull();
  });

  it("leaves out the components the scenario stage has not placed yet at the debug step (#1178)", () => {
    const full = {
      ...scenario,
      passage_events: [{ from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", events: [{ var: 0, delta: 1 }] }],
      passage_conditions: [{ from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", condition: { nodes: [{ type: "compare", var: 0, op: "gt", value: 1 }], root: 0 } }],
    } as ScenarioConfig;
    const pend = (over: Partial<DebugScenarioPending>): DebugScenarioPending => ({ nodeEvents: new Set(), passageEvents: new Set(), passageConditions: new Set(), ...over });
    const placed = (pending: DebugScenarioPending | null) => placeEditorScenarioEvents({
      scenario: full, pending, allNodes: nodes, splitPoints: {}, nodeById, edges: [], cfg, fieldCells: cells,
      endpointNodes: [0, 2], teleportEdges: [], verticalMarkers: [], wallEdges: [],
    });
    expect(placed(null).markers).toHaveLength(2);
    expect(placed(null).conditions?.drawables).toHaveLength(1);
    expect(placed(pend({})).markers).toHaveLength(2);
    expect(placed(pend({ nodeEvents: new Set([1]) })).markers).toHaveLength(1);
    // The passage key ignores the direction.
    expect(placed(pend({ passageEvents: new Set([passageKey(1, 0)]) })).markers).toHaveLength(1);
    expect(placed(pend({ passageConditions: new Set([passageKey(0, 1)]) })).conditions).toBeNull();
    expect(placed(pend({ nodeEvents: new Set([1]), passageEvents: new Set([passageKey(0, 1)]) })).markers).toHaveLength(0);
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
