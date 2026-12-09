import { CUBIC_SAMPLE_STEPS, editableCurvePoints, type ManualTeleportConnectorPath } from "../domain/renderers/teleportConnectorManual";
import { dragCurvePoint, pairsOf, pathFromPoints, pathWithoutNode, splitCurveSegment, stickyAlignment } from "../domain/renderers/connectorPathEdit";
import {
  CIRCLE_TYPE_ID,
  CURVE_TYPE_ID,
  LINE_TYPE_ID,
  MIN_POLYGON_POINTS,
  POLYGON_TYPE_ID,
  RECTANGLE_TYPE_ID,
  REGULAR_POLYGON_TYPE_ID,
  circlePoints,
  isPathType,
  closedOutline,
  linePolyline,
  regularPolygonPoints,
  type CircleData,
  type LineData,
  type Point,
  type PolygonData,
  type RectangleData,
  type RegularPolygonData,
  type CanvasEditedData,
} from "./shapeData";
import { IMAGE_TYPE_ID } from "./imageData";
import { WALKTHROUGH_TYPE_ID } from "./walkthroughData";
import { TEXT_TYPE_ID, type TextData } from "./textData";
import { resizeCorner } from "./cornerResize";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "./mazeAreaData";

/** What the canvas edits: the shapes, images, walkthroughs and texts (key points and body), and a maze area (body only). */
type ShapeData = CanvasEditedData | MazeAreaData;

/** The unit vectors of a text frame's own axes on the canvas (its width runs along `u`, its height along `v`). */
function textAxes(d: Pick<TextData, "rotation">): { u: Point; v: Point } {
  const rad = (d.rotation * Math.PI) / 180;
  return { u: { x: Math.cos(rad), y: Math.sin(rad) }, v: { x: -Math.sin(rad), y: Math.cos(rad) } };
}

/** The corner that stays and the point the dragged corner lands on for a box-shaped element, the held keys applied (`resizeCorner`:
 *  Shift grows about the centre, Ctrl keeps the proportions; a rectangle's are a square's). The box's own axes are the text's turned
 *  ones, the canvas's otherwise. */
function cornerDrag(typeId: string, data: CanvasEditedData, handleId: string, to: Point, modifiers: DragModifiers): { fixed: Point; to: Point; u: Point; v: Point } {
  const corners = closedOutline(typeId, data)!;
  const fixed = corners[(Number(handleId.slice("corner".length)) + 2) % 4];
  const axes = typeId === TEXT_TYPE_ID ? textAxes(data as TextData) : { u: { x: 1, y: 0 }, v: { x: 0, y: 1 } };
  const centre = { x: (corners[0].x + corners[2].x) / 2, y: (corners[0].y + corners[2].y) / 2 };
  const width = Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y);
  const height = Math.hypot(corners[3].x - corners[0].x, corners[3].y - corners[0].y);
  const ratio = typeId === RECTANGLE_TYPE_ID ? 1 : width / Math.max(height, 1e-9);
  return { ...resizeCorner(fixed, centre, to, axes, ratio, modifiers), ...axes };
}

/** A key point of a shape that the canvas lets the user drag (GitHub issue #1102). `id` names it within its shape. */
export interface ShapeHandle extends Point {
  id: string;
  /** A Bezier control of a curved line: drawn small and joined to its anchor, not a point on the shape itself. */
  control?: boolean;
}

/** Held keys that change how a dragged handle moves a curve, as in the teleport connector editor: `symmetric` (shift) mirrors a
 *  control across its anchor, `breakAlignment` (alt) moves it alone, `alignmentLocked` keeps a pair that was aligned when the
 *  drag began aligned. */
export interface DragModifiers {
  symmetric?: boolean;
  breakAlignment?: boolean;
  alignmentLocked?: boolean;
  /** Ctrl or Cmd: a dragged corner keeps the box's proportions (a rectangle becomes a square), see `resizeCorner`. */
  proportional?: boolean;
}

