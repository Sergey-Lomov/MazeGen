import { useMazeStore } from "../../store/mazeStore";
import { EntityChoiceDialog, type EntityChoiceRow } from "./EntityChoiceDialog";
import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import { postEditKindsFor, type PostEditScenarioKind } from "../../scenario/scenarioPostEdit";
import * as m from "~/paraglide/messages";

interface Props {
  onClose: () => void;
}

/** Dialog of the post-edit "Place scenario element" tool (GitHub issue #1177), opened by a click on a cell or a side: what can be added there, all
 *  rows creating something new (primary buttons). A cell offers a node event, the start and the finish (disabled with a tooltip while already set);
 *  a side offers a passage event and a passage condition. A choice adds the element and, for an element, opens its settings. */
export function PostEditScenarioPlaceDialog({ onClose }: Props) {
  const position = useMazeStore((s) => s.postEditScenarioPlacePrompt);
  const meta = useMazeStore((s) => s.postEditDerived?.meta);
  const chooseKind = useMazeStore((s) => s.choosePostEditScenarioKind);
  const chooseMarker = useMazeStore((s) => s.choosePostEditMarker);
  if (!position) return null;

  const rows: EntityChoiceRow[] = postEditKindsFor(position.target).map((kind) => ({ key: kind, title: SCENARIO_KIND_UI[kind].addLabel(), bubbles: [], primary: true }));
  if (position.target === "cell") {
    rows.push(
      { key: "start", title: m["post_edit.place_add_start"](), bubbles: [], primary: true, ...(meta?.start ? { disabledReason: m["post_edit.place_start_exists"]() } : {}) },
      { key: "finish", title: m["post_edit.place_add_finish"](), bubbles: [], primary: true, ...(meta?.finish ? { disabledReason: m["post_edit.place_finish_exists"]() } : {}) },
    );
  }

  return <EntityChoiceDialog
    title={m["preset.place_scenario_title"]()}
    rows={rows}
    onSelect={(row) => {
      if (row.key === "start" || row.key === "finish") chooseMarker(row.key);
      else chooseKind(row.key as PostEditScenarioKind);
    }}
    onClose={onClose}
    compact
    bare
  />;
}
