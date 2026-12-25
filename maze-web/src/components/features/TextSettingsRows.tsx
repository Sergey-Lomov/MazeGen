import type { ReactElement, ReactNode } from "react";
import { SelectRow } from "../SelectRow";
import { SliderRow } from "../SliderRow";
import { UnregisteredColorRow } from "../ColorRow";
import { LinkedColorRow, LinkedSelectRow, LinkedSliderRow } from "./LinkedRows";
import type { SignToggle } from "./SignColorControls";
import type { LinkPath } from "../../store/parameterLinkSchema";
import type { TextPlateStyle } from "../../store/imageExportTypes";
import type { ColorField, ProjectColorEntry } from "../../pixi/selectors/projectColorsSelector";
import { PLATE_SKEW_RANGE, TEXT_MARGIN_RANGE } from "../../domain/renderConstants";
import { alphaOf } from "../../composition/colorAlpha";
import * as m from "~/paraglide/messages";

/** The settings rows of a text and its backplate, written once for every place that edits them: the floor label of the maze
 *  (rows with parameter links) and the composition text element (plain rows). A caller picks the row components (`RowKit`)
 *  and gives each row its link target in `links`; the plain kit ignores the targets. What differs per caller (the size
 *  range, the auto-fit button, the frame size rows, the color pickers' project-color extras) comes in as props. */

type SelectProps<T extends string> = Parameters<typeof SelectRow<T>>[0];
type SliderProps = Parameters<typeof SliderRow>[0];

/** What a color picker of the maze offers besides the color: its project-color field, factory default and priority colors. */
export interface ColorExtras {
  field?: ColorField;
  defaultColor?: number;
  priorityColors?: ProjectColorEntry[];
  /** The color can be the sign's (the scenario effect labels); only a linked row has the switch. */
  signToggle?: SignToggle;
}

/** A color row's props: the project-color extras are for the maze's pickers and a plain row ignores the field. */
type ColorProps = Omit<Parameters<typeof UnregisteredColorRow>[0], "field"> & ColorExtras;

/** `show: false` hides a plain row (the plate's shape decides which rows apply); a linked row ignores it, because the link schema's
 *  `active` rule decides whether its parameter is shown. */
export interface RowKit {
  Select: <T extends string>(props: SelectProps<T> & { link?: string; show?: boolean }) => ReactElement | null;
  Slider: (props: SliderProps & { link?: string; show?: boolean }) => ReactElement | null;
  Color: (props: ColorProps & { link?: string; show?: boolean }) => ReactElement | null;
}

/** Rows without links, for a form outside the export panels. */
export const PLAIN_ROWS: RowKit = {
  Select: ({ link: _link, show = true, ...props }) => (show ? <SelectRow {...props} /> : null),
  Slider: ({ link: _link, show = true, ...props }) => (show ? <SliderRow {...props} /> : null),
  Color: ({ link: _link, show = true, field: _field, signToggle: _signToggle, ...props }) => (show ? <UnregisteredColorRow {...props} /> : null),
};

/** Rows with a link-status icon each, for the export panels (inside a `LinkContextProvider`). */
export const LINKED_ROWS: RowKit = {
  Select: ({ link, show: _show, ...props }) => <LinkedSelectRow {...props} linkTarget={(link ?? null) as LinkPath | null} />,
  Slider: ({ link, show: _show, ...props }) => <LinkedSliderRow {...props} linkTarget={(link ?? null) as LinkPath | null} />,
  Color: ({ link, show: _show, field, ...props }) => <LinkedColorRow {...props} field={field as ColorField} linkTarget={(link ?? null) as LinkPath | null} />,
};

/** The numbers of a text's own style: the font size, the margin it keeps from the plate edge and its color. */
export interface TextStyleNumbers {
  size: number;
  margin: number;
  color: number;
  /** The color's opacity, 0 to 1. Present only where the text's color has one (the composition text); then its picker shows an opacity row. */
  alpha?: number;
}

