/** Card size on the scenario map canvas, in map pixels (GitHub issue #1158). */
export const SCENARIO_CARD_WIDTH = 190;
export const SCENARIO_CARD_HEIGHT = 56;

export interface MapPoint {
  x: number;
  y: number;
}

/** The point where the ray from the card center (`from`) towards `to` leaves the card rectangle. */
export function cardEdgePoint(from: MapPoint, to: MapPoint): MapPoint {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return { ...from };
  const halfW = SCENARIO_CARD_WIDTH / 2;
  const halfH = SCENARIO_CARD_HEIGHT / 2;
  const t = Math.min(dx === 0 ? Infinity : halfW / Math.abs(dx), dy === 0 ? Infinity : halfH / Math.abs(dy));
  return { x: from.x + dx * t, y: from.y + dy * t };
}

/** A link's line: from the edge of the source card to the edge of the target card. */
export function linkSegment(from: MapPoint, to: MapPoint): { start: MapPoint; end: MapPoint } {
  return { start: cardEdgePoint(from, to), end: cardEdgePoint(to, from) };
}

/** How close, in map pixels, a dragged card's border must come to another card's border (or a gap to another gap) to snap to it. */
export const SCENARIO_SNAP_THRESHOLD = 8;

/** Two positions closer than this count as coinciding. */
const SNAP_EPS = 0.5;

/** A guide shown while a card snaps, in map pixels: a dashed line through aligned borders, or a dimension (two extension lines and a
 *  double arrow between them) over a gap that equals another gap. */
export type SnapGuide =
  | { kind: "line"; x1: number; y1: number; x2: number; y2: number }
  | { kind: "gap"; axis: "x" | "y"; from: number; to: number; cross: number };

export interface SnapResult {
  position: MapPoint;
  guides: SnapGuide[];
}

type Axis = "x" | "y";

interface Span {
  lo: number;
  hi: number;
}

/** An empty stretch between two cards along the main axis; `cross` is where it is drawn on the other axis. */
interface Gap {
  from: number;
  to: number;
  cross: number;
}

const crossOf = (axis: Axis): Axis => (axis === "x" ? "y" : "x");
const sizeOf = (axis: Axis): number => (axis === "x" ? SCENARIO_CARD_WIDTH : SCENARIO_CARD_HEIGHT);
const spanOf = (axis: Axis, c: MapPoint): Span => ({ lo: c[axis] - sizeOf(axis) / 2, hi: c[axis] + sizeOf(axis) / 2 });
const spansOverlap = (a: Span, b: Span): boolean => a.lo < b.hi && b.lo < a.hi;

function edgeSegment(axis: Axis, at: number, span: Span): SnapGuide {
  return axis === "x" ? { kind: "line", x1: at, y1: span.lo, x2: at, y2: span.hi } : { kind: "line", x1: span.lo, y1: at, x2: span.hi, y2: at };
}

/** The gaps between the dragged card and its nearest neighbors on both sides, among the cards it overlaps on the cross axis. */
function gapsAround(axis: Axis, pos: MapPoint, others: readonly MapPoint[]): { left?: Gap; right?: Gap } {
  const me = spanOf(axis, pos);
  const meCross = spanOf(crossOf(axis), pos);
  let left: Gap | undefined;
  let right: Gap | undefined;
  for (const o of others) {
    if (!spansOverlap(meCross, spanOf(crossOf(axis), o))) continue;
    const s = spanOf(axis, o);
    if (s.hi <= me.lo + SNAP_EPS && (!left || s.hi > left.from)) left = { from: s.hi, to: me.lo, cross: pos[crossOf(axis)] };
    if (s.lo >= me.hi - SNAP_EPS && (!right || s.lo < right.to)) right = { from: me.hi, to: s.lo, cross: pos[crossOf(axis)] };
  }
  return { left, right };
}

/** The gaps between neighboring cards that are not dragged: a card and the next one along the axis in the same row (they overlap on the
 *  cross axis and no third card of that row stands between them). */
