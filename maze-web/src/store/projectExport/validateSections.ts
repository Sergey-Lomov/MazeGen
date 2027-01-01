import type { NodeLockKind } from "../../wasm/types";
import type { PresetConnectionEntry, PresetTeleportEntry, PresetVerticalPassageEntry, PresetElevatorEntry } from "../../domain/fieldEditUtils";
import type { PostEditScenarioKind, PostEditScenarioPosition, PostEditScenarioSettings } from "../../scenario/scenarioPostEdit";
import { validateCondition, validateEvent, validateVariable } from "./validateScenarioMap";
import type { ScenarioCell, ScenarioPassageKind } from "../../scenario/scenarioModel";
import type { PostEditEndpoint } from "../../domain/postEditEndpoint";
import type { PresetEndpoint } from "../../domain/presetEndpoint";
import type { PostEditCommand, ResolvedRotateNode, ResolvedSplitEdgeFace, ResolvedSplitFace, ResolvedSplitSlot } from "../postEditCommandTypes";
import type { PostEditEdgeState } from "../postEditTypes";
import { MAX_NESTED_STRATEGY_DEPTH, QC_PROBLEM_CATEGORY } from "../storeTypes";
import type { QcProblem, QcZoneScopeTarget } from "../storeTypes";
import type {
  ProjectFilePostEdit,
  ProjectFileQcRule,
  ProjectFileStage,
  ProjectFileNestedStrategy,
  ProjectFileFloorField,
  ProjectFileQuality,
} from "./types";
import { availablePresetKeys, polyhedronNetMax } from "../../domain/fieldOps";
import { tessellationConfigOf, type BoxMode, type BoxNet, type FieldShape, type PresetFieldShape, type RectAxis, type TessellationKind } from "../../fieldConfig";
import {
  assertObject, assertString, assertNumber, assertBoolean, assertArray,
  assertStringRecord, assertStringRecordRecord, optEnum, assertUniqueIds, validateTeleportDirection, validateVerticalPassageDirection,
} from "../../validation/validatePrimitives";

// ─── Section validators ──────────────────────────────────────────────────────

/** Optional `absolute: true` marker of a settings-dialog direction command (GitHub issue #748). */
function validateAbsoluteFlag(v: unknown, path: string): { absolute?: true } {
  if (v === undefined) return {};
  if (assertBoolean(v, path) !== true) throw new Error(`${path}: expected true when present`);
  return { absolute: true };
}

/** Validates a preset field shape (`rect`, `parallelogram`, `circle`, `triangle`, `hexagon`, `box`). */
export function validatePresetFieldShape(v: unknown, path: string): PresetFieldShape {
  const shape = validateFieldShape(v, path);
  if (shape.shape === "custom") throw new Error(`${path}.shape: expected a preset shape`);
  return shape;
}

/** A preset switch `0..=max`; absent (older project files) means `0`. */
function assertSwitch<T extends number>(v: unknown, path: string, max: number): T {
  if (v === undefined) return 0 as T;
  if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > max) throw new Error(`${path}: expected 0..${max}`);
  return v as T;
}

export function validateFieldShape(v: unknown, path: string): FieldShape {
  const obj = assertObject(v, path);
  const shape = assertString(obj.shape, `${path}.shape`);
  switch (shape) {
    case "rect":
    case "torus":
    case "parallelogram":
      return { shape, cols: assertNumber(obj.cols, `${path}.cols`), rows: assertNumber(obj.rows, `${path}.rows`) };
    case "cylinder":
      return { shape, cols: assertNumber(obj.cols, `${path}.cols`), rows: assertNumber(obj.rows, `${path}.rows`), axis: assertSwitch<RectAxis>(obj.axis, `${path}.axis`, 1) };
    case "circle":
    case "hexagon":
      return { shape, radius: assertNumber(obj.radius, `${path}.radius`) };
    case "triangle":
      return { shape, side: assertNumber(obj.side, `${path}.side`) };
    case "tetrahedron":
    case "octahedron":
    case "icosahedron": {
      // Polyhedra are triangle-tessellation presets.
      const net = assertSwitch<number>(obj.net, `${path}.net`, polyhedronNetMax(tessellationConfigOf("tri"), shape));
      const mode = assertSwitch<BoxMode>(obj.mode, `${path}.mode`, 1);
      return { shape, side: assertNumber(obj.side, `${path}.side`), net, mode };
    }
    case "box":
      const net = assertSwitch<BoxNet>(obj.net, `${path}.net`, 1);
      const mode = assertSwitch<BoxMode>(obj.mode, `${path}.mode`, 1);
      return {
        shape,
        width: assertNumber(obj.width, `${path}.width`),
        height: assertNumber(obj.height, `${path}.height`),
        depth: assertNumber(obj.depth, `${path}.depth`),
        net,
        mode,
      };
    case "custom":
      return {
        shape,
        points: assertArray(obj.points, `${path}.points`).map((pt, i) => {
          const pair = assertArray(pt, `${path}.points[${i}]`);
          return [assertNumber(pair[0], `${path}.points[${i}][0]`), assertNumber(pair[1], `${path}.points[${i}][1]`)] as [number, number];
        }),
      };
    default:
      throw new Error(`Unknown field shape: ${shape}`);
  }
}

/** Validates one floor's own field-shape state (GitHub issue #338) — `shape`/`savedShapes` reuse
 * `validateFieldShape`; `freeFieldPoints` are plain coordinate arrays on disk (`fieldPoints`
 * itself is re-derived on load, same as the pre-#338 shape always did). */
/** Rejects a preset shape the maze-wide tessellation kind does not offer (`field_capabilities`). */
function assertShapeOfKind(shape: FieldShape, kind: TessellationKind, path: string): void {
  if (shape.shape !== "custom" && !availablePresetKeys(tessellationConfigOf(kind)).includes(shape.shape)) {
    throw new Error(`${path}: kind "${kind}" does not offer shape "${shape.shape}"`);
  }
}

