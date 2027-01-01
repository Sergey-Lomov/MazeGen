# Scenario passage conditions (GitHub issue #1173)

Display of the conditions a scenario puts on passages, drawn by **Vector by walls** and **Vector by corridors** (see "Vector by corridors"). Settings: `VectorByWallsSettings.scenarioConditions` / `VectorByCorridorsSettings.scenarioConditions`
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

Arrows beside the plate (or the door) grow out of the plate's frame: each is a tip plus a base that follows the plate's outline (rounded capsule ends, parallelogram slant) and is buried in the plate, which is drawn over the arrows, so no gap shows at any angle (a door or `none` plate: the base is the box edge). They point along the passage: a one-way passage has one, at the end it leads to (`oneWayDir`); a two-way passage has one at each end, along the line between the two cell centers (the passage's own direction, not the side's normal: in a tessellation whose sides are slanted the arrows point along the passage). A one-way passage with a plate draws **no one-way indicator**: the arrows stand for it (`withoutConditionedOneWays`; its navigation-label obstacle goes too). A one-way **door** has no arrows and keeps its passage indicator in the maze's one-way style, moved by `doorOneWayShifts` along the corridor's own leg from the door (`door.passDir`, toward the cell the passage leads to, behind the door; for the open door `door.backDir`, toward the cell it comes from, before the door, the indicator pointing along the passage there, i.e. against `backDir`; the offset is taken from the door's center, `WallEdge.oneWayOffset`; the wall under a door is not drawn: `WallEdge.wallHidden`, so the door's gaps show the floor) (`door.passDir`: from the door toward the cell it leads to, i.e. toward that cell's center, or its corridor line's anchor in Vector by corridors, so through a turn it stays on the corridor, and the indicator points along it) to stand clear of the door's symbol: the symbol's reach (`doorReach`), half the door thickness, the indicator's own reach behind its center (`oneWayIndicatorRearReach`: the tail, the base or the back of the chevron, its stroke and gap ring, exact for each pattern; a chevron of Vector by corridors `0.6` of its length) and a margin (2 px; 6 px for the bar, whose thin long stroke reads as one with a close indicator; in Vector by walls 1 and 4 px). The open door's indicator stands before it: the door's reach there is what its strokes really project against the direction of the passage (`doorExtentAlong`: the leaf's swing when it lies on that side, else only the wall's thickness), so it sits close. The extent counted is the side of the indicator facing the door: its rear behind the door, its tip (`oneWayIndicatorFrontReach`) before it (`WallEdge.oneWayOffset`; in Vector by corridors a single chevron instead of the whole row). With the arrows off, the warning `scenario_condition_one_way_unclear` says that nothing shows the direction.
Settings: `arrows` (show), `arrowColor` (follows the plate's `borderColor` through a default parameter link, and `fillColor` follows the floor color; all of them are linkable), and the size `arrowLength` (along the passage), `arrowWidth` (across) and `arrowOffset` (the distance to the plate, not the cut-out `gap`; the slider ends at 5, a typed value is not limited). Defaults: offset 0, width 10, and the length follows the width through a default link with a x0.8 modifier (8). The plate and its arrows are one body: the gap ring (the plate's `gap`) grows around the plate's border and around the arrows, in a layer under all the plates, so it cuts neither the plate nor an arrow, nor a neighbor's. It follows the "Simulate gaps" switch like every other gap: painted in the floor color while it is on, a real cut-out (`eraseGaps`, the seam copies too) while it is off. No ring without a plate.

The text size row has an auto-fit button (`fitConditionTextSize`): the largest size at which one line, an icon (`1.2` times the text) and the widest comparison ("≥ 10"), fits the plate as the layout builds it: the icon inside the height less the margins, and with a fixed width the whole row inside it, the shape's ends and the margin included (`plateSize`). A complex condition wraps into such lines, so one line stands for it. The size is found by bisection (a fitting size makes every smaller one fit). Disabled without a plate. "Special modes" holds `doors` and `abbreviate`.

## Doors

