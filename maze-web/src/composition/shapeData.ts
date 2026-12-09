import { DEFAULT_MAZE_RENDER_STYLE } from "../domain/defaultMazeRenderStyle";
import { assertArray, assertObject, optEnum, optNumber } from "../validation/validatePrimitives";
import { curveControls, sampleCubicPath, type ManualTeleportConnectorMode } from "../domain/renderers/teleportConnectorManual";
import { pairsOf } from "../domain/renderers/connectorPathEdit";
import { IMAGE_TYPE_ID, type ImageData } from "./imageData";
import { WALKTHROUGH_TYPE_ID, type WalkthroughData } from "./walkthroughData";
import { TEXT_TYPE_ID, textFrameCorners, type TextData } from "./textData";
import { readAlphas } from "./colorAlpha";

export const LINE_TYPE_ID = "line";
export const CURVE_TYPE_ID = "curve";
export const CIRCLE_TYPE_ID = "circle";
export const RECTANGLE_TYPE_ID = "rectangle";
export const REGULAR_POLYGON_TYPE_ID = "regular_polygon";
export const POLYGON_TYPE_ID = "polygon";

/** The element type ids of every geometric shape (GitHub issue #1102). */
export const SHAPE_TYPE_IDS = [LINE_TYPE_ID, CURVE_TYPE_ID, CIRCLE_TYPE_ID, RECTANGLE_TYPE_ID, REGULAR_POLYGON_TYPE_ID, POLYGON_TYPE_ID] as const;
/** A line and a curve are two types over one data model (`LineData`): they differ only in `mode`, which the type fixes. Everything
 *  that edits, draws and styles a path is shared; this tells such a type from a closed shape. */
export function isPathType(typeId: string): boolean {
  return typeId === LINE_TYPE_ID || typeId === CURVE_TYPE_ID;
}

export type ShapeTypeId = (typeof SHAPE_TYPE_IDS)[number];

/** Every element type the canvas edits by dragging (`CompositionShapeController`): the shapes, the walkthrough (#1103), and the image (#1113), which has the
 *  rectangle's frame and handles but no stroke or fill. */
export const CANVAS_EDITED_TYPE_IDS: readonly string[] = [...SHAPE_TYPE_IDS, IMAGE_TYPE_ID, WALKTHROUGH_TYPE_ID, TEXT_TYPE_ID];
export type CanvasEditedData = ShapeData | ImageData | WalkthroughData | TextData;

export const LINE_STYLES = ["solid", "dashed"] as const;
export type LineStyle = (typeof LINE_STYLES)[number];

export interface Point {
  x: number;
  y: number;
}

/** How the outline of a shape (the whole of a line) is drawn. The stroke is centred on the geometry. */
export interface StrokeStyle {
  strokeColor: number;
  /** 0 to 1; absent means opaque (`colorAlpha.ts`). */
  strokeAlpha?: number;
  /** World units; 0 draws no outline. */
  strokeWidth: number;
  lineStyle: LineStyle;
}

export const BORDER_POSITIONS = ["center", "inside", "outside"] as const;
export type BorderPosition = (typeof BORDER_POSITIONS)[number];

/** A closed shape also has a fill, and its border sits on the geometry's line (`center`), inside the shape or outside it. */
export interface ShapeStyle extends StrokeStyle {
  fillColor: number;
  /** 0 to 1; absent means opaque. */
  fillAlpha?: number;
  borderPosition: BorderPosition;
}

export const LINE_END_KINDS = ["none", "arrow", "circle"] as const;
export type LineEndKind = (typeof LINE_END_KINDS)[number];

/** What a line ends in. `size` is an arrow's head length or a circle's diameter. */
export interface LineEnd {
  kind: LineEndKind;
  size: number;
}

/** A line is a manual connector path like the teleport connectors' (`ManualTeleportConnectorPath`): the `nodes` joined by
 *  straight segments, or, in `curve` mode, by cubic segments with two `controls` per segment (made smooth when absent). Its
 *  stroke is the line's own width and color, with no border. Its two ends can carry a decoration, filled or outlined. */
export interface LineData extends StrokeStyle {
  mode: ManualTeleportConnectorMode;
  /** At least `MIN_LINE_NODES`. */
  nodes: [number, number][];
  controls?: [number, number][];
  /** The decoration at the first node ("left") and at the last ("right"). */
  startEnd: LineEnd;
  endEnd: LineEnd;
  /** The fill color of the end decorations; they are outlined in the stroke color with the stroke width. */
  endFillColor: number;
  /** 0 to 1; absent means opaque. */
  endFillAlpha?: number;
}

