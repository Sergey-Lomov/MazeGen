import { Container, Graphics } from "pixi.js";
import type { MarkerData } from "../../domain/renderers/types";
import { drawMarkerUnderlay, drawMarkerWithBorder } from "../../domain/renderers/markerShapes";
import { makeCenteredLabel } from "./msdfFont";
import { DEFAULT_LABEL_FONT } from "../../domain/renderers/fontChoice";
import { DEFAULT_MARKER_TEXT_SIZE } from "../../domain/renderConstants";
import { NO_MARKER_SCALING, type MarkerScaler } from "../../domain/markerScale";

export class WaypointsRenderer {
  private readonly g: Graphics;
  /** With `eraseGaps`, the gap rings are cut out of what lies below (a real mask) instead of painted in the gap colour. Needs an
   *  isolated parent group, so the cut does not reach past the maze's own drawing. */
  private readonly gapG: Graphics | null;
  private readonly labels: Container;

  constructor(container: Container, eraseGaps = false) {
    this.gapG = eraseGaps ? new Graphics() : null;
    if (this.gapG) {
      this.gapG.blendMode = "erase";
      container.addChild(this.gapG);
    }
    this.g = new Graphics();
    container.addChild(this.g);
    this.labels = new Container();
    container.addChild(this.labels);
  }

  render(data: { markers: MarkerData[]; scaler?: MarkerScaler }): void {
    const scaler = data.scaler ?? NO_MARKER_SCALING;
    this.g.clear();
    this.gapG?.clear();
    this.labels.removeChildren().forEach((c) => c.destroy({ children: true }));
    for (const m of data.markers) {
      const shape = m.shape ?? "circle";
      const factor = scaler.factorAt(m.pos, m.sizeAdaptation ?? 0);
      const radius = m.radius * factor;
      const rounded = m.cornerStyle === "round";
      const borderWidth = m.borderWidth ?? 0;
      const gapWidth = m.gapWidth ?? 0;
      // Single true outward offset of the fill path (`radius`) by `borderWidth + gapWidth` — see
      // `drawMarkerUnderlay`'s own doc comment (GitHub issue #552 ninth follow-up) for the full
      // rationale; the marker's own border (drawn on top, below) covers the ring's inner
      // `borderWidth`-wide band, leaving only the outer `gapWidth`-wide band visible.
      if (gapWidth > 0) {
        drawMarkerUnderlay(this.gapG ?? this.g, shape, m.pos[0], m.pos[1], radius, rounded, borderWidth + gapWidth, m.gapColor ?? m.color, borderWidth);
      }
      drawMarkerWithBorder(this.g, shape, m.pos[0], m.pos[1], radius, rounded, m.color, m.borderColor ?? m.color, borderWidth);
      if (m.text) {
        const label = makeCenteredLabel(m.text, m.textFont ?? DEFAULT_LABEL_FONT, (m.textSize ?? DEFAULT_MARKER_TEXT_SIZE) * factor, m.textColor ?? m.color);
        label.x = m.pos[0];
        label.y = m.pos[1];
        this.labels.addChild(label);
      }
    }
  }

  destroy(): void {
    this.gapG?.destroy();
    this.g.destroy();
    this.labels.destroy({ children: true });
  }
}
