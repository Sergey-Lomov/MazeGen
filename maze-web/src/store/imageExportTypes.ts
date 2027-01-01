import type { WaypointOpeningMode } from "../domain/waypointOpeningMode";
import type { MarkerShape, OneWayPattern, VerticalArrowStyle, TeleportGroupOverride, CornerStyle, TeleportConnectorStyle, TeleportCurveDirection, TeleportArrowMode, RandomWallColorMode, RandomCorridorColorMode } from "../domain/renderers/types";
import type { MarkerLayoutMode } from "../domain/selectors/mazeSelectors/markerLayout";
import type { ScenarioPictogram } from "../domain/scenarioPictograms";
import type { ScenarioSignTarget } from "../domain/scenarioSignTargets";
import type { IndexLabelStyle } from "../domain/renderers/indexLabel";
import type { LabelFont } from "../domain/renderers/fontChoice";
import type { FieldConfig } from "../fieldConfig";
import type { ImageFitMode } from "../composition/imageData";
import type { PrintSizeMode } from "../domain/geometry/tessellationUi";
import type { ParamLink, ParamModifier, ColorModifier } from "./parameterLinks";
import type { VectorByWallsParamPath, VectorByCorridorsParamPath } from "./parameterLinksRegistry";

/** Registry id of a maze image-export rendering mode (see `Specs/image-export.md` and
 * `imageExportRegistry.ts`) — one entry per switcher item in the Image Export feature card. */
export type RenderModeId = "vector_by_walls" | "vector_by_corridors";

/** A navigation marker size being dragged in the settings of `mode` (GitHub issue #1140). */
export interface NavigationSizeDraft { mode: RenderModeId; size: number }

/** Visibility policy for the per-field `LinkStatusIcon` (GitHub issue #652 follow-up) — see
 * `ImageExportState.linkIconVisibility`'s own doc comment. */
export type LinkIconVisibility = "always" | "linked" | "never";

/** Where the export panel shows the zone overrides of other contexts under a parameter (GitHub issue #1040): not at all, as rows
 *  always, or as a list a button under the row opens. */
export type ZoneOverrideDisplay = "none" | "always" | "onRequest";

/** Registry id of a maze image-export output format (see `exportFormatRegistry.ts`) — one entry
 * per row in the Image Export feature card's format list, below the render-mode switcher. */
export type ExportFormatId = "png";

export type PngExportOutputMode = "digital" | "print";
export type PngCanvasMode = "edge_to_edge" | "margin_px" | "margin_cells" | "fixed_size";
export type PrintDensity = "screen_96" | "draft_150" | "print_300" | "high_600";
export type PaperSize = "a4" | "a3" | "a5" | "a2" | "a1" | "a0" | "letter" | "legal" | "tabloid" | "custom";
export type PaperOrientation = "portrait" | "landscape";
export type PrintAnchor = "top_left" | "top_center" | "top_right"
  | "center_left" | "center" | "center_right"
  | "bottom_left" | "bottom_center" | "bottom_right"
  | "origin" | "custom";

/** The digital export's quality choices: output pixels per `TILE_SIZE` world unit (shown as x1, x2, x4, x8). */
export const DIGITAL_QUALITIES = [1, 2, 4, 8] as const;
export type DigitalQuality = (typeof DIGITAL_QUALITIES)[number];

export interface DigitalExportSettings {
  /** The quality (one of `DIGITAL_QUALITIES`): a multiplier of `TILE_SIZE`, the same world-space unit as
   * `PrintExportSettings.scale`. Kept as a separate field (not shared) because the two output modes' scale
   * are independent: switching modes must not silently carry one over into the other. In `fixed_size` it only
   * multiplies the raster (the frame, its content and their placement are the same at every quality). */
  scale: DigitalQuality;
  canvasMode: PngCanvasMode;
  /** Px (canvasMode=margin_px) or cells (canvasMode=margin_cells) — same field reused for both,
   * since only one of the two modes is ever active at a time. */
  marginValue: number;
  fixedWidth: number;
  fixedHeight: number;
}

export interface PrintExportSettings {
  density: PrintDensity;
  paperSize: PaperSize;
  /** Used only when paperSize === "custom" — otherwise the standard size overrides it. */
  customWidthMm: number;
  customHeightMm: number;
  orientation: PaperOrientation;
  marginHMm: number;
  marginVMm: number;
  /** What the cell size field of the print calculator and the custom paper layout dialog takes.
   * A tessellation that does not offer it uses its first size mode instead. */
  sizeMode: PrintSizeMode;
  /** Same world-space unit as `DigitalExportSettings.scale` — see its doc-comment. */
  scale: number;
  /** Legacy persisted field retained for project compatibility. New projects always store false;
   * print auto-fit is a one-shot panel action, never a persistent mode. */
  scaleAutoFit: boolean;
  anchor: PrintAnchor;
  /** The user picked a position (the dropdown or panning under the frame). Until then the position follows the auto compositions switch: centred with it on, the original one with it off. Absent reads as not chosen. */
  anchorChosen?: boolean;
  /** Content offset in mm from the margin-inset area's top-left corner — only meaningful (and only
   * ever written) when `anchor === "custom"`, set automatically when the user pans/zooms the maze
   * under the on-canvas print frame (see `ExportFrameOverlay`) instead of picking one of the 9
   * fixed anchor positions. Ignored by `computePrintExportFit` for every other anchor value. */
  offsetXMm: number;
  offsetYMm: number;
  /** Flips the finished sheet horizontally, for the back side of a double-sided print (GitHub issue #1112).
   * Applied to the whole raster, so everything on it (text, glue tabs, cut-transfer copies) is mirrored together. */
  mirror: boolean;
}

/** Physical field-sizing inputs shared by Field Setup's print calculator and the PNG Print
 * settings. `cellSizeMm` is the cell's circumscribed circle diameter, and is
 * converted to `PrintExportSettings.scale` using the current print DPI. */
export interface PrintFieldSizingInput {
  paperSize: PaperSize;
  customWidthMm: number;
  customHeightMm: number;
  orientation: PaperOrientation;
  cellSizeMm: number;
  marginHMm: number;
  marginVMm: number;
  /** The field is sized as the editor shows it with smoothing on, without the cells smoothing
   * removes (GitHub issue #957). */
  smooth?: boolean;
  /** The faces of a box or a polyhedron will be arranged compactly on the sheet (GitHub issue #1122): the size is the largest whose
   *  packed faces fit. Ignored for a shape without faces. */
  autoCompaction?: boolean;
  /** The mode the cell size was entered in, stored as `PrintExportSettings.sizeMode`; absent leaves it unchanged. */
  sizeMode?: PrintSizeMode;
}

/** PNG export settings — two independent output-mode branches (`digital`/`print`), only one
 * active at a time per `outputMode`, but both persisted so switching modes doesn't lose the
 * other's configuration. */
export interface PngExportSettings {
  outputMode: PngExportOutputMode;
  digital: DigitalExportSettings;
  print: PrintExportSettings;
  /** Cut lines of the topology's glues (GitHub issue #859). Export-only: they never touch the maze
   * or the topology. */
  cuts: CutExportSettings;
}

/** How a glue's cut line is set: not at all, from the glue's own geometry, or by the user. */
export type CutMode = "none" | "auto" | "manual";

/** One glue's cut line. `offset` is the line's position as a fraction of the glue's period (`0` is
 * the automatic position, negative is outward); it is read only in `manual` mode. */
export interface CutLineSetting {
  mode: CutMode;
  offset: number;
}

/** How a render mode draws the cut lines of the export (GitHub issue #859): both modes carry these fields. */
export interface CutLineStyleFields {
  /** Draws the cut lines on the image (a fold line for a printed sheet). */
  showCutLines: boolean;
  /** Each cut line takes the colour of its glue; `cutLinesColor` applies when off. */
  cutLinesGlueColor: boolean;
  cutLinesColor: number;
  /** Clips maze artwork at glued face boundaries without clipping ordinary field edges. */
  trimWallsAtFaceBoundaries?: boolean;
}

/** How the export shows topological crease lines (GitHub issue #900): as lines, or as pairs of marks whose tips point at each other. */
export type CreaseDisplayMode = "lines" | "marks";
/** Reusable appearance of a stroked line. */
export type LineStyle = "dashed" | "solid";

/** Crease display on the image (GitHub issue #900, `Specs/image-export.md`, "Crease lines"). Sizes are in display
 * units, so they zoom with the field. */
export interface CreaseExportStyle {
  showCreases: boolean;
  mode: CreaseDisplayMode;
  lineStyle: LineStyle;
  lineWidth: number;
  /** Base width of one mark. */
  markSize: number;
  /** Length of one mark from its base to its tip. */
  markTipLength: number;
  /** Line colour (`"lines"` mode). */
  color: number;
  /** Mark colour (`"marks"` mode). */
  markColor: number;
}

/** Both render modes carry the crease style. */
export interface CreaseStyleFields {
  creases: CreaseExportStyle;
}

/** Glue-tab display on the image (GitHub issue #901, `Specs/image-export.md`, "Glue tabs"). Sizes are in display units,
 * so they zoom with the field. */
export interface GlueTabStyle {
  showTabs: boolean;
  /** Distance from each end of a straight glued stretch to the start of its tab. */
  inset: number;
  /** How far the tab reaches out from the edge. */
  width: number;
  /** On a glue with a broken edge, every second straight stretch gets its tab on side B instead of side A. */
  alternate: boolean;
  /** Linked to the background colour by default. */
  fillColor: number;
  /** Outline colour, linked to the outer grid colour by default. Used while `lineWidth` is above zero. */
  lineColor: number;
  lineStyle: LineStyle;
  /** Outline thickness; zero draws no outline. */
  lineWidth: number;
}

/** Both render modes carry the glue-tab style. */
export interface GlueTabStyleFields {
  glueTabs: GlueTabStyle;
}

/** Which edge alignment markers the export shows (GitHub issue #902). */
export type EdgeMarkerMode = "hidden" | "ambiguous" | "gluings" | "all";

/** The two parameters of a marker's own look. */
export type EdgeMarkerRole = "color" | "shape";

/** One marker's own look (the same model as `TeleportGroupOverride`): a value set here wins; otherwise the marker follows the
 * incoming link of the shared parameter, rebound to the marker, else the shared value itself. `linkBroken` marks a role whose
 * inherited link is cut for this marker. */
export interface EdgeMarkerOverride {
  shape?: MarkerShape;
  color?: number;
  linkBroken?: Partial<Record<EdgeMarkerRole, boolean>>;
}

/** Edge alignment markers on the image (GitHub issue #902, `Specs/image-export.md`, "Edge alignment markers"): marks on
 * matching edges that show how faces connect during assembly. Sizes are in display units, so they zoom with the field. */
export interface EdgeMarkerStyle {
  mode: EdgeMarkerMode;
  /** Diameter of a marker. */
  size: number;
  /** The shape every marker has unless its override says otherwise. */
  shape: MarkerShape;
  /** The colour every marker has unless its override says otherwise. */
  color: number;
  /** Per floor id, then per marker (`EdgeMarker.key`): the keys come from a floor's own geometry, so they only mean something on that floor. */
  overrides: Record<string, Record<string, EdgeMarkerOverride>>;
}

/** The style as one floor sees it: the overrides of that floor alone (what the export, the overlay and the warnings read). */
export interface FloorEdgeMarkerStyle extends Omit<EdgeMarkerStyle, "overrides"> {
  overrides: Record<string, EdgeMarkerOverride>;
}

/** Both render modes carry the edge marker style. */
export interface EdgeMarkerStyleFields {
  edgeMarkers: EdgeMarkerStyle;
}

/** Cut-line export settings (GitHub issue #859, `Specs/image-export.md`, "Cut lines"). */
export interface CutExportSettings {
  /** Per floor, then per glue (group id); a missing entry means no cut. An edit that removes a glue drops its entry. */
  lines: Record<string, Record<number, CutLineSetting>>;
}

/** Teleports section settings (GitHub issue #293, restructured in a follow-up that removed the
 *  standalone `"line"`/`"grouped"` pattern switch; GitHub issue #313 extracted this interface out
 *  of `VectorByWallsSettings` so `VectorByCorridorsSettings` can `extends` the exact same field set
 *  instead of duplicating it — teleports aren't tied to the corridor-vs-wall visual model, so the
 *  settings transfer as-is). `teleportMarker`/`teleportConnector*` ("Edges"/
 *  "Connector" subsections) are always the base look; `teleportConnectorStyle: "none"` draws no
 *  connector line at all. `teleportGroupCustomization` (its own subsection, off by default) layers
 *  a per-group shape/fill-color/border-color override on top wherever an endpoint coordinate
 *  coincides (see `buildTeleportGroups`) — combined with `connectorStyle: "none"` this reproduces
 *  the old standalone `"grouped"` pattern's look. `teleportGroupOverrides` holds those overrides,
 *  keyed by `TeleportGroup.key` (stable across renders, not across a maze regenerate/reload —
 *  entries for groups no longer present are simply never looked up again, not pruned). */
/** Shared label-style half of every badge-like consumer (GitHub issue #701) — start/finish marker
 *  captions, elevator badges and teleport floor badges all configure their text the same way:
 *  color, font, an **absolute** font size in px, a margin (not a fraction of the badge/marker
 *  diameter), and reusable horizontal alignment. Alignment is optional while only floor labels
 *  expose it; consumers that omit it remain centered. `MarkerSettings` carries these optionally
 *  (only start/finish expose them in the UI); the badge settings require the original fields. */
export type TextHorizontalAlignment = "left" | "center" | "right";

