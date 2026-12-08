import { typography, spacing, inset, controlRowHeight, ui } from "../../styles/theme";

/** Layout shared by the digital and the print export settings panels. */
export const exportSettingsPanelStyles = {
  root: { padding: `${inset.panelInsetY}px ${inset.panelInsetX}px` },
  paramsBlock: { marginTop: spacing.groupGap },
  label: { ...typography.body, minWidth: 70 },
  control: { height: controlRowHeight, boxSizing: "border-box" as const },
  divider: { borderTop: `1px solid ${ui.border.default}`, margin: `${spacing.itemGap}px 0` },
} as const;
