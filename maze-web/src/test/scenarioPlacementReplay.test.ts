import { describe, it, expect, vi } from "vitest";
import {
  applyQc, collectScenarioPlacements, decodeQcEvent, isMutatingQcEvent,
  QC_EVENT_TAG, RECURSIVE_BACKTRACKER_EVENT_TAG, TAG_SCOPE, type ParsedTape,
} from "../debug/eventTape";
import { selectDebugMazeView } from "../store/debugSelectors";
import type { DebugArenaHandle } from "../store/storeTypes";
import { WHOLE_MAZE_TARGET, WHOLE_MAZE_ZONE_ID } from "../domain/scenarioZones";
import { scenarioComponentLookup } from "../scenario/scenarioSources";
import type { ScenarioComponent } from "../scenario/scenarioModel";
import { bubbleLabel } from "../debug/debugRowText";
import { narrationTokensForQc } from "../debug/algorithmNarration";
import type { ScopeTitleLookup } from "../debug/algorithmRegistry";
import { buildFixture, buildQcTwoSourceTape, concatBytes, edgeAddedPayload, scopePayload, strPayload, u32le, u64le } from "./eventTapeQc.fixtures";

// GitHub issue #1178: placement events of the scenario stage replay into the debug view.

const attempted = (component: string, index: number, selection: string) => concatBytes([strPayload(component), u32le(index), strPayload(selection)]);
const skipped = (component: string, index: number, reason: string) => concatBytes([strPayload(component), u32le(index), strPayload(reason)]);
const nodePlaced = (index: number, node: bigint) => concatBytes([u32le(index), u64le(node)]);
const passagePlaced = (index: number, from: bigint, to: bigint, edgeKind = "basic") => concatBytes([u32le(index), u64le(from), u64le(to), strPayload(edgeKind)]);

const QC_NODE = 4;

// root (0) -> "generation" (1) -> RB root (2) -> EdgeAdded(1,2) (3)
//          -> "quality_control" (4) -> QC root (5) -> "stage scenario" (6)
//               Attempted (7), NodeEventsPlaced(0, node 1) (8),
//               Attempted (9), PassageEventsPlaced(0, 1 -> 2) (10),
//               Attempted (11), PassageConditionPlaced(0, 2 -> 1) (12),
//               Attempted (13), Skipped (14)
function buildScenarioTape(): ParsedTape {
  const t = QC_EVENT_TAG;
  const leaf = (next: number | null, tag: number, payloadBytes: Uint8Array) => ({ parent: 6, firstChild: null, nextSibling: next, tag, payloadBytes });
  return buildFixture([
    { parent: null, firstChild: 1, nextSibling: null, tag: TAG_SCOPE, payloadBytes: scopePayload("root") },
    { parent: 0, firstChild: 2, nextSibling: 4, tag: TAG_SCOPE, payloadBytes: scopePayload("generation") },
    { parent: 1, firstChild: 3, nextSibling: null, tag: TAG_SCOPE, payloadBytes: scopePayload("root") },
    { parent: 2, firstChild: null, nextSibling: null, tag: RECURSIVE_BACKTRACKER_EVENT_TAG.EDGE_ADDED, payloadBytes: edgeAddedPayload(1n, 2n) },
    { parent: 0, firstChild: 5, nextSibling: null, tag: TAG_SCOPE, payloadBytes: scopePayload("quality_control") },
    { parent: 4, firstChild: 6, nextSibling: null, tag: TAG_SCOPE, payloadBytes: scopePayload("root") },
    { parent: 5, firstChild: 7, nextSibling: null, tag: TAG_SCOPE, payloadBytes: scopePayload("stage scenario") },
    leaf(8, t.SCENARIO_PLACEMENT_ATTEMPTED, attempted("node_event", 0, "random")),
    leaf(9, t.SCENARIO_NODE_EVENTS_PLACED, nodePlaced(0, 1n)),
    leaf(10, t.SCENARIO_PLACEMENT_ATTEMPTED, attempted("passage_event", 0, "random")),
    leaf(11, t.SCENARIO_PASSAGE_EVENTS_PLACED, passagePlaced(0, 1n, 2n)),
    leaf(12, t.SCENARIO_PLACEMENT_ATTEMPTED, attempted("passage_condition", 0, "fixed")),
    leaf(13, t.SCENARIO_PASSAGE_CONDITION_PLACED, passagePlaced(0, 2n, 1n)),
    leaf(14, t.SCENARIO_PLACEMENT_ATTEMPTED, attempted("passage_event", 1, "region")),
    leaf(null, t.SCENARIO_PLACEMENT_SKIPPED, skipped("passage_event", 1, "no_candidate")),
  ]);
}

