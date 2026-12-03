import type { Container } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import { toViewportCoordinates } from "../../domain/pointerInteraction";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";
import { shapeHandles } from "../../composition/shapeEdit";
import { compositionPanelOnTop } from "../../composition/compositionSelection";
import { pickCompositionElement } from "./compositionBounds";
import { SHAPE_GRAB_PX, selectedEditableShape } from "./CompositionShapeController";

/** Decides what a press on the main canvas selects (GitHub issue #1102) and returns the selection to apply if the press turns out
 *  to be a click. The top-most visible element under the pointer is selected; a press that misses every element clears the
 *  selection; a press on a key point of the selected shape keeps it. Nothing changes while no composition panel is on top.
 *  The decision is made at the press, before the shape controller edits anything (a double click on a vertex removes it, and the
 *  shape no longer lies under the pointer afterwards). */
export function prepareCompositionClick(viewport: Container, margin: () => ExportMargin, canvasX: number, canvasY: number): () => void {
  const st = useMazeStore.getState();
  if (!compositionPanelOnTop(st)) return () => {};
  const p = toViewportCoordinates(canvasX, canvasY, viewport);
  const tolerance = SHAPE_GRAB_PX / Math.max(viewport.scale.x, 1e-9);
  const shape = selectedEditableShape(st);
  if (shape && shapeHandles(shape.type, shape.data).some((h) => Math.hypot(h.x - p.x, h.y - p.y) <= tolerance)) return () => {};
  const id = pickCompositionElement(st, margin, p, tolerance);
  return () => {
    const current = useMazeStore.getState();
    if (id !== current.selectedCompositionElementId) current.selectCompositionElement(id);
  };
}

/** A press and release at one spot: `prepareCompositionClick` applied at once. */
export function selectCompositionElementAt(viewport: Container, margin: () => ExportMargin, canvasX: number, canvasY: number): void {
  prepareCompositionClick(viewport, margin, canvasX, canvasY)();
}
