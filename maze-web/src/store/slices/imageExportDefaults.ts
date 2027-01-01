import { DEFAULT_RANDOM_COLOR_PROTOTYPE, DEFAULT_RANDOM_HUE_MIN, DEFAULT_RANDOM_HUE_MAX } from "../../domain/renderers/randomColor";
import type {
  VectorByWallsSettings,
  VectorByCorridorsSettings,
  SharedStyleSourceFields,
  VerticalSharedStyleFields,
  TeleportSettingsFields,
  OneWaySettingsFields,
  VerticalSettingsFields,
  VerticalDecorativeFields,
  PngExportSettings,
  PngExportOutputMode,
  PrintExportSettings,
  MarkerSettings,
  WaypointOpeningSettings,
  DirectionIndicatorGeometry,
  MarkerIndexSettings,
  NavigationSettings,
  ScenarioNodeEventSettings,
  ScenarioConditionSettings,
  MarkerLayoutSettingsFields,
  FloorLabelSettings,
  FloorLabelMode,
  FloorState,
  CutLineStyleFields,
  CreaseExportStyle,
  GlueTabStyle,
  EdgeMarkerStyle,
} from "../storeTypes";
import { DEFAULT_MARKER_LAYOUT_MODE, DEFAULT_MARKER_SCALE } from "../../domain/selectors/mazeSelectors/markerLayout";
import { canvas } from "../../domain/colorTokens";
import { DEFAULT_LABEL_FONT } from "../../domain/renderers/fontChoice";
import { TILE_SIZE } from "../../domain/constants";
import { AUTO_HUE_BASE_COLOR, DEFAULT_MARKER_TEXT_SIZE, DEFAULT_ELEVATOR_BADGE_TEXT_SIZE, DEFAULT_TEXT_MARGIN, DEFAULT_PLATE_SKEW } from "../../domain/renderConstants";
import { DEFAULT_MAZE_RENDER_STYLE, type MazeRenderStyle } from "../../domain/defaultMazeRenderStyle";
import { DEFAULT_SCENARIO_PICTOGRAM } from "../../domain/scenarioPictograms";
import { propagate } from "./parameterLinksEngine";
import { applyColorModifiers } from "../parameterLinks";
import { DEFAULT_VECTOR_BY_WALLS_LINKS, DEFAULT_VECTOR_BY_CORRIDORS_LINKS } from "./parameterLinksDefaults";

function markerSettings(style: MazeRenderStyle["startMarker"], text?: string): MarkerSettings {
  return {
    shape: style.shape,
    cornerStyle: style.cornerStyle,
    fillColor: style.fillColor,
    borderColor: style.borderColor,
    borderWidth: style.borderWidth,
    gapWidth: style.gapWidth,
    size: style.size,
    sizeAdaptation: style.sizeAdaptation,
    ...(text !== undefined
      ? {
          text,
          markerEnabled: true,
          textEnabled: false,
          textFont: DEFAULT_LABEL_FONT,
          textSize: DEFAULT_MARKER_TEXT_SIZE,
          textMargin: DEFAULT_TEXT_MARGIN,
          textColor: DEFAULT_MAZE_RENDER_STYLE.floorColor,
        }
      : {}),
  };
}

/** A start/finish external passage (GitHub issue #330): off, drawn with the default one-way indicator look. */
function openingSettings(): WaypointOpeningSettings {
  const { pattern, color, gapWidth, join } = DEFAULT_MAZE_RENDER_STYLE.oneWay;
  return { mode: "none", pattern, color, geometry: defaultIndicatorGeometry(), gapWidth, join };
}

/** Every pattern starts from the map's own one-way indicator (GitHub issue #993): the same size and
 *  line thickness for all three, the arrow with the head it always had. */
export function defaultIndicatorGeometry(): DirectionIndicatorGeometry {
  const { size, thickness, headWidth } = DEFAULT_MAZE_RENDER_STYLE.oneWay;
  return {
    triangle: { size },
    chevron: { size, thickness },
    arrow: { length: size, headWidth, thickness },
  };
}

/** Shared defaults for the four "Shared style" source values (GitHub issue #322, generalized by
 * #643) — the single source of truth every dependent field's own default is derived from below
 * (via `propagate` over `DEFAULT_VECTOR_BY_*_LINKS`), rather than each field separately
 * hardcoding the same number. Changing a value here changes every dependent field's default in
 * lockstep. `twoWayPassageMarker`/`oneWayPassageMarker`/`elevatorMarker`/`elevatorBadges` links
 * start disabled (GitHub issue #347 follow-up, see `parameterLinksDefaults.ts`) — unlike
 * `startMarker`/`finishMarker` (which intentionally start out following the shared value), the
 * three vertical-connection markers' own defaults (`DEFAULT_VERTICAL_SETTINGS`) are pinned to
 * match `GenerationRenderer`'s fixed `DEFAULT_VERTICAL_STYLE` look instead, so `propagate` below
 * (which only follows enabled links) leaves them alone. The user is still free to pull them onto
 * the shared value via the panel's own per-field reset button. */
