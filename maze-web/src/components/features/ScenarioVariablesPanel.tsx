import React, { useMemo, useState } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { variableNameProblem, variableUsage, type ScenarioVariable, type ScenarioVariableUsage } from "../../scenario/scenarioModel";
import { Button } from "../Button";
import { ConfirmModal } from "../ConfirmModal";
import { EditIconButton } from "../EditIconButton";
import { useFieldHint } from "../FieldHint";
import { Inline, Stack } from "../Layout";
import { ListCell, ListCellAction } from "../ListCell";
import { NumberInput } from "../NumberInput";
import { SelectRow } from "../SelectRow";
import { SidePanel } from "../SidePanel";
import { Tooltip } from "../Tooltip";
import { WarningIcon } from "../WarningIcon";
import { usePanelEntry } from "../panelContext";
import { ScenarioPictogramIcon } from "./ScenarioPictogramIcon";
import { pictogramOptions } from "./scenarioPictogramOptions";
import { sharedStyles } from "../../styles/shared";
import { disabled, spacing, typography, ui } from "../../styles/theme";
import * as m from "~/paraglide/messages";

/** Side panel of the scenario variables (GitHub issue #1162): one `ListCell` per variable and an "Add" button. Picking a cell
 *  highlights the components that use the variable on the scenario map; the pencil opens the edit panel, the trash deletes the
 *  variable with the components that use it, after a confirmation. */
export function ScenarioVariablesPanel() {
  const variables = useMazeStore((s) => s.scenarioVariables);
  const add = useMazeStore((s) => s.addScenarioVariable);
  return <ScenarioVariablesList variables={variables} onAdd={add} renderCell={(variable) => <VariableCell key={variable.id} variable={variable} />} />;
}

/** The frame of a variables list (GitHub issues #1162, #1177), shared by the scenario map and post-edit: the cells and the "Add" button. */
export function ScenarioVariablesList({ variables, onAdd, renderCell }: {
  variables: readonly ScenarioVariable[];
  onAdd: () => void;
  renderCell: (variable: ScenarioVariable) => React.ReactNode;
}) {
  return (
    <SidePanel title={m["scenario_map.variables_title"]()}>
      <div style={styles.list}>
        {variables.length === 0 && <div style={styles.empty}>{m["scenario_map.variables_empty"]()}</div>}
        {variables.map(renderCell)}
      </div>
      <Stack gap="groupGap" style={styles.body}>
        <Button variant="primary" onClick={onAdd}>{m["scenario_map.variable_add"]()}</Button>
      </Stack>
    </SidePanel>
  );
}

function VariableCell({ variable }: { variable: ScenarioVariable }) {
  const selected = useMazeStore((s) => s.scenarioSelectedVariable === variable.id);
  const components = useMazeStore((s) => s.scenarioComponents);
  const usage = useMemo(() => variableUsage(components, variable.id), [components, variable.id]);
  const select = useMazeStore((s) => s.selectScenarioVariable);
  const edit = useMazeStore((s) => s.editScenarioVariable);
  const remove = useMazeStore((s) => s.removeScenarioVariable);
  return <ScenarioVariableCell variable={variable} usage={usage} current={selected} onClick={() => select(variable.id)} onEdit={() => edit(variable.id)} onRemove={() => remove(variable.id)} />;
}

/** One variable of a variables list (GitHub issues #1162, #1177): shared by the scenario map and post-edit. The pencil opens the edit panel, the trash
 *  removes the variable after a confirmation; hover and click are the host's. */
