import type { Composition } from "./compositionModel";

/** What an element is created from when its type cannot make it alone (a maze area needs its floor and part). */
export interface CompositionElementInit {
  data: unknown;
  name?: string;
}

export interface CompositionState {
  compositions: Composition[];
  /** Always names an entry of `compositions`, which is never empty. */
  activeCompositionId: string;
  nextCompositionNumber: number;
  nextElementNumber: number;
  /** Selected element of the active composition; `null` while none is. */
  selectedCompositionElementId: string | null;
  compositionPanelOpen: boolean;
}

export interface CompositionActions {
  /** Appends a new element of registered type `typeId` on top of the active composition and selects it. A type that
   *  needs `init` (`needsInit`) is added only with it: its validated `data` and, optionally, its name. */
  addCompositionElement: (typeId: string, init?: CompositionElementInit) => void;
  removeCompositionElement: (elementId: string) => void;
  /** Moves an element to `toIndex` in the z-order (bottom is 0). */
  moveCompositionElement: (elementId: string, toIndex: number) => void;
  renameCompositionElement: (elementId: string, name: string) => void;
  /** Replaces the `data` of an element with `data`, validated by its type; locked elements, unknown ids and refused data
   *  change nothing. `data` is replaced, never mutated (the canvas layer keeps a display per data object). */
  updateCompositionElementData: (elementId: string, data: unknown) => void;
  setCompositionElementVisible: (elementId: string, visible: boolean) => void;
  setCompositionElementLocked: (elementId: string, locked: boolean) => void;
  selectCompositionElement: (elementId: string | null) => void;
  setCompositionPanelOpen: (open: boolean) => void;
}