export const DEFAULT_SHARED_STYLE_SOURCE: SharedStyleSourceFields = {
  labelFont: DEFAULT_LABEL_FONT,
  markerShape: DEFAULT_MAZE_RENDER_STYLE.startMarker.shape,
  cornerStyle: DEFAULT_MAZE_RENDER_STYLE.startMarker.cornerStyle,
  markerSize: DEFAULT_MAZE_RENDER_STYLE.startMarker.size,
  markerSizeAdaptation: DEFAULT_MAZE_RENDER_STYLE.startMarker.sizeAdaptation,
  markerFillColor: DEFAULT_MAZE_RENDER_STYLE.startMarker.fillColor,
  markerBorderColor: DEFAULT_MAZE_RENDER_STYLE.startMarker.borderColor,
  markerBorderWidth: DEFAULT_MAZE_RENDER_STYLE.startMarker.borderWidth,
  gapWidth: DEFAULT_MAZE_RENDER_STYLE.startMarker.gapWidth,
  markerTextMargin: DEFAULT_TEXT_MARGIN,
  floorLabelType: "letters",
};

export const DEFAULT_FLOOR_LABEL_SETTINGS: FloorLabelSettings = {
  enabled: false,
  labelMode: "index",
  prefix: "Floor ",
  labelType: "letters",
  textColor: canvas.floor.default,
  textFont: DEFAULT_LABEL_FONT,
  textAlignment: "center",
  textSize: DEFAULT_ELEVATOR_BADGE_TEXT_SIZE,
  textMargin: DEFAULT_TEXT_MARGIN,
  backgroundShape: "rectangle",
  width: 72,
  height: 28,
  cornerRadius: 3,
  skew: DEFAULT_PLATE_SKEW,
  gap: 8,
  borderWidth: 2,
  fillColor: 0xf0c900,
  borderColor: canvas.vertical.default,
  positionsByFloorId: {},
};

/** Floor-label mode picked on the first Image Export open or on "Reset all" (GitHub issue #747):
 * floor titles once the user has renamed any floor, the generated index label otherwise. A later
 * rename never switches an existing setting. */
export function defaultFloorLabelMode(floors: readonly Pick<FloorState, "titleCustomized">[]): FloorLabelMode {
  return floors.some((floor) => floor.titleCustomized) ? "title" : "index";
}

export function withFloorLabelMode<S extends { floorLabel: FloorLabelSettings }>(settings: S, labelMode: FloorLabelMode): S {
  return { ...settings, floorLabel: { ...settings.floorLabel, labelMode } };
}

/** Defaults for the "Vertical connections" section's own "Shared style" source values (GitHub
 *  issue #668) — every link out of these starts disabled (`parameterLinksDefaults.ts`), so these
 *  values only take effect once the user links a vertical-marker field to one. Seeded from the
 *  two-way passage marker's own defaults (the "primary" vertical-connection look) for structural
 *  fields/fill color/arrow, and from `canvas.vertical.default` for the decorative line color
 *  (matching `DEFAULT_VERTICAL_DECORATIVE_SETTINGS`'s own per-section line color default). */
export const DEFAULT_VERTICAL_SHARED_STYLE: VerticalSharedStyleFields = {
  verticalCornerStyle: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayPassageMarker.cornerStyle,
  verticalShape: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayPassageMarker.shape,
  verticalSize: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayPassageMarker.size,
  verticalSizeAdaptation: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayPassageMarker.sizeAdaptation,
  verticalBorderWidth: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayPassageMarker.borderWidth,
  verticalGapWidth: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayPassageMarker.gapWidth,
  verticalFillColor: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayPassageMarker.fillColor,
  verticalBorderColor: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayPassageMarker.borderColor,
  verticalArrowColor: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayArrowColor,
  verticalArrowSize: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayArrowSize,
  verticalArrowStyle: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayArrowStyle,
  verticalArrowCornerStyle: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayArrowCornerStyle,
};

/** Shared by both `VectorByWallsSettings` and `VectorByCorridorsSettings` — GitHub issue #313
 * extracted this out so the two modes' Teleports section defaults never drift apart, mirroring
 * `TeleportSettingsFields` itself being shared at the type level. The four fields driven by
 * "Shared style" (GitHub issue #322: `teleportMarker.cornerStyle`, `.size`,
 * `.borderWidth`, `.gapWidth`/`teleportConnectorGapWidth`) start from the
 * canonical runtime values here and are reconciled once assembled into a full settings object. */
