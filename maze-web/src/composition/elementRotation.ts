import { GRID_TYPE_ID } from "./gridData";
import { CIRCLE_TYPE_ID, type Point } from "./shapeData";

/** An axis-aligned box in world units. */
export interface RotationBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** What turns an element: `rotation` degrees clockwise around `centre`, the centre of the element's unrotated box. */
export interface RotationFrame {
  centre: Point;
  rotation: number;
}

/** Shift snaps a dragged rotation to multiples of this many degrees. */
const ROTATION_SNAP_STEP = 15;

/** A circle looks the same turned and a grid is the lattice itself: every other element can be rotated. */
export function isRotatable(typeId: string): boolean {
  return typeId !== GRID_TYPE_ID && typeId !== CIRCLE_TYPE_ID;
}

/** A rotation in degrees brought into `[0, 360)`; a value that is not a finite number is 0. */
export function normalizeRotation(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  // Already in range: arithmetic would only add floating point noise to a value rounded on purpose.
  if (degrees >= 0 && degrees < 360) return degrees;
  const turned = ((degrees % 360) + 360) % 360;
  // A negative fraction of a degree rounds up to exactly 360 in floating point.
  return turned >= 360 ? 0 : turned;
}

/** The rotation snapped to the nearest multiple of `step`, brought into `[0, 360)`. */
export function snapRotation(degrees: number, step = ROTATION_SNAP_STEP): number {
  return normalizeRotation(Math.round(degrees / step) * step);
}

export function boxCentre(box: RotationBox): Point {
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
}

/** `p` turned by `degrees` clockwise (screen Y down) around `centre`. */
export function rotatePoint(p: Point, centre: Point, degrees: number): Point {
  if (degrees === 0) return p;
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - centre.x;
  const dy = p.y - centre.y;
  return { x: centre.x + dx * cos - dy * sin, y: centre.y + dx * sin + dy * cos };
}

/** A point of the element's own (unrotated) frame, as it lies on the canvas. */
export function toWorld(frame: RotationFrame | null, p: Point): Point {
  return frame ? rotatePoint(p, frame.centre, frame.rotation) : p;
}

/** A point of the canvas, as it lies in the element's own (unrotated) frame: the pointer turned back. */
export function toLocal(frame: RotationFrame | null, p: Point): Point {
  return frame ? rotatePoint(p, frame.centre, -frame.rotation) : p;
}

/** The box's corners, clockwise from the top-left one. */
export function boxCorners(box: RotationBox): Point[] {
  return [{ x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY }, { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY }];
}

/** The box of a point list. */
export function pointsBox(points: readonly Point[]): RotationBox {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** The box a box occupies on the canvas once turned by the frame. */
export function worldBox(frame: RotationFrame | null, box: RotationBox): RotationBox {
  return frame ? pointsBox(boxCorners(box).map((p) => toWorld(frame, p))) : box;
}

/** The angle of the pointer `p` seen from `centre`, in degrees clockwise from straight up, which is where the rotation handle sits
 *  at rotation 0: the rotation the element must take for its handle to lie under the pointer. */
export function angleFromCentre(centre: Point, p: Point): number {
  return normalizeRotation((Math.atan2(p.x - centre.x, centre.y - p.y) * 180) / Math.PI);
}

/** The shift an edited element needs so that its unchanged points keep their place on the canvas, and the edited point lands under the
 *  pointer that was turned back with the old centre: turning is around the box's centre, which an edit moves from `before` to `after`.
 *  Translate the edited data by this. */
export function rotationCompensation(rotation: number, before: Point, after: Point): Point {
  if (rotation === 0) return { x: 0, y: 0 };
  const delta = { x: after.x - before.x, y: after.y - before.y };
  const moved = rotatePoint(delta, { x: 0, y: 0 }, rotation);
  return { x: moved.x - delta.x, y: moved.y - delta.y };
}

/** A canvas viewport as `[x, y, w, h, scale]` (the screen offset of the world origin, the screen size, the scale). */
export type ViewportTuple = [number, number, number, number, number];

/** The viewport an element turned by `frame` sees in its own frame: the box of the screen rectangle turned back. What the element
 *  draws outside it is off the screen, so a display that culls to its viewport draws everything that shows. */
export function turnedViewport(viewport: ViewportTuple, frame: RotationFrame | null): ViewportTuple {
  if (!frame) return viewport;
  const [x, y, w, h, scale] = viewport;
  const screen = { minX: -x / scale, minY: -y / scale, maxX: (-x + w) / scale, maxY: (-y + h) / scale };
  const box = pointsBox(boxCorners(screen).map((p) => toLocal(frame, p)));
  return [-box.minX * scale, -box.minY * scale, (box.maxX - box.minX) * scale, (box.maxY - box.minY) * scale, scale];
}
