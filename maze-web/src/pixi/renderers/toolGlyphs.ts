import { Application, Graphics } from "pixi.js";
import type { PresetConnectionTool } from "../../domain/fieldEditUtils";
import type { PostEditTool } from "../../store/postEditTypes";
import type { MarkerShape, CornerStyle } from "../../domain/renderers/types";
import { borderCompensatedRadius, drawMarkerShape, drawMarkerUnderlay } from "../../domain/renderers/markerShapes";
import { GEN_SOURCE_COLOR } from "./GenSourceRenderer";
import { CROSS_ARM, CROSS_WIDTH } from "./crossMarker";
import { drawOneWayTriangle, drawOneWayChevron, drawOneWayArrow } from "./wallUtils";
import { drawOneWayWallTick } from "./VerticalConnectionRenderer";
import { arrowThickness, oneWayTickCenteringFraction, patternMidpointOffset } from "../../domain/renderers/verticalConnectionGeometry";
import { DEFAULT_MAZE_RENDER_STYLE } from "../../domain/defaultMazeRenderStyle";
import { TILE_SIZE } from "../../domain/constants";
import { canvas } from "../../domain/colorTokens";
import { base, hexToNumber } from "../../styles/palette";

/** Live-rendered pictograms for the preset-connection AND post-edit tool buttons (GitHub issue #456).
 *
 *  These are NOT hand-drawn SVGs. Each glyph is drawn with the exact same Pixi primitives and the
 *  exact same `DEFAULT_MAZE_RENDER_STYLE` values the canvas uses for that element — same marker
 *  shape/size/corner-rounding, same gap-ring formula (`radius + borderWidth + gapWidth`), same
 *  one-way indicator pattern, same wall stroke width/cap. So a wall icon is the wall as it will be
 *  drawn, a teleport icon is the teleport marker as it will be drawn, etc. If the render style
 *  changes, the icons change with it.
 *
 *  Rendered once into offscreen `<canvas>` bitmaps through a single shared, throwaway Pixi
 *  `Application` (no shared ticker, one `render()` call, graphics destroyed immediately), then
 *  cached module-wide keyed by tool. `ToolGlyph` blits the cached bitmap into its own 2D canvas.
 *
 *  Key space: every `PresetConnectionTool`, plus post-edit-only `"delete"` (trash can — remove any
 *  object in a cell) and `"post_edit_reset"` (counter-clockwise circular arrow — revert post-edit
 *  changes back to the generated state). Preset's own `"reset"` (undecided-edge grey stub) and
 *  post-edit's `reset` tool have different meanings, so post-edit maps its `reset` tool to the
 *  synthetic `"post_edit_reset"` key, not to `"reset"`. */

const BOX = TILE_SIZE; // 40 — one tessellation cell; every element sizes off TILE_SIZE already
const C = BOX / 2;
// Pixi renders the offscreen canvas at this device-pixel ratio, exactly like the live canvas does
// (Pixi's own default `resolution`). Clamped so a low-DPR screen still gets a crisp button-sized
// glyph and a high-DPR screen doesn't allocate an oversized texture.
const RESOLUTION = Math.min(3, Math.max(2, Math.round(typeof window !== "undefined" ? window.devicePixelRatio || 2 : 2)));

const S = DEFAULT_MAZE_RENDER_STYLE;

// Button face is the canvas floor fill (`.tool-icon-face` in global.css matches
// `canvas.floor.default`), so every gap ring / one-way gap / lock knockout uses the floor color
// exactly as it does on the field — the gap then reads as a true hole in the marker.
const GAP = canvas.floor.default;

type GlyphFn = (g: Graphics) => void;

// ─── Wall-family ───────────────────────────────────────────────────────────

// A vertical wall segment centered in the box, drawn with the exact wall stroke style
// (`WALL_THICKNESS`, round cap/join) the field uses. Reaches close to the top/bottom edges so it
// reads as a real wall, but is NOT edge-to-edge.
const WALL_LEN = BOX * 0.82;

