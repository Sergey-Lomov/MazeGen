import { InfoWarningBubble } from "../InfoWarningBubble";
import {
  resolvePngExportWarningMessage, resolvePngExportWarningDescription, type PngOverflowWarningId,
  resolvePngFitWarningMessage, resolvePngFitWarningDescription, type PngFitWarningId,
} from "./exportWarningsI18n";

/** Digital mode's canvas-overflow warning. */
export function PngOverflowWarningBubble({ id }: { id: PngOverflowWarningId }) {
  return <InfoWarningBubble message={resolvePngExportWarningMessage(id)} description={resolvePngExportWarningDescription(id)} />;
}

/** Print mode's sheet/margin-fit warnings — plain yes/no facts about the current placement. */
export function PngFitWarningBubble({ id }: { id: PngFitWarningId }) {
  return <InfoWarningBubble message={resolvePngFitWarningMessage(id)} description={resolvePngFitWarningDescription(id)} />;
}
