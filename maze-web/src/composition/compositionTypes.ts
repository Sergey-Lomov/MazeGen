import type { Composition, CompositionElement } from "./compositionModel";
import type { CompositionGrid, SnapSettings } from "./compositionGrid";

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
  /** Auto compositions: keeps the compositions matching the floors (GitHub issue #1106): each floor has one composition holding its whole
   *  maze area, and neither the list nor the compositions can be edited. */
  autoCompositions: boolean;
  /** The paper layout guide is shown on the Compositions card (on by default). It is off and locked while auto compositions are on. Saved in the project's `ui`, not in a composition. */
  showCompositionPaperLayout: boolean;
  /** Selected element of the active composition; `null` while none is. */
  selectedCompositionElementId: string | null;
  /** Whether the element list panel is open (it is by default). */
  compositionPanelOpen: boolean;
  /** Whether the element edit panel is the topmost side panel (`SidePanel.onTopChange`). */
  compositionEditOnTop: boolean;
  /** The element type picked on the Compositions card to be placed by the next click on the canvas (`null`: none; GitHub issue #1120). */
  compositionTool: string | null;
  /** The picked tool stays picked after it places an element (a double click on its button), else it drops back to selection after one. */
  compositionToolSticky: boolean;
  /** Where an element that needs its source first (an image, a maze area) is to be placed once its dialog confirms; the dialog is open while set. */
  compositionPlacement: { tool: string; x: number; y: number } | null;
  /** The element whose edit panel is open; it is the selected one, and selecting another element moves the panel to it. */
  editingCompositionElementId: string | null;
  /** True while the preview key is held in a shape edit: the canvas hides the shape's outline and handles. */
  compositionEditPreview: boolean;
  /** How dragging on the canvas snaps to the composition grid (GitHub issue #1104). */
  compositionSnap: SnapSettings;
  /** How the composition grid is shown on the canvas. It does not decide snapping. */
  /** The control grid (blue hairlines over everything, an editing aid) is shown. Transient: not saved with the project. */
  compositionControlGrid: boolean;
  /** The control grid follows the composition's bottom-most grid element instead of the composition's own grid origin. */
  compositionGridSync: boolean;
}

export interface CompositionActions {
  /** Turns auto compositions on or off. Turning it on replaces the compositions with the floors' ones. */
  setAutoCompositions: (on: boolean) => void;
  /** Brings the compositions up to date with the floors; does nothing while auto compositions are off. Run when the floors change. */
  updateAutoCompositions: () => void;
  /** Replaces all compositions with the default of a new project (one composition: the whole first floor). Needs auto compositions off. */
  resetCompositions: () => void;
  /** Appends an empty composition and makes it active. */
  addComposition: () => void;
  /** Removes a composition; the last one cannot be removed. Removing the active one activates its neighbour. */
  removeComposition: (compositionId: string) => void;
  /** Trims the name; a blank one is ignored. */
  renameComposition: (compositionId: string, name: string) => void;
  /** Moves a composition to `toIndex` in the list (clamped). */
  moveComposition: (compositionId: string, toIndex: number) => void;
  /** Inserts a copy right after the original, with every element (new element ids), and makes it active. */
  duplicateComposition: (compositionId: string) => void;
  /** Makes a composition active, drops the element selection and, when it shows a floor, shows that floor too. */
  setActiveComposition: (compositionId: string) => void;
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
  /** Turns an element (degrees clockwise, normalized into `[0, 360)`); ignored for a locked element and for a type that cannot be rotated. */
  setCompositionElementRotation: (elementId: string, rotation: number) => void;
  /** Moves and turns the visible, unlocked maze areas of the active composition so that they fill the least sheet of the width to height
   *  `target` (GitHub issue #1122): the faces of a polyhedron as interlocking triangles, every other area as a rectangle, its frame.
   *  `boxOf` gives an area's frame on the canvas. Ignored while auto compositions are on and with fewer than two areas. */
  compactCompositionFaces: (target: { aspect: number; centre?: { x: number; y: number } }, boxOf: (element: CompositionElement) => { minX: number; minY: number; maxX: number; maxY: number } | null) => void;
  setCompositionElementVisible: (elementId: string, visible: boolean) => void;
  setCompositionElementLocked: (elementId: string, locked: boolean) => void;
  /** Selects an element, or clears the selection with `null`. An open edit panel follows the selection: it moves to the new element
   *  (closing when that is locked or none). */
  selectCompositionElement: (elementId: string | null) => void;
  /** Opens the editing of an element and selects it. */
  startCompositionElementEdit: (elementId: string) => void;
  endCompositionElementEdit: () => void;
  setCompositionEditOnTop: (onTop: boolean) => void;
  /** Picks the element type the next click on the canvas places, or drops the pick with `null`. `sticky` keeps it picked after a placement. */
  setCompositionTool: (tool: string | null, sticky?: boolean) => void;
  setCompositionPlacement: (placement: CompositionState["compositionPlacement"]) => void;
  setCompositionPanelOpen: (open: boolean) => void;
  setCompositionEditPreview: (on: boolean) => void;
  /** Changes the active composition's grid; the origin binding and offset can be set apart. Ignored while auto compositions are on. */
  setCompositionGrid: (patch: Partial<CompositionGrid>) => void;
  setCompositionSnap: (patch: Partial<SnapSettings>) => void;
  setCompositionControlGrid: (on: boolean) => void;
  setCompositionGridSync: (on: boolean) => void;
  setShowCompositionPaperLayout: (on: boolean) => void;
}
