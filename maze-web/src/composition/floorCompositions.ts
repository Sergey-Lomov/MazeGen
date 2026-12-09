import { emptyComposition, type Composition, type CompositionElement } from "./compositionModel";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "./mazeAreaData";
import type { CompositionState } from "./compositionTypes";
import { GRID_TYPE_ID, defaultGridData, gridElementName } from "./gridData";

export type FloorRef = { id: string; title: string };

type CompositionCore = Pick<CompositionState, "compositions" | "activeCompositionId" | "nextCompositionNumber" | "nextElementNumber">;

/** The maze area of a composition that is exactly one maze area showing a whole floor, under which a grid element may lie (the
 *  bottom one); `null` for any other composition. */
function wholeFloorArea(composition: Composition): CompositionElement | null {
  const [first, second] = composition.elements;
  if (composition.elements.length === 2 && first.type !== GRID_TYPE_ID) return null;
  if (composition.elements.length > 2 || composition.elements.length === 0) return null;
  const element = second ?? first;
  if (element.type !== MAZE_AREA_TYPE_ID) return null;
  const data = element.data as MazeAreaData;
  return data.area === null && data.offset.x === 0 && data.offset.y === 0 ? element : null;
}

/** The floor of a composition that is exactly one maze area showing a whole floor (a grid element may lie under it); `null` for any other composition. */
export function wholeFloorOf(composition: Composition): string | null {
  const area = wholeFloorArea(composition);
  return area && (area.data as MazeAreaData).floorId;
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
  const compositions = floors.map((floor): Composition => {
    const existing = state.compositions.find((c) => !taken.has(c.id) && wholeFloorOf(c) === floor.id);
    if (existing) {
      taken.add(existing.id);
      const element = wholeFloorArea(existing)!;
      const hasGrid = existing.elements.length === 2;
      if (hasGrid && existing.name === floor.title && element.name === floor.title && element.visible && !element.locked) return existing;
      // The grid element is the bottom one; a composition without it (made before the element existed) gets one.
      const grid = hasGrid ? existing.elements[0] : newGridElement(`element_${nextElementNumber++}`);
      return { ...existing, name: floor.title, elements: [grid, { ...element, name: floor.title, visible: true, locked: false }] };
    }
    const composition = emptyComposition(`composition_${nextCompositionNumber++}`, floor.title);
    const data: MazeAreaData = { floorId: floor.id, area: null, offset: { x: 0, y: 0 } };
    composition.elements.push(newGridElement(`element_${nextElementNumber++}`));
    composition.elements.push({ id: `element_${nextElementNumber++}`, type: MAZE_AREA_TYPE_ID, name: floor.title, visible: true, locked: false, rotation: 0, data });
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
