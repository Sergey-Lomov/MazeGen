import type { Graphics } from "pixi.js";
import { TILE_SIZE } from "../../domain/constants";
import { canvas } from "../../domain/colorTokens";
import { getSharedEdgeSegment, getFaceEdgeSegment, getCellCenter } from "../../domain/tessellationGeometry";
import { getSeamModel } from "../../domain/selectors/seams";
import type { FieldConfig } from "../../fieldConfig";
import type { WorldPoint } from "../../wasm/mazeService";
import { drawRoundedPolygon } from "../../domain/renderers/markerShapes";
import { WALL_THICKNESS, HEAD_WIDTH_RATIO } from "../../domain/renderConstants";
import { tracePath } from "../../domain/geometry/pathRenderer";
import { offsetPolyline, polylineLength, trimPolyline } from "../../domain/geometry/polylineOps";

/** Shared style knobs for every one-way indicator pattern (`drawOneWayTriangle`/`Chevron`/`Arrow`)
 *  — GitHub issue #292 (renamed border->gap in #302 follow-up, consistent with the marker/connector
 *  gap convention: this is a floor-colored separation gap, not a real border). `color` defaults to
 *  `canvas.edge.oneWay` (the indicator's own fill/stroke color), `gapColor`/`gapWidth` draw a gap
 *  ring around the indicator (a filled triangle's own stroke; a second, wider stroke pass
 *  underneath a line-based pattern's stroke so the gap reads as an outline around the whole shape)
 *  — `gapWidth: 0` (falls back to no gap) skips the second pass entirely. `join`/`cap` are pixi
 *  stroke options applied to the pattern's own strokes (never to a filled triangle's fill, only its
 *  gap stroke). */
export type OneWayDrawStyle = {
  pattern?: "triangle" | "chevron" | "arrow";
  color?: number;
  gapColor?: number;
  gapWidth?: number;
  size?: number;
  /** Line thickness for chevron/arrow's own stroke — independent of `size` (the indicator's
   *  geometric scale). Has no effect on `drawOneWayTriangle`, a filled shape with no line stroke
   *  of its own. GitHub issue #292 follow-up: size used to also drive stroke thickness. */
  thickness?: number;
  join?: "round" | "miter";
  cap?: "round" | "square";
  /** Chevron opening half-width, world units — independent of `size` (GitHub issue #312, "Vector
   *  by corridors" one-way settings need length and width as separate knobs, unlike this pattern's
   *  original single-`size`-drives-both convention). Defaults to `size * 1.4` (the pre-#312
   *  opening), so every existing caller (`VectorByWallsRenderer`'s plain single chevron) is
   *  unaffected. Only read by `drawOneWayChevron`. */
  width?: number;
  /** Arrowhead's full width across the direction, world units — independent of `size` (the arrow's
   *  tail-to-tip length), GitHub issue #993. Defaults to `HEAD_WIDTH_RATIO * size` (the head every
   *  caller drew before the knob existed). Only read by `drawOneWayArrow`. */
  headWidth?: number;
  /** Draws only one of the two passes — `"gap"` the gap ring, `"main"` the indicator itself — so a caller can
   *  clip the gap alone (the waypoint pointer's gap must not spill past the maze floor). Both when unset. */
  layer?: "gap" | "main";
};

const wantsGap = (style?: OneWayDrawStyle) => style?.layer !== "main";
const wantsMain = (style?: OneWayDrawStyle) => style?.layer !== "gap";

// The normal map's own one-way indicator size (`WallRenderer`'s default, no override) — shared
// so any caller wanting to visually match the map's marker (e.g. the wall-highlight overlays)
// reads the same constant instead of re-hardcoding `TILE_SIZE * 0.3`.
export const MAP_ONE_WAY_SIZE = TILE_SIZE * 0.3;

// `drawOneWayChevron`/`drawOneWayArrow`'s own visual scale-down relative to their raw `size`
// param (GitHub issue #681 fourth follow-up) — at the same `size`, both looked visibly bigger
// than `drawOneWayTriangle`'s circumscribed-circle diameter ("chevron at 40 should look like the
// triangle looks at 30" => 30/40 = 0.75).
export const WINGSPAN_FRACTION = 0.75;
/** Extra room around a boundary highlight, per side. Shared by one-way, wall and passage
 * highlights so their transverse span uses the same visual clearance. */
export const BOUNDARY_HIGHLIGHT_PADDING = 5;
/** Span for post-edit wall/passage highlights: the actual wall plus the same per-side padding. */
export const WALL_HIGHLIGHT_SPAN = WALL_THICKNESS + BOUNDARY_HIGHLIGHT_PADDING * 2;

