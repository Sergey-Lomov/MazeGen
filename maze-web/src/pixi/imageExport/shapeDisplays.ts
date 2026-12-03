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
  g.stroke({ width: style.strokeWidth, color: style.strokeColor, join: "miter", cap: "butt" });
}

/** A closed shape: its fill, then its outline on top. */
export function closedShapeDisplay(typeId: string, data: ShapeStyle): Graphics {
  const g = new Graphics();
  const outline = closedOutline(typeId, data);
  if (!outline || outline.length < 3) return g;
  g.poly(outline.flatMap((p) => [p.x, p.y]), true);
  g.fill({ color: data.fillColor });
  // The border is stroked on the outline moved out or in by half its width, so inside and outside work with dashes too.
  strokePath(g, offsetOutline(outline, borderOffset(data)), true, data);
  return g;
}

/** A line: its shaft (straight or curved, solid or dashed) and the decorations of its ends, filled with the end fill color and
 *  outlined in the line's color with the line's width. */
export function lineDisplay(data: LineData): Graphics {
  const g = new Graphics();
  const { shaft, decorations } = lineGeometry(data);
  strokePath(g, shaft, false, data);
  for (const decoration of decorations) {
    if (decoration.kind === "arrow") g.poly([decoration.tip.x, decoration.tip.y, decoration.left.x, decoration.left.y, decoration.right.x, decoration.right.y], true);
    else g.circle(decoration.center.x, decoration.center.y, decoration.radius);
    g.fill({ color: data.endFillColor });
    if (data.strokeWidth > 0) g.stroke({ width: data.strokeWidth, color: data.strokeColor, join: "miter" });
  }
  return g;
}
