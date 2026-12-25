import type * as React from "react";
import { ArrowUpDown } from "lucide-react";
import { controlRowHeight, typography } from "../../styles/theme";
import { FlatIconButton } from "../FlatIconButton";
import { Inline } from "../Layout";
import * as m from "~/paraglide/messages";
import { RowLabelText, useInlineLabelStyle } from "../InlineRowLabels";

/** The "by sign" switch of a color row of the scenario effect markers (GitHub issue #1157): while it is on, the color of the row's element is the
 *  sign's (the positive or the negative color) and the row's own picker is hidden. */
export interface SignToggle {
  /** The element's color is taken from the sign. */
  on: boolean;
  /** The element is drawn, so the switch means something. */
  exists: boolean;
  onToggle: () => void;
}

/** The switch, in the trailing controls of a color row; nothing while the element is not drawn. */
export function SignToggleButton({ toggle }: { toggle: SignToggle | undefined }): React.ReactElement | null {
  if (!toggle || !toggle.exists) return null;
  return (
    <FlatIconButton
      title={toggle.on ? m["image_export.scenario.by_sign_disable"]() : m["image_export.scenario.by_sign_enable"]()}
      active={toggle.on}
      size="compact"
      onClick={toggle.onToggle}
    >
      <ArrowUpDown size={14} />
    </FlatIconButton>
  );
}

/** The row of a color the sign has taken over: the label, a "By sign" note in place of the picker and the switch that gives the color back; `trailing` is the
 *  row's own further control. */
export function SignOnlyRow({ label, toggle, trailing }: { label: string; toggle: SignToggle; trailing?: React.ReactNode }): React.ReactElement {
  const inlineLabel = useInlineLabelStyle();
  return (
    <Inline gap="groupGap" style={styles.row}>
      <span style={{ ...styles.label, ...inlineLabel }} title={inlineLabel ? label : undefined}><RowLabelText>{label}</RowLabelText></span>
      <span style={styles.note}>{m["image_export.scenario.by_sign"]()}</span>
      <SignToggleButton toggle={toggle} />
      {trailing}
    </Inline>
  );
}

const styles: Record<string, React.CSSProperties> = {
  // The height of a color row, so the row does not jump when its picker gives way to the note.
  row: { minHeight: controlRowHeight },
  label: { flex: 1, ...typography.body },
  note: { ...typography.body, opacity: 0.6 },
};
