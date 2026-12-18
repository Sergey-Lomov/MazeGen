# Project file (save / load)

The web client saves and loads the whole editor state as a single project file. Code lives in
`maze-web/src/store/projectExport/` (`types.ts`, `serialize.ts`, `validate*.ts`); the UI entry points
are the Save / Load buttons in the `FeaturesPanel` footer (`maze-web/src/components/FeaturesPanel.tsx`).

## Format and extension

Nested quality strategies persist their own `collapsed` UI state. A missing flag in an older file
defaults to collapsed, matching newly created nested strategies.

- Content: pretty-printed JSON of `ProjectFile` (`types.ts`), versioned by `CURRENT_VERSION`.
  Version bumps are breaking — no migration of older versions.
- Extension: `PROJECT_FILE_EXTENSION = ".maze"` (`types.ts`). The content is still plain JSON; the
  dedicated extension only separates project files from other JSON the app produces (e.g. the debug
  call config `maze-debug-call-<seed>.json`, which stays `.json`).

## Save

Every save flow opens the shared filename dialog with its generated timestamped base name selected, so the user can confirm immediately or replace it. Project saves default to `maze-project-DDHHmmss.maze`, visual styles to `maze-style-DDHHmmss.mazestyle`, and quality rules to `maze-quality-DDHHmmss.mazequality`. The timestamp is the local day of month, hour, minute, and second. The extension is displayed separately, cannot be edited, and Save is disabled for a blank base name.

GitHub issue #1077. The dialog prefills the base name last confirmed for the same kind (project, style, quality, PNG export) instead of a fresh timestamp; it is kept in `localStorage` (`maze:lastFileBaseName:<kind>`) and falls back to the generated name when absent or storage is unavailable. The debug-config export does not remember.

GitHub issue #1077, save in place (`store/projectExport/fileSave.ts`). Where the browser has `showSaveFilePicker`, the dialogs of the three JSON kinds (project, style, quality) show two buttons: **Save** writes to a user-chosen file and **Download** keeps the download flow above. PNG export stays download-only. Save keeps the `FileSystemFileHandle` of each kind for the session. While the confirmed name equals that file's name it rewrites the file without any picker; any other name opens the native picker, which asks before replacing an existing file, and the chosen file becomes the new target. The dialog is prefilled with the target file's base name. Writing goes through a writable stream the browser commits only on `close`, so a failure midway leaves the old file intact. A failure (permission revoked, file moved or deleted) aborts the stream, forgets the handle and raises an `error` toast (`file_save.failed`, source `file_save`); the next Save asks for a file again. Cancelling the picker is silent. Without `showSaveFilePicker` (Firefox, Safari) the dialog keeps a single Save button that downloads. The handle is not persisted across reloads, and opening a project via the Load button does not set a target. There is no unsaved-changes indicator in the app, so none is reset. An overwrite confirmation is not possible: the download flow (`<a download>`) cannot see whether a file with that name exists, and the browser decides what to do with a duplicate.

The debug-config export in the footer uses the same dialog, defaulting to `maze-debug-call-<seed>-DDHHmmss.json`.

`downloadProjectFile(state)` (`serialize.ts`): `serializeProject(state)` → `downloadJsonFile` (shared
with the visual preset): JSON → `Blob` → `ObjectURL` → temporary `<a download="maze-project.maze">` →
click → revoke. The `imageExport` section is built by `serializeImageExport(state)`, also shared with
the visual preset.

The `Blob` MIME type is `application/octet-stream`, not `application/json`: with a JSON MIME type
some browsers (Safari, mobile) append `.json` to the download name, and the resulting
`maze-project.maze.json` would be hidden by the load dialog's extension filter.

## Load

A hidden `<input type="file">` whose `accept` comes from `projectFileAccept(navigator)` (`types.ts`):
`.maze` everywhere except iOS/iPadOS, where it is omitted. iOS pickers map `accept` to system file
types (UTIs) and `.maze` has none, so a filter could grey out every file; iPadOS is detected via
`platform === "MacIntel"` with touch points, since it reports a desktop Mac user agent. On iOS any
file can therefore be picked; a non-project file fails at `JSON.parse`/validation like any other bad
file.

Legacy project files saved as `.json` are not offered by the filtered picker; renaming such a file to
`.maze` makes it loadable again, since the content format is unchanged.

