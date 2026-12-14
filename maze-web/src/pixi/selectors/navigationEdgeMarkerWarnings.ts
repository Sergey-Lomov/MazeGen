import type { EdgeMarkerStyle, NavigationSettings } from "../../store/imageExportTypes";
import { withResolvedEdgeMarkers } from "../../store/edgeMarkerLinks";
import type { ParamLink } from "../../store/parameterLinks";
import { buildNavigationLabels, effectiveNavigation, navigationObstacleOverlaps } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { selectExportEdgeMarkers } from "../imageExport/edgeMarkerExport";
import type { ExportWarning } from "./exportWarnings";
import type { EffectiveEndpoints, TopologyWarningState } from "./topologyWarnings";

/// `navigation_overlaps_edge_markers` (GitHub issue #1138, `Specs/export-warnings.md`): in edge navigation a label on a side overlaps an
/// edge alignment mark of the active floor. The marks come from the glue topology, which the cached mode warnings do not read, so this
/// is a topology warning. Labels of sides on the cell edges depend on the maze and the navigation settings alone, so they are
/// rebuilt here exactly as the renderers place them; labels of hops sit on their marker's orbit, which depends on the markers, and are skipped. A half mark is checked as the whole circle of its size.
export function computeNavigationEdgeMarkerWarnings<P extends string>(
  state: TopologyWarningState,
  settings: { navigation?: NavigationSettings; edgeMarkers: EdgeMarkerStyle; links: ParamLink<P>[] },
  endpoints: EffectiveEndpoints,
): ExportWarning[] {
  const navigation = settings.navigation;
  if (!navigation || navigation.mode !== "edge") return [];
  const style = withResolvedEdgeMarkers(settings.edgeMarkers, settings.links as ParamLink<string>[], state.activeFloorId);
  const markers = selectExportEdgeMarkers(state, style);
  if (markers.length === 0) return [];
  const floorIndex = Math.max(state.floors.findIndex((floor) => floor.id === state.activeFloorId), 0);
  const obstacles = markers.map((marker) => ({ x: marker.center[0], y: marker.center[1], r: style.size / 2 }));
  const labels = buildNavigationLabels(state.nodes, state.edges, state.activeFieldConfig, navigation, { pinned: [endpoints.start, endpoints.finish], obstacles })
    .all.filter((label) => label.level === floorIndex && !label.hop);
  const flagged = navigationObstacleOverlaps(labels, effectiveNavigation(navigation), obstacles);
  if (flagged.length === 0) return [];
  return [{ id: "navigation_overlaps_edge_markers", key: "navigation_overlaps_edge_markers", nodes: [...new Set(flagged)], edges: [] }];
}
