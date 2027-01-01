import { postEditScenarioOf } from "../../store/postEditScenario";
import React from "react";
import { useMazeStore } from "../../store/mazeStore";
import type { OneWayPattern, VerticalArrowStyle, RandomWallColorMode } from "../../domain/renderers/types";
import { indent, inset, spacing, typography, ui } from "../../styles/theme";
import { SectionHeader } from "../SectionHeader";
import { LinkedColorRow, LinkedSelectRow, LinkedSliderRow, LinkedToggleRow } from "./LinkedRows";
import { RandomColorSettingsRows } from "./RandomColorSettingsRows";
import { LinkContextProvider, type LinkContextValue } from "./LinkContext";
import { TextFitContextProvider } from "./TextFitContext";
import { splitSlotColor } from "../../domain/colorUtils";
import { canvas } from "../../domain/colorTokens";
import { computeVectorByWallsWarningsAcrossFloors } from "../../pixi/selectors/exportWarnings";
import { ExportZoneContextBar, useEffectiveWallsSettings, useOtherContextOverrides, useZoneRowContext } from "./ExportZoneOverrides";
import { SizeAdaptationRow } from "./SizeAdaptationRow";
import { MarkerSettingsGroup, markerShapeSelectOptions } from "./MarkerSettingsGroup";
import { WaypointOpeningSubsection } from "./WaypointOpeningSubsection";
import { IndicatorGeometryRows } from "./IndicatorGeometryRows";
import { DecorativeLineStyleGroup } from "./DecorativeLineStyleGroup";
import { ElevatorBadgesSubsection } from "./ElevatorBadgesSubsection";
import { CollapsibleSubGroup } from "./CollapsibleSubGroup";
import { MarkerIndexSection } from "./MarkerIndexSection";
import { NavigationSection } from "./NavigationSection";
import { ScenarioNodeEventsSection } from "./ScenarioNodeEventsSection";
import { ScenarioConditionsSection } from "./ScenarioConditionsSection";
import { resolveScenarioVariable } from "../../store/scenarioNodeEventStyle";
import { listScenarioEvents } from "../../domain/selectors/mazeSelectors/scenarioNodeEvents";
import { FloorLabelSection } from "./FloorLabelSection";
import { TeleportSettingsSection } from "./TeleportSettingsSection";
import { useExportPanelModel, useNavigationSlots } from "./useExportPanelModel";
import { useMazeStoreHeldWhileConnectorDrag } from "./useHeldWhileConnectorDrag";
import { manualSlotsShown } from "../../domain/navigationOptions";
import { SharedStyleSection, RendererSettingsDialog } from "./SharedStyleSection";
import type { RenderModeSettingsPanelProps } from "./imageExportRegistry";
import { TopologySettingsSection } from "./TopologySettingsSection";
import { DEFAULT_VECTOR_BY_WALLS_SETTINGS as D } from "../../store/slices/imageExportDefaults";
import { TILE_SIZE } from "../../domain/constants";
import { VECTOR_BY_WALLS_PARAM_REGISTRY } from "../../store/parameterLinksRegistry";
import { ColorVisibilityProvider, LayoutGate } from "../ColorVisibilityContext";
import { PC } from "../../pixi/selectors/projectColorsSelector";
import { BackdropSubsection } from "./BackdropSubsection";
import * as m from "~/paraglide/messages";

/** "Background", "Tiles", "Markers" and "One-ways" sections of the "Vector by walls" render mode's
 * settings panel (GitHub issue #289 for background, #290/#291 for floor/wall settings — folded
 * into one "Tiles" section since both draw on the maze's cells/tiles, unlike background/grid which
 * draw on the viewport — #296 for start/finish markers — #292 for one-ways — all part of #288's
 * epic). Background covers background color, the original behind-maze grid visibility/color, and
 * the independent inside-maze grid visibility/color. Tiles covers the floor's
 * fill color, wall color, corners & ends (round/miter join, paired with a round/square cap) and
 * wall thickness — wall settings applied via `WallStyleOverride` to solid walls, split-junction
 * wall faces and closed-cells fill only (see `renderers/types.ts`), never the faint/background wall
 * styles or split-passage node-identity colors. Markers covers the start/finish marker's shape,
 * fill color, border color and border width, as two plain-label sub-groups ("Start"/"Finish")
 * within the one collapsible section — not two separate `SectionHeader`s, since they're too small
 * to warrant independent collapse. One-ways (placed after Markers, not before, matching the issue's
 * own section order) covers the one-way indicator's pattern (triangle/chevron/arrow —
 * `OneWayStyleOverride`, applied to `WallRenderer`'s plain wall one-ways only, never a split
 * passage's own connector arrow), its own color (always set, no fallback toggle), a border whose
 * color always mirrors the Tiles section's floor color (only its width is settable — `0` draws no
 * border), corners & ends (round/miter join, independent of the Tiles section's own wall join),
 * indicator size (as a fraction of the tile size, geometric scale) and thickness (chevron/arrow's
 * own line width in pixels, independent of size — no effect on the triangle pattern, a filled
 * shape with no line stroke of its own). Defaults are set in `imageExportSlice.ts` to
 * match the editor's normal grid/floor/wall/marker appearance exactly (except the one-way color,
 * which uses a brighter standalone default — GitHub issue #292). Section layout (row gap, divider
 * between sections) mirrors `AnalyticsFeature`'s collapsible sections. */
