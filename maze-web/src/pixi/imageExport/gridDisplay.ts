import { Container } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import type { GridData } from "../../composition/gridData";
import { ModeBackdrop } from "./ModeBackdrop";
import type { CompositionDisplay } from "./compositionElementDisplays";

/** A grid element (GitHub issue #1104): the active render mode's backdrop, its background and grid, over the whole visible canvas,
 *  with the lattice at the element's offset. It is the very backdrop a maze area draws (`ModeBackdrop`), so both look the same on the
 *  canvas and in the export. The mode is read when the viewport is passed in; `CompositionLayer` passes it again when the mode or the
 *  tessellation changes. With no active mode nothing is drawn. */
class GridDisplay extends Container implements CompositionDisplay {
  private readonly backdrop = new ModeBackdrop(this);

  constructor(private readonly data: GridData) {
    super();
    this.position.set(data.offset.x, data.offset.y);
  }

  prepareForExport(): void {
    this.backdrop.drawImmediately();
  }

  /** The layer is moved to the offset, so the viewport the renderer sees is shifted the other way, as a maze area's is. */
  onViewportChanged(x: number, y: number, w: number, h: number, scale: number): void {
    const mode = useMazeStore.getState().activeRenderMode;
    if (mode === null) {
      this.backdrop.clear();
      return;
    }
    const local = { x: x + this.data.offset.x * scale, y: y + this.data.offset.y * scale, w, h, scale };
    this.backdrop.sync(mode, local);
    this.backdrop.onViewportChanged(local);
  }

  override destroy(options?: Parameters<Container["destroy"]>[0]): void {
    this.backdrop.clear();
    super.destroy(options);
  }
}

export function gridDisplay(data: GridData): CompositionDisplay {
  return new GridDisplay(data);
}