/** Smallest radius or side the canvas editing leaves a shape with. */
export const MIN_SHAPE_SIZE = 1;

/** A line's flat coordinates as they are edited: its nodes, or in curve mode the anchors with their controls. */
function lineEditablePoints(d: LineData): number[] {
  return d.mode === "curve" ? editableCurvePoints(d) : d.nodes.flat();
}

/** The line with its path replaced (a polyline has no controls). */
function withPath(d: LineData, path: ManualTeleportConnectorPath): LineData {
  const { controls: _controls, ...rest } = d;
  return { ...rest, mode: path.mode ?? "polyline", nodes: path.nodes, ...(path.controls && { controls: path.controls }) };
}

/** The key points of a shape: the nodes of a line (a curve's controls too), the centre and a rim point of a circle, the corners
 *  of a rectangle, the first vertex of a regular polygon (which sets its radius and turn; its body moves it), the vertices of a polygon. */
export function shapeHandles(typeId: string, data: ShapeData): ShapeHandle[] {
  switch (typeId) {
    case LINE_TYPE_ID:
    case CURVE_TYPE_ID: {
      const d = data as LineData;
      return pairsOf(lineEditablePoints(d)).map(([x, y], i) => ({ id: `p${i}`, x, y, ...(d.mode === "curve" && i % 3 !== 0 && { control: true }) }));
    }
    case CIRCLE_TYPE_ID: {
      const d = data as CircleData;
      return [{ id: "center", x: d.cx, y: d.cy }, { id: "rim", x: d.cx + d.radius, y: d.cy }];
    }
    case RECTANGLE_TYPE_ID:
    case IMAGE_TYPE_ID:
    case WALKTHROUGH_TYPE_ID:
    case TEXT_TYPE_ID:
      return (closedOutline(typeId, data as CanvasEditedData) ?? []).map((p, i) => ({ id: `corner${i}`, ...p }));
    case REGULAR_POLYGON_TYPE_ID: {
      const d = data as RegularPolygonData;
      return [{ id: "vertex", ...regularPolygonPoints(d)[0] }];
    }
    case POLYGON_TYPE_ID:
      return (data as PolygonData).points.map((p, i) => ({ id: `vertex${i}`, ...p }));
    default:
      return [];
  }
}

/** The dotted guides a curved line shows from each anchor to its controls. */
export function shapeHandleGuides(typeId: string, data: ShapeData): [Point, Point][] {
  if (!isPathType(typeId) || (data as LineData).mode !== "curve") return [];
  const handles = shapeHandles(typeId, data);
  return handles.flatMap((h, i): [Point, Point][] => (h.control ? [[handles[i % 3 === 1 ? i - 1 : i + 1], h]] : []));
}

/** The line a selected shape is highlighted with: its geometry through the middle of the stroke. */
export function shapeGuide(typeId: string, data: ShapeData): { path: Point[]; closed: boolean } | null {
  if (isPathType(typeId)) return { path: linePolyline(data as LineData), closed: false };
  const path = typeId === CIRCLE_TYPE_ID ? circlePoints(data as CircleData) : closedOutline(typeId, data);
  return path ? { path, closed: true } : null;
}

/** Whether dragging the handle would keep a smooth pair aligned: true for a curve's control whose pair across the anchor lies
 *  on one line with it. Taken when the drag begins, and again after each move with `alignmentLocked` as the drag had it (`stickyAlignment`,
 *  the rule the connector editor follows too). */
export function handleAligned(typeId: string, data: ShapeData, handleId: string, alignmentLocked = false, breakAlignment = false): boolean {
  if (!isPathType(typeId) || (data as LineData).mode !== "curve") return false;
  return stickyAlignment(alignmentLocked, lineEditablePoints(data as LineData), Number(handleId.slice(1)), breakAlignment);
}

/** One step of a handle drag: the shape with the handle moved (`moveShapeHandle`), the id the drag continues with
 *  (`draggedHandleId`) and whether a smooth pair stays aligned for the next step (`handleAligned`). */
