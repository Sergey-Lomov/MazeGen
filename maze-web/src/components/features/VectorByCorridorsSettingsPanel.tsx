import type React from "react";
import { useMemo, useState } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { postEditScenarioOf } from "../../store/postEditScenario";
import type { VerticalArrowStyle, RandomCorridorColorMode } from "../../domain/renderers/types";
import { indent, inset, spacing, typography, ui } from "../../styles/theme";
import { LinkedColorRow, LinkedSelectRow, LinkedSliderRow, LinkedToggleRow } from "./LinkedRows";
import { RandomColorSettingsRows } from "./RandomColorSettingsRows";
import { LinkContextProvider, type LinkContextValue } from "./LinkContext";
import { TextFitContextProvider } from "./TextFitContext";
import { CategoryInfoModal } from "../CategoryInfoModal";
import { SectionHeader } from "../SectionHeader";
import { ExportZoneContextBar, useEffectiveCorridorsSettings, useOtherContextOverrides, useZoneRowContext } from "./ExportZoneOverrides";
import { SizeAdaptationRow } from "./SizeAdaptationRow";
import { MarkerSettingsGroup, markerShapeSelectOptions } from "./MarkerSettingsGroup";
import { ElevatorBadgesSubsection } from "./ElevatorBadgesSubsection";
import { CollapsibleSubGroup } from "./CollapsibleSubGroup";
import { MarkerIndexSection } from "./MarkerIndexSection";
import { NavigationSection } from "./NavigationSection";
import { FloorLabelSection } from "./FloorLabelSection";
import { TeleportSettingsSection } from "./TeleportSettingsSection";
import { useExportPanelModel, useNavigationSlots } from "./useExportPanelModel";
import { useMazeStoreHeldWhileConnectorDrag } from "./useHeldWhileConnectorDrag";
import { manualSlotsShown } from "../../domain/navigationOptions";
import { SharedStyleSection, RendererSettingsDialog } from "./SharedStyleSection";
import type { RenderModeSettingsPanelProps } from "./imageExportRegistry";
import { TopologySettingsSection } from "./TopologySettingsSection";
import { ScenarioNodeEventsSection } from "./ScenarioNodeEventsSection";
import { ScenarioConditionsSection } from "./ScenarioConditionsSection";
import { resolveScenarioVariable } from "../../store/scenarioNodeEventStyle";
import { listScenarioEvents } from "../../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { DEFAULT_VECTOR_BY_CORRIDORS_SETTINGS as D } from "../../store/slices/imageExportDefaults";
import { VECTOR_BY_CORRIDORS_PARAM_REGISTRY } from "../../store/parameterLinksRegistry";
import { computeVectorByCorridorsWarningsAcrossFloors } from "../../pixi/selectors/exportWarnings";
import { splitSlotColor } from "../../domain/colorUtils";
import { canvas } from "../../domain/colorTokens";
import { TILE_SIZE } from "../../domain/constants";
import { ColorVisibilityProvider } from "../ColorVisibilityContext";
import { PC } from "../../pixi/selectors/projectColorsSelector";
import { BackdropSubsection } from "./BackdropSubsection";
import * as m from "~/paraglide/messages";

const MAX_SPLIT_GAP_WIDTH = 10;

/** "Vector by corridors" mode's own settings panel (GitHub issue #310) — a collapsible "Background"
 * section (GitHub issue #309) reusing `VectorByWallsSettingsPanel`'s own section, same field set
 * (background color, grid visibility, grid color) and same `i18n` message keys (no corridors-specific
 * wording needed, mirrors the "Waypoints" section's own key-reuse convention below), placed first —
 * same position as in `VectorByWallsSettingsPanel`. A collapsible "Cells"
 * section (mirrors `VectorByWallsSettingsPanel`'s own "Tiles" section naming/collapse convention,
 * `vectorByCorridorsSectionsExpanded` keyed the same way) covering the corridor stroke's color,
 * corners & ends (round/miter join, paired with a round/square cap, same convention as
 * `VectorByWallsSettingsPanel`'s wall join setting), thickness (1 to `TILE_SIZE` — a corridor
 * wider than a whole cell has no meaningful upper bound of its own, so the cap tracks the cell size
 * rather than a fixed pixel constant, unlike `VectorByWallsSettings.wallThickness`'s fixed 1-20
 * range) and the widen-patch padding/shape (`markerWidenPadding`/`markerWidenShape`, GitHub issue
 * #313 follow-up moved these here from the Waypoints section — they widen the corridor under every
 * marker kind on this canvas, waypoint and teleport alike, so they're a corridor-line concern, not
 * a waypoint-only one; one shared pair of settings, not a separate one per marker kind). One-ways
 * section (GitHub issue #312) reuses `VectorByWallsSettingsPanel`'s own section title/placement
 * (before Teleports, hidden unless `hasOneWays`), but its own field set — the corridor reading has
 * no wall segment to draw an indicator on, so it's a chevron row breaking the corridor line
 * (`drawOneWayChevronRow`) rather than `VectorByWallsSettings.oneWayPattern`'s single indicator.
 * Teleports section (GitHub issue #313) mirrors `VectorByWallsSettingsPanel`'s own section — same
 * `TeleportSettingsSection`, only the underlying store setters differ (`patch*`), same reuse
 * convention as the Waypoints section's `MarkerSettingsGroup`. Bottom warnings section mirrors
 * `VectorByWallsSettingsPanel`'s own layout so both panels stay visually consistent. */
