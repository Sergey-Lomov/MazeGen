import * as React from "react";
import type { ScenarioOverrideField } from "../../store/scenarioNodeEventStyle";
import { dialogSpacing, indent, spacing, typography, ui } from "../../styles/theme";
import { Modal } from "../Modal";
import { SelectableList, SelectableRow } from "../SelectableList";
import { Tooltip } from "../Tooltip";
import { SCENARIO_OVERRIDE_TREE, type ScenarioOverrideNode } from "./scenarioOverrideTree";
import * as m from "~/paraglide/messages";

/** The dialog that picks the parameter to override for a variable (GitHub issue #1157): every overridable parameter under the headings of the settings panel,
 *  indented by depth. A parameter the variable already overrides stays in the list, grey and not selectable, with a tooltip saying why. A pick applies and closes. */
export function ScenarioOverridePickerDialog({ variableName, taken, hidden, labelOf, onPick, onClose }: {
  /** What the variable is called in the dialog: the name from the scenario map, or its id. */
  variableName: string;
  /** The parameters the variable already overrides. */
  taken: readonly ScenarioOverrideField[];
  /** Parameters that make no sense in the current settings (the size adaptation without area spread): not listed. */
  hidden: (field: ScenarioOverrideField) => boolean;
  labelOf: (field: ScenarioOverrideField) => string;
  onPick: (field: ScenarioOverrideField) => void;
  onClose: () => void;
}) {
  const title = m["image_export.scenario.override_dialog_title"]({ name: variableName });

  const renderItems = (items: (ScenarioOverrideField | ScenarioOverrideNode)[], depth: number): React.ReactNode[] => items.map((item) => {
    if (typeof item !== "string") return renderNode(item, depth);
    if (hidden(item)) return null;
    const isTaken = taken.includes(item);
    const row = (
      <SelectableRow key={item} value={item} selected={false} disabled={isTaken} indented={depth}>
        {labelOf(item)}
      </SelectableRow>
    );
    // The list owns keyboard focus, so the wrapper is no tab stop; the bubble still shows on hover.
    return isTaken ? (
      <Tooltip key={item} content={m["image_export.scenario.override_taken"]()} placement="right" block focusable={false}>
        {row}
      </Tooltip>
    ) : row;
  });

  const renderNode = (node: ScenarioOverrideNode, depth: number): React.ReactNode => {
    const children = renderItems(node.items, depth + 1).filter((child) => child !== null);
    if (children.length === 0) return null;
    return (
      <div key={node.heading()} role="group" aria-label={node.heading()}>
        <div style={{ ...styles.heading, paddingLeft: dialogSpacing.paddingX + depth * indent.tree }}>{node.heading()}</div>
        {children}
      </div>
    );
  };

  return (
    <Modal
      title={title}
      size="compact"
      onClose={onClose}
      rawBody={(
        // No `values`: a pick applies at once, so the arrow keys must not walk (and pick) the rows.
        <SelectableList appearance="dialog" compact autoFocus selected={null} onSelect={(field) => { onPick(field as ScenarioOverrideField); onClose(); }} ariaLabel={title} style={styles.list}>
          {SCENARIO_OVERRIDE_TREE.map((node) => renderNode(node, 0))}
        </SelectableList>
      )}
    />
  );
}

const styles: Record<string, React.CSSProperties> = {
  list: { overflowY: "auto", padding: `${spacing.itemGap}px 0`, gap: spacing.itemGap },
  heading: { ...typography.body, color: ui.text.secondary, paddingRight: dialogSpacing.paddingX, paddingTop: spacing.itemGap },
};
