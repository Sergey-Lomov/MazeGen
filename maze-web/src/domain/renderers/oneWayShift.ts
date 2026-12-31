import type { WallEdge } from "./types";

/** Where a wall's one-way indicator is centered: the wall's contact point, moved by `oneWayOffset` (a conditioned door's indicator stands clear of the door's symbol). */
export function oneWayIndicatorCenter(edge: Pick<WallEdge, "oneWayOffset">, contact: { x: number; y: number }): [number, number] {
  const offset = edge.oneWayOffset;
  return offset ? [contact.x + offset[0], contact.y + offset[1]] : [contact.x, contact.y];
}
