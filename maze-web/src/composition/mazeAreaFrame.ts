import type { MazeAreaData } from "./mazeAreaData";
import { resizeCorner, type CornerResizeKeys } from "./cornerResize";

/** The frame of a maze area (GitHub issue #1104, `Specs/composition.md`): a rectangle on the middle of the area's picture box, whose
 *  size is `MazeAreaData.frame` (the picture box's own size when absent). Pure geometry, shared by the canvas and the editing. */

export interface FrameBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface FramePoint {
  x: number;
  y: number;
}

/** Smallest frame side, in world units: a frame cannot be dragged to nothing. */
export const MIN_AREA_FRAME_SIDE = 4;

/** The frame box around the centre of `picture`. */
export function areaFrameBox(picture: FrameBox, frame: MazeAreaData["frame"]): FrameBox {
  if (!frame) return { ...picture };
  const cx = (picture.minX + picture.maxX) / 2;
  const cy = (picture.minY + picture.maxY) / 2;
  return { minX: cx - frame.width / 2, maxX: cx + frame.width / 2, minY: cy - frame.height / 2, maxY: cy + frame.height / 2 };
}

export const AREA_FRAME_CORNER_IDS = ["corner0", "corner1", "corner2", "corner3"] as const;

/** The corners of a box, clockwise from the top left: `corner0`..`corner3`. */
export function areaFrameCorners(box: FrameBox): { id: string; x: number; y: number }[] {
  return [
    { id: "corner0", x: box.minX, y: box.minY },
    { id: "corner1", x: box.maxX, y: box.minY },
    { id: "corner2", x: box.maxX, y: box.maxY },
    { id: "corner3", x: box.minX, y: box.maxY },
  ];
}

/** The corner opposite to `cornerId`: it stays where it is while that corner is dragged. */
export function oppositeAreaCorner(box: FrameBox, cornerId: string): FramePoint | null {
  const index = AREA_FRAME_CORNER_IDS.indexOf(cornerId as (typeof AREA_FRAME_CORNER_IDS)[number]);
  if (index < 0) return null;
  const corner = areaFrameCorners(box)[(index + 2) % 4];
  return { x: corner.x, y: corner.y };
}

/** The area after its frame's corner is dragged to `p` with the opposite corner `fixed` staying put. The frame takes the box
 *  between them; the area stays in its middle, so the offset moves by the shift of the frame's centre. `currentFrame` is the
 *  frame box on the canvas before the drag. `keys` are the held Shift (grow about the centre) and Ctrl (keep the proportions), see `resizeCorner`. */
export function resizedAreaFrame(data: MazeAreaData, currentFrame: FrameBox, fixedCorner: FramePoint, pointer: FramePoint, keys: CornerResizeKeys = {}): MazeAreaData {
  const centre = { x: (currentFrame.minX + currentFrame.maxX) / 2, y: (currentFrame.minY + currentFrame.maxY) / 2 };
  const ratio = (currentFrame.maxX - currentFrame.minX) / Math.max(currentFrame.maxY - currentFrame.minY, 1e-9);
  const { fixed, to: p } = resizeCorner(fixedCorner, centre, pointer, { u: { x: 1, y: 0 }, v: { x: 0, y: 1 } }, ratio, keys);
  const minX = Math.min(fixed.x, p.x);
  const minY = Math.min(fixed.y, p.y);
  const width = Math.max(MIN_AREA_FRAME_SIDE, Math.abs(p.x - fixed.x));
  const height = Math.max(MIN_AREA_FRAME_SIDE, Math.abs(p.y - fixed.y));
  // A side held at the minimum grows away from the fixed corner.
  const left = p.x < fixed.x ? fixed.x - width : minX;
  const top = p.y < fixed.y ? fixed.y - height : minY;
  const cx = left + width / 2;
  const cy = top + height / 2;
  const shiftX = cx - (currentFrame.minX + currentFrame.maxX) / 2;
  const shiftY = cy - (currentFrame.minY + currentFrame.maxY) / 2;
  return { ...data, frame: { width, height }, offset: { x: data.offset.x + shiftX, y: data.offset.y + shiftY } };
}
