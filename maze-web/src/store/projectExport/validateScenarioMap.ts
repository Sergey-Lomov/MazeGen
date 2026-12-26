import type { ProjectFileScenarioMap } from "./types";
import { SCENARIO_COMPONENT_KINDS, componentCountOfKind, type ScenarioComponent, type ScenarioComponentKind, type ScenarioLink, type ScenarioVariable } from "../../scenario/scenarioModel";
import { DEFAULT_SCENARIO_PICTOGRAM, isScenarioPictogram } from "../../domain/scenarioPictograms";
import { assertArray, assertNumber, assertObject, assertString, assertUniqueIds } from "../../validation/validatePrimitives";

function assertCounter(v: unknown, path: string): number {
  const n = assertNumber(v, path);
  if (!Number.isInteger(n) || n < 1) throw new Error(`Expected ${path} to be a positive integer`);
  return n;
}

/** The variable id counter starts at 0 (a core id), so 0 is a valid value. */
function assertVariableCounter(v: unknown, path: string): number {
  const n = assertNumber(v, path);
  if (!Number.isInteger(n) || n < 0) throw new Error(`Expected ${path} to be a non-negative integer`);
  return n;
}

/** The number after the highest `<prefix><n>` id of `items`. */
function nextFreeNumber(items: readonly { id: string }[], prefix: string): number {
  let max = 0;
  for (const { id } of items) {
    if (id.startsWith(prefix)) max = Math.max(max, Number(id.slice(prefix.length)) || 0);
  }
  return max + 1;
}

function validateVariable(raw: unknown, path: string): ScenarioVariable {
  const obj = assertObject(raw, path);
  const id = assertNumber(obj.id, `${path}.id`);
  if (!Number.isInteger(id) || id < 0) throw new Error(`Expected ${path}.id to be a non-negative integer`);
  const initial = assertNumber(obj.initial, `${path}.initial`);
  if (!Number.isInteger(initial)) throw new Error(`Expected ${path}.initial to be an integer`);
  const name = assertString(obj.name, `${path}.name`);
  if (name.trim() === "") throw new Error(`Expected ${path}.name not to be empty`);
  return { id, name, initial, icon: isScenarioPictogram(obj.icon) ? obj.icon : DEFAULT_SCENARIO_PICTOGRAM };
}

function validateComponent(raw: unknown, path: string, variableIds: ReadonlySet<number>): ScenarioComponent {
  const obj = assertObject(raw, path);
  const kind = assertString(obj.kind, `${path}.kind`) as ScenarioComponentKind;
  if (!SCENARIO_COMPONENT_KINDS.includes(kind)) throw new Error(`Expected ${path}.kind to be one of ${SCENARIO_COMPONENT_KINDS.join(", ")}`);
  const used = obj.variableIds === undefined ? [] : assertArray(obj.variableIds, `${path}.variableIds`).map((v, i) => assertNumber(v, `${path}.variableIds[${i}]`));
  // A use of a variable the file does not define is dropped, like a repeated one.
  const known = [...new Set(used)].filter((id) => variableIds.has(id));
  return {
    id: assertString(obj.id, `${path}.id`),
    kind,
    name: assertString(obj.name, `${path}.name`),
    x: assertNumber(obj.x, `${path}.x`),
    y: assertNumber(obj.y, `${path}.y`),
    ...(known.length > 0 ? { variableIds: known } : {}),
  };
}

/** The scenario map of a project file (GitHub issue #1158). Rejects a map without a start or without a finish, a duplicate id
 *  and a link to an unknown component; a repeated or self link is dropped. */
export function validateScenarioMap(raw: unknown, path: string): ProjectFileScenarioMap {
  const obj = assertObject(raw, path);
  // A file without variables (saved before issue #1162) has none.
  const variables = obj.variables === undefined ? [] : assertArray(obj.variables, `${path}.variables`).map((v, i) => validateVariable(v, `${path}.variables[${i}]`));
  assertUniqueIds(variables, (v) => v.id, "scenario variable id", `${path}.variables`);
  assertUniqueIds(variables, (v) => v.name, "scenario variable name", `${path}.variables`);
  const variableIds = new Set(variables.map((v) => v.id));
  const components = assertArray(obj.components, `${path}.components`).map((c, i) => validateComponent(c, `${path}.components[${i}]`, variableIds));
  assertUniqueIds(components, (c) => c.id, "scenario component id", `${path}.components`);
  const map = { components, links: [] as ScenarioLink[], variables, nextComponentNumber: 1, nextLinkNumber: 1, nextVariableId: 0 };
  for (const kind of ["start", "finish"] as const) {
    if (componentCountOfKind(map, kind) === 0) throw new Error(`Expected ${path}.components to hold at least one ${kind}`);
  }
  const ids = new Set(components.map((c) => c.id));
  const links = assertArray(obj.links, `${path}.links`).map((l, i): ScenarioLink => {
    const lp = `${path}.links[${i}]`;
    const lo = assertObject(l, lp);
    const link = { id: assertString(lo.id, `${lp}.id`), from: assertString(lo.from, `${lp}.from`), to: assertString(lo.to, `${lp}.to`) };
    for (const end of [link.from, link.to]) if (!ids.has(end)) throw new Error(`${lp}: unknown component "${end}"`);
    return link;
  });
  assertUniqueIds(links, (l) => l.id, "scenario link id", `${path}.links`);
  const seen = new Set<string>();
  const kept = links.filter((l) => {
    const key = `${l.from}>${l.to}`;
    if (l.from === l.to || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  // A hand-edited counter must not hand out an id a saved item already has.
  return {
    components,
    links: kept,
    variables,
    nextVariableId: Math.max(obj.nextVariableId === undefined ? 0 : assertVariableCounter(obj.nextVariableId, `${path}.nextVariableId`), ...variables.map((v) => v.id + 1)),
    nextComponentNumber: Math.max(assertCounter(obj.nextComponentNumber, `${path}.nextComponentNumber`), nextFreeNumber(components, "scenario_component_")),
    nextLinkNumber: Math.max(assertCounter(obj.nextLinkNumber, `${path}.nextLinkNumber`), nextFreeNumber(links, "scenario_link_")),
  };
}