/** Stable, direction-independent key for one shared cell boundary. */
export function cellBoundaryKey(a: [number, number], b: [number, number]): string {
  const first = `${a[0]},${a[1]}`;
  const second = `${b[0]},${b[1]}`;
  return first < second ? `${first}|${second}` : `${second}|${first}`;
}

function resolvedSize(style?: OneWayDrawStyle): number {
  return style?.size ?? TILE_SIZE * 0.18;
}

function resolvedThickness(style?: OneWayDrawStyle): number {
  return style?.thickness ?? 4;
}

/** Full transverse span occupied by one wall one-way indicator, including its gap. Keep this
 * geometry-derived so overlays can follow the live renderer style instead of using a cell-sized
 * fallback or a viewport-specific constant. */
export function oneWayIndicatorSpan(style?: OneWayDrawStyle): number {
  const size = resolvedSize(style);
  const gap = style?.gapWidth ?? 0;
  switch (style?.pattern ?? "triangle") {
    case "triangle":
      // drawOneWayTriangle uses an equilateral triangle with R = 2/3 * size.
      return Math.sqrt(3) * (2 / 3) * size + gap + BOUNDARY_HIGHLIGHT_PADDING * 2;
    case "chevron":
      return 2 * (style?.width ?? size * 1.4) + resolvedThickness(style) + gap * 2 + BOUNDARY_HIGHLIGHT_PADDING * 2;
    case "arrow":
      return (style?.headWidth ?? size * HEAD_WIDTH_RATIO) + resolvedThickness(style) + gap * 2 + BOUNDARY_HIGHLIGHT_PADDING * 2;
    default:
      return 0;
  }
}

// Draws a direction arrow triangle centered at (cx, cy), pointing in (dx, dy) direction.
// size controls the scale. Color defaults to canvas.edge.oneWay.
export function drawDirectionArrow(
  g: Graphics,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  size: number,
  color?: number,
  alpha = 1,
): void {
  const px = -dy;
  const py = dx;
  const tipX = cx + dx * size;
  const tipY = cy + dy * size;
  const baseX = cx - dx * size * 0.5;
  const baseY = cy - dy * size * 0.5;
  g.poly([
    tipX, tipY,
    baseX + px * size * 0.6, baseY + py * size * 0.6,
    baseX - px * size * 0.6, baseY - py * size * 0.6,
  ]);
  g.fill({ color: color ?? canvas.edge.oneWay, alpha });
}

// Draws a filled equilateral triangle one-way indicator, optionally gapped, centered at
// (cx, cy), pointing in (dx, dy) direction. Uses `Graphics.roundPoly` (a regular-polygon
// primitive with a per-corner rounding radius) rather than a hand-built `poly` path, since
// `join` on an open/closed stroke never rounds a filled shape's own corners — only `roundPoly`'s
// `corner` radius can (GitHub issue #292 follow-up: "join doesn't round the triangle itself").
export function drawOneWayTriangle(
  g: Graphics,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  style?: OneWayDrawStyle,
): void {
  // `size` is the triangle's own circumscribed-circle *diameter* (GitHub issue #681 third
  // follow-up — matches `drawOneWayChevron`'s wingspan and `drawOneWayArrow`'s own full length:
  // all three read `size` as the indicator's full linear extent, not a center-to-tip reach, so a
  // slider maxed at `TILE_SIZE` fills the cell for every pattern).
  const radius = resolvedSize(style) * 0.5;
  // roundPoly's circumradius R relates to an equilateral triangle's tip-to-base length as
  // length = 1.5*R (tip sits at +R from the centroid, base at -0.5*R). Solved so the tip lands at
  // +0.65*length and the base at -0.35*length from the wall's midpoint (cx, cy) — GitHub issue
  // #292 follow-up ("tip 65% ahead, base 35% behind").
  const length = 1.5 * radius;
  const size = length * 0.5;
  const centroidOffset = 0.65 * length - radius;
  const centroidX = cx + dx * centroidOffset;
  const centroidY = cy + dy * centroidOffset;
  const rotation = Math.atan2(dy, dx) + Math.PI / 2; // roundPoly's first vertex points "up" at rotation 0
  const corner = (style?.join ?? "round") === "round" ? size * 0.3 : 0;

  const outline = () => g.roundPoly(centroidX, centroidY, radius, 3, corner, rotation);
  if (wantsMain(style)) outline().fill(style?.color ?? canvas.edge.oneWay);
  if (style?.gapWidth && wantsGap(style)) {
    // `alignment: 0` (outside) so the gap grows outward only — the triangle's own size never
    // shrinks as gapWidth increases (GitHub issue #292 follow-up).
    outline().stroke({
      width: style.gapWidth,
      color: style.gapColor ?? canvas.floor.default,
      join: style.join ?? "round",
      alignment: 0,
    });
  }
}

