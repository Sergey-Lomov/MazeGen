import { assertNumber, assertObject, assertString } from "../validation/validatePrimitives";

export const MAZE_AREA_TYPE_ID = "maze_area";

/** Data of a maze area element (GitHub issue #1100, `Specs/composition.md`): a floor, or one part of it enclosed by
 *  topological gluings, placed on the main canvas. */
export interface MazeAreaData {
  floorId: string;
  /** The part of the floor: its `EnclosedArea.index` in core (`topology_info().areas`). `null` is the whole floor. */
  area: number | null;
  /** Translation of the area's picture from where its cells lie on the floor, in the canvas's world units. */
  offset: { x: number; y: number };
  /** The size of the area's frame, in world units; absent is the area's own box. The frame sits on the middle of the picture's box: the
   *  area is drawn in its centre and the mode's background and grid fill the rest of the frame (GitHub issue #1104). */
  frame?: { width: number; height: number };
  /** How far around the area's cells the mode's background and grid are drawn, in cell sides (GitHub issue #1122); absent fills the
   *  whole frame. The frame bounds the backdrop in either case. */
  backdropRadius?: number;
}

export function validateMazeAreaData(raw: unknown, path: string): MazeAreaData {
  const obj = assertObject(raw, path);
  const floorId = assertString(obj.floorId, `${path}.floorId`);
  let area: number | null = null;
  if (obj.area !== null) {
    area = assertNumber(obj.area, `${path}.area`);
    if (!Number.isInteger(area) || area < 0) throw new Error(`Expected ${path}.area to be null or a non-negative integer`);
  }
  const offset = assertObject(obj.offset, `${path}.offset`);
  const result: MazeAreaData = { floorId, area, offset: { x: assertNumber(offset.x, `${path}.offset.x`), y: assertNumber(offset.y, `${path}.offset.y`) } };
  if (obj.frame !== undefined) {
    const frame = assertObject(obj.frame, `${path}.frame`);
    const width = assertNumber(frame.width, `${path}.frame.width`);
    const height = assertNumber(frame.height, `${path}.frame.height`);
    if (!(width > 0) || !(height > 0)) throw new Error(`Expected ${path}.frame to have a positive width and height`);
    result.frame = { width, height };
  }
  if (obj.backdropRadius !== undefined) {
    const radius = assertNumber(obj.backdropRadius, `${path}.backdropRadius`);
    if (!(radius >= 0)) throw new Error(`Expected ${path}.backdropRadius to be a non-negative number`);
    result.backdropRadius = radius;
  }
  return result;
}

/** The radius a "Radius" backdrop starts from when it is picked. */
export const DEFAULT_BACKDROP_RADIUS = 2;
