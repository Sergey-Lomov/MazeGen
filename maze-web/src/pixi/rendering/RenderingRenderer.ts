import { Container } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import { sheetInputs } from "../imageExport/exportMarginMemo";
import { FloorSheet } from "../imageExport/sheetCopies";
import { liveState } from "../floorView";
import { watchStoreInputs } from "../storeWatch";
import type { RenderModeId } from "../../store/storeTypes";
import type { ViewportListener } from "../sceneTypes";
import type { ConnectorEditPath } from "../renderers/teleportConnectorRouting";

/** Keeps a sheet per render mode and refreshes the active one when its cut plan changes. */
export class RenderingRenderer implements ViewportListener {
  private readonly modeContainers = new Map<RenderModeId, Container>();
  private readonly sheets = new Map<RenderModeId, FloorSheet>();
  private readonly unwatch: () => void;
  private lastViewport = { x: 0, y: 0, w: 0, h: 0, scale: 1 };
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly container: Container) {
    this.unwatch = watchStoreInputs(sheetInputs, () => this.sync(liveState()));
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
    if (mode !== null && !this.sheets.has(mode)) {
      const modeContainer = new Container();
      this.container.addChild(modeContainer);
      this.modeContainers.set(mode, modeContainer);
      this.sheets.set(mode, new FloorSheet(modeContainer, liveState, "rendering"));
    }
    if (mode) this.sheets.get(mode)!.sync(mode, this.lastViewport);
    for (const [id, modeContainer] of this.modeContainers) {
      if (modeContainer.visible && id !== mode) this.sheets.get(id)?.releaseRepeats();
      modeContainer.visible = id === mode;
    }
  }

  private applyViewport(state: ReturnType<typeof useMazeStore.getState>): void {
    const mode = state.openCard === "rendering" ? state.activeRenderMode : null;
    if (mode === null) return;
    this.sheets.get(mode)?.setViewport(this.lastViewport);
  }

  get cutPlan() {
    const mode = liveState().activeRenderMode;
    return mode ? this.sheets.get(mode)?.cutPlan ?? null : null;
  }

  getModeRenderer(mode: RenderModeId) {
    return this.sheets.get(mode)?.renderer;
  }

  /** The routed teleport connectors of `mode`'s instance, which the Rendering card draws and keeps current. */
  getTeleportConnectorPaths(mode: RenderModeId): readonly ConnectorEditPath[] {
    return this.getModeRenderer(mode)?.getTeleportConnectorPaths?.() ?? [];
  }

  onViewportChanged(x: number, y: number, w: number, h: number, scale: number): void {
    this.lastViewport = { x, y, w, h, scale };
    this.applyViewport(useMazeStore.getState());
  }

  destroy(): void {
    this.unsubscribe?.();
    this.unwatch();
    for (const sheet of this.sheets.values()) sheet.clear();
    for (const modeContainer of this.modeContainers.values()) modeContainer.destroy({ children: true });
  }
}
