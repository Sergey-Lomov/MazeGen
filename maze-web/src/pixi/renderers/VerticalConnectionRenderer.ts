import { BitmapText, Container, Graphics } from "pixi.js";
import type { VerticalConnectionMarker, VerticalConnectionStyle, MarkerShape, CornerStyle, OneWayPattern } from "../../domain/renderers/types";
import { DEFAULT_LABEL_FONT, type LabelFont } from "../../domain/renderers/fontChoice";
import type { ElevatorBadgeSettings } from "../../store/imageExportTypes";
import { drawMarkerUnderlay, drawMarkerWithBorder } from "../../domain/renderers/markerShapes";
import { drawOneWayArrow, drawOneWayTriangle, drawOneWayChevron, WINGSPAN_FRACTION } from "./wallUtils";
import {
  arrowThickness, arrowMidpointFraction, oneWayTickCenteringFraction, oneWayWallTickRect, stairsArrowGeometry, stairsTickSegment,
} from "../../domain/renderers/verticalConnectionGeometry";
import { navigateToFloor } from "./floorNavigation";
import { computeElevatorBadgePositions, formatElevatorBadgeLabel, type ElevatorBadgeObstacle } from "./elevatorBadgeLayout";
import { makeCenteredLabel, msdfFontFamily } from "./msdfFont";
import { DEFAULT_MAZE_RENDER_STYLE } from "../../domain/defaultMazeRenderStyle";
import { NO_MARKER_SCALING, type MarkerScaler } from "../../domain/markerScale";


/** Fixed live-canvas `VerticalConnectionStyle` shared by every read-only/tool-driven view with no
 *  settings panel of its own for this (`GenerationRenderer`, `AnalyticsRenderer`, `PostEditRenderer`,
 *  `PresetConnectionsRenderer`) — sourced from the same canonical style as `TeleportRenderer`'s
 *  fallback. Only `VectorByWallsRenderer`'s export panel lets the user configure this style
 *  (`buildVerticalConnectionStyle`). Previously duplicated byte-for-byte in all four renderer files
 *  (GitHub issue #337/#347) — the "no shared renderer instances across features" rule
 *  (`maze-web/CLAUDE.md`) is about renderer *instances*, not plain data, so a single shared constant
 *  here is the "extract shared code into a base class or utility" case that rule itself calls for.
 *  `VerticalPassage`/`Elevator` share `canvas.vertical.default` but are told apart by shape (circle
 *  vs. diamond); a two-way passage's own solid fill and a one-way passage's own empty (floor-colored)
 *  fill are what tell those two apart. Floor-number badges (GitHub issue #430) stay `enabled: false`
 *  — none of these four views has a settings panel to opt into them from. */
export const DEFAULT_VERTICAL_STYLE: VerticalConnectionStyle = DEFAULT_MAZE_RENDER_STYLE.verticalConnections;

/** Each pattern's own tip reach, as a fraction of its `size` param (`wallUtils.ts`) — none of the
 *  three shared primitives puts its tip at `size` from `(cx, cy)` any more (GitHub issue #681
 *  third follow-up: `wallUtils.ts`'s own `size` param was redefined from a center-to-tip reach to
 *  each pattern's full linear extent — circumscribed-circle diameter for `triangle`, wingspan for
 *  `chevron`, full tail-to-tip length for `arrow` — so a caller wanting a specific tip reach must
 *  now pass `2 * reach`). Used to rescale the `size` passed to each primitive so the drawn tip
 *  always lands exactly at the caller's own `arrowSize` reach regardless of pattern. */
function patternTipFraction(pattern: OneWayPattern): number {
  // `triangle`'s own tip sits at `0.975 * radius` (`0.65 * length`, `length = 1.5 * radius`), and
  // `radius = drawnSize * 0.5` — so tip = `0.4875 * drawnSize`. Solving `0.4875 * (size / f) =
  // size` gives `f = 0.4875`.
  if (pattern === "triangle") return 0.4875;
  // `chevron`'s own tip sits at `+length`, `length = width / 1.4`, `width = drawnSize * 0.5 *
  // WINGSPAN_FRACTION` (`wallUtils.ts`, GitHub issue #681 fourth follow-up) — so tip =
  // `drawnSize * 0.5 * WINGSPAN_FRACTION / 1.4`.
  if (pattern === "chevron") return (0.5 * WINGSPAN_FRACTION) / 1.4;
  // `arrow`'s own tip sits at `+half`, `half = drawnSize * 0.5 * WINGSPAN_FRACTION`.
  return 0.5 * WINGSPAN_FRACTION;
}

/** Dispatches to the shared one-way-indicator drawing primitive matching `pattern`, or draws the
 *  compact plus/minus sign style (`wallUtils.ts`, GitHub issue #347 third follow-up — same
 *  three patterns/corner-style knob as the wall one-way indicator, `oneWayPattern`/`oneWayJoin`).
 *  `size` here is the caller's own
 *  desired tip reach from `(cx, cy)` (a marker-relative arrow half-length) — rescaled by
 *  `patternTipFraction` before being passed down as `size` in `OneWayDrawStyle`, since the three
 *  primitives don't agree among themselves on what fraction of their own `size` param reaches the
 *  tip. `thickness` (GitHub issue #347 fifth follow-up) drives `chevron`/`arrow`'s own stroke width
 *  (`OneWayDrawStyle.thickness`, `wallUtils.ts` defaults to a fixed `4` when omitted) — `triangle`
 *  is a filled shape with no stroke of its own, so `thickness` is simply never read for it. See
 *  `drawArrowFilled` for the one call site. */
function drawArrowPattern(g: Graphics, pattern: OneWayPattern, cx: number, cy: number, dx: number, dy: number, size: number, color: number, join: CornerStyle, thickness: number): void {
  // `cap` (chevron/arrow's own stroke line-ends) mirrors `join` the same way the wall one-way
  // indicator's own `buildOneWayStyle` does (`exportStyleBuilders.ts`) — `join`/`cap` are two
  // separate pixi stroke options (corners vs. line-ends); without setting `cap` too, the corner
  // style only ever rounded a corner join, never the stroke's own open ends, which stayed pixi's
  // default `"round"` regardless of the "miter" selection (GitHub issue #347 third follow-up).
  const cap: "square" | "round" = join === "miter" ? "square" : "round";
  const drawnSize = size / patternTipFraction(pattern);
  const style = { color, size: drawnSize, join, cap, thickness };
  if (pattern === "triangle") drawOneWayTriangle(g, cx, cy, dx, dy, style);
  else if (pattern === "chevron") drawOneWayChevron(g, cx, cy, dx, dy, style);
  else drawOneWayArrow(g, cx, cy, dx, dy, style);
}

/** Draws the departure-end (`marker.filled: true`/`marker.arrowFilled: true`) direction arrow —
 *  the ordinary, full-color pattern draw, no outline treatment. */
function drawArrowFilled(g: Graphics, pattern: OneWayPattern, cx: number, cy: number, dx: number, dy: number, size: number, color: number, join: CornerStyle, thickness: number): void {
  drawArrowPattern(g, pattern, cx, cy, dx, dy, size, color, join, thickness);
}

function drawDirectionSign(g: Graphics, cx: number, cy: number, direction: number, size: number, color: number, join: CornerStyle, thickness: number): void {
  const halfLength = size;
  const cap = join === "round" ? "round" : "square";
  g.moveTo(cx - halfLength, cy).lineTo(cx + halfLength, cy);
  if (direction < 0) {
    g.moveTo(cx, cy - halfLength).lineTo(cx, cy + halfLength);
  }
  g.stroke({ color, width: thickness, join, cap });
}

