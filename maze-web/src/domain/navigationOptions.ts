import type { NavigationCoverage, NavigationIndexing, NavigationMarking, NavigationMode, NavigationPaletteMode, NavigationPositioning, NavigationShapeLayout } from "../store/imageExportTypes";

/** Value sets of the "Navigation" settings (GitHub issue #1137), in the order the panel lists them. */
export const NAVIGATION_MODES: readonly NavigationMode[] = ["none", "node", "edge"];
export const NAVIGATION_INDEXINGS: readonly NavigationIndexing[] = ["continuous", "minimal"];
export const NAVIGATION_COVERAGES: readonly NavigationCoverage[] = ["all", "forks"];
export const NAVIGATION_POSITIONINGS: readonly NavigationPositioning[] = ["center", "offset", "adaptive"];
export const NAVIGATION_MARKINGS: readonly NavigationMarking[] = ["decimal", "hex", "alpha", "color", "symbol"];
export const NAVIGATION_PALETTE_MODES: readonly NavigationPaletteMode[] = ["auto", "manual"];
export const NAVIGATION_SHAPE_LAYOUTS: readonly NavigationShapeLayout[] = ["auto", "manual"];

/** Whether the manual color slots show: navigation is on with the color marking (minimal indexing) and the manual palette. */
export function manualPaletteShown(style: { mode: string; indexing: string; marking: string; paletteMode: string }): boolean {
  return style.mode !== "none" && style.paletteMode === "manual" && style.marking === "color" && isMinimalIndexing(style);
}

/** Whether the manual shape slots show: navigation is on with the symbol marking (minimal indexing) and the manual layout. */
export function manualLayoutShown(style: { mode: string; indexing: string; marking: string; shapeLayout: string }): boolean {
  return style.mode !== "none" && style.shapeLayout === "manual" && style.marking === "symbol" && isMinimalIndexing(style);
}

/** Whether the manual palette or the manual layout shows slots, so the number of indices in use matters. */
export function manualSlotsShown(style: { mode: string; indexing: string; marking: string; paletteMode: string; shapeLayout: string }): boolean {
  return manualPaletteShown(style) || manualLayoutShown(style);
}

/** Whether the indexing acts as minimal: edge navigation (GitHub issue #1138) always indexes minimally and has no indexing setting; node navigation follows its setting. */
export function isMinimalIndexing(style: { mode: string; indexing: string }): boolean {
  return style.mode === "edge" || style.indexing === "minimal";
}
