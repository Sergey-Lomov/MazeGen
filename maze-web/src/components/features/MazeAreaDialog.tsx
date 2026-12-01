import { useMemo, useState, type CSSProperties } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { ItemSelectDialog } from "../dialogs/ItemSelectDialog";
import { Button } from "../Button";
import { listFloorAreas, defaultAreaOffset } from "../../composition/mazeArea";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "../../composition/mazeAreaData";
import { ui, typography, radius, inset } from "../../styles/theme";
import * as m from "~/paraglide/messages";

interface Props {
  onClose: () => void;
}

/** The choices are keyed `floorId` for a whole floor and `floorId#index` for one of its enclosed parts. */
const WHOLE = "";

function keyOf(floorId: string, index: number | null): string {
  return index === null ? `${floorId}#${WHOLE}` : `${floorId}#${index}`;
}

/** Add-area dialog of the composition (GitHub issue #1100): every floor and the parts of it enclosed by gluings, grouped
 *  by floor. The same area can be added again and again. */
export function MazeAreaDialog({ onClose }: Props) {
  const floors = useMazeStore((s) => s.floors);
  const floorFields = useMazeStore((s) => s.floorFields);
  const floorTopology = useMazeStore((s) => s.floorTopology);
  const addElement = useMazeStore((s) => s.addCompositionElement);
  // Reading the topology asks core once per floor change; the list does not change while the dialog is open.
  const choices = useMemo(() => {
    const state = useMazeStore.getState();
    return listFloorAreas(state).flatMap((floor) => [
      { key: keyOf(floor.floorId, null), floorId: floor.floorId, floorTitle: floor.title, index: null as number | null, part: 0, label: m["composition.area_dialog.whole_floor"]() },
      ...floor.parts.map((part) => ({
        key: keyOf(floor.floorId, part.index),
        floorId: floor.floorId,
        floorTitle: floor.title,
        index: part.index as number | null,
        part: part.part,
        label: m["composition.area_dialog.part"]({ part: part.part, cells: part.cells }),
      })),
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the inputs of the topology reads, taken from the store above
  }, [floors, floorFields, floorTopology]);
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
    addElement(MAZE_AREA_TYPE_ID, { data, name });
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
