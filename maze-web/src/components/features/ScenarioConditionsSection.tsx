import * as React from "react";
import type { ScenarioConditionSettings } from "../../store/imageExportTypes";
// The look the export starts with (the default links applied), not the unlinked placeholders of `DEFAULT_SCENARIO_CONDITION_SETTINGS`.
import { DEFAULT_VECTOR_BY_WALLS_SETTINGS } from "../../store/slices/imageExportDefaults";
import { TEXT_MARGIN_RANGE, TEXT_SIZE_RANGE, MARKER_INDEX_MIN_HEIGHT, MARKER_INDEX_WIDTH_RANGE } from "../../domain/renderConstants";
import { TILE_SIZE } from "../../domain/constants";
import { spacing, typography } from "../../styles/theme";
import { Modal } from "../Modal";
import { PC, type ProjectColorEntry } from "../../pixi/selectors/projectColorsSelector";
import { conditionColorEntries, relatedConditionColors, type ConditionColorKey } from "./scenarioColorRelations";
import { CollapsibleSubGroup } from "./CollapsibleSubGroup";
import { useGate } from "./LinkContext";
import { LinkedColorRow, LinkedSelectRow, LinkedSliderRow, LinkedToggleRow } from "./LinkedRows";
import { fitConditionTextSize } from "../../pixi/imageExport/scenarioConditionData";
import { AutoFitIcon } from "./TextFitContext";
import { LabelFontRow } from "./LabelFontRow";
import { LINKED_ROWS, TextPlateRows } from "./TextSettingsRows";
import * as m from "~/paraglide/messages";

/** "Scenario" > "Passage conditions" section body (GitHub issue #1173): the plates of text drawn across the walls of conditioned passages by Vector by walls.
 *  The settings are global (never per zone); every boolean, number, color and plate shape is linkable, the color mode (a new enum) is not. See `Specs/scenario-passage-conditions.md`. */

const D = DEFAULT_VECTOR_BY_WALLS_SETTINGS.scenarioConditions;

const BORDER_WIDTH_MAX = 5;

/** The auto-fit of the text size: the largest size at which an icon with its widest comparison fits the plate (`fitConditionTextSize`). Nothing to fit (disabled) while there is no plate. */
function ConditionAutoFit({ settings, onApply }: { settings: ScenarioConditionSettings; onApply: (textSize: number) => void }) {
  const { backgroundShape } = settings;
  const fit = React.useMemo(() => fitConditionTextSize(settings), [settings]);
  const disabledReason = backgroundShape === "none" ? m["image_export.vector_by_walls.text_autofit_no_plate"]() : undefined;
  return <AutoFitIcon disabled={fit === null} onClick={() => { if (fit !== null) onApply(fit); }} disabledReason={disabledReason} />;
}

