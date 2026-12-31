import { describe, it, expect } from "vitest";
import type { NodeDto, ScenarioConfig } from "../wasm/types";
import { warmCartesianCache } from "../domain/cartesianCache";
import { getCellCenter } from "../domain/tessellationGeometry";
import { fieldOf } from "./fieldConfigFixtures";
import {
  passageFit, passageSideScale, placeScenarioPassageEvents, scenarioPassageEventMarkers, type PassagePlacementInput,
} from "../domain/selectors/mazeSelectors/scenarioPassageEvents";
import { listScenarioEvents, resolveScenarioNodeEvents, buildScenarioNodeEventMarkers, type ScenarioNodeEvent } from "../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { scenarioCalloutColor } from "../pixi/imageExport/scenarioNodeEventData";
import { mergeScenarioNodeEvents } from "../store/scenarioNodeEventStyle";
import { validateScenarioNodeEventSettings } from "../store/projectExport/validateImageExport";
import { DEFAULT_SCENARIO_NODE_EVENT_SETTINGS as D } from "../store/slices/imageExportDefaults";

const COLUMNS = 5;
const ROWS = 3;
const cells: [number, number][] = [];
for (let x = 0; x < COLUMNS; x++) for (let y = 0; y < ROWS; y++) cells.push([x, y]);
const cfg = fieldOf("square", { shape: "custom", points: cells });
warmCartesianCache(cfg, null);

// Node ids: the cell (x, y) is node `y * COLUMNS + x`.
const cellOfNode = (id: number): [number, number] => [id % COLUMNS, Math.floor(id / COLUMNS)];
const nodeAt = (x: number, y: number) => y * COLUMNS + x;
const passageEvent = (from: number, to: number, variable = 0): ScenarioNodeEvent => ({ nodeId: to, fromNode: from, variable, delta: 1, repeatable: false });
const center = (x: number, y: number): [number, number] => {
  const c = getCellCenter(x, y, cfg);
  return [c.x, c.y];
};
const settings = { calloutMode: "when_needed" as const, maxCalloutLength: 2, lineWidth: 1.5 };

const input = (events: ScenarioNodeEvent[], over: Partial<PassagePlacementInput> = {}): PassagePlacementInput => ({
  events, nodeCell: cellOfNode, cfg, fieldCells: cells, occupied: [], obstacles: [], settings, markerRadius: () => 8, ...over,
});

describe("passageSideScale and passageFit", () => {
  it("shrinks a short side against the cell size, never up", () => {
    expect(passageSideScale(20)).toBe(0.5);
    expect(passageSideScale(40)).toBe(1);
    expect(passageSideScale(80)).toBe(1);
  });

  it("scales the marker for marker/all and the labels for all only", () => {
    expect(passageFit("none", 0.5)).toEqual({ marker: 1, labels: 1 });
    expect(passageFit("marker", 0.5)).toEqual({ marker: 0.5, labels: 1 });
    expect(passageFit("all", 0.5)).toEqual({ marker: 0.5, labels: 0.5 });
  });
});

