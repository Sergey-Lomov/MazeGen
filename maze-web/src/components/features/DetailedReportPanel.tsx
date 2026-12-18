import React from "react";
import { useMazeStore } from "../../store/mazeStore";
import { activeFloorTessellationOf } from "../../store/storeHelpers";
import { SectionHeader } from "../SectionHeader";
import { SidePanel } from "../SidePanel";
import { SidesInfoModal, SplitPatternStatsModal } from "./AnalyticsModals";
import { StatRow, GraphSection, CellsSection, SidesSection, SubsectionTitle, ElementsSection, VerticalSection, StatGroup } from "./AnalyticsSections";
import { styles } from "./analyticsStyles";
import type { MazeStatisticsDto } from "../../wasm/types";
import * as m from "~/paraglide/messages";

/** The detailed report as a stack entry (GitHub issue #1116): reads its data from the store, as the card does. */
export function DetailedReportView() {
  const generatedStatistics = useMazeStore((s) => s.statistics);
  const postEditAnalytics = useMazeStore((s) => s.postEditAnalytics);
  const floors = useMazeStore((s) => s.floors);
  const nodes = useMazeStore((s) => s.nodes);
  const cfg = useMazeStore((s) => activeFloorTessellationOf(s));
  const statistics = postEditAnalytics?.statistics ?? generatedStatistics;
  if (statistics == null) return null;
  return <DetailedReportPanel statistics={statistics} floors={floors} cfg={cfg} nodes={nodes} />;
}

export function DetailedReportPanel({ statistics, floors, cfg, nodes }: {
  statistics: MazeStatisticsDto;
  floors: { id: string; title: string }[];
  cfg: ReturnType<typeof activeFloorTessellationOf>;
  nodes: { x: number; y: number }[];
}) {
  const sectionsExpanded = useMazeStore((s) => s.analyticsSectionsExpanded);
  const setAnalyticsSectionExpanded = useMazeStore((s) => s.setAnalyticsSectionExpanded);
  const isExpanded = (id: string) => sectionsExpanded[id] ?? false;
  const toggleSection = (id: string) => setAnalyticsSectionExpanded(id, !isExpanded(id));
  const [splitPatternStatsOpen, setSplitPatternStatsOpen] = React.useState(false);
  const [sidesInfoOpen, setSidesInfoOpen] = React.useState(false);

  // `floors` (live UI state) and `statistics.*.by_floor` (a snapshot from the last generate/
  // post-edit-confirm) can desync — e.g. the user adds a floor after generating, before
  // regenerating. Only render floors the snapshot actually has stats for, so a stale/missing
  // `by_floor` entry can't crash `CellsSection`/`SidesSection`/`ElementsSection` on `undefined`.
  const floorsWithStats = floors.filter((_, idx) => statistics.cell_stats.by_floor[idx] != null);
  const floorsTopFirst = [...floorsWithStats].reverse();

  return (
    <SidePanel title={m["analytics.stats_summary"]()}>
      <div style={styles.panelBody}>
        <SectionHeader label={m["analytics.general_stats"]()} expanded={isExpanded("report_general")} onToggle={() => toggleSection("report_general")} />
        {isExpanded("report_general") && (
          <StatGroup nested>
            <SubsectionTitle label={m["analytics.graph_section"]()} />
            <StatGroup nested><GraphSection g={statistics.graph_stats} /></StatGroup>

            <SubsectionTitle label={m["analytics.cells_section"]()} />
            <StatGroup nested><CellsSection stats={statistics.cell_stats.total} cellCount={statistics.cell_count.total} /></StatGroup>

            <SubsectionTitle label={m["analytics.sides_section"]()} onOpenInfo={() => setSidesInfoOpen(true)} />
            <StatGroup nested>
              <SidesSection stats={statistics.passage_stats.total} oneWayPassages={statistics.elements_stats.total.one_way_passages} />
            </StatGroup>

            <SubsectionTitle label={m["analytics.elements_section"]()} />
            <StatGroup nested>
              <ElementsSection stats={statistics.elements_stats.total} onOpenSplitStats={() => setSplitPatternStatsOpen(true)} />
            </StatGroup>

            {statistics.graph_stats.floor_count > 1 && (
              <>
                <SubsectionTitle label={m["analytics.vertical_section"]()} />
                <StatGroup nested>
                  <VerticalSection stats={statistics.vertical_stats} />
                </StatGroup>
              </>
            )}
          </StatGroup>
        )}

        <div style={styles.divider} />

        <SectionHeader
          label={m["analytics.by_floors_count"]({ count: floorsWithStats.length })}
          expanded={isExpanded("report_by_floors")}
          onToggle={() => toggleSection("report_by_floors")}
        />
        {isExpanded("report_by_floors") && (
          <StatGroup nested>
            {floorsTopFirst.map((floor) => {
              const idx = floors.indexOf(floor);
              const sectionId = `report_floor_${floor.id}`;
              return (
                <React.Fragment key={floor.id}>
                  <SectionHeader label={floor.title} expanded={isExpanded(sectionId)} onToggle={() => toggleSection(sectionId)} />
                  {isExpanded(sectionId) && (
                    <div style={styles.floorSectionBody}>
                      <StatGroup nested>
                        <SubsectionTitle label={m["analytics.cells_section"]()} />
                        <StatGroup nested>
                          <CellsSection stats={statistics.cell_stats.by_floor[idx]} cellCount={statistics.cell_count.by_floor[idx] ?? 0} />
                        </StatGroup>

                        <SubsectionTitle label={m["analytics.sides_section"]()} onOpenInfo={() => setSidesInfoOpen(true)} />
                        <StatGroup nested>
                          <SidesSection stats={statistics.passage_stats.by_floor[idx]} oneWayPassages={statistics.elements_stats.by_floor[idx].one_way_passages} />
                        </StatGroup>

                        <SubsectionTitle label={m["analytics.elements_section"]()} />
                        <StatGroup nested>
                          <ElementsSection stats={statistics.elements_stats.by_floor[idx]} />
                        </StatGroup>

                        {statistics.graph_stats.floor_count > 1 && (
                          <>
                            <SubsectionTitle label={m["analytics.vertical_section"]()} />
                            <StatGroup nested>
                              <StatRow label={m["analytics.vertical_elevator_stop_count"]()} count={statistics.elevator_stop_count.by_floor[idx] ?? 0} />
                            </StatGroup>
                          </>
                        )}
                      </StatGroup>
                      <div style={styles.divider} />
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </StatGroup>
        )}
      </div>

      {sidesInfoOpen && <SidesInfoModal onClose={() => setSidesInfoOpen(false)} />}

      {splitPatternStatsOpen && (
        <SplitPatternStatsModal
          groups={statistics.elements_stats.total.split_groups}
          tileCount={statistics.elements_stats.total.split_tile_count}
          nodes={nodes}
          cfg={cfg}
          onClose={() => setSplitPatternStatsOpen(false)}
        />
      )}
    </SidePanel>
  );
}
