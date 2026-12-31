import type { RenderModeId } from "./imageExportTypes";
import type { NodeDto, EdgeDto, NavNodeDto, NavEdgeDto, MazeStatisticsDto, RouteInfoDto, IssueDto, RuleParamDescriptor, ScenarioConfig } from "../wasm/types";
import type { DisplayOrientation, FieldConfig, FieldShape, PresetFieldShape, PresetFieldShapeName, TessellationConfig } from "../fieldConfig";
import { hexOrientationOf, tessellationConfigOf, triOrientationOf } from "../fieldConfig";
import { encodePoint, decodePoint } from "../domain/tessellationProjection";
import { availablePresetKeys, presetParams } from "../domain/fieldOps";
import { TESSELLATION_UI } from "../domain/geometry/tessellationUi";
import type { PresetConnectionEntry, PresetTeleportEntry, PresetVerticalPassageEntry, PresetElevatorEntry, LevelField, ResolveFieldAt } from "../domain/fieldEditUtils";
import { computeAutoLockedNodes } from "../domain/fieldEditUtils";
import { presetEdgeKey } from "../domain/presetSplitResolve";
import { tessellationFingerprint } from "./topologyWire";
import type { PresetEndpoint } from "../domain/presetEndpoint";
import { remapPresetEndpointLevel, remapLevelKey } from "../domain/presetEndpoint";
import type {
  MazeState, TessellationKind, HexOrientation, TriOrientation, DebugArenaHandle, FloorFieldConfig,
} from "./storeTypes";
import { withPresetCreases, withPresetTopology } from "./presetTopology";
import { presetStartOf, presetFinishOf } from "./presetMarkers";
import { withWaypointMarkers } from "../scenario/scenarioWaypoints";

/** The active floor's own field-shape state — the per-floor scoping point every field-editing
 * helper below reads/writes through (GitHub issue #338). */
export function activeFloorField(state: MazeState): FloorFieldConfig {
  return state.floorFields[state.activeFloorId];
}

/** `floorTopology` without the given floors' glues. Glues belong to the custom field they were
 * drawn on, so a floor leaving custom editing drops them. Returns the same object when there is
 * nothing to drop. */
export function withoutFloorTopology(floorTopology: MazeState["floorTopology"], floorIds: string[]): MazeState["floorTopology"] {
  if (!floorIds.some((id) => floorTopology[id] !== undefined)) return floorTopology;
  const next = { ...floorTopology };
  for (const id of floorIds) delete next[id];
  return next;
}

/** Replaces the active floor's FloorFieldConfig, keyed by `state.activeFloorId`. */
export function withActiveFloorField(state: MazeState, patch: Partial<FloorFieldConfig>): { floorFields: Record<string, FloorFieldConfig> } {
  return {
    floorFields: {
      ...state.floorFields,
      [state.activeFloorId]: { ...activeFloorField(state), ...patch },
    },
  };
}

/** The active floor's 0-based `levels_ordered()`/`level_fields` index (GitHub issue #340) — the
 * value stamped onto a `PresetEndpoint.level` for anything the user places while this floor is
 * active (edge presets, teleport endpoints, locks, split points, and the start/finish/gen-source
 * markers). `undefined` for floor 0 so the wire stays byte-identical to pre-#340 single-floor
 * projects (`PresetEndpoint.level === undefined` already means floor 0 everywhere). */
export function activeFloorLevel(state: { floors: MazeState["floors"]; activeFloorId: MazeState["activeFloorId"] }): number | undefined {
  const index = state.floors.findIndex((f) => f.id === state.activeFloorId);
  return index <= 0 ? undefined : index;
}

/** Rewrites every `PresetEndpoint.level`-bearing piece of preset state to keep pointing at the
 * same floor after `moveFloor` swaps two floors' array positions (GitHub issue #340) — `level` is
 * a positional index into `floors`, so without this remap a preset would silently jump to
 * whichever floor now occupies its old array slot. `swap` is the pair of 0-based indices that
 * traded places. */
