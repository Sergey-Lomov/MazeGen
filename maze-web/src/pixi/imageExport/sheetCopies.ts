import { Container } from "pixi.js";
import { createModeRenderer, type ModeRenderer } from "./modeRendererFactory";
import type { RenderModeId } from "../../store/storeTypes";
import { liveState, type StateSource } from "../floorView";

export type CopyLayer = "content" | "overlay" | "highlight";
export const COPY_LAYERS: readonly CopyLayer[] = ["content", "overlay", "highlight"];

/** One shifted copy of the mode's picture on a cut sheet: a renderer building the geometry once, whose content and
 *  overlay layers sit in the sheet's shared layers, each inside its own holder that carries the copy's offset. */
export interface SheetCopy {
  /** Detached: only holds the copy's backdrop, which is never shown. */
  root: Container;
  renderer: ModeRenderer;
  holders: Container[];
}

/** A copy of `mode`'s picture of the floor `source` names, without its backdrop (the whole viewport is not painted),
 *  its layers moved into `layers`. Shared by the Image Export canvas and the maze areas of a composition (GitHub issue #1100). */
export function createSheetCopy(
  mode: RenderModeId,
  layers: Record<CopyLayer, Container>,
  viewport: { x: number; y: number; w: number; h: number; scale: number },
  source: StateSource = liveState,
): SheetCopy {
  const root = new Container();
  const renderer = createModeRenderer(mode, root, source);
  renderer.setRenderPass("foreground");
  renderer.onViewportChanged(viewport.x, viewport.y, viewport.w, viewport.h, viewport.scale);
  const holders = COPY_LAYERS.map((layer) => {
    const holder = new Container();
    holder.addChild(renderer.layers[layer]);
    layers[layer].addChild(holder);
    return holder;
  });
  return { root, renderer, holders };
}

export function destroySheetCopy(copy: SheetCopy): void {
  copy.renderer.destroy();
  for (const holder of copy.holders) holder.destroy({ children: true });
  copy.root.destroy({ children: true });
}
