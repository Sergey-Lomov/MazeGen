import type { PostEditScenarioComponent } from "../../scenario/scenarioPostEdit";
import type { StateCreator } from "zustand";
import { computeAnalyticsAsync } from "../../wasm/mazeService";
import type { NodeDto, PostEditEdgeWasmDto } from "../../wasm/types";
import { postEditTeleportsToDto, currentSplitNodeFaces, postEditVerticalToDto, pruneRemovedSplitNodes } from "../../domain/postEditUtils";
import { presetEndpointToDto } from "../../domain/presetEndpoint";
import { type PostEditEndpoint, nodeEndpoint, splitEndpoint, endpointsEqual, resolveEndpoint, buildSplitNodeResolver, edgeKey } from "../../domain/postEditEndpoint";
import type {
  MazeStore, PostEditState, PostEditActions, PostEditTool, PostEditTeleportEntry,
  PostEditVerticalPassageEntry, PostEditElevatorEntry,
} from "../storeTypes";
import { sendableChecks } from "../storeTypes";
import { buildZoneScopesWire } from "../../domain/qcZoneScope";
import { ruleIsSendable } from "../qcDerivedProblems";
import { filterZonesToField } from "../../domain/fieldValidity";
import type { PostEditCommand } from "../postEditCommandTypes";
import type { PostEditEdge, PostEditEdgeState } from "../postEditTypes";
import { replayPostEditCommands } from "../../domain/postEditReplay";
import { filterCommandsForPoint, resetCommandsAt, deleteCommandAt, isCreateCommand, lifelineKeysOf } from "../../domain/postEditLifelines";
import { compactPostEditCommands } from "../../domain/postEditCompaction";
import { postEditEntitiesForPurpose, type EntityToolPurpose } from "../../domain/entityToolKinds";
import type { PostEditPointEntityDescriptor } from "../../domain/postEditPointEntities";
import { fieldConfigToWasm, buildValidPresetConnections } from "./generationSlice";
import { ruleStrategyToConfig } from "./generateConfigBuilder";
import { relevantRuleParams, activeFloorLevel, floorTessellationOf, resolveFieldAtOf } from "../storeHelpers";
import { configAllCells } from "../../domain/tessellationCells";
import { entityIdOf } from "../../domain/postEditCommandLabels";
import { toWasmEndpoint, commitPostEditVerticalPassage, dispatchPostEditElevatorPlacement, appendPostEditCommand, replacePostEditCommands, derivedStateToLegacyFields as legacyFieldsFor, nextPostEditIdCounters, nextSplitSlotIdCounters, removePostEditSplitSlots, postEditDragOverridesEqual } from "./postEditSliceHelpers";
import { buildMultiFloorPointNodeMap, buildPostEditBaseline, buildPostEditPointEntitiesAt, buildPostEditSideEntitiesAt, resolveNodeIdToEndpoint, buildPostEditResetLifelinesAt } from "./postEditBaselineBuilders";
import { formatPostEditId, parsePostEditIdNumber } from "../../domain/postEditIdFormat";
import { registerNotificationCode } from "../../notifications/notificationRegistry";
import { notify } from "../../notifications/notificationStore";
import * as m from "~/paraglide/messages";
import { topologyKey } from "../topologyWire";
import { createPostEditSplitActions } from "./postEditSplitActions";
import { createPostEditVerticalActions } from "./postEditVerticalActions";
import { settingsWithoutVariable, defaultPostEditSettings, endpointOfScenarioCell, indexedPostEditComponentName, postEditKindsFor, settingsUseVariable, type PostEditScenarioPosition } from "../../scenario/scenarioPostEdit";
import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import { DEFAULT_SCENARIO_PICTOGRAM } from "../../domain/scenarioPictograms";
import { variableNameProblem, type ScenarioVariable } from "../../scenario/scenarioModel";
import { presetStartOf, presetFinishOf } from "../presetMarkers";

const REFRESH_FAILED = "post_edit.refresh_failed";
registerNotificationCode(REFRESH_FAILED, { severity: "error", message: () => m[REFRESH_FAILED]() });

function endpointTouchesPoint(
  endpoint: PostEditEndpoint,
  nodes: NodeDto[],
  point: [number, number] | undefined,
  level: number | undefined,
): boolean {
  if (point === undefined) return true;
  const endpointLevel = endpoint.kind === "split"
    ? endpoint.level ?? 0
    : nodes.find((node) => node.id === endpoint.id)?.level ?? 0;
  if (endpointLevel !== (level ?? 0)) return false;
  return endpoint.kind === "split"
    ? endpoint.point[0] === point[0] && endpoint.point[1] === point[1]
    : (() => {
      const node = nodes.find((candidate) => candidate.id === endpoint.id);
      return node?.x === point[0] && node?.y === point[1];
    })();
}

