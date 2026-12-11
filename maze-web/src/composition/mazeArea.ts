import type { FieldConfig } from "../fieldConfig";
import { configAllCells } from "../domain/tessellationCells";
import { cellBounds } from "../domain/tessellationGeometry";
import { floorTopologyInfo, type TopologyInputs } from "../store/topologyInfo";
import { floorTessellationOf } from "../store/storeHelpers";
import type { MazeState } from "../store/storeTypes";
import type { CompositionElement } from "./compositionModel";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "./mazeAreaData";

/** What the area helpers read of the store. */
export type MazeAreaInputs = TopologyInputs & Pick<MazeState, "floors">;

/** Why an area element cannot be drawn: the floor was removed, the topology of the floor cannot be evaluated, or the
 *  part is no longer enclosed (edits or regeneration changed the gluings or the field). */
export type MazeAreaProblem = "floor_missing" | "unavailable" | "part_missing";

export type ResolvedMazeArea =
  | { ok: true; cells: [number, number][]; cfg: FieldConfig; whole: boolean }
  | { ok: false; problem: MazeAreaProblem };

/** The cells of an area element on its floor, in cell coordinates, or why there are none. */
export function resolveMazeArea(state: MazeAreaInputs, data: Pick<MazeAreaData, "floorId" | "area">): ResolvedMazeArea {
  const field = state.floorFields[data.floorId];
  if (!field) return { ok: false, problem: "floor_missing" };
  const cfg = floorTessellationOf(state, data.floorId);
  if (data.area === null) return { ok: true, cells: configAllCells(cfg, state.smoothPrimitives), cfg, whole: true };
  const info = floorTopologyInfo(state, data.floorId);
  if (!info.ok) return { ok: false, problem: "unavailable" };
  const part = info.info.areas.find((area) => area.index === data.area);
  return part ? { ok: true, cells: part.cells, cfg, whole: false } : { ok: false, problem: "part_missing" };
}

/** The problem of an area element without building its cells (a whole floor only has to exist). */
export function mazeAreaProblem(state: MazeAreaInputs, data: Pick<MazeAreaData, "floorId" | "area">): MazeAreaProblem | null {
  if (!state.floorFields[data.floorId]) return "floor_missing";
  if (data.area === null) return null;
  const info = floorTopologyInfo(state, data.floorId);
  if (!info.ok) return "unavailable";
  return info.info.areas.some((area) => area.index === data.area) ? null : "part_missing";
}

const wholeFloorCounts = new WeakMap<FieldConfig, Map<boolean, number>>();

/** How many cells an area has, or `null` when it does not resolve. A whole floor is counted once per field config: the
 *  list asks on every store update. */
export function mazeAreaCellCount(state: MazeAreaInputs, data: Pick<MazeAreaData, "floorId" | "area">): number | null {
  if (data.area !== null) {
    const resolved = resolveMazeArea(state, data);
    return resolved.ok ? resolved.cells.length : null;
  }
  if (!state.floorFields[data.floorId]) return null;
  const cfg = floorTessellationOf(state, data.floorId);
  let bySmooth = wholeFloorCounts.get(cfg);
  if (!bySmooth) wholeFloorCounts.set(cfg, (bySmooth = new Map()));
  let count = bySmooth.get(state.smoothPrimitives);
  if (count === undefined) bySmooth.set(state.smoothPrimitives, (count = configAllCells(cfg, state.smoothPrimitives).length));
  return count;
}

/** One floor with the parts of it that can be added as areas, for the add dialog. `part` numbers them from 1. */
export interface FloorAreas {
  floorId: string;
  title: string;
  parts: { index: number; part: number; cells: number }[];
}

export function listFloorAreas(state: MazeAreaInputs): FloorAreas[] {
  return state.floors.map((floor) => {
    const info = floorTopologyInfo(state, floor.id);
    const parts = info.ok ? info.info.areas.map((area, i) => ({ index: area.index, part: i + 1, cells: area.cells.length })) : [];
    return { floorId: floor.id, title: floor.title, parts };
  });
}

/** The floors with their enclosed parts, as the auto compositions are built from them (`FloorRef`). */
export function autoFloorRefs(state: MazeAreaInputs): { id: string; title: string; parts: { index: number; part: number }[] }[] {
  return listFloorAreas(state).map((floor) => ({ id: floor.floorId, title: floor.title, parts: floor.parts.map(({ index, part }) => ({ index, part })) }));
}

const AREA_GAP_RATIO = 0.1;
const MIN_AREA_GAP = 20;

/** Where a new area goes so that it does not overlap the areas already on the canvas: the first one stays where its cells
 *  lie, each next one is put to the right of all the others with its top aligned to theirs. The user moves it from there. */
export function defaultAreaOffset(
  state: MazeAreaInputs,
  existing: readonly CompositionElement[],
  data: Pick<MazeAreaData, "floorId" | "area">,
): { x: number; y: number } {
  const placed = existing.flatMap((element) => {
    if (element.type !== MAZE_AREA_TYPE_ID) return [];
    const placedData = element.data as MazeAreaData;
    const resolved = resolveMazeArea(state, placedData);
    if (!resolved.ok || resolved.cells.length === 0) return [];
    const box = cellBounds(resolved.cells, resolved.cfg);
    return [{ right: box.maxX + placedData.offset.x, top: box.minY + placedData.offset.y }];
  });
  if (placed.length === 0) return { x: 0, y: 0 };
  const own = resolveMazeArea(state, data);
  if (!own.ok || own.cells.length === 0) return { x: 0, y: 0 };
  const box = cellBounds(own.cells, own.cfg);
  const gap = Math.max(MIN_AREA_GAP, (box.maxX - box.minX) * AREA_GAP_RATIO);
  return { x: Math.max(...placed.map((p) => p.right)) + gap - box.minX, y: Math.min(...placed.map((p) => p.top)) - box.minY };
}
