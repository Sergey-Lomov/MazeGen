import { placeCompositionElement } from "../../pixi/imageExport/compositionPlacement";
import { useMemo, useState, type CSSProperties } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { ItemSelectDialog } from "../dialogs/ItemSelectDialog";
import { nextSelection, type MultiSelection } from "../selectionRange";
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

/** An added area starts with a radius backdrop of this many cell sides instead of the whole frame. */
const DEFAULT_ADDED_BACKDROP_RADIUS = 1;

/** The choices are keyed `floorId` for a whole floor and `floorId#index` for one of its enclosed parts. */
const WHOLE = "";

function keyOf(floorId: string, index: number | null): string {
  return index === null ? `${floorId}#${WHOLE}` : `${floorId}#${index}`;
}

/** Add-area dialog of the composition (GitHub issue #1100): every floor and the parts of it enclosed by gluings, grouped
 *  by floor. The same area can be added again and again. Shift / Ctrl+click select several areas, added together at their places on the field. */
export function MazeAreaDialog({ onClose, at }: Props) {
  const floors = useMazeStore((s) => s.floors);
  const floorFields = useMazeStore((s) => s.floorFields);
  const floorTopology = useMazeStore((s) => s.floorTopology);
  const addElement = useMazeStore((s) => s.addCompositionElement);
  // Reading the topology asks core once per floor change; the list does not change while the dialog is open.
  const choices = useMemo(() => listAreaChoices(useMazeStore.getState()).map((c) => ({ ...c, key: keyOf(c.floorId, c.index) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the inputs of the topology reads, taken from the store above
    [floors, floorFields, floorTopology]);
  const order = useMemo(() => choices.map((c) => c.key), [choices]);
  const [selection, setSelection] = useState<MultiSelection>(() => ({ ids: choices[0] ? [choices[0].key] : [], anchor: choices[0]?.key ?? "" }));
  const picked = choices.filter((c) => selection.ids.includes(c.key));

  function add() {
    if (picked.length === 0) return;
    const state = useMazeStore.getState();
    const composition = state.compositions.find((c) => c.id === state.activeCompositionId);
    // Several areas keep the places they have on the field (offset 0), so added faces line up as they do in the editor.
    const several = picked.length > 1;
    for (const choice of picked) {
      const base = { floorId: choice.floorId, area: choice.index };
      const data: MazeAreaData = { ...base, backdropRadius: DEFAULT_ADDED_BACKDROP_RADIUS, offset: several ? { x: 0, y: 0 } : defaultAreaOffset(state, composition?.elements ?? [], base) };
      const name = choice.index === null
        ? m["composition.area.name_floor"]({ floor: choice.floorTitle })
        : m["composition.area.name_part"]({ floor: choice.floorTitle, part: choice.part });
      if (at && !several) placeCompositionElement(MAZE_AREA_TYPE_ID, at, { data, name });
      else addElement(MAZE_AREA_TYPE_ID, { data, name });
    }
    onClose();
  }

  const items = choices.map((c) => ({ id: c.key, label: c.label, section: c.floorTitle }));
  const footer = (
    <>
      <Button variant="secondary" dialogAction layoutStyle={styles.button} onClick={onClose}>{m["common.cancel"]()}</Button>
      <Button variant="primary" dialogAction layoutStyle={styles.button} disabled={picked.length === 0} onClick={add}>{m["composition.area_dialog.add"]()}</Button>
    </>
  );
  return (
    <ItemSelectDialog
      title={m["composition.area_dialog.title"]()}
      items={items}
      selectedId={selection.anchor}
      selectedIds={selection.ids}
      onSelectId={(id, modifiers) => setSelection((current) => nextSelection(order, current, id, modifiers))}
      rightPanel={<div style={styles.hint}>{m["composition.area_dialog.hint"]()}</div>}
      footer={footer}
      onClose={onClose}
      onConfirm={picked.length > 0 ? add : undefined}
    />
  );
}

const styles: Record<string, CSSProperties> = {
  hint: { ...typography.body, lineHeight: 1.6, color: ui.text.secondary },
  button: { ...typography.control, padding: `${inset.buttonInsetY}px ${inset.buttonInsetX}px`, cursor: "default", borderRadius: radius.sm },
};