export function validateFloorFieldConfig(v: unknown, path: string, kind: TessellationKind): ProjectFileFloorField {
  const obj = assertObject(v, path);
  const shape = validateFieldShape(obj.shape, `${path}.shape`);
  assertShapeOfKind(shape, kind, `${path}.shape`);
  const savedShapes: PresetFieldShape[] = obj.savedShapes != null
    ? assertArray(obj.savedShapes, `${path}.savedShapes`).map((sv, i) => {
      const saved = validatePresetFieldShape(sv, `${path}.savedShapes[${i}]`);
      assertShapeOfKind(saved, kind, `${path}.savedShapes[${i}]`);
      return saved;
    })
    : [];
  const validatePoints = (raw: unknown, kindPath: string): [number, number][] => {
    if (raw == null) return [];
    return assertArray(raw, kindPath).map((pt, i) => {
      const pair = assertArray(pt, `${kindPath}[${i}]`);
      return [assertNumber(pair[0], `${kindPath}[${i}][0]`), assertNumber(pair[1], `${kindPath}[${i}][1]`)] as [number, number];
    });
  };
  const freeObj = obj.freeFieldPoints != null ? assertObject(obj.freeFieldPoints, `${path}.freeFieldPoints`) : {};
  const freeFieldPoints = {
    square: validatePoints(freeObj.square, `${path}.freeFieldPoints.square`),
    hex: validatePoints(freeObj.hex, `${path}.freeFieldPoints.hex`),
    tri: validatePoints(freeObj.tri, `${path}.freeFieldPoints.tri`),
    cairo: validatePoints(freeObj.cairo, `${path}.freeFieldPoints.cairo`),
    square_octagon: validatePoints(freeObj.square_octagon, `${path}.freeFieldPoints.square_octagon`),
    brick: validatePoints(freeObj.brick, `${path}.freeFieldPoints.brick`),
    trihexagonal: validatePoints(freeObj.trihexagonal, `${path}.freeFieldPoints.trihexagonal`),
    snub_hexagonal: validatePoints(freeObj.snub_hexagonal, `${path}.freeFieldPoints.snub_hexagonal`),
    rhombitrihexagonal: validatePoints(freeObj.rhombitrihexagonal, `${path}.freeFieldPoints.rhombitrihexagonal`),
    truncated_hexagonal: validatePoints(freeObj.truncated_hexagonal, `${path}.freeFieldPoints.truncated_hexagonal`),
    truncated_trihexagonal: validatePoints(freeObj.truncated_trihexagonal, `${path}.freeFieldPoints.truncated_trihexagonal`),
    elongated_triangular: validatePoints(freeObj.elongated_triangular, `${path}.freeFieldPoints.elongated_triangular`),
    snub_square: validatePoints(freeObj.snub_square, `${path}.freeFieldPoints.snub_square`),
    curved_quadrilateral: validatePoints(freeObj.curved_quadrilateral, `${path}.freeFieldPoints.curved_quadrilateral`),
    radial: validatePoints(freeObj.radial, `${path}.freeFieldPoints.radial`),
    voronoi: validatePoints(freeObj.voronoi, `${path}.freeFieldPoints.voronoi`),
  };
  const fieldEditMode = optEnum(obj, "fieldEditMode", ["default", "custom"] as const, "default");
  return { shape, savedShapes, freeFieldPoints, fieldEditMode };
}

/** Validates a `PostEditEndpoint` tagged union (GitHub issue #221) — `kind: "node"` (a plain
 * resolved id) or `kind: "split"` (a `(point, slotId)` reference to one of a split point's extra
 * nodes). Only *format* is checked here — whether a `split` endpoint's point still actually
 * exists in the tessellation can't be verified at project-load time (no `Field` to check against
 * yet); that's `apply_split_points` on the WASM side's job, surfacing as an ordinary
 * `confirmPostEdit` error on first confirm after load, not a load-time failure. */
export function validatePostEditEndpoint(v: unknown, path: string): PostEditEndpoint {
  const obj = assertObject(v, path);
  const kind = assertString(obj.kind, `${path}.kind`);
  if (kind === "node") {
    return { kind: "node", id: assertNumber(obj.id, `${path}.id`) };
  }
  if (kind === "split") {
    let level: number | undefined;
    if (obj.level !== undefined) {
      level = assertNumber(obj.level, `${path}.level`);
      if (!Number.isInteger(level) || level < 0) throw new Error(`Expected non-negative integer level at ${path}.level, got ${level}`);
    }
    return {
      kind: "split",
      point: validateCoordPair(obj.point, `${path}.point`),
      slotId: assertNumber(obj.slotId, `${path}.slotId`),
      ...(level !== undefined ? { level } : {}),
    };
  }
  throw new Error(`Invalid PostEditEndpoint kind at ${path}.kind: ${kind}`);
}

function validateOptionalLevel(obj: Record<string, unknown>, path: string): number | undefined {
  if (obj.level === undefined) return undefined;
  const level = assertNumber(obj.level, `${path}.level`);
  if (!Number.isInteger(level) || level < 0) throw new Error(`Expected non-negative integer level at ${path}.level, got ${level}`);
  return level;
}

/** Validates a `PostEditEdgeState`/`PostEditEdge` face state. */
function validatePostEditEdgeState(v: unknown, path: string): PostEditEdgeState {
  const obj = assertObject(v, path);
  const kind = assertString(obj.kind, `${path}.kind`);
  const from = validatePostEditEndpoint(obj.from, `${path}.from`);
  const to = validatePostEditEndpoint(obj.to, `${path}.to`);
  if (kind === "wall" || kind === "basic") return { kind, from, to };
  if (kind === "one_way_forward" || kind === "one_way_backward") return { kind, from, to };
  throw new Error(`Invalid PostEditEdge kind at ${path}.kind: ${kind}`);
}

