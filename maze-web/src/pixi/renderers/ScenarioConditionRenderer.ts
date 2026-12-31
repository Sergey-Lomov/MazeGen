import { Container, Graphics } from "pixi.js";
import type { ScenarioConditionSettings } from "../../store/imageExportTypes";
import type { ScenarioConditionDrawable } from "../imageExport/scenarioConditionData";
import { makeCenteredLabel } from "./msdfFont";
import { offsetPolygonPath } from "../../domain/renderers/markerShapes";
import { drawTextPlate } from "./textPlate";
import { PICTOGRAM_VIEWBOX, pictogramSvg } from "./scenarioPictogramSvg";

/** The wall a condition stands on, drawn like the maze's walls. */
export interface ScenarioConditionWallStyle {
  color: number;
  width: number;
  cap: "round" | "square";
  join: "round" | "miter";
  /** Whether a plate stands on a wall of its own (walls renderer); false where the passage has no wall (corridors), so only a plate is drawn. Doors always draw their wall. */
  plateWall: boolean;
}

export interface ScenarioConditionRenderData {
  drawables: ScenarioConditionDrawable[];
  style: ScenarioConditionSettings;
  wall: ScenarioConditionWallStyle;
  /** The gap ring around a plate and its arrows is drawn in the floor color (a cut-out instead with `eraseGaps`). */
  floorColor: number;
}

type Rect = { x: number; y: number; w: number; h: number; r: number };

/** A door's padlock of body width `lock`, upright, around (`cx`, `cy`): the body, a keyhole, the shackle as a polyline (round corners: a semicircle,
 *  else a square arch) stroked `shackleWidth` wide, and the halo that separates it from the wall under it: the body grown by `margin` plus the shackle stroked `haloWidth` wide,
 *  so the clearance is the same all round. */
export function doorPadlock(cx: number, cy: number, lock: number, round: boolean): {
  body: Rect; haloBody: Rect; haloWidth: number; keyhole: { y: number; r: number }; shackle: [number, number][]; shackleWidth: number;
} {
  const bodyTop = cy - 0.175 * lock;
  const body: Rect = { x: cx - lock / 2, y: bodyTop, w: lock, h: 0.8 * lock, r: round ? 0.2 * lock : 0 };
  const half = 0.25 * lock;
  const rise = 0.2 * lock;
  const shackle: [number, number][] = [[cx - half, bodyTop], [cx - half, bodyTop - rise]];
  if (round) {
    for (let i = 1; i < 12; i++) {
      const angle = Math.PI + (Math.PI * i) / 12;
      shackle.push([cx + half * Math.cos(angle), bodyTop - rise + half * Math.sin(angle)]);
    }
  } else shackle.push([cx - half, bodyTop - rise - half], [cx + half, bodyTop - rise - half]);
  shackle.push([cx + half, bodyTop - rise], [cx + half, bodyTop]);
  const shackleWidth = 0.16 * lock;
  const margin = Math.max(1.5, 0.12 * lock);
  const haloBody: Rect = { x: body.x - margin, y: body.y - margin, w: body.w + 2 * margin, h: body.h + 2 * margin, r: body.r + margin };
  return { body, haloBody, haloWidth: shackleWidth + 2 * margin, keyhole: { y: body.y + body.h / 2, r: 0.09 * lock }, shackle, shackleWidth };
}

/** How far (px) a door's symbol of `size` reaches from the door's center in any direction (a circle around it): the padlock with its halo, half a bar or an opening, a leaf's full length. */
export function doorReach(style: "lock" | "gap" | "swing" | "tick", size: number): number {
  if (style === "lock") return 0.8 * size + Math.max(1.5, 0.12 * size);
  return style === "swing" ? size : size / 2;
}

/** The leaf's opening angle of a swinging door, from the wall's line. */
const SWING_ANGLE = (68 * Math.PI) / 180;