export const DEFAULT_TELEPORT_SETTINGS: TeleportSettingsFields = {
  manualTeleportConnectorPaths: {},
  teleportMarker: {
    shape: DEFAULT_MAZE_RENDER_STYLE.teleport.shape,
    cornerStyle: DEFAULT_MAZE_RENDER_STYLE.teleport.cornerStyle,
    fillColor: DEFAULT_MAZE_RENDER_STYLE.teleport.edgeColor,
    borderColor: DEFAULT_MAZE_RENDER_STYLE.teleport.edgeBorderColor,
    borderWidth: DEFAULT_MAZE_RENDER_STYLE.teleport.borderWidth,
    gapWidth: DEFAULT_MAZE_RENDER_STYLE.teleport.edgeGapWidth,
    size: DEFAULT_MAZE_RENDER_STYLE.teleport.size,
    sizeAdaptation: DEFAULT_MAZE_RENDER_STYLE.teleport.sizeAdaptation,
  },
  teleportConnectorColor: DEFAULT_MAZE_RENDER_STYLE.teleport.connectorColor,
  teleportConnectorWidth: DEFAULT_MAZE_RENDER_STYLE.teleport.connectorWidth,
  teleportConnectorCornerStyle: DEFAULT_MAZE_RENDER_STYLE.teleport.connectorCornerStyle,
  teleportConnectorStyle: DEFAULT_MAZE_RENDER_STYLE.teleport.connectorStyle,
  teleportCurveDirection: DEFAULT_MAZE_RENDER_STYLE.teleport.curveDirection,
  teleportCurveStrength: DEFAULT_MAZE_RENDER_STYLE.teleport.curveStrength,
  teleportAvoidFieldExit: false,
  teleportThroughSeams: true,
  teleportArrowMode: DEFAULT_MAZE_RENDER_STYLE.teleport.arrowMode,
  teleportArrowPeriod: DEFAULT_MAZE_RENDER_STYLE.teleport.arrowPeriod,
  teleportArrowSize: DEFAULT_MAZE_RENDER_STYLE.teleport.arrowSize,
  teleportConnectorGapWidth: DEFAULT_MAZE_RENDER_STYLE.teleport.connectorGapWidth,
  teleportFloorBadge: { ...DEFAULT_MAZE_RENDER_STYLE.teleport.floorBadge, textFont: DEFAULT_LABEL_FONT },
  teleportMergeMode: true,
  teleportGroupCustomization: false,
  teleportGroupOverrides: {},
};

/** Shared by `VectorByWallsSettings` and `projectExport/validate.ts`'s recovery defaults, same
 * extraction rationale as `DEFAULT_TELEPORT_SETTINGS`/`DEFAULT_ONE_WAY_SETTINGS` (GitHub issue
 * #347, three-section split GitHub issue #347 follow-up). Defaults match `GenerationRenderer`'s
 * canonical vertical style (circle for `VerticalPassage`, diamond for `Elevator`, border width 3,
 * size 0.22), the same "exported image looks identical to the editor view until changed"
 * rationale every other "Vector by walls" section's own defaults follow. `verticalStyle` defaults
 * to `"abstract"` (not `"decorative"`) — a plain opening marker is the one style that's also
 * correct for a physical single-sheet two-floor build, per the issue's own rationale;
 * `"decorative"` is an opt-in choice for a purely visual/print export. A two-way passage/elevator
 * marker draws solid (`filled: true`), so its own `fillColor` defaults to `canvas.vertical.default`
 * same as its border; a one-way passage marker draws the same ordinary fill/border at both ends
 * (GitHub issue #693 removed the earlier accent-tinted redesign in favor of a wall-tick indicator
 * on the direction arrow itself, see `VerticalConnectionRenderer`).
 * Every section's own `*ArrowColor` defaults to `canvas.floor.default` (GitHub issue #347 fifth
 * follow-up — `oneWayArrowColor` moved off `canvas.vertical.default` to match the other two
 * sections), so the arrow reads as a floor-colored cutout against the marker's own fill. */
const DECORATIVE_STAIRS_ONE_WAY_ARROW_DARK = DEFAULT_MAZE_RENDER_STYLE.verticalConnections.decorativeStairsOneWayArrowColor;

export const DEFAULT_VERTICAL_SETTINGS: VerticalSettingsFields = {
  replaceTwoFloorElevatorsWithStairs: true,
  twoWayPassageMarker: markerSettings(DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayPassageMarker),
  oneWayPassageMarker: markerSettings(DEFAULT_MAZE_RENDER_STYLE.verticalConnections.oneWayPassageMarker),
  elevatorMarker: markerSettings(DEFAULT_MAZE_RENDER_STYLE.verticalConnections.elevatorMarker),
  twoWayArrowColor: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayArrowColor,
  twoWayArrowSize: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayArrowSize,
  twoWayArrowStyle: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayArrowStyle,
  twoWayArrowCornerStyle: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.twoWayArrowCornerStyle,
  oneWayArrowColor: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.oneWayArrowColor,
  oneWayArrowSize: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.oneWayArrowSize,
  oneWayArrowStyle: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.oneWayArrowStyle,
  oneWayArrowCornerStyle: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.oneWayArrowCornerStyle,
  elevatorArrowColor: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.elevatorArrowColor,
  elevatorArrowSize: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.elevatorArrowSize,
  elevatorArrowStyle: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.elevatorArrowStyle,
  elevatorArrowCornerStyle: DEFAULT_MAZE_RENDER_STYLE.verticalConnections.elevatorArrowCornerStyle,
  // "Floor-number badges" (GitHub issue #430) — enabled by default, using the shared floor-label
  // style (letters by default), with a small fraction of the elevator marker's own radius, laid
  // out above/below the marker
  // (`placement: "top_bottom"`). `fillColor`/`textColor` are an independently visible fill+text
  // pair (not a knockout/cutout like `drawFloorBadge`'s off-floor navigation stand-in), with
  // `fillColor` a dedicated accent yellow rather than `canvas.vertical.default`, so a badge ring
  // reads clearly against the marker it surrounds.
  elevatorBadges: {
    enabled: true,
    labelType: "letters",
    size: 12,
    placement: "top_bottom",
    distance: 4,
    gap: 2,
    gapWidth: 2,
    cornerStyle: "round",
    evenDistribution: false,
    backing: "individual",
    startAngle: 0,
    shape: "circle",
    fillColor: 0xf0c900,
    borderColor: 0xf0c900,
    borderWidth: 0,
    textColor: canvas.floor.default,
    textFont: DEFAULT_LABEL_FONT,
    textSize: DEFAULT_ELEVATOR_BADGE_TEXT_SIZE,
    textMargin: DEFAULT_TEXT_MARGIN,
  },
};