export function remapPresetLevelsOnFloorSwap(state: MazeState, swap: [number, number]): {
  presetConnections: Map<string, PresetConnectionEntry>;
  scenarioComponents: MazeState["scenarioComponents"];
  presetGenSource: PresetEndpoint | null;
  lockedNodes: Map<string, import("../wasm/types").NodeLockKind>;
  presetTeleports: PresetTeleportEntry[];
  presetVerticalPassages: PresetVerticalPassageEntry[];
  presetElevators: PresetElevatorEntry[];
  presetSplitPoints: Record<string, number[]>;
  presetActiveSplitNode: Record<string, PresetEndpoint>;
} {
  const remapEp = (ep: PresetEndpoint) => remapPresetEndpointLevel(ep, swap);
  const remapEpOrNull = (ep: PresetEndpoint | null) => (ep === null ? null : remapEp(ep));

  const presetConnections = new Map<string, PresetConnectionEntry>();
  for (const entry of state.presetConnections.values()) {
    const from = remapEp(entry.from);
    const to = remapEp(entry.to);
    presetConnections.set(presetEdgeKey(from, to), { ...entry, from, to });
  }

  const lockedNodes = new Map<string, import("../wasm/types").NodeLockKind>();
  for (const [key, kind] of state.lockedNodes) lockedNodes.set(remapLevelKey(key, swap), kind);

  const presetTeleports = state.presetTeleports.map((t) => ({ ...t, from: remapEp(t.from), to: remapEp(t.to) }));
  const presetVerticalPassages = state.presetVerticalPassages.map((p) => ({ ...p, from: remapEp(p.from), to: remapEp(p.to) }));
  const presetElevators = state.presetElevators.map((e) => ({ ...e, floors: e.floors.map(remapEp) }));

  const presetSplitPoints: Record<string, number[]> = {};
  for (const [key, slots] of Object.entries(state.presetSplitPoints)) presetSplitPoints[remapLevelKey(key, swap)] = slots;

  const presetActiveSplitNode: Record<string, PresetEndpoint> = {};
  for (const [key, ep] of Object.entries(state.presetActiveSplitNode)) presetActiveSplitNode[remapLevelKey(key, swap)] = remapEp(ep);

  return {
    presetConnections,
    scenarioComponents: withWaypointMarkers(state.scenarioComponents, {
      start: remapEpOrNull(presetStartOf(state)),
      finish: remapEpOrNull(presetFinishOf(state)),
    }),
    presetGenSource: remapEpOrNull(state.presetGenSource),
    lockedNodes,
    presetTeleports,
    presetVerticalPassages,
    presetElevators,
    presetSplitPoints,
    presetActiveSplitNode,
  };
}

/** Level-index equivalent of `remapPresetLevelsOnFloorSwap`, for `removeFloor` (GitHub issue
 * #340): every preset entry naming the removed floor (`removedLevel`, `undefined` = floor 0) is
 * dropped entirely — its floor no longer exists — and every entry above it has its `level` shifted
 * down by one to track the same floor's new array position, mirroring how `removeFloor` already
 * deletes the removed id's own `floorFields` entry. */
export function dropPresetLevelOnFloorRemove(state: MazeState, removedLevel: number): {
  presetConnections: Map<string, PresetConnectionEntry>;
  scenarioComponents: MazeState["scenarioComponents"];
  presetGenSource: PresetEndpoint | null;
  lockedNodes: Map<string, import("../wasm/types").NodeLockKind>;
  presetTeleports: PresetTeleportEntry[];
  presetVerticalPassages: PresetVerticalPassageEntry[];
  presetElevators: PresetElevatorEntry[];
  presetSplitPoints: Record<string, number[]>;
  presetActiveSplitNode: Record<string, PresetEndpoint>;
} {
  const shift = (level: number | undefined): number | undefined => {
    const current = level ?? 0;
    const next = current > removedLevel ? current - 1 : current;
    return next === 0 ? undefined : next;
  };
  const touchesRemoved = (level: number | undefined) => (level ?? 0) === removedLevel;
  const shiftEp = (ep: PresetEndpoint): PresetEndpoint => {
    const level = shift(ep.level);
    return level === ep.level ? ep : { ...ep, level };
  };
  const shiftEpOrNull = (ep: PresetEndpoint | null): PresetEndpoint | null =>
    ep === null || touchesRemoved(ep.level) ? null : shiftEp(ep);

  const presetConnections = new Map<string, PresetConnectionEntry>();
  for (const entry of state.presetConnections.values()) {
    if (touchesRemoved(entry.from.level) || touchesRemoved(entry.to.level)) continue;
    const from = shiftEp(entry.from);
    const to = shiftEp(entry.to);
    presetConnections.set(presetEdgeKey(from, to), { ...entry, from, to });
  }

  const shiftKey = (key: string): string | null => {
    const [pointPart, levelPart] = key.split("@");
    const level = levelPart === undefined ? undefined : Number(levelPart);
    if (touchesRemoved(level)) return null;
    const next = shift(level);
    return next === undefined ? pointPart : `${pointPart}@${next}`;
  };

  const lockedNodes = new Map<string, import("../wasm/types").NodeLockKind>();
  for (const [key, kind] of state.lockedNodes) {
    const nextKey = shiftKey(key);
    if (nextKey !== null) lockedNodes.set(nextKey, kind);
  }

  const presetTeleports = state.presetTeleports
    .filter((t) => !touchesRemoved(t.from.level) && !touchesRemoved(t.to.level))
    .map((t) => ({ ...t, from: shiftEp(t.from), to: shiftEp(t.to) }));

  const presetVerticalPassages = state.presetVerticalPassages
    .filter((p) => !touchesRemoved(p.from.level) && !touchesRemoved(p.to.level))
    .map((p) => ({ ...p, from: shiftEp(p.from), to: shiftEp(p.to) }));

  // An elevator loses its entry entirely if the removed floor was one of its endpoints (the same
  // "nowhere to go" rationale as the other collections above); a surviving elevator has every
  // remaining endpoint's level shifted down.
  const presetElevators = state.presetElevators
    .filter((e) => !e.floors.some((f) => touchesRemoved(f.level)))
    .map((e) => ({ ...e, floors: e.floors.map(shiftEp) }));

  const presetSplitPoints: Record<string, number[]> = {};
  for (const [key, slots] of Object.entries(state.presetSplitPoints)) {
    const nextKey = shiftKey(key);
    if (nextKey !== null) presetSplitPoints[nextKey] = slots;
  }

  const presetActiveSplitNode: Record<string, PresetEndpoint> = {};
  for (const [key, ep] of Object.entries(state.presetActiveSplitNode)) {
    const nextKey = shiftKey(key);
    if (nextKey !== null) presetActiveSplitNode[nextKey] = shiftEp(ep);
  }

  return {
    presetConnections,
    scenarioComponents: withWaypointMarkers(state.scenarioComponents, {
      start: shiftEpOrNull(presetStartOf(state)),
      finish: shiftEpOrNull(presetFinishOf(state)),
    }),
    presetGenSource: shiftEpOrNull(state.presetGenSource),
    lockedNodes,
    presetTeleports,
    presetVerticalPassages,
    presetElevators,
    presetSplitPoints,
    presetActiveSplitNode,
  };
}

