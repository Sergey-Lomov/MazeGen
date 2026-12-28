import React from "react";
import { useMazeStore } from "../../store/mazeStore";
import type { ZoneOverrideTarget } from "../../store/zonesTypes";
import type { ScenarioComponent } from "../../scenario/scenarioModel";
import { WHOLE_MAZE_ZONE_ID, scenarioZoneTarget, zoneTargetExists } from "../../domain/scenarioZones";
import { useOverrideTargets } from "../ZoneOverridesSection";
import { Bubble } from "../Bubble";
import { EditIconButton } from "../EditIconButton";
import { usePanelEntry } from "../panelContext";
import { ZoneTargetPanel } from "./ZoneTargetPanel";
import { controlRowHeight, spacing, typography } from "../../styles/theme";
import * as m from "~/paraglide/messages";

/** The bubble of the zone or group of an unplaced component (the automatic "Whole maze" zone without one): hover lights it on the canvas, a click
 *  goes to its floor. A zone or group deleted since shows as such, in the warning colors. */
export function ScenarioZoneBubble({ component }: { component: ScenarioComponent }) {
  const exists = useMazeStore((s) => (component.zone ? zoneTargetExists(component.zone, s.zones, s.zoneGroups) : true));
  const { targets, showTarget, hover } = useOverrideTargets();
  if (!exists) return <Bubble data-testid="scenario-zone-deleted" variant="warning">{m["scenario_map.zone_deleted"]()}</Bubble>;
  const target: ZoneOverrideTarget = component.zone ?? { kind: "zone", id: WHOLE_MAZE_ZONE_ID };
  const shown = targets({ zoneIds: target.kind === "zone" ? [target.id] : [], groupIds: target.kind === "group" ? [target.id] : [] })[0];
  if (!shown) return null;
  return (
    <Bubble
      data-testid="scenario-zone-target"
      colors={shown.colors}
      onMouseEnter={() => hover(target)}
      onMouseLeave={() => hover(null)}
      onClick={() => showTarget(target)}
    >
      {shown.label}
    </Bubble>
  );
}

/** The panel row of that choice (GitHub issue #1165), one value: the label, the bubble and the edit button opening the shared zone and group picker.
 *  The row is as high as the coordinate row, so switching the location does not move the panel. */
export function ScenarioZoneRow({ component }: { component: ScenarioComponent }) {
  const pushPanel = useMazeStore((s) => s.pushPanel);
  const { hover } = useOverrideTargets();
  return (
    <div style={styles.row}>
      <span style={styles.text}>
        <span style={styles.label}>{m["scenario_map.zone"]()}</span>
        <ScenarioZoneBubble component={component} />
      </span>
      <EditIconButton title={m["scenario_map.zone_edit"]()} onClick={() => { hover(null); pushPanel("scenario-zone-target", { componentId: component.id }); }} />
    </div>
  );
}

/** The panel view of a `scenario-zone-target` entry: the picked zone or group becomes the component's zone. */
export function ScenarioZoneTargetView() {
  const entry = usePanelEntry("scenario-zone-target");
  const component = useMazeStore((s) => s.scenarioComponents.find((c) => c.id === entry.params.componentId));
  const patch = useMazeStore((s) => s.patchScenarioComponentSettings);
  const closePanel = useMazeStore((s) => s.closePanel);
  if (!component) return null;
  const pick = (target: ZoneOverrideTarget) => {
    patch(component.id, { zone: scenarioZoneTarget(target) });
    closePanel(entry.uid, "done");
  };
  return <ZoneTargetPanel title={m["scenario_map.zone_pick_title"]()} onPick={pick} />;
}

const styles: Record<string, React.CSSProperties> = {
  row: { display: "flex", alignItems: "center", gap: spacing.itemGap, minHeight: controlRowHeight },
  text: { flex: 1, minWidth: 0, display: "flex", alignItems: "baseline", gap: spacing.itemGap },
  label: { flex: 1, ...typography.body },
};
