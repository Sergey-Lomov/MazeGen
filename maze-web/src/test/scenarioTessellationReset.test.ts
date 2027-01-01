import { describe, expect, it, vi, beforeEach } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { baseStoreState } from "./storeTestHelpers";
import { selectTessellationWouldLoseData } from "../store/tessellationLoss";
import { fakeTessellationShapes } from "./tessellationShapesFake";
import { scenarioProjectState, scenarioTransientUi } from "../store/slices/scenarioSlice";
import { defaultScenarioMap, withComponentAdded, withComponentPatched, NO_VARIABLE } from "../scenario/scenarioModel";
import { withPositionsReset } from "../scenario/scenarioTessellationReset";
import { WHOLE_MAZE_ZONE_ID } from "../domain/scenarioZones";
import { buildScenarioGenerationInput } from "../scenario/scenarioPresets";
import { presetScenarioEventsOf, markUndefinedVariables, withScenarioPassages } from "../pixi/presetScenarioEvents";
import { scenarioEditedComponentId } from "../store/scenarioMazeView";
import { outsideFieldCellsKey } from "../store/scenarioGenerationInput";
import { resetNotifications, useNotificationStore } from "../notifications/notificationStore";
import { SCENARIO_POSITIONS_LOST } from "../notifications/scenarioNotifications";

vi.mock("../wasm/mazeService", async (importActual) => ({
  ...(await importActual<typeof import("../wasm/mazeService")>()),
  getTessellationShapes: vi.fn((config: Parameters<typeof fakeTessellationShapes>[0]) => fakeTessellationShapes(config)),
}));
vi.mock("../wasm/wasmLoader", async (importActual) => ({
  ...(await importActual<typeof import("../wasm/wasmLoader")>()),
  initWasm: vi.fn(() => Promise.resolve()),
}));

const cell = (x: number, y: number) => ({ x, y, level: 0 });

function placedMap() {
  const node = withComponentAdded(defaultScenarioMap(), "node_event", "Node", 0, 0);
  const passage = withComponentAdded(node.map, "passage_event", "Passage", 0, 0);
  let map = withComponentPatched(passage.map, node.id, { unplaced: undefined, cell: cell(1, 1) });
  map = withComponentPatched(map, passage.id, { unplaced: undefined, passageKind: "basic", from: cell(1, 1), to: cell(1, 2) });
  return { map, nodeId: node.id, passageId: passage.id };
}

describe("withPositionsReset (GitHub issue #1166)", () => {
  it("moves placed and zoned components to the whole maze and reports the loss", () => {
    const { map, nodeId, passageId } = placedMap();
    const zoned = withComponentPatched(map, passageId, { unplaced: true, from: undefined, to: undefined, zone: { kind: "zone", id: 3 } });
    const { components, lost } = withPositionsReset(zoned.components);
    expect(lost).toBe(true);
    for (const id of [nodeId, passageId]) {
      expect(components.find((c) => c.id === id)).toMatchObject({ unplaced: true, zone: { kind: "zone", id: WHOLE_MAZE_ZONE_ID }, cell: undefined, from: undefined, to: undefined });
    }
  });

  it("reports no loss when nothing had a position or zone", () => {
    const node = withComponentAdded(defaultScenarioMap(), "node_event", "Node", 0, 0);
    const { components, lost } = withPositionsReset(node.map.components);
    expect(lost).toBe(false);
    expect(components).toEqual(node.map.components);
  });

  it("resets a placed start like any other component and reports the loss", () => {
    const map = defaultScenarioMap();
    const start = map.components.find((c) => c.kind === "start");
    if (!start) throw new Error("no start");
    const placed = { ...start, unplaced: undefined, cell: { x: 1, y: 1, level: 0 } };
    const { components, lost } = withPositionsReset([placed]);
    expect(lost).toBe(true);
    expect(components[0]).toMatchObject({ unplaced: true, cell: undefined });
    expect(withPositionsReset([start]).lost).toBe(false);
  });
});