/** The kind's "full" preset shape (Specs/field-editor.md, "Default shape per kind"). */
const DEFAULT_SHAPE_BY_KIND: Record<TessellationKind, PresetFieldShapeName> = {
  square: "rect",
  hex: "hexagon",
  tri: "triangle",
  cairo: "rect",
  square_octagon: "rect",
  brick: "rect",
  trihexagonal: "rect",
  snub_hexagonal: "rect",
  rhombitrihexagonal: "rect",
  truncated_hexagonal: "rect",
  truncated_trihexagonal: "rect",
  elongated_triangular: "rect",
  snub_square: "rect",
  curved_quadrilateral: "rect",
  radial: "circle",
  voronoi: "circle",
};

/** The kind's default preset shape. */
export function defaultShapeOf(kind: TessellationKind): PresetFieldShapeName {
  return DEFAULT_SHAPE_BY_KIND[kind];
}

/** The preset shape the editor selects for `cfg`: its own shape for a preset field, otherwise
 * `previous` (the floor's last selection) when the tessellation still offers it, otherwise the
 * kind's default. */
export function selectedShapeFor(cfg: FieldConfig, previous?: PresetFieldShapeName): PresetFieldShapeName {
  if (cfg.shape.shape !== "custom") return cfg.shape.shape;
  const offered = availablePresetKeys(cfg.tessellation);
  return previous !== undefined && offered.includes(previous) ? previous : DEFAULT_SHAPE_BY_KIND[cfg.tessellation.kind];
}

/** Default params of each preset shape per kind — UI registry metadata. */
const DEFAULT_PRESET_SHAPES: Record<TessellationKind, Partial<Record<PresetFieldShapeName, PresetFieldShape>>> = {
  square: {
    rect: { shape: "rect", cols: 11, rows: 11 },
    cylinder: { shape: "cylinder", cols: 11, rows: 11, axis: 0 },
    torus: { shape: "torus", cols: 11, rows: 11 },
    circle: { shape: "circle", radius: 10 },
    triangle: { shape: "triangle", side: 20 },
    box: { shape: "box", width: 10, height: 10, depth: 10, net: 0, mode: 0 },
  },
  hex: {
    rect: { shape: "rect", cols: 10, rows: 10 },
    cylinder: { shape: "cylinder", cols: 10, rows: 10, axis: 0 },
    torus: { shape: "torus", cols: 10, rows: 10 },
    parallelogram: { shape: "parallelogram", cols: 10, rows: 10 },
    hexagon: { shape: "hexagon", radius: 8 },
    circle: { shape: "circle", radius: 8 },
    triangle: { shape: "triangle", side: 20 },
  },
  tri: {
    rect: { shape: "rect", cols: 10, rows: 10 },
    cylinder: { shape: "cylinder", cols: 10, rows: 10, axis: 0 },
    torus: { shape: "torus", cols: 10, rows: 10 },
    triangle: { shape: "triangle", side: 12 },
    hexagon: { shape: "hexagon", radius: 10 },
    circle: { shape: "circle", radius: 10 },
    tetrahedron: { shape: "tetrahedron", side: 8, net: 0, mode: 0 },
    octahedron: { shape: "octahedron", side: 6, net: 0, mode: 0 },
    icosahedron: { shape: "icosahedron", side: 4, net: 0, mode: 0 },
  },
  cairo: {
    rect: { shape: "rect", cols: 10, rows: 10 },
    cylinder: { shape: "cylinder", cols: 10, rows: 10, axis: 0 },
    torus: { shape: "torus", cols: 10, rows: 10 },
    circle: { shape: "circle", radius: 12 },
    triangle: { shape: "triangle", side: 20 },
    hexagon: { shape: "hexagon", radius: 12 },
  },
  square_octagon: {
    rect: { shape: "rect", cols: 8, rows: 8 },
    cylinder: { shape: "cylinder", cols: 8, rows: 8, axis: 0 },
    torus: { shape: "torus", cols: 8, rows: 8 },
    circle: { shape: "circle", radius: 8 },
    triangle: { shape: "triangle", side: 16 },
  },
  brick: {
    rect: { shape: "rect", cols: 8, rows: 8 },
    cylinder: { shape: "cylinder", cols: 8, rows: 8, axis: 0 },
    torus: { shape: "torus", cols: 8, rows: 8 },
    circle: { shape: "circle", radius: 8 },
    triangle: { shape: "triangle", side: 16 },
  },
  trihexagonal: {
    rect: { shape: "rect", cols: 8, rows: 8 },
    cylinder: { shape: "cylinder", cols: 8, rows: 8, axis: 0 },
    torus: { shape: "torus", cols: 8, rows: 8 },
    circle: { shape: "circle", radius: 8 },
    triangle: { shape: "triangle", side: 16 },
  },
  snub_hexagonal: {
    rect: { shape: "rect", cols: 8, rows: 8 },
    cylinder: { shape: "cylinder", cols: 2, rows: 2, axis: 0 },
    torus: { shape: "torus", cols: 2, rows: 2 },
    circle: { shape: "circle", radius: 8 },
    triangle: { shape: "triangle", side: 16 },
  },
  rhombitrihexagonal: {
    rect: { shape: "rect", cols: 8, rows: 8 },
    cylinder: { shape: "cylinder", cols: 3, rows: 3, axis: 0 },
    torus: { shape: "torus", cols: 3, rows: 3 },
    circle: { shape: "circle", radius: 8 },
    triangle: { shape: "triangle", side: 16 },
  },
  truncated_hexagonal: {
    rect: { shape: "rect", cols: 8, rows: 8 },
    cylinder: { shape: "cylinder", cols: 3, rows: 3, axis: 0 },
    torus: { shape: "torus", cols: 3, rows: 3 },
    circle: { shape: "circle", radius: 8 },
    triangle: { shape: "triangle", side: 16 },
  },
  truncated_trihexagonal: {
    rect: { shape: "rect", cols: 8, rows: 8 },
    cylinder: { shape: "cylinder", cols: 3, rows: 3, axis: 0 },
    torus: { shape: "torus", cols: 3, rows: 3 },
    circle: { shape: "circle", radius: 8 },
    triangle: { shape: "triangle", side: 16 },
  },
  elongated_triangular: {
    rect: { shape: "rect", cols: 8, rows: 8 },
    cylinder: { shape: "cylinder", cols: 8, rows: 8, axis: 0 },
    torus: { shape: "torus", cols: 8, rows: 8 },
    circle: { shape: "circle", radius: 8 },
    triangle: { shape: "triangle", side: 16 },
  },
  snub_square: {
    rect: { shape: "rect", cols: 8, rows: 8 },
    cylinder: { shape: "cylinder", cols: 4, rows: 4, axis: 0 },
    torus: { shape: "torus", cols: 4, rows: 4 },
    circle: { shape: "circle", radius: 8 },
    triangle: { shape: "triangle", side: 16 },
  },
  curved_quadrilateral: {
    rect: { shape: "rect", cols: 8, rows: 8 },
    cylinder: { shape: "cylinder", cols: 8, rows: 8, axis: 0 },
    torus: { shape: "torus", cols: 8, rows: 8 },
    circle: { shape: "circle", radius: 8 },
    triangle: { shape: "triangle", side: 16 },
  },
  radial: {
    circle: { shape: "circle", radius: 6 },
  },
  voronoi: {
    circle: { shape: "circle", radius: 6 },
  },
};