/** "Marker indices" defaults (GitHub issue #471) — shared by both vector modes and
 * `projectExport/validateImageExport.ts`'s recovery defaults, same single-const convention as
 * `DEFAULT_TELEPORT_SETTINGS` etc. Disabled by default (opt-in decorative layer). Roman numerals
 * by default (stay legible at small font sizes). `width`/`height`/`offset`/`cornerRadius`/`textSize` are
 * all in px (GitHub issue #681 — previously TILE_SIZE fractions); `borderWidth` and `gap` are also
 * whole pixels. A 16 x 14 px plate whose center sits on the marker's bottom edge,
 * lightly rounded corners, a 3px gap ring (follows "Shared style"'s `gapWidth` — not
 * pre-overridden), border color taken from the connection marker, a yellow accent plate with dark
 * text matching the elevator-badge palette. */
export const DEFAULT_MARKER_INDEX_SETTINGS: MarkerIndexSettings = {
  enabled: false,
  labelStyle: "roman",
  height: 14,
  offset: 0,
  cornerRadius: 0.03 * TILE_SIZE,
  width: 16,
  textSize: 10,
  textMargin: DEFAULT_TEXT_MARGIN,
  gap: 3,
  fillColor: 0xf0c900,
  textColor: canvas.floor.default,
  textFont: DEFAULT_LABEL_FONT,
  borderColor: canvas.vertical.default,
  borderColorFromMarker: true,
  borderWidthFromMarker: true,
  borderWidth: 2,
  coverage: {
    singleFloorTeleport: false,
    crossFloorTeleport: true,
    verticalPassage: true,
    elevator: true,
  },
};

/** "Navigation" defaults (GitHub issue #1137) — off by default. Text markings sit on a 18 x 16 px plate in the marker index's
 * yellow accent with dark text; color and symbol markings are 14 px wide and framed like the plate. */
export const DEFAULT_NAVIGATION_SETTINGS: NavigationSettings = {
  mode: "none",
  indexing: "minimal",
  coverage: "forks",
  positioning: "adaptive",
  marking: "color",
  nodeOffset: -17,
  edgeOffset: -10,
  ignoreUniqueMarkers: true,
  backgroundShape: "rectangle",
  width: 18,
  height: 10,
  cornerRadius: 0.03 * TILE_SIZE,
  skew: DEFAULT_PLATE_SKEW,
  gap: 2,
  borderWidth: 0,
  fillColor: 0x474747,
  borderColor: DEFAULT_MAZE_RENDER_STYLE.wall.color,
  textColor: DEFAULT_MAZE_RENDER_STYLE.floorColor,
  textFont: DEFAULT_LABEL_FONT,
  textSize: 8,
  textMargin: DEFAULT_TEXT_MARGIN,
  shape: "circle",
  size: 7,
  symbolColor: canvas.vertical.default,
  cornerStyle: DEFAULT_MAZE_RENDER_STYLE.startMarker.cornerStyle,
  paletteMode: "auto",
  shapeLayout: "auto",
  manualColors: [],
  manualShapes: [],
};

/** "Scenario" > "Events" defaults (GitHub issue #1157). A circle in a bright blue, no border
 * width, no pictogram. The linked fields (`cornerStyle`, `size`, `sizeAdaptation`,
 * `gapWidth`, `borderColor`, `pictogramColor`, `pictogramSize`, the label fonts, margins and the repeat label's text and plate) hold
 * placeholders here, overwritten by the `propagate` of `DEFAULT_VECTOR_BY_WALLS_SETTINGS` (see `DEFAULT_VECTOR_BY_WALLS_LINKS`).
 * The value label is yellow text on a capsule plate in the corridor color (`fillColor` follows `floorColor`), sitting bottom right; the
 * repeatability symbol repeats the value label (and follows it) top right. The sign colors are muted so that they read next to the blue fill. */
/** The text and plate defaults of the value label, which the repeatability label repeats (and follows through enabled links). */
const SCENARIO_LABEL_DEFAULTS = {
  textColor: 0xf0c900,
  textFont: DEFAULT_LABEL_FONT,
  textSize: 10,
  textMargin: DEFAULT_TEXT_MARGIN,
  backgroundShape: "capsule",
  autoWidth: true,
  width: 16,
  height: 12,
  cornerRadius: 2,
  skew: DEFAULT_PLATE_SKEW,
  gap: 0,
  borderWidth: 0,
  fillColor: DEFAULT_MAZE_RENDER_STYLE.floorColor,
  borderColor: canvas.vertical.default,
} as const;

