import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { SelectRow } from "../SelectRow";
import { useMazeStore } from "../../store/mazeStore";
import { floorView } from "../../pixi/floorView";
import { TESSELLATION_UI } from "../../domain/geometry/tessellationUi";
import { Modal } from "../Modal";
import { typography, spacing } from "../../styles/theme";
import { SliderRow } from "../SliderRow";
import { TextFieldRow } from "../TextFieldRow";
import { projectWalkthroughMarks, walkthroughRepresentation } from "../../composition/walkthroughMarks";
import { FontRow } from "../FontRow";
import { UnregisteredColorRow } from "../ColorRow";
import { alphaOf } from "../../composition/colorAlpha";
import { weightsOf } from "../FontPickerPanel";
import { WALKTHROUGH_CELL_SIZE_RANGE, WALKTHROUGH_FONT_SIZE_RANGE, WALKTHROUGH_LINE_WIDTH_RANGE, WALKTHROUGH_SEPARATOR_MAX, WALKTHROUGH_MODES, WALKTHROUGH_ORIENTATIONS, WALKTHROUGH_STYLES, WALKTHROUGH_SYMBOL_SIZE_RANGE, type WalkthroughData } from "../../composition/walkthroughData";
import { convertsToMsdf, isMsdfFamilyLoaded, labelFontEquals, withMsdfConversion, type LabelFont } from "../../domain/renderers/fontChoice";
import { noteFontSelected } from "../../pixi/renderers/canvasLabelResolution";
import { isLabelFontLoaded, loadLabelFont } from "../../pixi/renderers/labelFont";
import { fontWeightName } from "../../store/fontLabels";
import * as m from "~/paraglide/messages";

const hexToNumber = (hex: string) => Number.parseInt(hex.slice(1), 16);
const numberToHex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

/** Settings of a solution walkthrough element (GitHub issue #1103): the style, the symbol size, the color and, for letters, the
 *  font. The frame is dragged on the canvas, like an image's. */
