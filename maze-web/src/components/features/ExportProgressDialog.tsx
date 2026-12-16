import { ProgressDialog } from "../ProgressDialog";
import * as m from "~/paraglide/messages";

/** Blocking dialog shown while an image export runs (GitHub issue #1131). The export holds the main thread, so it is painted
 *  before the work starts (`ImageExportFeature.confirmDownload`). */
export function ExportProgressDialog() {
  return <ProgressDialog title={m["image_export.progress_title"]()} status={m["image_export.progress_status"]()} />;
}