/** The maze-wide display orientation a kind's field carries (hex/tri only). */
export function orientationFor(kind: TessellationKind, hexOrientation: HexOrientation, triOrientation: TriOrientation): DisplayOrientation | undefined {
  const slot = TESSELLATION_UI[kind].orientationSlot;
  return slot === "hex" ? hexOrientation : slot === "tri" ? triOrientation : undefined;
}

/** Composes a runtime `FieldConfig` from the maze-wide kind/orientation and a floor's shape. */
export function composeFieldConfig(tessellation: TessellationConfig, shape: FieldShape, hexOrientation: HexOrientation, triOrientation: TriOrientation): FieldConfig {
  const orientation = orientationFor(tessellation.kind, hexOrientation, triOrientation);
  return orientation === undefined ? { tessellation, shape } : { tessellation, orientation, shape };
}

/** The default `{ kind, params }` config of `kind` (its registry params). */
export function defaultTessellationOf(kind: TessellationKind): TessellationConfig {
  return tessellationConfigOf(kind);
}

/** Whether two tessellation configs build the same cell set. */
export function sameTessellation(a: TessellationConfig, b: TessellationConfig): boolean {
  return tessellationFingerprint(a.kind, a.params) === tessellationFingerprint(b.kind, b.params);
}

interface TessellationSettings {
  tessellation: TessellationConfig;
  hexOrientation: HexOrientation;
  triOrientation: TriOrientation;
}

/** Whether two settings sets build the same field: same tessellation and the same orientation in
 *  the slot the kind uses (an orientation of an unused slot never matters). */
export function sameTessellationSettings(a: TessellationSettings, b: TessellationSettings): boolean {
  return sameTessellation(a.tessellation, b.tessellation)
    && orientationFor(a.tessellation.kind, a.hexOrientation, a.triOrientation)
      === orientationFor(b.tessellation.kind, b.hexOrientation, b.triOrientation);
}

/** The maze-wide `{ kind, params }` config held by `state` (a fresh object per call). */
export function tessellationOf(state: { tessellationKind: TessellationKind; tessellationParams: Record<string, unknown> }): TessellationConfig {
  return { kind: state.tessellationKind, params: state.tessellationParams };
}

