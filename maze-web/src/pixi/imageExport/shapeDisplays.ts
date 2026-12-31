import { Graphics } from "pixi.js";
import {
  borderOffset,
  closedOutline,
  lineGeometry,
  offsetOutline,
  type LineData,
  type Point,
  type ShapeStyle,
  type StrokeStyle,
} from "../../composition/shapeData";
import { traceDashedPath } from "./dashedPath";
import { alphaOf } from "../../composition/colorAlpha";

/** Dash and gap lengths of a dashed outline, as multiples of its width, never below a visible minimum. */
const DASH_RATIO = 4;
const GAP_RATIO = 2.5;
const MIN_DASH = 2;

function dashPattern(width: number): { dash: number; gap: number } {
  return { dash: Math.max(MIN_DASH, width * DASH_RATIO), gap: Math.max(MIN_DASH, width * GAP_RATIO) };
}

/** Strokes a path in the style's color and width, solid or dashed. Corners are mitred, ends are butt. */
function strokePath(g: Graphics, path: readonly Point[], closed: boolean, style: StrokeStyle): void {
  if (style.strokeWidth <= 0 || path.length < 2) return;
  if (style.lineStyle === "dashed") {
    const { dash, gap } = dashPattern(style.strokeWidth);
    traceDashedPath(g, path, closed, dash, gap);
  } else {
    g.moveTo(path[0].x, path[0].y);
    for (let i = 1; i < path.length; i++) g.lineTo(path[i].x, path[i].y);
    if (closed) g.closePath();
  }
  g.stroke({ width: style.strokeWidth, color: style.strokeColor, alpha: alphaOf(style.strokeAlpha), join: "miter", cap: "butt" });
}

const signedArea = (outline: readonly Point[]): number => outline.reduce((sum, p, i) => {
  const q = outline[(i + 1) % outline.length];
  return sum + p.x * q.y - q.x * p.y;
}, 0) / 2;

/** `outline` moved inward by `distance`, or `null` when that collapses it (the border is wider than the shape). */
function insetOutline(outline: readonly Point[], distance: number): Point[] | null {
  const inset = offsetOutline(outline, -distance);
  const before = signedArea(outline);
  const after = signedArea(inset);
  // An inset that went past the middle turns the shape inside out: the same orientation, but a larger area, so the area is what tells.
  return Math.abs(after) > 1e-6 && Math.abs(after) < Math.abs(before) ? inset : null;
}

/** A closed shape: its fill, then its outline on top. A translucent solid border does not lie over the fill: the fill stops at the
 *  border's inner edge (GitHub issue #1125), so the two never blend; opaque, the fill runs under the border as always. */
export function closedShapeDisplay(typeId: string, data: ShapeStyle): Graphics {
  const g = new Graphics();
  const outline = closedOutline(typeId, data);
  if (!outline || outline.length < 3) return g;
  const translucent = (alphaOf(data.fillAlpha) < 1 || alphaOf(data.strokeAlpha) < 1) && data.strokeWidth > 0 && data.lineStyle === "solid";
  const borderOffsetValue = borderOffset(data);
  // The border's inner edge is half its width inside the line it is centred on; an outside border starts at the outline itself.
  const fillOutline = translucent ? insetOutline(outline, data.strokeWidth / 2 - borderOffsetValue) : outline;
  if (fillOutline) {
    g.poly(fillOutline.flatMap((p) => [p.x, p.y]), true);
    g.fill({ color: data.fillColor, alpha: alphaOf(data.fillAlpha) });
  }
  // The border is stroked on the outline moved out or in by half its width, so inside and outside work with dashes too.
  strokePath(g, offsetOutline(outline, borderOffsetValue), true, data);
  return g;
}

/** A line: its shaft (straight or curved, solid or dashed) and the decorations of its ends, filled with the end fill color and
 *  outlined in the line's color with the line's width. */
export function lineDisplay(data: LineData): Graphics {
  const g = new Graphics();
  const { shaft, decorations } = lineGeometry(data);
  strokePath(g, shaft, false, data);
  const fillAlpha = alphaOf(data.endFillAlpha);
  const strokeAlpha = alphaOf(data.strokeAlpha);
  // As for a closed shape's border: a translucent stroke does not lie over its decoration's fill, which stops at the stroke's inner edge.
  const translucent = (fillAlpha < 1 || strokeAlpha < 1) && data.strokeWidth > 0;
  const half = data.strokeWidth / 2;
  for (const decoration of decorations) {
    const triangle = decoration.kind === "arrow" ? [decoration.tip, decoration.left, decoration.right] : null;
    const fillTriangle = triangle && translucent ? insetOutline(triangle, half) : triangle;
    const fillRadius = decoration.kind === "circle" ? (translucent ? decoration.radius - half : decoration.radius) : 0;
    const drawShape = (inset: boolean): boolean => {
      if (triangle) {
        const points = inset ? fillTriangle : triangle;
        if (!points) return false;
        g.poly(points.flatMap((p) => [p.x, p.y]), true);
      } else if (decoration.kind === "circle") {
        const radius = inset ? fillRadius : decoration.radius;
        if (radius <= 0) return false;
        g.circle(decoration.center.x, decoration.center.y, radius);
      }
      return true;
    };
    if (drawShape(true)) g.fill({ color: data.endFillColor, alpha: fillAlpha });
    if (data.strokeWidth > 0 && drawShape(false)) g.stroke({ width: data.strokeWidth, color: data.strokeColor, alpha: strokeAlpha, join: "miter" });
  }
  return g;
}
