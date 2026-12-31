# Scenario passage conditions (GitHub issue #1173)

Display of the conditions a scenario puts on passages, drawn by **Vector by walls** only ("Vector by corridors" ignores them). Settings: `VectorByWallsSettings.scenarioConditions`
(global, never per zone; every boolean, number, color and plate shape is parameter-linkable, `colorMode` is the one plain row). Source: `state.scenario.passage_conditions` (the generation result), `kind: "basic"` entries only.

## Data

- `resolveScenarioPassageConditions` (`domain/selectors/mazeSelectors/scenarioPassageConditions.ts`) turns each entry into `{fromNode, nodeId, condition}`; `conditionFromDto` rebuilds the nested `ScenarioCondition` from the flat wire tree (a malformed tree is skipped).
- A passage is one condition: the two directions are merged, and layout dedupes by passage side.
- Variable icons are not in the scenario config: they come from `scenarioNodeEvents.variableOverrides[id].pictogram` via `resolveScenarioVariable`.

## Text

`conditionLines` produces the parts of the plate: a comparison is icon, operator (`< ≤ > ≥ = ≠`; the baked fonts and the converted atlases carry ≤ ≥ ≠ in their common charset), value. Parts of a group are joined by `AND` / `OR`; a nested group of several parts goes in parentheses (`A AND (B OR C)`); `NOT` stands before its part;
a group of one part is that part; an empty AND reads `TRUE`, an empty OR `FALSE`. The text is always horizontal. With **wrap**, each part of the top-level group is a line of its own (the separator ends the line it follows).
The words (AND / OR / NOT / TRUE / FALSE) are localized to the current language (`image_export.scenario.condition_word_*`). **Upper-case** switches them between cases. A variable without an icon shows `?` (warning `scenario_condition_no_icon`).

## Layout

`layoutScenarioConditions` (`pixi/imageExport/scenarioConditionData.ts`) places the plate at the center of the passage's wall. Plate size is automatic (`autoWidth`) or fixed. An automatic capsule takes from its end arcs only what the content block needs (`capsuleHalfWidth`'s fit: a block lower than the inner height reaches into the arcs), each side taking the larger of that and the text margin, never narrower than high.
Navigation edge labels avoid the plates as polyline obstacles, and teleport connectors route around the plate centers (`extraPoints` of `buildTeleportAvoidanceWaypoints`).

A condition that is a single `> 0` (or `>= 1`) check shows the icon alone, without the operator and value (having the variable is the condition).

## Direction arrows

Small triangles beside the plate (or the door) point along the passage: a one-way passage has one, at the end it leads to (`oneWayDir`); a two-way passage has one at each end, along the side's normal. A one-way passage with a condition draws **no one-way indicator**: the arrows stand for it (`withoutConditionedOneWays`; its navigation-label obstacle goes too). With the arrows off, the warning `scenario_condition_one_way_unclear` says that nothing shows the direction.
Settings: `arrows` (show), `arrowColor` (follows the plate's `borderColor` through a default parameter link, and `fillColor` follows the floor color; all of them are linkable), and the size `arrowLength` (along the passage), `arrowWidth` (across) and `arrowOffset` (the distance to the plate, not the cut-out `gap`; the slider ends at 5, a typed value is not limited). Defaults: offset 0, width 10, and the length follows the width through a default link with a x0.8 modifier (8). The plate and its arrows are one body: the gap ring (the plate's `gap`) grows around the plate's border and around the arrows, in a layer under all the plates, so it cuts neither the plate nor an arrow, nor a neighbor's. It follows the "Simulate gaps" switch like every other gap: painted in the floor color while it is on, a real cut-out (`eraseGaps`, the seam copies too) while it is off. No ring without a plate.

The text size row has an auto-fit button (`fitConditionTextSize`): the largest size at which one line, an icon (`1.2` times the text) and the widest comparison ("≥ 10"), fits the plate as the layout builds it: the icon inside the height less the margins, and with a fixed width the whole row inside it, the shape's ends and the margin included (`plateSize`). A complex condition wraps into such lines, so one line stands for it. The size is found by bisection (a fitting size makes every smaller one fit). Disabled without a plate. "Special modes" holds `doors` and `abbreviate`.

## Doors

With **Doors** on, a condition that is a single `> 0` (or `>= 1`) check draws no plate: the wall is drawn in the variable's color (the marker fill color if the marker body is shown, else the pictogram color) with a short perpendicular tick of the same color across its middle.
A complex condition whose parts are all `> 0` stays regular text.

## Settings