/** Draws a one-way `VerticalPassage`'s wall-tick indicator (GitHub issue #693) — a short stroke
 *  perpendicular to the direction arrow, replacing the old accent-color fill/border distinction
 *  between the departure and arrival ends. Both ends draw the *same* mark (same color, same
 *  perpendicular orientation); only its position along the arrow's own axis differs: the
 *  departure end (`arrowFilled: true`, "from") places it near the arrow's own tail — the wall
 *  you'd meet walking back the way you came — while the arrival end (`arrowFilled: false`, "to")
 *  places it near the tip — the wall this passage dead-ends into, the one reason you can't walk
 *  back out. Both ticks mark the *same physical wall*, just seen from each end. Drawn in the
 *  arrow's own color so it reads as part of the direction indicator, not a separate marker
 *  accent. `(dx, dy)` is the arrow's own unit direction, always `(0, ±1)`
 *  (`VerticalConnectionMarker`'s only direction convention) — used to place the tick along the
 *  arrow's axis; the tick itself is drawn as a fixed horizontal rect (see below), not rotated to
 *  match `(dx, dy)`. */
export function drawOneWayWallTick(g: Graphics, ox: number, oy: number, dx: number, dy: number, size: number, atTip: boolean, color: number, thickness: number): void {
  // Drawn as a filled rounded rect, not a stroked line (GitHub issue #693, rounded-rect
  // follow-up) — a stroke's `cap: "round"` rounds its ends by bulging the full stroke width
  // outward in a half-circle, which doesn't match the triangle's own corner style; a rounded
  // rect's corner radius reads the same as `drawOneWayTriangle`'s `roundPoly` corners instead.
  // See `oneWayWallTickRect` for the geometry.
  const rect = oneWayWallTickRect(ox, oy, dx, dy, size, atTip, thickness);
  g.roundRect(rect.x, rect.y, rect.w, rect.h, rect.radius);
  g.fill(color);
}

/** Number of ascending steps a decorative stairs pictogram draws — shared by the icon itself and
 *  `drawStairsArrow` (GitHub issue #428), which needs the same step geometry to lay its own
 *  parallel line along the stairs' own diagonal run. */
const STAIRS_STEPS = 3;

/** Returns the corner points of a stairs zigzag centered at `(cx, cy)`, half-width/height `r` — an
 *  *open* polyline (GitHub issue #428: "no bottom closing edge", a real stroke-only zigzag instead of
 *  a closed poly) that starts on a vertical riser segment (GitHub issue #428 fourth follow-up
 *  reverted the third follow-up's horizontal-start shape back to this — a vertical riser at the
 *  start reads better than a short horizontal landing stub at the marker's own scale); the *end*
 *  segment is horizontal (`STAIRS_STEPS` risers interleaved with `STAIRS_STEPS - 1` horizontal
 *  shelves nets one more riser than shelf, so the last drawn segment is a shelf, not a riser — this
 *  asymmetry is intentional, not a bug). Shared by `drawStairsIcon` (stroking the returned path) and
 *  `drawStairsArrow` (deriving the diagonal run's own direction from the same left/bottom/step
 *  geometry) so the two never drift apart. */
function stairsZigzagPoints(cx: number, cy: number, r: number): number[] {
  const w = (r * 2) / STAIRS_STEPS;
  const h = (r * 2) / STAIRS_STEPS;
  const left = cx - r;
  const bottom = cy + r;
  const points: number[] = [left, bottom];
  for (let i = 0; i < STAIRS_STEPS; i++) {
    const x = left + i * w;
    const yTop = bottom - (i + 1) * h;
    points.push(x, yTop, x + w, yTop);
  }
  return points;
}

/** Draws the decorative stairs pictogram as an open stroked zigzag, `(cx, cy)`-centered, half-size
 *  `r` (GitHub issue #428) — see `stairsZigzagPoints`. `lineWidth`/`color` are the caller's own
 *  `decorativeStairsTwoWay`/`decorativeStairsOneWay` line style; stroke only, no fill and no closing
 *  edge back along the bottom (unlike the pre-#428 filled-silhouette version). */
function drawStairsIcon(g: Graphics, cx: number, cy: number, r: number, lineWidth: number, color: number): void {
  const points = stairsZigzagPoints(cx, cy, r);
  g.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) g.lineTo(points[i], points[i + 1]);
  g.stroke({ color, width: lineWidth, join: "round", cap: "round" });
}

/** Draws the decorative elevator pictogram, `(cx, cy)`-centered, half-size `r` (GitHub issue #428):
 *  a stroked square shaft outline, a vertical doors-split line through its center, and two short
 *  cable strokes above its top edge — all in the caller's own `decorativeElevator` line style, no
 *  fill (an elevator has no natural "decorative" illustration beyond this schematic, mirrored from
 *  the issue's own no-decorative-elevator rationale for the marker-shaped treatment — see
 *  `VerticalConnectionStyle`'s doc comment). Never gets a direction arrow — see `render`. */
function drawElevatorIcon(g: Graphics, cx: number, cy: number, r: number, lineWidth: number, color: number): void {
  const top = cy - r;
  const bottom = cy + r;
  const left = cx - r;
  g.rect(left, top, r * 2, r * 2);
  g.moveTo(cx, top).lineTo(cx, bottom);
  const cableSpread = r * 0.4;
  const cableTop = top - r * 0.6;
  g.moveTo(cx - cableSpread, cableTop).lineTo(cx - cableSpread, top);
  g.moveTo(cx + cableSpread, cableTop).lineTo(cx + cableSpread, top);
  g.stroke({ color, width: lineWidth, join: "round", cap: "round" });
}

/** Draws the decorative stairs' own direction arrow (GitHub issue #428) — a dedicated primitive, not
 *  `OneWayPattern` (an arrowhead pattern reads as a point indicator; this needs to read as
 *  "direction of travel along the stairs' own diagonal run" instead): a straight line drawn parallel
 *  to the stairs' own diagonal run (bottom-left to top-right, same overall run `stairsZigzagPoints`
 *  traces), offset above it (screen-up from the line itself), with a small arrowhead at whichever end
 *  `pointsUp` selects — mirroring `marker.direction` (GitHub issue #428 third follow-up: "the arrow
 *  must point toward the *other* floor this marker's own connection leads to", the same up/down
 *  reasoning `render`'s own marker-shape branch already applies via `dys`/`marker.direction`, not
 *  always the diagonal's own "up" end as the very first decorative-style version did). `crossedOut`
 *  (GitHub issue #428, one-way arrival end) still draws the ordinary arrowhead at the tip — GitHub
 *  issue #428 fifth follow-up: "the crossed-out arrow was missing its own head entirely" — plus a
 *  short perpendicular tick placed just past the tip, in the direction the head itself points
 *  (`"->|"`, GitHub issue #428 seventh follow-up moved this from just short of the tip, where it
 *  read as sitting at the head's own base) — a line-icon analogue of the abstract marker's own
 *  wall-tick indicator (GitHub issue #693), adapted to a stroke-only icon with no fill/border to
 *  distinguish between ends. `tailTick` (GitHub issue #693, decorative follow-up) draws the same
 *  mark past the shaft's own tail — the departure end's counterpart to `crossedOut`'s tip tick,
 *  both reading as the same physical wall seen from each end, mirroring the abstract marker's own
 *  departure/arrival tick pair. */
