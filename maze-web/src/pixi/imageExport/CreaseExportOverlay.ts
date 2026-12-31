import { Container, Graphics } from "pixi.js";
import { useMazeStore } from "../../store/mazeStore";
import type { MazeStore } from "../../store/storeTypes";
import type { ViewportListener } from "../sceneTypes";
import { watchStoreInputs } from "../storeWatch";
import { creaseStyleOf, drawExportCreases, selectExportCreases, shiftCreases, type ExportCrease } from "./creaseExport";
import { drawExportEdgeMarkers, edgeMarkerStyleOf, selectExportEdgeMarkers, shiftEdgeMarkers, type EdgeMarker } from "./edgeMarkerExport";
import type { CreaseExportStyle, FloorEdgeMarkerStyle, RenderModeId } from "../../store/imageExportTypes";
import { sheetInputs } from "./exportMarginMemo";
import type { CutPlan } from "./cutLines";
import { liveView, type StateView } from "../floorView";
import { modeRendererCardOpen } from "./modeRendererCard";

/// What the overlay is drawn from: it redraws only when one of these changes.
function creaseOverlayInputs(st: MazeStore): readonly unknown[] {
  return [...sheetInputs(st), st.openCard, st.floorCreases[st.activeFloorId]];
}

interface DrawnOverlay {
  style: CreaseExportStyle;
  creases: ExportCrease[];
  markerStyle: FloorEdgeMarkerStyle;
  markers: EdgeMarker[];
}

const drawnCache = new WeakMap<MazeStore, Map<RenderModeId, DrawnOverlay>>();

/// What the overlay draws from a state, worked out once per state and mode: every maze area of a floor draws the same creases and
/// marks, and a card switch redraws all of them at once (GitHub issue #1130). A state is never mutated, so it keys the cache.
function drawnOverlay(st: MazeStore, mode: RenderModeId): DrawnOverlay {
  let byKey = drawnCache.get(st);
  if (!byKey) drawnCache.set(st, (byKey = new Map()));
  let drawn = byKey.get(mode);
  if (!drawn) {
    const style = creaseStyleOf(st, mode);
    const markerStyle = edgeMarkerStyleOf(st, mode);
    drawn = { style, creases: selectExportCreases(st, style), markerStyle, markers: selectExportEdgeMarkers(st, markerStyle) };
    byKey.set(mode, drawn);
  }
  return drawn;
}

/// Draws creases and edge marks once per clipped cut-plan copy on every preview.
export class CreaseExportOverlay implements ViewportListener {
  private readonly graphics = new Graphics();
  private readonly mask = new Graphics();
  private readonly unsubscribe: () => void;

  /// `floorOf` maps the live state to the floor drawn (GitHub issue #1100).
  constructor(container: Container, private readonly getPlan: () => CutPlan | null, private readonly floorOf: StateView = liveView) {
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
    const shown = modeRendererCardOpen(st.openCard, this.floorOf === liveView ? "rendering" : "image_export");
    if (!mode || !shown || st.nodes.length === 0) return;
    const { style, creases, markerStyle, markers } = drawnOverlay(st, mode);
    if (creases.length === 0 && markers.length === 0) return;
    const plan = this.getPlan();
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
