import type { ProjectFileScenarioMap } from "./types";
import {
  SCENARIO_COMPARE_OPS, SCENARIO_COMPONENT_KINDS, SCENARIO_EVENT_APPLIES, SCENARIO_PASSAGE_KINDS, NO_VARIABLE, COMPONENT_ID_PREFIX, ROUTE_CONSTRAINT_ID_PREFIX, componentCountOfKind, defaultComponentSettings,
  type ScenarioCell, type ScenarioComponent, type ScenarioComponentKind, type ScenarioCondition, type ScenarioEventSettings, type ScenarioRouteConstraint, type ScenarioVariable,
} from "../../scenario/scenarioModel";
import type { ZoneOverrideTarget } from "../zonesTypes";
import { WHOLE_MAZE_TARGET } from "../../domain/wholeMazeZone";
import { DEFAULT_SCENARIO_PICTOGRAM, isScenarioPictogram } from "../../domain/scenarioPictograms";
import { assertArray, assertNumber, assertObject, assertString, assertUniqueIds } from "../../validation/validatePrimitives";

function assertInteger(v: unknown, path: string): number {
  const n = assertNumber(v, path);
  if (!Number.isInteger(n)) throw new Error(`Expected ${path} to be an integer`);
  return n;
}

/** An integer of at least `min`: the component counters start at 1, the variable ids and their counter at 0 (core ids). */
function assertIntegerFrom(v: unknown, min: number, path: string): number {
  const n = assertInteger(v, path);
  if (n < min) throw new Error(`Expected ${path} to be ${min} or more`);
  return n;
}

/** The id of a variable an event or a comparison names, or `NO_VARIABLE` while none is chosen. */
function assertVariableRef(v: unknown, path: string): number {
  return assertIntegerFrom(v, NO_VARIABLE, path);
}

/** The number after the highest `<prefix><n>` id of `items`. */
function nextFreeNumber(items: readonly { id: string }[], prefix: string): number {
  let max = 0;
  for (const { id } of items) {
    if (id.startsWith(prefix)) max = Math.max(max, Number(id.slice(prefix.length)) || 0);
  }
  return max + 1;
}

export function validateVariable(raw: unknown, path: string): ScenarioVariable {
  const obj = assertObject(raw, path);
  const id = assertIntegerFrom(obj.id, 0, `${path}.id`);
  const initial = assertInteger(obj.initial, `${path}.initial`);
  const name = assertString(obj.name, `${path}.name`);
  if (name.trim() === "") throw new Error(`Expected ${path}.name not to be empty`);
  return { id, name, initial, icon: isScenarioPictogram(obj.icon) ? obj.icon : DEFAULT_SCENARIO_PICTOGRAM };
}

/** A saved condition may not nest deeper than this: a hand-edited file cannot overflow the stack. */
const MAX_CONDITION_NESTING = 64;

function assertOneOf<T extends string>(v: unknown, allowed: readonly T[], path: string): T {
  const value = assertString(v, path) as T;
  if (!allowed.includes(value)) throw new Error(`Expected ${path} to be one of ${allowed.join(", ")}`);
  return value;
}

function validateCell(raw: unknown, path: string): ScenarioCell {
  const obj = assertObject(raw, path);
  return { x: assertInteger(obj.x, `${path}.x`), y: assertInteger(obj.y, `${path}.y`), level: assertIntegerFrom(obj.level, 0, `${path}.level`) };
}

export function validateEvent(raw: unknown, path: string): ScenarioEventSettings {
  const obj = assertObject(raw, path);
  return { variable: assertVariableRef(obj.variable, `${path}.variable`), delta: assertInteger(obj.delta, `${path}.delta`), apply: assertOneOf(obj.apply, SCENARIO_EVENT_APPLIES, `${path}.apply`) };
}

export function validateCondition(raw: unknown, path: string, depth = 1): ScenarioCondition {
  if (depth > MAX_CONDITION_NESTING) throw new Error(`Expected ${path} to nest at most ${MAX_CONDITION_NESTING} levels`);
  const obj = assertObject(raw, path);
  const type = assertOneOf(obj.type, ["compare", "all", "any", "not"] as const, `${path}.type`);
  if (type === "compare") {
    return { type, variable: assertVariableRef(obj.variable, `${path}.variable`), op: assertOneOf(obj.op, SCENARIO_COMPARE_OPS, `${path}.op`), value: assertInteger(obj.value, `${path}.value`) };
  }
  if (type === "not") return { type, child: validateCondition(obj.child, `${path}.child`, depth + 1) };
  return { type, children: assertArray(obj.children, `${path}.children`).map((c, i) => validateCondition(c, `${path}.children[${i}]`, depth + 1)) };
}

function validateZoneTarget(raw: unknown, path: string): ZoneOverrideTarget {
  const obj = assertObject(raw, path);
  return { kind: assertOneOf(obj.kind, ["zone", "group"] as const, `${path}.kind`), id: assertInteger(obj.id, `${path}.id`) };
}