/** Draws a hovered one-way issue's wall highlight — the shared wall segment between `from`/`to`
 *  (cell coords) plus the map's own gapless direction triangle on top (GitHub issue #377 follow-
 *  up) — shared by `IssueHighlightOverlay` and `DebugRefHighlightOverlay`, which otherwise
 *  duplicated this exact stroke+triangle sequence. Returns `false` (drawing nothing) when the two
 *  cells aren't tessellation-adjacent, so the caller can fall back to a plain line. */
export function drawOneWayWallHighlight(
  g: Graphics,
  from: [number, number],
  to: [number, number],
  cfg: FieldConfig,
  color: number,
  width: number,
  alpha: number,
): boolean {
  const seg = getSharedEdgeSegment(from, to, cfg);
  if (!seg) return false;

  tracePath(g, seg.path);
  g.stroke({ width, color, alpha });

  const fromCenter = getCellCenter(from[0], from[1], cfg);
  const toCenter = getCellCenter(to[0], to[1], cfg);
  const tdx = toCenter.x - fromCenter.x;
  const tdy = toCenter.y - fromCenter.y;
  const len = Math.sqrt(tdx * tdx + tdy * tdy);
  if (len > 0) {
    drawOneWayTriangle(g, seg.contact.x, seg.contact.y, tdx / len, tdy / len, { color, size: MAP_ONE_WAY_SIZE });
  }
  return true;
}

/** Clamps a boundary highlight's tangential inset to `[0, edgeLength / 2 - 1]` — never negative (an
 *  outward inset isn't supported by this style, see GitHub issue #627) and never past the edge's
 *  own midpoint (leaves at least 2px of span so the quad can't collapse or cross over itself on a
 *  short edge). Exported standalone so the clamp math is unit-testable without reconstructing a
 *  `Graphics` mock's draw calls. */
export function clampBoundaryInset(inset: number, edgeLength: number): number {
  return Math.max(0, Math.min(inset, edgeLength / 2 - 1));
}

/** Draws a filled quad centred on a shared cell boundary. Its span can follow the rendered marker,
 * while the same construction still works for square, hexagonal and triangular tiles.
 *
 * `inset` (GitHub issue #627) shrinks the quad along the edge's own tangent only — the
 * perpendicular span (`spanWidth`) is untouched — so the highlight pulls back from the two
 * corners where this boundary meets its neighbors, matching the inward gap cell/region
 * highlights already use, without narrowing the highlight across the wall. Clamped so it never
 * collapses the quad to zero or negative length. */
export function drawCellBoundaryHighlight(
  g: Graphics,
  from: [number, number],
  to: [number, number],
  cfg: FieldConfig,
  color: number,
  fillAlpha = 0.25,
  borderWidth = 3,
  spanWidth?: number,
  inset = 0,
): boolean {
  // Across a seam the logical edge has two copies, one per side; the band is drawn on each, from that
  // side's own face and cell center.
  const seams = getSeamModel(cfg);
  const half = seams.halfEdgeBetween(from, to);
  if (half) {
    let drew = false;
    for (const [cell, faceIdx] of [[from, half.faceIdx], [to, seams.partnerOf(half).faceIdx]] as const) {
      const face = getFaceEdgeSegment(cell, faceIdx, cfg);
      if (!face) continue;
      const center = getCellCenter(cell[0], cell[1], cfg);
      const dx = face.contact.x - center.x;
      const dy = face.contact.y - center.y;
      drew = drawBoundaryBand(g, face.polyline, dx, dy, 2 * Math.hypot(dx, dy), color, fillAlpha, borderWidth, spanWidth, inset) || drew;
    }
    return drew;
  }
  const seg = getSharedEdgeSegment(from, to, cfg);
  if (!seg) return false;
  const fromCenter = getCellCenter(from[0], from[1], cfg);
  const toCenter = getCellCenter(to[0], to[1], cfg);
  const dx = toCenter.x - fromCenter.x;
  const dy = toCenter.y - fromCenter.y;
  return drawBoundaryBand(g, seg.polyline, dx, dy, Math.hypot(dx, dy), color, fillAlpha, borderWidth, spanWidth, inset);
}

/** The band of `drawCellBoundaryHighlight` on one boundary polyline. `(dx, dy)` points to the side the
 *  band is built on first; `centerDistance` is the default span. */
