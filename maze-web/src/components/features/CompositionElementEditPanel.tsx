import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Button } from "../Button";
import { hasOpenModal } from "../Modal";
import { isTypingTarget } from "../../pixi/domUtils";
import { ConfirmModal } from "../ConfirmModal";
import { useMazeStore } from "../../store/mazeStore";
import { SidePanel } from "../SidePanel";
import { Stack } from "../Layout";
import { SelectRow } from "../SelectRow";
import { SliderRow } from "../SliderRow";
import { isRotatable } from "../../composition/elementRotation";
import { SectionHeader } from "../SectionHeader";
import { TextFieldRow } from "../TextFieldRow";
import { FontRow } from "../FontRow";
import { weightsOf } from "../FontPickerPanel";
import { alphaOf } from "../../composition/colorAlpha";
import { TEXT_ALIGNMENTS, TEXT_FONT_SIZE_RANGE, TEXT_TYPE_ID, type TextData } from "../../composition/textData";
import { CANVAS_EDITED_TYPE_IDS, SHAPE_TYPE_IDS, type ShapeData } from "../../composition/shapeData";
import { IMAGE_TYPE_ID, type ImageData } from "../../composition/imageData";
import { ImageActions, ImageFields, ImageWarning } from "./ImageFields";
import { WALKTHROUGH_TYPE_ID, type WalkthroughData } from "../../composition/walkthroughData";
import { WalkthroughFields } from "./WalkthroughFields";
import { WalkthroughWarning } from "./WalkthroughWarning";
import { MAZE_AREA_TYPE_ID, type MazeAreaData } from "../../composition/mazeAreaData";
import { GRID_TYPE_ID, type GridData } from "../../composition/gridData";
import { GridFields } from "./GridFields";
import { MazeAreaFields } from "./MazeAreaFields";
import { ShapeFields, ShapeHints } from "./ShapeFields";
import { CompositionHints } from "./CompositionHints";
import { PLAIN_ROWS, TextPlateRows, TextStyleRows } from "./TextSettingsRows";
import { AutoFitIcon } from "./TextFitContext";
import { insetTextPlate, textPlateArea } from "../../pixi/renderers/textPlate";
import { fitFontSize } from "../../pixi/imageExport/textLayout";
import { capHeightRatio, makeSizedTextMeasure } from "../../pixi/imageExport/textMeasure";
import { convertsToMsdf, isMsdfFamilyLoaded, labelFontEquals, withMsdfConversion, type LabelFont } from "../../domain/renderers/fontChoice";
import { noteFontSelected } from "../../pixi/renderers/canvasLabelResolution";
import { isLabelFontLoaded, loadLabelFont } from "../../pixi/renderers/labelFont";
import { fontWeightName } from "../../store/fontLabels";
import { ui, typography, radius, spacing, indent } from "../../styles/theme";
import { sharedStyles } from "../../styles/shared";
import * as m from "~/paraglide/messages";

/** Shows the edit panel of the element the store marks as being edited, so it opens from the element list and from placing a new
 *  element alike (GitHub issue #1120). */
export function CompositionEditHost() {
  const editingId = useMazeStore((s) => s.editingCompositionElementId);
  const end = useMazeStore((s) => s.endCompositionElementEdit);
  return editingId !== null ? <CompositionElementEditPanel key={editingId} elementId={editingId} onClose={end} /> : null;
}

/** Side panel that edits one composition element (GitHub issue #1101): its name and, by type, the fields of its data. Shapes (#1102) have a geometry and a style section (`ShapeFields`). The text
 *  element has its text and alignment, a collapsible "Font" section (font, weight when the font offers more than one, size with auto-fit, padding, color) and the backplate rows shared with the floor label (`TextSettingsRows`). Every edit goes to the store at
 *  once and stay when the panel closes. A locked or removed element closes the panel. */
