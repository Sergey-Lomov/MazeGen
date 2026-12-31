import { beforeEach, describe, expect, it } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { scenarioProjectState, scenarioTransientUi } from "../store/slices/scenarioSlice";
import { presetViewShown, scenarioMazeShown } from "../store/scenarioMazeView";
import { PANEL_BEHAVIOR } from "../store/panelBehavior";
import { defaultScenarioMap, withComponentAdded, withComponentPatched } from "../scenario/scenarioModel";
import {
  connectorsWithin, distanceToPolyline, elevatorPosition, pickSubjectOf, positionPatch, resolveTeleportPick, teleportPosition, teleportsAtCell, verticalPassagePosition,
} from "../scenario/scenarioPositionPick";
import { presetEndpoint } from "../domain/presetEndpoint";
import { resetNotifications, useNotificationStore } from "../notifications/notificationStore";
import { TELEPORT_PICK_AMBIGUOUS, notifyAmbiguousTeleportPick } from "../notifications/scenarioNotifications";
import * as m from "~/paraglide/messages";

const tp = (id: number, from: [number, number, number?], to: [number, number, number?], direction: "forward" | "backward" | "two_way" = "forward") => ({
  id, direction, from: presetEndpoint([from[0], from[1]], undefined, from[2]), to: presetEndpoint([to[0], to[1]], undefined, to[2]),
});

describe("scenario position pick helpers (GitHub issue #1166)", () => {
  it("finds the teleports with an end in a cell of a floor, either end", () => {
    const list = [tp(1, [0, 0], [3, 3]), tp(2, [3, 3], [5, 5, 1]), tp(3, [1, 1], [0, 0, 1])];
    expect(teleportsAtCell(list, [3, 3], 0).map((t) => t.id)).toEqual([1, 2]);
    expect(teleportsAtCell(list, [0, 0], 1).map((t) => t.id)).toEqual([3]);
    expect(teleportsAtCell(list, [9, 9], 0)).toEqual([]);
  });

  it("turns a backward teleport or vertical passage around, the passage runs from its second end", () => {
    expect(teleportPosition(tp(1, [0, 0], [1, 1]))).toEqual({ target: "passage", from: { x: 0, y: 0, level: 0 }, to: { x: 1, y: 1, level: 0 } });
    expect(teleportPosition(tp(1, [0, 0], [1, 1, 2], "backward"))).toEqual({ target: "passage", from: { x: 1, y: 1, level: 2 }, to: { x: 0, y: 0, level: 0 } });
    const passage = { id: 1, direction: "backward" as const, from: presetEndpoint([0, 0]), to: presetEndpoint([0, 0], undefined, 1) };
    expect(verticalPassagePosition(passage)).toEqual({ target: "passage", from: { x: 0, y: 0, level: 1 }, to: { x: 0, y: 0, level: 0 } });
  });

  it("pairs an elevator floor with the nearest floor above, else below", () => {
    const lift = { id: 1, floors: [presetEndpoint([2, 2]), presetEndpoint([2, 2], undefined, 1), presetEndpoint([2, 2], undefined, 3)] };
    expect(elevatorPosition(lift, 0)).toMatchObject({ from: { level: 0 }, to: { level: 1 } });
    expect(elevatorPosition(lift, 1)).toMatchObject({ from: { level: 1 }, to: { level: 3 } });
    expect(elevatorPosition(lift, 3)).toMatchObject({ from: { level: 3 }, to: { level: 1 } });
    expect(elevatorPosition(lift, 2)).toBeNull();
    expect(elevatorPosition({ id: 2, floors: [presetEndpoint([0, 0])] }, 0)).toBeNull();
  });

  it("measures the distance to a polyline and lists the connectors near a click, nearest first, one per teleport", () => {
    expect(distanceToPolyline([0, 0, 10, 0], 5, 3)).toBe(3);
    expect(distanceToPolyline([0, 0, 10, 0], 14, 3)).toBe(5);
    expect(distanceToPolyline([0, 0], 0, 0)).toBe(Infinity);
    const connectors = [
      { teleport: { id: 1 }, points: [0, 10, 10, 10] },
      { teleport: { id: 2 }, points: [0, 2, 10, 2] },
      { teleport: { id: 2 }, points: [0, 3, 10, 3] },
      { teleport: { id: 3 }, points: [0, 40, 10, 40] },
    ];
    expect(connectorsWithin(connectors, 5, 0, 6).map((c) => c.teleport.id)).toEqual([2]);
    expect(connectorsWithin(connectors, 5, 6, 6).map((c) => c.teleport.id)).toEqual([2, 1]);
  });

  it("names the teleport of a click: one entrance wins, several need the connector, none falls back to the connector", () => {
    const a = { id: 1 };
    const b = { id: 2 };
    expect(resolveTeleportPick([a], [b])).toEqual({ kind: "pick", teleport: a });
    expect(resolveTeleportPick([a, b], [])).toEqual({ kind: "ambiguous" });
    expect(resolveTeleportPick([a, b], [a, b])).toEqual({ kind: "ambiguous" });
    expect(resolveTeleportPick([a, b], [b])).toEqual({ kind: "pick", teleport: b });
    expect(resolveTeleportPick([], [b, a])).toEqual({ kind: "pick", teleport: b });
    expect(resolveTeleportPick([], [])).toEqual({ kind: "none" });
  });

  it("describes what is picked and what is committed", () => {
    expect(pickSubjectOf("cell", "teleport")).toBe("cell");
    expect(pickSubjectOf("passage", "elevator")).toBe("elevator");
    expect(pickSubjectOf("passage", undefined)).toBe("basic");
    const cell = { x: 1, y: 2, level: 0 };
    expect(positionPatch({ target: "cell", cell })).toEqual({ cell });
    expect(positionPatch({ target: "passage", from: cell, to: cell })).toEqual({ from: cell, to: cell });
  });
});

