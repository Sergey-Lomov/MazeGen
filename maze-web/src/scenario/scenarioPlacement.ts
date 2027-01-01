import type { ScenarioCell, ScenarioComponent, ScenarioComponentSettingsPatch, ScenarioPassageKind } from "./scenarioModel";
import { WHOLE_MAZE_TARGET } from "../domain/wholeMazeZone";
import { positionPatch, type PickedScenarioPosition } from "./scenarioPositionPick";

/** Placing scenario components from the presets (GitHub issue #1176). A component with no position keeps its settings: it only becomes `unplaced`
 *  (the scenario stage then chooses a position at generation), as the Location switch of its panel does. */

/** The components the "Place scenario element" tool offers: with no fixed position. Start and finish have their own tools. */
export function unplacedScenarioComponents(components: readonly ScenarioComponent[]): ScenarioComponent[] {
  return components.filter((c) => c.kind !== "start" && c.kind !== "finish" && c.unplaced === true);
}

/** The components with no position that fit a click on `target`: node events for a cell; passage events and conditions for a side (a basic passage). */
export function unplacedComponentsFor(components: readonly ScenarioComponent[], target: PickedScenarioPosition["target"]): ScenarioComponent[] {
  return unplacedScenarioComponents(components).filter((c) =>
    target === "cell" ? c.kind === "node_event" : c.kind !== "node_event");
}

/** The kinds a new component can be made of from a click on `target`. */
export function newKindsFor(target: PickedScenarioPosition["target"]): readonly ("node_event" | "passage_event" | "passage_condition")[] {
  return target === "cell" ? ["node_event"] : ["passage_event", "passage_condition"];
}

/** The settings patch that takes the position away: the component may land anywhere in the maze again. */
export const UNPLACE_PATCH: ScenarioComponentSettingsPatch = { unplaced: true, zone: WHOLE_MAZE_TARGET };

/** `components` with every placed component that `isHere` selects (by one of its cells) left without a position. */
export function withComponentsUnplacedWhere(components: readonly ScenarioComponent[], isHere: (c: ScenarioComponent) => boolean): ScenarioComponent[] {
  return components.map((c) => (c.unplaced !== true && isHere(c) ? { ...c, ...UNPLACE_PATCH } : c));
}

/** The settings patch that puts a component at a picked position: exact coordinates, no zone. `passageKind` is the link type of a picked passage. */
export function placementPatch(position: PickedScenarioPosition, passageKind?: ScenarioPassageKind): ScenarioComponentSettingsPatch {
  return { ...positionPatch(position), ...(position.target === "passage" && passageKind ? { passageKind } : {}), unplaced: undefined, zone: undefined };
}

/** A passage event or condition on a side of the maze (a basic passage): it is picked by that side, not by a cell. */
export function isSidePassageComponent(component: ScenarioComponent): boolean {
  return (component.kind === "passage_event" || component.kind === "passage_condition") && (component.passageKind ?? "basic") === "basic";
}

/** The placed basic passage events and conditions on the side `a` to `b` of floor `level` (either direction). */
export function passageComponentsOnSide(
  components: readonly ScenarioComponent[], a: readonly [number, number], b: readonly [number, number], level: number,
): ScenarioComponent[] {
  const at = (cell: ScenarioCell, p: readonly [number, number]) => cell.x === p[0] && cell.y === p[1] && cell.level === level;
  return components.filter((c) =>
    c.unplaced !== true && isSidePassageComponent(c) && !!c.from && !!c.to
    && ((at(c.from, a) && at(c.to, b)) || (at(c.from, b) && at(c.to, a))));
}

/** The first placed basic passage event or condition on the side `a` to `b` of floor `level` (either direction), if any. */
export function passageComponentOnSide(
  components: readonly ScenarioComponent[], a: readonly [number, number], b: readonly [number, number], level: number,
): ScenarioComponent | undefined {
  return passageComponentsOnSide(components, a, b, level)[0];
}

/** Whether `position` is what the component takes: a node event a cell, a passage its two ends. */
export function positionFitsComponent(position: PickedScenarioPosition, component: ScenarioComponent): boolean {
  return position.target === (component.kind === "node_event" ? "cell" : "passage");
}

/** The cells a component names: its own, or the two ends of its passage. */
export function scenarioComponentCells(component: ScenarioComponent): ScenarioCell[] {
  return component.cell ? [component.cell] : component.from && component.to ? [component.from, component.to] : [];
}

/** The step of the diagonal a new card is searched along. */
const CARD_STEP = 20;

/** Where a card of a component made outside the scenario map (the presets, GitHub issue #1176) goes: at 0,0 if no card stands there, else 20,20, else
 *  40,40, and so on down the diagonal to the first spot no card stands at. */
export function freeCardPosition(components: readonly Pick<ScenarioComponent, "x" | "y">[]): { x: number; y: number } {
  for (let at = 0; ; at += CARD_STEP) {
    if (!components.some((c) => c.x === at && c.y === at)) return { x: at, y: at };
  }
}

/** Where a component stands now, as a picked position; none while it has no cells. */
export function positionOfComponent(component: ScenarioComponent): PickedScenarioPosition | null {
  if (component.kind === "node_event") return component.cell ? { target: "cell", cell: component.cell } : null;
  return component.from && component.to ? { target: "passage", from: component.from, to: component.to } : null;
}

/** Whether two picked positions name the same cell, or the same passage (a passage has no direction here). */
export function samePosition(a: PickedScenarioPosition, b: PickedScenarioPosition | null): boolean {
  if (!b || a.target !== b.target) return false;
  const same = (p: ScenarioCell, q: ScenarioCell) => p.x === q.x && p.y === q.y && p.level === q.level;
  if (a.target === "cell" && b.target === "cell") return same(a.cell, b.cell);
  if (a.target === "passage" && b.target === "passage") return (same(a.from, b.from) && same(a.to, b.to)) || (same(a.from, b.to) && same(a.to, b.from));
  return false;
}
