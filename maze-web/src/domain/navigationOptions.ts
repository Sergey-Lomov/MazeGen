import type { NavigationCoverage, NavigationIndexing, NavigationMarking, NavigationMode, NavigationPositioning } from "../store/imageExportTypes";

/** Value sets of the "Navigation" settings (GitHub issue #1137), in the order the panel lists them. */
export const NAVIGATION_MODES: readonly NavigationMode[] = ["none", "node", "edge"];
export const NAVIGATION_INDEXINGS: readonly NavigationIndexing[] = ["continuous", "minimal"];
export const NAVIGATION_COVERAGES: readonly NavigationCoverage[] = ["all", "forks"];
export const NAVIGATION_POSITIONINGS: readonly NavigationPositioning[] = ["center", "offset", "adaptive"];
export const NAVIGATION_MARKINGS: readonly NavigationMarking[] = ["decimal", "hex", "alpha", "color", "symbol"];
/** Markings that draw a shape instead of text; they need minimal indexing. */
export const NAVIGATION_SHAPE_MARKINGS: readonly NavigationMarking[] = ["color", "symbol"];

/** Whether the indexing acts as minimal: edge navigation (GitHub issue #1138) always indexes minimally and has no indexing setting; node navigation follows its setting. */
export function isMinimalIndexing(style: { mode: string; indexing: string }): boolean {
  return style.mode === "edge" || style.indexing === "minimal";
}
