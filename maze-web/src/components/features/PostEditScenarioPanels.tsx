import React, { useMemo } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { Button } from "../Button";
import { Stack } from "../Layout";
import { SidePanel } from "../SidePanel";
import { TextFieldRow } from "../TextFieldRow";
import { usePanelEntry } from "../panelContext";
import { StaticSubGroup } from "./StaticSubGroup";
import { ScenarioConditionEditor } from "./ScenarioConditionEditor";
import { ScenarioCellBubbles } from "./ScenarioCellBubbles";
import { EventRows } from "./ScenarioComponentPanel";
import { ScenarioVariablesContext } from "./scenarioVariablesContext";
import { ScenarioVariablesList, ScenarioVariableCell, ScenarioVariableEditForm } from "./ScenarioVariablesPanel";
import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import type { ScenarioCell, ScenarioVariable } from "../../scenario/scenarioModel";
import { settingsUseVariable, postEditVariableUsage, hoverOfPostEditComponents, type PostEditScenarioComponent } from "../../scenario/scenarioPostEdit";
import { controlRowHeight, disabled, spacing, typography } from "../../styles/theme";
import * as m from "~/paraglide/messages";

/** The panel view of a `post-edit-scenario-component` entry (GitHub issue #1177). */
export function PostEditScenarioComponentView() {
  const { params, uid } = usePanelEntry("post-edit-scenario-component");
  const component = useMazeStore((s) => s.postEditDraftScenarioComponents.find((c) => c.id === params.componentId));
  const variables = useMazeStore((s) => s.postEditDraftScenarioVariables);
  if (!component) return null;
  return (
    <ScenarioVariablesContext.Provider value={variables}>
      <PostEditScenarioComponentPanel key={component.id} component={component} uid={uid} />
    </ScenarioVariablesContext.Provider>
  );
}

/** Settings of one scenario component of the maze in post-edit (GitHub issue #1177): the name, the event or the restriction, and where it stands. Every
 *  change is a command of the log, so it is taken back from the Changes panel; the scenario map is not touched. The position is moved with the
 *  move tool. */
function PostEditScenarioComponentPanel({ component, uid }: { component: PostEditScenarioComponent; uid: string }) {
  const configure = useMazeStore((s) => s.configurePostEditScenarioComponent);
  const remove = useMazeStore((s) => s.removePostEditScenarioComponent);
  const finishPanel = useMazeStore((s) => s.finishPanel);
  const closePanel = useMazeStore((s) => s.closePanel);
  const floorCount = useMazeStore((s) => s.floors.length);
  const { settings, position } = component;
  const cells: ScenarioCell[] = position.target === "cell" ? [position.cell] : [position.from, position.to];
  return (
    <SidePanel title={m["scenario_map.panel_title"]({ type: SCENARIO_KIND_UI[component.kind].label() })}>
      <div style={{ padding: spacing.groupGap }}>
        <Stack gap="groupGap">
          <TextFieldRow label={m["scenario_map.name"]()} value={settings.name} onChange={(name) => configure(component.id, { ...settings, name })} isValid={(raw) => raw.trim() !== ""} inputWidth={140} />
          <div style={styles.locationRow}>
            <span style={styles.locationLabel}>{m["scenario_map.location"]()}</span>
            <ScenarioCellBubbles cells={cells} floorCount={floorCount} isOutside={() => false} />
          </div>
          {settings.event && (
            <StaticSubGroup label={m["scenario_map.event"]()}>
              <EventRows event={settings.event} onChange={(event) => configure(component.id, { ...settings, event })} />
            </StaticSubGroup>
          )}
          {settings.condition && (
            <StaticSubGroup label={m["scenario_map.restriction"]()}>
              <ScenarioConditionEditor node={settings.condition} onChange={(condition) => configure(component.id, { ...settings, condition })} />
            </StaticSubGroup>
          )}
          <Button variant="primary" layoutStyle={{ width: "100%", marginTop: spacing.groupGap }} onClick={() => finishPanel(uid)}>
            {m["common.confirm"]()}
          </Button>
          <Button variant="destructive" layoutStyle={{ width: "100%" }} onClick={() => { closePanel(uid, "done"); remove(component.id); }}>
            {m["scenario_map.remove_button"]()}
          </Button>
        </Stack>
      </div>
    </SidePanel>
  );
}

