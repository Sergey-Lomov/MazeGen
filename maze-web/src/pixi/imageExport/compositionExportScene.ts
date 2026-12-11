import { Container } from "pixi.js";
import type { MazeStore } from "../../store/storeTypes";
import type { Composition } from "../../composition/compositionModel";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";
import { turnedViewport, type RotationFrame } from "../../composition/elementRotation";
import { rotationFrame, withBoxCache } from "./compositionBounds";
import { COMPOSITION_ELEMENT_DISPLAYS } from "./compositionElementDisplays";

/** Turns a holder by the element's rotation about the centre of its box (GitHub issue #1127); no frame leaves it unturned. */
export function turnHolderBy(holder: Container, frame: RotationFrame | null): void {
  if (frame) {
    holder.pivot.set(frame.centre.x, frame.centre.y);
    holder.position.set(frame.centre.x, frame.centre.y);
    holder.rotation = (frame.rotation * Math.PI) / 180;
  } else {
    holder.pivot.set(0, 0);
    holder.position.set(0, 0);
    holder.rotation = 0;
  }
}

/** The composition as the exported image draws it (GitHub issue #1126): every visible element in z-order, bottom first, each
 *  through its type's display factory and turned like on the canvas, with no selection, grid or other editing aid. `viewport`
 *  is the screen transform the scene is rendered under (the displays that draw the maze follow it, as on the canvas).
 *  The elements go into `parent`; the caller owns and destroys them with it. */
export function buildCompositionExportScene(
  parent: Container,
  composition: Composition,
  state: MazeStore,
  margin: () => ExportMargin,
  viewport: [number, number, number, number, number],
): void {
  withBoxCache(() => {
    for (const element of composition.elements) {
      if (!element.visible) continue;
      const factory = COMPOSITION_ELEMENT_DISPLAYS[element.type];
      if (!factory) continue;
      const display = factory(element.data);
      const holder = new Container();
      holder.addChild(display);
      const frame = rotationFrame(element, state, margin);
      turnHolderBy(holder, frame);
      parent.addChild(holder);
      display.prepareForExport?.();
      display.onViewportChanged?.(...turnedViewport(viewport, frame));
    }
  });
}
