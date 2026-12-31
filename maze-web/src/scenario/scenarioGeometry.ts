/** Card size on the scenario map canvas, in map pixels (GitHub issue #1158). The width grows with the content, between the two bounds. */
export const SCENARIO_CARD_WIDTH = 200;
export const SCENARIO_CARD_MAX_WIDTH = 300;
export const SCENARIO_CARD_HEIGHT = 84;

/** The size every card of the map has at the moment. */
export interface CardSize {
  width: number;
  height: number;
}

export const DEFAULT_CARD_SIZE: CardSize = { width: SCENARIO_CARD_WIDTH, height: SCENARIO_CARD_HEIGHT };

/** The card size for a content that needs `contentWidth` px, within the bounds. */
export function cardSizeForContent(contentWidth: number): CardSize {
  return { width: Math.min(SCENARIO_CARD_MAX_WIDTH, Math.max(SCENARIO_CARD_WIDTH, Math.ceil(contentWidth))), height: SCENARIO_CARD_HEIGHT };
}

export interface MapPoint {
  x: number;
  y: number;
}

/** The point where the ray from the card center (`from`) towards `to` leaves the card rectangle. */
export function cardEdgePoint(from: MapPoint, to: MapPoint, card: CardSize = DEFAULT_CARD_SIZE): MapPoint {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return { ...from };
  const halfW = card.width / 2;
  const halfH = card.height / 2;
  const t = Math.min(dx === 0 ? Infinity : halfW / Math.abs(dx), dy === 0 ? Infinity : halfH / Math.abs(dy));
  return { x: from.x + dx * t, y: from.y + dy * t };
}

/** A route constraint's line: from the edge of the source card to the edge of the target card. */
export function routeConstraintSegment(from: MapPoint, to: MapPoint, card: CardSize = DEFAULT_CARD_SIZE): { start: MapPoint; end: MapPoint } {
  return { start: cardEdgePoint(from, to, card), end: cardEdgePoint(to, from, card) };
}

/** The pan and zoom of the map: a map point (x, y) shows at (panX + x * zoom, panY + y * zoom) of the canvas. */
export interface ScenarioView {
  zoom: number;
  panX: number;
  panY: number;
}

export const SCENARIO_MIN_ZOOM = 0.1;
export const SCENARIO_MAX_ZOOM = 4;
const FIT_MARGIN = 24;

export function clampScenarioZoom(zoom: number): number {
  return Math.min(SCENARIO_MAX_ZOOM, Math.max(SCENARIO_MIN_ZOOM, zoom));
}

/** The view that shows all cards centered in a canvas of `width` x `height` px, zoomed out to fit but never above 100%. */
export function fitScenarioView(cards: readonly MapPoint[], width: number, height: number, card: CardSize = DEFAULT_CARD_SIZE): ScenarioView {
  if (cards.length === 0) return { zoom: 1, panX: 0, panY: 0 };
  const minX = Math.min(...cards.map((c) => c.x - card.width / 2));
  const maxX = Math.max(...cards.map((c) => c.x + card.width / 2));
  const minY = Math.min(...cards.map((c) => c.y - card.height / 2));
  const maxY = Math.max(...cards.map((c) => c.y + card.height / 2));
  const zoom = clampScenarioZoom(Math.min(1, (width - 2 * FIT_MARGIN) / (maxX - minX), (height - 2 * FIT_MARGIN) / (maxY - minY)));
  return { zoom, panX: width / 2 - ((minX + maxX) / 2) * zoom, panY: height / 2 - ((minY + maxY) / 2) * zoom };
}

