import { Container } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import { createModeRenderer, type ModeRenderer } from "../imageExport/modeRendererFactory";
import type { RenderModeId } from "../../store/storeTypes";
import type { ViewportListener } from "../sceneTypes";
import type { ConnectorEditPath } from "../renderers/teleportConnectorRouting";

/** Owns the Rendering feature's picture (GitHub issue #1121): the maze drawn by the active render mode, and nothing of the
 *  export, which is no cut sheet, composition, frame or seam arrows. Its mode renderers are its own instances, built for the
 *  Rendering card, never the Image Export ones. They draw only while the card is open, so this class only creates the
 *  active mode's renderer when the card first needs it, hides the others, and forwards the viewport. */
export class RenderingRenderer implements ViewportListener {
  private readonly modeContainers = new Map<RenderModeId, Container>();
  private readonly modeRenderers = new Map<RenderModeId, ModeRenderer>();
  private lastViewport = { x: 0, y: 0, w: 0, h: 0, scale: 1 };
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly container: Container) {
    this.sync(useMazeStore.getState());
    let prevCard = useMazeStore.getState().openCard;
    let prevMode = useMazeStore.getState().activeRenderMode;
    this.unsubscribe = useMazeStore.subscribe((state) => {
      if (state.openCard === prevCard && state.activeRenderMode === prevMode) return;
      prevCard = state.openCard;
      prevMode = state.activeRenderMode;
      this.sync(state);
      this.applyViewport(state);
    });
  }

  private sync(state: ReturnType<typeof useMazeStore.getState>): void {
    const mode = state.openCard === "rendering" ? state.activeRenderMode : null;
    if (mode !== null && !this.modeRenderers.has(mode)) {
      const modeContainer = new Container();
      this.container.addChild(modeContainer);
      this.modeContainers.set(mode, modeContainer);
      this.modeRenderers.set(mode, createModeRenderer(mode, modeContainer, undefined, "rendering"));
    }
    for (const [id, modeContainer] of this.modeContainers) modeContainer.visible = id === mode;
  }

  private applyViewport(state: ReturnType<typeof useMazeStore.getState>): void {
    const mode = state.openCard === "rendering" ? state.activeRenderMode : null;
    if (mode === null) return;
    const { x, y, w, h, scale } = this.lastViewport;
    this.modeRenderers.get(mode)?.onViewportChanged(x, y, w, h, scale);
  }

  /** The routed teleport connectors of `mode`'s instance, which the Rendering card draws and keeps current. */
  getTeleportConnectorPaths(mode: RenderModeId): readonly ConnectorEditPath[] {
    return this.modeRenderers.get(mode)?.getTeleportConnectorPaths?.() ?? [];
  }

  onViewportChanged(x: number, y: number, w: number, h: number, scale: number): void {
    this.lastViewport = { x, y, w, h, scale };
    this.applyViewport(useMazeStore.getState());
  }

  destroy(): void {
    this.unsubscribe?.();
    for (const renderer of this.modeRenderers.values()) renderer.destroy();
    for (const modeContainer of this.modeContainers.values()) modeContainer.destroy();
  }
}
