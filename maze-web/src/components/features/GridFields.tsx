import { useState, type CSSProperties } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { Button } from "../Button";
import { Inline, Stack } from "../Layout";
import { NumberInput } from "../NumberInput";
import { ItemSelectDialog } from "../dialogs/ItemSelectDialog";
import { getSheetBox } from "../../pixi/viewportScaleBridge";
import { controlGridOrigin } from "../../composition/compositionGrid";
import { gridOriginByArea, gridOriginBySheet } from "../../composition/gridOffsets";
import type { GridData } from "../../composition/gridData";
import { MAZE_AREA_TYPE_ID } from "../../composition/mazeAreaData";
import { sharedStyles } from "../../styles/shared";
import { ui, typography, radius, inset } from "../../styles/theme";
import * as m from "~/paraglide/messages";

/** Edit-panel fields of a grid element (GitHub issue #1104): its offset typed in, and three one-shot ways to set it: to the grid of
 *  one of the composition's maze areas, to the sheet (the least move that lines the cells up with it) and to the control grid. */
export function GridFields({ data, onChange }: { data: GridData; onChange: (data: GridData) => void }) {
  const elements = useMazeStore((s) => s.compositions.find((c) => c.id === s.activeCompositionId)?.elements);
  const areas = (elements ?? []).filter((e) => e.type === MAZE_AREA_TYPE_ID);
  const [choosing, setChoosing] = useState(false);
  const [areaId, setAreaId] = useState("");

  const setOffset = (offset: GridData["offset"]) => onChange({ ...data, offset });
  // The grid's cell (0, 0) lands on the area's cell (0, 0): the area draws its floor's cells moved by its offset.
  const toArea = (id: string) => {
    const area = areas.find((a) => a.id === id);
    if (area) setOffset(gridOriginByArea(area));
  };
  const offsetByArea = () => {
    if (areas.length === 1) toArea(areas[0].id);
    else {
      setAreaId(areas[0]?.id ?? "");
      setChoosing(true);
    }
  };
  const offsetBySheet = () => {
    const offset = gridOriginBySheet(getSheetBox(), useMazeStore.getState().activeFieldConfig, data.offset);
    if (offset) setOffset(offset);
  };
  const fromControl = () => {
    const state = useMazeStore.getState();
    setOffset({ ...controlGridOrigin(state.compositions.find((c) => c.id === state.activeCompositionId), state.compositionGridSync, getSheetBox()) });
  };

  return (
    <Stack gap="itemGap">
      <Inline gap="itemGap" justify="space-between">
        <span style={styles.label}>{m["composition.grid_element.offset"]()}</span>
        <Inline gap="rowGap">
          {(["x", "y"] as const).map((axis) => (
            <Inline key={axis} gap="itemGap">
              <span style={styles.axis}>{axis.toUpperCase()}</span>
              <NumberInput
                name={`composition-grid-offset-${axis}`}
                style={{ ...sharedStyles.input, width: 35 }}
                value={String(data.offset[axis])}
                onChange={(value) => setOffset({ ...data.offset, [axis]: Number(value) })}
              />
            </Inline>
          ))}
        </Inline>
      </Inline>
      <Button
        variant="secondary"
        layoutStyle={FULL_WIDTH}
        onClick={offsetByArea}
        disabled={areas.length === 0}
        title={areas.length === 0 ? m["composition.grid_element.by_area_hint"]() : m["composition.grid_element.by_area_tip"]()}
        data-testid="composition-grid-offset-area"
      >
        {m["composition.grid_element.by_area"]()}
      </Button>
      <Button variant="secondary" layoutStyle={FULL_WIDTH} onClick={offsetBySheet} title={m["composition.grid_element.by_sheet_tip"]()} data-testid="composition-grid-offset-sheet">{m["composition.grid_element.by_sheet"]()}</Button>
      <Button variant="secondary" layoutStyle={FULL_WIDTH} onClick={fromControl} title={m["composition.grid_element.from_control_tip"]()} data-testid="composition-grid-offset-control">{m["composition.grid_element.from_control"]()}</Button>
      {choosing && (
        <ItemSelectDialog
          title={m["composition.grid_element.area_dialog_title"]()}
          items={areas.map((a) => ({ id: a.id, label: a.name }))}
          selectedId={areaId}
          onSelectId={setAreaId}
          rightPanel={<div style={styles.hint}>{m["composition.grid_element.area_dialog_hint"]()}</div>}
          footer={(
            <>
              <Button variant="secondary" dialogAction layoutStyle={styles.dialogButton} onClick={() => setChoosing(false)}>{m["common.cancel"]()}</Button>
              <Button
                variant="primary"
                dialogAction
                layoutStyle={styles.dialogButton}
                onClick={() => {
                  toArea(areaId);
                  setChoosing(false);
                }}
              >
                {m["composition.grid_element.area_dialog_apply"]()}
              </Button>
            </>
          )}
          onClose={() => setChoosing(false)}
          onConfirm={() => {
            toArea(areaId);
            setChoosing(false);
          }}
        />
      )}
    </Stack>
  );
}

const FULL_WIDTH: CSSProperties = { width: "100%" };

const styles: Record<string, CSSProperties> = {
  label: { ...typography.body, minWidth: 70 },
  axis: { ...typography.body },
  hint: { ...typography.body, lineHeight: 1.6, color: ui.text.secondary },
  dialogButton: { ...typography.control, padding: `${inset.buttonInsetY}px ${inset.buttonInsetX}px`, cursor: "default", borderRadius: radius.sm },
};
