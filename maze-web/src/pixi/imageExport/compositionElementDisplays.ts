import { Container } from "pixi.js";
import type { MazeAreaData } from "../../composition/mazeAreaData";
import { TEXT_TYPE_ID, textFrameCentre, type TextData } from "../../composition/textData";
import { makeLabelText } from "../renderers/labelFont";
import { makeCenteredLabel } from "../renderers/msdfFont";
import { layoutText } from "./textLayout";
import { capHeightRatio, makeTextMeasure } from "./textMeasure";
import { drawTextPlate, insetTextPlate, textPlateArea } from "../renderers/textPlate";
import { useMazeStore } from "../../store/mazeStore";
import { resolveBackgroundColor } from "../../domain/imageExport/exportMargins";
import { MazeAreaDisplay } from "./MazeAreaDisplay";
import { alphaOf } from "../../composition/colorAlpha";
import {
  CIRCLE_TYPE_ID, CURVE_TYPE_ID, LINE_TYPE_ID, POLYGON_TYPE_ID, RECTANGLE_TYPE_ID, REGULAR_POLYGON_TYPE_ID,
  type LineData, type ShapeStyle,
} from "../../composition/shapeData";
import { closedShapeDisplay, lineDisplay } from "./shapeDisplays";
import { IMAGE_TYPE_ID, type ImageData } from "../../composition/imageData";
import { imageDisplay } from "./imageDisplay";
import { WALKTHROUGH_TYPE_ID, type WalkthroughData } from "../../composition/walkthroughData";
import { walkthroughDisplay } from "./walkthroughDisplay";
import { GRID_TYPE_ID, type GridData } from "../../composition/gridData";
import { gridDisplay } from "./gridDisplay";

/** The glyph whose ink centre stands for the middle of a line of text. */
const REFERENCE_GLYPH = "H";

/** The surface under a text plate when no render mode is active. */
const DEFAULT_SURFACE = 0xffffff;

/** The Pixi object of one composition element. One that draws the maze follows the canvas viewport (culling, pixel-sized
 *  strokes) through `onViewportChanged`, which `CompositionLayer` calls with the viewport in world units. */
export type CompositionDisplay = Container & {
  onViewportChanged?(x: number, y: number, w: number, h: number, scale: number): void;
  /** Called before the first viewport of a display that is rendered once, right after it is built (the export): what it draws
   *  from the viewport must then be ready at once, not after the delay a live canvas allows while panning. */
  prepareForExport?(): void;
};

/** Builds the Pixi object of one composition element from its type's `data`, positioned in the canvas's world units. */
export type CompositionElementDisplay = (data: unknown) => CompositionDisplay;

/** The frame's centre is the container's origin; the element's rotation is applied by `CompositionLayer`. The backplate is the floor label's (`drawTextPlate`) with its border inside the frame (`insetTextPlate`) and the gap outside it,
 *  the text sits in the plate less its margin (`textPlateArea`). `layoutText` breaks, wraps and cuts the text to that
 *  area; each line is one label anchored at the left of its pen and the middle of its line box (not of its ink), so what the
 *  glyphs look like never moves it: leading spaces shift a line, descenders do not. The gap ring takes the active render
 *  mode's background as the surface under the plate. */
function textDisplay(raw: unknown): Container {
  const d = raw as TextData;
  const root = new Container();
  const centre = textFrameCentre(d);
  root.position.set(centre.x, centre.y);
  const state = useMazeStore.getState();
  const surface = state.activeRenderMode ? resolveBackgroundColor(state.activeRenderMode, state) : DEFAULT_SURFACE;
  const body = insetTextPlate(d);
  const plate = drawTextPlate(body, { x: 0, y: 0 }, surface);
  if (plate) root.addChild(plate);
  const color = Number.parseInt(d.color.slice(1), 16);
  const measure = makeTextMeasure(d.font, d.fontSize);
  // The line box is not centred on what the eye sees: caps sit above its middle. Every line gets the same correction, taken from
  // a fixed reference glyph (never from the line's own ink), so the block looks centred and no line moves with its letters.
  const reference = makeCenteredLabel(REFERENCE_GLYPH, d.font, d.fontSize, color);
  const inkShift = reference.pivot.y;
  reference.destroy();
  const { hw, hh, halfWidthFor } = textPlateArea(body, d.textMargin);
  for (const { line, x, y } of layoutText({ ...d, width: hw * 2, height: hh * 2 }, measure, halfWidthFor && { halfWidthFor, capRatio: capHeightRatio(d.font) })) {
    if (line === "") continue;
    const label = makeLabelText(line, d.font, d.fontSize, color);
    label.anchor.set(0, 0.5);
    label.pivot.y = inkShift;
    label.position.set(x, y);
    label.alpha = alphaOf(d.colorAlpha);
    root.addChild(label);
  }
  return root;
}

/** One display factory per registered element type id (`ELEMENT_TYPES`); a test fails when a type has none. */
export const COMPOSITION_ELEMENT_DISPLAYS: Record<string, CompositionElementDisplay> = {
  [TEXT_TYPE_ID]: textDisplay,
  [LINE_TYPE_ID]: (data) => lineDisplay(data as LineData),
  [CURVE_TYPE_ID]: (data) => lineDisplay(data as LineData),
  [CIRCLE_TYPE_ID]: (data) => closedShapeDisplay(CIRCLE_TYPE_ID, data as ShapeStyle),
  [RECTANGLE_TYPE_ID]: (data) => closedShapeDisplay(RECTANGLE_TYPE_ID, data as ShapeStyle),
  [REGULAR_POLYGON_TYPE_ID]: (data) => closedShapeDisplay(REGULAR_POLYGON_TYPE_ID, data as ShapeStyle),
  [POLYGON_TYPE_ID]: (data) => closedShapeDisplay(POLYGON_TYPE_ID, data as ShapeStyle),
  [IMAGE_TYPE_ID]: (data) => imageDisplay(data as ImageData),
  [WALKTHROUGH_TYPE_ID]: (data) => walkthroughDisplay(data as WalkthroughData),
  [GRID_TYPE_ID]: (data) => gridDisplay(data as GridData),
  maze_area: (data) => new MazeAreaDisplay(data as MazeAreaData),
};
