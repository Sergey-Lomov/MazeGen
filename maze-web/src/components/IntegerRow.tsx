import type React from "react";
import { sharedStyles } from "../styles/shared";
import { typography, controlRowHeight } from "../styles/theme";
import { Inline } from "./Layout";
import { NumberInput } from "./NumberInput";

/** Label + integer field row, the numeric counterpart of `TextFieldRow`: commits once on blur/Enter, never per keystroke. */
export function IntegerRow({ label, value, onChange, min, max, disabled, inputWidth = 72 }: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  /** Fixed field width so the label column stays consistent across rows. */
  inputWidth?: number;
}) {
  return (
    <Inline gap="groupGap">
      <span style={{ ...styles.label, ...(disabled ? { opacity: 0.4 } : {}) }}>{label}</span>
      <NumberInput
        name={label}
        ariaLabel={label}
        integer
        min={min}
        max={max}
        style={{ ...sharedStyles.input, width: inputWidth, height: controlRowHeight, boxSizing: "border-box", flexShrink: 0 }}
        value={String(value)}
        disabled={disabled}
        onChange={(raw) => {
          const next = Number(raw);
          if (Number.isFinite(next)) onChange(next);
        }}
      />
    </Inline>
  );
}

const styles: Record<string, React.CSSProperties> = {
  label: { flex: 1, ...typography.body },
};
