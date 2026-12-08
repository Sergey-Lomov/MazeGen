import { Container } from "pixi.js";
import type { FieldConfig } from "../../fieldConfig";
import { GridRenderer } from "../renderers/GridRenderer";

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
    // `GridRenderer` puts its first lines on whole screen pixels itself, so the origin is applied as it is.
    this.container.position.set(origin.x, origin.y);
    this.grid.render({ viewport: { x: x + origin.x * scale, y: y + origin.y * scale, w, h, scale }, color }, cfg);
  }

  destroy(): void {
    this.grid.destroy();
    this.container.destroy({ children: true });
  }
}
