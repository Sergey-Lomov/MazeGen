import { emptyComposition, type Composition, type CompositionElement } from "./compositionModel";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "./mazeAreaData";
import type { CompositionState } from "./compositionTypes";
import { GRID_TYPE_ID, defaultGridData, gridElementName } from "./gridData";
import * as m from "~/paraglide/messages";

export type FloorRef = {
  id: string;
  title: string;
  /** The enclosed parts of the floor (core's area indexes, numbered from 1 in `part`). A floor with two or more is made of them, one
   *  maze area each, at the places they have on the field; without them the floor is one whole area. */
  parts?: readonly { index: number; part: number }[];
};

/** The backdrop radius, in cell sides, of an area made of a part of a floor. */
const PART_BACKDROP_RADIUS = 1;

type CompositionCore = Pick<CompositionState, "compositions" | "activeCompositionId" | "nextCompositionNumber" | "nextElementNumber">;

/** The maze areas of a floor's auto composition: its parts when there are several, else the whole floor (`area` null). */
function floorAreas(floor: FloorRef): { area: number | null; name: string }[] {
  const parts = floor.parts ?? [];
  if (parts.length < 2) return [{ area: null, name: floor.title }];
  return parts.map((p) => ({ area: p.index, name: m["composition.area.name_part"]({ floor: floor.title, part: p.part }) }));
}

/** The floor and areas of a composition that is only maze areas of one floor, each at its own place on the field (offset 0), under
 *  which a grid element may lie (the bottom one); `null` for any other composition. */
function autoFloorAreas(composition: Composition): { floorId: string; areas: CompositionElement[]; grid: CompositionElement | null } | null {
  const [first, ...rest] = composition.elements;
  const grid = first?.type === GRID_TYPE_ID ? first : null;
  const areas = grid ? rest : composition.elements;
  if (areas.length === 0 || !areas.every((e) => e.type === MAZE_AREA_TYPE_ID)) return null;
  const floorId = (areas[0].data as MazeAreaData).floorId;
  const same = areas.every((e) => {
    const data = e.data as MazeAreaData;
    return data.floorId === floorId && data.offset.x === 0 && data.offset.y === 0;
  });
  return same ? { floorId, areas, grid } : null;
}

/** The floor of a composition that is exactly one maze area showing a whole floor (a grid element may lie under it); `null` for any other composition. */
export function wholeFloorOf(composition: Composition): string | null {
  const found = autoFloorAreas(composition);
  return found && found.areas.length === 1 && (found.areas[0].data as MazeAreaData).area === null ? found.floorId : null;
}

function newGridElement(id: string): CompositionElement {
  return { id, type: GRID_TYPE_ID, name: gridElementName(1), visible: true, locked: false, rotation: 0, data: defaultGridData() };
}

/** Floor compositions for `floors`, in floor order, keeping the ids of those already there (a floor's composition survives
 *  its floor being renamed or moved) and numbering new ones from the counters. The active composition stays active while it
 *  survives, else the first one is. Returns `state` itself when nothing changes. */
export function autoFloorCompositions(state: CompositionCore, floors: readonly FloorRef[]): CompositionCore {
  let nextCompositionNumber = state.nextCompositionNumber;
  let nextElementNumber = state.nextElementNumber;
  const taken = new Set<string>();
  const newAreaElements = (floor: FloorRef): CompositionElement[] => floorAreas(floor).map(({ area, name }) => {
    // A part of a floor is drawn with a radius backdrop, as the add dialog does, so neighbouring parts do not paint over each other.
    const data: MazeAreaData = { floorId: floor.id, area, offset: { x: 0, y: 0 }, ...(area !== null && { backdropRadius: PART_BACKDROP_RADIUS }) };
    return { id: `element_${nextElementNumber++}`, type: MAZE_AREA_TYPE_ID, name, visible: true, locked: false, rotation: 0, data };
  });
  const compositions = floors.map((floor): Composition => {
    const wanted = floorAreas(floor);
    const existing = state.compositions.find((c) => !taken.has(c.id) && autoFloorAreas(c)?.floorId === floor.id);
    if (existing) {
      taken.add(existing.id);
      const found = autoFloorAreas(existing)!;
      const sameAreas = found.areas.length === wanted.length && found.areas.every((e, i) => (e.data as MazeAreaData).area === wanted[i].area);
      const grid = found.grid ?? newGridElement(`element_${nextElementNumber++}`);
      if (!sameAreas) return { ...existing, name: floor.title, elements: [grid, ...newAreaElements(floor)] };
      const settled = found.areas.every((e, i) => e.name === wanted[i].name && e.visible && !e.locked);
      if (found.grid && existing.name === floor.title && settled) return existing;
      // The grid element is the bottom one; a composition without it (made before the element existed) gets one.
      return { ...existing, name: floor.title, elements: [grid, ...found.areas.map((e, i) => ({ ...e, name: wanted[i].name, visible: true, locked: false }))] };
    }
    const composition = emptyComposition(`composition_${nextCompositionNumber++}`, floor.title);
    composition.elements.push(newGridElement(`element_${nextElementNumber++}`));
    composition.elements.push(...newAreaElements(floor));
    return composition;
  });
  const activeCompositionId = compositions.some((c) => c.id === state.activeCompositionId) ? state.activeCompositionId : (compositions[0]?.id ?? state.activeCompositionId);
  const unchanged = compositions.length === state.compositions.length
    && compositions.every((c, i) => c === state.compositions[i])
    && activeCompositionId === state.activeCompositionId;
  return unchanged ? state : { compositions, activeCompositionId, nextCompositionNumber, nextElementNumber };
}

/** Whether the compositions are exactly the floor compositions (a user's own work is lost when they are replaced). */
export function matchesAutoCompositions(state: CompositionCore, floors: readonly FloorRef[]): boolean {
  return autoFloorCompositions(state, floors) === state;
}
