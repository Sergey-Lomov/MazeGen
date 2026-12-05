import type React from "react";
import { Tooltip } from "./Tooltip";

type Props = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className" | "style" | "title"> & {
  title: string;
  children: React.ReactNode;
  /** Layout-only overrides for a genuinely exceptional placement. */
  layoutStyle?: React.CSSProperties;
  /** Accessible control name. Defaults to the tooltip text. */
  ariaLabel?: string;
  /** Destructive actions use the shared red hover treatment. */
  variant?: "default" | "danger" | "contextual";
  /** Keeps the shared active surface visible, optionally using caller-provided CSS variables. */
  active?: boolean;
  /** Suppresses the shared hover highlight for a deliberately static icon. */
  suppressHover?: boolean;
  /** Standard action hit-area size. Compact keeps the normal 18 px row footprint. */
  size?: "default" | "compact";
  /** Allows a surrounding component to own the tooltip while retaining the shared surface. */
  withTooltip?: boolean;
  /** Dismiss the visible tooltip when its title changes (for example, after selecting a locale). */
  dismissTooltipOnTitleChange?: boolean;
  /** Makes the tooltip anchor fill its parent cross-axis. */
  tooltipStretch?: boolean;
  /** Layout-only override for the tooltip anchor. */
  tooltipLayoutStyle?: React.CSSProperties;
};

/** Shared square surface for compact icon-only actions. */
export function FlatIconButton({ title, children, layoutStyle, type = "button", ariaLabel, variant = "default", active = false, suppressHover = false, size = "default", withTooltip = true, dismissTooltipOnTitleChange = false, tooltipStretch = false, tooltipLayoutStyle, ...props }: Props) {
  const button = (
    <button {...props} type={type} className={`btn-flat-icon${size === "compact" ? " btn-flat-icon-compact" : ""}${variant === "danger" ? " btn-flat-icon-danger" : ""}${variant === "contextual" ? " btn-flat-icon-contextual" : ""}${active ? " btn-flat-icon-active" : ""}${suppressHover ? " btn-flat-icon-no-hover" : ""}`} style={layoutStyle} aria-label={ariaLabel ?? title}>
      {children}
    </button>
  );
  return withTooltip ? <Tooltip content={title} dismissOnContentChange={dismissTooltipOnTitleChange} stretch={tooltipStretch} layoutStyle={tooltipLayoutStyle}>{button}</Tooltip> : button;
}
