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
}

export interface ScenarioConditionRenderData {
  drawables: ScenarioConditionDrawable[];
  style: ScenarioConditionSettings;
  wall: ScenarioConditionWallStyle;
  /** The gap ring around a plate and its arrows is drawn in the floor color (a cut-out instead with `eraseGaps`). */
  floorColor: number;
}

/** "Scenario" > "Passage conditions" layer (GitHub issue #1173): the wall across each conditioned passage with its plate of icons, operators and values on it,
 *  or, for a door, the wall in the variable's color with a notch in the middle. Drawn above the walls and under the event markers. */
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
        const { color, tick } = drawable.door;
        this.walls.moveTo(drawable.side[0][0], drawable.side[0][1]);
        for (const point of drawable.side.slice(1)) this.walls.lineTo(point[0], point[1]);
        this.walls.stroke({ width: wall.width, color, cap: wall.cap, join: wall.join });
        // The tick crosses the wall at its middle, perpendicular to it.
        const [cx, cy] = drawable.center;
        const [px, py] = [-drawable.along[1] * tick / 2, drawable.along[0] * tick / 2];
        this.walls.moveTo(cx - px, cy - py);
        this.walls.lineTo(cx + px, cy + py);
        this.walls.stroke({ width: wall.width, color, cap: "butt", join: wall.join });
        continue;
      }
      this.walls.moveTo(drawable.side[0][0], drawable.side[0][1]);
      for (const point of drawable.side.slice(1)) this.walls.lineTo(point[0], point[1]);
      this.walls.stroke({ width: wall.width, color: wall.color, cap: wall.cap, join: wall.join });
      const [cx, cy] = drawable.center;
      // The plate and its arrows are one body: the gap ring grows around the plate's border and around the arrows, under everything, so it never cuts the plate or an arrow.
      const gap = style.backgroundShape === "none" ? 0 : Math.max(0, style.gap);
      const size = { width: drawable.width, height: drawable.height };
      if (gap > 0) {
        const silhouette = drawTextPlate({ ...style, ...size, fillColor: data.floorColor, borderColor: data.floorColor }, { x: cx, y: cy }, data.floorColor);
        if (silhouette) addRing(silhouette);
        for (const triangle of drawable.arrows) addRing(new Graphics().poly(offsetPolygonPath(triangle.flat(), gap, 4, "miter")).fill(data.floorColor));
      }
      const plate = drawTextPlate({ ...style, ...size, gap: 0 }, { x: cx, y: cy }, data.floorColor);
      if (plate) overlays.addChild(plate);
      for (const triangle of drawable.arrows) overlays.addChild(new Graphics().poly(triangle.flat()).fill(style.arrowColor));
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
