import { InfoWarningBubble } from "../InfoWarningBubble";
import {
  resolvePngExportWarningMessage, resolvePngExportWarningDescription, type PngOverflowWarningId,
  resolvePngFitWarningMessage, resolvePngFitWarningDescription, type PngFitWarningId,
} from "./exportWarningsI18n";

/** Digital mode's canvas-overflow warning — carries a fill-percentage parameter. */
export function PngOverflowWarningBubble({ id, percent }: { id: PngOverflowWarningId; percent: number }) {
  return <InfoWarningBubble message={resolvePngExportWarningMessage(id, percent)} description={resolvePngExportWarningDescription(id, percent)} />;
}

/** Print mode's sheet/margin-fit warnings — plain yes/no facts about the current placement, no
 *  percentage (see `PngFitWarningId`'s doc comment). */
export function PngFitWarningBubble({ id }: { id: PngFitWarningId }) {
  return <InfoWarningBubble message={resolvePngFitWarningMessage(id)} description={resolvePngFitWarningDescription(id)} />;
}
