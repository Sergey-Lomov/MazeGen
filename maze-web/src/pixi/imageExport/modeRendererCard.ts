import type { FeatureId } from "../../store/tessellationTypes";

/** The feature card a mode renderer instance belongs to: it draws, and reacts to the store, only while that card is open.
 *  The Rendering card (GitHub issue #1121) owns its own mode renderer instances; the Image Export card owns the ones of
 *  its sheet, its composition and the PNG export. */
export type ModeRendererCard = Extract<FeatureId, "rendering" | "image_export">;