export function VectorByCorridorsSettingsPanel({ settingsOpen = false, onSettingsClose = () => {} }: RenderModeSettingsPanelProps) {
  const settings = useEffectiveCorridorsSettings();
  // The Settings dialog edits the global links, whichever context the panel shows.
  const globalSettings = useMazeStoreHeldWhileConnectorDrag((s) => s.vectorByCorridorsSettings);
  const zone = useZoneRowContext("corridors", settings.links);
  const otherOverrides = useOtherContextOverrides("corridors");
  const setBackground = useMazeStore((s) => s.setVectorByCorridorsBackground);
  const setShowGrid = useMazeStore((s) => s.setVectorByCorridorsShowGrid);
  const setGridColor = useMazeStore((s) => s.setVectorByCorridorsGridColor);
  const setSimulateGaps = useMazeStore((s) => s.setVectorByCorridorsSimulateGaps);
  const setBackdropUrl = useMazeStore((s) => s.setVectorByCorridorsBackdropUrl);
  const setBackdropFit = useMazeStore((s) => s.setVectorByCorridorsBackdropFit);
  const setShowCutLines = useMazeStore((s) => s.setVectorByCorridorsShowCutLines);
  const setCutLinesGlueColor = useMazeStore((s) => s.setVectorByCorridorsCutLinesGlueColor);
  const setCutLinesColor = useMazeStore((s) => s.setVectorByCorridorsCutLinesColor);
  const setCreases = useMazeStore((s) => s.setVectorByCorridorsCreases);
  const setGlueTabs = useMazeStore((s) => s.setVectorByCorridorsGlueTabs);
  const setEdgeMarkers = useMazeStore((s) => s.setVectorByCorridorsEdgeMarkers);
  const setEdgeMarkerOverride = useMazeStore((s) => s.setVectorByCorridorsEdgeMarkerOverride);
  const setEdgeMarkerOverrides = useMazeStore((s) => s.setVectorByCorridorsEdgeMarkerOverrides);
  const setColor = useMazeStore((s) => s.setVectorByCorridorsColor);
  const setRandomCorridorColorMode = useMazeStore((s) => s.setVectorByCorridorsRandomCorridorColorMode);
  const setRandomColorPrototype = useMazeStore((s) => s.setVectorByCorridorsRandomColorPrototype);
  const setRandomHueRange = useMazeStore((s) => s.setVectorByCorridorsRandomHueRange);
  const setJoin = useMazeStore((s) => s.setVectorByCorridorsJoin);
  const setRenderStyle = useMazeStore((s) => s.setVectorByCorridorsRenderStyle);
  const [renderStyleInfoOpen, setRenderStyleInfoOpen] = useState(false);
  const setJunctionRadius = useMazeStore((s) => s.setVectorByCorridorsJunctionRadius);
  const setThickness = useMazeStore((s) => s.setVectorByCorridorsThickness);

  const patchMarker = useMazeStore((s) => s.patchVectorByCorridorsMarker);
  const setMarkerLayout = useMazeStore((s) => s.setVectorByCorridorsMarkerLayout);
  const setMarkerScale = useMazeStore((s) => s.setVectorByCorridorsMarkerScale);
  const setMarkerWidenPadding = useMazeStore((s) => s.setVectorByCorridorsMarkerWidenPadding);
  const setMarkerWidenShape = useMazeStore((s) => s.setVectorByCorridorsMarkerWidenShape);
  const patchOneWaySettings = useMazeStore((s) => s.patchVectorByCorridorsOneWaySettings);
  const patchVerticalSettings = useMazeStore((s) => s.patchVectorByCorridorsVerticalSettings);
  const patchVerticalSharedStyle = useMazeStore((s) => s.patchVectorByCorridorsVerticalSharedStyle);
  const patchElevatorBadges = useMazeStore((s) => s.patchVectorByCorridorsElevatorBadges);
  const patchMarkerIndex = useMazeStore((s) => s.patchVectorByCorridorsMarkerIndexSettings);
  const patchNavigation = useMazeStore((s) => s.patchVectorByCorridorsNavigationSettings);
  const patchScenarioNodeEvents = useMazeStore((s) => s.patchVectorByCorridorsScenarioNodeEvents);
  const patchScenarioConditions = useMazeStore((s) => s.patchVectorByCorridorsScenarioConditions);
  const scenario = useMazeStore((s) => postEditScenarioOf(s));
  const scenarioEventList = useMemo(() => listScenarioEvents(scenario), [scenario]);
  const scenarioVariableIds = useMemo(() => (scenario?.variables ?? []).map((v) => v.id), [scenario]);
  const setNavigationSizeDraft = useMazeStore((s) => s.setNavigationSizeDraft);
  const patchFloorLabel = useMazeStore((s) => s.patchVectorByCorridorsFloorLabelSettings);
  const setElevatorBadgesCornerStyle = useMazeStore((s) => s.setVectorByCorridorsElevatorBadgesCornerStyle);
  const patchTeleportSettings = useMazeStore((s) => s.patchVectorByCorridorsTeleportSettings);
  const setTeleportGroupOverride = useMazeStore((s) => s.setVectorByCorridorsTeleportGroupOverride);
  const patchTeleportGroupOverrides = useMazeStore((s) => s.patchVectorByCorridorsTeleportGroupOverrides);
  const setSplitNodeColor = useMazeStore((s) => s.setVectorByCorridorsSplitNodeColor);
  const setSplitSpecialShapes = useMazeStore((s) => s.setVectorByCorridorsSplitSpecialShapes);
  const setSplitGapWidth = useMazeStore((s) => s.setVectorByCorridorsSplitGapWidth);
  const setSplitDiagonalBowAmount = useMazeStore((s) => s.setVectorByCorridorsSplitDiagonalBowAmount);
  const patchSharedStyle = useMazeStore((s) => s.patchVectorByCorridorsSharedStyle);
  const resetAllSettings = useMazeStore((s) => s.resetVectorByCorridorsSettings);
  const setLinkEnabled = useMazeStore((s) => s.setVectorByCorridorsLinkEnabled);
  const addLink = useMazeStore((s) => s.addVectorByCorridorsLink);
  const removeLink = useMazeStore((s) => s.removeVectorByCorridorsLink);

  const sectionsExpanded = useMazeStore((s) => s.vectorByCorridorsSectionsExpanded);
  const setSectionExpanded = useMazeStore((s) => s.setVectorByCorridorsSectionExpanded);
  const isExpanded = (id: string) => sectionsExpanded[id] ?? false;
  const toggleSection = (id: string) => setSectionExpanded(id, !isExpanded(id));

  // "Priority" project colors (GitHub issue #503) — see `VectorByWallsSettingsPanel`'s own note.
  // Here the corridor stroke (`color`) is what sits on the background; every marker/badge sits on
  // the corridor, itself on the background, so `floor`-analogue is the corridor color.
  const corridor = PC.corridorFill.at(settings.color);
  const bg = PC.bgFill.at(settings.background);

  // Vertical-connection cross-references (GitHub issue #503) — see `VectorByWallsSettingsPanel`'s
  // note. `[fill, border/accent, arrow]` per vertical kind; each vertical color row prioritizes the
  // other two kinds' full triples. Self is dropped from a row's own list by the picker's field-key match.
  const vTwoWay = [
    PC.twoWayFill.at(settings.twoWayPassageMarker.fillColor),
    PC.twoWayBorder.at(settings.twoWayPassageMarker.borderColor),
    PC.twoWayArrow.at(settings.twoWayArrowColor),
  ];
  const vOneWay = [
    PC.oneWayFill.at(settings.oneWayPassageMarker.fillColor),
    PC.oneWayBorder.at(settings.oneWayPassageMarker.borderColor),
    PC.oneWayArrow.at(settings.oneWayArrowColor),
  ];
  const vElevator = [
    PC.elevatorFill.at(settings.elevatorMarker.fillColor),
    PC.elevatorBorder.at(settings.elevatorMarker.borderColor),
    PC.elevatorArrow.at(settings.elevatorArrowColor),
  ];
  const badges = [
    PC.elevatorBadgeFill.at(settings.elevatorBadges.fillColor),
    PC.elevatorBadgeText.at(settings.elevatorBadges.textColor),
  ];
  // Every teleport color row also prioritizes the floor-badge colors (GitHub issue #503) — a row's
  // own entry is dropped by the picker's field-key match.
  const tpBadges = [
    PC.teleportBadgeFill.at(settings.teleportFloorBadge.fillColor),
    PC.teleportBadgeBorder.at(settings.teleportFloorBadge.borderColor),
    PC.teleportBadgeText.at(settings.teleportFloorBadge.textColor),
  ];
  // Every vertical-connection / elevator color row ends with the "Vertical connections" section's
  // own "Shared style" fill/border/arrow colors (GitHub issues #668, #968 — these feed all three marker groups
  // via their vertical shared-style links), then the corridor color, then (for the rows that already
  // carry it) the background (GitHub issue #503).
  const vShared = [PC.verticalFill.at(settings.verticalFillColor), PC.verticalBorder.at(settings.verticalBorderColor), PC.verticalArrow.at(settings.verticalArrowColor)];
  const vTail = [...vShared, corridor];
  const vTailBg = [...vShared, corridor, bg];
  const badgeFillPriority = [PC.elevatorBadgeText.at(settings.elevatorBadges.textColor), ...vElevator, ...vTailBg];
  const badgeBorderPriority = [PC.elevatorBadgeFill.at(settings.elevatorBadges.fillColor), PC.elevatorBadgeText.at(settings.elevatorBadges.textColor), ...vElevator, ...vTailBg];
  const badgeTextPriority = [PC.elevatorBadgeFill.at(settings.elevatorBadges.fillColor), PC.elevatorBadgeBorder.at(settings.elevatorBadges.borderColor), ...vElevator, ...vTailBg];

  const {
    floors, activeFloorId, textFit, teleportGroups, teleportCollisionKeys, maxSplit,
    colorVisibility, gate, activePaths, globalActivePaths,
  } = useExportPanelModel(settings, VECTOR_BY_CORRIDORS_PARAM_REGISTRY, "corridors", computeVectorByCorridorsWarningsAcrossFloors, globalSettings);
  const navigationSlots = useNavigationSlots("corridors", settings, manualSlotsShown(settings.navigation));

  return (
    <LinkContextProvider value={{ links: settings.links, registry: VECTOR_BY_CORRIDORS_PARAM_REGISTRY, onSetLinkEnabled: setLinkEnabled, onAddLink: addLink, activePaths, gate, zone, otherOverrides } as unknown as LinkContextValue<string>}>
    <ColorVisibilityProvider value={colorVisibility}>
    <TextFitContextProvider value={textFit}>
    <div style={styles.root}>
      <ExportZoneContextBar mode="corridors" />

      {settingsOpen && (
        <RendererSettingsDialog
          onClose={onSettingsClose}
          onResetAll={resetAllSettings}
          settings={globalSettings}
          links={globalSettings.links}
          registry={VECTOR_BY_CORRIDORS_PARAM_REGISTRY}
          onSetLinkEnabled={setLinkEnabled}
          onAddLink={addLink}
          onRemoveLink={removeLink}
          activePaths={globalActivePaths}
        />
      )}

      <SectionHeader
        label={m["image_export.vector_by_walls.section_shared_style"]()}
        expanded={isExpanded("shared_style")}
        onToggle={() => toggleSection("shared_style")}
      />
      {isExpanded("shared_style") && (
        <SharedStyleSection
          settings={settings}
          onChange={patchSharedStyle}
          onLayoutChange={setMarkerLayout}
          onScaleChange={setMarkerScale}
          isExpanded={isExpanded}
          onToggle={toggleSection}
          simulateGaps={{ checked: settings.simulateGaps, onChange: setSimulateGaps }}
          priorityColors={{ fillColor: [PC.sharedMarkerBorder.at(settings.markerBorderColor), corridor, bg], borderColor: [PC.sharedMarkerFill.at(settings.markerFillColor), corridor, bg] }}
        />
      )}

      <div style={styles.divider} />

      <SectionHeader
        label={m["image_export.vector_by_walls.section_background"]()}
        expanded={isExpanded("background")}
        onToggle={() => toggleSection("background")}
      />
      {isExpanded("background") && (
        <div style={styles.block}>
          <LinkedColorRow
            label={m["image_export.vector_by_walls.background_color"]()}
            color={settings.background}
            onChange={setBackground}
            defaultColor={D.background}
            field={PC.bgFill}
            priorityColors={[PC.bgGrid.at(settings.gridColor), corridor]}
            linkTarget="background"
          />
          <LinkedToggleRow label={m["image_export.vector_by_walls.show_grid"]()} checked={settings.showGrid} onChange={setShowGrid} linkTarget="showGrid" />
          <LinkedColorRow
            label={m["image_export.vector_by_walls.grid_color"]()}
            color={settings.gridColor}
            onChange={setGridColor}
            defaultColor={D.gridColor}
            field={PC.bgGrid}
            priorityColors={[bg, corridor]}
            linkTarget="gridColor"
          />
          <BackdropSubsection
            settings={settings}
            simulateGaps={settings.simulateGaps}
            setUrl={setBackdropUrl}
            setFit={setBackdropFit}
            expanded={isExpanded("background_backdrop")}
            onToggle={() => toggleSection("background_backdrop")}
          />
        </div>
      )}

      <div style={styles.divider} />

      <SectionHeader
        label={m["image_export.vector_by_corridors.section_corridors"]()}
        expanded={isExpanded("cells")}
        onToggle={() => toggleSection("cells")}
      />
      {isExpanded("cells") && (
        <div style={styles.block}>
          <LinkedToggleRow
            label={m["image_export.vector_by_corridors.random_corridor_colors"]()}
            checked={settings.randomCorridorColorMode !== "off"}
            onChange={(enabled) => setRandomCorridorColorMode(enabled ? "per_segment" : "off")}
            linkTarget={null}
            zonePath="randomCorridorColorMode"
            unsupportedHint={m["link_status.unsupported_hint_random_corridor_colors"]()}
          />
          {PC.corridorFill.isVisible(colorVisibility) ? (
            <LinkedColorRow label={m["image_export.vector_by_corridors.color"]()} color={settings.color} onChange={setColor} defaultColor={D.color} priorityColors={[PC.bgGrid.at(settings.gridColor), bg]} field={PC.corridorFill} linkTarget="color" />
          ) : (
            <>
            <LinkedSelectRow
              label={m["image_export.vector_by_corridors.random_corridor_color_mode"]()}
              value={settings.randomCorridorColorMode}
              options={[
                { value: "per_cell" as RandomCorridorColorMode, label: m["image_export.vector_by_corridors.random_corridor_colors_per_cell"]() },
                { value: "per_segment" as RandomCorridorColorMode, label: m["image_export.vector_by_corridors.random_corridor_colors_per_segment"]() },
              ]}
              onChange={setRandomCorridorColorMode}
              linkTarget={null}
              zonePath="randomCorridorColorMode"
            />
            <RandomColorSettingsRows
              prototype={settings.randomColorPrototype}
              hueMin={settings.randomHueMin}
              hueMax={settings.randomHueMax}
              defaultPrototype={D.randomColorPrototype}
              backgrounds={[settings.background]}
              onPrototype={setRandomColorPrototype}
              onHueRange={setRandomHueRange}
            />
            </>
          )}
          <LinkedSelectRow
            label={m["image_export.vector_by_corridors.join"]()}
            value={settings.join}
            options={[
              { value: "round", label: m["image_export.vector_by_walls.wall_join_round"]() },
              { value: "miter", label: m["image_export.vector_by_walls.wall_join_miter"]() },
            ]}
            onChange={setJoin}
            linkTarget="join"
          />
          {/* The rendering mode only chooses how round joins are drawn; miter always draws lines. */}
          {gate("roundJoin") && (
            <LinkedSelectRow
              label={m["image_export.vector_by_corridors.render_style"]()}
              value={settings.renderStyle}
              options={[
                { value: "contour", label: m["image_export.vector_by_corridors.render_style_contour"]() },
                { value: "legacy_line", label: m["image_export.vector_by_corridors.render_style_legacy_line"]() },
              ]}
              onChange={setRenderStyle}
              info={() => setRenderStyleInfoOpen(true)}
              linkTarget={null}
              zonePath="renderStyle"
            />
          )}
          {/* Only the round-join contour engine reads the junction radius. */}
          {gate("contourJunction") && (
            <LinkedSliderRow
              label={m["image_export.vector_by_corridors.junction_radius"]()}
              value={settings.junctionRadius}
              onChange={setJunctionRadius}
              min={0}
              max={TILE_SIZE / 2}
              step={0.5}
              format={(v) => String(v)}
              linkTarget="junctionRadius"
            />
          )}
          <LinkedSliderRow
            label={m["image_export.vector_by_corridors.thickness"]()}
            value={settings.thickness}
            onChange={setThickness}
            min={1}
            max={TILE_SIZE}
            step={1}
            format={(v) => String(v)}
            linkTarget="thickness"
          />
          <LinkedSliderRow
            label={m["image_export.vector_by_corridors.marker_widen_padding"]()}
            value={settings.markerWidenPadding}
            onChange={setMarkerWidenPadding}
            min={0}
            max={20}
            step={1}
            format={(v) => String(v)}
            linkTarget="markerWidenPadding"
          />
          <LinkedSelectRow
            label={m["image_export.vector_by_corridors.marker_widen_shape"]()}
            value={settings.markerWidenShape}
            options={[
              { value: "match_marker", label: m["image_export.vector_by_corridors.marker_widen_shape_match_marker"]() },
              { value: "circle", label: m["image_export.vector_by_corridors.marker_widen_shape_circle"]() },
              { value: "square", label: m["image_export.vector_by_corridors.marker_widen_shape_square"]() },
            ]}
            onChange={setMarkerWidenShape}
            linkTarget={null}
          />
        </div>
      )}

      <div style={styles.divider} />

      {gate("multipleFloors") && (
        <>
          <SectionHeader label={m["image_export.floors.section"]()} expanded={isExpanded("floors")} onToggle={() => toggleSection("floors")} />
          {isExpanded("floors") && (
            <FloorLabelSection
              renderMode="vector_by_corridors"
              settings={settings.floorLabel}
              onChange={patchFloorLabel}
              fields={{ fill: PC.floorLabelFill, border: PC.floorLabelBorder, text: PC.floorLabelText }}
              defaults={{ fill: D.floorLabel.fillColor, border: D.floorLabel.borderColor, text: D.floorLabel.textColor }}
              priorities={{
                fill: [PC.floorLabelText.at(settings.floorLabel.textColor), PC.floorLabelBorder.at(settings.floorLabel.borderColor), bg],
                border: [PC.floorLabelFill.at(settings.floorLabel.fillColor), PC.floorLabelText.at(settings.floorLabel.textColor), bg],
                text: [PC.floorLabelFill.at(settings.floorLabel.fillColor), PC.floorLabelBorder.at(settings.floorLabel.borderColor), corridor, bg],
              }}
              activeFloorId={activeFloorId}
              activeFloorTitle={floors.find((item) => item.id === activeFloorId)?.title ?? ""}
              floorIds={floors.map((item) => item.id)}
            />
          )}
          <div style={styles.divider} />
        </>
      )}

      <SectionHeader
        label={m["image_export.vector_by_walls.section_markers"]()}
        expanded={isExpanded("waypoints")}
        onToggle={() => toggleSection("waypoints")}
      />
      {isExpanded("waypoints") && (() => {
        const startFill = PC.startFill.at(settings.startMarker.fillColor);
        const startBorder = PC.startBorder.at(settings.startMarker.borderColor);
        const finishFill = PC.finishFill.at(settings.finishMarker.fillColor);
        const finishBorder = PC.finishBorder.at(settings.finishMarker.borderColor);
        const startText = PC.startText.at(settings.startMarker.textColor ?? D.startMarker.textColor ?? corridor.color);
        const finishText = PC.finishText.at(settings.finishMarker.textColor ?? D.finishMarker.textColor ?? corridor.color);
        return (
        <div style={styles.block}>
          <MarkerSettingsGroup
            title={m["image_export.vector_by_walls.markers_start"]()}
            sectionId="markers_start"
            textFitKind="start"
            isExpanded={isExpanded}
            onToggle={toggleSection}
            showTextSection
            showMarkerToggle
            settings={settings.startMarker}
            priorityColors={{ fillColor: [startBorder, startText, finishFill, finishBorder, corridor], borderColor: [startFill, startText, finishBorder, finishFill, corridor], textColor: [startFill, startBorder, finishText, corridor, bg] }}
            defaultColors={{ fillColor: D.startMarker.fillColor, borderColor: D.startMarker.borderColor, textColor: D.startMarker.textColor }}
            fields={{ fillColor: PC.startFill, borderColor: PC.startBorder, textColor: PC.startText }}
            onChange={(patch) => {
              patchMarker("startMarker", patch);
            }}
            linkTargets={{
              markerEnabled: "startMarker.markerEnabled",
              shape: "startMarker.shape",
              cornerStyle: "startMarker.cornerStyle",
              size: "startMarker.size",
              sizeAdaptation: "startMarker.sizeAdaptation",
              fillColor: "startMarker.fillColor",
              borderColor: "startMarker.borderColor",
              borderWidth: "startMarker.borderWidth",
              gapWidth: "startMarker.gapWidth",
              textEnabled: "startMarker.textEnabled",
              textFont: "startMarker.textFont",
              textSize: "startMarker.textSize",
              textMargin: "startMarker.textMargin",
              textColor: "startMarker.textColor",
            }}
          />
          <MarkerSettingsGroup
            title={m["image_export.vector_by_walls.markers_finish"]()}
            sectionId="markers_finish"
            textFitKind="finish"
            isExpanded={isExpanded}
            onToggle={toggleSection}
            showTextSection
            showMarkerToggle
            settings={settings.finishMarker}
            priorityColors={{ fillColor: [finishBorder, finishText, startFill, startBorder, corridor], borderColor: [finishFill, finishText, startBorder, startFill, corridor], textColor: [finishFill, finishBorder, startText, corridor, bg] }}
            defaultColors={{ fillColor: D.finishMarker.fillColor, borderColor: D.finishMarker.borderColor, textColor: D.finishMarker.textColor }}
            fields={{ fillColor: PC.finishFill, borderColor: PC.finishBorder, textColor: PC.finishText }}
            onChange={(patch) => {
              patchMarker("finishMarker", patch);
            }}
            linkTargets={{
              markerEnabled: "finishMarker.markerEnabled",
              shape: "finishMarker.shape",
              cornerStyle: "finishMarker.cornerStyle",
              size: "finishMarker.size",
              sizeAdaptation: "finishMarker.sizeAdaptation",
              fillColor: "finishMarker.fillColor",
              borderColor: "finishMarker.borderColor",
              borderWidth: "finishMarker.borderWidth",
              gapWidth: "finishMarker.gapWidth",
              textEnabled: "finishMarker.textEnabled",
              textFont: "finishMarker.textFont",
              textSize: "finishMarker.textSize",
              textMargin: "finishMarker.textMargin",
              textColor: "finishMarker.textColor",
            }}
          />
        </div>
        );
      })()}

      {gate("oneWays") && (
        <>
          <div style={styles.divider} />

          <SectionHeader
            label={m["image_export.vector_by_walls.section_one_ways"]()}
            expanded={isExpanded("one_ways")}
            onToggle={() => toggleSection("one_ways")}
          />
          {isExpanded("one_ways") && (
            <div style={styles.block}>
              <LinkedColorRow
                label={m["image_export.vector_by_corridors.one_way_color"]()}
                color={settings.oneWayColor}
                onChange={(color) => patchOneWaySettings({ oneWayColor: color })}
                defaultColor={D.oneWayColor}
                field={PC.oneWaysMarker}
                priorityColors={[bg, corridor]}
                linkTarget="oneWayColor"
              />
              <LinkedSliderRow
                label={m["image_export.vector_by_corridors.one_way_count"]()}
                value={settings.oneWayCount}
                onChange={(v) => patchOneWaySettings({ oneWayCount: v })}
                min={1}
                max={10}
                step={1}
                format={(v) => String(v)}
                linkTarget="oneWayCount"
              />
              <LinkedSliderRow
                label={m["image_export.vector_by_corridors.one_way_thickness"]()}
                value={settings.oneWayThickness}
                onChange={(v) => patchOneWaySettings({ oneWayThickness: v })}
                min={1}
                max={TILE_SIZE / 4}
                step={1}
                format={(v) => String(v)}
                linkTarget="oneWayThickness"
              />
              <LinkedSliderRow
                label={m["image_export.vector_by_corridors.one_way_gap"]()}
                value={settings.oneWayGap}
                onChange={(v) => patchOneWaySettings({ oneWayGap: v })}
                min={0}
                max={TILE_SIZE / 4}
                step={1}
                format={(v) => String(v)}
                linkTarget="oneWayGap"
              />
              <LinkedSliderRow
                label={m["image_export.vector_by_corridors.one_way_width"]()}
                value={settings.oneWayWidth}
                onChange={(v) => patchOneWaySettings({ oneWayWidth: v })}
                min={0.01}
                max={1}
                step={0.01}
                format={(v) => v.toFixed(2)}
                linkTarget="oneWayWidth"
              />
              <LinkedSliderRow
                label={m["image_export.vector_by_corridors.one_way_length"]()}
                value={settings.oneWayLength}
                onChange={(v) => patchOneWaySettings({ oneWayLength: v })}
                min={0.1}
                max={1}
                step={0.1}
                format={(v) => v.toFixed(1)}
                linkTarget="oneWayLength"
              />
              <LinkedSelectRow
                label={m["image_export.vector_by_corridors.one_way_join"]()}
                value={settings.oneWayJoin}
                options={[
                  { value: "round", label: m["image_export.vector_by_walls.wall_join_round"]() },
                  { value: "miter", label: m["image_export.vector_by_walls.wall_join_miter"]() },
                ]}
                onChange={(join) => patchOneWaySettings({ oneWayJoin: join })}
                linkTarget="oneWayJoin"
              />
            </div>
          )}
        </>
      )}

      {gate("teleports") && (
        <>
          <div style={styles.divider} />

          <SectionHeader
            label={m["image_export.vector_by_walls.section_teleports"]()}
            expanded={isExpanded("teleports")}
            onToggle={() => toggleSection("teleports")}
          />
          {isExpanded("teleports") && (
            <TeleportSettingsSection
              settings={settings}
              onChange={patchTeleportSettings}
              groupOverrides={settings.teleportGroupOverrides}
              onGroupOverrideChange={setTeleportGroupOverride}
              onGroupOverridesPatch={patchTeleportGroupOverrides}
              teleportGroups={teleportGroups}
              teleportCollisionKeys={teleportCollisionKeys}
                            linkTargets={{
                lineCornerStyle: "teleportMarker.cornerStyle",
                lineShape: "teleportMarker.shape",
                lineSize: "teleportMarker.size",
                lineSizeAdaptation: "teleportMarker.sizeAdaptation",
                edgeColor: "teleportMarker.fillColor",
                edgeBorderColor: "teleportMarker.borderColor",
                edgeBorderWidth: "teleportMarker.borderWidth",
                edgeGapWidth: "teleportMarker.gapWidth",
                connectorStyle: null,
                connectorCornerStyle: "teleportConnectorCornerStyle",
                avoidFieldExit: "teleportAvoidFieldExit",
                throughSeams: "teleportThroughSeams",
                curveDirection: "teleportCurveDirection",
                curveStrength: "teleportCurveStrength",
                mergeMode: "teleportMergeMode",
                connectorColor: "teleportConnectorColor",
                connectorWidth: null,
                connectorGapWidth: "teleportConnectorGapWidth",
                arrowMode: null,
                arrowPeriod: null,
                arrowSize: null,
                floorBadgeShape: "teleportFloorBadge.shape",
                floorBadgeLabelType: "teleportFloorBadge.labelType",
                floorBadgeSize: "teleportFloorBadge.size",
                floorBadgeSizeAdaptation: "teleportFloorBadge.sizeAdaptation",
                floorBadgeFillColor: "teleportFloorBadge.fillColor",
                floorBadgeBorderColor: "teleportFloorBadge.borderColor",
                floorBadgeTextColor: "teleportFloorBadge.textColor",
                floorBadgeBorderWidth: "teleportFloorBadge.borderWidth",
                floorBadgeCornerStyle: "teleportFloorBadge.cornerStyle",
                floorBadgeGapWidth: "teleportFloorBadge.gapWidth",
                floorBadgeTextSize: "teleportFloorBadge.textSize",
                floorBadgeTextMargin: "teleportFloorBadge.textMargin",
                floorBadgeTextFont: "teleportFloorBadge.textFont",
                groupCustomization: "teleportGroupCustomization",
              }}
              edgeColorPriority={[PC.teleportEdgeBorder.at(settings.teleportMarker.borderColor), PC.teleportConnector.at(settings.teleportConnectorColor), ...tpBadges, corridor]}
              edgeBorderColorPriority={[PC.teleportEdge.at(settings.teleportMarker.fillColor), PC.teleportConnector.at(settings.teleportConnectorColor), ...tpBadges, corridor]}
              connectorColorPriority={[PC.teleportEdge.at(settings.teleportMarker.fillColor), PC.teleportEdgeBorder.at(settings.teleportMarker.borderColor), ...tpBadges, corridor]}
              floorBadgeFillColorPriority={[...tpBadges, PC.teleportEdge.at(settings.teleportMarker.fillColor), PC.teleportEdgeBorder.at(settings.teleportMarker.borderColor), PC.teleportConnector.at(settings.teleportConnectorColor), corridor]}
              floorBadgeBorderColorPriority={[...tpBadges, PC.teleportEdge.at(settings.teleportMarker.fillColor), PC.teleportEdgeBorder.at(settings.teleportMarker.borderColor), PC.teleportConnector.at(settings.teleportConnectorColor), corridor]}
              floorBadgeTextColorPriority={[...tpBadges, PC.teleportEdge.at(settings.teleportMarker.fillColor), PC.teleportEdgeBorder.at(settings.teleportMarker.borderColor), PC.teleportConnector.at(settings.teleportConnectorColor), corridor, bg]}
              edgeColorDefault={D.teleportMarker.fillColor}
              edgeBorderColorDefault={D.teleportMarker.borderColor}
              connectorColorDefault={D.teleportConnectorColor}
              floorBadgeFillColorDefault={D.teleportFloorBadge.fillColor}
              floorBadgeBorderColorDefault={D.teleportFloorBadge.borderColor}
              floorBadgeTextColorDefault={D.teleportFloorBadge.textColor}
              edgeColorField={PC.teleportEdge}
              edgeBorderColorField={PC.teleportEdgeBorder}
              connectorColorField={PC.teleportConnector}
              floorBadgeFillColorField={PC.teleportBadgeFill}
              floorBadgeBorderColorField={PC.teleportBadgeBorder}
              floorBadgeTextColorField={PC.teleportBadgeText}
            />
          )}
        </>
      )}

      {gate("verticalSection") && (
        <>
          <div style={styles.divider} />

          <SectionHeader
            label={m["image_export.vector_by_walls.section_vertical"]()}
            expanded={isExpanded("vertical")}
            onToggle={() => toggleSection("vertical")}
          />
          {isExpanded("vertical") && (
            <div style={styles.block}>
              {gate("elevators") && (
                <LinkedToggleRow
                  label={m["image_export.vector_by_walls.replace_two_floor_elevators_with_stairs"]()}
                  checked={settings.replaceTwoFloorElevatorsWithStairs}
                  onChange={(replaceTwoFloorElevatorsWithStairs) => patchVerticalSettings({ replaceTwoFloorElevatorsWithStairs })}
                  linkTarget="replaceTwoFloorElevatorsWithStairs"
                />
              )}

              <div style={styles.subGroupWrap}>
                <SectionHeader
                  label={m["image_export.vector_by_walls.vertical_subsection_shared_style"]()}
                  expanded={isExpanded("vertical_shared_style")}
                  onToggle={() => toggleSection("vertical_shared_style")}
                />
                {isExpanded("vertical_shared_style") && (
                <div style={styles.subGroup}>
                  <div style={styles.subGroupWrap}>
                    <div style={styles.subHeader}>{m["image_export.vector_by_walls.vertical_subsection_marker"]()}</div>
                    <div style={styles.subGroup}>
                      <LinkedSelectRow
                        label={m["image_export.vector_by_walls.marker_shape"]()}
                        value={settings.verticalShape}
                        options={markerShapeSelectOptions()}
                        onChange={(verticalShape) => patchVerticalSharedStyle({ verticalShape })}
                        linkTarget="verticalShape"
                      />
                      <LinkedSelectRow
                        label={m["image_export.vector_by_walls.marker_corner_style"]()}
                        value={settings.verticalCornerStyle}
                        options={[
                                                    { value: "miter", label: m["image_export.vector_by_walls.corner_style_sharp"]() },
{ value: "round", label: m["image_export.vector_by_walls.corner_style_round"]() },
                        ]}
                        onChange={(verticalCornerStyle) => patchVerticalSharedStyle({ verticalCornerStyle })}
                        linkTarget="verticalCornerStyle"
                      />
                      <LinkedSliderRow
                        label={m["image_export.vector_by_walls.marker_size"]()}
                        value={settings.verticalSize}
                        onChange={(verticalSize) => patchVerticalSharedStyle({ verticalSize })}
                        min={0.1 * TILE_SIZE}
                        max={TILE_SIZE}
                        step={1}
                        format={(v) => String(Math.round(v))}
                        linkTarget="verticalSize"
                      />
                      <SizeAdaptationRow value={settings.verticalSizeAdaptation} onChange={(verticalSizeAdaptation) => patchVerticalSharedStyle({ verticalSizeAdaptation })} linkTarget="verticalSizeAdaptation" />
                      <LinkedColorRow
                        label={m["image_export.vector_by_walls.marker_fill_color"]()}
                        color={settings.verticalFillColor}
                        onChange={(verticalFillColor) => patchVerticalSharedStyle({ verticalFillColor })}
                        priorityColors={[PC.verticalArrow.at(settings.verticalArrowColor), corridor]}
                        defaultColor={D.verticalFillColor}
                        field={PC.verticalFill}
                        linkTarget="verticalFillColor"
                      />
                      <LinkedColorRow
                        label={m["image_export.vector_by_walls.marker_border_color"]()}
                        color={settings.verticalBorderColor}
                        onChange={(verticalBorderColor) => patchVerticalSharedStyle({ verticalBorderColor })}
                        priorityColors={[PC.verticalFill.at(settings.verticalFillColor), PC.verticalArrow.at(settings.verticalArrowColor), corridor]}
                        defaultColor={D.verticalBorderColor}
                        field={PC.verticalBorder}
                        linkTarget="verticalBorderColor"
                      />
                      <LinkedSliderRow
                        label={m["image_export.vector_by_walls.marker_border_width"]()}
                        value={settings.verticalBorderWidth}
                        onChange={(verticalBorderWidth) => patchVerticalSharedStyle({ verticalBorderWidth })}
                        min={0}
                        max={10}
                        step={1}
                        format={(v) => String(v)}
                        linkTarget="verticalBorderWidth"
                      />
                      <LinkedSliderRow
                        label={m["image_export.vector_by_walls.marker_gap_width"]()}
                        value={settings.verticalGapWidth}
                        onChange={(verticalGapWidth) => patchVerticalSharedStyle({ verticalGapWidth })}
                        min={0}
                        max={10}
                        step={1}
                        format={(v) => String(v)}
                        linkTarget="verticalGapWidth"
                      />
                    </div>
                  </div>

                  <div style={styles.subGroupWrap}>
                    <div style={styles.subHeader}>{m["image_export.vector_by_walls.vertical_subsection_arrows"]()}</div>
                    <div style={styles.subGroup}>
                      <LinkedColorRow
                        label={m["image_export.vector_by_walls.vertical_arrow_color"]()}
                        color={settings.verticalArrowColor}
                        onChange={(verticalArrowColor) => patchVerticalSharedStyle({ verticalArrowColor })}
                        priorityColors={[PC.verticalFill.at(settings.verticalFillColor), corridor, bg]}
                        defaultColor={D.verticalArrowColor}
                        field={PC.verticalArrow}
                        linkTarget="verticalArrowColor"
                      />
                      <LinkedSliderRow
                        label={m["image_export.vector_by_walls.vertical_arrow_size"]()}
                        value={settings.verticalArrowSize}
                        onChange={(verticalArrowSize) => patchVerticalSharedStyle({ verticalArrowSize })}
                        min={0.2}
                        max={1}
                        step={0.05}
                        format={(v) => v.toFixed(2)}
                        linkTarget="verticalArrowSize"
                      />
                      <LinkedSelectRow
                        label={m["image_export.vector_by_walls.vertical_arrow_style"]()}
                        value={settings.verticalArrowStyle}
                        options={[
                          { value: "triangle" as VerticalArrowStyle, label: m["image_export.vector_by_walls.one_way_pattern_triangle"]() },
                          { value: "chevron" as VerticalArrowStyle, label: m["image_export.vector_by_walls.one_way_pattern_chevron"]() },
                          { value: "arrow" as VerticalArrowStyle, label: m["image_export.vector_by_walls.one_way_pattern_arrow"]() },
                          { value: "sign" as VerticalArrowStyle, label: m["image_export.vector_by_walls.vertical_arrow_style_sign"]() },
                        ]}
                        onChange={(verticalArrowStyle) => patchVerticalSharedStyle({ verticalArrowStyle })}
                        linkTarget="verticalArrowStyle"
                      />
                      <LinkedSelectRow
                        label={m["image_export.vector_by_walls.vertical_arrow_corner_style"]()}
                        value={settings.verticalArrowCornerStyle}
                        options={[
                          { value: "round", label: m["image_export.vector_by_walls.wall_join_round"]() },
                          { value: "miter", label: m["image_export.vector_by_walls.wall_join_miter"]() },
                        ]}
                        onChange={(verticalArrowCornerStyle) => patchVerticalSharedStyle({ verticalArrowCornerStyle })}
                        linkTarget="verticalArrowCornerStyle"
                      />
                    </div>
                  </div>
                </div>
                )}
              </div>

              <div style={styles.subGroupWrap}>
                  <SectionHeader label={m["image_export.vector_by_walls.two_way_passage_marker"]()} expanded={isExpanded("vertical_two_way") && gate("twoWayPassages")} disabled={!gate("twoWayPassages")} onToggle={() => toggleSection("vertical_two_way")} />
                  {isExpanded("vertical_two_way") && gate("twoWayPassages") && (
                  <div style={styles.subGroup}>
                    <div style={styles.subGroupWrap}>
                      <div style={styles.subHeader}>{m["image_export.vector_by_walls.vertical_subsection_marker"]()}</div>
                      <div style={styles.subGroup}>
                        <MarkerSettingsGroup
                          title=""
                          showTextSection={false}
                          settings={settings.twoWayPassageMarker}
                          priorityColors={{
                            fillColor: [PC.twoWayBorder.at(settings.twoWayPassageMarker.borderColor), PC.twoWayArrow.at(settings.twoWayArrowColor), ...vOneWay, ...vElevator, ...vTail],
                            borderColor: [PC.twoWayFill.at(settings.twoWayPassageMarker.fillColor), PC.twoWayArrow.at(settings.twoWayArrowColor), ...vOneWay, ...vElevator, ...vTail],
                          }}
                          defaultColors={{ fillColor: D.twoWayPassageMarker.fillColor, borderColor: D.twoWayPassageMarker.borderColor }}
                          fields={{
                            fillColor: PC.twoWayFill,
                            borderColor: PC.twoWayBorder,
                          }}
                          onChange={(patch) => {
                            patchMarker("twoWayPassageMarker", patch);
                          }}
                          linkTargets={{
                            shape: "twoWayPassageMarker.shape",
                            cornerStyle: "twoWayPassageMarker.cornerStyle",
                            size: "twoWayPassageMarker.size",
                            sizeAdaptation: "twoWayPassageMarker.sizeAdaptation",
                            fillColor: "twoWayPassageMarker.fillColor",
                            borderColor: "twoWayPassageMarker.borderColor",
                            borderWidth: "twoWayPassageMarker.borderWidth",
                            gapWidth: "twoWayPassageMarker.gapWidth",
                            textEnabled: null,
                            textSize: null,
                            textMargin: null,
                            textColor: null,
                          }}
                        />
                      </div>
                    </div>
                    <div style={styles.subGroupWrap}>
                      <div style={styles.subHeader}>{m["image_export.vector_by_walls.vertical_subsection_arrows"]()}</div>
                      <div style={styles.subGroup}>
                        <LinkedColorRow
                          label={m["image_export.vector_by_walls.vertical_arrow_color"]()}
                          color={settings.twoWayArrowColor}
                          onChange={(twoWayArrowColor) => patchVerticalSettings({ twoWayArrowColor })}
                          priorityColors={[PC.twoWayFill.at(settings.twoWayPassageMarker.fillColor), PC.twoWayBorder.at(settings.twoWayPassageMarker.borderColor), ...vOneWay, ...vElevator, ...vTailBg]}
                          defaultColor={D.twoWayArrowColor}
                          field={PC.twoWayArrow}
                          linkTarget="twoWayArrowColor"
                        />
                        <LinkedSliderRow
                          label={m["image_export.vector_by_walls.vertical_arrow_size"]()}
                          value={settings.twoWayArrowSize}
                          onChange={(twoWayArrowSize) => patchVerticalSettings({ twoWayArrowSize })}
                          min={0.2}
                          max={1}
                          step={0.05}
                          format={(v) => v.toFixed(2)}
                          linkTarget="twoWayArrowSize"
                        />
                        <LinkedSelectRow
                          label={m["image_export.vector_by_walls.vertical_arrow_style"]()}
                          value={settings.twoWayArrowStyle}
                          options={[
                            { value: "triangle" as VerticalArrowStyle, label: m["image_export.vector_by_walls.one_way_pattern_triangle"]() },
                            { value: "chevron" as VerticalArrowStyle, label: m["image_export.vector_by_walls.one_way_pattern_chevron"]() },
                            { value: "arrow" as VerticalArrowStyle, label: m["image_export.vector_by_walls.one_way_pattern_arrow"]() },
                            { value: "sign" as VerticalArrowStyle, label: m["image_export.vector_by_walls.vertical_arrow_style_sign"]() },
                          ]}
                          onChange={(twoWayArrowStyle) => patchVerticalSettings({ twoWayArrowStyle })}
                          linkTarget="twoWayArrowStyle"
                        />
                        <LinkedSelectRow
                          label={m["image_export.vector_by_walls.vertical_arrow_corner_style"]()}
                          value={settings.twoWayArrowCornerStyle}
                          options={[
                            { value: "round", label: m["image_export.vector_by_walls.wall_join_round"]() },
                            { value: "miter", label: m["image_export.vector_by_walls.wall_join_miter"]() },
                          ]}
                          onChange={(twoWayArrowCornerStyle) => patchVerticalSettings({ twoWayArrowCornerStyle })}
                          linkTarget="twoWayArrowCornerStyle"
                        />
                      </div>
                    </div>
                  </div>
                )}
                </div>

              <div style={styles.subGroupWrap}>
                  <SectionHeader label={m["image_export.vector_by_walls.one_way_passage_marker"]()} expanded={isExpanded("vertical_one_way") && gate("oneWayPassages")} disabled={!gate("oneWayPassages")} onToggle={() => toggleSection("vertical_one_way")} />
                  {isExpanded("vertical_one_way") && gate("oneWayPassages") && (
                  <div style={styles.subGroup}>
                    <div style={styles.subGroupWrap}>
                      <div style={styles.subHeader}>{m["image_export.vector_by_walls.vertical_subsection_marker"]()}</div>
                      <div style={styles.subGroup}>
                        <MarkerSettingsGroup
                          title=""
                          showTextSection={false}
                          settings={settings.oneWayPassageMarker}
                          priorityColors={{
                            fillColor: [PC.oneWayBorder.at(settings.oneWayPassageMarker.borderColor), PC.oneWayArrow.at(settings.oneWayArrowColor), ...vTwoWay, ...vElevator, ...vTail],
                            borderColor: [PC.oneWayFill.at(settings.oneWayPassageMarker.fillColor), PC.oneWayArrow.at(settings.oneWayArrowColor), ...vTwoWay, ...vElevator, ...vTail],
                          }}
                          defaultColors={{ fillColor: D.oneWayPassageMarker.fillColor, borderColor: D.oneWayPassageMarker.borderColor }}
                          fields={{
                            fillColor: PC.oneWayFill,
                            borderColor: PC.oneWayBorder,
                          }}
                          onChange={(patch) => {
                            patchMarker("oneWayPassageMarker", patch);
                          }}
                          linkTargets={{
                            shape: "oneWayPassageMarker.shape",
                            cornerStyle: "oneWayPassageMarker.cornerStyle",
                            size: "oneWayPassageMarker.size",
                            sizeAdaptation: "oneWayPassageMarker.sizeAdaptation",
                            fillColor: "oneWayPassageMarker.fillColor",
                            borderColor: "oneWayPassageMarker.borderColor",
                            borderWidth: "oneWayPassageMarker.borderWidth",
                            gapWidth: "oneWayPassageMarker.gapWidth",
                            textEnabled: null,
                            textSize: null,
                            textMargin: null,
                            textColor: null,
                          }}
                        />
                      </div>
                    </div>
                    <div style={styles.subGroupWrap}>
                      <div style={styles.subHeader}>{m["image_export.vector_by_walls.vertical_subsection_arrows"]()}</div>
                      <div style={styles.subGroup}>
                        <LinkedColorRow
                          label={m["image_export.vector_by_walls.vertical_arrow_color"]()}
                          color={settings.oneWayArrowColor}
                          onChange={(oneWayArrowColor) => patchVerticalSettings({ oneWayArrowColor })}
                          priorityColors={[PC.oneWayFill.at(settings.oneWayPassageMarker.fillColor), PC.oneWayBorder.at(settings.oneWayPassageMarker.borderColor), ...vTwoWay, ...vElevator, ...vTailBg]}
                          defaultColor={D.oneWayArrowColor}
                          field={PC.oneWayArrow}
                          linkTarget="oneWayArrowColor"
                        />
                        <LinkedSliderRow
                          label={m["image_export.vector_by_walls.vertical_arrow_size"]()}
                          value={settings.oneWayArrowSize}
                          onChange={(oneWayArrowSize) => patchVerticalSettings({ oneWayArrowSize })}
                          min={0.2}
                          max={1}
                          step={0.05}
                          format={(v) => v.toFixed(2)}
                          linkTarget="oneWayArrowSize"
                        />
                        <LinkedSelectRow
                          label={m["image_export.vector_by_walls.vertical_arrow_style"]()}
                          value={settings.oneWayArrowStyle}
                          options={[
                            { value: "triangle" as VerticalArrowStyle, label: m["image_export.vector_by_walls.one_way_pattern_triangle"]() },
                            { value: "chevron" as VerticalArrowStyle, label: m["image_export.vector_by_walls.one_way_pattern_chevron"]() },
                            { value: "arrow" as VerticalArrowStyle, label: m["image_export.vector_by_walls.one_way_pattern_arrow"]() },
                            { value: "sign" as VerticalArrowStyle, label: m["image_export.vector_by_walls.vertical_arrow_style_sign"]() },
                          ]}
                          onChange={(oneWayArrowStyle) => patchVerticalSettings({ oneWayArrowStyle })}
                          linkTarget="oneWayArrowStyle"
                        />
                        <LinkedSelectRow
                          label={m["image_export.vector_by_walls.vertical_arrow_corner_style"]()}
                          value={settings.oneWayArrowCornerStyle}
                          options={[
                            { value: "round", label: m["image_export.vector_by_walls.wall_join_round"]() },
                            { value: "miter", label: m["image_export.vector_by_walls.wall_join_miter"]() },
                          ]}
                          onChange={(oneWayArrowCornerStyle) => patchVerticalSettings({ oneWayArrowCornerStyle })}
                          linkTarget="oneWayArrowCornerStyle"
                        />
                      </div>
                    </div>
                  </div>
                )}
                </div>

              <div style={styles.subGroupWrap}>
                  <SectionHeader label={m["image_export.vector_by_walls.elevator_marker"]()} expanded={isExpanded("vertical_elevator") && gate("elevators")} disabled={!gate("elevators")} onToggle={() => toggleSection("vertical_elevator")} />
                  {isExpanded("vertical_elevator") && gate("elevators") && (
                  <div style={styles.subGroup}>
                    <CollapsibleSubGroup id="vertical_elevator_marker" label={m["image_export.vector_by_walls.vertical_subsection_marker"]()} isExpanded={isExpanded} onToggle={toggleSection}>
                      <MarkerSettingsGroup
                        title=""
                        showTextSection={false}
                        settings={settings.elevatorMarker}
                        priorityColors={{
                          fillColor: [PC.elevatorBorder.at(settings.elevatorMarker.borderColor), PC.elevatorArrow.at(settings.elevatorArrowColor), ...badges, ...vTwoWay, ...vOneWay, ...vTail],
                          borderColor: [PC.elevatorFill.at(settings.elevatorMarker.fillColor), PC.elevatorArrow.at(settings.elevatorArrowColor), ...badges, ...vTwoWay, ...vOneWay, ...vTail],
                        }}
                        defaultColors={{ fillColor: D.elevatorMarker.fillColor, borderColor: D.elevatorMarker.borderColor }}
                        fields={{
                          fillColor: PC.elevatorFill,
                          borderColor: PC.elevatorBorder,
                        }}
                        onChange={(patch) => {
                          patchMarker("elevatorMarker", patch);
                        }}
                        linkTargets={{
                          shape: "elevatorMarker.shape",
                          cornerStyle: "elevatorMarker.cornerStyle",
                          size: "elevatorMarker.size",
                          sizeAdaptation: "elevatorMarker.sizeAdaptation",
                          fillColor: "elevatorMarker.fillColor",
                          borderColor: "elevatorMarker.borderColor",
                          borderWidth: "elevatorMarker.borderWidth",
                          gapWidth: "elevatorMarker.gapWidth",
                          textEnabled: null,
                          textSize: null,
                          textMargin: null,
                          textColor: null,
                        }}
                      />
                    </CollapsibleSubGroup>

                    <CollapsibleSubGroup id="vertical_elevator_arrows" label={m["image_export.vector_by_walls.vertical_subsection_arrows"]()} isExpanded={isExpanded} onToggle={toggleSection}>
                      <LinkedColorRow
                        label={m["image_export.vector_by_walls.vertical_arrow_color"]()}
                        color={settings.elevatorArrowColor}
                        onChange={(elevatorArrowColor) => patchVerticalSettings({ elevatorArrowColor })}
                        priorityColors={[PC.elevatorFill.at(settings.elevatorMarker.fillColor), PC.elevatorBorder.at(settings.elevatorMarker.borderColor), ...badges, ...vTwoWay, ...vOneWay, ...vTailBg]}
                        defaultColor={D.elevatorArrowColor}
                        field={PC.elevatorArrow}
                        linkTarget="elevatorArrowColor"
                      />
                      <LinkedSliderRow
                        label={m["image_export.vector_by_walls.vertical_arrow_size"]()}
                        value={settings.elevatorArrowSize}
                        onChange={(elevatorArrowSize) => patchVerticalSettings({ elevatorArrowSize })}
                        min={0.2}
                        max={1}
                        step={0.05}
                        format={(v) => v.toFixed(2)}
                        linkTarget="elevatorArrowSize"
                      />
                      <LinkedSelectRow
                        label={m["image_export.vector_by_walls.vertical_arrow_style"]()}
                        value={settings.elevatorArrowStyle}
                        options={[
                          { value: "triangle" as VerticalArrowStyle, label: m["image_export.vector_by_walls.one_way_pattern_triangle"]() },
                          { value: "chevron" as VerticalArrowStyle, label: m["image_export.vector_by_walls.one_way_pattern_chevron"]() },
                          { value: "arrow" as VerticalArrowStyle, label: m["image_export.vector_by_walls.one_way_pattern_arrow"]() },
                          { value: "sign" as VerticalArrowStyle, label: m["image_export.vector_by_walls.vertical_arrow_style_sign"]() },
                        ]}
                        onChange={(elevatorArrowStyle) => patchVerticalSettings({ elevatorArrowStyle })}
                        linkTarget="elevatorArrowStyle"
                      />
                      <LinkedSelectRow
                        label={m["image_export.vector_by_walls.vertical_arrow_corner_style"]()}
                        value={settings.elevatorArrowCornerStyle}
                        options={[
                          { value: "round", label: m["image_export.vector_by_walls.wall_join_round"]() },
                          { value: "miter", label: m["image_export.vector_by_walls.wall_join_miter"]() },
                        ]}
                        onChange={(elevatorArrowCornerStyle) => patchVerticalSettings({ elevatorArrowCornerStyle })}
                        linkTarget="elevatorArrowCornerStyle"
                      />
                    </CollapsibleSubGroup>

                    <ElevatorBadgesSubsection
                      isExpanded={isExpanded}
                      onToggle={toggleSection}
                      settings={settings.elevatorBadges}
                      onChange={patchElevatorBadges}
                      onCornerStyleChange={setElevatorBadgesCornerStyle}
                      linkTargets={{
                        enabled: "elevatorBadges.enabled",
                        labelType: "elevatorBadges.labelType",
                        textFont: "elevatorBadges.textFont",
                        placement: null,
                        shape: "elevatorBadges.shape",
                        cornerStyle: "elevatorBadges.cornerStyle",
                        size: "elevatorBadges.size",
                        distance: "elevatorBadges.distance",
                        startAngle: "elevatorBadges.startAngle",
                        evenDistribution: "elevatorBadges.evenDistribution",
                        backing: "elevatorBadges.backing",
                        gap: "elevatorBadges.gap",
                        gapWidth: "elevatorBadges.gapWidth",
                        fillColor: "elevatorBadges.fillColor",
                        textColor: "elevatorBadges.textColor",
                        borderColor: "elevatorBadges.borderColor",
                        borderWidth: "elevatorBadges.borderWidth",
                        textSize: "elevatorBadges.textSize",
                        textMargin: "elevatorBadges.textMargin",
                      }}
                      fillColorPriority={badgeFillPriority}
                      borderColorPriority={badgeBorderPriority}
                      textColorPriority={badgeTextPriority}
                      fillColorDefault={D.elevatorBadges.fillColor}
                      borderColorDefault={D.elevatorBadges.borderColor}
                      textColorDefault={D.elevatorBadges.textColor}
                      fillColorField={PC.elevatorBadgeFill}
                      borderColorField={PC.elevatorBadgeBorder}
                      textColorField={PC.elevatorBadgeText}
                    />
                  </div>
                )}
                </div>
            </div>
          )}
        </>
      )}

      {gate("splits") && (
        <>
          <div style={styles.divider} />

          <SectionHeader
            label={m["image_export.vector_by_walls.section_splits"]()}
            expanded={isExpanded("splits")}
            onToggle={() => toggleSection("splits")}
          />
          {isExpanded("splits") && (
            <div style={styles.block}>
              {Array.from({ length: maxSplit }, (_, i) => {
                const slotColor = (j: number) => settings.splitNodeColors[j] ?? splitSlotColor(j, canvas.node.splitSlots);
                return (
                  <LinkedColorRow
                    key={i}
                    label={m["image_export.vector_by_walls.split_node_color"]({ index: String(i + 1) })}
                    color={slotColor(i)}
                    onChange={(color) => setSplitNodeColor(i, color)}
                    field={PC.splitNode(i)}
                    defaultColor={D.splitNodeColors[i] ?? splitSlotColor(i, canvas.node.splitSlots)}
                    priorityColors={[
                      ...Array.from({ length: maxSplit }, (_, j) => j).filter((j) => j !== i).map((j) =>
                        PC.splitNode(j).at(slotColor(j)),
                      ),
                      corridor,
                      bg,
                    ]}
                    linkTarget={null}
                  />
                );
              })}
              <LinkedToggleRow
                label={m["image_export.vector_by_walls.split_special_shapes"]()}
                checked={settings.splitSpecialShapes}
                onChange={setSplitSpecialShapes}
                linkTarget="splitSpecialShapes"
              />
              <LinkedSliderRow
                label={m["image_export.vector_by_corridors.split_gap_width"]()}
                value={settings.splitGapWidth}
                onChange={setSplitGapWidth}
                min={0}
                max={MAX_SPLIT_GAP_WIDTH}
                step={1}
                format={(v) => String(v)}
                linkTarget="splitGapWidth"
              />
              <LinkedSliderRow
                label={m["image_export.vector_by_corridors.split_diagonal_bow_amount"]()}
                value={settings.splitDiagonalBowAmount}
                onChange={setSplitDiagonalBowAmount}
                min={0}
                max={1}
                step={0.01}
                format={(v) => v.toFixed(2)}
                linkTarget="splitDiagonalBowAmount"
              />
            </div>
          )}
        </>
      )}

      {gate("markerIndexSource") && (
        <>
          <div style={styles.divider} />

          <SectionHeader
            label={m["image_export.vector_by_walls.section_marker_index"]()}
            expanded={isExpanded("marker_index")}
            onToggle={() => toggleSection("marker_index")}
          />
          {isExpanded("marker_index") && (
            <MarkerIndexSection
              isExpanded={isExpanded}
              onToggle={toggleSection}
              settings={settings.markerIndex}
              onChange={patchMarkerIndex}
              linkTargets={{
                enabled: "markerIndex.enabled",
                coverageSingleFloorTeleport: "markerIndex.coverage.singleFloorTeleport",
                coverageCrossFloorTeleport: "markerIndex.coverage.crossFloorTeleport",
                coverageVerticalPassage: "markerIndex.coverage.verticalPassage",
                coverageElevator: "markerIndex.coverage.elevator",
                labelStyle: "markerIndex.labelStyle",
                textFont: "markerIndex.textFont",
                width: "markerIndex.width",
                textSize: "markerIndex.textSize",
                textMargin: "markerIndex.textMargin",
                height: "markerIndex.height",
                offset: "markerIndex.offset",
                cornerRadius: "markerIndex.cornerRadius",
                gap: "markerIndex.gap",
                borderWidthFromMarker: "markerIndex.borderWidthFromMarker",
                borderWidth: "markerIndex.borderWidth",
                fillColor: "markerIndex.fillColor",
                textColor: "markerIndex.textColor",
                borderColorFromMarker: "markerIndex.borderColorFromMarker",
                borderColor: "markerIndex.borderColor",
              }}
              fillColorPriority={[PC.markerIndexText.at(settings.markerIndex.textColor), PC.markerIndexBorder.at(settings.markerIndex.borderColor), corridor, bg]}
              textColorPriority={[PC.markerIndexFill.at(settings.markerIndex.fillColor), PC.markerIndexBorder.at(settings.markerIndex.borderColor), corridor, bg]}
              borderColorPriority={[PC.markerIndexFill.at(settings.markerIndex.fillColor), PC.markerIndexText.at(settings.markerIndex.textColor), corridor]}
              fillColorDefault={D.markerIndex.fillColor}
              textColorDefault={D.markerIndex.textColor}
              borderColorDefault={D.markerIndex.borderColor}
              fillColorField={PC.markerIndexFill}
              textColorField={PC.markerIndexText}
              borderColorField={PC.markerIndexBorder}
            />
          )}
        </>
      )}

      {renderStyleInfoOpen && (
        <CategoryInfoModal
          title={m["image_export.vector_by_corridors.render_style"]()}
          params={[
            { label: m["image_export.vector_by_corridors.render_style_legacy_line"](), description: m["image_export.vector_by_corridors.render_style_info_line"]() },
            { label: m["image_export.vector_by_corridors.render_style_contour"](), description: m["image_export.vector_by_corridors.render_style_info_contour"]() },
          ]}
          onClose={() => setRenderStyleInfoOpen(false)}
        />
      )}
      <div style={styles.divider} />

      <SectionHeader
        label={m["image_export.navigation.section"]()}
        expanded={isExpanded("navigation")}
        onToggle={() => toggleSection("navigation")}
      />
      {isExpanded("navigation") && (
        <NavigationSection
          onSizeDraft={(size) => setNavigationSizeDraft(size === null ? null : { mode: "vector_by_corridors", size })}
          settings={settings.navigation}
          slots={navigationSlots}
          onChange={patchNavigation}
          linkTargets={{
                mode: null,
                indexing: null,
                coverage: null,
                positioning: null,
                marking: null,
                nodeOffset: "navigation.nodeOffset",
                edgeOffset: "navigation.edgeOffset",
                ignoreUniqueMarkers: null,
                paletteMode: null,
                shapeLayout: null,
                cornerStyle: "navigation.cornerStyle",
                backgroundShape: "navigation.backgroundShape",
                skew: "navigation.skew",
                width: "navigation.width",
                height: "navigation.height",
                cornerRadius: "navigation.cornerRadius",
                gap: "navigation.gap",
                borderWidth: "navigation.borderWidth",
                fillColor: "navigation.fillColor",
                borderColor: "navigation.borderColor",
                shape: "navigation.shape",
                size: "navigation.size",
                symbolColor: "navigation.symbolColor",
                textColor: "navigation.textColor",
                textFont: "navigation.textFont",
                textSize: "navigation.textSize",
                textMargin: "navigation.textMargin",
          }}
          fillColorPriority={[PC.navigationText.at(settings.navigation.textColor), PC.navigationBorder.at(settings.navigation.borderColor), corridor, bg]}
          textColorPriority={[PC.navigationFill.at(settings.navigation.fillColor), PC.navigationBorder.at(settings.navigation.borderColor), corridor, bg]}
          borderColorPriority={[PC.navigationFill.at(settings.navigation.fillColor), PC.navigationText.at(settings.navigation.textColor), corridor, bg]}
          symbolColorPriority={[PC.navigationSymbolBorder.at(settings.navigation.borderColor), corridor, bg]}
          symbolBorderColorPriority={[PC.navigationSymbol.at(settings.navigation.symbolColor), corridor, bg]}
          fillColorDefault={D.navigation.fillColor}
          textColorDefault={D.navigation.textColor}
          borderColorDefault={D.navigation.borderColor}
          symbolColorDefault={D.navigation.symbolColor}
          fillColorField={PC.navigationFill}
          textColorField={PC.navigationText}
          borderColorField={PC.navigationBorder}
          symbolColorField={PC.navigationSymbol}
          symbolBorderColorField={PC.navigationSymbolBorder}
        />
      )}

      {gate("scenarioVariables") && (
        <>
          <div style={styles.divider} />

          <SectionHeader
            label={m["image_export.scenario.section"]()}
            expanded={isExpanded("progress")}
            onToggle={() => toggleSection("progress")}
          />
          {isExpanded("progress") && (
            <div style={styles.block}>
              <CollapsibleSubGroup id="scenario_node_events" label={m["image_export.scenario.events"]()} isExpanded={isExpanded} onToggle={toggleSection}>
                <ScenarioNodeEventsSection
                  settings={settings.scenarioNodeEvents}
                  variableIds={scenarioVariableIds}
                  events={scenarioEventList}
                  resolveLook={(variable) => resolveScenarioVariable(settings, variable)}
                  onChange={patchScenarioNodeEvents}
                  baseColors={[bg, corridor]}
                  isExpanded={isExpanded}
                  onToggle={toggleSection}
                />
              </CollapsibleSubGroup>
              <CollapsibleSubGroup id="scenario_conditions" label={m["image_export.scenario.conditions"]()} isExpanded={isExpanded} onToggle={toggleSection}>
                <ScenarioConditionsSection settings={settings.scenarioConditions} onChange={patchScenarioConditions} baseColors={[bg, corridor]} isExpanded={isExpanded} onToggle={toggleSection} />
              </CollapsibleSubGroup>
            </div>
          )}
        </>
      )}

      <TopologySettingsSection
        expanded={isExpanded("topology")}
        onToggle={() => toggleSection("topology")}
        style={settings}
        defaultColor={D.cutLinesColor}
        priorityColors={[bg, corridor, PC.bgGrid.at(settings.gridColor)]}
        onShow={setShowCutLines}
        onGlueColor={setCutLinesGlueColor}
        onColor={setCutLinesColor}
        cutLinesExpanded={isExpanded("cutLines")}
        onToggleCutLines={() => toggleSection("cutLines")}
        creasesExpanded={isExpanded("creases")}
        onToggleCreases={() => toggleSection("creases")}
        creaseStyle={settings.creases}
        creaseDefaultColor={D.creases.color}
        creasePriorityColors={[bg, corridor, PC.bgGrid.at(settings.gridColor)]}
        onCreasesChange={setCreases}
        glueTabsExpanded={isExpanded("glueTabs")}
        onToggleGlueTabs={() => toggleSection("glueTabs")}
        glueTabStyle={settings.glueTabs}
        glueTabDefaults={D.glueTabs}
        glueTabPriorityColors={[bg, corridor, PC.bgGrid.at(settings.gridColor)]}
        onGlueTabsChange={setGlueTabs}
        edgeMarkersExpanded={isExpanded("edgeMarkers")}
        onToggleEdgeMarkers={() => toggleSection("edgeMarkers")}
        edgeMarkerStyle={settings.edgeMarkers}
        edgeMarkerDefaultColor={D.edgeMarkers.color}
        edgeMarkerPriorityColors={[bg, corridor, PC.bgGrid.at(settings.gridColor)]}
        onEdgeMarkersChange={setEdgeMarkers}
        onEdgeMarkerOverride={setEdgeMarkerOverride}
        onEdgeMarkerOverrides={setEdgeMarkerOverrides}
      />

    </div>
    </TextFitContextProvider>
    </ColorVisibilityProvider>
    </LinkContextProvider>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: { display: "flex", flexDirection: "column", gap: spacing.itemGap, padding: `${inset.panelInsetY}px ${inset.panelInsetX}px` },
  block: { display: "flex", flexDirection: "column", gap: spacing.itemGap, paddingLeft: indent.tree },
  divider: { borderTop: `1px solid ${ui.border.default}`, margin: `${spacing.itemGap}px 0` },
  subGroupWrap: { display: "flex", flexDirection: "column", gap: spacing.itemGap },
  subHeaderRow: { display: "flex", alignItems: "center", gap: spacing.itemGap, cursor: "default", borderRadius: 3 },
  subHeader: { ...typography.body },
  subGroup: { display: "flex", flexDirection: "column", gap: spacing.itemGap, paddingLeft: indent.tree },
};
