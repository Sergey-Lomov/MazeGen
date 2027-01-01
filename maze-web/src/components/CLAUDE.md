# components/ — reuse catalog

Before writing any UI here, find an existing block (`search_code_advanced` on the nearest analogue, e.g. a similar list, row or dialog) and say which one you reuse. Build a new block only when none fits, and then put it next to these, not inside a feature.

Styling: tokens from `../styles/theme.ts` (`spacing`, `typography`, `ui`, `radius`, `dialogSpacing`, `dialogSize`) and `../styles/shared.ts`. No hardcoded colors, paddings or font sizes.

## Settings rows

All take `resetButton`, `disabled`, `info` where it makes sense.

| Need | Use |
|---|---|
| Label + switch | `ToggleRow` |
| Label + slider + numeric input | `SliderRow` |
| Rows whose labels are long paths and must stay one line tall (label cut with an ellipsis, a narrow slider row falls back to the exact input) | wrap them in `InlineRowLabels`; example: `features/ScenarioOverridesSection` |
| Label + dropdown | `SelectRow` (not a raw `<select>`) |
| Label + text field | `TextFieldRow` |
| Label + integer field | `IntegerRow` |
| Label + minimum and maximum number fields on one row | `RangeRow` (own bounds and label; `ElevatorSpanRow` is its integer, floors-only sibling) |
| Label + color | `ColorRow` (non-project color: `UnregisteredColorRow`) |
| Row with a parameter-link status icon | `features/LinkedRows.tsx` (`LinkedSelectRow`, `LinkedSliderRow`, `LinkedToggleRow`, ...), never the plain row plus a hand-made icon |
| Generation/check/strategy params | `features/ParamFields` |
| Number input | `NumberInput` (not a raw `<input type="number">`): commits once on blur/Enter, clamps, never per keystroke; `onDraftChange` only for a preview that follows typing; labeled field size: `features/SizeParam` |
| Text / search input | `TextInput`, `SearchInput` (not a raw `<input>`) |
| Label with an info action | `LabelWithInfo` |
| Info of a section / sub-group | `SectionHeader` / `CollapsibleSubGroup` `onOpenInfo` + `Modal`; rules in `features/CLAUDE.md` |
| Why an input was rejected or corrected | `FieldHint` + `inputNormalization.ts` |
| Select of a scenario pictogram (renderer symbol, scenario variable icon) | `SelectRow` over `features/scenarioPictogramOptions.pictogramOptions()`; the icon itself: `features/ScenarioPictogramIcon` |

## Lists

| Need | Use |
|---|---|
| One entry of a side-panel list (title, id badge, details, action buttons, "current" mark) | `ListCell` + `ListCellAction` (`SettingsListCellAction` for a settings button). Examples: `features/PresetList`, `ZonesPanel`, `CreaseList` |
| Single-select list (panel or dialog) with arrow keys and a11y | `SelectableList` + `SelectableRow` |
| Picker dialog: list on the left, details on the right | `dialogs/ItemSelectDialog` |
| Delete / pick / command-choice dialog for entities | `dialogs/EntityChoiceDialog` |
| Row of hoverable `Lf x:y` chips, optional arrow | `features/EntityBubbleRow` |
| Rename a list entry in place (floor, composition, rule, stage) | `useInlineRename` + `InlineRenameInput`, rules in `Specs/side-panel.md` |
| Zone/group badges of an override | `features/ZoneTargetBadges` |

## Chips, warnings, notifications

| Need | Use |
|---|---|
| Chip | `Bubble` (variants neutral / success / warning / danger); id tag: `IdBubble`; group hover: `BubbleHoverZone` |
| Warning/error under a field or description | `WarningBubble`; shared box style: `EmbeddedNotification` |
| Collapsed list of warning strings | `WarningsSection` |
| Issue list with highlight | `IssuesBlock`, `issueRegistry.ts` |
| Toast | `../notifications/` (`notificationRegistry`, `notificationStore`); rendered by `NotificationHost` |
| Screen-reader announcement | `Announcer` / `../notifications/announcer.ts` |
| Hover/focus explanation | `Tooltip` (not the native `title`), see `Specs/tooltip.md` |

## Buttons

| Need | Use |
|---|---|
| Text button | `Button` (primary, secondary, toggle, destructive, ...) |
| Compact icon action (add, close, delete, edit, info, load, save, settings, move-up/down) | `IconActionButton` |
| Other icon-only button | `FlatIconButton`; tool buttons: `ToolIconButton`, `ToolIconRow` |
| Collapse chevron | `CollapseButton`; collapsible section: `SectionHeader`; sub-group: `features/CollapsibleSubGroup` |
| Copy to clipboard | `CopyButton` |
| Pick-and-close list of entries under nested headings, taken ones grey with a tooltip | `SelectableList` + `SelectableRow` (`indented` levels) + `Tooltip`; example: `features/ScenarioOverridePickerDialog` |
| Non-collapsible titled group of rows inside a section | `features/StaticSubGroup` |

## Containers

| Need | Use |
|---|---|
| Blocking dialog | `Modal` (handles Enter/Space/Escape stacking); ready ones: `ConfirmModal`, `AlertModal`, `FileNameModal`, `ProgressDialog` |
| Docked non-blocking panel | `SidePanel`; open mode push/replace, stack: `sidePanelStack.ts`, `Specs/side-panel.md` |
| Feature card of the left panel | `FeatureCard` |

## Hooks

- `useThrottledChange`, `useSettledValue`: expensive consumers of a dragged slider.
- `useDelayedIndicator`: progress indicator without blinking.
- `dialogs/valueSlot.tsx`: placeholder for a value that is not calculated yet.
- `usePickerDrag`, `useChannelInputs`: color picker internals only (its number fields are plain `NumberInput`).

## Keeping this file true

Update it when a shared block is added, renamed or removed. Names here must exist: verify with `find_files` before relying on one.
