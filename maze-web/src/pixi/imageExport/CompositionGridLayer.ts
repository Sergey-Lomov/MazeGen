import { Container, Graphics } from "pixi.js";
import { tracePath } from "../../domain/geometry/pathRenderer";
import type { PathCommand } from "../../wasm/mazeService";

/** A viewport transform: world to screen is `screen = world * scale + x` (and `y`). */
export interface GridViewport {
  x: number;
  y: number;
  scale: number;
}

/** The centre of the screen pixel that `screenCoord` falls in. A one pixel line centred on a pixel boundary covers half of two
 *  pixels and blurs; centred on a pixel centre it fills one pixel exactly. */
export function pixelCentre(screenCoord: number): number {
  return Math.floor(screenCoord) + 0.5;
}

const SAME = 1e-6;

/** An edge with its straight vertical or horizontal run put on pixel centres, `origin` being the layer position (an edge is in
 *  the layer's own coordinates). Any other edge (a diagonal, a curve) cannot sit on pixel centres and is left as it is. */
export function snapEdgeToPixels(edge: readonly PathCommand[], origin: { x: number; y: number }, viewport: GridViewport): PathCommand[] {
  const points: [number, number][] = [];
  for (const command of edge) {
    if (command.op === "arc_to") return [...edge];
    points.push(command.to);
  }
  if (points.length < 2) return [...edge];
  const vertical = points.every((p) => Math.abs(p[0] - points[0][0]) < SAME);
  const horizontal = points.every((p) => Math.abs(p[1] - points[0][1]) < SAME);
  if (!vertical && !horizontal) return [...edge];
  const snap = (local: number, o: number, v: number) => (pixelCentre((local + o) * viewport.scale + v) - v) / viewport.scale - o;
  return edge.map((command) => {
    if (command.op === "arc_to") return command;
    const [x, y] = command.to;
    return { ...command, to: [vertical ? snap(x, origin.x, viewport.x) : x, horizontal ? snap(y, origin.y, viewport.y) : y] as [number, number] };
  });
}

/** The composition grid's lines (GitHub issue #1104). The layer's position and the strokes are reachable only through `place` and
 *  `stroke`, which always put straight vertical and horizontal lines on screen pixel centres, so no caller can leave the grid
 *  on a blurring fractional position. */
export class CompositionGridLayer {
  private readonly g = new Graphics();
  private origin = { x: 0, y: 0 };
  private viewport: GridViewport = { x: 0, y: 0, scale: 1 };

  constructor(private readonly color: number) {}

  addTo(parent: Container): void {
    parent.addChild(this.g);
  }

  clear(): void {
    this.g.clear();
  }

  /** Puts the lattice origin at `origin` (world units) under the viewport the lines are drawn for. */
  place(origin: { x: number; y: number }, viewport: GridViewport): { x: number; y: number } {
    this.origin = origin;
    this.viewport = viewport;
    this.g.position.set(origin.x, origin.y);
    return origin;
  }

  /** Strokes the edges (in the lattice's own coordinates) as a one screen pixel hairline: a world-width stroke of that size straddles
   *  two pixel rows by its position and blurs, a pixel line on a pixel centre does not. */
  stroke(edges: readonly (readonly PathCommand[])[], maxChordAngle: number): void {
    for (const edge of edges) tracePath(this.g, snapEdgeToPixels(edge, this.origin, this.viewport), undefined, maxChordAngle);
    this.g.stroke({ width: 1, pixelLine: true, color: this.color, alpha: 0.35 });
  }

  /** Marks snap targets (in the lattice's own coordinates) with small dots of a fixed screen size. */
  dots(points: readonly { x: number; y: number }[], radiusPx: number): void {
    if (points.length === 0) return;
    for (const p of points) this.g.circle(p.x, p.y, radiusPx / this.viewport.scale);
    this.g.fill({ color: this.color, alpha: 0.9 });
  }

  destroy(): void {
    this.g.destroy();
  }
}
