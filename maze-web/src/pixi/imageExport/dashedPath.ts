import type { Graphics } from "pixi.js";

/** Traces a dashed path on `g` (the caller strokes it): one continuous contour whose dash pattern runs on around the corners
 *  without restarting, so a dash may bend at a corner. A closed path returns to its first point. Pixi has no dashed stroke. */
export function traceDashedPath(g: Graphics, path: readonly { x: number; y: number }[], closed: boolean, dash: number, gap: number): void {
  if (path.length < 2) return;
  const n = path.length;
  let drawing = true;
  let left = dash;
  g.moveTo(path[0].x, path[0].y);
  const segments = closed ? n : n - 1;
  for (let i = 0; i < segments; i++) {
    const p = path[i];
    const q = path[(i + 1) % n];
    const length = Math.hypot(q.x - p.x, q.y - p.y);
    for (let at = 0; at < length;) {
      const step = Math.min(left, length - at);
      at += step;
      left -= step;
      const x = p.x + ((q.x - p.x) * at) / length;
      const y = p.y + ((q.y - p.y) * at) / length;
      if (drawing) g.lineTo(x, y);
      else g.moveTo(x, y);
      if (left <= 1e-9) {
        drawing = !drawing;
        left = drawing ? dash : gap;
      }
    }
  }
}