export const DEFAULT_SCENARIO_NODE_EVENT_SETTINGS: ScenarioNodeEventSettings = {
  shape: "circle",
  cornerStyle: DEFAULT_MAZE_RENDER_STYLE.startMarker.cornerStyle,
  fillColor: 0x3d9be9,
  borderColor: 0x3d9be9,
  borderWidth: 0,
  gapWidth: 0,
  size: 24,
  sizeAdaptation: 0,
  showBody: false,
  pictogram: DEFAULT_SCENARIO_PICTOGRAM,
  pictogramFilled: false,
  pictogramStrokeWidth: 2,
  pictogramColor: DEFAULT_MAZE_RENDER_STYLE.floorColor,
  pictogramSize: 20,
  value: {
    position: "bottom_right",
    signInText: false,
    signColored: ["pictogram"],
    positiveColor: 0x4f9d69,
    negativeColor: 0xc2544d,
    hidePlus: true,
    hideOne: true,
    enabled: true,
    ...SCENARIO_LABEL_DEFAULTS,
  },
  repeat: {
    enabled: true,
    position: "top_right",
    ...SCENARIO_LABEL_DEFAULTS,
  },
  passage: {
    scaling: "marker",
    calloutMode: "when_needed",
    maxCalloutLength: 2,
    lineWidth: 1.5, cornerStyle: "round",
    colorMode: "adaptive",
    lineColor: 0x3d9be9,
  },
  variableOverrides: {},
  syncVariableIcons: true,
};

const CONDITION_COLOR = 0x6366f1;
/** The text is the border's color, 15 lighter in OKLCH (a placeholder: the default link `scenarioConditions.borderColor` > `.textColor` computes it the same way). */
const CONDITION_TEXT_COLOR = applyColorModifiers(CONDITION_COLOR, [{ model: "oklch", channel: "oklch-l", op: "add", value: 15 }]);

/** "Scenario" > "Passage conditions" defaults (GitHub issue #1173): text 15 lighter (OKLCH) than the border, through a default link, on a floor-colored capsule plate with an indigo (#6366F1) border,
 *  everything in the text color, regular-weight Roboto, a complex condition wrapped, AND / OR in upper case, no doors. */
export const DEFAULT_SCENARIO_CONDITION_SETTINGS: ScenarioConditionSettings = {
  ...SCENARIO_LABEL_DEFAULTS,
  textColor: CONDITION_TEXT_COLOR,
  textFont: { ...DEFAULT_LABEL_FONT, weight: 400 },
  height: 14,
  borderWidth: 2,
  borderColor: CONDITION_COLOR,
  autoWidth: true,
  textMargin: 3,
  colorMode: "constant",
  wrap: true,
  upperCase: true,
  doors: false,
  doorStyle: "lock",
  doorSize: 12,
  doorThickness: DEFAULT_MAZE_RENDER_STYLE.wall.width,
  abbreviate: false,
  arrows: true,
  arrowColor: CONDITION_COLOR,
  arrowLength: 8,
  arrowWidth: 10,
  arrowOffset: 0,
};

/** "Vector by walls"-only — see `VerticalDecorativeFields`'s own doc comment. `verticalStyle`
 * defaults to `"abstract"` (not `"decorative"`) — a plain opening marker is the one style that's
 * also correct for a physical single-sheet two-floor build, per the issue's own rationale;
 * `"decorative"` is an opt-in choice for a purely visual/print export. */
export const DEFAULT_VERTICAL_DECORATIVE_SETTINGS: VerticalDecorativeFields = {
  verticalStyle: "abstract",
  // `decorative*` fields (GitHub issue #428) — the "decorative" style's own line-only pictogram
  // settings, independent of the marker-shaped fields above. Same `canvas.vertical.default` line
  // color for the two stairs sections and the elevator, same "matches the editor's own default look
  // until changed" rationale as every other section's own defaults.
  // Line width 2 (GitHub issue #428 fifth follow-up, lowered from 3) — a thinner default reads
  // better for a stroke-only pictogram than the marker-shape sub-groups' own default border width.
  decorativeStairsTwoWay: { lineColor: canvas.vertical.default, lineWidth: 2, size: TILE_SIZE * 0.44, sizeAdaptation: 0 },
  decorativeStairsOneWay: { lineColor: canvas.vertical.default, lineWidth: 2, size: TILE_SIZE * 0.44, sizeAdaptation: 0 },
  decorativeElevator: { lineColor: canvas.vertical.default, lineWidth: 2, size: TILE_SIZE * 0.44, sizeAdaptation: 0 },
  // Two-way arrow defaults to the same color as the stairs line itself (GitHub issue #428 fourth
  // follow-up: "two-way arrow should default to the stairs' own color", not a separate gray) — the
  // one-way arrow still uses its own dedicated color (`decorativeStairsOneWayArrowColor`) below,
  // since that distinction is the whole point of the one-way from/to treatment.
  decorativeStairsArrowColor: canvas.vertical.default,
  decorativeStairsArrowSize: 0.75,
  decorativeStairsOneWayArrowColor: DECORATIVE_STAIRS_ONE_WAY_ARROW_DARK,
  decorativeStairsOneWayArrowSize: 0.75,
};