/** The strokes of a door's wall and symbol (all in the door's color and the wall's width): "lock" and "tick" keep the whole wall (the tick is a bar of `size` across its middle;
 *  the padlock is drawn apart, see `doorPadlock`), "gap" and "swing" break the wall by an opening of `size` around `center`, "swing" adding the leaf standing open at 68 degrees
 *  from the wall, hinged at the opening's first end. The wall is `side` (a corridor's cross line), so the symbol follows its direction. */
export function doorGeometry(
  side: readonly (readonly [number, number])[], center: readonly [number, number], style: "lock" | "gap" | "swing" | "tick", size: number,
): { lines: [number, number][][] } {
  const first = side[0];
  const last = side[side.length - 1];
  const length = Math.hypot(last[0] - first[0], last[1] - first[1]);
  const u: [number, number] = length > 1e-9 ? [(last[0] - first[0]) / length, (last[1] - first[1]) / length] : [1, 0];
  const n: [number, number] = [-u[1], u[0]];
  const at = (offsetAlong: number, offsetAcross = 0): [number, number] => [center[0] + u[0] * offsetAlong + n[0] * offsetAcross, center[1] + u[1] * offsetAlong + n[1] * offsetAcross];
  const whole = side.map((p): [number, number] => [p[0], p[1]]);
  if (style === "lock") return { lines: [whole] };
  if (style === "tick") return { lines: [whole, [at(0, -size / 2), at(0, size / 2)]] };
  // An opening wider than the wall leaves no stub.
  const half = size / 2;
  const reach = length / 2;
  const lines: [number, number][][] = [];
  if (half < reach) lines.push([[first[0], first[1]], at(-half)], [at(half), [last[0], last[1]]]);
  if (style === "swing") lines.push([at(-half), at(-half + Math.cos(SWING_ANGLE) * size, Math.sin(SWING_ANGLE) * size)]);
  return { lines };
}

/** "Scenario" > "Passage conditions" layer (GitHub issue #1173): the wall across each conditioned passage with its plate of icons, operators and values on it,
 *  or, for a door, the wall in the variable's color with a padlock of the same color on its middle. Drawn above the walls and under the event markers. */
export class ScenarioConditionRenderer {
  private readonly layer: Container;
  private readonly walls = new Graphics();

  /** With `eraseGaps` the gap rings are cut out of what lies below instead of painted in the floor color (the parent must be an isolated group). */
  constructor(container: Container, private readonly eraseGaps = false) {
    this.layer = new Container();
    container.addChild(this.layer);
  }

  clear(): void {
    this.layer.removeChildren().forEach((child) => { if (child !== this.walls) child.destroy({ children: true }); });
    this.walls.clear();
  }

