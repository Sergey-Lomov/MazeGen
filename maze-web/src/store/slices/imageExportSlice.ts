import { effectiveNavigation } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import type { StateCreator } from "zustand";
import type {
  MazeStore,
  ImageExportState,
  ImageExportActions,
} from "../storeTypes";
import { canvas } from "../../domain/colorTokens";
import { cellMeasureWorldUnits, DPI_BY_DENSITY, mmToPx } from "../../domain/imageExport/printFit";
import { splitSlotColor } from "../../domain/colorUtils";
import { setLinkEnabledByTarget, forceLinks, addLink, removeLink, writeLinkedParam, applyLinkedPatch, markLinked, setParamValue, propagateLinkedSources, type Linked } from "./parameterLinksEngine";
import type { ParamLink } from "../parameterLinks";
import type { CreaseExportStyle, DirectionIndicatorGeometryPatch, EdgeMarkerOverride, EdgeMarkerStyle, MarkerSettings, VectorMarkerKind, WaypointOpeningPatch } from "../imageExportTypes";
import { mergeEdgeMarkerOverridePatch } from "../edgeMarkerLinks";
import { mergeScenarioNodeEvents } from "../scenarioNodeEventStyle";
import type { VectorByWallsParamPath, VectorByCorridorsParamPath } from "../parameterLinksRegistry";
import { patchPaths, type PatchGroup } from "../parameterLinkSchema";
import { mergeGroupOverridePatch } from "../teleportGroupLinks";
import { zoneAwareSet } from "../exportZoneContext";
import { chooseFloorLabelModeOnce } from "../floorLabelModeChoice";
import {
  DEFAULT_VECTOR_BY_WALLS_SETTINGS,
  DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS,
  DEFAULT_PNG_EXPORT_SETTINGS,
  defaultFloorLabelMode,
  withFloorLabelMode,
} from "./imageExportDefaults";

export {
  DEFAULT_TELEPORT_SETTINGS,
  DEFAULT_VERTICAL_SETTINGS,
  DEFAULT_VERTICAL_DECORATIVE_SETTINGS,
  DEFAULT_MARKER_INDEX_SETTINGS,
  DEFAULT_NAVIGATION_SETTINGS,
  DEFAULT_SCENARIO_NODE_EVENT_SETTINGS,
  DEFAULT_SCENARIO_CONDITION_SETTINGS,
  DEFAULT_FLOOR_LABEL_SETTINGS,
  DEFAULT_ONE_WAY_SETTINGS,
  DEFAULT_SHARED_STYLE_SOURCE,
  DEFAULT_VERTICAL_SHARED_STYLE,
  DEFAULT_VECTOR_BY_WALLS_SETTINGS,
  DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS,
  DEFAULT_PNG_EXPORT_SETTINGS,
} from "./imageExportDefaults";

/** State updaters for a registry field written by hand — every linkable field's setter goes
 *  through these (GitHub issue #704), see `writeLinkedParam`. */
/** Writes each defined field of `patch` into the marker record `kind`. Every field except the
 *  caption `text` goes through the parameter-links engine, so it detaches its own incoming link and
 *  re-propagates to dependents; `text` is a plain write, as it is not linkable. */
function writeMarkerPatch<S extends object>(settings: S, kind: VectorMarkerKind, patch: Partial<MarkerSettings>): Linked<S> {
  type Writable = S & { links: ParamLink<string>[] };
  let next = settings as Writable;
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const path = `${kind}.${field}`;
    next = (field === "text" ? setParamValue(next, path, value) : writeLinkedParam(next, path, value)) as Writable;
  }
  return markLinked(next);
}

/** Writes each defined field of `patch` into the start/finish external passage `kind` (GitHub issue #330):
 *  `mode`/`pattern`/`color`/`gapWidth`/`join` and every `geometry` parameter (one write per leaf, so each
 *  is linkable on its own, GitHub issue #993) through the link engine, `face` as a plain, unlinked write. */
function writeOpeningPatch<S extends object>(settings: S, kind: "startOpening" | "finishOpening", patch: WaypointOpeningPatch): Linked<S> {
  type Writable = S & { links: ParamLink<string>[] };
  let next = settings as Writable;
  const write = (path: string, value: unknown, plain: boolean) => {
    next = (plain ? setParamValue(next, path, value) : writeLinkedParam(next, path, value)) as Writable;
  };
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (field === "geometry") {
      for (const [pattern, params] of Object.entries(value as DirectionIndicatorGeometryPatch)) {
        for (const [param, leaf] of Object.entries(params ?? {})) {
          if (leaf !== undefined) write(`${kind}.geometry.${pattern}.${param}`, leaf, false);
        }
      }
      continue;
    }
    write(`${kind}.${field}`, value, field === "face");
  }
  return markLinked(next);
}

/** Writes linkable crease fields through the link engine; the display mode stays unsupported. */
function writeCreasePatch<S extends object>(settings: S, patch: Partial<CreaseExportStyle>): Linked<S> {
  type Writable = S & { links: ParamLink<string>[] };
  let next = settings as Writable;
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    next = field === "mode"
      ? markLinked(setParamValue(next, `creases.${field}`, value)) as Writable
      : writeLinkedParam<string, { links: ParamLink<string>[] }>(next, `creases.${field}`, value) as unknown as Writable;
  }
  return markLinked(next);
}

const wallsParam = (path: VectorByWallsParamPath, value: unknown) => (s: MazeStore) => ({
  vectorByWallsSettings: writeLinkedParam(s.vectorByWallsSettings, path, value),
});
const corridorsParam = (path: VectorByCorridorsParamPath, value: unknown) => (s: MazeStore) => ({
  vectorByCorridorsSettings: writeLinkedParam(s.vectorByCorridorsSettings, path, value),
});

