import { describe, it, expect, vi, beforeEach } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { buildPresetPointEntities } from "../domain/pointEntities";
import { presetPurposeEntitiesAt } from "../domain/entityToolKinds";
import { usePresetStateReset } from "./presetConnectionsSliceKit";
import { markersPatch } from "./presetMarkerHelpers";
import { NO_VARIABLE, type ScenarioComponent } from "../scenario/scenarioModel";
import { placePresetScenarioEvents } from "../pixi/presetScenarioEvents";
import { warmCartesianCache } from "../domain/cartesianCache";
import { presetEndpoint } from "../domain/presetEndpoint";
import { presetEdgeKey } from "../domain/presetSplitResolve";
import type { PresetConnectionEntry } from "../domain/fieldEditUtils";
import { fieldOf } from "./fieldConfigFixtures";
import type { WallEdge } from "../domain/renderers/types";
import { freeCardPosition, newKindsFor, passageComponentOnSide, placementPatch, unplacedComponentsFor, unplacedScenarioComponents, withComponentsUnplacedWhere } from "../scenario/scenarioPlacement";

vi.mock("../wasm/mazeService", async (importActual) =>
  (await import("./postEditSliceMocks")).mazeServiceMock(await importActual<typeof import("../wasm/mazeService")>()));
vi.mock("../wasm/wasmLoader", async (importActual) =>
  (await import("./postEditSliceMocks")).wasmLoaderMock(await importActual<typeof import("../wasm/wasmLoader")>()));

usePresetStateReset();

const nodeEvent = (over: Partial<ScenarioComponent> = {}): ScenarioComponent =>
  ({ id: "ev", kind: "node_event", name: "Node event 1", x: 0, y: 0, cell: { x: 2, y: 3, level: 0 }, ...over });
const passageEvent = (over: Partial<ScenarioComponent> = {}): ScenarioComponent =>
  ({ id: "pe", kind: "passage_event", name: "Passage event 1", x: 0, y: 0, passageKind: "basic", from: { x: 1, y: 1, level: 0 }, to: { x: 2, y: 1, level: 0 }, ...over });

function setComponents(extra: ScenarioComponent[]) {
  useMazeStore.setState({ ...markersPatch({ start: null, finish: null }) });
  const ids = new Set(extra.map((c) => c.id));
  const { scenarioComponents } = useMazeStore.getState();
  useMazeStore.setState({ scenarioComponents: [...scenarioComponents.filter((c) => !ids.has(c.id) && c.id !== "free" && c.id !== "ev" && c.id !== "pe"), ...extra] });
}

