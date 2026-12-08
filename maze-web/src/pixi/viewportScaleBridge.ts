/** Tiny imperative bridge from `MazeScene.getViewportScale()` (a live Pixi value, not store
 * state) to the digital export settings panel's "match current zoom" button — the settings panel is
 * reached generically through `exportModeRegistry.ts`'s `SettingsPanel: React.ComponentType`
 * (no props), so a scene-bound callback can't be prop-drilled through the registry the way
 * `onExportPng` is drilled explicitly. `App.tsx` registers the getter once the scene is ready;
 * `DigitalExportSettingsPanel` reads it on click, not reactively (no re-render needed — the value is
 * only read at the moment the button is pressed). */
let getter: (() => number) | null = null;

export function setViewportScaleGetter(fn: (() => number) | null): void {
  getter = fn;
}

export function getCurrentViewportScale(): number {
  return getter ? getter() : 1;
}

/** Second slot of the same bridge (GitHub issue #476): the print settings panel's "Physical size
 * (1:1)" button is a viewport command (`MazeScene.applyPrintPhysicalZoom`), and — like the "match
 * current zoom" getter above — the panel is reached generically through `exportModeRegistry.ts`
 * with no props, so a scene-bound callback can't be prop-drilled to it. `App.tsx` registers the
 * applier once the scene is ready; the panel calls it on click. Not reactive. */
let physicalZoomApplier: ((targetViewportScale: number) => void) | null = null;

export function setPhysicalZoomApplier(fn: ((targetViewportScale: number) => void) | null): void {
  physicalZoomApplier = fn;
}

export function applyPhysicalZoom(targetViewportScale: number): void {
  physicalZoomApplier?.(targetViewportScale);
}

/** Focuses one authored cell in the live editor viewport. This follows the same imperative bridge
 * pattern as the export controls: split-node panels are mounted far from `App`'s `MazeScene`, and
 * the command needs neither store state nor a reactive subscription. */
let cellFocusApplier: ((point: readonly [number, number]) => void) | null = null;

export function setCellFocusApplier(fn: ((point: readonly [number, number]) => void) | null): void {
  cellFocusApplier = fn;
}

export function focusCell(point: readonly [number, number]): void {
  cellFocusApplier?.(point);
}

/** The export sheet's box in world units, for the composition grid's "align to sheet" action. Same imperative bridge pattern: the
 * grid section is far from `App`'s `MazeScene` and reads it only at the moment the button is pressed. */
export interface SheetBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

let sheetBoxGetter: (() => SheetBox | null) | null = null;

export function setSheetBoxGetter(fn: (() => SheetBox | null) | null): void {
  sheetBoxGetter = fn;
}

export function getSheetBox(): SheetBox | null {
  return sheetBoxGetter ? sheetBoxGetter() : null;
}