/** `selected` when the kind's tessellation offers it, otherwise the kind's default shape. */
export function buildPredefinedConfig(
  tessellation: TessellationConfig,
  selected: PresetFieldShapeName,
  hexOrientation: HexOrientation,
  triOrientation: TriOrientation,
  saved?: Partial<Record<PresetFieldShapeName, PresetFieldShape>>,
): FieldConfig {
  const offered = availablePresetKeys(tessellation);
  const name = offered.includes(selected) ? selected : DEFAULT_SHAPE_BY_KIND[tessellation.kind];
  const shape = saved?.[name] ?? defaultPresetShape(tessellation, name);
  return composeFieldConfig(tessellation, shape, hexOrientation, triOrientation);
}

/** `shape` with every size param capped at the bound core publishes for this tessellation. */
function capToCoreBounds(tessellation: TessellationConfig, shape: PresetFieldShape): PresetFieldShape {
  const values: Record<string, unknown> = { ...shape };
  for (const { name, max } of presetParams(tessellation, shape.shape)) {
    if (max !== undefined && typeof values[name] === "number") values[name] = Math.min(values[name] as number, max);
  }
  return values as unknown as PresetFieldShape;
}

/**
 * The registry default of a preset shape, capped at the bounds core publishes for this
 * tessellation (a small radial cell limit leaves fewer rings than the default radius); a shape
 * without a default starts at its schema minimums.
 */
function defaultPresetShape(tessellation: TessellationConfig, name: PresetFieldShapeName): PresetFieldShape {
  const registered = DEFAULT_PRESET_SHAPES[tessellation.kind][name];
  if (registered) return capToCoreBounds(tessellation, registered);
  const params = presetParams(tessellation, name).map(({ name: param, min }) => [param, min]);
  return { shape: name, ...Object.fromEntries(params) } as PresetFieldShape;
}

// Memoized on its own inputs (last-call cache) — `activeTessellationOf` calls this on every
// render while `isEditingField` is true (e.g. `ParamFields`' `useMazeStore` selector), so a fresh
// object per call would fail zustand's reference-equality snapshot check on every render and loop
// forever ("Maximum update depth exceeded" / "getSnapshot should be cached").
let freeConfigCacheKey: string | null = null;
let freeConfigCacheValue: FieldConfig | null = null;

export function buildFreeConfig(tessellation: TessellationConfig, pts: Set<number>, hexOrientation: HexOrientation, triOrientation: TriOrientation): FieldConfig {
  const key = `${tessellation.kind}|${JSON.stringify(tessellation.params)}|${hexOrientation}|${triOrientation}|${Array.from(pts).sort((a, b) => a - b).join(",")}`;
  if (freeConfigCacheKey === key && freeConfigCacheValue) return freeConfigCacheValue;

  const points = Array.from(pts).map(k => decodePoint(k) as [number, number]);
  const config = composeFieldConfig(tessellation, { shape: "custom", points }, hexOrientation, triOrientation);

  freeConfigCacheKey = key;
  freeConfigCacheValue = config;
  return config;
}

/** The kind's full default shape shown while choosing a tessellation in Basic configuration. */
const PREVIEW_SHAPES: Record<TessellationKind, PresetFieldShape> = {
  square: { shape: "rect", cols: 11, rows: 11 },
  hex: { shape: "parallelogram", cols: 10, rows: 10 },
  tri: { shape: "rect", cols: 10, rows: 10 },
  cairo: { shape: "rect", cols: 5, rows: 5 },
  square_octagon: { shape: "rect", cols: 5, rows: 5 },
  brick: { shape: "rect", cols: 5, rows: 5 },
  trihexagonal: { shape: "rect", cols: 5, rows: 5 },
  snub_hexagonal: { shape: "rect", cols: 5, rows: 5 },
  rhombitrihexagonal: { shape: "rect", cols: 5, rows: 5 },
  truncated_hexagonal: { shape: "rect", cols: 5, rows: 5 },
  truncated_trihexagonal: { shape: "rect", cols: 5, rows: 5 },
  elongated_triangular: { shape: "rect", cols: 5, rows: 5 },
  snub_square: { shape: "rect", cols: 5, rows: 5 },
  curved_quadrilateral: { shape: "rect", cols: 5, rows: 5 },
  radial: { shape: "circle", radius: 4 },
  voronoi: { shape: "circle", radius: 4 },
};

export function buildPreviewConfig(tessellation: TessellationConfig, hexOri: HexOrientation, triOri: TriOrientation): FieldConfig {
  return composeFieldConfig(tessellation, capToCoreBounds(tessellation, PREVIEW_SHAPES[tessellation.kind]), hexOri, triOri);
}

export function buildPreviewState(tessellation: TessellationConfig, hexOri: HexOrientation, triOri: TriOrientation) {
  return {
    previewKind: tessellation.kind,
    previewParams: tessellation.params,
    previewHexOrientation: hexOri,
    previewTriOrientation: triOri,
    previewFieldConfig: buildPreviewConfig(tessellation, hexOri, triOri),
  };
}

export const emptyFreePoints = (): Record<TessellationKind, Set<number>> => ({
  square: new Set<number>(),
  hex: new Set<number>(),
  tri: new Set<number>(),
  cairo: new Set<number>(),
  square_octagon: new Set<number>(),
  brick: new Set<number>(),
  trihexagonal: new Set<number>(),
  snub_hexagonal: new Set<number>(),
  rhombitrihexagonal: new Set<number>(),
  truncated_hexagonal: new Set<number>(),
  truncated_trihexagonal: new Set<number>(),
  elongated_triangular: new Set<number>(),
  snub_square: new Set<number>(),
  curved_quadrilateral: new Set<number>(),
  radial: new Set<number>(),
  voronoi: new Set<number>(),
});