describe("scenario components in the presets (GitHub issue #1176)", () => {
  beforeEach(() => {
    useMazeStore.setState({
      ...markersPatch({ start: null, finish: null }), presetGenSource: null,
      presetTeleports: [], presetVerticalPassages: [], presetElevators: [], presetSplitPoints: {},
      presetEntityPickPrompt: null, presetMoveRequest: null, presetScenarioPlacePrompt: null,
    });
  });

  it("a placed node event is an entity of its cell, an unplaced one is not", () => {
    setComponents([nodeEvent(), nodeEvent({ id: "free", unplaced: true, cell: { x: 2, y: 3, level: 0 } })]);
    const entities = buildPresetPointEntities([2, 3], undefined, 0, { kind: "point_all" }, { ...useMazeStore.getState(), presetStart: null, presetFinish: null });
    expect(entities.filter((e) => e.kind === "scenario_component").map((e) => e.id)).toEqual(["ev"]);
  });

  it("a basic passage component is no entity of its cells: every cell tool leaves it to its side", () => {
    setComponents([passageEvent()]);
    const state = useMazeStore.getState();
    const input = { ...state, presetStart: null, presetFinish: null };
    for (const point of [[1, 1], [2, 1]] as [number, number][]) {
      expect(buildPresetPointEntities(point, undefined, 0, { kind: "point_all" }, input).filter((e) => e.kind === "scenario_component")).toEqual([]);
      for (const purpose of ["move", "settings"] as const) expect(presetPurposeEntitiesAt(state, point, undefined, purpose).filter((e) => e.kind === "scenario_component")).toEqual([]);
    }
  });

  it("a teleport passage component is an entity of both its cells, with both ends as bubbles", () => {
    setComponents([passageEvent({ passageKind: "teleport" })]);
    const input = { ...useMazeStore.getState(), presetStart: null, presetFinish: null };
    for (const point of [[1, 1], [2, 1]] as [number, number][]) {
      const found = buildPresetPointEntities(point, undefined, 0, { kind: "point_all" }, input).find((e) => e.kind === "scenario_component");
      expect(found).toMatchObject({ id: "pe", title: "Passage event 1", showArrow: true });
      expect(found?.bubbles).toHaveLength(2);
    }
  });

  it("the move and settings tools offer it, and nothing for a cell without it", () => {
    setComponents([nodeEvent()]);
    expect(presetPurposeEntitiesAt(useMazeStore.getState(), [2, 3], undefined, "move").map((e) => e.kind)).toEqual(["scenario_component"]);
    expect(presetPurposeEntitiesAt(useMazeStore.getState(), [2, 3], undefined, "settings").map((e) => e.kind)).toEqual(["scenario_component"]);
    expect(presetPurposeEntitiesAt(useMazeStore.getState(), [5, 5], undefined, "move")).toEqual([]);
  });

  it("removing the entity only takes the position away: the component stays", () => {
    setComponents([nodeEvent()]);
    const entity = presetPurposeEntitiesAt(useMazeStore.getState(), [2, 3], undefined, "move")[0];
    useMazeStore.getState().removePresetPointEntity(entity);
    const component = useMazeStore.getState().scenarioComponents.find((c) => c.id === "ev");
    expect(component).toMatchObject({ id: "ev", unplaced: true });
    expect(presetPurposeEntitiesAt(useMazeStore.getState(), [2, 3], undefined, "move")).toEqual([]);
  });

  it("the move tool arms a drag of the component and stays the move tool", () => {
    setComponents([nodeEvent()]);
    useMazeStore.getState().setPresetConnectionsTool("move");
    useMazeStore.getState().requestPresetEntityPick([2, 3], undefined, "move");
    const s = useMazeStore.getState();
    expect(s.presetMoveRequest).toMatchObject({ kind: "scenario_component", id: "ev" });
    expect(s.presetConnectionsTool).toBe("move");
    expect(s.presetScenarioPlacePrompt).toBeNull();
  });

  it("the settings tool opens the component panel", () => {
    setComponents([nodeEvent()]);
    useMazeStore.setState({ openCard: "preset_connections" });
    useMazeStore.getState().requestPresetEntityPick([2, 3], undefined, "settings");
    const stack = useMazeStore.getState().panelStacks.preset_connections ?? [];
    expect(stack.some((p) => p.kind === "scenario-component" && p.params.componentId === "ev")).toBe(true);
  });

  it("picking the placing tool opens no dialog; a drop writes the position of the component", () => {
    setComponents([nodeEvent({ unplaced: true })]);
    useMazeStore.getState().setPresetConnectionsTool("place_scenario");
    expect(useMazeStore.getState().presetScenarioPlacePrompt).toBeNull();
    useMazeStore.getState().movePresetScenarioComponent("ev", { target: "cell", cell: { x: 4, y: 4, level: 0 } });
    const placed = useMazeStore.getState().scenarioComponents.find((c) => c.id === "ev");
    expect(placed).toMatchObject({ cell: { x: 4, y: 4, level: 0 } });
    expect(placed?.unplaced).toBeUndefined();
  });

  it("a position of the wrong shape is not committed", () => {
    setComponents([nodeEvent({ unplaced: true })]);
    useMazeStore.getState().movePresetScenarioComponent("ev", { target: "passage", from: { x: 0, y: 0, level: 0 }, to: { x: 1, y: 0, level: 0 } });
    expect(useMazeStore.getState().scenarioComponents.find((c) => c.id === "ev")?.unplaced).toBe(true);
  });

  it("a click on a cell offers the node events, the dialog choice places one there", () => {
    setComponents([nodeEvent({ unplaced: true }), passageEvent({ unplaced: true })]);
    const position = { target: "cell" as const, cell: { x: 4, y: 4, level: 0 } };
    expect(unplacedComponentsFor(useMazeStore.getState().scenarioComponents, "cell").map((c) => c.id)).toEqual(["ev"]);
    expect(newKindsFor("cell")).toEqual(["node_event"]);
    useMazeStore.getState().openPresetScenarioPlacePrompt(position);
    useMazeStore.getState().choosePresetScenarioComponent({ id: "ev" });
    const s = useMazeStore.getState();
    expect(s.presetScenarioPlacePrompt).toBeNull();
    expect(s.scenarioComponents.find((c) => c.id === "ev")).toMatchObject({ cell: position.cell });
    expect(s.scenarioComponents.find((c) => c.id === "ev")?.unplaced).toBeUndefined();
  });

  it("a click on a side offers the passage components, a new one is created at that side", () => {
    setComponents([nodeEvent({ unplaced: true }), passageEvent({ unplaced: true })]);
    expect(unplacedComponentsFor(useMazeStore.getState().scenarioComponents, "passage").map((c) => c.id)).toEqual(["pe"]);
    expect(newKindsFor("passage")).toEqual(["passage_event", "passage_condition"]);
    const before = useMazeStore.getState().scenarioComponents.length;
    const from = { x: 5, y: 5, level: 0 };
    const to = { x: 6, y: 5, level: 0 };
    useMazeStore.getState().openPresetScenarioPlacePrompt({ target: "passage", from, to });
    useMazeStore.getState().choosePresetScenarioComponent({ kind: "passage_condition" });
    const s = useMazeStore.getState();
    expect(s.scenarioComponents).toHaveLength(before + 1);
    expect(s.scenarioComponents[s.scenarioComponents.length - 1]).toMatchObject({ kind: "passage_condition", from, to, passageKind: "basic" });
    expect(s.presetScenarioPlacePrompt).toBeNull();
  });

  describe("the sides: events, restrictions and one-way edges (GitHub issue #1176)", () => {
    const side = { key: "", from: [1, 1] as [number, number], to: [2, 1] as [number, number] };
    const oneWayEntry = (): [string, PresetConnectionEntry] => {
      const key = presetEdgeKey(presetEndpoint([1, 1]), presetEndpoint([2, 1]));
      return [key, { from: presetEndpoint([1, 1]), to: presetEndpoint([2, 1]), state: "one_way_forward", source: "user" }];
    };

    it("a side with one element acts on it at once, a side with several asks which", () => {
      setComponents([passageEvent()]);
      useMazeStore.getState().requestPresetSidePick(side, undefined, "move");
      expect(useMazeStore.getState().presetMoveRequest).toMatchObject({ kind: "scenario_component", id: "pe" });
      expect(useMazeStore.getState().presetEntityPickPrompt).toBeNull();

      useMazeStore.setState({ presetMoveRequest: null, presetConnections: new Map([oneWayEntry()]) });
      useMazeStore.getState().requestPresetSidePick(side, undefined, "move");
      expect(useMazeStore.getState().presetEntityPickPrompt).toMatchObject({ point: [1, 1], side: [2, 1], purpose: "move" });
      expect(useMazeStore.getState().presetMoveRequest).toBeNull();
    });

    it("the settings of a lone one-way edge reverse it", () => {
      setComponents([]);
      useMazeStore.setState({ presetConnections: new Map([oneWayEntry()]) });
      useMazeStore.getState().requestPresetSidePick(side, undefined, "settings");
      expect([...useMazeStore.getState().presetConnections.values()][0].state).toBe("one_way_backward");
    });

    it("dropping a one-way edge on another side moves it and leaves the old face to the default", () => {
      setComponents([]);
      useMazeStore.setState({ presetConnections: new Map([oneWayEntry()]) });
      const [key] = oneWayEntry();
      useMazeStore.getState().movePresetOneWayEdge(key, { key: "", from: [3, 1], to: [4, 1] });
      const connections = useMazeStore.getState().presetConnections;
      expect(connections.get(key)?.source).not.toBe("user");
      expect(connections.get(presetEdgeKey(presetEndpoint([3, 1]), presetEndpoint([4, 1])))).toMatchObject({ state: "one_way_forward", source: "user" });
    });
  });

  it("a component of the wrong shape is not placed by the dialog", () => {
    setComponents([nodeEvent({ unplaced: true })]);
    useMazeStore.getState().openPresetScenarioPlacePrompt({ target: "passage", from: { x: 0, y: 0, level: 0 }, to: { x: 1, y: 0, level: 0 } });
    useMazeStore.getState().choosePresetScenarioComponent({ id: "ev" });
    expect(useMazeStore.getState().scenarioComponents.find((c) => c.id === "ev")?.unplaced).toBe(true);
  });

  it("the settings and move tools take a side passage component by its side, not by the cells around it", () => {
    setComponents([passageEvent()]);
    expect(presetPurposeEntitiesAt(useMazeStore.getState(), [1, 1], undefined, "settings")).toEqual([]);
    expect(presetPurposeEntitiesAt(useMazeStore.getState(), [1, 1], undefined, "move")).toEqual([]);
    expect(passageComponentOnSide(useMazeStore.getState().scenarioComponents, [2, 1], [1, 1], 0)?.id).toBe("pe");
    expect(passageComponentOnSide(useMazeStore.getState().scenarioComponents, [2, 1], [3, 1], 0)).toBeUndefined();
  });

  it("resetting a point unplaces the components on it", () => {
    setComponents([nodeEvent(), passageEvent()]);
    useMazeStore.getState().resetPresetPoint([2, 3]);
    const byId = Object.fromEntries(useMazeStore.getState().scenarioComponents.map((c) => [c.id, c]));
    expect(byId.ev.unplaced).toBe(true);
    expect(byId.pe.unplaced).toBeUndefined();
  });
});