/** The variables of the scenario in post-edit (GitHub issue #1177): the copy taken at the generation, edited by commands. A variable is deleted with the
 *  components that use it, after a confirmation. */
export function PostEditScenarioVariablesPanel() {
  const variables = useMazeStore((s) => s.postEditDraftScenarioVariables);
  const add = useMazeStore((s) => s.addPostEditScenarioVariable);
  const edit = useMazeStore((s) => s.editPostEditScenarioVariable);
  return (
    <ScenarioVariablesList
      variables={variables}
      onAdd={() => { const id = add(); if (id !== null) edit(id); }}
      renderCell={(variable) => <VariableCell key={variable.id} variable={variable} />}
    />
  );
}

/** One cell of the list, the same as on the scenario map; hovering it lights the elements of the maze that read the variable. */
function VariableCell({ variable }: { variable: ScenarioVariable }) {
  const components = useMazeStore((s) => s.postEditDraftScenarioComponents);
  const hover = useMazeStore((s) => s.setPostEditHoveredEntity);
  const edit = useMazeStore((s) => s.editPostEditScenarioVariable);
  const remove = useMazeStore((s) => s.removePostEditScenarioVariable);
  const usage = useMemo(() => postEditVariableUsage(components, variable.id), [components, variable.id]);
  const users = useMemo(() => components.filter((c) => settingsUseVariable(c.settings, variable.id)), [components, variable.id]);
  return (
    <ScenarioVariableCell
      variable={variable}
      usage={usage}
      onMouseEnter={() => hover(hoverOfPostEditComponents(users))}
      onMouseLeave={() => hover(null)}
      onEdit={() => { hover(null); edit(variable.id); }}
      onRemove={() => { hover(null); remove(variable.id); }}
    />
  );
}

/** The panel view of a `post-edit-scenario-variable-edit` entry (GitHub issue #1177): the form of the scenario map, over the log. The cross takes the
 *  edits back, "Confirm" keeps them as one record. */
export function PostEditScenarioVariableEditPanel() {
  const { params, uid } = usePanelEntry("post-edit-scenario-variable-edit");
  const variable = useMazeStore((s) => s.postEditDraftScenarioVariables.find((v) => v.id === params.variableId));
  const variables = useMazeStore((s) => s.postEditDraftScenarioVariables);
  const components = useMazeStore((s) => s.postEditDraftScenarioComponents);
  const patch = useMazeStore((s) => s.patchPostEditScenarioVariable);
  const remove = useMazeStore((s) => s.removePostEditScenarioVariable);
  const finishPanel = useMazeStore((s) => s.finishPanel);
  const closePanel = useMazeStore((s) => s.closePanel);
  // Added within this panel session: the cross takes it back whole, so there is no separate removal.
  const isNew = useMazeStore((s) => s.postEditCommands.some((c) => c.kind === "addScenarioVariable" && c.variable.id === params.variableId && !(s.postEditScenarioVariableBase ?? s.postEditCommands).includes(c)));
  const usage = useMemo(() => postEditVariableUsage(components, params.variableId), [components, params.variableId]);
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

const styles: Record<string, React.CSSProperties> = {
  empty: { ...disabled(typography.body), textAlign: "center" },
  locationRow: { display: "flex", alignItems: "center", gap: spacing.rowGap, minHeight: controlRowHeight },
  locationLabel: { flex: 1, display: "flex", alignItems: "center", ...typography.body },
};
