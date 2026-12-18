import React from "react";
import { useShallow } from "zustand/react/shallow";
import { useMazeStore } from "../../store/mazeStore";
import { activeFloorTessellationOf } from "../../store/storeHelpers";
import { Button } from "../Button";
import { selectAnalyticsIssues } from "../../domain/selectors/mazeSelectors";
import { IssuesBlock } from "../IssuesBlock";
import { ToggleRow } from "../ToggleRow";
import { SectionHeader } from "../SectionHeader";
import { PanelHost } from "../PanelHost";
import { NodeShapeStatisticsModal, RegionClassLegendModal, ScoreInfoModal, TimingDetailedReportModal } from "./AnalyticsModals";
import { nodeShapeStatisticsAsync } from "../../wasm/mazeService";
import { nodeShapeStatisticsRequest } from "./nodeShapeStatistics";
import { StatRow, formatMs, formatScore } from "./AnalyticsSections";
import { styles } from "./analyticsStyles";
import * as m from "~/paraglide/messages";

export { DetailedReportPanel, DetailedReportView } from "./DetailedReportPanel";


export function AnalyticsFeature() {
  const generatedStatistics = useMazeStore((s) => s.statistics);
  const generatedRouteInfo = useMazeStore((s) => s.routeInfo);
  const timing = useMazeStore((s) => s.timing);
  const postEditAnalytics = useMazeStore((s) => s.postEditAnalytics);
  const issues = useMazeStore(useShallow(selectAnalyticsIssues));
  const fieldConfig = useMazeStore((s) => activeFloorTessellationOf(s));

  const statistics = postEditAnalytics?.statistics ?? generatedStatistics;
  const routeInfo = postEditAnalytics != null ? postEditAnalytics.routeInfo : generatedRouteInfo;
  // Backend leaves region_classes empty whenever start or finish is unset — the same condition
  // the issue calls "unavailable otherwise" (independent of whether a route actually exists).
  const regionClassesUnavailable = Object.keys(statistics?.graph_stats.region_classes ?? {}).length === 0;
  const [timingReportOpen, setTimingReportOpen] = React.useState(false);
  const replacePanels = useMazeStore((s) => s.replacePanels);
  const [scoreInfoOpen, setScoreInfoOpen] = React.useState(false);
  const [nodeShapeStatsOpen, setNodeShapeStatsOpen] = React.useState(false);
  const [nodeShapeStats, setNodeShapeStats] = React.useState<import("../../wasm/types").NodeShapeCountDto[] | null>(null);

  function openNodeShapeStatistics() {
    const request = nodeShapeStatisticsRequest(useMazeStore.getState());
    if (request === null) return;
    setNodeShapeStats(null);
    setNodeShapeStatsOpen(true);
    nodeShapeStatisticsAsync(request)
      .then(setNodeShapeStats)
      .catch((error) => console.error("Node shape statistics unavailable", error));
  }

  const showGridOverlay = useMazeStore((s) => s.showGridOverlay);
  const showMazeOverlay = useMazeStore((s) => s.showMazeOverlay);
  const showComponentsOverlay = useMazeStore((s) => s.showComponentsOverlay);
  const showGraphOverlay = useMazeStore((s) => s.showGraphOverlay);
  const showNavGraphOverlay = useMazeStore((s) => s.showNavGraphOverlay);
  const showPureCyclesOverlay = useMazeStore((s) => s.showPureCyclesOverlay);
  const showRouteOverlay = useMazeStore((s) => s.showRouteOverlay);
  const showRegionClassesOverlay = useMazeStore((s) => s.showRegionClassesOverlay);
  const regionClassLegendOpen = useMazeStore((s) => s.regionClassLegendOpen);

  const setShowGridOverlay = useMazeStore((s) => s.setShowGridOverlay);
  const setShowMazeOverlay = useMazeStore((s) => s.setShowMazeOverlay);
  const setShowComponentsOverlay = useMazeStore((s) => s.setShowComponentsOverlay);
  const setShowGraphOverlay = useMazeStore((s) => s.setShowGraphOverlay);
  const setShowNavGraphOverlay = useMazeStore((s) => s.setShowNavGraphOverlay);
  const setShowPureCyclesOverlay = useMazeStore((s) => s.setShowPureCyclesOverlay);
  const setShowRouteOverlay = useMazeStore((s) => s.setShowRouteOverlay);
  const setShowRegionClassesOverlay = useMazeStore((s) => s.setShowRegionClassesOverlay);
  const setRegionClassLegendOpen = useMazeStore((s) => s.setRegionClassLegendOpen);

  const sectionsExpanded = useMazeStore((s) => s.analyticsSectionsExpanded);
  const setAnalyticsSectionExpanded = useMazeStore((s) => s.setAnalyticsSectionExpanded);
  const isExpanded = (id: string) => sectionsExpanded[id] ?? false;
  const toggleSection = (id: string) => setAnalyticsSectionExpanded(id, !isExpanded(id));

  return (
    <div style={styles.root}>

      <IssuesBlock issues={issues} />

      {/* Layers block */}
      <SectionHeader label={m["analytics.layers"]()} expanded={isExpanded("layers")} onToggle={() => toggleSection("layers")} />
      {isExpanded("layers") && (
        <div style={styles.toggleBlock}>
          <ToggleRow label={m["analytics.layer_grid"]()} checked={showGridOverlay} onChange={setShowGridOverlay} />
          <ToggleRow label={m["analytics.layer_maze"]()} checked={showMazeOverlay} onChange={setShowMazeOverlay} />
          <ToggleRow label={m["analytics.layer_components"]()} checked={showComponentsOverlay} onChange={setShowComponentsOverlay} />
          <ToggleRow label={m["analytics.layer_graph"]()} checked={showGraphOverlay} onChange={setShowGraphOverlay} />
          <ToggleRow label={m["analytics.layer_nav_graph"]()} checked={showNavGraphOverlay} onChange={setShowNavGraphOverlay} />
          <ToggleRow label={m["analytics.layer_pure_cycles"]()} checked={showPureCyclesOverlay} onChange={setShowPureCyclesOverlay} disabled={(statistics?.graph_stats.cycle_count ?? 0) === 0} />
          <ToggleRow label={m["analytics.layer_route"]()} checked={showRouteOverlay} onChange={setShowRouteOverlay} disabled={routeInfo == null} />
          <ToggleRow
            label={m["analytics.layer_region_classes"]()}
            checked={showRegionClassesOverlay}
            onChange={setShowRegionClassesOverlay}
            disabled={regionClassesUnavailable}
            info={() => setRegionClassLegendOpen(true)}
          />
        </div>
      )}

      {regionClassLegendOpen && <RegionClassLegendModal onClose={() => setRegionClassLegendOpen(false)} />}

      {/* Path block — visible whenever start/finish are both set (same gate the backend uses for
          `region_classes`, see `regionClassesUnavailable` above), even if no route connects them
          (GitHub issue #534) — shows a "no path" notice instead of disappearing, so the maze
          state (disconnected regions) doesn't look like a missing feature. Each element-type row
          (GitHub issue #531) shows only when the maze has at least one instance of that element,
          maze-wide — otherwise it's skipped entirely rather than showing a misleading
          always-zero row. */}
      {!regionClassesUnavailable && (
        <>
          <div style={styles.divider} />
          <SectionHeader label={m["analytics.path"]()} expanded={isExpanded("path")} onToggle={() => toggleSection("path")} />
          {isExpanded("path") && (
            <div style={styles.topLevelStatBlock}>
              {routeInfo == null ? (
                <div style={styles.noRouteText}>{m["analytics.no_route"]()}</div>
              ) : (
                <>
                  {routeInfo.score != null && (
                    <StatRow
                      label={m["analytics.score"]()}
                      valueText={formatScore(routeInfo.score)}
                      onOpenInfo={() => setScoreInfoOpen(true)}
                    />
                  )}
                  <StatRow label={m["analytics.path_length"]()} count={routeInfo.path_length} />
                  <StatRow label={m["analytics.junction_count"]()} count={routeInfo.junction_count} />
                  {(statistics?.elements_stats.total.one_way_passages ?? 0) > 0 && (
                    <StatRow label={m["analytics.one_way_count"]()} count={routeInfo.one_way_count} />
                  )}
                  {(statistics != null && (statistics.elements_stats.total.two_way_teleports + statistics.elements_stats.total.one_way_teleports) > 0) && (
                    <StatRow label={m["analytics.teleport_count"]()} count={routeInfo.teleport_count} />
                  )}
                  {(statistics?.elements_stats.total.split_tile_count ?? 0) > 0 && (
                    <StatRow label={m["analytics.split_count"]()} count={routeInfo.split_count} />
                  )}
                  {(statistics?.vertical_stats.bidirectional_passages ?? 0) > 0 && (
                    <StatRow label={m["analytics.vertical_bidirectional_count"]()} count={routeInfo.vertical_bidirectional_count} />
                  )}
                  {(statistics != null && (statistics.vertical_stats.one_way_passages_up + statistics.vertical_stats.one_way_passages_down) > 0) && (
                    <StatRow label={m["analytics.vertical_one_way_count"]()} count={routeInfo.vertical_one_way_count} />
                  )}
                  {(statistics?.vertical_stats.elevator_groups ?? 0) > 0 && (
                    <StatRow label={m["analytics.elevator_count"]()} count={routeInfo.elevator_count} />
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}

      {scoreInfoOpen && <ScoreInfoModal onClose={() => setScoreInfoOpen(false)} />}

      {/* Summary statistics block — GitHub issue #364 */}
      {statistics != null && (
        <>
          <div style={styles.divider} />
          <SectionHeader label={m["analytics.stats_summary"]()} expanded={isExpanded("stats_summary")} onToggle={() => toggleSection("stats_summary")} />
          {isExpanded("stats_summary") && (
            <div style={styles.topLevelStatBlock}>
              <StatRow label={m["analytics.floor_count"]()} count={statistics.graph_stats.floor_count} />
              <StatRow label={m["analytics.cell_count"]()} count={statistics.cell_count.total} />
              <StatRow label={m["analytics.graph_components"]()} count={statistics.graph_stats.component_count} />
              <StatRow label={m["analytics.graph_cycle_count"]()} count={statistics.graph_stats.cycle_count} />
              <StatRow label={m["analytics.graph_average_degree"]()} valueText={statistics.graph_stats.average_degree.toFixed(2)} />
              <Button variant="secondary" layoutStyle={styles.patternStatsButton} onClick={() => {
                replacePanels("analytics-detailed-report", {});
              }}>
                {m["analytics.detailed_report_button"]()}
              </Button>
              <Button variant="secondary" layoutStyle={styles.patternStatsButton} onClick={openNodeShapeStatistics}>
                {m["analytics.node_shape_stats_button"]()}
              </Button>
            </div>
          )}
        </>
      )}

      <PanelHost feature="analytics" />

      {nodeShapeStatsOpen && (
        <NodeShapeStatisticsModal counts={nodeShapeStats} cfg={fieldConfig} onClose={() => setNodeShapeStatsOpen(false)} />
      )}

      {/* Timing block — generation runs only, see GitHub issue #56 */}
      {timing != null && (() => {
        const qcTotalMs = timing.qc.reduce((s, n) => s + n.total_ms, 0);
        const totalMs = timing.initial_build_ms + qcTotalMs + timing.snapshot_ms;
        return (
          <>
            <div style={styles.divider} />
            <SectionHeader label={m["analytics.timing"]()} expanded={isExpanded("timing")} onToggle={() => toggleSection("timing")} />
            {isExpanded("timing") && (
              <div style={styles.topLevelStatBlock}>
                <StatRow label={m["analytics.timing_total"]()} valueText={formatMs(totalMs)} />
                <StatRow label={m["analytics.timing_initial_build"]()} valueText={formatMs(timing.initial_build_ms)} />
                <StatRow label={m["analytics.timing_qc_total"]()} valueText={formatMs(qcTotalMs)} />
                <StatRow label={m["analytics.timing_snapshot"]()} valueText={formatMs(timing.snapshot_ms)} />
                <Button variant="secondary" layoutStyle={styles.patternStatsButton} onClick={() => setTimingReportOpen(true)}>
                  {m["analytics.timing_detailed_report_button"]()}
                </Button>
              </div>
            )}
          </>
        );
      })()}

      {timingReportOpen && timing != null && (
        <TimingDetailedReportModal timing={timing} onClose={() => setTimingReportOpen(false)} />
      )}

    </div>
  );
}

export type { TimingRowKind } from "./AnalyticsModals";
export { leafKind, resolveTimingRowLabel, TimingDetailedReportModal } from "./AnalyticsModals";