export interface TextStyleFields {
  textColor: number;
  /** Family and weight as one choice (GitHub issue #973): the weights on offer depend on the font. */
  textFont: LabelFont;
  /** Horizontal placement inside the configured frame. Omitted consumers remain centered. */
  textAlignment?: TextHorizontalAlignment;
  /** Font size in px. */
  textSize: number;
  /** Margin in px (`TEXT_MARGIN_RANGE`, default `DEFAULT_TEXT_MARGIN`): how far the glyph ink must
   *  stay from the plate edge. Also positions left/right-aligned floor-label text. */
  textMargin: number;
}

/** One decorative-style vertical-connection pictogram's line appearance (GitHub issue #428) — a
 *  stroke-only icon (stairs zigzag or elevator shaft box), no fill/border/gap concept the way
 *  `MarkerSettings` has. `size` is in px (GitHub issue #681), same convention as
 *  `MarkerSettings.size`. */
export interface DecorativeLineStyle extends SizeAdaptationField {
  lineColor: number;
  lineWidth: number;
  size: number;
}

/** Numbering style for `ElevatorBadgeSettings.labelType` (GitHub issue #430) — each badge shows the
 *  reached floor's 1-based display number (`floor index + 1`) formatted per this style. Alias of
 *  the neutral `IndexLabelStyle` (shared with GitHub issue #471's marker index labels). */
export type ElevatorBadgeLabelType = IndexLabelStyle;

/** Placement pattern for the badge ring around an elevator marker (GitHub issue #430). `"left_right"`/
 *  `"right_left"` both lay out **two** single rows, one to the left of the marker and one to the
 *  right (`"top_bottom"`/`"bottom_top"`: one column above, one below); the name's first half is the
 *  *leading* side — the one that fills first (see `ElevatorBadgeSettings.evenDistribution`) and
 *  gets the extra badge on an odd `evenDistribution` split. Each side's own row/column is capped at
 *  `slotsPerRow` badges (`elevatorBadgeLayout.ts`, accounting for `gap` between badges) — there is
 *  no second, farther sub-row: a side whose own floor count exceeds that capacity instead trips the
 *  `elevator_badges_too_many` export warning below (`elevatorBadgesTooMany`), same "flag it instead
 *  of drawing badges that visually break the layout" treatment `elevator_badges_overlap` already
 *  gives real geometric overlap. `"full_circle"` spreads badges around the marker's own circle at
 *  radius `distance` — see `ElevatorBadgeSettings.evenDistribution` for the two ring layouts. */
export type ElevatorBadgePlacement = "full_circle" | "left_right" | "right_left" | "top_bottom" | "bottom_top";

/** Whether elevator badge bodies are individual or joined into one backing per contiguous group. */
export type ElevatorBadgeBacking = "individual" | "shared";

/** "Floor-number badges" (GitHub issue #430) — an independent decorative layer drawn on top of an
 *  `Elevator` marker, regardless of `verticalStyle` (abstract/decorative): one small
 *  badge per floor the elevator's fan actually reaches (`VerticalConnectionMarker.
 *  targetFloorIndices`), each showing that floor's 1-based display number. Applies to every
 *  `Elevator` marker uniformly — there is no per-elevator override, mirroring `elevatorMarker`
 *  itself. `size` is the badge fill's diameter in px (GitHub issue #701; the outer edge adds
 *  `borderWidth`); the font size is the independent absolute `textSize`. `distance` is the badge center's own offset from
 *  the marker center, in px, on top of the marker's own radius (so `distance: 0` sits the badge's
 *  inner edge right at the marker's outer edge, not overlapping it). `gap` is the px space left
 *  between two adjacent badges' own edges (default `1`, never `0` — badges never touch by default)
 *  — used both for spacing along a row/column and, computed *before* any badge position (slot count
 *  first, then positions), for `slotsPerRow`'s own fit calculation, so a badge's own gap is never
 *  encroached on by a wrap/overflow decision made without accounting for it; also spaces badges
 *  along `"full_circle"`'s own ring when `evenDistribution` is off (see below) — otherwise unused
 *  for `"full_circle"`. `gapWidth` is a floor-colored ring drawn around each badge's own border
 *  (same convention as `MarkerSettings.gapWidth`, `0` the default drawing no gap) — purely a visual
 *  separation from whatever the badge sits over (the elevator marker, a wall, another decorative
 *  element), never counted toward `gap`'s own inter-badge spacing, so two adjacent badges' gap rings
 *  can still touch/overlap each other even while each is visually separated from its surroundings
 *  (GitHub issue #430 second follow-up: badges must never cut into *each other* with their own gap,
 *  only into the environment around the pair). `shape` is the badge's own outline (`MarkerShape`,
 *  same shapes `MarkerSettings` offers) — purely visual, no border of its own (badges never draw
 *  one). `cornerStyle` (`CornerStyle`) drives a polygon shape's corner rounding — seeded
 *  from `elevatorMarker.cornerStyle` when badges are first enabled, but its own independent field
 *  from then on (no live link back to the marker's setting, unlike the "Shared style" `ParamLink`
 *  mechanism's tracked-override — this is a one-time seed, not an ongoing follow). `evenDistribution`
 *  (default `true`, GitHub issue #430 follow-up) picks how badges pack: on, a two-sided placement
 *  splits the count in half between its two sides (leading side gets the extra badge on an odd
 *  split) and `"full_circle"` spreads badges evenly around the whole ring; off, a two-sided
 *  placement fills the *leading* side (the name's first half) up to `slotsPerRow` capacity before
 *  spilling any remainder onto the other side (ascending floor order preserved throughout, so it
 *  never round-robins) — unless that still leaves both sides over capacity, in which case it falls
 *  back to the even split (see `splitBadgeCount`'s own doc comment); `"full_circle"` instead lays
 *  badges out one after another `gap` apart (chord distance, like every other placement's `gap`)
 *  centered on the 12-o'clock mark — an odd count centers its middle badge there, an even count
 *  centers the gap between its two middle badges there — unless that contiguous arc would wrap past
 *  a full circle, in which case it too falls back to the even ring. */
export interface ElevatorBadgeSettings extends BadgeSettings {
  enabled: boolean;
  placement: ElevatorBadgePlacement;
  distance: number;
  gap: number;
  evenDistribution: boolean;
  /** Replaces individual badge bodies with a shared backing in every placement. */
  backing?: ElevatorBadgeBacking;
  /** Clockwise degrees from 12 o'clock for the first circular badge. */
  startAngle?: number;
}

/** "Vertical connections" section fields (GitHub issue #347) — `VerticalPassage`/`Elevator` edges
 *  (`Specs/generation.md`'s "Vertical Connections", GitHub issue #337) both draw as a single
 *  point-anchored marker on the edge's `from` node's own cell (never a connector line to another
 *  drawn point — the `to` node lives on a different floor, off this image entirely, see
 *  `selectFloorScopedMaze`). Two independent marker styles, `MarkerSettings`-shaped (same
 *  shape/cornerStyle/fillColor/borderColor/borderWidth/gapWidth/size fields the start/finish
 *  markers use) since both are always drawn as a plain marker shape here, never a connector. Three
 *  independent panel sections/marker settings (GitHub issue #347 follow-up), split by how the
 *  marker actually reads on the map, not just by `EdgeDto.kind`: `twoWayPassageMarker` for a
 *  two-way `VerticalPassage` (`direction` set but `filled: true` — no departure/arrival
 *  distinction), `oneWayPassageMarker` for a one-way `VerticalPassage` (`filled: false` — draws the
 *  same ordinary fill/border as the two-way marker at both ends; GitHub issue #693 replaced the
 *  earlier accent-tinted fill/border redesign with a wall-tick indicator on the direction arrow
 *  itself, see `VerticalConnectionRenderer`), and `elevatorMarker` for every `Elevator` (always
 *  two-way by construction, but visually distinct from
 *  a two-way `VerticalPassage` — its own shape/color, own section). Each has distinct defaults
 *  (shape/color) so all three read apart on the map without the user configuring anything;
 *  `cornerStyle`/`size`/`borderWidth`/`gapWidth` on all three follow "Shared style" (GitHub issue
 *  #322 follow-up) the same way `startMarker`/`finishMarker` do. `verticalStyle` picks one of two
 *  drawing treatments: `"abstract"` (the plain marker shape above — same look every other
 *  live-canvas renderer uses via its own fixed `VerticalConnectionStyle`, matching the issue's own
 *  "cut an opening here" build-marker rationale for a physical two-floor build), or `"decorative"` (a
 *  small stairs illustration instead of the plain marker shape for `VerticalPassage`, meaningful
 *  only when the maze is printed as a set of separate per-floor images the viewer mentally
 *  connects). `Elevator` has no decorative treatment of its
 *  own (no natural "decorative elevator" illustration) and always renders as `elevatorMarker`,
 *  regardless of `verticalStyle`. Every marker draws a direction arrow on top of its own
 *  shape/stairs — `direction` is set for two-way markers too (GitHub issue #337/#347 design
 *  follow-up: a two-way connection still has a real "which floor(s)" to point at), drawn in the
 *  marker's own gap color so it reads as a cutout against the solid `filled: true` circle; a one-way
 *  `VerticalPassage`'s arrow draws solid on both ends and carries its own wall-tick indicator
 *  (GitHub issue #693, see `VerticalConnectionRenderer`). Each
 *  section's own `*ArrowColor`/`*ArrowSize` (the latter a fraction of the marker's own radius, 0-1)
 *  colors/scales that section's own arrow independently.
 *
 *  `"decorative"` (GitHub issue #428) draws a line-based pictogram instead of the plain marker
 *  shape above, for `VerticalPassage` (a stairs zigzag, open polyline — no marker `shape`/fill/gap
 *  concept applies) and `Elevator` (a shaft box with a center doors-split line and two cable
 *  strokes above it) alike — unlike `"decorative"`'s effect on `VerticalConnectionRenderer`'s
 *  *older* single-shared-style draw (`drawStairsIcon`, pre-#428), `Elevator` now gets its own
 *  decorative look too since a line icon reads fine without a literal illustration the way a filled
 *  shape didn't (see the older no-decorative-elevator rationale above, which only ever applied to
 *  the filled-shape treatment). `decorative*` fields are a separate, line-oriented settings surface
 *  (`lineColor`/`lineWidth`/`size`) — deliberately not reusing `MarkerSettings`' fill/border/gap/
 *  shape fields, which have no meaning for an open stroke. Only the stairs pictogram draws a
 *  direction arrow (a dedicated "line parallel to the stairs" primitive, not `OneWayPattern` — an
 *  arrowhead pattern reads as a point indicator, not a direction-of-travel-along-a-line one): a
 *  two-way `VerticalPassage` draws it in `decorativeStairsArrowColor`/`decorativeStairsArrowSize`;
 *  a one-way `VerticalPassage` draws it in `decorativeStairsOneWayArrowColor`/
 *  `decorativeStairsOneWayArrowSize` at both ends, crossed-out at the arrival (`to`) end — a
 *  line-icon analogue of the abstract marker's own wall-tick indicator (GitHub issue #693). The
 *  elevator pictogram never draws an arrow of its own, decorative or not. */
export interface VerticalSettingsFields {
  /** Render elevators spanning exactly two floors with the stairs settings instead. */
  replaceTwoFloorElevatorsWithStairs: boolean;
  twoWayPassageMarker: MarkerSettings;
  oneWayPassageMarker: MarkerSettings;
  elevatorMarker: MarkerSettings;
  twoWayArrowColor: number;
  twoWayArrowSize: number;
  /** Direction-arrow shape (GitHub issue #347 third follow-up) — same three patterns as the
   *  wall one-way indicator (`oneWayPattern`): `"arrow"` (line + arrowhead), `"triangle"`
   *  (filled), `"chevron"` (open `>` stroke). Reuses `drawOneWayArrow`/`drawOneWayTriangle`/
   *  `drawOneWayChevron` (`wallUtils.ts`) directly, plus `"sign"` for compact `+`/`-` markers — the
   *  arrival end's outline look (previously a
   *  bespoke stroked-triangle draw) is now achieved the same way for all three glyph patterns: the same
   *  shape drawn twice, a larger pass in the arrow color underneath, a smaller pass in the gap/
   *  floor color on top, reading as a colored outline without any real stroke-only draw path. */
  twoWayArrowStyle: VerticalArrowStyle;
  /** Corner style for `twoWayArrowStyle` — `"round"`/`"miter"`, same convention as `oneWayJoin`:
   *  drives the filled triangle's own corner rounding, or the chevron/arrow's stroke join. */
  twoWayArrowCornerStyle: CornerStyle;
  oneWayArrowColor: number;
  oneWayArrowSize: number;
  oneWayArrowStyle: VerticalArrowStyle;
  oneWayArrowCornerStyle: CornerStyle;
  elevatorArrowColor: number;
  elevatorArrowSize: number;
  elevatorArrowStyle: VerticalArrowStyle;
  elevatorArrowCornerStyle: CornerStyle;
  /** "Floor-number badges" (GitHub issue #430) — see `ElevatorBadgeSettings`'s own doc comment.
   *  Independent of `verticalStyle` on modes that have one — draws on top of `elevatorMarker`/
   *  `decorativeElevator` alike. */
  elevatorBadges: ElevatorBadgeSettings;
}

/** "Vector by walls"-only extension of `VerticalSettingsFields` (GitHub issue #428) — the
 *  "decorative" pictogram treatment (`verticalStyle: "decorative"`, a stairs zigzag/elevator shaft
 *  icon instead of the plain marker shape). "Vector by corridors" has no decorative treatment of its
 *  own (GitHub issue #348) — every vertical marker there always draws as the plain `MarkerSettings`
 *  shape, so `VectorByCorridorsSettings` extends `VerticalSettingsFields` alone, not this. */
