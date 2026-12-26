# MazeMeta

Semantic annotations attached to a maze after generation. Stores identities of special nodes that are not part of the graph structure itself, and the scenario (GitHub issue #1156, "Scenario" below).

## Structure

```rust
pub struct MazeMeta {
    pub start: Option<NodeId>,
    pub finish: Option<NodeId>,
    pub scenario: MazeScenario,
}
```

`start` and `finish` are `Option` — absent until explicitly assigned by a repair strategy. `scenario` is empty unless `build_maze` was given some.

## Invariants

- `start` and `finish` are expected to differ when both are `Some`. This is not enforced by the type; it is the responsibility of the strategies that assign them.
- `MazeMeta` does not own or reference graph nodes. It holds `NodeId` values only. Validity (i.e. the node actually exists in the graph) is not checked by `MazeMeta` itself; repair keeps it valid — removing or replacing a start/finish node moves the endpoint onto the point's surviving node (see `repair.md`, "Node removal is graph+field atomic").
- `scenario` never references a node or edge that is gone from the graph (see "Scenario lifecycle").

## Construction

```rust
MazeMeta::empty()  // start/finish None, scenario empty
```

Test code that builds a `MazeMeta` literal writes `MazeMeta { start, finish, ..MazeMeta::empty() }`.

## Lifecycle

`MazeMeta` is created empty inside `Maze::new`, then populated by `build_maze` (preset start/finish, scenario) and by repair strategies during the pipeline run:

```
generate_maze(graph, field, seed, start_node)
MazeScenario::resolve(spec, &graph, &field)   // after generation, before build_maze
build_maze(field, graph, seed, qc_engine, preset_state, limits, preset_start, preset_finish, scenario, ...)
  → Maze::new(field, graph)          // MazeMeta::empty() inside
  → meta.start/finish/scenario = preset values
  → QC + Repair loop
  → meta fields assigned by strategies
```

## Scenario (GitHub issue #1156)

Core-level foundation for the scenario, the description of the playthrough state of a maze (epic #1155): scenario variables, node events, passage events and passage conditions (a passage is available to the player only while its condition on the variables holds). More parts may join the scenario later. `maze-core/src/scenario.rs` holds the model and the evaluator. **Analysis does not read it** (see "Limitations").

### Data

- **Variables** — `ScenarioVar { id: ScenarioVarId(u32), initial: i32 }`. All numbers are `i32` (they fit a JS `number`).
- **Scenario events** — per node or per directed passage, `ScenarioEvent { id: ScenarioEventId(u32), var, delta: i32, apply: EveryVisit | FirstVisit }`. `id` names the event for editing (see "Editing API"); it is never an index and does not shift when another event goes. `+X` / `-X` is the sign of `delta`. `EveryVisit` applies on each entry into the node, `FirstVisit` only on the first one. All `FirstVisit` events of a node fire together on its first entry (one bit per node). The same event on a **passage** applies each time the passage is taken (`EveryVisit`) or only the first time it is taken (`FirstVisit`; one bit per passage, shared by all its `FirstVisit` events, independent of the target node's bit). Taking a passage `A→B` applies the passage's events first, then those of `B`, as one step (see "Player state and semantics"). Node and passage events share one `ScenarioEventId` space and one `MAX_EVENTS` budget.
- **Conditions** — per directed passage, a `Condition`: `Compare { var, op, value }` with `CmpOp` `Lt Le Gt Ge Eq Ne` (`> >= < <= == !=`), and composites `All`, `Any`, `Not`. Empty `All` is true, empty `Any` is false. `CmpOp` is separate from `comparison::Comparison`, which is the QC checks' `u32`/`f64` operator and has no `Ne`.

### Input and resolved form

- `ScenarioSpec<N = NodeId>` is the declarative document: `variables`, `node_events: Vec<(N, Vec<ScenarioEvent>)>`, `edge_events: Vec<(EdgeKey<N>, Vec<ScenarioEvent>)>`, `edge_conditions: Vec<(EdgeKey<N>, Condition)>` (`EdgeKey { from, to, kind }`), and the id counters `next_variable_id: u64` / `next_event_id: u64`. `N` names a node: `NodeId` for `resolve`, the normalized wire point (`EndpointKey`) for the editor, which has no field. Several `node_events` (or `edge_events`) entries for one node (passage) merge in arrival order in `resolve`; the editor's `normalize` merges them in place (see below). A passage may carry events and a condition independently; they are separate lists.
- `ScenarioSpec::validate()` checks everything that needs no graph: the limits, a repeated `ScenarioVarId`, `ScenarioEventId` or passage key, an undeclared variable (in an event or a condition), the depth and size of each condition and the total size of all of them. `resolve` and every edit run it, so a spec built by hand cannot skip a rule the wire layer enforces.
- `MazeScenario` is the resolved form kept in `MazeMeta.scenario`, built only by `MazeScenario::resolve(&spec, &graph, &field)`: variables dense in ascending `ScenarioVarId` order, `node_events: BTreeMap<NodeId, _>`, `edge_events: BTreeMap<EdgeId, _>` (read through `edge_events(edge) -> &[ScenarioEvent]`), `edge_conditions: BTreeMap<EdgeId, Condition>`, plus the first-visit slot tables (nodes, then passages) and a version. Fields are private. Equality includes the version, so two separate `resolve` calls on one spec are not equal.
- `resolve` fails (`ScenarioConfigError`) on whatever `validate` rejects (`DuplicateVariable`, `DuplicateEvent`, `DuplicatePassage`, `UnknownVariable`, the limits), a node outside the field (`UnknownNode`) and a passage `(from, to, kind)` the graph does not have (`MissingEdge`) — for passage events exactly as for passage conditions. Nothing is silently dropped. Two spec keys that map to one `NodeId` are the same passage: `DuplicatePassage`, never an overwrite.
- Limits: `MAX_CONDITION_DEPTH` 16 (a lone comparison is depth 1), `MAX_CONDITION_NODES` 256 per condition, `MAX_VARIABLES` 64, `MAX_EVENTS` 1024 (node and passage events together), `MAX_PASSAGES` 4096 (for condition entries, and separately for passage event entries), `MAX_TOTAL_CONDITION_NODES` 8192 (summed over all passages, so a config that travels whole through every edit cannot grow without bound). Depth and size are measured iteratively with early exit, so an arbitrarily deep input cannot overflow the stack.

### One `EdgeId` is one direction

`Graph` edges are directed. A two-way passage, a teleport pair, a vertical passage and an elevator fan are separate edges per direction (`add_bidirectional_edge` returns two ids). A condition on `A→B` says nothing about `B→A`. A "both directions" shortcut belongs to the authoring layer (web), which expands it into two conditions; core and wire know nothing of it. `EdgeKey` is the same triple `Graph::add_edge` deduplicates by, so a live edge has exactly one key and one `EdgeId`.

### Scenario lifecycle

A condition or event belongs to an existing edge, an event also to an existing node. When the graph loses one, its scenario data go from the meta immediately; there are no dormant conditions, and a re-added edge has a new `EdgeId` and starts unconditioned.

- `MazeScenario::prune_dangling(&graph) -> usize` drops events of nodes not in the graph (`Graph::contains_node`) and conditions and events of edges that no longer exist, recomputes the first-visit slots and replaces the version if anything was dropped. O(1) when nothing is referenced.
- `apply_commands_scoped` calls it after a successful `RemoveEdge`, `RemoveEdgeBetween`, `RemoveEdgeWithReverse`, `RemoveTeleportWithReverse`, `RemoveVerticalPassageWithReverse`, `RemoveNode` or `ReplacePointNodes` (next to the start/finish retarget). A declined command does not touch the meta. `Add*`, `SetStart`, `SetFinish` do not call it. Members of an `Atomic` group go through the same loop, so each committed member prunes itself; a declined group never reaches the real maze, and `Maze::draft()` clones the meta, so a rehearsal prunes only its copy. Replacement nodes created by `ReplacePointNodes` do not inherit anything.
- `Maze::remove_node_at` calls it too.
- Repair and QC are free to remove conditioned edges and nodes (as they remove teleports); nothing is locked or protected because of a condition.
- No `QcEvent` is emitted for the cleanup (the scenario is outside the debug tape).

### Player state and semantics

`PlayerState { values, fired, version }` is `Clone + Eq + Hash`, compact for a future solver's visited set. `fired` holds one bit per node with `FirstVisit` events, then one per passage with them.

- `PlayerState::start(&scenario, start_node)` = initial values, then the start node is entered like any node, so its events apply.
- `enter(&scenario, node)` applies the node's events in stored order, skipping fired `FirstVisit` ones. It is atomic: values are computed in a copy with `checked_add`; on overflow it returns `ScenarioError::Overflow(var)` and neither `values` nor `fired` change. There is no saturating arithmetic.
- `traverse(&scenario, edge, target)` takes a passage into `target`: the passage's events apply first, then the target node's, in one atomic step (an `Overflow` in either leaves values and fired bits untouched). It does not check the passage's condition (`condition_satisfied` does) nor that `edge` leads to `target`. `enter` is `traverse` without a passage, so it never applies passage events: a solver uses `enter` for the start and `traverse` for every move.
- `condition_satisfied(&scenario, edge_id)` checks only the condition: a passage with none is satisfied, and whether the edge exists is not looked at. `eval(&scenario, &condition)` evaluates any condition; it is recursive, so the condition must respect `MAX_CONDITION_DEPTH` (every condition kept by `resolve` does).
- **The condition is evaluated on the state before the passage is taken; the passage's events, then the target node's, apply on the move.** So with `+1` on node B (or on the passage `A→B` itself) and a condition `v >= 1` on `A→B`, the passage stays shut on the first attempt.
- `ScenarioVersion` identifies one state of a `MazeScenario`. It comes from a global counter, is fresh on every `resolve` that holds anything and on every `prune_dangling` that drops something, and `Clone` keeps it. An empty model has `ScenarioVersion::EMPTY`. A `PlayerState` made for another version is rejected with `ScenarioError::StaleState` by every operation. Two drafts pruned independently get different versions even if they performed the same number of mutations.

### Wire (`maze-runner`, `maze-wasm`)

`GenerateConfig.scenario: ScenarioConfigDto` (`maze-runner/src/scenario_dto.rs`, TS mirror in `maze-web/src/wasm/types.ts`):

- `variables: [{ id, initial }]`
- `node_events: [{ node: PresetEndpointDto, events: [{ id?, var, delta, apply: "every_visit" | "first_visit" }] }]` — `id` is optional on input and always present on output; events without one (a config saved before ids existed, or the fixture `issue-1156-scenario.json`) get ids in input order, counting from past the largest id given and the counter, so an assigned id never meets a given one.
- `passage_events: [{ from: PresetEndpointDto, to: PresetEndpointDto, kind: "basic" | "teleport" | "vertical_passage" | "elevator", events: [{ id?, var, delta, apply }] }]` — the events of one directed passage, same event format as `node_events`; optional on input (default empty), always present on output. Missing `id`s are assigned from one counter over node events, then passage events. Errors name `scenario.passage_events[i]`.
- `passages: [{ from: PresetEndpointDto, to: PresetEndpointDto, kind: "basic" | "teleport" | "vertical_passage" | "elevator", condition: ConditionDto }]` — one directed passage per entry.
- `next_variable_id`, `next_event_id` — the id counters; optional on input (start from 0 and catch up with the ids in use), always present on output.

`ConditionDto` is flat: `{ nodes, root }` with tagged nodes `compare {var, op, value}`, `all {children}`, `any {children}`, `not {child}`, `op` one of `lt le gt ge eq ne`. Children are indices strictly smaller than the parent's; it is a tree, not a DAG: every node but the root is the child of exactly one parent, the root is the last node, there are no orphans. Anything else is an error. Conversion to `ScenarioSpec` is a single forward pass (no recursion), and the node-count and depth limits are checked before the tree is built.

Endpoints resolve like every other preset endpoint (`PresetState::resolve_endpoint`). The run resolves the config against the graph after generation and before `build_maze` (`runner::stages::resolve_scenario`), and any failure — unresolvable endpoint, duplicate, limit, a passage the graph lacks — fails the run with a `scenario...` message.

### Editing API (GitHub issue #1156)

Every operation on the conditions — add and remove a variable, add and remove an event (on a node or on a passage), put and remove a passage condition — is a method of `ScenarioSpec<N>` (`maze-core/src/scenario.rs`) and a stateless wire call, so the web reaches it through WASM. `MazeScenario` stays an immutable value: the live `Maze` is not mutated, and wasm holds no `Maze` between calls (generate and post-edit rebuild everything from the config). A later post-edit applies ops to the config and calls `resolve`.

### Operations

All return `Result<_, ScenarioEditError>` and are all-or-nothing: the op runs on a normalized copy, the copy is `validate`d, and only then does it replace the spec. After an error the spec is unchanged, counters included.

| Op | Result |
|----|--------|
| `add_variable(initial) -> ScenarioVarId` | id from `next_variable_id` |
| `set_variable_initial(id, initial)` | `UnknownVariable` |
| `remove_variable(id) -> RemovedByCascade { events, passages }` | cascade, see below |
| `add_event(node, var, delta, apply) -> ScenarioEventId` | id from `next_event_id`; appended to the end of the node's list, so application order is kept |
| `add_passage_event(passage, var, delta, apply) -> ScenarioEventId` | same id counter as `add_event`; appended to the end of the passage's list |
| `update_event(id, delta, apply)` | node or passage event; in place: id, owner, variable and list position stay; another variable or owner is remove + add |
| `remove_event(id)` | node or passage event; an owner left without events loses its entry |
| `set_passage_condition(key, condition)` | adds, or replaces in place the passage's condition |
| `remove_passage_condition(&key)` | `UnknownPassage` |

`ScenarioEditError`: `Invalid(ScenarioConfigError)` (whatever `validate` rejects, or `UnknownVariable` for an op naming an undeclared one), `UnknownEvent(ScenarioEventId)`, `UnknownPassage`, `IdsExhausted`.

### Cascade

`remove_variable` removes the variable, every event that changes it (on nodes and on passages), and every passage condition that mentions it anywhere in its tree — the whole condition goes, not just the comparison. The result lists the removed `ScenarioEventId`s and passage keys. A passage that loses its condition is unconditioned afterwards, not closed: removing a variable can open passages.

### Ids

`ScenarioEventId` and `ScenarioVarId` are issued by the spec from `next_event_id` / `next_variable_id`. The counters are `u64` so that issuing `u32::MAX` leaves a representable "exhausted" state (`IdsExhausted`) instead of overflowing. A counter only grows, and `normalize` catches it up to `max(counter, largest id + 1)`, so an id given out is not given out again — by the same document. The guarantee is no wider: the counters live in the config, so an undo that restores an earlier config restores its counters, and an id issued in the abandoned branch may be issued again in the new one. A client that needs uniqueness across undo keeps its own maximum.

### Storage order

`node_events` lists nodes by first appearance, one entry per node, never empty, events of a node in application order; `edge_events` follows the same rules per passage. `edge_conditions` is in insertion order, a replacement keeps its place. `normalize()` brings any loaded spec to that form (merges repeated nodes, drops empty entries, catches the counters up) and runs before every edit, so the config an edit returns is canonical.

### What the edit does not check

An edit sees the config only, never the field or the graph. Whether a node or a passage exists is checked when a run resolves the config (`UnknownNode`, `MissingEdge`), exactly as for generation. The condition trees are re-encoded on output, so node indices inside a returned `ConditionDto` may differ from the ones sent: the caller takes the config from the answer.

### Wire (`maze-runner/src/runner/scenario_edit.rs`, `maze-wasm/src/scenario.rs`)

`scenario_edit({ scenario: ScenarioConfigDto, op })` returns `{ scenario, variable?, event?, removed_events, removed_passages }` — the whole new config, the id the op created, and what a `remove_variable` cascade took. The error is a string holding the JSON of `ScenarioErrorDto { code, ... }`. TS: `editScenario(scenario, op)` and `ScenarioError` in `maze-web/src/wasm/mazeService.ts`.

`op` is tagged by `type` (`kind` is taken by the passage's edge kind): `add_variable {initial}`, `set_variable_initial {id, initial}`, `remove_variable {id}`, `add_event {node, var, delta, apply}`, `add_passage_event {from, to, kind, var, delta, apply}`, `update_event {id, delta, apply}`, `remove_event {id}`, `set_passage_condition {from, to, kind, condition}`, `remove_passage_condition {from, to, kind}`.

Codes: `too_many_variables`, `too_many_events`, `too_many_passages`, `too_many_condition_nodes`, `duplicate_variable {var}`, `duplicate_event {id}`, `duplicate_passage`, `unknown_variable {var}`, `unknown_event {id}`, `unknown_passage`, `condition_too_deep`, `condition_too_large`, `ids_exhausted`, `invalid_condition {message}` (the condition sent with the op is not a well-formed flat tree), `invalid_config {message}` (the config sent does not convert).

Nodes are compared by a normalized key: level 0 is the same as no level, while no `slot` (the point's original node) is not the same as slot 0. Two keys that name different wire nodes but resolve to one `NodeId` are caught later by `resolve`.

**Ops run strictly in sequence**, each on the config of the previous answer. The call is stateless, so two ops sent on the same config both start from it and the second answer drops the first one's change.

### Output after generation (GitHub issue #1156)

A run returns the scenario its maze kept, whoever created them, so a client sees (and can edit) variables, events and conditions it never declared. The output is `maze.meta.scenario` after repair: every variable, plus the events and conditions that survived `prune_dangling`. It is the same `ScenarioConfigDto` as the input, canonical (ids and both counters filled in), so it goes straight into `editScenario` or back into `GenerateConfig.scenario`.

- Core: `MazeScenario::to_spec(&graph)` writes the model back as a `ScenarioSpec` (passages named by `EdgeKey`, edges the graph no longer has skipped). `MazeScenario` keeps the id counters of its spec, caught up with the ids in use, so the output can carry on without reusing an id. `ScenarioSpec::try_map_nodes` renames every node reference (`NodeId` to wire endpoint) and stops at the first error.
- Naming nodes: `PresetState::node_endpoints(field, cell_to_xy)` is the inverse of `resolve_endpoint`: the original node of a point is `slot: None`, a split node carries its declared slot id, `level` is `None` for level 0. Positions in `nodes_at` shift when repair removes a node, so the map is taken from the field BEFORE `build_maze` (`stages::scenario_endpoints`, free when the model references nothing) and applied to the model after it (`stages::scenario_output`, built on `ScenarioConfigDto::from_resolved`). A node absent from the map makes `scenario_output` an `Err` naming the node.
- Runner: `MazeRunResult.scenario_config`.
- WASM: `GenerateResult.scenario()` (`maze-wasm/src/result.rs`) returns the serialized config, set with `with_scenario`. It is not part of `MazeSnapshot`: the snapshot DTOs are generated from `maze-wasm/src/dto.rs`, and `ScenarioConfig` is hand-written in `types.ts`.
- Web: `generateMaze(...)` returns `scenario` next to `snapshot` and `debugTape` (checked by `validateScenario`).

## Limitations

- **Analysis ignores the scenario.** The nav graph, routing, reachability and QC checks treat every passage as available. Whether a conditioned maze is solvable is not checked.
- A conditioned edge must exist in the graph when `resolve` runs. Generation does not know about the scenario, so until it is integrated into generation, the passage should be a preset edge (a generated one may or may not exist for a given seed → `MissingEdge`).
- The editing API changes the config only, never a live maze; its answer is the next config, which the web feeds back into `generate` (or into the next edit).
- Post-edit does not accept the scenario, so the output of a generation is not carried into a post-edit yet; that input is deferred.
- A node that has no preset endpoint (one split off by generation instead of declared in `split_points`) cannot be named in the output. A condition or event that still hangs on such a node makes the run fail with `scenario: node N has no preset endpoint` instead of being dropped silently.
- No `QcEvent` for the cleanup; no web UI.

## Future Extension

New semantic annotations (regions, checkpoints, difficulty zones) are added as explicit fields, not as generic storage. Optional ones follow the `Option<T>` pattern; collections follow `MazeScenario`: a resolved type with private fields, built by one validating constructor.
