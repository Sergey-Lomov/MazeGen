import type { EdgeMarkerStyle, GlueTabStyle, NavigationSettings } from "../../store/imageExportTypes";
import type { ParamLink } from "../../store/parameterLinks";
import type { MazeState } from "../../store/storeTypes";
import { computeEdgeMarkerWarningsOf, computeSeamSectionAmbiguityWarning } from "./edgeMarkerWarnings";
import { stateMarkerLooks } from "./exportMarkerLookAlike";
import type { AnySettings } from "./exportWarningGroups";
import type { ExportWarning, ExportWarningId } from "./exportWarnings";
import { computeGlueTabWarnings } from "./glueTabWarnings";
import { computeNavigationEdgeMarkerWarnings } from "./navigationEdgeMarkerWarnings";
import { inputMemo, trackedMemo } from "./trackedMemo";

/// The warnings about the topology's own elements in the export: glue tabs (GitHub issue #913) and edge alignment marks
/// (GitHub issue #902). They need the tabs and marks themselves rather than the maze, so they are computed apart from a
/// mode's list, the same way for both render modes; the panel appends them to the mode's list and `TopologyWarningHighlight`
/// draws the hovered one.

export type TopologyWarningState = Pick<MazeState, "activeFloorId" | "activeFieldConfig" | "floorTopology" | "floorCreases" | "pngExportSettings" | "nodes" | "edges" | "floors">;

/** The part of a render mode's settings the topology warnings read. */
export interface TopologyWarningSettings<P extends string> {
  glueTabs: GlueTabStyle;
  edgeMarkers: EdgeMarkerStyle;
  /** Edge navigation (GitHub issue #1138) is checked against the marks; absent in a minimal settings object. */
  navigation?: NavigationSettings;
  links: ParamLink<P>[];
  background: number;
}

/** A topology warning group (GitHub issue #928): like a mode's `WarningGroup`, it reads the settings only through its argument and
 *  declares its ids, and a warning id belongs to one group; but it concerns the active floor's net, so its input is the store state. */
interface TopologyWarningGroup {
  readonly name: string;
  /** The card that lists the group's warnings: glue tabs and cuts are the Export card's, the alignment marks (which the render
   *  mode styles and the Rendering card shows) are the Rendering card's. */
  readonly card: TopologyWarningCard;
  readonly ids: readonly ExportWarningId[];
  readonly run: <P extends string>(state: TopologyWarningState, settings: TopologyWarningSettings<P>, endpoints: EffectiveEndpoints) => ExportWarning[];
}

export type TopologyWarningCard = "image_export" | "rendering";

/** The effective start and finish node ids (`resolveEffectiveEndpoints`): the state alone does not say where the markers are. */
export type EffectiveEndpoints = { start: number | null; finish: number | null };

export const TOPOLOGY_WARNING_GROUPS: readonly TopologyWarningGroup[] = [
  { name: "glueTabs", card: "image_export", ids: ["glue_tabs_with_cut_lines", "glue_tabs_overlap", "glue_tab_too_thin", "glue_tab_missing"], run: (state, settings) => computeGlueTabWarnings(state, settings.glueTabs) },
  { name: "edgeMarkers", card: "rendering", ids: ["edge_marker_colors_similar", "edge_marker_looks_like_marker", "edge_marker_low_contrast_background"], run: (state, settings, endpoints) => (
    // The settings are the whole render mode's (see above); the marks are compared with the mode's other markers, read through the same tracked object.
    computeEdgeMarkerWarningsOf(state, settings, stateMarkerLooks(state, settings as unknown as AnySettings, endpoints))
  ) },
  { name: "navigationEdgeMarkers", card: "rendering", ids: ["navigation_overlaps_edge_markers"], run: (state, settings, endpoints) => computeNavigationEdgeMarkerWarnings(state, settings, endpoints) },
  { name: "seamAmbiguity", card: "rendering", ids: ["seam_matching_ambiguous_without_markers"], run: (state, settings) => computeSeamSectionAmbiguityWarning(state, settings.edgeMarkers) },
];

/** The topology warnings of the active floor, each group cached on the state it reads (every field of `TopologyWarningState`) plus the
 *  settings fields it reads — the panel and the hover highlight share the cache. `card` keeps the groups that card lists (all by default). */
export function computeTopologyWarnings<P extends string>(state: TopologyWarningState, settings: TopologyWarningSettings<P>, endpoints: EffectiveEndpoints, card?: TopologyWarningCard): ExportWarning[] {
  const inputs = [
    state.activeFloorId, state.activeFieldConfig, state.floorTopology, state.floorCreases, state.pngExportSettings, state.nodes, state.edges, state.floors, endpoints.start, endpoints.finish,
  ];
  const groups = card === undefined ? TOPOLOGY_WARNING_GROUPS : TOPOLOGY_WARNING_GROUPS.filter((group) => group.card === card);
  const lists = groups.map((group) => trackedMemo(`topology:${group.name}`, inputs, settings, (tracked) => group.run(state, tracked, endpoints)));
  // The same list object while every group hits, so the panel does not see a new list on each unrelated settings edit.
  return inputMemo(`topology:merged:${card ?? "all"}`, lists, () => lists.flat());
}
