import type { Container } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import { toViewportCoordinates } from "../../domain/pointerInteraction";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";
import { shapeHandles } from "../../composition/shapeEdit";
import { pickCompositionElement, rotationFrame, rotationHandle } from "./compositionBounds";
import { toLocal } from "../../composition/elementRotation";
import { SHAPE_GRAB_PX, selectedEditableShape } from "./CompositionShapeController";

/** Decides what a press on the main canvas selects (GitHub issue #1102) and returns the selection to apply if the press turns out
 *  to be a click. The top-most visible element under the pointer is selected; a press that misses every element clears the
 *  selection; a press on a key point of the selected shape keeps it. With an element tool picked (`compositionTool`) the click places that element instead (and drops the tool unless a double click made it sticky);
 *  a type that needs its source first (an image, a maze area) leaves the point in `compositionPlacement` for its dialog.
 *  The decision is made at the press, before the shape controller edits anything (a double click on a vertex removes it, and the
 *  shape no longer lies under the pointer afterwards). */
export function prepareCompositionClick(viewport: Container, margin: () => ExportMargin, canvasX: number, canvasY: number): () => void {
  const st = useMazeStore.getState();
  const p = toViewportCoordinates(canvasX, canvasY, viewport);
  // With an element tool picked the shape controller owns the press: it places or shapes an element (`CompositionShapeController`).
  if (st.compositionTool !== null) return () => {};
  // Auto compositions cannot be edited, so nothing on the canvas is selected either.
  if (st.autoCompositions) return () => {};
  const tolerance = SHAPE_GRAB_PX / Math.max(viewport.scale.x, 1e-9);
  const shape = selectedEditableShape(st);
  if (shape) {
    // The key points are in the element's own frame, the rotation handle on the canvas.
    const local = toLocal(rotationFrame(shape.element, st, margin), p);
    const turner = rotationHandle(shape.element, st, margin, viewport.scale.x);
    if (shapeHandles(shape.type, shape.data).some((h) => Math.hypot(h.x - local.x, h.y - local.y) <= tolerance)
      || (turner && Math.hypot(turner.handle.x - p.x, turner.handle.y - p.y) <= tolerance)) return () => {};
  }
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
