import { Container, Graphics } from "pixi.js";
import type { AnchorPosition, ScenarioMarkerStyle, ScenarioRepeatSettings, ScenarioValueSettings, TextPlateStyle, TextStyleFields } from "../../store/imageExportTypes";
import { anchoredBoxCenter, type ScenarioNodeEventMarker, type ScenarioMarkerLabels, type ScenarioSign } from "../../domain/selectors/mazeSelectors/scenarioNodeEvents";
import type { ScenarioElementColors } from "../../domain/scenarioSignTargets";
import { drawMarkerBorderRing, drawMarkerUnderlay, drawMarkerWithBorder } from "../../domain/renderers/markerShapes";
import { NO_MARKER_SCALING, type MarkerScaler } from "../../domain/markerScale";
import { makeCenteredLabel } from "./msdfFont";
import { drawTextPlate } from "./textPlate";
import { measureText, minFittingPlateWidth } from "../textFit";
import { plainLabelFont } from "../../domain/renderers/fontChoice";
import { PICTOGRAM_VIEWBOX, pictogramSvg } from "./scenarioPictogramSvg";

/** One event marker with everything it is drawn with: the look of its variable, with the colors the sign takes over already in place, its
 *  labels and the colors of the labels' elements. */
export interface ScenarioNodeEventDrawable {
  marker: ScenarioNodeEventMarker;
  sign: ScenarioSign;
  style: ScenarioMarkerStyle;
  /** The marker's border is colored by the sign: it stays visible, as a ring, while the body is hidden. */
  borderBySign: boolean;
  labels: ScenarioMarkerLabels;
  /** The look of the two labels of the variable (its own overrides in place); the texts are `labels`. */
  valueLabel: ScenarioValueSettings;
  repeatLabel: ScenarioRepeatSettings;
  /** The colors of the elements as drawn: the label colors the sign takes over, and every other target's own color. */
  colors: ScenarioElementColors;
}

/** The colors a label is drawn with besides its own settings. */
interface LabelColors {
  textColor: number;
  fillColor: number;
  borderColor: number;
}

export interface ScenarioNodeEventRenderData {
  markers: ScenarioNodeEventDrawable[];
  /** Floor color: the gap ring around a marker (and the plates' gap) is drawn in it. */
  floorColor: number;
  scaler?: MarkerScaler;
}

type LabelSettings = (TextStyleFields & TextPlateStyle & { position: AnchorPosition; autoWidth?: boolean }) | ScenarioValueSettings | ScenarioRepeatSettings;

/** The unscaled width of the plate of `text`: the configured one, or with `autoWidth` the narrowest that holds the text (never narrower than the plate is high). */
export function scenarioLabelPlateWidth(text: string, label: LabelSettings): number {
  if (!label.autoWidth || label.backgroundShape === "none") return label.width;
  return minFittingPlateWidth({
    text, font: plainLabelFont(label.textFont), shape: "square", plateSize: 0,
    plateWidth: label.width, plateHeight: label.height, plateShape: label.backgroundShape, plateSkew: label.skew, margin: label.textMargin,
  }, label.textSize, label.height);
}

/** The size the label `text` takes at `factor` times its configured size: its plate when it has one, else the text's own extent. */
export function scenarioLabelFrame(text: string, label: LabelSettings, factor: number): { width: number; height: number } {
  if (label.backgroundShape !== "none") return { width: Math.max(1, scenarioLabelPlateWidth(text, label) * factor), height: Math.max(1, label.height * factor) };
  const extent = measureText(text, label.textFont, label.textSize * factor);
  return { width: extent.width, height: extent.height };
}

/** Radius of the square a marker's labels are placed in: the fill with its border, or, while the body is hidden and an icon is shown, the icon. */
export function scenarioMarkerBoxRadius(style: Pick<ScenarioMarkerStyle, "size" | "showBody" | "pictogram" | "pictogramSize">, borderWidth: number, factor: number): number {
  if (!style.showBody && style.pictogram !== "none") return (style.pictogramSize / 2) * factor;
  return (style.size / 2 + borderWidth) * factor;
}

