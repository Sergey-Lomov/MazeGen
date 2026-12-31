import type React from "react";
import { sharedStyles } from "../styles/shared";
import { typography, spacing, controlRowHeight } from "../styles/theme";
import { NumberInput } from "./NumberInput";
import { InfoIconButton } from "./InfoIconButton";

interface Props {
  label: string;
  min: number;
  max: number;
  /** Bounds both fields are clamped to. */
  lower: number;
  upper: number;
  /** Fired once per committed field, with the new pair. */
  onChange: (min: number, max: number) => void;
  disabled?: boolean;
  info?: () => void;
  /** Trailing control at the row's end (e.g. the zone override add button). */
  trailing?: React.ReactNode;
}

/** Label + a minimum and a maximum number field on one row (GitHub issue #1171). Modelled on `ElevatorSpanRow`, but with
 *  its own bounds and label, so it fits any range setting. The fields do not constrain each other. */
export function RangeRow({ label, min, max, lower, upper, onChange, disabled, info, trailing }: Props) {
  const field = (name: string, value: number, commit: (value: number) => void) => (
    <NumberInput
      name={name}
      min={lower}
      max={upper}
      style={{ ...sharedStyles.input, width: 56, height: controlRowHeight, boxSizing: "border-box" }}
      value={String(value)}
      disabled={disabled}
      onChange={(raw) => {
        const parsed = Number(raw);
        if (Number.isFinite(parsed)) commit(parsed);
      }}
    />
  );
  return (
    <div style={styles.row}>
      <span style={{ ...styles.label, ...(disabled ? { opacity: 0.4 } : {}) }}>{label}</span>
      {info && <InfoIconButton onClick={info} />}
      {field("range-min", min, (value) => onChange(value, max))}
      <span style={styles.dash}>–</span>
      {field("range-max", max, (value) => onChange(min, value))}
      {trailing}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  row: { display: "flex", alignItems: "center", gap: spacing.itemGap, minHeight: controlRowHeight, boxSizing: "border-box" },
  label: { fontSize: typography.body.fontSize, color: typography.body.color, flex: 1 },
  dash: { ...typography.body },
};
