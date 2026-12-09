import type { FeatureId } from "../../store/tessellationTypes";

/** The feature card a mode renderer instance belongs to: it draws, and reacts to the store, only while that card is open.
 *  The Rendering card (GitHub issue #1121) owns its own mode renderer instances; the Image Export card owns the ones of
 *  its sheet, its composition and the PNG export. */
export type ModeRendererCard = Extract<FeatureId, "rendering" | "image_export">;

/** The cards that show the export picture: the composition is drawn on the Compositions card as it is on the Image Export one
 *  (GitHub issue #1120), so the renderers behind it work on both. */
export function exportPictureCard(openCard: FeatureId): boolean {
  return openCard === "image_export" || openCard === "compositions";
}

/** Whether a mode renderer of `card` draws now. */
export function modeRendererCardOpen(openCard: FeatureId, card: ModeRendererCard): boolean {
  return card === "image_export" ? exportPictureCard(openCard) : openCard === card;
}
