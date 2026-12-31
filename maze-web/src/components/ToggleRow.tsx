import React, { type ReactNode } from "react";
import { typography, muted, disabled as disabledStyle, spacing } from "../styles/theme";
import { Switch } from "./Switch";
import { Inline } from "./Layout";
import { InfoIconButton } from "./InfoIconButton";
import { Tooltip } from "./Tooltip";
import { INLINE_LABEL_GROUP_STYLE, RowLabelText, useInlineLabelStyle } from "./InlineRowLabels";

/** Shared labeled toggle-switch row — lifted out of `AnalyticsFeature.tsx` (its original,
 *  previously-private home) so a second feature (the debug panel's per-debug-value toggles, GitHub
 *  issue #131) can reuse it instead of a third hand-rolled copy. */
export function ToggleRow({ label, checked, onChange, disabled, info, action, resetButton, disabledHint, layoutStyle }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; info?: () => void; action?: ReactNode;
  /** Trailing control (GitHub issue #652's per-field link-status icon, `LinkStatusIcon`), after the
   *  `Switch` — same trailing-slot convention as `SelectRow`/`SliderRow`/`ColorRow`. */
  resetButton?: ReactNode;
  /** Explains why a disabled switch cannot be changed. */
  disabledHint?: ReactNode;
  layoutStyle?: React.CSSProperties }) {
  const control = <Switch checked={checked && !disabled} onChange={disabled ? () => {} : onChange} disabled={disabled} ariaLabel={label} />;
  const inlineLabel = useInlineLabelStyle();
  return (
    <Inline gap="groupGap" style={layoutStyle}>
      <span style={{ ...styles.toggleLabelGroup, ...(inlineLabel ? INLINE_LABEL_GROUP_STYLE : {}) }}>
        <span style={{ ...(disabled ? disabledStyle(typography.body) : styles.toggleLabel), ...inlineLabel }} title={inlineLabel ? label : undefined}><RowLabelText>{label}</RowLabelText></span>
      </span>
      {action}
      {info && <InfoIconButton onClick={info} />}
      {disabledHint ? <Tooltip content={disabledHint}>{control}</Tooltip> : control}
      {resetButton}
    </Inline>
  );
}

const styles: Record<string, React.CSSProperties> = {
  toggleLabelGroup: { flex: 1, display: "flex", alignItems: "center", gap: spacing.rowGap },
  toggleLabel: { ...muted(typography.body) },
};
