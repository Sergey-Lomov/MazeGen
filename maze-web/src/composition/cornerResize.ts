/** Held keys of a corner drag, as in the field editor's primitives (GitHub issue #1120): `symmetric` (Shift) grows the box about its
 *  centre, so the opposite corner mirrors the dragged one; `proportional` (Ctrl or Cmd) keeps the box's proportions. */
export interface CornerResizeKeys {
  symmetric?: boolean;
  proportional?: boolean;
}

interface P {
  x: number;
  y: number;
}

/** Where a corner drag lands once the keys apply. `fixed` is the corner that stays (the opposite one, or the mirror of the dragged
 *  corner about `centre` while symmetric), `to` the pointer's place after the proportion is kept. The box's own axes are `u` (along
 *  its width) and `v` (along its height); `ratio` is width over height to keep. Without keys both come back as given. */
export function resizeCorner(fixed: P, centre: P, to: P, axes: { u: P; v: P }, ratio: number, keys: CornerResizeKeys): { fixed: P; to: P } {
  if (!keys.symmetric && !keys.proportional) return { fixed, to };
  const base = keys.symmetric ? centre : fixed;
  const { u, v } = axes;
  let along = (to.x - base.x) * u.x + (to.y - base.y) * u.y;
  let across = (to.x - base.x) * v.x + (to.y - base.y) * v.y;
  if (keys.proportional && ratio > 0 && Number.isFinite(ratio)) {
    const width = Math.max(Math.abs(along), Math.abs(across) * ratio);
    along = (along < 0 ? -1 : 1) * width;
    across = (across < 0 ? -1 : 1) * (width / ratio);
  }
  const landed = { x: base.x + u.x * along + v.x * across, y: base.y + u.y * along + v.y * across };
  return { fixed: keys.symmetric ? { x: base.x - u.x * along - v.x * across, y: base.y - u.y * along - v.y * across } : fixed, to: landed };
}
