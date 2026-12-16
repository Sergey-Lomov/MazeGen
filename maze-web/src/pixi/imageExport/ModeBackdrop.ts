import type { Container } from "pixi.js";
import type { RenderModeId } from "../../store/storeTypes";
import type { StateSource } from "../floorView";
import { createModeRenderer, type ModeRenderer } from "./modeRendererFactory";

interface BackdropViewport { x: number; y: number; w: number; h: number; scale: number }

/** The active render mode's backdrop, its background and grid, drawn by the mode's own renderer in its `backdrop` pass into `container`.
 *  The one place a composition element gets the backdrop from, so a maze area's and a grid element's look and color are the same
 *  by construction (GitHub issue #1126). The renderer follows the mode: it is built again when the mode changes. */
export class ModeBackdrop {
  private renderer: ModeRenderer | null = null;
  private mode: RenderModeId | null = null;
  private immediate = false;

  constructor(private readonly container: Container, private readonly source?: StateSource) {}

  /** Makes sure the backdrop is drawn by `mode`'s renderer, seen under `viewport`. */
  sync(mode: RenderModeId, viewport: BackdropViewport): void {
    if (this.renderer && this.mode === mode) return;
    this.clear();
    this.renderer = createModeRenderer(mode, this.container, this.source, undefined, { backdropOnly: true });
    this.renderer.setRenderPass("backdrop");
    if (this.immediate) this.renderer.prepareForExport();
    this.mode = mode;
    this.onViewportChanged(viewport);
  }

  /** For a backdrop rendered right after its viewport is set (the export): its grid is drawn at once on every viewport change,
   *  not after the idle delay of a live canvas, which a one-off render would never wait for (GitHub issue #1132). */
  drawImmediately(): void {
    this.immediate = true;
    this.renderer?.prepareForExport();
  }

  onViewportChanged({ x, y, w, h, scale }: BackdropViewport): void {
    this.renderer?.onViewportChanged(x, y, w, h, scale);
  }

  clear(): void {
    this.renderer?.destroy();
    this.renderer = null;
    this.mode = null;
  }
}