function drawStairsArrow(g: Graphics, cx: number, cy: number, r: number, size: number, color: number, lineWidth: number, crossedOut: boolean, tailTick: boolean, pointsUp: boolean): void {
  const arrow = stairsArrowGeometry(cx, cy, r, size, pointsUp);
  const { x0, y0, x1, y1, hx, hy, hdx, hdy, halfLen } = arrow;
  g.moveTo(x0, y0).lineTo(x1, y1);
  const headLen = halfLen * 0.7;
  const headAngle = Math.PI / 6;
  const back1x = hx - (hdx * Math.cos(headAngle) - hdy * Math.sin(headAngle)) * headLen;
  const back1y = hy - (hdy * Math.cos(headAngle) + hdx * Math.sin(headAngle)) * headLen;
  const back2x = hx - (hdx * Math.cos(headAngle) + hdy * Math.sin(headAngle)) * headLen;
  const back2y = hy - (hdy * Math.cos(headAngle) - hdx * Math.sin(headAngle)) * headLen;
  g.moveTo(hx, hy).lineTo(back1x, back1y);
  g.moveTo(hx, hy).lineTo(back2x, back2y);
  // `crossedOut` ticks just past the tip ("->|", GitHub issue #428 seventh follow-up — the tick
  // is what the arrow runs *into*); `tailTick` is its departure-end counterpart past the shaft's
  // own tail (GitHub issue #693, decorative follow-up), same gap — see `stairsTickSegment`.
  const ticks = [crossedOut ? stairsTickSegment(arrow, true) : null, tailTick ? stairsTickSegment(arrow, false) : null];
  for (const tick of ticks) {
    if (tick) g.moveTo(tick.x0, tick.y0).lineTo(tick.x1, tick.y1);
  }
  g.stroke({ color, width: lineWidth, join: "round", cap: "round" });
}

/** Draws one floor-number badge's gap ring alone (GitHub issue #430 second follow-up) — same
 *  "gap ring, then fill on top" convention `WaypointsRenderer` uses for `MarkerSettings.gapWidth`,
 *  but split into its own function so every badge's gap ring across a whole render pass can be drawn
 *  *before* any badge's own fill (`drawElevatorBadges`' two-pass draw order below) — otherwise a
 *  gap ring drawn immediately before its own fill would still land on top of an already-drawn
 *  neighboring badge, cutting into it; drawing every gap first keeps every badge's own fill on top
 *  of any gap ring it might overlap, never the reverse. Sized to `radius + borderWidth + gapWidth`
 *  (the shared marker convention, GitHub issue #701 — the badge now has its own border) — still no
 *  inter-badge *avoidance* (two gap rings can still overlap each other), only a fixed draw order so
 *  a gap never wins over a fill. */
function drawElevatorBadgeGap(container: Container, pos: { x: number; y: number }, radius: number, shape: MarkerShape, rounded: boolean, borderWidth: number, gapWidth: number, gapColor: number, erase = false): void {
  if (gapWidth <= 0) return;
  const gapGraphics = new Graphics();
  if (erase) gapGraphics.blendMode = "erase";
  drawMarkerUnderlay(gapGraphics, shape, pos.x, pos.y, radius, rounded, borderWidth + gapWidth, gapColor, borderWidth);
  container.addChild(gapGraphics);
}

/** Draws one floor-number badge's own body (GitHub issue #430) — a small filled circle with a
 *  centered label (`formatElevatorBadgeLabel`), independent of `drawFloorBadge`'s own
 *  cross-floor-navigation badge (`floorBadge.ts`, a different feature: an off-floor endpoint
 *  stand-in with a knockout digit and its own click-to-navigate wiring). This badge always fills
 *  solid, with the label drawn *on top* in `textColor` rather than knocked out of the fill — the
 *  issue's own "fill color"/"text color" pair implies two independently visible colors, not a
 *  stencil cutout. No gap ring here — see `drawElevatorBadgeGap`. Click-to-switch-floor wiring is a
 *  separate hit-area pass in `drawElevatorBadges` (GitHub issue #478 follow-up), gated the same way
 *  the marker's own `interactive` flag is.
 *
 *  The label is an MSDF `BitmapText` (GitHub issue #352) — stays crisp at any viewport zoom, unlike
 *  the plain `Text` this used to draw. `font` picks the baked atlas of its weight
 *  (`msdfFontFamily`) while a browser font is not loaded. */
function drawElevatorBadgeBody(container: Container, pos: { x: number; y: number }, radius: number, shape: MarkerShape, rounded: boolean, label: string, fillColor: number, borderColor: number, borderWidth: number, textColor: number, fontSize: number, font: LabelFont): void {
  const g = new Graphics();
  drawMarkerWithBorder(g, shape, pos.x, pos.y, radius, rounded, fillColor, borderColor, borderWidth);
  container.addChild(g);
  drawElevatorBadgeLabel(container, pos, label, textColor, fontSize, font);
}

/** Label-only half of an elevator badge. Merged badges deliberately use this without drawing an
 * individual body: their shared band is the complete backing. */
function drawElevatorBadgeLabel(container: Container, pos: { x: number; y: number }, label: string, textColor: number, fontSize: number, font: LabelFont): void {
  const text = makeCenteredLabel(label, font, fontSize, textColor);
  text.x = pos.x;
  text.y = pos.y;
  container.addChild(text);
}

/** Draws a rounded strip through neighboring badge centers. Its width is exactly the badge body's
 * diameter, so the bodies appear to have filled only the space between adjacent slots. */
function drawElevatorBadgeBand(g: Graphics, positions: readonly { x: number; y: number }[], fillRadius: number, borderWidth: number, fillColor: number, borderColor: number): void {
  if (positions.length === 0) return;
  if (positions.length === 1) {
    g.circle(positions[0].x, positions[0].y, fillRadius + borderWidth).fill({ color: borderColor });
    g.circle(positions[0].x, positions[0].y, fillRadius).fill({ color: fillColor });
    return;
  }
  g.moveTo(positions[0].x, positions[0].y);
  for (const pos of positions.slice(1)) g.lineTo(pos.x, pos.y);
  if (borderWidth > 0) g.stroke({ color: borderColor, width: 2 * (fillRadius + borderWidth), join: "round", cap: "round" });
  g.moveTo(positions[0].x, positions[0].y);
  for (const pos of positions.slice(1)) g.lineTo(pos.x, pos.y);
  g.stroke({ color: fillColor, width: 2 * fillRadius, join: "round", cap: "round" });
}

/** Breaks a row/column wherever an unavailable slot (such as a marker-index plate) leaves a gap.
 * The layout's actual slot step is `2r + gap`; a skipped slot is at least twice that far away. */
function contiguousLineGroups(positions: readonly { x: number; y: number }[], placement: ElevatorBadgeSettings["placement"], radius: number, gap: number, cx: number, cy: number): { x: number; y: number }[][] {
  const horizontal = placement === "left_right" || placement === "right_left";
  const sides = [-1, 1].map((sign) => positions
    .filter((p) => ((horizontal ? p.x - cx : p.y - cy) * sign) >= 0)
    .sort((a, b) => (horizontal ? a.y - b.y || a.x - b.x : a.x - b.x || a.y - b.y)));
  const maxNeighborDistance = (radius * 2 + gap) * 1.5 + 1e-6;
  return sides.flatMap((side) => {
    const groups: { x: number; y: number }[][] = [];
    for (const pos of side) {
      const current = groups.at(-1);
      if (!current || Math.hypot(pos.x - current.at(-1)!.x, pos.y - current.at(-1)!.y) > maxNeighborDistance) groups.push([pos]);
      else current.push(pos);
    }
    return groups;
  });
}

/** Adds one clockwise or counter-clockwise circular Bézier arc to the current Graphics path.
 * Splitting only at quarter-turns keeps the curve accurate without creating a separate rendered
 * shape for each original badge slot. */
