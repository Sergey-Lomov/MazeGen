import type { AnchorPosition } from "./imageExportTypes";
import * as m from "~/paraglide/messages";

/** The localized name of an anchor position (shared by the dropdowns and the parameter-links dialog). */
export function anchorPositionLabel(anchor: AnchorPosition): string {
  switch (anchor) {
    case "top_left": return m["image_export.anchor_position.top_left"]();
    case "top_center": return m["image_export.anchor_position.top_center"]();
    case "top_right": return m["image_export.anchor_position.top_right"]();
    case "center_left": return m["image_export.anchor_position.center_left"]();
    case "center": return m["image_export.anchor_position.center"]();
    case "center_right": return m["image_export.anchor_position.center_right"]();
    case "bottom_left": return m["image_export.anchor_position.bottom_left"]();
    case "bottom_center": return m["image_export.anchor_position.bottom_center"]();
    case "bottom_right": return m["image_export.anchor_position.bottom_right"]();
  }
}