export function dragShapeHandle(typeId: string, data: ShapeData, handleId: string, to: Point, modifiers: DragModifiers, alignmentLocked: boolean): { data: ShapeData; id: string; aligned: boolean } {
  const withLock = { ...modifiers, alignmentLocked };
  const moved = moveShapeHandle(typeId, data, handleId, to, withLock);
  const id = draggedHandleId(typeId, data, handleId, to, withLock);
  return { data: moved, id, aligned: handleAligned(typeId, moved, id, alignmentLocked, !!modifiers.breakAlignment) };
}

/** The shape with one key point moved to `to`. A rectangle's opposite corner stays where it is; a circle's rim point sets the
 *  radius; a regular polygon's vertex sets both radius and turn; the centres move their whole shape; a curve's anchor takes its
 *  controls along and a control follows the rules of `DragModifiers`. */
export function moveShapeHandle(typeId: string, data: ShapeData, handleId: string, to: Point, modifiers: DragModifiers = {}): ShapeData {
  switch (typeId) {
    case LINE_TYPE_ID:
    case CURVE_TYPE_ID: {
      const d = data as LineData;
      const points = lineEditablePoints(d);
      const index = Number(handleId.slice(1));
      if (d.mode === "curve") dragCurvePoint(points, index, [to.x, to.y], { symmetric: !!modifiers.symmetric, breakAlignment: !!modifiers.breakAlignment }, !!modifiers.alignmentLocked);
      else {
        points[index * 2] = to.x;
        points[index * 2 + 1] = to.y;
      }
      return withPath(d, pathFromPoints(d.mode, points));
    }
    case CIRCLE_TYPE_ID: {
      const d = data as CircleData;
      if (handleId === "center") return { ...d, cx: to.x, cy: to.y };
      return { ...d, radius: Math.max(MIN_SHAPE_SIZE, Math.hypot(to.x - d.cx, to.y - d.cy)) };
    }
    case TEXT_TYPE_ID: {
      // The frame is turned: the opposite corner stays, width and height are measured along the frame's own axes.
      const d = data as TextData;
      const { u, v, fixed, to: landed } = cornerDrag(typeId, d, handleId, to, modifiers);
      const along = (landed.x - fixed.x) * u.x + (landed.y - fixed.y) * u.y;
      const across = (landed.x - fixed.x) * v.x + (landed.y - fixed.y) * v.y;
      const width = Math.max(MIN_SHAPE_SIZE, Math.abs(along));
      const height = Math.max(MIN_SHAPE_SIZE, Math.abs(across));
      const sw = along >= 0 ? 1 : -1;
      const sh = across >= 0 ? 1 : -1;
      const cx = fixed.x + (u.x * sw * width + v.x * sh * height) / 2;
      const cy = fixed.y + (u.y * sw * width + v.y * sh * height) / 2;
      return { ...d, x: cx - width / 2, y: cy - height / 2, width, height };
    }
    case RECTANGLE_TYPE_ID:
    case IMAGE_TYPE_ID:
    case WALKTHROUGH_TYPE_ID: {
      const d = data as RectangleData;
      const { fixed, to: landed } = cornerDrag(typeId, d, handleId, to, modifiers);
      return {
        ...d,
        x: Math.min(fixed.x, landed.x),
        y: Math.min(fixed.y, landed.y),
        width: Math.max(MIN_SHAPE_SIZE, Math.abs(landed.x - fixed.x)),
        height: Math.max(MIN_SHAPE_SIZE, Math.abs(landed.y - fixed.y)),
      };
    }
    case REGULAR_POLYGON_TYPE_ID: {
      const d = data as RegularPolygonData;
      const dx = to.x - d.cx;
      const dy = to.y - d.cy;
      if (Math.hypot(dx, dy) < 1e-9) return d;
      // The first vertex is straight up at rotation 0.
      const rotation = ((((Math.atan2(dy, dx) * 180) / Math.PI + 90) % 360) + 360) % 360;
      return { ...d, radius: Math.max(MIN_SHAPE_SIZE, Math.hypot(dx, dy)), rotation };
    }
    case POLYGON_TYPE_ID: {
      const d = data as PolygonData;
      const index = Number(handleId.slice("vertex".length));
      return { ...d, points: d.points.map((p, i) => (i === index ? { x: to.x, y: to.y } : p)) };
    }
    default:
      return data;
  }
}

