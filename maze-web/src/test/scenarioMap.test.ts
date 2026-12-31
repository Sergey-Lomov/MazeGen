import { beforeEach, describe, expect, it } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { parseAndValidate } from "../store/projectExport";
import { scenarioProjectState, scenarioTransientUi } from "../store/slices/scenarioSlice";
import { canRemoveComponent, defaultScenarioMap, indexedComponentName, withComponentAdded, withComponentRemoved, withRouteConstraintAdded } from "../scenario/scenarioModel";
import { SCENARIO_CARD_HEIGHT, SCENARIO_CARD_WIDTH, SCENARIO_MAX_ZOOM, cardEdgePoint, cardSizeForContent, fitScenarioView, routeConstraintSegment, snapCard, zoomScenarioViewAt } from "../scenario/scenarioGeometry";
import { scenarioToolForShortcut, scenarioToolShortcut } from "../scenario/scenarioShortcuts";
import { makeState, toJson } from "./projectExportKit";
import { resetNotifications, useNotificationStore } from "../notifications/notificationStore";
import { ROUTE_CONSTRAINT_DUPLICATE } from "../notifications/scenarioNotifications";

describe("scenario model", () => {
  it("constrains the route from the start to the finish from the beginning", () => {
    const map = defaultScenarioMap();
    expect(map.routeConstraints).toEqual([{ id: "scenario_route_constraint_1", from: map.components[0].id, to: map.components[1].id }]);
    expect(withRouteConstraintAdded(map, map.components[0].id, map.components[1].id)).toBe(map);
  });

  it("starts with one start and one finish that cannot be removed", () => {
    const map = defaultScenarioMap();
    const [start, finish] = map.components;
    expect(canRemoveComponent(map, start.id)).toBe(false);
    expect(canRemoveComponent(map, finish.id)).toBe(false);
    expect(withComponentRemoved(map, start.id)).toBe(map);
  });

  it("removes a start once another one exists, with its route constraints", () => {
    const { map: two, id } = withComponentAdded(defaultScenarioMap(), "start", "Start 2", 10, 10);
    const constrained = withRouteConstraintAdded(two, id, two.components[1].id);
    expect(constrained.routeConstraints).toHaveLength(2);
    const removed = withComponentRemoved(constrained, id);
    expect(removed.components.some((c) => c.id === id)).toBe(false);
    expect(removed.routeConstraints).toHaveLength(1);
    expect(removed.routeConstraints.every((c) => c.from !== id && c.to !== id)).toBe(true);
  });

  it("ignores self, unknown and repeated route constraints, also in the opposite direction", () => {
    const map = defaultScenarioMap();
    const [a, b] = map.components.map((c) => c.id);
    expect(withRouteConstraintAdded(map, a, a)).toBe(map);
    expect(withRouteConstraintAdded(map, a, "nope")).toBe(map);
    expect(withRouteConstraintAdded(map, a, b)).toBe(map);
    expect(withRouteConstraintAdded(map, b, a)).toBe(map);
  });
});

describe("scenario names", () => {
  it("numbers new components by type, reusing the smallest free number", () => {
    const s = () => useMazeStore.getState();
    useMazeStore.setState({ ...scenarioProjectState(defaultScenarioMap()), ...scenarioTransientUi });
    s().addScenarioComponent("passage_event", 10, 10);
    s().addScenarioComponent("passage_event", 20, 20);
    const names = () => s().scenarioComponents.map((c) => c.name);
    expect(names().slice(2)).toEqual([expect.stringMatching(/ 1$/), expect.stringMatching(/ 2$/)]);
    const first = s().scenarioComponents[2].id;
    s().removeScenarioComponent(first);
    s().addScenarioComponent("passage_event", 30, 30);
    expect(names().filter((n) => n.endsWith(" 1"))).toHaveLength(3);
    expect(indexedComponentName(defaultScenarioMap(), "Start")).toBe("Start 2");
  });
});

