# Scenario node events (GitHub issue #1157)

Markers for the events the maze's nodes apply to its **scenario variables** (the core's `MazeScenario`, see
`maze-meta.md`). The UI calls the section "Scenario" and the markers "events" (code: `ScenarioNodeEvent*`); it never says "conditional passages" or "progress": passage conditions have their own
spec, `scenario-passage-conditions.md`. Drawn by **Vector by walls**, **Vector by corridors** (GitHub issue #1174: the same pipeline, see "Vector by corridors") and by the editing features (see "Editing features").

## Data

- Source: `scenario: ScenarioConfig | null` in the store, stored like the other maze metadata (start/finish).
  **Node** events (`node_events`) and the events of **basic** passages (`passage_events` with `kind: "basic"`) are shown; teleport, vertical and elevator passage events are not.
  Passage events are placed by their own rules: `scenario-passage-events.md`.
- `resolveScenarioNodeEvents(scenario, nodes, splitPoints)` (`domain/selectors/mazeSelectors/scenarioNodeEvents.ts`) resolves
  each `PresetEndpointDto` (`point`, optional `slot`, optional `level`) to a node id through `buildSplitNodeResolver`, over the
  unscoped maze. An endpoint that is not in the maze is skipped. One `ScenarioNodeEvent` per node event of the scenario: **never summed**; a passage event is a `ScenarioNodeEvent` too, with `nodeId` = the passage target and `fromNode` = its source;
  `repeatable` is `apply === "every_visit"` (`first_visit` draws no repeat symbol).
- `listScenarioEvents(scenario)` (same file) is the node-free flat list (`variable`, `delta`, `repeatable`) of every node event, then every basic passage event, in
  scenario order; it feeds the vector-by-walls settings panel. Empty for a missing scenario.
- Generation sends `GenerateConfig.scenario` built from the scenario map (`scenario-map.md`, "Generation presets"). Core returns it in
  `GenerateResult.scenario()` and the store keeps it as `scenario`. Passage events reach core with the presets: a passage preset forces its link, so the passage exists.
- `buildScenarioNodeEventMarkers` keeps the node events (no `fromNode`) on the drawn floor, positioned at the node's own point (a split node at its hub
  point, like the start/finish markers).

## Settings

`VectorByWallsSettings.scenarioNodeEvents` (`ScenarioNodeEventSettings`), global only (`exportZoneOverrides.ts`: `GLOBAL_ONLY`).
Section "Scenario" > subsection "Events", shown only when the maze has at least one variable (schema rule
`scenarioVariables`); no migration or validation of old projects.