function appendCircularArc(g: Graphics, cx: number, cy: number, radius: number, start: number, end: number): void {
  const sweep = end - start;
  const segments = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)));
  const step = sweep / segments;
  for (let i = 0; i < segments; i++) {
    const from = start + step * i;
    const to = from + step;
    const handle = (4 / 3) * Math.tan((to - from) / 4) * radius;
    g.bezierCurveTo(
      cx + Math.cos(from) * radius - Math.sin(from) * handle,
      cy + Math.sin(from) * radius + Math.cos(from) * handle,
      cx + Math.cos(to) * radius + Math.sin(to) * handle,
      cy + Math.sin(to) * radius - Math.cos(to) * handle,
      cx + Math.cos(to) * radius,
      cy + Math.sin(to) * radius,
    );
  }
}

/** Fills one continuous annular sector. Its boundary is exactly four arcs: outer, end cap, inner,
 * and start cap. Unlike a collection of badge-to-badge strokes, it has no per-slot outlines. */
function drawElevatorBadgeArcShape(g: Graphics, cx: number, cy: number, centerRadius: number, halfWidth: number, start: number, end: number, color: number): void {
  const outerRadius = centerRadius + halfWidth;
  const innerRadius = Math.max(0.001, centerRadius - halfWidth);
  const endX = cx + Math.cos(end) * centerRadius;
  const endY = cy + Math.sin(end) * centerRadius;
  const startX = cx + Math.cos(start) * centerRadius;
  const startY = cy + Math.sin(start) * centerRadius;
  g.moveTo(cx + Math.cos(start) * outerRadius, cy + Math.sin(start) * outerRadius);
  appendCircularArc(g, cx, cy, outerRadius, start, end);
  appendCircularArc(g, endX, endY, halfWidth, end, end + Math.PI);
  appendCircularArc(g, cx, cy, innerRadius, end, start);
  appendCircularArc(g, startX, startY, halfWidth, start + Math.PI, start + Math.PI * 2);
  g.closePath().fill({ color });
}

/** Draws one continuous circular backing, never a set of former badge bodies. A complete ring is
 * one stroke; an open group is its single four-arc contour. */
function drawElevatorBadgeArc(g: Graphics, positions: readonly { x: number; y: number }[], cx: number, cy: number, fillRadius: number, borderWidth: number, fillColor: number, borderColor: number, close: boolean): void {
  if (positions.length < 2) return drawElevatorBadgeBand(g, positions, fillRadius, borderWidth, fillColor, borderColor);
  const centerRadius = Math.hypot(positions[0].x - cx, positions[0].y - cy);
  if (close) {
    if (borderWidth > 0) g.circle(cx, cy, centerRadius).stroke({ color: borderColor, width: 2 * (fillRadius + borderWidth) });
    g.circle(cx, cy, centerRadius).stroke({ color: fillColor, width: 2 * fillRadius });
    return;
  }
  const start = Math.atan2(positions[0].y - cy, positions[0].x - cx);
  let end = Math.atan2(positions.at(-1)!.y - cy, positions.at(-1)!.x - cx);
  while (end <= start) end += Math.PI * 2;
  if (borderWidth > 0) drawElevatorBadgeArcShape(g, cx, cy, centerRadius, fillRadius + borderWidth, start, end, borderColor);
  drawElevatorBadgeArcShape(g, cx, cy, centerRadius, fillRadius, start, end, fillColor);
}

/** Splits the circular sequence only at genuinely blocked gaps. The sequence is re-rooted just
 * after its first blocked gap, so a single marker-index gap yields one open arc rather than two
 * arcs with an accidental second seam at the 0°/360° coordinate seam. */
function contiguousCircleGroups(positions: readonly { x: number; y: number }[], cx: number, cy: number): { x: number; y: number }[][] {
  if (positions.length === 0) return [];
  const angles = positions.map((p) => Math.atan2(p.y - cy, p.x - cx));
  const steps = angles.map((angle, i) => {
    let step = (i === angles.length - 1 ? angles[0] : angles[i + 1]) - angle;
    while (step < 0) step += Math.PI * 2;
    return step;
  });
  const baseline = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)] ?? Infinity;
  const breaks = new Set(steps.flatMap((step, i) => step > baseline * 1.5 ? [i] : []));
  if (breaks.size === 0) return [[...positions]];
  const firstBreak = steps.findIndex((step) => step > baseline * 1.5);
  const start = (firstBreak + 1) % positions.length;
  const groups: { x: number; y: number }[][] = [[]];
  for (let offset = 0; offset < positions.length; offset++) {
    const index = (start + offset) % positions.length;
    groups.at(-1)!.push(positions[index]);
    if (offset < positions.length - 1 && breaks.has(index)) groups.push([]);
  }
  return groups;
}

/** A missing circular slot creates one angular gap much larger than the ordinary slot interval.
 * That gap is the only reason an otherwise complete ring must stay open. */
function circleHasBlockedGap(positions: readonly { x: number; y: number }[], cx: number, cy: number): boolean {
  if (positions.length < 2) return false;
  const angles = positions.map((p) => Math.atan2(p.y - cy, p.x - cx));
  const steps = angles.map((angle, i) => {
    let step = (i === angles.length - 1 ? angles[0] : angles[i + 1]) - angle;
    while (step <= 0) step += Math.PI * 2;
    return step;
  });
  // A tight first/last gap is the normal signal that a contiguous arc has reached itself; it is
  // not a marker-index obstacle. Compare only the largest interval with a lower median ordinary
  // interval, so only a genuinely widened (blocked) sector opens the backing.
  const sorted = [...steps].sort((a, b) => a - b);
  const ordinary = sorted[Math.floor((sorted.length - 1) / 2)];
  return Math.max(...steps) > ordinary * 1.5;
}

/** Whether the last and first slots are ordinary neighbours on the ring. This closes a contiguous
 * layout once its configured spacing reaches all the way around the marker, but leaves its unused
 * remainder open while it is still a real gap. */
function circularEndsAreNeighbors(positions: readonly { x: number; y: number }[], cx: number, cy: number): boolean {
  if (positions.length < 2) return false;
  const angles = positions.map((p) => Math.atan2(p.y - cy, p.x - cx));
  const step = (from: number, to: number) => {
    let value = to - from;
    while (value <= 0) value += Math.PI * 2;
    return value;
  };
  const ordinarySteps = angles.slice(1).map((angle, i) => step(angles[i], angle));
  const ordinary = [...ordinarySteps].sort((a, b) => a - b)[Math.floor(ordinarySteps.length / 2)];
  return step(angles.at(-1)!, angles[0]) <= ordinary * 1.5;
}

/** Draws the merged badge body. Unlike the old background-only treatment, this is the badge body:
 * individual circles and their gap rings are omitted by the caller. */