describe("placeScenarioPassageEvents", () => {
  const a = nodeAt(1, 1);
  const b = nodeAt(2, 1);

  it("keeps a lone event on its side, with no callout", () => {
    const [placement] = placeScenarioPassageEvents(input([passageEvent(a, b)]));
    expect(placement.anchor).toBeUndefined();
    expect(placement.noFreeCell).toBe(false);
    expect(placement.pos[0]).toBeCloseTo((center(1, 1)[0] + center(2, 1)[0]) / 2);
    expect(placement.pos[1]).toBeCloseTo(center(1, 1)[1]);
  });

  it("ignores node events and events whose cells share no side or are the same", () => {
    const nodeEvent: ScenarioNodeEvent = { nodeId: a, variable: 0, delta: 1, repeatable: false };
    expect(placeScenarioPassageEvents(input([nodeEvent, passageEvent(a, nodeAt(4, 2)), passageEvent(a, a)]))).toEqual([]);
  });

  it("gives every event of a crowded side its own cell, the passage's own cells first, in both directions", () => {
    const placed = placeScenarioPassageEvents(input([passageEvent(a, b, 0), passageEvent(b, a, 1)]));
    expect(placed).toHaveLength(2);
    expect(placed.every((p) => p.anchor !== undefined)).toBe(true);
    expect(new Set(placed.map((p) => p.pos.join(","))).size).toBe(2);
    for (const p of placed) expect([center(1, 1).join(","), center(2, 1).join(",")]).toContain(p.pos.join(","));
  });

  it("leads every event of a side to one attach point, clear of an obstacle on the side", () => {
    const mid = [(center(1, 1)[0] + center(2, 1)[0]) / 2, center(1, 1)[1]];
    const placed = placeScenarioPassageEvents(input([passageEvent(a, b, 0), passageEvent(a, b, 1)], { obstacles: [{ x: mid[0], y: mid[1], r: 6 }] }));
    expect(placed[0].anchor).toEqual(placed[1].anchor);
    expect(Math.hypot(placed[0].anchor![0] - mid[0], placed[0].anchor![1] - mid[1])).toBeGreaterThan(6);
  });

  it("goes outward ring by ring and is deterministic", () => {
    const events = [passageEvent(a, b, 0), passageEvent(a, b, 1), passageEvent(a, b, 2)];
    const first = placeScenarioPassageEvents(input(events));
    expect(placeScenarioPassageEvents(input(events))).toEqual(first);
    const ring0 = [center(1, 1).join(","), center(2, 1).join(",")];
    expect(first.filter((p) => ring0.includes(p.pos.join(",")))).toHaveLength(2);
    expect(first.filter((p) => !p.noFreeCell && !ring0.includes(p.pos.join(",")))).toHaveLength(1);
  });

  it("skips occupied cells and reports no free cell when the rings run out", () => {
    const events = [passageEvent(a, b)];
    const always = { ...settings, calloutMode: "always" as const };
    const [stuck] = placeScenarioPassageEvents(input(events, { settings: always, fieldCells: [[1, 1], [2, 1]], occupied: [center(1, 1), center(2, 1)] }));
    expect(stuck.noFreeCell).toBe(true);
    expect(stuck.anchor).toBeUndefined();
    const [skipping] = placeScenarioPassageEvents(input(events, { settings: always, occupied: [center(1, 1)] }));
    expect(skipping.pos).toEqual(center(2, 1));
  });

  it("skips a cell whose marker would leave no visible line to the side, whatever the tessellation", () => {
    const always = { ...settings, calloutMode: "always" as const };
    const [near] = placeScenarioPassageEvents(input([passageEvent(a, b)], { settings: always, markerRadius: () => 18 }));
    // The cells' centers lie 20 from the side: 18 of marker leaves 2, under the minimum, so the callout goes a ring out.
    expect([center(1, 1).join(","), center(2, 1).join(",")]).not.toContain(near.pos.join(","));
    expect(near.noFreeCell).toBe(false);
    const [none] = placeScenarioPassageEvents(input([passageEvent(a, b)], { settings: { ...always, maxCalloutLength: 1 }, markerRadius: () => 18 }));
    expect(none.noFreeCell).toBe(true);
  });

  it("makes callouts for a lone event under always, none under never, and for a side with an obstacle under when_needed", () => {
    const events = [passageEvent(a, b)];
    expect(placeScenarioPassageEvents(input(events, { settings: { ...settings, calloutMode: "always" } }))[0].anchor).toBeDefined();
    const crowdedEvents = [passageEvent(a, b, 0), passageEvent(a, b, 1)];
    expect(placeScenarioPassageEvents(input(crowdedEvents, { settings: { ...settings, calloutMode: "never" } })).every((p) => p.anchor === undefined)).toBe(true);
    const mid = [(center(1, 1)[0] + center(2, 1)[0]) / 2, center(1, 1)[1]];
    const withObstacle = placeScenarioPassageEvents(input(events, { obstacles: [{ x: mid[0], y: mid[1], r: 4 }] }))[0];
    expect(withObstacle.anchor).toBeDefined();
    expect(Math.hypot(withObstacle.anchor![0] - mid[0], withObstacle.anchor![1] - mid[1])).toBeGreaterThan(4);
  });

  it("puts callouts in cells of the field only", () => {
    const corner = [passageEvent(nodeAt(0, 0), nodeAt(1, 0), 0), passageEvent(nodeAt(0, 0), nodeAt(1, 0), 1), passageEvent(nodeAt(0, 0), nodeAt(1, 0), 2)];
    const inField = new Set(cells.map(([x, y]) => center(x, y).join(",")));
    for (const p of placeScenarioPassageEvents(input(corner)).filter((q) => q.anchor)) expect(inField.has(p.pos.join(","))).toBe(true);
  });
});