/** Size (with the caller's auto-fit button), padding and color of a text, in this order. */
export function TextStyleRows({ rows, value, onChange, sizeRange, sizeTrailing, links, color }: {
  rows: RowKit;
  value: TextStyleNumbers;
  onChange: (patch: Partial<TextStyleNumbers>) => void;
  sizeRange: { min: number; max: number };
  sizeTrailing?: ReactNode;
  links?: Partial<Record<keyof TextStyleNumbers, string>>;
  color?: ColorExtras;
}) {
  return (
    <>
      <rows.Slider label={m["image_export.floors.size"]()} value={value.size} onChange={(size) => onChange({ size })} min={sizeRange.min} max={sizeRange.max} step={1} format={String} link={links?.size} trailingAction={sizeTrailing} />
      <rows.Slider label={m["image_export.floors.padding"]()} value={value.margin} onChange={(margin) => onChange({ margin })} min={TEXT_MARGIN_RANGE.min} max={TEXT_MARGIN_RANGE.max} step={TEXT_MARGIN_RANGE.step} format={String} link={links?.margin} />
      <rows.Color label={m["image_export.floors.text_color"]()} color={value.color} alpha={value.alpha} onChange={(next, alpha) => onChange(value.alpha === undefined ? { color: next } : { color: next, alpha })} link={links?.color} {...color} />
    </>
  );
}

type PlateLinks = Partial<Record<"backgroundShape" | "cornerRadius" | "skew" | "gap" | "borderWidth" | "fillColor" | "borderColor", string>>;

/** The backplate: its shape, then, for a plate, `sizeRows` (the caller's own: the floor label's plate is sized by sliders, the
 *  frame of a text element is not), rounding (not for a capsule, which is rounded by half its height), slant (a parallelogram's), gap, border width, fill and border colors. `details` is false while the
 *  plate is off. */
export function TextPlateRows({ rows, plate, onChange, details = plate.backgroundShape !== "none", withAlpha = false, sizeRows, links, fill, border, shapeTestId, borderWidthMax = 10 }: {
  rows: RowKit;
  plate: TextPlateStyle & { fillAlpha?: number; borderAlpha?: number };
  onChange: (patch: Partial<TextPlateStyle> & { fillAlpha?: number; borderAlpha?: number }) => void;
  /** The fill and border colors have an opacity (the composition text's plate): their pickers show an opacity row and `onChange`
   *  patches carry it. The floor label's plate has none. */
  withAlpha?: boolean;
  details?: boolean;
  sizeRows?: ReactNode;
  links?: PlateLinks;
  fill?: ColorExtras;
  border?: ColorExtras;
  shapeTestId?: string;
  /** Upper end of the border width slider; typing a larger width stays possible. */
  borderWidthMax?: number;
}) {
  return (
    <>
      <rows.Select
        label={m["image_export.floors.shape"]()}
        value={plate.backgroundShape}
        options={[
          { value: "none", label: m["image_export.floors.shape_none"]() },
          { value: "rectangle", label: m["image_export.floors.shape_rectangle"]() },
          { value: "parallelogram", label: m["image_export.floors.shape_parallelogram"]() },
          { value: "capsule", label: m["image_export.floors.shape_capsule"]() },
        ]}
        onChange={(backgroundShape) => onChange({ backgroundShape })}
        testId={shapeTestId}
        link={links?.backgroundShape}
      />
      {details && (
        <>
          {sizeRows}
          <rows.Slider label={m["image_export.floors.corner_radius"]()} value={plate.cornerRadius} onChange={(cornerRadius) => onChange({ cornerRadius })} min={0} max={20} step={1} format={String} link={links?.cornerRadius} show={plate.backgroundShape === "rectangle" || plate.backgroundShape === "parallelogram"} />
          <rows.Slider label={m["image_export.floors.skew"]()} value={plate.skew} onChange={(skew) => onChange({ skew })} min={PLATE_SKEW_RANGE.min} max={PLATE_SKEW_RANGE.max} step={PLATE_SKEW_RANGE.step} format={(value) => `${value}°`} link={links?.skew} show={plate.backgroundShape === "parallelogram"} />
          <rows.Slider label={m["image_export.floors.gap"]()} value={plate.gap} onChange={(gap) => onChange({ gap })} min={0} max={30} step={1} format={String} link={links?.gap} />
          <rows.Slider label={m["image_export.floors.border_width"]()} value={plate.borderWidth} onChange={(borderWidth) => onChange({ borderWidth })} min={0} max={borderWidthMax} step={1} format={String} link={links?.borderWidth} />
          <rows.Color label={m["image_export.floors.color"]()} color={plate.fillColor} alpha={withAlpha ? alphaOf(plate.fillAlpha) : undefined} onChange={(fillColor, fillAlpha) => onChange(withAlpha ? { fillColor, fillAlpha } : { fillColor })} link={links?.fillColor} {...fill} />
          <rows.Color label={m["image_export.floors.border_color"]()} color={plate.borderColor} alpha={withAlpha ? alphaOf(plate.borderAlpha) : undefined} onChange={(borderColor, borderAlpha) => onChange(withAlpha ? { borderColor, borderAlpha } : { borderColor })} link={links?.borderColor} {...border} />
        </>
      )}
    </>
  );
}
