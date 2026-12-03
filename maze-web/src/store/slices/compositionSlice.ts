import type { StateCreator } from "zustand";
import type { MazeStore } from "../storeTypes";
import type { CompositionState, CompositionActions } from "../../composition/compositionTypes";
import { emptyComposition, withElementAdded, withElementMoved, withElementPatched, withElementRemoved, type Composition } from "../../composition/compositionModel";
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

/** The state of a new project. With `firstFloor` the composition starts with one element: the whole of that floor, named after it
 *  (a new project starts showing its maze); without it the composition is empty. */
export function defaultCompositionState(firstFloor?: { id: string; title: string }): Pick<CompositionState, "compositions" | "activeCompositionId" | "nextCompositionNumber" | "nextElementNumber"> {
  const composition = emptyComposition(DEFAULT_COMPOSITION_ID, "Composition 1");
  if (firstFloor) {
    const data: MazeAreaData = { floorId: firstFloor.id, area: null, offset: { x: 0, y: 0 } };
    composition.elements.push({ id: "element_1", type: MAZE_AREA_TYPE_ID, name: firstFloor.title, visible: true, locked: false, data });
  }
  return {
    compositions: [composition],
    activeCompositionId: DEFAULT_COMPOSITION_ID,
    nextCompositionNumber: 2,
    nextElementNumber: firstFloor ? 2 : 1,
  };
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

export const createCompositionSlice: StateCreator<MazeStore, [], [], CompositionState & CompositionActions> = (set) => ({
  ...defaultCompositionState(),
  ...compositionTransientUi,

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