describe("scenarioPassageEventMarkers", () => {
  it("scales a marker on a side by the scaling and never a callout marker", () => {
    const a = nodeAt(1, 1);
    const b = nodeAt(2, 1);
    const [lone] = placeScenarioPassageEvents(input([passageEvent(a, b)]));
    const [onSide] = scenarioPassageEventMarkers([{ ...lone, sideScale: 0.5 }], "marker");
    expect(onSide.passage?.fit).toEqual({ marker: 0.5, labels: 1 });
    const [called] = placeScenarioPassageEvents(input([passageEvent(a, b)], { settings: { ...settings, calloutMode: "always" } }));
    const [callout] = scenarioPassageEventMarkers([{ ...called, sideScale: 0.5 }], "all");
    expect(callout.passage?.fit).toEqual({ marker: 1, labels: 1 });
    expect(callout.passage?.anchor).toBeDefined();
    expect(callout.pos).toBe(called.pos);
  });
});

describe("passage events in the scenario", () => {
  const nodes = [0, 1, 2].map((x) => ({ id: x + 1, x, y: 0, level: 0 }) as NodeDto);
  const scenario: ScenarioConfig = {
    variables: [{ id: 0, initial: 0 }],
    node_events: [{ node: { point: [0, 0] }, events: [{ var: 0, delta: 1, apply: "first_visit" }] }],
    passage_events: [
      { from: { point: [0, 0] }, to: { point: [1, 0] }, kind: "basic", events: [{ var: 0, delta: 2, apply: "every_visit" }] },
      { from: { point: [1, 0] }, to: { point: [2, 0] }, kind: "teleport", events: [{ var: 0, delta: 5, apply: "every_visit" }] },
    ],
  };

  it("resolves a basic passage's events with fromNode and ignores the other kinds", () => {
    expect(resolveScenarioNodeEvents(scenario, nodes, {})).toEqual([
      { nodeId: 1, variable: 0, delta: 1, repeatable: false },
      { nodeId: 2, fromNode: 1, variable: 0, delta: 2, repeatable: true },
    ]);
  });

  it("lists the events of basic passages too", () => {
    expect(listScenarioEvents(scenario)).toEqual([{ variable: 0, delta: 1, repeatable: false }, { variable: 0, delta: 2, repeatable: true }]);
  });

  it("keeps passage events out of the node markers", () => {
    const events = resolveScenarioNodeEvents(scenario, nodes, {});
    const markers = buildScenarioNodeEventMarkers(events, new Map(nodes.map((n) => [n.id, n])), [], cfg);
    expect(markers.every((m) => m.fromNode === undefined)).toBe(true);
    expect(markers).toHaveLength(1);
  });
});

