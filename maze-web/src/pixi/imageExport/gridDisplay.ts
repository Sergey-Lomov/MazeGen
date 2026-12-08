import { Container } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import { resolveGridColor } from "../../domain/imageExport/exportMargins";
import type { GridData } from "../../composition/gridData";
import { CompositionBackgroundGrid } from "./CompositionBackgroundGrid";
import type { CompositionDisplay } from "./compositionElementDisplays";

/** A grid element (GitHub issue #1104): the lattice of the selected tessellation at the element's offset, drawn by the same
 *  `GridRenderer` and in the grid color of the active render mode. The mode and the tessellation are read when the viewport is
 *  passed in; `CompositionLayer` passes it again when either changes. With no active mode nothing is drawn. */
class GridDisplay extends Container implements CompositionDisplay {
  private readonly grid = new CompositionBackgroundGrid(this);

  constructor(private readonly data: GridData) {
    super();
  }

  onViewportChanged(x: number, y: number, w: number, h: number, scale: number): void {
    const state = useMazeStore.getState();
    const mode = state.activeRenderMode;
    this.grid.render({ x, y, w, h, scale }, this.data.offset, mode ? resolveGridColor(mode, state) : null, state.activeFieldConfig);
  }

  override destroy(options?: Parameters<Container["destroy"]>[0]): void {
    this.grid.destroy();
    super.destroy(options);
  }
}

export function gridDisplay(data: GridData): CompositionDisplay {
  return new GridDisplay(data);
}
