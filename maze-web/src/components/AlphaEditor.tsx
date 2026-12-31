import type React from "react";
import { sharedStyles } from "../styles/shared";
import { typography, spacing } from "../styles/theme";
import { colorToHex } from "./colorFormat";
import { CHECKERBOARD_BACKGROUND } from "./alphaSwatch";
import { GradientSlider } from "./GradientSlider";
import { NumberInput } from "./NumberInput";
import * as m from "~/paraglide/messages";

interface Props {
  /** The color the alpha applies to, 24-bit RGB: only tints the track and the thumb. */
  color: number;
  /** 0 (invisible) to 1 (opaque). */
  alpha: number;
  onChange: (alpha: number) => void;
}

/** The picker's optional opacity row (a slider over a checkerboard and a percent input), shown only for a color whose call site
 *  carries an alpha (`ColorPickerPanel`'s `alpha`). */
export function AlphaEditor({ color, alpha, onChange }: Props) {
  const percent = Math.round(alpha * 100);
  const label = m["color_picker.channel.alpha"]();
  return (
    <div style={styles.row} data-testid="color-picker-alpha">
      <span style={styles.label}>{label}</span>
      <GradientSlider
        min={0}
        max={100}
        value={percent}
        aria-label={label}
        style={styles.slider}
        trackBackground={`linear-gradient(to right, ${colorToHex(color)}00, ${colorToHex(color)}), ${CHECKERBOARD_BACKGROUND}`}
        thumbColor={colorToHex(color)}
        onChange={(v) => onChange(v / 100)}
      />
      <NumberInput
        name="alpha"
        min={0}
        max={100}
        integer
        value={String(percent)}
        ariaLabel={`${label} value`}
        style={styles.number}
        onChange={(text) => onChange(Number(text) / 100)}
      />
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  row: { display: "flex", alignItems: "center", gap: spacing.groupGap },
  label: { ...typography.body, width: 16, flexShrink: 0 },
  slider: { flex: 1 },
  number: { ...sharedStyles.textFieldSm, width: 52, flexShrink: 0 },
};