function drawBoundaryBand(
  g: Graphics,
  polyline: readonly WorldPoint[],
  dx: number,
  dy: number,
  centerDistance: number,
  color: number,
  fillAlpha: number,
  borderWidth: number,
  spanWidth: number | undefined,
  inset: number,
): boolean {
  const edgeLength = polylineLength(polyline);
  if (centerDistance === 0 || edgeLength === 0) return false;

  // Derive the normal from the shared edge itself. The centre-to-centre vector is only used to
  // choose the normal's sign (the side of the edge's direction of travel the band is built on
  // first); for triangular/hexagonal coordinates it is not guaranteed to be exactly perpendicular
  // to the edge after the display transform.
  const first = polyline[0], second = polyline[1];
  const leftNormalX = -(second[1] - first[1]), leftNormalY = second[0] - first[0];
  const leftSign = leftNormalX * dx + leftNormalY * dy < 0 ? -1 : 1;
  const halfWidth = (spanWidth ?? centerDistance) / 2;
  const clampedInset = clampBoundaryInset(inset, edgeLength);
  const trimmed = trimPolyline(polyline, clampedInset, edgeLength - clampedInset);
  const insetLength = polylineLength(trimmed);
  const points = [
    ...offsetPolyline(trimmed, leftSign * halfWidth),
    ...offsetPolyline(trimmed, -leftSign * halfWidth).reverse(),
  ].flat();
  const cornerRadius = Math.min(insetLength, centerDistance) * 0.18;
  drawRoundedPolygon(g, points, cornerRadius);
  g.fill({ color, alpha: fillAlpha });
  if (borderWidth > 0) {
    drawRoundedPolygon(g, points, cornerRadius);
    g.stroke({ color, alpha: 1, width: borderWidth, join: "round" });
  }
  return true;
}

/** Splits `edges` into wall-drawn ones (GitHub issue #377's `asWall`, e.g. a flagged
 *  `invalid_one_way`) and line-drawn ones, drawing every wall edge as the shared boundary rect
 *  between its two cells into `g` — shared by `IssueHighlightOverlay` (Analytics) and
 *  `DebugRefHighlightOverlay` (debug-tree, GitHub issue #619 follow-up) so both draw the exact
 *  same wall style instead of two independently-drifting copies. A wall edge whose endpoints
 *  aren't tessellation-adjacent (no shared boundary to draw, e.g. a cross-floor edge) falls back
 *  to a line, same as a non-wall edge. Returns the edges that still need line rendering, in the
 *  same shape as `edges` (generic over the id type — `number` for Analytics, `bigint` for
 *  debug-tree). */
export function splitWallAndLineEdges<TId>(
  g: Graphics,
  edges: { from: TId; to: TId; asWall: boolean }[],
  cellOf: (id: TId) => [number, number] | undefined,
  cfg: FieldConfig,
  color: number,
  fillAlpha = 0.25,
  borderWidth = 3,
  spanWidth?: number,
  inset = 0,
): { from: TId; to: TId }[] {
  const lineEdges: { from: TId; to: TId }[] = [];
  const drawnBoundaryEdges = new Set<string>();
  for (const edge of edges) {
    if (!edge.asWall) {
      lineEdges.push(edge);
      continue;
    }
    const fromCell = cellOf(edge.from);
    const toCell = cellOf(edge.to);
    if (!fromCell || !toCell) {
      lineEdges.push(edge);
      continue;
    }
    const key = cellBoundaryKey(fromCell, toCell);
    if (drawnBoundaryEdges.has(key)) continue;
    const drew = drawCellBoundaryHighlight(g, fromCell, toCell, cfg, color, fillAlpha, borderWidth, spanWidth, inset);
    if (drew) drawnBoundaryEdges.add(key);
    else lineEdges.push(edge);
  }
  return lineEdges;
}

/** How far, in multiples of the outline's half-width, a sharp (miter) arrowhead tip may reach past the
 *  tip point — keeps the gap ring of a narrow head from spiking far beyond the head. */
const MITER_REACH_LIMIT = 2;

/** Arrowhead length as a fraction of its full width — the head's own shape, independent of the arrow's
 *  length (0.1875 / 0.225 of the pre-#993 default head). */
const HEAD_LENGTH_TO_WIDTH = 5 / 6;

/** Fills the miter spike of a two-wing arrowhead's tip with a solid triangle. Pixi's stroke falls back to a
 *  bevel at a miter join whenever the stroke is thick relative to the wing length, which turns a pointed tip
 *  into a blunt one; the spike is the wedge between the two wings' outer offset lines, so filling it keeps a
 *  sharp triangular tip for any thickness. `wingA`/`wingB` are the far ends of the wings, `(dx, dy)` the unit
 *  direction the tip points in. Only for `join: "miter"` — a round join keeps its own rounded tip. */