function wallStroke(g: Graphics, color: number, halfLen: number): void {
  g.moveTo(C, C - halfLen).lineTo(C, C + halfLen).stroke({
    color,
    width: S.wall.width,
    cap: S.wall.cap,
    join: S.wall.join,
  });
}

const wall: GlyphFn = (g) => wallStroke(g, S.wall.color, WALL_LEN / 2);

const reset: GlyphFn = (g) => wallStroke(g, canvas.wall.undecided, WALL_LEN / 2);

// Passage — a wide break between two very short wall stubs (the exposed ends of the neighbouring
// cells' walls), plus a grey double-headed arrow running horizontally through the gap so the icon
// reads unmistakably as "a way through".
const passage: GlyphFn = (g) => {
  const outer = WALL_LEN / 2; // stub outer ends align with the wall glyph's ends
  const gapHalf = BOX * 0.33; // wide break — only short wall stubs left top and bottom
  g.moveTo(C, C - outer).lineTo(C, C - gapHalf).stroke({ color: S.wall.color, width: S.wall.width, cap: S.wall.cap, join: S.wall.join });
  g.moveTo(C, C + gapHalf).lineTo(C, C + outer).stroke({ color: S.wall.color, width: S.wall.width, cap: S.wall.cap, join: S.wall.join });

  const arrowColor = canvas.wall.undecided; // muted grey
  const half = BOX * 0.28; // arrow reaches from -half to +half through the center
  const head = BOX * 0.09;
  g.moveTo(C - half, C).lineTo(C + half, C).stroke({ color: arrowColor, width: S.wall.width, cap: "round", join: "round" });
  g.moveTo(C - half + head, C - head).lineTo(C - half, C).lineTo(C - half + head, C + head)
    .stroke({ color: arrowColor, width: S.wall.width, cap: "round", join: "round" });
  g.moveTo(C + half - head, C - head).lineTo(C + half, C).lineTo(C + half - head, C + head)
    .stroke({ color: arrowColor, width: S.wall.width, cap: "round", join: "round" });
};

// One-way — the wall segment with the one-way indicator on top, gap and all, drawn by the same
// primitive `WallRenderer.drawOneWayIndicator` dispatches to.
const one_way: GlyphFn = (g) => {
  wallStroke(g, S.wall.color, WALL_LEN / 2);
  const ow = S.oneWay;
  const style = {
    color: ow.color,
    gapColor: GAP,
    gapWidth: ow.gapWidth,
    size: ow.size,
    thickness: ow.thickness,
    join: ow.join,
    cap: ow.cap,
  };
  if (ow.pattern === "chevron") drawOneWayChevron(g, C, C, 1, 0, style);
  else if (ow.pattern === "arrow") drawOneWayArrow(g, C, C, 1, 0, style);
  else drawOneWayTriangle(g, C, C, 1, 0, style);
};

// ─── Marker-family (a single canvas marker, centered) ───────────────────────

type MarkerLike = {
  shape: MarkerShape;
  cornerStyle: CornerStyle;
  fillColor: number;
  borderColor?: number;
  borderWidth: number;
  gapWidth: number;
  gapColor: number;
  size: number; // px (GitHub issue #681)
};

/** The exact gap-ring → fill → outer-aligned-border sequence `WaypointsRenderer` /
 *  `VerticalConnectionRenderer` / `TeleportRenderer` all use. */
function drawMarker(g: Graphics, m: MarkerLike, opts?: { fillOverride?: number; borderOverride?: number }): void {
  const rounded = m.cornerStyle === "round";
  // Fill radius shrunk so the outer contour (fill + border) matches a circle's, like
  // `drawMarkerWithBorder` (GitHub issue #683).
  const r = borderCompensatedRadius(m.shape, m.size / 2, m.borderWidth, rounded);
  const fill = opts?.fillOverride ?? m.fillColor;
  const border = opts?.borderOverride ?? m.borderColor ?? m.fillColor;
  // Single true outward offset of the fill path (`r`) by `borderWidth + gapWidth` (GitHub issue
  // #552 ninth follow-up) — see `WaypointsRenderer`'s own gap ring for the full rationale.
  if (m.gapWidth > 0) {
    drawMarkerUnderlay(g, m.shape, C, C, r, rounded, m.borderWidth + m.gapWidth, GAP, 0); // `r` is already border-compensated
  }
  drawMarkerShape(g, m.shape, C, C, r, rounded);
  g.fill(fill);
  if (m.borderWidth > 0) {
    drawMarkerShape(g, m.shape, C, C, r, rounded);
    g.stroke({ color: border, width: m.borderWidth, alignment: 0 });
  }
}