function validateResolvedSplitFaces(v: unknown, path: string): ResolvedSplitFace[] {
  return assertArray(v, path).map((f, i) => {
    const faceObj = assertObject(f, `${path}[${i}]`);
    return {
      faceIndex: assertNumber(faceObj.faceIndex, `${path}[${i}].faceIndex`),
      neighbor: validatePostEditEndpoint(faceObj.neighbor, `${path}[${i}].neighbor`),
    };
  });
}

function validateResolvedSplitSlot(v: unknown, path: string): ResolvedSplitSlot {
  const obj = assertObject(v, path);
  return {
    slotId: assertNumber(obj.slotId, `${path}.slotId`),
    faces: validateResolvedSplitFaces(obj.faces, `${path}.faces`),
  };
}

function validateResolvedSplitEdgeFaces(v: unknown, path: string): ResolvedSplitEdgeFace[] {
  return assertArray(v, path).map((f, i) => {
    const faceObj = assertObject(f, `${path}[${i}]`);
    return {
      neighbor: validatePostEditEndpoint(faceObj.neighbor, `${path}[${i}].neighbor`),
      toNeighbor: validatePostEditEdgeState(faceObj.toNeighbor, `${path}[${i}].toNeighbor`),
      fromNeighbor: validatePostEditEdgeState(faceObj.fromNeighbor, `${path}[${i}].fromNeighbor`),
    };
  });
}

/** `applySplitBlueprint`'s optional `originalFaces`/`blueprintTitleKey` (GitHub issue #545) — the
 * pre-existing node's own blueprint faces and the applied blueprint's title, folded into the same
 * command instead of trailing `setEdge` commands / left unresolved. Both are absent for a blueprint
 * applied to a point with no pre-existing node, or with no recognizable shape, respectively. */
function validateOptionalResolvedSplitFaces(obj: Record<string, unknown>, path: string): ResolvedSplitFace[] | undefined {
  if (obj.originalFaces === undefined) return undefined;
  return validateResolvedSplitFaces(obj.originalFaces, `${path}.originalFaces`);
}

function validateOptionalBlueprintTitleKey(obj: Record<string, unknown>, path: string): string | undefined {
  if (obj.blueprintTitleKey === undefined) return undefined;
  return assertString(obj.blueprintTitleKey, `${path}.blueprintTitleKey`);
}

function validateMetaId(v: unknown, slot: "start" | "finish", path: string): "s" | "f" {
  const id = assertString(v, path);
  const expected = slot === "start" ? "s" : "f";
  if (id !== expected) throw new Error(`Invalid meta id at ${path}: expected ${expected}`);
  return id;
}

function validateResolvedRotateNode(v: unknown, path: string): ResolvedRotateNode {
  const obj = assertObject(v, path);
  return {
    slotId: obj.slotId === undefined ? undefined : assertNumber(obj.slotId, `${path}.slotId`),
    faces: validateResolvedSplitEdgeFaces(obj.faces, `${path}.faces`),
  };
}

/** Validates one `PostEditCommand` (GitHub issue #543) — schema/format only, the first pass before
 * the fail-closed semantic replay (`mazeStore.ts`'s load path) rejects the whole log if any command
 * doesn't resolve against the freshly-regenerated baseline. Every `PostEditCommand` variant needs an
 * explicit case — the `default` throw catches an unknown/future `kind` from a newer file version
 * (already turned away earlier by the `version > CURRENT_VERSION` check, but defensive here too). */