function drawElevatorBadgeBacking(container: Container, positions: readonly { x: number; y: number }[], cx: number, cy: number, fillRadius: number, settings: ElevatorBadgeSettings, gapColor: number, erase = false): void {
  if ((settings.backing ?? "individual") === "individual" || positions.length === 0) return;
  const g = new Graphics();
  // With `erase` the shared frame is cut out of what lies below instead of painted in the floor colour; it
  // goes on its own layer under the backing so the backing still covers its inner band.
  let gapG = g;
  if (erase && settings.gapWidth > 0) {
    gapG = new Graphics();
    gapG.blendMode = "erase";
    container.addChild(gapG);
  }
  if (settings.placement === "full_circle") {
    const groups = contiguousCircleGroups(positions, cx, cy);
    const blockedGap = circleHasBlockedGap(positions, cx, cy);
    // Even distribution always represents a complete ring. A contiguous arc closes too once its
    // last slot meets the first. The sole exception is a gap made by a marker-index plate.
    const close = !blockedGap && (settings.evenDistribution || circularEndsAreNeighbors(positions, cx, cy));
    for (const group of groups) {
      // A merged backing has one external gap/frame, not one gap ring per former badge slot.
      if (settings.gapWidth > 0) drawElevatorBadgeArc(gapG, group, cx, cy, fillRadius + settings.borderWidth + settings.gapWidth, 0, gapColor, gapColor, close);
      drawElevatorBadgeArc(g, group, cx, cy, fillRadius, settings.borderWidth, settings.fillColor, settings.borderColor, close);
    }
  } else {
    for (const group of contiguousLineGroups(positions, settings.placement, fillRadius + settings.borderWidth, settings.gap, cx, cy)) {
      // Draw the shared frame first so the backing covers its inner band, exactly like an ordinary
      // badge's gap ring, but following the combined silhouette rather than individual slots.
      if (settings.gapWidth > 0) drawElevatorBadgeBand(gapG, group, fillRadius + settings.borderWidth + settings.gapWidth, 0, gapColor, gapColor);
      drawElevatorBadgeBand(g, group, fillRadius, settings.borderWidth, settings.fillColor, settings.borderColor);
    }
  }
  container.addChild(g);
}

/** Picks one font size shared by every elevator badge across the whole render pass (round-4 GitHub
 *  issue #430 follow-up) — sized to fit the widest label among *every* elevator marker being drawn,
 *  not just one marker's own fan, so every badge in the image reads at the same size regardless of
 *  which elevator it belongs to (an elevator reaching only floor 2 must still draw as small as one
 *  reaching floor 8, e.g. `labelType: "roman"`'s `"VIII"`, since a shared badge size that changed
 *  per-elevator would look inconsistent across the maze). Starts at the baseline `radius * 1.4` and
 *  only ever scales *down* — every badge shares whatever the single worst-case label needs. */
export function fitElevatorBadgeFontSize(labels: string[], radius: number, font: LabelFont = DEFAULT_LABEL_FONT): number {
  const baseline = radius * 1.4;
  const targetWidth = radius * 1.6;
  let widest = 0;
  for (const label of labels) {
    const probe = new BitmapText({ text: label, style: { fontFamily: msdfFontFamily(font), fontSize: baseline } });
    widest = Math.max(widest, probe.width);
    probe.destroy();
  }
  if (widest <= targetWidth || widest === 0) return baseline;
  return baseline * (targetWidth / widest);
}

/** Resolves the `render` `interactive` param (a plain `boolean` or a per-marker predicate) to a
 *  concrete `boolean` for one marker — shared by `wireInteractivity` (marker click) and
 *  `drawElevatorBadges` (per-floor badge click, GitHub issue #478 follow-up). */
function resolveMarkerInteractive(
  interactive: boolean | ((marker: VerticalConnectionMarker) => boolean) | undefined,
  marker: VerticalConnectionMarker,
): boolean {
  return typeof interactive === "function" ? interactive(marker) : (interactive ?? false);
}

/** Draws every floor-number badge for one `Elevator` marker (GitHub issue #430) — a no-op unless
 *  `settings.enabled` and the marker actually carries a resolved fan (`targetFloorIndices`, only
 *  ever set for `kind === "elevator"`, see `VerticalConnectionMarker`'s own doc comment). Shared by
 *  both the marker-shape and decorative render branches — badges are an independent layer on top of
 *  either. `gapColor` is the current floor color — callers pass `elevatorMarker.gapColor`, which
 *  already mirrors it (see `VerticalMarkerStyle`'s own doc comment), so badges don't need their own
 *  copy of that convention threaded through. The label font size is `settings.textSize` (px). Draws every badge's own gap ring first,
 *  then every badge's own body — never gap-then-body-then-gap-then-body — so no badge's fill ever
 *  ends up underneath a neighboring badge's gap ring. When `navigable` and a `hitLayer` are given
 *  (GitHub issue #478 follow-up), also adds one transparent click-to-switch-floor hit circle per
 *  badge, wired to that badge's own floor. */
function drawElevatorBadges(
  container: Container,
  marker: VerticalConnectionMarker,
  cx: number,
  cy: number,
  markerRadius: number,
  settings: ElevatorBadgeSettings,
  gapColor: number,
  hitLayer?: Container,
  navigable?: boolean,
  obstacles?: readonly ElevatorBadgeObstacle[],
  erase = false,
): void {
  if (!settings.enabled || marker.kind !== "elevator" || !marker.targetFloorIndices || marker.targetFloorIndices.length === 0) return;
  // `settings.size` is the badge diameter in px (GitHub issue #701, like every `MarkerAppearance`);
  // layout works with the outer radius, border ring included.
  const fillRadius = settings.size / 2;
  const badgeRadius = fillRadius + settings.borderWidth;
  const rounded = settings.cornerStyle === "round";
  const targetFloorIndices = marker.targetFloorIndices;
  const positions = computeElevatorBadgePositions(cx, cy, markerRadius, targetFloorIndices.length, badgeRadius, settings.distance, settings.gap, settings.placement, settings.evenDistribution, obstacles, settings.startAngle);
  const labels = targetFloorIndices.map((floorIndex) => formatElevatorBadgeLabel(floorIndex, settings.labelType));
  const merged = (settings.backing ?? "individual") !== "individual";
  if (merged) {
    drawElevatorBadgeBacking(container, positions, cx, cy, fillRadius, settings, gapColor, erase);
    for (const [i, label] of labels.entries()) drawElevatorBadgeLabel(container, positions[i], label, settings.textColor, settings.textSize, settings.textFont);
  } else {
    for (const pos of positions) {
      drawElevatorBadgeGap(container, pos, fillRadius, settings.shape, rounded, settings.borderWidth, settings.gapWidth, gapColor, erase);
    }
    for (const [i, label] of labels.entries()) {
      drawElevatorBadgeBody(container, positions[i], fillRadius, settings.shape, rounded, label, settings.fillColor, settings.borderColor, settings.borderWidth, settings.textColor, settings.textSize, settings.textFont);
    }
  }
  // Click-to-switch-floor hit area per badge (GitHub issue #478 follow-up) — `computeElevatorBadgePositions`
  // returns positions in the same ascending order as `targetFloorIndices`, so `positions[i]` is the
  // badge for `targetFloorIndices[i]`. Gated by `navigable` (the marker's own `interactive` flag),
  // since an `Elevator` marker itself never navigates (its fan has no single target) — the badges are
  // the only per-floor jump target it can offer.
  if (hitLayer && navigable) {
    for (const [i, pos] of positions.entries()) {
      const targetFloorIndex = targetFloorIndices[i];
      const hit = new Graphics().circle(pos.x, pos.y, badgeRadius).fill({ color: 0, alpha: 0 });
      hit.eventMode = "static";
      hit.cursor = "pointer";
      hit.on("pointertap", () => navigateToFloor(targetFloorIndex));
      hitLayer.addChild(hit);
    }
  }
}

/** A corner badge's radius and its centre's offset from the marker's centre (both along each axis), as shares of the marker radius. */
const CORNER_BADGE_RADIUS = 0.8;
const CORNER_BADGE_OFFSET = 0.85;

/** One floor badge standing at the bottom right corner of an elevator marker, sized to the marker (`markerRadius`) instead of the
 *  configured badge size, in the look of `settings` (shape, colors, text, backing aside). For a place where the ring of badges
 *  has no room, such as a symbol of the solution walkthrough (GitHub issue #1103). Draws nothing while the badges are off. */
