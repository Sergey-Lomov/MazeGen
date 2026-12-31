import type { FieldConfig } from "../../../fieldConfig";
import type { ScenarioPassageEventSettings } from "../../../store/imageExportTypes";
import { TILE_SIZE } from "../../constants";
import { faceIndexTo, faceNeighborCells } from "../../faceNeighbors";
import { getCellCenter, getFaceEdgeSegment, nearestCellCoord } from "../../tessellationGeometry";
import type { ScenarioNodeEvent, ScenarioNodeEventMarker } from "./scenarioNodeEvents";

// Scenario events on passages (GitHub issue #1159): where the marker of a passage event goes. On the passage's side itself, or, when the side is
// crowded, in a nearby cell with no markers and a pointer line to the side (a callout). Pure geometry over the cells; the look is the event renderer's.
// See `Specs/scenario-passage-events.md`.

/** Something on or by a side that the callout line must not end on: a round footprint. */
export interface PassageObstacle {
  x: number;
  y: number;
  r: number;
}

/** How much an event on a side of `length` shrinks: the side against a cell's own size, never up. */
export function passageSideScale(length: number): number {
  return Math.min(1, length / TILE_SIZE);
}

/** The scale of the marker and of its labels for a side scale `sideScale` under `scaling`. A callout marker sits in a whole cell: never scaled. */
export function passageFit(scaling: ScenarioPassageEventSettings["scaling"], sideScale: number): { marker: number; labels: number } {
  return { marker: scaling === "none" ? 1 : sideScale, labels: scaling === "all" ? sideScale : 1 };
}

/** One passage event placed on the field. */
export interface ScenarioPassagePlacement {
  event: ScenarioNodeEvent;
  /** Where the marker is centered: the side's contact point, or the center of the callout's cell. */
  pos: [number, number];
  /** The point of the side the callout's line ends at; absent while the marker sits on the side itself. */
  anchor?: [number, number];
  /** `passageSideScale` of the side: what the marker would shrink by on it. Meaningful for a marker on the side only. */
  sideScale: number;
  /** A callout was wanted but no free cell lay within the maximum length, so the marker sits on the side. */
  noFreeCell: boolean;
  /** The unit direction of the side (from its first to its last point). */
  along: [number, number];
}

export interface PassagePlacementInput {
  /** The events to place; the ones without `fromNode` are ignored. */
  events: readonly ScenarioNodeEvent[];
  /** The cell of a node of the drawn floor; `undefined` for a node elsewhere (its events are not drawn here). */
  nodeCell: (nodeId: number) => readonly [number, number] | undefined;
  cfg: FieldConfig;
  /** The cells of the drawn floor: the only ones a callout may sit in. */
  fieldCells: readonly (readonly [number, number])[];
  /** Positions of the markers already on the floor; the cells they sit in are not free. */
  occupied: readonly (readonly [number, number])[];
  /** The things a side already carries, that the callout line keeps clear of; a side one of them touches is crowded. */
  obstacles: readonly PassageObstacle[];
  settings: Pick<ScenarioPassageEventSettings, "calloutMode" | "maxCalloutLength">;
  /** The radius of an event's marker in a callout cell (fill, border and gap): a cell whose center lies so near the side that the line would hide under it is not used. */
  markerRadius: (event: ScenarioNodeEvent) => number;
}

/** The shortest visible callout line, in pixels: independent of the line's width, so thickening the line never moves a callout. */
const MIN_CALLOUT_LINE = 8;

const cellKey = (cell: readonly [number, number]): string => `${cell[0]},${cell[1]}`;
const ATTACH_FRACTIONS = [0.5, 0.3, 0.7, 0.15, 0.85];

function polylineLength(line: readonly (readonly [number, number])[]): number {
  let length = 0;
  for (let i = 1; i < line.length; i++) length += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return length;
}