describe("scenario geometry", () => {
  it("sizes a card by its content between 200 and 300 px", () => {
    expect(cardSizeForContent(50).width).toBe(200);
    expect(cardSizeForContent(250.2).width).toBe(251);
    expect(cardSizeForContent(900).width).toBe(300);
    expect(cardEdgePoint({ x: 0, y: 0 }, { x: 500, y: 0 }, cardSizeForContent(300)).x).toBe(150);
  });

  it("leaves a card through its border towards the target", () => {
    const from = { x: 0, y: 0 };
    expect(cardEdgePoint(from, { x: 500, y: 0 })).toEqual({ x: SCENARIO_CARD_WIDTH / 2, y: 0 });
    expect(cardEdgePoint(from, { x: 0, y: -500 })).toEqual({ x: 0, y: -SCENARIO_CARD_HEIGHT / 2 });
    const { start, end } = routeConstraintSegment(from, { x: 300, y: 0 });
    expect(start.x).toBeCloseTo(SCENARIO_CARD_WIDTH / 2);
    expect(end.x).toBeCloseTo(300 - SCENARIO_CARD_WIDTH / 2);
  });
});

describe("scenario snap", () => {
  const w = SCENARIO_CARD_WIDTH;
  const h = SCENARIO_CARD_HEIGHT;
  it("snaps a border to a border of another card within the threshold, per axis", () => {
    const other = { x: 300, y: 100 };
    // The left border (x - w/2) comes within 3 px of the other's right border (300 + w/2).
    expect(snapCard({ x: 300 + w + 3, y: 100 + h * 3 }, [other]).position).toEqual({ x: 300 + w, y: 100 + h * 3 });
    // The top border snaps to the other's top border, the x stays free.
    expect(snapCard({ x: 900, y: 100 - 5 }, [other]).position).toEqual({ x: 900, y: 100 });
  });

  it("leaves a card alone when no border is near", () => {
    expect(snapCard({ x: 700, y: 500 }, [{ x: 300, y: 100 }]).position).toEqual({ x: 700, y: 500 });
    expect(snapCard({ x: 5, y: 5 }, []).position).toEqual({ x: 5, y: 5 });
  });
});

describe("scenario store", () => {
  beforeEach(() => {
    resetNotifications();
    useMazeStore.setState({ ...scenarioProjectState(), ...scenarioTransientUi });
  });

  it("keeps the last start and finish, renames with trimming and moves cards", () => {
    const s = () => useMazeStore.getState();
    const [start] = s().scenarioComponents;
    s().removeScenarioComponent(start.id);
    expect(s().scenarioComponents).toHaveLength(2);
    s().renameScenarioComponent(start.id, "  Entrance ");
    expect(s().scenarioComponents[0].name).toBe("Entrance");
    s().renameScenarioComponent(start.id, "   ");
    expect(s().scenarioComponents[0].name).toBe("Entrance");
    s().moveScenarioComponent(start.id, 77, 88);
    expect(s().scenarioComponents[0]).toMatchObject({ x: 77, y: 88 });
  });

  it("joins two components with the route constraint tool and removes the selected one", () => {
    const s = () => useMazeStore.getState();
    const [a, b] = s().scenarioComponents.map((c) => c.id);
    s().setScenarioTool("route_constraint");
    s().pickScenarioRouteConstraintComponent(a);
    s().pickScenarioRouteConstraintComponent(b);
    // The default map already joins the start to the finish: no second one, in either direction.
    expect(s().scenarioRouteConstraints).toHaveLength(1);
    s().pickScenarioRouteConstraintComponent(b);
    s().pickScenarioRouteConstraintComponent(a);
    expect(s().scenarioRouteConstraints).toHaveLength(1);
    expect(useNotificationStore.getState().notices.map((n) => n.code)).toEqual([ROUTE_CONSTRAINT_DUPLICATE]);
    expect(s().scenarioRouteConstraintSource).toBeNull();
    s().selectScenario({ kind: "route_constraint", id: s().scenarioRouteConstraints[0].id });
    s().removeScenarioSelection();
    expect(s().scenarioRouteConstraints).toHaveLength(1);
    s().cancelRemoveScenarioRouteConstraint();
    s().removeScenarioSelection();
    s().confirmRemoveScenarioRouteConstraint();
    expect(s().scenarioRouteConstraints).toHaveLength(0);
    s().pickScenarioRouteConstraintComponent(b);
    s().pickScenarioRouteConstraintComponent(a);
    expect(s().scenarioRouteConstraints).toMatchObject([{ from: b, to: a }]);
  });
});