const set_start: GlyphFn = (g) => drawMarker(g, S.startMarker);
const set_finish: GlyphFn = (g) => drawMarker(g, S.finishMarker);

// Teleport — the diamond edge marker: filled for two-way, outline (floor-colored fill) for one-way,
// mirroring `TeleportRenderer`.
const teleportMarker: MarkerLike = {
  shape: S.teleport.shape,
  cornerStyle: S.teleport.cornerStyle,
  fillColor: S.teleport.edgeColor,
  borderColor: S.teleport.edgeBorderColor,
  borderWidth: S.teleport.borderWidth,
  gapWidth: S.teleport.edgeGapWidth,
  gapColor: S.teleport.floorColor,
  size: S.teleport.size,
};

const teleport_two_way: GlyphFn = (g) => drawMarker(g, teleportMarker);
const teleport_one_way: GlyphFn = (g) => drawMarker(g, teleportMarker, { fillOverride: GAP });

// Vertical passage / elevator — the marker + its direction arrow(s), same as
// `VerticalConnectionRenderer.render`. `"both"` = up+down arrow pair (elevator), `"up"` = single
// up arrow (two-way passage icon), `"down"` = single down arrow (one-way passage, the "to" end).

type ArrowDir = "both" | "up" | "down";

function drawVerticalArrows(
  g: Graphics,
  markerRadius: number,
  arrowColor: number,
  arrowSizeFraction: number,
  dir: ArrowDir,
  // One-way wall tick (GitHub issue #693) — drawn only for the one-way passage glyph, near the
  // arrow's tip (`atTip: true`, the "to"/arrival end this glyph shows) or tail.
  wallTickAtTip?: boolean,
): void {
  // Mirrors `VerticalConnectionRenderer`'s triangle-pattern branch (the default arrow style).
  const both = dir === "both";
  const dys = both ? [-1, 1] : [dir === "up" ? -1 : 1];
  const arrowSize = markerRadius * arrowSizeFraction;
  const originOffset = both ? markerRadius * 0.4 : 0;
  const pairFraction = both ? 0.75 : 1;
  const pairArrowSize = arrowSize * pairFraction;
  const midpointFraction = patternMidpointOffset("triangle");
  const midpointOffset = midpointFraction * pairArrowSize;
  // One-way glyph only: recenters the triangle+tick *pair* in the button, instead of leaving the
  // triangle alone centered and the tick sitting off to one side of that (GitHub issue #693,
  // centering follow-up) — the same `oneWayTickCenteringFraction` `VerticalConnectionRenderer.render`
  // uses; `wallTickAtTip: true` is the arrival end (`arrowFilled: false`).
  const pairCenterFraction = wallTickAtTip === undefined ? 0 : oneWayTickCenteringFraction("triangle", !wallTickAtTip);
  dys.forEach((dy, i) => {
    const side = i === 0 ? -1 : 1;
    const oy = C - dy * midpointOffset - dy * pairCenterFraction * pairArrowSize + (both ? side * originOffset : 0);
    drawOneWayTriangle(g, C, oy, 0, dy, {
      color: arrowColor,
      size: pairArrowSize / 0.4875, // `drawArrowPattern` rescales by `patternTipFraction` (0.4875 for triangle, GitHub issue #681 third follow-up)
      join: "round",
      cap: "round",
    });
    if (wallTickAtTip !== undefined) {
      drawOneWayWallTick(g, C, oy, 0, dy, pairArrowSize, wallTickAtTip, arrowColor, arrowThickness(arrowSizeFraction));
    }
  });
}