export interface CircleData extends ShapeStyle {
  cx: number;
  cy: number;
  radius: number;
}

export interface RectangleData extends ShapeStyle {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Drawn from its centre: the first vertex lies straight up from it, turned by `rotation` (degrees, clockwise). */
export interface RegularPolygonData extends ShapeStyle {
  cx: number;
  cy: number;
  /** Distance from the centre to a vertex. */
  radius: number;
  sides: number;
  rotation: number;
}

export interface PolygonData extends ShapeStyle {
  /** At least `MIN_POLYGON_POINTS`. */
  points: Point[];
}

export type ShapeData = LineData | CircleData | RectangleData | RegularPolygonData | PolygonData;

export const STROKE_WIDTH_RANGE = { min: 0, max: 50 } as const;
export const SIDES_RANGE = { min: 3, max: 64 } as const;
export const MIN_POLYGON_POINTS = 3;
export const MIN_LINE_NODES = 2;
export const END_SIZE_RANGE = { min: 2, max: 200 } as const;
/** Segments a circle's outline is flattened to for dashing. */
export const CIRCLE_SEGMENTS = 96;

const WALL_COLOR = DEFAULT_MAZE_RENDER_STYLE.wall.color;

const DEFAULT_STROKE: StrokeStyle = { strokeColor: WALL_COLOR, strokeWidth: 3, lineStyle: "solid" };
const DEFAULT_SHAPE_STYLE: ShapeStyle = { ...DEFAULT_STROKE, fillColor: 0xffffff, borderPosition: "center" };
const DEFAULT_ARROW_SIZE = 16;

/** New shapes of one type step diagonally so they do not land on one another. */
function origin(ordinal: number): number {
  return 20 + 40 * ((ordinal - 1) % 8);
}

function defaultPathData(mode: LineData["mode"], nodes: [number, number][]): LineData {
  return {
    ...DEFAULT_STROKE,
    mode,
    nodes,
    startEnd: { kind: "none", size: DEFAULT_ARROW_SIZE },
    endEnd: { kind: "none", size: DEFAULT_ARROW_SIZE },
    endFillColor: WALL_COLOR,
  };
}

export function defaultLineData(ordinal: number): LineData {
  const o = origin(ordinal);
  return defaultPathData("polyline", [[o, o], [o + 200, o]]);
}

export function defaultCurveData(ordinal: number): LineData {
  const o = origin(ordinal);
  return defaultPathData("curve", [[o, o + 60], [o + 100, o], [o + 200, o + 60]]);
}

export function defaultCircleData(ordinal: number): CircleData {
  const o = origin(ordinal);
  return { ...DEFAULT_SHAPE_STYLE, cx: o + 60, cy: o + 60, radius: 60 };
}

export function defaultRectangleData(ordinal: number): RectangleData {
  const o = origin(ordinal);
  return { ...DEFAULT_SHAPE_STYLE, x: o, y: o, width: 160, height: 100 };
}

export function defaultRegularPolygonData(ordinal: number): RegularPolygonData {
  const o = origin(ordinal);
  return { ...DEFAULT_SHAPE_STYLE, cx: o + 60, cy: o + 60, radius: 60, sides: 5, rotation: 0 };
}

export function defaultPolygonData(ordinal: number): PolygonData {
  const o = origin(ordinal);
  return { ...DEFAULT_SHAPE_STYLE, points: [{ x: o, y: o + 100 }, { x: o + 60, y: o }, { x: o + 120, y: o + 100 }] };
}

/** A finite number of at least `min` (greater than it when `strict`), else `fallback`. */
function atLeast(obj: Record<string, unknown>, key: string, fallback: number, min: number, strict = false): number {
  const n = optNumber(obj, key, fallback);
  return Number.isFinite(n) && (strict ? n > min : n >= min) ? n : fallback;
}

function finite(obj: Record<string, unknown>, key: string, fallback: number): number {
  const n = optNumber(obj, key, fallback);
  return Number.isFinite(n) ? n : fallback;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function readStroke(obj: Record<string, unknown>, d: StrokeStyle): StrokeStyle {
  return {
    strokeColor: finite(obj, "strokeColor", d.strokeColor),
    ...readAlphas(obj, ["strokeAlpha"]),
    strokeWidth: clamp(atLeast(obj, "strokeWidth", d.strokeWidth, 0), STROKE_WIDTH_RANGE.min, STROKE_WIDTH_RANGE.max),
    lineStyle: optEnum(obj, "lineStyle", LINE_STYLES, d.lineStyle),
  };
}

function readShapeStyle(obj: Record<string, unknown>, d: ShapeStyle): ShapeStyle {
  return { ...readStroke(obj, d), fillColor: finite(obj, "fillColor", d.fillColor), ...readAlphas(obj, ["fillAlpha"]), borderPosition: optEnum(obj, "borderPosition", BORDER_POSITIONS, d.borderPosition) };
}

/** `[x, y]` pairs, or `null` when `raw` is not a list of at least `min` valid ones. */
function readPairs(raw: unknown, min: number): [number, number][] | null {
  if (!Array.isArray(raw)) return null;
  const read = raw.map((p) => (Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? ([p[0], p[1]] as [number, number]) : null));
  return read.length >= min && read.every((p) => p !== null) ? (read as [number, number][]) : null;
}

function readLineEnd(raw: unknown, fallback: LineEnd): LineEnd {
  const obj = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    kind: optEnum(obj, "kind", LINE_END_KINDS, fallback.kind),
    size: clamp(atLeast(obj, "size", fallback.size, 0, true), END_SIZE_RANGE.min, END_SIZE_RANGE.max),
  };
}

/** The shapes' data is read leniently like the text's: a missing or invalid field takes its default and a number out of range
 *  is clamped, so a file from an older version or with a bad value still opens. Only data that is not an object is rejected. */
function validatePathData(raw: unknown, path: string, mode: LineData["mode"]): LineData {
  const obj = assertObject(raw, path);
  const d = mode === "curve" ? defaultCurveData(1) : defaultLineData(1);
  const nodes = readPairs(obj.nodes, MIN_LINE_NODES) ?? d.nodes;
  const line: LineData = {
    ...readStroke(obj, d),
    mode,
    nodes,
    startEnd: readLineEnd(obj.startEnd, d.startEnd),
    endEnd: readLineEnd(obj.endEnd, d.endEnd),
    endFillColor: finite(obj, "endFillColor", d.endFillColor),
    ...readAlphas(obj, ["endFillAlpha"]),
  };
  // Controls that do not fit the nodes are dropped: a curve makes smooth ones then (`curveControls`).
  const controls = mode === "curve" ? readPairs(obj.controls, 0) : null;
  if (controls && controls.length === (nodes.length - 1) * 2) line.controls = controls;
  return line;
}

/** A line is always straight (a polyline), whatever `mode` a file says. */
export function validateLineData(raw: unknown, path: string): LineData {
  return validatePathData(raw, path, "polyline");
}

/** A curve is always curved; its controls are kept when they fit the nodes. */
export function validateCurveData(raw: unknown, path: string): LineData {
  return validatePathData(raw, path, "curve");
}

export function validateCircleData(raw: unknown, path: string): CircleData {
  const obj = assertObject(raw, path);
  const d = defaultCircleData(1);
  return { ...readShapeStyle(obj, d), cx: finite(obj, "cx", d.cx), cy: finite(obj, "cy", d.cy), radius: atLeast(obj, "radius", d.radius, 0, true) };
}

export function validateRectangleData(raw: unknown, path: string): RectangleData {
  const obj = assertObject(raw, path);
  const d = defaultRectangleData(1);
  return { ...readShapeStyle(obj, d), x: finite(obj, "x", d.x), y: finite(obj, "y", d.y), width: atLeast(obj, "width", d.width, 0, true), height: atLeast(obj, "height", d.height, 0, true) };
}

export function validateRegularPolygonData(raw: unknown, path: string): RegularPolygonData {
  const obj = assertObject(raw, path);
  const d = defaultRegularPolygonData(1);
  return {
    ...readShapeStyle(obj, d),
    cx: finite(obj, "cx", d.cx),
    cy: finite(obj, "cy", d.cy),
    radius: atLeast(obj, "radius", d.radius, 0, true),
    sides: clamp(Math.round(finite(obj, "sides", d.sides)), SIDES_RANGE.min, SIDES_RANGE.max),
    rotation: finite(obj, "rotation", d.rotation),
  };
}

export function validatePolygonData(raw: unknown, path: string): PolygonData {
  const obj = assertObject(raw, path);
  const d = defaultPolygonData(1);
  let points = d.points;
  if (Array.isArray(obj.points)) {
    const read = assertArray(obj.points, `${path}.points`).map((p) => {
      const point = typeof p === "object" && p !== null ? (p as Record<string, unknown>) : null;
      return point && Number.isFinite(point.x) && Number.isFinite(point.y) ? { x: point.x as number, y: point.y as number } : null;
    });
    if (read.length >= MIN_POLYGON_POINTS && read.every((p) => p !== null)) points = read as Point[];
  }
  return { ...readShapeStyle(obj, d), points };
}

/** The vertices of a regular polygon, clockwise on the canvas from the first one (straight up before rotation). */
export function regularPolygonPoints(d: Pick<RegularPolygonData, "cx" | "cy" | "radius" | "sides" | "rotation">): Point[] {
  const turn = (d.rotation * Math.PI) / 180;
  return Array.from({ length: d.sides }, (_, k) => {
    const angle = turn + (k * 2 * Math.PI) / d.sides - Math.PI / 2;
    return { x: d.cx + d.radius * Math.cos(angle), y: d.cy + d.radius * Math.sin(angle) };
  });
}

/** A circle's outline flattened to `CIRCLE_SEGMENTS` points, for dashing. */
export function circlePoints(d: Pick<CircleData, "cx" | "cy" | "radius">): Point[] {
  return Array.from({ length: CIRCLE_SEGMENTS }, (_, k) => {
    const angle = (k * 2 * Math.PI) / CIRCLE_SEGMENTS;
    return { x: d.cx + d.radius * Math.cos(angle), y: d.cy + d.radius * Math.sin(angle) };
  });
}

/** The line as a polyline of points: its nodes, or in curve mode its cubic segments sampled. */
export function linePolyline(d: Pick<LineData, "mode" | "nodes" | "controls">): Point[] {
  const flat = d.mode === "curve" ? sampleCubicPath(d.nodes, curveControls(d)) : d.nodes.flat();
  return pairsOf(flat).map(([x, y]) => ({ x, y }));
}

/** An end's decoration: an arrow's tip and the two corners of its base, or a circle. */
export type EndDecoration =
  | { kind: "arrow"; tip: Point; left: Point; right: Point }
  | { kind: "circle"; center: Point; radius: number };

function pathLength(path: readonly Point[]): number {
  let length = 0;
  for (let i = 1; i < path.length; i++) length += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  return length;
}

/** The point `distance` along the path from its first point, and the index of the segment it lies on. */
function pointAlong(path: readonly Point[], distance: number): { point: Point; segment: number } {
  let left = distance;
  for (let i = 1; i < path.length; i++) {
    const length = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
    if (left <= length || i === path.length - 1) {
      const t = length === 0 ? 0 : Math.min(1, left / length);
      return { point: { x: path[i - 1].x + (path[i].x - path[i - 1].x) * t, y: path[i - 1].y + (path[i].y - path[i - 1].y) * t }, segment: i - 1 };
    }
    left -= length;
  }
  return { point: path[0], segment: 0 };
}

/** The decoration at the first point of `path`, and how much of the path it covers: an arrow's shaft starts at the head's base
 *  and a circle's at its rim less the stroke width, so a thick stroke meets the circle without a gap and the circle covers its end. A path shorter than the decoration shrinks it. */
function decorateStart(path: readonly Point[], end: LineEnd, strokeWidth: number): { decoration: EndDecoration | null; cut: number } {
  const total = pathLength(path);
  if (end.kind === "none" || total === 0) return { decoration: null, cut: 0 };
  if (end.kind === "circle") {
    const radius = end.size / 2;
    return { decoration: { kind: "circle", center: path[0], radius }, cut: Math.min(Math.max(0, radius - strokeWidth), total) };
  }
  const size = Math.min(end.size, total);
  const { point: base } = pointAlong(path, size);
  const tip = path[0];
  const length = Math.hypot(base.x - tip.x, base.y - tip.y) || 1;
  const ux = (base.x - tip.x) / length;
  const uy = (base.y - tip.y) / length;
  const half = size * 0.4;
  return {
    decoration: { kind: "arrow", tip, left: { x: base.x - uy * half, y: base.y + ux * half }, right: { x: base.x + uy * half, y: base.y - ux * half } },
    cut: size,
  };
}

/** The path without its first `distance`. */
function cutStart(path: readonly Point[], distance: number): Point[] {
  if (distance <= 0) return [...path];
  const { point, segment } = pointAlong(path, distance);
  return [point, ...path.slice(segment + 1)];
}

/** The drawn parts of a line: the shaft, and each end's decoration. The shaft is empty when the decorations cover it all. */
export function lineGeometry(d: LineData): { shaft: Point[]; decorations: EndDecoration[] } {
  const full = linePolyline(d);
  const reversed = [...full].reverse();
  const start = decorateStart(full, d.startEnd, d.strokeWidth);
  const end = decorateStart(reversed, d.endEnd, d.strokeWidth);
  const decorations = [start.decoration, end.decoration].filter((x): x is EndDecoration => x !== null);
  if (start.cut + end.cut >= pathLength(full)) return { shaft: [], decorations };
  const shaft = cutStart(cutStart(full, start.cut).reverse(), end.cut).reverse();
  return { shaft, decorations };
}

/** Where the centre line of a closed shape's border runs: the outline moved outward (positive) by this much. */
export function borderOffset(style: Pick<ShapeStyle, "strokeWidth" | "borderPosition">): number {
  const half = style.strokeWidth / 2;
  return style.borderPosition === "outside" ? half : style.borderPosition === "inside" ? -half : 0;
}

/** The closed outline moved `distance` outward (inward when negative), its corners mitred; a corner sharper than the mitre limit
 *  is cut short rather than shot far out. */
export function offsetOutline(outline: readonly Point[], distance: number): Point[] {
  if (distance === 0 || outline.length < 3) return [...outline];
  let area = 0;
  outline.forEach((p, i) => { const q = outline[(i + 1) % outline.length]; area += p.x * q.y - q.x * p.y; });
  const side = area >= 0 ? 1 : -1;
  const n = outline.length;
  const normal = (p: Point, q: Point) => {
    const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return { x: ((q.y - p.y) / length) * side, y: (-(q.x - p.x) / length) * side };
  };
  return outline.map((p, i) => {
    const n1 = normal(outline[(i + n - 1) % n], p);
    const n2 = normal(p, outline[(i + 1) % n]);
    const k = distance / Math.max(1 + n1.x * n2.x + n1.y * n2.y, 0.2);
    return { x: p.x + (n1.x + n2.x) * k, y: p.y + (n1.y + n2.y) * k };
  });
}

/** The closed outline of a polygon-like shape, `null` for a line. */
export function closedOutline(typeId: string, data: unknown): Point[] | null {
  switch (typeId) {
    case CIRCLE_TYPE_ID: return circlePoints(data as CircleData);
    case RECTANGLE_TYPE_ID:
    case IMAGE_TYPE_ID:
    case WALKTHROUGH_TYPE_ID: {
      const d = data as RectangleData;
      return [{ x: d.x, y: d.y }, { x: d.x + d.width, y: d.y }, { x: d.x + d.width, y: d.y + d.height }, { x: d.x, y: d.y + d.height }];
    }
    case REGULAR_POLYGON_TYPE_ID: return regularPolygonPoints(data as RegularPolygonData);
    case POLYGON_TYPE_ID: return (data as PolygonData).points;
    case TEXT_TYPE_ID: return textFrameCorners(data as TextData);
    default: return null;
  }
}

/** The box a shape's picture occupies: its geometry (a line's decorations included) grown by half the stroke (a miter may reach
 *  further; the box is for fitting the canvas, not for clipping). */
export function shapeBox(typeId: string, data: unknown): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let points: Point[] | null;
  if (typeId === IMAGE_TYPE_ID || typeId === WALKTHROUGH_TYPE_ID) {
    const d = data as ImageData;
    return { minX: d.x, minY: d.y, maxX: d.x + d.width, maxY: d.y + d.height };
  }
  if (typeId === TEXT_TYPE_ID) {
    const corners = textFrameCorners(data as TextData);
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
  }
  if (isPathType(typeId)) {
    const line = data as LineData;
    points = linePolyline(line);
    for (const decoration of lineGeometry(line).decorations) {
      if (decoration.kind === "arrow") points.push(decoration.left, decoration.right);
      else points.push({ x: decoration.center.x - decoration.radius, y: decoration.center.y - decoration.radius }, { x: decoration.center.x + decoration.radius, y: decoration.center.y + decoration.radius });
    }
  } else if (typeId === CIRCLE_TYPE_ID) {
    const d = data as CircleData;
    points = [{ x: d.cx - d.radius, y: d.cy - d.radius }, { x: d.cx + d.radius, y: d.cy + d.radius }];
  } else {
    points = closedOutline(typeId, data);
  }
  if (!points || points.length === 0) return null;
  const style = data as StrokeStyle & Partial<Pick<ShapeStyle, "borderPosition">>;
  // A closed shape's border reaches out by the width when outside and not at all when inside; a line's is always centred.
  const half = isPathType(typeId) ? style.strokeWidth / 2 : Math.max(0, borderOffset({ strokeWidth: style.strokeWidth, borderPosition: style.borderPosition ?? "center" }) + style.strokeWidth / 2);
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { minX: Math.min(...xs) - half, minY: Math.min(...ys) - half, maxX: Math.max(...xs) + half, maxY: Math.max(...ys) + half };
}
