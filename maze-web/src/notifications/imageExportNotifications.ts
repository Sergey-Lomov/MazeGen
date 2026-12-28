import * as m from "~/paraglide/messages";
import { registerNotificationCode } from "./notificationRegistry";
import { notify } from "./notificationStore";

/** Toasts of the PNG export flow (GitHub issue #1146): a failed or empty export is never silent. */
export const IMAGE_EXPORT_SOURCE = "image_export";

export const IMAGE_EXPORT_CODES = {
  failed: "image_export.failed",
  empty: "image_export.empty",
  backdropGapsHint: "image_export.backdrop_gaps_hint",
} as const;

registerNotificationCode(IMAGE_EXPORT_CODES.failed, { severity: "error", message: () => m["image_export.failed"]() });
registerNotificationCode(IMAGE_EXPORT_CODES.empty, { severity: "error", message: () => m["image_export.empty"]() });

registerNotificationCode(IMAGE_EXPORT_CODES.backdropGapsHint, { severity: "info", message: () => m["image_export.backdrop_gaps_hint"]() });

/** A backdrop was picked while gaps are still simulated: real cut-outs show the picture through them. */
export function notifyBackdropGapsHint(): void {
  notify({ source: IMAGE_EXPORT_SOURCE, code: IMAGE_EXPORT_CODES.backdropGapsHint });
}

/** The export threw: `error` carries the technical cause (a failed render, an output too large for a texture, ...). */
export function notifyImageExportFailed(error: unknown): void {
  notify({ source: IMAGE_EXPORT_SOURCE, code: IMAGE_EXPORT_CODES.failed, details: error instanceof Error ? error.message : String(error) });
}

/** The export finished without a file (no blob). */
export function notifyImageExportEmpty(): void {
  notify({ source: IMAGE_EXPORT_SOURCE, code: IMAGE_EXPORT_CODES.empty });
}