const vpTwoWay: MarkerLike = { ...S.verticalConnections.twoWayPassageMarker, cornerStyle: S.verticalConnections.twoWayPassageMarker.cornerStyle };
const vpOneWay: MarkerLike = { ...S.verticalConnections.oneWayPassageMarker };
const elevatorMarker: MarkerLike = { ...S.verticalConnections.elevatorMarker };

const vertical_passage_two_way: GlyphFn = (g) => {
  drawMarker(g, vpTwoWay);
  drawVerticalArrows(g, vpTwoWay.size / 2, S.verticalConnections.twoWayArrowColor, S.verticalConnections.twoWayArrowSize, "up");
};

const vertical_passage_one_way: GlyphFn = (g) => {
  // The "to" / arrival end, exactly as `VerticalConnectionRenderer` draws it (`arrowFilled: false`):
  // the ordinary marker fill/border (GitHub issue #693 removed the old accent-color distinction),
  // arrow pointing down (into this floor), with the wall tick near the arrow's tip.
  drawMarker(g, vpOneWay);
  drawVerticalArrows(g, vpOneWay.size / 2, S.verticalConnections.oneWayArrowColor, S.verticalConnections.oneWayArrowSize, "down", true);
};

const elevator: GlyphFn = (g) => {
  drawMarker(g, elevatorMarker);
  drawVerticalArrows(g, elevatorMarker.size / 2, S.verticalConnections.elevatorArrowColor, S.verticalConnections.elevatorArrowSize, "both");
};

// ─── Lock-family — copied from `LockRenderer.drawLockIcon` ───────────────────

function drawLock(g: Graphics, type: "in" | "out" | "both", k = 1): void {
  const cx = C;
  const cy = C;
  const bw = TILE_SIZE * 0.46 * k;
  const bh = TILE_SIZE * 0.36 * k;
  const arcR = bw * 0.3;
  const totalH = arcR + bh;
  const bodyTop = cy - totalH / 2 + arcR;
  const bodyCy = bodyTop + bh / 2;

  g.roundRect(cx - bw / 2, bodyTop, bw, bh, bw * 0.12).fill(canvas.lock.default);
  g.setStrokeStyle({ width: bw * 0.14, color: canvas.lock.default, cap: "round" as const });
  g.moveTo(cx - arcR, bodyTop);
  g.arc(cx, bodyTop, arcR, Math.PI, 0);
  g.stroke();

  if (type !== "both") {
    const s = bw * 0.28;
    const h = (s * Math.sqrt(3)) / 2;
    const offset = bw * 0.11;
    if (type === "out") {
      g.poly([cx - offset, bodyCy - s / 2, cx - offset, bodyCy + s / 2, cx - offset - h, bodyCy]).fill(GAP);
      g.poly([cx + offset, bodyCy - s / 2, cx + offset, bodyCy + s / 2, cx + offset + h, bodyCy]).fill(GAP);
    } else {
      g.poly([cx - offset - h, bodyCy - s / 2, cx - offset - h, bodyCy + s / 2, cx - offset, bodyCy]).fill(GAP);
      g.poly([cx + offset + h, bodyCy - s / 2, cx + offset + h, bodyCy + s / 2, cx + offset, bodyCy]).fill(GAP);
    }
  }
}

const lock_in: GlyphFn = (g) => drawLock(g, "in");
const lock_out: GlyphFn = (g) => drawLock(g, "out");
const full_lock: GlyphFn = (g) => drawLock(g, "both");

// ─── Gen source — a plain blue cross, same shape `GenSourceRenderer` draws (and same as the
//     coordinate-origin cross, only a different color). Color imported so it can't drift.

const gen_source: GlyphFn = (g) => {
  g.moveTo(C - CROSS_ARM, C).lineTo(C + CROSS_ARM, C)
    .moveTo(C, C - CROSS_ARM).lineTo(C, C + CROSS_ARM)
    .stroke({ color: GEN_SOURCE_COLOR, width: CROSS_WIDTH, cap: "round" });
};

// ─── Manage split nodes — three strokes forming a triangle, each overshooting its vertices ──

