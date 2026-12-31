import type { NodeDto, EdgeDto } from "../../../wasm/types";
import type { FieldConfig } from "../../../fieldConfig";
import { getCellCenter, getSharedEdgeSegment } from "../../tessellationGeometry";
import type { NavigationGraph, NavigationLink } from "./navigationMarkers";

/** Edge navigation (GitHub issue #1138): a label on every side of a fork, so a route can be written down as a sequence of sides.
 *  A side is one corridor of the navigation graph (`NavigationLink`) with a fork at an end. See `Specs/navigation-markers.md`. */

/** A side: a navigation-graph corridor with at least one fork at its ends. */
export type NavigationSide = NavigationLink;

/** The forks of edge navigation: navigation nodes with three or more corridors (parallel corridors count each). */
export function edgeForks(graph: NavigationGraph): Set<number> {
  const degree = new Map<number, number>();
  for (const link of graph.links) {
    degree.set(link.from, (degree.get(link.from) ?? 0) + 1);
    degree.set(link.to, (degree.get(link.to) ?? 0) + 1);
  }
  return new Set([...degree].filter(([, count]) => count >= 3).map(([id]) => id));
}

/** The sides that get a label, ordered by `(level, from, to, path)`. */
export function navigationSides(graph: NavigationGraph, forks: ReadonlySet<number>, levelOf: (id: number) => number): NavigationSide[] {
  return graph.links
    .filter((link) => forks.has(link.from) || forks.has(link.to))
    .sort((x, y) => (levelOf(x.from) - levelOf(y.from)) || (x.from - y.from) || (x.to - y.to) || (x.hop === y.hop ? x.path.join(",").localeCompare(y.path.join(","), undefined, { numeric: true }) : x.hop ? 1 : -1));
}

/** Whether each end of each side can be left: the maze has an edge out of that end into the side (a one-way passage or teleport that only
 *  enters the fork has no exit there). Parallel to `sides`, as `[from end, to end]`. */
export function sideExits(sides: readonly NavigationSide[], edges: readonly EdgeDto[]): [boolean, boolean][] {
  const basic = new Set<string>();
  const special = new Set<string>();
  for (const e of edges) (e.kind === "basic" ? basic : special).add(`${e.from}>${e.to}`);
  return sides.map((side): [boolean, boolean] => {
    const [first, last] = [side.path[1], side.path[side.path.length - 2]];
    return side.hop
      ? [special.has(`${side.from}>${side.to}`), special.has(`${side.to}>${side.from}`)]
      : [basic.has(`${side.from}>${first}`), basic.has(`${side.to}>${last}`)];
  });
}

/** Index per side (0-based, parallel to `sides`), always minimal: the lowest index no earlier side of the same forks uses, so the sides of
 *  one fork are pairwise different. A side between two forks gets one index valid for both (it avoids the sides of both), while indices repeat elsewhere.
 *  Only the ends that can be left take part (`exits`); an end that is only entered has no label and claims no index. */
export function assignSideIndices(sides: readonly NavigationSide[], forks: ReadonlySet<number>, exits?: readonly [boolean, boolean][]): number[] {
  const sidesOfFork = new Map<number, number[]>();
  sides.forEach((side, i) => {
    for (const [k, end] of [side.from, side.to].entries()) {
      if (!forks.has(end) || (exits && !exits[i][k])) continue;
      (sidesOfFork.get(end) ?? sidesOfFork.set(end, []).get(end)!).push(i);
    }
  });
  const index: number[] = [];
  sides.forEach((side, i) => {
    const used = new Set<number>();
    for (const [k, end] of [side.from, side.to].entries()) {
      if (exits && !exits[i][k]) continue;
      for (const other of sidesOfFork.get(end) ?? []) if (other !== i && other < i) used.add(index[other]);
    }
    let next = 0;
    while (used.has(next)) next++;
    index[i] = next;
  });
  return index;
}

/** One place a side's label is drawn: a side is marked at each of its fork ends, so a fork shows a label on every one of its sides and a side
 *  between two forks shows the same index at both. */
export interface SidePiece {
  /** Position in the sides list. */
  side: number;
  /** The fork the label belongs to: its highlight, floor and cell. */
  nodeId: number;
  level: number;
  /** Where the side leaves the fork's cell (the contact point of the shared edge with the next cell; the fork's own point for a hop or a seam). */
  anchor: [number, number];
  /** Unit direction along the cell edge the side crosses (across the corridor), pointing right (down when vertical, so down for a horizontal side): the positive direction of the offset. */
  dir: [number, number];
  /** The nodes whose hosted markers the label has to keep clear of: the fork and the first node of the side. */
  ends: { nodeId: number; anchor: [number, number] }[];
  /** A hop (teleport / elevator / vertical passage): the node at its other end. The label belongs to the fork's marker for that hop. */
  hopTo?: number;
}

/** The same line pointed right, or down when vertical: the direction `offset` is positive in. */
function oriented(dx: number, dy: number): [number, number] {
  const length = Math.hypot(dx, dy);
  if (length === 0) return [1, 0];
  const [ux, uy] = [dx / length, dy / length];
  return ux < -1e-9 || (Math.abs(ux) <= 1e-9 && uy < 0) ? [-ux, -uy] : [ux, uy];
}