function arenaOf(tape: ParsedTape, qcSteps: number): DebugArenaHandle {
  return {
    tape,
    algorithmKind: "recursive_backtracker",
    sources: [
      { scopeName: "generation", kind: "recursive_backtracker", nodeIndex: 1, startStep: 0, endStep: 1, checkpointFroms: [] },
      { scopeName: "quality_control", kind: "quality_control", nodeIndex: QC_NODE, startStep: 1, endStep: 1 + qcSteps, checkpointFroms: [] },
    ],
    nodes: [],
    allNodes: [],
    totalSteps: 1 + qcSteps,
    debugValueNames: [],
  };
}

describe("scenario placement events on the wire", () => {
  it("the placements are mutating, the attempt and the skip are trace", () => {
    const t = QC_EVENT_TAG;
    const cases: Array<[number, Uint8Array, boolean]> = [
      [t.SCENARIO_PLACEMENT_ATTEMPTED, attempted("start", 0, "fixed"), false],
      [t.SCENARIO_PLACEMENT_SKIPPED, skipped("start", 0, "refused"), false],
      [t.SCENARIO_NODE_EVENTS_PLACED, nodePlaced(1, 5n), true],
      [t.SCENARIO_PASSAGE_EVENTS_PLACED, passagePlaced(1, 5n, 6n), true],
      [t.SCENARIO_PASSAGE_CONDITION_PLACED, passagePlaced(1, 5n, 6n), true],
    ];
    for (const [tag, bytes, mutating] of cases) {
      expect(isMutatingQcEvent(decodeQcEvent(tag, bytes))).toBe(mutating);
    }
  });

  it("decodes the payloads", () => {
    expect(decodeQcEvent(QC_EVENT_TAG.SCENARIO_PASSAGE_EVENTS_PLACED, passagePlaced(2, 5n, 6n, "teleport")))
      .toEqual({ kind: "ScenarioPassageEventsPlaced", index: 2, from: 5n, to: 6n, edgeKind: "teleport" });
    expect(decodeQcEvent(QC_EVENT_TAG.SCENARIO_PLACEMENT_ATTEMPTED, attempted("node_event", 3, "region")))
      .toEqual({ kind: "ScenarioPlacementAttempted", component: "node_event", index: 3, selection: "region" });
  });

  it("narrates an attempt with its zone bubble, a placement with a token for the place and a skip as a red issue bubble", () => {
    expect(narrationTokensForQc({ kind: "ScenarioNodeEventsPlaced", index: 0, node: 4n })).toContainEqual({ kind: "node", id: 4n });
    expect(narrationTokensForQc({ kind: "ScenarioPassageConditionPlaced", index: 0, from: 4n, to: 5n, edgeKind: "basic" }))
      .toContainEqual({ kind: "edge", from: 4n, to: 5n, bidirectional: false });
    const attempt = { kind: "ScenarioPlacementAttempted", component: "node_event", index: 1, selection: "region" } as const;
    const zone = { kind: "zone", id: 3 } as const;
    const lookup = (zoneOf?: { kind: "zone"; id: number }): ScopeTitleLookup => ({
      scenarioComponent: (kind, index) => (kind === "node_event" && index === 1 ? { name: "Lantern", zone: zoneOf } : undefined),
      stageTitle: () => undefined, ruleTitle: () => undefined, checkTypeId: () => undefined,
    });
    // A random pick in a zone ends with the zone bubble, and names the component as the scenario map does.
    const inZone = narrationTokensForQc(attempt, lookup(zone));
    expect(inZone).toHaveLength(2);
    expect((inZone[0] as { text: string }).text).toContain('"Lantern"');
    expect(inZone[1]).toEqual({ kind: "zone", target: zone });
    // The whole maze is a zone too: a random pick there shows its bubble (GitHub issue #1178).
    const whole = { kind: "zone", id: WHOLE_MAZE_ZONE_ID } as const;
    expect(narrationTokensForQc({ ...attempt, selection: "random" }, lookup(whole))[1]).toEqual({ kind: "zone", target: whole });
    // Without a zone, or for a fixed position, there is no bubble.
    expect(narrationTokensForQc(attempt, lookup())).toHaveLength(1);
    expect(narrationTokensForQc({ ...attempt, selection: "fixed" }, lookup(zone))).toHaveLength(1);
    // A component the map does not hold falls back to its kind and number.
    expect((narrationTokensForQc(attempt)[0] as { text: string }).text).toContain("2");
    const placed = narrationTokensForQc({ kind: "ScenarioNodeEventsPlaced", index: 1, node: 4n }, lookup());
    expect((placed[0] as { text: string }).text).toContain('"Lantern"');
    const skip = narrationTokensForQc({ kind: "ScenarioPlacementSkipped", component: "node_event", index: 1, reason: "no_candidate" }, lookup());
    // A skip is a red issue bubble that says what went wrong for the named component, with the reason in its details.
    expect(skip).toEqual([{
      kind: "issue", issueKind: "scenario_placement_skipped", target: null,
      label: expect.stringContaining('"Lantern"'), reasons: [expect.any(String)],
    }]);
    expect(bubbleLabel(skip[0])).toContain('"Lantern"');
    expect(bubbleLabel(skip[0])).not.toMatch(/no_candidate|node_event/);
  });
});