const manage_split_nodes: GlyphFn = (g) => {
  const r = TILE_SIZE * 0.3;
  const over = r * 0.4;
  const raw = [0, 1, 2].map((i) => {
    const a = -Math.PI / 2 + (i / 3) * Math.PI * 2;
    return [Math.cos(a) * r, Math.sin(a) * r] as const;
  });
  // Center on the vertices' bounding box, not their centroid — an upward-pointing triangle sits
  // visually low otherwise (two vertices along the bottom edge).
  const ys = raw.map((p) => p[1]);
  const cyOffset = (Math.min(...ys) + Math.max(...ys)) / 2;
  const pts = raw.map(([x, y]) => [C + x, C + y - cyOffset] as const);
  const slotColors = canvas.node.splitSlots;
  for (let i = 0; i < 3; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 3];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    g.moveTo(a[0] - ux * over, a[1] - uy * over)
      .lineTo(b[0] + ux * over, b[1] + uy * over)
      .stroke({ color: slotColors[i % slotColors.length], width: 4, cap: "round" });
  }
};

// ─── Settings — a filled gear in the wall color, its hub knocked out with the floor fill ──────

const settings: GlyphFn = (g) => {
  const teeth = 8;
  const outer = TILE_SIZE * 0.32;
  const inner = TILE_SIZE * 0.24;
  const hole = TILE_SIZE * 0.1;
  // Each tooth spans half of its angular period; corner points alternate between the rim radii.
  const points: number[] = [];
  for (let i = 0; i < teeth; i++) {
    const period = (Math.PI * 2) / teeth;
    const a0 = i * period - period / 4;
    for (const [a, r] of [[a0, inner], [a0 + period * 0.1, outer], [a0 + period * 0.4, outer], [a0 + period * 0.5, inner]] as const) {
      points.push(C + Math.cos(a) * r, C + Math.sin(a) * r);
    }
  }
  g.poly(points).fill(S.wall.color);
  g.circle(C, C, hole).fill(GAP);
};

// ─── Move — four arrows pointing out from the center, in the wall color ─────────────────────

const move: GlyphFn = (g) => {
  const arm = TILE_SIZE * 0.32;
  const head = TILE_SIZE * 0.1;
  const width = 3;
  g.moveTo(C - arm, C).lineTo(C + arm, C).moveTo(C, C - arm).lineTo(C, C + arm);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const tipX = C + dx * arm;
    const tipY = C + dy * arm;
    // Arrowhead wings run back from the tip at 45 degrees on both sides of the shaft.
    g.moveTo(tipX - dx * head - dy * head, tipY - dy * head - dx * head)
      .lineTo(tipX, tipY)
      .lineTo(tipX - dx * head + dy * head, tipY - dy * head + dx * head);
  }
  g.stroke({ color: S.wall.color, width, cap: "round", join: "round" });
};

// ─── Trash can — a FILLED silhouette in the danger hue ─────────────────────
//
// Simple solid silhouette, matching the other filled glyphs (lock, split-slot triangles): a
// handle tab on top, a lid slab overhanging the can only slightly, and a filled tapered can
// body with a rounded base. No rib slots. Used for the preset "clear" tool and the post-edit
// "delete" tool (both mean "remove whatever object is in this cell").

