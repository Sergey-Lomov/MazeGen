import * as React from "react";
import type { LinkPath } from "../../store/parameterLinkSchema";
import type { ColorField, ProjectColorEntry } from "../../pixi/selectors/projectColorsSelector";
import type { NavigationMarking, NavigationSettings } from "../../store/storeTypes";
import { indent, spacing, typography } from "../../styles/theme";
import { LinkedColorRow, LinkedSelectRow, LinkedSliderRow, LinkedToggleRow } from "./LinkedRows";
import { sharedStyles } from "../../styles/shared";
import { useGate } from "./LinkContext";
import { TILE_SIZE } from "../../domain/constants";
import { MARKER_INDEX_MIN_HEIGHT, MARKER_INDEX_WIDTH_RANGE } from "../../domain/renderConstants";
import { isMinimalIndexing, NAVIGATION_COVERAGES, NAVIGATION_INDEXINGS, NAVIGATION_MARKINGS, NAVIGATION_MODES, NAVIGATION_PALETTE_MODES, NAVIGATION_POSITIONINGS, NAVIGATION_SHAPE_LAYOUTS } from "../../domain/navigationOptions";
import { navigationColorOf, navigationIndexColor, navigationShapeOf, NAVIGATION_SYMBOL_SHAPES } from "../../domain/selectors/mazeSelectors/navigationMarkers";
import { PC } from "../../pixi/selectors/projectColorsSelector";
import { Modal } from "../Modal";
import { TextStyleRows, markerShapeSelectOptions } from "./MarkerFieldRows";
import { LINKED_ROWS, TextPlateRows } from "./TextSettingsRows";
import * as m from "~/paraglide/messages";


const MODE_LABEL = { none: m["image_export.navigation.mode_none"], node: m["image_export.navigation.mode_node"], edge: m["image_export.navigation.mode_edge"] } as const;
const INDEXING_LABEL = { continuous: m["image_export.navigation.indexing_continuous"], minimal: m["image_export.navigation.indexing_minimal"] } as const;
const COVERAGE_LABEL = { all: m["image_export.navigation.coverage_all"], forks: m["image_export.navigation.coverage_forks"] } as const;
const POSITIONING_LABEL = { center: m["image_export.navigation.positioning_center"], offset: m["image_export.navigation.positioning_offset"], adaptive: m["image_export.navigation.positioning_adaptive"] } as const;
const POSITIONING_INFO = { center: m["image_export.navigation.info_positioning_center"], offset: m["image_export.navigation.info_positioning_offset"], adaptive: m["image_export.navigation.info_positioning_adaptive"] } as const;
const POSITIONING_INFO_EDGE = { center: m["image_export.navigation.info_positioning_edge_center"], offset: m["image_export.navigation.info_positioning_edge_offset"], adaptive: m["image_export.navigation.info_positioning_edge_adaptive"] } as const;
const PALETTE_LABEL = { auto: m["image_export.navigation.palette_auto"], manual: m["image_export.navigation.palette_manual"] } as const;
const LAYOUT_LABEL = { auto: m["image_export.navigation.layout_auto"], manual: m["image_export.navigation.layout_manual"] } as const;

/** `list` with slot `index` set to `value`; slots before it that were never picked take their automatic value (`auto`), so the list stays dense. */
function withSlot<T>(list: readonly T[], index: number, value: T, auto: (index: number) => T): T[] {
  const next = list.slice();
  for (let j = next.length; j < index; j++) next[j] = auto(j);
  next[index] = value;
  return next;
}
const MARKING_LABEL: Record<NavigationMarking, () => string> = {
  decimal: m["image_export.navigation.marking_decimal"],
  hex: m["image_export.navigation.marking_hex"],
  alpha: m["image_export.navigation.marking_alpha"],
  color: m["image_export.navigation.marking_color"],
  symbol: m["image_export.navigation.marking_symbol"],
};

/** "Navigation" section body (GitHub issue #1137): a label on every node of the navigation graph, drawn by both vector
 *  export renderers. Only the mode switch sits at the top; the rest is one flat list that shows once a mode is chosen and
 *  follows the marking: text styling and plate for a text marking, size/shape/color for a color or symbol marking (a color
 *  marking has no border: every shape carries its own color). All geometric fields are in px. */