function validateComponent(raw: unknown, path: string, variableIds: ReadonlySet<number>): ScenarioComponent {
  const obj = assertObject(raw, path);
  const kind = assertString(obj.kind, `${path}.kind`) as ScenarioComponentKind;
  if (!SCENARIO_COMPONENT_KINDS.includes(kind)) throw new Error(`Expected ${path}.kind to be one of ${SCENARIO_COMPONENT_KINDS.join(", ")}`);
  const used = obj.variableIds === undefined ? [] : assertArray(obj.variableIds, `${path}.variableIds`).map((v, i) => assertNumber(v, `${path}.variableIds[${i}]`));
  // A use of a variable the file does not define is dropped, like a repeated one.
  const known = [...new Set(used)].filter((id) => variableIds.has(id));
  // A map saved before the components had settings (GitHub issue #1158) gets the defaults of each kind.
  return {
    id: assertString(obj.id, `${path}.id`),
    kind,
    name: assertString(obj.name, `${path}.name`),
    x: assertNumber(obj.x, `${path}.x`),
    y: assertNumber(obj.y, `${path}.y`),
    ...(known.length > 0 ? { variableIds: known } : {}),
    ...defaultComponentSettings(kind),
    ...(obj.unplaced === true ? { unplaced: true } : {}),
    // A file saved before the whole maze was a zone of its own (GitHub issue #1178) has no zone on an unplaced component.
    ...(obj.zone != null ? { zone: validateZoneTarget(obj.zone, `${path}.zone`) } : obj.unplaced === true ? { zone: WHOLE_MAZE_TARGET } : {}),
    ...(obj.cell != null ? { cell: validateCell(obj.cell, `${path}.cell`) } : {}),
    ...(obj.from != null ? { from: validateCell(obj.from, `${path}.from`) } : {}),
    ...(obj.to != null ? { to: validateCell(obj.to, `${path}.to`) } : {}),
    ...(obj.passageKind != null ? { passageKind: assertOneOf(obj.passageKind, SCENARIO_PASSAGE_KINDS, `${path}.passageKind`) } : {}),
    ...(obj.passageKinds != null ? { passageKinds: assertArray(obj.passageKinds, `${path}.passageKinds`).map((k, i) => assertOneOf(k, SCENARIO_PASSAGE_KINDS, `${path}.passageKinds[${i}]`)) } : {}),
    ...(obj.oneWay === true ? { oneWay: true } : {}),
    ...(obj.event != null ? { event: validateEvent(obj.event, `${path}.event`) } : {}),
    ...(obj.condition != null ? { condition: validateCondition(obj.condition, `${path}.condition`) } : {}),
  };
}

/** The scenario map of a project file (GitHub issue #1158). Rejects a map without a start or without a finish, a duplicate id
 *  and a route constraint to an unknown component; a self one and a second one between the same two components are dropped. */
export function validateScenarioMap(raw: unknown, path: string): ProjectFileScenarioMap {
  const obj = assertObject(raw, path);
  // A file without variables (saved before issue #1162) has none.
  const variables = obj.variables === undefined ? [] : assertArray(obj.variables, `${path}.variables`).map((v, i) => validateVariable(v, `${path}.variables[${i}]`));
  assertUniqueIds(variables, (v) => v.id, "scenario variable id", `${path}.variables`);
  assertUniqueIds(variables, (v) => v.name, "scenario variable name", `${path}.variables`);
  const variableIds = new Set(variables.map((v) => v.id));
  const components = assertArray(obj.components, `${path}.components`).map((c, i) => validateComponent(c, `${path}.components[${i}]`, variableIds));
  assertUniqueIds(components, (c) => c.id, "scenario component id", `${path}.components`);
  const map = { components, routeConstraints: [] as ScenarioRouteConstraint[], variables, nextComponentNumber: 1, nextRouteConstraintNumber: 1, nextVariableId: 0 };
  for (const kind of ["start", "finish"] as const) {
    if (componentCountOfKind(map, kind) === 0) throw new Error(`Expected ${path}.components to hold at least one ${kind}`);
  }
  const ids = new Set(components.map((c) => c.id));
  const constraints = assertArray(obj.routeConstraints, `${path}.routeConstraints`).map((l, i): ScenarioRouteConstraint => {
    const lp = `${path}.routeConstraints[${i}]`;
    const lo = assertObject(l, lp);
    const constraint = { id: assertString(lo.id, `${lp}.id`), from: assertString(lo.from, `${lp}.from`), to: assertString(lo.to, `${lp}.to`) };
    for (const end of [constraint.from, constraint.to]) if (!ids.has(end)) throw new Error(`${lp}: unknown component "${end}"`);
    return constraint;
  });
  assertUniqueIds(constraints, (c) => c.id, "scenario route constraint id", `${path}.routeConstraints`);
  const seen = new Set<string>();
  const kept = constraints.filter((c) => {
    // One constraint per pair of components, whichever the direction.
    const key = [c.from, c.to].sort().join(">");
    if (c.from === c.to || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  // A hand-edited counter must not hand out an id a saved item already has.
  return {
    components,
    routeConstraints: kept,
    variables,
    nextVariableId: Math.max(obj.nextVariableId === undefined ? 0 : assertIntegerFrom(obj.nextVariableId, 0, `${path}.nextVariableId`), ...variables.map((v) => v.id + 1)),
    nextComponentNumber: Math.max(assertIntegerFrom(obj.nextComponentNumber, 1, `${path}.nextComponentNumber`), nextFreeNumber(components, COMPONENT_ID_PREFIX)),
    nextRouteConstraintNumber: Math.max(assertIntegerFrom(obj.nextRouteConstraintNumber, 1, `${path}.nextRouteConstraintNumber`), nextFreeNumber(constraints, ROUTE_CONSTRAINT_ID_PREFIX)),
  };
}