/** The handle a drag holds after the pointer moved to `to`, given the shape before the move. A rectangle's dragged corner swaps with
 *  its neighbours when the pointer crosses the fixed corner's row or column, so the rectangle grows the other way instead of
 *  collapsing; every other handle keeps its id. */
export function draggedHandleId(typeId: string, data: ShapeData, handleId: string, to: Point, modifiers: DragModifiers = {}): string {
  if (typeId !== RECTANGLE_TYPE_ID && typeId !== IMAGE_TYPE_ID && typeId !== WALKTHROUGH_TYPE_ID && typeId !== TEXT_TYPE_ID) return handleId;
  const { u, v, fixed, to: landed } = cornerDrag(typeId, data as CanvasEditedData, handleId, to, modifiers);
  const right = (landed.x - fixed.x) * u.x + (landed.y - fixed.y) * u.y >= 0;
  const below = (landed.x - fixed.x) * v.x + (landed.y - fixed.y) * v.y >= 0;
  return `corner${below ? (right ? 2 : 3) : right ? 1 : 0}`;
}

/** The shape moved as a whole by (dx, dy). */
export function translateShape(typeId: string, data: ShapeData, dx: number, dy: number): ShapeData {
  switch (typeId) {
    case LINE_TYPE_ID:
    case CURVE_TYPE_ID: {
      const d = data as LineData;
      const shift = (p: [number, number]): [number, number] => [p[0] + dx, p[1] + dy];
      return { ...d, nodes: d.nodes.map(shift), ...(d.controls && { controls: d.controls.map(shift) }) };
    }
    case CIRCLE_TYPE_ID:
    case REGULAR_POLYGON_TYPE_ID: {
      const d = data as CircleData;
      return { ...d, cx: d.cx + dx, cy: d.cy + dy };
    }
    case RECTANGLE_TYPE_ID:
    case IMAGE_TYPE_ID:
    case WALKTHROUGH_TYPE_ID:
    case TEXT_TYPE_ID: {
      const d = data as RectangleData;
      return { ...d, x: d.x + dx, y: d.y + dy };
    }
    case MAZE_AREA_TYPE_ID: {
      const d = data as MazeAreaData;
      return { ...d, offset: { x: d.offset.x + dx, y: d.offset.y + dy } };
    }
    case POLYGON_TYPE_ID: {
      const d = data as PolygonData;
      return { ...d, points: d.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
    }
    default:
      return data;
  }
}

/** The box of a shape's own frame: its guide line's box (no stroke), a turned text's frame as its corners' box. `null` for a type with no guide. */
export function shapeFrameBox(typeId: string, data: ShapeData): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const path = shapeGuide(typeId, data)?.path;
  if (!path || path.length === 0) return null;
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** The distance from `p` to the segment `a`-`b`, the nearest point on it and its parameter along it. */
export function nearestOnSegment(p: Point, a: Point, b: Point): { distance: number; point: Point; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2));
  const point = { x: a.x + dx * t, y: a.y + dy * t };
  return { distance: Math.hypot(p.x - point.x, p.y - point.y), point, t };
}

