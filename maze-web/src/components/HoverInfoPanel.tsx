import { scenarioMazeShown } from "../store/scenarioMazeView";
import React, { useEffect, useState } from "react";
import { Search } from "lucide-react";
import type { MazeScene } from "../pixi/MazeScene";
import type { HoverInfo } from "../pixi/hoverTypes";
import { useMazeStore } from "../store/mazeStore";
import { resolveCellInspection } from "../pixi/cellInspectionResolver";
import { ui, typography, muted, inset, spacing } from "../styles/theme";
import type { FieldPrimitive } from "../store/tessellationTypes";
import { Tooltip } from "./Tooltip";
import * as m from "~/paraglide/messages";
import { EMPTY_FIELD_SIZE_READOUT, formatCellsSize, type FieldSizeReadout } from "../pixi/fieldSizeReadout";
import { selectActiveExportModePanel } from "../store/sidePanelSelectors";
import { presetStartOf, presetFinishOf } from "../store/presetMarkers";

interface HoverInfoPanelProps {
  scene: MazeScene | null;
}

export function HoverInfoPanel({ scene }: HoverInfoPanelProps) {
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [scale, setScale] = useState<number>(1);
  const [sizes, setSizes] = useState<FieldSizeReadout>(EMPTY_FIELD_SIZE_READOUT);
  // Same condition as the print sheet frame (`ExportFrameOverlay`): the zoom is meaningless only
  // while the sheet layout is on screen.
  const isPrintSheetShown = useMazeStore((s) =>
    s.openCard === "image_export"
    && selectActiveExportModePanel(s) === "print");

  useEffect(() => {
    if (!scene) { setHover(null); return; }
    scene.setHoverListener(setHover);
    return () => scene.setHoverListener(null);
  }, [scene]);

  useEffect(() => {
    if (!scene) return;
    scene.setViewportScaleListener(setScale);
    return () => scene.setViewportScaleListener(null);
  }, [scene]);

  useEffect(() => {
    if (!scene) { setSizes(EMPTY_FIELD_SIZE_READOUT); return; }
    scene.setFieldSizeListener(setSizes);
    return () => scene.setFieldSizeListener(null);
  }, [scene]);

  // Cell inspector (GitHub issue #353) — one status-bar readout shared by every feature-renderer
  // with point-anchored markers (Generation, PostEdit, Analytics, image export, Preset Connections),
  // driven by the same hover cell HoverInfoPanel already tracks. Subscribed narrowly to just the fields
  // `resolveCellInspection` actually reads (not the whole store) purely as re-render triggers — the
  // subscribed values themselves are unused below, `resolveCellInspection` re-reads them fresh via
  // `getState()` — so the readout also updates while the cursor sits still and the maze underneath
  // changes (e.g. a post-edit tool click), without re-rendering this panel on every unrelated
  // store change.
  useMazeStore((s) => s.openCard);
  useMazeStore((s) => s.nodes);
  useMazeStore((s) => s.edges);
  useMazeStore((s) => s._generatedNodes);
  useMazeStore((s) => s._generatedEdges);
  useMazeStore((s) => s.start);
  useMazeStore((s) => s.finish);
  useMazeStore((s) => s.floors);
  useMazeStore((s) => s.activeFloorId);
  useMazeStore((s) => s.debugMode);
  useMazeStore((s) => s.debugArena);
  useMazeStore((s) => s.debugStep);
  useMazeStore((s) => s.zones);
  useMazeStore((s) => s.presetSplitPoints);
  useMazeStore((s) => s.presetConnections);
  useMazeStore((s) => s.activeFieldConfig);
  useMazeStore((s) => s.floorFields);
  useMazeStore((s) => presetStartOf(s));
  useMazeStore((s) => presetFinishOf(s));
  useMazeStore((s) => s.presetGenSource);
  useMazeStore((s) => s.presetTeleports);
  useMazeStore((s) => s.presetVerticalPassages);
  useMazeStore((s) => s.presetElevators);
  useMazeStore((s) => s.lockedNodes);
  useMazeStore((s) => s.autoLockedNodes);
  // Post-edit draft state (GitHub issue #488) — the inspector reads the live draft for the
  // `post_edit` card, so an uncommitted edit (auto-confirm off) or a start/finish move (never
  // written back to `state.start`/`state.finish`) must re-render this panel.
  useMazeStore((s) => s.postEditDraftEdges);
  useMazeStore((s) => s.postEditDraftTeleports);
  useMazeStore((s) => s.postEditDraftSplitPoints);
  useMazeStore((s) => s.postEditDraftMeta);
  // Confirmed post-edit start/finish snapshot — the Analytics / image-export inspectors resolve
  // start/finish through it (GitHub issue #303's fallback), not the never-updated `state.start`.
  useMazeStore((s) => s.postEditMeta);
  useMazeStore((s) => s.postEditDraftVerticalPassages);
  useMazeStore((s) => s.postEditDraftElevators);
  // The Scenario map card has no maze scene: the bar shows the zoom of the scenario canvas and nothing of the maze (unless it shows the maze, GitHub issue #1166).
  const scenarioOpen = useMazeStore((s) => s.openCard === "scenario_map" && !scenarioMazeShown(s));
  const scenarioZoom = useMazeStore((s) => s.scenarioView.zoom);
  const requestScenarioZoomReset = useMazeStore((s) => s.requestScenarioZoomReset);
  const hoverText = scenarioOpen ? "" : hover ? resolveCellInspection(useMazeStore.getState(), hover.x, hover.y) : "";

  const shownScale = scenarioOpen ? scenarioZoom : scale;
  const resetZoom = () => (scenarioOpen ? requestScenarioZoomReset() : scene?.resetZoomToOne());

  return (
    <div style={styles.bar}>
      {(scenarioOpen || (scene && !isPrintSheetShown)) && (
        <Tooltip content="Reset zoom to 100% (Shift+1)"><span
          role="button"
          tabIndex={0}
          aria-label="Reset zoom to 100%"
          onClick={resetZoom}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              resetZoom();
            }
          }}
          style={styles.scaleButton}
        >
          <Search size={13} />
          {Math.round(shownScale * 100)}%
        </span></Tooltip>
      )}
      {hoverText && <span style={styles.label}>{hoverText}</span>}
      {!scenarioOpen && sizes.selection && (
        <span style={styles.label}>{m["status.field_selection_size"]({ size: formatCellsSize(sizes.selection) })}</span>
      )}
      {!scenarioOpen && sizes.shape && (
        <span style={styles.label}>{m["status.field_shape_size"]({ shape: shapeLabel(sizes.shape.primitive), size: formatCellsSize(sizes.shape) })}</span>
      )}
    </div>
  );
}