/** A fresh FloorFieldConfig for the given (maze-wide) tessellation kind/orientation — the kind's
 * "full" predefined shape (see Specs/field-editor.md's "Default shape per kind" table), no custom
 * points, default mode. Used by floorsSlice's addFloor for a floor with no field config yet. */
export function defaultFloorFieldConfig(tessellation: TessellationConfig, hexOrientation: HexOrientation, triOrientation: TriOrientation): FloorFieldConfig {
  const selectedShape = DEFAULT_SHAPE_BY_KIND[tessellation.kind];
  const cfg = buildPredefinedConfig(tessellation, selectedShape, hexOrientation, triOrientation);
  return {
    selectedShape,
    savedShapes: cfg.shape.shape === "custom" ? {} : { [cfg.shape.shape]: cfg.shape },
    fieldConfig: cfg,
    freeFieldPoints: emptyFreePoints(),
    isEditingField: false,
    fieldPoints: new Set<number>(),
    fieldEditMode: "default",
    fieldOperation: "add",
    fieldPrimitive: "point",
    fieldDirty: false,
  };
}

export function deriveEditState(
  kind: TessellationKind,
  cfg: FieldConfig,
  freeFieldPoints: Record<TessellationKind, Set<number>>,
): { isEditingField: boolean; fieldPoints: Set<number> } {
  const isEditingField = cfg.shape.shape === "custom";
  const fieldPoints = isEditingField ? freeFieldPoints[kind] : new Set<number>();
  return { isEditingField, fieldPoints };
}

/** Stale-debug flag, recomputed identically across nearly every mutating action. */
export function debugStaleOf(state: { debugArena: DebugArenaHandle | null }): boolean {
  return state.debugArena !== null;
}

/** Apply an edit to the active floor's active tessellation kind's free-field point set and
 * rebuild its config. */
export function withFieldPointsEdit(
  state: MazeState,
  editFn: (pts: Set<number>) => boolean,
): Partial<MazeState> {
  const field = activeFloorField(state);
  const fieldPoints = new Set(field.fieldPoints);
  const changed = editFn(fieldPoints);
  if (!changed) return {};
  const freeFieldPoints = { ...field.freeFieldPoints, [state.tessellationKind]: fieldPoints };
  const fieldConfig = buildFreeConfig(tessellationOf(state), fieldPoints, state.hexOrientation, state.triOrientation);
  return {
    ...withActiveFloorField(state, { fieldPoints, freeFieldPoints, fieldConfig, fieldDirty: true }),
    debugStale: debugStaleOf(state),
  };
}

/** Derive any floor's active FieldConfig, accounting for free-field editing. */
export function floorTessellationOf(state: { tessellationKind: TessellationKind; tessellationParams: Record<string, unknown>; hexOrientation: HexOrientation; triOrientation: TriOrientation; floorFields: MazeState["floorFields"] }, floorId: string): FieldConfig {
  const field = state.floorFields[floorId];
  return field.isEditingField
    ? buildFreeConfig(tessellationOf(state), field.fieldPoints, state.hexOrientation, state.triOrientation)
    : field.fieldConfig;
}

/** Derive the active floor's active FieldConfig, accounting for free-field editing. */
export function activeFloorTessellationOf(state: { tessellationKind: TessellationKind; tessellationParams: Record<string, unknown>; hexOrientation: HexOrientation; triOrientation: TriOrientation } & MazeState): FieldConfig {
  return floorTessellationOf(state, state.activeFloorId);
}

/** Minimal shape `levelFieldsOf`/`resolveFieldAtOf` need — a structural subset of `MazeState` so
 * callers (e.g. React components subscribing to individual store slices via `useMazeStore`) can
 * build this from a handful of selected fields without pulling in the whole state shape. */
type FloorFieldsSource = { floors: MazeState["floors"]; floorFields: MazeState["floorFields"] }
  & { tessellationKind: TessellationKind; tessellationParams: Record<string, unknown>; hexOrientation: HexOrientation; triOrientation: TriOrientation; smoothPrimitives: boolean };

/** One `LevelField` per floor, in `floors` array order (index = `PresetEndpoint.level`, `undefined`
 * for index 0) — feeds `computeAutoLockedNodes`'s multi-floor walk (GitHub issue #340). */
export function levelFieldsOf(state: FloorFieldsSource): LevelField[] {
  return state.floors.map((floor, index) => {
    const field = state.floorFields[floor.id];
    return {
      level: index === 0 ? undefined : index,
      cfg: floorTessellationOf(state, floor.id),
      customPoints: field.isEditingField ? field.fieldPoints : undefined,
      smooth: field.fieldEditMode === "default" ? state.smoothPrimitives : false,
    };
  });
}

/** `ResolveFieldAt` backed by `state.floors`/`state.floorFields` (GitHub issue #340) — feeds
 * `computeInvalidKeys`/`computeInvalidTeleportIds`/`computeInvalidMarkers`/
 * `computeInvalidSplitPoints`, each of which needs to resolve an arbitrary entry's own `level`
 * against that floor's own field, not just the active floor's. */