export function WalkthroughFields({ data, onChange }: { data: WalkthroughData; onChange: (data: WalkthroughData) => void }) {
  const font = data.font;
  const [modeInfoOpen, setModeInfoOpen] = useState(false);
  const [orientationInfoOpen, setOrientationInfoOpen] = useState(false);
  // Letters read as up/right/down/left: offered only when every floor's cells lie along the screen axes.
  const lettersOffered = useMazeStore((s) => s.floors.every((f) => {
    const kind = floorView(s, f.id)?.activeFieldConfig.tessellation.kind;
    return kind !== undefined && TESSELLATION_UI[kind].axisCells === true;
  }));
  const styles = WALKTHROUGH_STYLES.filter((style) => style !== "letters" || lettersOffered || data.style === "letters");
  const latestRequest = useRef(0);
  const openFont = useRef<LabelFont | null>(null);
  useEffect(() => {
    void loadLabelFont({ family: font.family, weight: font.weight });
  }, [font.family, font.weight]);

  // Same rule as the text element's font: an unloaded font changes the data once it can be drawn, and only the latest pick lands.
  const commitFont = (next: LabelFont) => {
    const request = ++latestRequest.current;
    noteFontSelected();
    if (!next.family.trim() || isLabelFontLoaded(next) || isMsdfFamilyLoaded(next.family) || (openFont.current !== null && labelFontEquals(next, openFont.current))) {
      onChange({ ...data, font: next });
      return;
    }
    void loadLabelFont(next).then(() => { if (request === latestRequest.current) onChange({ ...data, font: next }); });
  };

  const weightOptions = useMemo(() => {
    const offered = weightsOf(font.family);
    const all = offered.includes(font.weight) ? offered : [...offered, font.weight].sort((a, b) => a - b);
    return all.map((weight) => ({ value: String(weight), label: fontWeightName(weight) }));
  }, [font.family, font.weight]);

  // By marks the symbols are the renderer's navigation marks: the steps and the look come from there. Text marks are written as a string
  // instead of a table of symbols, which has its own settings (GitHub issue #1141).
  const byMarks = data.orientation === "marks";
  const asText = useMazeStore((s) => walkthroughRepresentation(data, projectWalkthroughMarks(s))) === "text";
  const showsFont = asText || (!byMarks && data.style === "letters");
  return (
    <>
      {!byMarks && (
        <SelectRow
          label={m["composition.walkthrough.mode"]()}
          value={data.mode}
          options={WALKTHROUGH_MODES.map((mode) => ({ value: mode, label: m[`composition.walkthrough.mode.${mode}`]() }))}
          onChange={(mode) => onChange({ ...data, mode })}
          info={() => setModeInfoOpen(true)}
          testId="composition-walkthrough-mode"
        />
      )}
      <SelectRow
        label={m["composition.walkthrough.orientation"]()}
        value={data.orientation}
        options={WALKTHROUGH_ORIENTATIONS.map((orientation) => ({ value: orientation, label: m[`composition.walkthrough.orientation.${orientation}`]() }))}
        onChange={(orientation) => onChange({ ...data, orientation })}
        info={() => setOrientationInfoOpen(true)}
        testId="composition-walkthrough-orientation"
      />
      {!byMarks && (
        <SelectRow
          label={m["composition.walkthrough.style"]()}
          value={data.style}
          options={styles.map((style) => ({ value: style, label: m[`composition.walkthrough.style.${style}`]() }))}
          onChange={(style) => onChange({ ...data, style })}
          testId="composition-walkthrough-style"
        />
      )}
      {modeInfoOpen && (
        <Modal title={m["composition.walkthrough.mode_info.title"]()} onClose={() => setModeInfoOpen(false)}>
          <div style={infoStyles.list}>
            <div style={infoStyles.text}>{m["composition.walkthrough.mode_info.intro"]()}</div>
            {WALKTHROUGH_MODES.map((mode) => (
              <div key={mode} style={infoStyles.item}>
                <div style={infoStyles.label}>{m[`composition.walkthrough.mode.${mode}`]()}</div>
                <div style={infoStyles.text}>{m[`composition.walkthrough.mode_info.${mode}`]()}</div>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {orientationInfoOpen && (
        <Modal title={m["composition.walkthrough.orientation_info.title"]()} onClose={() => setOrientationInfoOpen(false)}>
          <div style={infoStyles.list}>
            <div style={infoStyles.text}>{m["composition.walkthrough.orientation_info.intro"]()}</div>
            {WALKTHROUGH_ORIENTATIONS.map((orientation) => (
              <div key={orientation} style={infoStyles.item}>
                <div style={infoStyles.label}>{m[`composition.walkthrough.orientation.${orientation}`]()}</div>
                <div style={infoStyles.text}>{m[`composition.walkthrough.orientation_info.${orientation}`]()}</div>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {asText ? (
        <>
          <SliderRow
            label={m["composition.walkthrough.font_size"]()}
            value={data.fontSize}
            onChange={(fontSize) => onChange({ ...data, fontSize })}
            min={WALKTHROUGH_FONT_SIZE_RANGE.min}
            max={WALKTHROUGH_FONT_SIZE_RANGE.max}
            step={1}
            format={String}
          />
          <TextFieldRow
            label={m["composition.walkthrough.separator"]()}
            value={data.separator}
            onChange={(separator) => onChange({ ...data, separator })}
            normalize={(raw) => Array.from(raw).slice(0, WALKTHROUGH_SEPARATOR_MAX).join("")}
          />
        </>
      ) : (
        <>
          <SliderRow
            label={m["composition.walkthrough.symbol_size"]()}
            value={data.symbolSize}
            onChange={(symbolSize) => onChange({ ...data, symbolSize })}
            min={WALKTHROUGH_SYMBOL_SIZE_RANGE.min}
            max={WALKTHROUGH_SYMBOL_SIZE_RANGE.max}
            step={1}
            format={String}
          />
          <SliderRow
            label={m["composition.walkthrough.cell_size"]()}
            value={data.cellSize}
            onChange={(cellSize) => onChange({ ...data, cellSize })}
            min={WALKTHROUGH_CELL_SIZE_RANGE.min}
            max={WALKTHROUGH_CELL_SIZE_RANGE.max}
            step={1}
            format={String}
          />
        </>
      )}
      {!byMarks && data.style === "icons" && (
        <SliderRow
          label={m["composition.walkthrough.line_width"]()}
          value={data.lineWidth}
          onChange={(lineWidth) => onChange({ ...data, lineWidth })}
          min={WALKTHROUGH_LINE_WIDTH_RANGE.min}
          max={WALKTHROUGH_LINE_WIDTH_RANGE.max}
          step={1}
          format={String}
        />
      )}
      {(!byMarks || asText) && (
        <UnregisteredColorRow
          label={!byMarks && data.style === "icons" ? m["composition.walkthrough.target_color"]() : m["image_export.floors.text_color"]()}
          color={hexToNumber(data.color)}
          alpha={alphaOf(data.colorAlpha)}
          onChange={(color, colorAlpha) => onChange({ ...data, color: numberToHex(color), colorAlpha })}
        />
      )}
      {!byMarks && data.style === "icons" && (
        <UnregisteredColorRow label={m["composition.walkthrough.other_color"]()} color={hexToNumber(data.otherColor)} alpha={alphaOf(data.otherColorAlpha)} onChange={(color, otherColorAlpha) => onChange({ ...data, otherColor: numberToHex(color), otherColorAlpha })} />
      )}
      {showsFont && (
        <>
          <FontRow label={m["composition.edit.font"]()} font={font} onChange={commitFont} onOpen={() => { openFont.current = font; }} />
          {weightOptions.length > 1 && (
            <SelectRow
              label={m["font_picker.section_weight"]()}
              value={String(font.weight)}
              options={weightOptions}
              onChange={(value) => commitFont(withMsdfConversion({ family: font.family, weight: Number(value) }, convertsToMsdf(font)))}
              testId="composition-walkthrough-weight"
            />
          )}
        </>
      )}
    </>
  );
}

const infoStyles: Record<string, CSSProperties> = {
  list: { display: "flex", flexDirection: "column", gap: spacing.sectionGap },
  item: { display: "flex", flexDirection: "column", gap: spacing.elementsGap },
  label: { ...typography.body },
  text: { ...typography.caption, lineHeight: 1.4 },
};