type VectorByWallsSettings = MazeStore["vectorByWallsSettings"];
type VectorByCorridorsSettings = MazeStore["vectorByCorridorsSettings"];

/** `preset` with `current`'s maze-bound fields — see `ImageExportActions.loadVisualPreset`. */
function withMazeBound<S extends VectorByWallsSettings | VectorByCorridorsSettings>(preset: S, current: S): S {
  return {
    ...preset,
    teleportGroupOverrides: current.teleportGroupOverrides,
    manualTeleportConnectorPaths: current.manualTeleportConnectorPaths,
    floorLabel: { ...preset.floorLabel, positionsByFloorId: current.floorLabel.positionsByFloorId },
  };
}

/** `set` as the slice sees it (GitHub issue #704): `vectorBy*Settings` may only be assigned a
 *  `Linked` value, so every write to them goes through a link-aware helper (`wallsParam`,
 *  `wallsPatch`, `wallsPlain`, `markLinked`) — a hand-rolled `{ ...s.vectorByWallsSettings, x }`
 *  no longer compiles. */
type GuardedUpdate = Omit<Partial<MazeStore>, "vectorByWallsSettings" | "vectorByCorridorsSettings"> & {
  vectorByWallsSettings?: Linked<VectorByWallsSettings>;
  vectorByCorridorsSettings?: Linked<VectorByCorridorsSettings>;
};
type GuardedSet = (partial: GuardedUpdate | ((s: MazeStore) => GuardedUpdate)) => void;

/** Settings paths that are deliberately NOT linkable (not in the param registry) and so need no
 *  detach/propagate on write. Listing a registry path here is a compile error (`wallsPlain`/
 *  `corridorsPlain` constrain `path` to these) and a test failure (`imageExportLinkedSetters`). */
export const WALLS_PLAIN_PATHS = ["randomWallColorMode", "randomColorPrototype", "randomHueMin", "randomHueMax", "markerLayout", "startMarker.text", "finishMarker.text", "startOpening.face", "finishOpening.face", "teleportGroupOverrides", "splitNodeColors", "backdropUrl", "backdropFit"] as const;
export const CORRIDORS_PLAIN_PATHS = ["renderStyle", "randomCorridorColorMode", "randomColorPrototype", "randomHueMin", "randomHueMax", "markerWidenShape", "markerLayout", "startMarker.text", "finishMarker.text", "teleportGroupOverrides", "splitNodeColors", "backdropUrl", "backdropFit"] as const;

const wallsPlain = (path: (typeof WALLS_PLAIN_PATHS)[number], value: unknown) => (s: MazeStore) => ({
  vectorByWallsSettings: markLinked(setParamValue(s.vectorByWallsSettings, path, value)),
});
const corridorsPlain = (path: (typeof CORRIDORS_PLAIN_PATHS)[number], value: unknown) => (s: MazeStore) => ({
  vectorByCorridorsSettings: markLinked(setParamValue(s.vectorByCorridorsSettings, path, value)),
});

const wallsPatch =
  (rootPatch: object, overridable: readonly VectorByWallsParamPath[], build: (cur: MazeStore["vectorByWallsSettings"]) => MazeStore["vectorByWallsSettings"]) =>
  (s: MazeStore) => ({
    vectorByWallsSettings: applyLinkedPatch(s.vectorByWallsSettings, build(s.vectorByWallsSettings), rootPatch, overridable),
  });
/** The paths a `patch*` action detaches on edit come from `LINK_SCHEMA` (`patchPaths`), so a field
 *  declared as written through that action cannot be left out of its list (GitHub issue #927). */
const wallsPatchPaths = (group: PatchGroup) => patchPaths<VectorByWallsParamPath>("walls", group);
const corridorsPatchPaths = (group: PatchGroup) => patchPaths<VectorByCorridorsParamPath>("corridors", group);

/** The edge marker style with one marker of one floor merged with `patch` (GitHub issue #902); `null` drops it. A floor left
 *  without overrides is dropped too. */
function withEdgeMarkerOverride(style: EdgeMarkerStyle, floorId: string, key: string, patch: EdgeMarkerOverride | null): EdgeMarkerStyle {
  const { [floorId]: floorOverrides, ...otherFloors } = style.overrides;
  const { [key]: current, ...rest } = floorOverrides ?? {};
  const next = patch === null ? null : mergeEdgeMarkerOverridePatch(current, patch);
  const floor = next ? { ...rest, [key]: next } : rest;
  return { ...style, overrides: Object.keys(floor).length > 0 ? { ...otherFloors, [floorId]: floor } : otherFloors };
}

/** `withEdgeMarkerOverride` for every key of `patches` in turn. */
function withEdgeMarkerOverrides(style: EdgeMarkerStyle, floorId: string, patches: Record<string, EdgeMarkerOverride | null>): EdgeMarkerStyle {
  return Object.entries(patches).reduce((acc, [key, patch]) => withEdgeMarkerOverride(acc, floorId, key, patch), style);
}

const corridorsPatch =
  (rootPatch: object, overridable: readonly VectorByCorridorsParamPath[], build: (cur: MazeStore["vectorByCorridorsSettings"]) => MazeStore["vectorByCorridorsSettings"]) =>
  (s: MazeStore) => ({
    vectorByCorridorsSettings: applyLinkedPatch(s.vectorByCorridorsSettings, build(s.vectorByCorridorsSettings), rootPatch, overridable),
  });

/** Reduces a (possibly nested, whole-object) patch to the leaves that actually differ from `cur`, so
 *  `applyLinkedPatch` detaches only the links of fields the user really changed — a UI handler
 *  passing `{ teleportMarker: { ...marker, shape } }` must not detach the size/color links too. */