describe("applyQc / collectScenarioPlacements", () => {
  it("folds the placements up to the step", () => {
    const tape = buildScenarioTape();
    expect(applyQc(tape, 0, undefined, QC_NODE).scenario).toEqual({ nodeEvents: [1n], passageEvents: [], passageConditions: [] });
    expect(applyQc(tape, 2, undefined, QC_NODE).scenario).toEqual({
      nodeEvents: [1n], passageEvents: [{ from: 1n, to: 2n }], passageConditions: [{ from: 2n, to: 1n }],
    });
  });

  it("resuming from a previous result matches a full replay and leaves the previous one alone", () => {
    const tape = buildScenarioTape();
    const first = applyQc(tape, 0, undefined, QC_NODE);
    const resumed = applyQc(tape, 2, first, QC_NODE);
    expect(resumed.scenario).toEqual(applyQc(tape, 2, undefined, QC_NODE).scenario);
    expect(first.scenario.passageEvents).toEqual([]);
  });

  it("collects every placement of the whole source", () => {
    expect(collectScenarioPlacements(buildScenarioTape(), QC_NODE)).toEqual({
      nodeEvents: [1n], passageEvents: [{ from: 1n, to: 2n }], passageConditions: [{ from: 2n, to: 1n }],
    });
  });
});

describe("selectDebugMazeView: pending scenario components", () => {
  it("lists what the stage has not placed yet, shrinking as the replay goes", () => {
    const arena = arenaOf(buildScenarioTape(), 3);
    expect(selectDebugMazeView(arena, 0)?.scenarioPending).toEqual({
      nodeEvents: new Set([1]), passageEvents: new Set(["1:2"]), passageConditions: new Set(["1:2"]),
    });
    expect(selectDebugMazeView(arena, 1)?.scenarioPending).toEqual({
      nodeEvents: new Set(), passageEvents: new Set(["1:2"]), passageConditions: new Set(["1:2"]),
    });
    expect(selectDebugMazeView(arena, 2)?.scenarioPending?.passageEvents).toEqual(new Set());
    expect(selectDebugMazeView(arena, 2)?.scenarioPending?.passageConditions).toEqual(new Set(["1:2"]));
    expect(selectDebugMazeView(arena, 3)?.scenarioPending).toEqual({
      nodeEvents: new Set(), passageEvents: new Set(), passageConditions: new Set(),
    });
  });

  it("has nothing pending when the run places no scenario component", () => {
    const arena = arenaOf(buildQcTwoSourceTape(), 4);
    expect(selectDebugMazeView(arena, 4)?.scenarioPending).toBeNull();
  });
});

describe("scenarioComponentLookup (GitHub issue #1178)", () => {
  const comps: ScenarioComponent[] = [
    { id: "a", kind: "node_event", name: "Gold", x: 0, y: 0, unplaced: true, zone: { kind: "zone", id: 3 } },
    { id: "b", kind: "node_event", name: "Gem", x: 0, y: 0, cell: { x: 1, y: 1, level: 0 } },
    { id: "s", kind: "start", name: "Start 1", x: 0, y: 0, unplaced: true, zone: WHOLE_MAZE_TARGET },
  ];
  const sources = { start: "s", nodeEvents: [["a"], ["b", "a"]], passageEvents: [], passageConditions: [] };

  it("names the component behind an entry, with its zone when it is alone", () => {
    const find = scenarioComponentLookup(comps, () => sources);
    expect(find("node_event", 0)).toEqual({ name: "Gold", zone: { kind: "zone", id: 3 } });
    expect(find("start", 0)).toEqual({ name: "Start 1", zone: WHOLE_MAZE_TARGET });
  });

  it("joins the names of components merged into one entry and drops their zone", () => {
    expect(scenarioComponentLookup(comps, () => sources)("node_event", 1)).toEqual({ name: "Gem, Gold", zone: undefined });
  });

  it("finds nothing for an entry the map does not hold, and reads the sources once", () => {
    const read = vi.fn(() => sources);
    const find = scenarioComponentLookup(comps, read);
    expect(find("finish", 0)).toBeUndefined();
    expect(find("passage_event", 5)).toBeUndefined();
    expect(read).toHaveBeenCalledTimes(1);
  });
});