/** The labels of every side: one at each end of the side that is a fork and can be left (`exits`), where the side leaves the fork's cell. A teleport / elevator / vertical
 *  hop has no shared edge, so its label sits on the fork's own point. */
export function sidePieces(sides: readonly NavigationSide[], forks: ReadonlySet<number>, nodeById: ReadonlyMap<number, NodeDto>, positions: ReadonlyMap<number, { x: number; y: number }>, cfg: FieldConfig, exits?: readonly [boolean, boolean][]): SidePiece[] {
  const point = (id: number): [number, number] => {
    const p = positions.get(id);
    if (p) return [p.x, p.y];
    const node = nodeById.get(id);
    if (!node) return [0, 0];
    const c = getCellCenter(node.x, node.y, cfg);
    return [c.x, c.y];
  };
  const levelOf = (id: number): number => nodeById.get(id)?.level ?? 0;
  /** Where the side from `fork` toward `next` crosses the fork's cell boundary, and the direction of that boundary there (null: none known). */
  const crossing = (fork: number, next: number): { at: [number, number]; along: [number, number] | null } => {
    const a = nodeById.get(fork);
    const b = nodeById.get(next);
    const [pa, pb] = [point(fork), point(next)];
    if (!a || !b) return { at: pa, along: null };
    if (a.x === b.x && a.y === b.y) return { at: [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2], along: null };
    const shared = getSharedEdgeSegment([a.x, a.y], [b.x, b.y], cfg);
    if (!shared) return { at: pa, along: null };
    return { at: [shared.contact.x, shared.contact.y], along: oriented(shared.v1.x - shared.v0.x, shared.v1.y - shared.v0.y) };
  };
  const pieces: SidePiece[] = [];
  sides.forEach((side, sideIndex) => {
    const ends: [number, number | null][] = side.hop
      ? [[side.from, null], [side.to, null]]
      : [[side.from, side.path[1]], [side.to, side.path[side.path.length - 2]]];
    for (const [k, [fork, next]] of ends.entries()) {
      if (!forks.has(fork) || (exits && !exits[sideIndex][k])) continue;
      const at = point(fork);
      if (next === null) {
        pieces.push({ side: sideIndex, nodeId: fork, level: levelOf(fork), anchor: at, dir: [0, 1], ends: [{ nodeId: fork, anchor: at }], hopTo: fork === side.from ? side.to : side.from });
        continue;
      }
      const to = point(next);
      const { at: anchor, along } = crossing(fork, next);
      pieces.push({
        side: sideIndex, nodeId: fork, level: levelOf(fork), anchor, dir: along ?? oriented(-(to[1] - at[1]), to[0] - at[0]),
        ends: [{ nodeId: fork, anchor: at }, { nodeId: next, anchor: to }],
      });
    }
  });
  return pieces;
}

/** One marker a fork hosts, as the orbit placement sees it: its center (relative to the fork's point after the marker layout) and the radius of its size. */
export interface OrbitMarker {
  x: number;
  y: number;
  /** Radius of the marker's footprint: the circle its labels are centered on. */
  orbit: number;
  kind: "marker" | "teleport" | "vertical";
  /** Teleport only: the nodes at the other ends of its connectors (several when teleports share a cell). */
  partners: readonly number[];
  /** Elevator: the floor badges around the marker, as offsets from its center. A label keeps away from them like from another label. */
  badges?: readonly (readonly [number, number])[];
  /** Teleport: the line of the connector to each partner from the marker outward (`[x0, y0, x1, y1, ...]`); the label of that hop sits where it crosses the orbit. */
  paths?: ReadonlyMap<number, readonly number[]>;
}

const ORBIT_STEPS = 720;
const TOP = -Math.PI / 2;

/** The smallest angle between two directions (0..PI). */
function angleBetween(a: number, b: number): number {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
}

/** The direction on a circle farthest (angularly) from every direction in `others`; the top when there is none or on a tie. */
function farthestAngle(others: readonly number[]): number {
  if (others.length === 0) return TOP;
  let best = TOP;
  let bestGap = -1;
  for (let i = 0; i < ORBIT_STEPS; i++) {
    const angle = TOP + (2 * Math.PI * i) / ORBIT_STEPS;
    const gap = Math.min(...others.map((other) => angleBetween(angle, other)));
    if (gap > bestGap + 1e-9) {
      best = angle;
      bestGap = gap;
    }
  }
  return best;
}

/** Where the line (`[x0, y0, x1, y1, ...]`) first leaves the circle of radius `r` around `c`: the connector's own crossing, so connectors that run parallel side by side
 *  get labels side by side. A line that starts outside the circle yields its start point pushed onto the circle; null for a line with no length. */
