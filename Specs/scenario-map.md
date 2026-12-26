# Scenario map

GitHub issue #1158. The **Scenario map** feature card replaces the maze on the main canvas with its own graph of scenario components. Code: `maze-web/src/scenario/` (pure model and geometry), `store/slices/scenarioSlice.ts`, `components/features/ScenarioFeature.tsx` (card toolset), `components/features/ScenarioCanvas.tsx` (the map).

## Model

- `ScenarioComponent`: `id`, `kind`, `name`, card center `x`/`y` in map pixels. Kinds: `start`, `finish` (waypoints), `node_event`, `passage_event`, `passage_condition`. The card look (type label, accent color) comes from `SCENARIO_KIND_UI`; more kinds are added there and in `SCENARIO_COMPONENT_KINDS`.
- `ScenarioLink`: `id`, `from`, `to`. A directed link: the player can get from `from` to `to` in the maze. Drawn as an arrow from the border of one card to the border of the other. A self link, a link to an unknown component and a repeated one (same direction) are ignored; the opposite direction is a separate link. Undirected links are planned, not supported.
- A map always holds at least one start and one finish: the last of each cannot be removed (`canRemoveComponent`). A new project has one of each.
- Removing a component removes its links. Ids come from counters (`nextComponentNumber`, `nextLinkNumber`) that are saved, so ids of removed items are never reused; on load a counter is raised above the highest saved id so a hand-edited file cannot make a new id collide.

## UI

- The Scenario map card sits above Preset connections in the features panel. Its toolset is laid out and styled as the preset editor's: `ToolIconButton`s with a tooltip (title, description, hotkey keycaps). A component tool stays picked and places one component per click on the empty map (at the pointer); the link tool links two clicked components. Clicking the picked tool again drops it. Escape drops the picked tool (`claimEscape`, transient priority); the tool does not outlive the card. Hotkeys (`scenarioShortcuts.ts`): S start, F finish, N node event, P passage event, C passage condition, L link; the key picks the tool or drops it when picked.
- The tool buttons show glyphs drawn from the maze render style like the preset editor's (`toolGlyphs.ts`, keys `scenario_*`, shown by `ToolGlyph`): the start and finish markers without the floor-colored gap ring; a node event is an asterisk (six rays from the center) in a cell square; a passage event is the asterisk across a wall; a passage condition is a lock across a wall (the wall is cut under the sign). The link tool (`scenario_link`) is a diagonal line with a filled triangular head, as a link is drawn on the map, in the stroke style of the other tools. The node event square and the signs are smaller than the preset tools' so they keep clear of the button border.
- The **Snap** switch at the bottom of the card (off by default, transient): while on, dragging a card snaps its left or right border to the left or right border of another card, and its top or bottom border to another's top or bottom, each axis on its own, within `SCENARIO_SNAP_THRESHOLD` px. It also snaps to equal margins (the gaps to the neighbors on both sides become equal) and to an existing gap (the gap to a neighbor becomes equal to a gap between two other cards). A gap counts between two cards of one row (they overlap on the other axis, nothing of that row stands between). Dashed guides show what the card snapped to: one line per aligned coordinate, spanning every card on it, a dimension (two extension lines and a double arrow) over each equal gap (`snapCard`). A cancelled pointer drag clears the guides.
- New components are named by type and number ("Start 2", "Passage event 1"): the smallest number no component of the map carries yet (`indexedComponentName`). The default map holds "Start 1" and "Finish 1" with a link from the start to the finish.
- A card shows the name on the first line and the type below it in the same font in a muted color. A start or finish card draws the maze marker (`scenario_start` / `scenario_finish` glyph) before the text; the other kinds have no marker yet.
- Each card has an edit (rename in place via `useInlineRename`; an empty name is reverted with a hint) and a delete button (`EditIconButton`, `DeleteIconButton`) in its top right corner. Delete is disabled for the last start and the last finish. Double click does not rename.
- Dragging a card moves it; with the link tool picked, dragging does not move. A selected link shows a delete button at its midpoint; Delete / Backspace removes the selection too.
- The picked tool, the selection and the pending link source are transient UI (`scenarioTransientUi`), reset on project load.
- The floor switcher is hidden while the card is open; the maze canvas, hover panel and renderer hint are hidden like for Quality control.

## Variables (GitHub issue #1162)

- `ScenarioVariable`: `id` (a number from the counter `nextVariableId`, the id the core knows it by; never reused), `name`, `initial` (any integer, negative too) and `icon` (a `ScenarioPictogram`, the renderer's set). A component keeps the variables it uses in the optional `variableIds`; linking components to variables is done in the component side panels (not built yet), so no UI sets it today.
- The card's **Variables** button opens the side panel `scenario-variables` (`ScenarioVariablesPanel`): one `ListCell` per variable and an "Add" button. Cell rows: icon (if any), name, flat edit and trash buttons; the initial value; "Used by N (a / b / c)", where a, b, c are the node events, passage events and passage restrictions (`passage_condition`) using it, the parentheses carry a tooltip naming each number (`variableUsage`).
- Trash asks for a confirmation that shows the number of components using the variable and deletes them with it (`withVariableRemoved`; their links go too).
- Edit panel `scenario-variable-edit`: name, initial value (`NumberInput`, integer) and icon (`SelectRow` over `pictogramOptions()`, the renderer pictogram list). It works on a draft (`scenarioVariableDraft`): "Apply" commits it, any other close discards it (asking first when something changed). An empty or a taken name is refused: a `FieldHint` shows the reason and Apply stays disabled (`variableNameProblem`). Adding a variable creates it with the free default name "Variable N" and opens this panel at once.
- The name is web only: the core gets ids and initial values. The rendering settings call the variable by its name (the "Overrides" blocks and their picker dialog, `scenario-node-events.md`).
- The icon reaches the renderer through the override system: applying a variable's changed icon sets the variable's `pictogram` override (`variableOverrides`), "none" removes it. After that it is an ordinary override, editable and removable in the rendering settings; an unchanged icon never touches it.
- The usage tooltip lists the total first, then the node events, passage events and passage restrictions.
- Picking a cell (`scenarioSelectedVariable`, transient) gives the cards of the components that use it a yellow (`ui.text.warning`) border; picking it again or closing the list clears it. One variable at a time.
- Warning: a variable no component uses gets the shared `WarningIcon` after its name (`titleAddon`, like the preset cells); its tooltip says components may be added later in post-edit and the variable is sent anyway. It blocks nothing.
- Generation: `buildDefinedScenario` sends `{ variables: [{ id, initial }] }` as `GenerateConfig.scenario`, unused variables included. While the map defines none, the old test set of `scenario-node-events.md` is sent instead; with defined variables the test node events and test passage events are not (they name the test variables 0 and 1).

## Persistence

Optional `scenarioMap` section of the project file (`ProjectFileScenarioMap`, `validateScenarioMap`; named apart from the maze's `scenario`, the scenario variables of the core, see `scenario-node-events.md`): the whole map including card positions. A file without it loads the default map, so `CURRENT_VERSION` is unchanged. `variables`, `nextVariableId` and a component's `variableIds` are optional in a file saved before issue #1162 (no variables); a use of an undefined variable is dropped, an unknown icon becomes `none`, the counter is raised above the highest saved id. Validation rejects a map without a start or a finish, duplicate ids, an unknown kind and a link to an unknown component.

## Out of scope

Link semantics, type-specific card contents, settings, binding of the map to maze nodes and passages.