export interface VerticalDecorativeFields {
  verticalStyle: "abstract" | "decorative";
  decorativeStairsTwoWay: DecorativeLineStyle;
  decorativeStairsOneWay: DecorativeLineStyle;
  decorativeElevator: DecorativeLineStyle;
  decorativeStairsArrowColor: number;
  decorativeStairsArrowSize: number;
  /** One-way stairs arrow color, both ends (GitHub issue #428, renamed from `decorativeStairsAccentColor`
   *  in issue #583 to match its actual role — it only ever draws the arrow, not a marker accent)
   *  — one shared color for both ends, no fill/border to split (there's no fill on a line icon to
   *  split, unlike the abstract marker's own former accent field). */
  decorativeStairsOneWayArrowColor: number;
  /** One-way stairs arrow size (GitHub issue #583), independent of `decorativeStairsArrowSize` —
   *  brings the one-way passage in line with the two-way passage's own dedicated Arrow subsection. */
  decorativeStairsOneWayArrowSize: number;
}

/** Cross-floor teleport floor-number badge appearance (GitHub issue #485) — a badge stands in for
 *  a teleport endpoint that lands on another floor (`drawFloorBadge`, see `Specs/floors.md`'s
 *  "Cross-floor teleport badges"). `shape`, `labelType`, `size`, `fillColor`, `borderColor`,
 *  `textColor`, `textFont` and `textSize` (px) are all configurable (GitHub issue #503
 *  follow-up made the fill/border independent — they previously always followed the connector
 *  color; GitHub issue #701 unified the text style with the other badges). */
export type TeleportFloorBadgeSettings = BadgeSettings & SizeAdaptationField;

export interface TeleportSettingsFields {
  /** User-authored connector polylines, keyed by their unordered teleport-node pair. */
  manualTeleportConnectorPaths?: Record<string, import("../domain/renderers/teleportConnectorManual").ManualTeleportConnectorPath>;
  /** Teleport edge marker appearance (GitHub issue #701) — the same shape as the start/finish
   *  markers instead of the former flat `teleportLine*`/`teleportEdge*` fields. `gapWidth` is the
   *  floor-colored gap ring around the border (GitHub issue #302), same convention as the waypoint
   *  marker's gap — `0` draws no gap. See `TeleportLineStyle.edgeGapWidth`'s own doc comment
   *  (`domain/renderers/types.ts`) for the per-group draw-order rule this relies on. Text fields are
   *  never set here yet (no caption UI for the teleport edge marker). */
  teleportMarker: MarkerSettings;
  /** The connector line's own color/width — GitHub issue #293 follow-up renamed from
   *  `teleportConnection*` ("connector" is the settings panel's own term for it). */
  teleportConnectorColor: number;
  teleportConnectorWidth: number;
  /** Corner join for an angled connector. Linked to the shared corner style by default. */
  teleportConnectorCornerStyle?: CornerStyle;
  /** `"none"` (no connector), `"straight"` (direct center-to-center) or `"orthogonal"`
   *  (single-bend, axis-aligned, with a local collision offset — see `teleportConnectorRouting.ts`). */
  teleportConnectorStyle: TeleportConnectorStyle;
  /** Direction a `"curved"` connector bows, relative to the field origin. */
  teleportCurveDirection?: TeleportCurveDirection;
  /** Curved connector control-point offset, from 0 (straight) through 1. */
  teleportCurveStrength?: number;
  /** "Avoid field exit" toggle (GitHub issue #300, `"orthogonal"` connectors only) — off by default.
   *  When on, a candidate leaving the maze field's own cell footprint gets a top-priority penalty
   *  outranking every other routing weight (see `FIELD_EXIT_WEIGHT` in `teleportConnectorRouter.ts`),
   *  so a connector prefers any in-field detour over stepping outside the field. */
  teleportAvoidFieldExit: boolean;
  /** "Route through seams" toggle (GitHub issue #873) — whether a connector crossing a topological
   *  seam is drawn seam-aware. Shown only while some floor has a seam; off when absent. */
  teleportThroughSeams?: boolean;
  /** How a one-way connector draws its direction arrow(s) — see `TeleportArrowMode`. */
  teleportArrowMode: TeleportArrowMode;
  /** Tile-width period between arrows in `"periodic"` mode — unused (and hidden in the settings
   *  panel) otherwise. */
  teleportArrowPeriod: number;
  teleportArrowSize: number;
  /** Floor-colored gap drawn around the whole connector line (GitHub issue #302 follow-up rename
   *  from `teleportConnectorBorderWidth` — not a border around the connector's own fill, it's a
   *  visual separation gap from anything the connector crosses). `0` (the default) draws no gap,
   *  replacing a separate on/off toggle (GitHub issue #293 follow-up: "if it's not needed, just set
   *  it to zero"). */
  teleportConnectorGapWidth: number;
  /** Cross-floor teleport floor-number badge appearance (GitHub issue #485) — see
   *  `TeleportFloorBadgeSettings`. The settings subsection is hidden entirely when the project has
   *  no cross-floor teleport. */
  teleportFloorBadge: TeleportFloorBadgeSettings;
  /** Teleport merge mode (GitHub issue #868). On (default): teleports whose endpoints land on the
   *  same cell share one marker and one group. Off: every teleport draws its own marker (laid out by
   *  the marker positioning layer) and forms its own group. */
  teleportMergeMode: boolean;
  /** Off by default — see this interface's own doc comment above. */
  teleportGroupCustomization: boolean;
  teleportGroupOverrides: Record<string, TeleportGroupOverride>;
}

/** The shared marker look (GitHub issue #701) — shape, corner style, fill/border colors, border and
 *  gap widths and size. Reused by every marker-like consumer: start/finish markers
 *  (`MarkerSettings`), the vertical-connection markers, the teleport edge marker and — through
 *  `BadgeSettings` — the elevator and teleport floor-number badges. */
export interface MarkerAppearance {
  shape: MarkerShape;
  /** Sharp vs. round corners (GitHub issue #302 follow-up) — only affects the four
   *  regular-polygon `MarkerShape`s. */
  cornerStyle: CornerStyle;
  fillColor: number;
  borderColor: number;
  borderWidth: number;
  /** Floor-colored gap drawn around the border (GitHub issue #302 follow-up) — `0` (the default)
   *  draws no gap, same convention as `teleportConnectorGapWidth`. Color always mirrors
   *  `VectorByWallsSettings.floorColor`, not independently settable. */
  gapWidth: number;
  /** Marker diameter in px (GitHub issue #681 — previously a fraction of the tile size). */
  size: number;
}

/** Marker size adaptation (GitHub issue #819) — a marker's fill radius is scaled by
 *  `(cellArea / meanCellArea) ^ (sizeAdaptation / 2)` of the cell it sits in; border, gap and stroke
 *  widths stay as configured. Every marker kind carries its own value, so two markers in one cell
 *  may be drawn at different sizes. Fraction in [0, 1]: `0` (the default) keeps the configured size,
 *  `1` makes the marker's area proportional to its cell's. The panel shows it as a percentage and
 *  only offers it when the field's cell areas differ noticeably. */
export interface SizeAdaptationField {
  sizeAdaptation: number;
}

/** One start/finish marker's appearance (GitHub issue #296) — the shared `MarkerAppearance` plus an
 *  optional free-text caption. `borderWidth: 0` (the default) draws no border, so there is no
 *  separate show-border toggle. */
export interface MarkerSettings extends MarkerAppearance, SizeAdaptationField, Partial<TextStyleFields> {
  /** "Show marker" toggle (GitHub issue #963) — independent of the caption's own `textEnabled`, so
   *  the caption can be shown without the marker and vice versa. `undefined`/`true` draws the marker
   *  (matches pre-toggle behavior); `false` draws none (size, border and gap count as `0` in every
   *  consumer, see `withMarkerVisibility`). Only start/finish markers offer it in the UI. */
  markerEnabled?: boolean;
  /** Custom badge label (GitHub issue #697), e.g. a start/finish marker's "S"/"F". Empty/omitted
   *  draws no label. Currently restricted to a single glyph — UI input truncates to the first
   *  one and restricts to the baked MSDF charset (`tools/msdf/generate.mjs`), uppercased — but the
   *  field itself is not conceptually limited to one glyph. Optional since only
   *  `VectorByWallsSettings`/`VectorByCorridorsSettings`'s own `startMarker`/`finishMarker` offer
   *  this in the UI so far — the other `MarkerSettings` users simply never set it. */
  text?: string;
  /** "Show text" toggle (GitHub issue #697 follow-up) — lets `text` survive being hidden instead of
   *  clearing it, so re-enabling restores the same text. `undefined`/`true` draws the badge
   *  (matches pre-toggle behavior); `false` suppresses it. */
  textEnabled?: boolean;
  // `textColor`/`textFont`/`textSize` come from `TextStyleFields` (all optional here).
  // Unset: `textColor` falls back to `gapColor`, `textFont` to `DEFAULT_LABEL_FONT`,
  // size to `DEFAULT_MARKER_TEXT_SIZE`.
}

/** Own size parameters of each direction indicator pattern (GitHub issue #993), in px — shared by the
 *  one-ways section and the waypoint openings' pointer. Every pattern keeps its own set, so switching
 *  the pattern never reinterprets another pattern's value: the triangle needs one `size`; the chevron a
 *  `size` (wingspan scale) and line `thickness`; the arrow its tail-to-tip `length`, `headWidth` across
 *  the direction and line `thickness`. */
export interface DirectionIndicatorGeometry {
  triangle: { size: number };
  chevron: { size: number; thickness: number };
  arrow: { length: number; headWidth: number; thickness: number };
}

/** Dotted path of one `DirectionIndicatorGeometry` parameter inside it (`"arrow.headWidth"`). */
export type DirectionIndicatorLeaf = { [P in keyof DirectionIndicatorGeometry]: `${P}.${keyof DirectionIndicatorGeometry[P] & string}` }[keyof DirectionIndicatorGeometry];

/** A partial update of `DirectionIndicatorGeometry`: any subset of any pattern's parameters. */
export type DirectionIndicatorGeometryPatch = { [P in keyof DirectionIndicatorGeometry]?: Partial<DirectionIndicatorGeometry[P]> };

/** A partial update of `WaypointOpeningSettings` whose `geometry` is itself partial per parameter. */
export type WaypointOpeningPatch = Omit<Partial<WaypointOpeningSettings>, "geometry"> & { geometry?: DirectionIndicatorGeometryPatch };

/** The indicator drawing metrics of `pattern`, as the draw style reads them. Parameters the pattern
 *  has no use for take the fallback of the given `unused` set, which the draw function ignores. */
export function resolveIndicatorMetrics(
  pattern: OneWayPattern,
  geometry: DirectionIndicatorGeometry,
  unused: { thickness: number; headWidth: number },
): { size: number; thickness: number; headWidth: number } {
  switch (pattern) {
    case "triangle":
      return { size: geometry.triangle.size, thickness: unused.thickness, headWidth: unused.headWidth };
    case "chevron":
      return { size: geometry.chevron.size, thickness: geometry.chevron.thickness, headWidth: unused.headWidth };
    case "arrow":
      return { size: geometry.arrow.length, thickness: geometry.arrow.thickness, headWidth: geometry.arrow.headWidth };
  }
}

/** One start/finish "External passage" (GitHub issue #330): the endpoint's cell is shown as an entrance/exit
 *  through the field's outer wall — the chosen outer wall segment may be left out, and a pointer marks
 *  the way in (start: pointing into the cell) or out (finish: pointing out of it), per `mode`. "Vector by walls"
 *  only (corridor mode has no outer walls). The pointer has its own pattern, color, size, line thickness
 *  corner style and gap width (same types as the One-ways section's, so they can be linked); the gap color and
 *  cap still come from the One-ways section. */
export interface WaypointOpeningSettings {
  /** `"none"` by default; `"none"` keeps the endpoint drawn exactly as before. */
  mode: WaypointOpeningMode;
  /** Face (side) of the endpoint's cell the passage is made in — a key of the cell's neighbour
   *  offsets (`getCellNeighborOffsets`). Meaningful only while that face is an outer wall of the
   *  current floor; `undefined` and a face that is not outer both use the cell's first outer face. */
  face?: number;
  pattern: OneWayPattern;
  color: number;
  /** Own parameters of every pattern, same shape and units as `VectorByWallsSettings.oneWayGeometry`. */
  geometry: DirectionIndicatorGeometry;
  /** Width of the floor-colored gap ring around the pointer, same unit as `oneWayGapWidth`. */
  gapWidth: number;
  /** Corner style of the arrow's tip (and the triangle's corners), same as `oneWayJoin`. */
  join: CornerStyle;
}

/** A marker with a computed index label instead of a free-text caption (GitHub issue #701) — the
 *  shared base of the elevator floor-number badges and the cross-floor teleport floor badges: the
 *  `MarkerAppearance` look plus the required `TextStyleFields` and a `labelType` numbering style
 *  (the badge displays the target floor's 1-based number, formatted per `labelType`). */
export interface BadgeSettings extends MarkerAppearance, TextStyleFields {
  labelType: IndexLabelStyle;
}

export const TEXT_PLATE_SHAPES = ["none", "rectangle", "parallelogram", "capsule"] as const;
export type TextPlateShape = (typeof TEXT_PLATE_SHAPES)[number];
/** The backplate of a text: its shape and size, rounded corners (`cornerRadius`, not used by a capsule, which is rounded by half
 *  its height), the parallelogram's slant (`skew`, degrees), the gap ring between plate and surface, the border and the
 *  colors. Shared by the floor label and the composition text element (`drawTextPlate`); the text's own margin inside it is
 *  `TextStyleFields.textMargin`. */
