import { placeCompositionElement } from "../../pixi/imageExport/compositionPlacement";
import { useMemo, useState, type CSSProperties } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { ItemSelectDialog } from "../dialogs/ItemSelectDialog";
import { Button } from "../Button";
import { defaultAreaOffset } from "../../composition/mazeArea";
import { listAreaChoices } from "../../composition/areaChoices";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "../../composition/mazeAreaData";
import { ui, typography, radius, inset } from "../../styles/theme";
import * as m from "~/paraglide/messages";

interface Props {
  onClose: () => void;
  /** The world point the added area is centred at (a click with the tool picked); without it the area takes its default place. */
  at?: { x: number; y: number };
}

/** The choices are keyed `floorId` for a whole floor and `floorId#index` for one of its enclosed parts. */
const WHOLE = "";

function keyOf(floorId: string, index: number | null): string {
  return index === null ? `${floorId}#${WHOLE}` : `${floorId}#${index}`;
}

/** Add-area dialog of the composition (GitHub issue #1100): every floor and the parts of it enclosed by gluings, grouped
 *  by floor. The same area can be added again and again. */
export function MazeAreaDialog({ onClose, at }: Props) {
  const floors = useMazeStore((s) => s.floors);
  const floorFields = useMazeStore((s) => s.floorFields);
  const floorTopology = useMazeStore((s) => s.floorTopology);
  const addElement = useMazeStore((s) => s.addCompositionElement);
  // Reading the topology asks core once per floor change; the list does not change while the dialog is open.
  const choices = useMemo(() => listAreaChoices(useMazeStore.getState()).map((c) => ({ ...c, key: keyOf(c.floorId, c.index) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the inputs of the topology reads, taken from the store above
    [floors, floorFields, floorTopology]);
  const [selectedKey, setSelectedKey] = useState(choices[0]?.key ?? "");
  const selected = choices.find((c) => c.key === selectedKey);

  function add() {
    if (!selected) return;
    const state = useMazeStore.getState();
    const composition = state.compositions.find((c) => c.id === state.activeCompositionId);
    const base = { floorId: selected.floorId, area: selected.index };
    const data: MazeAreaData = { ...base, offset: defaultAreaOffset(state, composition?.elements ?? [], base) };
    const name = selected.index === null
      ? m["composition.area.name_floor"]({ floor: selected.floorTitle })
      : m["composition.area.name_part"]({ floor: selected.floorTitle, part: selected.part });
    if (at) placeCompositionElement(MAZE_AREA_TYPE_ID, at, { data, name });
    else addElement(MAZE_AREA_TYPE_ID, { data, name });
    onClose();
  }

  const items = choices.map((c) => ({ id: c.key, label: c.label, section: c.floorTitle }));
  const footer = (
    <>
      <Button variant="secondary" dialogAction layoutStyle={styles.button} onClick={onClose}>{m["common.cancel"]()}</Button>
      <Button variant="primary" dialogAction layoutStyle={styles.button} disabled={!selected} onClick={add}>{m["composition.area_dialog.add"]()}</Button>
    </>
  );
  return (
    <ItemSelectDialog
      title={m["composition.area_dialog.title"]()}
      items={items}
      selectedId={selectedKey}
      onSelectId={setSelectedKey}
      rightPanel={<div style={styles.hint}>{m["composition.area_dialog.hint"]()}</div>}
      footer={footer}
      onClose={onClose}
      onConfirm={selected ? add : undefined}
    />
  );
}

const styles: Record<string, CSSProperties> = {
  hint: { ...typography.body, lineHeight: 1.6, color: ui.text.secondary },
  button: { ...typography.control, padding: `${inset.buttonInsetY}px ${inset.buttonInsetX}px`, cursor: "default", borderRadius: radius.sm },
};