/** Marker positioning layer defaults (GitHub issue #735) — shared by both vector renderers. */
export const DEFAULT_MARKER_LAYOUT: MarkerLayoutSettingsFields = { markerLayout: DEFAULT_MARKER_LAYOUT_MODE, markerScale: DEFAULT_MARKER_SCALE };

/** Shared with `projectExport/validate.ts`'s recovery defaults for old/malformed project files
 * (GitHub issue #295) — kept as a single exported const so the two never drift apart.
 * `startMarker`/`finishMarker`/`wallJoin`/`oneWayJoin`/every `teleportMarker.*`/
 * `teleportConnectorGapWidth` field driven by "Shared style" (GitHub issue #322, generalized by
 * #643) holds a placeholder value below, overwritten by the `propagate` call right after — see
 * `DEFAULT_VECTOR_BY_WALLS_LINKS`'s own doc comment for exactly which fields it touches. */
/** Cut lines are drawn by default, in the colour of their glue; grey when a single colour is chosen. */
export const DEFAULT_CUT_LINE_STYLE: CutLineStyleFields = { showCutLines: true, cutLinesGlueColor: true, cutLinesColor: 0x808080, trimWallsAtFaceBoundaries: true };

/** Crease lines are hidden by default; once shown they are dashed grey lines. */
export const DEFAULT_CREASE_STYLE: CreaseExportStyle = { showCreases: false, mode: "lines", lineStyle: "dashed", lineWidth: 2, markSize: 12, markTipLength: 10, color: 0x808080, markColor: 0x808080 };

/** Glue tabs are hidden by default; once shown they are trapezoids filled like the background with a solid outline in
 *  the outer grid colour (both linked, so `background` and `gridColor` are the mode's own defaults). */
function glueTabStyleFor(background: number, gridColor: number): GlueTabStyle {
  return { showTabs: false, inset: 0, width: 30, alternate: true, fillColor: background, lineColor: gridColor, lineStyle: "solid", lineWidth: 1 };
}

export const DEFAULT_GLUE_TAB_STYLE: GlueTabStyle = glueTabStyleFor(DEFAULT_MAZE_RENDER_STYLE.backgroundColor, DEFAULT_MAZE_RENDER_STYLE.grid.color);

/** Edge alignment markers are hidden by default; once shown they are grey circles. */
export const DEFAULT_EDGE_MARKER_STYLE: EdgeMarkerStyle = { mode: "hidden", size: 12, shape: "circle", color: AUTO_HUE_BASE_COLOR, overrides: {} };

