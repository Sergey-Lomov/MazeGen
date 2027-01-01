import type { FieldConfig, TessellationConfig } from "../fieldConfig";
import type { ElementsConfig, SplitPattern } from "../wasm/types";
import { getTessellationCellTypes, getTessellationNodeShapes, getTessellationShapes, type CellTypeShapes } from "../wasm/mazeService";
import { originCellOf } from "./splitPatternTile";

/// Shape template keys per tessellation config (`{ kind, params }` fully identifies the built
/// instance, same key `cartesianCache.ts` uses). Asked from core once per config, since store
/// actions and selectors query this on every tessellation change/preview render.
const keysCache = new Map<string, string[]>();
const cellTypeKeysCache = new Map<string, string[]>();
const anchorShapeCache = new Map<string, string>();
const nodeShapesCache = new Map<string, CellTypeShapes[]>();

function configKey(tessellation: TessellationConfig): string {
  return JSON.stringify(tessellation);
}

/** Node shapes per cell type of `tessellation`, asked from core once per config (a config fully
 *  identifies the built instance). */
export function nodeShapesOf(tessellation: TessellationConfig): CellTypeShapes[] {
  const key = configKey(tessellation);
  let shapes = nodeShapesCache.get(key);
  if (shapes === undefined) {
    shapes = getTessellationNodeShapes(tessellation);
    nodeShapesCache.set(key, shapes);
  }
  return shapes;
}

/** Shape template keys (core `ShapeDescriptor::key`) the tessellation `tessellation` builds
 *  provides — core's `Tessellation::shape_descriptors()` via wasm (GitHub issue #758). A split
 *  pattern belongs to one of these keys, not to a tessellation: it survives a tessellation change
 *  when the new tessellation provides its key. */
export function shapeKeysOf(tessellation: TessellationConfig): string[] {
  const key = configKey(tessellation);
  let keys = keysCache.get(key);
  if (keys === undefined) {
    keys = getTessellationShapes({ tessellation, points: [] }).keys;
    keysCache.set(key, keys);
  }
  return keys;
}

/** Cell type keys (core `CellType::key`) the tessellation `tessellation` provides — core's
 *  `Tessellation::cell_types()` via wasm (GitHub issue #824). Quality control names forbidden cell
 *  types by these keys, so a key the active tessellation lacks is a config error. */
export function cellTypeKeysOf(tessellation: TessellationConfig): string[] {
  const key = configKey(tessellation);
  let keys = cellTypeKeysCache.get(key);
  if (keys === undefined) {
    keys = getTessellationCellTypes({ tessellation, points: [] }).keys;
    cellTypeKeysCache.set(key, keys);
  }
  return keys;
}

/** Keep shared cell types and preserve identity when the preview would lose no settings. */
export function elementsForTessellation(elements: ElementsConfig, tessellation: TessellationConfig): ElementsConfig {
  const restrictions = elements.cell_type_restrictions;
  if (!restrictions) return elements;
  const keys = cellTypeKeysOf(tessellation);
  const rows = Object.entries(restrictions);
  if (rows.every(([, row]) => Object.keys(row).every((key) => keys.includes(key)))) return elements;

  const kept = rows.flatMap(([kind, row]) => {
    const entries = Object.entries(row).filter(([key]) => keys.includes(key));
    return entries.length ? [[kind, Object.fromEntries(entries)]] : [];
  });
  return { ...elements, cell_type_restrictions: kept.length ? Object.fromEntries(kept) : undefined };
}

/** The patterns whose shape template `tessellation` provides — the ones that survive a switch to
 *  it (GitHub issue #758). */
export function splitPatternsFor(patterns: SplitPattern[], tessellation: TessellationConfig): SplitPattern[] {
  if (!patterns.length) return patterns;
  const shapes = shapeKeysOf(tessellation);
  return patterns.filter((pattern) => shapes.includes(pattern.shape));
}

/** Shape template key a pattern authored against `cfg` belongs to — the template of the cell the
 *  pattern editor draws (`originCellOf`), as core's `Tessellation::shape_of` binds it. */
export function patternShapeOf(cfg: FieldConfig): string {
  const anchor = originCellOf(cfg);
  const key = `${configKey(cfg.tessellation)}@${anchor[0]},${anchor[1]}`;
  let shape = anchorShapeCache.get(key);
  if (shape === undefined) {
    shape = getTessellationShapes({ tessellation: cfg.tessellation, points: [anchor] }).point_shapes[0];
    if (shape === undefined) throw new Error(`pattern anchor ${anchor.join(",")} has no shape template`);
    anchorShapeCache.set(key, shape);
  }
  return shape;
}