/** "Scenario" > "Events" layer (GitHub issue #1157): a marker per node event with an optional pictogram, a value
 *  label and a repeatability label centered on anchors of the marker's square. The labels' gap ring is the floor's color and covers the marker. Drawn above the connection markers. */
export class ScenarioNodeEventRenderer {
  private readonly layer: Container;
  private readonly shapes = new Graphics();

  constructor(container: Container) {
    this.layer = new Container();
    container.addChild(this.layer);
  }

  clear(): void {
    this.layer.removeChildren().forEach((child) => { if (child !== this.shapes) child.destroy({ children: true }); });
    this.shapes.clear();
  }

  render(data: ScenarioNodeEventRenderData): void {
    this.clear();
    if (data.markers.length === 0) return;
    const scaler = data.scaler ?? NO_MARKER_SCALING;
    this.layer.addChild(this.shapes);
    const overlays = new Container();
    for (const drawable of data.markers) {
      const { marker, style, labels, colors } = drawable;
      const factor = scaler.factorAt(marker.pos, style.sizeAdaptation) * (marker.scale ?? 1);
      const [cx, cy] = marker.pos;
      const radius = (style.size / 2) * factor;
      const borderWidth = style.borderWidth * factor;
      const gapWidth = style.gapWidth * factor;
      const rounded = style.cornerStyle === "round";
      if (style.showBody) {
        if (gapWidth > 0) drawMarkerUnderlay(this.shapes, style.shape, cx, cy, radius, rounded, borderWidth + gapWidth, data.floorColor, borderWidth);
        drawMarkerWithBorder(this.shapes, style.shape, cx, cy, radius, rounded, style.fillColor, style.borderColor, borderWidth);
      } else if (drawable.borderBySign) {
        // The sign of a change as the border color stays visible without the body: just the ring.
        drawMarkerBorderRing(this.shapes, style.shape, cx, cy, radius, rounded, style.borderColor, borderWidth);
      }

      const svg = pictogramSvg(style.pictogram, style.pictogramColor, style.pictogramFilled, style.pictogramStrokeWidth);
      if (svg !== null && style.pictogramSize > 0) {
        const icon = new Graphics().svg(svg);
        const scale = (style.pictogramSize * factor) / PICTOGRAM_VIEWBOX;
        icon.scale.set(scale);
        icon.position.set(cx - (PICTOGRAM_VIEWBOX * scale) / 2, cy - (PICTOGRAM_VIEWBOX * scale) / 2);
        overlays.addChild(icon);
      }
      const half = scenarioMarkerBoxRadius(style, style.borderWidth, factor);
      if (labels.value !== null) {
        this.addLabel(overlays, labels.value, drawable.valueLabel, { textColor: colors.valueText, fillColor: colors.valuePlateFill, borderColor: colors.valuePlateBorder }, [cx, cy], half, factor, data.floorColor);
      }
      if (labels.repeat !== null) {
        this.addLabel(overlays, labels.repeat, drawable.repeatLabel, { textColor: drawable.repeatLabel.textColor, fillColor: colors.repeatPlateFill, borderColor: colors.repeatPlateBorder }, [cx, cy], half, factor, data.floorColor);
      }
    }
    this.layer.addChild(overlays);
  }

  private addLabel(into: Container, text: string, label: LabelSettings, colors: LabelColors, center: [number, number], half: number, factor: number, floorColor: number): void {
    const frame = scenarioLabelFrame(text, label, factor);
    const [x, y] = anchoredBoxCenter(label.position, center, half);
    const plate = drawTextPlate({
      ...label,
      fillColor: colors.fillColor, borderColor: colors.borderColor,
      width: frame.width, height: frame.height,
      cornerRadius: label.cornerRadius * factor, gap: label.gap * factor, borderWidth: label.borderWidth * factor,
    }, { x, y }, floorColor);
    if (plate) into.addChild(plate);
    const glyphs = makeCenteredLabel(text, label.textFont, label.textSize * factor, colors.textColor);
    glyphs.x = x;
    glyphs.y = y;
    into.addChild(glyphs);
  }

  destroy(): void {
    this.clear();
    this.shapes.destroy();
    this.layer.destroy({ children: true });
  }
}
