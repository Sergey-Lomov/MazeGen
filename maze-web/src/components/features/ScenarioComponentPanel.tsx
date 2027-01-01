import { Crosshair, Shapes } from "lucide-react";
import { FlatIconButton } from "../FlatIconButton";
import { useMazeStore } from "../../store/mazeStore";
import { SidePanel } from "../SidePanel";
import { Stack } from "../Layout";
import { SelectRow } from "../SelectRow";
import { ToggleRow } from "../ToggleRow";
import { TextFieldRow } from "../TextFieldRow";
import { IntegerRow } from "../IntegerRow";
import { Button } from "../Button";
import { WarningBubble } from "../WarningBubble";
import { StaticSubGroup } from "./StaticSubGroup";
import { ScenarioConditionEditor } from "./ScenarioConditionEditor";
import { ScenarioVariableSelectRow } from "./ScenarioVariableSelectRow";
import { ScenarioZoneBubble } from "./ScenarioZoneRows";
import { useOverrideTargets } from "../ZoneOverridesSection";
import { usePanelEntry } from "../panelContext";
import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import {
  SCENARIO_EVENT_APPLIES, SCENARIO_PASSAGE_KINDS, canRemoveComponent, defaultComponentSettings,
  type ScenarioCell, type ScenarioComponent, type ScenarioEventApply, type ScenarioEventSettings, type ScenarioPassageKind,
} from "../../scenario/scenarioModel";
import { scenarioMapOf } from "../../store/slices/scenarioSlice";
import { controlRowHeight, spacing, typography } from "../../styles/theme";
import { ScenarioCellBubbles } from "./ScenarioCellBubbles";
import { outsideFieldCellsKey, scenarioWarningDetailKey } from "../../store/scenarioGenerationInput";
import { componentWarningText, warningCodesById } from "./scenarioWarningTexts";
import * as m from "~/paraglide/messages";

const PASSAGE_KIND_LABEL: Record<ScenarioPassageKind, () => string> = {
  basic: m["scenario_map.link_basic"],
  teleport: m["scenario_map.link_teleport"],
  vertical_passage: m["scenario_map.link_vertical_passage"],
  elevator: m["scenario_map.link_elevator"],
};

const APPLY_LABEL: Record<ScenarioEventApply, () => string> = {
  every_visit: m["scenario_map.apply_every_visit"],
  first_visit: m["scenario_map.apply_first_visit"],
};

/** The panel view of a `scenario-component` entry: the component comes from its params (the pencil of a card opens it). */
export function ScenarioComponentView() {
  const { params, uid } = usePanelEntry("scenario-component");
  const component = useMazeStore((s) => s.scenarioComponents.find((c) => c.id === params.componentId));
  if (!component) return null;
  return <ScenarioComponentPanel key={component.id} component={component} uid={uid} />;
}

/** Side panel with the settings of one scenario component (GitHub issue #1160): the name shown on the map, the kind-specific settings
 *  and the coordinates of the node or passage. Every edit goes to the store at once. */