export const DEFAULT_VECTOR_BY_WALLS_SETTINGS: VectorByWallsSettings = propagate(
  {
    background: DEFAULT_MAZE_RENDER_STYLE.backgroundColor,
    showGrid: DEFAULT_MAZE_RENDER_STYLE.grid.visible,
    gridColor: DEFAULT_MAZE_RENDER_STYLE.grid.color,
    showInnerGrid: false,
    innerGridColor: 0x3a3a3a,
    ...DEFAULT_CUT_LINE_STYLE,
    creases: DEFAULT_CREASE_STYLE,
    glueTabs: DEFAULT_GLUE_TAB_STYLE,
    edgeMarkers: DEFAULT_EDGE_MARKER_STYLE,
    floorColor: DEFAULT_MAZE_RENDER_STYLE.floorColor,
    showFloor: true,
    simulateGaps: false,
    backdropUrl: "",
    backdropFit: "fit",
    wallColor: DEFAULT_MAZE_RENDER_STYLE.wall.color,
    randomWallColorMode: "off",
    randomColorPrototype: DEFAULT_RANDOM_COLOR_PROTOTYPE,
    randomHueMin: DEFAULT_RANDOM_HUE_MIN,
    randomHueMax: DEFAULT_RANDOM_HUE_MAX,
    wallJoin: DEFAULT_MAZE_RENDER_STYLE.wall.join,
    wallThickness: DEFAULT_MAZE_RENDER_STYLE.wall.width,
    oneWayPattern: DEFAULT_MAZE_RENDER_STYLE.oneWay.pattern,
    oneWayColor: DEFAULT_MAZE_RENDER_STYLE.oneWay.color,
    oneWayGapWidth: DEFAULT_MAZE_RENDER_STYLE.oneWay.gapWidth,
    oneWayGeometry: defaultIndicatorGeometry(),
    oneWayJoin: DEFAULT_MAZE_RENDER_STYLE.oneWay.join,
    startMarker: markerSettings(DEFAULT_MAZE_RENDER_STYLE.startMarker, "S"),
    finishMarker: markerSettings(DEFAULT_MAZE_RENDER_STYLE.finishMarker, "F"),
    startOpening: openingSettings(),
    finishOpening: openingSettings(),
    ...DEFAULT_TELEPORT_SETTINGS,
    ...DEFAULT_VERTICAL_SETTINGS,
    ...DEFAULT_VERTICAL_DECORATIVE_SETTINGS,
    splitNodeColors: [...DEFAULT_MAZE_RENDER_STYLE.split.nodeColors],
    splitSpecialShapes: DEFAULT_MAZE_RENDER_STYLE.split.specialShapes,
    ...DEFAULT_SHARED_STYLE_SOURCE,
    floorLabel: DEFAULT_FLOOR_LABEL_SETTINGS,
    ...DEFAULT_VERTICAL_SHARED_STYLE,
    verticalDecorativeLineColor: canvas.vertical.default,
    verticalDecorativeLineWidth: 2,
    verticalDecorativeSize: DEFAULT_VERTICAL_DECORATIVE_SETTINGS.decorativeStairsTwoWay.size,
    verticalDecorativeSizeAdaptation: DEFAULT_VERTICAL_DECORATIVE_SETTINGS.decorativeStairsTwoWay.sizeAdaptation,
    verticalDecorativeArrowSize: DEFAULT_VERTICAL_DECORATIVE_SETTINGS.decorativeStairsArrowSize,
    links: DEFAULT_VECTOR_BY_WALLS_LINKS,
    markerIndex: DEFAULT_MARKER_INDEX_SETTINGS,
    navigation: DEFAULT_NAVIGATION_SETTINGS,
    scenarioNodeEvents: DEFAULT_SCENARIO_NODE_EVENT_SETTINGS,
    scenarioConditions: DEFAULT_SCENARIO_CONDITION_SETTINGS,
    ...DEFAULT_MARKER_LAYOUT,
  } as unknown as Record<string, unknown>,
  DEFAULT_VECTOR_BY_WALLS_LINKS,
  [
    "markerShape", "cornerStyle", "markerSize", "markerSizeAdaptation", "markerFillColor", "markerBorderColor", "markerBorderWidth", "gapWidth", "markerTextMargin", "floorLabelType",
    "floorColor", "scenarioConditions.borderColor", "scenarioConditions.arrowWidth", "scenarioNodeEvents.fillColor", "scenarioNodeEvents.value.textSize", "scenarioNodeEvents.value.textColor",
    "verticalCornerStyle", "verticalShape", "verticalSize", "verticalSizeAdaptation", "verticalBorderWidth", "verticalGapWidth", "verticalFillColor", "verticalBorderColor",
    "verticalArrowColor", "verticalArrowSize", "verticalArrowStyle", "verticalArrowCornerStyle",
    "verticalDecorativeLineColor", "verticalDecorativeLineWidth", "verticalDecorativeSize", "verticalDecorativeSizeAdaptation", "verticalDecorativeArrowSize",
  ],
) as unknown as VectorByWallsSettings;

/** Shared by `VectorByCorridorsSettings` and `projectExport/validate.ts`'s recovery defaults, same
 * extraction rationale as `DEFAULT_TELEPORT_SETTINGS` (GitHub issue #312). `oneWayColor` defaults
 * to the canvas background per the issue's own spec (a break in the corridor stroke, not an
 * indicator drawn on top of it). `oneWayThickness` defaults to half of the settings panel's own
 * max (`TILE_SIZE / 4`), same "half of the panel's own cap" convention
 * `DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS.thickness` uses for the corridor stroke itself. */
export const DEFAULT_ONE_WAY_SETTINGS: OneWaySettingsFields = {
  oneWayColor: canvas.stage.background,
  oneWayCount: 2,
  oneWayThickness: TILE_SIZE / 8,
  oneWayGap: 2,
  oneWayWidth: 0.5,
  oneWayLength: 0.3,
  oneWayJoin: "round",
};

/** Shared with `projectExport/validate.ts`'s recovery defaults, same convention as
 * `DEFAULT_VECTOR_BY_WALLS_SETTINGS`. `thickness` defaults to half of the settings panel's own max
 * (`TILE_SIZE`, GitHub issue #310's follow-up) rather than the fixed `WALL_THICKNESS` "Vector by
 * walls" uses — a corridor's meaningful range scales with the cell size, so its default should too.
 * Same "Shared style" placeholder-then-overwrite convention as `DEFAULT_VECTOR_BY_WALLS_SETTINGS`
 * (`join`/`oneWayJoin`/markers/teleport fields/`splitGapWidth` — see
 * `DEFAULT_VECTOR_BY_CORRIDORS_LINKS`). */
