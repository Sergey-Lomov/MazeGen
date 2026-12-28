import { useMazeStore } from "../../store/mazeStore";
import { SidePanel } from "../SidePanel";
import { usePanelEntry } from "../panelContext";
import { pickSubjectOf, type ScenarioPickSubject } from "../../scenario/scenarioPositionPick";
import * as m from "~/paraglide/messages";

const HINT: Record<ScenarioPickSubject, () => string> = {
  cell: m["scenario_map.pick_hint_cell"],
  basic: m["scenario_map.pick_hint_basic"],
  teleport: m["scenario_map.pick_hint_teleport"],
  vertical_passage: m["scenario_map.pick_hint_vertical_passage"],
  elevator: m["scenario_map.pick_hint_elevator"],
};

/** The panel view of a `scenario-position-pick` entry (GitHub issue #1166): the scenario map shows the maze while it is on top, the click
 *  on the maze (`ScenarioPositionController`) commits the position and closes it. Escape and the close button cancel. */
export function ScenarioPositionPickView() {
  const { params } = usePanelEntry("scenario-position-pick");
  const passageKind = useMazeStore((s) => s.scenarioComponents.find((c) => c.id === params.componentId)?.passageKind);
  return <SidePanel title={m["scenario_map.pick_title"]()} subtitle={HINT[pickSubjectOf(params.target, passageKind)]()}>{null}</SidePanel>;
}