export function resolveFieldAtOf(state: FloorFieldsSource): ResolveFieldAt {
  const fields = levelFieldsOf(state);
  return (level) => {
    const index = level ?? 0;
    const field = fields[index];
    return field ? { cfg: field.cfg, customPoints: field.customPoints, smooth: field.smooth } : undefined;
  };
}

/** `presetConnections`/`presetSplitPoints`, allowing an in-flight patch to override either before
 * recomputation — mirrors the override pattern `withRecomputedAutoLock` needs when called with a
 * not-yet-committed `presetConnections` change. Walks every floor (GitHub issue #340) — an entry
 * on floor N only affects floor N's own auto-lock, but the combined result spans all floors since
 * `autoLockedNodes` is one flat, maze-wide set. */
export function recomputeAutoLock(state: MazeState, presetOverride?: { presetConnections?: Map<string, PresetConnectionEntry>; presetSplitPoints?: Record<string, number[]> }): Set<string> {
  if (!state.autoLock) return new Set<string>();
  const presetConnections = presetOverride?.presetConnections ?? state.presetConnections;
  const presetSplitPoints = presetOverride?.presetSplitPoints ?? state.presetSplitPoints;
  return computeAutoLockedNodes(presetConnections, levelFieldsOf(state), presetSplitPoints);
}

/** Recompute autoLockedNodes after a change to presetConnections (or other auto-lock inputs). */
export function withRecomputedAutoLock<T extends { presetConnections: Map<string, PresetConnectionEntry> }>(
  state: MazeState,
  patch: T,
): T & { autoLockedNodes: Set<string>; debugStale: boolean } {
  return { ...patch, autoLockedNodes: recomputeAutoLock(state, patch), debugStale: debugStaleOf(state) };
}

/** True once the user has generated a maze (or edited on top of one) since the last reset: the
 *  results that any input change would invalidate. */
export function hasGeneration(state: Pick<MazeState, "mazeDirty" | "postEditDirty">): boolean {
  return state.mazeDirty || state.postEditDirty;
}

/** Shared "wipe maze + derived analytics" fields, used by tessellation-kind switches, reset, and project load. */
export function buildResetMazeState() {
  return {
    nodes: [] as NodeDto[],
    edges: [] as EdgeDto[],
    start: null as number | null,
    finish: null as number | null,
    scenario: null as ScenarioConfig | null,
    scenarioStageWarnings: [],
    timing: null,
    _generatedStart: null,
    _generatedFinish: null,
    navNodes: [] as NavNodeDto[],
    navEdges: [] as NavEdgeDto[],
    statistics: null as MazeStatisticsDto | null,
    selectedNode: null as number | null,
    issues: [] as IssueDto[],
    routeInfo: null as RouteInfoDto | null,
    _generatedNodes: [] as NodeDto[],
    _generatedEdges: [] as EdgeDto[],
  };
}

/** Clear results derived from generation/post-edit while preserving presets and inputs. */
export function buildResetDownstreamState() {
  return {
    ...buildResetMazeState(),
    error: null,
    generationStatus: "idle" as const,
    generationProgress: null,
    projectLoadInProgress: false,
    fieldEditConfirmation: null,
    debugArena: null, debugStep: 0, debugStale: false,
    postEditCommands: [], postEditBaseline: null, postEditDerived: null,
    postEditDraftEdges: null, postEditDraftTeleports: [], postEditTeleportPendingFrom: null,
    _nextPostEditTeleportId: 1, postEditDraftMeta: null, postEditEdges: null,
    postEditTeleportEdges: [], postEditMeta: null, postEditAnalytics: null, postEditRefreshError: null,
    postEditDirty: false, mazeDirty: false, activeRenderMode: "vector_by_walls" as RenderModeId | null, floorLabelDrag: null,
    postEditDraftSplitPoints: {},
    postEditDraftVerticalPassages: [], postEditVerticalPassagePending: null,
    _nextPostEditVerticalPassageId: 1, postEditDraftElevators: [], postEditElevatorPending: null,
    _nextPostEditElevatorId: 1, postEditSplitTargetPrompt: null, _nextSplitSlotId: {},
    postEditActiveSplitNode: {}, postEditDraftSplitPointIds: {}, _nextPostEditSplitPointId: 1,
    postEditHoveredEntity: null, postEditEntityDeletePrompt: null,
    postEditResetPrompt: null, postEditChangesEntityFilter: null,
    postEditDragOverride: null,
    postEditEntityPickPrompt: null, postEditMoveRequest: null, postEditConnectionSettingsPrompt: null,
  };
}

/** Derive kind/shape/orientation/freeFieldPoints/savedShapes from a FieldConfig for the
 * active floor — shared by setFieldConfig and loadProject. */