/** The point at `fraction` of the polyline's length. */
function pointAtFraction(line: readonly (readonly [number, number])[], fraction: number): [number, number] {
  let remaining = polylineLength(line) * fraction;
  for (let i = 1; i < line.length; i++) {
    const segment = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    if (remaining <= segment && segment > 0) {
      const t = remaining / segment;
      return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
    }
    remaining -= segment;
  }
  return [line[line.length - 1][0], line[line.length - 1][1]];
}

/** The unit direction from the first to the last point of the polyline; the x axis for a degenerate one. */
function directionOf(line: readonly (readonly [number, number])[]): [number, number] {
  const dx = line[line.length - 1][0] - line[0][0];
  const dy = line[line.length - 1][1] - line[0][1];
  const length = Math.hypot(dx, dy);
  return length > 0 ? [dx / length, dy / length] : [1, 0];
}

function distanceToPolyline(x: number, y: number, line: readonly (readonly [number, number])[]): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1];
    const dx = line[i][0] - ax;
    const dy = line[i][1] - ay;
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lengthSq));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return best;
}

/** The point of the side a callout line ends at: the first of the contact point and a few spots along the side that no obstacle covers,
 *  else the one with the most room. */
function attachPoint(side: readonly (readonly [number, number])[], contact: readonly [number, number], obstacles: readonly PassageObstacle[]): [number, number] {
  const candidates: [number, number][] = [[contact[0], contact[1]], ...ATTACH_FRACTIONS.map((f) => pointAtFraction(side, f))];
  let best = candidates[0];
  let bestRoom = -Infinity;
  for (const candidate of candidates) {
    const room = obstacles.reduce((least, o) => Math.min(least, Math.hypot(candidate[0] - o.x, candidate[1] - o.y) - o.r), Infinity);
    if (room >= 0) return candidate;
    if (room > bestRoom) { best = candidate; bestRoom = room; }
  }
  return best;
}

/** The free cell nearest to a passage between `a` and `b`: the first cell, ring by ring out from the two (ring 0, then their neighbors, and so on; `maxRings`
 *  rings in all), that is in the field, not occupied and whose center `reaches` (far enough from the side for the line to show). Within a ring the one
 *  nearest to `from` wins, then the lower row, then the lower column. */
function nearestFreeCell(
  cfg: FieldConfig, a: readonly [number, number], b: readonly [number, number], maxRings: number,
  inField: ReadonlySet<string>, occupied: ReadonlySet<string>, from: readonly [number, number], reaches: (center: { x: number; y: number }) => boolean,
): [number, number] | null {
  const seen = new Set<string>([cellKey(a), cellKey(b)]);
  let ring: [number, number][] = [[a[0], a[1]], [b[0], b[1]]];
  for (let depth = 0; depth < maxRings && ring.length > 0; depth++) {
    const free = ring
      .filter((cell) => inField.has(cellKey(cell)) && !occupied.has(cellKey(cell)))
      .map((cell) => ({ cell, center: getCellCenter(cell[0], cell[1], cfg) }))
      .filter((entry) => reaches(entry.center))
      .map((entry) => ({ ...entry, distance: Math.hypot(entry.center.x - from[0], entry.center.y - from[1]) }))
      .sort((p, q) => p.distance - q.distance || p.cell[1] - q.cell[1] || p.cell[0] - q.cell[0]);
    if (free.length > 0) return free[0].cell;
    const next: [number, number][] = [];
    for (const cell of ring) {
      for (const neighbor of faceNeighborCells(cfg, cell)) {
        const key = cellKey(neighbor);
        if (seen.has(key) || !inField.has(key)) continue;
        seen.add(key);
        next.push(neighbor);
      }
    }
    ring = next;
  }
  return null;
}

/** Places the passage events of the drawn floor (the ones whose both nodes `nodeCell` knows, and whose cells share a side). Events of one side, whichever
 *  direction they run, share it: one marker each. A side gets callouts for its events when the mode says so (`when_needed`: more than one event on it, or
 *  something crowding it); each takes its own cell. The result is in the order of `events`. */
