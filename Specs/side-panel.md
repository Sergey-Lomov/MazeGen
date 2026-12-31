# Side panel and modal dialogs

Two generic UI shells used throughout `maze-web`: `SidePanel` (docked, resizable, non-blocking) and
`Modal` (centered, blocking dialog). Both live in `maze-web/src/components/`.

## `SidePanel`

Generic resizable panel docked to the canvas's right edge (`SidePanel.tsx`). Portals into
`#side-panel-slot` (`SIDE_PANEL_SLOT_ID`), a DOM node inside `App.tsx` beside the canvas column, so
every panel docks next to the canvas regardless of where in the component tree it's triggered from
(issue #237).

Props: `title`, `subtitle?`, `headerActions?`, `onClose?`, `warnings?` (dismissible strip, re-opens
whenever the message set changes), `overlay?`, `children`.

`SidePanel` is controlled by the store (issue #1116). A panel view that `PanelHost` renders belongs to a
stack entry (read from `PanelEntryContext`); whether it is on top, keeps its flow width or closes is
derived from that entry's feature stack. Without `onClose`, the close button asks the store
(`requestClosePanel`). A `SidePanel` outside any entry (the colour and font pickers) is a local overlay
(see below).

## Per-feature panel stacks (issue #1116)

The right panel is driven by one source of truth: `panelStacks`, a partial record from feature id to an
ordered list of `PanelEntry` (`store/sidePanelTypes.ts`, actions in `store/slices/sidePanelSlice.ts`). The
stack of a feature survives leaving the feature and is restored when the feature is opened again (memory
only: it is not saved in the project file, and loading a project clears every stack). An absent key
means the feature was never visited; an empty list means the user closed everything, and it stays empty.

```
PanelEntry { uid, kind, params, parentUid | null, lifetime: "durable" | "tool" }
```

- `kind` names the panel; `params` is plain data that identifies it (`{ point }`, `{ mode }`,
  `{ elementId }`). Callbacks and draft data never go into `params`: drafts stay in their store slices.
- `parentUid` links an entry to the entry it was opened over.
- Every panel whose state lives in the store is `durable`: the whole stack of a feature, editors and tool
  panels included (zone and group editors, split-node panels, glue editor, mirror, connector editor,
  debug), comes back as it was when the feature is opened again, minus the entries that went stale in
  between. Leaving a feature changes neither the stack nor the drafts and tool state behind it.
- A `tool` entry is a panel whose working state lives only in its opener's component (a pick callback:
  `zone-override-target`, `export-zone-context`). It cannot be rebuilt, so it is removed when its feature
  is left and when a project loads. A child of a tool entry is a tool entry too, so a durable entry never
  outlives its tool parent. `lifetime` is decided per kind by that rule alone, never by how it was opened.

### Registries

- `store/panelBehavior.ts` (no React): per kind `multiple`, `lifetime`, `display`, `isValid`,
  `needsConfirm`, `finish`, `onClosed`. The initial stack of a feature (`INITIAL_PANELS`) is here too.
- `components/panelViews.ts`: per kind the view component. A view takes no props: it reads its entry with
  `usePanelEntry(kind)` and its data from the store. The store never imports UI.

`components/PanelHost.tsx` (`<PanelHost feature>`) renders a feature's stack bottom to top; hidden entries
stay mounted, so their own state survives. Each feature that has panels renders one host.

### Navigation and display are separate

Navigation (how an entry enters the stack), chosen by the opener per action by meaning, not by where the
button sits:
- `pushPanel(kind, params)`: a child of the current top (a detail or editor of the current context).
- `replacePanels(kind, params)`: closes every entry (reason `replace`), then opens `kind` (a feature's root
  panel).
- `pushOrRetargetPanel`: pushes, or changes the params of the top when it already is `kind`.
- `retargetPanel(uid, params)`: changes the params of an entry in place (selecting another composition
  element on the canvas while an editor is open).

Display is a per-kind attribute: `normal` (docked in flow) or `overlay` (`position: absolute; inset: 0`
over the content, for the colour and font pickers: issue #499). A non-overlay panel under the top one is
`display: none` when an in-flow panel is above it, but stays in flow when only overlays sit above it,
or the slot would collapse to zero width and take the overlay's `inset: 0` with it (issue #629).

Rules:
- Opening the same entry again (same `kind` and equal `params`) never moves it: everything above it is
  closed with reason `trim`, so it becomes the top. Pressing a control never closes its own panel, and a
  parent never ends up above its own editor.
- A kind that is not `multiple` opened with other params first closes its existing entry (reason
  `replace`), so one slice draft is never overwritten silently. `multiple` kinds (`composition-element`,
  the split-node panels) keep one entry per params.
- Closing an entry closes all its descendants first.

### Close reasons and hooks

`closePanel(uid, reason)` with `reason`: `done`, `cancel`, `replace`, `trim`, `stale`, `leave` (`leave` only for `tool` entries, dropped when their feature is left).
- `needsConfirm(entry, state)` is asked only for a user-initiated close (`requestClosePanel`: the close
  button, Escape). The store collects the entry and its descendants, and if any of them asks, it sets
  `panelCloseRequest` and nothing is closed until `confirmPanelClose` (or `dismissPanelClose`). The zone,
  zone group and glue editors ask. `replace`, `trim`, `stale` and `leave` never ask and discard silently.
- `done` is two steps: `finishPanel(uid)` runs the kind's `finish` (the commit); if it returns `false`
  the entry stays open, otherwise the entry closes with `done`.
- `onClosed(entry, reason, state)` is cleanup only (cancel a draft, clear a hover or focused point). It
  never commits and it sees only its own entry.

### Stale entries

`isValid(entry, state)` says whether an entry still has something to show (the element exists, the tool
is on, the point is valid). `installPanelStaleSync` closes an invalid entry of the open feature with
reason `stale` as soon as the state changes; entering a feature (`enterFeature`) first removes the
invalid entries of its restored stack, so a stale panel never mounts. Loading a project clears all stacks.

### Initial stacks

On the first visit of a feature, `ensureInitialStack` applies `INITIAL_PANELS[feature]` (state-dependent,
may have a side effect): preset connections open `preset-list`, compositions `composition`, post-edit
`post-edit-changes`, rendering the settings of `activeRenderMode` (none while it is null), export the
mode panel of the resolved output mode. It runs once per feature: a stack the user emptied stays empty.

### Restorable panel state

`panelUi[uid]` holds what the user would notice losing when the feature is left: the scroll position and
width of the panel (saved by `SidePanel`), and whatever a panel keeps through `usePanelState(uid, key,
initial)` (selected tab, expanded section). It is transient, writes for a `uid` that is not in a stack are
ignored, and it is removed with the entry.

### Overlays: pickers outside the stack

The colour and font pickers are local overlays opened from the state of their owner (`ColorSwatch`,
`FontButton`). They are never in a stack and never restored, but a `SidePanel` without an entry registers
itself (`registerOverlay`) so the displayed order is one list: the entries of the open feature followed
by the registered overlays. The active panel is the last item. `isTop` (`selectIsTopPanel`),
`keepsFlowWidth` (`selectKeepsFlowWidth`: every item above is an overlay), Escape and the canvas
"covered" flags all derive from it. Overlays of a feature are dropped when it is left.

### Derived selectors

State that used to be stored mirrors of the panels is derived from the stacks
(`store/sidePanelSelectors.ts`, `store/focusedPointSelectors.ts`): `selectActivePanelUid`,
`topEntryOfKind`, `hasPanelOfKind`, `selectActiveExportModePanel`, `selectOpenRenderModeSettings`,
`selectExportTopologyOpen`, `selectPresetFocusedPoint`, `selectPostEditFocusedPoint`,
`selectPostEditFocusedPointCovered`. The project file no longer saves `vertexSettingsPanelOpen` or
`openRenderModeSettings`; legacy keys are ignored on load.

### Panel kinds

| Feature | Kinds |
|---|---|
| field setup | `topology`, `topology-glue`, `floors`, `background-image-settings` |
| zones | `zones`, `zone-groups`, `zone-edit`, `zone-group-edit`, `zone-combine` |
| scenario map | `scenario-variables`, `scenario-variable-edit` |
| preset connections | `preset-list`, `preset-split-nodes` (multiple) |
| generation | `vertex-based-settings`, `zone-override-target` (tool), `debug` |
| post-edit | `post-edit-changes`, `post-edit-split-nodes` (multiple), `background-image-settings` |
| rendering | `image-export-render-mode`, `image-export-teleport-connectors`, `export-zone-context` (tool) |
| compositions | `composition`, `compositions`, `composition-element` (multiple) |
| image export | `image-export-mode`, `image-export-topology` |
| analytics | `analytics-detailed-report` |
| mirror | `mirror` (closes when the primitive changes or the shape tools end) |

### Escape to close (issue #631)

Escape goes through `claimEscape` at `escapePriority.panel` (see `keyboard-interactions.md`); a panel whose behavior has `escapeFirst` (a pick over the canvas: `scenario-position-pick`, `scenario-zone-target`) claims at `escapePriority.mode` instead, which outranks the transient claims of canvas tools, so Escape ends the pick before it drops a tool picked on the canvas. The top
displayed item claims it, and a close that needs confirmation shows the confirmation instead of closing.
It closes the panel only when:
- this instance is the top displayed item (`isTop`), and
- no `Modal` dialog is open (`hasOpenModal()`, exported by `Modal.tsx`): a dialog over the panel takes
  precedence, leaving the panel open and closing only the dialog, and
- nothing of higher priority claimed the key (a nested overlay such as `ColorPickerPanel`, or a capture
  layer such as `ColorEyedropperOverlay`, has its own narrower Escape behaviour and claims first).

### Covered panels

A panel that another panel covers stays mounted but is not top. What reacts to being covered reads the
store, not a callback: `selectPostEditFocusedPointCovered` hides the on-canvas cell outline of the
split-node panel while covered, and the Export card hides its on-canvas frame overlay the same way.

### Consumers

`ColorPickerPanel` (overlay), `FontPickerPanel` (overlay), `DebugPanel`, `AnalyticsFeature`,
`RenderingFeature` (render-mode settings), `ImageExportFeature` (digital and print settings),
`PostEditChangesPanel`, `SplitNodesDialogView`, `VertexBasedSettingsPanel`, `MirrorPanel`,
`TopologyPanel`, `GlueEditorPanel`, `FloorsPanel`, the zone and composition panels.

### Top-edge hit testing (issue #679)

`SectionHeader` (used at every nesting level, optionally `disabled`) keeps its small negative vertical margin so its spacing
inside ordinary sections does not change. It must also remain `position: relative`: without that
positioning, Chromium-based browsers (notably Opera) can drop pointer events for the first
negative-margin flex item near the top edge of the panel's `overflow-y: auto` body. Do not fix this
by adding global top padding to `SidePanel`, since that shifts unrelated panel content.

For a browser-specific reproduction, enable diagnostics before opening the panel:

```js
localStorage.setItem("maze.debug.sidePanelHitTesting", "1");
location.reload();
```

The browser console then receives `[SidePanel #679 ...]` records for panel geometry, computed
styles, `elementFromPoint()` samples around the header/body boundary, and document-capture pointer
events. Remove the key to disable the logs. The equivalent temporary URL switch is
`?debugSidePanel=1`.

As a browser-compatibility fallback, the active panel replays a left-button click when it receives
`mouseup` without any preceding page-level `pointerdown` or `mousedown`. A genuine press or drag
keeps the normal event path. Because the replay happens after `mouseup`, it also briefly applies
`data-side-panel-recovered-press` so the affected control keeps visible pressed feedback instead
of changing selection without the usual `:active` styling.

### Footer language menu (issue #1074)

The footer of `FeaturesPanel` hosts `LanguageSwitcher` (`components/LanguageSwitcher.tsx`), an icon
button (`FlatIconButton`, `Languages` icon) in the same style as the save/load/fit buttons. Its tooltip
and accessible name name the current language (`language.tooltip`); the button shows the active surface
while the menu is open. A click opens a `role="menu"` popup above the button listing every locale by its
native name (`NATIVE_NAMES`, `Record<Locale, string>`: never translated, so a new locale does not compile
until named) as `role="menuitemradio"` buttons; the current one carries `aria-checked` and a check mark.
Picking a language applies it and closes the menu. If the selector tooltip was visible, changing the
locale dismisses it rather than leaving the newly translated hint on screen.

Keyboard: opening focuses the current item; Up/Down move between items and wrap; closing (pick or Escape)
returns focus to the button. Escape is claimed through `claimEscape` at `escapePriority.transient` while the
menu is open (see `keyboard-interactions.md`), so one press closes only the menu. A press outside closes it too.

## `Modal`

Centered, blocking dialog (`Modal.tsx`), portaled to `document.body`, with a dimmed full-viewport
overlay that closes it on click (stopped by clicking inside the dialog itself).

Props: `title`, `size?` (a `dialogSize` key), `rawBody?` (raw full-bleed container for content that
manages its own layout, e.g. split-pane dialogs — replaces the default padded body), `onClose`,
`onConfirm?` (Enter/Space shortcut, issue #638), `children?`.

On mount the dialog box (`tabIndex={-1}`) takes focus so Enter/Space reach its own shortcuts instead of
re-activating the trigger that opened it — unless a child already took focus during its own mount
effect (an `autoFocus` `SelectableList`, so its arrow keys work at once); that child keeps it.

### Stack and Escape

`openModalStack` (an array of `useId()`-generated ids, not exported directly) tracks currently
mounted `Modal` instances, topmost last. Escape closes only the topmost modal when several are
stacked (e.g. a confirm dialog opened from within another dialog).

`hasOpenModal()` is exported for other Escape-handling UI to defer to — currently used by
`SidePanel` (issue #631) so a dialog open over a panel takes precedence over the panel's own
Escape-close.

### Consumers

Generic dialogs: `AlertModal`, `ConfirmModal`, `CategoryInfoModal`. Feature dialogs: post-edit and
preset entity/elevator/vertical-direction/reset/split-target dialogs, `SeedHistoryDialog`,
`SplitSettingsDialog`, `AbstractPatternEditorDialog`, `CopyFloorDialog`, `FieldPrintSizingDialog`,
`ItemSelectDialog`, analytics info modals, `PostEditModals` (auto-confirm/auto-compact info),
`ScreenDpiCalibrationModal`, warning-bubble popups (`ExportWarningBubble`,
`PngOverflowWarningBubble`), `ParamFields`' pattern/split-config list editors, `DebugRefBubble`,
`IssuesBlock`.

## Shared list and bubble primitives (issue #978)

Small presentational components that the side panels and dialogs share. They lay out and style;
hover, click and highlight behavior stays with the caller through the usual DOM props (`style` is
always merged last).

### `SearchInput` (`components/SearchInput.tsx`)

Every text search or free-text filter uses this component. It is a controlled `type="text"` field,
never a native `type="search"`: a non-empty query gets the same in-field clear action everywhere,
clearing is immediate and retains focus, and committed query updates are debounced by 150 ms. The
field is 24 px high; its 18 px compact clear action has a 3 px top/bottom/right inset. Its font,
dimensions, inset, border, clear label and hover treatment are not configurable; callers may
supply their own `onKeyDown` only for context-specific keyboard behavior. `tools/check-search-input.mjs`
runs before the web test suite and production build; it rejects native search controls, raw
search/filter inputs, and regression of the currently migrated consumers.

### `Bubble` (`components/Bubble.tsx`)

The monospace chip. `variant`: `neutral` (references an entity, `ui.debug.refHighlight`), `success`
(tags an id) or `danger` (marks a problem); `colors` overrides the variant (the glue runs' own hues);
`size`: `caption` (default) or `body` (a bubble inside a line of body text); `interactive` shows the
pointer cursor, otherwise the cursor is `default`. Bubble text is never selectable. `IdBubble` is the
`id: N` tag (a `success` bubble). `bubbleColors(variant)` gives a variant's colours for something
that sits inside a bubble (a floor badge).

`BubbleHoverZones` / `BubbleHoverZone` wrap bubbles whose hover highlights something on the canvas:
the zones **touch** (the visual spacing is padding on each zone, never a gap), so moving between two
bubbles never passes a spot that hovers the whole group and the highlight does not flicker.
`BubbleArrow` is the muted `->`, `<-` or `<->` glyph between two bubbles.

### `ListCell` / `ListCellAction` (`components/ListCell.tsx`)

One entry of a side-panel list (`current` lays a 3px green bar over the left edge of its padding, taking no layout space): a title row (title, optional addon such as a colour swatch, `badge`
pinned right — an `IdBubble`), an optional details row, an optional body, and an `actions` area at the
right end of the title row or of the details row (`actionsPlacement`). `ListCellAction` is the 22×22
icon button: `title` is both tooltip and accessible name, `danger` tints it with the error colour,
`selected` marks the active mode button (and sets `aria-pressed`; leave it out for a plain button).
It never clicks the cell it sits in. With `activateOnPress` the action runs on `pointerdown`
(with `preventDefault` + `stopPropagation`) and keyboard activation (`click` with `detail === 0`) still
works — the SidePanel hit-testing workaround of issue #679 for rows that re-render between press and
release.

### `SelectableList` / `SelectableRow` (`components/SelectableList.tsx`)

Single-select `role="listbox"` over `role="option"` rows (option ids contain no whitespace, so
`aria-activedescendant` is valid for any value). The listbox itself holds focus (`tabIndex={0}`,
`autoFocus` takes it on mount). `values` is the arrow-key walk order of the selectable values;
without it the list has no key handling at all (a list that applies its selection at once). Up/Down
clamp at both ends; from no selection Down lands on the first value and Up on the last. `onSelect`
gets `"pointer"` or `"keyboard"` as the source. The selected row is scrolled into view when the
selection moves (not on a re-render that only rebuilds `values`). `footer` is sticky content that is
not an option. `SelectableRow` is memoized (moving the highlight re-renders two rows) and `disabled`
rows are dimmed, `aria-disabled` and not selectable.

`appearance="panel"` is the framed list of a side panel (`FontPickerPanel`); `appearance="dialog"`
is bare rows spanning a dialog (`ItemSelectDialog` — `compact`, with `indented` rows under
`role="group"` section headers —, `CopyFloorDialog`, `SeedHistoryDialog`). In dialog lists the
selected row does not react to hover unless `hoverSelected` is set (`SeedHistoryDialog`, which
brightens it like the other rows).

`SeedHistoryDialog` highlights only the history entry the seed field currently shows (none when the
typed seed is not in the history). A click jumps to the seed and closes; Up/Down move the highlight
without jumping and Enter then jumps to the highlighted seed.

## Inline rename

`useInlineRename` + `InlineRenameInput` (`maze-web/src/components/InlineRenameInput.tsx`) are the one way a list entry of a panel is renamed in place: floors, compositions, quality rules and stages. One entry is edited at a time.

- Enter and blur commit; Escape cancels and does not reach the panel or dialog around the field (`preventDefault` + `stopPropagation`); a click in the field does not reach the entry.
- The name is trimmed. An unchanged name is not committed. An empty one is not committed either: the old name comes back and a field hint (`useFieldHint`) on it says so; the next rename or an accepted one drops the hint.
- `onCommit` receives a non-empty, trimmed name. The store actions (`renameFloor`, `renameComposition`, `renameRule`, `renameStage`) also ignore a blank name.
- The owner passes the field look through `style` and renders `rename.hint` once.