export function drawElevatorCornerBadge(
  container: Container, cx: number, cy: number, markerRadius: number, floorIndex: number, settings: ElevatorBadgeSettings, gapColor: number,
): void {
  if (!settings.enabled) return;
  const scaled = scaleElevatorBadges(settings, (markerRadius * CORNER_BADGE_RADIUS) / (settings.size / 2));
  const pos = { x: cx + markerRadius * CORNER_BADGE_OFFSET, y: cy + markerRadius * CORNER_BADGE_OFFSET };
  const rounded = scaled.cornerStyle === "round";
  drawElevatorBadgeGap(container, pos, scaled.size / 2, scaled.shape, rounded, scaled.borderWidth, scaled.gapWidth, gapColor);
  drawElevatorBadgeBody(
    container, pos, scaled.size / 2, scaled.shape, rounded, formatElevatorBadgeLabel(floorIndex, scaled.labelType),
    scaled.fillColor, scaled.borderColor, scaled.borderWidth, scaled.textColor, scaled.textSize, scaled.textFont,
  );
}

/** `settings` with every pixel dimension multiplied by `factor` — elevator badges follow the size
 *  adaptation of the elevator marker they belong to (GitHub issue #819). */
function scaleElevatorBadges(settings: ElevatorBadgeSettings, factor: number): ElevatorBadgeSettings {
  if (factor === 1) return settings;
  return {
    ...settings,
    size: settings.size * factor,
    borderWidth: settings.borderWidth * factor,
    gapWidth: settings.gapWidth * factor,
    textSize: settings.textSize * factor,
    distance: settings.distance * factor,
    gap: settings.gap * factor,
  };
}

/** What `VerticalConnectionRenderer.render` draws from. */
export type VerticalConnectionRenderData = Parameters<VerticalConnectionRenderer["render"]>[0];

/** Renders `VerticalPassage`/`Elevator` markers for one mode renderer (GitHub issue #347) — its own
 *  low-level primitive, alongside `WaypointsRenderer`/`TeleportRenderer`, so a future floor-aware
 *  `GenerationRenderer` can own its own instance the same way it already does for those (per
 *  `maze-web/CLAUDE.md`'s feature-renderer ownership rule — never a shared instance across
 *  renderers). Draws each marker's own gap ring / fill / border via the same
 *  `radius + borderWidth + gapWidth` outer-alignment convention every other marker in this codebase
 *  uses (`WaypointsRenderer`, teleport markers, one-way indicators), then an optional direction
 *  arrow on top pointing at the other floor this connection leads to (`marker.direction`,
 *  screen-up/down — there's no geometric "up/down" in a single 2D floor image, so the arrow always
 *  points straight up or down on screen regardless of the marker's own shape/rotation). `filled`
 *  distinguishes a two-way `VerticalPassage`/`Elevator` (`filled: true`, ordinary marker look) from a
 *  one-way `VerticalPassage`'s two ends (`filled: false` on both, same ordinary fill/border as a
 *  two-way marker — GitHub issue #693 removed the old accent-tint distinction) — see the `oneWay`
 *  branch further down for the wall-tick indicator those two ends draw on their own direction arrow
 *  instead, and `VerticalConnectionMarker`'s own doc comment for the `arrowFilled` field that tells
 *  the two ends apart. */
export class VerticalConnectionRenderer {
  private readonly g: Graphics;
  /** Interactive hit-area `Graphics` (`wireInteractivity`) and elevator floor-number badges
   *  (`drawElevatorBadges`, its own `gapGraphics`/`g`/`text` children) must live in an actual
   *  `Container`, not on `this.g` (a `Graphics` instance) — PixiJS v8 deprecates `addChild` on
   *  non-`Container` objects and disallows it in a future major version (GitHub issue #432). Two
   *  separate sibling layers above `this.g` (badges must draw on top of every marker, hit-areas on
   *  top of everything so they never miss a click), both cleared/rebuilt every `render()` call the
   *  same way `this.g` itself is. */
  private readonly badgeLayer: Container;
  private readonly hitLayer: Container;

  /** With `eraseGaps`: every marker's gap ring is cut out of what lies below (a layer under `g`, so no ring cuts a
   *  neighbouring marker's fill) instead of being painted in the gap colour. The parent must be an isolated group. */
  private readonly gapG: Graphics | null;
  private readonly eraseGaps: boolean;

  constructor(container: Container, eraseGaps = false) {
    this.eraseGaps = eraseGaps;
    if (eraseGaps) {
      this.gapG = new Graphics();
      this.gapG.blendMode = "erase";
      container.addChild(this.gapG);
    } else {
      this.gapG = null;
    }
    this.g = new Graphics();
    container.addChild(this.g);
    this.badgeLayer = new Container();
    container.addChild(this.badgeLayer);
    this.hitLayer = new Container();
    container.addChild(this.hitLayer);
  }