The selected file is read as text and `JSON.parse`d by `readJsonFile` (`components/jsonFile.ts`,
shared with the style load dialog), validated by `parseAndValidate` (recovering
missing/malformed optional sections to defaults), and applied via `loadProject`. `tessellation.kind`
is required and must be one of `square`, `hex`, `triangle`, or `cairo`; an unknown or invalid value
rejects the file instead of falling back to `square`. Failures are
`error` toasts (`Specs/notifications.md` in `maze-web`) under source `project_load`: I/O error
(`file_load.read_failed`), invalid JSON (`file_load.invalid_json`), a file of another kind
(`project.load_error_quality_preset` / `project.load_error_visual_preset`) or a validation error
(`project.load_error`, validator message in the toast details). Validation runs before
`loadProject`, so a rejected file changes no state.

GitHub issue #967. `loadProject` first waits for the strategy registry: unless `registryLoaded` is
already true it awaits `loadRegistry()`, which joins a load in flight or retries a failed one. Without
this, a file applied before the startup load finished would be interpreted without `availableStrategies`,
and the first registry load would then replace the loaded rules with the defaults. If the registry still
is not loaded, the file is refused before any state change with an `error` toast
(`project.load_error_engine_not_loaded`, source `project_load`) telling the user the engine is not
loaded and to reload the page and try again. The style and quality preset loads follow the
same rules under sources `visual_preset_load` / `quality_preset_load`.

GitHub issue #946. Loading ends every UI mode, pending placement, prompt, hover and open panel of the
previous session before the saved project's own UI state is restored. The reset is not a list inside
`loadProject`: each store slice declares its own resting values next to its state (`<slice>TransientUi`
in `tessellationSlice`, `floorFieldSlice`, `generationSlice`, `analyticsOverlaySlice`,
`presetConnectionsSlice`, `postEditSlice`, `imageExportSlice`; the topology editor's `initialTopologyState`),
spread into that slice's initial state, and `store/transientUiState.ts` (`TRANSIENT_UI_STATE`) only composes
them. A new mode is added in its slice and is reset on load without touching `loadProject`.
`transientUiState.test.ts` fails on a store state key that is neither in the registry nor listed in the
test's `NOT_TRANSIENT` groups with its reason (restored from the file, rebuilt by regeneration, app-wide,
owned by a controller), so a new key cannot be forgotten. A load test dirties every registered key and asserts each returns to its resting value.

GitHub issue #932. Load runs generation only when the file's `dirtyFlags` say a generation existed at
save time (`hasGeneration`: `maze` or `postEdit`). Otherwise the project stays ungenerated
(`generationStatus: "idle"`, no maze, no post-edit replay); the saved dirty flags and open card are
still restored. A file without a `dirtyFlags` section predates the flags and always regenerated, so
`validate.ts` defaults its `maze` flag to `true`; a present section with a missing `maze` key
defaults to `false`.

During a successful project load, feature maze canvases remain hidden while the saved post-edit
command log is replayed and its analytics snapshot is recomputed. The saved feature card is opened
only after that work completes, so the first visible maze frame includes the restored post-edit
result rather than briefly exposing the regenerated baseline.

## Topology (`floorTopology`)

