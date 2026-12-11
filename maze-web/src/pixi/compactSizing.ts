import { isSwitchedShape, type FieldShape, type PolyhedronShapeName } from "../fieldConfig";
import { COMPACT_GAP_CELLS, packRectangles, packTriangles, type Packing } from "../composition/compactLayout";
import { compactKindOf } from "../composition/compactComposition";
import { polyhedronFaceCount, presetParams } from "../domain/fieldOps";
import type { PredefinedFieldConfig, PrintFieldSizingResult } from "./fieldPrintSizing";

/** Print sizing of a box or a polyhedron whose faces the Compact composition button will arrange (GitHub issue #1122,
 *  `Specs/composition.md`): the largest size whose packed faces fit the printable area. Lengths are in cell sides. */

/** Largest side searched, as core's radial print sizing. */
const MAX_SIDE = 500;

type BoxShape = Extract<FieldShape, { shape: "box" }>;

/** Whether `config` is sized with its faces packed. */
export function isCompactSizable(config: PredefinedFieldConfig): boolean {
  return compactKindOf(config) !== null;
}

/** The box keeping its proportions with `longest` cells along its longest side. */
function scaledBox(shape: BoxShape, longest: number): BoxShape {
  const scale = longest / Math.max(shape.width, shape.height, shape.depth, 1);
  const side = (value: number) => Math.max(1, Math.round(value * scale));
  return { ...shape, width: side(shape.width), height: side(shape.height), depth: side(shape.depth) };
}

function boxPacking(shape: BoxShape, aspect: number): Packing {
  const { width: w, height: h, depth: d } = shape;
  return packRectangles([
    { width: d, height: h }, { width: w, height: h }, { width: d, height: h },
    { width: w, height: h }, { width: w, height: d }, { width: w, height: d },
  ], COMPACT_GAP_CELLS, aspect);
}

function polyhedronPacking(faces: number, side: number, aspect: number): Packing {
  return packTriangles(Array.from({ length: faces }, () => ({ apexUp: true })), side, COMPACT_GAP_CELLS, aspect);
}

/** The largest `value` in `1..=max` with `fits(value)`, 0 when even 1 does not. `fits` is monotone (true up to a limit). */
function largestFitting(fits: (value: number) => boolean, max: number): number {
  if (!fits(1)) return 0;
  let low = 1;
  let high = max + 1;
  for (let step = 1; low + step < high; step *= 2) {
    if (!fits(low + step)) {
      high = low + step;
      break;
    }
    low += step;
  }
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (fits(mid)) low = mid;
    else high = mid;
  }
  return low;
}

/** The size of `current` (a box or a polyhedron) that fills the printable area when its faces are packed for it; `null` when
 *  nothing fits. */
export function compactPrintFieldConfig(
  current: PredefinedFieldConfig,
  usableWidthMm: number,
  usableHeightMm: number,
  cellSideMm: number,
): PrintFieldSizingResult | null {
  const { shape } = current;
  if (!isSwitchedShape(shape)) return null;
  const aspect = usableWidthMm / usableHeightMm;
  const fits = (packing: Packing) => packing.width * cellSideMm <= usableWidthMm + 1e-9 && packing.height * cellSideMm <= usableHeightMm + 1e-9;
  let sized: FieldShape;
  let packing: Packing;
  if (shape.shape === "box") {
    const max = presetParams(current.tessellation, "box").find((param) => param.name === "width")?.max ?? MAX_SIDE;
    const longest = largestFitting((value) => fits(boxPacking(scaledBox(shape, value), aspect)), max);
    if (longest === 0) return null;
    const box = scaledBox(shape, longest);
    sized = box;
    packing = boxPacking(box, aspect);
  } else {
    const name: PolyhedronShapeName = shape.shape;
    const faces = polyhedronFaceCount(current.tessellation, name);
    const max = Math.min(MAX_SIDE, presetParams(current.tessellation, name).find((param) => param.name === "side")?.max ?? MAX_SIDE);
    const side = largestFitting((value) => fits(polyhedronPacking(faces, value, aspect)), max);
    if (side === 0) return null;
    sized = { ...shape, side };
    packing = polyhedronPacking(faces, side, aspect);
  }
  return {
    config: { ...current, shape: sized } as PredefinedFieldConfig,
    fieldWidthMm: packing.width * cellSideMm,
    fieldHeightMm: packing.height * cellSideMm,
    usableWidthMm,
    usableHeightMm,
    limit: null,
  };
}
