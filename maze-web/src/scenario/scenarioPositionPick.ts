import type { PresetElevatorEntry, PresetTeleportEntry, PresetVerticalPassageEntry } from "../domain/fieldEditUtils";
import type { PresetEndpoint } from "../domain/presetEndpoint";
import type { ScenarioCell, ScenarioPassageKind } from "./scenarioModel";

/** What a visual pick on the maze commits (GitHub issue #1166): the cell of a node event, or the two ends of a passage. */
export type PickedScenarioPosition =
  | { target: "cell"; cell: ScenarioCell }
  | { target: "passage"; from: ScenarioCell; to: ScenarioCell };

/** The panel hint of each pick: what to click on the maze. */
export type ScenarioPickSubject = "cell" | ScenarioPassageKind;

export function pickSubjectOf(target: "cell" | "passage", passageKind: ScenarioPassageKind | undefined): ScenarioPickSubject {
  return target === "cell" ? "cell" : passageKind ?? "basic";
}

export function cellOfEndpoint(endpoint: PresetEndpoint): ScenarioCell {
  return { x: endpoint.point[0], y: endpoint.point[1], level: endpoint.level ?? 0 };
}

/** The teleports with an end in the cell `point` of floor `level`. A teleport shows on the floors of both its ends, and either end can be the one clicked. */
export function teleportsAtCell(teleports: readonly PresetTeleportEntry[], point: [number, number], level: number): PresetTeleportEntry[] {
  const here = (e: PresetEndpoint) => e.point[0] === point[0] && e.point[1] === point[1] && (e.level ?? 0) === level;
  return teleports.filter((t) => here(t.from) || here(t.to));
}

/** A backward teleport runs from its second end to its first, and a scenario passage runs from its `from`. */
export function teleportPosition(teleport: PresetTeleportEntry): PickedScenarioPosition {
  const backward = teleport.direction === "backward";
  return { target: "passage", from: cellOfEndpoint(backward ? teleport.to : teleport.from), to: cellOfEndpoint(backward ? teleport.from : teleport.to) };
}

export function verticalPassagePosition(passage: PresetVerticalPassageEntry): PickedScenarioPosition {
  const backward = passage.direction === "backward";
  return { target: "passage", from: cellOfEndpoint(backward ? passage.to : passage.from), to: cellOfEndpoint(backward ? passage.from : passage.to) };
}

/** An elevator joins several floors but a passage has two ends: the clicked floor and the nearest other one, the one above before the one below. */
export function elevatorPosition(elevator: PresetElevatorEntry, level: number): PickedScenarioPosition | null {
  const clicked = elevator.floors.find((f) => (f.level ?? 0) === level);
  if (!clicked) return null;
  const others = elevator.floors.filter((f) => f !== clicked);
  const distance = (f: PresetEndpoint) => Math.abs((f.level ?? 0) - level);
  const nearest = (list: PresetEndpoint[]) => list.reduce<PresetEndpoint | null>((best, f) => (best === null || distance(f) < distance(best) ? f : best), null);
  const other = nearest(others.filter((f) => (f.level ?? 0) > level)) ?? nearest(others);
  if (!other) return null;
  return { target: "passage", from: cellOfEndpoint(clicked), to: cellOfEndpoint(other) };
}

/** Distance from (x, y) to a polyline given as flat `[x0, y0, x1, y1, ...]`; `Infinity` for fewer than two points. */
export function distanceToPolyline(points: readonly number[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i + 3 < points.length; i += 2) {
    const ax = points[i];
    const ay = points[i + 1];
    const dx = points[i + 2] - ax;
    const dy = points[i + 3] - ay;
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lengthSq));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return best;
}

/** The connectors within `tolerance` of (x, y), nearest first, one per teleport. */
export function connectorsWithin<T extends { teleport: { id: number }; points: readonly number[] }>(connectors: readonly T[], x: number, y: number, tolerance: number): T[] {
  const found = connectors
    .map((connector) => ({ connector, distance: distanceToPolyline(connector.points, x, y) }))
    .filter((c) => c.distance <= tolerance)
    .sort((a, b) => a.distance - b.distance);
  const seen = new Set<number>();
  return found.filter(({ connector }) => !seen.has(connector.teleport.id) && seen.add(connector.teleport.id)).map((c) => c.connector);
}

export type TeleportPick<E> = { kind: "pick"; teleport: E } | { kind: "ambiguous" } | { kind: "none" };

/** Which teleport a click names. `atEntrance` are the teleports with an end in the clicked cell, `nearConnectors` those whose connector passes the
 *  click. One entrance teleport is the answer; several need the connector to tell them apart, else the click is ambiguous. With no entrance in the cell
 *  the nearest connector is the answer. */
export function resolveTeleportPick<E extends { id: number }>(atEntrance: readonly E[], nearConnectors: readonly E[]): TeleportPick<E> {
  if (atEntrance.length === 1) return { kind: "pick", teleport: atEntrance[0] };
  if (atEntrance.length === 0) return nearConnectors.length > 0 ? { kind: "pick", teleport: nearConnectors[0] } : { kind: "none" };
  const narrowed = atEntrance.filter((t) => nearConnectors.some((n) => n.id === t.id));
  return narrowed.length === 1 ? { kind: "pick", teleport: narrowed[0] } : { kind: "ambiguous" };
}

/** The ends of a committed pick as a settings patch of the component. */
export function positionPatch(position: PickedScenarioPosition): { cell: ScenarioCell } | { from: ScenarioCell; to: ScenarioCell } {
  return position.target === "cell" ? { cell: position.cell } : { from: position.from, to: position.to };
}