function fillMiterTip(g: Graphics, tipX: number, tipY: number, wingA: { x: number; y: number }, wingB: { x: number; y: number }, dx: number, dy: number, halfWidth: number, color: number): void {
  const outerNormal = (w: { x: number; y: number }) => {
    const len = Math.hypot(w.x - tipX, w.y - tipY);
    if (len === 0) return null;
    const nx = -(w.y - tipY) / len;
    const ny = (w.x - tipX) / len;
    return nx * dx + ny * dy >= 0 ? { x: nx, y: ny } : { x: -nx, y: -ny };
  };
  const a = outerNormal(wingA);
  const b = outerNormal(wingB);
  if (!a || !b) return;
  const k = halfWidth / (1 + a.x * b.x + a.y * b.y);
  const reach = Math.hypot(a.x + b.x, a.y + b.y) * k;
  // A narrow tip's miter reach grows without bound — cap it, blunting the tip instead of spiking.
  const kc = reach > MITER_REACH_LIMIT * halfWidth ? (k * MITER_REACH_LIMIT * halfWidth) / reach : k;
  g.poly([
    tipX + a.x * halfWidth, tipY + a.y * halfWidth,
    tipX + (a.x + b.x) * kc, tipY + (a.y + b.y) * kc,
    tipX + b.x * halfWidth, tipY + b.y * halfWidth,
  ]);
  g.fill({ color });
}

// Draws a "chevron" one-way indicator (two open strokes forming a shallow `>` shape) centered at
// (cx, cy), pointing in (dx, dy) direction — an outline alternative to the filled
// `drawOneWayTriangle`. A wider gap pass is drawn first (when gapWidth is set), the main
// stroke on top, so the gap reads as an outline around the whole shape.
export function drawOneWayChevron(
  g: Graphics,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  style?: OneWayDrawStyle,
): void {
  // `size` is the chevron's own tip-to-back length along the direction. When `style.width` is not
  // set, `size` is instead read as the chevron's own wingspan (`2 * width`, GitHub issue #681
  // third follow-up — matches `drawOneWayTriangle`'s circumscribed-circle diameter and
  // `drawOneWayArrow`'s full length, all read as the indicator's own full linear extent) scaled by
  // `WINGSPAN_FRACTION` (0.75 — GitHub issue #681 fourth follow-up: at the same `size`, an
  // unscaled chevron/arrow looked visibly bigger than the triangle/circle markers, "looks right at
  // size 30 like the triangle looks at 40") and `length` is derived from the resulting `width` to
  // keep the pre-#681-third-follow-up aspect ratio (`width / length = 1.4`, "shallow: twice the
  // original opening angle"). When `style.width` IS set, `width` stays its own independent knob
  // (no `WINGSPAN_FRACTION` scaling — that only governs the default wingspan reading of `size`)
  // and `length` is read from `size` directly — `drawOneWayChevronRow` relies on this to size the
  // row's own opening (`oneWayWidth`) separately from each chevron's own length (`oneWayLength`).
  const width = style?.width ?? resolvedSize(style) * 0.5 * WINGSPAN_FRACTION;
  const length = style?.width !== undefined ? resolvedSize(style) : width / 1.4;
  const px = -dy;
  const py = dx;
  const tipX = cx + dx * length;
  const tipY = cy + dy * length;
  const backX = cx - dx * length * 0.6;
  const backY = cy - dy * length * 0.6;
  const color = style?.color ?? canvas.edge.oneWay;
  const strokeWidth = resolvedThickness(style);
  const join = style?.join ?? "round";
  const cap = style?.cap ?? "round";

  const path = (g: Graphics) =>
    g.moveTo(backX + px * width, backY + py * width)
      .lineTo(tipX, tipY)
      .lineTo(backX - px * width, backY - py * width);
  const wingA = { x: backX + px * width, y: backY + py * width };
  const wingB = { x: backX - px * width, y: backY - py * width };

  if (style?.gapWidth && wantsGap(style)) {
    const gapStrokeWidth = strokeWidth + style.gapWidth * 2;
    const gapColor = style.gapColor ?? canvas.floor.default;
    path(g).stroke({ width: gapStrokeWidth, color: gapColor, cap, join });
    if (join === "miter") fillMiterTip(g, tipX, tipY, wingA, wingB, dx, dy, gapStrokeWidth * 0.5, gapColor);
  }
  if (!wantsMain(style)) return;
  path(g).stroke({ width: strokeWidth, color, cap, join });
  if (join === "miter") fillMiterTip(g, tipX, tipY, wingA, wingB, dx, dy, strokeWidth * 0.5, color);
}