  /** `interactive` (GitHub issue #337 follow-up) wires click-to-switch-floor on every marker whose
   *  own `targetFloorIndex` resolved (a `VerticalPassage` always has exactly one target floor; an
   *  `Elevator`'s fan does not, so its marker itself never gets `targetFloorIndex` and stays
   *  non-interactive regardless of this flag — see `VerticalConnectionMarker`'s own doc comment).
   *  For an `Elevator` the same flag instead makes each of its per-floor number badges
   *  (`drawElevatorBadges`) a click-to-switch-floor target (GitHub issue #478 follow-up) — the badges
   *  are the only unambiguous per-floor jump target an elevator can offer. One listener per marker /
   *  per badge `Graphics`, not a shared hit-test the way `TeleportRenderer.wireGroupInteractivity`
   *  needs (a handful of markers per floor at most — no bucket-search justified here). */
  render(data: {
    markers: VerticalConnectionMarker[];
    style: VerticalConnectionStyle;
    /** Per-marker click-to-switch-floor gate — a plain `boolean` applies to every marker alike
     *  (e.g. `GenerationRenderer`'s always-on read-only canvas); a predicate lets a tool-driven
     *  canvas (`PostEditRenderer`, `PresetConnectionsRenderer`) withhold navigation while the
     *  active tool needs the same click for something else (e.g. the reset tool, or the one-way
     *  vertical-passage tool's own direction-cycle click on a one-way marker, `marker.filled ===
     *  false`) — see GitHub issue #341's follow-up. */
    interactive?: boolean | ((marker: VerticalConnectionMarker) => boolean);
    /** Marker size adaptation (GitHub issue #819) — scales each marker's radius by its cell's factor. */
    scaler?: MarkerScaler;
    /** Regions elevator floor badges keep clear of (GitHub issue #964) — the marker-index plates
     *  drawn on top of the markers, whose footprint would otherwise hide a badge. */
    badgeObstacles?: readonly ElevatorBadgeObstacle[];
  }): void {
    const scaler = data.scaler ?? NO_MARKER_SCALING;
    this.g.clear();
    this.gapG?.clear();
    this.g.removeChildren().forEach((c) => c.destroy());
    this.badgeLayer.removeChildren().forEach((c) => c.destroy());
    this.hitLayer.removeChildren().forEach((c) => c.destroy());

    const decorative = data.style.style === "decorative";

    for (const marker of data.markers) {
      if (decorative) {
        this.renderDecorativeMarker(marker, data.style, data.interactive, scaler, data.badgeObstacles);
        continue;
      }

      const settings =
        marker.kind === "elevator" ? data.style.elevatorMarker : marker.filled ? data.style.twoWayPassageMarker : data.style.oneWayPassageMarker;
      const [arrowColor, arrowSizeFraction, arrowStyle, arrowCornerStyle] =
        marker.kind === "elevator"
          ? [data.style.elevatorArrowColor, data.style.elevatorArrowSize, data.style.elevatorArrowStyle, data.style.elevatorArrowCornerStyle] as const
          : marker.filled
            ? [data.style.twoWayArrowColor, data.style.twoWayArrowSize, data.style.twoWayArrowStyle, data.style.twoWayArrowCornerStyle] as const
            : [data.style.oneWayArrowColor, data.style.oneWayArrowSize, data.style.oneWayArrowStyle, data.style.oneWayArrowCornerStyle] as const;
      // The whole marker scales (GitHub issue #819): fill radius, border, gap ring, arrow strokes
      // and elevator badges alike.
      const factor = scaler.factorAt(marker.pos, settings.sizeAdaptation) * (marker.scale ?? 1);
      const radius = (settings.size / 2) * factor;
      const cx = marker.pos[0];
      const cy = marker.pos[1];
      const rounded = settings.cornerStyle === "round";
      const borderWidth = (settings.borderWidth ?? 0) * factor;
      const gapWidth = (settings.gapWidth ?? 0) * factor;

      // A one-way `VerticalPassage`'s two ends (`filled: false`) now draw the ordinary marker look —
      // same fill/border on both ends, no accent tint (GitHub issue #693 replaced the old
      // accent-color fill/border distinction with a wall-tick indicator on the direction arrow
      // itself, see `drawOneWayWallTick` below).
      const oneWay = marker.kind === "vertical_passage" && !marker.filled;
      const fillColor = settings.fillColor;
      const borderColor = settings.borderColor ?? settings.fillColor;

      // Single true outward offset of the fill path (`radius`) by `borderWidth + gapWidth` — see
      // `drawMarkerUnderlay`'s own doc comment (GitHub issue #552 ninth follow-up). The marker's own
      // border below covers the ring's inner `borderWidth`-wide band, leaving only the outer
      // `gapWidth`-wide band visible.
      if (gapWidth > 0) {
        drawMarkerUnderlay(this.gapG ?? this.g, settings.shape, cx, cy, radius, rounded, borderWidth + gapWidth, settings.gapColor, borderWidth);
      }
      drawMarkerWithBorder(this.g, settings.shape, cx, cy, radius, rounded, fillColor, borderColor, borderWidth);

      if (marker.direction) {
        // `"both"` (Elevator fan reaching floors on both sides of the active one, GitHub issue
        // #337/#347 design follow-up) draws one arrow each way instead of picking a side.
        const dys = marker.direction === "both" ? [-1, 1] : [marker.direction === "up" ? -1 : 1];
        // "both" draws one up-arrow and one down-arrow (GitHub issue #337 follow-up) — each arrow's
        // own tip/base isn't centered on its own origin (see `patternMidpointOffset`), so two
        // opposite-facing arrows sharing the marker center would overlap. Spreading the pair along
        // the axis each pattern reads best on keeps both fully visible without one overlapping the
        // other: `chevron`/`triangle` spread vertically (stacked one above the other, each still
        // pointing its own up/down — matches how these two patterns used to be positioned before
        // the pattern dispatch existed, restored in GitHub issue #347's seventh follow-up after the
        // sixth follow-up briefly moved `triangle` to a sideways spread) while `arrow` spreads
        // sideways, since a vertical spread would shorten how far apart the shaft/head of two
        // abutting up/down arrows read (GitHub issue #347 fourth follow-up). `originOffset` is
        // fixed to the marker's own `radius`, not `arrowSize` — otherwise shrinking `arrowSize` (the
        // arrow-size slider) would also shrink the gap between the two arrows, making them converge
        // on the marker center instead of shrinking in place (GitHub issue #347 third follow-up
        // regression). `oy` also compensates each pattern's own tip/base midpoint offset so both
        // arrows' visual centers land on the same row/column as each other, not just as `cy`/`cx`.
        const arrowSize = radius * arrowSizeFraction;
        // `originOffset` multiplier tightened `0.55` -> `0.4` (GitHub issue #347 fifth follow-up:
        // "move the elevator's two arrows a bit closer together"), then widened again to `0.5` for
        // `chevron` alone (GitHub issue #347 sixth follow-up: "spread the elevator's two chevrons a
        // bit further apart vertically") — still fixed to `radius`, not `arrowSize`, per the
        // regression fix above.
        const originOffset = dys.length > 1
          ? radius * (arrowStyle === "sign" ? 0.5 : arrowStyle === "chevron" ? 0.5 : 0.4)
          : 0;
        const vertical = dys.length > 1 && arrowStyle !== "arrow";
        // A vertically-stacked `triangle` pair draws each triangle at `0.75` of the ordinary
        // `arrowSize` (GitHub issue #347 seventh follow-up) — the two triangles read as too large
        // stacked at full size; single triangles and every other pattern/pair combination are
        // unaffected.
        const pairArrowSizeFraction = dys.length > 1 && (arrowStyle === "triangle" || arrowStyle === "sign") ? 0.75 : 1;
        const pairArrowSize = arrowSize * pairArrowSizeFraction;
        // A single chevron gets a stronger pull toward its tip than a pair (`arrowMidpointFraction`).
        const midpointFraction = arrowMidpointFraction(arrowStyle, dys.length > 1);
        const midpointOffset = midpointFraction * pairArrowSize;
        const thickness = arrowThickness(arrowSizeFraction) * factor;
        // One-way marker only: centers the arrow+wall-tick *pair* on the marker, instead of
        // leaving the arrow alone centered and the tick sitting off to one side of that (GitHub
        // issue #693, centering follow-up) — mirrors `toolGlyphs.ts`'s own glyph copy of this same
        // centering math. The pair's own extent along the arrow axis runs between its two
        // outermost points: the tick's own far edge on one side (past the tip for the arrival end,
        // past the base for the departure end), and whichever of the arrow's own visual tip
        // (`patternVisualTipFraction` — NOT the nominal `+1`: `triangle`'s `roundPoly` corner
        // rounding cuts its sharp tip back along the axis by a non-negligible amount, see that
        // function's own doc comment) or base (`patternBaseFraction`) ends up furthest from the
        // tick on the other side — for the arrival end the tick sits past the tip, so the arrow's
        // own base (the nearer, not the further, point) is the other extreme; for the departure
        // end the tick sits past the base, so the arrow's own (visual) tip is the other extreme.
        // Shifting `oy` by half that extent's own offset from `0` centers the pair instead of the
        // arrow alone. Only applies for a single (non-paired) one-way arrow — the same condition
        // the tick itself is drawn under below.
        const oneWayTickCentering = oneWay && arrowStyle !== "sign" && dys.length === 1
          ? oneWayTickCenteringFraction(arrowStyle, marker.arrowFilled)
          : 0;
        for (const [i, dy] of dys.entries()) {
          const side = i === 0 ? -1 : 1;
          const ox = cx + (vertical ? 0 : side * originOffset);
          const signPairCentering = arrowStyle === "sign" && dys.length > 1 ? pairArrowSize * 0.5 : 0;
          const oy = cy - dy * midpointOffset - dy * oneWayTickCentering * pairArrowSize + (vertical ? side * originOffset : 0) + signPairCentering;
          // Both ends of a one-way passage draw a solid arrow (GitHub issue #347 fourth follow-up
          // redesign) — the old outline-only arrival arrow is redundant with the fill/border
          // distinction that redesign introduced, since replaced by the wall-tick indicator below
          // (GitHub issue #693).
          if (arrowStyle === "sign") {
            drawDirectionSign(this.g, ox, oy, dy, pairArrowSize, arrowColor, arrowCornerStyle, thickness);
          } else {
            drawArrowFilled(this.g, arrowStyle, ox, oy, 0, dy, pairArrowSize, arrowColor, arrowCornerStyle, thickness);
          }
          // One-way wall tick (GitHub issue #693): departure end (`arrowFilled: true`) ticks near
          // the arrow's own tail, arrival end near its tip — see `drawOneWayWallTick`'s own doc
          // comment. Never drawn for `"sign"` (a plain +/- glyph has no directional axis a
          // perpendicular tick could read against) or for the elevator's "both" pair (no single
          // departure/arrival end to place it on).
          if (oneWay && arrowStyle !== "sign" && dys.length === 1) {
            drawOneWayWallTick(this.g, ox, oy, 0, dy, pairArrowSize, !marker.arrowFilled, arrowColor, thickness);
          }
        }
      }

      this.wireInteractivity(marker, data.interactive, cx, cy, radius + borderWidth + gapWidth);
      drawElevatorBadges(this.badgeLayer, marker, cx, cy, radius, scaleElevatorBadges(data.style.elevatorBadges, factor), data.style.elevatorMarker.gapColor, this.hitLayer, resolveMarkerInteractive(data.interactive, marker), data.badgeObstacles, this.eraseGaps);
    }
  }

