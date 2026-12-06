import type { StateCreator } from "zustand";
import type { MazeStore } from "../storeTypes";
import type { CompositionState, CompositionActions } from "../../composition/compositionTypes";
import { emptyComposition, movedInList, withElementAdded, withElementMoved, withElementPatched, withElementRemoved, type Composition } from "../../composition/compositionModel";
import { resolveElementType } from "../../composition/elementTypes";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "../../composition/mazeAreaData";

/** Resting value of the composition selection and panel; loading a project resets them. */
export const compositionTransientUi = {
  selectedCompositionElementId: null,
  compositionPanelOpen: false,
  compositionListOnTop: false,
  compositionEditOnTop: false,
  editingCompositionElementId: null,
  compositionEditPreview: false,
} satisfies Partial<CompositionState>;

export const DEFAULT_COMPOSITION_ID = "composition_1";

type FloorRef = { id: string; title: string };

/** A composition showing one floor whole: a single maze area named after the floor. */
function floorComposition(compositionId: string, elementId: string, floor: FloorRef): Composition {
  const data: MazeAreaData = { floorId: floor.id, area: null, offset: { x: 0, y: 0 } };
  const composition = emptyComposition(compositionId, floor.title);
  composition.elements.push({ id: elementId, type: MAZE_AREA_TYPE_ID, name: floor.title, visible: true, locked: false, data });
  return composition;
}

/** The state of a new project. With `firstFloor` the composition starts with one element: the whole of that floor, named after it
 *  (a new project starts showing its maze); without it the composition is empty. */
export function defaultCompositionState(firstFloor?: FloorRef): Pick<CompositionState, "compositions" | "activeCompositionId" | "nextCompositionNumber" | "nextElementNumber"> {
  return {
    compositions: [firstFloor ? floorComposition(DEFAULT_COMPOSITION_ID, "element_1", firstFloor) : emptyComposition(DEFAULT_COMPOSITION_ID, "Composition 1")],
    activeCompositionId: DEFAULT_COMPOSITION_ID,
    nextCompositionNumber: 2,
    nextElementNumber: firstFloor ? 2 : 1,
  };
}

/** The floor a composition shows: that of its first maze area, `null` when it has none. */
export function compositionFloorId(composition: Composition): string | null {
  const area = composition.elements.find((e) => e.type === MAZE_AREA_TYPE_ID);
  return area ? (area.data as MazeAreaData).floorId : null;
}

function activeOf(s: CompositionState): Composition | undefined {
  return s.compositions.find((c) => c.id === s.activeCompositionId);
}

/** Applies `edit` to the active composition; an edit that changes nothing leaves the state untouched. */
function editActive(s: CompositionState, edit: (c: Composition) => Composition): Pick<CompositionState, "compositions"> | Record<string, never> {
  const current = activeOf(s);
  if (!current) return {};
  const edited = edit(current);
  if (edited === current) return {};
  return { compositions: s.compositions.map((c) => (c === current ? edited : c)) };
}

/** Element editing is live and reverts when its panel closes any other way than "Confirm", which needs the element's composition
 *  to stay active: while an element is being edited the active composition cannot change (as the selection cannot). */
const compositionLocked = (s: CompositionState) => s.editingCompositionElementId !== null;

/** Switching the composition drops what belonged to the old one: selection, element editing, the shape preview. */
const compositionSwitchReset = {
  selectedCompositionElementId: null,
  editingCompositionElementId: null,
  compositionEditPreview: false,
} satisfies Partial<CompositionState>;