describe("scenario in the project file", () => {
  it("round-trips components, route constraints, positions and counters", () => {
    let map = defaultScenarioMap();
    map = withRouteConstraintAdded(map, map.components[0].id, map.components[1].id);
    const added = withComponentAdded(map, "node_event", "Door", 55, 66);
    const state = makeState({ ...scenarioProjectState(added.map) });
    const loaded = parseAndValidate(toJson(state));
    expect(loaded.scenarioMap).toEqual(added.map);
  });

  it("loads a file without a scenario map and rejects a map without a finish", () => {
    const raw = toJson(makeState());
    delete raw.scenarioMap;
    expect(parseAndValidate(raw).scenarioMap).toBeUndefined();
    const bad = toJson(makeState());
    bad.scenarioMap.components = bad.scenarioMap.components.filter((c: { kind: string }) => c.kind !== "finish");
    expect(() => parseAndValidate(bad)).toThrow(/finish/);
  });

  it("rejects a route constraint to an unknown component", () => {
    const raw = toJson(makeState());
    raw.scenarioMap.routeConstraints = [{ id: "scenario_route_constraint_1", from: "x", to: raw.scenarioMap.components[0].id }];
    expect(() => parseAndValidate(raw)).toThrow(/unknown component/);
  });
});

describe("scenario snap equal spacing", () => {
  const w = SCENARIO_CARD_WIDTH;

  it("snaps to equal margins between two neighbors", () => {
    const left = { x: 100, y: 100 };
    const right = { x: 100 + 2 * w + 100, y: 100 };
    const mid = (left.x + right.x) / 2;
    const r = snapCard({ x: mid + 4, y: 100 }, [left, right]);
    expect(r.position.x).toBe(mid);
    expect(r.guides.filter((g) => g.kind === "gap")).toHaveLength(2);
  });

  it("snaps a gap to a gap between two other cards", () => {
    const a = { x: 100, y: 100 };
    const b = { x: 100 + w + 40, y: 100 };
    const r = snapCard({ x: b.x + w + 40 + 5, y: 100 }, [a, b]);
    expect(r.position.x).toBe(b.x + w + 40);
  });

  it("finds a row's gap although cards of another row interleave along the axis", () => {
    const a = { x: 100, y: 100 };
    const b = { x: 100 + w + 40, y: 100 };
    const otherRow = { x: 100 + w / 2 + 20, y: 600 };
    const r = snapCard({ x: b.x + w + 40 + 5, y: 100 }, [a, otherRow, b]);
    expect(r.position.x).toBe(b.x + w + 40);
  });

  it("returns border guides for aligned borders", () => {
    const r = snapCard({ x: 300 + 3, y: 400 }, [{ x: 300, y: 100 }]);
    expect(r.position.x).toBe(300);
    expect(r.guides.some((g) => g.kind === "line" && g.x1 === g.x2)).toBe(true);
  });
});

describe("scenario shortcuts", () => {
  it("maps every tool to a key and back, and ignores other keys", () => {
    for (const tool of ["start", "finish", "node_event", "passage_event", "passage_condition", "route_constraint"] as const) {
      const [key] = scenarioToolShortcut(tool);
      expect(scenarioToolForShortcut({ code: `Key${key}` })).toBe(tool);
    }
    expect(scenarioToolForShortcut({ code: "KeyZ" })).toBeUndefined();
  });
});

