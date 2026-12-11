import { Container, Graphics } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import type { MazeStore } from "../../store/storeTypes";
import type { ViewportListener } from "../sceneTypes";
import { watchStoreInputs } from "../storeWatch";
import { creaseStyleOf, drawExportCreases, selectExportCreases, shiftCreases } from "./creaseExport";
import { drawExportEdgeMarkers, edgeMarkerStyleOf, selectExportEdgeMarkers, shiftEdgeMarkers } from "./edgeMarkerExport";
import { resolveActiveCutPlan } from "./exportContent";
import type { ExportMargin } from "../../domain/imageExport/exportMargins";
import { liveView, type StateView } from "../floorView";
import { exportPictureCard } from "./modeRendererCard";

/// What the overlay is drawn from: it redraws only when one of these changes.
function creaseOverlayInputs(st: MazeStore): readonly unknown[] {
  const mode = st.activeRenderMode;
  return [
    mode, st.openCard, st.nodes, st.floors, st.activeFloorId, st.activeFieldConfig, st.floorFields[st.activeFloorId],
    st.floorCreases[st.activeFloorId], st.floorTopology, st.pngExportSettings.cuts, mode ? creaseStyleOf(st, mode) : null,
    // The mode's margin, which the cut region keeps around the field, follows its settings.
    st.vectorByWallsSettings, st.vectorByCorridorsSettings,
  ];
}

/// Draws the crease lines of the active floor on the canvas while the Image Export card is open (GitHub issue #900), and its
/// edge alignment marks on the Rendering card too (GitHub issue #1122),
/// as the active render mode's crease style shows them on the image: once per cut-plan copy, clipped to the cut region,
/// like the content. Lives in a viewport-synced layer, so it draws in display space.
export class CreaseExportOverlay implements ViewportListener {
  private readonly graphics = new Graphics();
  private readonly mask = new Graphics();
  private readonly unsubscribe: () => void;

  /// `getMargin` is the active mode's export margin, which the cut region keeps around the field.
  /// `floorOf` maps the live state to the floor drawn (GitHub issue #1100).
  constructor(container: Container, private readonly getMargin: () => ExportMargin, private readonly floorOf: StateView = liveView) {
    container.addChild(this.mask);
    container.addChild(this.graphics);
    this.unsubscribe = watchStoreInputs(creaseOverlayInputs, () => this.redraw(), floorOf);
  }

  onViewportChanged(): void {
    // Drawn in display space: a viewport move is done by the layer's transform.
  }

  private redraw(): void {
    const g = this.graphics;
    g.clear();
    this.mask.clear();
    g.mask = null;
    const st = this.floorOf(useMazeStore.getState());
    const mode = st.activeRenderMode;
    const onRendering = st.openCard === "rendering";
    if (!mode || !(exportPictureCard(st.openCard) || onRendering) || st.nodes.length === 0) return;
    const style = creaseStyleOf(st, mode);
    // The Rendering card shows the maze with its edge alignment marks, not the export's crease lines nor its cut sheet.
    const creases = onRendering ? [] : selectExportCreases(st, style);
    const markerStyle = edgeMarkerStyleOf(st, mode);
    const markers = selectExportEdgeMarkers(st, markerStyle);
    if (creases.length === 0 && markers.length === 0) return;
    const plan = onRendering ? null : resolveActiveCutPlan(st, this.getMargin);
    if (!plan) {
      if (creases.length > 0) drawExportCreases(g, creases, style);
      drawExportEdgeMarkers(g, markers, markerStyle);
      return;
    }
    this.mask.poly(plan.region.flat()).fill(0xffffff);
    g.mask = this.mask;
    if (creases.length > 0) drawExportCreases(g, plan.offsets.flatMap((offset) => shiftCreases(creases, offset)), style);
    drawExportEdgeMarkers(g, plan.offsets.flatMap((offset) => shiftEdgeMarkers(markers, offset)), markerStyle);
  }

  destroy(): void {
    this.unsubscribe();
    this.graphics.mask = null;
    this.graphics.destroy();
    this.mask.destroy();
  }
}
