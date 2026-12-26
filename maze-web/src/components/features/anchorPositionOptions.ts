import { ANCHOR_POSITIONS, type AnchorPosition } from "../../store/imageExportTypes";
import { anchorPositionLabel } from "../../store/anchorPositionLabel";

/** Dropdown options of the nine-position `AnchorPosition` set, shared by every anchored placement. */
export function anchorPositionOptions(): { value: AnchorPosition; label: string }[] {
  return ANCHOR_POSITIONS.map((value) => ({ value, label: anchorPositionLabel(value) }));
}