export interface TextPlateStyle {
  backgroundShape: TextPlateShape;
  width: number;
  height: number;
  cornerRadius: number;
  skew: number;
  gap: number;
  borderWidth: number;
  fillColor: number;
  borderColor: number;
}
export type FloorLabelBackgroundShape = TextPlateShape;
export type FloorLabelMode = "index" | "title";

/** The nine placements of a box inside a rectangle (floor label inside the floor, event value/repeat labels
 *  inside their marker). */
export const ANCHOR_POSITIONS = [
  "top_left", "top_center", "top_right",
  "center_left", "center", "center_right",
  "bottom_left", "bottom_center", "bottom_right",
] as const satisfies readonly Exclude<PrintAnchor, "custom" | "origin">[];

export type AnchorPosition = (typeof ANCHOR_POSITIONS)[number];

/** Per-floor label placement. Missing entries use the backward-compatible centered anchor. */
export type FloorLabelPosition =
  | { mode: "anchored"; anchor: AnchorPosition }
  | { mode: "cell"; cell: [number, number] }
  | { mode: "free"; x: number; y: number };

/** Label overlaid on the active floor for multi-floor mazes. */
export interface FloorLabelSettings extends TextStyleFields, TextPlateStyle {
  textAlignment: TextHorizontalAlignment;
  enabled: boolean;
  labelMode: FloorLabelMode;
  prefix: string;
  labelType: IndexLabelStyle;
  /** Placement is keyed by stable floor id, so floor reorder and rename preserve it. */
  positionsByFloorId: Record<string, FloorLabelPosition>;
}

/** Transient canvas-drag session. The snapshot lets Escape restore the activation position. */
export interface FloorLabelDragState {
  renderMode: RenderModeId;
  floorId: string;
  initialPosition: Extract<FloorLabelPosition, { mode: "cell" | "free" }>;
}

/** Groups the four "Shared style" source values (GitHub issue #322, generalized by #643) — each is
 *  an ordinary linkable parameter in `VECTOR_BY_WALLS_PARAM_REGISTRY`/`VECTOR_BY_CORRIDORS_PARAM_
 *  REGISTRY` with no incoming link, driving whichever dependent fields `links` currently routes to
 *  it. Nothing structurally marks these four as "sources" — see `parameterLinks.ts`'s own doc
 *  comment. */
export interface SharedStyleSourceFields {
  /** Source font (family and weight) for every linked canvas-label style. */
  labelFont?: LabelFont;
  /** GitHub issue #701: the "Markers" sub-section of "Shared style" carries every property all
   *  markers share — shape, corner style, size, fill/border color, border width, gap width. The
   *  shape and color sources only drive their (disabled-by-default) links. */
  markerShape: MarkerShape;
  cornerStyle: CornerStyle;
  markerSize: number;
  markerSizeAdaptation: number;
  markerFillColor: number;
  markerBorderColor: number;
  markerBorderWidth: number;
  gapWidth: number;
  markerTextMargin: number;
  /** Shared floor-number format for floor, elevator and teleport labels. */
  floorLabelType: IndexLabelStyle;
}

/** "Shared style" source values for the "Vertical connections" section (GitHub issue #668) — same
 *  no-incoming-link source convention as `SharedStyleSourceFields`, scoped to the three vertical-
 *  connection marker groups (`twoWayPassageMarker`/`oneWayPassageMarker`/`elevatorMarker`) instead
 *  of the whole panel, since those three groups' own fields overlap far more with each other than
 *  with `startMarker`/`finishMarker`/teleport fields. Every link to these sources starts disabled
 *  (`parameterLinksDefaults.ts`), same as the panel-level "Shared style" links into this section's
 *  own fields — the three markers' defaults are pinned to `GenerationRenderer`'s fixed look, not
 *  this group. */
export interface VerticalSharedStyleFields {
  verticalCornerStyle: CornerStyle;
  verticalShape: MarkerShape;
  verticalSize: number;
  verticalSizeAdaptation: number;
  verticalBorderWidth: number;
  verticalGapWidth: number;
  verticalFillColor: number;
  verticalBorderColor: number;
  verticalArrowColor: number;
  verticalArrowSize: number;
  verticalArrowStyle: VerticalArrowStyle;
  verticalArrowCornerStyle: CornerStyle;
}

/** "Marker indices" settings (GitHub issue #471) — an independent decorative layer, drawn only in
 *  the two vector export modes, that links the two endpoints of every cross-floor connection
 *  (stairs / elevator / teleport) with a shared numeric index so the player can match entrance and
 *  exit across per-floor images. The index is drawn on a rectangular framed plate placed flush
 *  under the connection's own marker. Separate mechanism from the elevator floor-number badges
 *  (#430/#478) and the cross-floor teleport badges (#480), and not wired to "Shared style".
 *
 *  A connection's identity is direction-independent: a teleport / vertical passage is identified by
 *  its unordered endpoint node pair, an elevator by its connected component of `elevator` edges (an
 *  elevator fan spanning 3+ floors gets one index for the whole elevator). The `coverage` field
 *  filters which connection kinds are numbered at all — a disabled kind takes no index and the
 *  numbering closes up over what remains. The surviving connections are numbered `1..N` by a
 *  canonical order (endpoint `node.level`, then `nodeId`), stable under any input reordering.
 *
 *  `width` / `height` / `offset` / `cornerRadius` / `textSize` are all in px (GitHub issue #681 —
 *  previously a fraction of `TILE_SIZE`), same as `borderWidth` and `gap`. The plate is a fixed
 *  `width` x `height` rectangle that does not depend on the text (GitHub issue #725); a label that
 *  does not fit raises the `marker_index_text_overflow` export warning, and the font size has an
 *  "Auto-fit" button like every other text. */
export interface MarkerIndexSettings extends TextStyleFields {
  /** Off by default. */
  enabled: boolean;
  /** Arabic numerals / Roman numerals / letters — same three styles as `ElevatorBadgeLabelType`.
   *  Roman tends to stay legible at small font sizes. */
  labelStyle: IndexLabelStyle;
  /** Plate height in px, `MARKER_INDEX_MIN_HEIGHT` and up. */
  height: number;
  /** Distance the plate's *center* sits below the marker's own outer edge. `0` places the plate
   *  center exactly on the marker's bottom edge; the plate's own gap ring is drawn under the
   *  marker (draw order: plate gap, marker, plate body) so it never occludes the marker. */
  offset: number;
  /** Plate corner rounding radius (`0` = sharp corners). */
  cornerRadius: number;
  /** Fixed plate width in px (`MARKER_INDEX_WIDTH_RANGE`), independent of the label text. */
  width: number;
  /** Floor-colored gap ring drawn around the plate, in whole pixels (`0` = none) — same convention
   *  and unit as every other marker's gap ring, and a member of "Shared style"'s `gapWidth` group.
   *  Drawn *below* the connection marker so the plate never eats into it. */
  gap: number;
  fillColor: number;
  /** Plate border color. Ignored when `borderColorFromMarker` is on. */
  borderColor: number;
  /** When on (the default), the plate border takes its color from the connection marker it hangs
   *  off: that marker's own border color if the marker has a border (`borderWidth > 0`), else the
   *  marker's fill color. Disables the `borderColor` setting in the panel. */
  borderColorFromMarker: boolean;
  /** When on, the plate border thickness follows the connection marker and the own thickness
   *  setting is disabled in the panel. */
  borderWidthFromMarker: boolean;
  /** Whole pixels. `0` draws no border when `borderWidthFromMarker` is off. */
  borderWidth: number;
  /** "Coverage" sub-section — which connection kinds get an index plate. A `teleport` link counts
   *  as `singleFloorTeleport` when both endpoints share a `node.level`, `crossFloorTeleport`
   *  otherwise. Defaults: `singleFloorTeleport` off, the other three on (an index is chiefly
   *  useful when entrance and exit land on different floors). */
  coverage: MarkerIndexCoverage;
}

/** See `MarkerIndexSettings.coverage`. */
export interface MarkerIndexCoverage {
  singleFloorTeleport: boolean;
  crossFloorTeleport: boolean;
  verticalPassage: boolean;
  elevator: boolean;
}

/** `"none"`: no navigation markers. `"node"`: a label on every node of the navigation graph. `"edge"`: a label on every side of a fork
 *  (a navigation-graph edge with a fork at an end), so a route can be written down as a sequence of sides. */
export type NavigationMode = "none" | "node" | "edge";
/** `"continuous"`: every displayed node has its own index. `"minimal"`: only the neighbors of a node differ, indices repeat elsewhere. */
export type NavigationIndexing = "continuous" | "minimal";
/** Which navigation nodes get a label: all of them, or the forks (three or more neighbors) only. */
export type NavigationCoverage = "all" | "forks";
/** `"center"`: on the cell center. `"offset"`: shifted up or down toward the side with more free room. `"adaptive"`: the center, the offset where the node hosts a marker. */
export type NavigationPositioning = "center" | "offset" | "adaptive";
/** `"decimal"`/`"hex"`/`"alpha"`: a number or letters on a plate. `"color"`/`"symbol"` (minimal indexing only): one shape in different colors / different shapes in one color. */
export type NavigationMarking = "decimal" | "hex" | "alpha" | "color" | "symbol";
/** Where the colors of the color marking come from: `"auto"` the fixed automatic sequence, `"manual"` the user's own pick per
 *  index (`NavigationSettings.manualColors`, GitHub issue #1139). */
export type NavigationPaletteMode = "auto" | "manual";
/** Where the shapes of the symbol marking come from: `"auto"` the fixed automatic sequence, `"manual"` the user's own pick per
 *  index (`NavigationSettings.manualShapes`, GitHub issue #1139). A parameter of its own, not a second name of the palette. */
export type NavigationShapeLayout = "auto" | "manual";

/** "Navigation" settings (GitHub issue #1137) — labels on the nodes of the navigation graph, drawn only in the two vector
 *  export modes. See `Specs/navigation-markers.md`. Geometric fields are px, like `MarkerIndexSettings`.
 *
 *  Text markings (`decimal`/`hex`/`alpha`) draw `textFont`/`textSize`/`textMargin`/`textColor` on the `TextPlateStyle` plate
 *  (shape, size, gap ring, border, fill; the gap ring draws above the markers). Color marking draws `shape` in a palette color
 *  without a border; symbol marking draws a different shape per index in `symbolColor`, bordered with `borderWidth`/`borderColor`;
 *  both are `size` px wide and keep the plate's `gap`. */
export interface NavigationSettings extends TextStyleFields, TextPlateStyle {
  /** `"none"` by default. */
  mode: NavigationMode;
  indexing: NavigationIndexing;
  coverage: NavigationCoverage;
  positioning: NavigationPositioning;
  marking: NavigationMarking;
  /** Node mode: vertical shift (px, positive down, may be negative; the slider offers -20..20) of the label from the node's center for
   *  `offset`/`adaptive` positioning. The only shift: nothing is derived from the markers. */
  nodeOffset: number;
  /** Edge mode: shift (px, may be negative; the slider offers -20..20) of a label along the cell edge its side crosses (down for a horizontal
   *  edge, right for a vertical one) for `offset`/`adaptive` positioning. */
  edgeOffset: number;
  /** Edge mode: leave the hops of a marker that is the only one in its cell unlabelled (a single teleport, elevator or vertical passage needs no navigation). On by default; a node hosting several markers is always labelled. */
  ignoreUniqueMarkers: boolean;
  /** Shape of the color marking (it has no border: every shape carries its own color). */
  shape: MarkerShape;
  /** Width of a color or symbol marking. */
  size: number;
  /** Color of the symbol marking. */
  symbolColor: number;
  /** Color and symbol marking: how the corners of the shapes look (`"round"` rounds every corner of a polygon; a circle has none). "Shared style"-linked. */
  cornerStyle: CornerStyle;
  /** Color marking: `"auto"` takes the colors from the fixed sequence, `"manual"` from `manualColors` (GitHub issue #1139). */
  paletteMode: NavigationPaletteMode;
  /** Symbol marking: `"auto"` takes the shapes from the fixed sequence, `"manual"` from `manualShapes` (GitHub issue #1139). */
  shapeLayout: NavigationShapeLayout;
  /** Manual color marking: the color of index `i`. An index past the end (or a project saved before the setting) keeps its automatic color. */
  manualColors: number[];
  /** Manual symbol marking: the shape of index `i`. An index past the end keeps its automatic shape. */
  manualShapes: MarkerShape[];
}

/** The look of one scenario variable's event marker (GitHub issue #1157): the shared `MarkerAppearance` plus a pictogram
 *  drawn inside. `fillColor`, `borderColor` and `pictogramColor` are ignored while `ScenarioValueSettings.signColored` names them. */
export interface ScenarioMarkerStyle extends MarkerAppearance, SizeAdaptationField {
  /** Off: the marker body (fill, border, gap ring) is not drawn; the pictogram and the labels still are, positioned as if it were. */
  showBody: boolean;
  /** `"none"` (the default) draws no pictogram. */
  pictogram: ScenarioPictogram;
  /** The pictogram is filled with `pictogramColor` as well as stroked in it. */
  pictogramFilled: boolean;
  /** Line width of the stroked pictogram, in the icon's own 24-unit grid (so it scales with `pictogramSize`); used while the pictogram is not filled. */
  pictogramStrokeWidth: number;
  pictogramColor: number;
  /** Pictogram width in px. */
  pictogramSize: number;
}

/** The value-change label of an event marker: the delta. The sign of a change is shown in the text (`signInText`) and/or as the color of
 *  the elements in `signColored`. Common to every variable. */