export function ScenarioVariableCell({ variable, usage, current = false, onClick, onMouseEnter, onMouseLeave, onEdit, onRemove }: {
  variable: ScenarioVariable;
  usage: ScenarioVariableUsage;
  current?: boolean;
  onClick?: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  return (
    <>
      <ListCell
        data-testid="scenario-variable-cell"
        current={current}
        style={onClick ? { cursor: "pointer" } : undefined}
        onClick={onClick}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        title={<span style={styles.titleRow}><ScenarioPictogramIcon pictogram={variable.icon} /><span style={styles.name}>{variable.name}</span></span>}
        truncateTitle
        titleAddon={usage.total === 0 && <WarningIcon messages={[m["scenario_map.variable_unused_warning"]()]} />}
        actionsPlacement="title"
        actions={(
          <>
            <EditIconButton title={m["scenario_map.variable_edit"]()} onClick={onEdit} />
            <ListCellAction action="delete" title={m["scenario_map.variable_delete"]()} danger onAction={() => setConfirmingRemove(true)} />
          </>
        )}
        details={<span style={styles.hint}>{m["scenario_map.variable_initial"]({ value: String(variable.initial) })}</span>}
      >
        <div style={styles.usage}>
          <span style={styles.hint}>{m["scenario_map.variable_usage"]({ count: usage.total })}</span>
          <Tooltip
            content={(
              <div>
                <div>{m["scenario_map.variable_usage_tooltip_total"]({ count: usage.total })}</div>
                <div>{m["scenario_map.variable_usage_tooltip_node_events"]({ count: usage.nodeEvents })}</div>
                <div>{m["scenario_map.variable_usage_tooltip_passage_events"]({ count: usage.passageEvents })}</div>
                <div>{m["scenario_map.variable_usage_tooltip_passage_restrictions"]({ count: usage.passageConditions })}</div>
              </div>
            )}
          >
            <span data-testid="scenario-variable-usage-breakdown" style={styles.hint}>
              {`(${usage.nodeEvents} / ${usage.passageEvents} / ${usage.passageConditions})`}
            </span>
          </Tooltip>
        </div>
      </ListCell>
      {confirmingRemove && (
        <ConfirmModal
          message={usage.total === 0
            ? m["scenario_map.variable_delete_confirm_unused"]({ name: variable.name })
            : m["scenario_map.variable_delete_confirm"]({ name: variable.name, count: usage.total })}
          onConfirm={() => { setConfirmingRemove(false); onRemove(); }}
          onCancel={() => setConfirmingRemove(false)}
        />
      )}
    </>
  );
}

/** The edit panel of one variable (GitHub issue #1162): name, initial value and icon, changed live; the cross takes the changes back (a variable just created is removed), "Confirm" keeps them. An empty or a taken name
 *  is refused by a field hint and not stored; leaving the field restores the stored name. */
export function ScenarioVariableEditPanel() {
  const { params, uid } = usePanelEntry("scenario-variable-edit");
  const variable = useMazeStore((s) => s.scenarioVariables.find((v) => v.id === params.variableId));
  const variables = useMazeStore((s) => s.scenarioVariables);
  const patch = useMazeStore((s) => s.patchScenarioVariable);
  const finishPanel = useMazeStore((s) => s.finishPanel);
  const closePanel = useMazeStore((s) => s.closePanel);
  const remove = useMazeStore((s) => s.removeScenarioVariable);
  const isNew = useMazeStore((s) => s.scenarioVariableEditBase?.isNew === true);
  const components = useMazeStore((s) => s.scenarioComponents);
  const usage = useMemo(() => variableUsage(components, params.variableId), [components, params.variableId]);
  if (!variable) return null;
  return (
    <ScenarioVariableEditForm
      variable={variable}
      variables={variables}
      usage={usage}
      isNew={isNew}
      onPatch={(change) => patch(variable.id, change)}
      onConfirm={() => finishPanel(uid)}
      onRemove={() => { closePanel(uid, "done"); remove(variable.id); }}
    />
  );
}

/** The form of the variable edit panel (GitHub issues #1162, #1177), shared by the scenario map and post-edit: name, initial value and icon, changed live.
 *  An empty or a taken name is refused by a field hint and not stored; leaving the field restores the stored name. */
export function ScenarioVariableEditForm({ variable, variables, usage, isNew, onPatch, onConfirm, onRemove }: {
  variable: ScenarioVariable;
  variables: readonly ScenarioVariable[];
  usage: ScenarioVariableUsage;
  isNew: boolean;
  onPatch: (patch: Partial<Omit<ScenarioVariable, "id">>) => void;
  onConfirm: () => void;
  onRemove: () => void;
}) {
  const hint = useFieldHint();
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [name, setName] = useState(variable.name);

  const onName = (text: string) => {
    setName(text);
    const next = variableNameProblem(variables, text, variable.id);
    if (next === null) {
      hint.dismiss();
      onPatch({ name: text });
    } else hint.show({
      key: `scenario-variable-name-${next}`,
      tone: "error",
      message: () => (next === "empty" ? m["scenario_map.empty_name_hint"]() : m["scenario_map.variable_name_duplicate"]()),
    });
  };

  return (
    <SidePanel title={m["scenario_map.variable_edit_title"]()}>
      <Stack gap="groupGap" style={styles.body}>
        <Inline gap="groupGap">
          <span style={styles.label}>{m["scenario_map.variable_name"]()}</span>
          <input
            ref={hint.anchorRef}
            type="text"
            name="scenario-variable-name"
            aria-label={m["scenario_map.variable_name"]()}
            aria-describedby={hint.describedBy}
            style={{ ...sharedStyles.textFieldSm, width: 160, flexShrink: 0, ...hint.fieldStyle }}
            value={name}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => onName(e.target.value)}
            onBlur={() => { setName(variable.name); hint.dismiss(); }}
          />
        </Inline>
        <Inline gap="groupGap">
          <span style={styles.label}>{m["scenario_map.variable_initial_field"]()}</span>
          <NumberInput
            name="scenario-variable-initial"
            ariaLabel={m["scenario_map.variable_initial_field"]()}
            value={String(variable.initial)}
            integer
            min={-2147483648}
            max={2147483647}
            style={{ ...sharedStyles.textFieldSm, width: 80, flexShrink: 0 }}
            onChange={(value) => onPatch({ initial: Number(value) })}
          />
        </Inline>
        <SelectRow label={m["scenario_map.variable_icon"]()} value={variable.icon} options={pictogramOptions()} onChange={(icon) => onPatch({ icon })} />
        <Button variant="primary" layoutStyle={{ width: "100%", marginTop: spacing.groupGap }} onClick={onConfirm}>{m["common.confirm"]()}</Button>
        {!isNew && <Button variant="destructive" layoutStyle={{ width: "100%" }} onClick={() => setConfirmingRemove(true)}>{m["scenario_map.remove_button"]()}</Button>}
      </Stack>
      {hint.hint}
      {confirmingRemove && (
        <ConfirmModal
          message={usage.total === 0
            ? m["scenario_map.variable_delete_confirm_unused"]({ name: variable.name })
            : m["scenario_map.variable_delete_confirm"]({ name: variable.name, count: usage.total })}
          onConfirm={() => { setConfirmingRemove(false); onRemove(); }}
          onCancel={() => setConfirmingRemove(false)}
        />
      )}
    </SidePanel>
  );
}

const styles: Record<string, React.CSSProperties> = {
  body: { padding: spacing.groupGap },
  list: { display: "flex", flexDirection: "column", borderTop: `1px solid ${ui.border.default}` },
  empty: { ...disabled(typography.body), textAlign: "center", padding: `${spacing.itemGap}px ${spacing.groupGap}px` },
  // A block-level flex row, not inline-flex: an inline-flex box sits on the text baseline and rides up beside the other title addons.
  titleRow: { display: "flex", alignItems: "center", gap: spacing.itemGap, minWidth: 0 },
  name: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  hint: { ...typography.body, color: ui.text.tertiary },
  usage: { display: "flex", gap: spacing.itemGap, paddingTop: spacing.elementsGap },
  label: { flex: 1, ...typography.body },
};