/** Center-to-center distance between two adjacent chevrons in a row — `length + gap + strokeWidth`,
 *  the stroke's own `strokeWidth` folded into the spacing so a thick stroke doesn't visibly eat
 *  into a small `gap` (GitHub issue #312 follow-up). Shared by `drawOneWayChevronRow`'s row-spacing
 *  math and `computeVectorByCorridorsWarnings`' overflow check so neither can drift from what
 *  actually gets drawn. */
export function chevronRowStep(length: number, gap: number, strokeWidth: number): number {
  return length + gap + strokeWidth;
}

/** Draws `count` chevrons in a row along the `(dx, dy)` direction, evenly spaced around
 *  `(cx, cy)` — the "Vector by corridors" one-way indicator (GitHub issue #312), a break in the
 *  corridor line rendered as a series of chevrons instead of `WallRenderer`'s single indicator.
 *  Reuses `drawOneWayChevron` per chevron rather than a hand-rolled multi-chevron path, so both
 *  callers draw the exact same chevron shape/gap handling. `length` is passed straight through as
 *  `drawOneWayChevron`'s own `size`. `gap` is the actual visible gap in pixels between two adjacent
 *  chevrons' own stroked edges — see `chevronRowStep`. The whole row is centered on `(cx, cy)`,
 *  mirroring `drawOneWayChevron`'s own single-indicator centering. */
export function drawOneWayChevronRow(
  g: Graphics,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  count: number,
  length: number,
  gap: number,
  style?: OneWayDrawStyle,
): void {
  const step = chevronRowStep(length, gap, resolvedThickness(style));
  const rowLength = (count - 1) * step;
  const startOffset = -rowLength / 2;
  for (let i = 0; i < count; i++) {
    const offset = startOffset + i * step;
    drawOneWayChevron(g, cx + dx * offset, cy + dy * offset, dx, dy, { ...style, size: length });
  }
}

/** Computes the square-cap "restore" patch geometry for a `cap: "butt"`-stroked path's own free
 *  end (GitHub issue #314 follow-up, moved here from `VectorByCorridorsRenderer` in #317 for
 *  `SplitJunctionRenderer` to share too — pure geometry, no feature-renderer state) — pure
 *  function, directly unit-testable rather than only reachable through mocked-`Graphics`
 *  draw-call assertions. `freeEnd` is the path's own free endpoint, `neighbor` is the adjacent
 *  path point one step in from it (used only to find the path's own local direction there),
 *  `width` is the stroke's own full width. Returns the four corners of a `width`-square cap
 *  extending `width/2` past `freeEnd` along the path's own direction, in draw order (a simple
 *  quad, not self-intersecting) — the same shape Pixi's own `cap: "square"` would draw at an
 *  ordinary (non-`butt`) stroke end. */
export function computeSquareCapPatch(
  freeEnd: { x: number; y: number },
  neighbor: { x: number; y: number },
  width: number,
): [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] {
  const dx = freeEnd.x - neighbor.x, dy = freeEnd.y - neighbor.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len, uy = dy / len;
  const half = width / 2;
  const nx = -uy * half, ny = ux * half;
  const tipX = freeEnd.x + ux * half, tipY = freeEnd.y + uy * half;
  return [
    { x: freeEnd.x + nx, y: freeEnd.y + ny },
    { x: tipX + nx, y: tipY + ny },
    { x: tipX - nx, y: tipY - ny },
    { x: freeEnd.x - nx, y: freeEnd.y - ny },
  ];
}