function samePostEditCommand(a: PostEditCommand, b: PostEditCommand): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Keep the creation event for a post-edit-only entity when Reset removes it, then append the
 * matching remove event. Without this, reset silently pruned the creation command and the Changes
 * log had no deletion entry (GitHub issue #593). Generation-backed entities are deliberately not
 * included: resetting them restores their baseline state and therefore has no deletion to record. */
function resetCommandsWithDeletionEvents(
  state: PostEditState,
  remainingCommands: PostEditCommand[],
  point?: [number, number],
  level?: number,
): PostEditCommand[] {
  const { postEditBaseline: baseline, postEditDerived: derived, postEditCommands: commands } = state;
  if (!baseline || !derived) return commands;
  const baselineTeleportIds = new Set(baseline.derived.teleports.map((entry) => entry.id));
  const baselinePassageIds = new Set(baseline.derived.verticalPassages.map((entry) => entry.id));
  const baselineElevatorIds = new Set(baseline.derived.elevators.map((entry) => entry.id));
  const targetKey = point === undefined ? undefined : level === undefined
    ? `${point[0]},${point[1]}` : `${point[0]},${point[1]}@${level}`;
  const touches = (from: PostEditEndpoint, to: PostEditEndpoint) =>
    endpointTouchesPoint(from, baseline.context.nodes, point, level)
    || endpointTouchesPoint(to, baseline.context.nodes, point, level);

  const createdTeleports = derived.teleports.filter((entry) =>
    !baselineTeleportIds.has(entry.id) && touches(entry.from, entry.to));
  const createdPassages = derived.verticalPassages.filter((entry) =>
    !baselinePassageIds.has(entry.id) && touches(entry.from, entry.to));
  const createdElevators = derived.elevators.filter((entry) =>
    !baselineElevatorIds.has(entry.id)
    && (point === undefined || entry.floors.some((floor) => endpointTouchesPoint(floor, baseline.context.nodes, point, level))));
  const createdMeta = (slot: "start" | "finish") =>
    baseline.derived.meta[slot] === null && derived.meta[slot] !== null
    && endpointTouchesPoint(derived.meta[slot]!, baseline.context.nodes, point, level);

  const createdSplitSlots = targetKey === undefined
    ? Object.entries(derived.splitPoints).flatMap(([key, slots]) => slots.filter((slot) => !(baseline.derived.splitPoints[key] ?? []).includes(slot)).map((slot) => ({ key, slot })))
    : (derived.splitPoints[targetKey] ?? []).filter((slot) => !(baseline.derived.splitPoints[targetKey] ?? []).includes(slot)).map((slot) => ({ key: targetKey, slot }));
  const createdSplitKeys = new Set(createdSplitSlots.map(({ key }) => key));
  const createdCommands = commands.filter((command) => {
    if (!isCreateCommand(command)) return false;
    switch (command.kind) {
      case "addMeta": return createdMeta(command.slot);
      case "addTeleport": return createdTeleports.some((entry) => entry.id === command.id);
      case "addVerticalPassage": return createdPassages.some((entry) => entry.id === command.id);
      case "addElevator": return createdElevators.some((entry) => entry.id === command.id);
      case "addSplitNode":
      case "applySplitBlueprint": {
        const key = command.level === undefined
          ? `${command.point[0]},${command.point[1]}` : `${command.point[0]},${command.point[1]}@${command.level}`;
        return createdSplitKeys.has(key);
      }
      default: return false;
    }
  });

  const deletions: PostEditCommand[] = [];
  if (createdMeta("start")) deletions.push({ kind: "removeMeta", slot: "start", id: "s", endpoint: derived.meta.start! });
  if (createdMeta("finish")) deletions.push({ kind: "removeMeta", slot: "finish", id: "f", endpoint: derived.meta.finish! });
  for (const entry of createdTeleports) deletions.push({ kind: "removeTeleport", id: entry.id, from: entry.from, to: entry.to, direction: entry.direction });
  for (const entry of createdPassages) deletions.push({ kind: "removeVerticalPassage", id: entry.id, from: entry.from, to: entry.to, direction: entry.direction });
  for (const entry of createdElevators) deletions.push({ kind: "removeElevator", id: entry.id, floors: entry.floors });
  for (const key of createdSplitKeys) {
    const [x, yAndLevel] = key.split(",");
    const [y, rawLevel] = yAndLevel.split("@");
    const splitPoint: [number, number] = [Number(x), Number(y)];
    const splitLevel = rawLevel === undefined ? undefined : Number(rawLevel);
    const pointId = derived.splitPointIds[key];
    const slots = createdSplitSlots.filter((entry) => entry.key === key).map((entry) => entry.slot);
    if (pointId && slots.length > 0) deletions.push({ kind: "removeSplitPoint", point: splitPoint, level: splitLevel, pointId, removedSlotIds: slots });
  }

  return [...remainingCommands, ...createdCommands, ...deletions];
}

/** Tool, pending placements, prompts and hovers of post-processing (GitHub issue #946). */
export const postEditTransientUi = {
  postEditTool: "wall" as PostEditTool,
  postEditTeleportPendingFrom: null,
  postEditActiveSplitNode: {},
  postEditHoveredEntity: null,
  postEditVerticalPassagePending: null,
  postEditElevatorPending: null,
  postEditSplitTargetPrompt: null,
  postEditEntityDeletePrompt: null,
  postEditResetPrompt: null,
  postEditChangesEntityFilter: null,
  postEditDragOverride: null,
  postEditScenarioPlacePrompt: null,
  postEditScenarioEditBase: null,
  postEditScenarioVariableBase: null,
  postEditEntityPickPrompt: null,
  postEditMoveRequest: null,
  postEditConnectionSettingsPrompt: null,
} satisfies Partial<PostEditState>;

/** Opens the wall under a passage target as its own command tagged `passage:<id>:<n>` (a related change of the add/move that follows) and returns the tag, or undefined when nothing was opened. */
function openWallUnder(get: () => MazeStore, set: (p: Partial<MazeStore>) => void, to: PostEditScenarioPosition, id: string): string | undefined {
  if (to.target !== "passage" || to.passageKind !== "basic") return undefined;
  const nodes = get().nodes;
  const a = endpointOfScenarioCell(nodes, to.from);
  const b = endpointOfScenarioCell(nodes, to.to);
  const edges = get().postEditDraftEdges ?? {};
  const open = (e: PostEditEdge | undefined) => e !== undefined && e.kind !== "wall";
  if (!a || !b || open(edges[edgeKey(a, b)]) || open(edges[edgeKey(b, a)])) return undefined;
  const before = get().postEditCommands.length;
  get().applyPostEditToolAt("passage", "", a, b);
  const log = get().postEditCommands;
  const last = log[log.length - 1];
  if (log.length <= before || last?.kind !== "setEdgePair") return undefined;
  const key = `passage:${id}:${before}`;
  set({ postEditCommands: [...log.slice(0, -1), { ...last, group: key }] });
  return key;
}

export const createPostEditSlice: StateCreator<MazeStore, [], [], PostEditState & PostEditActions> = (set, get) => ({
  postEditAutoConfirm: true,
  postEditAutoCompact: false,
  ...postEditTransientUi,
  postEditCommands: [] as PostEditCommand[],
  postEditBaseline: null,
  postEditDerived: null,
  postEditDraftEdges: null,
  postEditDraftTeleports: [] as PostEditTeleportEntry[],
  _nextPostEditTeleportId: 1,
  postEditDraftMeta: null,
  postEditDraftSplitPoints: {},
  postEditDraftSplitPointIds: {},
  _nextSplitSlotId: {},
  _nextPostEditSplitPointId: 1,
  postEditEdges: null,
  postEditTeleportEdges: [],
  postEditMeta: null,
  postEditAnalytics: null,
  postEditRefreshError: null,
  _postEditRequestId: 0,
  _generatedStart: null,
  _generatedFinish: null,
  _generatedNodes: [],
  _generatedEdges: [],
  postEditDirty: false,
  postEditDraftVerticalPassages: [] as PostEditVerticalPassageEntry[],
  _nextPostEditVerticalPassageId: 1,
  postEditDraftElevators: [] as PostEditElevatorEntry[],
  postEditDraftScenarioComponents: [] as PostEditScenarioComponent[],
  postEditDraftScenarioVariables: [] as ScenarioVariable[],
  _nextPostEditElevatorId: 1,

  setPostEditAutoConfirm: (v) => set({ postEditAutoConfirm: v }),
  // Turning auto-compact ON compacts the log immediately (GitHub issue #548 follow-up) — otherwise
  // any staleness already sitting in the log (from before the toggle was on) would only disappear
  // after the NEXT command, which reads as the toggle doing nothing right away.
  setPostEditAutoCompact: (v) => {
    set({ postEditAutoCompact: v });
    if (v) get().compactPostEditLog();
  },
  setPostEditTool: (tool) => set({
    postEditTool: tool,
    postEditEntityPickPrompt: null,
    postEditMoveRequest: null,
    postEditConnectionSettingsPrompt: null,
  }),

  applyPostEditTool: (edgeKey, from_, to_) => {
    get().applyPostEditToolAt(get().postEditTool, edgeKey, from_, to_);
  },

  applyPostEditToolAt: (tool, _edgeKeyStr, from_, to_) => {
    const state = get();
    if (state.postEditBaseline === null) return;
    // `tool` (wall/passage/one_way/reset) is resolved to the resulting edge kind once here, reading
    // live `postEditDraftEdges`/`_generatedEdges` exactly as `applyPostEditEdgeTool` used to inline
    // — the command itself only ever carries the *result* (`setEdge`'s `edgeKind`), replay recomputes
    // nothing conditionally (GitHub issue #543 plan section 2).
    const currentEdges = state.postEditDraftEdges ?? {};
    const fwdKey = edgeKey(from_, to_);
    const bwdKey = edgeKey(to_, from_);
    // Effective current entry of each direction — a face's reducer (`setEdgePair`'s own
    // `applyPostEditCommand` case) deletes the record entirely for `wall`, so "no record" and
    // "explicit wall" are the same state on the wire; the `?? wallEdge` fallback below collapses
    // them back for comparison, matching what's actually rendered.
    const wallEdge = (from: PostEditEndpoint, to: PostEditEndpoint): PostEditEdge => ({ kind: "wall", from, to });
    const curAToB = (currentEdges[fwdKey] ?? wallEdge(from_, to_)).kind;
    const curBToA = (currentEdges[bwdKey] ?? wallEdge(to_, from_)).kind;
    const wasOneWay = curAToB === "one_way_forward" || curAToB === "one_way_backward"
      || curBToA === "one_way_forward" || curBToA === "one_way_backward";
    let aToB: PostEditEdgeState;
    let bToA: PostEditEdgeState;
    if (tool === "reset") {
      const fromId = from_.kind === "node" ? from_.id : undefined;
      const toId = to_.kind === "node" ? to_.id : undefined;
      const origAB = state._generatedEdges.some((e) => e.from === fromId && e.to === toId);
      const origBA = state._generatedEdges.some((e) => e.from === toId && e.to === fromId);
      // A face restored to a baseline one-way gets its ORIGINAL baseline id back, read from
      // `postEditBaseline.derived.edges` — never mints a new one, since nothing new is being
      // created (issue #564: reset restores identity, not just kind).
      if (origAB && origBA) { aToB = { kind: "basic", from: from_, to: to_ }; bToA = { kind: "basic", from: to_, to: from_ }; }
      else if (origAB) {
        aToB = { kind: "one_way_forward", from: from_, to: to_ };
        bToA = { kind: "wall", from: to_, to: from_ };
      } else if (origBA) {
        aToB = { kind: "wall", from: from_, to: to_ };
        bToA = { kind: "one_way_forward", from: to_, to: from_ };
      } else { aToB = { kind: "wall", from: from_, to: to_ }; bToA = { kind: "wall", from: to_, to: from_ }; }
    } else if (tool === "wall") {
      if (curAToB === "wall" && curBToA === "wall") return;
      aToB = { kind: "wall", from: from_, to: to_ };
      bToA = { kind: "wall", from: to_, to: from_ };
    } else if (tool === "passage") {
      if (curAToB === "basic" && curBToA === "basic") return;
      aToB = { kind: "basic", from: from_, to: to_ };
      bToA = { kind: "basic", from: to_, to: from_ };
    } else if (tool === "one_way" || tool === "one_way_flip") {
      // The one-way tool creates a forward one-way edge or reverses an existing one; `one_way_flip`
      // (settings tool, GitHub issue #748) only reverses and leaves any other face unchanged.
      if (tool === "one_way_flip" && !wasOneWay) return;
      // Flip only when THIS face is already the one-way side - not just "some record exists" (a
      // `basic` two-way passage also has a record on both sides, and clicking `one_way` on it must
      // create a fresh forward one-way, not silently flip to backward-only and drop the passage).
      // `wasOneWay` (either side, either direction) is the right check here — the old
      // `curAToB === "one_way_forward" || curBToA === "one_way_backward"` only recognized ONE of
      // the two possible one-way layouts: after an odd number of flips the one-way side is `bToA:
      // one_way_forward` (this branch's own result below always normalizes the flipped side back to
      // `forward`, never `backward`), which that check's `curBToA === "one_way_backward"` half never
      // matches — every second flip fell through to the "fresh" branch below and minted a brand-new
      // id instead of reusing the existing one, duplicating the entity on every other click.
      if (wasOneWay) {
        // Flip: reuses the existing side's id — same entity, new direction. Swap which side is
        // `one_way_forward`/`wall` relative to whichever side CURRENTLY carries it, not always
        // toward `bToA` — otherwise every flip after the first re-set the same `bToA` side and
        // never actually toggled the direction (GitHub issue #575).
        const aToBIsOneWay = curAToB === "one_way_forward" || curAToB === "one_way_backward";
        if (aToBIsOneWay) {
          aToB = { kind: "wall", from: from_, to: to_ };
          bToA = { kind: "one_way_forward", from: to_, to: from_ };
        } else {
          aToB = { kind: "one_way_forward", from: from_, to: to_ };
          bToA = { kind: "wall", from: to_, to: from_ };
        }
      } else {
        // Fresh one-way from wall/passage: mints a new id, destroys whatever one-way (if any) used
        // to occupy either side (a `basic` two-way passage has no one-way id to destroy on either
        // side, so both stay `undefined` there).
        aToB = { kind: "one_way_forward", from: from_, to: to_ };
        bToA = { kind: "wall", from: to_, to: from_ };
      }
    } else {
      return;
    }

      // A face touching a split point's own node is recorded as a fresh `updateSplitNodeFaces`
    // command carrying that node's FULL current face list, not a `setEdgePair` targeting just the
    // clicked face — one click reconfiguring one face of a split node is still "reconfigure this
    // node's wiring", the same one-entity-one-lifeline treatment `updateElevatorFloors` gives a
    // lift's floor edit (GitHub issue #545). This now covers the point's ORIGINAL node too, not
    // just its numbered slots (GitHub issue #564 follow-up) — every node of a split point is an
    // equally addressable member of it, the original included; a `node`-kind endpoint whose own
    // point is already a declared split point is resolved to `{ point, level, slotId: undefined }`
    // (`resolveSplitSide`) below, the same "undefined = original node" convention
    // `postEditActiveSplitNode`/`PresetEndpoint.slotId` already use elsewhere. A `node`-kind
    // endpoint whose point ISN'T split falls through to the plain `setEdgePair` two-node case below
    // unchanged — a plain, unsplit point's own edges are ordinary edges, not a split node's faces.
    const resolveSplitSide = (ep: PostEditEndpoint): { point: [number, number]; level?: number; slotId?: number } | null => {
      if (ep.kind === "split") return ep;
      const node = state.nodes.find((n) => n.id === ep.id);
      if (node === undefined) return null;
      const level = node.level === 0 ? undefined : node.level;
      const key = level === undefined ? `${node.x},${node.y}` : `${node.x},${node.y}@${level}`;
      if (!(key in state.postEditDraftSplitPoints)) return null;
      return { point: [node.x, node.y], level, slotId: undefined };
    };
    const fromSplitSide = resolveSplitSide(from_);
    const toSplitSide = resolveSplitSide(to_);
    const splitSide = fromSplitSide ?? toSplitSide;
    const splitSideIsFrom = fromSplitSide !== null;
    // `reset` on a split face is a no-op, not routed into the `splitSide` branch below — that
    // branch would append a fresh `updateSplitNodeFaces` "restoring" this one face, but the
    // command's lifeline covers the WHOLE node (`slot:point:slotId`/`originalNode:point`,
    // `lifelineKeysOf`), so removing it later (point-reset) would wipe every other face of the node
    // too, not just this one. No caller currently reaches this combination (edge-branch reset
    // routes split points to `resetPostEditPoint` instead, and `ManageSplitNodesDialog` never
    // passes `reset`) — this guard is purely defensive, so a future caller can't silently hit the
    // mismatched semantics.
    if (splitSide && tool === "reset") return;
    if (splitSide) {
      const neighbor = splitSideIsFrom ? to_ : from_;
      // `toNeighbor`/`fromNeighbor` (GitHub issue #564) are `PostEditEdgeState` — `aToB`/`bToA`
      // already have `from`/`to` set to `from_`/`to_`, so they carry the right endpoints/id as-is;
      // just pick the pair matching `target -> neighbor` (`toNeighbor`) vs `neighbor -> target`
      // (`fromNeighbor`) depending on which side `from_` is.
      const toNeighbor = splitSideIsFrom ? aToB : bToA;
      const fromNeighbor = splitSideIsFrom ? bToA : aToB;
      const key = splitSide.level === undefined ? `${splitSide.point[0]},${splitSide.point[1]}` : `${splitSide.point[0]},${splitSide.point[1]}@${splitSide.level}`;
      if (splitSide.slotId !== undefined && !(state.postEditDraftSplitPoints[key] ?? []).includes(splitSide.slotId)) return;
      const pointId = state.postEditDraftSplitPointIds[key];
      if (pointId === undefined) return;
      const target = splitSide.slotId === undefined ? (splitSideIsFrom ? from_ : to_) : splitEndpoint(splitSide.point, splitSide.slotId, splitSide.level);
      const faces = currentSplitNodeFaces(currentEdges, target).filter((f) => !endpointsEqual(f.neighbor, neighbor));
      if (toNeighbor.kind !== "wall" || fromNeighbor.kind !== "wall") faces.push({ neighbor, toNeighbor, fromNeighbor });
      appendPostEditCommand(get, set, {
        kind: "updateSplitNodeFaces", point: splitSide.point, level: splitSide.level, slotId: splitSide.slotId, faces, pointId,
      });
    } else if (tool === "reset") {
      // Unlike wall/passage/one_way, "reset" doesn't record a new "restored to generation state"
      // command — it REMOVES whatever earlier command(s) touched this exact edge, mirroring
      // `resetPostEditPoint`'s own "undo via lifeline removal, not counter-command" approach
      // (GitHub issue #545). Without this, every reset click appended a fresh `setEdgePair`
      // restoring the generation kind, which could pile up duplicate entries in the log and never
      // actually cleared the original edit.
      // Filtered by the command's own endpoints, not by lifeline key (GitHub issue #564: a
      // `setEdgePair`'s lifeline is now the one-way id(s) it touches, not a spatial key — a
      // placeholder-wall command no longer produces a comparable key) — every `setEdgePair`/`setEdge`
      // addressing this exact face pair (either direction) is dropped, matching the old behavior.
      const touchesThisFace = (a: PostEditEndpoint, b: PostEditEndpoint) =>
        (endpointsEqual(a, from_) && endpointsEqual(b, to_)) || (endpointsEqual(a, to_) && endpointsEqual(b, from_));
      const filtered = state.postEditCommands.filter((cmd) => {
        if (cmd.kind === "setEdgePair") return !touchesThisFace(cmd.a, cmd.b);
        if (cmd.kind === "setEdge") return !touchesThisFace(cmd.edge.from, cmd.edge.to);
        return true;
      });
      if (filtered.length === state.postEditCommands.length) return;
      replacePostEditCommands(get, set, filtered, true);
    } else {
      appendPostEditCommand(get, set, { kind: "setEdgePair", a: from_, b: to_, aToB, bToA });
    }
    if (get().postEditAutoConfirm) {
      void get().confirmPostEdit();
    }
  },

  confirmPostEdit: async () => {
    const requestId = get()._postEditRequestId + 1;
    set({ _postEditRequestId: requestId });

    const state = get();
    const {
      postEditDraftEdges, postEditDraftTeleports, postEditDraftMeta, postEditDraftSplitPoints,
      activeFieldConfig, nodes, start, finish, stages,
    } = state;
    if (postEditDraftEdges === null) return;
    const edgesSnapshot = postEditDraftEdges;

    // Resolver for `split` endpoints, built from the *previous* confirmed snapshot — good enough
    // for dropping edges/teleports whose split node isn't confirmed yet (see postEditEndpoint.ts's
    // doc comment), and for start/finish below. WASM resolves `split` endpoints in edges/teleports
    // itself (via `split_points` sent in the same call) — this resolver is only used here for
    // start/finish, which stay a plain `Option<u32>` on the wire.
    // A node whose split slot has been removed client-side (`removeSplitNode`/`resetPostEditPoint`)
    // must not be resent — `apply_split_points` (maze-wasm/src/analytics/post_edit.rs) never prunes
    // a node on its own; every entry in `cfg.nodes` is rebuilt into the graph unconditionally, by
    // design (see that module's own test docs: "the client's state.nodes/i no longer carries it...
    // exactly as removeSplitNode leaves state.nodes before the next confirm resends a pruned
    // cfg.nodes"). Without this filter a removed split node stays in the graph (and in the point's
    // node count) forever — the point keeps rendering as split even after its last extra slot is
    // gone. Kept node: the point's original (`i === 0`), or an extra node whose slotId (`i - 1`)
    // is still declared in `postEditDraftSplitPoints` — looked up by the node's own `(x,y)@level`
    // key (GitHub issue #358), since `postEditDraftSplitPoints` is now one flat, maze-wide
    // collection keyed with an `"@level"` suffix (`undefined`/floor 0 has no suffix, same
    // convention `presetSplitPoints` uses — see `Specs/preset-connections.md`'s "Multi-floor
    // presets"), not always the bare `"x,y"` key.
    const prunedNodes = pruneRemovedSplitNodes(nodes, postEditDraftSplitPoints, (n) => {
      const level = n.level ?? 0;
      return level === 0 ? `${n.x},${n.y}` : `${n.x},${n.y}@${level}`;
    });

    const pointNodeMap = buildMultiFloorPointNodeMap(prunedNodes);
    const resolveSplit = buildSplitNodeResolver(pointNodeMap, postEditDraftSplitPoints);

    const teleportEdgesSnapshot = postEditTeleportsToDto(postEditDraftTeleports, resolveSplit);
    const metaSnapshot = postEditDraftMeta;

    const effectiveStart = postEditDraftMeta != null ? postEditDraftMeta.start : (start !== null ? nodeEndpoint(start) : null);
    const effectiveFinish = postEditDraftMeta != null ? postEditDraftMeta.finish : (finish !== null ? nodeEndpoint(finish) : null);
    const resolvedStart = effectiveStart !== null ? resolveEndpoint(effectiveStart, resolveSplit) : undefined;
    const resolvedFinish = effectiveFinish !== null ? resolveEndpoint(effectiveFinish, resolveSplit) : undefined;

    const wasmEdges: PostEditEdgeWasmDto[] = [
      ...Object.values(postEditDraftEdges)
        .filter(e => e.kind !== "wall")
        .map(e => ({
          from: toWasmEndpoint(e.from),
          to: toWasmEndpoint(e.to),
          kind: e.kind === "basic" ? "basic" as const : "one_way" as const,
        })),
      ...teleportEdgesSnapshot.map(e => ({ from: { kind: "node" as const, id: e.from }, to: { kind: "node" as const, id: e.to }, kind: "teleport" as const })),
    ];

    // `VerticalPassage`/`Elevator` edges: generation-baked ones are now full baseline draft entries
    // in `postEditDraftVerticalPassages`/`postEditDraftElevators` with their own stable id (GitHub
    // issue #564), same as any user-created one — there is no separate generation-mesh suppression
    // concept any more, `state.postEditDraftVerticalPassages`/`Elevators` is the single source of
    // truth for every vertical connection. Converted the same way `postEditDraftTeleports` is,
    // through the previous confirmed snapshot's resolver.
    const verticalEdges = postEditVerticalToDto(state.postEditDraftVerticalPassages, state.postEditDraftElevators, resolveSplit);

    // `ComputeAnalyticsConfig.split_points` is `[[x,y], slotId, level][]` (GitHub issue #359,
    // `compute_analytics` is now genuinely multi-level) — the `"@level"` suffix is parsed into its
    // own `level` entry instead of being stripped, so two floors' split points at the same `(x, y)`
    // resolve against their own floor's node, not collide on the wire.
    const splitPointsPayload: [[number, number], number, number][] = Object.entries(postEditDraftSplitPoints)
      .flatMap(([key, slots]) => {
        const [pointPart, levelPart] = key.split("@");
        const [x, y] = pointPart.split(",").map(Number) as [number, number];
        const level = levelPart === undefined ? 0 : Number(levelPart);
        return slots.map((slotId): [[number, number], number, number] => [[x, y], slotId, level]);
      });

    // ruleDisabled rules, rules belonging to a disabled stage, and individually disabled checks
    // excluded — same semantics as buildGenerateConfig/ruleToConfig (see generateConfigBuilder.ts).
    const enabledStageRuleIds = new Set(
      stages.filter((s) => !s.disabled).flatMap((s) => s.ruleIds),
    );
    // Grouped by rule (not flattened), one group per still-active `QcRuleState`, each carrying its
    // own rule-level params (e.g. `protect_route`, GitHub issue #253) alongside its checks — the
    // wasm side wraps each group in its own synthetic rule (`analytics_only_stages`) so a
    // rule-level param actually reaches `resolve_rule_params` on this path too. Before this fix,
    // no rule-level param was forwarded at all here, so e.g. disabling "protect start/finish" had
    // no effect on post-edit's `teleport_duplicates_connection` check — it silently kept resolving
    // to its default (`true`) every time.
    const fieldZones = filterZonesToField(state.zones, resolveFieldAtOf(state));
    const ruleGroups = state.rules
      .filter((g) => !g.ruleDisabled && enabledStageRuleIds.has(g.id) && ruleIsSendable(g, state.zones, state.zoneGroups))
      .map((g) => {
        const activeChecks = sendableChecks(g);
        const activeCheckTypeIds = activeChecks.map((c) => c.typeId);
        const params: Record<string, string> = {};
        for (const p of relevantRuleParams(state.availableRuleParams, activeCheckTypeIds, null)) {
          if (g.params[p.id] !== undefined) params[p.id] = g.params[p.id];
        }
        // Real user-configured strategy weights (e.g. `scored_endpoints`), GitHub issue #532 —
        // this path never dispatches repair, but the wasm side still reads `strategy` directly to
        // compute the route score from the project's actual weights instead of defaults.
        const strategy = ruleStrategyToConfig(state, g);
        const zone_scopes = buildZoneScopesWire(g, fieldZones, state.zoneGroups);
        return {
          checks: activeChecks.map((c) => ({ local_id: c.localId.toString(), type_id: c.typeId, params: c.params })),
          params,
          ...(strategy ? { strategy } : {}),
          ...(zone_scopes ? { zone_scopes } : {}),
        };
      })
      .filter((g) => g.checks.length > 0);

    // Each floor's own field points, in `floors` order (GitHub issue #359) — mirrors
    // `buildGenerateConfig`'s own `level_fields` derivation.
    const level_fields = state.floors.map((floor) => configAllCells(floorTessellationOf(state, floor.id), state.smoothPrimitives));

    const startMarker = presetStartOf(state);
    const finishMarker = presetFinishOf(state);
    const config = {
      tessellation: fieldConfigToWasm(activeFieldConfig),
      level_fields,
      ...topologyKey(state),
      nodes: prunedNodes,
      edges: wasmEdges,
      vertical_edges: verticalEdges,
      split_points: splitPointsPayload,
      start: resolvedStart ?? null,
      finish: resolvedFinish ?? null,
      rule_groups: ruleGroups,
      // GitHub issue #245: lets the Rust side flag cycle/group issue elements composed entirely
      // of preset Passage/OneWay edges as `preset_locked`, even on this post-edit rebuild path.
      // `compute_analytics` is genuinely multi-level as of GitHub issue #359, so every floor's
      // presets resolve against their own floor's node.
      preset_connections: buildValidPresetConnections(state, false),
      // GitHub issue #245's split-node/route extension: same idea as `preset_connections`, but for
      // which split nodes the preset snapshot declares — lets the Rust side flag node/route-based
      // split issue elements as `preset_locked` too. No invalid-key filtering here (unlike
      // `generateConfigBuilder.ts`'s `split_points`) — the Rust side already silently skips a
      // point/slot it can't resolve, same contract as `preset_connections`. Every floor's declared
      // split points are sent, with their own `level` parsed out of the `"@level"` suffix the same
      // way `splitPointsPayload` above does (GitHub issue #359).
      preset_split_points: Object.entries(state.presetSplitPoints)
        .flatMap(([key, slots]) => {
          const [pointPart, levelPart] = key.split("@");
          const [x, y] = pointPart.split(",").map(Number) as [number, number];
          const level = levelPart === undefined ? 0 : Number(levelPart);
          return slots.map((slotId): [[number, number], number, number] => [[x, y], slotId, level]);
        }),
      // GitHub issue #376 follow-up: a start/finish pinned by a preset marker can't be moved by
      // repair, so a `start`/`finish` element of a flagged cross-element group must be flagged
      // `preset_locked`. Sent unfiltered (same contract as `preset_connections` above — the Rust
      // side silently skips a marker it can't resolve against the rebuilt field).
      ...(startMarker ? { preset_start: presetEndpointToDto(startMarker) } : {}),
      ...(finishMarker ? { preset_finish: presetEndpointToDto(finishMarker) } : {}),
    };
    try {
      // Project loading owns a single modal progress view through its final analytics pass; a
      // second background-activity card would duplicate that feedback.
      const snapshot = await computeAnalyticsAsync(config, !state.projectLoadInProgress);
      if (get()._postEditRequestId !== requestId) return;
      set((state) => ({
        // A confirmed split node (GitHub issue #221) exists only in the WASM-returned snapshot
        // until this update — `state.nodes` was otherwise never touched by post-edit (only set
        // once at generation time), so anything reading it afterwards (the split-node dialog,
        // PostEditController's per-cell node map used to resolve edge-tool clicks) kept seeing a
        // point's split node as permanently unconfirmed, and start/finish resolution here on the
        // *next* confirm (`resolveSplit`, built from `state.nodes`) silently dropped it — the split
        // node's own edges never reached the graph on a later confirm even though this one had
        // already created it.
        nodes: snapshot.nodes,
        // `compute_analytics` rebuilds the graph from scratch (see `resolverForNodeId`'s doc
        // comment), assigning every node its own fresh id — `state.edges` must be replaced from
        // this same snapshot, not left pointing at whatever ids the *previous* generate()/confirm
        // happened to use. `GenerationRenderer` reads `state.edges` directly (not through the
        // post-edit draft), so a stale value here silently drew edges to the wrong (or no) node —
        // this was the root cause of an auto-split node (GitHub issue #222) looking disconnected
        // right after a project load, even though the confirmed graph itself was correct.
        edges: snapshot.edges,
        postEditAnalytics: {
          statistics: snapshot.statistics,
          routeInfo: snapshot.route_info,
          navNodes: snapshot.nav_nodes,
          navEdges: snapshot.nav_edges,
          issues: snapshot.issues,
        },
        postEditEdges: edgesSnapshot,
        postEditTeleportEdges: teleportEdgesSnapshot,
        postEditMeta: metaSnapshot,
        postEditRefreshError: null,
        showRouteOverlay: snapshot.route_info != null ? state.showRouteOverlay : false,
      }));
    } catch (err) {
      if (get()._postEditRequestId !== requestId) return;
      const msg = err instanceof Error ? err.message : String(err);
      set({ postEditRefreshError: msg });
      notify({ source: "post_edit", code: REFRESH_FAILED, details: msg });
    }
  },

  resetPostEdit: () => {
    set((state) => {
      // Rebuilds the baseline from `_generatedNodes`/`_generatedEdges` (not `state.nodes`/
      // `state.edges`, which `confirmPostEdit` overwrites — GitHub issue #323) at the *same*
      // revision — a plain reset is not a new generation. Command log becomes empty
      // (`replacePostEditCommands([], dirty=false)`, GitHub issue #543 plan section 9's trivial
      // "reset all" case) — every user-created entity disappears, every user-edited generation
      // entity reverts, every user-deleted one is restored, matching the plan's reset-semantics
      // table (section 10).
      const revision = state.postEditBaseline?.revision ?? 0;
      const baseline = buildPostEditBaseline(
        state._generatedNodes, state._generatedEdges, revision, state._generatedStart, state._generatedFinish,
        state.postEditBaseline?.derived.scenarioComponents ?? [],
        state.postEditBaseline?.derived.scenarioVariables ?? [],
      );
      // Every baseline-seeded entity (teleport/one-way/split-point/vertical-passage/elevator, GitHub
      // issue #564) occupies ids 1..N of its own category — the next user-created one must start
      // past them, not collide (#363's fix, now generalized to every category since generation-baked
      // vertical passages/elevators are full baseline entries too).
      const resetCommands = resetCommandsWithDeletionEvents(state, []);
      const resetDerived = replayPostEditCommands(baseline, resetCommands);
      const nextIds = nextPostEditIdCounters(resetDerived);
      const baselineSplitCounters = nextSplitSlotIdCounters(baseline.derived.splitPoints);
      const nextSplitSlots = Object.fromEntries([...new Set([
        ...Object.keys(state._nextSplitSlotId),
        ...Object.keys(baseline.derived.splitPoints),
      ])].map((key) => [key, Math.max(
        state._nextSplitSlotId[key] ?? 0,
        baselineSplitCounters[key] ?? 0,
      )]));
      return {
        nodes: state._generatedNodes,
        edges: state._generatedEdges,
        postEditBaseline: baseline,
        postEditDerived: resetDerived,
        postEditCommands: resetCommands,
        ...legacyFieldsFor(resetDerived),
        // Reset now keeps add/remove pairs in the log for post-edit-only entities. Preserve the
        // high-water marks so a later add cannot reuse an id still present in that history.
        _nextPostEditTeleportId: Math.max(state._nextPostEditTeleportId, nextIds._nextPostEditTeleportId),
        _nextPostEditSplitPointId: Math.max(state._nextPostEditSplitPointId, nextIds._nextPostEditSplitPointId),
        _nextPostEditVerticalPassageId: Math.max(state._nextPostEditVerticalPassageId, nextIds._nextPostEditVerticalPassageId),
        _nextPostEditElevatorId: Math.max(state._nextPostEditElevatorId, nextIds._nextPostEditElevatorId),
        postEditTeleportPendingFrom: null,
        _nextSplitSlotId: nextSplitSlots,
        postEditActiveSplitNode: {},
        postEditEdges: null,
        postEditTeleportEdges: [],
        postEditMeta: null,
        postEditAnalytics: null,
        postEditTool: "wall" as PostEditTool,
        postEditDirty: false,
        postEditVerticalPassagePending: null,
        postEditElevatorPending: null,
        postEditSplitTargetPrompt: null,
        postEditEntityDeletePrompt: null,
        postEditResetPrompt: null,
        postEditChangesEntityFilter: null,
        postEditEntityPickPrompt: null,
        postEditMoveRequest: null,
        postEditConnectionSettingsPrompt: null,
      };
    });
    void get().confirmPostEdit();
  },

  resetPostEditPoint: (point) => {
    const state = get();
    if (state.postEditBaseline === null) return;
    const level = activeFloorLevel(state);
    // Fixed-point cascade pruning (GitHub issue #543 plan section 9) — removes every command whose
    // lifeline currently touches `point`/`level`, including a prior `deletePoint` at this point
    // (restoring anything it removed) and any command transitively depending on a removed split
    // slot. `postEditActiveSplitNode` (ephemeral UI state, not in the log) is cleared for this
    // point directly, mirroring the old code's own `activeSplitNode` reset.
    const filtered = filterCommandsForPoint(state.postEditBaseline, state.postEditCommands, point, level);
    const resetCommands = resetCommandsWithDeletionEvents(state, filtered, point, level);
    replacePostEditCommands(get, set, resetCommands, true);
    const key = level === undefined ? `${point[0]},${point[1]}` : `${point[0]},${point[1]}@${level}`;
    set((state) => {
      const nextActive = { ...state.postEditActiveSplitNode };
      delete nextActive[key];
      return { postEditActiveSplitNode: nextActive };
    });
    if (get().postEditAutoConfirm) {
      void get().confirmPostEdit();
    }
  },

  /** Delete tool (GitHub issue #386, extended to split slots by #550) — removes every generation-
   * placed non-edge piece of content touching `point`'s nodes (start/finish marker, teleport links,
   * vertical passages, elevators, split slots), regardless of split state (every one of the point's
   * nodes loses its content in one click, per the issue's own scope decision — not just the
   * currently active split node). Unlike `resetPostEditPoint`, this never restores anything from
   * `_generatedEdges` — it's a pure removal, and it never touches `postEditDraftEdges` at all (the
   * `wall`/`reset` tools already own basic-edge removal).
   *
   * Appends one command per removed entity (`removeMeta`/`removeTeleport`/`removeVerticalPassage`/
   * `removeElevator`) rather than a single bundled `deletePoint` command (GitHub issue #545) — each
   * removal gets its own lifeline (`lifelineKeysOf` in `postEditReplay.ts`), so the "Changes" panel
   * lists them as separate entries and a later `resetPostEditPoint` still undoes every one of them
   * via the ordinary per-lifeline cascade, no dedicated `deletePoint` lifeline needed.
   *
   * A generation-baked vertical passage/elevator is a full baseline draft entry with its own stable
   * id (GitHub issue #564) — the `derived.verticalPassages`/`derived.elevators` loops above already
   * cover it, same as a user-created one; deleting it emits exactly one `removeVerticalPassage`/
   * `removeElevator`, not N raw edge-pair suppressions (the issue's own follow-up fix).
   *
   * Split slots (if any) are removed last, as a whole point via `removePostEditSplitSlots` (GitHub
   * issue #550 follow-up) — by then start/finish has already been cleared above, so a slot that was
   * assigned as start/finish is no longer blocked from removal. Unlike the other loops here,
   * `removePostEditSplitSlots` doesn't append one command per slot: a post-edit-created slot is
   * cascade-deleted out of the log entirely (as if never created), and any remaining
   * generation-baked slot is dropped by one `removeSplitPoint` command that also restores the
   * original node's own generation-time wiring — see its own doc comment for why. */
  deletePostEditPoint: (point) => {
    const state = get();
    if (state.postEditBaseline === null || state.postEditDerived === null) return;
    const level = activeFloorLevel(state);
    const { context } = state.postEditBaseline;
    const key = level === undefined ? `${point[0]},${point[1]}` : `${point[0]},${point[1]}@${level}`;
    const slotIds = state.postEditDerived.splitPoints[key] ?? [];

    // Split slots are removed FIRST (GitHub issue #550 follow-up) — `removePostEditSplitSlots`
    // cascade-deletes a post-edit-created slot's own creation lifeline (and everything that came to
    // depend on it, per `expandSlotReferenceCascade`), which must run against the log as it stood
    // BEFORE this action appended anything of its own. Running it after the meta/teleport/vertical/
    // elevator clearing loops below would have the cascade sweep up THEIR just-appended clearing
    // commands too (they reference the same doomed slot endpoint), silently undoing this action's own
    // "clear start/finish" step and leaving a baseline start/finish assignment behind instead of null.
    if (slotIds.length > 0) removePostEditSplitSlots(get, set, point, level, slotIds);

    const derived = get().postEditDerived;
    if (derived === null) return;
    const pointNodeIds = new Set(
      context.nodes.filter((n) => n.x === point[0] && n.y === point[1] && (n.level ?? 0) === (level ?? 0)).map((n) => n.id),
    );
    const remainingSlotIds = derived.splitPoints[key] ?? [];
    const draftTargets: PostEditEndpoint[] = [
      ...[...pointNodeIds].map((id) => nodeEndpoint(id)),
      ...remainingSlotIds.map((slotId) => splitEndpoint(point, slotId, level)),
    ];
    const endpointRefsTarget = (ep: PostEditEndpoint) => draftTargets.some((t) => endpointsEqual(ep, t));
    const refsTarget = (e: { from: PostEditEndpoint; to: PostEditEndpoint }) =>
      endpointRefsTarget(e.from) || endpointRefsTarget(e.to);

    if (derived.meta.start !== null && endpointRefsTarget(derived.meta.start)) {
      appendPostEditCommand(get, set, { kind: "removeMeta", slot: "start", id: "s", endpoint: derived.meta.start });
    }
    if (derived.meta.finish !== null && endpointRefsTarget(derived.meta.finish)) {
      appendPostEditCommand(get, set, { kind: "removeMeta", slot: "finish", id: "f", endpoint: derived.meta.finish });
    }
    for (const t of derived.teleports) {
      if (refsTarget(t)) appendPostEditCommand(get, set, { kind: "removeTeleport", id: t.id, from: t.from, to: t.to, direction: t.direction });
    }
    for (const p of derived.verticalPassages) {
      if (refsTarget(p)) appendPostEditCommand(get, set, { kind: "removeVerticalPassage", id: p.id, from: p.from, to: p.to, direction: p.direction });
    }
    for (const e of derived.elevators) {
      if (e.floors.some(endpointRefsTarget)) appendPostEditCommand(get, set, { kind: "removeElevator", id: e.id, floors: e.floors });
    }

    if (get().postEditAutoConfirm) {
      void get().confirmPostEdit();
    }
  },

  requestPostEditEntityDelete: (point, level, bulk) => {
    const state = get();
    const entities = buildPostEditPointEntitiesAt(state, point, level);
    if (entities.length === 0) return;
    // Held shift bypasses the picker dialog entirely and removes every entity at once — mirrors
    // `requestPresetEntityDelete`'s own bulk shortcut (GitHub issue #540).
    if (bulk) {
      get().deletePostEditPoint(point);
      return;
    }
    if (entities.length === 1) {
      get().removePostEditPointEntity(entities[0]);
      return;
    }
    set({ postEditEntityDeletePrompt: { point, level }, postEditSplitTargetPrompt: null });
  },

  cancelPostEditEntityDelete: () => set({ postEditEntityDeletePrompt: null }),

  requestPostEditEntityPick: (point, level, purpose) => {
    const entities = postEditEntitiesForPurpose(purpose, buildPostEditPointEntitiesAt(get(), point, level));
    if (entities.length === 0) return;
    if (entities.length === 1) {
      actOnPostEditEntity(get, set, purpose, entities[0]);
      return;
    }
    set({ postEditEntityPickPrompt: { point, level, purpose }, postEditSplitTargetPrompt: null, postEditEntityDeletePrompt: null });
  },

  requestPostEditSidePick: (from, to, level, purpose) => {
    const entities = buildPostEditSideEntitiesAt(get(), from, to, level);
    if (entities.length === 0) return;
    if (entities.length === 1) {
      actOnPostEditEntity(get, set, purpose, entities[0]);
      return;
    }
    set({ postEditEntityPickPrompt: { point: from, level, purpose, side: to }, postEditSplitTargetPrompt: null, postEditEntityDeletePrompt: null });
  },

  choosePostEditEntityPick: (descriptor) => {
    const prompt = get().postEditEntityPickPrompt;
    if (!prompt) return;
    set({ postEditEntityPickPrompt: null });
    actOnPostEditEntity(get, set, prompt.purpose, descriptor);
  },

  cancelPostEditEntityPick: () => set({ postEditEntityPickPrompt: null }),

  openPostEditScenarioPlacePrompt: (position) => set({ postEditScenarioPlacePrompt: position }),
  cancelPostEditScenarioPlacePrompt: () => set({ postEditScenarioPlacePrompt: null }),
  choosePostEditMarker: (slot) => {
    const picked = get().postEditScenarioPlacePrompt;
    set({ postEditScenarioPlacePrompt: null });
    if (picked?.target !== "cell" || get().postEditDerived?.meta[slot]) return;
    const endpoint = endpointOfScenarioCell(get().nodes, picked.cell);
    if (endpoint) get().setPostEditEndpoint(slot, endpoint);
  },
  choosePostEditScenarioKind: (kind) => {
    const picked = get().postEditScenarioPlacePrompt;
    set({ postEditScenarioPlacePrompt: null });
    if (!picked || !postEditKindsFor(picked.target).includes(kind)) return;
    const state = get();
    const ids = [
      ...state.postEditDraftScenarioComponents.map((c) => c.id),
      ...(state.postEditBaseline?.derived.scenarioComponents ?? []).map((c) => c.id),
      ...state.postEditCommands.flatMap((c) => (c.kind === "addScenarioComponent" ? [c.id] : [])),
    ];
    const id = formatPostEditId("scenarioComponent", Math.max(0, ...ids.map((x) => parsePostEditIdNumber("scenarioComponent", x))) + 1);
    const name = indexedPostEditComponentName(state.postEditDraftScenarioComponents, SCENARIO_KIND_UI[kind].label());
    const to: PostEditScenarioPosition = picked.target === "cell" ? picked : { ...picked, passageKind: "basic" };
    const logBefore = state.postEditCommands;
    const opens = openWallUnder(get, set, to, id);
    const added = appendPostEditCommand(get, set, { kind: "addScenarioComponent", id, component: { kind, settings: defaultPostEditSettings(kind, name) }, to, ...(opens ? { opens } : {}) });
    if (added) get().openPostEditScenarioComponentPanel(id, logBefore);
  },
  configurePostEditScenarioComponent: (id, settings) => {
    const current = get().postEditDraftScenarioComponents.find((c) => c.id === id);
    if (!current || JSON.stringify(current.settings) === JSON.stringify(settings)) return;
    appendPostEditCommand(get, set, { kind: "configureScenarioComponent", id, componentKind: current.kind, position: current.position, from: current.settings, to: settings });
  },
  openPostEditScenarioComponentPanel: (id, logBefore) => {
    if (!get().postEditDraftScenarioComponents.some((c) => c.id === id)) return;
    if (get().postEditScenarioEditBase?.id !== id) set({ postEditScenarioEditBase: { id, commands: logBefore ?? get().postEditCommands } });
    get().pushOrRetargetPanel("post-edit-scenario-component", { componentId: id });
  },
  endPostEditScenarioComponentEdit: (reason) => {
    const base = get().postEditScenarioEditBase;
    set({ postEditScenarioEditBase: null });
    if (!base) return;
    const known = new Set(base.commands);
    const current = get().postEditCommands;
    const mine = (c: PostEditCommand) => entityIdOf(c) === base.id;
    if (reason === "cancel") {
      // The commands made before the add of a new component (the wall it opened) belong to the session too.
      const addIndex = current.findIndex((c) => c.kind === "addScenarioComponent" && c.id === base.id && !known.has(c));
      const kept = current.filter((c, i) => known.has(c) || !(mine(c) || i < addIndex));
      const restored = [...base.commands, ...kept.filter((c) => !known.has(c))];
      if (restored.length !== current.length || restored.some((c, i) => c !== current[i])) replacePostEditCommands(get, set, restored, get().postEditDirty);
      return;
    }
    const session = current.filter((c) => !known.has(c) && mine(c));
    const configures = session.filter((c): c is Extract<PostEditCommand, { kind: "configureScenarioComponent" }> => c.kind === "configureScenarioComponent");
    if (configures.length === 0 || session.some((c) => c.kind === "removeScenarioComponent")) return;
    const from = configures[0].from;
    const to = configures[configures.length - 1].to;
    const merged: PostEditCommand[] = [];
    let wrote = false;
    for (const c of current) {
      if (c.kind === "configureScenarioComponent" && configures.includes(c)) {
        if (!wrote && JSON.stringify(from) !== JSON.stringify(to)) { merged.push({ ...c, from, to }); wrote = true; }
        continue;
      }
      merged.push(c);
    }
    const added = merged.findIndex((c) => c.kind === "addScenarioComponent" && c.id === base.id && !known.has(c));
    if (added !== -1) {
      const add = merged[added] as Extract<PostEditCommand, { kind: "addScenarioComponent" }>;
      merged.splice(added, 1, { ...add, component: { ...add.component, settings: to } });
      const folded = merged.filter((c) => !(c.kind === "configureScenarioComponent" && c.id === base.id && !known.has(c)));
      replacePostEditCommands(get, set, folded, get().postEditDirty);
      return;
    }
    replacePostEditCommands(get, set, merged, get().postEditDirty);
  },
  addPostEditScenarioVariable: () => {
    const state = get();
    const ids = [
      ...state.postEditDraftScenarioVariables.map((v) => v.id),
      ...(state.postEditBaseline?.derived.scenarioVariables ?? []).map((v) => v.id),
      ...state.postEditCommands.flatMap((c) => (c.kind === "addScenarioVariable" ? [c.variable.id] : [])),
    ];
    const id = Math.max(-1, ...ids) + 1;
    const label = m["scenario_map.variable_default_name"]();
    const taken = new Set(state.postEditDraftScenarioVariables.map((v) => v.name));
    let n = 1;
    while (taken.has(`${label} ${n}`)) n++;
    const variable: ScenarioVariable = { id, name: `${label} ${n}`, initial: 0, icon: DEFAULT_SCENARIO_PICTOGRAM };
    if (get().postEditScenarioVariableBase === null) set({ postEditScenarioVariableBase: state.postEditCommands });
    return appendPostEditCommand(get, set, { kind: "addScenarioVariable", variable }) ? id : null;
  },
  patchPostEditScenarioVariable: (id, patch) => {
    const variables = get().postEditDraftScenarioVariables;
    const current = variables.find((v) => v.id === id);
    if (!current) return;
    if (patch.name !== undefined && variableNameProblem(variables, patch.name, id) !== null) return;
    const to: ScenarioVariable = { ...current, ...patch, ...(patch.name !== undefined ? { name: patch.name.trim() } : {}) };
    if (JSON.stringify(to) === JSON.stringify(current)) return;
    // Edits made while the variables panel is open fold into the record of the variable they started: one add, one reconfigure.
    const base = get().postEditScenarioVariableBase ?? get().postEditCommands;
    if (get().postEditScenarioVariableBase === null) set({ postEditScenarioVariableBase: base });
    const known = new Set(base);
    const log = get().postEditCommands;
    const key = `scenarioVariable:${id}`;
    let at = -1;
    log.forEach((c, i) => {
      if (!known.has(c) && (c.kind === "addScenarioVariable" || c.kind === "patchScenarioVariable") && lifelineKeysOf(c)[0] === key) at = i;
    });
    if (at === -1) {
      appendPostEditCommand(get, set, { kind: "patchScenarioVariable", id, from: current, to });
      return;
    }
    const earlier = log[at];
    const merged: PostEditCommand | null = earlier.kind === "addScenarioVariable"
      ? { ...earlier, variable: to }
      : earlier.kind === "patchScenarioVariable" && JSON.stringify(earlier.from) !== JSON.stringify(to) ? { ...earlier, to } : null;
    replacePostEditCommands(get, set, log.flatMap((c, i) => (i !== at ? [c] : merged ? [merged] : [])), true);
  },
  editPostEditScenarioVariable: (id) => {
    if (!get().postEditDraftScenarioVariables.some((v) => v.id === id)) return;
    get().pushPanel("post-edit-scenario-variable-edit", { variableId: id });
    // Set after the push: a panel it replaces ends first and clears the base. A variable just added already holds the log from before its add.
    if (get().postEditScenarioVariableBase === null) set({ postEditScenarioVariableBase: get().postEditCommands });
  },
  endPostEditScenarioVariableEdit: (reason = "done") => {
    const base = get().postEditScenarioVariableBase;
    set({ postEditScenarioVariableBase: null });
    // The cross takes the edits back (a variable just added goes with them), "Confirm" keeps the one folded record (GitHub issue #1177).
    if (reason === "cancel" && base) replacePostEditCommands(get, set, base, get().postEditDirty);
  },
  removePostEditScenarioVariable: (id) => {
    const state = get();
    const variable = state.postEditDraftScenarioVariables.find((v) => v.id === id);
    if (!variable) return;
    // The elements that read the variable go with it or lose the checks of it, as on the scenario map. All of it is one group headed by the removal:
    // the Changes panel shows the removal, deleting it takes the group (GitHub issue #1177).
    const group = `variable:${id}`;
    for (const component of state.postEditDraftScenarioComponents) {
      if (!settingsUseVariable(component.settings, id)) continue;
      const settings = settingsWithoutVariable(component.settings, id);
      appendPostEditCommand(get, set, settings === null
        ? { kind: "removeScenarioComponent", id: component.id, componentKind: component.kind, from: component.position, group }
        : { kind: "configureScenarioComponent", id: component.id, componentKind: component.kind, position: component.position, from: component.settings, to: settings, group });
    }
    appendPostEditCommand(get, set, { kind: "removeScenarioVariable", variable });
  },
  movePostEditScenarioComponent: (id, picked) => {
    const current = get().postEditDraftScenarioComponents.find((c) => c.id === id);
    if (!current || picked.target !== current.position.target) return;
    const to: PostEditScenarioPosition = picked.target === "cell"
      ? picked
      : { ...picked, passageKind: current.position.target === "passage" ? current.position.passageKind : "basic" };
    if (JSON.stringify(to) === JSON.stringify(current.position)) return;
    const opens = openWallUnder(get, set, to, id);
    appendPostEditCommand(get, set, { kind: "moveScenarioComponent", id, componentKind: current.kind, from: current.position, to, ...(opens ? { opens } : {}) });
  },
  removePostEditScenarioComponent: (id) => {
    const current = get().postEditDraftScenarioComponents.find((c) => c.id === id);
    if (!current) return;
    appendPostEditCommand(get, set, { kind: "removeScenarioComponent", id, componentKind: current.kind, from: current.position });
  },

  takePostEditMoveRequest: () => {
    const request = get().postEditMoveRequest;
    if (request) set({ postEditMoveRequest: null });
    return request;
  },

  openPostEditEntitySettings: (descriptor) => {
    switch (descriptor.kind) {
      case "teleport":
      case "vertical_passage":
        set({ postEditConnectionSettingsPrompt: { kind: descriptor.kind, id: descriptor.id } });
        break;
      case "elevator":
        get().editPostEditElevator(descriptor.id, descriptor.endpoint);
        break;
      case "scenario_component":
        get().openPostEditScenarioComponentPanel(descriptor.id);
        break;
      case "split_point": {
        // The row's endpoint is the point's original node. The split-node panel is only shown
        // while its own tool is active (GitHub issue #699).
        const endpoint = descriptor.endpoint;
        const node = endpoint.kind === "node" ? get().nodes.find((n) => n.id === endpoint.id) : undefined;
        const point: [number, number] | undefined = node ? [node.x, node.y] : endpoint.kind === "split" ? endpoint.point : undefined;
        if (!point) break;
        get().setPostEditTool("manage_split_nodes");
        get().setPostEditFocusedPoint(point);
        break;
      }
      default:
        break;
    }
  },

  cancelPostEditConnectionSettings: () => set({ postEditConnectionSettingsPrompt: null }),

  removePostEditPointEntity: (descriptor) => {
    switch (descriptor.kind) {
      case "start":
        get().clearPostEditEndpoint("start");
        break;
      case "finish":
        get().clearPostEditEndpoint("finish");
        break;
      case "teleport":
        get().removePostEditTeleport(descriptor.id);
        break;
      case "vertical_passage":
        get().removePostEditVerticalPassage(descriptor.id);
        break;
      case "elevator":
        get().removePostEditElevator(descriptor.id);
        break;
      case "scenario_component":
        // A deletion in post-edit removes the component from the maze; the scenario map keeps it (GitHub issue #1177).
        get().removePostEditScenarioComponent(descriptor.id);
        break;
      case "split_point": {
        // GitHub issue #550 follow-up: one row for the whole tile, not one per slot — per-slot
        // removal has its own dedicated surface ("Manage split nodes"). `descriptor.endpoint` is the
        // point's original node (`buildPostEditPointEntities`'s own convention for this row).
        const state = get();
        const endpoint = descriptor.endpoint;
        const node = endpoint.kind === "node" ? state.nodes.find((n) => n.id === endpoint.id) : undefined;
        if (node) {
          const nodePoint: [number, number] = [node.x, node.y];
          const nodeLevel = node.level === 0 ? undefined : node.level;
          const key = nodeLevel === undefined ? `${nodePoint[0]},${nodePoint[1]}` : `${nodePoint[0]},${nodePoint[1]}@${nodeLevel}`;
          const slotIds = state.postEditDraftSplitPoints[key] ?? [];
          if (slotIds.length > 0) removePostEditSplitSlots(get, set, nodePoint, nodeLevel, slotIds);
        }
        break;
      }
    }

    const prompt = get().postEditEntityDeletePrompt;
    if (!prompt) return;
    const remaining = buildPostEditPointEntitiesAt(get(), prompt.point, prompt.level);
    if (remaining.length === 0) set({ postEditEntityDeletePrompt: null });
  },

  removeAllPostEditPointEntities: () => {
    const prompt = get().postEditEntityDeletePrompt;
    if (!prompt) return;
    set({ postEditEntityDeletePrompt: null });
    get().deletePostEditPoint(prompt.point);
  },

  requestPostEditReset: (point, level, bulk) => {
    const state = get();
    const lifelines = buildPostEditResetLifelinesAt(state, point, level);
    if (lifelines.length === 0) return;
    // Held shift bypasses the picker dialog entirely and resets every lifeline at once — mirrors
    // `requestPostEditEntityDelete`'s own bulk shortcut (GitHub issue #550/#540).
    if (bulk) {
      get().resetPostEditPoint(point);
      return;
    }
    if (lifelines.length === 1) {
      get().resetPostEditPointLifeline(lifelines[0].commandIndex);
      return;
    }
    set({ postEditResetPrompt: { point, level, lifelines }, postEditSplitTargetPrompt: null });
  },

  cancelPostEditReset: () => set({ postEditResetPrompt: null }),

  resetPostEditPointLifeline: (commandIndex, snapshotCommand, snapshotKeys) => {
    // A row resets only its own lifeline's LATEST command (GitHub issue #549 follow-up), same
    // single-entry-collapse-or-cascade semantics `deletePostEditCommand` already gives the Changes
    // panel's own per-row Delete action — not the whole lifeline via a lifeline-key cascade.
    const state = get();
    let actualIndex = snapshotCommand === undefined
      ? commandIndex
      : state.postEditCommands.findIndex((command) => samePostEditCommand(command, snapshotCommand));
    if (actualIndex < 0 && snapshotKeys !== undefined) {
      for (let i = state.postEditCommands.length - 1; i >= 0; i -= 1) {
        const keys = lifelineKeysOf(state.postEditCommands[i]);
        if (snapshotKeys.every((key) => keys.includes(key))) {
          actualIndex = i;
          break;
        }
      }
    }
    const targetCommand = actualIndex >= 0 ? state.postEditCommands[actualIndex] : undefined;
    if (targetCommand !== undefined) get().deletePostEditCommand(actualIndex);

    const prompt = get().postEditResetPrompt;
    if (!prompt) return;
    const removedCommand = snapshotCommand ?? targetCommand;
    const remaining = removedCommand === undefined
      ? prompt.lifelines
      : prompt.lifelines.filter((row) => !samePostEditCommand(row.command, removedCommand));
    if (remaining.length === 0) set({ postEditResetPrompt: null });
    else set({ postEditResetPrompt: { ...prompt, lifelines: remaining } });
  },

  resetAllPostEditPointLifelines: () => {
    const prompt = get().postEditResetPrompt;
    if (!prompt) return;
    set({ postEditResetPrompt: null });
    get().resetPostEditPoint(prompt.point);
  },

  resetPostEditCommand: (commandIndex) => {
    const state = get();
    if (state.postEditBaseline === null) return;
    const truncated = resetCommandsAt(state.postEditCommands, commandIndex);
    if (truncated === state.postEditCommands) return;
    replacePostEditCommands(get, set, truncated, true);
    if (get().postEditAutoConfirm) {
      void get().confirmPostEdit();
    }
  },

  deletePostEditCommand: (commandIndex) => {
    const state = get();
    if (state.postEditBaseline === null) return;
    const next = deleteCommandAt(state.postEditBaseline, state.postEditCommands, commandIndex);
    if (next === state.postEditCommands) return;
    replacePostEditCommands(get, set, next, true);
    if (get().postEditAutoConfirm) {
      void get().confirmPostEdit();
    }
  },

  compactPostEditLog: () => {
    const state = get();
    if (state.postEditBaseline === null) return;
    const next = compactPostEditCommands(state.postEditBaseline, state.postEditCommands);
    if (next === state.postEditCommands) return;
    replacePostEditCommands(get, set, next, true);
    if (get().postEditAutoConfirm) {
      void get().confirmPostEdit();
    }
  },

  setPostEditEndpoint: (kind, endpoint) => {
    const current = get().postEditDerived?.meta[kind] ?? null;
    const id = kind === "start" ? "s" : "f";
    appendPostEditCommand(get, set, current === null
      ? { kind: "addMeta", slot: kind, id, endpoint }
      : { kind: "setMeta", slot: kind, id, endpoint, previousEndpoint: current });
    if (get().postEditAutoConfirm) {
      void get().confirmPostEdit();
    }
  },
  clearPostEditEndpoint: (kind) => {
    const previousEndpoint = get().postEditDerived?.meta[kind] ?? undefined;
    if (!previousEndpoint) return;
    const id = kind === "start" ? "s" : "f";
    appendPostEditCommand(get, set, { kind: "removeMeta", slot: kind, id, endpoint: previousEndpoint });
    if (get().postEditAutoConfirm) {
      void get().confirmPostEdit();
    }
  },

  setPostEditTeleportPendingFrom: (nodeId) => set({ postEditTeleportPendingFrom: nodeId }),

  addPostEditTeleport: (from, to, direction) => {
    const nextId = get()._nextPostEditTeleportId;
    const id = formatPostEditId("teleport", nextId);
    const applied = appendPostEditCommand(get, set, { kind: "addTeleport", id, from, to, direction });
    if (applied) set({ _nextPostEditTeleportId: nextId + 1, postEditTeleportPendingFrom: null });
    if (get().postEditAutoConfirm) {
      void get().confirmPostEdit();
    }
  },

  setPostEditTeleportDirection: (id, direction) => {
    const target = get().postEditDraftTeleports.find((t) => t.id === id);
    if (!target || target.direction === direction) return;
    appendPostEditCommand(get, set, { kind: "setTeleportDirection", id, direction, from: target.from, to: target.to, absolute: true });
    if (get().postEditAutoConfirm) {
      void get().confirmPostEdit();
    }
  },

  removePostEditTeleport: (id) => {
    const target = get().postEditDraftTeleports.find((t) => t.id === id);
    if (!target) return;
    appendPostEditCommand(get, set, { kind: "removeTeleport", id, from: target.from, to: target.to, direction: target.direction });
    if (get().postEditAutoConfirm) {
      void get().confirmPostEdit();
    }
  },

  movePostEditTeleportEndpoint: (id, end, endpoint) => {
    const target = get().postEditDraftTeleports.find((t) => t.id === id);
    const from = end === "from" ? endpoint : target?.from;
    const to = end === "to" ? endpoint : target?.to;
    if (!from || !to || !target) return;
    appendPostEditCommand(get, set, { kind: "moveTeleportEndpoint", id, end, endpoint, from, to, direction: target.direction });
    if (get().postEditAutoConfirm) {
      void get().confirmPostEdit();
    }
  },

  ...createPostEditSplitActions(set, get),

  ...createPostEditVerticalActions(set, get),

  requestPostEditSplitTarget: (prompt) => set({ postEditSplitTargetPrompt: prompt }),

  cancelPostEditSplitTarget: () => set({ postEditSplitTargetPrompt: null, postEditDragOverride: null }),

  applyPostEditSplitTargetPick: (nodeId) => {
    const prompt = get().postEditSplitTargetPrompt;
    if (!prompt) return;
    // `nodeId` is a resolved `NodeId` — when the picked cell is a split point, that id may belong to
    // one of its numbered slots, not the original node. Resolving it through `resolveNodeIdToEndpoint`
    // (built fresh from live `state.nodes`/`postEditDraftSplitPoints`, same as `confirmPostEdit`'s
    // own resolver) turns it back into a proper `splitEndpoint(...)` in that case, so the resulting
    // teleport/vertical-passage/elevator/start/finish is recorded against the actual slot the user
    // picked. A bare `nodeEndpoint(nodeId)` here silently dropped every such entity from the delete
    // dialog's slot rows — `buildPostEditPointEntities` never matches a `node`-kind endpoint whose id
    // is a slot's resolved id against `nodesHere`'s own `splitEndpoint(...)` entry for that slot.
    const state = get();
    const endpoint = resolveNodeIdToEndpoint(state.nodes, state.postEditDraftSplitPoints, nodeId);
    const { action } = prompt;

    // GitHub issue #567: a `move_*`/`place_*` action defers a drag commit or a fresh placement
    // through a QUEUE of split points (see `postEditSplitTargetPrompt`'s own doc comment) — this
    // pick fills one slot of `picks` rather than dispatching immediately. `queue`/`picks` are
    // always present together for these five tools (the caller never opens one without the other).
    if (
      action.tool === "move_teleport_endpoint" || action.tool === "move_vertical_passage_endpoint" || action.tool === "move_elevator_endpoint"
      || action.tool === "place_vertical_passage" || action.tool === "place_elevator"
    ) {
      const queue = prompt.queue ?? [];
      const picks = [...(prompt.picks ?? [])];
      // `queue[0]` is always the point currently on screen (`PostEditController`/the slice action
      // that opened the prompt keeps `queue` un-shifted, mirroring `point`/`level`/`nodeIds` in its
      // own `[0]` — see `postEditSplitTargetPrompt`'s doc comment) — always defined here, since the
      // prompt is only ever opened with at least that one entry.
      const current = queue[0];
      const targetIndex = current ? current.targetIndex : 0;
      picks[targetIndex] = endpoint;
      const rest = queue.slice(1);
      if (rest.length > 0) {
        const next = rest[0];
        set({ postEditSplitTargetPrompt: { ...prompt, point: next.point, level: next.level, nodeIds: next.nodeIds, queue: rest, picks } });
        return;
      }
      // The queue is fully resolved now — clear the drag override too (see `PostEditController`'s
      // pointerup handlers for why it was left alone while the prompt was open): the `move_*`
      // dispatch below writes the final position straight into the draft, so the renderer no longer
      // needs the override to show it.
      set({ postEditSplitTargetPrompt: null, postEditDragOverride: null });
      if (action.tool === "move_teleport_endpoint") {
        const target = picks[0];
        if (target) get().movePostEditTeleportEndpoint(action.id, action.end, target);
      } else if (action.tool === "move_vertical_passage_endpoint") {
        const own = picks[0];
        const other = picks[1];
        if (own) get().movePostEditVerticalPassageEndpoint(action.id, action.end, own, other);
      } else if (action.tool === "move_elevator_endpoint") {
        const resolved = action.levels.map((level, i) => ({ level, endpoint: picks[i] })).filter((r): r is { level: number; endpoint: PostEditEndpoint } => r.endpoint !== undefined);
        if (resolved.length === action.levels.length) get().movePostEditElevatorEndpoint(action.id, resolved[0].level, resolved[0].endpoint, resolved.slice(1));
      } else if (action.tool === "place_vertical_passage") {
        const to = picks[0];
        if (to) commitPostEditVerticalPassage(get, set, action.origin, action.passageTool, action.direction, to);
      } else {
        const floors = picks.filter((p): p is PostEditEndpoint => p !== undefined);
        if (floors.length === action.levels.length) dispatchPostEditElevatorPlacement(get, set, action.editingId, floors);
      }
      return;
    }

    // Clears `postEditDragOverride` too, not just the prompt — a `set_start`/`set_finish` pick can
    // originate from a marker drag onto a split tile (GitHub issue #567 follow-up), whose in-flight
    // drag preview left an override pointing at the ORIGINAL (pre-dialog) resolved node; leaving it
    // set after this dispatch made the renderer keep showing the marker there until something else
    // happened to clear it later, even though `setPostEditEndpoint` below already wrote the
    // genuinely-picked node into the draft. Harmless no-op for every other `action.tool` here, none
    // of which touch a drag override.
    set({ postEditSplitTargetPrompt: null, postEditDragOverride: null });
    switch (action.tool) {
      case "set_start":
        get().setPostEditEndpoint("start", endpoint);
        break;
      case "set_finish":
        get().setPostEditEndpoint("finish", endpoint);
        break;
      case "vertical_passage_one_way":
      case "vertical_passage_two_way":
        get().startPostEditVerticalPassagePlacement(endpoint, action.tool);
        break;
      case "elevator":
        get().startPostEditElevatorPlacement(endpoint);
        break;
      case "teleport_one_way":
      case "teleport_two_way": {
        // Same two-click machine as `PostEditController.tryTeleportClick`, driven by node id: first
        // pick sets the pending origin, second pick (a different node) completes the link.
        const pendingFrom = get().postEditTeleportPendingFrom;
        if (pendingFrom === null) {
          get().setPostEditTeleportPendingFrom(nodeId);
        } else if (pendingFrom !== nodeId) {
          get().addPostEditTeleport(
            resolveNodeIdToEndpoint(state.nodes, state.postEditDraftSplitPoints, pendingFrom),
            endpoint,
            action.tool === "teleport_two_way" ? "two_way" : "forward",
          );
        }
        break;
      }
    }
  },

  setPostEditChangesEntityFilter: (id) => set({ postEditChangesEntityFilter: id }),

  setPostEditDragOverride: (override) => {
    if (postEditDragOverridesEqual(get().postEditDragOverride, override)) return;
    set({ postEditDragOverride: override });
  },
});

/** Starts carrying `descriptor` (move) or opens its settings surface (settings) — GitHub issue #748. */
function actOnPostEditEntity(
  get: () => MazeStore,
  set: (partial: Partial<MazeStore>) => void,
  purpose: EntityToolPurpose,
  descriptor: PostEditPointEntityDescriptor,
): void {
  if (purpose === "move") set({ postEditMoveRequest: descriptor });
  else get().openPostEditEntitySettings(descriptor);
}
