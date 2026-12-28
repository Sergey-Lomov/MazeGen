import React from "react";
import { ui, radius, typography, muted, disabled, spacing, inset, indent } from "../../../styles/theme";
import { sharedStyles } from "../../../styles/shared";
import { notificationPalette } from "../../EmbeddedNotification";

export const qualityCanvasStyles: Record<string, React.CSSProperties> = {
  root: {
    display: "flex",
    flexDirection: "row",
    width: "100%",
    height: "100%",
    background: ui.bg.app,
    overflow: "hidden",
  },
  column: {
    display: "flex",
    flexDirection: "column",
    flex: "0 0 22%",
    minWidth: 0,
    overflow: "hidden",
  },
  strategiesColumn: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
  },
  addRuleBtn: {
    ...typography.control,
    background: "none",
    border: `1px solid ${ui.border.strong}`,
    color: ui.text.tertiary,
    cursor: "default",
    padding: `${inset.buttonInsetY}px 0`,
    borderRadius: radius.md,
    textAlign: "center" as const,
  },
  // Layout only: the colors come from the Button variant, so a secondary one is not repainted.
  addStageBtn: {
    padding: `${inset.buttonInsetY}px 0`,
    borderRadius: radius.md,
    textAlign: "center" as const,
    flex: 1,
    minWidth: 0,
  },
  addStageRow: {
    display: "flex",
    flexDirection: "row",
    gap: spacing.groupGap,
    marginTop: spacing.groupGap,
  },
  columnBody: {
    flex: 1,
    overflowY: "auto" as const,
    padding: spacing.groupGap,
    display: "flex",
    flexDirection: "column",
    gap: spacing.itemGap,
  },
  stageSection: {
    display: "flex",
    flexDirection: "column",
    gap: spacing.itemGap,
    marginTop: spacing.itemGap,
  },
  // The scenario stage (GitHub issue #1164) stands out from the rule stages by a translucent accent tint.
  stageSectionScenario: {
    background: `color-mix(in srgb, ${ui.accent.base} 14%, transparent)`,
    borderRadius: radius.md,
    padding: spacing.itemGap,
  },
  stageSectionDisabled: {
    opacity: 0.5,
  },
  stageHeader: {
    display: "flex",
    alignItems: "center",
    gap: spacing.itemGap,
    padding: "6px 2px",
  },
  stageHeaderText: {
    ...typography.title,
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  stageHeaderInput: {
    ...typography.title,
    background: ui.bg.input,
    border: `1px solid ${ui.border.strong}`,
    borderRadius: radius.sm,
    padding: sharedStyles.inputSm.padding,
    flex: 1,
    minWidth: 0,
  },
  stageToolbar: {
    display: "flex",
    alignItems: "center",
    gap: spacing.elementsGap,
    flexShrink: 0,
  },
  stageToolbarBtn: {
    background: "none",
    border: "none",
    color: ui.text.tertiary,
    padding: "2px 6px",
    cursor: "default",
    lineHeight: 1,
    display: "flex",
    alignItems: "center",
    borderRadius: radius.sm,
  },
  stageToolbarBtnDisabled: {
    opacity: 0.3,
    cursor: "default",
  },
  collapseBtn: {
    background: "none",
    border: "none",
    color: ui.text.tertiary,
    padding: 0,
    cursor: "default",
    lineHeight: 1,
    display: "flex",
    alignItems: "center",
    flexShrink: 0,
  },
  stageCards: {
    display: "flex",
    flexDirection: "column",
    gap: spacing.itemGap,
    paddingLeft: 14,
    borderLeft: `2px solid ${ui.border.default}`,
    marginLeft: 4,
  },
  stageEmptyHint: {
    ...disabled(typography.caption),
    padding: `${spacing.elementsGap}px ${spacing.elementsGap}px ${spacing.itemGap}px`,
  },
  cardLabel: {
    ...typography.body,
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  emptyHint: {
    ...disabled(typography.caption),
    padding: "4px 2px",
  },
  strategyDisabled: {
    opacity: 0.5,
  },
  moveBtn: {
    background: "none",
    border: "none",
    color: ui.text.tertiary,
    padding: 0,
    cursor: "default",
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
  },
  moveBtnDisabled: {
    opacity: 0.25,
    cursor: "default",
  },
  toggleWrap: {
    display: "flex",
    alignItems: "center",
    flexShrink: 0,
  },
  // Rule/stage toolbars use a 2 px cluster gap; add 4 px after the switch for a 6 px separation.
  toolbarToggleWrap: {
    display: "flex",
    alignItems: "center",
    flexShrink: 0,
    // Separate the enable switch from the action-icon cluster in both rule and stage headers.
    marginRight: spacing.itemGap,
  },
  // Check/strategy action pairs use the same 6 px separation as rule/stage toolbars.
  rowActionCluster: {
    display: "flex",
    alignItems: "center",
    flexShrink: 0,
    gap: spacing.itemGap + spacing.elementsGap,
  },
  ruleCard: {
    display: "flex",
    flexDirection: "column",
    background: ui.bg.panel,
    borderRadius: radius.md,
    border: `1px solid ${ui.border.default}`,
    overflow: "hidden",
  },
  ruleCardHeader: {
    borderBottom: `1px solid ${ui.border.default}`,
  },
  // A grid so the zone scope line (GitHub issue #1039) can sit under the title text, in its column; without it
  // there is a single row and the header looks like a plain flex row.
  ruleCardTitle: {
    display: "grid",
    gridTemplateColumns: "auto auto minmax(0, 1fr) auto",
    alignItems: "center",
    columnGap: spacing.itemGap,
    padding: "7px 6px 7px 10px",
  },
  ruleCardProblem: {
    // Full shorthand: React drops a lone `borderColor` on re-render and the border falls back to the text color.
    border: `1px solid ${notificationPalette("warning").text}`,
  },
  ruleProblems: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    padding: "6px 10px",
    borderBottom: `1px solid ${ui.border.default}`,
  },
  ruleCardDisabled: {
    opacity: 0.5,
  },
  ruleCardTitleText: {
    ...typography.field,
    fontWeight: 600,
    flex: 1,
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap" as const,
  },
  ruleCardTitleInput: {
    ...typography.field,
    fontWeight: 600,
    background: ui.bg.input,
    border: `1px solid ${ui.border.strong}`,
    borderRadius: radius.sm,
    padding: sharedStyles.inputSm.padding,
    flex: 1,
    minWidth: 0,
  },
  ruleCardTools: {
    display: "flex",
    alignItems: "center",
    gap: spacing.elementsGap,
    flexShrink: 0,
  },
  ruleCardBody: {
    display: "flex",
    flexDirection: "row",
  },
  ruleParamsSection: {
    display: "flex",
    flexDirection: "column",
    padding: `${spacing.itemGap}px ${inset.panelInsetX}px`,
    paddingLeft: inset.panelInsetX + indent.tree,
    borderBottom: `1px solid ${ui.border.default}`,
  },
  ruleChecksList: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minWidth: 0,
    padding: `${spacing.itemGap}px 0`,
  },
  ruleCheckRow: {
    display: "flex",
    alignItems: "center",
    gap: spacing.groupGap,
    padding: `0 ${inset.panelInsetX}px`,
    cursor: "default",
    userSelect: "none" as const,
    minHeight: 28,
  },
  ruleCheckRowSelected: {
    background: ui.bg.panelAlt,
  },
  ruleCheckRowHover: {
    background: ui.bg.hover,
  },
  ruleCheckRowDisabled: {
    opacity: 0.5,
  },
  ruleAddCheckRow: { ...sharedStyles.addListRow },
  ruleCardDivider: {
    width: 1,
    background: ui.border.default,
    flexShrink: 0,
  },
  ruleStrategyPanel: {
    display: "flex",
    flexDirection: "column",
    flex: 1,
    minWidth: 0,
    padding: `${spacing.itemGap}px 0`,
  },
  ruleStrategyHeader: {
    display: "flex",
    alignItems: "center",
    gap: spacing.groupGap,
    minHeight: 28,
    padding: `0 ${inset.panelInsetX}px`,
  },
  ruleStrategyHeaderSelected: {
    background: ui.bg.panelAlt,
  },
  ruleStrategyHeaderHover: {
    background: ui.bg.hover,
  },
  ruleStrategyParams: {
    display: "flex",
    flexDirection: "column",
    gap: spacing.groupGap,
    padding: `0 ${inset.panelInsetX}px`,
    marginLeft: spacing.groupGap,
    opacity: 0.85,
  },
  divider: {
    width: 1,
    background: ui.border.default,
    flexShrink: 0,
  },
  detailPanel: {
    flex: "0 0 28%",
    display: "flex",
    flexDirection: "column",
    gap: spacing.groupGap,
    padding: `${inset.panelInsetY}px ${inset.panelInsetX}px`,
    overflowY: "auto" as const,
    minWidth: 0,
    borderLeft: `1px solid ${ui.border.default}`,
  },
  detailEmpty: {
    ...disabled(typography.caption),
    marginTop: spacing.groupGap,
  },
  detailTitle: {
    ...typography.title,
  },
  detailDesc: {
    ...muted(typography.body),
    lineHeight: 1.5,
    whiteSpace: "pre-line",
  },
  optionList: {
    margin: 0,
    paddingLeft: 16,
    ...muted(typography.body),
    lineHeight: 1.5,
  },
  detailSectionLabel: {
    ...typography.caption,
    textTransform: "uppercase" as const,
    letterSpacing: 0.5,
    marginTop: spacing.itemGap,
  },
  detailListItem: {
    ...muted(typography.body),
    padding: `${spacing.elementsGap}px 0`,
  },
  detailDivider: {
    borderTop: `1px solid ${ui.border.default}`,
    marginTop: spacing.elementsGap,
    marginBottom: spacing.elementsGap,
  },
};
