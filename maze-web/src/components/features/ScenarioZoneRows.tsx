import { useMazeStore } from "../../store/mazeStore";
import type { ZoneOverrideTarget } from "../../store/zonesTypes";
import type { ScenarioComponent } from "../../scenario/scenarioModel";
import { zoneTargetExists } from "../../domain/scenarioZones";
import { useOverrideTargets } from "../ZoneOverridesSection";
import { Bubble } from "../Bubble";
import { usePanelEntry } from "../panelContext";
import { ZoneTargetPanel } from "./ZoneTargetPanel";
import * as m from "~/paraglide/messages";

/** The bubble of the zone or group of an unplaced component (the automatic "Whole maze" zone by default): hover lights it on the canvas, a click
 *  goes to its floor. A zone or group deleted since shows as such, in the warning colors. */
export function ScenarioZoneBubble({ component }: { component: ScenarioComponent }) {
  return component.zone ? <ZoneTargetBubble target={component.zone} /> : null;
}

/** The standard bubble of a zone or group: hover lights it on the canvas, a click shows a floor that holds its cells unless the active one does.
 *  The debug log uses it for the zone of a random placement (GitHub issue #1178). */
export function ZoneTargetBubble({ target }: { target: ZoneOverrideTarget }) {
  const exists = useMazeStore((s) => zoneTargetExists(target, s.zones, s.zoneGroups));
  const { targets, showTarget, hover } = useOverrideTargets();
  if (!exists) return <Bubble data-testid="scenario-zone-deleted" variant="warning">{m["scenario_map.zone_deleted"]()}</Bubble>;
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

/** The panel view of a `scenario-zone-target` entry: the picked zone or group becomes the component's zone. */
export function ScenarioZoneTargetView() {
  const entry = usePanelEntry("scenario-zone-target");
  const component = useMazeStore((s) => s.scenarioComponents.find((c) => c.id === entry.params.componentId));
  const patch = useMazeStore((s) => s.patchScenarioComponentSettings);
  const closePanel = useMazeStore((s) => s.closePanel);
  if (!component) return null;
  const pick = (target: ZoneOverrideTarget) => {
    // Choosing an area leaves the position to the scenario stage (GitHub issue #1165).
    patch(component.id, { zone: target, unplaced: true });
    closePanel(entry.uid, "done");
  };
  return <ZoneTargetPanel title={m["scenario_map.zone_pick_title"]()} onPick={pick} />;
}