export interface ScenarioValueSettings extends TextStyleFields, TextPlateStyle {
  /** Draw the value label (the colors the sign takes over are separate). */
  enabled: boolean;
  /** The plate is as wide as the shown text needs (never narrower than it is high) instead of `width`. */
  autoWidth: boolean;
  /** Where the label sits inside the marker. */
  position: AnchorPosition;
  /** "Sign in text": the value text starts with "+" or "-". */
  signInText: boolean;
  /** The colors that are the sign's instead of their own: `positiveColor` for a positive change, `negativeColor` for a negative one. A list of targets,
   *  deliberately not linkable (opt-out confirmed by the user, GitHub issue #1157; see `NOT_LINKABLE` in the link schema test): which elements the sign
   *  colors is a per-project choice, and the rows it hides follow it. Unaffected by `hidePlus`. */
  signColored: ScenarioSignTarget[];
  positiveColor: number;
  negativeColor: number;
  /** Write no "+" in the text: a positive change shows its value alone, a negative one keeps its "-". */
  hidePlus: boolean;
  /** Write no value of an event that changes the variable by 1 (the sign aside). */
  hideOne: boolean;
}

/** The repeatability label of an event marker: the infinity symbol, drawn for an event applied on every visit. Common to every variable. */
export interface ScenarioRepeatSettings extends TextStyleFields, TextPlateStyle {
  enabled: boolean;
  /** The plate is as wide as the symbol needs (never narrower than it is high) instead of `width`. */
  autoWidth: boolean;
  position: AnchorPosition;
}

/** How the side length shrinks an event drawn on a passage side: not at all, the marker alone (its text and plates keep their size), or every element. */
export const SCENARIO_PASSAGE_SCALINGS = ["none", "marker", "all"] as const;
export type ScenarioPassageScaling = (typeof SCENARIO_PASSAGE_SCALINGS)[number];
/** When an event on a passage is moved off the side into a nearby free cell with a pointer line (a callout). */
export const SCENARIO_CALLOUT_MODES = ["always", "when_needed", "never"] as const;
export type ScenarioCalloutMode = (typeof SCENARIO_CALLOUT_MODES)[number];
/** The callout line takes the color of the marker (adaptive) or always its own. */
export const SCENARIO_CALLOUT_COLOR_MODES = ["adaptive", "constant"] as const;
export type ScenarioCalloutColorMode = (typeof SCENARIO_CALLOUT_COLOR_MODES)[number];

/** "Scenario" > "Events" > "On passages" (GitHub issue #1159): how the events of a passage adapt to a side. See `Specs/scenario-passage-events.md`. */
export interface ScenarioPassageEventSettings {
  scaling: ScenarioPassageScaling;
  calloutMode: ScenarioCalloutMode;
  /** The farthest ring of neighbor cells (1 = a cell next to the passage's cells) a callout marker may sit in. */
  maxCalloutLength: number;
  lineWidth: number;
  /** The end of the line at the side: `round` or `miter` (pointed). Follows the common corner style until set. */
  cornerStyle: CornerStyle;
  colorMode: ScenarioCalloutColorMode;
  /** The line color of the constant mode, and the fallback of the adaptive one. */
  lineColor: number;
}

/** A `patchVectorByWallsScenarioNodeEvents` patch: any marker-group field, any field of the value / repeatability labels, and the whole
 *  `variableOverrides` record (replaced, not merged). */
export type ScenarioNodeEventsPatch = Partial<ScenarioMarkerStyle> & {
  value?: Partial<ScenarioValueSettings>;
  repeat?: Partial<ScenarioRepeatSettings>;
  passage?: Partial<ScenarioPassageEventSettings>;
  variableOverrides?: ScenarioNodeEventSettings["variableOverrides"];
  syncVariableIcons?: boolean;
};

/** The look of a label (value or repeatability) a variable can override (GitHub issue #1157): its position, text style and backplate. What decides whether and what
 *  the label says (`enabled`, the sign in the text, the single sign/value hiding, the sign colors) is common to every variable. */
export type ScenarioLabelStyle = Omit<TextStyleFields, "textAlignment"> & TextPlateStyle & {
  autoWidth: boolean;
  position: AnchorPosition;
};

/** What one variable overrides of the common settings (GitHub issue #1157): any field of the marker group but `gapWidth` (the gap ring is common to all
 *  variables) and of the look of the two labels. A field is overridden while it is present: a row of the variable's "Overrides" block. `signColored` decides per
 *  color whether the sign colors it for this variable: `true` by the sign, `false` the variable's own color (even where the common list has it by sign); an
 *  absent key follows `ScenarioValueSettings.signColored`. */
export type ScenarioVariableOverride = Partial<Omit<ScenarioMarkerStyle, "gapWidth">> & {
  value?: Partial<ScenarioLabelStyle>;
  repeat?: Partial<ScenarioLabelStyle>;
  signColored?: Partial<Record<ScenarioSignTarget, boolean>>;
};

/** "Scenario" > "Events" (GitHub issue #1157): markers of the events the maze's nodes apply to the scenario variables,
 *  drawn only by Vector by walls. The marker group (`ScenarioMarkerStyle`) is the common one; `variableOverrides` holds the
 *  per-variable overrides of its fields, keyed by variable id, an unset field following the common group. See `Specs/scenario-node-events.md`. */
export interface ScenarioNodeEventSettings extends ScenarioMarkerStyle {
  value: ScenarioValueSettings;
  repeat: ScenarioRepeatSettings;
  passage: ScenarioPassageEventSettings;
  variableOverrides: Record<string, ScenarioVariableOverride>;
  /** While on, the marker symbol override of every scenario variable is kept equal to the variable's icon, new variables included (GitHub issue #1177).
   *  The editor canvases always show the variables' icons. Changing an icon override by hand turns it off. */
  syncVariableIcons: boolean;
}

/** How the icon of a variable in a passage condition is colored: its own pictogram color (the per-variable override included) or the text color. */
/** "constant": everything in the text color; "icons": each comparison in its variable's icon color (AND / OR in the text color); "combined": the text in the text color, each icon in its own. */
export const SCENARIO_CONDITION_COLOR_MODES = ["constant", "icons", "combined"] as const;
export type ScenarioConditionColorMode = (typeof SCENARIO_CONDITION_COLOR_MODES)[number];

/** How a door is drawn on its wall: "lock" a padlock on the wall, "gap" the wall broken by an opening, "swing" the same opening with the leaf standing open, "tick" a bar across the wall. */
export const SCENARIO_DOOR_STYLES = ["lock", "gap", "swing", "tick"] as const;
export type ScenarioDoorStyle = (typeof SCENARIO_DOOR_STYLES)[number];

/** "Scenario" > "Passage conditions" (GitHub issue #1173): the plate drawn across a wall that stands for a passage's condition, drawn only by Vector
 *  by walls. Global only. See `Specs/scenario-passage-conditions.md`. */
export type ScenarioConditionSettings = Omit<TextStyleFields, "textAlignment"> & TextPlateStyle & {
  /** The plate is as wide as the condition needs (never narrower than it is high) instead of `width`. */
  autoWidth: boolean;
  colorMode: ScenarioConditionColorMode;
  /** A complex condition wraps: each part of the top-level AND / OR goes on its own line. Off: one line. */
  wrap: boolean;
  /** Write "AND" / "OR" in upper case (else "and" / "or"). */
  upperCase: boolean;
  /** "Doors": a condition that checks one variable to be above 0 is drawn as a door in the variable's color instead of text. */
  doors: boolean;
  /** The door's symbol, a plain row (no link type for a new enum, see `SCENARIO_DOOR_STYLES`). */
  doorStyle: ScenarioDoorStyle;
  /** The door symbol's size in px: the padlock's width, the opening's length, the swinging leaf's length, the bar's length. Never limited by the wall's length. */
  doorSize: number;
  /** The stroke width of a door: its wall, a bar, an open door's leaf (the padlock keeps its own proportions). In Vector by walls it follows `wallThickness` by a default link (switch it off to draw a door thicker or thinner than the walls); in Vector by corridors it has no link. */
  doorThickness: number;
  /** "Abbreviation > 1": a condition that is one "above 0" check reads as its icon alone. Off: the full form with the operator and the value. */
  abbreviate: boolean;
  /** Small triangles beside the plate that point along the passage: both ways of a two-way passage, the direction of a one-way one. */
  arrows: boolean;
  /** Follows the plate's border color through a default parameter link. */
  arrowColor: number;
  /** The triangle's size along the passage and across it, and the gap between it and the plate. */
  arrowLength: number;
  arrowWidth: number;
  arrowOffset: number;
};

/** "Vector by walls" mode's own settings (GitHub issue #289, floor color added in #290) —
 * background appearance and floor appearance ("general settings" and "floor" sections of #288's
 * panel). Defaults match the editor's normal grid/floor appearance (`canvas.stage.background`,
 * `canvas.grid.line`, `canvas.floor.default`) so the exported image looks identical to the editor
 * view until the user changes something. Kept as its own type (not folded into a shared per-mode
 * settings shape) since each render mode's settings are expected to differ entirely — a future
 * mode adds its own sibling `xxxSettings` field, not a new case of this type. */
/** Marker positioning layer (GitHub issue #735) shared by both vector renderers — arranges several
 *  markers (start/finish, teleport points, vertical-connection markers) hosted by one cell or one
 *  split-tile node. `markerLayout`: `"auto"` picks by count (2 row, 3-4 radial, 5+ grid), the others force that arrangement; the gap between markers is fixed (`MARKER_LAYOUT_SPACING`). A host with a single marker is unaffected. See `Specs/marker-layout.md`. */
export interface MarkerLayoutSettingsFields {
  markerLayout: MarkerLayoutMode;
  /** Shrink factor in (0, 1] for every marker in a host with 2+ markers; all marker components
   *  (shape, border, gap, arrows, text) scale together. `1` = no shrink. */
  markerScale: number;
}

export interface VectorByWallsSettings extends CutLineStyleFields, CreaseStyleFields, GlueTabStyleFields, EdgeMarkerStyleFields, MarkerLayoutSettingsFields, TeleportSettingsFields, VerticalSettingsFields, VerticalDecorativeFields, SharedStyleSourceFields, VerticalSharedStyleFields {
  floorLabel: FloorLabelSettings;
  /** "Vertical connections" shared-style source for the "decorative" style's line color/width
   *  (`decorativeStairsTwoWay`/`decorativeStairsOneWay`/`decorativeElevator.lineColor`/`lineWidth`) —
   *  "Vector by corridors" has no decorative treatment (see `VerticalDecorativeFields`), so these
   *  live directly here rather than in `VerticalSharedStyleFields`. Same reasoning for
   *  `verticalDecorativeSize`/`verticalDecorativeArrowSize`, decorative-only counterparts of
   *  `VerticalSharedStyleFields.verticalSize`/`verticalArrowSize`: the decorative style's "size" is
   *  the stairs line's length and its "arrow size" is the arrow drawn along that line, visually
   *  unrelated to the abstract marker's own radius/internal arrow (GitHub issue #677 follow-up) —
   *  sharing one field across both meanings is what produced the duplicate-looking fields the issue
   *  reported in the first place. */
  verticalDecorativeLineColor: number;
  verticalDecorativeLineWidth: number;
  verticalDecorativeSize: number;
  verticalDecorativeSizeAdaptation: number;
  verticalDecorativeArrowSize: number;
  background: number;
  /** Original viewport grid, drawn behind the maze. */
  showGrid: boolean;
  gridColor: number;
  /** Optional grid overlay drawn over the active floor's maze cells. */
  showInnerGrid: boolean;
  innerGridColor: number;
  floorColor: number;
  /** Draws the floor fill of the maze cells. Off, the cells are transparent, so a picture behind the maze shows through them
   *  and through the gaps cut around markers and one-way indicators. Read by the renderer and the composition only. */
  showFloor: boolean;
  /** Gaps (the separation rings around markers, indicators and connectors) are painted in the floor color. Off, they are real
   *  cut-outs of the maze's ink, so a picture behind the maze shows through them; that costs a render pass, so it is for when
   *  a backdrop is used. Read by the renderer and the composition only. */
  simulateGaps: boolean;
  /** The backdrop picture under the maze (shows through the cells when the floor is hidden), scaled to the maze's frame by
   *  `backdropFit`. The picture is kept as a URL; a file picked from the device is embedded as a `data:` URL. */
  backdropUrl: string;
  backdropFit: ImageFitMode;
  /** Applied to every "wall"-colored stroke (solid walls, split-junction wall faces, closed-cells
   *  fill) via `WallStyleOverride` — never the `faint`/`background` `WallStyle` variants or a split
   *  passage's own node-identity color. See GitHub issue #291. */
  wallColor: number;
  /** Optional diagnostic palette for solid wall strokes; omitted by old project files and treated as
   *  `"off"`. Colors are deterministic and contrast-controlled against floor/background. */
  randomWallColorMode: RandomWallColorMode;
  /** Random wall colors take the saturation and lightness of this color, and a hue between `randomHueMin` and `randomHueMax` (degrees). */
  randomColorPrototype: number;
  randomHueMin: number;
  randomHueMax: number;
  /** Drives both the pixi stroke `join` and the derived `cap` together (`round`->`round` cap,
   *  `miter`->`square` cap) when built into a `WallStyleOverride` in `VectorByWallsRenderer`. */
  wallJoin: CornerStyle;
  wallThickness: number;
  /** One-way indicator drawn on a directed passage's wall segment — shape/color/gap/size/
   *  join/cap, applied via `OneWayStyleOverride` (`domain/renderers/types.ts`) to `WallRenderer`'s
   *  plain wall one-ways only, never a split passage's connector arrow. Always has its own color
   *  (no fallback to `wallColor` — GitHub issue #292). */
  oneWayPattern: OneWayPattern;
  oneWayColor: number;
  /** Floor-colored gap around the indicator (GitHub issue #302 follow-up renamed from
   *  `oneWayBorderWidth` — not a real border, same convention as the marker/connector gap) —
   *  color always mirrors `floorColor`, not independently settable. */
  oneWayGapWidth: number;
  /** Size parameters of every pattern, in px (GitHub issues #681, #993) — only the selected
   *  `oneWayPattern`'s set is shown and drawn. */
  oneWayGeometry: DirectionIndicatorGeometry;
  /** Drives both the pixi stroke `join` and the derived `cap` together, same convention as
   *  `wallJoin`/`wallCap` — applied to the indicator's own strokes (chevron/arrow lines, or a
   *  filled triangle's border stroke), independent of the Tiles section's wall join/cap. */
  oneWayJoin: CornerStyle;
  startMarker: MarkerSettings;
  finishMarker: MarkerSettings;
  /** Start/finish "Opening" (GitHub issue #330) — see `WaypointOpeningSettings`. */
  startOpening: WaypointOpeningSettings;
  finishOpening: WaypointOpeningSettings;
  /** Splits section (GitHub issue #294) — per-split-node-slot identity colors, indexed by slot
   *  (0 = original node, 1 = first extra node, ...), overriding `splitSlotColor`'s default palette
   *  one-to-one; a point with more nodes than this array's length falls back to the default
   *  palette for the overflow slots. The settings panel sizes this array to the maximum split-node
   *  count actually present in the current maze (0 nodes when there's no maze/no split points),
   *  defaulting each slot's initial value to `splitSlotColor`'s own default so the exported image
   *  matches the editor's look until changed. */
  splitNodeColors: number[];
  /** On by default (mirrors `SplitJunctionRenderer.render`'s own default for every other
   *  split-drawing feature). When on, recognized degree-4 split topologies ("bridge": two nodes
   *  each a straight-through opposite-face pair; "diagonal divider": two nodes each an
   *  adjacent-face pair) draw as a dedicated shape (see `SplitSpecialShapeKind`) instead of the
   *  generic per-node segment/connector reading. */
  splitSpecialShapes: boolean;
  /** Generic parameter-link graph (GitHub issue #643, generalizing #322's fixed "Shared style"
   *  groups) — `source`/`target` reference `VectorByWallsParamPath`s, `enabled: false` meaning
   *  `target` currently holds a manually-set value instead of following `source` (the old
   *  "override" state). Seeded from `DEFAULT_VECTOR_BY_WALLS_LINKS`; persisted verbatim only when
   *  it deviates from that default (GitHub issue #651) — see `parameterLinksEngine.ts`'s
   *  `linksMatchDefaults` and `projectExport/types.ts`'s `vectorByWallsLinks`. */
  links: ParamLink<VectorByWallsParamPath>[];
  /** "Marker indices" (GitHub issue #471) — see `MarkerIndexSettings`'s own doc comment.
   *  Independent layer, not part of "Shared style". */
  markerIndex: MarkerIndexSettings;
  /** "Navigation" (GitHub issue #1137) — see `NavigationSettings`. */
  navigation: NavigationSettings;
  /** "Scenario" > "Events" (GitHub issue #1157) — see `ScenarioNodeEventSettings`. */
  scenarioNodeEvents: ScenarioNodeEventSettings;
  /** "Scenario" > "Passage conditions" (GitHub issue #1173) — see `ScenarioConditionSettings`. */
  scenarioConditions: ScenarioConditionSettings;
}

