import { Container } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import { PaperLayoutRenderer } from "../PaperLayoutRenderer";
import { compositionPaperLayoutOn } from "../paperLayoutGeometry";
import { resolveBackgroundColor } from "../../domain/imageExport/exportMargins";
import { contrastGray } from "../../domain/colorTokens";

/** The paper layout on the Compositions card: the same guide, in the same world place, from the same shared settings as in the custom field editor
 *  (`PaperLayoutRenderer`, `showPaperLayout`, `pngExportSettings.print`). Owned by `ImageExportRenderer`. */
export class CompositionPaperLayout {
  private readonly container = new Container();
  private readonly renderer: PaperLayoutRenderer;
  private viewport = { x: 0, y: 0, w: 0, h: 0, scale: 1 };
  private source: unknown[] = [];
  private readonly unsubscribe: () => void;

  constructor(parent: Container) {
    parent.addChild(this.container);
    this.renderer = new PaperLayoutRenderer(this.container);
    this.draw(useMazeStore.getState());
    this.unsubscribe = useMazeStore.subscribe((state) => this.draw(state));
  }

  onViewportChanged(x: number, y: number, w: number, h: number, scale: number): void {
    this.viewport = { x, y, w, h, scale };
    this.source = [];
    this.draw(useMazeStore.getState());
  }

  private draw(state: ReturnType<typeof useMazeStore.getState>): void {
    // Hidden while the preview key is held, like every other aid that is not part of the picture.
    const show = compositionPaperLayoutOn(state) && !state.compositionEditPreview;
    const source = [show, state.activeFieldConfig, state.pngExportSettings.print, state.activeRenderMode, state.vectorByWallsSettings, state.vectorByCorridorsSettings];
    if (source.every((value, i) => value === this.source[i])) return;
    this.source = source;
    // The colour of the PNG print overlay: contrast to the active render mode's background, which is what lies under the guide.
    const background = state.activeRenderMode
      ? resolveBackgroundColor(state.activeRenderMode, { vectorByWallsSettings: state.vectorByWallsSettings, vectorByCorridorsSettings: state.vectorByCorridorsSettings })
      : 0;
    this.renderer.render(show, state.activeFieldConfig, state.pngExportSettings.print, this.viewport, contrastGray(background));
  }

  destroy(): void {
    this.unsubscribe();
    this.renderer.destroy();
    this.container.destroy();
  }
}
