import type { StateCreator } from "zustand";
import type { MazeStore } from "../storeTypes";
import type { CompositionState, CompositionActions } from "../../composition/compositionTypes";
import { emptyComposition, movedInList, withElementAdded, withElementMoved, withElementPatched, withElementRemoved, type Composition } from "../../composition/compositionModel";
import { GRID_TYPE_ID } from "../../composition/gridData";
import { isRotatable, normalizeRotation } from "../../composition/elementRotation";
import { resolveElementType } from "../../composition/elementTypes";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "../../composition/mazeAreaData";
import { planCompactComposition } from "../../composition/compactComposition";
import { autoFloorRefs } from "../../composition/mazeArea";
import { autoFloorCompositions, type FloorRef } from "../../composition/floorCompositions";
import { DEFAULT_COMPOSITION_GRID, DEFAULT_SNAP_SETTINGS } from "../../composition/compositionGrid";

/** Resting value of the composition selection and panel; loading a project resets them. */
export const compositionTransientUi = {
  selectedCompositionElementId: null,
  compositionPanelOpen: true,
  compositionEditOnTop: false,
  compositionTool: null,
  compositionToolSticky: false,
  compositionPlacement: null,
  editingCompositionElementId: null,
  compositionEditPreview: false,
  compositionSnap: DEFAULT_SNAP_SETTINGS,
  compositionControlGrid: false,
  compositionGridSync: true,
} satisfies Partial<CompositionState>;

export const DEFAULT_COMPOSITION_ID = "composition_1";

/** The state of a new project, and of a reset: one composition per floor, each showing its whole floor (`autoFloorCompositions`,
 *  the code that keeps auto compositions up to date). Without floors the single composition is empty and auto compositions are off. */