`ScenarioConditionSettings`: all font fields (font, size, margin, color), all backing plate fields (`TextPlateStyle`, `autoWidth`), `colorMode`: `"constant"` (everything in the text color), `"icons"` (each comparison in its icon's color, AND / OR and parentheses in the text color), `"combined"` (text in the text color, icons in their own); an icon's color is its marker's fill color while the marker body is shown, else the pictogram color, per-variable overrides respected. An icon is filled when its event marker's pictogram is (`pictogramFilled`). `abbreviate`: every "> 0" / ">= 1" check, alone or among the parts of a complex condition, shows its icon alone (else the full form `icon > 1`). Defaults: capsule plate, height 14, auto width, text margin 3, border 2 and arrows in indigo (#6366F1), text its +15 L (OKLCH) shade (`#8D97FF`, a default link), floor-colored fill, regular-weight Roboto, `"constant"`, `wrap`, `upperCase`, no `doors`, no `abbreviate`.
Persistence: `validateScenarioConditionSettings` in `validateImageExport.ts` (lenient, absent in older files).

## Export

Drawn once per `CutPlan` offset through the seam copy sources (`scenarioConditionSource`), clipped to the cut region, like the content.

## Passage events

A passage event on a conditioned passage does not sit over the plate: the plate is an obstacle of the passage events (`conditionPassageObstacles`, see `scenario-passage-events.md`), so the side is crowded and the event takes a callout ending clear of the plate; the cells the plate reaches into are occupied, so the callout cell is never one of them. Plates are laid out before the events in the renderer, the warnings and the editor canvases.

## Editor canvases

The generation, post-edit and analytics ("maze") canvases draw the conditions too, through `EditorScenarioEventsLayer` (`pixi/editorScenarioEvents.ts`; see `scenario-node-events.md`, "Editing features"). The look is `DEFAULT_VECTOR_BY_WALLS_SETTINGS` (only the variables' icons come from the project). The conditions layer sits under the events layer, on the canvas floor color; the wall color and width come from the export defaults. The preset connections view draws none. The canvas's own wall renderer still draws the one-way indicator, so a conditioned one-way passage shows it next to the direction arrow.

## Default links of the plate

The plate's `gap` follows the common `gapWidth` (on). The text `textMargin` follows the common marker text margin (`markerTextMargin`, on: 1). The text `textFont` can follow the common label font (`labelFont`; off by default, so the plate keeps its own font). `arrowLength` follows `arrowWidth` x0.8 (on).

## Preset view

The preset connections view draws the conditions of the placed `passage_condition` components of the floor (basic passages only; an unplaced one, one on another floor, or one with no condition draws nothing), with the same look as the other editor canvases (`presetScenarioConditionsOf`, `placePresetScenarioEvents`). The plates are laid out before the events there too, so the events keep clear of them.

## Colors

Fields `scenarioConditionText`, `scenarioConditionFill`, `scenarioConditionBorder`, `scenarioConditionArrow` (`colorFieldKeys.ts`/`colorFieldRegistry.ts`/`projectColorsSelector.ts`), visible by the schema rules (the plate colors need a plate, the arrow color arrows). Priority colors (`scenarioColorRelations.ts`, `conditionColorEntries`/`relatedConditionColors`): every condition color is related to every other one, **not** to the event markers' colors. Order: the text lists the plate's fill, the plate's border, the arrows; the fill its text, border, arrows; the border its fill, text, arrows; the arrows the plate's border, fill, text; then the background and, always last, the floor.

## Warnings

See `export-warnings.md`: `scenario_condition_no_icon`, `scenario_condition_overlap`, `scenario_condition_one_way_unclear` and the eight contrast warnings `scenario_condition_*_low_contrast` (group `scenarioConditions`). A laid-out piece carries `textColored`: the color mode draws it in the text color; the text check judges such pieces, the icon checks the others.

## Open follow-ups

- Default links of the condition settings: only the colors (floor color to the plate fill, plate border to the arrow color and, +15 L OKLCH, to the text color); the font, margin, gap and corner style do not follow the common ones as the event markers' do.
- The contrast warnings need a manual check in the export panel.
- Operators and comparison signs: the baked MSDF fonts have no `≤ ≥ ≠` glyphs (they were drawn as nothing, "X 1" instead of "X >= 1"), so the plate writes `<= >= !=`. Decide whether to add the glyphs to the shared charset (`rasterFont/charsetSets.ts`, `npm run gen:msdf`) and go back to the real signs. Unconfirmed: that this was the only cause of the "X 1" report.
- The condition settings are global only (`GLOBAL_ONLY`, never per zone): a decision made without confirmation, to be discussed.