With **Doors** on, a condition that is a single `> 0` (or `>= 1`) check draws no plate: the wall is drawn in the variable's color (the marker fill color if the marker body is shown, else the pictogram color) with a symbol of the same color on its middle. `doorStyle` (a plain dropdown: a new enum with no link type, confirmed with the user) picks the symbol, `doorSize` (px) and `doorThickness` (the stroke width of the wall, the bar and the open door's leaf; a default link from the wall thickness `wallThickness` in Vector by walls, so a door is as thick as the walls until the link is switched off; no link in Vector by corridors, where the default is the one-way indicator's thickness) are linkable and shown while doors are on (`doorSize`: default 12 in Vector by walls, in Vector by corridors a default link from the corridor thickness x0.5) its size. The size is never limited by the wall's length: a corridor's cross line is only as long as the corridor is wide, and a symbol larger than it stands out over the sides (the floor-colored halo of a padlock separates it from what lies beneath). `doorGeometry` (`ScenarioConditionRenderer.ts`) lays the strokes out along the wall's own direction:
- `lock`: the whole wall with a padlock (`doorPadlock`) over its middle: a filled body with a floor-colored keyhole and a shackle; `doorSize` is the body's width. The padlock is always upright, whatever the wall's direction. A halo in the floor color (a cut-out with `eraseGaps`, in the gap rings' layer) separates it from the wall: the body grown by a margin plus the shackle stroked wider by the same margin on each side, so the clearance is even all round.
- `gap`: the wall broken by an opening of `doorSize` around its middle (no stub at all if the opening is wider than the wall).
- `swing`: the same opening with the leaf standing open: a line of `doorSize` hinged at the opening's first end, 68 degrees from the wall (no arc).
- `tick`: the whole wall with a bar of `doorSize` across its middle, perpendicular to it.
The wall, the strokes and the padlock's body and shackle take the wall's corner style: round (round cap and join, rounded body, semicircular shackle), or square and mitered (a square body and shackle) for the miter corner style of walls / corridors.
A complex condition whose parts are all `> 0` stays regular text.

## Settings

`ScenarioConditionSettings`: all font fields (font, size, margin, color), all backing plate fields (`TextPlateStyle`, `autoWidth`), `colorMode`: `"constant"` (everything in the text color), `"icons"` (each comparison in its icon's color, AND / OR and parentheses in the text color), `"combined"` (text in the text color, icons in their own); an icon's color is its marker's fill color while the marker body is shown, else the pictogram color, per-variable overrides respected. An icon is filled when its event marker's pictogram is (`pictogramFilled`). `abbreviate`: every "> 0" / ">= 1" check, alone or among the parts of a complex condition, shows its icon alone (else the full form `icon > 1`). Defaults: capsule plate, height 14, auto width, text margin 3, border 2 and arrows in indigo (#6366F1), text its +15 L (OKLCH) shade (`#8D97FF`, a default link), floor-colored fill, regular-weight Roboto, `"constant"`, `wrap`, `upperCase`, no `doors` (`doorStyle` `"lock"`, `doorSize` 12; in corridors a default link from `thickness` x0.5), no `abbreviate`.
Persistence: `validateScenarioConditionSettings` in `validateImageExport.ts` (lenient, absent in older files).

## Export

Drawn once per `CutPlan` offset through the seam copy sources (`scenarioConditionSource`), clipped to the cut region, like the content. The copy radius of a door covers its symbol (`doorSize`) as well as its wall, so a symbol larger than a short wall is copied whole.

## Passage events

A passage event on a conditioned passage does not sit over the plate: the plate is an obstacle of the passage events (`conditionPassageObstacles`, see `scenario-passage-events.md`), so the side is crowded and the event takes a callout ending clear of the plate; the cells the plate reaches into are occupied, so the callout cell is never one of them. Plates are laid out before the events in the renderer, the warnings and the editor canvases.

## Editor canvases

The generation, post-edit and analytics ("maze") canvases draw the conditions too, through `EditorScenarioEventsLayer` (`pixi/editorScenarioEvents.ts`; see `scenario-node-events.md`, "Editing features"). The look is `DEFAULT_VECTOR_BY_WALLS_SETTINGS` (only the variables' icons come from the project). The conditions layer sits under the events layer, on the canvas floor color; the wall color and width come from the export defaults. The preset connections view draws none. The canvas's own wall renderer still draws the one-way indicator, so a conditioned one-way passage shows it next to the direction arrow.

## Default links of the plate

The plate's `gap` follows the common `gapWidth` (on). The text `textMargin` follows the common marker text margin (`markerTextMargin`, on: 1). The text `textFont` can follow the common label font (`labelFont`; off by default, so the plate keeps its own font). `arrowLength` follows `arrowWidth` x0.8 (on). In Vector by corridors `doorSize` follows the corridor `thickness` x0.5 (on).

## Preset view

The preset connections view draws the conditions of the placed `passage_condition` components of the floor (basic passages only; an unplaced one, one on another floor, or one with no condition draws nothing), with the same look as the other editor canvases (`presetScenarioConditionsOf`, `placePresetScenarioEvents`). The plates are laid out before the events there too, so the events keep clear of them.

## Colors

Fields `scenarioConditionText`, `scenarioConditionFill`, `scenarioConditionBorder`, `scenarioConditionArrow` (`colorFieldKeys.ts`/`colorFieldRegistry.ts`/`projectColorsSelector.ts`), visible by the schema rules (the plate colors need a plate, the arrow color arrows). Priority colors (`scenarioColorRelations.ts`, `conditionColorEntries`/`relatedConditionColors`): every condition color is related to every other one, **not** to the event markers' colors. Order: the text lists the plate's fill, the plate's border, the arrows; the fill its text, border, arrows; the border its fill, text, arrows; the arrows the plate's border, fill, text; then the background and, always last, the floor.

## Warnings

See `export-warnings.md`: `scenario_condition_no_icon`, `scenario_condition_overlap`, `scenario_condition_one_way_unclear` and the eight contrast warnings `scenario_condition_*_low_contrast` (group `scenarioConditions`). A laid-out piece carries `textColored`: the color mode draws it in the text color; the text check judges such pieces, the icon checks the others.

## Vector by corridors (GitHub issue #1174)

A corridor has no wall between its cells, so the layout (`layoutScenarioConditions` with `corridorWidth`) places the plate at the passage center and replaces each drawable's `side` by a cross line of the corridor width through the contact point (`along` stays the passage direction).
- A plate stands on the corridor with no wall under it (`ScenarioConditionWallStyle.plateWall: false`).
- **Doors**: the wall is the cross line, stroked in the variable's color with the door thickness (`doorThickness`); the symbol sits on its middle (`doorStyle`, see "Doors").
- A one-way passage with a plate draws no chevron row (`withoutConditionedOneWaySegments`); the direction arrows stand for it, and its navigation-label obstacle goes too. A one-way door keeps one chevron, moved clear of the door symbol (`doorOneWayClearances`), and its navigation-label obstacle (`corridorsOneWayObstacles`) stands on that moved chevron, as in Vector by walls, where the obstacle follows the shifted wall edge.
- Plates are laid out before the chevrons; navigation labels, passage events and teleport connectors keep clear of them as in Vector by walls.
- Edge navigation labels with adaptive positioning also keep clear of every door, one-way or not (`conditionObstacles`): a round footprint around the door symbol (`doorReach`) plus half the door thickness, in both vector renderers. Passage events do not avoid doors.
- Gap rings use the corridor color as the floor color.
- Chevrons of split-passage connectors are not touched.
- With a contour style and a join other than miter, `lineAnchors` (`corridorLineAnchors`, the points where the corridor line passes through each cell, the same ones the navigation labels and node events use) steer the arrows: each arrow points from the plate to the anchor of the node it leads to, so it follows the corridor where the line bends inside a cell. The door's cross line is perpendicular to the mean of the two arrow directions. A node without an anchor (miter join, outline style) falls back to its cell center.
- The warning pass reads the same anchors (`envLineAnchors`) and receives the project's scenario through `computeVectorByCorridorsWarningsAcrossFloors(..., scenario)` like the walls one; without it no scenario warning is judged.

## Open follow-ups

- Default links of the condition settings: only the colors (floor color to the plate fill, plate border to the arrow color and, +15 L OKLCH, to the text color); the font, margin, gap and corner style do not follow the common ones as the event markers' do.
- The contrast warnings need a manual check in the export panel.
- Operators and comparison signs: the baked MSDF fonts have no `≤ ≥ ≠` glyphs (they were drawn as nothing, "X 1" instead of "X >= 1"), so the plate writes `<= >= !=`. Decide whether to add the glyphs to the shared charset (`rasterFont/charsetSets.ts`, `npm run gen:msdf`) and go back to the real signs. Unconfirmed: that this was the only cause of the "X 1" report.
- The condition settings are global only (`GLOBAL_ONLY`, never per zone): a decision made without confirmation, to be discussed.
