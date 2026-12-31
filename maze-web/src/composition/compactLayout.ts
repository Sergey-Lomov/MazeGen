/** Compact arrangement of the faces of a standard shape on the sheet (GitHub issue #1122, `Specs/composition.md`, "Compact
 *  composition"). Pure geometry: faces are boxes (box) or equilateral triangles (polyhedra) in world units, and the result is where
 *  each face's centre goes and by how much it is turned. Shared by the Compositions card's button and the print sizing. */

/** A turn applied to a face, degrees clockwise. */
export type FaceTurn = 0 | 90 | 180;

export interface PackedFace {
  /** The centre of the face's box (of its triangle's box) in the packing, `(0, 0)` at the top-left corner of the whole. */
  cx: number;
  cy: number;
  turn: FaceTurn;
}

export interface Packing {
  width: number;
  height: number;
  /** One entry per input face, in input order. */
  faces: PackedFace[];
}

/** Empty cells kept between any two faces. */
export const COMPACT_GAP_CELLS = 1;

/** Most faces the exact subset search packs; more fall back to rows. */
const MAX_EXACT_FACES = 10;

/** Smaller is better: the area of the requested `aspect` (width to height) that holds the layout, then the least empty space,
 *  then the outline closest to that aspect. */
function layoutScore(width: number, height: number, aspect: number): [number, number, number] {
  return [Math.max(width, height * aspect), width * height, Math.abs(width - height * aspect)];
}

function better(a: [number, number, number], b: [number, number, number]): boolean {
  for (let i = 0; i < 3; i++) {
    if (a[i] < b[i] - 1e-9) return true;
    if (a[i] > b[i] + 1e-9) return false;
  }
  return false;
}

interface Sized {
  w: number;
  h: number;
  /** The faces of this packing with their lower-left corner relative to the packing's. */
  parts: { face: number; x: number; y: number; w: number; h: number; turn: FaceTurn }[];
}

function joined(a: Sized, b: Sized, beside: boolean, gap: number): Sized {
  const dx = beside ? a.w + gap : 0;
  const dy = beside ? 0 : a.h + gap;
  return {
    w: beside ? a.w + gap + b.w : Math.max(a.w, b.w),
    h: beside ? Math.max(a.h, b.h) : a.h + gap + b.h,
    parts: [...a.parts, ...b.parts.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }))],
  };
}

/** The boxes packed into the smallest area of the requested `aspect` (width / height of the sheet), `gap` apart, each possibly
 *  turned a quarter. Boxes are split into two groups placed side by side or one above the other, every split is tried; for
 *  each group only the packings no larger in both directions than another are kept (as the box net of core did). */
export function packRectangles(boxes: readonly { width: number; height: number }[], gap: number, aspect = 1): Packing {
  const n = boxes.length;
  if (n === 0) return { width: 0, height: 0, faces: [] };
  if (n > MAX_EXACT_FACES) return packRows(boxes, gap, aspect);
  const best: Sized[][] = Array.from({ length: 1 << n }, () => []);
  boxes.forEach((box, face) => {
    const options: Sized[] = [{ w: box.width, h: box.height, parts: [{ face, x: 0, y: 0, w: box.width, h: box.height, turn: 0 }] }];
    if (Math.abs(box.width - box.height) > 1e-9) {
      options.push({ w: box.height, h: box.width, parts: [{ face, x: 0, y: 0, w: box.height, h: box.width, turn: 90 }] });
    }
    best[1 << face] = options;
  });
  for (let set = 1; set < 1 << n; set++) {
    if (bitCount(set) < 2) continue;
    const lowest = set & -set;
    const candidates: Sized[] = [];
    for (let first = (set - 1) & set; first > 0; first = (first - 1) & set) {
      if (!(first & lowest)) continue;
      for (const a of best[first]) {
        for (const b of best[set ^ first]) {
          candidates.push(joined(a, b, true, gap), joined(a, b, false, gap));
        }
      }
    }
    candidates.sort((p, q) => p.w - q.w || p.h - q.h);
    const kept: Sized[] = [];
    for (const c of candidates) {
      if (kept.length === 0 || c.h < kept[kept.length - 1].h - 1e-9) kept.push(c);
    }
    best[set] = kept;
  }
  let chosen = best[(1 << n) - 1][0];
  for (const c of best[(1 << n) - 1]) {
    if (better(layoutScore(c.w, c.h, aspect), layoutScore(chosen.w, chosen.h, aspect))) chosen = c;
  }
  const faces: PackedFace[] = new Array(n);
  for (const p of chosen.parts) faces[p.face] = { cx: p.x + p.w / 2, cy: p.y + p.h / 2, turn: p.turn };
  return { width: chosen.w, height: chosen.h, faces };
}

function bitCount(value: number): number {
  let count = 0;
  for (let v = value; v > 0; v &= v - 1) count++;
  return count;
}

/** The fallback for many boxes: rows filled left to right, the row length chosen for the aspect. No turns. */
function packRows(boxes: readonly { width: number; height: number }[], gap: number, aspect: number): Packing {
  const total = boxes.reduce((sum, b) => sum + (b.width + gap) * (b.height + gap), 0);
  const rowWidth = Math.sqrt(total * aspect);
  const faces: PackedFace[] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  let width = 0;
  for (const box of boxes) {
    if (x > 0 && x + box.width > rowWidth) {
      x = 0;
      y += rowHeight + gap;
      rowHeight = 0;
    }
    faces.push({ cx: x + box.width / 2, cy: y + box.height / 2, turn: 0 });
    x += box.width + gap;
    rowHeight = Math.max(rowHeight, box.height);
    width = Math.max(width, x - gap);
  }
  return { width, height: y + rowHeight, faces };
}

/** `sin(60 degrees)`: the slanted sides of an equilateral triangle make this angle with its base. */
const SIN_60 = Math.sqrt(3) / 2;

/** Whether the apex of a triangle points up on the screen. */
export interface TriangleFace {
  apexUp: boolean;
}

/** Equilateral triangles of side `edge` in rows of alternating up and down triangles, so that every triangle stands between two
 *  of the other orientation and the rows interlock: neighbours in a row are `edge / 2 + gap / sin 60` apart (their slanted sides
 *  `gap` apart), rows `height + gap` apart (flat sides, and the apexes that meet, `gap` apart). The number of rows is chosen as
 *  for boxes. A face whose apex points the wrong way for its place is turned by 180 degrees. Slot `(row, column)` points up
 *  when `row + column` is even. */
export function packTriangles(faces: readonly TriangleFace[], edge: number, gap: number, aspect = 1): Packing {
  const n = faces.length;
  if (n === 0) return { width: 0, height: 0, faces: [] };
  const height = edge * SIN_60;
  const pitch = edge / 2 + gap / SIN_60;
  let best: { rows: number; width: number; height: number } | null = null;
  for (let rows = 1; rows <= n; rows++) {
    const columns = Math.ceil(n / rows);
    const width = (columns - 1) * pitch + edge;
    const total = rows * height + (rows - 1) * gap;
    if (!best || better(layoutScore(width, total, aspect), layoutScore(best.width, best.height, aspect))) best = { rows, width, height: total };
  }
  const columns = Math.ceil(n / best!.rows);
  const placed: PackedFace[] = faces.map((face, i) => {
    const row = Math.floor(i / columns);
    const column = i % columns;
    const slotUp = (row + column) % 2 === 0;
    return { cx: column * pitch + edge / 2, cy: row * (height + gap) + height / 2, turn: face.apexUp === slotUp ? 0 : 180 };
  });
  return { width: best!.width, height: best!.height, faces: placed };
}