GitHub issue #836. Optional section `floorTopology?: Record<floorId, WireTopology>` (`types.ts`); a
floor without folds has no entry, and a file saved before this section loads with no topology, so
`CURRENT_VERSION` is unchanged. The wire shape and fingerprint are specified in `Specs/topology.md`,
"Wire form". The store keeps it as `floorTopology` (`FloorsState`), sends it as the `topology` key of
the generate and compute-analytics configs, and clears it when the tessellation kind or params
change (a topology is authored for one config) and when its floor is removed. A field edit keeps it: fold
activity is recomputed (GitHub issue #839, `Specs/topology.md`, "Web authoring").

On load `validate.ts` computes the fingerprint of the file's `tessellation` and calls
`validateWireTopology` (`store/topologyWire.ts`) for every entry of a floor present in `floors`
(entries of unknown floors are dropped). A fingerprint mismatch rejects the file with
`floorTopology.<floorId>: topology was authored for tessellation `…`, current is `…``; so do
structural violations (face glued to itself or in two folds, a fold in no or several groups, unknown
group or fold references, malformed ends), each naming the fold or group. Cell validity and face
ranges need the tessellation and are checked by core when the topology is installed on a floor.

## Creases (`floorCreases`)

GitHub issue #898. Optional section `floorCreases?: Record<floorId, Crease[]>` (`types.ts`): the floor's
topological crease lines, each `{ id, a: [x, y], b: [x, y] }` in core world units
(`Specs/topology.md`, "Creases"). A floor without creases has no entry, and a file saved before this
section loads with none, so `CURRENT_VERSION` is unchanged. Not tied to the tessellation fingerprint:
a crease refers to no cell. On load `validateCreases` rejects a non-array entry, a non-integer or
duplicate `id`, a non-numeric end and equal ends, naming the path; entries of unknown floors are dropped.
The store keeps it as `floorCreases` and clears it with the topology when the tessellation kind or
params change.

## Compositions (`compositions`)

GitHub issue #1099. Required section `compositions: ProjectFileCompositions` (`types.ts`), specified in `Specs/composition.md`. Its introduction bumped `CURRENT_VERSION` to 7 and `rotation` on every element (GitHub issue #1127) to 8; a file of an older version fails with the usual `No migration for version <v>` error, and a version 8 file without the section, or an element without a numeric `rotation`, is rejected. A project always has at least one composition. The optional `autoCompositions` (GitHub issue #1106) stores the auto compositions switch; a file without it reads as on when its compositions already are one whole-floor composition per floor, else off, and a non-boolean value is rejected. Reading policy: what refers to the maze or defines the file's structure (floor and area references, ids, element types) is read strictly and a bad value rejects the file; presentation (render settings, the look of a text element) is read leniently, a bad or missing value taking its default.

The paper layout switches (GitHub issue #1128) are the optional `ui.showPaperLayout` (the field editor's; a missing or non-boolean value reads as off) and `ui.showCompositionPaperLayout` (the Compositions card's; reads as on). `pngExportSettings.print` has the optional `anchorChosen` (reads as false) and the anchor `origin`. The paper, orientation, margins and cell size it draws are the print settings in `pngExportSettings.print`, saved as before; none of it belongs to a composition.

## Zones (`zones`)

GitHub issue #1048. Optional section `zones?: ProjectFileZones` (`types.ts`): `zones` (id, name, kind, cells as
`[floor, x, y]`), `nextZoneId`, `groups` (`ZoneGroup`: id, name, `zoneIds`), `nextGroupId` and `colorOverrides`
(explicit colours by zone id). Written only when the project has a zone or a group; a file saved before this
section loads with no zones and no groups, so `CURRENT_VERSION` is unchanged. Everything else of the zones
state (toggles, hidden zones, panels, drafts, hover) is transient and reset on load.

Generation parameter overrides (GitHub issue #1038, `Specs/generation.md`) are saved in the same section as
`generationOverrides` (`ZoneOverride`: id, `zoneIds`, `groupIds`, `params` keyed by wire parameter name) and
`nextOverrideId`, and the section is written when any override exists. Both are optional on load (absent: no
overrides). `validateZones` rejects an unknown parameter key and a duplicate override id, and drops zone and group
ids that name nothing (automatic ids are kept).

Quality rule zone scopes (GitHub issue #1039, `Specs/quality-feature.md`) are saved with the rule as
`quality.rules[].zoneScope` (one zone or group by `kind` and `id`, a group with `mode` `union` or `iteration`), written
only when set; absent loads as the whole map, a missing group `mode` as `union`. They are not part of a quality preset.

On load `validateZones` (`validateZones.ts`) checks the structure only and rejects, naming the path, a bad cell,
kind or id and a duplicate zone or group id. Cells of floors or points no longer in the field are kept and dropped
at use (`filterZonesToField`), so they never break loading. Group members naming no zone and colour overrides of
unknown zones are dropped; empty groups and empty zones stay. Automatic groups (GitHub issue #1037, ids in the auto
range) are computed, never saved: a section of only them is not written, and one found in a file is dropped. A counter never loads at or below an existing id, so
ids stay unique and an id of a deleted zone is still not reused.

## Visual preset (style file)

GitHub issue #750. A standalone file with only the visual configuration, so a tuned style can be
reused in another project without copying generation settings or maze content. Code:
`maze-web/src/store/projectExport/visualPreset.ts` (save/parse) and the `loadVisualPreset` action
(`imageExportSlice.ts`); UI: save/load icon buttons in the expanded Image Export card's top-right
corner (`ImageExportFeature.tsx`).

- Content: JSON `VisualPresetFile` (`types.ts`) — `kind: "maze-visual-preset"`,
  `version: VISUAL_PRESET_VERSION`, and `imageExport`: the project file's `imageExport` section
  without the per-section expanded/collapsed UI state. It includes both renderers' settings, PNG
  export settings, the active render mode, `showColorWarnings`, `linkIconVisibility`,
  `floorLabelModeChosen` and the parameter links (`vectorByWallsLinks` / `vectorByCorridorsLinks`,
  same "`null` = current defaults" convention), so linked values keep propagating after load.
- Extension: `VISUAL_PRESET_FILE_EXTENSION = ".mazestyle"`, with the same iOS/iPadOS `accept`
  exception as project files (`visualPresetFileAccept`) and the same neutral download MIME type.
- Maze-bound data is not saved: `floorLabel.positionsByFloorId` (keyed by floor id) and
  `teleportGroupOverrides` (keyed by teleport group). Loading keeps the target project's values.
- Load replaces only the visual configuration and its links; generation settings, field, presets,
  post-edit and maze data stay untouched. A preset with no active render mode (saved before one was
  picked) keeps the project's current mode. If the loaded preset's floor-label mode was never chosen,
  one is picked for the current floors (same as the first Image Export open).
- Older/newer-minor presets: every missing or malformed field falls back to its default through the
  same lenient validators as the project file's `imageExport`; unknown fields are ignored. A
  preset whose `version` is newer than supported is rejected.
- File kind mix-up: a project file has no `kind`. `parseAndValidate` rejects a file with the preset
  `kind` (or the quality preset `kind`, see below), and `parseVisualPreset` rejects a file that looks like a project (no `kind`, has
  `generation` and `tessellation`), both with `FileKindMismatchError`, which the UI maps to a
  dedicated message (`project.load_error_visual_preset` /
  `image_export.visual_preset.load_error_project_file`). Other JSON without the preset `kind`
  fails with a generic error.

## Quality preset (rules file)

GitHub issue #751. A standalone file with only the quality control settings, so a tuned rule set
can be reused in another project or shared without copying the whole project. Code:
`maze-web/src/store/projectExport/qualityPreset.ts` (save/parse/unknown-id filter) and the
`loadQualityPreset` action (`generationSlice.ts`); UI: save/load icon buttons in the expanded
Quality card's top-right corner (`QualityFeature.tsx`).

- Content: JSON `QualityPresetFile` (`types.ts`) — `kind: "maze-quality-preset"`,
  `version: QUALITY_PRESET_VERSION`, and `quality`: exactly the project file's `quality` section
  (`ProjectFileQuality` — rules, stages, `repairMaxIterations`,
  `repairTimeBudgetSecs`), built by the shared `serializeQuality(state)` and validated by the shared
  `validateQuality` (`validateSections.ts`).
- Extension: `QUALITY_PRESET_FILE_EXTENSION = ".mazequality"`, with the same iOS/iPadOS `accept`
  exception as project files (`qualityPresetFileAccept`) and the same neutral download MIME type.
- Zone scopes of rules (`zoneScope`, GitHub issue #1039) are left out on save and stripped on load: zone ids belong to
  the project the preset is applied to.
- Load replaces the whole quality configuration (rules, stages, strategy params, repair limits);
  maze content, generation parameters, visual style and every other setting stay untouched.
  `nextLocalCheckId` is recomputed (`rulesFromFile`, shared with `loadProject`).
- Older presets: keys added after a preset was saved fall back to their defaults, the same way as
  in an old project file's `quality` section; unknown keys are ignored. A preset whose `version` is
  newer than supported is rejected.
- Malformed presets (invalid JSON, wrong shape, inconsistent stages, duplicate rule or stage ids)
  are rejected as a whole; `prepareQualityPresetLoad` fully parses and filters the file before
  `loadQualityPreset` runs, so nothing is applied partially. Duplicate rule/stage ids are rejected
  by the shared `validateQuality`, so project files get the same check.
- Unknown ids (removed or renamed since the preset was saved, or added in a newer build) are
  skipped by `dropUnknownQualityIds` against the loaded registry, and the UI lists the skipped ids
  in a notice (`quality.preset.skipped_ids`):
  - an unknown check is removed from its rule, and a rule left without checks by that removal is
    dropped and scrubbed from its stage (a rule saved with no checks stays);
  - a rule whose issue kind no check or strategy handles is dropped;
  - an unknown top-level strategy becomes "no fix";
  - a nested strategy entry with an unknown strategy, or in a slot its parent strategy doesn't
    declare (listed as `<parent strategy id>.<slot id>`), is removed with its own nested chain;
  - strategy params of an unknown top-level strategy are dropped with that rule assignment.

  Before the registry is loaded no filtering is done.
- File kind mix-up: `parseQualityPreset` rejects a visual preset (by `kind`) and a project file (no
  `kind`, has `generation` and `tessellation`) with `FileKindMismatchError`; `parseAndValidate` and
  `parseVisualPreset` reject a quality preset the same way. Each load dialog maps the error's
  `found` kind to a dedicated message.
