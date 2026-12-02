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
  return { floorId, area, offset: { x: assertNumber(offset.x, `${path}.offset.x`), y: assertNumber(offset.y, `${path}.offset.y`) } };
}