export function validatePostEditCommand(v: unknown, path: string): PostEditCommand {
  const obj = assertObject(v, path);
  const kind = assertString(obj.kind, `${path}.kind`);
  switch (kind) {
    case "setEdge":
      return { kind, edge: validatePostEditEdgeState(obj.edge, `${path}.edge`) };
    case "setEdgePair":
      return {
        kind, a: validatePostEditEndpoint(obj.a, `${path}.a`), b: validatePostEditEndpoint(obj.b, `${path}.b`),
        aToB: validatePostEditEdgeState(obj.aToB, `${path}.aToB`), bToA: validatePostEditEdgeState(obj.bToA, `${path}.bToA`),
        ...validateGroup(obj.group, path),
      };
    case "addTeleport":
      return {
        kind, id: assertString(obj.id, `${path}.id`),
        from: validatePostEditEndpoint(obj.from, `${path}.from`), to: validatePostEditEndpoint(obj.to, `${path}.to`),
        direction: validateTeleportDirection(obj.direction, `${path}.direction`),
      };
    case "setTeleportDirection":
      return {
        kind, id: assertString(obj.id, `${path}.id`), direction: validateTeleportDirection(obj.direction, `${path}.direction`),
        from: validatePostEditEndpoint(obj.from, `${path}.from`), to: validatePostEditEndpoint(obj.to, `${path}.to`),
        ...validateAbsoluteFlag(obj.absolute, `${path}.absolute`),
      };
    case "moveTeleportEndpoint":
      return {
        kind, id: assertString(obj.id, `${path}.id`),
        end: obj.end === "from" || obj.end === "to" ? obj.end : (() => { throw new Error(`Invalid end at ${path}.end`); })(),
        endpoint: validatePostEditEndpoint(obj.endpoint, `${path}.endpoint`),
        from: validatePostEditEndpoint(obj.from, `${path}.from`), to: validatePostEditEndpoint(obj.to, `${path}.to`),
        direction: validateTeleportDirection(obj.direction, `${path}.direction`),
      };
    case "removeTeleport":
      return {
        kind, id: assertString(obj.id, `${path}.id`),
        from: validatePostEditEndpoint(obj.from, `${path}.from`), to: validatePostEditEndpoint(obj.to, `${path}.to`),
        direction: validateTeleportDirection(obj.direction, `${path}.direction`),
      };
    case "addMeta":
      if (obj.slot !== "start" && obj.slot !== "finish") throw new Error(`Invalid slot at ${path}.slot`);
      return { kind, slot: obj.slot, id: validateMetaId(obj.id, obj.slot, `${path}.id`), endpoint: validatePostEditEndpoint(obj.endpoint, `${path}.endpoint`) };
    case "setMeta":
      if (obj.slot !== "start" && obj.slot !== "finish") throw new Error(`Invalid slot at ${path}.slot`);
      return {
        kind, slot: obj.slot, id: obj.id === undefined ? undefined : validateMetaId(obj.id, obj.slot, `${path}.id`), endpoint: obj.endpoint === null ? null : validatePostEditEndpoint(obj.endpoint, `${path}.endpoint`),
        previousEndpoint: obj.previousEndpoint === undefined ? undefined : validatePostEditEndpoint(obj.previousEndpoint, `${path}.previousEndpoint`),
      };
    case "removeMeta":
      if (obj.slot !== "start" && obj.slot !== "finish") throw new Error(`Invalid slot at ${path}.slot`);
      return { kind, slot: obj.slot, id: validateMetaId(obj.id, obj.slot, `${path}.id`), endpoint: validatePostEditEndpoint(obj.endpoint, `${path}.endpoint`) };
    case "addSplitNode":
    case "removeSplitNode":
      return {
        kind, point: validateCoordPair(obj.point, `${path}.point`), level: validateOptionalLevel(obj, path),
        slotId: assertNumber(obj.slotId, `${path}.slotId`),
        pointId: assertString(obj.pointId, `${path}.pointId`),
      };
    case "rotateSplitPoint":
      return {
        kind, point: validateCoordPair(obj.point, `${path}.point`), level: validateOptionalLevel(obj, path),
        nodes: assertArray(obj.nodes, `${path}.nodes`).map((n, i) => validateResolvedRotateNode(n, `${path}.nodes[${i}]`)),
      };
    case "updateSplitNodeFaces":
      return {
        kind, point: validateCoordPair(obj.point, `${path}.point`), level: validateOptionalLevel(obj, path),
        // `undefined` addresses the point's original node (GitHub issue #564 follow-up) — same
        // "no entry/id means the original node" convention as `previousEndpoint` above.
        slotId: obj.slotId === undefined ? undefined : assertNumber(obj.slotId, `${path}.slotId`),
        faces: validateResolvedSplitEdgeFaces(obj.faces, `${path}.faces`),
        pointId: assertString(obj.pointId, `${path}.pointId`),
      };
    case "applySplitBlueprint":
      return {
        kind, point: validateCoordPair(obj.point, `${path}.point`), level: validateOptionalLevel(obj, path),
        resolvedSlots: assertArray(obj.resolvedSlots, `${path}.resolvedSlots`).map((s, i) => validateResolvedSplitSlot(s, `${path}.resolvedSlots[${i}]`)),
        originalFaces: validateOptionalResolvedSplitFaces(obj, path),
        blueprintTitleKey: validateOptionalBlueprintTitleKey(obj, path),
        pointId: assertString(obj.pointId, `${path}.pointId`),
      };
    case "addVerticalPassage":
      return {
        kind, id: assertString(obj.id, `${path}.id`),
        from: validatePostEditEndpoint(obj.from, `${path}.from`), to: validatePostEditEndpoint(obj.to, `${path}.to`),
        direction: validateVerticalPassageDirection(obj.direction, `${path}.direction`),
      };
    case "setVerticalPassageDirection":
      return {
        kind, id: assertString(obj.id, `${path}.id`), direction: validateVerticalPassageDirection(obj.direction, `${path}.direction`),
        from: validatePostEditEndpoint(obj.from, `${path}.from`), to: validatePostEditEndpoint(obj.to, `${path}.to`),
        ...validateAbsoluteFlag(obj.absolute, `${path}.absolute`),
      };
    case "moveVerticalPassageEndpoint":
      return {
        kind, id: assertString(obj.id, `${path}.id`),
        end: obj.end === "from" || obj.end === "to" ? obj.end : (() => { throw new Error(`Invalid end at ${path}.end`); })(),
        endpoint: validatePostEditEndpoint(obj.endpoint, `${path}.endpoint`),
        from: validatePostEditEndpoint(obj.from, `${path}.from`), to: validatePostEditEndpoint(obj.to, `${path}.to`),
        direction: validateVerticalPassageDirection(obj.direction, `${path}.direction`),
      };
    case "removeVerticalPassage":
      return {
        kind, id: assertString(obj.id, `${path}.id`),
        from: validatePostEditEndpoint(obj.from, `${path}.from`), to: validatePostEditEndpoint(obj.to, `${path}.to`),
        direction: validateVerticalPassageDirection(obj.direction, `${path}.direction`),
      };
    case "addElevator":
      return {
        kind, id: assertString(obj.id, `${path}.id`),
        floors: assertArray(obj.floors, `${path}.floors`).map((f, i) => validatePostEditEndpoint(f, `${path}.floors[${i}]`)),
      };
    case "updateElevatorFloors":
      return {
        kind, id: assertString(obj.id, `${path}.id`),
        floors: assertArray(obj.floors, `${path}.floors`).map((f, i) => validatePostEditEndpoint(f, `${path}.floors[${i}]`)),
      };
    case "removeElevator":
      return {
        kind, id: assertString(obj.id, `${path}.id`),
        floors: assertArray(obj.floors, `${path}.floors`).map((f, i) => validatePostEditEndpoint(f, `${path}.floors[${i}]`)),
      };
    case "addScenarioComponent": {
      const component = assertObject(obj.component, `${path}.component`);
      const componentKind = POST_EDIT_SCENARIO_KINDS.find((k) => k === component.kind);
      if (!componentKind) throw new Error(`Invalid scenario component kind at ${path}.component.kind`);
      return {
        kind, id: assertString(obj.id, `${path}.id`),
        component: { kind: componentKind, settings: validateScenarioSettings(component.settings, `${path}.component.settings`) },
        to: validateScenarioPosition(obj.to, `${path}.to`), ...validateOpens(obj.opens, path),
      };
    }
    case "configureScenarioComponent":
      return {
        kind, id: assertString(obj.id, `${path}.id`), componentKind: validateScenarioKind(obj.componentKind, `${path}.componentKind`),
        position: validateScenarioPosition(obj.position, `${path}.position`), ...validateGroup(obj.group, path),
        from: validateScenarioSettings(obj.from, `${path}.from`), to: validateScenarioSettings(obj.to, `${path}.to`),
      };
    case "addScenarioVariable": case "removeScenarioVariable":
      return { kind, variable: validateVariable(obj.variable, `${path}.variable`) };
    case "patchScenarioVariable":
      return { kind, id: assertNumber(obj.id, `${path}.id`), from: validateVariable(obj.from, `${path}.from`), to: validateVariable(obj.to, `${path}.to`) };
    case "moveScenarioComponent":
      return {
        kind, id: assertString(obj.id, `${path}.id`), componentKind: validateScenarioKind(obj.componentKind, `${path}.componentKind`),
        from: validateScenarioPosition(obj.from, `${path}.from`), to: validateScenarioPosition(obj.to, `${path}.to`),
        ...validateOpens(obj.opens, path),
      };
    case "removeScenarioComponent":
      return { kind, id: assertString(obj.id, `${path}.id`), componentKind: validateScenarioKind(obj.componentKind, `${path}.componentKind`), from: validateScenarioPosition(obj.from, `${path}.from`), ...validateGroup(obj.group, path) };
    default:
      throw new Error(`Invalid PostEditCommand kind at ${path}.kind: ${kind}`);
  }
}