describe("scenario placement helpers", () => {
  it("lists only the unplaced components that are not waypoints", () => {
    const waypoint: ScenarioComponent = { ...nodeEvent({ id: "s", unplaced: true }), kind: "start" };
    const list = unplacedScenarioComponents([nodeEvent({ unplaced: true }), nodeEvent({ id: "b" }), waypoint]);
    expect(list.map((c) => c.id)).toEqual(["ev"]);
  });

  it("withComponentsUnplacedWhere leaves already unplaced components alone", () => {
    const free = nodeEvent({ id: "free", unplaced: true });
    expect(withComponentsUnplacedWhere([free], () => true)[0]).toBe(free);
  });

  it("placementPatch clears the zone and the unplaced flag", () => {
    expect(placementPatch({ target: "cell", cell: { x: 1, y: 1, level: 0 } })).toEqual({ cell: { x: 1, y: 1, level: 0 }, unplaced: undefined, zone: undefined });
  });
});

describe("choosing a new component is one state update (GitHub issue #1176)", () => {
  it("the card and its position land together: no state shows the new card unplaced", () => {
    setComponents([]);
    useMazeStore.getState().openPresetScenarioPlacePrompt({ target: "cell", cell: { x: 6, y: 6, level: 0 } });
    const seen: (ScenarioComponent | undefined)[] = [];
    const before = useMazeStore.getState().scenarioComponents.length;
    const unsubscribe = useMazeStore.subscribe((s) => { if (s.scenarioComponents.length > before) seen.push(s.scenarioComponents[s.scenarioComponents.length - 1]); });
    useMazeStore.getState().choosePresetScenarioComponent({ kind: "node_event" });
    unsubscribe();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ cell: { x: 6, y: 6, level: 0 } });
    expect(seen[0]?.unplaced).not.toBe(true);
    expect(useMazeStore.getState().presetScenarioPlacePrompt).toBeNull();
  });
});

