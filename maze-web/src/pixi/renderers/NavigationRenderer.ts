import { Container, Graphics } from "pixi.js";
import type { NavigationSettings } from "../../store/imageExportTypes";
import type { NavigationLabel } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { effectiveNavigation, navigationLabelSize } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { makeCenteredLabel } from "./msdfFont";
import { drawMarkerWithBorder, drawMarkerShape } from "../../domain/renderers/markerShapes";
import { drawTextPlate } from "./textPlate";

export interface NavigationRenderData {
  labels: NavigationLabel[];
  style: NavigationSettings;
  /** Floor color — the gap ring around a label is drawn in it, like every other marker gap. */
  floorColor: number;
}

/** "Navigation" layer (GitHub issue #1137): a label on every navigation node, drawn in the marker index body layer, above the markers (the gap ring overlaps them).
 *  A text marking is a `TextPlateStyle` plate carrying the index; a color marking is one
 *  shape in a palette color, a symbol marking a framed shape per index in one color. */
export class NavigationRenderer {
  private readonly bodyLayer: Container;
  /** The one Graphics of the shape markings, reused and cleared per render: a fresh one per render leaked memory on every redraw. */
  private readonly shapes = new Graphics();

  /** With `eraseGaps` each label's gap ring is cut out of what lies below (the parent must be an isolated group) instead of painted in the floor color. */
  constructor(bodyContainer: Container, private readonly eraseGaps = false) {
    this.bodyLayer = new Container();
    bodyContainer.addChild(this.bodyLayer);
  }

  clear(): void {
    this.bodyLayer.removeChildren().forEach((c) => { if (c !== this.shapes) c.destroy({ children: true }); });
    this.shapes.clear();
  }

  render(data: NavigationRenderData): void {
    this.clear();
    if (data.style.mode === "none" || data.labels.length === 0) return;
    const style = effectiveNavigation(data.style);
    const gap = Math.max(0, style.gap);
    const asShape = style.marking === "color" || style.marking === "symbol";
    // A color marking has no border: every shape carries its own color.
    const border = style.marking === "color" ? 0 : Math.max(0, style.borderWidth);
    const { w } = navigationLabelSize(style);
    const rounded = style.cornerStyle === "round";

    // Shape markings share one Graphics: ring, border and fill are drawn in order, so each label still covers the ones before it.
    const shapes = asShape ? this.shapes : null;
    if (shapes) this.bodyLayer.addChild(shapes);

    for (const label of data.labels) {
      const [cx, cy] = label.pos;
      if (shapes) {
        // The gap ring is drawn with the body, above the markers, so it clears the markers under the label.
        if (gap > 0 && this.eraseGaps) {
          // A blend mode belongs to a whole Graphics: the ring and the label on top of it get their own.
          const cut = new Graphics();
          cut.blendMode = "erase";
          drawMarkerShape(cut, label.shape ?? "circle", cx, cy, w / 2 + gap + border, rounded);
          cut.fill(0xffffff);
          const body = new Graphics();
          drawMarkerWithBorder(body, label.shape ?? "circle", cx, cy, w / 2, rounded, label.color ?? style.symbolColor, style.borderColor, border);
          this.bodyLayer.addChild(cut, body);
          continue;
        }
        if (gap > 0) {
          drawMarkerShape(shapes, label.shape ?? "circle", cx, cy, w / 2 + gap + border, rounded);
          shapes.fill(data.floorColor);
        }
        drawMarkerWithBorder(shapes, label.shape ?? "circle", cx, cy, w / 2, rounded, label.color ?? style.symbolColor, style.borderColor, border);
        continue;
      }
      const plate = drawTextPlate(style, { x: cx, y: cy }, data.floorColor);
      if (plate) this.bodyLayer.addChild(plate);
      const text = makeCenteredLabel(label.text, style.textFont, style.textSize, style.textColor);
      text.x = cx;
      text.y = cy;
      this.bodyLayer.addChild(text);
    }
  }

  destroy(): void {
    this.clear();
    this.shapes.destroy();
    this.bodyLayer.destroy({ children: true });
  }
}