  /** Wires the same click-to-switch-floor hit area both the marker-shape and decorative branches of
   *  `render` need (GitHub issue #428 factored this out of the marker-shape branch's own inline copy)
   *  — see `render`'s own `interactive` param doc comment for the gating rules. */
  private wireInteractivity(
    marker: VerticalConnectionMarker,
    interactive: boolean | ((marker: VerticalConnectionMarker) => boolean) | undefined,
    cx: number,
    cy: number,
    hitRadius: number,
  ): void {
    const markerInteractive = resolveMarkerInteractive(interactive, marker);
    if (!markerInteractive || marker.targetFloorIndex === undefined) return;
    const targetFloorIndex = marker.targetFloorIndex;
    const hit = new Graphics().circle(cx, cy, hitRadius).fill({ color: 0, alpha: 0 });
    hit.eventMode = "static";
    hit.cursor = "pointer";
    hit.on("pointertap", () => navigateToFloor(targetFloorIndex));
    this.hitLayer.addChild(hit);
  }

  /** Renders one marker in the "decorative" style (GitHub issue #428) — a line-only pictogram
   *  (`drawStairsIcon`/`drawElevatorIcon`) instead of the marker-shape branch's filled shape, using
   *  `decorativeStairsTwoWay`/`decorativeStairsOneWay`/`decorativeElevator`'s own `lineColor`/
   *  `lineWidth`/`size` fields (no fill/border/gap/shape concept for a stroke-only icon). Only a
   *  `VerticalPassage` draws a direction arrow (`drawStairsArrow`) — a two-way passage draws it in
   *  `decorativeStairsArrowColor`; a one-way passage draws it in `decorativeStairsOneWayArrowColor`
   *  (its own size, `decorativeStairsOneWayArrowSize`) at both ends, crossed-out at the arrival
   *  (`arrowFilled: false`) end and tail-ticked at the departure (`arrowFilled: true`) end (GitHub
   *  issue #693, decorative follow-up — both ends mark the same physical wall, mirroring the
   *  abstract marker style's own departure/arrival wall-tick pair). `Elevator` never draws an
   *  arrow, decorative or not (see `VerticalConnectionStyle`'s own doc comment). The icon is drawn
   *  at the marker's exact `pos`, matching the marker-shape branch. */
  private renderDecorativeMarker(
    marker: VerticalConnectionMarker,
    style: VerticalConnectionStyle,
    interactive: boolean | ((marker: VerticalConnectionMarker) => boolean) | undefined,
    scaler: MarkerScaler,
    badgeObstacles?: readonly ElevatorBadgeObstacle[],
  ): void {
    const lineStyle =
      marker.kind === "elevator" ? style.decorativeElevator : marker.filled ? style.decorativeStairsTwoWay : style.decorativeStairsOneWay;
    const factor = scaler.factorAt(marker.pos, lineStyle.sizeAdaptation) * (marker.scale ?? 1);
    const radius = (lineStyle.size / 2) * factor;
    const lineWidth = lineStyle.lineWidth * factor;
    const cx = marker.pos[0];
    const cy = marker.pos[1];

    if (marker.kind === "elevator") {
      drawElevatorIcon(this.g, cx, cy, radius, lineWidth, lineStyle.lineColor);
      this.wireInteractivity(marker, interactive, cx, cy, radius);
      drawElevatorBadges(this.badgeLayer, marker, cx, cy, radius, scaleElevatorBadges(style.elevatorBadges, factor), style.elevatorMarker.gapColor, this.hitLayer, resolveMarkerInteractive(interactive, marker), badgeObstacles, this.eraseGaps);
      return;
    }

    drawStairsIcon(this.g, cx, cy, radius, lineWidth, lineStyle.lineColor);

    if (marker.direction) {
      const oneWay = !marker.filled;
      const arrowColor = oneWay ? style.decorativeStairsOneWayArrowColor : style.decorativeStairsArrowColor;
      const arrowSize = oneWay ? style.decorativeStairsOneWayArrowSize : style.decorativeStairsArrowSize;
      const crossedOut = oneWay && !marker.arrowFilled;
      const tailTick = oneWay && marker.arrowFilled;
      // `marker.direction` is the floor this marker's own connection leads to (GitHub issue #428
      // third follow-up) — same up/down reasoning `render`'s own marker-shape branch already applies
      // (`dys`, above): `"up"` points the arrowhead at the diagonal's own "up" end, `"down"` at its
      // "down" end. `"both"` never reaches a `VerticalPassage` marker (only `Elevator`, which draws
      // no decorative arrow at all — see this method's own doc comment), so it's not handled here.
      const pointsUp = marker.direction === "up";
      drawStairsArrow(this.g, cx, cy, radius, arrowSize, arrowColor, lineWidth, crossedOut, tailTick, pointsUp);
    }

    this.wireInteractivity(marker, interactive, cx, cy, radius);
  }

  destroy(): void {
    this.gapG?.destroy();
    this.g.destroy();
    this.badgeLayer.destroy({ children: true });
    this.hitLayer.destroy({ children: true });
  }
}

/** Visible footprint radius (fill + border + gap) of one vertical-connection marker under
 *  `style` — the marker layout's slot size (GitHub issue #735). Decorative pictograms use half their
 *  line-icon `size`. */
export function verticalMarkerFootprint(style: VerticalConnectionStyle, m: VerticalConnectionMarker): number {
  if (style.style === "decorative") {
    const d = m.kind === "elevator" ? style.decorativeElevator : m.filled ? style.decorativeStairsTwoWay : style.decorativeStairsOneWay;
    return d.size / 2;
  }
  const ms = m.kind === "elevator" ? style.elevatorMarker : m.filled ? style.twoWayPassageMarker : style.oneWayPassageMarker;
  return ms.size / 2 + (ms.borderWidth ?? 0) + (ms.gapWidth ?? 0);
}

/** The gap ring part of `verticalMarkerFootprint` (a decorative pictogram has none). */
export function verticalMarkerGap(style: VerticalConnectionStyle, m: VerticalConnectionMarker): number {
  if (style.style === "decorative") return 0;
  const ms = m.kind === "elevator" ? style.elevatorMarker : m.filled ? style.twoWayPassageMarker : style.oneWayPassageMarker;
  return ms.gapWidth ?? 0;
}