describe("scenario validation details", () => {
  const rawScenario = () => toJson(makeState()).scenarioMap;

  it("raises counters above the saved ids and drops self and repeated route constraints", () => {
    const raw = toJson(makeState());
    const [a, b] = raw.scenarioMap.components.map((c: { id: string }) => c.id);
    raw.scenarioMap.components.push({ id: "scenario_component_9", kind: "node_event", name: "N", x: 1, y: 1 });
    raw.scenarioMap.routeConstraints = [
      { id: "scenario_route_constraint_7", from: a, to: b },
      { id: "scenario_route_constraint_8", from: a, to: b },
      { id: "scenario_route_constraint_3", from: b, to: b },
      { id: "scenario_route_constraint_4", from: b, to: a },
    ];
    raw.scenarioMap.nextComponentNumber = 2;
    raw.scenarioMap.nextRouteConstraintNumber = 2;
    const loaded = parseAndValidate(raw).scenarioMap!;
    expect(loaded.nextComponentNumber).toBe(10);
    expect(loaded.nextRouteConstraintNumber).toBe(9);
    expect(loaded.routeConstraints.map((l) => l.id)).toEqual(["scenario_route_constraint_7"]);
  });

  it("rejects an unknown kind, a duplicate id and a bad counter", () => {
    const kind = toJson(makeState());
    kind.scenarioMap.components[0].kind = "boss";
    expect(() => parseAndValidate(kind)).toThrow(/kind/);
    const dup = toJson(makeState());
    dup.scenarioMap.components[1].id = dup.scenarioMap.components[0].id;
    expect(() => parseAndValidate(dup)).toThrow(/scenario component id/);
    const counter = toJson(makeState());
    counter.scenarioMap.nextRouteConstraintNumber = 0;
    expect(() => parseAndValidate(counter)).toThrow(/1 or more/);
    expect(rawScenario().components).toHaveLength(2);
  });
});

describe("scenario selection after removals", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...scenarioProjectState(), ...scenarioTransientUi });
  });

  it("drops the selection of a route constraint once it is gone, with its own removal or with a component", () => {
    const s = () => useMazeStore.getState();
    s().addScenarioComponent("node_event", 10, 10);
    const [a, , c] = s().scenarioComponents.map((x) => x.id);
    s().addScenarioRouteConstraint(a, c);
    const id = s().scenarioRouteConstraints.find((x) => x.to === c)!.id;
    s().selectScenario({ kind: "route_constraint", id });
    s().removeScenarioRouteConstraint(id);
    expect(s().scenarioSelection).toBeNull();
    s().addScenarioRouteConstraint(a, c);
    s().selectScenario({ kind: "route_constraint", id: s().scenarioRouteConstraints.find((x) => x.to === c)!.id });
    s().removeScenarioComponent(c);
    expect(s().scenarioSelection).toBeNull();
  });
});

describe("scenario route constraint source", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...scenarioProjectState(), ...scenarioTransientUi });
  });

  it("drops the route constraint source on a second pick of it and when its component is removed", () => {
    const s = () => useMazeStore.getState();
    s().addScenarioComponent("node_event", 10, 10);
    const [, , extra] = s().scenarioComponents.map((c) => c.id);
    s().pickScenarioRouteConstraintComponent(extra);
    expect(s().scenarioRouteConstraintSource).toBe(extra);
    s().pickScenarioRouteConstraintComponent(extra);
    expect(s().scenarioRouteConstraintSource).toBeNull();
    s().pickScenarioRouteConstraintComponent(extra);
    s().removeScenarioComponent(extra);
    expect(s().scenarioRouteConstraintSource).toBeNull();
    expect(s().scenarioSelection).toBeNull();
  });
});

describe("scenario view", () => {
  const at = (x: number, y: number) => ({ x, y });

  it("fits a small map at 100% and centers it", () => {
    const view = fitScenarioView([at(100, 100), at(300, 100)], 1000, 600);
    expect(view.zoom).toBe(1);
    expect(view.panX + 200).toBeCloseTo(500);
    expect(view.panY + 100).toBeCloseTo(300);
  });

  it("zooms out to fit a wide map", () => {
    const view = fitScenarioView([at(0, 0), at(4000, 0)], 1000, 600);
    expect(view.zoom).toBeLessThan(0.25);
    expect(view.panX + 2000 * view.zoom).toBeCloseTo(500);
  });

  it("keeps the map point under the pointer while zooming", () => {
    const view = zoomScenarioViewAt({ zoom: 1, panX: 10, panY: 20 }, 2, 110, 120);
    expect(view).toEqual({ zoom: 2, panX: -90, panY: -80 });
    expect(zoomScenarioViewAt(view, 100, 0, 0).zoom).toBe(SCENARIO_MAX_ZOOM);
  });
});