const SCENARIO_PASSAGE_KINDS: readonly ScenarioPassageKind[] = ["basic", "teleport", "vertical_passage", "elevator"];

function validateScenarioCell(v: unknown, path: string): ScenarioCell {
  const obj = assertObject(v, path);
  return {
    x: assertNumber(obj.x, `${path}.x`), y: assertNumber(obj.y, `${path}.y`), level: assertNumber(obj.level, `${path}.level`),
    ...(obj.slot === undefined ? {} : { slot: assertNumber(obj.slot, `${path}.slot`) }),
  };
}

const POST_EDIT_SCENARIO_KINDS: readonly PostEditScenarioKind[] = ["node_event", "passage_event", "passage_condition"];

function validateOpens(v: unknown, path: string): { opens?: string } {
  return v === undefined ? {} : { opens: assertString(v, `${path}.opens`) };
}

function validateGroup(v: unknown, path: string): { group?: string } {
  return v === undefined ? {} : { group: assertString(v, `${path}.group`) };
}

function validateScenarioKind(v: unknown, path: string): PostEditScenarioKind {
  const kind = POST_EDIT_SCENARIO_KINDS.find((k) => k === v);
  if (!kind) throw new Error(`Invalid scenario component kind at ${path}`);
  return kind;
}

/** Validates the settings of a scenario component in a post-edit command (GitHub issue #1177). Format only. */
function validateScenarioSettings(v: unknown, path: string): PostEditScenarioSettings {
  const obj = assertObject(v, path);
  return {
    name: assertString(obj.name, `${path}.name`),
    ...(obj.event !== undefined ? { event: validateEvent(obj.event, `${path}.event`) } : {}),
    ...(obj.condition !== undefined ? { condition: validateCondition(obj.condition, `${path}.condition`) } : {}),
  };
}

/** Validates a scenario component position of a post-edit command (GitHub issue #1177). Format only. */
function validateScenarioPosition(v: unknown, path: string): PostEditScenarioPosition {
  const obj = assertObject(v, path);
  if (obj.target === "cell") return { target: "cell", cell: validateScenarioCell(obj.cell, `${path}.cell`) };
  if (obj.target === "passage") {
    const passageKind = SCENARIO_PASSAGE_KINDS.find((k) => k === obj.passageKind);
    if (!passageKind) throw new Error(`Invalid passage kind at ${path}.passageKind`);
    return { target: "passage", from: validateScenarioCell(obj.from, `${path}.from`), to: validateScenarioCell(obj.to, `${path}.to`), passageKind };
  }
  throw new Error(`Invalid scenario position target at ${path}.target`);
}

/** Validates `postEdit.nextSplitSlotId` (GitHub issue #543) — per-point high-water mark record,
 * each value a non-negative integer. */
export function validateSplitSlotIdMarks(v: unknown, path: string): Record<string, number> {
  const obj = assertObject(v, path);
  const result: Record<string, number> = {};
  for (const [key, raw] of Object.entries(obj)) {
    const n = assertNumber(raw, `${path}.${key}`);
    if (!Number.isInteger(n) || n < 0) throw new Error(`Expected non-negative integer at ${path}.${key}, got ${n}`);
    result[key] = n;
  }
  return result;
}

/** Validates `postEdit.splitPoints` (GitHub issue #221) — each value must be an array of unique
 * non-negative integer slotIds. Format only, same rationale as `validatePostEditEndpoint`. */
export function validateSplitPoints(v: unknown, path: string): Record<string, number[]> {
  const obj = assertObject(v, path);
  const result: Record<string, number[]> = {};
  for (const [key, raw] of Object.entries(obj)) {
    const arr = assertArray(raw, `${path}.${key}`);
    const slots = arr.map((s, i) => {
      const n = assertNumber(s, `${path}.${key}[${i}]`);
      if (!Number.isInteger(n) || n < 0) throw new Error(`Expected non-negative integer slotId at ${path}.${key}[${i}], got ${n}`);
      return n;
    });
    if (new Set(slots).size !== slots.length) throw new Error(`Duplicate slotId in ${path}.${key}`);
    result[key] = slots;
  }
  return result;
}

