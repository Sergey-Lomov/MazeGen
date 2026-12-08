import { useMemo } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { SelectRow } from "../SelectRow";
import { listAreaChoices } from "../../composition/areaChoices";
import type { MazeAreaData } from "../../composition/mazeAreaData";
import * as m from "~/paraglide/messages";

/** Edit-panel fields of a maze area (GitHub issue #1105): its floor and the part of it. Changing the floor shows the whole of
 *  the new floor; the offset stays. A part that no longer exists is still listed, so the select shows what the data holds. */
export function MazeAreaFields({ data, onChange }: { data: MazeAreaData; onChange: (data: MazeAreaData) => void }) {
  const floors = useMazeStore((s) => s.floors);
  const floorFields = useMazeStore((s) => s.floorFields);
  const floorTopology = useMazeStore((s) => s.floorTopology);
  // Reading the topology asks core once per floor change.
  const choices = useMemo(
    () => listAreaChoices(useMazeStore.getState()),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the inputs of the topology reads, taken from the store above
    [floors, floorFields, floorTopology],
  );
  const WHOLE = "whole";
  const floorOptions: { value: string; label: string }[] = floors.map((f) => ({ value: f.id, label: f.title }));
  if (!floorOptions.some((o) => o.value === data.floorId)) floorOptions.unshift({ value: data.floorId, label: data.floorId });
  const areaOptions: { value: string; label: string }[] = choices
    .filter((c) => c.floorId === data.floorId)
    .map((c) => ({ value: c.index === null ? WHOLE : String(c.index), label: c.label }));
  const current = data.area === null ? WHOLE : String(data.area);
  if (!areaOptions.some((o) => o.value === current)) areaOptions.push({ value: current, label: current });

  return (
    <>
      <SelectRow
        label={m["composition.area_edit.floor"]()}
        value={data.floorId}
        options={floorOptions}
        onChange={(floorId) => onChange({ ...data, floorId, area: null })}
        testId="composition-area-floor"
      />
      <SelectRow
        label={m["composition.area_edit.area"]()}
        value={current}
        options={areaOptions}
        onChange={(value) => onChange({ ...data, area: value === WHOLE ? null : Number(value) })}
        testId="composition-area-part"
      />
    </>
  );
}
