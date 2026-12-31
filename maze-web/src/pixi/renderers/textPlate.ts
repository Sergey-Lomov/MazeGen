import { Graphics } from "pixi.js";
import type { TextPlateStyle } from "../../store/imageExportTypes";
import { drawRoundedPolygon, drawRoundedRect, offsetPolygonPath } from "../../domain/renderers/markerShapes";
import { capsuleHalfWidth, plateSkewPx, rectangularTextFrameHalfExtents } from "../textFit";

/** Half extents of the area a text may fill inside its plate: the plate less the text margin (a parallelogram also less its
 *  skew, a capsule less its rounded ends). Without a plate the frame itself is the plate. The one place the floor label and the composition text agree on it. */
export function textPlateAreaHalfExtents(plate: Pick<TextPlateStyle, "backgroundShape" | "width" | "height" | "skew">, margin: number): { hw: number; hh: number } {
  const shape = plate.backgroundShape === "parallelogram" || plate.backgroundShape === "capsule" ? plate.backgroundShape : "rectangle";
  return rectangularTextFrameHalfExtents(plate.width, plate.height, shape, margin, plate.skew);
}

/** The text area with its width as a function of the block's height: for a capsule a flatter block reaches further into the
 *  rounded ends (`halfWidthFor`); every other plate has one width, so `halfWidthFor` is absent. `hw` and `hh` are the narrowest
 *  rectangle (`textPlateAreaHalfExtents`). */
export function textPlateArea(
  plate: Pick<TextPlateStyle, "backgroundShape" | "width" | "height" | "skew">,
  margin: number,
): { hw: number; hh: number; halfWidthFor?: (blockHalfHeight: number) => number } {
  const { hw, hh } = textPlateAreaHalfExtents(plate, margin);
  if (plate.backgroundShape !== "capsule") return { hw, hh };
  return { hw, hh, halfWidthFor: (blockHalfHeight) => capsuleHalfWidth(plate.width, plate.height, margin, blockHalfHeight) };
}

/** The plate of a text element whose border lies inside its frame: the body (the fill) is the frame shrunk by the border's width
 *  on every side, so the border's outer edge is the frame's edge. The gap ring still grows outward, past the frame. The floor
 *  label does not do this: its size is the body's and the border grows outward too. No plate, no inset. */
export function insetTextPlate<T extends Pick<TextPlateStyle, "backgroundShape" | "width" | "height" | "borderWidth">>(plate: T): T {
  if (plate.backgroundShape === "none") return plate;
  const inset = Math.max(0, plate.borderWidth);
  return { ...plate, width: Math.max(1, plate.width - inset * 2), height: Math.max(1, plate.height - inset * 2) };
}

/** Draws the backplate of a text centred on `center`: the surface-colored gap ring, the border and the fill, from the
 *  outside in. `null` for no plate. `surfaceColor` is what lies under the plate (the floor, the canvas background).
 *
 *  `fillAlpha` and `borderAlpha` (0 to 1, absent means opaque; the composition text's, GitHub issue #1125) make the fill and the
 *  border translucent. Opaque, each layer is a whole shape under the next, which hides what lies below. A translucent plate would
 *  show those layers through each other (the border's color under the fill, the gap's surface color under the border), so the
 *  layers are rings instead: the gap and the border each have their inner shape cut out, and the fill is the body alone. The
 *  gap ring itself stays opaque, in the surface's color. An opaque plate (the floor label's always) is drawn exactly as before. */
export function drawTextPlate(plate: TextPlateStyle & { fillAlpha?: number; borderAlpha?: number }, center: { x: number; y: number }, surfaceColor: number): Graphics | null {
  if (plate.backgroundShape === "none") return null;
  const width = Math.max(1, plate.width);
  const height = Math.max(1, plate.height);
  const x = center.x - width / 2;
  const y = center.y - height / 2;
  const gap = Math.max(0, plate.gap);
  const borderWidth = Math.max(0, plate.borderWidth);
  const fillAlpha = plate.fillAlpha ?? 1;
  const borderAlpha = plate.borderAlpha ?? 1;
  // A sharp body must retain sharp corners in its outward border and gap layers. For a rounded
  // body, grow the radius alongside the offset so the layers stay concentric.
  const offsetRadius = (radius: number, outset: number) => radius === 0 ? 0 : radius + outset;
  const body = new Graphics();

  /** Traces the plate's outline grown outward by `outset`. */
  let trace: (outset: number) => void;
  if (plate.backgroundShape === "rectangle" || plate.backgroundShape === "capsule") {
    // A capsule is a rectangle rounded as far as it goes: the radius is clamped to half the shorter side at draw time, so a
    // resized plate stays a capsule with nothing to update.
    const radius = plate.backgroundShape === "capsule" ? Math.min(width, height) / 2 : Math.min(Math.max(0, plate.cornerRadius), width / 2, height / 2);
    trace = (outset) => drawRoundedRect(body, x - outset, y - outset, width + outset * 2, height + outset * 2, offsetRadius(radius, outset));
  } else {
    const skew = plateSkewPx(width, height, plate.skew);
    const points = [x + skew, y, x + width, y, x + width - skew, y + height, x, y + height];
    const radius = Math.min(Math.max(0, plate.cornerRadius), height / 2, width / 4);
    // Offset the four sharp vertices first, then round those four vertices. Using a rounded
    // offset join here creates extra arc points that `drawRoundedPolygon` treats as corners,
    // which leaves the parallelogram's border visibly less rounded than its fill.
    trace = (outset) => drawRoundedPolygon(body, outset === 0 ? points : offsetPolygonPath(points, outset, 4, "miter"), offsetRadius(radius, outset));
  }

  if (fillAlpha >= 1 && borderAlpha >= 1) {
    if (gap > 0) {
      trace(borderWidth + gap);
      body.fill(surfaceColor);
    }
    if (borderWidth > 0) {
      trace(borderWidth);
      body.fill(plate.borderColor);
    }
    trace(0);
    body.fill(plate.fillColor);
    return body;
  }

  if (gap > 0) {
    trace(borderWidth + gap);
    body.fill(surfaceColor);
    trace(borderWidth);
    body.cut();
  }
  if (borderWidth > 0) {
    trace(borderWidth);
    body.fill({ color: plate.borderColor, alpha: borderAlpha });
    trace(0);
    body.cut();
  }
  trace(0);
  body.fill({ color: plate.fillColor, alpha: fillAlpha });
  return body;
}