describe("tessellation change resets the scenario positions (GitHub issue #1166)", () => {
  beforeEach(() => {
    resetNotifications();
    useMazeStore.setState({ ...baseStoreState(), mazeDirty: false, postEditDirty: false, fieldEditConfirmation: null, backgroundAutoFillPreview: null });
    useMazeStore.setState({ ...scenarioProjectState(placedMap().map), ...scenarioTransientUi });
  });

  it("frees the components and warns when the tessellation changes", () => {
    useMazeStore.setState({ tessellationKind: "square", presetsDirty: false });
    useMazeStore.getState().setPreviewKind("hex");
    expect(selectTessellationWouldLoseData(useMazeStore.getState())).toBe(true);
    useMazeStore.getState().confirmTessellation();
    const s = useMazeStore.getState();
    expect(s.scenarioComponents.filter((c) => c.kind !== "start" && c.kind !== "finish").every((c) => c.unplaced === true && !c.cell && !c.from)).toBe(true);
    expect(JSON.stringify(useNotificationStore.getState())).toContain(SCENARIO_POSITIONS_LOST);
  });

  it("keeps the positions and shows no warning when the tessellation is the same", () => {
    useMazeStore.setState({ tessellationKind: "square" });
    useMazeStore.getState().setPreviewKind("square");
    const before = useMazeStore.getState().scenarioComponents;
    useMazeStore.getState().confirmTessellation();
    expect(useMazeStore.getState().scenarioComponents).toBe(before);
    expect(JSON.stringify(useNotificationStore.getState())).not.toContain(SCENARIO_POSITIONS_LOST);
  });
});

describe("scenario warnings (GitHub issue #1166)", () => {
  it("reports every problem of a component, a deleted zone together with a missing variable", () => {
    const node = withComponentAdded(defaultScenarioMap(), "node_event", "Node", 0, 0);
    const input = buildScenarioGenerationInput(node.map.components, () => true, [], () => "deleted");
    const codes = input.warnings.filter((w) => w.componentId === node.id).map((w) => w.code).sort();
    expect(codes).toEqual(["no_variable", "zone_deleted"]);
  });

  it("flags a cell outside the field", () => {
    const { map, nodeId } = placedMap();
    useMazeStore.setState({ ...baseStoreState(), ...scenarioProjectState(placedMap().map) });
    const far = withComponentPatched(map, nodeId, { cell: cell(9999, 9999) });
    useMazeStore.setState(scenarioProjectState(far));
    expect(outsideFieldCellsKey(useMazeStore.getState()).split(",")).toContain(`${nodeId}:0`);
  });
});

describe("scenario events in the preset view (GitHub issue #1166)", () => {
  it("lists the events of the placed components of the floor only", () => {
    const { map, nodeId, passageId } = placedMap();
    const withEvents = withComponentPatched(withComponentPatched(map, nodeId, { event: { variable: 1, delta: 2, apply: "first_visit" } }), passageId, { event: { variable: 1, delta: -1, apply: "every_visit" } });
    const events = presetScenarioEventsOf(withEvents.components, 0);
    expect(events.map((e) => [e.source, e.fromNode !== undefined])).toEqual([[nodeId, false], [passageId, true]]);
    expect(presetScenarioEventsOf(withEvents.components, 1)).toEqual([]);
    const freed = withComponentPatched(withEvents, nodeId, { unplaced: true });
    expect(presetScenarioEventsOf(freed.components, 0).map((e) => e.source)).toEqual([passageId]);
  });

  it("finds the component the panels of the scenario map are on", () => {
    const state = { openCard: "scenario_map", overlays: [], panelStacks: { scenario_map: [
      { uid: "a", parentUid: null, lifetime: "tool", kind: "scenario-component", params: { componentId: "c1" } },
      { uid: "b", parentUid: "a", lifetime: "tool", kind: "scenario-zone-target", params: { componentId: "c1" } },
    ] } } as unknown as Parameters<typeof scenarioEditedComponentId>[0];
    expect(scenarioEditedComponentId(state)).toBe("c1");
    expect(scenarioEditedComponentId({ ...state, openCard: "generation" })).toBeNull();
  });

  it("draws an unchosen or unknown variable as a question mark", () => {
    const drawable = (variable: number) => ({
      marker: { variable }, style: { size: 10, showBody: true, pictogram: "key" }, borderBySign: true,
      labels: { value: "+1", repeat: "x", signed: true }, valueLabel: {}, colors: { valueText: 0 },
    });
    const events = { markers: [], radius: () => 0, drawables: [drawable(NO_VARIABLE), drawable(7), drawable(2)] } as unknown as Parameters<typeof markUndefinedVariables>[0];
    const out = markUndefinedVariables(events, new Set([2])).drawables;
    expect(out[0].labels.value).toBe("?");
    expect(out[1].labels.value).toBe("?");
    expect(out[2].labels.value).toBe("+1");
    expect(out[0].style.showBody).toBe(false);
  });

  it("draws a basic passage with an event as an open passage, even before its variable is chosen", () => {
    const { map, passageId } = placedMap();
    const withEvent = withComponentPatched(map, passageId, { event: { variable: NO_VARIABLE, delta: 1, apply: "first_visit" } });
    expect(withScenarioPassages(new Map(), withEvent.components, 0).size).toBe(1);
    expect(withScenarioPassages(new Map(), withEvent.components, 1).size).toBe(0);
  });
});