const trashCan: GlyphFn = (g) => {
  const color = hexToNumber(base.error);

  const topHalf = TILE_SIZE * 0.23;
  const botHalf = TILE_SIZE * 0.17;
  const lidHalf = topHalf + TILE_SIZE * 0.03; // small overhang past the can rim

  const handleHalf = TILE_SIZE * 0.1;
  const handleH = TILE_SIZE * 0.07;
  const handleTop = C - TILE_SIZE * 0.3;

  const lidY = handleTop + handleH;
  const lidH = TILE_SIZE * 0.09;

  const bodyTop = lidY + lidH + TILE_SIZE * 0.03;
  const bodyBot = C + TILE_SIZE * 0.3;
  const rBase = TILE_SIZE * 0.05;

  // Handle tab
  g.roundRect(C - handleHalf, handleTop, handleHalf * 2, handleH + lidH * 0.5, TILE_SIZE * 0.02).fill(color);
  // Lid slab
  g.roundRect(C - lidHalf, lidY, lidHalf * 2, lidH, TILE_SIZE * 0.03).fill(color);
  // Can body — filled tapered shape with a rounded base
  g.moveTo(C - topHalf, bodyTop)
    .lineTo(C - botHalf, bodyBot - rBase)
    .quadraticCurveTo(C - botHalf, bodyBot, C - botHalf + rBase, bodyBot)
    .lineTo(C + botHalf - rBase, bodyBot)
    .quadraticCurveTo(C + botHalf, bodyBot, C + botHalf, bodyBot - rBase)
    .lineTo(C + topHalf, bodyTop)
    .closePath()
    .fill(color);
};

const clear: GlyphFn = trashCan;
const del: GlyphFn = trashCan;

// ─── Post-edit "reset" — the same counter-clockwise circular arrow the split-node dialog uses
//     for its "rotate connections" control (lucide-react `RotateCcw`), meaning "rewind to the
//     generated state". Different from the preset "reset" tool (grey undecided-edge stub).
//
// Reproduces lucide's `RotateCcw` path in its native 24-unit viewBox, then scales into the box:
//   <path d="M3 12a9 9 0 1 0 3-6.7L3 8" /> <path d="M3 3v5h5" />
// i.e. a ~330deg circle (r=9 about center 12,12) whose free end curves up-left to (3,8), plus an
// arrowhead bracket at (3,3)-(3,8)-(8,8).

const post_edit_reset: GlyphFn = (g) => {
  const color = hexToNumber(base.error);
  // lucide draws at strokeWidth 2 in a 24 unit box; keep that ratio after scaling to the glyph.
  const SCALE = (TILE_SIZE * 0.648) / 24;
  const w = 2 * SCALE * 1.15;
  // lucide's 24-box is centered on (12,12); map (lx,ly) -> glyph space around C.
  const P = (lx: number, ly: number): [number, number] => [C + (lx - 12) * SCALE, C + (ly - 12) * SCALE];

  const cx = 12, cy = 12, r = 9;
  // Circle arc: start at (3,12) (angle 180deg), sweep clockwise in lucide's y-down space almost
  // all the way round to where the "L3 8" tail begins near the top-left. Endpoint of the `a`
  // command is (3 + 3, 12 - 6.7) = (6, 5.3); then a straight line to (3, 8). Drawn as a polyline
  // of samples so it is one continuous stroked path with the tail (no native CCW-arc primitive
  // that also joins the tail seamlessly).
  const startA = Math.PI;                 // (3,12) relative to center
  const endA = Math.atan2(5.3 - cy, 6 - cx); // (6, 5.3) relative to center; already < 0
  const steps = 48;
  const [sx, sy] = P(cx + r * Math.cos(startA), cy + r * Math.sin(startA));
  g.moveTo(sx, sy);
  for (let i = 1; i <= steps; i++) {
    const a = startA + (endA - startA) * (i / steps);
    const [x, y] = P(cx + r * Math.cos(a), cy + r * Math.sin(a));
    g.lineTo(x, y);
  }
  // Tail: L3 8
  const [tx, ty] = P(3, 8);
  g.lineTo(tx, ty);
  g.stroke({ color, width: w, cap: "round", join: "round" });

  // Arrowhead bracket: M3 3 v5 h5  -> (3,3)-(3,8)-(8,8)
  const [h1x, h1y] = P(3, 3);
  const [h2x, h2y] = P(3, 8);
  const [h3x, h3y] = P(8, 8);
  g.moveTo(h1x, h1y).lineTo(h2x, h2y).lineTo(h3x, h3y).stroke({ color, width: w, cap: "round", join: "round" });
};

// ─── Scenario map tools (GitHub issue #1158) ────────────────────────────────

