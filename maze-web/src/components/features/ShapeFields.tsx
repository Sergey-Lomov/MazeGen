import { Stack } from "../Layout";
import { spacing } from "../../styles/theme";
import { SelectRow } from "../SelectRow";
import { SliderRow } from "../SliderRow";
import { UnregisteredColorRow } from "../ColorRow";
import {
  BORDER_POSITIONS, END_SIZE_RANGE, LINE_END_KINDS, CURVE_TYPE_ID, LINE_STYLES, POLYGON_TYPE_ID, REGULAR_POLYGON_TYPE_ID, SIDES_RANGE, STROKE_WIDTH_RANGE, isPathType,
  type LineData, type LineEnd, type RegularPolygonData, type ShapeData, type ShapeStyle,
} from "../../composition/shapeData";
import { alphaOf } from "../../composition/colorAlpha";
import { EmbeddedHotkeyHint } from "../EmbeddedHotkeyHint";
import * as m from "~/paraglide/messages";

/** One end of a line: its kind and, for an arrow or a circle, its size right under it. */
function EndRows({ label, end, onChange, testId }: { label: string; end: LineEnd; onChange: (end: LineEnd) => void; testId: string }) {
  return (
    <>
      <SelectRow
        label={label}
        value={end.kind}
        options={LINE_END_KINDS.map((kind) => ({ value: kind, label: m[`composition.shape.end_kind.${kind}`]() }))}
        onChange={(kind) => onChange({ ...end, kind })}
        testId={testId}
      />
      {end.kind !== "none" && (
        <SliderRow
          label={m["composition.shape.end_size"]()}
          value={end.size}
          onChange={(size) => onChange({ ...end, size })}
          min={END_SIZE_RANGE.min}
          max={END_SIZE_RANGE.max / 4}
          step={1}
          preciseMax={END_SIZE_RANGE.max}
          preciseMin={END_SIZE_RANGE.min}
          format={String}
        />
      )}
    </>
  );
}

/** What belongs to a type beyond the style: a line's type (straight or curve), its two ends and their fill; a regular polygon's
 *  number of sides. Everything else about a shape's geometry (points, size, turn) is edited by dragging on the canvas
 *  (`CompositionShapeController`). */
function TypeFields({ typeId, data, onChange }: { typeId: string; data: ShapeData; onChange: (data: ShapeData) => void }) {
  if (isPathType(typeId)) {
    const line = data as LineData;
    return (
      <>
        <EndRows label={m["composition.shape.start_end"]()} end={line.startEnd} onChange={(startEnd) => onChange({ ...line, startEnd })} testId="composition-line-start-end" />
        <EndRows label={m["composition.shape.end_end"]()} end={line.endEnd} onChange={(endEnd) => onChange({ ...line, endEnd })} testId="composition-line-end-end" />
        {(line.startEnd.kind !== "none" || line.endEnd.kind !== "none") && (
          <UnregisteredColorRow label={m["composition.shape.ends_fill_color"]()} color={line.endFillColor} alpha={alphaOf(line.endFillAlpha)} onChange={(endFillColor, endFillAlpha) => onChange({ ...line, endFillColor, endFillAlpha })} />
        )}
      </>
    );
  }
  if (typeId === REGULAR_POLYGON_TYPE_ID) {
    return (
      <SliderRow
        label={m["composition.shape.sides"]()}
        value={(data as RegularPolygonData).sides}
        onChange={(sides) => onChange({ ...data, sides } as ShapeData)}
        min={SIDES_RANGE.min}
        max={12}
        step={1}
        preciseMax={SIDES_RANGE.max}
        preciseMin={SIDES_RANGE.min}
        format={String}
      />
    );
  }
  return null;
}

/** Style rows. A line has its own color, width and style and no border or fill; a closed shape has a border (color, width and
 *  style) and a fill color. */
function StyleFields({ line, data, onChange }: { line: boolean; data: ShapeData; onChange: (data: ShapeData) => void }) {
  return (
    <>
      <UnregisteredColorRow label={line ? m["composition.shape.line_color"]() : m["composition.shape.stroke_color"]()} color={data.strokeColor} alpha={alphaOf(data.strokeAlpha)} onChange={(strokeColor, strokeAlpha) => onChange({ ...data, strokeColor, strokeAlpha })} />
      <SliderRow
        label={line ? m["composition.shape.line_width"]() : m["composition.shape.stroke_width"]()}
        value={data.strokeWidth}
        onChange={(strokeWidth) => onChange({ ...data, strokeWidth })}
        min={STROKE_WIDTH_RANGE.min}
        max={STROKE_WIDTH_RANGE.max / 5}
        step={0.5}
        preciseMax={STROKE_WIDTH_RANGE.max}
        format={String}
      />
      <SelectRow
        label={line ? m["composition.shape.line_line_style"]() : m["composition.shape.line_style"]()}
        value={data.lineStyle}
        options={LINE_STYLES.map((style) => ({ value: style, label: m[`composition.shape.line_style.${style}`]() }))}
        onChange={(lineStyle) => onChange({ ...data, lineStyle })}
        testId="composition-shape-line-style"
      />
      {!line && (
        <SelectRow
          label={m["composition.shape.border_position"]()}
          value={(data as ShapeStyle).borderPosition}
          options={BORDER_POSITIONS.map((position) => ({ value: position, label: m[`composition.shape.border_position.${position}`]() }))}
          onChange={(borderPosition) => onChange({ ...data, borderPosition } as ShapeData)}
          testId="composition-shape-border-position"
        />
      )}
      {!line && (
        <UnregisteredColorRow label={m["composition.shape.fill_color"]()} color={(data as ShapeStyle).fillColor} alpha={alphaOf((data as ShapeStyle).fillAlpha)} onChange={(fillColor, fillAlpha) => onChange({ ...data, fillColor, fillAlpha } as ShapeData)} />
      )}
    </>
  );
}

/** The edit fields of a geometric shape element (GitHub issue #1102): the type's own settings, then the style. Geometry has no
 *  fields: it is dragged on the canvas. */
export function ShapeFields({ typeId, data, onChange }: { typeId: string; data: ShapeData; onChange: (data: ShapeData) => void }) {
  return (
    <Stack gap="itemGap">
      <TypeFields typeId={typeId} data={data} onChange={onChange} />
      <StyleFields line={isPathType(typeId)} data={data} onChange={onChange} />
    </Stack>
  );
}

/** What the mouse and keys do while a shape is edited on the canvas; the same kind of hints as the teleport connector editor's.
 *  Adding and removing points exists for lines and polygons, the curve handle keys for a curved line. */
export function ShapeHints({ typeId }: { typeId: string }) {
  const editsPoints = isPathType(typeId) || typeId === POLYGON_TYPE_ID;
  const curve = typeId === CURVE_TYPE_ID;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: spacing.groupGap, marginTop: spacing.groupGap * 2 }}>
      {editsPoints && <EmbeddedHotkeyHint keys={["LMB"]}>{m["composition.shape.hint_double_click"]()}</EmbeddedHotkeyHint>}
      {curve && <EmbeddedHotkeyHint keys={["Alt"]}>{m["image_export.teleport_connector_editor.hint_independent_handles"]()}</EmbeddedHotkeyHint>}
      {curve && <EmbeddedHotkeyHint keys={["shift"]}>{m["image_export.teleport_connector_editor.hint_symmetric_handles"]()}</EmbeddedHotkeyHint>}
      <EmbeddedHotkeyHint keys={["P"]}>{m["composition.shape.hint_preview"]()}</EmbeddedHotkeyHint>
    </div>
  );
}