// Draws a one-way indicator as a line with a line-only arrowhead (two short strokes, no filled
// triangle) at its tip, centered at (cx, cy), pointing in (dx, dy) direction — a thin-line
// alternative to the filled `drawOneWayTriangle`. A wider gap pass is drawn first (when
// gapWidth is set), the main stroke on top, so the gap reads as an outline around the whole
// shape (shaft + arrowhead).
export function drawOneWayArrow(
  g: Graphics,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  style?: OneWayDrawStyle,
): void {
  // `size` is the arrow's own full tail-to-tip length (GitHub issue #681 third follow-up — matches
  // `drawOneWayTriangle`'s circumscribed-circle diameter and `drawOneWayChevron`'s wingspan),
  // scaled by `WINGSPAN_FRACTION` (GitHub issue #681 fourth follow-up — see `drawOneWayChevron`'s
  // own doc comment for why).
  const half = resolvedSize(style) * 0.5 * WINGSPAN_FRACTION;
  const tailX = cx - dx * half;
  const tailY = cy - dy * half;
  const tipX = cx + dx * half;
  const tipY = cy + dy * half;
  const px = -dy;
  const py = dx;
  // Each wing's own base sits this far off-axis — shared between the path below and
  // `fillJointPatch`'s own wing-line math so the two can never drift apart.
  const wingBaseOffset = (style?.headWidth ?? resolvedSize(style) * HEAD_WIDTH_RATIO) * 0.5;
  // The head's length follows its width only, so changing the arrow's length moves just the tail
  // (never shorter than the arrow itself).
  const headSize = Math.min(wingBaseOffset * 2 * HEAD_LENGTH_TO_WIDTH, half * 2);
  const headBackX = tipX - dx * headSize;
  const headBackY = tipY - dy * headSize;
  const color = style?.color ?? canvas.edge.oneWay;
  const strokeWidth = resolvedThickness(style);
  const join = style?.join ?? "round";
  const cap = style?.cap ?? "round";

  const path = (g: Graphics) =>
    // Shaft ends at the arrowhead's own base (not the tip) — otherwise a square cap makes the
    // shaft's flat end protrude past the narrower arrowhead strokes (GitHub issue #292 follow-up).
    g.moveTo(tailX, tailY).lineTo(headBackX, headBackY)
      .moveTo(headBackX + px * wingBaseOffset, headBackY + py * wingBaseOffset).lineTo(tipX, tipY)
      .lineTo(headBackX - px * wingBaseOffset, headBackY - py * wingBaseOffset);

  // Fills the notch between a stroked shaft's own side edges and the arrowhead's two wing
  // strokes with a solid pentagon, so no cap style (round or miter) ever leaves a visible gap or
  // protrusion there (GitHub issue #690) — the shaft's stroked outline and each wing's stroked
  // outline are two separate open paths, and the wings start off-axis while the shaft ends
  // on-axis, so neither path's own cap can reach the other's. The pentagon is exactly the shaft's
  // two side edges (at the given `halfWidth`), extended forward to where each meets its own
  // wing's outer edge, then straight to the tip — i.e. the corner the ordinary (infinitely thin)
  // shaft+wing outline would have had, filled solid so it reads as one continuous shape
  // regardless of corner style. Shared between the main stroke and the (wider) gap stroke so
  // the gap ring's own notch closes the same way as the main shape's.
  const fillJointPatch = (halfWidth: number, fillColor: number) => {
    // Wing line (axis-local): lateral offset goes from `wingBaseOffset` at the base (t=0, at
    // headBack) to 0 at the tip (t=headSize) — i.e. offset(t) = wingBaseOffset * (1 - t /
    // headSize). The shaft's own side edge is the constant line offset = halfWidth; solving for
    // where they meet gives this axial distance, which can run negative (behind headBack) when
    // the shaft is wider than the wings' own base — clamped to 0 so an extreme
    // `thickness`/`gapWidth` relative to `size` never pushes the patch's own base behind the
    // shaft's drawn end (or, in a degenerate case, past the tail).
    const meetT = Math.max(0, wingBaseOffset > 0 ? headSize * (1 - halfWidth / wingBaseOffset) : headSize);
    const meetBackX = headBackX + dx * meetT;
    const meetBackY = headBackY + dy * meetT;
    g.poly([
      headBackX + px * halfWidth, headBackY + py * halfWidth,
      meetBackX + px * halfWidth, meetBackY + py * halfWidth,
      tipX, tipY,
      meetBackX - px * halfWidth, meetBackY - py * halfWidth,
      headBackX - px * halfWidth, headBackY - py * halfWidth,
    ]);
    g.fill({ color: fillColor });
  };

  // Below this `size`, the patch's own geometry (clamped to the arrow's own short axis) produces
  // visible artifacts of its own — disabled rather than drawn degenerate (GitHub issue #690
  // follow-up).
  const JOINT_PATCH_MIN_SIZE = 20;
  const drawJointPatch = resolvedSize(style) >= JOINT_PATCH_MIN_SIZE;

  // Sharp style: the classic solid arrow — a rectangular shaft and a triangular head with a flat back
  // edge, every corner sharp. Stroked wings would end slanted (square caps are perpendicular to the wing)
  // and the tip would bevel under a thick stroke, so the outline is built as one polygon instead.
  if (join === "miter") {
    const headBackT = half - headSize;
    const wingLen = Math.hypot(headSize, wingBaseOffset);
    // The solid shape whose outline is the arrow's stroked geometry grown by `halfWidth - strokeWidth / 2`.
    const fillSharpArrow = (halfWidth: number, fillColor: number) => {
      const grow = halfWidth - strokeWidth * 0.5;
      const backT = headBackT - grow;
      const tailT = -half - halfWidth;
      // The outline's miter tip reaches `fullReach` past the tip point — unbounded for a narrow head, so capped
      // (blunting the tip) where the offset wing lines are cut at the capped reach.
      const fullReach = wingBaseOffset > 0 ? (halfWidth * wingLen) / wingBaseOffset : Infinity;
      const reach = Math.min(fullReach, MITER_REACH_LIMIT * halfWidth);
      const tipT = half + reach;
      // Zero when the tip is not cut, or for a degenerate (zero-length) head.
      const tipS = headSize > 0 && fullReach < Infinity ? ((fullReach - reach) * wingBaseOffset) / headSize : 0;
      // Lateral reach of the head's outer edge at the flat back, never narrower than the shaft.
      // A degenerate head (no length or no width) has no wing line to follow: its back is just the shaft's width.
      const wingSin = wingLen > 0 ? headSize / wingLen : 0;
      const wingCos = wingLen > 0 ? wingBaseOffset / wingLen : 0;
      const wingSlope = headSize > 0 ? wingBaseOffset / headSize : 0;
      const backS = Math.max(halfWidth, wingBaseOffset + halfWidth * wingSin + wingSlope * (headBackT + halfWidth * wingCos - backT));
      const at = (t: number, s: number): [number, number] => [cx + dx * t + px * s, cy + dy * t + py * s];
      g.poly([
        ...at(tailT, halfWidth), ...at(backT, halfWidth), ...at(backT, backS), ...(tipS > 1e-9 ? [...at(tipT, tipS), ...at(tipT, -tipS)] : at(tipT, 0)),
        ...at(backT, -backS), ...at(backT, -halfWidth), ...at(tailT, -halfWidth),
      ]);
      g.fill({ color: fillColor });
    };
    if (style?.gapWidth && wantsGap(style)) fillSharpArrow(strokeWidth * 0.5 + style.gapWidth, style.gapColor ?? canvas.floor.default);
    if (wantsMain(style)) fillSharpArrow(strokeWidth * 0.5, color);
    return;
  }

  if (style?.gapWidth && wantsGap(style)) {
    const gapColor = style.gapColor ?? canvas.floor.default;
    const gapStrokeWidth = strokeWidth + style.gapWidth * 2;
    path(g).stroke({ width: gapStrokeWidth, color: gapColor, cap, join });
    if (drawJointPatch) fillJointPatch(gapStrokeWidth * 0.5, gapColor);
  }
  if (!wantsMain(style)) return;
  path(g).stroke({ width: strokeWidth, color, cap, join });
  if (drawJointPatch) fillJointPatch(strokeWidth * 0.5, color);
}