describe("scenario position pick panel (GitHub issue #1166)", () => {
  const s = () => useMazeStore.getState();
  const kinds = () => (s().panelStacks.scenario_map ?? []).map((e) => e.kind);
  let nodeId = "";
  let passageId = "";

  beforeEach(() => {
    resetNotifications();
    const node = withComponentAdded(defaultScenarioMap(), "node_event", "Node", 0, 0);
    const passage = withComponentAdded(node.map, "passage_event", "Passage", 0, 0);
    nodeId = node.id;
    passageId = passage.id;
    // A new component has no fixed position; these two are placed.
    const map = withComponentPatched(withComponentPatched(passage.map, nodeId, { unplaced: undefined }), passageId, { unplaced: undefined });
    useMazeStore.setState({ ...scenarioProjectState(map), ...scenarioTransientUi, openCard: "scenario_map", panelStacks: {}, panelUi: {}, overlays: [] });
  });

  const openPick = (componentId: string, target: "cell" | "passage") => {
    s().pushPanel("scenario-component", { componentId });
    s().pushPanel("scenario-position-pick", { componentId, target });
  };

  it("shows the maze only while the pick or the zone picker is on top of the scenario map", () => {
    expect(scenarioMazeShown(s())).toBe(false);
    expect(presetViewShown(s())).toBe(false);
    openPick(nodeId, "cell");
    expect(scenarioMazeShown(s())).toBe(true);
    expect(presetViewShown(s())).toBe(true);
    s().closePanel(s().panelStacks.scenario_map!.at(-1)!.uid, "cancel");
    expect(scenarioMazeShown(s())).toBe(false);
    s().pushPanel("scenario-zone-target", { componentId: nodeId });
    expect(scenarioMazeShown(s())).toBe(true);
    useMazeStore.setState({ openCard: "generation" });
    expect(scenarioMazeShown(s())).toBe(false);
    expect(presetViewShown(s())).toBe(false);
    useMazeStore.setState({ openCard: "preset_connections" });
    expect(presetViewShown(s())).toBe(true);
  });

  it("commits a picked cell to the component and closes the pick", () => {
    openPick(nodeId, "cell");
    s().completeScenarioPositionPick({ target: "cell", cell: { x: 4, y: 5, level: 0 } });
    expect(s().scenarioComponents.find((c) => c.id === nodeId)?.cell).toEqual({ x: 4, y: 5, level: 0 });
    expect(kinds()).toEqual(["scenario-component"]);
    expect(scenarioMazeShown(s())).toBe(false);
  });

  it("a pick puts a random component at the exact position and drops its zone (GitHub issue #1165)", () => {
    openPick(nodeId, "cell");
    useMazeStore.setState({ scenarioComponents: s().scenarioComponents.map((c) => (c.id === nodeId ? { ...c, unplaced: true, zone: { kind: "zone" as const, id: 5 } } : c)) });
    s().completeScenarioPositionPick({ target: "cell", cell: { x: 2, y: 2, level: 0 } });
    const placed = s().scenarioComponents.find((c) => c.id === nodeId);
    expect(placed).toMatchObject({ cell: { x: 2, y: 2, level: 0 } });
    expect(placed?.unplaced).toBeUndefined();
    expect(placed?.zone).toBeUndefined();
  });

  it("commits both ends of a picked passage, and ignores a pick of the other target", () => {
    openPick(passageId, "passage");
    s().completeScenarioPositionPick({ target: "cell", cell: { x: 9, y: 9, level: 0 } });
    expect(kinds()).toEqual(["scenario-component", "scenario-position-pick"]);
    const from = { x: 1, y: 1, level: 0 };
    const to = { x: 1, y: 2, level: 1 };
    s().completeScenarioPositionPick({ target: "passage", from, to });
    expect(s().scenarioComponents.find((c) => c.id === passageId)).toMatchObject({ from, to });
    expect(kinds()).toEqual(["scenario-component"]);
  });

  it("does nothing without a pick open", () => {
    const before = s().scenarioComponents;
    s().completeScenarioPositionPick({ target: "cell", cell: { x: 4, y: 5, level: 0 } });
    expect(s().scenarioComponents).toBe(before);
  });

  it("ends with its component, or when the component lacks what it picks", () => {
    const behavior = PANEL_BEHAVIOR["scenario-position-pick"];
    const entry = (componentId: string, target: "cell" | "passage") => ({ uid: "u", parentUid: null, lifetime: "tool" as const, kind: "scenario-position-pick" as const, params: { componentId, target } });
    expect(behavior.lifetime).toBe("tool");
    expect(behavior.isValid?.(entry(nodeId, "cell"), s())).toBe(true);
    expect(behavior.isValid?.(entry(passageId, "passage"), s())).toBe(true);
    expect(behavior.isValid?.(entry("gone", "cell"), s())).toBe(false);
    expect(behavior.isValid?.(entry(passageId, "cell"), s())).toBe(false);
    // A random component keeps its pick: the pick makes it exact.
    useMazeStore.setState({ scenarioComponents: s().scenarioComponents.map((c) => (c.id === nodeId ? { ...c, unplaced: true } : c)) });
    expect(behavior.isValid?.(entry(nodeId, "cell"), s())).toBe(true);
  });

  it("warns about a teleport entrance with several teleports", () => {
    notifyAmbiguousTeleportPick();
    expect(JSON.stringify(useNotificationStore.getState())).toContain(TELEPORT_PICK_AMBIGUOUS);
    expect(m[TELEPORT_PICK_AMBIGUOUS]()).not.toBe("");
  });
});
