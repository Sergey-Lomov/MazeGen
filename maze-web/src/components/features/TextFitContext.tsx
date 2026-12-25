import { createContext, useContext } from "react";
import type React from "react";
import { Maximize2 } from "lucide-react";
import { ui, controlRowHeight } from "../../styles/theme";
import type { TextFitKind } from "../../pixi/selectors/exportWarnings";
import * as m from "~/paraglide/messages";
import { ToolTooltip } from "../ToolIconButton";

/** Auto-fit data for the export settings panels (GitHub issue #707) — each panel provides one at its
 *  root, computed from the whole project's labels (`computeTextFitItemsAcrossFloors`), so every
 *  font-size row underneath can render an "Auto-fit" button without prop threading (same pattern
 *  as `LinkContext`). Values are `null` when no related text exists. */
export interface TextFitContextValue {
  /** Largest size at which every label of this size control fits its plate. */
  fitFor: (kind: TextFitKind) => number | null;
  /** Required floor-label backplate dimensions at its current font size, across every floor. */
  fitFloorLabelWidth: () => number | null;
  fitFloorLabelHeight: () => number | null;
}

const TextFitContext = createContext<TextFitContextValue | null>(null);

export const TextFitContextProvider = TextFitContext.Provider;

export function useTextFit(): TextFitContextValue | null {
  return useContext(TextFitContext);
}

/** Borderless icon (`Maximize2`, the same glyph as the canvas "Fit to screen" button) that applies a computed font size through the field's own `onChange`, so it
 *  counts as a manual edit (the field's incoming link is detached by the store setter). Disabled
 *  with an explanatory tooltip when there is nothing to fit. */
export function AutoFitButton({ resolve, onApply, tooltipTitle, tooltipDescription, disabledReason }: {
  resolve: (ctx: TextFitContextValue) => number | null;
  onApply: (size: number) => void;
  /** Overrides the generic text-size tooltip for a control with a different fitting direction. */
  tooltipTitle?: string;
  tooltipDescription?: string;
  /** Why there is nothing to fit when the generic "no related text" is not the reason. */
  disabledReason?: string;
}): React.ReactElement | null {
  const ctx = useTextFit();
  if (!ctx) return null;
  const size = resolve(ctx);
  return <AutoFitIcon disabled={size === null} onClick={() => { if (size !== null) onApply(size); }} tooltipTitle={tooltipTitle} tooltipDescription={tooltipDescription} disabledReason={disabledReason} />;
}

/** The auto-fit icon itself, with no fit context: for a control that computes its size on click (the composition text) or reads
 *  it from `useTextFit` (`AutoFitButton`). */
export function AutoFitIcon({ disabled, onClick, tooltipTitle, tooltipDescription, disabledReason }: {
  disabled: boolean;
  onClick: () => void;
  tooltipTitle?: string;
  tooltipDescription?: string;
  /** What the tooltip says while disabled; "no related text" when not given. */
  disabledReason?: string;
}): React.ReactElement {
  const label = m["image_export.vector_by_walls.text_autofit_button"]();
  const description = disabled
    ? disabledReason ?? m["image_export.vector_by_walls.text_autofit_nothing"]()
    : tooltipDescription ?? m["image_export.vector_by_walls.text_autofit_tooltip"]();
  return (
    <ToolTooltip title={tooltipTitle ?? m["image_export.vector_by_walls.text_autofit_primary"]()} description={description}><span
      className={disabled ? undefined : "hoverable"}
      style={{ ...iconStyle, cursor: "default" }}
      role="button"
      aria-label={label}
      aria-disabled={disabled}
      onClick={() => { if (!disabled) onClick(); }}
    >
      <Maximize2 size={controlRowHeight - 9} color={disabled ? ui.text.disabled : ui.text.secondary} strokeWidth={2.5} />
    </span></ToolTooltip>
  );
}

/** Borderless icon box, same footprint as `LinkStatusIcon`'s wrapper so the two sit side by side. */
const iconStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: controlRowHeight,
  height: controlRowHeight,
  flexShrink: 0,
  borderRadius: 3,
};