export function ScenarioConditionsSection({ settings, onChange, baseColors, isExpanded, onToggle }: {
  settings: ScenarioConditionSettings;
  onChange: (patch: Partial<ScenarioConditionSettings>) => void;
  /** The background and the floor colors, the last priority colors of every picker. */
  baseColors: ProjectColorEntry[];
  /** Reads/toggles the caller's own sections-expanded record by id: `scenario_condition_text`, `_arrows`, `_special`, `_plate`. */
  isExpanded: (id: string) => boolean;
  onToggle: (id: string) => void;
}): React.ReactElement {
  const doorsOn = useGate("scenarioConditionDoors");
  const [doorsInfoOpen, setDoorsInfoOpen] = React.useState(false);
  const [abbreviateInfoOpen, setAbbreviateInfoOpen] = React.useState(false);
  const [colorInfoOpen, setColorInfoOpen] = React.useState(false);
  // Every color of the conditions is related to the others, the plate's ones and the arrows first (`scenarioColorRelations.ts`).
  const entries = conditionColorEntries(settings);
  const related = (key: ConditionColorKey) => relatedConditionColors(key, entries, baseColors);
  return (
    <div style={styles.block}>
      <CollapsibleSubGroup id="scenario_condition_text" label={m["image_export.scenario.text_group"]()} isExpanded={isExpanded} onToggle={onToggle}>
        <LabelFontRow value={settings.textFont} onChange={(textFont) => onChange({ textFont })} linkTarget="scenarioConditions.textFont" />
        <LinkedSliderRow
          label={m["image_export.floors.size"]()}
          value={settings.textSize}
          onChange={(textSize) => onChange({ textSize })}
          min={TEXT_SIZE_RANGE.min} max={TEXT_SIZE_RANGE.max} step={TEXT_SIZE_RANGE.step}
          format={(v) => String(Math.round(v * 10) / 10)}
          trailingAction={<ConditionAutoFit settings={settings} onApply={(textSize) => onChange({ textSize })} />}
          linkTarget="scenarioConditions.textSize"
        />
        <LinkedSliderRow
          label={m["image_export.floors.padding"]()}
          value={settings.textMargin}
          onChange={(textMargin) => onChange({ textMargin })}
          min={TEXT_MARGIN_RANGE.min} max={TEXT_MARGIN_RANGE.max} step={TEXT_MARGIN_RANGE.step}
          format={String}
          linkTarget="scenarioConditions.textMargin"
        />
        <LinkedSelectRow
          label={m["image_export.scenario.condition_color_mode"]()}
          value={settings.colorMode}
          options={[
            { value: "constant", label: m["image_export.scenario.condition_color_constant"]() },
            { value: "icons", label: m["image_export.scenario.condition_color_icons"]() },
            { value: "combined", label: m["image_export.scenario.condition_color_combined"]() },
          ]}
          onChange={(colorMode) => onChange({ colorMode })}
          info={() => setColorInfoOpen(true)}
          linkTarget={null} // The color mode is a new enum with no link type: a plain row, confirmed with the user (GitHub issue #1173)
        />
        <LinkedColorRow label={m["image_export.floors.text_color"]()} color={settings.textColor} defaultColor={D.textColor} field={PC.scenarioConditionText} priorityColors={related("text")} onChange={(textColor) => onChange({ textColor })} linkTarget="scenarioConditions.textColor" />
        <LinkedToggleRow label={m["image_export.scenario.condition_wrap"]()} checked={settings.wrap} onChange={(wrap) => onChange({ wrap })} linkTarget="scenarioConditions.wrap" />
        <LinkedToggleRow label={m["image_export.scenario.condition_upper_case"]()} checked={settings.upperCase} onChange={(upperCase) => onChange({ upperCase })} linkTarget="scenarioConditions.upperCase" />
      </CollapsibleSubGroup>
      <CollapsibleSubGroup id="scenario_condition_arrows" label={m["image_export.scenario.condition_arrows_group"]()} isExpanded={isExpanded} onToggle={onToggle}>
        <LinkedToggleRow label={m["image_export.scenario.condition_arrows"]()} checked={settings.arrows} onChange={(arrows) => onChange({ arrows })} linkTarget="scenarioConditions.arrows" />
        {settings.arrows && (
          <>
            <LinkedColorRow label={m["image_export.scenario.condition_arrow_color"]()} color={settings.arrowColor} defaultColor={D.arrowColor} field={PC.scenarioConditionArrow} priorityColors={related("arrow")} onChange={(arrowColor) => onChange({ arrowColor })} linkTarget="scenarioConditions.arrowColor" />
            {([["arrowLength", m["image_export.scenario.condition_arrow_length"](), 20], ["arrowWidth", m["image_export.scenario.condition_arrow_width"](), 20], ["arrowOffset", m["image_export.scenario.condition_arrow_offset"](), 5]] as const).map(([key, label, max]) => (
              <LinkedSliderRow
                key={key}
                label={label}
                value={settings[key]}
                onChange={(value) => onChange({ [key]: value })}
                min={0} max={max} step={0.5}
                format={(v) => String(Math.round(v * 10) / 10)}
                linkTarget={`scenarioConditions.${key}`}
              />
            ))}
          </>
        )}
      </CollapsibleSubGroup>
      <CollapsibleSubGroup id="scenario_condition_special" label={m["image_export.scenario.condition_special_group"]()} isExpanded={isExpanded} onToggle={onToggle}>
        <LinkedToggleRow label={m["image_export.scenario.condition_doors"]()} checked={settings.doors} onChange={(doors) => onChange({ doors })} info={() => setDoorsInfoOpen(true)} linkTarget="scenarioConditions.doors" />
        {doorsOn && (
          <LinkedSelectRow
            label={m["image_export.scenario.condition_door_style"]()}
            value={settings.doorStyle}
            options={[
              { value: "lock", label: m["image_export.scenario.condition_door_style_lock"]() },
              { value: "gap", label: m["image_export.scenario.condition_door_style_gap"]() },
              { value: "swing", label: m["image_export.scenario.condition_door_style_swing"]() },
              { value: "tick", label: m["image_export.scenario.condition_door_style_tick"]() },
            ]}
            onChange={(doorStyle) => onChange({ doorStyle })}
            linkTarget={null} // The door style is a new enum with no link type: a plain row like the color mode, confirmed with the user (GitHub issue #1174)
          />
        )}
        <LinkedSliderRow
          label={m["image_export.scenario.condition_door_size"]()}
          value={settings.doorSize}
          onChange={(doorSize) => onChange({ doorSize })}
          min={4} max={20} step={0.5}
          format={(v) => String(Math.round(v * 10) / 10)}
          linkTarget="scenarioConditions.doorSize"
        />
        <LinkedSliderRow
          label={m["image_export.scenario.condition_door_thickness"]()}
          value={settings.doorThickness}
          onChange={(doorThickness) => onChange({ doorThickness })}
          min={0.5} max={10} step={0.5}
          format={(v) => String(Math.round(v * 10) / 10)}
          linkTarget="scenarioConditions.doorThickness"
        />
        <LinkedToggleRow label={m["image_export.scenario.condition_abbreviate"]()} checked={settings.abbreviate} onChange={(abbreviate) => onChange({ abbreviate })} info={() => setAbbreviateInfoOpen(true)} linkTarget="scenarioConditions.abbreviate" />
      </CollapsibleSubGroup>
      <CollapsibleSubGroup id="scenario_condition_plate" label={m["image_export.scenario.plate_group"]()} isExpanded={isExpanded} onToggle={onToggle}>
        <TextPlateRows
          rows={LINKED_ROWS}
          plate={settings}
          onChange={onChange}
          details={settings.backgroundShape !== "none"}
          borderWidthMax={BORDER_WIDTH_MAX}
          links={{ backgroundShape: "scenarioConditions.backgroundShape", cornerRadius: "scenarioConditions.cornerRadius", skew: "scenarioConditions.skew", gap: "scenarioConditions.gap", borderWidth: "scenarioConditions.borderWidth", fillColor: "scenarioConditions.fillColor", borderColor: "scenarioConditions.borderColor" }}
          fill={{ field: PC.scenarioConditionFill, defaultColor: D.fillColor, priorityColors: related("plateFill") }}
          border={{ field: PC.scenarioConditionBorder, defaultColor: D.borderColor, priorityColors: related("plateBorder") }}
          sizeRows={<>
            <LinkedToggleRow label={m["image_export.scenario.auto_width"]()} checked={settings.autoWidth} onChange={(autoWidth) => onChange({ autoWidth })} linkTarget="scenarioConditions.autoWidth" />
            <LinkedSliderRow
              label={m["image_export.floors.width"]()}
              value={settings.width}
              onChange={(width) => onChange({ width: Math.round(width) })}
              min={MARKER_INDEX_WIDTH_RANGE.min} max={MARKER_INDEX_WIDTH_RANGE.max} step={1}
              format={(v) => String(Math.round(v))}
              linkTarget="scenarioConditions.width"
            />
            <LinkedSliderRow
              label={m["image_export.floors.height"]()}
              value={settings.height}
              onChange={(height) => onChange({ height: Math.round(height) })}
              min={MARKER_INDEX_MIN_HEIGHT} max={0.5 * TILE_SIZE} step={1}
              format={(v) => String(Math.round(v))}
              linkTarget="scenarioConditions.height"
            />
          </>}
        />
      </CollapsibleSubGroup>
      {colorInfoOpen && (
        <Modal title={m["image_export.scenario.condition_color_mode"]()} onClose={() => setColorInfoOpen(false)}>
          <div style={styles.info}>
            <div style={typography.caption}>{m["image_export.scenario.condition_color_info"]()}</div>
            {([["constant", m["image_export.scenario.condition_color_constant"](), m["image_export.scenario.condition_color_info_constant"]()],
              ["icons", m["image_export.scenario.condition_color_icons"](), m["image_export.scenario.condition_color_info_icons"]()],
              ["combined", m["image_export.scenario.condition_color_combined"](), m["image_export.scenario.condition_color_info_combined"]()]] as const).map(([key, label, text]) => (
              <div key={key} style={styles.infoItem}>
                <div style={typography.body}>{label}</div>
                <div style={{ ...typography.caption, lineHeight: 1.4 }}>{text}</div>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {abbreviateInfoOpen && (
        <Modal title={m["image_export.scenario.condition_abbreviate"]()} onClose={() => setAbbreviateInfoOpen(false)}>
          <div style={{ ...typography.caption, lineHeight: 1.4 }}>{m["image_export.scenario.condition_abbreviate_info"]()}</div>
        </Modal>
      )}
      {doorsInfoOpen && (
        <Modal title={m["image_export.scenario.condition_doors"]()} onClose={() => setDoorsInfoOpen(false)}>
          <div style={{ ...typography.caption, lineHeight: 1.4 }}>{m["image_export.scenario.condition_doors_info"]()}</div>
        </Modal>
      )}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  block: { display: "flex", flexDirection: "column", gap: spacing.itemGap },
  info: { display: "flex", flexDirection: "column", gap: spacing.sectionGap },
  infoItem: { display: "flex", flexDirection: "column", gap: spacing.elementsGap },
};
