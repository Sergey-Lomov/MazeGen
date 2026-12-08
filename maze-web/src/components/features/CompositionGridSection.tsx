import { useState } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { Stack } from "../Layout";
import { SelectRow } from "../SelectRow";
import { ToggleRow } from "../ToggleRow";
import { SliderRow } from "../SliderRow";
import { SectionHeader } from "../SectionHeader";
import { Button } from "../Button";
import { getSheetBox } from "../../pixi/viewportScaleBridge";
import {
  DEFAULT_COMPOSITION_GRID,
  FRAME_ANCHORS,
  GRID_SHEET_CORNERS,
  gridOriginOf,
  SNAP_KINDS,
  type CompositionGrid,
  type GridOriginBinding,
  type SnapKind,
} from "../../composition/compositionGrid";
import { bottomGridElement } from "../../composition/gridData";
import { MAZE_AREA_TYPE_ID } from "../../composition/mazeAreaData";
import { gridOriginByArea, gridOriginBySheet } from "../../composition/gridOffsets";
import * as m from "~/paraglide/messages";

/** Range of the grid offset sliders, and of the typed value, in world units. */
const OFFSET_SLIDER_RANGE = 500;
const OFFSET_PRECISE_RANGE = 100000;

const MANUAL = "manual";
const SHEET_PREFIX = "sheet:";
const AREA_PREFIX = "area:";

/** The select value of a binding, and back. */
function bindingValue(binding: GridOriginBinding): string {
  if (binding.kind === "sheet_corner") return SHEET_PREFIX + binding.corner;
  if (binding.kind === "maze_area") return AREA_PREFIX + binding.elementId;
  return MANUAL;
}

function bindingOf(value: string): GridOriginBinding {
  if (value.startsWith(SHEET_PREFIX)) {
    const corner = GRID_SHEET_CORNERS.find((c) => c === value.slice(SHEET_PREFIX.length));
    if (corner) return { kind: "sheet_corner", corner };
  }
  if (value.startsWith(AREA_PREFIX)) return { kind: "maze_area", elementId: value.slice(AREA_PREFIX.length) };
  return { kind: "manual" };
}

/** The composition grid and snapping settings (GitHub issue #1104): whether the control grid is shown and follows the grid element, which targets dragging snaps to, by which point of an
 *  element's frame, and where the grid's origin is. The control grid is drawn on the main canvas while its switch is on. */