/** The scenario settings both vector modes carry (GitHub issue #1174), with the links their per-variable resolution reads. */
export interface ScenarioStyleSource {
  scenarioNodeEvents: ScenarioNodeEventSettings;
  scenarioConditions: ScenarioConditionSettings;
  links: readonly ParamLink<string>[];
}

/** One-way passage indicator settings (GitHub issue #312) — a row of chevrons ("`>`" shapes with
 *  no base) drawn as a break in the corridor curve, replacing the plain stroke there. `count`
 *  chevrons in a row, each `thickness` (stroke width) and `width` (extent across the corridor, as
 *  a fraction of `VectorByCorridorsSettings.thickness` — `1` spans the full corridor width;
 *  deliberately kept relative to the corridor's own thickness rather than converted to px, unlike
 *  `MarkerSettings.size`/`TeleportSettingsFields.teleportMarker.size` — GitHub issue #681), separated
 *  by `gap` (visible pixel gap between two adjacent chevrons' own stroked edges, along the
 *  corridor). `color` defaults to the canvas background (GitHub issue #312's own spec —
 *  reads as a gap cut into the corridor stroke, not an indicator drawn on top of it, unlike
 *  `VectorByWallsSettings.oneWayColor`'s always-own-color convention). */
export interface OneWaySettingsFields {
  oneWayColor: number;
  oneWayCount: number;
  oneWayThickness: number;
  oneWayGap: number;
  /** Fraction of the corridor's own `thickness` (0.01-1) — `1` (the default) spans the full
   *  corridor width. */
  oneWayWidth: number;
  /** Extent along the corridor's own direction, as a multiplier of the chevron's own full opening
   *  width (`oneWayWidth * VectorByCorridorsSettings.thickness`, GitHub issue #312 follow-up) —
   *  not an absolute pixel size, so the chevron's opening angle stays constant as `oneWayWidth`/
   *  `thickness` change instead of visibly flattening/sharpening on its own. `1` makes the chevron's
   *  length along the corridor equal to its own full opening width. */
  oneWayLength: number;
  /** Chevron corner/end style — round vs. sharp (miter) tip and ends, same convention as
   *  `VectorByWallsSettings.oneWayJoin`, independent of `VectorByCorridorsSettings.join` (the
   *  corridor stroke's own corner style). */
  oneWayJoin: CornerStyle;
}

/** "Vector by corridors" mode's own settings (GitHub issue #310) — the corridor stroke's color,
 * width and corner/end style. Kept as its own type (not folded into `VectorByWallsSettings`), same
 * per-mode-settings convention as every other `RenderModeId`. Every basic passage draws as a
 * stroked line between the two cells' centers, with a one-way passage's own chevron-row indicator
 * (`OneWaySettingsFields`, GitHub issue #312) breaking that line; split points are skipped entirely
 * for now (their own follow-up sub-issue), same "empty until its own sub-issue" convention
 * `splitSpecialShapes` etc. followed in `VectorByWallsSettings`. Teleport edges (GitHub issue #313)
 * `extends TeleportSettingsFields` — teleports aren't tied to the corridor-vs-wall visual model, so
 * the settings and `TeleportRenderer` transfer as-is, same reuse convention as `startMarker`/
 * `finishMarker` (GitHub issue #311). */
export interface VectorByCorridorsSettings extends CutLineStyleFields, CreaseStyleFields, GlueTabStyleFields, EdgeMarkerStyleFields, MarkerLayoutSettingsFields, TeleportSettingsFields, OneWaySettingsFields, VerticalSettingsFields, SharedStyleSourceFields, VerticalSharedStyleFields {
  floorLabel: FloorLabelSettings;
  /** Background/grid section (GitHub issue #309) — same fields/defaults/behavior as
   *  `VectorByWallsSettings.background`/`showGrid`/`gridColor`, kept as its own copy rather than a
   *  shared sub-type since `VectorByWallsSettings` itself isn't factored that way either. */
  background: number;
  showGrid: boolean;
  gridColor: number;
  /** Gaps are painted in the background color. Off, they are real cut-outs of the maze's ink, so a backdrop picture shows through
   *  them (same as `VectorByWallsSettings.simulateGaps`). */
  simulateGaps: boolean;
  /** The backdrop picture over the background, under the corridors (same fields as `VectorByWallsSettings`). */
  backdropUrl: string;
  backdropFit: ImageFitMode;
  color: number;
  /** Random palette replacing `color` for the corridor network (GitHub issue #1171): `per_cell` gives each cell's corridor tile one
   *  color, `per_segment` each corridor segment. Colors are deterministic and contrast-controlled against the background.
   *  Not compatible with `simulateGaps`. */
  randomCorridorColorMode: RandomCorridorColorMode;
  /** Same as the walls' `randomColorPrototype` and hue range, for the random corridor colors. */
  randomColorPrototype: number;
  randomHueMin: number;
  randomHueMax: number;
  thickness: number;
  /** Corner radius (world px) where corridors meet inside a cell; read only by the round-join
   *  `"contour"` render style, which shrinks it at each corner where it would not fit. */
  junctionRadius: number;
  /** Drives both the pixi stroke `join` and the derived `cap` together, same convention as
   *  `VectorByWallsSettings.wallJoin`/`wallCap`. */
  join: CornerStyle;
  /** Which corridor look renders this mode's corridor network (GitHub issue #510). It only
   *  distinguishes the two **round** renderings; under `join: "miter"` both values draw the same
   *  straight miter line tiles. `"contour"` (the default) draws each cell as one filled contour shape
   *  (`buildCorridorContourInstances`/`vectorByCorridorsContour.ts`, GitHub issue #493 rework) — more
   *  decorative (rounds every corner, junctions included), but has shown stability issues.
   *  `"legacy_line"` keeps the pre-#493 look — straight `butt` lines with round corners and ends
   *  (line tiles, `vectorByCorridorsLineTiles.ts`) — more stable. Every look draws per-cell tiles
   *  through `CorridorTileLayer` (GitHub issue #736, `VectorByCorridorsRenderer.updateCorridorTiles`).
   *  The two split special-shape drawing blocks (`drawSplitPassagesContour`/`drawSplitPassagesLegacy`)
   *  are fully independent — the only code they share is `setupSplitPassageDraw` (per-call
   *  clip-scratch reset + `drawConnectorLine` helper + the plain-connector pass, boilerplate with no
   *  special-shape geometry) — so a `"contour"`-only split bug can't leak into `"legacy_line"` mode. */
  renderStyle: "contour" | "legacy_line";
  /** Start/finish marker appearance (GitHub issue #311) — same `MarkerSettings` shape and
   *  "Waypoints" section convention `VectorByWallsSettings` uses, reusing its settings-panel
   *  sub-component rather than duplicating it. */
  startMarker: MarkerSettings;
  finishMarker: MarkerSettings;
  /** Extra radius (px, world-space) added on top of a marker's own visible footprint when widening
   *  the corridor stroke under it (GitHub issue #311's `drawMarkerWidenPatches`) — without this, a
   *  marker with no border/gap has a widen patch exactly the same radius as its own fill, so the
   *  marker completely covers the patch and no widened corridor is visible around it. `0` draws no
   *  extra padding (patch radius = footprint exactly, marker still fully covers it). Lives in the
   *  "Cells" section, not "Waypoints" (GitHub issue #313 follow-up) — it also widens the corridor
   *  under teleport markers (see `buildTeleportWidenMarkers`), so it's a corridor-line concern, not
   *  a waypoint-only one. One shared setting for every marker kind on this canvas. */
  markerWidenPadding: number;
  /** Widen patch's own drawn shape (GitHub issue #313 follow-up), independent of `markerWidenPadding`
   *  — `"match_marker"` (the default, and the only behavior before this setting existed) draws each
   *  patch in that marker's own shape (`MarkerSettings.shape`/`MarkerShape`, per group override for a
   *  teleport point — see `buildTeleportWidenMarkers`). `"circle"`/`"square"` instead draw every
   *  patch (waypoint and teleport alike) in that one fixed shape regardless of the marker's own —
   *  `"square"`'s corners follow `join` (`round"`->rounded, `"miter"`->sharp), the same corner
   *  convention the corridor stroke's own join/cap already uses, rather than a separate corner-style
   *  setting just for this. */
  markerWidenShape: MarkerWidenShape;
  /** Splits section (GitHub issue #314) — per-split-node-slot identity colors, same convention as
   *  `VectorByWallsSettings.splitNodeColors` (indexed by slot, overriding `splitSlotColor`'s
   *  default palette one-to-one; a point with more nodes than this array's length falls back to the
   *  default palette for the overflow slots). Drawn as connector lines only (this mode has no wall
   *  segments to divide a face into shares) — see `VectorByCorridorsRenderer.drawSplitPassages`. */
  splitNodeColors: number[];
  /** On by default, same convention as `VectorByWallsSettings.splitSpecialShapes`. When on, a
   *  recognized degree-4 "bridge" split point draws its through corridor with a background-colored
   *  gap where the cross corridor passes over it (`splitGapWidth`), and a "diagonal" split
   *  point draws each node's connector as an outward-bowed arc (`splitDiagonalBowAmount`) instead
   *  of a straight line, so the two nodes' lines don't visually cross at the tile center. Off draws
   *  every split point via the generic per-node connector reading, same as any other split point. */
  splitSpecialShapes: boolean;
  /** Background-colored gap width (px) cut into a bridge point's through corridor where the cross
   *  corridor passes over it — only meaningful (and only shown in the settings panel) while
   *  `splitSpecialShapes` is on. `0` draws no gap (the two lines simply overlap with no visual
   *  break). Shared name/convention for any future split-drawing gap this render mode needs, not
   *  specific to the bridge shape by name. */
  splitGapWidth: number;
  /** How far a diagonal split point's two connector arcs bow away from the straight line between
   *  their own two shares, as a fraction (0..1) of each long edge's own ray-intersection distance —
   *  not a tile-size fraction (kept relative on purpose, GitHub issue #681: it scales with face
   *  geometry, not `TILE_SIZE`) — only meaningful while `splitSpecialShapes` is on. `0` draws a
   *  plain straight connector (the two nodes' lines would coincide at the tile center, same as the
   *  generic non-special reading). */
  splitDiagonalBowAmount: number;
  /** Same role as `VectorByWallsSettings.links` (GitHub issue #643), over `VectorByCorridorsParamPath`. */
  links: ParamLink<VectorByCorridorsParamPath>[];
  /** "Marker indices" (GitHub issue #471) — see `MarkerIndexSettings`'s own doc comment.
   *  Independent layer, not part of "Shared style". */
  markerIndex: MarkerIndexSettings;
  /** "Navigation" (GitHub issue #1137) — see `NavigationSettings`. */
  navigation: NavigationSettings;
  /** "Scenario" > "Events" (GitHub issue #1174) — the same settings as `VectorByWallsSettings.scenarioNodeEvents`, kept apart. */
  scenarioNodeEvents: ScenarioNodeEventSettings;
  /** "Scenario" > "Passage conditions" (GitHub issue #1174) — the same settings as `VectorByWallsSettings.scenarioConditions`, kept apart. */
  scenarioConditions: ScenarioConditionSettings;
}