/** Validates `postEdit` as a replayable command log (GitHub issue #543) — schema/format only.
 * Semantic validity (every command's references actually resolve against the freshly-regenerated
 * baseline) is checked afterwards by `mazeStore.ts`'s fail-closed replay, which rejects the whole
 * section — commands and high-water marks together — the moment any single command doesn't apply,
 * rather than silently dropping just that one command (see `ProjectFilePostEdit`'s own doc
 * comment for why the marks can't be salvaged independently of the log). */
export function validatePostEdit(v: unknown): ProjectFilePostEdit {
  const obj = assertObject(v, "postEdit");
  const commands = assertArray(obj.commands, "postEdit.commands").map((c, i) => validatePostEditCommand(c, `postEdit.commands[${i}]`));
  return {
    commands,
    nextTeleportId: assertNumber(obj.nextTeleportId, "postEdit.nextTeleportId"),
    nextVerticalPassageId: assertNumber(obj.nextVerticalPassageId, "postEdit.nextVerticalPassageId"),
    nextElevatorId: assertNumber(obj.nextElevatorId, "postEdit.nextElevatorId"),
    nextSplitSlotId: validateSplitSlotIdMarks(obj.nextSplitSlotId, "postEdit.nextSplitSlotId"),
    nextSplitPointId: assertNumber(obj.nextSplitPointId, "postEdit.nextSplitPointId"),
  };
}

export function validateCoordPair(v: unknown, path: string): [number, number] {
  const arr = assertArray(v, path);
  return [assertNumber(arr[0], `${path}[0]`), assertNumber(arr[1], `${path}[1]`)];
}

// GitHub issue #231 — a preset endpoint is a point plus an optional slot. `slotId` is optional in
// the loaded JSON (omitted entirely for a plain, non-split endpoint) rather than `null`, matching
// how `presetEndpoint()` constructs entries client-side (`{ point }`, no `slotId` key at all).
// GitHub issue #340 — `level` is likewise optional (absent means floor 0), matching
// `presetEndpoint()`'s own optional-key convention.
export function validatePresetEndpoint(v: unknown, path: string): PresetEndpoint {
  const obj = assertObject(v, path);
  const point = validateCoordPair(obj.point, `${path}.point`);
  let slotId: number | undefined;
  if (obj.slotId !== undefined) {
    slotId = assertNumber(obj.slotId, `${path}.slotId`);
    if (!Number.isInteger(slotId) || slotId < 0) throw new Error(`Expected non-negative integer slotId at ${path}.slotId, got ${slotId}`);
  }
  let level: number | undefined;
  if (obj.level !== undefined) {
    level = assertNumber(obj.level, `${path}.level`);
    if (!Number.isInteger(level) || level < 0) throw new Error(`Expected non-negative integer level at ${path}.level, got ${level}`);
  }
  return { point, ...(slotId !== undefined ? { slotId } : {}), ...(level !== undefined ? { level } : {}) };
}

export function validatePresetConnectionEntry(v: unknown, path: string): PresetConnectionEntry {
  const obj = assertObject(v, path);
  const state = assertString(obj.state, `${path}.state`);
  const source = assertString(obj.source, `${path}.source`);
  if (state !== "wall" && state !== "passage" && state !== "one_way_forward" && state !== "one_way_backward" && state !== "undefined")
    throw new Error(`Invalid preset connection state at ${path}.state: ${state}`);
  if (source !== "user" && source !== "default")
    throw new Error(`Invalid preset connection source at ${path}.source: ${source}`);
  return {
    from: validatePresetEndpoint(obj.from, `${path}.from`),
    to: validatePresetEndpoint(obj.to, `${path}.to`),
    state: state as PresetConnectionEntry["state"],
    source: source as "user" | "default",
  };
}

// `disabled` defaults to `false` for project files saved before the per-check toggle existed —
// same pattern as `ruleDisabled`'s default in `validateQcRule` below.
export function validateCheckInstance(v: unknown, path: string): { localId: number; typeId: string; params: Record<string, string>; disabled: boolean } {
  const obj = assertObject(v, path);
  return {
    localId: assertNumber(obj.localId, `${path}.localId`),
    typeId: assertString(obj.typeId, `${path}.typeId`),
    params: assertStringRecord(obj.params ?? {}, `${path}.params`),
    disabled: typeof obj.disabled === "boolean" ? obj.disabled : false,
  };
}

// Mirrors `NestedStrategyState` — absent entirely for project files saved before nested
// strategies existed, same recovery pattern `ruleDisabled`/stage `disabled` already use.
// `depth` guards against a maliciously or accidentally deep `nested` chain in a loaded file —
// this is the one nested-strategy recursion that crosses a real trust boundary (an arbitrary
// file from disk, not web-UI-generated state), so it's the one that must not blow the call stack.
export function validateNestedStrategy(v: unknown, path: string, depth = 0): ProjectFileNestedStrategy {
  if (depth >= MAX_NESTED_STRATEGY_DEPTH) {
    throw new Error(`${path}: nested strategy chain exceeds max depth of ${MAX_NESTED_STRATEGY_DEPTH}`);
  }
  const obj = assertObject(v, path);
  const slotId = assertString(obj.slotId, `${path}.slotId`);
  const strategyId = assertString(obj.strategyId, `${path}.strategyId`);
  const params = assertStringRecord(obj.params ?? {}, `${path}.params`);
  const nested = obj.nested != null
    ? assertArray(obj.nested, `${path}.nested`).map((n, i) => validateNestedStrategy(n, `${path}.nested[${i}]`, depth + 1))
    : [];
  // Older files lack this UI-only flag; match the default for newly created nested strategies.
  const collapsed = typeof obj.collapsed === "boolean" ? obj.collapsed : true;
  return { slotId, strategyId, params, nested, collapsed };
}