/** `view` zoomed to `zoom` so the canvas point (`cx`, `cy`) keeps showing the same map point. */
export function zoomScenarioViewAt(view: ScenarioView, zoom: number, cx: number, cy: number): ScenarioView {
  const next = clampScenarioZoom(zoom);
  const k = next / view.zoom;
  return { zoom: next, panX: cx - (cx - view.panX) * k, panY: cy - (cy - view.panY) * k };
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
const sizeOf = (axis: Axis, card: CardSize): number => (axis === "x" ? card.width : card.height);
const spanOf = (axis: Axis, c: MapPoint, card: CardSize): Span => ({ lo: c[axis] - sizeOf(axis, card) / 2, hi: c[axis] + sizeOf(axis, card) / 2 });
const spansOverlap = (a: Span, b: Span): boolean => a.lo < b.hi && b.lo < a.hi;

function edgeSegment(axis: Axis, at: number, span: Span): SnapGuide {
  return axis === "x" ? { kind: "line", x1: at, y1: span.lo, x2: at, y2: span.hi } : { kind: "line", x1: span.lo, y1: at, x2: span.hi, y2: at };
}

/** The gaps between the dragged card and its nearest neighbors on both sides, among the cards it overlaps on the cross axis. */
function gapsAround(axis: Axis, pos: MapPoint, others: readonly MapPoint[], card: CardSize): { left?: Gap; right?: Gap } {
  const me = spanOf(axis, pos, card);
  const meCross = spanOf(crossOf(axis), pos, card);
  let left: Gap | undefined;
  let right: Gap | undefined;
  for (const o of others) {
    if (!spansOverlap(meCross, spanOf(crossOf(axis), o, card))) continue;
    const s = spanOf(axis, o, card);
    if (s.hi <= me.lo + SNAP_EPS && (!left || s.hi > left.from)) left = { from: s.hi, to: me.lo, cross: pos[crossOf(axis)] };
    if (s.lo >= me.hi - SNAP_EPS && (!right || s.lo < right.to)) right = { from: me.hi, to: s.lo, cross: pos[crossOf(axis)] };
  }
  return { left, right };
}

/** The gaps between neighboring cards that are not dragged: a card and the next one along the axis in the same row (they overlap on the
 *  cross axis and no third card of that row stands between them). */
function gapsBetween(axis: Axis, others: readonly MapPoint[], card: CardSize): Gap[] {
  const cross = crossOf(axis);
  const gaps: Gap[] = [];
  for (const a of others) {
    const sa = spanOf(axis, a, card);
    const ca = spanOf(cross, a, card);
    for (const b of others) {
      const sb = spanOf(axis, b, card);
      if (sb.lo - sa.hi <= SNAP_EPS || !spansOverlap(ca, spanOf(cross, b, card))) continue;
      const blocked = others.some((c) => {
        const sc = spanOf(axis, c, card);
        return c !== a && c !== b && sc.lo < sb.lo && sc.hi > sa.hi && spansOverlap(ca, spanOf(cross, c, card));
      });
      if (!blocked) gaps.push({ from: sa.hi, to: sb.lo, cross: a[cross] });
    }
  }
  return gaps;
}

/** The smallest shift along `axis` within `threshold` that aligns a border or equalizes a gap, or 0. */
function axisShift(axis: Axis, pos: MapPoint, others: readonly MapPoint[], threshold: number, card: CardSize): number {
  const me = spanOf(axis, pos, card);
  const size = sizeOf(axis, card);
  const candidates: number[] = [];
  for (const o of others) {
    const s = spanOf(axis, o, card);
    for (const t of [s.lo, s.hi]) candidates.push(t - me.lo, t - me.hi);
  }
  const { left, right } = gapsAround(axis, pos, others, card);
  // Equal margins on both sides.
  if (left && right && right.to - left.from >= size) candidates.push((left.from + right.to - size) / 2 - me.lo);
  // The same gap as between two other cards.
  for (const g of gapsBetween(axis, others, card)) {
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
function axisGuides(axis: Axis, pos: MapPoint, others: readonly MapPoint[], card: CardSize): SnapGuide[] {
  const me = spanOf(axis, pos, card);
  const meCross = spanOf(crossOf(axis), pos, card);
  const guides: SnapGuide[] = [];
  // One line per aligned coordinate, spanning every card on it, so lines never overlap.
  const lines: { at: number; span: Span }[] = [];
  for (const o of others) {
    const s = spanOf(axis, o, card);
    const oCross = spanOf(crossOf(axis), o, card);
    for (const t of [s.lo, s.hi]) {
      if (Math.abs(t - me.lo) >= SNAP_EPS && Math.abs(t - me.hi) >= SNAP_EPS) continue;
      const line = lines.find((l) => Math.abs(l.at - t) < SNAP_EPS);
      if (line) line.span = { lo: Math.min(line.span.lo, oCross.lo), hi: Math.max(line.span.hi, oCross.hi) };
      else lines.push({ at: t, span: { lo: Math.min(meCross.lo, oCross.lo), hi: Math.max(meCross.hi, oCross.hi) } });
    }
  }
  for (const l of lines) guides.push(edgeSegment(axis, l.at, l.span));
  const { left, right } = gapsAround(axis, pos, others, card);
  const mine = [left, right].filter((g): g is Gap => g !== undefined && g.to - g.from > SNAP_EPS);
  const others2 = gapsBetween(axis, others, card);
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
export function snapCard(pos: MapPoint, others: readonly MapPoint[], threshold = SCENARIO_SNAP_THRESHOLD, card: CardSize = DEFAULT_CARD_SIZE): SnapResult {
  const x = pos.x + axisShift("x", pos, others, threshold, card);
  const afterX = { x, y: pos.y };
  const y = pos.y + axisShift("y", afterX, others, threshold, card);
  const position = { x, y };
  return { position, guides: [...axisGuides("x", position, others, card), ...axisGuides("y", position, others, card)] };
}

