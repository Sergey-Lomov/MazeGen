import type { NavigationCoverage, NavigationIndexing, NavigationMarking, NavigationMode, NavigationPositioning } from "../store/imageExportTypes";

/** Value sets of the "Navigation" settings (GitHub issue #1137), in the order the panel lists them. */
export const NAVIGATION_MODES: readonly NavigationMode[] = ["none", "node"];
export const NAVIGATION_INDEXINGS: readonly NavigationIndexing[] = ["continuous", "minimal"];
export const NAVIGATION_COVERAGES: readonly NavigationCoverage[] = ["all", "forks"];
export const NAVIGATION_POSITIONINGS: readonly NavigationPositioning[] = ["center", "offset", "adaptive"];
export const NAVIGATION_MARKINGS: readonly NavigationMarking[] = ["decimal", "hex", "alpha", "color", "symbol"];
/** Markings that draw a shape instead of text; they need minimal indexing. */
export const NAVIGATION_SHAPE_MARKINGS: readonly NavigationMarking[] = ["color", "symbol"];
