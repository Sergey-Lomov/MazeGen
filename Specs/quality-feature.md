# Quality Feature

The Quality feature manages active checks, their **rules** (the unit a fix strategy attaches to), and fix strategies. When opened, it replaces the canvas with a full-screen two-column UI plus a detail panel (`QualityCanvas`). When closed, the Pixi canvas is restored.

## Feature Card Status

| Condition | Status |
|-----------|--------|
| 0 active checks | `warning` (yellow) |
| ≥1 active checks, ≥1 problematic rule (see "Rule problems") | `warning` (yellow), comment `status.quality_problems` |
| ≥1 active checks | `set` (green) |

Subtitle: `"N check(s) active"`.

The card body (`QualityFeature` component) shows `status.no_checks` when no check is active, otherwise the `quality.open_to_configure` hint while the panel is **closed** (no hint while it is open). Below that it always shows the repair limits (max iterations, time budget — each a switch plus a number input), then a divider, then "Save rules" / "Load rules" buttons that save and load the whole quality configuration as a standalone rules file (GitHub issue #751 — see `Specs/project-file.md`'s "Quality preset" section). Unknown ids skipped on load are listed in an `AlertModal`. Repair-limit drafts commit on blur/Enter; max iterations rounds to an integer and clamps to 1, while time budget clamps to 0.1. Each correction gets a field-anchored hint (GitHub issue #770), even when the corrected value equals the stored value.

`QualityDetailPanel` shows the `quality.select_to_view` hint both for no selection and for a selection that no longer resolves (e.g. after a rules load replaced every rule).

## Canvas lifecycle

`qualityOpen` is derived in `App.tsx` as `openCard === "quality"`, not its own store field — opening Quality means calling `setOpenCard("quality")` (the same action every feature card uses to become the active card). `App.tsx` hides the Pixi canvas (`display: none`) and renders `<QualityCanvas />` in its place when `qualityOpen` is true. `MazeScene` subscribes to `qualityOpen` and suspends its `RenderScheduler` while it is open (no renders at all, including Pixi's own resize renders); on close the scheduler resumes with one render that draws everything changed meanwhile. See `Specs/canvas-rendering.md`.

## What a rule is

A **rule** (`QcRuleState` in the store) is a user-defined, non-empty-or-empty set of active checks that share one `IssueKind` and one fix strategy. Rules are the feature's central concept — `Issue`/`IssueKind` are internal QC plumbing and never surfaced as their own selectable entity (see `quality_control.md`'s "IssueKind is a semantic category, not a producer id" rule and "`Issue` is an internal-only QC artifact").

Unlike the older one-strategy-per-kind design, **two checks producing the same `IssueKind` no longer have to share a strategy** — each can live in its own rule with its own strategy (e.g. `min_loop_length` repaired by `invalid_loop_random`, `max_loop_length` repaired by `invalid_loop_scored`, both `INVALID_LOOP`). Splitting or merging checks into rules is an explicit user action (see "Rule actions" below), not automatic deduplication by kind.

```typescript
interface CheckInstance {
  localId: number;               // unique only within this rule's `checks`, not globally
  typeId: string;                // check type id (CheckDescriptor.id)
  params: Record<string, string>; // this instance's own param overrides
  disabled: boolean;             // per-check toggle, see below
}

interface QcRuleState {
  id: string;            // opaque, client-generated (rule_${counter}); not derived from `checks`
  name: string | null;   // user-facing custom name; null means resolve the issue kind's current-locale label
  kind: string;          // IssueKind shared by all member checks, captured at creation time
  checks: CheckInstance[]; // member check instances — can be empty (see below)
  nextLocalCheckId: number; // monotonic per-rule counter minting new CheckInstance.localId — never reused
  strategyId: string | null;
  strategyParams: Record<string, string>; // top-level strategy overrides for this rule only
  disabled: boolean;     // strategy-only toggle, see below
  ruleDisabled: boolean; // whole-rule toggle, see below
  collapsed: boolean;    // UI-only card collapse state, see below
}
```

A check only ever exists inside exactly one rule's `checks` — there is no separate flat "active
checks" list or global per-check-type params dict (the old `selectedChecks: string[]` and
`checkParams: Record<typeId, Record<paramId, string>>` were removed; see GitHub issue #60).
Wherever the old flat "which check types are active" list is needed, it's derived inline as
`rules.flatMap(r => r.checks)` (UI filters, analytics, `buildGenerateConfig`), not cached as its
own field.

All check types may have multiple independent instances across rules and stages.

- `kind` is captured once at rule creation and kept on the rule itself (not derived from `checks[0]`) so it survives `checks` becoming empty.
- `strategyParams` belongs to the rule, not the strategy id: two rules using the same strategy may configure independent values.
- A rule's `checks` **can become empty** — e.g. after removing its last member via the check row's own `✖` (not via `removeCheckFromRule`, which moves the check elsewhere instead of leaving it homeless). An empty rule is not auto-dropped: it stays as a card with `strategyId`/`kind` intact so the user can repopulate it via the rule's own `+ Add check`.
- The card title shows `"{name} ({kind label})"` — `kind label` (`resolveIssueLabel(kind)`) is the rule's fixed, non-renamable, translatable title carrying the semantic context (e.g. "Teleport validation"); `name` is the free-text, user-editable label, and is `null` for an un-renamed rule, in which case the view model resolves it to the current-locale `kind label`. Shown unconditionally (not only for an empty rule) so a check's own label is never seen without its owning rule's context — the audit basis check labels below were trimmed against (GitHub issue #176) — except the `(kind label)` suffix is omitted when it's identical to `name` (the common un-renamed case), to avoid a literal `"Endpoint presence (Endpoint presence)"`-style duplication.
- `disabled` (strategy-only toggle) vs `ruleDisabled` (whole-rule toggle) are independent: `disabled` skips the fix but the rule's checks still run (QC still reports the issue, just unfixed); `ruleDisabled` excludes the rule's checks from generation entirely, as if never selected.
A disabled check remains a normal check instance and may be added again like any other check.
- `nextLocalCheckId` starts at the rule's initial check count, increments on every check added to this rule, and never resets or reuses a previously-issued `localId` even after that check is removed — addressing a check is always the pair `(ruleId, localId)`, never a bare `localId` searched across all rules. Not serialized to project files (see "Project file persistence" below) — recomputed on load as `max(checks.map(c => c.localId)) + 1` (or `0` if `checks` is empty).
- `collapsed` (GitHub issue #320) — UI-only card collapse state, toggled via `toggleRuleCollapsed`. When `true`, `RulesColumn` hides the whole card body (checks list, `RuleParamsSection`, and `RuleStrategyPanel`), showing only the title row. Purely cosmetic — has no effect on `GenerateConfig` or any other generation-facing behavior, unlike `disabled`/`ruleDisabled` above. Still serialized to project files (see "Project file persistence" below) since it's part of the rule's own persisted UI state, defaulting to `false` for files saved before it existed.

## What a stage is

See GitHub issue #65. A **stage** (`RepairStageState` in the store) is a named, ordered group of rule ids — repair dispatches one stage at a time, in `state.stages` array order, so a rule needing another rule's fix as a precondition can be placed in a later stage than the rule providing it (see `Specs/repair.md`'s "Stages" section for the core-side dispatch semantics). Rule membership lives on the stage (`ruleIds`), not as a field on `QcRuleState` — a rule doesn't know which stage it belongs to; the store answers that by scanning `state.stages` for the rule's id.

```typescript
interface RepairStageState {
  id: string;       // opaque, client-generated (stage_${uuid})
  name: string;      // user-facing; the very first stage defaults to "Waypoints"
                      // (quality.default_stage_name), later stages to "Stage N" at creation time — editable
  ruleIds: string[]; // order = dispatch order within this stage AND UI/serialization order
  disabled: boolean; // whole-stage toggle — see below
  collapsed: boolean; // UI-only section collapse state — see below
}
```

- **No minimum stage count.** `state.stages` can become empty (e.g. after removing every stage) — there is no "at least one stage" invariant. A rule-creating action needing a stage to put its new rule in (`addCheck`'s singleton path, `createRule`, `removeCheckFromRule`'s new-singleton path) creates a fresh one on demand if `state.stages` is currently empty; otherwise it appends to the *last* stage (or a caller-specified target stage — see `createRule`'s `targetStageId` below) — the user reorganizes stages manually afterward.
- A rule can be in **at most one** stage's `ruleIds` at a time — `moveRule` (below) is the only action that relocates a rule between stages; every other rule-removing action (`removeRule`) scrubs the id from whichever stage held it.
- A stage's `ruleIds` **can be empty** (e.g. `addStage()`, or after `moveRule` moves its last rule out) — this is a normal, permanent state, not auto-cleaned-up. `RulesColumn` renders an empty stage as a visible section with a hint (`status.stage_empty`) rather than hiding it, since it's still a valid drop target for `moveRule`.
- **`disabled`** — a whole-stage toggle, independent of any member rule's own `ruleDisabled`. A `disabled` stage is omitted entirely from `GenerateConfig.stages` (not sent with an empty `rules: []`), as if the stage didn't exist for this run — see `toggleStageDisabled` and "Generate pipeline" below.
- `GenerateConfig.stages` (see `quality_control.md`'s `StageConfig`) is built from `state.stages` by `buildGenerateConfig` — `ruleDisabled` filtering happens per-stage there, before any config crosses the wasm boundary (see "Generate pipeline" below), not by sending a disabled rule through as `strategy: null`.
- **`collapsed`** (GitHub issue #320) — UI-only section collapse state, toggled via `toggleStageCollapsed`. When `true`, `RulesColumn` hides the stage's entire `stageCards` block (every member rule card), showing only the stage header/toolbar. Independent of `disabled` and purely cosmetic — no effect on `GenerateConfig`. Both this and rule-level `collapsed` (see "What a rule is" above) share one small `CollapseButton` component (`maze-web/src/components/CollapseButton.tsx`) for the chevron toggle itself, since the two sites are otherwise identical (chevron + collapse/expand title + onToggle). Still serialized to project files, defaulting to `false` for files saved before it existed.

## QualityCanvas layout

Two columns + detail panel, full height, flex row:

```
[ Rules flex ] | [ Detail ~28% ]
```

Divider: `1px solid colors.borderMid`. Background: `colors.bgApp`.

There is no separate "Checks" column — each rule card shows its own member checks inline (left half) next to its strategy (right half), so a check is always seen in the context of the rule it belongs to.

### Rules column (`RulesColumn`)

One card per rule (`slots: StrategySlotVM[]`, one entry per rule in the store, not deduplicated by kind). Each card is split left/right:

- **Left half — checks list** (`RuleCheckRow`, one per member check instance): label, a `Switch` toggle bound to `CheckInstance.disabled` (see "What a rule is" above — dims the row and its params, and disables their controls, while off), params shown always-expanded directly under the row (mirrors the strategy half's param layout — see below), `✖` remove button (calls `removeCheck(ruleId, localId)`, which deletes this `CheckInstance` from the rule's `checks`). Below the member checks: a `+ Add check` row — opens `AddCheckToRuleDialog` listing this rule's `kind`'s check descriptors via `RulesColumn.candidatesFor` (see "AddCheckToRuleDialog" below for which types are offered); if `candidatesFor` returns empty, the row is disabled (`aria-disabled`, dimmed, click ignored) and wrapped in a `Tooltip` with `quality.no_checks_for_kind` (GitHub issue #772) — there is no modal.
- **Right half — strategy panel** (`RuleStrategyPanel`): strategy label (or `strategy.no_fix.label` if `strategyId` is null), a `WarningIcon` (⚠, shared component) next to the label when `strategy.experimental` is true, its params shown always-expanded underneath (same layout as the checks side), a `Switch` toggle (visible only when a strategy is set) bound to `disabled`, and a `✎` edit button opening `StrategySelectDialog`.
- **Card title row**: rule name (or inline rename input), a `Switch` bound to `ruleDisabled`, `✎` rename button, `✖` remove button (opens a `ConfirmModal` before calling `removeRule`, since it deletes member checks too).

Split rather than stacked so disabling/configuring the fix reads as independent from the checks — the checks still run regardless of whether their rule's fix is enabled.

Below all rule cards: a single `Add new rule` button (no `+` prefix) — opens a three-step flow: `IssueSelectDialog` (pick an issue kind) → `CheckSelectDialog` filtered to that kind (multiselect via per-row checkboxes) → `NewRuleStrategyDialog` (pick a fix strategy, skipped when no strategy handles the kind). Nothing commits to the store until the flow finishes — see `createRule` below. This always creates one **new** rule (never merges into an existing rule — that's `AddCheckToRuleDialog`'s job instead).

Empty state (no rules at all): hint text `status.no_checks`.

### Inline param editing

Both `RuleCheckRow` and `RuleStrategyPanel` run their own `useParamEditor` instance (debounced commit, ~300ms) and must flush it (`flushRef.current()`) before any action that could discard the maze state's column-of-truth or unmount the row — selecting a different row/rule in the detail panel, removing the check, toggling the strategy's disabled switch, or opening the edit dialog. `QualityCanvas`'s own `flushRef` (see "ViewModel" below) only covers `QualityDetailPanel`'s editor; the inline editors flush themselves locally at their own action sites, not through that shared ref.

### Detail panel

Shows details for the current selection:

| Selection | Content |
|-----------|---------|
| None | Empty hint `quality.select_to_view` |
| Check | Label, description, param fields (via `useParamEditor`, through `ParamizedDetail`) |
| Strategy | Label, description, param fields (via `useParamEditor`, through `ParamizedDetail`) |
| `"no_fix"` ("logging") | Static label/description for `strategy.no_fix` — no param fields, since there's no strategy instance to configure |
| Param | Label + description only, read-only, no value control — see "Per-param selection" below |

`QualitySelection` (the union type driving this):

```typescript
type ParamOwner =
  | { kind: "check"; checkId: string }
  | { kind: "strategy"; ruleId: string }
  | { kind: "nested_strategy"; ruleId: string; path: PathSegment[] }
  | { kind: "rule"; ruleId: string };

type QualitySelection =
  | { type: "check"; id: string }
  | { type: "strategy"; ruleId: string; strategyId: string }
  | { type: "logging"; ruleId: string }
  | { type: "nested_strategy"; ruleId: string; path: PathSegment[] }
  | { type: "param"; owner: ParamOwner; paramId: string }
  | null;
```

`nested_strategy` selects one nested-strategy entry, anywhere in the nesting chain under a rule's top-level strategy — see "Nested strategies (UI)" below for `PathSegment` and how the detail panel renders this case (same `ParamizedDetail` machinery as `strategy`, plus that entry's own further-nested slots).

#### Per-param selection (GitHub issue #375, icon removed in #435)

Every param row rendered by `ParamFields` — check params, strategy params, nested-strategy params,
and rule-level params (`RuleParamsSection`) — is itself clickable (only when the caller passes
`onSelectParam`; the detail panel's own `ParamFields` instance never does, since it's already
showing one entity's full description). There is no dedicated per-param info icon (removed in
GitHub issue #435 — a icon on every single param row cluttered the UI); the whole row acts as the
click target, exposed as `role="button"`/`tabIndex={0}` so it's keyboard-reachable (Enter/Space)
without a separate focusable icon. Clicking anywhere in the row (except an actual value control,
which stops propagation the same way row-level selection already does for nested-strategy entries
— see "Nested strategies (UI)" below) calls `onSelectParam(paramId)`, which the caller wraps into
`onSelect({ type: "param", owner, paramId })` with a `ParamOwner` identifying which entity the
param belongs to. `selectedParamId` (also passed to `ParamFields`) highlights the matching row's
background when its id equals the current selection's `paramId` for the same owner.

`QualityDetailPanel`'s `"param"` branch resolves the `ParamDescriptor` for `(owner, paramId)`
against the relevant source — `vm.checks`/`vm.strategySlots` for check/strategy/nested_strategy
owners, `availableRuleParams` (with `resolveParamLabel` for the fallback label) for a `"rule"`
owner — and renders its (possibly `contextId`-resolved) label and description as plain text, no
`ParamizedDetail`/`useParamEditor`/edit control; a param that no longer resolves (its owning entity
was removed or the param id no longer exists) renders an empty panel. For an `enum`/`priority`
param, it additionally renders the same option-explanation list `ParamFields` shows inline in
expanded views (`resolveParamOptionExplanation` per option, skipping options with no explanation)
— this is the one place a compact rule-card param (no `getDescription` passed to its `ParamFields`)
surfaces dropdown option meanings, addressing the issue #435 "dropdown options have no explanation"
gap without duplicating the list into every compact row.

Callers threading `onSelectParam`/`selectedParamId` through to `ParamFields`: `RuleCheckRow`,
`RuleStrategyPanel`, `RuleParamsSection`. `NestedStrategyPanel` does not — its own params sit
inside a block that already selects the *whole* nested-strategy entry on click, so per-param
selection is not wired there. Each caller flushes its own `useParamEditor`'s `flushRef` before
calling `onSelectParam`, same as every other selection-changing action in that row (see "Inline
param editing" above). `RulesColumn`'s `selectionBelongsToRule`/check-removal handler both treat a
`"param"` selection whose owner resolves inside the rule/check being removed as belonging to it,
clearing the selection so it never dangles on a since-removed check or rule.

`QualityCanvas` holds a `flushRef` it passes into `QualityDetailPanel` (via `ParamizedDetail`) and calls before every selection change, so an in-flight debounced edit in the detail panel is never lost when switching selection. This is separate from — and does not cover — the inline editors in `RuleCheckRow`/`RuleStrategyPanel` (see above).

### Nested strategies (UI)

Files: `maze-web/src/components/features/quality/NestedStrategyPanel.tsx`,
`NestedStrategySelectDialog.tsx`. Mirrors `maze-core`'s nested-strategy mechanism (see
`Specs/repair.md`'s "Nested strategies" and "Weighted nested dispatch" sections) — a strategy can
declare `nested_slots: NestedSlotDescriptor[]` (`{ slot_id, kind, min, max }`, `max: null` = no
upper bound), and the UI lets the user fill each slot with one or more nested strategy
assignments.

**Addressing (`PathSegment`)**: a nested-strategy tree position is a `{ slotId: string; index: number }[]`
chain, not a bare `slotId[]` chain — `slotId` alone is not a unique key once a slot's `max` allows
more than one entry (see `weighted_region_merge`'s `merge_target` slot, GitHub issue #90).
`index` is the entry's position among *siblings sharing that `slotId`* specifically
(`entriesForSlot(list, slotId)[index]`, `maze-web/src/store/storeTypes.ts`), not a position in the
whole (possibly mixed-slot) list. `path[0]` resolves against the rule's own top-level strategy's
`nestedStrategies`; `path[1]` resolves against *that* entry's own `nested`, and so on. `NestedSlotVM`/
`NestedStrategyVM` (`useQualityViewModel.ts`) are the view-model side of `NestedSlotDescriptor`/
`NestedStrategyState`, resolved the same way `StrategySlotVM.strategy` resolves `QcRuleState.strategyId`.

**`NestedStrategyPanel`** renders one slot: every currently-filling entry, plus a `+ {label}` add
row when the slot isn't at its `max` capacity yet (hidden once full for the overwhelming majority
of slots, which are capped at 1). Rendered recursively — once from `RuleStrategyPanel` (rule
card) for the top-level strategy's own slots, and again inside `QualityDetailPanel` (detail panel)
for whichever nested entry is currently selected, so the same slot's entries can appear
simultaneously in the card and in the detail panel, kept in sync by the shared store.

Each entry (`NestedStrategyEntryRow`) renders up to three stacked rows:

1. **Weight row** — shown only when the slot allows more than one entry (`max === null ||
   max > 1`); a single-candidate slot has nothing to weigh against, so this row is omitted
   entirely. `"Weight"` label, a text input bound to `param_overrides["weight"]` (defaulting to
   `"1"` when unset), a live-computed `N%` share of this entry's weight among all its slot
   siblings (rounded down; `null`/hidden when the weight row itself is hidden), and a remove
   button. The percent uses the same fallback-to-`1` parsing as `maze-core`'s `resolve_weight`
   (`weighted_region_merge.rs`) — see `resolveWeight` in `NestedStrategyPanel.tsx` — so the
   displayed share always matches what `dispatch_weighted` will actually do at generation time.
   A thin vertical line down the left, starting just below this row, visually ties the weight to
   the rest of this entry's block underneath it.
2. **Strategy row** — `"Merge strategy"` label, the assigned strategy's name, a `WarningIcon` when
   experimental, and a `✎` edit button opening `NestedStrategySelectDialog`. When the weight row
   is hidden (single-candidate slot), the remove button lives here instead.
3. **Params / further-nested slots** — the assigned strategy's own param fields (`ParamFields`),
   and, if it itself declares nested slots, one more `NestedStrategyPanel` per such slot,
   recursively, up to `MAX_NESTED_STRATEGY_DEPTH`.

**Size-threshold slots** (`dispatchKind: "size_threshold"`, `size_threshold_region_merge`, GitHub
issue #91): the weight row is replaced by an *interval row*, and list order (no reordering) defines
consecutive region-size intervals — entry `i` covers `lo..=hi`, where `lo` is the previous entry's
`hi + 1` (1 for the first) and `hi` is the entry's own `param_overrides["max_size"]`. The last
entry has no bound and reads "from {lo} and above"; every other entry shows "from {lo} to"
followed by a `NumberInput` (integer, `min = lo`, committed on blur only, so a cascade never acts
on a half-typed value). Pure interval math lives in `store/sizeThresholdIntervals.ts`
(`resolveIntervals`, `editMaxSize`, `cascadedIndices`): a missing/invalid bound resolves to
`lo + DEFAULT_INTERVAL_SPAN - 1` (5-wide), a bound below `lo` is raised to `lo`, and committing a
bound that pushes later ones below their own `lo` raises those too (each raised entry gets a
`raised_above_previous` hint via `NumberInput`'s `externalReason`). Adding an entry gives the
previous last entry an explicit `max_size = lo + DEFAULT_INTERVAL_SPAN - 1` and makes the new one
the "and above" entry. `maze-core` treats a missing/unparsable `max_size` as unbounded (see
`Specs/repair.md`), so the store keeps every non-last entry's `max_size` explicit: `withExplicitBounds`
/ `withExplicitBoundsInSlots` fill it on project and quality-preset load (`rulesFromFile`, which both go through; skipped while the strategy registry is not loaded), and
`setNestedStrategy` keeps the dispatcher-owned `weight`/`max_size` when it swaps an entry's
strategy.

Hovering or clicking anywhere in rows 2–3 (the strategy row and everything under it, not just the
strategy's name) highlights/selects that entry — `onSelect({ type: "nested_strategy", ruleId,
path })`. Clicks on an actual control inside the params block (`input`/`select`/the `Switch`
wrapper — `ParamFields` stops propagation only on those, not on labels or empty space around
them) do not trigger this selection, so editing a param never re-selects/re-scrolls the detail
panel.

**`NestedStrategySelectDialog`** — same `ItemSelectDialog` shape as `StrategySelectDialog`, minus
the `no_fix` entry (a nested slot always needs an actual strategy). Candidates are strategies
where `handles === slotKind`. Selecting a different strategy than the one already assigned calls
`setNestedStrategy(ruleId, path, selectedId)`, which also resets that entry's `params` to fresh
defaults (see `setNestedStrategy` below) — any params edited for a not-yet-committed candidate in
this dialog are staged locally and flushed into the store right after, discarded on Cancel.

**Store actions** (`maze-web/src/store/slices/generationSlice.ts`):

```typescript
setNestedStrategy(ruleId: string, path: PathSegment[], strategyId: string | null): void
setNestedStrategyParam(ruleId: string, path: PathSegment[], paramId: string, value: string): void
addNestedStrategy(ruleId: string, path: PathSegment[], slotKind: string): void
removeNestedStrategy(ruleId: string, path: PathSegment[]): void
```

- `setNestedStrategy`: replaces (or clears, if `strategyId` is `null`) the entry at `path` in
  place — never appends. Replacing rebuilds `params` from the new strategy's declared defaults
  (`defaultParamsFor`) (apart from the old entry's dispatcher-owned `weight`/`max_size`, which are kept) and auto-fills that strategy's own mandatory nested slots
  (`buildDefaultNestedStrategies`), discarding whatever was there before. A no-op if `path`
  doesn't resolve to an existing entry (stale path — e.g. the entry was removed elsewhere in the
  same render).
- `setNestedStrategyParam`: updates one param on the entry at `path`. `param_overrides["weight"]`
  (`NESTED_STRATEGY_WEIGHT_PARAM_ID` in `generationSlice.ts`) is set through this same action —
  weight is not a declared `StrategyParam` of the nested strategy itself (it's the dispatcher's
  own convention, see `Specs/repair.md`), so it's forwarded to the generate-config unconditionally
  by `nestedToConfig`, bypassing the normal "only descriptor-known param ids" filter that applies
  to every other param.
- `addNestedStrategy`: appends a fresh entry (defaulted to the first available strategy handling
  `slotKind`) after every existing sibling sharing `path`'s last segment's `slotId` — that
  segment's own `index` is ignored (ambiguous for an append). Callers (the `+` row) are
  responsible for not calling this past the slot's own `max`; the action itself doesn't enforce a
  cap. No-op if no strategy in the registry handles `slotKind`.
- `removeNestedStrategy`: removes the entry at `path` outright — every later sibling sharing that
  `slotId` shifts down one `index`, since `index` is a list position, not a stable id. Distinct
  from `setNestedStrategy(path, null)`, which is reserved for clearing a single-entry (`min: 0`)
  slot back to "unset" rather than shrinking a multi-entry list.

**Project file round-trip**: `NestedStrategyState`/`ProjectFileNestedStrategy`
(`maze-web/src/store/projectExport/types.ts`) share the same shape 1:1 — serialization is a
straight pass-through (no per-entry transform needed), and multiple entries sharing a `slotId`
serialize/deserialize as independent array elements, no different from single-entry slots.
`validateNestedStrategy` recursion is `MAX_NESTED_STRATEGY_DEPTH`-guarded, since a loaded project
file is the one nested-strategy recursion that crosses a real trust boundary (arbitrary data from
disk, not web-UI-generated state).

## IssueSelectDialog ("Add new rule", step 1)

Modal using `ItemSelectDialog`. Lists distinct issue kinds — `Array.from(new Set(availableChecks.map(c => c.issue_kinds[0])))` — not a separate `IssueVM` in the ViewModel, just derived inline (see "no `IssueVM`" note below). Title `quality.select_issue_title` ("Select rule") — despite the `kind`/issue plumbing, labels and descriptions (`issueI18n`) are worded as rule descriptions (e.g. "Loop validation", "Checks loops against configured criteria...") rather than problem descriptions, since this list is the user-facing "what kind of rule do I want" picker.

- Right panel: issue label + description (`resolveIssueLabel`/`resolveIssueDescription`).
- Footer: `[Cancel]` `[Select]`.
- Select: closes this dialog and opens `CheckSelectDialog` with the chosen `kind`, not `addCheck` — no store mutation happens at this step.

## CheckSelectDialog ("Add new rule", step 2)

Modal using `ItemSelectDialog` in single-select mode (row click selects and previews), takes a required `kind` prop from step 1. Shows available checks of that kind only.

All check types are always selectable, including when already active elsewhere.
- Right panel (for the selected row): check label, description, params (edited locally in this dialog's own state — `paramOverrides` — nothing commits to the store here).
- Footer: `[Back]` (returns to `IssueSelectDialog`) `[Cancel]` `[Next]` (disabled when no check is selected or the selected one is already active elsewhere).
- Next: calls `onNext(id, paramOverrides)` — hands the picked id to step 3, no store mutation.

## NewRuleStrategyDialog ("Add new rule", step 3)

Modal using `ItemSelectDialog`, takes a required `kind` prop. Shows `no_fix` plus strategies where `handles === kind` — same candidate filter as `StrategySelectDialog`, but this dialog targets no existing rule (nothing in the store yet) and stages strategy params locally instead of writing through `setStrategyParam`.

- This step is skipped entirely (by `RulesColumn`, before opening it) when `availableStrategies` has no entry with `handles === kind` — the rule is created directly with `strategyId: null`.
- Item list: each candidate whose `experimental` is true shows a `WarningIcon` (⚠) after its label — see "Experimental strategies" below.
- Right panel: strategy description + a `WarningBubble` when the selected strategy's `experimental` is true + param fields (local state, not `useParamEditor`).
- Footer: `[Back]` (returns to `CheckSelectDialog`, step 2) `[Cancel]` `[Add]`.
- Add: calls `onConfirm(strategyId, params)` (`strategyId` is `null` for `no_fix`) — `RulesColumn` then calls `createRule(checkIds, strategyId, checkParamOverrides, strategyParams)` to commit the whole rule atomically, closes the flow.

## AddCheckToRuleDialog ("+ Add check" inside a rule card)

Modal using `ItemSelectDialog`, targets one specific existing rule (`ruleId`, `kind` props). Title: `quality.add_check_dialog_title` ("Add check: {issue}"), where `{issue}` is the rule's kind, localized via `resolveIssueLabel`.

- Candidates: check descriptors sharing the rule's `kind`, computed by `RulesColumn.candidatesFor` (type `CheckCandidateVM[]` — `{ typeId, label, description, params }`, distinct from `CheckVM` — a candidate isn't an active instance yet, so it has no `ruleId`/`localId`). A type with `multiple instances` (currently only `min_region_count`, see GitHub issue #60) is always offered, including one already active elsewhere or in this same rule. Every other type is filtered out once already active anywhere (adding it would be a no-op in the store anyway).
- Right panel: check label, description.
- Footer: `[Cancel]` `[Add]`.
- Add: calls `addCheck(typeId, ruleId)` — mints a fresh `CheckInstance` directly into the target rule's `checks` array, not as a new rule (see `addCheck`'s `ruleId` parameter below). Closes.
- If `candidatesFor` returns empty when the row is clicked (no check descriptor at all handles this `kind`), this dialog never opens — the row is disabled with a `Tooltip` (`quality.no_checks_for_kind`) instead.

## StrategySelectDialog

Modal using `ItemSelectDialog`. Targets one rule (`ruleId`, `kind` props). Shows strategies where `handles === kind`, plus `NO_FIX_STRATEGY_ID` ("no_fix") as the first item.

- Selecting `no_fix` calls `clearStrategy(ruleId)` → sets the rule's `strategyId` to `null` and `disabled` to `false`.
- Selecting a real strategy calls `setStrategy(ruleId, strategyId)`.
- Item list: same `WarningIcon` badge on experimental candidates as `NewRuleStrategyDialog` above.
- Right panel: strategy description + a `WarningBubble` when the selected strategy is experimental + param fields (via `useParamEditor` inside `StrategyParamPanel`).
- Footer: `[Cancel]` `[Select]`.

## Experimental strategies

`StrategyDescriptor.experimental` (see `maze-wasm/Specs/api.md`, backed by `RepairStrategy::is_experimental` in `maze-core`, see `Specs/repair.md`) flags a strategy whose results or performance may be unpredictable — currently only `missing_regions`. Three UI surfaces read it, all via the shared `WarningIcon`/`WarningBubble` components (`maze-web/src/components/WarningIcon.tsx`, `WarningBubble.tsx`), both rendering the same fixed `strategy.experimental_warning` message (`WarningIcon` itself is generic: `title` for one custom tooltip, or `messages: string[]` for a list of problems — a single message as plain text, several as a bulleted list under a "Warnings:" heading):

- `StrategySelectDialog` / `NewRuleStrategyDialog`: `WarningIcon` next to each experimental candidate's label in the item list; `WarningBubble` under the description in the right panel when the selected candidate is experimental.
- `RuleStrategyPanel` (rule card, right half): `WarningIcon` next to the assigned strategy's label.
- `QualityDetailPanel` → `ParamizedDetail`: `WarningBubble` under the description when the selected strategy is experimental.

## ViewModel: useQualityViewModel

File: `maze-web/src/components/features/useQualityViewModel.ts`

Computed via `useMemo` from store state:

```ts
interface QualityViewModel {
  checks: CheckVM[];                // every active check instance, across all rules
  stages: QualityStageVM[];         // rule cards grouped by stage, in state.stages order — RulesColumn's source of truth
  strategySlots: StrategySlotVM[];  // stages.flatMap(s => s.slots) — one per rule in the store
}

interface QualityStageVM {
  stageId: string;
  name: string;
  slots: StrategySlotVM[];
  disabled: boolean;                // whole-stage toggle
  collapsed: boolean;               // UI-only section collapse state, mirrors RepairStageState.collapsed
}

interface CheckVM {
  id: string;        // composite id, compositeCheckId(ruleId, localId) — React key/selection only, opaque, never parsed
  ruleId: string;
  localId: number;
  typeId: string;
  label: string;
  description: string;
  params: ParamDescriptor[];
}
interface StrategySlotVM {
  ruleId: string;          // join key with the store's `rules` and ruleId-keyed actions below
  name: string;            // rule's user-facing name
  kind: string;            // rule's captured IssueKind
  label: string;           // resolveIssueLabel(kind) — shown for an empty rule's card title
  strategy: StrategyVM | null;
  disabled: boolean;
  ruleDisabled: boolean;
  producedBy: CheckVM[];    // this rule's member check instances, resolved to full CheckVMs
  nestedStrategies: NestedStrategyVM[]; // resolved nested-strategy entries for strategy's nested slots — see "Nested strategies (UI)" above
  collapsed: boolean;       // UI-only card collapse state, mirrors QcRuleState.collapsed
}
interface StrategyVM {
  id: string; label: string; handles: string; params: ParamDescriptor[]; experimental: boolean;
  nestedSlots: NestedSlotVM[]; // nested-strategy slots this strategy accepts, if any
}
interface NestedSlotVM { slotId: string; kind: string; min: number; max: number | null }
interface NestedStrategyVM { slotId: string; strategy: StrategyVM; params: ParamDescriptor[]; nested: NestedStrategyVM[] }
```

`compositeCheckId(ruleId, localId)` (exported from `useQualityViewModel.ts`) is the single point
of generation for `CheckVM.id` on the web side — mirrors the wasm-side `composite_check_id` in
`runner.rs` (same `${ruleId}:${localId}` format), used here purely as a React key/selection
identifier, never parsed back apart, never shown to the user. Any store action addressing a
specific check uses the `(ruleId, localId)` pair directly (see "Store" below), not this id.

`strategySlots` is built **one entry per rule** in `state.rules` — not deduplicated or grouped by kind. `kind` (on `StrategySlotVM`) is the join key with `availableStrategies[].handles` and what `StrategySelectDialog`/`AddCheckToRuleDialog`'s candidate filters use. `kind` is read directly from the rule's own `kind` field (captured at creation, see "What a rule is" above), not derived from `producedBy[0]` — so it survives `producedBy` becoming empty.

`checks` (top-level) is `strategySlots.flatMap(slot => slot.producedBy)` — there is no separate derivation from a flat `selectedChecks` list (removed, see "What a rule is" above).

There is no `IssueVM`/`issues` list in this ViewModel — see "What a rule is" above for why issues aren't surfaced as their own UI entity.

All labels/descriptions pass through i18n resolvers. Param labels are localized via `resolveParamLabel`.

## i18n: qualityI18n.ts

File: `maze-web/src/components/features/qualityI18n.ts`

WASM descriptors have English-hardcoded labels. The web client overrides them via static lookup tables (Paraglide does not support dynamic bracket access `m[key]`):

- `checkI18n` — `check.{id}.label` / `check.{id}.description`
- `issueI18n` — `issue.{kind}.label` / `issue.{kind}.description`
- `strategyI18n` — `strategy.{id}.label` / `strategy.{id}.description` (includes `no_fix`)
- `paramI18n` — `param.{id}.label`

Resolver functions with fallback to raw WASM string:
- `resolveCheckLabel(id, fallback)`, `resolveCheckDescription(id, fallback)`
- `resolveIssueLabel(kind)`, `resolveIssueDescription(kind)`
- `resolveStrategyLabel(id)`, `resolveStrategyDescription(id)`
- `resolveParamLabel(id, fallback)`

`NO_FIX_STRATEGY_ID = "no_fix"` — virtual strategy ID, not present in WASM, handled entirely in UI.

## Param editing: useParamEditor

File: `maze-web/src/components/features/useParamEditor.ts`

```ts
useParamEditor(options: {
  entityId: string
  params: ParamDescriptor[]
  storeValues: Record<string, string>
  onCommit: (paramId: string, value: string) => void
}): {
  values: Record<string, string>
  onChange: (paramId: string, value: string) => void
  flushRef: React.MutableRefObject<() => void>
}
```

- `values` — controlled state for inputs.
- `onChange` — updates local state + debounces (~300ms) commit to store.
- `flushRef.current()` — immediately commits all pending values, cancels debounce timer. The caller is responsible for calling this before any action that could discard the pending edit (selection change, remove, toggle, navigating away) — see "Inline param editing" above for where each of the three editor instances (`ParamizedDetail`/detail panel, `RuleCheckRow`, `RuleStrategyPanel`) does this.
- On `entityId` change: `useEffect` resets `values` from `storeValues` (no flush — caller is responsible for flushing first).
- **Unmount does not flush** — the cleanup effect only clears the pending debounce timer. A caller that unmounts the editor (e.g. removing the check/rule) without calling `flushRef.current()` first silently drops the pending edit.

## Numeric param inputs: NumberInput

File: `maze-web/src/components/NumberInput.tsx`

Every numeric control `ParamFields` renders — a `float`/`integer` param's plain field, both halves
of an `interval` param, and an `add_split_config` param's node-count field (but **not** the
`float` params rendered as percent sliders) — goes through this one component instead of a bare
`<input type="number">`.

```ts
NumberInput(props: {
  value: string                      // committed value, same string encoding as the rest of the param pipeline
  onChange?: (value: string) => void // optional; fired once when the field is left (Enter leaves it) with the normalized value, only if it differs from `value`; never while typing
  onDraftChange?: (text: string) => void // every keystroke, raw text, for a preview that follows typing without committing
  min?: number
  max?: number
  integer?: boolean                  // block the decimal separator + round on blur
  allowEmpty?: boolean               // an empty field is a committed "" instead of being restored
  readOnly?: boolean                 // shows and selects the value, takes no edits
  externalReason?: ...               // owner-supplied adjustment shown as the field hint (e.g. SizeParam)
  disabled?: boolean
  style?: React.CSSProperties
  onClick?: (e) => void
  onBlurCommit?: (normalized: string) => void  // blur-time hook for a caller-specific cross-field adjustment
})
```

Behavior:

- **Local draft state.** The field renders its own `draft` string, decoupled from `value` while
  focused so the user can clear it and type a new number without the incoming prop snapping it
  back mid-edit. An incoming `value` change is mirrored into the field only while it is *not*
  focused.
- **Last-valid tracking (GitHub issue #452).** The component remembers the most recent value that
  parsed as a finite number (seeded from the initial `value`, updated on every valid keystroke
  and every valid incoming `value`). Nothing is reported while the user types, so an empty or
  otherwise unparseable string (`""`, `"-"`, `"1e"`) never reaches the owner: a check's numeric
  param never briefly commits a value core would parse as its (often large) default, which would
  fire a false analytics error.
- **Commit on blur or Enter.** `onChange` fires once, when the field is left (Enter blurs it):
  an empty/unparseable field is restored to the last valid value; a parseable value is clamped to
  `[min, max]` and, for an `integer` field, rounded; the normalized result is written back into
  the field and reported only if it differs from the `value` the owner already has. An
  `allowEmpty` field commits `""` instead of restoring.
- **`onDraftChange`.** Called on every keystroke with the raw text, for an owner that follows
  typing without committing it (for example a preview that waits for a pause). Never a
  substitute for `onChange`.
- **Decimal-separator guard (GitHub issue #387).** An `integer` field blocks `.`/`,` on both
  keystroke and paste, so a fractional value is never even transiently present.
- **`onBlurCommit`.** Called on every blur with the fully normalized value (also when it equals
  `value`). `onChange` is optional, so an owner that takes the value from `onBlurCommit` alone
  (the paper and print-size dialogs, the nested strategy's max size) omits it. A pending draft is
  lost when the field unmounts without a blur.

`ParamFields` no longer carries its own `blockDecimalPoint`/`blockDecimalPaste`/`handleIntegerBlur`
helpers — that logic lives entirely in `NumberInput` now. The `interval` param's per-half
`onChange` assembles the `"lo,hi"` string and owns the min/max inversion clamp (the only
interval-specific piece): a min raised above the max, or a max lowered below the min, collapses
the range to a single point at the other endpoint. Because `onChange` fires only on blur, both
ends can still be edited in sequence through a temporarily-inverted state. The emptied-half
fallback is `NumberInput`'s last-valid restore rather than a fall-back to the param's `min`/`max`
bound.

## Conditional entity visibility (GitHub issue #349)

`EntityVisibility` (`maze-web/src/wasm/types.ts`, mirroring the wasm-side enum in
`maze-wasm/src/check_descriptor.rs`) is a declarative tag saying a param, check, or strategy should
be hidden under some condition. `maze-core`/`maze-wasm` never compute anything from this tag
themselves — it's a pure UI hint stamped once on the descriptor; resolving it against live maze
state is entirely the web client's job.

```ts
type EntityVisibility =
  | { type: "multi_floor_only" }
  | { type: "multi_cell_type_only" }
  | { type: "cell_type"; key: string };
```

- `MultiFloorOnly` — hidden whenever the maze has fewer than 2 floors. First consumer:
  `scored_endpoints`'s `cross_floor_weight`/`elevator_stop_weight` params (issue #390),
  meaningless on a single-floor maze. Extended (issue #349 follow-up) to:
  - Every param built from `geometric_floor_mode_param`/`teleport_floor_kind_param`
    (`check_descriptor.rs`) — `floor_mode` (geometric cross-floor distance handling) and
    `teleport_floor_kind` (any/inter-floor/same-floor) both collapse to a single trivial value
    with 1 floor, so the tag is stamped once inside each shared constructor rather than at every
    one of their call sites.
  - Whole checks/strategies that only make sense with vertical passages/elevators — entity types
    that don't exist on a single-floor maze — covering every check/strategy operating on
    `VerticalPassage`/elevator/elevator-stop entities. This also includes the explicitly vertical
    `missing_loops_vertical` strategy and the `vertical_passage_priority` /
    `vertical_loop_one_way_chance` parameters of loop repair strategies (GitHub issue #560).
  - `TeleportDirectionFilter` (`teleport_direction_param`) was evaluated and deliberately excluded:
    it concerns one-way vs two-way portals, not floor topology, and applies equally on a single
    floor.

The tag lives on three descriptor levels, with two different scopes of effect:

- `ParamDescriptor.visibility?: EntityVisibility` — hides that param's whole row (label + control)
  wherever its owning check/strategy is shown, including on an already-configured rule's own card.
  Stamped in `maze-wasm/src/strategies_catalog.rs` via a small `(param_id, EntityVisibility)`
  override list passed into `strategy_params_dto`, rather than as a field on `maze-core`'s own
  UI-agnostic `StrategyParam` — core/wasm compute nothing from it, wasm is just where
  `ParamDescriptor` (the UI-facing DTO) already lives.
- `CheckDescriptor.visibility?: EntityVisibility` / `StrategyDescriptor.visibility?: EntityVisibility`
  — omits the whole check/strategy from the *selection* dialogs only: `IssueSelectDialog`,
  `CheckSelectDialog`, `StrategySelectDialog`, `AddCheckToRuleDialog` (via `RulesColumn.candidatesFor`),
  `NestedStrategySelectDialog`, `NewRuleStrategyDialog`. A rule already built on a now-hidden check/strategy is **not**
  affected — it stays exactly as configured, visible on its own card in `RulesColumn`, and still
  runs at generation time. Only the ability to newly *pick* it is gated. This differs from
  param-level visibility because a check/strategy assignment is a discrete choice already made and
  displayed, whereas a param's value silently persists regardless of whether its row is shown.
  Stamped directly on each `CheckDescriptor`/`StrategyDescriptor` literal in
  `maze-wasm/src/checks_catalog.rs`/`strategies_catalog.rs` as an explicit, hard-coded id list (see
  each file's own `only_..._are_multi_floor_only` test) — a newly added check/strategy must
  deliberately opt in, rather than silently inheriting visibility from an unrelated property (e.g.
  "operates on a `VerticalPassage`").

- `MultiCellTypeOnly` — hidden whenever the active tessellation provides a single cell type (nothing
  to tell apart by type). First consumer: the `cross_element_cell_type` check (issue #824), so its
  issue kind (and any rule offering only this check) disappears from the selection dialogs on
  single-type tessellations.

- `CellType { key }` — shown only when the active tessellation's `cell_types()` contains `key`.
  Consumer: the per-type bool params `forbid_cell_type_<key>` of `cross_element_cell_type` (one
  switch per cell type, labelled «Forbid for «<type>» cells»; default off). The wasm side validates
  the key set (`validate_cell_type_params`, also run on the browser path in `maze-wasm/src/runner.rs`):
  a `"true"` param naming a key the tessellation lacks is a config error. On a tessellation switch,
  `qcTessellationFilter` resets such params to `"false"` (core types are resolved lazily, only when
  some param carries this tag), since the hidden row could not be cleared by the user. An enabled
  param reset this way flags its affected check `forbidden_cell_type_unavailable`
  (`needs_reconfiguration`) until the user edits that param. The problem text names the unavailable
  type, derived from its `forbid_cell_type_<key>` param id and localized by `cell_type.<key>`.

`isEntityVisible(visibility, ctx)` with `ctx = { floorCount, cellTypeKeys }` (`ParamFields.tsx`;
`useVisibilityContext()` reads it from the store) is the single interpreter for every
tag, shared by both scopes — `undefined` (no tag) is always visible; adding a new tag means adding a
new match arm here, not a new bespoke check at each call site.

- `ParamFields` filters `params` down to the visible subset before rendering: a hidden param's label
  *and* control are both omitted from the DOM entirely (not just disabled/grayed), and the whole
  component renders nothing if every param ends up hidden.
- Each of the 5 selection dialogs filters its own candidate list by `isEntityVisible` against
  `floors.length` before rendering — `IssueSelectDialog` filters `availableChecks` first and derives
  its issue-kind list from the filtered set (so a kind whose every check is hidden disappears
  entirely, not just leaves an empty step-2 dialog); the other four filter their own
  check/strategy candidate arrays directly. `StrategySelectDialog`'s always-available
  `NO_FIX_STRATEGY_ID` entry has no descriptor and is never filtered.

**Hiding never touches stored state.** A param's entry in `values`/the store, and a rule's
already-configured check/strategy assignment, are left exactly as-is while hidden — e.g. removing a
floor and later re-adding one does not reset `cross_floor_weight`/`elevator_stop_weight`, and
removing floors down to 1 does not drop an already-configured vertical-passage rule from
`RulesColumn`. Only visibility in the *selection* UI is conditional; the underlying config
round-trips unchanged regardless of floor count. (A `forceShowHidden`-style store flag, checked
first in `isEntityVisible`, would be a trivial way to add a "show hidden anyway" toggle later,
precisely because nothing is ever reset when hidden.)

## Check availability (GitHub issue #1008)

`TessellationRequirement` (`maze-web/src/wasm/types.ts`, mirroring `maze-wasm/src/check_descriptor.rs`)
is a declarative tag on `CheckDescriptor.requires` saying what the tessellation must be like for the
check to be offered. Unlike `EntityVisibility` (hidden), a check that fails a requirement stays
**listed but disabled**, with a tooltip naming the reason, so the user sees the rule exists and why it
is out of reach. Empty/absent `requires` means always available.

```ts
type TessellationRequirement =
  | { type: "regular_cells" }                    // not on a tessellation with cells that vary in size
  | { type: "max_cell_sides"; max: number };     // not when a cell has more than `max` sides
```

- `checkUnavailableReason` runs inside selectors and store updates, so a config core rejects (a half-edited
  preview) is logged and read as "available" rather than throwing; generation reports such a config itself.
- Core/wasm compute nothing from the tag. `tessellation_traits(config)` (`maze-runner`
  `runner/tessellation_traits.rs`, wasm export) reports `{ irregular, max_cell_sides }` read from the
  tessellation's own sample cells (`Tessellation::sample_cells`, Specs/space.md; `irregular` from
  `cells_vary_in_size`, `max_cell_sides` the largest sample's face count, 0 without samples), so it is independent of any field; web caches it per config.
- `unavailableReason(requires, traits)` (`components/features/checkAvailability.ts`) is the single
  interpreter: the first failing requirement becomes an `UnavailableReason`
  (`irregular_tessellation` | `cell_sides_exceed`); a new requirement is a new arm there, a new
  `UnavailableReason` and a new `resolveUnavailableReason` text (`qualityI18n/availability.ts`), not a
  bespoke check at a call site. `useCheckAvailability()` evaluates against the applied tessellation.
- `ItemSelectDialog` items take `disabled` + `disabledReason` (a `Tooltip` over the row). Consumers:
  `IssueSelectDialog` (a kind is disabled when every check offering it is unavailable; the tooltip
  is its first check's reason), `CheckSelectDialog`, `AddCheckToRuleDialog` (`CheckCandidateVM.unavailable`).
  The initial selection skips disabled items.
- **Tessellation change:** `qcForTessellation` keeps a check the new tessellation makes unavailable and
  flags it `cannot_apply` (see "Rule problems"); the confirmation dialog still warns.
- First consumer: `node_shape_limits` (`Specs/node-shape-limits.md`, "Availability"). Which checks carry a
  requirement is an explicit id list pinned by `only_node_shape_limits_has_tessellation_requirements`.

## Rule problems (GitHub issue #1044)

An enabled `split_pattern_shape` check with an empty or malformed `patterns` list is a derived, non-persisted problem (GitHub issue #1095): it cannot validate any split tile, so its card shows a warning and the Quality feature counts the rule as problematic. This rule applies only to `split_pattern_shape`; empty pattern lists on other split-related checks and strategies retain their documented default semantics.

`QcRuleState.problems?: QcProblem[]` (absent = none) flags what a tessellation change broke instead of silently
deleting or altering it. A rule with at least one problem is **problematic**: its card is outlined yellow and lists
every problem (the category is internal; naming the member check when check-scoped; a `needs_reconfiguration` one carries a close button, see below); it stays
problematic until the last problem is gone. A rule with no active checks — empty, or every check disabled — is also
problematic (derived, never stored; `hasNoActiveChecks`): its card shows `quality.problem_no_checks`, and it clears
itself when a check is added or enabled.

A `needs_reconfiguration` problem is shown with a close button (`quality.dismiss_problem`): the user accepts the current
settings as they are. `dismissRuleProblems(ruleId, problems)` drops exactly those stored problems (a rule-level pattern
problem collapsed into one entry drops all its consumers' problems together), so the owning checks/strategy reach core
again, like after an edit of the param. `cannot_apply` problems and the derived ones (no active checks, empty limits, zone
scope without zones) have no close button: they clear only by fixing or deleting. The problem stays a `warning`, not
`info`, because until it is dismissed or fixed the owner does not run. The close button is `WarningBubble`'s paired `onDismiss`/`dismissTitle` props (orange like the warning, compact 18 px so it sits 4 px from the top and right edge; text lines are 18 px so a one-line problem has the same 4 px below it).

```typescript
type QcProblemCategory = "needs_reconfiguration" | "cannot_apply";
type QcProblemCode = "patterns_dropped" | "patterns_emptied" | "limits_reset" | "forbidden_cell_type_unavailable" // needs_reconfiguration
                   | "irregular_tessellation" | "cell_sides_exceed";            // cannot_apply
interface QcProblem { code; scope: "check" | "strategy" | "nested"; localId?: number; paramId?: string }
```

- `needs_reconfiguration` — the user fixes it by editing the rule; `cannot_apply` — the owner can no longer work, the
  only way out is deleting it. The category is derived from the code (`QC_PROBLEM_CATEGORY`), not stored.
- **Sources** (`qcForTessellation`, `store/slices/qcTessellationFilter.ts`): any pattern dropped from a pattern list
  (check param, rule-level param, strategy/nested split config) is `patterns_dropped`; a non-empty list that lost every
  pattern is kept as `[]` and flagged `patterns_emptied` (an empty list means "any split tile", so the owner must not run
  until reviewed); configured node shape limits whose cell type or shape the new tessellation lacks are dropped (the others stay) and flagged `limits_reset`; an enabled
  `forbid_cell_type_<key>` reset because the new tessellation lacks `key` is
  `forbidden_cell_type_unavailable` on its check and param; a check failing its
  `CheckDescriptor.requires` is `cannot_apply`. Rule-level pattern lists flag every check consuming them
  (`applies_to`) and the rule's strategy when it does. Nothing is removed.
- **Unavailable check carries only its availability problem.** A check flagged `cannot_apply` is not reconfigurable, so no
  param problem is raised for it (rule-level pattern lists skip it) and param problems stored earlier are dropped when it
  becomes unavailable. In the UI (`CheckVM.unavailable`) its row is inert: dimmed, switch shown off and disabled, params
  and the detail panel's fields disabled; only removal is left. Other checks of the same rule stay fully usable, and the
  rule is not disabled as a whole.
- **Unavailable strategy** (`cannot_apply`, scope `strategy`, no `paramId`): `StrategyDescriptor.requires` (same tags as a check's;
  the TS type only — wasm does not emit it yet, so no strategy is flagged today). The strategy panel is inert (dimmed, switch
  off and disabled, params and the detail panel's fields disabled) but its edit button stays: replacing or clearing the strategy
  clears the problem. The rule is not omitted from the config; it is sent with `strategy: null` and its checks keep running
  (`strategyUnavailable`), unlike a `needs_reconfiguration` strategy problem, which omits the whole rule. Its nested
  strategies are left untouched and unflagged by `qcForTessellation` (they belong to the inert strategy).
- **Idempotence:** a pass over an already flagged rule returns the same references. Availability problems are
  recomputed on each pass, so they clear when a later tessellation supports the check again.
- **Resolving:** editing the owning param clears the `needs_reconfiguration` problems flagged on it — `setCheckParam`,
  `setStrategyParam`, `setNestedStrategyParam`, `setRuleParam` (all scopes with that `paramId`). Replacing or clearing the
  strategy clears strategy- and nested-scope problems; replacing/removing a nested strategy clears nested-scope ones;
  removing a check clears its problems; `removeCheckFromRule` carries the check's own-param problems to the new rule.
  `cannot_apply` is cleared only by removal (or by a tessellation that supports the check).
- **Config to core** (`buildGenerateConfig`): a check with a problem is not sent; a rule with a strategy- or
  nested-scope problem, or left with no healthy check, is omitted entirely (like `ruleDisabled`). The same predicate
  (`sendableChecks` / `ruleHasSendableChecks` in `qcRuleTypes.ts`) drives the post-edit analytics config and the score
  info modal, so they see the same rules and checks as generation.
- **Empty node-shape limits** (derived like the no-checks warning, never stored): an enabled `node_shape_limits` check with no
  limits set never reports anything, so the rule card shows a warning labeled with the check and the rule counts as
  problematic (`emptyLimitsCheckIds`, `qcDerivedProblems.ts`). Not shown for a check that already carries a problem — a
  dropped by a tessellation change (`limits_reset`) or "cannot apply" — so one cause gives one warning.
- **No forbidden cell type** (derived, never stored): an enabled `cross_element_cell_type` check with no `forbid_cell_type_*`
  param set to `true` has no effect, so the rule card shows a warning labeled with the check and the rule counts as
  problematic (`noForbiddenCellTypeCheckIds`, `qcDerivedProblems.ts`). Skipped for a check that already carries a problem.
- **Warning wording:** a problem states the cause and the fix, never the consequence ("the check finds nothing", "the rule does
  nothing"). Under a check label the text is joined as `label: reason`, with the reason's first letter lowercased
  (`labelledProblemText`, `RulesColumn`). A zone scope id on the wire is built and read by `zoneScopeId` / `parseZoneScopeId`
  (`domain/qcZoneScope.ts`); the bubble resolves it with `useIssueScope` (`IssuesBlock.tsx`), shared by the badges and the
  description line.
- **Disabled owners** (`visibleProblems`, `isRuleProblematic`, `ruleHasOwnProblem` in `qcRuleTypes.ts`): a problem whose owner
  is disabled goes away — a disabled check's own problems, and strategy- and nested-scope problems while the strategy is
  disabled (`disabled`). A rule left with no problems is healthy. `ruleDisabled` hides nothing: its warnings stay shown,
  but the rule is not counted in the card status. Rules of a disabled stage are not counted either (`problematicRuleCount`).
- Persisted in project files and quality presets as `problems` (omitted when empty; files without it load as none).
- UI: `QcProblemVM` (`StrategySlotVM.problems`), texts in `qualityI18n/problems.ts`, `RulesColumn` renders one warning
  `WarningBubble` per problem under the rule title.

## Zone scope (GitHub issue #1039)

A rule can be bound to one zone or one zone group so it sees only its cells and the links leaving them (core semantics:
`Specs/quality_control.md`, "Zone scope"; repair: `Specs/repair.md`, "anchor rule"). One binding per rule, never a list.

```typescript
type QcZoneScopeTarget =
  | { kind: "zone"; id: number }
  | { kind: "group"; id: number; mode: "union" | "iteration" };   // QcRuleState.zoneScope?
```

- **State.** `zoneScope` absent: the whole map (the default; files saved before the feature load this way). Picking again
  replaces the binding, the dialog's delete button removes it (`setRuleZoneScope(ruleId, target | null)`, marks the analytics
  stale).
- **Modes.** A zone is one scope (`zone:<id>`). A group is `union` (its zones merged into one scope `group:<id>`) or
  `iteration` (one scope `zone:<id>` per member zone, the rule runs per zone); the mode is chosen when the group is picked.
  Zones are never merged inside QC (use a zone group for that). Automatic zones are allowed (listed from the start).
- **Wire** (`domain/qcZoneScope.ts`, `buildZoneScopesWire`): the target expands into `QcRuleConfig.zone_scopes`
  (`{ id, cells: [floor, x, y][] }`), cut to the field with `filterZonesToField`, shared cells of a union listed once. A zone
  that exists but has no cells on the field gives a scope with empty `cells`. Absent `zoneScope`: no `zone_scopes`.
- **Rebuild on confirm** (GitHub issue #1093): "Done" of the zone editor (`commitZoneEdit`, `setZoneEditId(null)`) and of the group
  editor (`commitZoneGroupEdit`, `setZoneGroupEditId(null)`) calls `confirmPostEdit()` when some rule is bound to what changes: the
  zone itself, a group it is or becomes a member of, or the edited group (`anyRuleScopedTo`). Nothing is rebuilt on a draft step,
  on a cancel, or when no rule is bound to it; `confirmPostEdit` does nothing before the first generation.
  `removeZone` (the zone or a group holding it) and `removeZoneGroup` rebuild the same way when a rule is bound to what is deleted.
- **Deleting a zone or a group** does not touch the rules: the binding keeps naming the vanished id (ids are never reused),
  so the rule warns instead of silently widening to the whole map. Its bubble reads `quality.zone_scope_missing` until the
  user rebinds or removes it. A vanished automatic zone behaves the same.
- **Changing tessellations** (#1189) remaps automatic cell type zones and groups by cell type key.
  A shared type can move to another index. If the type disappears, `zoneScope.missingCellType` saves its
  key and the rule shows a missing target even if another type now occupies the old index. The rule sends
  no scopes and stays out of generation until the type returns or the user changes the binding.
- **Problem** (derived, never stored, `zoneScopeHasNoZones`, category `needs_reconfiguration`): the bound zone or group does
  not exist. Shown in the card as `quality.problem_no_zones`, counted by `problematicRuleCount` (so the Quality feature
  card gets the `status.quality_problems` warning), and such a rule is **not sent to core** (`ruleIsSendable`, in
  `qcDerivedProblems.ts`, shared by `buildGenerateConfig`, the post-edit config and the analytics modal).
- **UI.** A button in the rule card toolbar (next to move up/down and edit) opens `RuleZoneScopeDialog`, a compact fixed-height dialog
  (not a side panel) over the shared `ZoneTargetPicker`: zones or groups, search, "Show automatic" on by default, and for
  groups a "Mode" dropdown (`Union` / `By zones`, a `SelectRow`) with an info button that opens `CategoryInfoModal` describing both modes. A pick binds and closes. The dialog footer always has a destructive
  full-width "Delete restriction" button that unbinds the rule; it is disabled with the tooltip "No restriction set" while the rule
  has none. The card header shows the binding under the title, above the separator (`RuleZoneScope`): a caption
  (`Limited to zone:`, `Limited to group:` for a union group, `For each zone in group:` for an iteration group) and a bubble
  with the zone in its colour or the group name in blue; no cross, no mode or prefix inside the bubble. The generation
  overrides use the same picker inside a side panel (`ZoneTargetPanel`, without group modes).
- **Persistence.** Saved with the rule as `quality.rules[].zoneScope` (`validateZoneScope`: a missing group `mode` is
  `union`; a malformed scope rejects the file). **Not saved in a quality preset**, and stripped on `loadQualityPreset`:
  zone ids belong to a project, so "Load rules" replaces all rules and drops the scopes of the old ones.
- **Issues** carry `scope_id` (`IssueDto`). An `IssueBubble` with a scope shows a zone badge (the zone in its own colour, a
  union group as the blue "Group: name" bubble; `IssueScopeBadges` over `ZoneIdChips`, `parseZoneScopeId`) in place of its floor
  badges: the zone is the more specific place, and its badge goes to the zone's lowest floor unless the active floor holds it.
  An iteration group yields one issue per zone, so each bubble shows one zone badge. A scope naming a zone or group deleted
  since the snapshot falls back to the floor badges. Rules have no floor scope, so floor badges and a zone never compete
  beyond this replacement.
  The detailed description (the bubble's modal) ends, after a blank line, with a plain-text paragraph "Limited to zone: <name>" or
  "Limited to group: <name>" (`issue.scope_zone`, `issue.scope_group`), only when the issue has a scope that still names an
  existing zone or group.
- **Applicability:** a rule holding a check about the maze as a whole (`CheckDescriptor.zone_scope_unsupported`: start and
  finish present or connected, regions) cannot take a scope: its zone button is disabled with the tooltip
  `quality.zone_scope_unsupported` (`domain/qcZoneScope.ts`, `zoneScopeUnsupported`); a rule that already holds a scope
  keeps its button enabled, so the scope can still be cleared. Such a check is alone in its issue
  kind, so no rule mixes it with scopable checks. Distance and route checks stay scopable: the zone filters their
  candidates, the start and finish lie on the whole maze.
- **Audit and limits:** `Specs/quality_control.md`, "Zone scope"; remaining strategy candidate pools are covered by the
  anchor guard only. Follow-up ticket.

## Store: rule-related state and actions

```typescript
// State
rules: QcRuleState[]
stages: RepairStageState[]   // see "What a stage is" above — no minimum count

// Actions
addCheck(typeId: string, ruleId?: string, initialParams?: Record<string, string>): void
createRule(typeIds: string[], strategyId: string | null, initialCheckParams?: Record<string, Record<string, string>>, initialStrategyParams?: Record<string, string>, targetStageId?: string): void
removeCheck(ruleId: string, localId: number): void
setCheckParam(ruleId: string, localId: number, paramId: string, value: string): void
removeCheckFromRule(ruleId: string, localId: number): void
setStrategy(ruleId: string, strategyId: string, initialStrategyParams?: Record<string, string>): void
clearStrategy(ruleId: string): void
toggleStrategyDisabled(ruleId: string): void
toggleRuleDisabled(ruleId: string): void
toggleRuleCollapsed(ruleId: string): void
renameRule(ruleId: string, name: string): void
removeRule(ruleId: string): void
moveRule(ruleId: string, direction: "up" | "down"): void
reorderRule(ruleId: string, targetStageId: string, index: number): void
moveRuleToNewStage(ruleId: string, position: "start" | "end"): void
reorderStage(stageId: string, index: number): void
addStage(): void
renameStage(stageId: string, name: string): void
removeStage(stageId: string): void
moveStage(stageId: string, direction: "up" | "down"): void
toggleStageDisabled(stageId: string): void
toggleStageCollapsed(stageId: string): void
setStrategyParam(ruleId: string, paramId: string, value: string): void
setNestedStrategy(ruleId: string, path: PathSegment[], strategyId: string | null): void
setNestedStrategyParam(ruleId: string, path: PathSegment[], paramId: string, value: string): void
addNestedStrategy(ruleId: string, path: PathSegment[], slotKind: string): void
removeNestedStrategy(ruleId: string, path: PathSegment[]): void
```

See "Nested strategies (UI)" above for the last four.

There is no `selectedChecks`/global `checkParams` state anymore (see "What a rule is" above) —
every action below addresses a check instance as the pair `(ruleId, localId)`, never a bare check
id searched across all rules.

### addCheck(typeId, ruleId?, initialParams?)

- No-op if the descriptor is not found.
- Otherwise always creates a fresh `CheckInstance`, even when the same type is already active in another rule, stage, or the target rule.
- An omitted `ruleId` creates a singleton rule; a matching `ruleId` appends to that rule.

### createRule(typeIds, strategyId, initialCheckParams?, initialStrategyParams?)

- No-op if `typeIds` is empty or none resolve to a known descriptor.
- Retains every supplied type id whose descriptor is known; duplicate types are allowed.



- Creates exactly **one** new rule with one fresh `CheckInstance` per surviving `typeIds` entry (`localId` 0..n by position) — the multiselect "Add new rule" flow (`IssueSelectDialog` → `CheckSelectDialog` → `NewRuleStrategyDialog`). Unlike calling `addCheck` once per id, this never creates intermediate singleton rules for ids after the first.
- `kind` is taken from `typeIds[0]`'s descriptor — same one-kind-per-rule assumption as `addCheck`; callers pre-filter candidates by kind.
- Each instance's params: `initialCheckParams[typeId]` if given, else descriptor defaults.
- If `strategyId` is given: stores `initialStrategyParams` on the new rule, or the strategy descriptor's defaults when omitted.

### removeCheck(ruleId, localId)

- Deletes the `CheckInstance` at `(ruleId, localId)` from that rule's `checks`. If this empties the rule, the rule itself is **not** dropped (see "What a rule is" above) — distinct from `removeCheckFromRule` below, which always produces a non-empty new rule.

### removeCheckFromRule(ruleId, localId)

- Moves the `CheckInstance` at `(ruleId, localId)` out of its current rule into a **fresh singleton rule** of its own (`strategyId: null`, `disabled: false`, `localId` reset to `0` in the new rule — safe, since uniqueness is only required within one rule's `checks`, and the new rule is a different rule).
- If this empties the source rule, that rule is **not** dropped — same empty-rule-stays policy as `removeCheck`.
- The check's own `params` move with it (already inline on the `CheckInstance`, no separate lookup needed).

### setStrategy(ruleId, strategyId) / clearStrategy(ruleId)

- `setStrategy`: sets the rule's `strategyId`.
- `clearStrategy`: sets the rule's `strategyId` to `null` **and** `disabled` to `false` — a cleared strategy has no disabled state to preserve.

### toggleStrategyDisabled(ruleId)

- Flips the rule's `disabled` (absent/`false` ↔ `true`).
- Does **not** touch the rule's `strategyId` or `strategyParams` — the strategy choice and its parameter overrides survive toggling.
- A disabled rule's strategy is sent as `strategy: null` in its stage's `GenerateConfig.stages[].rules` (not an omitted rule entry — the rule's check composition is still needed for merge/attribution), equivalent to the rule having no strategy assigned. Distinct from `ruleDisabled` (below), which omits the rule entirely rather than sending it with `strategy: null`.

### toggleRuleDisabled(ruleId)

- Flips the rule's `ruleDisabled`.
- When `true`: this rule's member checks are excluded entirely from the next `generate()` call (removed from the `checks` list sent to wasm, not just unfixed) — as if they were never selected.

### toggleRuleCollapsed(ruleId) / toggleStageCollapsed(stageId)

See GitHub issue #320. Flip the rule/stage's own `collapsed` — purely a UI presentation toggle, no effect on `GenerateConfig` or any other generation-facing state, unlike every other toggle in this section. `RulesColumn` renders a `CollapseButton` (`maze-web/src/components/CollapseButton.tsx`, a shared chevron-only toggle) right after the drag handle in the stage header row and in the rule card title row:
- A collapsed stage hides its entire `stageCards` block (every member rule card) — only the header row remains visible.
- A collapsed rule hides its whole card body — checks list, `RuleParamsSection`, and `RuleStrategyPanel` — only the title row remains visible.

Both default to `false` (expanded) for a freshly created rule/stage (`newRule`/`newStage` in `generationSliceHelpers.ts`) and for project files saved before this field existed (see "Project file persistence" below).

### renameRule(ruleId, name) / removeRule(ruleId)

- `renameRule`: ignores a blank name; otherwise stores the trimmed text as a custom `name`; when it exactly matches the current-locale default label for the rule's `kind`, stores `null` instead so an un-renamed rule continues to follow locale changes.
- `removeRule`: deletes the rule and all its member check instances — there is no separate flat "active checks" list for them to also be removed from (see "What a rule is" above). Also scrubs `ruleId` from whichever stage's `ruleIds` currently holds it (see "What a stage is" above) — a stage never keeps a stale reference to a deleted rule. Triggered via a `ConfirmModal` in `RulesColumn`, since it's destructive to more than just the rule card.

### moveRule(ruleId, direction)

See GitHub issue #65 — this action's semantics changed with stage grouping: order **now affects repair dispatch** (crossing a stage boundary moves the rule to a different stage, which core dispatches at a different time — see `repair.md`'s "Stages" section), unlike the pre-#65 flat-list version where reordering was purely cosmetic.

Operates directly on `state.stages` (not a derived flat list):
1. Find the stage containing `ruleId` and its index within that stage's `ruleIds`.
2. **Within the stage** (not already at that stage's own edge in the given direction): adjacent swap within `ruleIds`, stage membership unchanged.
3. **At the stage's own edge**: the rule crosses into the neighboring stage (`"up"` → previous stage, `"down"` → next stage) — physically removed from the source stage's `ruleIds` and inserted into the neighbor's, at the edge nearest the crossing point (front for `"down"`, back for `"up"`), including into an empty neighboring stage. The source stage is not auto-removed even if this empties it (see "What a stage is" above).
4. **No-op only at the global boundary** — the first rule of the first stage moving `"up"`, or the last rule of the last stage moving `"down"` (no neighboring stage exists). Also a no-op if `ruleId` is unknown.

Surfaced in `RulesColumn` as ▲/▼ buttons in each rule card's title row — `isFirst`/`isLast` are computed against the combined stage-then-rule flat order (`stages.flatMap(s => s.slots)`), not per-stage position, so the buttons only disable at the true global boundary.

`createRule`'s optional `targetStageId` — when given and resolving to a known stage, places the new rule there instead of the last stage; used by each stage's own toolbar "+ Add rule" button (see "Stage toolbar" below) so a rule created from within a specific stage's section actually lands in that stage, not always the last one. The three-step new-rule dialog flow (`IssueSelectDialog` → `CheckSelectDialog` → `NewRuleStrategyDialog`) threads this id through every step.

### Drag-and-drop: reorderRule / moveRuleToNewStage / reorderStage

`RulesColumn` wraps rule cards and stage sections in `@dnd-kit` sortables; only the grip handle (rule title row / stage header) starts a drag. The up/down buttons stay for precision and keyboard use. Drag state and event handling live in the `useQualityDnd` hook (`quality/useQualityDnd.ts`); the pure placement rules in `qcDnd.ts`.

Store actions:

- `reorderRule(ruleId, targetStageId, index)`: removes the rule from its stage and inserts it at `index` of the target's `ruleIds` (counted after removal, clamped).
- `moveRuleToNewStage(ruleId, position)`: creates a new stage at the start/end of `stages` and moves the rule into it. Default name follows `addStage` (`nextStageIndex`: highest `Stage N` suffix in use).
- `reorderStage(stageId, index)`: moves the whole stage to `index` (clamped), rules intact. Never creates a stage; the new-stage behavior applies only to dragging a rule past the outer boundaries.

UI behavior while a **rule** is dragged:

- The item under the pointer is a `DragOverlay` showing the collapsed (title-only) card, always following the pointer (x locked, no horizontal scrollbar). The original node stays in the list as an empty dashed placeholder of the same collapsed size, marking the drop slot. No move animation.
- A live `PreviewLayout` (`stageId -> ruleIds`, pure helpers in `qcDnd.ts`: `movePreview`, `finalizeRuleDrop`) decides the slot: pointer in the upper half of a rule card inserts above it, lower half below it; over a stage's title/toolbar inserts as that stage's first slot; over an empty stage body inserts there. Other cards shift to make room, including across stages. On drop `finalizeRuleDrop` yields the `reorderRule` call (none if the rule ended where it started).
- "New stage" zones: a dashed strip overlays the top edge of the list (shown when the pointer is within `EDGE_ZONE_PX` of the top) and one sits at the end of the list, before the add-stage button (shown when the pointer nears it; its wrapper grows only then, pushing the button down). Both droppables stay mounted for the whole drag (hidden until approached) so dnd-kit measures them at drag start. A floating label next to the dragged card names the hovered zone (`quality.drop_new_stage_top` / `_bottom`). Dropping on a zone calls `moveRuleToNewStage` (`resolveDrop`); the preview placeholder stays in its last existing stage while the pointer is over a zone. A zone under the pointer wins collision detection over rules/headers it overlaps.
- Hover effects, text selection and tooltips are suppressed for the duration of any drag (`pointer-events: none` on the list, `setTooltipsSuppressed`, `grabbing` cursor).

**Stage** drags use dnd-kit's built-in sortable (closest-center among stages); `resolveDrop` maps the drop to `reorderStage`. Stage placeholder is full size; the overlay shows only the stage title. Keyboard drags have no pointer position, so the edge zones are not reachable that way (use the toolbar buttons).

### Stage toolbar: addStage() / renameStage(stageId, name) / removeStage(stageId) / moveStage(stageId, direction) / toggleStageDisabled(stageId)

Each stage section in `RulesColumn` has a single header row: drag handle, collapse chevron, stage name (or rename input), then the stage toolbar right-aligned in the same row. The toolbar holds the disabled-toggle switch first, followed by five buttons: add-rule, move up, move down, rename, remove. Stage rule cards below the header are indented and marked by a vertical line on the left.

- `addStage`: appends a new empty stage. Default name `"Stage N"` where N = the stage count at creation time + 1 — not renumbered later if stages are added/removed/reordered afterward (same pattern as a rule's default name); the very first stage ever created instead defaults to `"Waypoints"` (`quality.default_stage_name`).
- `renameStage`: ignores a blank name; otherwise sets the stage's trimmed `name`. The rule and stage rename fields are the shared inline rename (`useInlineRename`, see `side-panel.md`): an empty name is reverted with the hint `quality.empty_rule_name_hint` / `quality.empty_stage_name_hint`.
- `removeStage`: **cascading delete** — removes the stage and every rule it holds (their `CheckInstance`s go with them, same as `removeRule`). No "non-empty" or "last remaining stage" restriction (see "What a stage is" above) — `RulesColumn` gates this behind a `ConfirmModal`, whose message calls out "and all its rules" specifically when the stage isn't empty (`quality.confirm_remove_stage_with_rules` vs. the plain `quality.confirm_remove_stage`). If the removed stage held the currently-selected rule (detail-panel `selection`), the selection is cleared.
- `moveStage`: swaps the stage with its neighbor in `state.stages` order (`"up"` = earlier, `"down"` = later) — a plain adjacent swap of the whole stage, `ruleIds` untouched. No-op only at the global boundary (first/last stage); no other restriction — an empty stage, or the sole stage (naturally a no-op, no neighbor to swap with), moves the same way any other stage does.
- `toggleStageDisabled`: flips the stage's `disabled`. See "What a stage is" above and "Generate pipeline" below for the effect on `buildGenerateConfig`.

## Default State

On first `loadRegistry`, checks without params are auto-selected except teleport ones and `missing_endpoints` (start and finish are placed by the scenario stage, GitHub issue #1164), i.e. `unreachable_finish`, each given its own singleton rule with a default strategy for its kind (if any) — preserves the old "auto-pick a strategy" behavior for checks without params. The default is `scored_endpoints` when it handles the kind (currently true only for `missing_endpoints`/start-finish placement, since it produces better-scored placements than the first-listed random/farthest strategies); otherwise the first strategy handling the kind. `NewRuleStrategyDialog`'s own initial selection (step 3 of "Add new rule") uses the same `scored_endpoints`-first preference. Checks with params (`min_loops_count`, `min_loop_length`, `max_loop_length`) are not auto-selected. These default rules' ids are placed into `state.stages`' sole (initial-state) stage — see "What a stage is" above.

If `loadRegistry` is called again, `rules` are preserved (each rule's `checks` is filtered to
still-known `typeId`s; a rule left empty by that filter is dropped — this is the registry-reload
path, distinct from the empty-rule-stays policy for direct user actions like `removeCheck`). Any
dropped rule's id is also scrubbed from every stage's `ruleIds` in the same update, so a stage
never keeps a stale reference to a rule the reload just removed.

## Project file persistence

`QcRuleState.nextLocalCheckId` is **not** serialized to project files (`projectExport`) —
recomputed on load as `max(checks.map(c => c.localId)) + 1` (or `0` if `checks` is empty), same
as on `loadRegistry`'s own rule construction. `CheckInstance.localId` itself **is** serialized
(plain `number`, JSON-native) — but is not guaranteed stable across a save/load round-trip;
the only contract is uniqueness within its rule's `checks` at any given moment, not identity
across time.

`RepairStageState[]` is serialized as `quality.stages` (`{ id, name, ruleIds, disabled, collapsed }[]`), a
flat sibling of `quality.rules` — plain structure, nothing computed on load. Two load-time cases:

- **`quality.stages` key absent** (file saved before GitHub issue #65): recovery synthesizes one
  stage containing every loaded rule's id, in `rules` array order — `{ id: "stage_1", name: "Stage 1",
  ruleIds: rules.map(r => r.id), disabled: false, collapsed: false }`. This satisfies "every rule belongs to exactly
  one stage" by construction, so no further validation is needed for this path. This is *not* a
  registered file migration (see this repo's "no migrations without an explicit user request"
  policy) — it's a same-shape default-fill for a field that plainly didn't exist yet, the same
  pattern `repairMaxIterations`/`ruleDisabled` already use in this file for their own
  pre-existing-field gaps.
- **`quality.stages` key present**: each entry's `disabled` defaults to `false` if absent (files
  saved before the whole-stage toggle existed — same pattern as `ruleDisabled`'s own default in
  `validateQcRule`); `collapsed` (GitHub issue #320) likewise defaults to `false` if absent, same
  pattern. The list is then validated for three integrity properties, each a hard parse
  error (not a silent recovery) if violated — a `quality.stages` key that exists but is
  inconsistent means the file is corrupted, not merely old: (1) no `ruleId` appears in two
  different stages' `ruleIds`; (2) every `ruleId` in every stage's `ruleIds` resolves to a rule
  actually present in `quality.rules`; (3) every rule in `quality.rules` appears in at least one
  stage's `ruleIds`. Together (1)+(3) mean every rule appears in **exactly** one stage.

`QcRuleState.collapsed` (GitHub issue #320) is serialized as `quality.rules[].collapsed`, same
default-`false`-if-absent recovery as the fields above (`validateQcRule`).

`QcRuleState.name` is serialized as `quality.rules[].name`. A missing or explicit `null` name is
loaded as `null`; the UI resolves the fallback label from the rule's current issue kind and locale.

## Generate pipeline

Each `CheckInstance.params` is sent inline as part of its `CheckInstanceConfig` — there is no
separate global params dict crossing the wasm boundary. The WASM runner reads param values as
strings, parses them per check. Unknown params are ignored; missing params fall back to
descriptor defaults. Values are clamped server-side.

`buildGenerateConfig` (`generationSlice.ts`):

1. Filters out every stage with `disabled: true` entirely — a disabled stage is absent from `stages: StageConfig[]`, not sent as an entry with an empty `rules: []` (that shape means "stage exists but nothing to dispatch", a different thing from "stage doesn't exist for this run").
2. Builds `stages: StageConfig[]` from the remaining (enabled) stages, one entry per stage, **in `state.stages` order** — order is significant now (see `moveRule`'s doc comment above and `repair.md`'s "Stages" section for why).
3. Within each stage: excludes `ruleDisabled` rules entirely from that stage's `rules`, and also excludes any remaining rule left with zero *effective* checks (every member `CheckInstance.disabled`, or `checks` already empty) — same "as if never selected" treatment, since core's `build_qc_and_repair` rejects a rule with an empty `checks` array outright ("rule `<id>` has no checks"). Neither exclusion sends the rule as `strategy: null` (that shape means something different — see below). **Every** remaining rule is sent, including ones with no strategy or with `disabled: true` (`strategy: null` for those, not an omitted entry). The wasm layer needs the rule's check composition to merge/attribute issues correctly even when nothing repairs them — see `Specs/repair.md`. Each rule's `checks` is filtered to its non-`disabled` members, then mapped to `CheckInstanceConfig[]` via `c => ({ local_id: c.localId.toString(), type_id: c.typeId, params: c.params })` — order preserved from `QcRuleState.checks`, never resorted, so serialization stays deterministic. `localId` is a `number` in the store but crosses the wasm boundary as a `string` (`CheckInstanceConfig.local_id: string`) — the numeric type never crosses; only this conversion point.
4. For a rule with a strategy: resolves the strategy's param overrides from that rule's `strategyParams`, filtered to keys the strategy descriptor actually declares.
5. A stage left with an empty `rules` array after step 3's filtering is sent as-is (`{ id, name, rules: [] }`) — core treats a stage with no dispatchable rules as a trivial degenerate case (see `repair.md`'s "Stages" section), no special-casing needed here.

See `quality_control.md`'s "StageConfig"/"QcRuleConfig" sections for the wasm-side shapes this maps onto, and `repair.md`'s "Stages" / "QcRule and rule-based RepairEngine" sections for how core turns it into a `RepairEngine`.

## Issue rendering: IssuesBlock / IssueBubble

`IssuesBlock` (`components/IssuesBlock.tsx`) renders the post-generation issue list (`MazeSnapshot.issues`, `IssueDto[]` — see `quality_control.md`'s "IssueDto" section), separately from the rule-configuration UI above (`QualityCanvas`/`RulesColumn`).

**One bubble per contributing check, not per issue.** A merged `IssueDto` can have multiple entries in `source_checks` (e.g. `min_loop_length` and `max_loop_length` both flagged cycles in the same `invalid_loop` issue, or two `min_region_count` instances in the same `missing_regions` issue — see `quality_control.md`'s "Dedup interaction"). `IssuesBlock` flat-maps each issue into one `IssueBubble` per source check, so each reads as a distinct, specific message rather than one generic bubble covering both reasons. An issue with no source check (currently only `cycle_analysis_overflowed`, not a toggleable `Check<T>`) renders as a single bubble with `sourceCheck: null`.

**Per-bubble label**: `resolveIssueSourceLabel(kind, typeId, issue.details[sourceCheck])` (`issueRegistry.ts`) looks up a check-**type**-specific formatter in `DETAIL_LABELS`, passing that check's own slice of `IssueDto.details` (raw values only, e.g. `{"threshold": "100"}`) to build a localized message via paraglide (e.g. `issue.invalid_loop.max_loop_length_label`: "Loop longer than {max_loop_length} tiles"). `typeId` is resolved from `issue.source_check_types[sourceCheck]` when there is a source check (or falls back to `issue.kind` when there isn't, e.g. `repair_limit_reached`) — `DETAIL_LABELS` is keyed by type id, not by the opaque per-instance `sourceCheck` composite id, since two instances of the same type (GitHub issue #60) format identically. Falls back to the kind's generic label (`resolveIssue(kind).label`) when `typeId` has no `DETAIL_LABELS` entry or no details were recorded. `console.error`s when a check reports non-empty `details` but has no `DETAIL_LABELS` entry — a registry-didn't-keep-up-with-core gap, same class of mistake `resolveCheckKind` warns about for multi-kind checks.

**Per-bubble highlight**: `IssueDto.payload` is a tagged union (`IssuePayloadDto`, `quality_control.md`'s "IssueDto" section) — the web side narrows on `payload.kind`. When `payload.kind === "invalid_loop"`, `payload.edges` is keyed by source check id (`Record<string, [number,number][][]>`), not one flat list — hovering one bubble (`setHoveredIssueLoopEdges`) highlights only the cycles *that check* flagged, not every contributing check's cycles combined. Built in `build_analytics_snapshot` (`maze-wasm/src/analytics.rs`) by looking up each invalid cycle's canonical key in `InvalidLoopIssue.invalid_sources` to find which check(s) it belongs to. `region_needs_expansion` issues follow the same pattern via `payload.kind === "region_needs_expansion"` / `payload.nodes`. `invalid_teleport` and `invalid_one_way` follow the same per-source-check-keyed-edges shape via `payload.groups`.

Two highlight *shapes* exist, chosen per payload kind by what best reads as "these are the problem": thin directed edges (loop cycles, teleport pairs, one-way edges) are drawn as **lines** via `setHoveredIssueLoopEdges`; node-set issues (regions, split tiles) are drawn as filled **region contours** via the shared coordinate warning layer (`setHoveredCoordinateWarning`). `invalid_vertical_passage` (`payload.kind === "invalid_vertical_passage"`, `payload.groups: Record<string, IssueEdgeGroupPayload[]>`, GitHub issue #395) uses the region-square shape despite carrying edges, not a node list — a vertical passage connects two floors at the same x-y point, so a line between its endpoints reads as a stray diagonal rather than "these cells have a problem". `IssuesBlock.tsx` flattens each visible group's edge endpoints into **one deduplicated node set** (not one region-group per edge) before calling `setHoveredIssueRegionGroups` — `RegionHighlightRenderer` fills/strokes each group in `regionGroups` independently, so a node shared by two flagged pairs (e.g. two proximity checks through the same passage) would otherwise be filled/stroked twice. The debug-tree narrator (`algorithmRegistry.ts`'s `issueHighlightTarget`) still renders `InvalidVerticalPassage` with the line/"cycle" shape, unchanged from teleport/one-way — only the Analytics `IssuesBlock` panel uses the region-square treatment.

Adding a new check that should render a specific message (not just the generic kind label) requires: the check attaching detail(s) via `Issue::with_detail` (core), and a `DETAIL_LABELS[check_id]` entry plus matching paraglide message key(s) here (web) — there is no automatic wiring between the two.

## Scenario stage (GitHub issue #1164)

`RepairStageState.scenario` marks a stage that holds no rules and runs the scenario generation (`quality_control.md`, "Scenario stage"). The initial `stages` are the scenario stage followed by the default rule stage (the default rules go there, so the waypoint validation runs after the scenario stage) (named "Scenario implementation" in the UI, drawn on a translucent accent tint; its add button is secondary and shares a row with "Add stage") (`newScenarioStage`, named "Scenario", then "Scenario N"). The stage is moved, renamed, disabled and removed like any stage; RulesColumn hides its "Add rule" button and shows a hint instead, and has an "Add scenario stage" button (`addScenarioStage`). `buildGenerateConfig` sends `scenario: true` with `rules: []`. A project saved before the stage existed loads without one (no silent migration), so it gets no start and finish from generation. `validateQcStage` keeps `scenario: true`.