// `name` is `null` (no custom name — VM resolves it to the issue kind's live-locale label, see
// GitHub issue #556) both for files that explicitly saved `null` and for project files saved
// before rule naming existed at all — the old "Rule N" positional-default text would otherwise
// get frozen in as a permanent custom name on load, the exact staleness bug #556 fixes for
// never-renamed rules. `ruleDisabled` defaults to false for a similar reason (files saved before
// the whole-rule toggle existed never had any of their checks excluded). `kind` defaults to ""
// for files saved before rules carried their own kind (it used to be derived from the first
// member check at runtime) — an empty-string kind only affects the "add check to rule" candidate
// match, not loading itself, and gets corrected as soon as the user adds or removes a member check.
export function validateQcRule(v: unknown, path: string): ProjectFileQcRule {
  const obj = assertObject(v, path);
  const id = assertString(obj.id, `${path}.id`);
  const name = typeof obj.name === "string" ? obj.name : null;
  const kind = typeof obj.kind === "string" ? obj.kind : "";
  const checks = assertArray(obj.checks, `${path}.checks`).map((c, i) => validateCheckInstance(c, `${path}.checks[${i}]`));
  assertUniqueIds(checks, (c) => c.localId, "localId", `${path}.checks`);
  const strategyId = obj.strategyId === null || obj.strategyId === undefined ? null : assertString(obj.strategyId, `${path}.strategyId`);
  const disabled = assertBoolean(obj.disabled, `${path}.disabled`);
  const ruleDisabled = typeof obj.ruleDisabled === "boolean" ? obj.ruleDisabled : false;
  const nestedStrategies = obj.nestedStrategies != null
    ? assertArray(obj.nestedStrategies, `${path}.nestedStrategies`).map((n, i) => validateNestedStrategy(n, `${path}.nestedStrategies[${i}]`))
    : [];
  // Absent entirely for project files saved before rule-level params existed (GitHub issue
  // #253) — same recovery pattern `nestedStrategies` above uses.
  const params = assertStringRecord(obj.params ?? {}, `${path}.params`);
  const strategyParams = assertStringRecord(obj.strategyParams ?? {}, `${path}.strategyParams`);
  // `collapsed` defaults to `false` for files saved before rule collapsing existed (GitHub issue
  // #320) — same recovery pattern `ruleDisabled` above uses.
  const collapsed = typeof obj.collapsed === "boolean" ? obj.collapsed : false;
  // Absent for files saved before problems existed (GitHub issue #1044).
  const problems = obj.problems != null
    ? assertArray(obj.problems, `${path}.problems`).map((p, i) => validateQcProblem(p, `${path}.problems[${i}]`))
    : [];
  // Absent means the whole map, and so do files saved before zone scopes existed (GitHub issue #1039).
  const zoneScope = obj.zoneScope != null ? validateZoneScope(obj.zoneScope, `${path}.zoneScope`) : undefined;
  return { id, name, kind, checks, strategyId, strategyParams, disabled, ruleDisabled, nestedStrategies, params, collapsed, ...(problems.length > 0 ? { problems } : {}), ...(zoneScope ? { zoneScope } : {}) };
}

function validateZoneScope(v: unknown, path: string): QcZoneScopeTarget {
  const obj = assertObject(v, path);
  const id = assertNumber(obj.id, `${path}.id`);
  const missing = obj.missingCellType === undefined ? {} : { missingCellType: assertString(obj.missingCellType, path + ".missingCellType") };
  if (obj.kind === "zone") return { kind: "zone", id, ...missing };
  if (obj.kind !== "group") throw new Error(`Invalid zone scope kind at ${path}.kind`);
  const mode = obj.mode ?? "union";
  if (mode !== "union" && mode !== "iteration") throw new Error(`Invalid zone scope mode at ${path}.mode`);
  return { kind: "group", id, mode, ...missing };
}

function validateQcProblem(v: unknown, path: string): QcProblem {
  const obj = assertObject(v, path);
  const code = assertString(obj.code, `${path}.code`);
  if (!(code in QC_PROBLEM_CATEGORY)) throw new Error(`Invalid problem code at ${path}.code: ${code}`);
  const scope = assertString(obj.scope, `${path}.scope`);
  if (scope !== "check" && scope !== "strategy" && scope !== "nested") throw new Error(`Invalid problem scope at ${path}.scope: ${scope}`);
  return {
    code: code as QcProblem["code"],
    scope,
    ...(obj.localId !== undefined ? { localId: assertNumber(obj.localId, `${path}.localId`) } : {}),
    ...(obj.paramId !== undefined ? { paramId: assertString(obj.paramId, `${path}.paramId`) } : {}),
  };
}

// See GitHub issue #65. Shape-only validation here — cross-stage integrity (duplicate rule id
// across stages, unknown rule id referenced, rule missing from every stage) is checked once, in
// `parseAndValidate`, after every rule and stage has been individually validated (needs the full
// `rules` list to check against, not available per-stage).
// `disabled` defaults to `false` for stages saved before the whole-stage toggle existed (see
// GitHub issue #65's UI follow-up) — same pattern as `ruleDisabled`'s default in `validateQcRule`.
export function validateQcStage(v: unknown, path: string): ProjectFileStage {
  const obj = assertObject(v, path);
  const id = assertString(obj.id, `${path}.id`);
  const name = assertString(obj.name, `${path}.name`);
  const ruleIds = assertArray(obj.ruleIds, `${path}.ruleIds`).map((r, i) => assertString(r, `${path}.ruleIds[${i}]`));
  const disabled = typeof obj.disabled === "boolean" ? obj.disabled : false;
  // `collapsed` defaults to `false` for files saved before stage collapsing existed (GitHub
  // issue #320) — same pattern as `disabled`'s own default above.
  const collapsed = typeof obj.collapsed === "boolean" ? obj.collapsed : false;
  return { id, name, ruleIds, disabled, collapsed, ...(obj.scenario === true ? { scenario: true } : {}) };
}

export function validatePresetTeleportEntry(v: unknown, path: string): PresetTeleportEntry {
  const obj = assertObject(v, path);
  return {
    id: assertNumber(obj.id, `${path}.id`),
    from: validatePresetEndpoint(obj.from, `${path}.from`),
    to: validatePresetEndpoint(obj.to, `${path}.to`),
    direction: validateTeleportDirection(obj.direction, `${path}.direction`),
  };
}