  render(data: ScenarioConditionRenderData): void {
    this.clear();
    if (data.drawables.length === 0) return;
    this.layer.addChild(this.walls);
    // The gap rings of every plate and arrow lie under all the plates, so no ring cuts a neighbor's body.
    const rings = new Container();
    this.layer.addChild(rings);
    const overlays = new Container();
    const { style, wall } = data;
    const addRing = (ring: Graphics) => {
      if (this.eraseGaps) ring.blendMode = "erase";
      rings.addChild(ring);
    };
    for (const drawable of data.drawables) {
      if (drawable.door) {
        const { color, style: doorStyle, size } = drawable.door;
        const [cx, cy] = drawable.center;
        const strokeLine = (points: readonly (readonly [number, number])[]) => {
          this.walls.moveTo(points[0][0], points[0][1]);
          for (const point of points.slice(1)) this.walls.lineTo(point[0], point[1]);
          this.walls.stroke({ width: style.doorThickness, color, cap: wall.cap, join: wall.join });
        };
        const geometry = doorGeometry(drawable.side, drawable.center, doorStyle, size);
        for (const line of geometry.lines) strokeLine(line);
        if (doorStyle !== "lock") continue;
        // The padlock sits over the wall's middle, upright whatever the wall's direction; a floor-colored (or cut-out) halo separates it from the wall.
        const padlock = doorPadlock(cx, cy, size, wall.join === "round");
        const { haloBody } = padlock;
        const halo = new Graphics().roundRect(haloBody.x, haloBody.y, haloBody.w, haloBody.h, haloBody.r).fill(data.floorColor);
        halo.moveTo(...padlock.shackle[0]);
        for (const point of padlock.shackle.slice(1)) halo.lineTo(point[0], point[1]);
        halo.stroke({ width: padlock.haloWidth, color: data.floorColor, cap: "butt", join: wall.join });
        addRing(halo);
        const glyph = new Graphics();
        glyph.roundRect(padlock.body.x, padlock.body.y, padlock.body.w, padlock.body.h, padlock.body.r).fill(color);
        glyph.circle(cx, padlock.keyhole.y, padlock.keyhole.r).fill(data.floorColor);
        glyph.moveTo(...padlock.shackle[0]);
        for (const point of padlock.shackle.slice(1)) glyph.lineTo(point[0], point[1]);
        glyph.stroke({ width: padlock.shackleWidth, color, cap: "butt", join: wall.join });
        overlays.addChild(glyph);
        continue;
      }
      if (wall.plateWall) {
        this.walls.moveTo(drawable.side[0][0], drawable.side[0][1]);
        for (const point of drawable.side.slice(1)) this.walls.lineTo(point[0], point[1]);
        this.walls.stroke({ width: wall.width, color: wall.color, cap: wall.cap, join: wall.join });
      }
      const [cx, cy] = drawable.center;
      // The plate and its arrows are one body: the gap ring grows around the plate's border and around the arrows, under everything, so it never cuts the plate or an arrow.
      const gap = style.backgroundShape === "none" ? 0 : Math.max(0, style.gap);
      const size = { width: drawable.width, height: drawable.height };
      if (gap > 0) {
        const silhouette = drawTextPlate({ ...style, ...size, fillColor: data.floorColor, borderColor: data.floorColor }, { x: cx, y: cy }, data.floorColor);
        if (silhouette) addRing(silhouette);
        for (const triangle of drawable.arrows) addRing(new Graphics().poly(offsetPolygonPath(triangle.flat(), gap, 4, "miter")).fill(data.floorColor));
      }
      // The arrows grow out of the plate's frame with their bases buried in it, so the plate goes over them.
      for (const arrow of drawable.arrows) overlays.addChild(new Graphics().poly(arrow.flat()).fill(style.arrowColor));
      const plate = drawTextPlate({ ...style, ...size, gap: 0 }, { x: cx, y: cy }, data.floorColor);
      if (plate) overlays.addChild(plate);
      for (const piece of drawable.pieces) {
        if (piece.kind === "text") {
          const glyphs = makeCenteredLabel(piece.text, style.textFont, style.textSize, piece.color);
          glyphs.x = cx + piece.x;
          glyphs.y = cy + piece.y;
          overlays.addChild(glyphs);
          continue;
        }
        const svg = pictogramSvg(piece.pictogram, piece.color, piece.filled, piece.strokeWidth);
        if (svg === null) {
          // No icon: a question mark stands in for the variable.
          const mark = makeCenteredLabel("?", style.textFont, style.textSize, piece.color);
          mark.x = cx + piece.x;
          mark.y = cy + piece.y;
          overlays.addChild(mark);
          continue;
        }
        const icon = new Graphics().svg(svg);
        const scale = piece.size / PICTOGRAM_VIEWBOX;
        icon.scale.set(scale);
        icon.position.set(cx + piece.x - piece.size / 2, cy + piece.y - piece.size / 2);
        overlays.addChild(icon);
      }
    }
    this.layer.addChild(overlays);
  }

  destroy(): void {
    this.clear();
    this.walls.destroy();
    this.layer.destroy({ children: true });
  }
}