/** See `VectorByCorridorsSettings.markerWidenShape`'s own doc comment. */
export type MarkerWidenShape = "circle" | "square" | "match_marker";

export interface ImageExportState {
  /** Currently active rendering mode in the Image Export feature card's switcher, or `null` if
   * the user hasn't picked one yet — a radio group with no default selection, not independent
   * toggles. */
  activeRenderMode: RenderModeId | null;
  floorLabelDrag: FloorLabelDragState | null;
  /** Transient state for the on-canvas teleport connector editor. */
  teleportConnectorEdit: {
    renderMode: RenderModeId;
    selected: { key: string; index: number } | null;
    /** Manual connector currently under the canvas pointer, if any (GitHub issue #1005). */
    hoveredKey: string | null;
  } | null;
  /** A connector control point is being dragged (GitHub issue #1149): the settings subscribers hold their last value until the drag ends.
   *  Kept apart from `teleportConnectorEdit` so toggling it doesn't re-render that object's subscribers. */
  teleportConnectorDragging: boolean;
  /** Expanded/collapsed state per "Vector by walls" settings section, keyed by section id —
   * mirrors `AnalyticsOverlayState.analyticsSectionsExpanded`. */
  vectorByWallsSectionsExpanded: Record<string, boolean>;
  /** Whether color-contrast warnings are included in the export problems list. */
  showColorWarnings: boolean;
  /** Visibility policy for the per-field `LinkStatusIcon` (GitHub issue #652 follow-up) — a single
   *  switch shared by both render modes' "Shared style" section, not a per-mode setting, since the
   *  icon's own meaning is identical everywhere it appears. `"always"` shows it on every linkable
   *  field, `"linked"` only on a field that currently has an incoming and/or outgoing link,
   *  `"never"` hides it everywhere (the old reset-only behavior is gone — hiding the icon just
   *  removes the entry point, it does not disable the underlying link mechanism). */
  linkIconVisibility: LinkIconVisibility;
  /** Whether each colour and thickness row shows the button adding a zone override of that parameter (GitHub issue #1040). On by default. */
  showZoneOverrideButtons: boolean;
  /** Whether the export problems of the zone overrides join the "Problems" section, each beside the zone it belongs to (GitHub issue #1040). On by default. */
  showZoneProblems: boolean;
  /** How the overrides of the other contexts show under a parameter (GitHub issue #1040). By request by default. */
  zoneOverrideDisplay: ZoneOverrideDisplay;
  vectorByWallsSettings: VectorByWallsSettings;
  /** Whether both renderers' `floorLabel.labelMode` has been chosen from the floor titles yet
   * (GitHub issue #747). False until the Image Export card is first opened; that open (or a
   * project load that lands on it) picks `defaultFloorLabelMode` and sets this true. */
  floorLabelModeChosen: boolean;
  /** Expanded/collapsed state per "Vector by corridors" settings section, keyed by section id —
   * mirrors `vectorByWallsSectionsExpanded`. */
  vectorByCorridorsSectionsExpanded: Record<string, boolean>;
  vectorByCorridorsSettings: VectorByCorridorsSettings;
  /** Node ids of the teleport-group cell(s) currently hovered in the Teleports section's group list
   *  — drives the export canvas's cell highlight (same overlay as a hovered export warning). `null`
   *  when nothing is hovered. */
  hoveredTeleportNodeIds: number[] | null;
  /** Cells highlighted next to `hoveredTeleportNodeIds` that are not nodes — a cross-floor floor badge
   *  hovered in the teleport connector editor (GitHub issue #989). `floorIndex` is the floor the cell is on. */
  hoveredTeleportCells: { floorIndex: number; x: number; y: number }[] | null;
  /** Currently hovered export-warning list entry, by `ExportWarning.key` (GitHub issue #298) — set
   *  by hovering a warning row in the settings panel, drives `VectorByWallsRenderer`'s own warning
   *  highlight overlay. `null` when nothing is hovered. Mirrors `hoveredIssueLoopEdges`'s role for
   *  the Analytics feature's issue list, but keyed by warning identity rather than carrying raw
   *  edges/nodes directly, since the highlighted geometry is recomputed from
   *  `computeVectorByWallsWarnings`'s own result rather than duplicated into the store. */
  hoveredExportWarningKey: string | null;
  /** Navigation marker size while its slider is dragged (GitHub issue #1140): the renderers of that mode redraw only the navigation
   *  layer with it, nothing else reads it, so a drag does not re-render the settings or the rest of the picture. The committed
   *  `navigation.size` follows once the drag settles; `null` when no drag is previewed. */
  navigationSizeDraft: NavigationSizeDraft | null;
  pngExportSettings: PngExportSettings;
}

/** Marker settings records the generic `patchVectorBy*Marker` actions address. */
export type VectorMarkerKind = "startMarker" | "finishMarker" | "twoWayPassageMarker" | "oneWayPassageMarker" | "elevatorMarker";

