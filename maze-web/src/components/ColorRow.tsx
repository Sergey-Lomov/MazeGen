import React from "react";
import { typography } from "../styles/theme";
import { ColorSwatch } from "./ColorSwatch";
import type { ColorField, ProjectColorEntry } from "../pixi/selectors/projectColorsSelector";
import { Inline } from "./Layout";
import { useColorVisibility } from "./ColorVisibilityContext";
import { Tooltip } from "./Tooltip";
import { InfoIconButton } from "./InfoIconButton";
import { RowLabelText, useInlineLabelStyle } from "./InlineRowLabels";

/** Shared labeled color-picker row — label + `ColorSwatch`, mirrors `ToggleRow`'s label + `Switch`
 *  shape so a color param and a toggle param line up identically in the same settings list. */
export function ColorRow({ field, disabled, disabledHint, ...rest }: ColorRowViewProps & {
  /** This row's project-color field (GitHub issues #503, #717) — required: its name is the picker's
   *  header, its key drops the field's own row from the "Project colors" list and selects its export
   *  warnings, and its visibility predicate decides whether the row is currently in play (a hidden
   *  field renders disabled). A color outside the registry uses {@link UnregisteredColorRow}. */
  field: ColorField;
}) {
  const visibility = useColorVisibility();
  const hidden = visibility !== null && !field.isVisible(visibility);
  // `disabledHint` explains the caller's own `disabled`; a row disabled only because its field is
  // hidden must not show that unrelated reason.
  return <ColorRowView {...rest} field={field} disabled={disabled || hidden} disabledHint={disabled ? disabledHint : undefined} />;
}

/** A color row for a value that is not a project-color field (e.g. the background-image auto-fill
 *  color) — no field-aware picker features, no visibility gating. */
export function UnregisteredColorRow(props: ColorRowViewProps) {
  return <ColorRowView {...props} />;
}

interface ColorRowViewProps {
  label: string; color: number; onChange: (color: number, alpha: number) => void; disabled?: boolean;
  /** Opacity of the color (0 to 1), for a color that has one — a composition element's. Forwarded to `ColorSwatch`, which then
   *  shows an opacity row in the picker and passes the opacity as `onChange`'s second argument. */
  alpha?: number;
  /** Tooltip explaining why the row is disabled — shown over the whole row while `disabled`
   *  (accessible `Tooltip`, GitHub issue #768). */
  disabledHint?: string;
  /** Trailing control (GitHub issue #652's per-field link-status icon, `LinkStatusIcon`) — the
   *  label stays `flex: 1`, so this never shrinks it. */
  resetButton?: React.ReactNode;
  /** Opens an info popup for this row: a small "ℹ" right after the label (as `SelectRow`'s `info`). */
  info?: () => void;
  /** An extra control (e.g. a `FlatIconButton`) right after the label and the info action. */
  extra?: React.ReactNode;
  /** Forwarded to `ColorSwatch` (GitHub issue #666) — see its doc comment. */
  onOpen?: () => void;
  /** Forwarded to `ColorSwatch` (GitHub issue #666) — see its doc comment. */
  onCancel?: () => void;
  /** "Priority" project colors (GitHub issue #503) pinned to the top of the picker's "Project
   *  colors" section — sibling colors that matter for this particular decision, chosen by the call
   *  site. Passed straight through to `ColorPickerPanel`; may be empty / omitted. */
  priorityColors?: ProjectColorEntry[];
  /** This field's factory default (GitHub issue #503) — the picker pins it as the first, always
   *  unique row of the "Project colors" priority group under a generic "Default" label. Omit when
   *  the field has no meaningful default. */
  defaultColor?: number;
  /** Set by {@link ColorRow}; absent for {@link UnregisteredColorRow} (the picker header then falls
   *  back to `label`). */
  field?: ColorField;
}

function ColorRowView({ label, color, alpha, onChange, disabled, disabledHint, resetButton, info, extra, onOpen, onCancel, priorityColors, defaultColor, field }: ColorRowViewProps) {
  const inlineLabel = useInlineLabelStyle();
  return (
    <Tooltip content={disabled ? disabledHint : undefined} block>
      <Inline gap="groupGap">
        <span style={{ ...styles.label, ...inlineLabel, ...(disabled ? { opacity: 0.4 } : {}) }} title={inlineLabel ? label : undefined}><RowLabelText>{label}</RowLabelText></span>
        {info && <InfoIconButton onClick={info} />}
        {extra}
        <ColorSwatch color={color} alpha={alpha} onChange={onChange} disabled={disabled} onOpen={onOpen} onCancel={onCancel} priorityColors={priorityColors} defaultColor={defaultColor} field={field} fallbackName={label} />
        {resetButton}
      </Inline>
    </Tooltip>
  );
}

const styles: Record<string, React.CSSProperties> = {
  label: { flex: 1, ...typography.body },
};
