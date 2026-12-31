import type { ConditionDto, NodeDto, ScenarioConfig } from "../../../wasm/types";
import type { ScenarioCompareOp, ScenarioCondition } from "../../../scenario/scenarioModel";
import { buildSplitNodeResolver } from "../../postEditEndpoint";
import * as m from "~/paraglide/messages";
import { indexNodeIdsByPoint, resolveScenarioEndpoint } from "./scenarioNodeEvents";

// Passage conditions of the scenario (GitHub issue #1173) as the vector-by-walls renderer draws them: the data and the text logic.
// The look and the placement live elsewhere. See `Specs/scenario-passage-conditions.md`.

/** A condition of a basic passage, resolved to the passage's two nodes. A two-way passage is one passage, so its direction means nothing here. */
export interface ScenarioPassageCondition {
  fromNode: number;
  nodeId: number;
  condition: ScenarioCondition;
}

/** The nested tree of a flat wire condition. A malformed one (a child that does not precede its parent, an unknown root) reads as `null`. */
export function conditionFromDto(dto: ConditionDto): ScenarioCondition | null {
  const read = (index: number, limit: number): ScenarioCondition | null => {
    const node = dto.nodes[index];
    if (!node || index >= limit) return null;
    if (node.type === "compare") return { type: "compare", variable: node.var, op: node.op, value: node.value };
    if (node.type === "not") {
      const child = read(node.child, index);
      return child ? { type: "not", child } : null;
    }
    const children: ScenarioCondition[] = [];
    for (const childIndex of node.children) {
      const child = read(childIndex, index);
      if (!child) return null;
      children.push(child);
    }
    return { type: node.type, children };
  };
  return read(dto.root, dto.nodes.length);
}

/** The conditions of the basic passages of `scenario` on nodes of `nodes` (the unscoped maze), in the order of the scenario; the ones whose nodes are not in the maze are skipped. */
export function resolveScenarioPassageConditions(
  scenario: ScenarioConfig | null | undefined,
  nodes: readonly Pick<NodeDto, "id" | "x" | "y" | "level">[],
  splitPoints: Readonly<Record<string, number[]>>,
): ScenarioPassageCondition[] {
  const entries = (scenario?.passage_conditions ?? []).filter((entry) => entry.kind === "basic");
  if (entries.length === 0) return [];
  const nodeIdsByPoint = indexNodeIdsByPoint(nodes);
  const resolveSplit = buildSplitNodeResolver(nodeIdsByPoint, splitPoints);
  const out: ScenarioPassageCondition[] = [];
  for (const entry of entries) {
    const fromNode = resolveScenarioEndpoint(entry.from, nodeIdsByPoint, resolveSplit);
    const nodeId = resolveScenarioEndpoint(entry.to, nodeIdsByPoint, resolveSplit);
    const condition = conditionFromDto(entry.condition);
    if (fromNode === undefined || nodeId === undefined || !condition) continue;
    out.push({ fromNode, nodeId, condition });
  }
  return out;
}

/** One piece of a condition's line: a comparison (icon, operator, value) or a word or parenthesis. */
export type ConditionPart =
  | { kind: "compare"; variable: number; op: ScenarioCompareOp; value: number }
  | { kind: "text"; text: string };

export const COMPARE_OP_SYMBOLS: Record<ScenarioCompareOp, string> = { lt: "<", le: "≤", gt: ">", ge: "≥", eq: "=", ne: "≠" };

export interface ConditionLineOptions {
  /** A complex condition at the top (AND / OR of several parts) puts each of its parts on its own line. */
  wrap: boolean;
  /** the words AND / OR / NOT (in the current language) in upper case, else in lower case. */
  upperCase: boolean;
}

/** The lines a condition is written in: a comparison, or its parts joined by AND / OR; a part that is itself a group of several goes in parentheses (A AND (B OR C)),
 *  and NOT stands before its part. A group of one part is that part; an empty AND reads "TRUE", an empty OR "FALSE". With `wrap`, each part of the top-level group is a line
 *  of its own, the separator at the end of the line it follows; without, there is one line. */
export function conditionLines(condition: ScenarioCondition, options: ConditionLineOptions): ConditionPart[][] {
  const words = {
    and: m["image_export.scenario.condition_word_and"], or: m["image_export.scenario.condition_word_or"], not: m["image_export.scenario.condition_word_not"],
    true: m["image_export.scenario.condition_word_true"], false: m["image_export.scenario.condition_word_false"],
  };
  // The words are in the current language.
  const word = (key: keyof typeof words): ConditionPart => ({ kind: "text", text: options.upperCase ? words[key]().toUpperCase() : words[key]().toLowerCase() });
  const paren = (text: "(" | ")"): ConditionPart => ({ kind: "text", text });
  const isGroup = (c: ScenarioCondition): boolean => (c.type === "all" || c.type === "any") && c.children.length > 1;
  const parts = (c: ScenarioCondition, nested: boolean): ConditionPart[] => {
    if (c.type === "compare") return [{ kind: "compare", variable: c.variable, op: c.op, value: c.value }];
    if (c.type === "not") return [word("not"), ...(isGroup(c.child) ? [paren("("), ...parts(c.child, false), paren(")")] : parts(c.child, true))];
    if (c.children.length === 0) return [word(c.type === "all" ? "true" : "false")];
    if (c.children.length === 1) return parts(c.children[0], nested);
    const separator = word(c.type === "all" ? "and" : "or");
    const joined = c.children.flatMap((child, i) => [...(i > 0 ? [separator] : []), ...parts(child, true)]);
    return nested ? [paren("("), ...joined, paren(")")] : joined;
  };
  if (options.wrap && isGroup(condition) && (condition.type === "all" || condition.type === "any")) {
    const separator = word(condition.type === "all" ? "and" : "or");
    return condition.children.map((child, i, all) => [...parts(child, true), ...(i < all.length - 1 ? [separator] : [])]);
  }
  return [parts(condition, false)];
}

/** The variable of a condition that is one comparison "greater than 0" (`> 0`, or `>= 1`, the same for whole values): what the "Doors" mode draws as a door; `null` for anything else. */
export function doorVariable(condition: ScenarioCondition): number | null {
  if (condition.type !== "compare" || condition.variable < 0) return null;
  return isAboveZero(condition.op, condition.value) ? condition.variable : null;
}

/** Whether `op value` is the check "greater than 0" (`> 0`, or `>= 1`, the same for whole values): what the abbreviation shortens to the icon alone. */
export function isAboveZero(op: ScenarioCompareOp, value: number): boolean {
  return (op === "gt" && value === 0) || (op === "ge" && value === 1);
}