function orbitCrossing(points: readonly number[], c: readonly [number, number], r: number): [number, number] | null {
  if (points.length < 4) return null;
  const onCircle = (x: number, y: number): [number, number] | null => {
    const d = Math.hypot(x - c[0], y - c[1]);
    return d === 0 ? null : [c[0] + ((x - c[0]) * r) / d, c[1] + ((y - c[1]) * r) / d];
  };
  if (Math.hypot(points[0] - c[0], points[1] - c[1]) >= r) return onCircle(points[0], points[1]);
  for (let i = 0; i + 3 < points.length; i += 2) {
    const [ax, ay, bx, by] = [points[i], points[i + 1], points[i + 2], points[i + 3]];
    const [dx, dy] = [bx - ax, by - ay];
    const [fx, fy] = [ax - c[0], ay - c[1]];
    const qa = dx * dx + dy * dy;
    if (qa === 0) continue;
    const qb = 2 * (fx * dx + fy * dy);
    const disc = qb * qb - 4 * qa * (fx * fx + fy * fy - r * r);
    if (disc < 0) continue;
    const t = (-qb + Math.sqrt(disc)) / (2 * qa);
    if (t >= 0 && t <= 1) return [ax + t * dx, ay + t * dy];
  }
  return onCircle(points[points.length - 2], points[points.length - 1]);
}

/** Moves the labels of hop sides onto the orbit of their marker (the circle of the marker's size around its laid-out center). A hop belongs to the
 *  marker that carries its connector (a teleport whose `partners` include the hop's far node), else to a vertical / elevator marker (round-robin),
 *  so several markers in a cell each carry their own labels. A teleport label sits where its drawn connector crosses the orbit (`paths`), so
 *  connectors entering side by side get labels side by side. Any other hop label (and a teleport one with no known line) takes the direction on
 *  its orbit that is farthest (in angle, measured from the marker's center) from the other labels of the fork: the middles of their sides
 *  (`anchor`, whatever the positioning shifts them by), the labels already placed and the floor badges of the marker; the top on a tie.
 *  `positions` are the pieces' label positions; the result keeps their order and replaces only the hop labels that have a marker. An orbit label
 *  is never shifted by the positioning. A hop with no marker to sit on stays where it is. */
export function placeOnOrbits(
  pieces: readonly SidePiece[],
  positions: readonly [number, number][],
  markersOf: (nodeId: number) => readonly OrbitMarker[],
): [number, number][] {
  const result = positions.map((p): [number, number] => [p[0], p[1]]);
  const hopsByNode = new Map<number, number[]>();
  pieces.forEach((piece, i) => {
    if (piece.hopTo !== undefined) (hopsByNode.get(piece.nodeId) ?? hopsByNode.set(piece.nodeId, []).get(piece.nodeId)!).push(i);
  });
  for (const [nodeId, hops] of hopsByNode) {
    const markers = markersOf(nodeId);
    if (markers.length === 0) continue;
    const node = pieces[hops[0]].ends[0].anchor;
    const verticals = markers.flatMap((m, k) => (m.kind === "vertical" ? [k] : []));
    const owner = new Map<number, number>();
    let nextVertical = 0;
    for (const i of [...hops].sort((a, b) => (pieces[a].hopTo ?? 0) - (pieces[b].hopTo ?? 0))) {
      const teleport = markers.findIndex((m) => m.kind === "teleport" && m.partners.includes(pieces[i].hopTo!));
      if (teleport >= 0) owner.set(i, teleport);
      else if (verticals.length > 0) owner.set(i, verticals[nextVertical++ % verticals.length]);
    }
    // Where each label of the fork belongs: the middle of its side, or the orbit spot once a hop label has been placed.
    const spot = new Map<number, [number, number]>(pieces.flatMap((piece, i) => (piece.nodeId === nodeId && !owner.has(i) ? [[i, piece.anchor] as [number, [number, number]]] : [])));
    // A teleport label sits where its connector crosses the orbit; those are placed first, the rest keep clear of everything placed.
    const centerOf = (m: OrbitMarker): [number, number] => [node[0] + m.x, node[1] + m.y];
    const fixed = (i: number, k: number): [number, number] | null => {
      const m = markers[k];
      const path = m.kind === "teleport" ? m.paths?.get(pieces[i].hopTo!) : undefined;
      return path ? orbitCrossing(path, centerOf(m), m.orbit) : null;
    };
    const onConnector = new Map([...owner].map(([i, k]) => [i, fixed(i, k)]));
    const ordered = [...owner].sort(([a], [b]) => Number(onConnector.get(b) !== null) - Number(onConnector.get(a) !== null));
    for (const [i, k] of ordered) {
      const m = markers[k];
      const c = centerOf(m);
      const crossing = onConnector.get(i);
      if (crossing) {
        result[i] = crossing;
        spot.set(i, crossing);
        continue;
      }
      const others = [...spot.values()].map(([x, y]) => Math.atan2(y - c[1], x - c[0]));
      for (const [bx, by] of m.badges ?? []) others.push(Math.atan2(by, bx));
      const angle = farthestAngle(others);
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      result[i] = [c[0] + m.orbit * cos, c[1] + m.orbit * sin];
      spot.set(i, result[i]);
    }
  }
  return result;
}
