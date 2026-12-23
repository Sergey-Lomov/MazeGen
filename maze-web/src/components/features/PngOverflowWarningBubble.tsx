import { InfoWarningBubble } from "../InfoWarningBubble";
import type { TextureLimitExcess } from "../../domain/imageExport/textureLimit";
import * as m from "~/paraglide/messages";
import {
  resolvePngExportWarningMessage, resolvePngExportWarningDescription, type PngOverflowWarningId,
  resolvePngFitWarningMessage, resolvePngFitWarningDescription, type PngFitWarningId,
} from "./exportWarningsI18n";

/** Digital mode's canvas-overflow warning. */
export function PngOverflowWarningBubble({ id }: { id: PngOverflowWarningId }) {
  return <InfoWarningBubble message={resolvePngExportWarningMessage(id)} description={resolvePngExportWarningDescription(id)} />;
}

/** The output above the device's texture limit (GitHub issue #1150): an error, it blocks the export. Shown in the Export card and under the
 *  image size of both output mode panels. */
export function PngTextureLimitErrorBubble({ excess }: { excess: TextureLimitExcess }) {
  return (
    <InfoWarningBubble
      severity="critical"
      message={m["image_export.format.png.error_texture_limit"]()}
      description={m["image_export.format.png.error_texture_limit_description"](excess)}
    />
  );
}

/** Print mode's sheet/margin-fit warnings — plain yes/no facts about the current placement. */
export function PngFitWarningBubble({ id }: { id: PngFitWarningId }) {
  return <InfoWarningBubble message={resolvePngFitWarningMessage(id)} description={resolvePngFitWarningDescription(id)} />;
}