export function validatePresetVerticalPassageEntry(v: unknown, path: string): PresetVerticalPassageEntry {
  const obj = assertObject(v, path);
  return {
    id: assertNumber(obj.id, `${path}.id`),
    from: validatePresetEndpoint(obj.from, `${path}.from`),
    to: validatePresetEndpoint(obj.to, `${path}.to`),
    direction: validateVerticalPassageDirection(obj.direction, `${path}.direction`),
  };
}

export function validatePresetElevatorEntry(v: unknown, path: string): PresetElevatorEntry {
  const obj = assertObject(v, path);
  return {
    id: assertNumber(obj.id, `${path}.id`),
    floors: assertArray(obj.floors, `${path}.floors`).map((f, i) => validatePresetEndpoint(f, `${path}.floors[${i}]`)),
  };
}

export function validateNodeLockKind(v: unknown, path: string): NodeLockKind {
  const kind = assertString(v, path);
  if (kind !== "in" && kind !== "out" && kind !== "both")
    throw new Error(`Invalid NodeLockKind at ${path}: ${kind}`);
  return kind;
}

/** The quality control section — the project file's `quality` and a quality preset's whole
 *  payload (GitHub issue #751). Shape problems in a present key throw; keys absent in older files
 *  fall back to their defaults. */
export function validateQuality(v: unknown, path: string): ProjectFileQuality {
  const qualObj = assertObject(v, path);
  // Rules with no kind (e.g. corrupted or saved before rules carried a kind) can never accept a
  // check via "add check to rule" again (the candidate filter matches by kind) — drop them on load
  // rather than keep them around as permanently inert cards.
  const rules = assertArray(qualObj.rules, `${path}.rules`)
    .map((v, i) => validateQcRule(v, `${path}.rules[${i}]`))
    .filter((r) => r.kind !== "");
  assertUniqueIds(rules, (r) => r.id, "rule id", `${path}.rules`);
  // See GitHub issue #65 and Specs/quality-feature.md's "Project file persistence" section.
  // Two cases: the key is absent entirely (file saved before this feature — recovery synthesizes
  // one stage covering every rule, not a registered migration, same pattern as
  // repairMaxIterations/ruleDisabled below) vs. the key is present (validated for full
  // consistency against `rules` — any violation is a hard parse error, not a silent recovery,
  // since a present-but-inconsistent key means the file is corrupted, not merely old).
  const ruleIds = new Set(rules.map((r) => r.id));
  let stages: ProjectFileStage[];
  if (!("stages" in qualObj)) {
    stages = [{ id: "stage_1", name: "Stage 1", ruleIds: rules.map((r) => r.id), disabled: false, collapsed: false }];
  } else {
    const parsedStages = assertArray(qualObj.stages, `${path}.stages`).map((v, i) => validateQcStage(v, `${path}.stages[${i}]`));
    assertUniqueIds(parsedStages, (s) => s.id, "stage id", `${path}.stages`);
    // A `ruleId` in a stage that doesn't resolve to a surviving rule is only ever a rule dropped
    // by the kind-drop recovery above (see "Rules with no kind" comment) — that rule never
    // reaches `rules`/`ruleIds`, so a strict "unknown rule id" error here would fire on every
    // legacy file exercising that same recovery path. Scrub it silently instead; genuinely
    // unknown ids (never present in the file's own `quality.rules` at all) are indistinguishable
    // from this case at this point and get the same silent scrub — a stricter check would need to
    // track "known but kind-dropped" separately, which isn't worth the complexity for a
    // stale-reference cleanup that's a no-op either way.
    stages = parsedStages.map((s) => ({ ...s, ruleIds: s.ruleIds.filter((id) => ruleIds.has(id)) }));
    const seenInStage = new Set<string>();
    for (const stage of stages) {
      for (const ruleId of stage.ruleIds) {
        if (seenInStage.has(ruleId)) throw new Error(`${path}.stages: rule id ${ruleId} appears in more than one stage`);
        seenInStage.add(ruleId);
      }
    }
    for (const r of rules) {
      if (!seenInStage.has(r.id)) throw new Error(`${path}.stages: rule id ${r.id} is not assigned to any stage`);
    }
  }
  // Project files written before #774 kept top-level strategy params keyed by strategy id.
  // Copy each legacy value to every rule using that strategy on load; subsequent saves use the
  // rule-local field and no longer retain this ambiguous shared map.
  const legacyStrategyParams = "strategyParams" in qualObj
    ? assertStringRecordRecord(qualObj.strategyParams, `${path}.strategyParams`)
    : {};
  const normalizedRules = rules.map((rule) => (
    Object.keys(rule.strategyParams).length > 0 || rule.strategyId === null
      ? rule
      : { ...rule, strategyParams: legacyStrategyParams[rule.strategyId] ?? {} }
  ));
  // Optional — files saved before this setting existed (key absent entirely) default to the same
  // values as a fresh store (see generationSlice's initial state): max_iterations capped, no time
  // budget. A key that *is* present but `null` (the user explicitly disabled that limit) must
  // stay `null`, not fall back to the default — checked via `in`, not `typeof === "number"`,
  // which would also catch the legitimate "disabled" case and silently re-enable it on load.
  const repairMaxIterations = "repairMaxIterations" in qualObj
    ? (typeof qualObj.repairMaxIterations === "number" ? qualObj.repairMaxIterations : null)
    : 100;
  const repairTimeBudgetSecs = "repairTimeBudgetSecs" in qualObj
    ? (typeof qualObj.repairTimeBudgetSecs === "number" ? qualObj.repairTimeBudgetSecs : null)
    : 10;
  return { rules: normalizedRules, stages, repairMaxIterations, repairTimeBudgetSecs };
}
