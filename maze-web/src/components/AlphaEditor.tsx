import { useState } from "react";
import type React from "react";
import { sharedStyles } from "../styles/shared";
import { typography, spacing } from "../styles/theme";
import { colorToHex } from "./colorFormat";
import { CHECKERBOARD_BACKGROUND } from "./alphaSwatch";
import { GradientSlider } from "./GradientSlider";
import { ColorChannelInput } from "./ColorChannelInput";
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
  // What is being typed, kept only while the opacity is still the one it produced: a change from elsewhere (a recent color, a tool) drops it.
  const [buffer, setBuffer] = useState<{ raw: string; at: number } | null>(null);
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
        onChange={(v) => { setBuffer(null); onChange(v / 100); }}
      />
      <ColorChannelInput
        name="alpha"
        max={100}
        step={1}
        value={buffer && buffer.at === percent ? buffer.raw : String(percent)}
        ariaLabel={`${label} value`}
        style={styles.number}
        onInput={(result) => {
          setBuffer({ raw: result.raw, at: result.value !== null ? Math.round(result.value) : percent });
          if (result.value !== null) onChange(result.value / 100);
        }}
        onBlur={() => setBuffer(null)}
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