/** Start and finish markers without the floor-colored gap ring: on a scenario card the ring would show as a halo. */
const scenario_start: GlyphFn = (g) => drawMarker(g, { ...S.startMarker, gapWidth: 0 });
const scenario_finish: GlyphFn = (g) => drawMarker(g, { ...S.finishMarker, gapWidth: 0 });

/** An event sign: six rays from the center (three lines through it). */
function drawAsterisk(g: Graphics, radius: number, color: number): void {
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 3;
    const dx = Math.cos(a) * radius;
    const dy = Math.sin(a) * radius;
    g.moveTo(C - dx, C - dy).lineTo(C + dx, C + dy).stroke({ color, width: S.wall.width, cap: "round", join: "round" });
  }
}

const EVENT_COLOR = 0x6366f1;
const EVENT_RADIUS = BOX * 0.12;
/** The sign sits across a wall: the wall is cut under it so the sign stays readable. */
const SIGN_KNOCKOUT_RADIUS = BOX * 0.23;

/** A node event: the asterisk in a cell (a square). */
const scenario_node_event: GlyphFn = (g) => {
  const side = BOX * 0.58;
  g.roundRect(C - side / 2, C - side / 2, side, side, S.wall.width).stroke({ color: S.wall.color, width: S.wall.width, join: S.wall.join });
  drawAsterisk(g, EVENT_RADIUS, EVENT_COLOR);
};

/** The scenario in general (the "Place scenario element" tool, GitHub issue #1176): a script page with lines of text and an event sign. */
const scenario_element: GlyphFn = (g) => {
  const style = { color: S.wall.color, width: S.wall.width, cap: S.wall.cap, join: S.wall.join } as const;
  const u = BOX / 40;
  g.roundRect(8 * u, 7 * u, 24 * u, 27 * u, 3 * u).stroke({ ...style, cap: undefined });
  for (const [y, to] of [[14, 21], [20, 19], [26, 21]]) g.moveTo(13 * u, y * u).lineTo(to * u, y * u).stroke(style);
  const sign = { color: EVENT_COLOR, width: S.wall.width, cap: "round", join: "round" } as const;
  const cx = 27 * u;
  const cy = 21 * u;
  // The sign breaks the frame where it crosses it, so the blue stays readable on the light stroke.
  g.circle(cx, cy, 6.5 * u).fill(GAP);
  g.rect(27 * u, 13 * u, 8 * u, 16 * u).fill(GAP);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 3;
    const dx = Math.cos(a) * 4 * u;
    const dy = Math.sin(a) * 4 * u;
    g.moveTo(cx - dx, cy - dy).lineTo(cx + dx, cy + dy).stroke(sign);
  }
};

/** A passage event: the asterisk across a wall. */
const scenario_passage_event: GlyphFn = (g) => {
  wallStroke(g, S.wall.color, WALL_LEN / 2);
  g.circle(C, C, SIGN_KNOCKOUT_RADIUS).fill(GAP);
  drawAsterisk(g, EVENT_RADIUS, EVENT_COLOR);
};

/** A passage condition: the lock across a wall. */
const scenario_passage_condition: GlyphFn = (g) => {
  wallStroke(g, S.wall.color, WALL_LEN / 2);
  g.circle(C, C, SIGN_KNOCKOUT_RADIUS).fill(GAP);
  drawLock(g, "both", 0.62);
};

/** The route constraint tool: a diagonal line ending in a filled triangular head, as the route constraints are drawn on the map, in the tool stroke style. */
const scenario_route_constraint: GlyphFn = (g) => {
  const half = BOX * 0.36; // line reaches from -half to +half along the diagonal
  const headLen = BOX * 0.2;
  const headHalfWidth = BOX * 0.1;
  const k = Math.SQRT1_2; // unit diagonal (right, up)
  const dx = k;
  const dy = -k;
  const nx = k; // unit normal to the diagonal
  const ny = k;
  const tipX = C + half * dx;
  const tipY = C + half * dy;
  const baseX = tipX - headLen * dx;
  const baseY = tipY - headLen * dy;
  const style = { color: S.wall.color, width: S.wall.width, cap: S.wall.cap, join: S.wall.join } as const;
  g.moveTo(C - half * dx, C - half * dy).lineTo(baseX, baseY).stroke(style);
  g.poly([tipX, tipY, baseX + nx * headHalfWidth, baseY + ny * headHalfWidth, baseX - nx * headHalfWidth, baseY - ny * headHalfWidth]).fill(S.wall.color);
  g.poly([tipX, tipY, baseX + nx * headHalfWidth, baseY + ny * headHalfWidth, baseX - nx * headHalfWidth, baseY - ny * headHalfWidth]).stroke(style);
};