export function VectorByWallsSettingsPanel({ settingsOpen = false, onSettingsClose = () => {} }: RenderModeSettingsPanelProps) {
  const settings = useEffectiveWallsSettings();
  // The Settings dialog edits the global links, whichever context the panel shows.
  const globalSettings = useMazeStoreHeldWhileConnectorDrag((s) => s.vectorByWallsSettings);
  const zone = useZoneRowContext("walls", settings.links);
  const otherOverrides = useOtherContextOverrides("walls");
  const setBackground = useMazeStore((s) => s.setVectorByWallsBackground);
  const setShowGrid = useMazeStore((s) => s.setVectorByWallsShowGrid);
  const setGridColor = useMazeStore((s) => s.setVectorByWallsGridColor);
  const setShowCutLines = useMazeStore((s) => s.setVectorByWallsShowCutLines);
  const setTrimWallsAtFaceBoundaries = useMazeStore((s) => s.setVectorByWallsTrimWallsAtFaceBoundaries);
  const setCutLinesGlueColor = useMazeStore((s) => s.setVectorByWallsCutLinesGlueColor);
  const setCutLinesColor = useMazeStore((s) => s.setVectorByWallsCutLinesColor);
  const setCreases = useMazeStore((s) => s.setVectorByWallsCreases);
  const setGlueTabs = useMazeStore((s) => s.setVectorByWallsGlueTabs);
  const setEdgeMarkers = useMazeStore((s) => s.setVectorByWallsEdgeMarkers);
  const setEdgeMarkerOverride = useMazeStore((s) => s.setVectorByWallsEdgeMarkerOverride);
  const setEdgeMarkerOverrides = useMazeStore((s) => s.setVectorByWallsEdgeMarkerOverrides);
  const setShowInnerGrid = useMazeStore((s) => s.setVectorByWallsShowInnerGrid);
  const setInnerGridColor = useMazeStore((s) => s.setVectorByWallsInnerGridColor);
  const setFloorColor = useMazeStore((s) => s.setVectorByWallsFloorColor);
  const setShowFloor = useMazeStore((s) => s.setVectorByWallsShowFloor);
  const setSimulateGaps = useMazeStore((s) => s.setVectorByWallsSimulateGaps);
  const setBackdropUrl = useMazeStore((s) => s.setVectorByWallsBackdropUrl);
  const setBackdropFit = useMazeStore((s) => s.setVectorByWallsBackdropFit);
  const setWallColor = useMazeStore((s) => s.setVectorByWallsWallColor);
  const setRandomWallColorMode = useMazeStore((s) => s.setVectorByWallsRandomWallColorMode);
  const setRandomColorPrototype = useMazeStore((s) => s.setVectorByWallsRandomColorPrototype);
  const setRandomHueRange = useMazeStore((s) => s.setVectorByWallsRandomHueRange);
  const setMarkerLayout = useMazeStore((s) => s.setVectorByWallsMarkerLayout);
  const setMarkerScale = useMazeStore((s) => s.setVectorByWallsMarkerScale);
  const setWallJoin = useMazeStore((s) => s.setVectorByWallsWallJoin);
  const setWallThickness = useMazeStore((s) => s.setVectorByWallsWallThickness);
  const setOneWayPattern = useMazeStore((s) => s.setVectorByWallsOneWayPattern);
  const setOneWayColor = useMazeStore((s) => s.setVectorByWallsOneWayColor);
  const setOneWayGapWidth = useMazeStore((s) => s.setVectorByWallsOneWayGapWidth);
  const setOneWayGeometry = useMazeStore((s) => s.setVectorByWallsOneWayGeometry);
  const setOneWayJoin = useMazeStore((s) => s.setVectorByWallsOneWayJoin);
  const patchMarker = useMazeStore((s) => s.patchVectorByWallsMarker);
  const patchOpening = useMazeStore((s) => s.patchVectorByWallsOpening);
  const patchVerticalSettings = useMazeStore((s) => s.patchVectorByWallsVerticalSettings);
  const patchVerticalSharedStyle = useMazeStore((s) => s.patchVectorByWallsVerticalSharedStyle);
  const patchDecorativeLineStyle = useMazeStore((s) => s.patchVectorByWallsDecorativeLineStyle);
  const patchElevatorBadges = useMazeStore((s) => s.patchVectorByWallsElevatorBadges);
  const patchMarkerIndex = useMazeStore((s) => s.patchVectorByWallsMarkerIndexSettings);
  const patchNavigation = useMazeStore((s) => s.patchVectorByWallsNavigationSettings);
  const patchScenarioNodeEvents = useMazeStore((s) => s.patchVectorByWallsScenarioNodeEvents);
  const patchScenarioConditions = useMazeStore((s) => s.patchVectorByWallsScenarioConditions);
  const scenario = useMazeStore((s) => postEditScenarioOf(s));
  const scenarioEventList = React.useMemo(() => listScenarioEvents(scenario), [scenario]);
  const scenarioVariableIds = React.useMemo(() => (scenario?.variables ?? []).map((v) => v.id), [scenario]);
  const setNavigationSizeDraft = useMazeStore((s) => s.setNavigationSizeDraft);
  const patchFloorLabel = useMazeStore((s) => s.patchVectorByWallsFloorLabelSettings);
  const setElevatorBadgesCornerStyle = useMazeStore((s) => s.setVectorByWallsElevatorBadgesCornerStyle);
  const patchTeleportSettings = useMazeStore((s) => s.patchVectorByWallsTeleportSettings);
  const setTeleportGroupOverride = useMazeStore((s) => s.setVectorByWallsTeleportGroupOverride);
  const patchTeleportGroupOverrides = useMazeStore((s) => s.patchVectorByWallsTeleportGroupOverrides);
  const setSplitNodeColor = useMazeStore((s) => s.setVectorByWallsSplitNodeColor);
  const setSplitSpecialShapes = useMazeStore((s) => s.setVectorByWallsSplitSpecialShapes);
  const patchSharedStyle = useMazeStore((s) => s.patchVectorByWallsSharedStyle);
  const resetAllSettings = useMazeStore((s) => s.resetVectorByWallsSettings);
  const setLinkEnabled = useMazeStore((s) => s.setVectorByWallsLinkEnabled);
  const addLink = useMazeStore((s) => s.addVectorByWallsLink);
  const removeLink = useMazeStore((s) => s.removeVectorByWallsLink);

  const {
    floors, activeFloorId, textFit, teleportGroups, teleportCollisionKeys, maxSplit,
    colorVisibility, gate, activePaths, globalActivePaths,
  } = useExportPanelModel(settings, VECTOR_BY_WALLS_PARAM_REGISTRY, "walls", computeVectorByWallsWarningsAcrossFloors, globalSettings);
  const navigationSlots = useNavigationSlots("walls", settings, manualSlotsShown(settings.navigation));

  const sectionsExpanded = useMazeStore((s) => s.vectorByWallsSectionsExpanded);
  const setSectionExpanded = useMazeStore((s) => s.setVectorByWallsSectionExpanded);
  const isExpanded = (id: string) => sectionsExpanded[id] ?? false;
  const toggleSection = (id: string) => setSectionExpanded(id, !isExpanded(id));

  // "Priority" project colors (GitHub issue #503) — sibling colors that matter for a given color
  // decision, pinned to the top of the picker's "Project colors" section. `floorColor` is the
  // near-universal neighbour here (everything except the outer walls sits on the floor); `background`
  // is relevant only where the outer wall meets it, `wallColor` where a marker/indicator abuts a wall.
  const floor = PC.tilesFloor.at(settings.floorColor);
  const wall = PC.tilesWall.at(settings.wallColor);
  const background = PC.bgFill.at(settings.background);
  const onFloor = [floor, wall];

  // Vertical-connection cross-references (GitHub issue #503): every vertical passage / elevator
  // color row prioritizes the full set of the other two vertical kinds' colors, so recoloring one
  // kind to match another is a one-click pick. `[fill, border/accent, arrow]` per kind, in that
  // order. Self is dropped from a row's own list by `ColorPickerPanel`'s field-key match.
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
  // via their vertical shared-style links), then the floor color (the corridor-color analogue this mode
  // has), then (for the rows that already carry it) the background — GitHub issue #503.
  const vShared = [PC.verticalFill.at(settings.verticalFillColor), PC.verticalBorder.at(settings.verticalBorderColor), PC.verticalArrow.at(settings.verticalArrowColor)];
  const vTail = [...vShared, floor];
  const vTailBg = [...vShared, floor, background];
  // Elevator floor-badge fill / text prioritize each other first (they sit one on the other), then
  // every elevator color, then the floor and the background.
  const badgeFillPriority = [PC.elevatorBadgeText.at(settings.elevatorBadges.textColor), ...vElevator, ...vTailBg];
  const badgeBorderPriority = [PC.elevatorBadgeFill.at(settings.elevatorBadges.fillColor), PC.elevatorBadgeText.at(settings.elevatorBadges.textColor), ...vElevator, ...vTailBg];
  const badgeTextPriority = [PC.elevatorBadgeFill.at(settings.elevatorBadges.fillColor), PC.elevatorBadgeBorder.at(settings.elevatorBadges.borderColor), ...vElevator, ...vTailBg];

  return (
    <LinkContextProvider value={{ links: settings.links, registry: VECTOR_BY_WALLS_PARAM_REGISTRY, onSetLinkEnabled: setLinkEnabled, onAddLink: addLink, activePaths, gate, zone, otherOverrides } as unknown as LinkContextValue<string>}>
    <ColorVisibilityProvider value={colorVisibility}>
    <TextFitContextProvider value={textFit}>
    <div style={styles.root}>
      <ExportZoneContextBar mode="walls" />

      {settingsOpen && (
        <RendererSettingsDialog
          onClose={onSettingsClose}
          onResetAll={resetAllSettings}
          settings={globalSettings}
          links={globalSettings.links}
          registry={VECTOR_BY_WALLS_PARAM_REGISTRY}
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
          priorityColors={{ fillColor: [PC.sharedMarkerBorder.at(settings.markerBorderColor), floor, background], borderColor: [PC.sharedMarkerFill.at(settings.markerFillColor), floor, background] }}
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
            priorityColors={[PC.bgGrid.at(settings.gridColor), PC.innerGrid.at(settings.innerGridColor), floor, wall]}
            linkTarget="background"
          />
          <LinkedToggleRow label={m["image_export.vector_by_walls.show_grid"]()} checked={settings.showGrid} onChange={setShowGrid} linkTarget="showGrid" />
          <LinkedColorRow
            label={m["image_export.vector_by_walls.grid_color"]()}
            color={settings.gridColor}
            onChange={setGridColor}
            defaultColor={D.gridColor}
            field={PC.bgGrid}
            priorityColors={[background, PC.innerGrid.at(settings.innerGridColor), wall]}
            linkTarget="gridColor"
          />
          <LinkedToggleRow label={m["image_export.vector_by_walls.show_inner_grid"]()} checked={settings.showInnerGrid} onChange={setShowInnerGrid} linkTarget="showInnerGrid" />
          <LinkedColorRow
            label={m["image_export.vector_by_walls.inner_grid_color"]()}
            color={settings.innerGridColor}
            onChange={setInnerGridColor}
            defaultColor={D.innerGridColor}
            field={PC.innerGrid}
            priorityColors={[floor, wall, background, PC.bgGrid.at(settings.gridColor)]}
            linkTarget="innerGridColor"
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
        label={m["image_export.vector_by_walls.section_tiles"]()}
        expanded={isExpanded("tiles")}
        onToggle={() => toggleSection("tiles")}
      />
      {isExpanded("tiles") && (
        <div style={styles.block}>
          <LinkedColorRow
            label={m["image_export.vector_by_walls.floor_color"]()}
            color={settings.floorColor}
            onChange={setFloorColor}
            defaultColor={D.floorColor}
            field={PC.tilesFloor}
            priorityColors={[wall]}
            linkTarget="floorColor"
          />
          <LinkedToggleRow label={m["image_export.vector_by_walls.show_floor"]()} checked={settings.showFloor} onChange={setShowFloor} linkTarget="showFloor" />
          <LinkedToggleRow
            label={m["image_export.vector_by_walls.random_wall_colors"]()}
            checked={settings.randomWallColorMode !== "off"}
            onChange={(enabled) => setRandomWallColorMode(enabled ? "per_pass" : "off")}
            linkTarget={null}
            zonePath="randomWallColorMode"
            unsupportedHint={m["link_status.unsupported_hint_random_wall_colors"]()}
          />
          {PC.tilesWall.isVisible(colorVisibility) ? (
            <LinkedColorRow
              label={m["image_export.vector_by_walls.wall_color"]()}
              color={settings.wallColor}
              onChange={setWallColor}
              defaultColor={D.wallColor}
              field={PC.tilesWall}
              priorityColors={[floor, background]}
              linkTarget="wallColor"
            />
          ) : (
            <>
            <LinkedSelectRow
              label={m["image_export.vector_by_walls.random_wall_color_mode"]()}
              value={settings.randomWallColorMode}
              options={[
                { value: "per_pass" as RandomWallColorMode, label: m["image_export.vector_by_walls.random_wall_colors_per_segment"]() },
                { value: "per_segment" as RandomWallColorMode, label: m["image_export.vector_by_walls.random_wall_colors_per_pass"]() },
              ]}
              onChange={setRandomWallColorMode}
              linkTarget={null}
              zonePath="randomWallColorMode"
            />
            <RandomColorSettingsRows
              prototype={settings.randomColorPrototype}
              hueMin={settings.randomHueMin}
              hueMax={settings.randomHueMax}
              defaultPrototype={D.randomColorPrototype}
              backgrounds={[settings.floorColor, settings.background]}
              onPrototype={setRandomColorPrototype}
              onHueRange={setRandomHueRange}
            />
            </>
          )}
          <LinkedSelectRow
            label={m["image_export.vector_by_walls.wall_join"]()}
            value={settings.wallJoin}
            options={[
              { value: "round", label: m["image_export.vector_by_walls.wall_join_round"]() },
              { value: "miter", label: m["image_export.vector_by_walls.wall_join_miter"]() },
            ]}
            onChange={setWallJoin}
            linkTarget="wallJoin"
          />
          <LinkedSliderRow
            label={m["image_export.vector_by_walls.wall_thickness"]()}
            value={settings.wallThickness}
            onChange={setWallThickness}
            min={1}
            max={20}
            step={1}
            format={(v) => String(v)}
            linkTarget="wallThickness"
          />
        </div>
      )}

      <div style={styles.divider} />

      {gate("multipleFloors") && (
        <>
          <SectionHeader label={m["image_export.floors.section"]()} expanded={isExpanded("floors")} onToggle={() => toggleSection("floors")} />
          {isExpanded("floors") && (
            <FloorLabelSection
              renderMode="vector_by_walls"
              settings={settings.floorLabel}
              onChange={patchFloorLabel}
              fields={{ fill: PC.floorLabelFill, border: PC.floorLabelBorder, text: PC.floorLabelText }}
              defaults={{ fill: D.floorLabel.fillColor, border: D.floorLabel.borderColor, text: D.floorLabel.textColor }}
              priorities={{
                fill: [PC.floorLabelText.at(settings.floorLabel.textColor), PC.floorLabelBorder.at(settings.floorLabel.borderColor), background],
                border: [PC.floorLabelFill.at(settings.floorLabel.fillColor), PC.floorLabelText.at(settings.floorLabel.textColor), background],
                text: [PC.floorLabelFill.at(settings.floorLabel.fillColor), PC.floorLabelBorder.at(settings.floorLabel.borderColor), floor, background],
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
        expanded={isExpanded("markers")}
        onToggle={() => toggleSection("markers")}
      />
      {isExpanded("markers") && (() => {
        const startFill = PC.startFill.at(settings.startMarker.fillColor);
        const startBorder = PC.startBorder.at(settings.startMarker.borderColor);
        const finishFill = PC.finishFill.at(settings.finishMarker.fillColor);
        const finishBorder = PC.finishBorder.at(settings.finishMarker.borderColor);
        const startText = PC.startText.at(settings.startMarker.textColor ?? D.startMarker.textColor ?? floor.color);
        const finishText = PC.finishText.at(settings.finishMarker.textColor ?? D.finishMarker.textColor ?? floor.color);
        const startArrow = PC.startOpeningArrow.at(settings.startOpening.color);
        const finishArrow = PC.finishOpeningArrow.at(settings.finishOpening.color);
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
            priorityColors={{ fillColor: [startBorder, startText, startArrow, finishFill, finishBorder, finishArrow, floor], borderColor: [startFill, startText, startArrow, finishBorder, finishFill, finishArrow, floor], textColor: [startFill, startBorder, startArrow, finishText, finishArrow, floor] }}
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
          >
            <WaypointOpeningSubsection
              kind="start"
              sectionId="markers_start"
              settings={settings.startOpening}
              onChange={(patch) => patchOpening("startOpening", patch)}
              isExpanded={isExpanded}
              onToggle={toggleSection}
              linkTargets={{ mode: "startOpening.mode", pattern: "startOpening.pattern", color: "startOpening.color", gapWidth: "startOpening.gapWidth", join: "startOpening.join" }}
              field={PC.startOpeningArrow}
              defaultColor={D.startOpening.color}
              priorityColors={[startFill, startBorder, floor, wall]}
            />
          </MarkerSettingsGroup>
          <MarkerSettingsGroup
            title={m["image_export.vector_by_walls.markers_finish"]()}
            sectionId="markers_finish"
            textFitKind="finish"
            isExpanded={isExpanded}
            onToggle={toggleSection}
            showTextSection
            showMarkerToggle
            settings={settings.finishMarker}
            priorityColors={{ fillColor: [finishBorder, finishText, finishArrow, startFill, startBorder, startArrow, floor], borderColor: [finishFill, finishText, finishArrow, startBorder, startFill, startArrow, floor], textColor: [finishFill, finishBorder, finishArrow, startText, startArrow, floor] }}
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
          >
            <WaypointOpeningSubsection
              kind="finish"
              sectionId="markers_finish"
              settings={settings.finishOpening}
              onChange={(patch) => patchOpening("finishOpening", patch)}
              isExpanded={isExpanded}
              onToggle={toggleSection}
              linkTargets={{ mode: "finishOpening.mode", pattern: "finishOpening.pattern", color: "finishOpening.color", gapWidth: "finishOpening.gapWidth", join: "finishOpening.join" }}
              field={PC.finishOpeningArrow}
              defaultColor={D.finishOpening.color}
              priorityColors={[finishFill, finishBorder, floor, wall]}
            />
          </MarkerSettingsGroup>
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
              <LinkedSelectRow
                label={m["image_export.vector_by_walls.one_way_pattern"]()}
                value={settings.oneWayPattern}
                options={[
                  { value: "triangle" as OneWayPattern, label: m["image_export.vector_by_walls.one_way_pattern_triangle"]() },
                  { value: "chevron" as OneWayPattern, label: m["image_export.vector_by_walls.one_way_pattern_chevron"]() },
                  { value: "arrow" as OneWayPattern, label: m["image_export.vector_by_walls.one_way_pattern_arrow"]() },
                ]}
                onChange={setOneWayPattern}
                linkTarget="oneWayPattern"
              />
              <LinkedColorRow
                label={m["image_export.vector_by_walls.one_way_color"]()}
                color={settings.oneWayColor}
                onChange={setOneWayColor}
                defaultColor={D.oneWayColor}
                field={PC.oneWaysMarker}
                priorityColors={[floor, wall]}
                linkTarget="oneWayColor"
              />
              <LinkedSliderRow
                label={m["image_export.vector_by_walls.one_way_gap_width"]()}
                value={settings.oneWayGapWidth}
                onChange={setOneWayGapWidth}
                min={0}
                max={10}
                step={1}
                format={(v) => String(v)}
                linkTarget="oneWayGapWidth"
              />
              <LinkedSelectRow
                label={m["image_export.vector_by_walls.one_way_join"]()}
                value={settings.oneWayJoin}
                options={[
                  { value: "round", label: m["image_export.vector_by_walls.wall_join_round"]() },
                  { value: "miter", label: m["image_export.vector_by_walls.wall_join_miter"]() },
                ]}
                onChange={setOneWayJoin}
                linkTarget="oneWayJoin"
              />
              <IndicatorGeometryRows geometry={settings.oneWayGeometry} onChange={setOneWayGeometry} prefix="oneWayGeometry" />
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
              edgeColorPriority={[PC.teleportEdgeBorder.at(settings.teleportMarker.borderColor), PC.teleportConnector.at(settings.teleportConnectorColor), ...tpBadges, floor]}
              edgeBorderColorPriority={[PC.teleportEdge.at(settings.teleportMarker.fillColor), PC.teleportConnector.at(settings.teleportConnectorColor), ...tpBadges, floor]}
              connectorColorPriority={[PC.teleportEdge.at(settings.teleportMarker.fillColor), PC.teleportEdgeBorder.at(settings.teleportMarker.borderColor), ...tpBadges, floor]}
              floorBadgeFillColorPriority={[...tpBadges, PC.teleportEdge.at(settings.teleportMarker.fillColor), PC.teleportEdgeBorder.at(settings.teleportMarker.borderColor), PC.teleportConnector.at(settings.teleportConnectorColor), floor]}
              floorBadgeBorderColorPriority={[...tpBadges, PC.teleportEdge.at(settings.teleportMarker.fillColor), PC.teleportEdgeBorder.at(settings.teleportMarker.borderColor), PC.teleportConnector.at(settings.teleportConnectorColor), floor]}
              floorBadgeTextColorPriority={[...tpBadges, PC.teleportEdge.at(settings.teleportMarker.fillColor), PC.teleportEdgeBorder.at(settings.teleportMarker.borderColor), PC.teleportConnector.at(settings.teleportConnectorColor), floor]}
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
              <LinkedSelectRow
                label={m["image_export.vector_by_walls.vertical_style"]()}
                value={settings.verticalStyle}
                options={[
                  { value: "abstract", label: m["image_export.vector_by_walls.vertical_style_abstract"]() },
                  { value: "decorative", label: m["image_export.vector_by_walls.vertical_style_decorative"]() },
                ]}
                onChange={(verticalStyle) => patchVerticalSettings({ verticalStyle })}
                linkTarget={null}
              />

              <div style={styles.subGroupWrap}>
                <SectionHeader
                  label={m["image_export.vector_by_walls.vertical_subsection_shared_style"]()}
                  expanded={isExpanded("vertical_shared_style")}
                  onToggle={() => toggleSection("vertical_shared_style")}
                />
                {isExpanded("vertical_shared_style") && (
                <LayoutGate gate="verticalDecorative">
                <div style={styles.subGroup}>
                  <LinkedSliderRow
                    label={m["image_export.vector_by_walls.vertical_shared_style_size"]()}
                    value={settings.verticalDecorativeSize}
                    onChange={(verticalDecorativeSize) => patchVerticalSharedStyle({ verticalDecorativeSize })}
                    min={0.1 * TILE_SIZE}
                    max={TILE_SIZE}
                    step={1}
                    format={(v) => String(Math.round(v))}
                    linkTarget="verticalDecorativeSize"
                  />
                  <SizeAdaptationRow value={settings.verticalDecorativeSizeAdaptation} onChange={(verticalDecorativeSizeAdaptation) => patchVerticalSharedStyle({ verticalDecorativeSizeAdaptation })} linkTarget="verticalDecorativeSizeAdaptation" />
                  <LinkedSliderRow
                    label={m["image_export.vector_by_walls.vertical_shared_style_arrow_size"]()}
                    value={settings.verticalDecorativeArrowSize}
                    onChange={(verticalDecorativeArrowSize) => patchVerticalSharedStyle({ verticalDecorativeArrowSize })}
                    min={0.2}
                    max={1}
                    step={0.05}
                    format={(v) => v.toFixed(2)}
                    linkTarget="verticalDecorativeArrowSize"
                  />
                  <LinkedSliderRow
                    label={m["image_export.vector_by_walls.vertical_shared_style_line_width"]()}
                    value={settings.verticalDecorativeLineWidth}
                    onChange={(verticalDecorativeLineWidth) => patchVerticalSharedStyle({ verticalDecorativeLineWidth })}
                    min={0}
                    max={10}
                    step={1}
                    format={(v) => String(v)}
                    linkTarget="verticalDecorativeLineWidth"
                  />
                  <LinkedColorRow
                    label={m["image_export.vector_by_walls.vertical_shared_style_line_color"]()}
                    color={settings.verticalDecorativeLineColor}
                    onChange={(verticalDecorativeLineColor) => patchVerticalSharedStyle({ verticalDecorativeLineColor })}
                    priorityColors={[wall, floor]}
                    defaultColor={D.verticalDecorativeLineColor}
                    field={PC.verticalDecorLine}
                    linkTarget="verticalDecorativeLineColor"
                  />
                </div>
                </LayoutGate>
                )}
                {isExpanded("vertical_shared_style") && (
                <LayoutGate gate="verticalAbstract">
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
                        priorityColors={[PC.verticalArrow.at(settings.verticalArrowColor), floor]}
                        defaultColor={D.verticalFillColor}
                        field={PC.verticalFill}
                        linkTarget="verticalFillColor"
                      />
                      <LinkedColorRow
                        label={m["image_export.vector_by_walls.marker_border_color"]()}
                        color={settings.verticalBorderColor}
                        onChange={(verticalBorderColor) => patchVerticalSharedStyle({ verticalBorderColor })}
                        priorityColors={[PC.verticalFill.at(settings.verticalFillColor), PC.verticalArrow.at(settings.verticalArrowColor), floor]}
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
                        priorityColors={[PC.verticalFill.at(settings.verticalFillColor), floor, background]}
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
                </LayoutGate>
                )}
              </div>

              <LayoutGate gate="verticalDecorative">
                <div style={styles.subGroupWrap}>
                  <SectionHeader label={m["image_export.vector_by_walls.two_way_passage_marker"]()} expanded={isExpanded("vertical_two_way") && gate("twoWayPassages")} disabled={!gate("twoWayPassages")} onToggle={() => toggleSection("vertical_two_way")} />
                  {isExpanded("vertical_two_way") && gate("twoWayPassages") && (
                  <div style={styles.subGroup}>
                    <DecorativeLineStyleGroup
                      settings={settings.decorativeStairsTwoWay}
                      onChange={(patch) => patchDecorativeLineStyle("decorativeStairsTwoWay", patch)}
                      linkTargets={{ lineColor: "decorativeStairsTwoWay.lineColor", lineWidth: "decorativeStairsTwoWay.lineWidth", size: "decorativeStairsTwoWay.size", sizeAdaptation: "decorativeStairsTwoWay.sizeAdaptation" }}
                      lineColorPriority={onFloor}
                      lineColorDefault={D.decorativeStairsTwoWay.lineColor}
                      lineColorField={PC.decorLineTwoWay}
                    />
                    <div style={styles.subGroupWrap}>
                      <div style={styles.subHeader}>{m["image_export.vector_by_walls.vertical_subsection_arrows"]()}</div>
                      <div style={styles.subGroup}>
                        <LinkedColorRow
                          label={m["image_export.vector_by_walls.vertical_arrow_color"]()}
                          color={settings.decorativeStairsArrowColor}
                          onChange={(decorativeStairsArrowColor) => patchVerticalSettings({ decorativeStairsArrowColor })}
                          priorityColors={[PC.decorLineTwoWay.at(settings.decorativeStairsTwoWay.lineColor), floor]}
                          defaultColor={D.decorativeStairsArrowColor}
                          field={PC.decorArrowTwoWay}
                          linkTarget="decorativeStairsArrowColor"
                        />
                        <LinkedSliderRow
                          label={m["image_export.vector_by_walls.vertical_arrow_size"]()}
                          value={settings.decorativeStairsArrowSize}
                          onChange={(decorativeStairsArrowSize) => patchVerticalSettings({ decorativeStairsArrowSize })}
                          min={0.2}
                          max={1}
                          step={0.05}
                          format={(v) => v.toFixed(2)}
                          linkTarget="decorativeStairsArrowSize"
                        />
                      </div>
                    </div>
                  </div>
                  )}
                </div>
              </LayoutGate>

              <LayoutGate gate="verticalDecorative">
                <div style={styles.subGroupWrap}>
                  <SectionHeader label={m["image_export.vector_by_walls.one_way_passage_marker"]()} expanded={isExpanded("vertical_one_way") && gate("oneWayPassages")} disabled={!gate("oneWayPassages")} onToggle={() => toggleSection("vertical_one_way")} />
                  {isExpanded("vertical_one_way") && gate("oneWayPassages") && (
                  <div style={styles.subGroup}>
                    <DecorativeLineStyleGroup
                      settings={settings.decorativeStairsOneWay}
                      onChange={(patch) => patchDecorativeLineStyle("decorativeStairsOneWay", patch)}
                      linkTargets={{ lineColor: "decorativeStairsOneWay.lineColor", lineWidth: "decorativeStairsOneWay.lineWidth", size: "decorativeStairsOneWay.size", sizeAdaptation: "decorativeStairsOneWay.sizeAdaptation" }}
                      lineColorPriority={onFloor}
                      lineColorDefault={D.decorativeStairsOneWay.lineColor}
                      lineColorField={PC.decorLineOneWay}
                    />
                    <div style={styles.subGroupWrap}>
                      <div style={styles.subHeader}>{m["image_export.vector_by_walls.vertical_subsection_arrows"]()}</div>
                      <div style={styles.subGroup}>
                        <LinkedColorRow
                          label={m["image_export.vector_by_walls.vertical_arrow_color"]()}
                          color={settings.decorativeStairsOneWayArrowColor}
                          onChange={(decorativeStairsOneWayArrowColor) => patchVerticalSettings({ decorativeStairsOneWayArrowColor })}
                          priorityColors={[PC.decorLineOneWay.at(settings.decorativeStairsOneWay.lineColor), floor]}
                          defaultColor={D.decorativeStairsOneWayArrowColor}
                          field={PC.decorArrowOneWay}
                          linkTarget="decorativeStairsOneWayArrowColor"
                        />
                        <LinkedSliderRow
                          label={m["image_export.vector_by_walls.vertical_arrow_size"]()}
                          value={settings.decorativeStairsOneWayArrowSize}
                          onChange={(decorativeStairsOneWayArrowSize) => patchVerticalSettings({ decorativeStairsOneWayArrowSize })}
                          min={0.2}
                          max={1}
                          step={0.05}
                          format={(v) => v.toFixed(2)}
                          linkTarget="decorativeStairsOneWayArrowSize"
                        />
                      </div>
                    </div>
                  </div>
                  )}
                </div>
              </LayoutGate>

              <LayoutGate gate="verticalDecorative">
                <div style={styles.subGroupWrap}>
                  <SectionHeader label={m["image_export.vector_by_walls.elevator_marker"]()} expanded={isExpanded("vertical_elevator") && gate("elevators")} disabled={!gate("elevators")} onToggle={() => toggleSection("vertical_elevator")} />
                  {isExpanded("vertical_elevator") && gate("elevators") && (
                  <div style={styles.subGroup}>
                    <LinkedToggleRow
                      label={m["image_export.vector_by_walls.replace_two_floor_elevators_with_stairs"]()}
                      checked={settings.replaceTwoFloorElevatorsWithStairs}
                      onChange={(replaceTwoFloorElevatorsWithStairs) => patchVerticalSettings({ replaceTwoFloorElevatorsWithStairs })}
                      linkTarget="replaceTwoFloorElevatorsWithStairs"
                    />
                    <DecorativeLineStyleGroup
                      settings={settings.decorativeElevator}
                      onChange={(patch) => patchDecorativeLineStyle("decorativeElevator", patch)}
                      linkTargets={{ lineColor: "decorativeElevator.lineColor", lineWidth: "decorativeElevator.lineWidth", size: "decorativeElevator.size", sizeAdaptation: "decorativeElevator.sizeAdaptation" }}
                      lineColorPriority={onFloor}
                      lineColorDefault={D.decorativeElevator.lineColor}
                      lineColorField={PC.decorLineElevator}
                    />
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
              </LayoutGate>

              <LayoutGate gate="verticalAbstract">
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
              </LayoutGate>

              <LayoutGate gate="verticalAbstract">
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
              </LayoutGate>

              <LayoutGate gate="verticalAbstract">
                <div style={styles.subGroupWrap}>
                  <SectionHeader label={m["image_export.vector_by_walls.elevator_marker"]()} expanded={isExpanded("vertical_elevator") && gate("elevators")} disabled={!gate("elevators")} onToggle={() => toggleSection("vertical_elevator")} />
                  {isExpanded("vertical_elevator") && gate("elevators") && (
                  <div style={styles.subGroup}>
                    <LinkedToggleRow
                      label={m["image_export.vector_by_walls.replace_two_floor_elevators_with_stairs"]()}
                      checked={settings.replaceTwoFloorElevatorsWithStairs}
                      onChange={(replaceTwoFloorElevatorsWithStairs) => patchVerticalSettings({ replaceTwoFloorElevatorsWithStairs })}
                      linkTarget="replaceTwoFloorElevatorsWithStairs"
                    />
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
                          { value: "triangle" as OneWayPattern, label: m["image_export.vector_by_walls.one_way_pattern_triangle"]() },
                          { value: "chevron" as OneWayPattern, label: m["image_export.vector_by_walls.one_way_pattern_chevron"]() },
                          { value: "arrow" as OneWayPattern, label: m["image_export.vector_by_walls.one_way_pattern_arrow"]() },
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
              </LayoutGate>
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
                    floor,
                    wall,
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
              fillColorPriority={[PC.markerIndexText.at(settings.markerIndex.textColor), PC.markerIndexBorder.at(settings.markerIndex.borderColor), floor, background]}
              textColorPriority={[PC.markerIndexFill.at(settings.markerIndex.fillColor), PC.markerIndexBorder.at(settings.markerIndex.borderColor), floor, background]}
              borderColorPriority={[PC.markerIndexFill.at(settings.markerIndex.fillColor), PC.markerIndexText.at(settings.markerIndex.textColor), floor]}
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

      <div style={styles.divider} />

      <SectionHeader
        label={m["image_export.navigation.section"]()}
        expanded={isExpanded("navigation")}
        onToggle={() => toggleSection("navigation")}
      />
      {isExpanded("navigation") && (
        <NavigationSection
          onSizeDraft={(size) => setNavigationSizeDraft(size === null ? null : { mode: "vector_by_walls", size })}
          settings={settings.navigation}
          slots={navigationSlots}
          onChange={patchNavigation}
          linkTargets={{
                mode: null,
                paletteMode: null,
                shapeLayout: null,
                cornerStyle: "navigation.cornerStyle",
                indexing: null,
                coverage: null,
                positioning: null,
                marking: null,
                nodeOffset: "navigation.nodeOffset",
                edgeOffset: "navigation.edgeOffset",
                ignoreUniqueMarkers: null,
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
          fillColorPriority={[PC.navigationText.at(settings.navigation.textColor), PC.navigationBorder.at(settings.navigation.borderColor), floor, background]}
          textColorPriority={[PC.navigationFill.at(settings.navigation.fillColor), PC.navigationBorder.at(settings.navigation.borderColor), floor, background]}
          borderColorPriority={[PC.navigationFill.at(settings.navigation.fillColor), PC.navigationText.at(settings.navigation.textColor), floor, background]}
          symbolColorPriority={[PC.navigationSymbolBorder.at(settings.navigation.borderColor), floor, background]}
          symbolBorderColorPriority={[PC.navigationSymbol.at(settings.navigation.symbolColor), floor, background]}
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
                  baseColors={[background, floor]}
                  isExpanded={isExpanded}
                  onToggle={toggleSection}
                />
              </CollapsibleSubGroup>
              <CollapsibleSubGroup id="scenario_conditions" label={m["image_export.scenario.conditions"]()} isExpanded={isExpanded} onToggle={toggleSection}>
                <ScenarioConditionsSection settings={settings.scenarioConditions} onChange={patchScenarioConditions} baseColors={[background, floor]} isExpanded={isExpanded} onToggle={toggleSection} />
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
        priorityColors={[background, floor, wall, PC.bgGrid.at(settings.gridColor)]}
        onShow={setShowCutLines}
        onTrimWallsAtFaceBoundaries={setTrimWallsAtFaceBoundaries}
        onGlueColor={setCutLinesGlueColor}
        onColor={setCutLinesColor}
        cutLinesExpanded={isExpanded("cutLines")}
        onToggleCutLines={() => toggleSection("cutLines")}
        creasesExpanded={isExpanded("creases")}
        onToggleCreases={() => toggleSection("creases")}
        creaseStyle={settings.creases}
        creaseDefaultColor={D.creases.color}
        creasePriorityColors={[wall]}
        onCreasesChange={setCreases}
        glueTabsExpanded={isExpanded("glueTabs")}
        onToggleGlueTabs={() => toggleSection("glueTabs")}
        glueTabStyle={settings.glueTabs}
        glueTabDefaults={D.glueTabs}
        glueTabPriorityColors={[background, floor, wall]}
        onGlueTabsChange={setGlueTabs}
        edgeMarkersExpanded={isExpanded("edgeMarkers")}
        onToggleEdgeMarkers={() => toggleSection("edgeMarkers")}
        edgeMarkerStyle={settings.edgeMarkers}
        edgeMarkerDefaultColor={D.edgeMarkers.color}
        edgeMarkerPriorityColors={[wall]}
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