export function placeScenarioPassageEvents(input: PassagePlacementInput): ScenarioPassagePlacement[] {
  const { cfg, settings } = input;
  const inField = new Set(input.fieldCells.map(cellKey));
  const occupied = new Set(input.occupied.map(([x, y]) => cellKey(nearestCellCoord(x, y, cfg))));

  interface Side { low: [number, number]; high: [number, number]; line: [number, number][]; contact: [number, number]; length: number; along: [number, number]; items: number[] }
  const sides = new Map<string, Side>();
  const sideOf: (Side | undefined)[] = [];
  input.events.forEach((event, index) => {
    if (event.fromNode === undefined) return;
    const from = input.nodeCell(event.fromNode);
    const to = input.nodeCell(event.nodeId);
    if (!from || !to || cellKey(from) === cellKey(to)) return;
    const [low, high] = from[0] < to[0] || (from[0] === to[0] && from[1] < to[1]) ? [from, to] : [to, from];
    const key = `${cellKey(low)}|${cellKey(high)}`;
    let side = sides.get(key);
    if (!side) {
      const face = faceIndexTo(cfg, low, high);
      const edge = face < 0 ? null : getFaceEdgeSegment([low[0], low[1]], face, cfg);
      if (!edge) return;
      const line = edge.polyline.map(([x, y]): [number, number] => [x, y]);
      side = { low: [low[0], low[1]], high: [high[0], high[1]], line, contact: [edge.contact.x, edge.contact.y], length: polylineLength(line), along: directionOf(line), items: [] };
      sides.set(key, side);
    }
    side.items.push(index);
    sideOf[index] = side;
  });

  const placements: (ScenarioPassagePlacement | undefined)[] = [];
  for (const side of sides.values()) {
    const crowded = side.items.length > 1 || input.obstacles.some((o) => distanceToPolyline(o.x, o.y, side.line) < o.r);
    const callouts = settings.calloutMode === "always" || (settings.calloutMode === "when_needed" && crowded);
    const sideScale = passageSideScale(side.length);
    // One attach point for the whole side: the events of a side lead to the same place, clear of what the side carries.
    const anchor = callouts ? attachPoint(side.line, side.contact, input.obstacles) : undefined;
    for (const index of side.items) {
      const event = input.events[index];
      const onSide: ScenarioPassagePlacement = { event, pos: [side.contact[0], side.contact[1]], sideScale, noFreeCell: false, along: side.along };
      if (!callouts) { placements[index] = onSide; continue; }
      const radius = input.markerRadius(event);
      const reaches = (center: { x: number; y: number }) => Math.hypot(center.x - anchor![0], center.y - anchor![1]) - radius >= MIN_CALLOUT_LINE;
      const cell = nearestFreeCell(cfg, side.low, side.high, settings.maxCalloutLength, inField, occupied, side.contact, reaches);
      if (!cell) { placements[index] = { ...onSide, noFreeCell: true }; continue; }
      occupied.add(cellKey(cell));
      const center = getCellCenter(cell[0], cell[1], cfg);
      placements[index] = { event, pos: [center.x, center.y], anchor: anchor!, sideScale, noFreeCell: false, along: side.along };
    }
  }
  return placements.filter((placement): placement is ScenarioPassagePlacement => placement !== undefined);
}

/** The placed passage events as markers, in the order of `placements`. A marker on a side shrinks by `scaling`; a callout marker never does. */
export function scenarioPassageEventMarkers(
  placements: readonly ScenarioPassagePlacement[],
  scaling: ScenarioPassageEventSettings["scaling"],
): ScenarioNodeEventMarker[] {
  return placements.map((placement) => ({
    ...placement.event,
    pos: placement.pos,
    passage: {
      anchor: placement.anchor,
      fit: placement.anchor ? { marker: 1, labels: 1 } : passageFit(scaling, placement.sideScale),
      noFreeCell: placement.noFreeCell,
      along: placement.anchor ? undefined : placement.along,
    },
  }));
}