function ScenarioComponentPanel({ component, uid }: { component: ScenarioComponent; uid: string }) {
  const rename = useMazeStore((s) => s.renameScenarioComponent);
  const patch = useMazeStore((s) => s.patchScenarioComponentSettings);
  const requestRemove = useMazeStore((s) => s.requestRemoveScenarioComponent);
  const removable = useMazeStore((s) => canRemoveComponent(scenarioMapOf(s), component.id));
  const floorCount = useMazeStore((s) => s.floors.length);
  const pushPanel = useMazeStore((s) => s.pushPanel);
  // The pick works only where the scenario map shows the maze; the presets already show it and have the move tool (GitHub issue #1176).
  const canPick = useMazeStore((s) => s.openCard === "scenario_map");
  const setActiveFloorId = useMazeStore((s) => s.setActiveFloorId);
  const floors = useMazeStore((s) => s.floors);
  const finishPanel = useMazeStore((s) => s.finishPanel);
  const isNew = useMazeStore((s) => s.scenarioComponentEditBase?.isNew === true);
  const outsideCells = useMazeStore((s) => outsideFieldCellsKey(s));
  const warningKey = useMazeStore((s) => scenarioWarningDetailKey(s));
  const warningCodes = warningCodesById(warningKey).get(component.id) ?? [];
  // A component saved before it had settings starts from the defaults of its kind.
  const defaults = defaultComponentSettings(component.kind);
  const cell = component.cell ?? defaults.cell;
  const from = component.from ?? defaults.from;
  const to = component.to ?? defaults.to;
  const event = component.event ?? defaults.event;
  const condition = component.condition ?? defaults.condition;
  const passageKind = component.passageKind ?? defaults.passageKind;
  const passageKinds = component.passageKinds ?? (passageKind ? [passageKind] : []);
  // No fixed position: the scenario stage chooses one at generation (GitHub issue #1164).
  const unplaced = component.unplaced === true;
  // The maze opens on the floor of the position being replaced, so the current cell is in view (GitHub issue #1166).
  const startPick = (target: "cell" | "passage", at: ScenarioCell) => {
    const floor = floors[at.level];
    if (floor) setActiveFloorId(floor.id);
    pushPanel("scenario-position-pick", { componentId: component.id, target });
  };

  return (
    <SidePanel title={m["scenario_map.panel_title"]({ type: SCENARIO_KIND_UI[component.kind].label() })}>
      <div style={{ padding: spacing.groupGap }}>
      <Stack gap="groupGap">
        <TextFieldRow label={m["scenario_map.name"]()} value={component.name} onChange={(name) => rename(component.id, name)} isValid={(raw) => raw.trim() !== ""} inputWidth={140} />
        {(cell || (from && to)) && (
          <LocationRow
            component={component}
            cells={unplaced ? [] : cell ? [cell] : from && to ? [from, to] : []}
            floorCount={floorCount}
            isOutside={(i) => outsideCells.split(",").includes(`${component.id}:${i}`)}
            onPick={canPick ? () => startPick(cell ? "cell" : "passage", cell ?? from!) : undefined}
          />
        )}
        {from && to && passageKind && (
          <>
            {unplaced ? (
              <StaticSubGroup label={m["scenario_map.link_types"]()}>
                {SCENARIO_PASSAGE_KINDS.map((kind) => (
                  <ToggleRow
                    key={kind}
                    label={PASSAGE_KIND_LABEL[kind]()}
                    checked={passageKinds.includes(kind)}
                    // At least one kind stays on: with none the component could never be placed.
                    disabled={passageKinds.length === 1 && passageKinds.includes(kind)}
                    onChange={(on) => {
                      const next = SCENARIO_PASSAGE_KINDS.filter((k) => (k === kind ? on : passageKinds.includes(k)));
                      patch(component.id, { passageKinds: next, passageKind: next[0] ?? passageKind });
                    }}
                  />
                ))}
                <ToggleRow label={m["scenario_map.allow_one_way"]()} checked={component.oneWay === true} onChange={(on) => patch(component.id, { oneWay: on ? true : undefined })} />
              </StaticSubGroup>
            ) : (
              <SelectRow
                label={m["scenario_map.link_type"]()}
                value={passageKind}
                options={SCENARIO_PASSAGE_KINDS.map((kind) => ({ value: kind, label: PASSAGE_KIND_LABEL[kind]() }))}
                onChange={(next) => patch(component.id, { passageKind: next })}
              />
            )}
          </>
        )}
        {event && (
          <StaticSubGroup label={m["scenario_map.event"]()}>
            <EventRows event={event} onChange={(next) => patch(component.id, { event: next })} />
          </StaticSubGroup>
        )}
        {condition && (
          <StaticSubGroup label={m["scenario_map.restriction"]()}>
            <ScenarioConditionEditor node={condition} onChange={(next) => patch(component.id, { condition: next })} />
          </StaticSubGroup>
        )}
        <Button variant="primary" layoutStyle={{ width: "100%", marginTop: spacing.groupGap }} onClick={() => finishPanel(uid)}>
          {m["common.confirm"]()}
        </Button>
        {!isNew && (
          <Button
            variant="destructive"
            disabled={!removable}
            title={removable ? undefined : m["scenario_map.last_waypoint_hint"]()}
            layoutStyle={{ width: "100%" }}
            onClick={() => requestRemove(component.id)}
          >
            {m["scenario_map.remove_button"]()}
          </Button>
        )}
        {warningCodes.map((code) => <WarningBubble key={code} message={componentWarningText(code)} />)}
      </Stack>
      </div>
    </SidePanel>
  );
}

/** The one row of where a component goes (GitHub issues #1166, #1165): the bubbles of its exact cells (a node, or the two ends of a passage, as on the map)
 *  or, while it is left to the scenario stage, the bubble of its zone or group. The crosshair picks an exact position on the maze, the groups button
 *  picks the area for a random one; the coordinates are never typed. */
function LocationRow({ component, cells, floorCount, isOutside, onPick }: { component: ScenarioComponent; cells: readonly ScenarioCell[]; floorCount: number; isOutside: (index: number) => boolean; onPick?: () => void }) {
  const pushPanel = useMazeStore((s) => s.pushPanel);
  const { hover } = useOverrideTargets();
  return (
    <div style={locationStyles.row}>
      <span style={locationStyles.label}>{m["scenario_map.location"]()}</span>
      {component.unplaced === true ? <ScenarioZoneBubble component={component} /> : <ScenarioCellBubbles cells={cells} floorCount={floorCount} isOutside={isOutside} />}
      <span style={locationStyles.buttons}>
        {onPick && <FlatIconButton title={m["scenario_map.pick_position"]()} onClick={onPick}><Crosshair size={14} /></FlatIconButton>}
        <FlatIconButton title={m["scenario_map.zone_edit"]()} onClick={() => { hover(null); pushPanel("scenario-zone-target", { componentId: component.id }); }}><Shapes size={14} /></FlatIconButton>
      </span>
    </div>
  );
}

const locationStyles: Record<string, React.CSSProperties> = {
  // The bubble fills its frame, the icons do not: the wider gap before the icons evens out the look, the icons sit close.
  row: { display: "flex", alignItems: "center", gap: spacing.rowGap, minHeight: controlRowHeight },
  buttons: { display: "flex", alignItems: "center", gap: spacing.elementsGap },
  label: { flex: 1, display: "flex", alignItems: "center", ...typography.body },
};

export function EventRows({ event, onChange }: { event: ScenarioEventSettings; onChange: (event: ScenarioEventSettings) => void }) {
  return (
    <>
      <ScenarioVariableSelectRow value={event.variable} onChange={(variable) => onChange({ ...event, variable })} />
      <IntegerRow label={m["scenario_map.delta"]()} value={event.delta} onChange={(delta) => onChange({ ...event, delta })} />
      <SelectRow
        label={m["scenario_map.apply"]()}
        value={event.apply}
        options={SCENARIO_EVENT_APPLIES.map((apply) => ({ value: apply, label: APPLY_LABEL[apply]() }))}
        onChange={(apply) => onChange({ ...event, apply })}
      />
    </>
  );
}