export interface ImageExportActions {
  setActiveRenderMode: (mode: RenderModeId) => void;
  /** Replaces the visual configuration and its parameter links with a loaded visual preset
   *  (GitHub issue #750), keeping this project's maze-bound settings (floor-label positions,
   *  teleport group overrides). Generation settings and maze data are untouched. */
  loadVisualPreset: (preset: import("./projectExport").VisualPresetFile) => void;
  startFloorLabelDrag: (renderMode: RenderModeId) => void;
  updateFloorLabelDragPosition: (position: Extract<FloorLabelPosition, { mode: "cell" | "free" }>) => void;
  finishFloorLabelDrag: () => void;
  cancelFloorLabelDrag: () => void;
  startTeleportConnectorEdit: (renderMode: RenderModeId) => void;
  setTeleportConnectorEditDragging: (dragging: boolean) => void;
  finishTeleportConnectorEdit: () => void;
  setTeleportConnectorEditSelection: (selected: { key: string; index: number } | null) => void;
  setTeleportConnectorEditHoveredKey: (key: string | null) => void;
  /** Writes the renderer-independent paths to both display modes in one transaction. */
  setManualTeleportConnectorPaths: (paths: Record<string, import("../domain/renderers/teleportConnectorManual").ManualTeleportConnectorPath>) => void;
  setPngOutputMode: (mode: PngExportOutputMode) => void;
  setDigitalScale: (scale: DigitalQuality) => void;
  setDigitalCanvasMode: (mode: PngCanvasMode) => void;
  setDigitalMarginValue: (v: number) => void;
  setDigitalFixedSize: (width: number, height: number) => void;
  setPrintDensity: (density: PrintDensity) => void;
  setPrintPaperSize: (size: PaperSize) => void;
  setPrintCustomSize: (widthMm: number, heightMm: number) => void;
  setPrintOrientation: (orientation: PaperOrientation) => void;
  setPrintMargins: (marginHMm: number, marginVMm: number) => void;
  setPrintFieldSizing: (input: PrintFieldSizingInput, config: Pick<FieldConfig, "tessellation">) => void;
  setPrintScale: (scale: number) => void;
  setPrintScaleAutoFit: (autoFit: boolean) => void;
  setPrintAnchor: (anchor: PrintAnchor) => void;
  setPrintMirror: (mirror: boolean) => void;
  /** Sets or (with `null` / mode `none`) removes a glue's cut line. */
  setCutLine: (floorId: string, group: number, setting: CutLineSetting | null) => void;
  /** Sets scale + offset together and switches `anchor` to `"custom"` in one update — used when
   * the user pans/zooms the maze under the on-canvas print frame (`ExportFrameOverlay`), where all
   * three values change together on every viewport move and must land in a single render, not
   * three separate ones. */
  setPrintCustomPlacement: (scale: number, offsetXMm: number, offsetYMm: number) => void;
  setVectorByWallsSectionExpanded: (id: string, expanded: boolean) => void;
  setVectorByCorridorsSectionExpanded: (id: string, expanded: boolean) => void;
  setShowColorWarnings: (show: boolean) => void;
  setLinkIconVisibility: (v: LinkIconVisibility) => void;
  setShowZoneOverrideButtons: (show: boolean) => void;
  setShowZoneProblems: (show: boolean) => void;
  setZoneOverrideDisplay: (display: ZoneOverrideDisplay) => void;
  setVectorByCorridorsBackground: (color: number) => void;
  setVectorByCorridorsShowGrid: (v: boolean) => void;
  setVectorByCorridorsGridColor: (color: number) => void;
  setVectorByCorridorsSimulateGaps: (v: boolean) => void;
  setVectorByCorridorsBackdropUrl: (url: string) => void;
  setVectorByCorridorsBackdropFit: (fit: ImageFitMode) => void;
  setVectorByCorridorsCreases: (patch: Partial<CreaseExportStyle>) => void;
  setVectorByCorridorsGlueTabs: (patch: Partial<GlueTabStyle>) => void;
  setVectorByCorridorsEdgeMarkers: (patch: Partial<Omit<EdgeMarkerStyle, "overrides">>) => void;
  /** Sets one marker's own look; `null` drops the override. */
  setVectorByCorridorsEdgeMarkerOverride: (floorId: string, key: string, patch: EdgeMarkerOverride | null) => void;
  /** Several markers of one floor in a single update (the "Auto colours" button). */
  setVectorByCorridorsEdgeMarkerOverrides: (floorId: string, patches: Record<string, EdgeMarkerOverride | null>) => void;
  setVectorByCorridorsShowCutLines: (v: boolean) => void;
  setVectorByCorridorsCutLinesGlueColor: (v: boolean) => void;
  setVectorByCorridorsCutLinesColor: (color: number) => void;
  setVectorByCorridorsColor: (color: number) => void;
  setVectorByCorridorsThickness: (v: number) => void;
  setVectorByCorridorsJunctionRadius: (v: number) => void;
  setVectorByCorridorsJoin: (join: CornerStyle) => void;
  setVectorByCorridorsRenderStyle: (v: "contour" | "legacy_line") => void;
  setVectorByCorridorsRandomCorridorColorMode: (mode: RandomCorridorColorMode) => void;
  setVectorByCorridorsRandomColorPrototype: (color: number) => void;
  setVectorByCorridorsRandomHueRange: (min: number, max: number) => void;
  /** Writes marker fields through the parameter-links engine (detaching each written field's incoming link); `text` is a plain, unlinked write. */
  patchVectorByCorridorsMarker: (kind: VectorMarkerKind, patch: Partial<MarkerSettings>) => void;
  setVectorByCorridorsMarkerWidenPadding: (v: number) => void;
  setVectorByCorridorsMarkerWidenShape: (shape: MarkerWidenShape) => void;
  setVectorByCorridorsMarkerLayout: (mode: MarkerLayoutMode) => void;
  setVectorByCorridorsMarkerScale: (v: number) => void;
  patchVectorByCorridorsOneWaySettings: (patch: Partial<OneWaySettingsFields>) => void;
  patchVectorByCorridorsTeleportSettings: (patch: Partial<TeleportSettingsFields>) => void;
  setVectorByCorridorsTeleportGroupOverride: (groupKey: string, patch: TeleportGroupOverride | null) => void;
  /** Bulk form of `setVectorByCorridorsTeleportGroupOverride` — merges every group's patch in one store update (GitHub issue #728). */
  patchVectorByCorridorsTeleportGroupOverrides: (patches: Record<string, TeleportGroupOverride>) => void;
  setVectorByCorridorsSplitNodeColor: (index: number, color: number) => void;
  setVectorByCorridorsSplitSpecialShapes: (v: boolean) => void;
  setVectorByCorridorsSplitGapWidth: (v: number) => void;
  setVectorByCorridorsSplitDiagonalBowAmount: (v: number) => void;
  /** `oneWayArrowColor` etc. — see `patchVectorByWallsVerticalSettings`'s own doc comment (GitHub
   *  issue #348, "Vector by corridors" parity follow-up to #347). "Vector by corridors" has no
   *  `verticalStyle`/decorative fields — it always draws the plain marker shape (GitHub issue #348). */
  patchVectorByCorridorsVerticalSettings: (
    patch: Partial<
      Pick<
        VerticalSettingsFields,
        | "replaceTwoFloorElevatorsWithStairs"
        | "twoWayArrowColor"
        | "twoWayArrowSize"
        | "twoWayArrowStyle"
        | "twoWayArrowCornerStyle"
        | "oneWayArrowColor"
        | "oneWayArrowSize"
        | "oneWayArrowStyle"
        | "oneWayArrowCornerStyle"
        | "elevatorArrowColor"
        | "elevatorArrowSize"
        | "elevatorArrowStyle"
        | "elevatorArrowCornerStyle"
      >
    >,
  ) => void;
  /** See `patchVectorByWallsElevatorBadges`'s own doc comment. */
  patchVectorByCorridorsElevatorBadges: (patch: Partial<ElevatorBadgeSettings>) => void;
  /** See `setVectorByWallsElevatorBadgesCornerStyle`'s own doc comment. */
  setVectorByCorridorsElevatorBadgesCornerStyle: (style: CornerStyle) => void;
  /** Patches "Marker indices" settings (GitHub issue #471) — single-patch-call convention, no
   *  "Shared style" override to track. */
  patchVectorByCorridorsMarkerIndexSettings: (patch: Partial<MarkerIndexSettings>) => void;
  patchVectorByCorridorsNavigationSettings: (patch: Partial<NavigationSettings>) => void;
  /** Patches "Scenario" > "Events" (GitHub issue #1174), like `patchVectorByWallsScenarioNodeEvents`. */
  patchVectorByCorridorsScenarioNodeEvents: (patch: ScenarioNodeEventsPatch) => void;
  /** Patches "Scenario" > "Passage conditions" (GitHub issue #1174). */
  patchVectorByCorridorsScenarioConditions: (patch: Partial<ScenarioConditionSettings>) => void;
  patchVectorByCorridorsFloorLabelSettings: (patch: Partial<FloorLabelSettings>) => void;
  /** Sets the shared corner style and re-applies it to every non-overridden dependent field
   *  (`join`, `oneWayJoin`, `startMarker`/`finishMarker.cornerStyle`, `teleportMarker.cornerStyle`). */
  /** Patches the "Shared style" > "Markers" source fields (`SharedStyleSourceFields`) and
   *  re-applies each changed field to its enabled dependents via the link graph. */
  patchVectorByCorridorsSharedStyle: (patch: Partial<SharedStyleSourceFields>) => void;
  /** Patches the "Vertical connections" section's own "Shared style" source fields
   *  (`VerticalSharedStyleFields`, GitHub issue #668) and re-applies each changed field to its
   *  non-overridden dependents (`twoWayPassageMarker`/`oneWayPassageMarker`/`elevatorMarker` plus
   *  each group's own arrow fields) via the link graph, same propagate-on-change convention as
   *  `setVectorByCorridorsSharedCornerStyle` et al. */
  patchVectorByCorridorsVerticalSharedStyle: (patch: Partial<VerticalSharedStyleFields>) => void;
  /** Re-enables the link (if any) targeting `target`, re-applying that link's current source value
   *  to it (GitHub issue #643, generalizing #322's per-field reset button). No-op if the field isn't
   *  linkable. */
  resetVectorByCorridorsSharedStyleField: (target: VectorByCorridorsParamPath) => void;
  /** "Synchronize" — clears every override across every group, re-applying all four shared values
   *  to every dependent field. */
  forceVectorByCorridorsSharedStyle: () => void;
  /** "Reset all parameters" — restores the whole `vectorByCorridorsSettings` object (shared style
   *  included, overrides cleared) to its defaults. */
  resetVectorByCorridorsSettings: () => void;
  /** Enables/disables the link (if any) targeting `target`, without touching the field's own value
   *  (GitHub issue #644's parameter-links dialog toggle). Re-enabling re-propagates `source`'s
   *  value, same as `resetVectorByCorridorsSharedStyleField`; disabling just flips the flag. */
  setVectorByCorridorsLinkEnabled: (target: VectorByCorridorsParamPath, enabled: boolean) => void;
  /** Creates (or replaces) the link `source -> target` and propagates `source`'s current value into
   *  `target` (GitHub issue #644). Both paths must share the same `ParamType` — the dialog only ever
   *  offers same-type pairs. `modifiers` (GitHub issue #645) is only passed for `"number"`-type pairs. */
  addVectorByCorridorsLink: (source: VectorByCorridorsParamPath, target: VectorByCorridorsParamPath, modifiers?: ParamModifier[], colorModifiers?: ColorModifier[]) => void;
  /** Removes whichever link targets `target` entirely (GitHub issue #644) — the field's own value is
   *  left untouched but it stops following any source until a new link is created for it. */
  removeVectorByCorridorsLink: (target: VectorByCorridorsParamPath) => void;
  setVectorByWallsBackground: (color: number) => void;
  setVectorByWallsShowGrid: (v: boolean) => void;
  setVectorByWallsGridColor: (color: number) => void;
  setVectorByWallsCreases: (patch: Partial<CreaseExportStyle>) => void;
  setVectorByWallsGlueTabs: (patch: Partial<GlueTabStyle>) => void;
  setVectorByWallsEdgeMarkers: (patch: Partial<Omit<EdgeMarkerStyle, "overrides">>) => void;
  /** Sets one marker's own look; `null` drops the override. */
  setVectorByWallsEdgeMarkerOverride: (floorId: string, key: string, patch: EdgeMarkerOverride | null) => void;
  /** Several markers of one floor in a single update (the "Auto colours" button). */
  setVectorByWallsEdgeMarkerOverrides: (floorId: string, patches: Record<string, EdgeMarkerOverride | null>) => void;
  setVectorByWallsShowCutLines: (v: boolean) => void;
  setVectorByWallsTrimWallsAtFaceBoundaries: (v: boolean) => void;
  setVectorByWallsCutLinesGlueColor: (v: boolean) => void;
  setVectorByWallsCutLinesColor: (color: number) => void;
  setVectorByWallsShowInnerGrid: (v: boolean) => void;
  setVectorByWallsShowFloor: (v: boolean) => void;
  setVectorByWallsSimulateGaps: (v: boolean) => void;
  setVectorByWallsBackdropUrl: (url: string) => void;
  setVectorByWallsBackdropFit: (fit: ImageFitMode) => void;
  setVectorByWallsInnerGridColor: (color: number) => void;
  setVectorByWallsFloorColor: (color: number) => void;
  setVectorByWallsWallColor: (color: number) => void;
  setVectorByWallsRandomWallColorMode: (mode: RandomWallColorMode) => void;
  setVectorByWallsRandomColorPrototype: (color: number) => void;
  setVectorByWallsRandomHueRange: (min: number, max: number) => void;
  setVectorByWallsMarkerLayout: (mode: MarkerLayoutMode) => void;
  setVectorByWallsMarkerScale: (v: number) => void;
  setVectorByWallsWallJoin: (join: CornerStyle) => void;
  setVectorByWallsWallThickness: (v: number) => void;
  setVectorByWallsOneWayPattern: (pattern: OneWayPattern) => void;
  setVectorByWallsOneWayColor: (color: number) => void;
  setVectorByWallsOneWayGapWidth: (v: number) => void;
  setVectorByWallsOneWayGeometry: (leaf: DirectionIndicatorLeaf, v: number) => void;
  setVectorByWallsOneWayJoin: (join: CornerStyle) => void;
  /** Writes marker fields through the parameter-links engine (detaching each written field's incoming link); `text` is a plain, unlinked write. */
  patchVectorByWallsMarker: (kind: VectorMarkerKind, patch: Partial<MarkerSettings>) => void;
  /** Writes a start/finish opening's fields (GitHub issue #330): `enabled`/`color`/`size` through the parameter-links engine, `pattern`/`face` as plain writes. */
  patchVectorByWallsOpening: (kind: "startOpening" | "finishOpening", patch: WaypointOpeningPatch) => void;
  /** `verticalStyle`/`oneWayArrowColor` — see `VerticalSettingsFields`'s own doc comment (GitHub
   *  issue #347). */
  patchVectorByWallsVerticalSettings: (
    patch: Partial<
      Pick<
        VerticalSettingsFields,
        | "replaceTwoFloorElevatorsWithStairs"
        | "twoWayArrowColor"
        | "twoWayArrowSize"
        | "twoWayArrowStyle"
        | "twoWayArrowCornerStyle"
        | "oneWayArrowColor"
        | "oneWayArrowSize"
        | "oneWayArrowStyle"
        | "oneWayArrowCornerStyle"
        | "elevatorArrowColor"
        | "elevatorArrowSize"
        | "elevatorArrowStyle"
        | "elevatorArrowCornerStyle"
      > &
        Pick<VerticalDecorativeFields, "verticalStyle" | "decorativeStairsArrowColor" | "decorativeStairsArrowSize" | "decorativeStairsOneWayArrowColor" | "decorativeStairsOneWayArrowSize">
    >,
  ) => void;
  /** Patches one `DecorativeLineStyle` sub-object (`decorativeStairsTwoWay`/`decorativeStairsOneWay`/
   *  `decorativeElevator`) — GitHub issue #428, same "one setter per patchable sub-object" convention
   *  as the marker setters below, but a single patch call instead of one setter per field since a
   *  line style has no per-field "Shared style" override to track. */
  patchVectorByWallsDecorativeLineStyle: (
    section: "decorativeStairsTwoWay" | "decorativeStairsOneWay" | "decorativeElevator",
    patch: Partial<DecorativeLineStyle>,
  ) => void;
  /** Patches `elevatorBadges` fields other than `cornerStyle` (GitHub issue #430) — same
   *  single-patch-call convention as `patchVectorByWallsDecorativeLineStyle`, no per-field
   *  "Shared style" override to track. `cornerStyle` has its own setter below since it IS tracked
   *  (GitHub issue #430 follow-up — linked to "Shared style" like every other corner-style field). */
  patchVectorByWallsElevatorBadges: (patch: Partial<ElevatorBadgeSettings>) => void;
  /** Same "Shared style"-tracked convention as `setVectorByWallsElevatorBadgesCornerStyle` — marks
   *  the `cornerStyle` group's `elevatorBadges` field overridden before writing the value. */
  setVectorByWallsElevatorBadgesCornerStyle: (style: CornerStyle) => void;
  /** Patches "Marker indices" settings (GitHub issue #471) — single-patch-call convention, no
   *  "Shared style" override to track. */
  patchVectorByWallsMarkerIndexSettings: (patch: Partial<MarkerIndexSettings>) => void;
  patchVectorByWallsNavigationSettings: (patch: Partial<NavigationSettings>) => void;
  /** Patches "Scenario" > "Events" (GitHub issue #1157) — single-patch-call convention: detaches the incoming link of every field the patch changes. */
  patchVectorByWallsScenarioNodeEvents: (patch: ScenarioNodeEventsPatch) => void;
  /** Patches "Scenario" > "Passage conditions" (GitHub issue #1173). */
  patchVectorByWallsScenarioConditions: (patch: Partial<ScenarioConditionSettings>) => void;
  patchVectorByWallsFloorLabelSettings: (patch: Partial<FloorLabelSettings>) => void;
  patchVectorByWallsTeleportSettings: (patch: Partial<TeleportSettingsFields>) => void;
  setVectorByWallsTeleportGroupOverride: (groupKey: string, patch: TeleportGroupOverride | null) => void;
  /** Bulk form of `setVectorByWallsTeleportGroupOverride` — merges every group's patch in one store update (GitHub issue #728). */
  patchVectorByWallsTeleportGroupOverrides: (patches: Record<string, TeleportGroupOverride>) => void;
  setHoveredTeleportNodeIds: (ids: number[] | null) => void;
  setHoveredTeleportCells: (cells: { floorIndex: number; x: number; y: number }[] | null) => void;
  /** Sets slot `index`'s color, growing `splitNodeColors` (filling any new intermediate slots with
   *  `splitSlotColor`'s own default) if `index` is past the array's current end — see GitHub issue
   *  #294. */
  setVectorByWallsSplitNodeColor: (index: number, color: number) => void;
  setVectorByWallsSplitSpecialShapes: (v: boolean) => void;
  /** Sets the shared corner style and re-applies it to every non-overridden dependent field
   *  (`wallJoin`, `oneWayJoin`, `startMarker`/`finishMarker.cornerStyle`, `teleportMarker.cornerStyle`). */
  /** Same role as `patchVectorByCorridorsSharedStyle`, over `VectorByWallsSettings`. */
  patchVectorByWallsSharedStyle: (patch: Partial<SharedStyleSourceFields>) => void;
  /** Same role as `patchVectorByCorridorsVerticalSharedStyle`, over `VectorByWallsSettings` — also
   *  covers `verticalDecorativeLineColor` (Walls-only, GitHub issue #668). */
  patchVectorByWallsVerticalSharedStyle: (patch: Partial<VerticalSharedStyleFields & Pick<VectorByWallsSettings, "verticalDecorativeLineColor" | "verticalDecorativeLineWidth" | "verticalDecorativeSize" | "verticalDecorativeSizeAdaptation" | "verticalDecorativeArrowSize">>) => void;
  /** Same role as `resetVectorByCorridorsSharedStyleField`, over `VectorByWallsParamPath`. */
  resetVectorByWallsSharedStyleField: (target: VectorByWallsParamPath) => void;
  /** "Synchronize" — clears every override across every group, re-applying all four shared values
   *  to every dependent field. */
  forceVectorByWallsSharedStyle: () => void;
  /** "Reset all parameters" — restores the whole `vectorByWallsSettings` object (shared style
   *  included, overrides cleared) to its defaults. */
  resetVectorByWallsSettings: () => void;
  /** Same role as `setVectorByCorridorsLinkEnabled`, over `VectorByWallsParamPath`. */
  setVectorByWallsLinkEnabled: (target: VectorByWallsParamPath, enabled: boolean) => void;
  /** Same role as `addVectorByCorridorsLink`, over `VectorByWallsParamPath`. */
  addVectorByWallsLink: (source: VectorByWallsParamPath, target: VectorByWallsParamPath, modifiers?: ParamModifier[], colorModifiers?: ColorModifier[]) => void;
  /** Same role as `removeVectorByCorridorsLink`, over `VectorByWallsParamPath`. */
  removeVectorByWallsLink: (target: VectorByWallsParamPath) => void;
  setHoveredExportWarningKey: (key: string | null) => void;
  setNavigationSizeDraft: (draft: NavigationSizeDraft | null) => void;
}