/** How far (px) a wall one-way indicator reaches behind its center against its direction, gap ring included: the tail, the base or the chevron's back, the stroke's half width, the gap.
 *  Where it must stand clear of something behind it (a door's symbol); unlike `oneWayIndicatorSpan` (across the wall, with highlight padding) it is exact for each pattern. */
export function oneWayIndicatorRearReach(style?: OneWayDrawStyle): number {
  const size = resolvedSize(style);
  const gap = style?.gapWidth ?? 0;
  switch (style?.pattern ?? "triangle") {
    case "triangle":
      // The base sits at 0.35 of the triangle's length (0.75 * size) behind the center (see `drawOneWayTriangle`).
      return 0.35 * 0.75 * size + gap;
    case "chevron": {
      const width = style?.width ?? size * 0.5 * WINGSPAN_FRACTION;
      const length = style?.width !== undefined ? size : width / 1.4;
      return 0.6 * length + resolvedThickness(style) / 2 + gap;
    }
    case "arrow":
      return size * 0.5 * WINGSPAN_FRACTION + resolvedThickness(style) / 2 + gap;
    default:
      return 0;
  }
}

/** How far (px) a wall one-way indicator reaches ahead of its center, along its direction, gap ring included: the triangle's tip, the chevron's tip, the arrow's tip (see `oneWayIndicatorRearReach`). */
export function oneWayIndicatorFrontReach(style?: OneWayDrawStyle): number {
  const size = resolvedSize(style);
  const gap = style?.gapWidth ?? 0;
  switch (style?.pattern ?? "triangle") {
    case "triangle":
      return 0.65 * 0.75 * size + gap;
    case "chevron": {
      const width = style?.width ?? size * 0.5 * WINGSPAN_FRACTION;
      const length = style?.width !== undefined ? size : width / 1.4;
      return length + resolvedThickness(style) / 2 + gap;
    }
    case "arrow":
      return size * 0.5 * WINGSPAN_FRACTION + resolvedThickness(style) / 2 + gap;
    default:
      return 0;
  }
}