describe("moving, and the cards of new components (GitHub issue #1176)", () => {
  it("a passage component moved by the move tool lands on another side", () => {
    setComponents([passageEvent()]);
    useMazeStore.getState().movePresetScenarioComponent("pe", { target: "passage", from: { x: 4, y: 4, level: 0 }, to: { x: 5, y: 4, level: 0 } });
    expect(useMazeStore.getState().scenarioComponents.find((c) => c.id === "pe")).toMatchObject({ from: { x: 4, y: 4, level: 0 }, to: { x: 5, y: 4, level: 0 } });
  });

  it("removing a passage component takes its placement only, for events and conditions", () => {
    setComponents([passageEvent(), { id: "pc", kind: "passage_condition", name: "Passage condition 1", x: 0, y: 0, passageKind: "basic", from: { x: 3, y: 3, level: 0 }, to: { x: 4, y: 3, level: 0 }, condition: { type: "compare", variable: NO_VARIABLE, op: "ge", value: 1 } }]);
    useMazeStore.getState().unplaceScenarioComponent("pe");
    useMazeStore.getState().unplaceScenarioComponent("pc");
    const byId = Object.fromEntries(useMazeStore.getState().scenarioComponents.map((c) => [c.id, c]));
    expect(byId.pe.unplaced).toBe(true);
    expect(byId.pc.unplaced).toBe(true);
    expect(passageComponentOnSide(useMazeStore.getState().scenarioComponents, [1, 1], [2, 1], 0)).toBeUndefined();
  });

  it("new cards go down the diagonal: 0,0, then 20,20, then 40,40 to the first free spot", () => {
    expect(freeCardPosition([])).toEqual({ x: 0, y: 0 });
    expect(freeCardPosition([{ x: 0, y: 0 }])).toEqual({ x: 20, y: 20 });
    expect(freeCardPosition([{ x: 0, y: 0 }, { x: 20, y: 20 }, { x: 10, y: 40 }])).toEqual({ x: 40, y: 40 });
    expect(freeCardPosition([{ x: 20, y: 20 }])).toEqual({ x: 0, y: 0 });
  });

  it("a new component takes a free card position, not the spot of another card", () => {
    setComponents([nodeEvent({ x: 0, y: 0 })]);
    useMazeStore.getState().openPresetScenarioPlacePrompt({ target: "cell", cell: { x: 7, y: 7, level: 0 } });
    useMazeStore.getState().choosePresetScenarioComponent({ kind: "node_event" });
    const cards = useMazeStore.getState().scenarioComponents;
    const made = cards[cards.length - 1];
    expect(cards.filter((c) => c.x === made.x && c.y === made.y)).toHaveLength(1);
  });
});

describe("an event on a one-way side gets a callout (GitHub issue #1176)", () => {
  const cells: [number, number][] = [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]];
  const cfg = fieldOf("square", { shape: "custom", points: cells });
  warmCartesianCache(cfg, null);
  const component: ScenarioComponent = passageEvent({ from: { x: 0, y: 0, level: 0 }, to: { x: 1, y: 0, level: 0 }, event: { variable: 0, delta: 1, apply: "first_visit" } });
  const place = (wallEdges: WallEdge[]) => placePresetScenarioEvents(
    [component], 0, { cfg, fieldCells: cells, teleportEdges: [], verticalMarkers: [], wallEdges }, new Set([0]), undefined,
  );

  it("the one-way indicator is an obstacle: the marker leaves the side with a callout line", () => {
    const oneWay: WallEdge = { a: [0, 0], b: [1, 0], kind: "forward", style: "solid", oneWayDir: { dx: 1, dy: 0 } };
    expect(place([]).markers[0].passage?.anchor).toBeUndefined();
    expect(place([oneWay]).markers[0].passage?.anchor).toBeDefined();
  });
});
