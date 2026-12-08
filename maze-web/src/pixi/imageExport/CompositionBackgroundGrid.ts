import { Container } from "pixi.js";
import type { FieldConfig } from "../../fieldConfig";
import { cellBounds } from "../../domain/tessellationGeometry";
import { GridRenderer } from "../renderers/GridRenderer";

/** A line of `GridRenderer` is a stroke one world unit wide, so on screen it is `scale` pixels wide. It is sharp when its edges are on whole
 *  pixels. This moves the world coordinate `world` of such a line (under `screen = world * scale + offset`) to the nearest place where its
 *  left edge is a whole pixel; the other lines of the lattice follow when the cell is a whole number of pixels wide. */
export function snapStrokeToPixelEdge(world: number, offset: number, scale: number): number {
  const centre = world * scale + offset;
  const snapped = Math.round(centre - scale / 2) + scale / 2;
  return (snapped - offset) / scale;
}

/** The lattice of a grid element (GitHub issue #1104, `Specs/composition.md`): the render mode's own grid, drawn by the same
 *  `GridRenderer` and in the mode's grid color, with the lattice at the element's offset. It is part of the picture, so it shows
 *  whether or not a composition panel is open. */
export class CompositionBackgroundGrid {
  private readonly container = new Container();
  private readonly grid: GridRenderer;

  constructor(parent: Container) {
    parent.addChild(this.container);
    this.grid = new GridRenderer(this.container, "composition background grid");
    this.container.visible = false;
  }

  /** Draws the lattice at `origin` over the viewport `x`, `y`, `w`, `h`, `scale` (the main canvas's), or hides it with `color` null.
   *  The layer is moved to the origin, so the viewport the renderer sees is shifted the other way, as the maze areas' is. */
  render(viewport: { x: number; y: number; w: number; h: number; scale: number } | null, origin: { x: number; y: number }, color: number | null, cfg: FieldConfig): void {
    this.container.visible = viewport !== null && color !== null;
    if (!viewport || color === null) return;
    const { x, y, w, h, scale } = viewport;
    // The lattice's first lines (the box of cell (0, 0)) are put on whole pixels, so the grid is not left between them.
    const corner = cellBounds([[0, 0]], cfg);
    const placed = {
      x: snapStrokeToPixelEdge(origin.x + corner.minX, x, scale) - corner.minX,
      y: snapStrokeToPixelEdge(origin.y + corner.minY, y, scale) - corner.minY,
    };
    this.container.position.set(placed.x, placed.y);
    this.grid.render({ viewport: { x: x + placed.x * scale, y: y + placed.y * scale, w, h, scale }, color }, cfg);
  }

  destroy(): void {
    this.grid.destroy();
    this.container.destroy({ children: true });
  }
}