describe("scenarioCalloutColor", () => {
  const style = { showBody: true, borderWidth: 2, borderColor: 0x111111, fillColor: 0x222222, pictogram: "key", pictogramColor: 0x333333 };
  const pick = (over: Partial<typeof style>, colorMode: "adaptive" | "constant" = "adaptive") =>
    scenarioCalloutColor({ style: { ...style, ...over }, borderBySign: false } as never, { colorMode, lineColor: 0x999999 });

  it("takes the border, else the body, else the pictogram, else the constant color", () => {
    expect(pick({})).toBe(0x111111);
    expect(pick({ borderWidth: 0 })).toBe(0x222222);
    expect(pick({ borderWidth: 0, showBody: false })).toBe(0x333333);
    expect(pick({ borderWidth: 0, showBody: false, pictogram: "none" })).toBe(0x999999);
  });

  it("uses the constant color in constant mode", () => {
    expect(pick({}, "constant")).toBe(0x999999);
  });
});

describe("passage settings", () => {
  it("merges a partial patch into the current settings", () => {
    expect(mergeScenarioNodeEvents(D, { passage: { calloutMode: "never" } }).passage).toEqual({ ...D.passage, calloutMode: "never" });
  });

  it("reads valid fields, falls back on junk and clamps the numbers", () => {
    const read = validateScenarioNodeEventSettings({ passage: { scaling: "all", calloutMode: "bad", maxCalloutLength: 0.2, lineWidth: -3, cornerStyle: "miter", colorMode: "constant", lineColor: 0x123456 } }, "p", D);
    expect(read.passage).toEqual({ ...D.passage, scaling: "all", maxCalloutLength: 1, lineWidth: 0, cornerStyle: "miter", colorMode: "constant", lineColor: 0x123456 });
    expect(validateScenarioNodeEventSettings({}, "p", D).passage).toEqual(D.passage);
  });
});

describe("maxCalloutLength counts layers", () => {
  it("1 searches only the passage's own two cells, 2 adds their neighbors", () => {
    const a = nodeAt(1, 1);
    const b = nodeAt(2, 1);
    const events = [passageEvent(a, b, 0), passageEvent(a, b, 1), passageEvent(a, b, 2)];
    const always = { ...settings, calloutMode: "always" as const };
    const one = placeScenarioPassageEvents(input(events, { settings: { ...always, maxCalloutLength: 1 } }));
    expect(one.filter((p) => p.noFreeCell)).toHaveLength(1);
    const two = placeScenarioPassageEvents(input(events, { settings: { ...always, maxCalloutLength: 2 } }));
    expect(two.filter((p) => p.noFreeCell)).toHaveLength(0);
  });
});

describe("warningTarget", () => {
  it("highlights the node of a node event and the side of a passage event", async () => {
    const { warningTarget } = await import("../pixi/selectors/exportScenarioWarnings");
    expect(warningTarget({ nodeId: 4 })).toEqual({ nodes: [4], edges: [] });
    expect(warningTarget({ nodeId: 4, fromNode: 3 })).toEqual({ nodes: [], edges: [[3, 4]] });
  });
});

describe("markers sharing a side line up along it", () => {
  it("the layout puts them on the side's direction, not in a horizontal row", async () => {
    const { applyMarkerLayout } = await import("../domain/selectors/mazeSelectors/markerLayout");
    const vertical = nodeAt(1, 1);
    const below = nodeAt(2, 1);
    const placed = placeScenarioPassageEvents(input([passageEvent(vertical, below, 0), passageEvent(vertical, below, 1)], { settings: { ...settings, calloutMode: "never" } }));
    const markers = scenarioPassageEventMarkers(placed, "none");
    const layout = applyMarkerLayout({
      markers: [], teleportEdges: [], verticalMarkers: [], teleportRadius: 0, verticalRadius: () => 0, eventMarkers: markers, eventRadius: () => 6,
    }, { mode: "row", spacing: 2, scale: 1 });
    const [p, q] = layout.eventMarkers.map((m) => m.pos);
    expect(Math.abs(p[0] - q[0])).toBeLessThan(1e-9);
    expect(Math.abs(p[1] - q[1])).toBeGreaterThan(1);
  });
});
