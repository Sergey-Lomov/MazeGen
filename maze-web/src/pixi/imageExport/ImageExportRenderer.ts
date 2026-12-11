import { Container } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import { createModeRenderer, type ModeRenderer } from "./modeRendererFactory";
import type { RenderModeId } from "../../store/storeTypes";
import type { ViewportListener } from "../sceneTypes";
import { SeamArrowLayer } from "../seamArrowSync";
import { exportSeamLayerShown } from "../SeamHoverTracker";
import { NO_MARGIN } from "./exportContent";
import type { ConnectorEditPath } from "../renderers/teleportConnectorRouting";
import { CompositionLayer } from "./CompositionLayer";
import { CompositionPaperLayout } from "./CompositionPaperLayout";

/** Owns the Image Export feature's rendering modes (GitHub issue #287). Exactly one mode
 * renderer is active at a time, matching `activeRenderMode` — each mode gets its own container
 * and its own renderer instance (never shared across modes, following the same feature-renderer
 * ownership rule this ownership boundary itself exists to enforce, just one level down: one
 * renderer per mode instead of one renderer per feature). Adding a new mode means adding one
 * entry to `createModeRenderer` and one `RenderModeId` variant — no other change here.
 *
 * The canvas of the feature is the composition (GitHub issue #1126): the active floor's own picture is never drawn, so the mode
 * renderers' containers stay hidden. The renderers are kept for what they measure and expose (the mode's export margin, the
 * teleport connector paths). It also owns the seam arrow layer, above everything: the glues of the active floor, shown only
 * while the export topology panel is open and never part of an exported image. */
export class ImageExportRenderer implements ViewportListener {
  private readonly container: Container;
  private readonly modeContainers = new Map<RenderModeId, Container>();
  private readonly modeRenderers = new Map<RenderModeId, ModeRenderer>();
  private readonly seamArrowContainer = new Container();
  private readonly seamLayer: SeamArrowLayer;
  /** The composition's elements, below the seam arrows (GitHub issue #1099). */
  private readonly compositionLayer: CompositionLayer;
  /** The paper layout guide over the composition, shown on the Compositions card while it is switched on. */
  private readonly paperLayout: CompositionPaperLayout;
  private unsubscribe: (() => void) | null = null;

  constructor(container: Container, selectionParent?: Container) {
    this.container = container;
    this.compositionLayer = new CompositionLayer(this.container, () => {
      const mode = useMazeStore.getState().activeRenderMode;
      return (mode ? this.getModeRenderer(mode)?.getRequiredExportMargin() : undefined) ?? NO_MARGIN;
    }, selectionParent);
    this.paperLayout = new CompositionPaperLayout(this.container);
    this.container.addChild(this.seamArrowContainer);
    this.seamLayer = new SeamArrowLayer(this.seamArrowContainer);
    this.seamArrowContainer.visible = exportSeamLayerShown(useMazeStore.getState());
    const initialMode = useMazeStore.getState().activeRenderMode;
    if (initialMode) this.ensureMode(initialMode);
    this.subscribe();
  }

  private ensureMode(mode: RenderModeId): void {
    if (this.modeRenderers.has(mode)) return;
    const modeContainer = new Container();
    modeContainer.visible = false;
    this.container.addChildAt(modeContainer, 0);
    this.modeContainers.set(mode, modeContainer);
    this.modeRenderers.set(mode, createModeRenderer(mode, modeContainer));
  }

  /** The live mode-renderer instance for `mode`, if one has ever been constructed (`ensureMode`
   *  builds one the first time a mode becomes active — never eagerly for every registered mode).
   *  Lets a caller outside this class (`ExportFrameOverlay`, GitHub issue #324 follow-up) read a
   *  pixel-accurate margin (`ModeRenderer.getRequiredExportMargin()`) off the same already-
   *  rendered instance the on-screen canvas itself uses, instead of re-deriving an approximation of
   *  it via a Pixi-free pure function. */
  getModeRenderer(mode: RenderModeId): ModeRenderer | undefined {
    return this.modeRenderers.get(mode);
  }

  getTeleportConnectorPaths(mode: RenderModeId): readonly ConnectorEditPath[] {
    return this.modeRenderers.get(mode)?.getTeleportConnectorPaths?.() ?? [];
  }

  private subscribe(): void {
    let prevMode = useMazeStore.getState().activeRenderMode;
    this.unsubscribe = useMazeStore.subscribe((state) => {
      this.seamArrowContainer.visible = exportSeamLayerShown(state);
      if (state.activeRenderMode !== prevMode) {
        prevMode = state.activeRenderMode;
        if (prevMode) this.ensureMode(prevMode);
      }
    });
  }

  onViewportChanged(x: number, y: number, w: number, h: number, scale: number): void {
    this.compositionLayer.onViewportChanged(x, y, w, h, scale);
    this.paperLayout.onViewportChanged(x, y, w, h, scale);
  }

  destroy(): void {
    this.unsubscribe?.();
    this.compositionLayer.destroy();
    this.paperLayout.destroy();
    this.seamLayer.destroy();
    this.seamArrowContainer.destroy();
    for (const renderer of this.modeRenderers.values()) renderer.destroy();
    for (const modeContainer of this.modeContainers.values()) modeContainer.destroy();
  }
}
