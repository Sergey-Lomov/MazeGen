import { beforeEach, describe, expect, it } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { parseAndValidate } from "../store/projectExport";
import { scenarioProjectState, scenarioTransientUi } from "../store/slices/scenarioSlice";
import { canRemoveComponent, defaultScenarioMap, indexedComponentName, withComponentAdded, withComponentRemoved, withLinkAdded } from "../scenario/scenarioModel";
import { SCENARIO_CARD_HEIGHT, SCENARIO_CARD_WIDTH, cardEdgePoint, linkSegment, snapCard } from "../scenario/scenarioGeometry";
import { scenarioToolForShortcut, scenarioToolShortcut } from "../scenario/scenarioShortcuts";
import { makeState, toJson } from "./projectExportKit";

describe("scenario model", () => {
  it("links the start to the finish from the beginning", () => {
    const map = defaultScenarioMap();
    expect(map.links).toEqual([{ id: "scenario_link_1", from: map.components[0].id, to: map.components[1].id }]);
    expect(withLinkAdded(map, map.components[0].id, map.components[1].id)).toBe(map);
  });

  it("starts with one start and one finish that cannot be removed", () => {
    const map = defaultScenarioMap();
    const [start, finish] = map.components;
    expect(canRemoveComponent(map, start.id)).toBe(false);
    expect(canRemoveComponent(map, finish.id)).toBe(false);
    expect(withComponentRemoved(map, start.id)).toBe(map);
  });

  it("removes a start once another one exists, with its links", () => {
    const { map: two, id } = withComponentAdded(defaultScenarioMap(), "start", "Start 2", 10, 10);
    const linked = withLinkAdded(two, id, two.components[1].id);
    expect(linked.links).toHaveLength(2);
    const removed = withComponentRemoved(linked, id);
    expect(removed.components.some((c) => c.id === id)).toBe(false);
    expect(removed.links).toHaveLength(1);
    expect(removed.links.every((l) => l.from !== id && l.to !== id)).toBe(true);
  });

  it("ignores self, unknown and repeated links but allows the opposite direction", () => {
    const map = defaultScenarioMap();
    const [a, b] = map.components.map((c) => c.id);
    expect(withLinkAdded(map, a, a)).toBe(map);
    expect(withLinkAdded(map, a, "nope")).toBe(map);
    expect(withLinkAdded(map, a, b)).toBe(map);
    expect(withLinkAdded(map, b, a).links).toHaveLength(2);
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
  it("leaves a card through its border towards the target", () => {
    const from = { x: 0, y: 0 };
    expect(cardEdgePoint(from, { x: 500, y: 0 })).toEqual({ x: SCENARIO_CARD_WIDTH / 2, y: 0 });
    expect(cardEdgePoint(from, { x: 0, y: -500 })).toEqual({ x: 0, y: -SCENARIO_CARD_HEIGHT / 2 });
    const { start, end } = linkSegment(from, { x: 300, y: 0 });
    expect(start.x).toBe(SCENARIO_CARD_WIDTH / 2);
    expect(end.x).toBe(300 - SCENARIO_CARD_WIDTH / 2);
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

  it("links two components with the link tool and removes the selected link", () => {
    const s = () => useMazeStore.getState();
    const [a, b] = s().scenarioComponents.map((c) => c.id);
    s().setScenarioTool("link");
    s().pickScenarioLinkComponent(a);
    s().pickScenarioLinkComponent(b);
    expect(s().scenarioLinks).toMatchObject([{ from: a, to: b }]);
    s().selectScenario({ kind: "link", id: s().scenarioLinks[0].id });
    s().removeScenarioSelection();
    expect(s().scenarioLinks).toHaveLength(0);
  });
});

describe("scenario in the project file", () => {
  it("round-trips components, links, positions and counters", () => {
    let map = defaultScenarioMap();
    map = withLinkAdded(map, map.components[0].id, map.components[1].id);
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

  it("rejects a link to an unknown component", () => {
    const raw = toJson(makeState());
    raw.scenarioMap.links = [{ id: "scenario_link_1", from: "x", to: raw.scenarioMap.components[0].id }];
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
    for (const tool of ["start", "finish", "node_event", "passage_event", "passage_condition", "link"] as const) {
      const [key] = scenarioToolShortcut(tool);
      expect(scenarioToolForShortcut({ code: `Key${key}` })).toBe(tool);
    }
    expect(scenarioToolForShortcut({ code: "KeyZ" })).toBeUndefined();
  });
});

describe("scenario validation details", () => {
  const rawScenario = () => toJson(makeState()).scenarioMap;

  it("raises counters above the saved ids and drops self and repeated links", () => {
    const raw = toJson(makeState());
    const [a, b] = raw.scenarioMap.components.map((c: { id: string }) => c.id);
    raw.scenarioMap.components.push({ id: "scenario_component_9", kind: "node_event", name: "N", x: 1, y: 1 });
    raw.scenarioMap.links = [
      { id: "scenario_link_7", from: a, to: b },
      { id: "scenario_link_8", from: a, to: b },
      { id: "scenario_link_3", from: b, to: b },
    ];
    raw.scenarioMap.nextComponentNumber = 2;
    raw.scenarioMap.nextLinkNumber = 2;
    const loaded = parseAndValidate(raw).scenarioMap!;
    expect(loaded.nextComponentNumber).toBe(10);
    expect(loaded.nextLinkNumber).toBe(9);
    expect(loaded.links.map((l) => l.id)).toEqual(["scenario_link_7"]);
  });

  it("rejects an unknown kind, a duplicate id and a bad counter", () => {
    const kind = toJson(makeState());
    kind.scenarioMap.components[0].kind = "boss";
    expect(() => parseAndValidate(kind)).toThrow(/kind/);
    const dup = toJson(makeState());
    dup.scenarioMap.components[1].id = dup.scenarioMap.components[0].id;
    expect(() => parseAndValidate(dup)).toThrow(/scenario component id/);
    const counter = toJson(makeState());
    counter.scenarioMap.nextLinkNumber = 0;
    expect(() => parseAndValidate(counter)).toThrow(/positive integer/);
    expect(rawScenario().components).toHaveLength(2);
  });
});

describe("scenario link source", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...scenarioProjectState(), ...scenarioTransientUi });
  });

  it("drops the link source on a second pick of it and when its component is removed", () => {
    const s = () => useMazeStore.getState();
    s().addScenarioComponent("node_event", 10, 10);
    const [, , extra] = s().scenarioComponents.map((c) => c.id);
    s().pickScenarioLinkComponent(extra);
    expect(s().scenarioLinkSource).toBe(extra);
    s().pickScenarioLinkComponent(extra);
    expect(s().scenarioLinkSource).toBeNull();
    s().pickScenarioLinkComponent(extra);
    s().removeScenarioComponent(extra);
    expect(s().scenarioLinkSource).toBeNull();
    expect(s().scenarioSelection).toBeNull();
  });
});