export function deriveTessellationFromConfig(
  cfg: FieldConfig,
  currentHexOrientation: HexOrientation,
  currentTriOrientation: TriOrientation,
  currentFreeFieldPoints: Record<TessellationKind, Set<number>>,
  currentSavedShapes: Partial<Record<PresetFieldShapeName, PresetFieldShape>>,
  currentSelectedShape?: PresetFieldShapeName,
) {
  const kind = cfg.tessellation.kind;
  const params = cfg.tessellation.params;
  const selectedShape = selectedShapeFor(cfg, currentSelectedShape);
  const slot = TESSELLATION_UI[kind].orientationSlot;
  const hexOrientation = slot === "hex" ? hexOrientationOf(cfg) : currentHexOrientation;
  const triOrientation = slot === "tri" ? triOrientationOf(cfg) : currentTriOrientation;
  const shape = cfg.shape;
  const isCustom = shape.shape === "custom";
  const freeFieldPoints = shape.shape === "custom"
    ? { ...currentFreeFieldPoints, [kind]: new Set<number>(shape.points.map(([x, y]) => encodePoint(x, y))) }
    : currentFreeFieldPoints;
  const { isEditingField, fieldPoints } = deriveEditState(kind, cfg, freeFieldPoints);
  const savedShapes = shape.shape === "custom" ? currentSavedShapes : { ...currentSavedShapes, [shape.shape]: shape };
  return { kind, params, selectedShape, hexOrientation, triOrientation, freeFieldPoints, isEditingField, fieldPoints, savedShapes, isCustom };
}

/** Selects the preset shape of the active floor. A floor editing a custom field keeps drawing it
 * and only remembers the selection for when it returns to default mode. */
export function setSelectedShapeState(shape: PresetFieldShapeName) {
  return (state: MazeState): Partial<MazeState> => {
    const field = activeFloorField(state);
    if (shape === field.selectedShape) return {};
    if (field.isEditingField) return withActiveFloorField(state, { selectedShape: shape });
    const cfg = buildPredefinedConfig(tessellationOf(state), shape, state.hexOrientation, state.triOrientation, field.savedShapes);
    return {
      ...withActiveFloorField(state, { selectedShape: shape, fieldConfig: cfg, fieldDirty: true }),
      floorTopology: withPresetTopology(state.floorTopology, state.activeFloorId, cfg),
      floorCreases: withPresetCreases(state.floorCreases, state.activeFloorId, cfg),
      ...buildResetDownstreamState(),
      error: null,
      debugStale: debugStaleOf(state),
    };
  };
}

/** Orientation-setter factory — setHexOrientation/setTriOrientation differ only by axis kind and
 * field name. Kind/orientation are maze-wide (Specs/field-editor.md), so a rotation rewrites
 * every floor's own fieldConfig/savedShapes for the affected kind, not just the active floor's. */
export function makeOrientationSetter(axisKind: "hex" | "tri", field: "hexOrientation" | "triOrientation") {
  return (orientation: HexOrientation | TriOrientation) => (state: MazeState): Partial<MazeState> => {
    if (orientation === state[field]) return {};
    if (state.tessellationKind !== axisKind) return { ...buildResetDownstreamState(), [field]: orientation } as Partial<MazeState>;
    const floorFields: Record<string, FloorFieldConfig> = {};
    for (const [floorId, f] of Object.entries(state.floorFields)) {
      const fieldConfig = mergeOrientation(f.fieldConfig, orientation);
      const isEditingField = f.isEditingField;
      const savedShapes = isEditingField || fieldConfig.shape.shape === "custom" ? f.savedShapes : { ...f.savedShapes, [fieldConfig.shape.shape]: fieldConfig.shape };
      floorFields[floorId] = { ...f, fieldConfig, savedShapes, fieldDirty: true };
    }
    const activeFieldConfig = state.nodes.length > 0
      ? mergeOrientation(state.activeFieldConfig, orientation)
      : state.activeFieldConfig;
    return {
      [field]: orientation, floorFields, activeFieldConfig,
      ...buildResetDownstreamState(),
      // A rotation changes which geometric face each offset index means (GitHub issue #235
      // follow-up) — a split-node panel left open across the flip would keep addressing faces
      // that no longer mean what its tile diagram was drawn for. Closing it is the same
      // "point/config just changed under it" rule `confirmTessellation`'s kind-change path
      // already applies to both focused-point fields.
      presetSplitTargetPrompt: null,
      presetEntityPickPrompt: null,
      presetMoveRequest: null,
      presetConnectionSettingsPrompt: null,
      presetLockSettingsPrompt: null,
    } as Partial<MazeState>;
  };
}

export function mergeOrientation(current: FieldConfig, orientation: HexOrientation | TriOrientation): FieldConfig {
  return { ...current, orientation };
}

/** Rule-level parameters (GitHub issue #253) relevant to a rule's own composition — filters
 * `availableRuleParams` down to entries whose `applies_to` names at least one of this rule's own
 * active check `type_id`s or its strategy `id`. Not every rule shares the same rule-level
 * parameter set (e.g. `protect_route` is meaningless for a `min_region_count` rule). Shared by
 * `RuleParamsSection` (UI panel) and `generateConfigBuilder`'s `ruleToConfig` (wire config) so
 * both apply the exact same relevance rule instead of maintaining it independently in two places. */
export function relevantRuleParams(
  availableRuleParams: RuleParamDescriptor[],
  checkTypeIds: string[],
  strategyId: string | null,
): RuleParamDescriptor[] {
  const memberIds = new Set(checkTypeIds);
  if (strategyId) memberIds.add(strategyId);
  return availableRuleParams.filter((p) => p.applies_to.some((id) => memberIds.has(id)));
}