export const DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS: VectorByCorridorsSettings = propagate(
  {
    background: canvas.stage.background,
    showGrid: false,
    gridColor: canvas.grid.line,
    simulateGaps: false,
    backdropUrl: "",
    backdropFit: "fit",
    ...DEFAULT_CUT_LINE_STYLE,
    creases: DEFAULT_CREASE_STYLE,
    glueTabs: glueTabStyleFor(canvas.stage.background, canvas.grid.line),
    edgeMarkers: DEFAULT_EDGE_MARKER_STYLE,
    color: 0x2d2d2d,
    randomCorridorColorMode: "off",
    randomColorPrototype: DEFAULT_RANDOM_COLOR_PROTOTYPE,
    randomHueMin: DEFAULT_RANDOM_HUE_MIN,
    randomHueMax: DEFAULT_RANDOM_HUE_MAX,
    thickness: TILE_SIZE / 2,
    junctionRadius: 4,
    join: "round",
    renderStyle: "contour",
    startMarker: { shape: "circle", cornerStyle: "round", fillColor: canvas.node.start, borderColor: canvas.node.start, borderWidth: 0, gapWidth: 0, size: DEFAULT_MAZE_RENDER_STYLE.startMarker.size, markerEnabled: true, text: "S", textEnabled: false, textFont: DEFAULT_LABEL_FONT, textSize: DEFAULT_MARKER_TEXT_SIZE, textMargin: DEFAULT_TEXT_MARGIN, textColor: 0x2d2d2d },
    finishMarker: { shape: "circle", cornerStyle: "round", fillColor: canvas.node.finish, borderColor: canvas.node.finish, borderWidth: 0, gapWidth: 0, size: DEFAULT_MAZE_RENDER_STYLE.finishMarker.size, markerEnabled: true, text: "F", textEnabled: false, textFont: DEFAULT_LABEL_FONT, textSize: DEFAULT_MARKER_TEXT_SIZE, textMargin: DEFAULT_TEXT_MARGIN, textColor: 0x2d2d2d },
    markerWidenPadding: 4,
    markerWidenShape: "match_marker",
    ...DEFAULT_ONE_WAY_SETTINGS,
    ...DEFAULT_TELEPORT_SETTINGS,
    ...DEFAULT_VERTICAL_SETTINGS,
    splitNodeColors: [],
    splitSpecialShapes: true,
    splitGapWidth: 0,
    splitDiagonalBowAmount: 0.5,
    ...DEFAULT_SHARED_STYLE_SOURCE,
    floorLabel: DEFAULT_FLOOR_LABEL_SETTINGS,
    ...DEFAULT_VERTICAL_SHARED_STYLE,
    links: DEFAULT_VECTOR_BY_CORRIDORS_LINKS,
    markerIndex: DEFAULT_MARKER_INDEX_SETTINGS,
    navigation: DEFAULT_NAVIGATION_SETTINGS,
    scenarioNodeEvents: DEFAULT_SCENARIO_NODE_EVENT_SETTINGS,
    // A door in a corridor is as thick as the one-way indicator was before the door got its own thickness.
    scenarioConditions: { ...DEFAULT_SCENARIO_CONDITION_SETTINGS, doorThickness: DEFAULT_ONE_WAY_SETTINGS.oneWayThickness },
    ...DEFAULT_MARKER_LAYOUT,
  } as unknown as Record<string, unknown>,
  DEFAULT_VECTOR_BY_CORRIDORS_LINKS,
  [
    "thickness", "color", "scenarioConditions.borderColor", "scenarioConditions.arrowWidth", "scenarioNodeEvents.fillColor", "scenarioNodeEvents.value.textSize", "scenarioNodeEvents.value.textColor", "markerShape", "cornerStyle", "markerSize", "markerSizeAdaptation", "markerFillColor", "markerBorderColor", "markerBorderWidth", "gapWidth", "markerTextMargin", "floorLabelType",
    "verticalCornerStyle", "verticalShape", "verticalSize", "verticalSizeAdaptation", "verticalBorderWidth", "verticalGapWidth", "verticalFillColor", "verticalBorderColor",
    "verticalArrowColor", "verticalArrowSize", "verticalArrowStyle", "verticalArrowCornerStyle",
  ],
) as unknown as VectorByCorridorsSettings;

/** Shared with `projectExport/validate.ts`'s recovery defaults, same convention as
 * `DEFAULT_VECTOR_BY_WALLS_SETTINGS`. */
export const DEFAULT_PNG_EXPORT_SETTINGS: PngExportSettings = {
  outputMode: "digital",
  digital: { scale: 4, canvasMode: "margin_cells", marginValue: 1, fixedWidth: 1920, fixedHeight: 1080 },
  print: { density: "print_300", paperSize: "a4", customWidthMm: 210, customHeightMm: 297, orientation: "landscape", marginHMm: 5, marginVMm: 5, sizeMode: "min_side", scale: 1, scaleAutoFit: false, anchor: "center", anchorChosen: false, offsetXMm: 0, offsetYMm: 0, mirror: false },
  cuts: { lines: {} },
};

/** The output mode the Export card opens with: print once the user has set up print (the print settings differ from the
 *  defaults, e.g. the field was fitted to a sheet, or the sheet layout is shown on the field), otherwise the saved mode. */
export function resolveInitialExportMode(
  settings: Pick<PngExportSettings, "outputMode" | "print">,
  showPaperLayout: boolean,
): PngExportOutputMode {
  const defaults = DEFAULT_PNG_EXPORT_SETTINGS.print;
  const printTuned = showPaperLayout || (Object.keys(defaults) as (keyof PrintExportSettings)[]).some((key) => settings.print[key] !== defaults[key]);
  return printTuned ? "print" : settings.outputMode;
}