function gapsBetween(axis: Axis, others: readonly MapPoint[]): Gap[] {
  const cross = crossOf(axis);
  const gaps: Gap[] = [];
  for (const a of others) {
    const sa = spanOf(axis, a);
    const ca = spanOf(cross, a);
    for (const b of others) {
      const sb = spanOf(axis, b);
      if (sb.lo - sa.hi <= SNAP_EPS || !spansOverlap(ca, spanOf(cross, b))) continue;
      const blocked = others.some((c) => {
        const sc = spanOf(axis, c);
        return c !== a && c !== b && sc.lo < sb.lo && sc.hi > sa.hi && spansOverlap(ca, spanOf(cross, c));
      });
      if (!blocked) gaps.push({ from: sa.hi, to: sb.lo, cross: a[cross] });
    }
  }
  return gaps;
}

/** The smallest shift along `axis` within `threshold` that aligns a border or equalizes a gap, or 0. */
function axisShift(axis: Axis, pos: MapPoint, others: readonly MapPoint[], threshold: number): number {
  const me = spanOf(axis, pos);
  const size = sizeOf(axis);
  const candidates: number[] = [];
  for (const o of others) {
    const s = spanOf(axis, o);
    for (const t of [s.lo, s.hi]) candidates.push(t - me.lo, t - me.hi);
  }
  const { left, right } = gapsAround(axis, pos, others);
  // Equal margins on both sides.
  if (left && right && right.to - left.from >= size) candidates.push((left.from + right.to - size) / 2 - me.lo);
  // The same gap as between two other cards.
  for (const g of gapsBetween(axis, others)) {
    const width = g.to - g.from;
    candidates.push(g.to + size + width - me.lo, g.from - width - 2 * size - me.lo);
  }
  let best = 0;
  let bestDist = threshold + SNAP_EPS;
  for (const d of candidates) {
    if (Math.abs(d) < bestDist) {
      bestDist = Math.abs(d);
      best = d;
    }
  }
  return bestDist <= threshold ? best : 0;
}

/** The dashed guides that explain a snapped position along `axis`: lines through coinciding borders, and brackets over equal gaps. */
function axisGuides(axis: Axis, pos: MapPoint, others: readonly MapPoint[]): SnapGuide[] {
  const me = spanOf(axis, pos);
  const meCross = spanOf(crossOf(axis), pos);
  const guides: SnapGuide[] = [];
  // One line per aligned coordinate, spanning every card on it, so lines never overlap.
  const lines: { at: number; span: Span }[] = [];
  for (const o of others) {
    const s = spanOf(axis, o);
    const oCross = spanOf(crossOf(axis), o);
    for (const t of [s.lo, s.hi]) {
      if (Math.abs(t - me.lo) >= SNAP_EPS && Math.abs(t - me.hi) >= SNAP_EPS) continue;
      const line = lines.find((l) => Math.abs(l.at - t) < SNAP_EPS);
      if (line) line.span = { lo: Math.min(line.span.lo, oCross.lo), hi: Math.max(line.span.hi, oCross.hi) };
      else lines.push({ at: t, span: { lo: Math.min(meCross.lo, oCross.lo), hi: Math.max(meCross.hi, oCross.hi) } });
    }
  }
  for (const l of lines) guides.push(edgeSegment(axis, l.at, l.span));
  const { left, right } = gapsAround(axis, pos, others);
  const mine = [left, right].filter((g): g is Gap => g !== undefined && g.to - g.from > SNAP_EPS);
  const others2 = gapsBetween(axis, others);
  const matched = new Set<Gap>();
  for (const g of mine) {
    for (const h of [...mine, ...others2]) {
      if (h !== g && Math.abs(h.to - h.from - (g.to - g.from)) < SNAP_EPS) {
        matched.add(g);
        matched.add(h);
      }
    }
  }
  for (const g of matched) guides.push({ kind: "gap", axis, from: g.from, to: g.to, cross: g.cross });
  return guides;
}

/** Snaps a dragged card (center `pos`) to the other cards, each axis on its own: its left or right border to another's left or right
 *  border (top and bottom likewise), its margins to the neighbors on both sides to each other, or its gap to a neighbor to a gap that
 *  already exists between two other cards. The result carries the dashed guides that show what it snapped to. */
export function snapCard(pos: MapPoint, others: readonly MapPoint[], threshold = SCENARIO_SNAP_THRESHOLD): SnapResult {
  const x = pos.x + axisShift("x", pos, others, threshold);
  const afterX = { x, y: pos.y };
  const y = pos.y + axisShift("y", afterX, others, threshold);
  const position = { x, y };
  return { position, guides: [...axisGuides("x", position, others), ...axisGuides("y", position, others)] };
}