export function defaultCompositionState(floors: readonly FloorRef[] = []): Pick<CompositionState, "compositions" | "activeCompositionId" | "nextCompositionNumber" | "nextElementNumber" | "autoCompositions"> {
  if (floors.length === 0) {
    return { autoCompositions: false, compositions: [emptyComposition(DEFAULT_COMPOSITION_ID, "Composition 1")], activeCompositionId: DEFAULT_COMPOSITION_ID, nextCompositionNumber: 2, nextElementNumber: 1 };
  }
  const { compositions, nextCompositionNumber, nextElementNumber } = autoFloorCompositions({ compositions: [], activeCompositionId: "", nextCompositionNumber: 1, nextElementNumber: 1 }, floors);
  return { autoCompositions: true, compositions, activeCompositionId: compositions[0].id, nextCompositionNumber, nextElementNumber };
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

/** `elementId` when that element of the active composition has an edit panel (it is neither locked nor owned by auto compositions), else `null`. */
const editableElementId = (s: CompositionState, elementId: string | null): string | null => {
  const target = elementId === null ? undefined : activeOf(s)?.elements.find((e) => e.id === elementId);
  return target && !target.locked && (!frozen(s) || target.type === GRID_TYPE_ID) ? target.id : null;
};

/** Switching the composition drops what belonged to the old one: selection, element editing, the shape preview. */
const compositionSwitchReset = {
  selectedCompositionElementId: null,
  editingCompositionElementId: null,
  compositionEditPreview: false,
} satisfies Partial<CompositionState>;

/** The print position follows the auto compositions switch while the user has not chosen one (`PrintExportSettings.anchorChosen`): centred
 *  while they are on, the original one (the sheet built around the zero point, as on the Compositions card) when the user plans the composition. */
function untouchedPrintAnchorFor(s: MazeStore, auto: boolean): Pick<MazeStore, "pngExportSettings"> | Record<string, never> {
  const print = s.pngExportSettings.print;
  const anchor = auto ? "center" : "origin";
  if (print.anchorChosen || print.anchor === anchor) return {};
  return { pngExportSettings: { ...s.pngExportSettings, print: { ...print, anchor } } };
}

/** While auto compositions are on, the compositions and their elements are owned by it and cannot be edited. */
const frozen = (s: CompositionState) => s.autoCompositions;

export const createCompositionSlice: StateCreator<MazeStore, [], [], CompositionState & CompositionActions> = (set, get) => {
  /** Shows the floor of the active composition (when it has one) so the exporter and the frame follow what the canvas shows. */
  const showActiveCompositionFloor = () => {
    const s = get();
    const active = s.compositions.find((c) => c.id === s.activeCompositionId);
    const floorId = active ? compositionFloorId(active) : null;
    if (floorId !== null && floorId !== s.activeFloorId) s.setActiveFloorId(floorId);
  };
  /** Replaces the compositions with the floors' ones; a change of the active composition resets what belonged to the old one. */
  const applyAutoCompositions = () => {
    const s = get();
    const synced = autoFloorCompositions(s, autoFloorRefs(s));
    if (synced === s) return;
    set({ ...synced, ...(synced.activeCompositionId === s.activeCompositionId ? {} : compositionSwitchReset) });
    showActiveCompositionFloor();
  };
  return {
  ...defaultCompositionState(),
  showCompositionPaperLayout: true,
  ...compositionTransientUi,
  setAutoCompositions: (on) => {
    if (get().autoCompositions === on) return;
    // Replacing the compositions drops the selection and the element editing like a switch of the active composition.
    set((s) => ({ autoCompositions: on, ...(on ? compositionSwitchReset : {}), ...untouchedPrintAnchorFor(s, on) }));
    if (on) applyAutoCompositions();
  },
  updateAutoCompositions: () => {
    if (get().autoCompositions) applyAutoCompositions();
  },
  resetCompositions: () => {
    const s = get();
    if (frozen(s) || s.floors.length === 0) return;
    set({ ...defaultCompositionState(s.floors), autoCompositions: false, ...compositionSwitchReset, ...untouchedPrintAnchorFor(s, false) });
    showActiveCompositionFloor();
  },

  addComposition: () => set((s) => (frozen(s) ? {} : {
    compositions: [...s.compositions, emptyComposition(`composition_${s.nextCompositionNumber}`, `Composition ${s.nextCompositionNumber}`)],
    activeCompositionId: `composition_${s.nextCompositionNumber}`,
    nextCompositionNumber: s.nextCompositionNumber + 1,
    ...compositionSwitchReset,
  })),
  removeComposition: (compositionId) => {
    const s = get();
    const index = s.compositions.findIndex((c) => c.id === compositionId);
    if (index < 0 || s.compositions.length <= 1 || frozen(s)) return;
    const compositions = s.compositions.filter((c) => c.id !== compositionId);
    if (s.activeCompositionId !== compositionId) {
      set({ compositions });
      return;
    }
    const next = compositions[Math.min(index, compositions.length - 1)];
    set({ compositions, activeCompositionId: next.id, ...compositionSwitchReset });
    const floorId = compositionFloorId(next);
    if (floorId !== null) get().setActiveFloorId(floorId);
  },
  renameComposition: (compositionId, name) => set((s) => {
    const trimmed = name.trim();
    const target = s.compositions.find((c) => c.id === compositionId);
    if (frozen(s) || !target || trimmed === "" || trimmed === target.name) return {};
    return { compositions: s.compositions.map((c) => (c === target ? { ...c, name: trimmed } : c)) };
  }),
  moveComposition: (compositionId, toIndex) => set((s) => {
    if (frozen(s)) return {};
    const compositions = movedInList(s.compositions, s.compositions.findIndex((c) => c.id === compositionId), toIndex);
    return compositions === s.compositions ? {} : { compositions };
  }),
  duplicateComposition: (compositionId) => {
    const s = get();
    const index = s.compositions.findIndex((c) => c.id === compositionId);
    if (index < 0 || frozen(s)) return;
    const source = s.compositions[index];
    let elementNumber = s.nextElementNumber;
    const copy: Composition = {
      id: `composition_${s.nextCompositionNumber}`,
      name: `${source.name} (${s.nextCompositionNumber})`,
      elements: source.elements.map((e) => ({ ...e, id: `element_${elementNumber++}` })),
      ...(source.grid && { grid: source.grid }),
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
    if (!target || compositionId === s.activeCompositionId) return;
    set({ activeCompositionId: compositionId, ...compositionSwitchReset });
    const floorId = compositionFloorId(target);
    if (floorId !== null) get().setActiveFloorId(floorId);
  },

  addCompositionElement: (typeId, init) => set((s) => {
    const type = resolveElementType(typeId);
    if (frozen(s) || !type || (type.needsInit && !init)) return {};
    let data: unknown;
    try {
      data = init ? type.validateData(init.data, "data") : undefined;
    } catch {
      return {};
    }
    const ordinal = (activeOf(s)?.elements.filter((e) => e.type === typeId).length ?? 0) + 1;
    const id = `element_${s.nextElementNumber}`;
    const element = { id, type: typeId, name: init?.name?.trim() || type.defaultName(ordinal), visible: true, locked: false, rotation: 0, data: init ? data : type.createData(ordinal) };
    return {
      ...editActive(s, (c) => withElementAdded(c, element)),
      nextElementNumber: s.nextElementNumber + 1,
      selectedCompositionElementId: id,
    };
  }),
  removeCompositionElement: (elementId) => set((s) => {
    if (frozen(s) || activeOf(s)?.elements.find((e) => e.id === elementId)?.locked !== false) return {};
    return {
      ...editActive(s, (c) => withElementRemoved(c, elementId)),
      selectedCompositionElementId: s.selectedCompositionElementId === elementId ? null : s.selectedCompositionElementId,
    };
  }),
  moveCompositionElement: (elementId, toIndex) => set((s) => (frozen(s) ? {} : editActive(s, (c) => withElementMoved(c, elementId, toIndex)))),
  renameCompositionElement: (elementId, name) => set((s) => {
    const trimmed = name.trim();
    const target = activeOf(s)?.elements.find((e) => e.id === elementId);
    if (frozen(s) || !target || target.locked || trimmed === "" || trimmed === target.name) return {};
    return editActive(s, (c) => withElementPatched(c, elementId, { name: trimmed }));
  }),
  updateCompositionElementData: (elementId, data) => set((s) => {
    const target = activeOf(s)?.elements.find((e) => e.id === elementId);
    const type = target && resolveElementType(target.type);
    // A grid element is the one part of an auto composition that stays editable: where its lattice lies is the user's to set.
    if ((frozen(s) && target?.type !== GRID_TYPE_ID) || !target || !type || target.locked) return {};
    let valid: unknown;
    try {
      valid = type.validateData(data, "data");
    } catch {
      return {};
    }
    return editActive(s, (c) => withElementPatched(c, elementId, { data: valid }));
  }),
  setCompositionElementRotation: (elementId, rotation) => set((s) => {
    const target = activeOf(s)?.elements.find((e) => e.id === elementId);
    if (frozen(s) || !target || target.locked || !isRotatable(target.type)) return {};
    return editActive(s, (c) => withElementPatched(c, elementId, { rotation: normalizeRotation(rotation) }));
  }),
  compactCompositionFaces: (target, boxOf) => set((s) => {
    const active = activeOf(s);
    if (frozen(s) || !active) return {};
    const plan = planCompactComposition(s, active.elements, { ...target, aspect: Number.isFinite(target.aspect) && target.aspect > 0 ? target.aspect : 1 }, boxOf);
    if (!plan.ok) return {};
    return editActive(s, (c) => plan.updates.reduce((next, u) => {
      const target = next.elements.find((e) => e.id === u.elementId);
      return target ? withElementPatched(next, u.elementId, { rotation: u.rotation, data: { ...(target.data as MazeAreaData), offset: u.offset, ...(u.backdropRadius !== undefined && { backdropRadius: u.backdropRadius }) } }) : next;
    }, c));
  }),
  setCompositionElementVisible: (elementId, visible) => set((s) => (frozen(s) ? {} : editActive(s, (c) => withElementPatched(c, elementId, { visible })))),
  setCompositionElementLocked: (elementId, locked) => set((s) => (frozen(s) ? {} : editActive(s, (c) => withElementPatched(c, elementId, { locked })))),
  // An open edit panel follows the selection, as long as the new element can be edited.
  selectCompositionElement: (elementId) => set((s) => ({ selectedCompositionElementId: elementId, ...(s.editingCompositionElementId !== null && { editingCompositionElementId: editableElementId(s, elementId) }) })),
  startCompositionElementEdit: (elementId) => set((s) => (frozen(s) && activeOf(s)?.elements.find((e) => e.id === elementId)?.type !== GRID_TYPE_ID ? {} : { editingCompositionElementId: elementId, selectedCompositionElementId: elementId })),
  endCompositionElementEdit: () => set({ editingCompositionElementId: null }),
  setCompositionEditOnTop: (onTop) => set({ compositionEditOnTop: onTop }),
  setCompositionTool: (tool, sticky = false) => set({ compositionTool: tool, compositionToolSticky: tool !== null && sticky }),
  setCompositionPlacement: (placement) => set({ compositionPlacement: placement }),
  // Closing the list ends the editing it started; the selection stays, it belongs to the card (the canvas acts without the list).
  setCompositionPanelOpen: (open) => set(open ? { compositionPanelOpen: true } : { compositionPanelOpen: false, editingCompositionElementId: null, compositionEditPreview: false }),
  setCompositionEditPreview: (on) => set({ compositionEditPreview: on }),
  setCompositionGrid: (patch) => set((s) => {
    if (frozen(s)) return {};
    return editActive(s, (c) => ({ ...c, grid: { ...(c.grid ?? DEFAULT_COMPOSITION_GRID), ...patch } }));
  }),
  setCompositionControlGrid: (on) => set({ compositionControlGrid: on }),
  setCompositionGridSync: (on) => set({ compositionGridSync: on }),
  setShowCompositionPaperLayout: (on) => set({ showCompositionPaperLayout: on }),
  setCompositionSnap: (patch) => set((s) => ({ compositionSnap: { ...s.compositionSnap, ...patch } })),
};
};
