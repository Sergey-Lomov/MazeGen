import { useMazeStore } from "../../store/mazeStore";
import { EntityChoiceDialog, type EntityChoiceRow } from "./EntityChoiceDialog";
import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import { newKindsFor, unplacedComponentsFor } from "../../scenario/scenarioPlacement";
import * as m from "~/paraglide/messages";

interface Props {
  onClose: () => void;
}

/** Dialog of the "Place scenario element" tool (GitHub issue #1176), opened by a click on a cell or a side: the components with no position that fit
 *  what was clicked (node events for a cell, passage events and conditions for a side), then a row to create each kind of new one that fits.
 *  A choice puts the component at the clicked position. */
export function PresetScenarioPlaceDialog({ onClose }: Props) {
  const position = useMazeStore((s) => s.presetScenarioPlacePrompt);
  const components = useMazeStore((s) => s.scenarioComponents);
  const choose = useMazeStore((s) => s.choosePresetScenarioComponent);
  if (!position) return null;

  const rows: EntityChoiceRow[] = [
    ...unplacedComponentsFor(components, position.target).map((c) => ({ key: `existing:${c.id}`, title: c.name, bubbles: [SCENARIO_KIND_UI[c.kind].label()] })),
    ...newKindsFor(position.target).map((kind) => ({ key: `new:${kind}`, title: SCENARIO_KIND_UI[kind].addLabel(), bubbles: [], primary: true })),
  ];

  return <EntityChoiceDialog
    title={m["preset.place_scenario_title"]()}
    rows={rows}
    onSelect={(row) => {
      if (row.key.startsWith("existing:")) choose({ id: row.key.slice("existing:".length) });
      else choose({ kind: row.key.slice("new:".length) as ReturnType<typeof newKindsFor>[number] });
    }}
    onClose={onClose}
    compact
    bare
  />;
}
