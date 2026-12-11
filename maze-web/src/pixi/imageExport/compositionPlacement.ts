import { useMazeStore } from "../../store/mazeStore";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";
import { translateShape } from "../../composition/shapeEdit";
import type { CompositionElementInit } from "../../composition/compositionTypes";
import type { CompositionElement } from "../../composition/compositionModel";
import { setMazeAreaOverlapMargin } from "./mazeAreaOverlap";
import { elementBox, type WorldBox } from "./compositionBounds";

let placementMargin: (() => ExportMargin) | null = null;

/** The scene's margin provider, which measures an element's box for `placeCompositionElement` (also called from dialogs). */
export function setCompositionPlacementMargin(margin: (() => ExportMargin) | null): void {
  placementMargin = margin;
  setMazeAreaOverlapMargin(margin);
}

/** Adds an element of `typeId` (`init` for a type that needs one) and moves it so the centre of its box lies at `point`, a world
 *  point, then opens its properties. A type with no box (a grid) stays as created. Does nothing when the element is refused (auto compositions). */
export function placeCompositionElement(typeId: string, point: { x: number; y: number }, init?: CompositionElementInit): string | null {
  const before = useMazeStore.getState();
  const id = `element_${before.nextElementNumber}`;
  before.addCompositionElement(typeId, init);
  const state = useMazeStore.getState();
  const element = state.compositions.find((c) => c.id === state.activeCompositionId)?.elements.find((e) => e.id === id);
  if (!element) return null;
  const box = placementMargin ? elementBox(element.type, element.data, state, placementMargin) : null;
  if (box) {
    const dx = point.x - (box.minX + box.maxX) / 2;
    const dy = point.y - (box.minY + box.maxY) / 2;
    state.updateCompositionElementData(id, translateShape(element.type, element.data as Parameters<typeof translateShape>[1], dx, dy));
  }
  // A drag shapes the element from where it was placed; the properties open at once unless the caller opens them when the gesture ends.
  useMazeStore.getState().startCompositionElementEdit(id);
  return id;
}

/** The frame of a composition element on the canvas, as the scene's margin measures it; `null` when it draws nothing or the scene is not up. */
export function compositionElementBox(element: CompositionElement): WorldBox | null {
  return placementMargin ? elementBox(element.type, element.data, useMazeStore.getState(), placementMargin) : null;
}