export type ScenarioGlyphKey = "scenario_start" | "scenario_finish" | "scenario_node_event" | "scenario_passage_event" | "scenario_passage_condition" | "scenario_route_constraint";

/** Tool key -> pictogram draw function. `Partial` because a few union members are drawn from a
 *  synthetic key instead (post-edit `reset` -> `post_edit_reset`); `toolGlyphs.test.ts` asserts
 *  every real tool still resolves to an entry so a newly added tool can't ship a blank button. */
export const GLYPHS: Partial<Record<PresetConnectionTool | PostEditTool | "post_edit_reset" | ScenarioGlyphKey, GlyphFn>> = {
  scenario_start,
  scenario_finish,
  scenario_node_event,
  scenario_passage_event,
  scenario_passage_condition,
  scenario_route_constraint,
  wall,
  passage,
  reset,
  one_way,
  teleport_two_way,
  teleport_one_way,
  vertical_passage_two_way,
  vertical_passage_one_way,
  elevator,
  set_start,
  set_finish,
  place_scenario: scenario_element,
  manage_split_nodes,
  lock_in,
  lock_out,
  full_lock,
  gen_source,
  clear,
  delete: del,
  move,
  settings,
  post_edit_reset,
};

export type ToolGlyphKey = keyof typeof GLYPHS;

// ─── Offscreen render + module cache ───────────────────────────────────────

let cache: Map<ToolGlyphKey, HTMLCanvasElement> | null = null;
let inFlight: Promise<Map<ToolGlyphKey, HTMLCanvasElement>> | null = null;

export const TOOL_GLYPH_BOX = BOX;

async function build(): Promise<Map<ToolGlyphKey, HTMLCanvasElement>> {
  const app = new Application();
  // Same rendering path the live canvas uses: a real Pixi `Application` at device-pixel
  // `resolution`, one `render()` per glyph straight into `app.canvas` (a fixed BOX*BOX CSS-px
  // surface, physically BOX*RESOLUTION px). No `RenderTexture` + `extract` round-trip — that
  // double-rasterised the glyph and is what made the buttons look pixelated (GitHub issue #456).
  await app.init({
    width: BOX,
    height: BOX,
    resolution: RESOLUTION,
    autoDensity: false,
    backgroundAlpha: 0,
    antialias: true,
    autoStart: false,
    sharedTicker: false,
  });

  const out = new Map<ToolGlyphKey, HTMLCanvasElement>();
  const px = BOX * RESOLUTION;
  try {
    for (const [tool, fn] of Object.entries(GLYPHS) as [ToolGlyphKey, GlyphFn][]) {
      const g = new Graphics();
      app.stage.addChild(g);
      fn(g);

      app.render();

      const own = document.createElement("canvas");
      own.width = px;
      own.height = px;
      own.getContext("2d")!.drawImage(app.canvas, 0, 0, px, px);
      out.set(tool, own);

      app.stage.removeChild(g);
      g.destroy();
    }
  } finally {
    app.destroy({ removeView: true }, { children: true });
  }
  return out;
}

export function getToolGlyphs(): Promise<Map<ToolGlyphKey, HTMLCanvasElement>> {
  if (cache) return Promise.resolve(cache);
  if (!inFlight) {
    inFlight = build().then(
      (m) => {
        cache = m;
        inFlight = null;
        return m;
      },
      (err) => {
        // Drop the rejected promise so a later call can retry (e.g. transient WebGL context loss)
        // instead of every consumer getting the same permanently-failed promise forever.
        inFlight = null;
        throw err;
      },
    );
  }
  return inFlight;
}