export function CompositionElementEditPanel({ elementId, onClose }: { elementId: string; onClose: () => void }) {
  const element = useMazeStore((s) => s.compositions.find((c) => c.id === s.activeCompositionId)?.elements.find((e) => e.id === elementId));
  const rename = useMazeStore((s) => s.renameCompositionElement);
  const update = useMazeStore((s) => s.updateCompositionElementData);
  const setRotation = useMazeStore((s) => s.setCompositionElementRotation);
  const editable = !!element && !element.locked;
  const setOnTop = useMazeStore((s) => s.setCompositionEditOnTop);
  useEffect(() => () => setOnTop(false), [setOnTop]);
  useEffect(() => {
    if (!editable) onClose();
  }, [editable, onClose]);
  const [askRemove, setAskRemove] = useState(false);
  const remove = useMazeStore((s) => s.removeCompositionElement);
  // Delete asks to remove the element, like in the list. It does not work while another panel is on top of this one, while typing in
  // a field, on a focused button or select, or while a dialog is open.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Delete" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || isTypingTarget(e.target) || hasOpenModal()) return;
      if (e.target instanceof HTMLElement && (e.target.tagName === "BUTTON" || e.target.tagName === "SELECT")) return;
      if (!useMazeStore.getState().compositionEditOnTop) return;
      e.preventDefault();
      setAskRemove(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  if (!element || !editable) return null;
  return (
    <SidePanel title={m["composition.edit_title"]()} stackKey="composition-element" onClose={onClose} onTopChange={(isTop) => setOnTop(isTop)}>
      {askRemove && (
        <ConfirmModal
          message={m["composition.confirm_remove"]({ name: element.name })}
          onConfirm={() => {
            setAskRemove(false);
            remove(element.id);
          }}
          onCancel={() => setAskRemove(false)}
        />
      )}
      <Stack gap="itemGap" style={styles.body}>
        <TextFieldRow
          label={m["composition.edit.name"]()}
          value={element.name}
          onChange={(name) => rename(element.id, name)}
          isValid={(raw) => raw.trim() !== ""}
          inputWidth={200}
        />
        {isRotatable(element.type) && (
          <SliderRow
            label={m["composition.edit.rotation"]()}
            value={element.rotation}
            onChange={(rotation) => setRotation(element.id, rotation)}
            min={0}
            max={360}
            step={1}
            format={(v) => `${Math.round(v * 10) / 10}°`}
          />
        )}
        {element.type === MAZE_AREA_TYPE_ID && (
          <MazeAreaFields data={element.data as MazeAreaData} onChange={(data) => update(element.id, data)} />
        )}
        {element.type === GRID_TYPE_ID && (
          <GridFields data={element.data as GridData} onChange={(data) => update(element.id, data)} />
        )}
        {element.type === TEXT_TYPE_ID && (
          <TextFields data={element.data as TextData} onChange={(data) => update(element.id, data)} />
        )}
        {(SHAPE_TYPE_IDS as readonly string[]).includes(element.type) && (
          <ShapeFields typeId={element.type} data={element.data as ShapeData} onChange={(data) => update(element.id, data)} />
        )}
        {element.type === IMAGE_TYPE_ID && (
          <ImageFields data={element.data as ImageData} onChange={(data) => update(element.id, data)} />
        )}
        {element.type === WALKTHROUGH_TYPE_ID && (
          <WalkthroughFields data={element.data as WalkthroughData} onChange={(data) => update(element.id, data)} />
        )}
        {element.type === IMAGE_TYPE_ID && (
          <ImageActions data={element.data as ImageData} onChange={(data) => update(element.id, data)} />
        )}
        <Button
          variant="destructive"
          // Right under the image buttons it keeps their spacing; after the fields it stands apart.
          layoutStyle={element.type === IMAGE_TYPE_ID ? styles.removeInStack : styles.remove}
          onClick={() => setAskRemove(true)}
        >
          {m["composition.remove"]()}
        </Button>
        {element.type === IMAGE_TYPE_ID && <ImageWarning url={(element.data as ImageData).url} />}
        {element.type === WALKTHROUGH_TYPE_ID && <WalkthroughWarning data={element.data as WalkthroughData} />}
        <CompositionHints>
          {([...CANVAS_EDITED_TYPE_IDS, MAZE_AREA_TYPE_ID] as readonly string[]).includes(element.type) && <ShapeHints typeId={element.type} />}
        </CompositionHints>
      </Stack>
    </SidePanel>
  );
}

/** The largest font size at which the text fits the frame's text area (the plate's body less the padding), whole text and no word broken. */
function fittedFontSize(data: TextData): number | null {
  const { hw, hh, halfWidthFor } = textPlateArea(insetTextPlate(data), data.textMargin);
  return fitFontSize(data.text, hw * 2, hh * 2, makeSizedTextMeasure(data.font), TEXT_FONT_SIZE_RANGE.min, TEXT_FONT_SIZE_RANGE.max, halfWidthFor && { halfWidthFor, capRatio: capHeightRatio(data.font) });
}

const hexToNumber = (hex: string) => Number.parseInt(hex.slice(1), 16);
const numberToHex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

function TextFields({ data, onChange }: { data: TextData; onChange: (data: TextData) => void }) {
  const font = data.font;
  // A preview of a font that is still loading must not land after a newer pick, so only the latest request is applied.
  const latestRequest = useRef(0);
  useEffect(() => {
    void loadLabelFont({ family: font.family, weight: font.weight });
  }, [font.family, font.weight]);
  const openFont = useRef<LabelFont | null>(null);
  const [open, setOpen] = useState({ font: true, plate: true });
  const toggle = (key: keyof typeof open) => setOpen((value) => ({ ...value, [key]: !value[key] }));

  const commitFont = (next: LabelFont) => {
    const request = ++latestRequest.current;
    noteFontSelected();
    // An unloaded font renders as the bundled Roboto until it loads; the data changes once it can be drawn.
    if (!next.family.trim() || isLabelFontLoaded(next) || isMsdfFamilyLoaded(next.family) || (openFont.current !== null && labelFontEquals(next, openFont.current))) {
      onChange({ ...data, font: next });
      return;
    }
    void loadLabelFont(next).then(() => { if (request === latestRequest.current) onChange({ ...data, font: next }); });
  };

  // The select always shows the current weight, even one the family lacks (a project saved elsewhere).
  const weightOptions = useMemo(() => {
    const offered = weightsOf(font.family);
    const all = offered.includes(font.weight) ? offered : [...offered, font.weight].sort((a, b) => a - b);
    return all.map((weight) => ({ value: String(weight), label: fontWeightName(weight) }));
  }, [font.family, font.weight]);

  return (
    <>
      <label style={styles.textBlock}>
        <span style={styles.label}>{m["composition.edit.text"]()}</span>
        <textarea
          style={styles.textarea}
          name="composition-element-text"
          value={data.text}
          rows={4}
          spellCheck={false}
          onChange={(e) => onChange({ ...data, text: e.target.value })}
        />
      </label>
      <SelectRow
        label={m["composition.edit.align"]()}
        value={data.align}
        options={TEXT_ALIGNMENTS.map((align) => ({ value: align, label: m[`composition.align.${align}`]() }))}
        onChange={(align) => onChange({ ...data, align })}
        testId="composition-text-align"
      />
      <SectionHeader label={m["composition.edit.font_section"]()} expanded={open.font} onToggle={() => toggle("font")} />
      {open.font && (
        <Stack gap="itemGap" style={styles.section}>
          <FontRow label={m["composition.edit.font"]()} font={font} onChange={commitFont} onOpen={() => { openFont.current = font; }} />
          {weightOptions.length > 1 && (
            <SelectRow
              label={m["font_picker.section_weight"]()}
              value={String(font.weight)}
              options={weightOptions}
              onChange={(value) => commitFont(withMsdfConversion({ family: font.family, weight: Number(value) }, convertsToMsdf(font)))}
              testId="composition-text-weight"
            />
          )}
          <TextStyleRows
            rows={PLAIN_ROWS}
            value={{ size: data.fontSize, margin: data.textMargin, color: hexToNumber(data.color), alpha: alphaOf(data.colorAlpha) }}
            onChange={(patch) => onChange({
              ...data,
              ...(patch.size !== undefined && { fontSize: patch.size }),
              ...(patch.margin !== undefined && { textMargin: patch.margin }),
              ...(patch.color !== undefined && { color: numberToHex(patch.color) }),
              ...(patch.alpha !== undefined && { colorAlpha: patch.alpha }),
            })}
            sizeRange={TEXT_FONT_SIZE_RANGE}
            sizeTrailing={<AutoFitIcon disabled={data.text.trim() === ""} onClick={() => onChange({ ...data, fontSize: fittedFontSize(data) ?? data.fontSize })} tooltipDescription={m["composition.edit.autofit_tooltip"]()} />}
          />
        </Stack>
      )}
      <SectionHeader label={m["image_export.floors.background_subsection"]()} expanded={open.plate} onToggle={() => toggle("plate")} />
      {open.plate && (
        <Stack gap="itemGap" style={styles.section}>
          <TextPlateRows rows={PLAIN_ROWS} withAlpha plate={data} onChange={(plate) => onChange({ ...data, ...plate })} shapeTestId="composition-plate-shape" />
        </Stack>
      )}
    </>
  );
}

const styles: Record<string, CSSProperties> = {
  body: { padding: spacing.groupGap },
  remove: { width: "100%", marginTop: spacing.groupGap },
  removeInStack: { width: "100%" },
  section: { paddingLeft: indent.tree },
  textBlock: { display: "flex", flexDirection: "column", gap: 4 },
  label: { ...typography.body },
  textarea: {
    ...typography.body,
    background: ui.bg.input,
    border: `1px solid ${ui.border.strong}`,
    borderRadius: radius.sm,
    padding: sharedStyles.inputSm.padding,
    resize: "vertical",
    fontFamily: "inherit",
  },
};