- **Marker group** (`ScenarioMarkerStyle`): `showBody` (off by default since #1164; off: the fill, border and gap ring are not drawn, while the icon and the labels still are; with the marker border colored by the sign (see "Sign colors"), that border ring of the marker's shape and size is still drawn; the labels are then anchored to the icon's square (`pictogramSize`) instead of the marker's, or to the marker's while there is no icon; the footprint and size adaptation are unchanged), `shape` (circle), `fillColor` (bright blue), `size` (24 by default since #1164; its link from the common marker size is disabled by default),
  `sizeAdaptation`, `borderColor` (follows `fillColor`, OKLCH lightness -20), `borderWidth` (0; the border width sliders of the marker and of both plates end at 5, a larger width can be typed), `gapWidth` (follows the common gap),
  `cornerStyle`, `pictogram` (`none`; a curated set of ~30 Lucide icons, `domain/scenarioPictograms.ts`), `pictogramFilled` (off: the icon is
  stroked only; on: its shapes are also filled with the icon color), `pictogramStrokeWidth` (2, "Line width", 0.5-4 in the slider; the line width in the icon's own 24-unit grid, so it scales with the icon size; shown and used only while the icon is not filled, a filled icon keeps width 2), `pictogramColor` (follows the corridor color), `pictogramSize`
  (follows `size` minus 4 through a link; 20 by default). The UI calls the pictogram select "Symbol" (the subgroup is "Icon", so "Icon" would be a tautology) and the value group "Value"; the setting keys keep the `pictogram` name. The panel has no icon preview.
  An icon path is drawn from explicit path data (`explicitPathData`, `scenarioPictogramSvg.ts`): the Pixi SVG parser misreads the implicit lineto after a moveto (`M3.29 7 12 12`, used by the Lucide "package"), so every
  extra argument set of a command is written out as a command of its own.
  The panel splits the group into two non-collapsible subgroups (`StaticSubGroup`, structure only): **Body** (`showBody` as "Show", then the shape, size, color and border rows; while `showBody` is off only the "Show" switch stays: the other rows are hidden by the schema rule `scenarioBodyShown`, and the fill and border colors are not offered either) and **Icon**
  (the pictogram select, "Fill", "Line width", "Color", "Size"); the rows are named for their subgroup, so there is no "Icon" in their labels.
- **Value** (`value`, the common settings, a variable can override the look of the label, see "Overrides"; defaults: yellow text of size 10 on a 16x12 capsule plate, the plate color following the corridor color through an enabled `floorColor` link): `enabled` ("Show value"; off draws no value text and no sign in the text, and hides the label's own rows: sign in text, "Hide +" / "Hide 1", the position and the text and plate rows;
  the sign colors of the marker's own elements are not affected), `signInText` ("Sign in text", off by default since #1164: the value text starts with "+" / "-"), `signColored` (which colors are the sign's, see "Sign colors"; `["pictogram"]` by default since #1164: the icon is colored by the sign),
  `positiveColor`, `negativeColor` (shown while a drawn element is sign-colored; the defaults are muted green and red), `position`
  (`AnchorPosition`, default bottom-right), `hidePlus` ("Hide +": a positive change is written without its plus; shown while the sign is in the text) and `hideOne` ("Hide 1": a change by 1 is written without the 1), both judged per event, see "Labels", the standard text parameters (`TextStyleFields`)
  and backplate (`TextPlateStyle`). The panel puts the "Show value" switch on top, outside the subgroups, then the non-collapsible subgroups **Settings** (the position first, then the two sign colors, sign in text,
  "Hide +" / "Hide 1"), **Text** (font, "Size", margin, "Color") and **Plate**.
- **Repeatability** (`repeat`, the common settings, a variable can override the look of the label): `enabled` ("Show repeatability"; off draws no repeat label and hides all its other rows). The symbol is the fixed `∞` (`SCENARIO_REPEAT_SYMBOL`, in the common MSDF charset), not a setting. `position`
  (default top-right, independent of the value position), text and backplate parameters. Every text and plate parameter (color, font, size,
  margin, plate shape, auto width, width, height, corner radius, skew, gap, border width, fill and border color) defaults to the value label's and is an
  enabled-by-default link from the matching `value` parameter (`parameterLinksDefaults.ts`), so a change to the value label carries over until the
  repeat parameter is edited. The panel puts the "Show repeatability" switch on top, then the position row, both outside the subgroups, then the non-collapsible subgroups **Text** and **Plate**.
- **Overrides** (only with several variables; a collapsible group "Overrides" after the three common groups, `ScenarioOverridesSection.tsx`): for each variable a block with its name
  (just the name it has on the scenario map, `scenario-map.md` "Variables", without a "Variable" word; "Variable {id}" for a variable the map does not define; the core knows no names) and an add button that opens a **dialog** (`ScenarioOverridePickerDialog`, "Override a parameter of variable {id}") with every overridable parameter under the headings of the settings panel,
  indented by depth (`SCENARIO_OVERRIDE_TREE`, `scenarioOverrideTree.ts`: Marker > Body / Icon; Value > Settings / Text / Plate; Repeatability > position, Text / Plate). A parameter the variable already
  overrides stays in the list, grey and not selectable, with the tooltip "Already overridden for this variable"; the size adaptation is not listed while the area spread is off. The dialog title names the variable the same way. A pick applies and closes the dialog. A picked parameter is added
  with the variable's **current resolved value** (so nothing changes visibly until it is edited; where the common color is by sign, an added color starts by sign, following the common
  decision) and gets a one-line row in the order of the dialog, named by its place in the hierarchy ("Value → Text → Size", `scenarioOverridePath`); there are no headings between the rows, and the rows are indented one level under the variable's name. The rows sit under `InlineRowLabels`: a label stays on one line (a label that does not fit is cut at its **start** with an ellipsis, so the row's own name stays visible; the full path is the tooltip), and a slider row without room for a track of at least 72 px shows its exact input alone instead of the slider and the value button; the row's trash removes the override, so the variable follows the common value again. A variable that overrides nothing
  has no entry. The parameters that can be overridden are `SCENARIO_OVERRIDE_FIELDS` (`store/scenarioNodeEventStyle.ts`): every marker group field except `gapWidth` (the gap ring is common
  to all variables), and the look of **both labels**: `position`, `textFont`, `textSize`, `textMargin`, `textColor`, `backgroundShape`, `autoWidth`, `width`, `height`, `cornerRadius`,
  `skew`, `gap`, `borderWidth`, `fillColor`, `borderColor`. What decides whether and what a label says is common: `enabled`, `signInText`, `hidePlus`, `hideOne`, the `signColored` list
  (only per-variable decisions, below) and the two sign colors. `variableOverrides` holds `ScenarioVariableOverride` per variable id: the marker fields at the top level, `value` / `repeat`
  (`Partial<ScenarioLabelStyle>`) for the labels and `signColored` (below); **a field present is a field overridden**, an absent one follows the common settings. Overrides are not parameters:
  they have no link targets, no link icon and no reset button (the trash is the way back). While the common link of a field is enabled (border from fill, pictogram size from size, a
  repeat label field from the same field of the value label), a variable that overrides the source gets the derived value from **its own** resolved source (`resolveScenarioVariable`,
  so the repeatability label follows the variable's own value label); a field without such a link keeps the common value. A saved `gapWidth` or a label's `enabled`/other common field in an
  override is dropped on read (`validateScenarioNodeEventSettings`). `resolveScenarioVariable` returns the whole look of a variable (`style`, `value`, `repeat`; `value.signColored` is the
  variable's own list), and every consumer (drawables, layout footprints, renderer, warnings) reads the label look from the drawable (`valueLabel`, `repeatLabel`), never from the common settings.

**Icon synchronization** (`ScenarioNodeEventSettings.syncVariableIcons`, default on, GitHub issue #1177; each export renderer, walls and corridors, has its own settings copy and so its own switch). While on, the marker symbol override (`pictogram`) of every scenario variable is kept equal to the variable's icon (`"none"` has no override), new variables included, and the overrides of variables that are gone are dropped (`withSyncedVariableIcons`, `store/scenarioIconSync.ts`; a store subscription runs it when the variables change and when the switch goes on). The source is the variable list of post-edit while it is open, else the scenario map's. Other overrides are never touched. The switch is a flat icon (arrows) beside the info icon of the "Overrides" header, its tooltip says whether the icons follow the variables; the info icon opens the explanation of the group and of the synchronization. Changing an icon override by hand (adding, editing or removing the symbol row) while it is on asks for a confirmation and turns it off; turning it on when some icon override differs from its variable's icon asks first, then replaces those overrides. The editor canvases (generation, post-edit, preset connections, the maze overlay of the analytics) always take the icons from the variables themselves (`variableIconOverrides`), whatever the rendering settings say. A project without the field reads it as on.

Every default "inherited from common" is an **enabled-by-default parameter link** (`parameterLinksDefaults.ts`) with modifiers
where needed (`-2` size, `colorModifiers` OKLCH lightness -20). Every marker/text/plate field of the common groups is in
`LINK_SCHEMA` with link targets (`scenarioNodeEvents.*`); the repeat symbol is fixed and has none.

## Labels

`scenarioMarkerLabels(event, options)` judges each event on its own:

- value text = sign (only with `signInText`; a positive change has none with `hidePlus`, a negative one keeps its "-") + `|delta|` (omitted with `hideOne` when it is 1); `null` when empty (so "+1" with both switches draws nothing, "-1" draws just "-"). `ScenarioMarkerLabels.signed` tells whether the text tells the sign: "Sign in text" on and the value label shown (a missing "+" says positive).
- value text only while `value.enabled` (a hidden value writes no sign); repeat symbol (`∞`) for a repeatable event, while `repeat.enabled`.

## Sign colors

The sign of a change can also be shown by color. `value.signColored` is a list of targets (`SCENARIO_SIGN_TARGETS`, `domain/scenarioSignTargets.ts`): `markerFill`, `markerBorder`,
`pictogram`, `valueText`, `valuePlateFill`, `valuePlateBorder`, `repeatPlateFill`, `repeatPlateBorder` (the repeat text color is not one). A listed element is drawn in
`positiveColor` for a positive change and `negativeColor` for a negative one (zero counts as positive), instead of its own color; the own color is then ignored
(`scenarioElementColors`; the drawable's `style` carries the replaced marker fill, border and icon colors). There are only the two sign colors: they replace the
own colors, they are not per-element colors. Sign colors apply whatever `hidePlus` says.

- A marker border colored by the sign is drawn as a ring on the floor when the body is hidden (`ScenarioNodeEventDrawable.borderBySign`); the border width is the marker group's.
- `signColored` is deliberately **not linkable** (a list of targets, not a scalar parameter; opt-out confirmed by the user). The color fields it replaces stay linkable.
- Panel: each sign-colorable color row has a small "by sign" button (`SignColorControls.tsx`, shown only while the row's element is drawn). While it is on, the row's own picker is hidden
  (its schema rule is off, so it has no link icon either) and the row shows "By sign" with the button to take the color back. The override rows of a variable's colors have the same button. The positive and negative rows exist while some listed element is drawn (`scenarioSignColors`), independent of `value.enabled`
  for the marker's own elements; a label's elements need that label shown, plates a plate shape, borders a width above 0, the icon an icon.
- Link behavior: a replaced field keeps its value and its links; only its row is hidden.
- **Per-variable decision**: a color of a variable's override rows (marker fill, border, icon; the value text and plate colors; the repeatability plate colors) is always offered, whatever the common settings
  say. `variableOverrides[id].signColored` holds a decision per sign-colorable target (all eight): `true` = the sign colors it, `false` = the variable's own color even where the common list has it by sign, absent =
  follows the common list (`scenarioVariableSignColored`). A row by sign shows "By sign" with the button, else the picker with the button; a decision equal to the common one is not
  stored. The two sign colors stay common. Removing the override row of a color also drops its decision. Drawables, sign warnings (`scenario_sign_undetermined`, contrast, indistinguishable look) judge each
  variable by its own list, and `scenarioSignColors` is on also while some variable has a `true` decision. The by-sign note row keeps the height of a color row.

**Auto width** (`autoWidth`, on by default, in both labels' plate rows): the plate of a label is as wide as the text it shows needs, per marker, so a lone sign
gets a narrow plate and "+12" a wide one. Width = the narrowest at which the text fits the plate's shape, height, margin and font size
(`minFittingPlateWidth`, the same fit the overflow warning uses), rounded up, never below the plate height; if no width helps (the plate is too low)
the height is kept and `scenario_label_overflow` reports it; the margin is then given up by height only: the width is the narrowest that still keeps the margin horizontally
(`widthOnly` fit in `textFit.ts`: above the margin's reach the margin is a distance from the plate's outline), so it never hugs the text. Layout and drawing read it through `scenarioLabelPlateWidth`/`scenarioLabelFrame`. While it is on, the
Width row is hidden (its parameter is inactive) and the text-size auto-fit judges the height only (`UNBOUNDED_PLATE_WIDTH`); while it is off, the fit uses the
configured width as before. The repeat label's `autoWidth` follows the value's through an enabled-by-default link. Without a plate there is nothing to size.

A label's **center** sits on its anchor of the square around the marker's fill plus border (`anchoredBoxCenter`): "top left" is the
square's corner, "top center" the middle of its top side, "center" the marker's center. The label therefore straddles the marker's edge.
The plate's gap ("Gap" in the plate rows) is a ring in the **floor** color around the plate; it covers the marker under it.
The text size of each label has an auto-fit button (the largest size at which every text the label shows fits its plate; disabled while
the label has no plate, with the tooltip "No plate to fit the text size to", or while no event shows the label, with the generic "No related text to fit"); it measures the texts of `scenarioLabelTexts` over the maze's node events and is not part of the shared `TextFitKind` set.

## Layout and drawing

- `markerLayout.ts`: slot kind `event`, after the vertical-connection markers; each event marker is its own slot on the node,
  scaled and positioned like a vertical marker (`marker.scale`). See `marker-layout.md`.
- `buildMarkerScaler` gets one footprint per event (`outsetScales: true`, so border and gap shrink with the marker);
  render factor = `scaler.factorAt(pos, sizeAdaptation) * (marker.scale ?? 1)`.
- `ScenarioEventRenderer` draws the gap ring (floor color), the shape with its border, the pictogram (Lucide SVG through
  `Graphics.svg()`, `scenarioPictogramSvg.ts`) and the labels (`drawTextPlate` + `makeCenteredLabel`), above the connection markers
  and below the marker-index plates. Cut transfers: the event layer is a seam copy source (`scenarioNodeEventSource`), drawn once
  per `CutPlan` offset like the markers.

## Editing features

The generation, post-edit and analytics ("maze" overlay) canvases draw the events of the scenario (`state.scenario`) too. Each feature
renderer owns its own `ScenarioEventRenderer` in a container above its markers layer (same ownership as `WaypointsRenderer`; the
analytics canvas gets it through `MazeOverlayRenderer`, which takes the container and the scenario as optional). They expose no scenario
settings, so `pixi/editorScenarioEvents.ts` applies the standard look: `DEFAULT_VECTOR_BY_WALLS_SETTINGS` (only the variables' icons, project data kept in `variableOverrides`, are taken from the export settings), with the same placement
(`placeFloorScenarioEvents`) and drawables (`buildScenarioDrawables`) as the export. The event markers are laid out together with the other
markers by `layoutEditorMarkersOnHosts` (`events`). There is no marker scaler (the editors have none) and no navigation labels. Events resolve over
every node of the maze, with the draft split points on the post-edit and analytics canvases and none on the generation canvas.
The field editor shows no events. The preset connections view draws the events of the scenario components with a fixed position, see `scenario-map.md`, "Picking on the maze".

## Colors

Fields in `colorFieldKeys.ts`/`colorFieldRegistry.ts`/`projectColorsSelector.ts`: `scenarioFill`, `scenarioBorder`,
`scenarioPictogram`, `scenarioValueText/Fill/Border`, `scenarioPositive`, `scenarioNegative`, `scenarioRepeatText/Fill/Border`, `scenarioPassageLine` (the callout line color of a passage event);
visible only while their section is, and a field the sign has taken over (see "Sign colors") is not listed while it is so; `scenarioPositive`/`scenarioNegative` only while a drawn element is sign-colored. Priority colors (the related colors pinned on top of the picker, `scenarioColorRelations.ts`): **every** color of the markers is related to every other one, in both directions, and so are the variable
override rows (from the variable's own look; the sign colors are the common ones). The picker drops what is not shown (hidden fields, a color the sign has taken over, the positive / negative colors while no element uses them). Borders are listed whatever their width, like their rows in the panel. Order: a fill lists its border first, a border its fill first, a text its plate's fill then the plate's border, a plate's fill its text then the plate's
border, a plate's border its fill then the text; the callout line lists the marker's fill, border and icon first; then the rest in the order marker (fill, border, icon), value label, repeat label, positive, negative, callout line; then the background and, always last, the floor. The fill is **not** logically tied to the start/finish fill. A per-variable (marker or label)
override color has no field (it is not in the project-colors list); its warnings treat it as an unowned color.

## Passage events

Settings group "On passages" (info icons on "Scaling", "Callout" and "Callout color" open a help modal in the style of the navigation "Positioning" one: what the parameter does, then each value; "Callout length" has a hover tooltip saying it is counted in cells from the passage) (`scenarioNodeEvents.passage`: scaling, callout mode, max callout length, callout line width, callout color mode and line color; plain global settings, no per-variable overrides; the line color is a project-color field `scenarioPassageLine` and a link-registered leaf; the adaptive mode uses it as the fallback), placement, callouts and the `scenario_callout_no_available_cell` warning: `scenario-passage-events.md`.

## Warnings

Group `scenarioNodeEvents` (`exportScenarioWarnings.ts`), both vector modes; the events are judged over the whole maze, the warning
highlights the nodes of the floor (for a passage event, the callout cell its marker sits in, or, while the marker is on the side, the passage's side instead: the warning carries the edge `[fromNode, nodeId]` and no node, and the walls renderer draws it like the one-way boundary warnings, `EDGE_HIGHLIGHT_WARNING_IDS`):

- `scenario_sign_undetermined` - a variable has events of both signs, but the sign is neither written in the text (`signed`) nor shown by the color of a drawn element
  (`isSignShownByColor`: a listed element is drawn for that event — a label's only where the event has that label — and the two sign colors differ). Judged per variable.
- `scenario_labels_overlap` - a marker has both labels and their **texts** (their ink extents centered on the labels' anchors) share area. Plates that overlap while the texts
  keep apart do not count; equal positions are the usual case, but only a real overlap counts.
- `scenario_markers_indistinguishable` - two variables that have events have the same resolved marker style (shape, corner style, size, fill,
  border color and width, gap, body, icon with its fill, line width, color and size). The labels' texts say nothing about
  which variable changes, so the value, sign and repeatability are not compared; the **look** of the shown labels (position, text and plate parameters, the colors replaced by the sign) is part of the look
  a variable is told apart by, so without any per-variable override every variable pair raises it.
  Highlights the events of those variables on the judged floor.
- `scenario_label_overflow` - a label's text does not fit its own plate (a label without a plate never overflows).
- Contrast, one warning id per (element, what it sits on), so the title names both colors. The marker body is judged by its border (the effective one: a border colored by the sign
  is judged by the sign's colors, both of them):
  - no border (width 0): `scenario_marker_low_contrast` (fill vs floor);
  - the common/variable border: `scenario_marker_border_low_contrast` (fill vs border) and `scenario_border_floor_low_contrast` (border vs floor);
  - without the body only a border colored by the sign (the ring, vs the floor) is judged, the fill and an ordinary border are not drawn.

  Every other sign-colored element is judged with the sign's color of each event in place of its own (fill, icon, text, plate fill and border).

  Other elements: `scenario_pictogram_low_contrast` (icon vs the marker fill) and `scenario_pictogram_floor_low_contrast` (icon vs the floor, while the body is hidden),
  `scenario_value_low_contrast` / `scenario_repeat_low_contrast` (the label's text vs its plate, the only check of a label with a plate).

  A label **without a plate** is compared with what its text sits on, found by rules over the marker (`TEXT_BACKDROP_RULES`, `exportScenarioWarnings.ts`): every rule that holds adds a
  backdrop, and the text is compared with each one, so up to two of the three warnings can raise at once:
  - the label is not anchored at the center (`position` is not `center`) → floor;
  - centered, body hidden and the icon not filled (or no icon) → floor;
  - centered, body shown and the icon not filled (or no icon) → marker fill;
  - centered and an icon is drawn → the icon's color (a filled icon covers what is under the text; an unfilled one leaves the floor or the fill visible between its lines, hence the second backdrop).

  Warnings: `scenario_value_floor_low_contrast` / `scenario_repeat_floor_low_contrast` (text vs the floor), `scenario_value_marker_low_contrast` / `scenario_repeat_marker_low_contrast` (text vs the
  marker fill) and `scenario_value_pictogram_low_contrast` / `scenario_repeat_pictogram_low_contrast` (text vs the icon color). The marker's fill and icon color are the sign's color where the sign has taken them over.
- `scenario_callout_no_available_cell` - a passage event wants a callout but no free cell lies within the max callout length (`scenario-passage-events.md`). Highlights the side of the passage.
- `scenario_marker_invisible` - `showBody` off and no icon: the marker draws no body and no icon. A border colored by the sign does not clear it (its ring alone is not a marker).

Inputs: `ScenarioWarningInput { scenario, splitPoints }`, an optional trailing argument of `computeVectorByWallsWarningsAcrossFloors`
(and `computeActiveModeWarnings`); the group's cache is keyed on the resolved events (`hiddenInputs`).

## Known limits

- The variant layouts for `replaceWithStairs` reuse the main layout's event positions.
- Navigation host markers do not yet include event markers.
- No Auto-fit button for the event labels (no `TextFitKind`).

## Vector by corridors (GitHub issue #1174)

`VectorByCorridorsRenderer` runs the same pipeline as Vector by walls (events resolved, plates laid out, passage events placed, markers laid out with the other markers, `ScenarioEventRenderer`, seam copy sources). What differs:

- Settings: `VectorByCorridorsSettings.scenarioNodeEvents` and `.scenarioConditions` are the mode's own copies (defaults, validation, patch actions `patchVectorByCorridorsScenarioNodeEvents` / `...ScenarioConditions`, the Scenario section of the panel reusing `ScenarioNodeEventsSection` / `ScenarioConditionsSection`). Global only, never per zone. Every scenario parameter link section is `BOTH`; the corridors default links mirror the walls ones, with the corridor color (`color`) standing for the floor color.
- The floor color (gap rings, plate fills) is the corridor color `settings.color`.
- Obstacles of the passage events and the navigation labels: the one-way chevron rows (`corridorsOneWayObstacles`, without conditioned one-way passages).
- Warnings: the same groups (`scenarioNodeEvents`, `scenarioConditions`), built from the corridors environment; the passage-side highlight of a passage event is not drawn in this mode.
- Node event markers sit where the corridor passes through the cell (`corridorLineAnchors`, as the navigation labels do; contour style, not the miter join) unless the node hosts another marker (start, finish, teleport end, vertical connection), which sits at the cell center and shares its slots. A split node keeps its hub point.
- Widen patches (`buildScenarioWidenMarkers`): every event marker widens the corridor under it like the other markers (`markerWidenPadding`/`markerWidenShape`). A passage event on its side widens at the side's contact point, which lies on the passage's corridor; a callout marker (in a free cell) gets none.