function pruneUnchanged(cur: unknown, patch: object): object {
  const out: Record<string, unknown> = {};
  const curRec = (cur ?? {}) as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    const before = curRec[key];
    if (value !== null && typeof value === "object" && !Array.isArray(value) && before !== null && typeof before === "object") {
      const nested = pruneUnchanged(before, value);
      if (Object.keys(nested).length > 0) out[key] = nested;
    } else if (!Object.is(value, before)) {
      out[key] = value;
    }
  }
  return out;
}

/** Canvas edit modes, hovers and open settings dialogs of the export feature (GitHub issue #946). */
export const imageExportTransientUi = {
  floorLabelDrag: null,
  teleportConnectorEdit: null,
  teleportConnectorDragging: false,
  hoveredTeleportNodeIds: null,
  hoveredTeleportCells: null,
  hoveredExportWarningKey: null,
  navigationSizeDraft: null,
} satisfies Partial<ImageExportState>;

const buildImageExportSlice = (set: GuardedSet): ImageExportState & ImageExportActions => ({
  activeRenderMode: "vector_by_walls",
  ...imageExportTransientUi,
  vectorByWallsSectionsExpanded: {},
  showColorWarnings: true,
  linkIconVisibility: "linked",
  showZoneOverrideButtons: true,
  showZoneProblems: true,
  zoneOverrideDisplay: "onRequest",
  vectorByWallsSettings: DEFAULT_VECTOR_BY_WALLS_SETTINGS,
  floorLabelModeChosen: false,
  vectorByCorridorsSectionsExpanded: {},
  vectorByCorridorsSettings: DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS,
  pngExportSettings: DEFAULT_PNG_EXPORT_SETTINGS,

  setActiveRenderMode: (mode) => set({ activeRenderMode: mode, floorLabelDrag: null, teleportConnectorEdit: null }),
  loadVisualPreset: (preset) => set((s) => {
    const p = preset.imageExport;
    const update = {
      // A style saved before any mode was picked keeps this project's current choice.
      activeRenderMode: p.activeRenderMode ?? s.activeRenderMode,
      floorLabelDrag: null,
      hoveredExportWarningKey: null,
      showColorWarnings: p.showColorWarnings,
      linkIconVisibility: p.linkIconVisibility,
      // Cut lines belong to this project's glues, not to the style.
      pngExportSettings: { ...p.pngExportSettings, cuts: s.pngExportSettings.cuts },
      floorLabelModeChosen: p.floorLabelModeChosen,
      vectorByWallsSettings: markLinked(withMazeBound(p.vectorByWallsSettings, s.vectorByWallsSettings)),
      vectorByCorridorsSettings: markLinked(withMazeBound(p.vectorByCorridorsSettings, s.vectorByCorridorsSettings)),
    };
    // A preset saved before its floor-label mode was chosen gets one picked for this project's
    // floors, same as a first open of the Image Export card.
    return { ...update, ...chooseFloorLabelModeOnce({ ...s, ...update }) } as GuardedUpdate;
  }),
  startFloorLabelDrag: (renderMode) => set((s) => {
    const floorLabel = renderMode === "vector_by_walls"
      ? s.vectorByWallsSettings.floorLabel
      : s.vectorByCorridorsSettings.floorLabel;
    const position = floorLabel.positionsByFloorId[s.activeFloorId];
    if (!position || position.mode === "anchored") return {};
    return {
      floorLabelDrag: {
        renderMode,
        floorId: s.activeFloorId,
        initialPosition: position.mode === "cell"
          ? { ...position, cell: [...position.cell] as [number, number] }
          : { ...position },
      },
    };
  }),
  updateFloorLabelDragPosition: (position) => set((s) => {
    const drag = s.floorLabelDrag;
    if (!drag || drag.initialPosition.mode !== position.mode) return {};
    if (drag.renderMode === "vector_by_walls") {
      const floorLabel = s.vectorByWallsSettings.floorLabel;
      return { vectorByWallsSettings: markLinked({
        ...s.vectorByWallsSettings,
        floorLabel: { ...floorLabel, positionsByFloorId: { ...floorLabel.positionsByFloorId, [drag.floorId]: position } },
      }) };
    }
    const floorLabel = s.vectorByCorridorsSettings.floorLabel;
    return { vectorByCorridorsSettings: markLinked({
      ...s.vectorByCorridorsSettings,
      floorLabel: { ...floorLabel, positionsByFloorId: { ...floorLabel.positionsByFloorId, [drag.floorId]: position } },
    }) };
  }),
  finishFloorLabelDrag: () => set({ floorLabelDrag: null }),
  cancelFloorLabelDrag: () => set((s) => {
    const drag = s.floorLabelDrag;
    if (!drag) return {};
    if (drag.renderMode === "vector_by_walls") {
      const floorLabel = s.vectorByWallsSettings.floorLabel;
      return {
        floorLabelDrag: null,
        vectorByWallsSettings: markLinked({
          ...s.vectorByWallsSettings,
          floorLabel: { ...floorLabel, positionsByFloorId: { ...floorLabel.positionsByFloorId, [drag.floorId]: drag.initialPosition } },
        }),
      };
    }
    const floorLabel = s.vectorByCorridorsSettings.floorLabel;
    return {
      floorLabelDrag: null,
      vectorByCorridorsSettings: markLinked({
        ...s.vectorByCorridorsSettings,
        floorLabel: { ...floorLabel, positionsByFloorId: { ...floorLabel.positionsByFloorId, [drag.floorId]: drag.initialPosition } },
      }),
    };
  }),
  startTeleportConnectorEdit: (renderMode) => set({ teleportConnectorEdit: { renderMode, selected: null, hoveredKey: null }, floorLabelDrag: null }),
  finishTeleportConnectorEdit: () => set({ teleportConnectorEdit: null, teleportConnectorDragging: false }),
  setTeleportConnectorEditSelection: (selected) => set((s) => s.teleportConnectorEdit ? { teleportConnectorEdit: { ...s.teleportConnectorEdit, selected } } : {}),
  setTeleportConnectorEditDragging: (dragging) => set((s) => (s.teleportConnectorDragging === dragging ? {} : { teleportConnectorDragging: dragging })),
  setTeleportConnectorEditHoveredKey: (hoveredKey) => set((s) => {
    if (!s.teleportConnectorEdit || s.teleportConnectorEdit.hoveredKey === hoveredKey) return {};
    return { teleportConnectorEdit: { ...s.teleportConnectorEdit, hoveredKey } };
  }),
  setManualTeleportConnectorPaths: (paths) => set((s) => ({
    vectorByWallsSettings: markLinked({ ...s.vectorByWallsSettings, manualTeleportConnectorPaths: paths }),
    vectorByCorridorsSettings: markLinked({ ...s.vectorByCorridorsSettings, manualTeleportConnectorPaths: paths }),
  })),
  setPngOutputMode: (mode) => set((s) => ({ pngExportSettings: { ...s.pngExportSettings, outputMode: mode } })),
  setDigitalScale: (scale) =>
    set((s) => ({ pngExportSettings: { ...s.pngExportSettings, digital: { ...s.pngExportSettings.digital, scale } } })),
  setDigitalCanvasMode: (mode) =>
    set((s) => ({ pngExportSettings: { ...s.pngExportSettings, digital: { ...s.pngExportSettings.digital, canvasMode: mode } } })),
  setDigitalMarginValue: (v) =>
    set((s) => ({ pngExportSettings: { ...s.pngExportSettings, digital: { ...s.pngExportSettings.digital, marginValue: v } } })),
  setDigitalFixedSize: (width, height) =>
    set((s) => ({ pngExportSettings: { ...s.pngExportSettings, digital: { ...s.pngExportSettings.digital, fixedWidth: width, fixedHeight: height } } })),
  setPrintDensity: (density) =>
    set((s) => {
      const print = s.pngExportSettings.print;
      const oldDpi = DPI_BY_DENSITY[print.density];
      const newDpi = DPI_BY_DENSITY[density];
      // `scale` is a pixel-space value, while the user-facing print size is physical. Keep
      // the latter stable when a manually selected DPI changes (GitHub issue #620).
      const scale = print.scale * newDpi / oldDpi;
      return { pngExportSettings: { ...s.pngExportSettings, print: { ...print, density, scale } } };
    }),
  setPrintPaperSize: (size) =>
    set((s) => ({ pngExportSettings: { ...s.pngExportSettings, print: { ...s.pngExportSettings.print, paperSize: size } } })),
  setPrintCustomSize: (widthMm, heightMm) =>
    set((s) => ({ pngExportSettings: { ...s.pngExportSettings, print: { ...s.pngExportSettings.print, customWidthMm: widthMm, customHeightMm: heightMm } } })),
  setPrintOrientation: (orientation) =>
    set((s) => ({ pngExportSettings: { ...s.pngExportSettings, print: { ...s.pngExportSettings.print, orientation } } })),
  setPrintMargins: (marginHMm, marginVMm) =>
    set((s) => ({ pngExportSettings: { ...s.pngExportSettings, print: { ...s.pngExportSettings.print, marginHMm, marginVMm } } })),
  setPrintFieldSizing: (input, config) =>
    set((s) => {
      const print = s.pngExportSettings.print;
      const dpi = DPI_BY_DENSITY[print.density];
      const scale = mmToPx(input.cellSizeMm, dpi) / cellMeasureWorldUnits(config);
      return {
        pngExportSettings: {
          ...s.pngExportSettings,
          print: {
            ...print,
            paperSize: input.paperSize,
            customWidthMm: input.customWidthMm,
            customHeightMm: input.customHeightMm,
            orientation: input.orientation,
            marginHMm: input.marginHMm,
            marginVMm: input.marginVMm,
            sizeMode: input.sizeMode ?? print.sizeMode,
            scale,
            // A manually requested physical cell size must win over the panel's auto-fit effect.
            scaleAutoFit: false,
          },
        },
      };
    }),
  setPrintScale: (scale) =>
    set((s) => ({ pngExportSettings: { ...s.pngExportSettings, print: { ...s.pngExportSettings.print, scale } } })),
  setPrintScaleAutoFit: (_autoFit) =>
    set((s) => ({ pngExportSettings: { ...s.pngExportSettings, print: { ...s.pngExportSettings.print, scaleAutoFit: false } } })),
  setPrintAnchor: (anchor) =>
    set((s) => ({ pngExportSettings: { ...s.pngExportSettings, print: { ...s.pngExportSettings.print, anchor, anchorChosen: true } } })),
  setPrintMirror: (mirror) =>
    set((s) => ({ pngExportSettings: { ...s.pngExportSettings, print: { ...s.pngExportSettings.print, mirror } } })),
  setPrintCustomPlacement: (scale, offsetXMm, offsetYMm) =>
    set((s) => ({ pngExportSettings: { ...s.pngExportSettings, print: { ...s.pngExportSettings.print, scale, offsetXMm, offsetYMm, anchor: "custom", anchorChosen: true } } })),
  setCutLine: (floorId, group, setting) =>
    set((s) => {
      const lines = { ...s.pngExportSettings.cuts.lines };
      const floor = { ...lines[floorId] };
      if (setting === null || setting.mode === "none") delete floor[group];
      else floor[group] = setting;
      if (Object.keys(floor).length === 0) delete lines[floorId];
      else lines[floorId] = floor;
      return { pngExportSettings: { ...s.pngExportSettings, cuts: { ...s.pngExportSettings.cuts, lines } } };
    }),
  setVectorByWallsSectionExpanded: (id, expanded) =>
    set((s) => ({ vectorByWallsSectionsExpanded: { ...s.vectorByWallsSectionsExpanded, [id]: expanded } })),
  setVectorByCorridorsSectionExpanded: (id, expanded) =>
    set((s) => ({ vectorByCorridorsSectionsExpanded: { ...s.vectorByCorridorsSectionsExpanded, [id]: expanded } })),
  setShowColorWarnings: (show) => set({ showColorWarnings: show, hoveredExportWarningKey: null }),
  setLinkIconVisibility: (v) => set({ linkIconVisibility: v }),
  setShowZoneOverrideButtons: (show) => set({ showZoneOverrideButtons: show }),
  setShowZoneProblems: (show) => set({ showZoneProblems: show }),
  setZoneOverrideDisplay: (display) => set({ zoneOverrideDisplay: display }),
  setVectorByCorridorsBackground: (color) => set(corridorsParam("background", color)),
  setVectorByCorridorsShowGrid: (v) => set(corridorsParam("showGrid", v)),
  setVectorByCorridorsGridColor: (color) => set(corridorsParam("gridColor", color)),
  setVectorByCorridorsSimulateGaps: (v) => set(corridorsParam("simulateGaps", v)),
  setVectorByCorridorsBackdropUrl: (url) => set(corridorsPlain("backdropUrl", url)),
  setVectorByCorridorsBackdropFit: (fit) => set(corridorsPlain("backdropFit", fit)),
  setVectorByCorridorsGlueTabs: (patch) => set(corridorsPatch({ glueTabs: patch }, corridorsPatchPaths("glueTabs"), (cur) => ({ ...cur, glueTabs: { ...cur.glueTabs, ...patch } }))),
  setVectorByCorridorsEdgeMarkers: (patch) => set(corridorsPatch({ edgeMarkers: patch }, corridorsPatchPaths("edgeMarkers"), (cur) => ({ ...cur, edgeMarkers: { ...cur.edgeMarkers, ...patch } }))),
  setVectorByCorridorsEdgeMarkerOverride: (floorId, key, patch) => set(corridorsPatch({}, [], (cur) => ({ ...cur, edgeMarkers: withEdgeMarkerOverride(cur.edgeMarkers, floorId, key, patch) }))),
  setVectorByCorridorsEdgeMarkerOverrides: (floorId, patches) => set(corridorsPatch({}, [], (cur) => ({ ...cur, edgeMarkers: withEdgeMarkerOverrides(cur.edgeMarkers, floorId, patches) }))),
  setVectorByCorridorsCreases: (patch) => set((s) => ({ vectorByCorridorsSettings: writeCreasePatch(s.vectorByCorridorsSettings, patch) })),
  setVectorByCorridorsShowCutLines: (v) => set(corridorsParam("showCutLines", v)),
  setVectorByCorridorsCutLinesGlueColor: (v) => set(corridorsParam("cutLinesGlueColor", v)),
  setVectorByCorridorsCutLinesColor: (color) => set(corridorsParam("cutLinesColor", color)),
  setVectorByCorridorsColor: (color) => set(corridorsParam("color", color)),
  setVectorByCorridorsThickness: (v) => set(corridorsParam("thickness", v)),
  setVectorByCorridorsJunctionRadius: (v) => set(corridorsParam("junctionRadius", v)),
  setVectorByCorridorsJoin: (join) => set(corridorsParam("join", join)),
  setVectorByCorridorsRenderStyle: (v) =>
    set(corridorsPlain("renderStyle", v)),
  setVectorByCorridorsRandomCorridorColorMode: (mode) =>
    set(corridorsPlain("randomCorridorColorMode", mode)),
  setVectorByCorridorsRandomColorPrototype: (color) => set(corridorsPlain("randomColorPrototype", color)),
  setVectorByCorridorsRandomHueRange: (min, max) =>
    set((s) => ({ vectorByCorridorsSettings: markLinked(setParamValue(setParamValue(s.vectorByCorridorsSettings, "randomHueMin", min), "randomHueMax", max)) })),
  patchVectorByCorridorsMarker: (kind, patch) =>
    set((s) => ({ vectorByCorridorsSettings: writeMarkerPatch(s.vectorByCorridorsSettings, kind, patch) })),
  setVectorByCorridorsMarkerWidenPadding: (v) => set(corridorsParam("markerWidenPadding", v)),
  setVectorByCorridorsMarkerWidenShape: (shape) =>
    set(corridorsPlain("markerWidenShape", shape)),
  setVectorByCorridorsMarkerLayout: (mode) => set(corridorsPlain("markerLayout", mode)),
  setVectorByCorridorsMarkerScale: (v) => set(corridorsParam("markerScale", v)),
  patchVectorByCorridorsOneWaySettings: (patch) =>
    set(corridorsPatch(patch, corridorsPatchPaths("oneWay"), (c) => ({ ...c, ...patch }))),
  patchVectorByCorridorsTeleportSettings: (patch) =>
    set((s) => corridorsPatch(pruneUnchanged(s.vectorByCorridorsSettings, patch), corridorsPatchPaths("teleport"), (c) => ({ ...c, ...patch }))(s)),
  setVectorByCorridorsTeleportGroupOverride: (groupKey, patch) =>
    set((s) => {
      const overrides = { ...s.vectorByCorridorsSettings.teleportGroupOverrides };
      const merged = patch === null ? null : mergeGroupOverridePatch(overrides[groupKey], patch);
      if (merged === null) delete overrides[groupKey];
      else overrides[groupKey] = merged;
      return corridorsPlain("teleportGroupOverrides", overrides)(s);
    }),
  patchVectorByCorridorsTeleportGroupOverrides: (patches) =>
    set((s) => {
      const overrides = { ...s.vectorByCorridorsSettings.teleportGroupOverrides };
      for (const [key, patch] of Object.entries(patches)) {
        const merged = mergeGroupOverridePatch(overrides[key], patch);
        if (merged === null) delete overrides[key];
        else overrides[key] = merged;
      }
      return corridorsPlain("teleportGroupOverrides", overrides)(s);
    }),
  setVectorByCorridorsSplitNodeColor: (index, color) =>
    set((s) => {
      const colors = [...s.vectorByCorridorsSettings.splitNodeColors];
      while (colors.length <= index) colors.push(splitSlotColor(colors.length, canvas.node.splitSlots));
      colors[index] = color;
      return corridorsPlain("splitNodeColors", colors)(s);
    }),
  setVectorByCorridorsSplitSpecialShapes: (v) => set(corridorsParam("splitSpecialShapes", v)),
  setVectorByCorridorsSplitGapWidth: (v) => set(corridorsParam("splitGapWidth", v)),
  setVectorByCorridorsSplitDiagonalBowAmount: (v) => set(corridorsParam("splitDiagonalBowAmount", v)),
  patchVectorByCorridorsVerticalSettings: (patch) =>
    set(corridorsPatch(patch, corridorsPatchPaths("verticalSettings"), (c) => ({ ...c, ...patch }))),
  patchVectorByCorridorsElevatorBadges: (patch) =>
    set(corridorsPatch({ elevatorBadges: patch }, corridorsPatchPaths("elevatorBadges"), (c) => ({ ...c, elevatorBadges: { ...c.elevatorBadges, ...patch } }))),
  patchVectorByCorridorsMarkerIndexSettings: (patch) =>
    set(corridorsPatch({ markerIndex: patch }, corridorsPatchPaths("markerIndex"), (c) => ({ ...c, markerIndex: { ...c.markerIndex, ...patch } }))),
  patchVectorByCorridorsNavigationSettings: (patch) =>
    set(corridorsPatch({ navigation: patch }, corridorsPatchPaths("navigation"), (c) => ({ ...c, navigation: effectiveNavigation({ ...c.navigation, ...patch }) }))),
  patchVectorByCorridorsScenarioNodeEvents: (patch) =>
    set((s) => corridorsPatch(pruneUnchanged(s.vectorByCorridorsSettings, { scenarioNodeEvents: patch }), corridorsPatchPaths("scenarioNodeEvents"), (c) => ({ ...c, scenarioNodeEvents: mergeScenarioNodeEvents(c.scenarioNodeEvents, patch) }))(s)),
  patchVectorByCorridorsScenarioConditions: (patch) =>
    set(corridorsPatch({ scenarioConditions: patch }, corridorsPatchPaths("scenarioConditions"), (c) => ({ ...c, scenarioConditions: { ...c.scenarioConditions, ...patch } }))),
  patchVectorByCorridorsFloorLabelSettings: (patch) =>
    set(corridorsPatch({ floorLabel: patch }, corridorsPatchPaths("floorLabel"), (c) => ({ ...c, floorLabel: { ...c.floorLabel, ...patch } }))),
  setVectorByCorridorsElevatorBadgesCornerStyle: (style) => set(corridorsParam("elevatorBadges.cornerStyle", style)),
  patchVectorByCorridorsSharedStyle: (patch) =>
    set((s) => ({ vectorByCorridorsSettings: propagateLinkedSources({ ...s.vectorByCorridorsSettings, ...patch }, Object.keys(patch) as VectorByCorridorsParamPath[]) })),
  patchVectorByCorridorsVerticalSharedStyle: (patch) =>
    set((s) => ({ vectorByCorridorsSettings: propagateLinkedSources({ ...s.vectorByCorridorsSettings, ...patch }, Object.keys(patch) as VectorByCorridorsParamPath[]) })),
  resetVectorByCorridorsSharedStyleField: (target) =>
    set((s) => {
      const { settings, links } = setLinkEnabledByTarget(s.vectorByCorridorsSettings, s.vectorByCorridorsSettings.links, target, true);
      if (links === s.vectorByCorridorsSettings.links) return {};
      return { vectorByCorridorsSettings: markLinked({ ...settings, links }) };
    }),
  forceVectorByCorridorsSharedStyle: () =>
    set((s) => {
      const { settings, links } = forceLinks(s.vectorByCorridorsSettings, s.vectorByCorridorsSettings.links);
      return { vectorByCorridorsSettings: markLinked({ ...settings, links }) };
    }),
  resetVectorByCorridorsSettings: () => set((s) => ({
    vectorByCorridorsSettings: markLinked(withFloorLabelMode(DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS, defaultFloorLabelMode(s.floors))),
    // The topology (cut lines) belongs to the renderer settings too.
    pngExportSettings: { ...s.pngExportSettings, cuts: DEFAULT_PNG_EXPORT_SETTINGS.cuts },
  })),
  setVectorByCorridorsLinkEnabled: (target, enabled) =>
    set((s) => {
      const { settings, links } = setLinkEnabledByTarget(s.vectorByCorridorsSettings, s.vectorByCorridorsSettings.links, target, enabled);
      if (links === s.vectorByCorridorsSettings.links) return {};
      return { vectorByCorridorsSettings: markLinked({ ...settings, links }) };
    }),
  addVectorByCorridorsLink: (source, target, modifiers, colorModifiers) =>
    set((s) => {
      const { settings, links } = addLink(s.vectorByCorridorsSettings, s.vectorByCorridorsSettings.links, source, target, modifiers, colorModifiers);
      return { vectorByCorridorsSettings: markLinked({ ...settings, links }) };
    }),
  removeVectorByCorridorsLink: (target) =>
    set((s) => {
      const { settings, links } = removeLink(s.vectorByCorridorsSettings, s.vectorByCorridorsSettings.links, target);
      if (links === s.vectorByCorridorsSettings.links) return {};
      return { vectorByCorridorsSettings: markLinked({ ...settings, links }) };
    }),
  setVectorByWallsBackground: (color) => set(wallsParam("background", color)),
  setVectorByWallsShowGrid: (v) => set(wallsParam("showGrid", v)),
  setVectorByWallsGridColor: (color) => set(wallsParam("gridColor", color)),
  setVectorByWallsGlueTabs: (patch) => set(wallsPatch({ glueTabs: patch }, wallsPatchPaths("glueTabs"), (cur) => ({ ...cur, glueTabs: { ...cur.glueTabs, ...patch } }))),
  setVectorByWallsEdgeMarkers: (patch) => set(wallsPatch({ edgeMarkers: patch }, wallsPatchPaths("edgeMarkers"), (cur) => ({ ...cur, edgeMarkers: { ...cur.edgeMarkers, ...patch } }))),
  setVectorByWallsEdgeMarkerOverride: (floorId, key, patch) => set(wallsPatch({}, [], (cur) => ({ ...cur, edgeMarkers: withEdgeMarkerOverride(cur.edgeMarkers, floorId, key, patch) }))),
  setVectorByWallsEdgeMarkerOverrides: (floorId, patches) => set(wallsPatch({}, [], (cur) => ({ ...cur, edgeMarkers: withEdgeMarkerOverrides(cur.edgeMarkers, floorId, patches) }))),
  setVectorByWallsCreases: (patch) => set((s) => ({ vectorByWallsSettings: writeCreasePatch(s.vectorByWallsSettings, patch) })),
  setVectorByWallsShowCutLines: (v) => set(wallsParam("showCutLines", v)),
  setVectorByWallsTrimWallsAtFaceBoundaries: (v) => set(wallsParam("trimWallsAtFaceBoundaries", v)),
  setVectorByWallsCutLinesGlueColor: (v) => set(wallsParam("cutLinesGlueColor", v)),
  setVectorByWallsCutLinesColor: (color) => set(wallsParam("cutLinesColor", color)),
  setVectorByWallsShowInnerGrid: (v) => set(wallsParam("showInnerGrid", v)),
  setVectorByWallsInnerGridColor: (color) => set(wallsParam("innerGridColor", color)),
  setVectorByWallsFloorColor: (color) => set(wallsParam("floorColor", color)),
  setVectorByWallsShowFloor: (v) => set(wallsParam("showFloor", v)),
  setVectorByWallsSimulateGaps: (v) => set(wallsParam("simulateGaps", v)),
  setVectorByWallsBackdropUrl: (url) => set(wallsPlain("backdropUrl", url)),
  setVectorByWallsBackdropFit: (fit) => set(wallsPlain("backdropFit", fit)),
  setVectorByWallsWallColor: (color) => set(wallsParam("wallColor", color)),
  setVectorByWallsRandomWallColorMode: (mode) =>
    set(wallsPlain("randomWallColorMode", mode)),
  setVectorByWallsRandomColorPrototype: (color) => set(wallsPlain("randomColorPrototype", color)),
  setVectorByWallsRandomHueRange: (min, max) =>
    set((s) => ({ vectorByWallsSettings: markLinked(setParamValue(setParamValue(s.vectorByWallsSettings, "randomHueMin", min), "randomHueMax", max)) })),
  setVectorByWallsMarkerLayout: (mode) => set(wallsPlain("markerLayout", mode)),
  setVectorByWallsMarkerScale: (v) => set(wallsParam("markerScale", v)),
  setVectorByWallsWallJoin: (join) => set(wallsParam("wallJoin", join)),
  setVectorByWallsWallThickness: (v) => set(wallsParam("wallThickness", v)),
  setVectorByWallsOneWayPattern: (pattern) =>
    set(wallsParam("oneWayPattern", pattern)),
  setVectorByWallsOneWayColor: (color) => set(wallsParam("oneWayColor", color)),
  setVectorByWallsOneWayGapWidth: (v) => set(wallsParam("oneWayGapWidth", v)),
  setVectorByWallsOneWayGeometry: (leaf, v) => set(wallsParam(`oneWayGeometry.${leaf}`, v)),
  setVectorByWallsOneWayJoin: (join) => set(wallsParam("oneWayJoin", join)),
  patchVectorByWallsMarker: (kind, patch) =>
    set((s) => ({ vectorByWallsSettings: writeMarkerPatch(s.vectorByWallsSettings, kind, patch) })),
  patchVectorByWallsOpening: (kind, patch) =>
    set((s) => ({ vectorByWallsSettings: writeOpeningPatch(s.vectorByWallsSettings, kind, patch) })),
  patchVectorByWallsVerticalSettings: (patch) =>
    set(wallsPatch(patch, wallsPatchPaths("verticalSettings"), (c) => ({ ...c, ...patch }))),
  patchVectorByWallsDecorativeLineStyle: (section, patch) =>
    set(wallsPatch({ [section]: patch }, wallsPatchPaths("decorativeLine").filter((p) => p === `${section}.lineColor`), (c) => ({ ...c, [section]: { ...c[section], ...patch } }))),
  patchVectorByWallsElevatorBadges: (patch) =>
    set(wallsPatch({ elevatorBadges: patch }, wallsPatchPaths("elevatorBadges"), (c) => ({ ...c, elevatorBadges: { ...c.elevatorBadges, ...patch } }))),
  patchVectorByWallsMarkerIndexSettings: (patch) =>
    set(wallsPatch({ markerIndex: patch }, wallsPatchPaths("markerIndex"), (c) => ({ ...c, markerIndex: { ...c.markerIndex, ...patch } }))),
  patchVectorByWallsNavigationSettings: (patch) =>
    set(wallsPatch({ navigation: patch }, wallsPatchPaths("navigation"), (c) => ({ ...c, navigation: effectiveNavigation({ ...c.navigation, ...patch }) }))),
  patchVectorByWallsScenarioNodeEvents: (patch) =>
    set((s) => wallsPatch(pruneUnchanged(s.vectorByWallsSettings, { scenarioNodeEvents: patch }), wallsPatchPaths("scenarioNodeEvents"), (c) => ({ ...c, scenarioNodeEvents: mergeScenarioNodeEvents(c.scenarioNodeEvents, patch) }))(s)),
  patchVectorByWallsScenarioConditions: (patch) =>
    set(wallsPatch({ scenarioConditions: patch }, wallsPatchPaths("scenarioConditions"), (c) => ({ ...c, scenarioConditions: { ...c.scenarioConditions, ...patch } }))),
  patchVectorByWallsFloorLabelSettings: (patch) =>
    set(wallsPatch({ floorLabel: patch }, wallsPatchPaths("floorLabel"), (c) => ({ ...c, floorLabel: { ...c.floorLabel, ...patch } }))),
  setVectorByWallsElevatorBadgesCornerStyle: (style) => set(wallsParam("elevatorBadges.cornerStyle", style)),
  patchVectorByWallsTeleportSettings: (patch) =>
    set((s) => wallsPatch(pruneUnchanged(s.vectorByWallsSettings, patch), wallsPatchPaths("teleport"), (c) => ({ ...c, ...patch }))(s)),
  setVectorByWallsTeleportGroupOverride: (groupKey, patch) =>
    set((s) => {
      const overrides = { ...s.vectorByWallsSettings.teleportGroupOverrides };
      const merged = patch === null ? null : mergeGroupOverridePatch(overrides[groupKey], patch);
      if (merged === null) delete overrides[groupKey];
      else overrides[groupKey] = merged;
      return wallsPlain("teleportGroupOverrides", overrides)(s);
    }),
  patchVectorByWallsTeleportGroupOverrides: (patches) =>
    set((s) => {
      const overrides = { ...s.vectorByWallsSettings.teleportGroupOverrides };
      for (const [key, patch] of Object.entries(patches)) {
        const merged = mergeGroupOverridePatch(overrides[key], patch);
        if (merged === null) delete overrides[key];
        else overrides[key] = merged;
      }
      return wallsPlain("teleportGroupOverrides", overrides)(s);
    }),
  setHoveredTeleportNodeIds: (ids) => set({ hoveredTeleportNodeIds: ids }),
  setHoveredTeleportCells: (cells) => set({ hoveredTeleportCells: cells }),
  setVectorByWallsSplitNodeColor: (index, color) =>
    set((s) => {
      const colors = [...s.vectorByWallsSettings.splitNodeColors];
      while (colors.length <= index) colors.push(splitSlotColor(colors.length, canvas.node.splitSlots));
      colors[index] = color;
      return wallsPlain("splitNodeColors", colors)(s);
    }),
  setVectorByWallsSplitSpecialShapes: (v) => set(wallsParam("splitSpecialShapes", v)),
  patchVectorByWallsSharedStyle: (patch) =>
    set((s) => ({ vectorByWallsSettings: propagateLinkedSources({ ...s.vectorByWallsSettings, ...patch }, Object.keys(patch) as VectorByWallsParamPath[]) })),
  patchVectorByWallsVerticalSharedStyle: (patch) =>
    set((s) => ({ vectorByWallsSettings: propagateLinkedSources({ ...s.vectorByWallsSettings, ...patch }, Object.keys(patch) as VectorByWallsParamPath[]) })),
  resetVectorByWallsSharedStyleField: (target) =>
    set((s) => {
      const { settings, links } = setLinkEnabledByTarget(s.vectorByWallsSettings, s.vectorByWallsSettings.links, target, true);
      if (links === s.vectorByWallsSettings.links) return {};
      return { vectorByWallsSettings: markLinked({ ...settings, links }) };
    }),
  forceVectorByWallsSharedStyle: () =>
    set((s) => {
      const { settings, links } = forceLinks(s.vectorByWallsSettings, s.vectorByWallsSettings.links);
      return { vectorByWallsSettings: markLinked({ ...settings, links }) };
    }),
  resetVectorByWallsSettings: () => set((s) => ({
    vectorByWallsSettings: markLinked(withFloorLabelMode(DEFAULT_VECTOR_BY_WALLS_SETTINGS, defaultFloorLabelMode(s.floors))),
    // The topology (cut lines) belongs to the renderer settings too.
    pngExportSettings: { ...s.pngExportSettings, cuts: DEFAULT_PNG_EXPORT_SETTINGS.cuts },
  })),
  setVectorByWallsLinkEnabled: (target, enabled) =>
    set((s) => {
      const { settings, links } = setLinkEnabledByTarget(s.vectorByWallsSettings, s.vectorByWallsSettings.links, target, enabled);
      if (links === s.vectorByWallsSettings.links) return {};
      return { vectorByWallsSettings: markLinked({ ...settings, links }) };
    }),
  addVectorByWallsLink: (source, target, modifiers, colorModifiers) =>
    set((s) => {
      const { settings, links } = addLink(s.vectorByWallsSettings, s.vectorByWallsSettings.links, source, target, modifiers, colorModifiers);
      return { vectorByWallsSettings: markLinked({ ...settings, links }) };
    }),
  removeVectorByWallsLink: (target) =>
    set((s) => {
      const { settings, links } = removeLink(s.vectorByWallsSettings, s.vectorByWallsSettings.links, target);
      if (links === s.vectorByWallsSettings.links) return {};
      return { vectorByWallsSettings: markLinked({ ...settings, links }) };
    }),
  setHoveredExportWarningKey: (key) => set({ hoveredExportWarningKey: key }),
  setNavigationSizeDraft: (draft) => set({ navigationSizeDraft: draft }),
});

export const createImageExportSlice: StateCreator<MazeStore, [], [], ImageExportState & ImageExportActions> = (set) => buildImageExportSlice(zoneAwareSet(set));
