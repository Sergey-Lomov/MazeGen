import { useState } from "react";
import { sharedStyles } from "../../styles/shared";
import { NumberInput } from "../NumberInput";
import type { InputNormalizationReason } from "../inputNormalization";

interface SizeParamProps {
  label: string;
  value: number;
  min: number;
  max: number;
  /** Called once the field is left with the committed value. May answer with the adjustment it made to `v`: the field then
   *  shows the value it was given back through `value` and explains why. */
  onCommit: (v: number) => InputNormalizationReason | void;
  /** Only whole numbers are accepted. */
  integer?: boolean;
  disabled?: boolean;
  /** Shows the input without the visible label (the label stays as its accessible name); the caller supplies a caption. */
  hideLabel?: boolean;
}

/** A labeled numeric field of a field's size parameters: a `NumberInput` that commits on leaving the field (every commit
 *  rebuilds the field), with the label around it. */
export function SizeParam({ label, value, min, max, onCommit, integer = false, disabled = false, hideLabel = false }: SizeParamProps) {
  const [adjustment, setAdjustment] = useState<InputNormalizationReason | null>(null);
  return (
    <label style={hideLabel ? { ...sharedStyles.fieldLabel, flex: 1, minWidth: 0 } : sharedStyles.fieldLabel}>
      {hideLabel ? null : label}
      <NumberInput
        name={label}
        ariaLabel={hideLabel ? label : undefined}
        value={String(value)}
        min={min}
        max={max}
        integer={integer}
        disabled={disabled}
        style={sharedStyles.input}
        externalReason={adjustment}
        onChange={(text) => {
          const answer = onCommit(Number(text));
          // A new object each time, so the same adjustment twice in a row is shown again.
          if (answer) setAdjustment({ ...answer });
        }}
      />
    </label>
  );
}