export function NavigationSection<P extends LinkPath>({ onSizeDraft, settings, slots, onChange, linkTargets, fillColorPriority, textColorPriority, borderColorPriority, symbolColorPriority, symbolBorderColorPriority, fillColorDefault, textColorDefault, borderColorDefault, symbolColorDefault, fillColorField, textColorField, borderColorField, symbolColorField, symbolBorderColorField }: {
  /** Reports the marker size while its slider is dragged (previewed live, before it is committed through `onChange`), `null` once the drag is settled. */
  onSizeDraft: (size: number | null) => void;
  settings: NavigationSettings;
  /** How many distinct colors or shapes the navigation uses now (`useNavigationSlots`): the slots of the manual palette. */
  slots: number;
  onChange: (patch: Partial<NavigationSettings>) => void;
  /** Per-field link paths for every `Linked*Row` in this section. The manual palette lists are state, not parameters: they have none. */
  linkTargets: { [K in Exclude<keyof NavigationSettings, "textAlignment" | "manualColors" | "manualShapes">]: P | null };
  fillColorPriority?: ProjectColorEntry[];
  textColorPriority?: ProjectColorEntry[];
  borderColorPriority?: ProjectColorEntry[];
  symbolColorPriority?: ProjectColorEntry[];
  symbolBorderColorPriority?: ProjectColorEntry[];
  fillColorDefault?: number;
  textColorDefault?: number;
  borderColorDefault?: number;
  symbolColorDefault?: number;
  fillColorField: ColorField;
  textColorField: ColorField;
  borderColorField: ColorField;
  symbolColorField: ColorField;
  symbolBorderColorField: ColorField;
}) {
  const [positioningInfoOpen, setPositioningInfoOpen] = React.useState(false);
  const [uniqueInfoOpen, setUniqueInfoOpen] = React.useState(false);
  const on = useGate("navigationOn");
  const nodeOffsetShown = useGate("navigationNodeOffset");
  const edgeOffsetShown = useGate("navigationEdgeOffset");
  const nodeMode = useGate("navigationNode");
  const edgeMode = useGate("navigationEdge");
  const textMarking = useGate("navigationText");
  const shapeMarking = useGate("navigationShapeMarking");
  const colorMarking = useGate("navigationColorMarking");
  const symbolMarking = useGate("navigationSymbolMarking");
  const markings = NAVIGATION_MARKINGS.filter((marking) => isMinimalIndexing(settings) || marking !== "color" && marking !== "symbol");
  const manualColors = useGate("navigationManualColors");
  const manualShapes = useGate("navigationManualShapes");
  const baseColor = useGate("navigationBaseColor");

  return (
    <div style={styles.block}>
      <LinkedSelectRow
        label={m["image_export.navigation.mode"]()}
        value={settings.mode}
        options={NAVIGATION_MODES.map((value) => ({ value, label: MODE_LABEL[value]() }))}
        onChange={(mode) => onChange({ mode })}
        linkTarget={linkTargets.mode}
      />
      {on && (
        <>
          {nodeMode && (
            <>
              <LinkedSelectRow
                label={m["image_export.navigation.indexing"]()}
                value={settings.indexing}
                options={NAVIGATION_INDEXINGS.map((value) => ({ value, label: INDEXING_LABEL[value]() }))}
                onChange={(indexing) => onChange({ indexing })}
                linkTarget={linkTargets.indexing}
              />
              <LinkedSelectRow
                label={m["image_export.navigation.coverage"]()}
                value={settings.coverage}
                options={NAVIGATION_COVERAGES.map((value) => ({ value, label: COVERAGE_LABEL[value]() }))}
                onChange={(coverage) => onChange({ coverage })}
                linkTarget={linkTargets.coverage}
              />
            </>
          )}
          <LinkedSelectRow
            label={m["image_export.navigation.positioning"]()}
            value={settings.positioning}
            options={NAVIGATION_POSITIONINGS.map((value) => ({ value, label: POSITIONING_LABEL[value]() }))}
            onChange={(positioning) => onChange({ positioning })}
            info={() => setPositioningInfoOpen(true)}
            linkTarget={linkTargets.positioning}
          />
          {nodeOffsetShown && (
            <LinkedSliderRow
              label={m["image_export.navigation.offset"]()}
              value={settings.nodeOffset}
              onChange={(nodeOffset) => onChange({ nodeOffset })}
              min={-20} max={20} step={1} preciseMin={-TILE_SIZE}
              format={(v) => String(Math.round(v))}
              linkTarget={linkTargets.nodeOffset}
            />
          )}
          {edgeOffsetShown && (
            <LinkedSliderRow
              label={m["image_export.navigation.offset"]()}
              value={settings.edgeOffset}
              onChange={(edgeOffset) => onChange({ edgeOffset })}
              min={-20} max={20} step={1} preciseMin={-TILE_SIZE}
              format={(v) => String(Math.round(v))}
              linkTarget={linkTargets.edgeOffset}
            />
          )}
          {edgeMode && (
            <LinkedToggleRow
              label={m["image_export.navigation.ignore_unique_markers"]()}
              checked={settings.ignoreUniqueMarkers}
              onChange={(ignoreUniqueMarkers) => onChange({ ignoreUniqueMarkers })}
              info={() => setUniqueInfoOpen(true)}
              linkTarget={linkTargets.ignoreUniqueMarkers}
            />
          )}
          <LinkedSelectRow
            label={m["image_export.navigation.marking"]()}
            value={settings.marking}
            options={markings.map((value) => ({ value, label: MARKING_LABEL[value]() }))}
            onChange={(marking) => onChange({ marking })}
            linkTarget={linkTargets.marking}
          />

          {textMarking && (
            <>
              <StaticGroup label={m["image_export.navigation.group_text"]()}>
                <TextStyleRows
                  settings={settings}
                  onChange={onChange}
                  linkTargets={{ textFont: linkTargets.textFont, textSize: linkTargets.textSize, textMargin: linkTargets.textMargin, textColor: linkTargets.textColor }}
                  priorityColors={textColorPriority}
                  defaultColor={textColorDefault}
                  field={textColorField}
                  autoFitKind="navigation"
                />
              </StaticGroup>
              <StaticGroup label={m["image_export.floors.background_subsection"]()}>
                <TextPlateRows
                  rows={LINKED_ROWS}
                  plate={settings}
                  onChange={onChange}
                  details={settings.backgroundShape !== "none"}
                  links={{ backgroundShape: linkTargets.backgroundShape ?? undefined, cornerRadius: linkTargets.cornerRadius ?? undefined, skew: linkTargets.skew ?? undefined, gap: linkTargets.gap ?? undefined, borderWidth: linkTargets.borderWidth ?? undefined, fillColor: linkTargets.fillColor ?? undefined, borderColor: linkTargets.borderColor ?? undefined }}
                  fill={{ field: fillColorField, defaultColor: fillColorDefault, priorityColors: fillColorPriority }}
                  border={{ field: borderColorField, defaultColor: borderColorDefault, priorityColors: borderColorPriority }}
                  sizeRows={<>
                    <LinkedSliderRow
                      label={m["image_export.floors.width"]()}
                      value={settings.width}
                      onChange={(width) => onChange({ width: Math.round(width) })}
                      min={MARKER_INDEX_WIDTH_RANGE.min} max={MARKER_INDEX_WIDTH_RANGE.max} step={1}
                      format={(v) => String(Math.round(v))}
                      linkTarget={linkTargets.width}
                    />
                    <LinkedSliderRow
                      label={m["image_export.floors.height"]()}
                      value={settings.height}
                      onChange={(height) => onChange({ height: Math.round(height) })}
                      min={MARKER_INDEX_MIN_HEIGHT} max={0.5 * TILE_SIZE} step={1}
                      format={(v) => String(Math.round(v))}
                      linkTarget={linkTargets.height}
                    />
                  </>}
                />
              </StaticGroup>
            </>
          )}

          {shapeMarking && (
            <LinkedSliderRow
              label={m["image_export.vector_by_walls.marker_size"]()}
              value={settings.size}
              onPreview={(size) => onSizeDraft(Math.round(size))}
              onChange={(size) => { onChange({ size: Math.round(size) }); onSizeDraft(null); }}
              min={4} max={0.5 * TILE_SIZE} step={1}
              format={(v) => String(Math.round(v))}
              linkTarget={linkTargets.size}
            />
          )}
          {colorMarking && (
            <LinkedSelectRow
              label={m["image_export.vector_by_walls.marker_shape"]()}
              value={settings.shape}
              options={markerShapeSelectOptions()}
              onChange={(shape) => onChange({ shape })}
              linkTarget={linkTargets.shape}
            />
          )}
          {shapeMarking && (
            <LinkedSliderRow
              label={m["image_export.vector_by_walls.marker_index_gap"]()}
              value={settings.gap}
              onChange={(gap) => onChange({ gap: Math.round(gap) })}
              min={0} max={10} step={1}
              format={(v) => String(Math.round(v))}
              linkTarget={linkTargets.gap}
            />
          )}
          {shapeMarking && (
            <LinkedSelectRow
              label={m["image_export.vector_by_walls.marker_corner_style"]()}
              value={settings.cornerStyle}
              options={[
                { value: "miter", label: m["image_export.vector_by_walls.corner_style_sharp"]() },
                { value: "round", label: m["image_export.vector_by_walls.corner_style_round"]() },
              ]}
              onChange={(cornerStyle) => onChange({ cornerStyle })}
              linkTarget={linkTargets.cornerStyle}
            />
          )}
          {colorMarking && (
            <LinkedSelectRow
              label={m["image_export.navigation.palette"]()}
              value={settings.paletteMode}
              options={NAVIGATION_PALETTE_MODES.map((value) => ({ value, label: PALETTE_LABEL[value]() }))}
              onChange={(paletteMode) => onChange({ paletteMode })}
              linkTarget={linkTargets.paletteMode}
            />
          )}
          {manualColors && Array.from({ length: slots }, (_, i) => {
            const colorAt = (j: number) => navigationColorOf(settings, j);
            return (
              <LinkedColorRow
                key={i}
                label={m["image_export.navigation.manual_color"]({ index: String(i + 1) })}
                color={colorAt(i)}
                onChange={(color) => onChange({ manualColors: withSlot(settings.manualColors, i, color, (j) => navigationIndexColor(j, settings.symbolColor)) })}
                field={PC.navigationManual(i)}
                defaultColor={navigationIndexColor(i, settings.symbolColor)}
                priorityColors={symbolColorPriority}
                linkTarget={null}
              />
            );
          })}
          {baseColor && (
            <LinkedColorRow
              label={colorMarking ? m["image_export.navigation.base_color"]() : m["image_export.navigation.symbol_color"]()}
              color={settings.symbolColor}
              onChange={(symbolColor) => onChange({ symbolColor })}
              priorityColors={symbolColorPriority}
              defaultColor={symbolColorDefault}
              field={symbolColorField}
              linkTarget={linkTargets.symbolColor}
            />
          )}
          {symbolMarking && (
            <>
              <LinkedSliderRow
                label={m["image_export.vector_by_walls.marker_index_border_width"]()}
                value={settings.borderWidth}
                onChange={(borderWidth) => onChange({ borderWidth: Math.round(borderWidth) })}
                min={0} max={10} step={1}
                format={(v) => String(Math.round(v))}
                linkTarget={linkTargets.borderWidth}
              />
              <LinkedColorRow
                label={m["image_export.vector_by_walls.marker_index_border_color"]()}
                color={settings.borderColor}
                onChange={(borderColor) => onChange({ borderColor })}
                priorityColors={symbolBorderColorPriority}
                defaultColor={borderColorDefault}
                field={symbolBorderColorField}
                linkTarget={linkTargets.borderColor}
              />
            </>
          )}
          {symbolMarking && (
            <LinkedSelectRow
              label={m["image_export.navigation.layout"]()}
              value={settings.shapeLayout}
              options={NAVIGATION_SHAPE_LAYOUTS.map((value) => ({ value, label: LAYOUT_LABEL[value]() }))}
              onChange={(shapeLayout) => onChange({ shapeLayout })}
              linkTarget={linkTargets.shapeLayout}
            />
          )}
          {manualShapes && Array.from({ length: slots }, (_, i) => (
            <LinkedSelectRow
              key={i}
              label={m["image_export.navigation.manual_shape"]({ index: String(i + 1) })}
              value={navigationShapeOf(settings, i)}
              options={markerShapeSelectOptions()}
              onChange={(shape) => onChange({ manualShapes: withSlot(settings.manualShapes, i, shape, (j) => NAVIGATION_SYMBOL_SHAPES[j % NAVIGATION_SYMBOL_SHAPES.length]) })}
              linkTarget={null}
            />
          ))}
        </>
      )}
      {uniqueInfoOpen && (
        <Modal title={m["image_export.navigation.ignore_unique_markers"]()} onClose={() => setUniqueInfoOpen(false)}>
          <div style={styles.infoText}>{m["image_export.navigation.info_ignore_unique_markers"]()}</div>
        </Modal>
      )}
      {positioningInfoOpen && (
        <Modal title={m["image_export.navigation.positioning"]()} onClose={() => setPositioningInfoOpen(false)}>
          <div style={styles.info}>
            <div style={styles.infoText}>{(nodeMode ? m["image_export.navigation.info_positioning"] : m["image_export.navigation.info_positioning_edge"])()}</div>
            {NAVIGATION_POSITIONINGS.map((value) => (
              <div key={value} style={styles.infoItem}>
                <div style={typography.body}>{POSITIONING_LABEL[value]()}</div>
                <div style={styles.infoText}>{(nodeMode ? POSITIONING_INFO : POSITIONING_INFO_EDGE)[value]()}</div>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

/** A titled block that does not collapse. */
function StaticGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={styles.group}>
      <div style={sharedStyles.sectionHeader}>{label}</div>
      <div style={styles.body}>{children}</div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  group: { display: "flex", flexDirection: "column", gap: spacing.itemGap },
  body: { display: "flex", flexDirection: "column", gap: spacing.itemGap, paddingLeft: indent.tree },
  info: { display: "flex", flexDirection: "column", gap: spacing.sectionGap },
  infoItem: { display: "flex", flexDirection: "column", gap: spacing.elementsGap },
  infoText: { ...typography.caption, lineHeight: 1.4 },
  block: { display: "flex", flexDirection: "column", gap: spacing.itemGap, paddingLeft: indent.tree },
};