export function CompositionGridSection() {
  const [expanded, setExpanded] = useState(true);
  const snap = useMazeStore((s) => s.compositionSnap);
  const controlGrid = useMazeStore((s) => s.compositionControlGrid);
  const setControlGrid = useMazeStore((s) => s.setCompositionControlGrid);
  const gridSync = useMazeStore((s) => s.compositionGridSync);
  const setGridSync = useMazeStore((s) => s.setCompositionGridSync);
  const setSnap = useMazeStore((s) => s.setCompositionSnap);
  const setGrid = useMazeStore((s) => s.setCompositionGrid);
  const grid: CompositionGrid = useMazeStore((s) => s.compositions.find((c) => c.id === s.activeCompositionId)?.grid ?? DEFAULT_COMPOSITION_GRID);
  const elements = useMazeStore((s) => s.compositions.find((c) => c.id === s.activeCompositionId)?.elements);
  const areas = (elements ?? []).filter((e) => e.type === MAZE_AREA_TYPE_ID);
  // The grid belongs to the composition, which auto compositions own.
  const autoLocked = useMazeStore((s) => s.autoCompositions);
  // While the control grid follows a grid element, its own origin is not used: it is set on the element.
  const followsElement = gridSync && !!bottomGridElement(elements ?? []);
  const gridLocked = autoLocked || followsElement;

  const fieldConfig = useMazeStore((s) => s.activeFieldConfig);
  const selectedId = useMazeStore((s) => s.selectedCompositionElementId);
  const selectedArea = areas.find((a) => a.id === selectedId);

  // One-shot, manual from then on: the grid moves the least that makes its cells line up with the sheet.
  const alignToSheet = () => {
    const sheet = getSheetBox();
    const state = useMazeStore.getState();
    const offset = gridOriginBySheet(sheet, fieldConfig, gridOriginOf(state.compositions.find((c) => c.id === state.activeCompositionId), sheet));
    if (offset) setGrid({ binding: { kind: "manual" }, offset });
  };
  // The grid's cell (0, 0) lands on the area's cell (0, 0): the area draws its floor's cells moved by its offset.
  const alignToArea = () => {
    if (selectedArea) setGrid({ binding: { kind: "manual" }, offset: gridOriginByArea(selectedArea) });
  };

  const toggleKind = (kind: SnapKind, on: boolean) => {
    setSnap({ kinds: on ? SNAP_KINDS.filter((k) => k === kind || snap.kinds.includes(k)) : snap.kinds.filter((k) => k !== kind) });
  };

  const originOptions = [
    { value: MANUAL, label: m["composition.grid.origin.manual"]() },
    ...GRID_SHEET_CORNERS.map((corner) => ({ value: SHEET_PREFIX + corner, label: m[`composition.grid.origin.sheet_${corner}`]() })),
    ...areas.map((area) => ({ value: AREA_PREFIX + area.id, label: m["composition.grid.origin.maze_area"]({ name: area.name }) })),
  ];
  // A binding to a removed element has no row: it is shown as the manual one it falls back to.
  const currentValue = originOptions.some((o) => o.value === bindingValue(grid.binding)) ? bindingValue(grid.binding) : MANUAL;

  return (
    <Stack gap="itemGap">
      <SectionHeader label={m["composition.grid.title"]()} expanded={expanded} onToggle={() => setExpanded(!expanded)} />
      {expanded && (
        <>
          <ToggleRow label={m["composition.grid.control"]()} checked={controlGrid} onChange={setControlGrid} />
          <ToggleRow label={m["composition.grid.sync"]()} checked={gridSync} onChange={setGridSync} />
          {SNAP_KINDS.map((kind) => (
            <ToggleRow key={kind} label={m[`composition.grid.snap_${kind}`]()} checked={snap.kinds.includes(kind)} onChange={(on) => toggleKind(kind, on)} />
          ))}
          <SelectRow
            label={m["composition.grid.anchor"]()}
            value={snap.anchor}
            options={FRAME_ANCHORS.map((anchor) => ({ value: anchor, label: m[`composition.grid.anchor.${anchor}`]() }))}
            onChange={(anchor) => setSnap({ anchor })}
            testId="composition-grid-anchor"
          />
          <SelectRow
            label={m["composition.grid.origin"]()}
            value={currentValue}
            options={originOptions}
            onChange={(value) => setGrid({ binding: bindingOf(value) })}
            disabled={gridLocked}
            testId="composition-grid-origin"
          />
          <Button variant="secondary" layoutStyle={{ width: "100%" }} onClick={alignToSheet} disabled={gridLocked} data-testid="composition-grid-align-sheet">
            {m["composition.grid.align_sheet"]()}
          </Button>
          <Button
            variant="secondary"
            layoutStyle={{ width: "100%" }}
            onClick={alignToArea}
            disabled={gridLocked || !selectedArea}
            title={selectedArea ? undefined : m["composition.grid.align_area_hint"]()}
            data-testid="composition-grid-align-area"
          >
            {m["composition.grid.align_area"]()}
          </Button>
          {currentValue === MANUAL && (["x", "y"] as const).map((axis) => (
            <SliderRow
              key={axis}
              label={m[`composition.grid.offset_${axis}`]()}
              value={grid.offset[axis]}
              onChange={(value) => setGrid({ offset: { ...grid.offset, [axis]: value } })}
              min={-OFFSET_SLIDER_RANGE}
              max={OFFSET_SLIDER_RANGE}
              step={1}
              preciseMin={-OFFSET_PRECISE_RANGE}
              preciseMax={OFFSET_PRECISE_RANGE}
              format={String}
              disabled={gridLocked}
            />
          ))}
        </>
      )}
    </Stack>
  );
}
