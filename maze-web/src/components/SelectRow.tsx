import React from "react";
import { sharedStyles } from "../styles/shared";
import { typography } from "../styles/theme";
import { Inline } from "./Layout";
import { InfoIconButton } from "./InfoIconButton";
import { RowLabelText, useInlineLabelStyle } from "./InlineRowLabels";

/** Shared labeled `<select>` row — label + native select, mirrors `ColorRow`/`ToggleRow`'s label +
 *  control shape so an enum param lines up identically in the same settings list. */
export function SelectRow<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
  info,
  resetButton,
  selectStyle,
  testId,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Opens an info popup for this row — renders a small clickable "ℹ" immediately before the
   *  select. */
  info?: () => void;
  /** Trailing control (GitHub issue #652's per-field link-status icon, `LinkStatusIcon`) — the
   *  label stays `flex: 1`, so this never shrinks it. */
  resetButton?: React.ReactNode;
  /** Merged onto the native `<select>`'s own `sharedStyles.selectSm`, for a caller that needs it
   *  to match a sibling control's height exactly (e.g. `ModifierStepDialog`'s op select next to
   *  its value `NumberInput`, GitHub issue #645 follow-up) rather than `selectSm`'s own sizing. */
  selectStyle?: React.CSSProperties;
  testId?: string;
}) {
  const inlineLabel = useInlineLabelStyle();
  return (
    <Inline gap="groupGap">
      <span style={{ ...styles.label, ...inlineLabel, ...(disabled ? { opacity: 0.4 } : {}) }} title={inlineLabel ? label : undefined}><RowLabelText>{label}</RowLabelText></span>
      {info && <InfoIconButton onClick={info} />}
      <select
        name={label}
        data-testid={testId}
        style={{ ...sharedStyles.selectSm, ...selectStyle }}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {options.map((o) => (
          // A disabled option may still be the current persisted value (e.g. print anchor
          // "Custom"). Native selects render that selected disabled option in a low-contrast
          // disabled style, so keep the current value readable while it remains unavailable as a
          // new choice from every other state.
          <option key={o.value} value={o.value} disabled={o.disabled && o.value !== value}>{o.label}</option>
        ))}
      </select>
      {resetButton}
    </Inline>
  );
}

const styles: Record<string, React.CSSProperties> = {
  label: { flex: 1, ...typography.body },
};
