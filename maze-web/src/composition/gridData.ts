import * as m from "~/paraglide/messages";
import { assertObject, optNumber } from "../validation/validatePrimitives";
import type { Point } from "./shapeData";

export const GRID_TYPE_ID = "grid";

/** Data of a `grid` element (GitHub issue #1104): the selected tessellation's lattice drawn like the active render mode's own grid,
 *  with the lattice translated by `offset` (world units). It fills the whole canvas, so it has no frame and no canvas editing. */
export interface GridData {
  offset: Point;
}

/** The name of the `ordinal`-th grid of a composition: the first is just "Grid", the numbers start with the second. */
export function gridElementName(ordinal: number): string {
  return ordinal <= 1 ? m["composition.type.grid"]() : m["composition.element.default_name.grid"]({ number: ordinal });
}

export function defaultGridData(): GridData {
  return { offset: { x: 0, y: 0 } };
}

export function validateGridData(raw: unknown, path: string): GridData {
  const obj = assertObject(raw, path);
  const offset = typeof obj.offset === "object" && obj.offset !== null && !Array.isArray(obj.offset) ? (obj.offset as Record<string, unknown>) : null;
  const finite = (key: string) => {
    const n = optNumber(offset, key, 0);
    return Number.isFinite(n) ? n : 0;
  };
  return { offset: { x: finite("x"), y: finite("y") } };
}

/** The bottom-most visible grid element of a composition's list (the list is bottom first), or `undefined`. */
export function bottomGridElement<T extends { type: string; visible?: boolean }>(elements: readonly T[]): T | undefined {
  return elements.find((e) => e.type === GRID_TYPE_ID && e.visible !== false);
}