function shapeLabel(primitive: FieldPrimitive): string {
  switch (primitive) {
    case "rectangle": return m["field.shape.rectangle"]();
    case "circle": return m["field.shape.circle"]();
    case "triangle": return m["field.shape.right_triangle"]();
    case "equilateral_triangle": return m["field.shape.equilateral_triangle"]();
    case "hexagon": return m["field.shape.hexagon"]();
    case "parallelogram": return m["field.shape.parallelogram"]();
    case "polygon": return m["field.shape.polygon"]();
    default: return m["field.shape.point"]();
  }
}

const styles: Record<string, React.CSSProperties> = {
  bar: {
    display: "flex",
    alignItems: "center",
    gap: spacing.groupGap,
    padding: `0 ${inset.panelInsetX}px`,
    background: ui.bg.panelAlt,
    borderTop: `1px solid ${ui.border.default}`,
    flexShrink: 0,
    height: 24,
    boxSizing: "border-box",
  },
  scaleButton: {
    ...muted(typography.body),
    display: "flex",
    alignItems: "center",
    gap: 4,
    whiteSpace: "nowrap",
    border: "none",
    background: "transparent",
    padding: 0,
    margin: 0,
    color: "inherit",
    cursor: "pointer",
    fontFamily: "inherit",
    WebkitAppearance: "none",
    appearance: "none",
  },
  label: {
    ...muted(typography.body),
    whiteSpace: "nowrap",
  },
};