export const createCompositionSlice: StateCreator<MazeStore, [], [], CompositionState & CompositionActions> = (set, get) => ({
  ...defaultCompositionState(),
  ...compositionTransientUi,

  addComposition: () => set((s) => (compositionLocked(s) ? {} : {
    compositions: [...s.compositions, emptyComposition(`composition_${s.nextCompositionNumber}`, `Composition ${s.nextCompositionNumber}`)],
    activeCompositionId: `composition_${s.nextCompositionNumber}`,
    nextCompositionNumber: s.nextCompositionNumber + 1,
    ...compositionSwitchReset,
  })),
  removeComposition: (compositionId) => {
    const s = get();
    const index = s.compositions.findIndex((c) => c.id === compositionId);
    if (index < 0 || s.compositions.length <= 1) return;
    const compositions = s.compositions.filter((c) => c.id !== compositionId);
    if (s.activeCompositionId !== compositionId) {
      set({ compositions });
      return;
    }
    if (compositionLocked(s)) return;
    const next = compositions[Math.min(index, compositions.length - 1)];
    set({ compositions, activeCompositionId: next.id, ...compositionSwitchReset });
    const floorId = compositionFloorId(next);
    if (floorId !== null) get().setActiveFloorId(floorId);
  },
  renameComposition: (compositionId, name) => set((s) => {
    const trimmed = name.trim();
    const target = s.compositions.find((c) => c.id === compositionId);
    if (!target || trimmed === "" || trimmed === target.name) return {};
    return { compositions: s.compositions.map((c) => (c === target ? { ...c, name: trimmed } : c)) };
  }),
  moveComposition: (compositionId, toIndex) => set((s) => {
    const compositions = movedInList(s.compositions, s.compositions.findIndex((c) => c.id === compositionId), toIndex);
    return compositions === s.compositions ? {} : { compositions };
  }),
  duplicateComposition: (compositionId) => {
    const s = get();
    const index = s.compositions.findIndex((c) => c.id === compositionId);
    if (index < 0 || compositionLocked(s)) return;
    const source = s.compositions[index];
    let elementNumber = s.nextElementNumber;
    const copy: Composition = {
      id: `composition_${s.nextCompositionNumber}`,
      name: `${source.name} (${s.nextCompositionNumber})`,
      elements: source.elements.map((e) => ({ ...e, id: `element_${elementNumber++}` })),
    };
    const compositions = [...s.compositions];
    compositions.splice(index + 1, 0, copy);
    set({ compositions, activeCompositionId: copy.id, nextCompositionNumber: s.nextCompositionNumber + 1, nextElementNumber: elementNumber, ...compositionSwitchReset });
    const floorId = compositionFloorId(copy);
    if (floorId !== null) get().setActiveFloorId(floorId);
  },
  setActiveComposition: (compositionId) => {
    const s = get();
    const target = s.compositions.find((c) => c.id === compositionId);
    if (!target || compositionId === s.activeCompositionId || compositionLocked(s)) return;
    set({ activeCompositionId: compositionId, ...compositionSwitchReset });
    const floorId = compositionFloorId(target);
    if (floorId !== null) get().setActiveFloorId(floorId);
  },

  addCompositionElement: (typeId, init) => set((s) => {
    const type = resolveElementType(typeId);
    if (!type || (type.needsInit && !init)) return {};
    let data: unknown;
    try {
      data = init ? type.validateData(init.data, "data") : undefined;
    } catch {
      return {};
    }
    const ordinal = (activeOf(s)?.elements.filter((e) => e.type === typeId).length ?? 0) + 1;
    const id = `element_${s.nextElementNumber}`;
    const element = { id, type: typeId, name: init?.name?.trim() || type.defaultName(ordinal), visible: true, locked: false, data: init ? data : type.createData(ordinal) };
    return {
      ...editActive(s, (c) => withElementAdded(c, element)),
      nextElementNumber: s.nextElementNumber + 1,
      selectedCompositionElementId: id,
    };
  }),
  removeCompositionElement: (elementId) => set((s) => {
    if (activeOf(s)?.elements.find((e) => e.id === elementId)?.locked !== false) return {};
    return {
      ...editActive(s, (c) => withElementRemoved(c, elementId)),
      selectedCompositionElementId: s.selectedCompositionElementId === elementId ? null : s.selectedCompositionElementId,
    };
  }),
  moveCompositionElement: (elementId, toIndex) => set((s) => editActive(s, (c) => withElementMoved(c, elementId, toIndex))),
  renameCompositionElement: (elementId, name) => set((s) => {
    const trimmed = name.trim();
    const target = activeOf(s)?.elements.find((e) => e.id === elementId);
    if (!target || target.locked || trimmed === "" || trimmed === target.name) return {};
    return editActive(s, (c) => withElementPatched(c, elementId, { name: trimmed }));
  }),
  updateCompositionElementData: (elementId, data) => set((s) => {
    const target = activeOf(s)?.elements.find((e) => e.id === elementId);
    const type = target && resolveElementType(target.type);
    if (!target || !type || target.locked) return {};
    let valid: unknown;
    try {
      valid = type.validateData(data, "data");
    } catch {
      return {};
    }
    return editActive(s, (c) => withElementPatched(c, elementId, { data: valid }));
  }),
  setCompositionElementVisible: (elementId, visible) => set((s) => editActive(s, (c) => withElementPatched(c, elementId, { visible }))),
  setCompositionElementLocked: (elementId, locked) => set((s) => editActive(s, (c) => withElementPatched(c, elementId, { locked }))),
  selectCompositionElement: (elementId) => set((s) => (s.editingCompositionElementId === null ? { selectedCompositionElementId: elementId } : {})),
  startCompositionElementEdit: (elementId) => set({ editingCompositionElementId: elementId, selectedCompositionElementId: elementId }),
  endCompositionElementEdit: () => set({ editingCompositionElementId: null }),
  setCompositionPanelOnTop: (panel, onTop) => set(panel === "list" ? { compositionListOnTop: onTop } : { compositionEditOnTop: onTop }),
  // Closing the panel ends the editing it started: nothing stays selected (and so outlined on the canvas).
  setCompositionPanelOpen: (open) => set(open ? { compositionPanelOpen: true } : { compositionPanelOpen: false, editingCompositionElementId: null, selectedCompositionElementId: null, compositionEditPreview: false }),
  setCompositionEditPreview: (on) => set({ compositionEditPreview: on }),
});
