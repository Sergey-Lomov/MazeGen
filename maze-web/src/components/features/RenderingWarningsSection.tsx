import { useMemo, useState } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { ExportWarningsSection, useExportWarningsModel } from "./ExportWarningsSection";
import { useActiveModeTopologyWarnings, useActiveModeWarnings, useActiveModeZoneWarnings } from "./useExportPanelModel";

/** The number of the Rendering section's warnings, for the card status: 0 while no render mode is selected. */
export function useRenderingWarningCount(): number {
  const hasMode = useMazeStore((s) => s.activeRenderMode !== null);
  const modeWarnings = useActiveModeWarnings();
  const markerWarnings = useActiveModeTopologyWarnings("rendering");
  const warnings = useMemo(() => [...modeWarnings, ...markerWarnings], [modeWarnings, markerWarnings]);
  const zoneWarnings = useActiveModeZoneWarnings();
  const showColorWarnings = useMazeStore((s) => s.showColorWarnings);
  const { warningCount } = useExportWarningsModel(warnings, zoneWarnings, showColorWarnings);
  return hasMode ? warningCount : 0;
}

/** The Rendering card's warnings section (GitHub issue #1121): the warnings of the active render mode's parameters
 *  (the edge alignment marks' included) and of its zone overrides. Collapsed until opened; absent while no render mode is selected. */
export function RenderingWarningsSection() {
  const hasMode = useMazeStore((s) => s.activeRenderMode !== null);
  const modeWarnings = useActiveModeWarnings();
  const markerWarnings = useActiveModeTopologyWarnings("rendering");
  const warnings = useMemo(() => [...modeWarnings, ...markerWarnings], [modeWarnings, markerWarnings]);
  const zoneWarnings = useActiveModeZoneWarnings();
  const showColorWarnings = useMazeStore((s) => s.showColorWarnings);
  const setShowColorWarnings = useMazeStore((s) => s.setShowColorWarnings);
  const [expanded, setExpanded] = useState(false);
  if (!hasMode) return null;
  return (
    <div data-testid="rendering-warnings">
      <ExportWarningsSection
        warnings={warnings}
        zoneWarnings={zoneWarnings}
        expanded={expanded}
        onToggle={() => setExpanded((value) => !value)}
        showColorWarnings={showColorWarnings}
        onShowColorWarningsChange={setShowColorWarnings}
      />
    </div>
  );
}
