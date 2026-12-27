import type { PresetEndpoint } from "../../domain/presetEndpoint";
import { useMazeStore } from "../../store/mazeStore";
import { SidePanel } from "../SidePanel";
import { Stack } from "../Layout";
import { SelectRow } from "../SelectRow";
import { TextFieldRow } from "../TextFieldRow";
import { IntegerRow } from "../IntegerRow";
import { ToggleRow } from "../ToggleRow";
import { Button } from "../Button";
import { presetEndpoint } from "../../domain/presetEndpoint";
import { WarningBubble } from "../WarningBubble";
import { StaticSubGroup } from "./StaticSubGroup";
import { ScenarioConditionEditor } from "./ScenarioConditionEditor";
import { ScenarioVariableSelectRow } from "./ScenarioVariableSelectRow";
import { usePanelEntry } from "../panelContext";
import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import {
  SCENARIO_EVENT_APPLIES, SCENARIO_PASSAGE_KINDS, canRemoveComponent, defaultComponentSettings,
  type ScenarioCell, type ScenarioComponent, type ScenarioEventApply, type ScenarioEventSettings, type ScenarioPassageKind,
} from "../../scenario/scenarioModel";
import { scenarioMapOf } from "../../store/slices/scenarioSlice";
import { spacing } from "../../styles/theme";
import { scenarioWarningDetailKey } from "../../store/scenarioGenerationInput";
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
  const { params } = usePanelEntry("scenario-component");
  const component = useMazeStore((s) => s.scenarioComponents.find((c) => c.id === params.componentId));
  if (!component) return null;
  return <ScenarioComponentPanel key={component.id} component={component} />;
}

/** Side panel with the settings of one scenario component (GitHub issue #1160): the name shown on the map, the kind-specific settings
 *  and the coordinates of the node or passage. Every edit goes to the store at once. */
function ScenarioComponentPanel({ component }: { component: ScenarioComponent }) {
  const rename = useMazeStore((s) => s.renameScenarioComponent);
  const patch = useMazeStore((s) => s.patchScenarioComponentSettings);
  const requestRemove = useMazeStore((s) => s.requestRemoveScenarioComponent);
  const removable = useMazeStore((s) => canRemoveComponent(scenarioMapOf(s), component.id));
  const floorCount = useMazeStore((s) => s.floors.length);
  const warningCode = useMazeStore((s) => warningCodesById(scenarioWarningDetailKey(s)).get(component.id));
  // A component saved before it had settings starts from the defaults of its kind.
  const defaults = defaultComponentSettings(component.kind);
  const cell = component.cell ?? defaults.cell;
  const from = component.from ?? defaults.from;
  const to = component.to ?? defaults.to;
  const event = component.event ?? defaults.event;
  const condition = component.condition ?? defaults.condition;
  const passageKind = component.passageKind ?? defaults.passageKind;
  // No fixed position: the scenario stage chooses one at generation (GitHub issue #1164).
  const unplaced = component.unplaced === true;

  return (
    <SidePanel title={m["scenario_map.panel_title"]({ type: SCENARIO_KIND_UI[component.kind].label() })}>
      <div style={{ padding: spacing.groupGap }}>
      <Stack gap="groupGap">
        <TextFieldRow label={m["scenario_map.name"]()} value={component.name} onChange={(name) => rename(component.id, name)} isValid={(raw) => raw.trim() !== ""} inputWidth={140} />
        {(component.kind === "start" || component.kind === "finish") && <WaypointRows kind={component.kind} floorCount={floorCount} />}
        {(cell || (from && to)) && (
          <ToggleRow
            label={m["scenario_map.preset_coordinates"]()}
            checked={!unplaced}
            onChange={(on) => patch(component.id, { unplaced: on ? undefined : true })}
          />
        )}
        {cell && !unplaced && (
          <StaticSubGroup label={m["scenario_map.position"]()}>
            <CellRows cell={cell} floorCount={floorCount} onChange={(next) => patch(component.id, { cell: next })} />
          </StaticSubGroup>
        )}
        {from && to && passageKind && (
          <>
            {!unplaced && (
              <>
                <StaticSubGroup label={m["scenario_map.passage_from"]()}>
                  <CellRows cell={from} floorCount={floorCount} onChange={(next) => patch(component.id, { from: next })} />
                </StaticSubGroup>
                <StaticSubGroup label={m["scenario_map.passage_to"]()}>
                  <CellRows cell={to} floorCount={floorCount} onChange={(next) => patch(component.id, { to: next })} />
                </StaticSubGroup>
              </>
            )}
            <SelectRow
              label={m["scenario_map.link_type"]()}
              value={passageKind}
              options={SCENARIO_PASSAGE_KINDS.map((kind) => ({ value: kind, label: PASSAGE_KIND_LABEL[kind]() }))}
              onChange={(next) => patch(component.id, { passageKind: next })}
            />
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
        <Button
          variant="destructive"
          disabled={!removable}
          title={removable ? undefined : m["scenario_map.last_waypoint_hint"]()}
          layoutStyle={{ width: "100%", marginTop: spacing.groupGap }}
          onClick={() => requestRemove(component.id)}
        >
          {m["scenario_map.remove_button"]()}
        </Button>
        {warningCode && <WarningBubble message={componentWarningText(warningCode)} />}
      </Stack>
      </div>
    </SidePanel>
  );
}

/** Start and finish share their coordinates with the preset marker of the same name (GitHub issue #1160): the marker is the one entity, so
 *  a start placed in Preset connections shows here and the other way round. No coordinates means no marker. */
function WaypointRows({ kind, floorCount }: { kind: "start" | "finish"; floorCount: number }) {
  const marker = useMazeStore((s) => (kind === "start" ? s.presetStart : s.presetFinish));
  const setWaypointMarker = useMazeStore((s) => s.setScenarioWaypointMarker);
  const setMarker = (endpoint: PresetEndpoint | null) => setWaypointMarker(kind, endpoint);
  const cell: ScenarioCell | null = marker ? { x: marker.point[0], y: marker.point[1], level: marker.level ?? 0 } : null;
  return (
    <StaticSubGroup label={m["scenario_map.position"]()}>
      <ToggleRow
        label={m["scenario_map.place_in_maze"]()}
        checked={cell !== null}
        onChange={(on) => setMarker(on ? presetEndpoint([0, 0]) : null)}
      />
      {cell && (
        <CellRows
          cell={cell}
          floorCount={floorCount}
          onChange={(next) => setMarker(presetEndpoint([next.x, next.y], undefined, next.level === 0 ? undefined : next.level))}
        />
      )}
    </StaticSubGroup>
  );
}

function CellRows({ cell, floorCount, onChange }: { cell: ScenarioCell; floorCount: number; onChange: (cell: ScenarioCell) => void }) {
  return (
    <>
      <IntegerRow label="X" value={cell.x} onChange={(x) => onChange({ ...cell, x })} />
      <IntegerRow label="Y" value={cell.y} onChange={(y) => onChange({ ...cell, y })} />
      {floorCount > 1 && <IntegerRow label={m["scenario_map.floor"]()} value={cell.level + 1} min={1} max={floorCount} onChange={(floor) => onChange({ ...cell, level: floor - 1 })} />}
    </>
  );
}

function EventRows({ event, onChange }: { event: ScenarioEventSettings; onChange: (event: ScenarioEventSettings) => void }) {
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
