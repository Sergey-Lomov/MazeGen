import { Container, Graphics } from "pixi.js";
import type { MarkerShape } from "../../domain/renderers/types";
import { borderCompensatedRadius, drawMarkerBorderRing, drawMarkerShape, drawMarkerWithBorder } from "../../domain/renderers/markerShapes";

/** The drawing surface of a renderer whose shapes have gaps: separation rings around markers, connectors and indicators.
 *
 *  A gap is not a shape in the floor colour. With `erase` it is cut out of whatever the renderer drew before it (`blendMode: "erase"`), so
 *  what lies below the maze (the floor, or a picture behind it) shows through. A blend mode belongs to a whole `Graphics`, so the surface
 *  keeps ink and gaps on separate layers and starts a new layer whenever the kind changes; the layers stay in drawing order. The cut reaches
 *  everything drawn into the same isolated group, so the parent must be one (the ink group of `VectorByWallsRenderer`).
 *
 *  Without `erase` there is a single layer and `gap()` returns it: the caller's own gap colour paints the gap, as it always did. */
export class GapGraphics {
  private readonly root = new Container();
  private layers: { g: Graphics; gap: boolean }[] = [];

  constructor(container: Container, private readonly erase: boolean) {
    container.addChild(this.root);
    this.add(false);
  }

  private add(gap: boolean): Graphics {
    const g = new Graphics();
    if (gap) g.blendMode = "erase";
    this.root.addChild(g);
    this.layers.push({ g, gap });
    return g;
  }

  /** The layer to draw ink (and, without `erase`, gaps) into: the one drawn last unless a gap layer follows it. */
  ink(): Graphics {
    const last = this.layers[this.layers.length - 1];
    return last.gap ? this.add(false) : last.g;
  }

  /** The layer to draw a gap into: its shapes are cut out of everything drawn before. */
  gap(): Graphics {
    if (!this.erase) return this.ink();
    const last = this.layers[this.layers.length - 1];
    return last.gap ? last.g : this.add(true);
  }

  /** Whether gaps are cut out: the colour a caller passes for a gap is then ignored. */
  get erases(): boolean {
    return this.erase;
  }

  /** Empties every layer and drops all but the first, so the next draw starts on a clean surface. */
  clear(): void {
    const [first, ...rest] = this.layers;
    first.g.clear();
    for (const layer of rest) layer.g.destroy();
    this.layers = [first];
  }

  /** The first layer: without `erase` the only one. */
  get first(): Graphics {
    return this.layers[0].g;
  }

  destroy(): void {
    for (const layer of this.layers) layer.g.destroy({ children: true });
    this.root.destroy({ children: true });
    this.layers = [];
  }
}

/** A marker with an empty look: the border ring around a fill that shows what lies below. With `erase` the fill is cut out; without, it is
 *  painted in `emptyColor` (the floor colour), exactly as `drawMarkerWithBorder` does. */
export function drawEmptyMarker(
  surface: GapGraphics, shape: MarkerShape, cx: number, cy: number, r: number, rounded: boolean, emptyColor: number, borderColor: number, borderWidth: number,
): void {
  if (!surface.erases) {
    drawMarkerWithBorder(surface.ink(), shape, cx, cy, r, rounded, emptyColor, borderColor, borderWidth);
    return;
  }
  const cut = surface.gap();
  drawMarkerShape(cut, shape, cx, cy, borderCompensatedRadius(shape, r, borderWidth, rounded), rounded);
  cut.fill(0xffffff);
  drawMarkerBorderRing(surface.ink(), shape, cx, cy, r, rounded, borderColor, borderWidth);
}