/** Whether `p` lies inside the closed polygon (even-odd rule). */
export function pointInPolygon(p: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Whether the shape's own geometry is under `p` within `tolerance`: on its line or outline, or inside a closed shape. This is
 *  where a press moves the whole shape. */
export function shapeHit(typeId: string, data: ShapeData, p: Point, tolerance: number): boolean {
  const guide = shapeGuide(typeId, data);
  if (!guide) return false;
  const { path, closed } = guide;
  for (let i = 0; i < (closed ? path.length : path.length - 1); i++) {
    if (nearestOnSegment(p, path[i], path[(i + 1) % path.length]).distance <= tolerance) return true;
  }
  return closed && pointInPolygon(p, path);
}

/** Adds a point to a line or a polygon where `p` is within `tolerance` of its edge: the new handle's id and the shape. A polygon
 *  gets a vertex at the nearest point of the nearest edge; a polyline a node there; a curve is split there, keeping its shape.
 *  `null` for any other shape or when no edge is that close. */
export function insertShapePoint(typeId: string, data: ShapeData, p: Point, tolerance: number): { data: ShapeData; handleId: string } | null {
  if (typeId === POLYGON_TYPE_ID) {
    const d = data as PolygonData;
    const near = nearestEdge(d.points, true, p, tolerance);
    if (!near) return null;
    const index = near.edge + 1;
    return { data: { ...d, points: [...d.points.slice(0, index), near.point, ...d.points.slice(index)] }, handleId: `vertex${index}` };
  }
  if (!isPathType(typeId)) return null;
  const d = data as LineData;
  if (d.mode === "curve") {
    // The sampled path has `CUBIC_SAMPLE_STEPS` pieces per cubic segment.
    const near = nearestEdge(linePolyline(d), false, p, tolerance);
    if (!near) return null;
    const segment = Math.min(d.nodes.length - 2, Math.floor(near.edge / CUBIC_SAMPLE_STEPS));
    const t = ((near.edge - segment * CUBIC_SAMPLE_STEPS) + near.t) / CUBIC_SAMPLE_STEPS;
    return { data: withPath(d, { mode: "curve", ...splitCurveSegment(d, segment, t) }), handleId: `p${(segment + 1) * 3}` };
  }
  const nodes = d.nodes.map(([x, y]) => ({ x, y }));
  const near = nearestEdge(nodes, false, p, tolerance);
  if (!near) return null;
  const index = near.edge + 1;
  const next: [number, number][] = [...d.nodes.slice(0, index), [near.point.x, near.point.y], ...d.nodes.slice(index)];
  return { data: withPath(d, { mode: "polyline", nodes: next }), handleId: `p${index}` };
}

function nearestEdge(path: readonly Point[], closed: boolean, p: Point, tolerance: number): { edge: number; point: Point; t: number } | null {
  let best: { edge: number; point: Point; t: number; distance: number } | null = null;
  for (let i = 0; i < (closed ? path.length : path.length - 1); i++) {
    const near = nearestOnSegment(p, path[i], path[(i + 1) % path.length]);
    if (near.distance <= tolerance && (!best || near.distance < best.distance)) best = { edge: i, point: near.point, t: near.t, distance: near.distance };
  }
  return best;
}

/** The shape without the point behind a handle: a polygon vertex (never below `MIN_POLYGON_POINTS`), a line's node (a curve's
 *  anchor, with smooth controls made again; the two end nodes stay). `null` when it cannot be removed. */
export function removeShapePoint(typeId: string, data: ShapeData, handleId: string): ShapeData | null {
  if (typeId === POLYGON_TYPE_ID) {
    const d = data as PolygonData;
    const index = Number(handleId.slice("vertex".length));
    if (d.points.length <= MIN_POLYGON_POINTS || index < 0 || index >= d.points.length) return null;
    return { ...d, points: d.points.filter((_, i) => i !== index) };
  }
  if (!isPathType(typeId)) return null;
  const d = data as LineData;
  const index = Number(handleId.slice(1));
  // A curve's controls are never removed alone.
  if (d.mode === "curve" && index % 3 !== 0) return null;
  const path = pathWithoutNode(d, d.mode === "curve" ? index / 3 : index);
  return path ? withPath(d, path) : null;
}
