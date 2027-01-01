# Quality Control

A read-only analysis pass that detects problems in a `Maze` and produces a list of `Issue` values. Runs before and after each repair iteration in the pipeline.

## Core Concepts

### IssueKind

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum IssueKind {
    MissingEndpoints,
    UnreachableFinish,
    InvalidLoop,
    InvalidLoopGroup,
    MissingLoops,
    CycleAnalysisOverflowed,
    RepairLimitReached,
    ScenarioPlacementSkipped,
    ExcessiveSccCount,
    RegionNeedsExpansion,
    RegionNeedsShrink,
    MissingRegions,
    InvalidTeleport,
    TeleportGroupProximity,
    MissingSplitTiles,
    InvalidSplitNode,
}
```

`LoopDistanceFromStartCheck`/`LoopDistanceFromFinishCheck` (below) reuse `InvalidLoop` — no new `IssueKind` variant, same as every other check flagging cycles invalid for a check-specific reason.

`InvalidLoopGroup` is a distinct kind from `InvalidLoop`, not a reuse — mirrors `TeleportGroupProximity`'s split from `InvalidTeleport` (below). Where `InvalidLoop` flags a single cycle invalid on its own terms, `InvalidLoopGroup` flags cycles selected as part of a group-level decision across every loop on the field (currently `MaxLoopDensityCheck`'s excess field-density and `MaxLoopsCountCheck`'s excess independent-loop count). Carries `InvalidLoopGroupIssue` — `invalid: Vec<Vec<EdgeId>>`/`valid: Vec<Vec<EdgeId>>` (direct cycle lists, not `InvalidLoopIssue`'s `all`/index scheme) plus `invalid_sources`, see that type's doc comment. Every producing check flags the *entire* field-wide cycle set invalid at once when it fires (no partial selection at the check level) — see GitHub issue #183. `InvalidLoopGroupSelectStrategy` (see `Specs/repair.md`'s "Built-in Strategies") is the registered repair strategy: it samples a subset of the flagged cycles and delegates breaking each one to a nested `INVALID_LOOP` strategy.

`MissingLoops` mirrors `InvalidLoop`'s role, but for a missing-count condition (too few loops overall) instead of a specific invalid cycle — currently produced by `MinLoopsCountCheck`/`MinLoopDensityCheck`; future checks needing more loops added may reuse this kind rather than inventing a new one.

`MissingSplitTiles` mirrors `MissingLoops`'s role, but for a deficit in the count of split tiles (GitHub issue #247, part of epic #246) instead of loops — currently produced by `SplitCountCheck`/`SplitDensityCheck`. Carries `MissingSplitTilesIssue { missing: u32 }` — same "just the deficit count" shape as `MissingLoopsIssue`/`MissingRegionsIssue`, see "Built-in Checks" below. Repaired by `AddSplitStrategy` (see `repair.md`).

`InvalidSplitNode` — see GitHub issue #250, part of epic #246. A single split node (any node of a split tile, slot-0 included) is invalid for some check-specific reason — currently `SplitNodeConnectionCountCheck` (the node's connection count, filtered by direction, compares against a configured threshold). Distinct from `InvalidSplitTile`: that kind's unit of work is a whole tile (`SplitTileNodes`), this one's is a single node (`NodeId`) — a check here may flag slot-0 itself (epic #246's "slot-0 is not otherwise special" rule), but the registered repair strategy (`RemoveSplitNodeStrategy`) still never removes it, mirroring the hard constraint every strategy in this epic shares. Carries `InvalidSplitNodeIssue { invalid: Vec<NodeId>, .. }` — see that type's doc comment.

`InvalidSplitNodeConnectionGroup` — see GitHub issue #251, part of epic #246. A field-wide/relationship condition over a split tile's own outgoing connections: too many of them (from different nodes of the same split) converge on the same single outside neighbor, or go out through the same tile face direction. Distinct from both `InvalidSplitNode` (a single node's own connection *count*) and `InvalidSplitTile`/`InvalidSplitTileGroup` (excess node *count*, not excess *connections*). Produced by `SplitNodeConnectionPerNeighborCheck`/`SplitNodeConnectionPerFaceCheck` — distinct check types, same "no dual-metric check" rationale as `OneWayGroupGeometricProximityCheck`/`OneWayGroupGraphProximityCheck`. Carries `InvalidSplitNodeConnectionGroupIssue { groups, invalid_sources, .. }` — a type alias onto the generic `InvalidGroupIssue<SplitNodeConnectionGroupKind>` shape (`Element = EdgeId`), same as `InvalidOneWayGroupIssue`/`InvalidTeleportGroupIssue`. Repaired by `SplitNodeConnectionGroupSelectStrategy`, which delegates each candidate connection's removal to a nested `INVALID_SPLIT_NODE_CONNECTION` strategy (`RemoveSplitNodeConnectionStrategy`) — mirrors `OneWayGroupSelectStrategy`'s shape.

`InvalidSplitRoute` — see GitHub issue #277, part of epic #246. Flags a whole traversal *route* (an ordered sequence of edges), not a single node, a single connection, or an unordered group: a graph path shorter than a configured minimum detour connecting two nodes of the same split tile, suggesting the split doesn't meaningfully separate its own paths. Distinct from `InvalidSplitNodeConnectionGroup` (an earlier design iteration of the same check carried only the path's two endpoint edges as a proximity-style pair; superseded because a repair strategy needs the *whole* path to be able to cut any edge along the way, not just the two ends). Carries `InvalidSplitRouteIssue { routes: Vec<Vec<SplitRouteEdge>>, invalid_sources, .. }` where `SplitRouteEdge = (EdgeId, bool)` — the `bool` marks an edge incident to the split tile the route was found for (`from`/`to` resolves to that tile's own point). `routes`' order is significant (a route is a path, not a set) and, unlike every cycle/group `Issue` type, entries are deduplicated by *exact* sequence identity on merge, never by edge-set — two different routes sharing edges (or the same edges in a different order) are kept as distinct entries. Produced by `SplitNodeConnectionTraversalDistanceCheck`. Repaired by `SplitRouteCutStrategy`.

`MissingVerticalPassages` mirrors `MissingLoops`'s role, but for a deficit in the count of `EdgeKind::VerticalPassage` edges (floor-to-floor connections — see `Specs/floors.md`) instead of loops — see GitHub issue #343. Currently produced by `MinVerticalPassageCountCheck`/`MinVerticalPassageRatioCheck`. Carries `MissingVerticalPassagesIssue { missing: u32 }`, the same scalar deficit shape as `MissingTeleportsIssue`/`MissingLoopsIssue`/`MissingSplitTilesIssue`. Repaired by `AddVerticalPassageStrategy` (see `repair.md`).

`InvalidVerticalPassage` mirrors `InvalidTeleport`'s role, but for a single `VerticalPassage` edge flagged invalid instead of a teleport — see GitHub issue #343. Unlike every other per-edge `Invalid*` kind, no top-level check produces it directly: it exists purely as the mandatory nested-strategy target `VerticalPassageGroupSelectStrategy` (below) delegates each candidate edge's removal to, via a single-edge `InvalidVerticalPassageIssue` synthesized fresh per candidate — same "no check of its own, purely a delegation target" role `InvalidSplitNodeConnectionGroup`'s nested kind (`InvalidSplitNodeConnection`) plays for `SplitNodeConnectionGroupSelectStrategy`. Carries `InvalidVerticalPassageIssue { invalid: Vec<EdgeId>, invalid_sources, .. }` — same flat `EdgeId`-list shape as `InvalidTeleportIssue`, a vertical passage is a single edge, not a cycle, so there is no `all`/index-into-`all` indirection. Repaired by `RemoveVerticalPassageStrategy`.

`InvalidVerticalPassageGroup` mirrors `InvalidOneWayGroup`'s role, but for `VerticalPassage` edges instead of one-ways — see GitHub issue #343. Where `InvalidVerticalPassage` flags a single vertical-passage edge invalid on its own, `InvalidVerticalPassageGroup` flags an aggregate condition over two or more of them, none of which is individually invalid. Produced by four checks sharing the same issue shape: `MaxVerticalPassageCountCheck`/`MaxVerticalPassageRatioCheck` (maze-wide/per-floor excess count/ratio) and `VerticalPassageGroupGeometricProximityCheck`/`VerticalPassageGroupGraphProximityCheck` (proximity pairs, Euclidean vs. topological distance — kept as two distinct check types rather than one dual-metric check, same rationale as `OneWayGroupGeometricProximityCheck`/`OneWayGroupGraphProximityCheck`). Carries `InvalidVerticalPassageGroupIssue { groups, invalid_sources, .. }` — a type alias onto the generic `InvalidGroupIssue<VerticalPassageGroupKind>` shape (`Element = EdgeId`), mirrors `InvalidOneWayGroupIssue` exactly. Repaired by `VerticalPassageGroupSelectStrategy`, which delegates each candidate edge's removal to a nested `INVALID_VERTICAL_PASSAGE` strategy (`RemoveVerticalPassageStrategy`).

`MissingElevators` mirrors `MissingVerticalPassages`'s role, but for a deficit in the overall count of elevators (`elevator_core::elevator_groups` — a fully-connected two-way stop fan built by `AddElevatorStrategy`, see `repair.md`) instead of vertical-passage edges — see GitHub issue #401, part of epic #344. Whole-maze scope only: an elevator inherently spans several floors, so there is no single "checked floor" to attribute a deficit to (same rationale `MinElevatorCountCheck`'s own doc comment gives, shared with `MaxElevatorCountCheck`). Currently produced by `MinElevatorCountCheck` (absolute count below a configured minimum) and `MinElevatorDensityCheck` (count per 100 field cells below a configured minimum, cross-multiplied the same way `MinVerticalPassageRatioCheck`/`MinTeleportRatioCheck` avoid floor-rounding false negatives). Carries `MissingElevatorsIssue { missing: u32 }`, the same scalar deficit shape as `MissingVerticalPassagesIssue`. Repaired by `AddElevatorStrategy` (see `repair.md`).

### SplitNodeConnectionTraversalDistanceCheck

GitHub issue #277, part of epic #246. For each ordered pair `(a, b)` of a split tile's own nodes (`a != b`), runs a directed BFS from `a` over the raw `maze.graph` (not the corridor-compressed `NavGraph` — same "count every real hop" rationale `MissingTeleportsStrategy::bfs_distances` uses), capped at `min_detour - 1` steps with early exit once `b` is reached. If found, the whole found path is flagged as one route — every edge along it, in traversal order, each paired with whether it's incident to the split tile itself. Both directions (`a -> b` and `b -> a`) are checked independently and, when both are found short, recorded as two separate routes — directed edges mean a short path one way doesn't guarantee one the other way, and each route may need its own cut. `min_detour` (default 10) is the minimum path length a pair must clear; a path of exactly `min_detour` steps is not flagged, only strictly shorter.

`InvalidSplitNodeGroup` — see GitHub issue #252, part of epic #246. A single split tile's node count exceeds a configured maximum — distinct from `InvalidSplitNodeConnectionGroup` (excess *connections*, not excess *node count*) and from `InvalidSplitTile`/`InvalidSplitTileGroup` (whose unit of work is a whole tile collapsing back to slot-0, not picking individual excess nodes to remove from an otherwise-kept tile). Produced by `MaxSplitTileNodeCountCheck` — fixed "too many" semantics only (no generic `Comparison`, unlike `SplitNodeConnectionCountCheck`): the only registered repair strategy for this kind can only remove nodes, so a "too few" comparison would have no way to ever resolve. Carries `InvalidSplitNodeGroupIssue { groups, invalid_sources, .. }` — a type alias onto the generic `InvalidGroupIssue<SplitNodeGroupKind>` shape (`Element = NodeId`), one group per over-limit split tile, `to_remove` = excess node count over the max. Repaired by `SplitNodeGroupSelectStrategy`, which delegates each candidate node's removal to a nested `INVALID_SPLIT_NODE` strategy (`RemoveSplitNodeStrategy`) — never selects a tile's slot-0.

Each variant has a canonical string representation used in serialization and config:

```rust
impl IssueKind {
    pub fn as_str(self) -> &'static str { ... }   // "missing_endpoints", etc.
    pub fn from_str(s: &str) -> Option<Self> { ... }
}
```

Named constants alias the variants for use across crates:

```rust
pub const MISSING_ENDPOINTS: IssueKind = IssueKind::MissingEndpoints;
pub const UNREACHABLE_FINISH: IssueKind = IssueKind::UnreachableFinish;
pub const INVALID_LOOP:       IssueKind = IssueKind::InvalidLoop;
pub const INVALID_LOOP_GROUP: IssueKind = IssueKind::InvalidLoopGroup;
pub const MISSING_LOOPS:      IssueKind = IssueKind::MissingLoops;
pub const CYCLE_ANALYSIS_OVERFLOWED: IssueKind = IssueKind::CycleAnalysisOverflowed;
pub const INVALID_TELEPORT:  IssueKind = IssueKind::InvalidTeleport;
pub const MISSING_SPLIT_TILES: IssueKind = IssueKind::MissingSplitTiles;
```

`IssueKind` still exists exactly as above and remains the runtime-erased representation used for
config, DTOs, and serialization — see "Issue trait and the 12 concrete types" below for how it
relates to the type-level `Issue` design (GitHub issue #113).

`MissingRegions` mirrors `MissingLoops`'s role, but for a deficit in the count of regions of a specific `RegionClass` (Path/Alternative/Unreachable/Trap — see "Region Classes" in `graph-analytics.md`) instead of overall loop count — currently produced only by `MinRegionCountCheck`.

`InvalidTeleport` mirrors `InvalidLoop`'s role, but for a `Teleport` edge (`EdgeKind::Teleport`) flagged invalid for a check-specific reason instead of a cycle — see GitHub issue #74. Currently produced by `TeleportDuplicatesConnectionCheck` (a regular connection already duplicates the teleport), `TeleportWaypointDistanceCheck` (the teleport's distance to a waypoint compares against a configured threshold), `TeleportGeometricLengthCheck` (the teleport's geometric length compares against a configured threshold), and `TeleportSuperHubAvoidanceCheck` (an endpoint vertex already has too many outgoing connections). Carries `IssueData::InvalidTeleports` — see that variant's doc comment. Repaired by `RemoveTeleportStrategy` (see `repair.md`).

`TeleportGroupProximity` is a distinct kind from `InvalidTeleport`, not a reuse — see GitHub issue #75. Where `InvalidTeleport` flags a single teleport edge invalid on its own, `TeleportGroupProximity` flags a *relationship* between two teleport edges (neither individually invalid). Currently produced only by `TeleportGroupProximityCheck`. Carries `InvalidTeleportGroupIssue { groups, invalid_sources, .. }` — since GitHub issue #209, a type alias onto the generic `InvalidGroupIssue<TeleportGroupKind>` shape (see the `InvalidGroupIssue<K>` writeup below), each problematic pair expressed as a two-element `groups` entry paired with `to_remove: 1`. Repaired by `TeleportGroupSelectStrategy`, which delegates to the same shared `group_select_apply` mechanics `OneWayGroupSelectStrategy` uses (see `repair.md`).

`InvalidOneWay` mirrors `InvalidTeleport`'s role, but for a one-way passage edge (`EdgeKind::Basic`, single direction — the opposite direction between the same node pair does not exist) flagged invalid for a check-specific reason instead of a teleport — see GitHub issue #198, part of the one-way management epic (#92). Currently produced only by `OneWayWaypointDistanceCheck` (the one-way's distance to a waypoint compares against a configured threshold). Carries `InvalidOneWayIssue { invalid, invalid_sources, .. }` — same `EdgeId`-list shape as `InvalidTeleportIssue`, see that type's doc comment. Two repair strategies are registered against this kind — `OneWayToPassageStrategy` (completes the flagged edge into a full bidirectional passage) and `OneWayToWallStrategy` (removes the flagged edge entirely) — a rule picks exactly one, same as any other kind with more than one registered strategy.

`InvalidOneWayGroup` mirrors `TeleportGroupProximity`'s role, but for one-way edges instead of teleports — see GitHub issue #199, generalized in #200 and #202, part of the one-way management epic (#92). Where `InvalidOneWay` flags a single one-way edge invalid on its own, `InvalidOneWayGroup` flags a *relationship*/*aggregate* condition over two or more one-way edges (none individually invalid). Produced by five checks sharing the same issue shape: `OneWayGroupGeometricProximityCheck`/`OneWayGroupGraphProximityCheck` (proximity pairs, Euclidean vs. topological distance — kept as two distinct check types rather than one dual-metric check, mirroring how `TeleportGeometricLengthCheck`/`TeleportGraphDistanceCheck` stay separate), `OneWayGroupSuperHubCheck` (per-vertex excess connection count), and `MaxOneWayCountCheck`/`MaxOneWayRatioCheck` (maze-wide count/ratio excess). Carries `InvalidOneWayGroupIssue { groups, invalid_sources, .. }`, shaped as `groups: Vec<(Vec<EdgeId>, u32)>` pairing each group's edge set with how many of its edges still need fixing, so the repair strategy can uniformly handle any group size and any per-group fix count — same generic `InvalidGroupIssue<K>` shape `InvalidTeleportGroupIssue` uses (see below), `OneWayGroupKind` in place of `TeleportGroupKind`. Repaired by `OneWayGroupSelectStrategy` (see `repair.md`).

**`InvalidGroupIssue<K>` (GitHub issue #208, extended to teleports in #209)** — `InvalidOneWayGroupIssue`/`InvalidTeleportGroupIssue` are both type aliases (`InvalidGroupIssue<OneWayGroupKind>`, `InvalidGroupIssue<TeleportGroupKind>`) onto a generic "group of elements paired with a per-group fix count" shape extracted into `quality_control::issue_kinds::group_issue`. `K: InvalidGroupIssueKind` is a zero-sized marker type selecting the instantiation — purely data: `type Element` (the type of one group member; `EdgeId` for both `OneWayGroupKind` and `TeleportGroupKind`), `const KIND` (the `IssueKind` this instantiation carries), and `const NESTED_KIND`/`NESTED_SLOT_ID` (identifying the nested-strategy slot `group_select_apply`'s caller delegates each candidate's fix to). `groups: Vec<(Vec<K::Element>, u32)>` and `invalid_sources: HashMap<Vec<K::Element>, Vec<String>>` are the same fields `InvalidOneWayGroupIssue` always had, generic over `K::Element` instead of hardcoded to `EdgeId`; `IssueMerge::merge` is the same canonical-group-key dedup/max-`to_remove` algorithm, unchanged in behavior. For `TeleportGroupKind`, every group is exactly two elements (`to_remove: 1`) — one `TeleportGroupProximityCheck`-flagged pair per group, the pair-vs-arbitrary-group-size distinction `InvalidOneWayGroup`'s five checks needed doesn't apply here.

**GitHub issue #210: nested-issue-building and candidate-invalidation moved out of `K`, into the calling strategy.** Pre-#210, `InvalidGroupIssueKind` carried `fn nested_issue`/`fn resolved_elements` as trait methods, one impl per `K`. `group_select_apply` (see `repair.md`) now takes these as ordinary closure parameters (`build_nested_issue`, `element_invalidated`) supplied by the calling `RepairStrategy::apply` instead — only the strategy has the full picture of what its own nested slot actually needs. `element_invalidated(element, nested_commands, maze) -> bool` replaces the old fixed `resolved_elements` list with a per-candidate hook: `OneWayGroupSelectStrategy` flags a candidate invalidated when it equals a removed edge id; `TeleportGroupSelectStrategy` additionally checks `Graph::teleport_reverse` against the pre-mutation `maze` snapshot, since `removed_edge_ids` never surfaces a `RemoveTeleportWithReverse` command's reverse id (GitHub issue #171's known gap). The offered `target` itself always counts as invalidated regardless of what the hook says (mirrors the old `resolved_elements` contract of always including `target`), since a nested strategy that converts rather than removes it (e.g. `OneWayToPassageStrategy`) must still retire its own budget.

**Scope note**: `InvalidLoopGroupIssue` is shaped differently (a cycle-set with `valid`/`invalid` context, not a flat group list) and is not migrated onto this shape — its own unit of fix is a cycle (`Vec<EdgeId>`), but the nested strategy cuts one *edge inside* the offered cycle, not the cycle itself, and scores that pick well only when it sees several invalid cycles at once (see `InvalidLoopScoredStrategy`'s cross-cycle `invalid_overlap` term, `repair.md`) — `group_select_apply`'s one-candidate-per-nested-call contract would force every cycle through its own isolated call, losing that cross-cycle signal. GitHub issue #210 explored this migration and reverted it for exactly this reason; `InvalidLoopGroupSelectStrategy` stays its own bespoke batch-sample implementation (see `repair.md`).

Always use the named constant — never use string literals or enum variants inline.

**Hard rule: `IssueKind` is a semantic category, not a producer id.** `InvalidLoop` means "this cycle is invalid for some check-specific reason" — it does not identify *which* check found it. Multiple checks (or multiple instances of the same check, e.g. two `LoopLengthCheck` instances with different `comparison`/`length`) can legitimately produce the same `IssueKind` for different underlying reasons; future checks may flag cycles invalid for still other reasons and reuse this same kind rather than inventing a new one per reason. Which check(s) actually contributed to a given `Issue` is tracked separately, in `Issue.source_checks` (below) — never by adding more `IssueKind` variants.

`RegionNeedsExpansion` mirrors `InvalidLoop`'s role for SCC regions: a semantic category ("this region needs to be expanded for some check-specific reason"), not tied to size specifically or to any one reason. Currently produced by `MinRegionSizeCheck` (region smaller than a configured absolute tile count) and `MinRegionRatioCheck` (region smaller than a configured share of the field), but future checks may flag a region as needing expansion for reasons unrelated to size and reuse this same kind. Carries `IssueData::RegionsNeedingExpansion` — see that variant's doc comment.

`RegionNeedsShrink` — see GitHub issue #177 — mirrors `RegionNeedsExpansion`'s role for the opposite direction: a region that needs to be shrunk for some check-specific reason. Currently produced by `MaxRegionSizeCheck`/`MaxRegionRatioCheck`. Kept a **distinct** `IssueKind` from `RegionNeedsExpansion` rather than merged via `Comparison` — see the "Comparison operator" section above: min/max region size name different corrective actions (grow vs. shrink), not the same action with a different comparison direction, so they get separate kinds, check types, and (eventually) repair strategies. **No repair strategy is registered for this kind yet** — see GitHub issue #181; a `RegionNeedsShrinkIssue` surfaces in the QC report but is never auto-fixed until that follow-up lands. Carries `RegionNeedsShrinkIssue` — see that type's doc comment.

**`CycleAnalysisOverflowed` is not a toggleable QC check** — every other kind here is produced by a `Check<T, I>` implementation the user selects via `config.checks`; this one is raised directly by `build_analytics_snapshot` (`maze-wasm/src/analytics.rs`) whenever `GraphAnalytics::cycle_analysis_overflowed` is true (cycle enumeration aborted past `MAX_SIMPLE_CYCLES` — see `graph-analytics.md`). It bypasses `QualityControlEngine` entirely: `build_analytics_snapshot` pushes `Box::new(CycleAnalysisOverflowedIssue::default())` straight into the issue list after the engine (or `issues_override`) has already run, so it surfaces unconditionally — same `IssuesBlock`/`FeatureCard` UI as any other issue, but with no corresponding `Check<T, I>` or `RepairStrategy` and no way for a user to disable it. `IssueKind::from_str` still parses it like any other kind (used to validate `config.strategies` keys), but no strategy can ever be registered against it — see `from_str`'s doc comment.

**`IndeterminateDistance` is not a toggleable QC check either** (GitHub issue #838, see `topology.md`, "Floor distance"). The geometric-distance checks (`teleport_geometric_length`, `one_way_group_geometric_proximity`, `cross_element_geometric_proximity`, `split_group_geometric_proximity`, `elevator_stop_group_geometric_proximity`, `vertical_passage_group_geometric_proximity`) measure along the surface of a glued field. A pair whose distance cannot be decided - the bracket straddles the threshold (`Unknown`, Moebius and other non-lattice gluings) or the floor has a topological-only fold (`Unsupported`) - is neither flagged nor passed: the check records it in `Maze::distance_diagnostics` (`DistanceDiagnostics`, one entry per unordered pair of representative nodes, with its `IndeterminateReason`), and `QualityControlEngine::collect_final_report` clears the collection before the final report pass and turns a non-empty one into one `IndeterminateDistanceIssue { pairs: Vec<UndecidedPair> }` (no source check, no repair strategy, warning bubble in the web UI). The payload is `IssuePayload::IndeterminateDistance { pairs }` (`IssueUndecidedPairPayload { nodes: [u32; 2], unsupported }`, wire tag `15`); hovering the bubble highlights both nodes of every pair as singleton region cells. The rule-level boolean parameter `approximate_topology` (default `false`, applies to the six checks above) switches the checks to `DistancePolicy::Approximate`: an `Unsupported` pair is then measured by the planar distance and no longer reported. `Unknown` is never approximated.

### Issue trait and the 12 concrete types

See GitHub issue #113. `Issue` used to be one concrete struct with a runtime `kind: IssueKind`
field and an `Option<IssueData>` payload — nothing in the type system connected a `Check`'s
output, a `Rule`'s configured `kind`, and the `RepairStrategy` it dispatched to, so a mismatch
between them was only ever caught (if at all) by a handful of manual
`debug_assert_eq!(issue.kind, self.handles())` calls. `Issue` is now a **trait**, with one
concrete type per former `IssueKind` variant living in `quality_control::issue_kinds`:
`MissingEndpointsIssue`, `UnreachableFinishIssue`, `InvalidLoopIssue`, `MissingLoopsIssue`,
`CycleAnalysisOverflowedIssue`, `RepairLimitReachedIssue`,
`ExcessiveSccCountIssue`, `RegionNeedsExpansionIssue`, `MissingRegionsIssue`,
`InvalidTeleportIssue`, `InvalidTeleportGroupIssue`. `Check<T, I>`, `RepairStrategy<T, I>`, and
`Rule<T, I>` are all generic over the concrete `I` — the compiler now guarantees that a `Rule`'s
checks and its one strategy agree on exactly which `Issue` type they produce/consume; there is no
longer a runtime `kind` field on `Rule` to independently agree with.

```rust
pub trait Issue: std::any::Any {
    fn kind(&self) -> IssueKind;               // object-safe mirror of Self::KIND, for dyn Issue callers
    fn meta(&self) -> &IssueMeta;
    fn meta_mut(&mut self) -> &mut IssueMeta;
    fn as_any(&self) -> &dyn std::any::Any;     // downcast entry point at the erased boundary

    fn source_checks(&self) -> &[String] { self.meta().source_checks() }
    fn details(&self) -> &HashMap<String, HashMap<&'static str, String>> { self.meta().details() }
}

/// Split out from `Issue` itself only because associated consts with a `where Self: Sized` bound
/// aren't stable yet (`generic_const_items`) — logically part of the same contract.
pub trait IssueKindConst: Issue + Sized {
    const KIND: IssueKind;
}

/// Not object-safe (`Self: Sized`) — never called through `dyn Issue`/`Box<dyn Issue>`. Only
/// called from `Rule<T, I>::run_checks_typed`, where `I` is statically known.
pub trait IssueMerge: Issue + IssueKindConst {
    fn merge(&mut self, other: Self);
}

/// See GitHub issue #105. Describes what subset of `Self` a `RepairStrategy<T, Self>` may ask its
/// producing `Check` to compute — every concrete `Issue` type implements this (`type Requirement
/// = ()` where no narrower variant exists yet), so `Check<T, I>`/`RepairStrategy<T, I>` can bound
/// on it uniformly instead of splitting into two parallel trait hierarchies. `Self::Requirement::
/// default()` **must** mean "compute everything" — `Check::report_check`'s default body has no
/// strategy to consult and always passes the default.
pub trait IssueRequirement: Issue {
    type Requirement: Default + Copy + 'static;
}
```

**`InvalidLoopIssue`'s `Requirement` — a bitflags layer set, not the whole story yet.**
`InvalidLoopRequirement` (in `issue_kinds/invalid_loop.rs`) is a `bitflags!` type with one flag,
`VALID_CYCLES`. A `Check` producing `InvalidLoopIssue` always builds the base layer (the flagged/
invalid cycles, resolved to `EdgeId`s); `VALID_CYCLES` set additionally resolves every non-flagged
cycle into `all` and builds `invalid_sources` — unset, `all`/`invalid` cover only the flagged
cycles (re-indexed from `0`) and `invalid_sources` stays empty. `Default` is `Self::all()` (every
flag set), per `IssueRequirement`'s contract, via a hand-written `impl Default` (the `bitflags!`
macro's own derive would give `empty()` instead). Bitflags were chosen over a plain enum so a
future second, independent layer doesn't force a combinatorial variant explosion (`Full`,
`SourceOnly`, `SourceAndFull`, ...) — each new layer is one more flag, requestable independently of
the others. A strategy requests a set of flags via `RepairStrategy::requirement()` (see
`repair.md`'s "RepairStrategy trait" section) — it must name the specific flag(s) its `apply()`
actually reads (e.g. `InvalidLoopRequirement::VALID_CYCLES`), not `all()`, unless it genuinely needs
every layer that exists today; `all()` used as a stand-in for "the one flag I need" silently starts
requesting any future flag too.

`dyn Issue` is object-safe through exactly `kind()`/`meta()`/`meta_mut()`/`as_any()` — the only
methods callable on `&dyn Issue`/`Box<dyn Issue>`. `const KIND` (via `IssueKindConst`) and `merge`
(via `IssueMerge`) are **not** object-safe and are never called through the erased boundary —
everywhere `Self` is statically known, code reads `Self::KIND` directly, never `self.kind()`.
(Pre-GitHub-issue-#170, `Issue` also carried object-safe `eq_dyn`/`clone_box` methods solely for
`Stage`'s no-progress fingerprint — removed along with that guard, since nothing else needed them.)

Each concrete type carries its own data fields directly (what used to be one `IssueData` enum
variant) plus a shared `meta: IssueMeta` for `source_checks`/`details` bookkeeping:

```rust
pub struct InvalidLoopIssue {
    meta: IssueMeta,   // private — see accessors below
    pub all: Vec<Vec<EdgeId>>,
    pub invalid: Vec<usize>,
    pub invalid_sources: HashMap<Vec<EdgeId>, Vec<String>>,
}
impl InvalidLoopIssue {
    pub fn new_from_check(source_check: &str, all: Vec<Vec<EdgeId>>, invalid: Vec<usize>, invalid_sources: HashMap<Vec<EdgeId>, Vec<String>>) -> Self;
    pub fn with_detail(self, source_check: &str, key: &'static str, value: String) -> Self;  // chainable
}
```

**`source_checks`/`details` carry a rule-scoped composite id, not a check type id** — see GitHub
issue #60. Two active configurations of the same check type (e.g. two `min_region_count`
instances, each with its own `region_class`/`count`) need distinct routing identity, so the
string here is `{rule_id}:{local_id}` (built once, by `composite_check_id()` in
`maze-runner`/`maze-wasm`'s `runner.rs`, never reconstructed or parsed back apart anywhere in
`maze_core`). Treat it as opaque: compare and pass it through, never split on `:`.

Every concrete type is mostly an **internal QC artifact** — its own data fields are plumbing
between a `Check<T, I>` and the matching `RepairStrategy<T, I>` within one QC pass and are never
serialized (see "Not exposed over WASM" below). `kind()`, `source_checks()`, and `details()` are
the exception: the WASM layer (`maze-wasm/src/analytics.rs`) does serialize these into `IssueDto`
for the web UI, downcasting `&dyn Issue` to whichever concrete type it needs a payload from (e.g.
`InvalidLoopIssue`/`RegionNeedsExpansionIssue` for `IssuePayloadDto`, `RepairLimitReachedIssue`
for its own no-source-check detail entry — see "IssueDto" below).

`IssueMeta`'s `source_checks`/`details` fields are private, mutated only via `push_source`/
`merge_details` (both `pub(crate)`, called exclusively from each concrete type's own `IssueMerge`
impl) — nothing outside a merge can append to `source_checks` or construct an issue with an
already-multi-source list before merge has legitimately produced one. `details` carries **raw
display values only** — e.g. a check's configured threshold as a string — keyed by source check
composite id, then by detail key. Never an assembled message: wording belongs entirely to the web
UI's own i18n layer (see `quality-feature.md`'s issue rendering section — the web side needs
`IssueDto.source_check_types` to recover the type id from the composite instance id for this
lookup).

**Erased boundary — where `Box<dyn Issue>` is unavoidable.** Two places in the pipeline need
genuine cross-`I` heterogeneity and stay type-erased by design:
- `Stage.rules: Vec<Box<dyn RuleTrait<T>>>` — a `Stage` deliberately groups rules of different
  concrete `Issue` types together. `RuleTrait<T>` is the erased view of `Rule<T, I>` for exactly
  this boundary — `report_checks` returns `Vec<Box<dyn Issue>>`. Since GitHub issue #170,
  `check_and_repair` (the one erased entry point covering both checking and repair dispatch) never
  takes or returns a `Box<dyn Issue>`/`&dyn Issue` at all — the merged issue stays entirely inside
  `Rule<T, I>::check_and_repair_typed`'s own generic `I`, never erased in the first place, so there
  is no downcast for this call to get wrong.
- Nested-strategy slots (`NestedStrategyConfig<T>`, see `repair.md`) — a parent strategy's own `I`
  and its nested strategy's `I` are independent (e.g. `ReduceSccCountStrategy` handles
  `ExcessiveSccCountIssue` but delegates to a `RegionNeedsExpansionIssue`-handling nested
  strategy). `ErasedRepairStrategy<T>` is the erased view of `RepairStrategy<T, I>` for this
  boundary.

Both erased boundaries downcast via `Issue::as_any()` + `downcast_ref::<ConcreteType>()`, and both
document the invariant the caller must uphold instead of runtime-validating it on every call — the
compile-time-checked path (a `Rule<T, I>`'s own checks and strategy) never needs this at all;
only the two genuinely-heterogeneous boundaries above do.

- **Dedup interaction**: multiple checks may produce an issue of the same concrete type in one QC pass. The pipeline (see `repair.md`'s "Pipeline" section) **merges** them into a single issue via `IssueMerge::merge` rather than keeping only the first and dropping the rest. The merge rule is per-concrete-type: for `InvalidLoopIssue`, cycles are merged canonically (a cycle is identified by its edge set, not by `Vec` order, so the same cycle found by two checks collapses to one entry instead of being duplicated); `invalid_sources` is unioned per canonical key (no remap needed); `source_checks`/`details` (via `IssueMeta`) are unioned. A type whose fields have no sensible merge rule is a `debug_assert!`/panic in debug builds, not a silent pick-one-side fallback.
- **Not exposed over WASM**: the WASM layer serializes `kind()`, `source_checks()`, and `details()` (see `IssueDto` below) but never a concrete type's own data fields directly — those stay internal, Check-to-Strategy plumbing only, except where `analytics.rs` explicitly downcasts to build a payload DTO (`InvalidLoopIssue`/`RegionNeedsExpansionIssue`) or a synthetic detail entry (`RepairLimitReachedIssue`, raised outside any `Check<T, I>` — see its own doc comment in `issue_kinds/`).

### Check trait

```rust
pub trait Check<T: Tessellation, I: IssueRequirement> {
    fn check_type_id(&self) -> &'static str;

    fn repair_check(&self, maze: &Maze<T>, issues: &mut Vec<I>, rng: &mut dyn RngCore, requirement: I::Requirement);

    fn report_check(&self, maze: &Maze<T>, rng: &mut dyn RngCore) -> Vec<I> {
        let mut issues = Vec::new();
        self.repair_check(maze, &mut issues, rng, I::Requirement::default());
        issues
    }
}
```

**`requirement` — see GitHub issue #105.** The bound rule's strategy's `RepairStrategy::requirement()`
(see `repair.md`'s "RepairStrategy trait" section), resolved once by `Rule::new` — not re-resolved
per fixpoint iteration — and threaded into every `repair_check` call that rule makes. A check is
free to ignore it and always compute the maximal `I` (the correct, safe default for a check that
hasn't been migrated to branch on it — e.g. any check whose `I::Requirement` is `()`, or an
`InvalidLoopIssue`-producing check that hasn't been taught to skip `VALID_CYCLES` resolution).
`report_check`'s default body always passes `I::Requirement::default()` — it has no strategy to
consult, and `IssueRequirement`'s contract fixes `default()` to mean "compute everything", so the
final QC report is never accidentally built from a narrowed issue.

- **Read-only**: `maze` is immutable. A `Check` must not mutate any state.
- **No side effects**: neither method may access global state or perform I/O.
- **`rng` is available but currently unused by every check**: all checks (including `MaxLoopDensityCheck`/`MaxLoopsCountCheck` — both flag their entire field-wide cycle set at once rather than picking a subset, see `INVALID_LOOP_GROUP`'s doc comment) ignore it (`_rng`) and stay fully deterministic; which cycles get sampled for actual repair is a *repair strategy*'s job (`InvalidLoopGroupSelectStrategy`, see `repair.md`), not the check's. `Rule::run_checks_typed`/`report_checks_typed` (see `repair.md`'s "Rule, Stage, and the unified QualityControlEngine" section, GitHub issue #106) still take `rng` from their caller (ultimately the pipeline's per-`build_maze`-call `MazeRng`, seeded from the generation seed) so a future randomized check can draw from it without a signature change, and so a whole QC pass stays reproducible for a given seed.
- A check may produce zero or more issues per call.
- A check may read `maze.analysis` to avoid redundant computation.
- **`repair_check` vs `report_check`** — see GitHub issue #102. Both methods detect the exact same problems; they differ only in how many issue values they produce per flagged instance:
  - `repair_check` is the detection the repair fixpoint loop (`Rule::run_checks_typed`, driven by `Stage::run_repair`) drives. It may bundle every flagged problem instance into one merged issue per call (e.g. `LoopLengthCheck` bundles all flagged cycles into one `InvalidLoopIssue { all, invalid, invalid_sources }`), since the loop dispatches one repair strategy call per rule against the whole batch — batching there is a feature, not a limitation, of the repair-dispatch contract.
  - `report_check` is the detection the final QC report (`remaining_issues`, analytics, UI) drives — driven by `Rule::report_checks_typed`, called both by `build_maze`'s final report pass and by `build_analytics_snapshot`'s check-only path (unified since GitHub issue #106; see `repair.md`). It must produce one issue per flagged problem instance instead, since a batched issue can't be split into accurate per-item counts, per-item highlighting, or (eventually) one-issue-per-cycle repair dispatch. Default implementation delegates to `repair_check` (calls it into a temporary `Vec` and returns it) — no behavior change for a check that doesn't override it.
  - Both methods return/populate the same concrete `I` — there is no separate report-only issue type.
  - `check_type_id()` identifies the check **type** (e.g. `"loop_length"`), used by `Rule::run_checks_typed`/`report_checks_typed` to aggregate per-check-type timing — distinct from `instance_id`, the per-instance composite routing key.
  - `is_batch_edge_group()` (default `false`, GitHub issue #379) tells `resolve_edge_group_map` (`issue_payload/resolvers.rs`) whether a check's `InvalidGroupIssue` groups are independent aggregate-excess batches — each element removable on its own, e.g. `MaxTeleportCountCheck`: N teleports over budget — rather than a single interdependent unit that must stay together, e.g. a proximity/pair check. `MaxTeleportCountCheck`, `MaxTeleportDensityCheck`, `MaxOneWayCountCheck`, `MaxOneWayRatioCheck`, `MaxVerticalPassageCountCheck`, `MaxVerticalPassageRatioCheck` override it to `true`; every other check keeps the whole-group default. Because `resolve_edge_group_map` and its `maze-wasm` caller (`analytics/snapshot.rs`) only ever hold a type id **string**, never a live `Check` instance, the same fact is duplicated as `resolvers::is_batch_edge_group_type(type_id: &str) -> bool` — a `matches!()` over the same six type ids. The two representations can't be unified by the compiler; `issue_payload::tests` pins them together with a completeness test that constructs each of the six checks and asserts `check.is_batch_edge_group() == is_batch_edge_group_type(check.check_type_id())`, so a check that overrides one without the other fails CI instead of silently reverting to whole-group semantics (issue #379's original bug).

### QualityControlEngine, Rule, and Stage

See GitHub issue #106 (Stage/Rule ownership) and GitHub issue #113 (`Rule<T, I>` typing).
`QualityControlEngine` is not a flat holder of `checks: Vec<Box<dyn Check<T, I>>>` — it owns an
ordered list of `Stage<T>`s, each owning `Vec<Box<dyn RuleTrait<T>>>` (erased — see "Erased
boundary" above), each concrete `Rule<T, I>` owning its own checks plus (optionally) one
`RepairStrategy<T, I>`, all sharing the same `I`. Merging issues of the same concrete type
produced by different checks **within one `Rule`** (not dropping duplicates) is that `Rule`'s own
responsibility (`Rule::run_checks_typed`, via `IssueMerge::merge`) — see `repair.md`'s "Rule,
Stage, and the unified QualityControlEngine" section for the full type shapes and dispatch
algorithm, and the "Dedup interaction" note above for the per-type merge rules themselves. A
`Rule`'s checks always run in the order they were configured, same as the pre-#106 flat engine's
insertion order.

### Scenario stage (GitHub issue #1164)

A `Stage` with `scenario: true` (`Stage::scenario(id, name)`, `StageConfig.scenario`) has no rules and cannot be configured; it is only placed relative to other stages (default: last; movable, several allowed). When `run_repair_stages` reaches it, control goes to the scenario placement module (`maze-core/src/scenario_placement.rs`, `ScenarioPlan::run`), inside an event-log scope `stage <id>`. `collect_final_report` skips it.

- The `ScenarioPlan` is built before repair from `GenerateConfig.scenario_components` (`maze-runner/src/scenario_components.rs`, `build_scenario_plan`) and held by the engine as `Rc<ScenarioPlan>` (`with_scenario_plan`), so the caller reads its warnings after the run. Its progress is interior state: a stage adds only what no earlier stage added, so a second scenario stage does not duplicate the first one's work.
- Start and finish are part of the plan. The `start` / `finish` request of `scenario_components` (a node, or the cells of a zone, GitHub issue #1172; the `preset_start` / `preset_finish` marker is the fallback when there is no request) is the position; without one the stage picks a random cell (a random finish prefers cells reachable from the start). When a plan exists `build_maze` receives no preset start/finish, and the stage emits `QcEvent::StartSet` / `FinishSet`. Without a scenario stage nothing places start and finish.
- A component with no position gets a random one: a node event a random cell, a passage event or restriction a random existing passage of one of its allowed link types (`kinds`, default just `kind`); a one-way passage (no reverse edge of the same kind) is a candidate only with `one_way` (GitHub issue #1169; no passage is created). Random picks are limited to nodes that have a wire endpoint before repair, so `scenario_output` can name them. Deterministic per seed; adding the stage may change the output of the rest of generation.
- A request may carry a `region` (the nodes of its zones, GitHub issue #1165): a random node is picked among them, a random passage among those with at least one node in it. Fixed positions ignore it.
- A component with no suitable cell or passage is skipped and reported as `PlacementWarning { kind, index }` (it also becomes a `ScenarioPlacementSkippedIssue { components }` (every skipped component once, in one issue) pushed by `run_full` after the final report, kind `scenario_placement_skipped`, a warning in the analytics; like `repair_limit_reached` it has no source check, its `details` are keyed by the kind string with `components` (comma separated `kind:index` pairs), the bubble keeps the generic label and the modal lists the components as its last paragraph, and the web carries it over a post-edit analytics recompute once, `PIPELINE_ONLY_ISSUE_KINDS`) (`ScenarioWarningDto`, `MazeRunResult.scenario_warnings`, wasm `GenerateResult.scenarioWarnings()`); `index` counts within the kind. A placement `MazeScenario::resolve` refuses is rolled back and reported the same way.

#### Scenario stage debug events (GitHub issue #1178)

`ScenarioPlan::run` returns `PlacementRun { waypoints, records }`: one `PlacementRecord { kind, index, selection, outcome }` per attempt (`selection`: `fixed` / `region` / `random`; `outcome`: `Placed(node or passage)` or `Skipped(reason)`). The engine turns the records into events inside the `stage <id>` scope, after `run`, so a model refusal is already reflected: when `MazeScenario::resolve` refuses the placed components, their `Placed` records become `Skipped(refused)` and no mutating event is emitted for them.

- Per record, in order: trace `ScenarioPlacementAttempted { component, index, selection }` (tag 57), then the outcome event. `component` is `PlacedKind::as_str` (`start` / `finish` / `node_event` / `passage_event` / `passage_condition`), `index` is 0-based within the kind.
- Outcome: `StartSet` / `FinishSet` (start, finish), mutating `ScenarioNodeEventsPlaced { index, node }` (59), `ScenarioPassageEventsPlaced { index, from, to, edge_kind }` (60), `ScenarioPassageConditionPlaced { index, from, to, edge_kind }` (61), or trace `ScenarioPlacementSkipped { component, index, reason }` (58) with `reason` = `position_missing` (a fixed position that does not exist) / `no_candidate` (nothing suitable to pick) / `refused` (rolled back by the model).
- The placed events are mutating: they carry the replay of the scenario on the debug canvas. `applyQc` folds them into `QcApplyResult.scenario`; `selectDebugMazeView` exposes `DebugMazeView.scenarioPending` (the components the stage places over the whole run minus those placed up to the current step, `null` when the run places none). The renderer filters the final scenario with it, so the markers and conditions appear as the steps are played. Components the stage did not place (a preset's) are always drawn.
- Narration: the core only names a component by `component` kind and `index`. The web resolves them live against the scenario map (`ScopeTitleLookup.scenarioComponent`, `scenarioComponentLookup` in `scenario/scenarioSources.ts`, built from `ScenarioGenerationInput.sources` through `sourceIdsOf`, which post-edit (`scenarioBaselineComponents`) shares; the lookup is rebuilt when the components, the variables or the zones change, since a component of a deleted zone or with an undefined variable leaves the request order, the ids of the components behind each request in the order the stage tries them), so the log shows the component's name on the map (fixed components merged into one request are joined by commas); a component the map no longer holds falls back to its kind and number. A fixed attempt reads `Placing "<name>" at a fixed position`. A random one (`region` or `random`, the whole maze zone included) reads `Random placement of "<name>" in` and ends with the standard zone bubble (`ZoneTargetBubble`: hover lights the zone, a click shows a floor holding its cells unless the active one does). A skip is the same red issue bubble as a failed check's (`Token` kind `issue`, issue kind `scenario_placement_skipped`, no highlight target) with its own `label` that names the component and what went wrong (`No suitable place for "<name>"`, ...) and the reason in its details; the analytics warning of the same kind is unaffected.
- Limits: a preset event on the same node as a stage-placed event stays hidden until the stage places it; only the `basic` edge kind is rendered; the passage key is the undirected node pair.

### Narration-level debug instrumentation (`QcEvent`)

See GitHub issue #147. Mirrors the narration-level `EventLog` instrumentation already built for
every generation algorithm (`Specs/event_log.md`) — a debug-events run threads an optional
`EventLog<QcEvent>`/`ScopeGuard<QcEvent>` through the whole repair fixpoint call chain
(`QualityControlEngine::run_full` → `run_repair_stages` → `Stage::run_repair` →
`check_and_dispatch` → `RuleTrait::check_and_repair` → `Rule::check_and_repair_typed` →
`apply_commands`, `quality_control/rule.rs`), the same zero-cost `Option<&mut T>` opt-out pattern
every other instrumented pass already uses — every signature in this chain grows one extra
parameter, always the last, always `None` on the normal (non-debug) path. `build_maze`
(`generation/pipeline.rs`) forwards its own `event_log` parameter straight into `run_full` —
`maze-wasm/src/runner.rs::run_generate` is the only caller that builds a real `EventLog::new()`
(when `config.debug_events` is set) and is also the single place that calls
`crate::event_log::merge_tapes` to fold this QC tape together with generation's own tape into one
merged arena (see `Specs/event_log.md`'s "#147" notes on why `merge_tapes` moved out of
`generate_maze_with_events` for this).

**Only the repair loop is instrumented — `run_check_only` (the check-only path
`build_analytics_snapshot` uses) is not.** There is no narrative of iterations/dispatch there,
only a flat report pass, so no `EventLog` parameter was added to it.

**Scope shape** — nested `"stage <id>"` → `"iteration N"` → `"rule <id>"`, with two further
scopes nested inside `"rule <id>"` only when that rule's strategy was actually dispatched:
- `run_repair_stages` opens one `"stage {stage.id}"` scope per `Stage` (named by the stage's own
  opaque `id`, not its user-facing `name` — see below).
- `Stage::run_repair` opens one `"iteration N"` scope (`enter_numbered("iteration")`, mirrors RB's
  `"step N"`) per fixpoint pass, emitting `IterationStarted(n)` on entry and
  `IterationLimitReached(kind)` on the corresponding exit path (no event for a clean
  `StageOutcome::Done` — convergence is visible as "no further iterations").
- `Rule::check_and_repair_typed` opens one `"rule {rule.id}"` scope per rule, always (whether or
  not any check found anything) — `run_checks_typed` emits one `CheckRan` per check directly into
  it, then `IssuesMerged` once if more than one check contributed to the same merged issue. If a
  check found an issue and this rule has a registered strategy, two more scopes open as *siblings*
  inside `"rule <id>"`, in order:
  - `"strategy {strategy_id}"`, holding one `*Proposed` event per `MutationCommand` the strategy's
    `apply()` returned — narrating what was *asked for*, before any of it is revalidated.
  - `"apply requests"` (only when the strategy proposed at least one command), holding the
    mutating/`*Declined` event `apply_commands` emits for each of those same commands as it
    revalidates and applies them. This scope's own label is resolved from its children's
    mutating-vs-`*Declined` counts (`"Apply requests (applied/total)"`) rather than a dedicated
    summary event — mirrors `CustomVertexBased`'s `"junction_count"` scope label precedent
    (`Specs/event_log.md`'s Contract C section) — there is no `QcEvent` carrying `proposed`/
    `applied` directly.

Every scope is opened and dropped **within its own block** inside the loop body that creates it —
a `ScopeGuard` kept alive across a loop iteration boundary would keep the parent guard borrowed and
the borrow checker would refuse to let it `emit` on the next pass (same caveat
`Specs/event_log.md`'s `ScopeGuard::enter` doc describes for Wilson's `"walk N"` scope).

**Scope ids are opaque wire strings, not display titles.** `"stage <id>"`/`"rule <id>"` embed each
`Stage`/`Rule`'s own config `id` (a client-generated string, e.g. `rule_<uuid>`) — core has no
concept of a rule's user-facing `name` at all (`QcRuleConfig` on the wire carries only `id`;
`StageConfig` carries both `id` and `name`, but only `id` is ever embedded in a scope name). The
web replay UI resolves a scope's id to its current display title itself, live from the running
store's config (`maze-web/src/debug/algorithmRegistry.ts`'s `ScopeTitleLookup`) rather than having
core send the title across the wire — a title round-tripped through the wire would be exactly as
stale after a later rename as one resolved from the live store, so there is no correctness argument
for sending it, only unnecessary wire/type surface.

**Trace events**:
- `IterationStarted(u32)` — one fixpoint pass began (`Stage`-level).
- `CheckRan { check_id, issue: Option<(IssueKind, IssuePayload, HashMap<&'static str, String>)> }` —
  one check within a rule ran this iteration (`Rule`-level, emitted by `run_checks_typed`).
  `check_id` (GitHub issue #171) is the check's own *instance* id — the composite
  `"{rule_id}:{local_id}"` routing key `IssueMeta::source_checks`/`details` are keyed by (see
  `issue.rs`'s doc comment on `new_from_check`), not its `check_type_id()` — matches
  `IssueDto.source_checks`/`details`' own keys, so web-side narration resolves this check's display
  label/detail the same way `IssuesBlock`'s `IssueBubble` does (via the live rule/check config,
  `CheckInstance.typeId`), not a second independent lookup. `issue: None` when this check found
  nothing this call — emitted for every check regardless of outcome, so narration can show "check X
  found nothing" too. `IssuePayload` is resolved via `resolve_issue_payload`
  (`quality_control::issue_payload`, shared with `maze-wasm/src/analytics.rs`'s JSON
  `IssuePayloadDto` — same source of truth, no second independently-maintained downcast/resolve
  copy) against an `scc` built once per `run_checks_typed` call (lazily, only when
  `event_log.is_some()`), resolved for each check immediately as that check runs — before this
  rule's own strategy dispatch (if any) might mutate the maze afterward. The third tuple element
  (GitHub issue #171) is this one check's own raw display details (`Issue::details().get(check_id)`
  — same values `IssueDto.details` carries for the analytics panel), empty for the majority of
  issue kinds that record no detail.
- `IssuesMerged { kind: IssueKind, payload: IssuePayload, details: HashMap<String, HashMap<&'static str, String>> }` —
  two or more of this rule's checks each found an issue of the same `kind` this iteration, and
  `IssueMerge::merge` folded them into one. Emitted once per rule iteration, only when a merge
  actually happened — a rule with a single contributing check never emits this. `payload` (GitHub
  issue #171) is the *merged* issue's own structural data, resolved the same way `CheckRan`'s
  per-check payload is (`resolve_issue_payload` against the same `scc`) — lets narration highlight
  the final combined set of flagged cycles/regions, not only a single contributing check's own.
  `details` (GitHub issue #171) is the merged issue's full `Issue::details()` map, keyed by every
  contributing check's own instance id — narration shows one "reason" per contributing check when
  there's more than one, mirroring how `IssuesBlock` renders one bubble per `source_checks` entry
  for a merged `IssueDto`.
- `IterationLimitReached(RepairLimitKind)` — the shared `RepairBudget` was exhausted. The only way
  a stage's fixpoint loop stops without converging — GitHub issue #170 removed the previous
  no-progress guard (both the `(rule_id, Issue)` value-equality check and the "commands dropped"
  streak) as unreliable and easily defeated; `RepairLimits` (see `repair.md`) is now the sole
  termination guarantee, enforced once at construction rather than re-checked every iteration.

There is no dedicated "rule dispatch result" event — a rule's applied/proposed repair outcome is
narrated by resolving the `"apply requests"` scope's own label from its children's mutating-vs-
`*Declined` counts (see the "Scope shape" note above), not a summary event carrying
`RepairResult`/`ApplyOutcome` fields directly. The one exception is `RepairResult::Failed` itself:
`StrategyFailed { strategy_id: &'static str }` (GitHub issue #248) is emitted into the `"strategy
<id>"` scope, alongside that strategy's own `*Proposed` events, whenever `apply()` returns `Failed`
this iteration — one shared trace event for every strategy (not a dedicated variant per strategy
type), since "this strategy gave up" carries the same narration meaning regardless of which
strategy it was. `strategy_id` duplicates the scope name's own strategy id so a caller with only
the flat event (no scope context) can still tell which strategy failed.

**Proposed events — one variant per `repair::MutationCommand` variant (12 total)**
(`DirectedEdgeProposed`, `BidirectionalEdgeProposed`, `DirectedTeleportProposed`,
`BidirectionalTeleportProposed`, `EdgeRemoveProposed`, `EdgeRemoveBetweenProposed`,
`EdgeRemoveWithReverseProposed`, `TeleportRemoveWithReverseProposed`, `StartSetProposed`,
`FinishSetProposed`, `NodeRemoveProposed`, `PointNodesReplaceProposed`) — emitted into the `"strategy <id>"` scope for every
command a strategy's `apply()` returned, before any of them has been revalidated or applied by
`apply_commands`. Narrates what was *asked for*, independent of whether the separate "apply
requests" scope right after actually honors it. Not a field-for-field mirror for all 11:
`RemoveEdge`/`RemoveEdgeWithReverse`/`RemoveTeleportWithReverse` carry only an opaque `EdgeId`,
meaningless to web-side narration on its own —
`EdgeRemoveProposed`/`EdgeRemoveWithReverseProposed`/`TeleportRemoveWithReverseProposed` instead
carry the resolved `(from: NodeId, to: NodeId)` pair, read off the still-intact graph before
anything is mutated (GitHub issue #171's follow-up fix). If resolution fails (stale id), no event
is emitted for that command rather than fabricating a `(0, 0)` pair — node id `0` is a real, valid
id, so a fabricated pair would be indistinguishable from a genuine edge. `NodeRemoveProposed`
(GitHub issue #248) carries `node: NodeId` directly — a node's own id is meaningful on its own,
unlike an `EdgeId`, so no resolution step is needed.

**Mutating events — one variant per `repair::MutationCommand` variant (12 total)**
(`DirectedEdgeAdded`, `BidirectionalEdgeAdded`, `DirectedTeleportAdded`,
`BidirectionalTeleportAdded`, `EdgeRemoved`, `EdgeRemovedBetween`, `EdgeRemovedWithReverse`,
`TeleportRemovedWithReverse`, `StartSet`, `FinishSet`, `NodeRemoved`, `PointNodesReplaced`) — emitted by
`apply_commands` (`quality_control/rule.rs`) for exactly the commands its own revalidation
actually applied (`is_mutating()` is `true` for these twelve and only these twelve).
`NodeRemoved(NodeId)` (GitHub issue #248) narrates `MutationCommand::RemoveNode` actually applied —
see `Specs/repair.md`'s `RemoveNode`/`RemoveSplitStrategy` sections for what removes a node and
why. `PointNodesReplaced { at: NodeId, old_nodes: Vec<NodeId>, new_nodes: Vec<NodeId>, nodes: Vec<Vec<SplitNodeEdge>> }`
(GitHub issue #247) narrates `MutationCommand::ReplacePointNodes` actually applied — see
`Specs/repair.md`'s `AddSplitStrategy` section for what replaces a split tile's nodes and why;
`old_nodes` is every node that was at `at`'s point before the command ran (slot-0 included),
`new_nodes` is the freshly minted replacement ids (one per `nodes` entry, same order, `new_nodes[0]`
the new slot-0) — both distinct from `at`, which only identifies the affected point and does not
necessarily survive the command. Each also has a same-fields,
trace-only `*Declined` counterpart (`DirectedEdgeDeclined`, etc.) emitted when revalidation rejects
a proposed command — one dedicated variant per command kind rather than a single payload-less
`CommandDeclined`, so narration/tests can say exactly which command failed revalidation, not just
that some command did. A `*Declined` variant encodes to the exact same bytes as its mutating mirror
except for the wire tag — see `quality_control/event.rs`'s own test. Same `EdgeId → (from, to)`
resolution as the Proposed events above applies here too:
`EdgeRemoved`/`EdgeRemoveDeclined`/`EdgeRemovedWithReverse`/`EdgeRemoveWithReverseDeclined`/
`TeleportRemovedWithReverse`/`TeleportRemoveWithReverseDeclined` carry the edge's endpoints,
resolved from the graph immediately before removal (`apply_commands` snapshots them ahead of its
own mutating `match`, since `graph.edge(id)` returns `None` once the edge is gone); a resolution
failure again means no event is emitted, never a fabricated `(0, 0)` pair. `apply_commands` emits
every event itself, inline in its existing per-command loop (not returned to the caller for logging
elsewhere) — it is the only place that knows both the command's real fields (already at hand from
the `match`) and its actual revalidation outcome; a caller re-deriving that from `ApplyOutcome`'s
aggregate counts couldn't tell *which* command in a multi-command batch was declined.

**`reverse_removed` (GitHub issue #185's follow-up fix)** — `EdgeRemovedWithReverse`/
`EdgeRemoveWithReverseDeclined`/`TeleportRemovedWithReverse`/`TeleportRemoveWithReverseDeclined`
each carry an extra `reverse_removed: bool` field beyond `from`/`to`, sourced straight from
`try_remove_edge_with_reverse`/`try_remove_teleport_with_reverse`'s own `Vec<EdgeId>` return length
(`> 1` means the reverse leg genuinely existed and was removed too), not assumed from the
command's shape. Without this, a replay consumer folding these events into a `(from,to)` +
`(to,from)` keyed accumulator (web-side `applyQc`, `qc.ts`) would have no way to tell "both
directions removed" from "only the primary was, because the reverse never existed" — a one-way
edge/teleport that degenerates one of these commands to a single-direction removal would otherwise
have its non-existent reverse blindly cleared too, fabricating a phantom removed-edge entry. On the
`*Declined` variants this field is always `false` (a declined command means
`try_remove_edge_with_reverse`/`try_remove_teleport_with_reverse` removed nothing at all, so the
reverse can't have been removed either) — carried anyway so the field shape stays identical between
a mutating variant and its own `*Declined` mirror, same "same bytes except the tag" property every
other pair already has. Wire-encoded as one trailing byte after `from`/`to` (`0`/`1`), pushing these
four variants' payload from 16 to 17 bytes — `Proposed`-shaped mirrors of these two commands
(`EdgeRemoveWithReverseProposed`/`TeleportRemoveWithReverseProposed`) do **not** carry this field:
proposal time is before revalidation, so whether the reverse will actually be removed isn't known
yet, and nothing downstream consumes it at that stage.

**No `DebugValueDelta`/`DebugMapDelta`/`DebugVertexDelta` impls** — QC has no natural analogue to a
generation algorithm's "debug value" (RB's `recursion_stack`, Wilson's `current_walk`, etc.);
deliberately out of scope, not a gap.

**Wire tags** are assigned via `#[wire(tag = N)]` attributes on each `QcEvent` variant, generated
into `quality_control/qc_wire.rs`'s `wire_tags` module by `codegen` (`Specs/event_log.md`'s
"Wire-Format Codegen" section) — never hand-typed. Ordinary local tags in `1..=44` (well under the
255 a single source's local tag byte allows) — namespaced by source index only when `merge_tapes`
folds this tape together with generation's, same mechanism every merged source already uses
(`Specs/event_log.md`'s "#169" section). `38`/`39`/`40` are
`NodeRemoved`/`NodeRemoveDeclined`/`NodeRemoveProposed` (GitHub issue #248); `41` is
`StrategyFailed`; `42`/`43`/`44` are `PointNodesReplaced`/`PointNodesReplaceDeclined`/
`PointNodesReplaceProposed` (GitHub issue #247). `CheckRan.issue`/`IssuesMerged`'s `issue_kind`/
`payload`/`details` fields go through named custom codecs (`CheckIssueCodec`/`IssueKindCodec`/
`IssuePayloadCodec`/`DetailsMapMapCodec`) rather than standard wire types — see that same codegen
section for the whitelist mechanism.

## Built-in Checks

### MissingEndpointsCheck

Produces `MissingEndpointsIssue::new_from_check(instance_id, missing_start, missing_finish)` — `missing_start`/`missing_finish` set from `maze.meta.start`/`maze.meta.finish` being `None` — if either is missing. The issue itself is the source of truth for *which* endpoint(s) are absent; every registered `RepairStrategy` (`ScoredEndpointsStrategy`, `FarthestEndpointsStrategy`, `RandomEndpointsStrategy`) branches on `issue.missing_start`/`issue.missing_finish`, not on re-reading `maze.meta` directly — see GitHub issue #215. `IssueMerge::merge` ORs the flags from multiple contributing checks (`missing_start = a.missing_start || b.missing_start`, same for `missing_finish`), same union rule every other boolean-flag-bearing merge in this file uses.

### UnreachableFinishCheck

Produces `UnreachableFinishIssue::new_from_check("unreachable_finish")` if both `maze.meta.start` and `maze.meta.finish` are `Some` but `finish` is not reachable from `start` via directed graph traversal.

Skips the check silently if either endpoint is `None` — those cases are covered by `MissingEndpointsCheck`.

### Comparison operator (`Comparison`)

```rust
pub enum Comparison { Lt, Gt, Le, Ge, Eq }
```

`Comparison` (`maze_core::comparison`, re-exported as `quality_control::Comparison`; lives outside `quality_control` because `space` uses it too) — see GitHub issue #177. A shared operator for checks that validate a single entity's numeric property against a threshold, letting a min/max pair whose two directions both flag the *same* problem on the *same* entity (4.2, "this entity is invalid" — same `IssueKind`, same repair strategy) merge into one check type instead of staying two near-duplicate types. `comparison.compare(value, threshold)`/`compare_f64` return whether `value` triggers the check for that operator.

**When to merge, when not to** — the rule that decides whether a min/max pair becomes one `Comparison`-parametrized check or stays two separate checks:
- **Merge** when both directions validate one entity and both name the *same* corrective action (4.2 checks) — e.g. `LoopLengthCheck`'s `Lt`/`Gt` both mean "this cycle is invalid, cut it", so `min_loop_length`/`max_loop_length` merged into one `loop_length` check type. `TeleportGeometricLengthCheck` and `TeleportWaypointDistanceCheck`'s `comparison` param follow the same rule.
- **Do not merge** when the two directions name *different* corrective actions — a deficit (4.1, "add more") vs. a surplus (4.3, "remove the excess") are semantically different problems even when they're a min/max pair on the same metric, so they keep separate `IssueKind`s, separate check types, and separate repair strategies. `MinRegionSizeCheck`/`MaxRegionSizeCheck` (and their `*_ratio` counterparts) are the standing example: `min_region_size` flags `REGION_NEEDS_EXPANSION` (grow the region), `max_region_size` flags `REGION_NEEDS_SHRINK` (shrink it) — see `REGION_NEEDS_SHRINK`'s doc comment. Count-vs-count pairs (`min_loops_count`/`max_loops_count`, `min_region_count`'s balance) follow the same non-merge rule for the same reason — `min_loops_count` flags `MISSING_LOOPS` (add more), `max_loops_count` flags `INVALID_LOOP_GROUP` (break the excess).

### MinLoopsCountCheck / MinLoopDensityCheck

```rust
pub const MIN_LOOPS_DEFAULT: u32 = 1;

pub struct MinLoopsCountCheck {
    pub min_loops: u32,
}

pub const MIN_LOOP_DENSITY_DEFAULT: u32 = 30;
pub const AVG_LOOP_LENGTH_ESTIMATE_DEFAULT: u32 = 10;

pub struct MinLoopDensityCheck {
    pub min_density: u32,
    pub avg_loop_length_estimate: u32,
}
```

Two separate check types, both flagging `MISSING_LOOPS`. GitHub issue #177 originally merged these into one `MinLoopsCheck` parametrized by a `LoopsMode` enum (`Absolute`/`Ratio`); that merge was reverted — an absolute count and a field-coverage share are genuinely different metrics with no shared "same corrective action on the same entity" relationship (see the "Comparison operator" section's merge rule above), so they don't belong in one check type the way a `Comparison`-parametrized min/max pair does.

`MinLoopsCountCheck` (`check_type_id() == "min_loops_count"`) — counts loops via `maze.analysis.graph_analytics(&maze.graph, &maze.meta).cycle_count` — the **independent** cycle count (Euler's formula, `E - V + C` on the pure-cycle core, see `graph-analytics.md`), the same number shown to the user as the "Cycle count" analytics stat. Deliberately **not** `find_deduped_simple_cycles`'s raw simple-cycle enumeration: that is a different (usually much larger) metric, and using it here would make this check disagree with what the UI displays as the maze's loop count. Silently skips (no issue) when `graph_analytics.cycle_analysis_overflowed` is true, same overflow rationale as the simple-cycle checks below (shared underlying enumeration). If `cycle_count` is below `min_loops`, `missing = min_loops.saturating_sub(cycle_count)`.

`MinLoopDensityCheck` (`check_type_id() == "min_loop_density"`) — flags too few loops when too small a share of the field is covered by loops overall. Symmetric counterpart to `MaxLoopDensityCheck` (below): same **density** metric (count of distinct field cells covered by any simple loop, a cell shared by several loops counted once, expressed per 100 field cells via `maze.field.cell_count()`), same cycle enumeration pipeline (`nav_graph` → `find_deduped_simple_cycles` → `resolve_to_edge_ids`), same silent skip on `CycleSearchResult::TooManyCycles` overflow — but checked against a **minimum** instead of a maximum, and producing `MISSING_LOOPS` (a loop-count deficit) instead of `INVALID_LOOP_GROUP` (specific cycles to cut), since adding loops rather than removing them is the only way to raise coverage. If density is at or above `min_density`, the check is silent. If density is below `min_density`, the deficit is converted from a cell count into a loop count: `missing_cells = (min_density - density) * field_cells / 100`, then `missing = ceil(missing_cells / avg_loop_length_estimate)` — rounded up so the request never undershoots the actual deficit (the repair strategy can always add more loops than asked, but never fewer to safely close the gap, since `avg_loop_length_estimate` is only an estimate, not a guarantee any newly added loop covers exactly that many cells).

Either way, if `missing` is `0`, the check is silent; otherwise fires `MissingLoopsIssue::new_from_check(instance_id, missing)` with `.with_detail(instance_id, "missing", missing.to_string())` chained on — the same detail key regardless of which check type fired, so the web UI's per-source-check label resolver renders both with one shared message shape. Repaired by `MissingLoopsRandomStrategy` (see `repair.md`) — no strategy-side branching on which check produced the issue, since both types produce the same `MissingLoopsIssue` shape.

### CycleKind (cycle-directionality filter)

```rust
pub enum CycleKind { Any, TwoWay, OneWay }
```

`CycleKind` (`quality_control::cycle_kind`) — see GitHub issue #217. A shared per-check option on the `cycle_check_core::find_invalid_cycles` skeleton (below), letting a user restrict a loop-based check to a specific cycle directionality instead of one threshold applying to every cycle regardless of shape. `Any` (the default, reproducing pre-#217 behavior) considers every cycle; `TwoWay` restricts to cycles where every nav-edge has a `reverse_edge` (see `nav-graph.md`'s "Reverse edge linking") — a fully bidirectional loop; `OneWay` restricts to cycles containing at least one nav-edge with no `reverse_edge`. Every check built on `find_invalid_cycles` (`LoopLengthCheck`, `ExternalEscapeDiversityCheck`, `LoopDistanceFromStartCheck`, `LoopDistanceFromFinishCheck`) picks this filter up automatically via a `cycle_kind: CycleKind` field, applied inside `find_invalid_cycles` itself before the check's own predicate runs — no check reimplements the directionality test.

### cycle_check_core (shared loop-check skeleton)

`quality_control::checks::cycle_check_core` — see GitHub issue #107. `find_invalid_cycles(maze, cycle_kind, invalid)` builds the nav graph, enumerates simple cycles (`find_deduped_simple_cycles`), restricts them to `cycle_kind`, then applies the caller's own `invalid` predicate to the surviving cycles — silently skipping (returning `None`) if enumeration overflows (`CycleSearchResult::TooManyCycles`, issue #22) or nothing is flagged. `build_issue` resolves the flagged (and, per `InvalidLoopRequirement`, valid) cycles into an `InvalidLoopIssue`. Every loop-based check owns only its own predicate and detail key/value; cycle enumeration, the `cycle_kind` filter, and issue-building are shared.

### LoopLengthCheck

```rust
pub const LOOP_LENGTH_DEFAULT: u32 = 10;

pub struct LoopLengthCheck {
    pub comparison: Comparison,
    pub length: u32,
    pub cycle_kind: CycleKind,
}
```

Merges the former `MinLoopLengthCheck`/`MaxLoopLengthCheck` — see GitHub issue #177's "Comparison operator" rule above (`comparison: Lt` reproduces the old `min_loop_length`'s "shorter than" behavior, `Gt` reproduces `max_loop_length`'s "longer than"; `Le`/`Ge`/`Eq` are new). `check_type_id() == "loop_length"`.

A separate, unrelated check from `MinLoopsCountCheck`/`MinLoopDensityCheck` (those count total loops; this one checks individual loop *length*). Uses `maze.analysis.nav_graph(&maze.graph, &maze.meta)` (the shared, pinned-by-`meta` cache — see `analysis.md`), then `find_all_simple_cycles` (`maze-core/src/graph/cycles.rs`, Johnson's algorithm — see `graph-analytics.md` for the full description of this shared, single-source-of-truth cycle enumeration), `dedup_bidirectional_pairs` (collapses each visual loop walked in either direction to one entry, drops trivial reverse-pair turn-arounds). Every resulting cycle (short and long alike) is resolved to base-`Graph` `EdgeId`s and stored in `InvalidLoopIssue.all`; the subset satisfying `comparison.compare(tile_length, length)` becomes `invalid` (indices into `all`).

Not a fundamental cycle basis — a basis only yields β₁ cycles relative to one spanning tree and can miss short cycles that are the symmetric difference of two longer fundamental cycles (unacceptable false negatives for a health check). `find_all_simple_cycles` enumerates ALL simple directed cycles with no length bound; this check filters the already-complete result by tile-length afterward, rather than embedding a bound into the search itself (kept uniform with the other consumers of `find_all_simple_cycles` — see `graph-analytics.md`).

Self-loop nav-edges (junction-free rings) are included — previously a known gap (a ring with at most one junction compresses into a self-loop `NavEdge` that the old `build_cyclic_core` unconditionally excluded, making such loops invisible to this check). Fixed by `find_all_simple_cycles` treating self-loops as first-class cycles.

If any cycles satisfy `comparison` against `length` (`invalid` non-empty), fires a single `InvalidLoopIssue::new_from_check("loop_length", all, invalid, invalid_sources)` with `.with_detail("loop_length", "threshold", self.length.to_string())` chained on — the configured threshold, for the web UI to render a specific message instead of the generic `INVALID_LOOP` label. No issue is fired if `invalid` is empty, even if `all` is not. Other checks may also produce `INVALID_LOOP` issues for different reasons in the same pass — see the pipeline's merge behavior in `repair.md`. Two active `loop_length` instances with different `comparison`/`length` (e.g. one `Lt` and one `Gt`) reproduce the pre-#177 "both min and max active" configuration — they merge into one `INVALID_LOOP` issue per the same dedup rule.

`cycle_kind` (GitHub issue #217, see `CycleKind`'s doc comment above) restricts which enumerated cycles this check evaluates by directionality — `Any` (default) considers every cycle, `TwoWay` only cycles with every edge bidirectional, `OneWay` only cycles containing at least one edge with no reverse.

### ExternalEscapeDiversityCheck

```rust
pub const EXTERNAL_ESCAPE_DIVERSITY_DEFAULT: u32 = 3;

pub struct ExternalEscapeDiversityCheck {
    pub min_distinct_exits: u32,
    pub cycle_kind: CycleKind,
}
```

Detects cycles that are "locally trapped" despite having many outgoing connections — see issue #32. Uses the same enumeration pipeline as `LoopLengthCheck` (`nav_graph` → `find_all_simple_cycles` → `dedup_bidirectional_pairs`, same silent skip on `CycleSearchResult::TooManyCycles`), but the filter is purely topological rather than length- or geometry-based: for each cycle, collect the set of cycle vertices (nav-nodes touched by any of its nav-edges), then count the distinct nav-nodes outside that set reached by a direct outgoing nav-edge from any cycle vertex (`distinct_exit_count`). No further traversal past that one hop, no geometry, no connected-component analysis on the rest of the graph — a cycle with 8 outgoing edges that all land on the same external node scores 1, not 8.

If any cycle's distinct exit count is below `min_distinct_exits`, fires a single `InvalidLoopIssue::new_from_check("external_escape_diversity", all, invalid, invalid_sources)` with `.with_detail("external_escape_diversity", "min_distinct_exits", self.min_distinct_exits.to_string())` chained on. No issue is fired if `invalid` is empty. Can be active alongside `LoopLengthCheck` — both merge into one `INVALID_LOOP` issue per the same dedup rule.

`cycle_kind` (GitHub issue #217) restricts which enumerated cycles this check evaluates by directionality — see `CycleKind`'s doc comment above.

### LoopDistanceFromStartCheck

```rust
pub const LOOP_DISTANCE_FROM_START_DEFAULT: u32 = 0;

pub struct LoopDistanceFromStartCheck {
    pub min_distance_from_start: u32,
    pub cycle_kind: CycleKind,
}
```

Flags simple cycles placed too close to `meta.start` in progression space — see GitHub issue #33. Uses `maze.analysis.distance_from_start` (`HashMap<NavNodeId, usize>`, tile distance, lazily computed and cached — see `graph-analytics.md`'s "Distance Maps" section), then the same cycle enumeration pipeline as the other loop checks (`nav_graph` → `find_all_simple_cycles` → `dedup_bidirectional_pairs`, same silent skip on `CycleSearchResult::TooManyCycles`). A cycle's distance from start is the **minimum** tile distance among all nav-nodes the cycle touches (every `from`/`to` endpoint of its nav-edges) — the cycle's closest point to start, not its average or farthest — computed by `cycle_min_distance` (`maze-core/src/graph/distance_map.rs`), the single shared reduction `LoopDistanceFromFinishCheck` (below) reuses too, rather than each check carrying its own copy. A nav-node unreachable from start is excluded from that minimum; if every touched nav-node is unreachable the cycle is treated as having no defined distance and never flagged.

Silently skips (no issue, no panic) if `meta.start` is unset — `distance_from_start` returns `None` in that case, and that failure mode belongs to `MissingEndpointsCheck`, not this check.

Default `0` never fires on its own — the threshold has no natural default (unlike a tile-length minimum), so the check is a no-op until a user picks a value. If any cycles closer than the threshold are found, fires a single `InvalidLoopIssue::new_from_check("loop_distance_from_start", all, invalid, invalid_sources)` with `.with_detail("loop_distance_from_start", "min_distance_from_start", self.min_distance_from_start.to_string())` chained on. Can be active alongside any other `INVALID_LOOP`-producing check — all merge into one issue per the same dedup rule.

`cycle_kind` (GitHub issue #217) restricts which enumerated cycles this check evaluates by directionality — see `CycleKind`'s doc comment above.

### LoopDistanceFromFinishCheck

```rust
pub const LOOP_DISTANCE_FROM_FINISH_DEFAULT: u32 = 0;

pub struct LoopDistanceFromFinishCheck {
    pub min_distance_from_finish: u32,
    pub cycle_kind: CycleKind,
}
```

Symmetric counterpart to `LoopDistanceFromStartCheck` — flags simple cycles placed too close to `meta.finish` instead. Uses `maze.analysis.distance_from_finish` (distance **to** finish, following directed edges backward), same cycle enumeration pipeline, same "minimum among touched nav-nodes" rule, same silent skip on missing `meta.finish` or `TooManyCycles` overflow.

Fires `InvalidLoopIssue::new_from_check("loop_distance_from_finish", all, invalid, invalid_sources)` with `.with_detail("loop_distance_from_finish", "min_distance_from_finish", self.min_distance_from_finish.to_string())` chained on.

`cycle_kind` (GitHub issue #217) restricts which enumerated cycles this check evaluates by directionality — see `CycleKind`'s doc comment above.

### MaxLoopDensityCheck

```rust
pub const MAX_LOOP_DENSITY_DEFAULT: u32 = 30;

pub struct MaxLoopDensityCheck {
    pub max_density: u32,
}
```

Flags every simple loop invalid when too large a share of the field is covered by loops overall — see GitHub issue #37. Unlike the other loop checks, this one judges the maze's loops as a set rather than each cycle independently — which is also why it flags `INVALID_LOOP_GROUP` rather than `INVALID_LOOP`: a flagged loop here isn't invalid on its own terms (the way a too-short or too-long loop is), it's picked as part of a group-level decision across every loop on the field. See `INVALID_LOOP_GROUP`'s doc comment and `InvalidLoopGroupIssue` (`invalid`/`valid: Vec<Vec<EdgeId>>`, distinct type/kind from `InvalidLoopIssue`'s `all`/index scheme).

Same cycle enumeration pipeline as the other loop checks (`nav_graph` → `find_all_simple_cycles` → `dedup_bidirectional_pairs`, same silent skip on `CycleSearchResult::TooManyCycles` overflow), then resolves every cycle to its base-`Graph` `EdgeId`s via `resolve_to_edge_ids` same as the others, but additionally maps each cycle's edges to the set of base-`Graph` `NodeId`s (cells) its edges touch. **Density** is the count of distinct field cells covered by any loop (a cell shared by several loops counts once), expressed per 100 field cells (`maze.field.cell_count()`): `covered_cells * 100 / field_cells`. If density is at or below `max_density`, the check is silent — same as every other loop check producing no issue when nothing is wrong.

If density exceeds `max_density`, the check does **not** pick a subset — it flags every enumerated loop `invalid` at once (`valid` stays empty). Deciding *which* loops to actually break is a repair strategy's job (`InvalidLoopGroupSelectStrategy`, see `repair.md`), not this check's — see GitHub issue #183. This is why `rng` goes unused here (see the `Check` trait's `rng` note above): there is no per-check selection to randomize.

Fires a single `InvalidLoopGroupIssue::new_from_check("max_loop_density", invalid, vec![], invalid_sources)` with `.with_detail("max_loop_density", "max_density", self.max_density.to_string())` chained on.

### MaxLoopsCountCheck

```rust
pub const MAX_LOOPS_COUNT_DEFAULT: u32 = 20;

pub struct MaxLoopsCountCheck {
    pub max_loops_count: u32,
}
```

Count-based sibling of `MaxLoopDensityCheck` — see GitHub issue #37/#183 and the `Comparison` section's count-vs-count merge rule above (kept a separate check type from `min_loops_count` since a deficit and a surplus name different corrective actions). Also flags `INVALID_LOOP_GROUP`, same all-or-nothing semantics as `MaxLoopDensityCheck` (the check flags every loop it finds `invalid` at once when it fires; picking a subset to actually break is `InvalidLoopGroupSelectStrategy`'s job).

**The fire/no-fire threshold compares against `analytics.cycle_count`** — the same independent-cycle count (Euler's formula, `E - V + C` on the pure-cycle core, see `graph-analytics.md`) shown to the user as the "Cycle count" analytics stat, and what `MinLoopsCountCheck` already compares against. This is deliberately **not** the raw count from `find_deduped_simple_cycles`'s simple-cycle enumeration, which also counts every composite cycle (a union of two or more independent loops walked as one bigger loop) and so is a much larger, unstable number — comparing against it would make the check refire on the same composite cycle indefinitely even after every independent loop underneath it has already been broken down to the target count. Once `cycle_count` exceeds `max_loops_count`, the check falls back to `find_deduped_simple_cycles` to actually build the flagged (and offered-to-repair) cycle list — a repair strategy needs concrete edge-id cycles to cut, and cutting any one of them (independent or composite) lowers `cycle_count` by exactly one, so the raw simple-cycle enumeration is the right shape for `invalid` even though it's the wrong shape for the threshold comparison. Silently skips (no issue) if `analytics.cycle_analysis_overflowed`.

Fires a single `InvalidLoopGroupIssue::new_from_check("max_loops_count", invalid, vec![], invalid_sources)` with `.with_detail("max_loops_count", "max_loops_count", self.max_loops_count.to_string())` chained on.

`max_loop_density` and `max_loops_count` are currently the only two checks producing `INVALID_LOOP_GROUP` — if both are active in the same rule, they merge via `InvalidLoopGroupIssue`'s own `IssueMerge` impl (a dedicated implementation, not a reuse of `InvalidLoopIssue`'s `merge_cycle_sets`, since the two types no longer share the same `all`/index field shape): `invalid`/`valid` are deduped independently by `canonical_cycle_key`, and a cycle flagged invalid by either side wins over the other side calling it valid — see that type's doc comment for the exact rule.

`InvalidLoopGroupSelectStrategy` (see `repair.md`'s "Built-in Strategies") is the registered repair strategy for `INVALID_LOOP_GROUP`.

### SccCountCheck

```rust
pub const MAX_SCC_COUNT_DEFAULT: u32 = 1;

pub struct SccCountCheck {
    pub max_scc_count: u32,
}
```

Flags an excessively fragmented graph — see GitHub issue #48. Uses `maze.analysis.scc(&maze.graph)` (cached per `graph.version()` — see `analysis.md`), itself backed by `build_scc` (`maze-core/src/graph/scc.rs`, Tarjan's algorithm), rather than re-implementing or directly recomputing SCC; counts `ConnectedComponents::components.len()`. If the count is at or below `max_scc_count`, the check is silent. If it exceeds `max_scc_count`, fires `ExcessiveSccCountIssue::new_from_check("scc_count", self.max_scc_count)` with `.with_detail("scc_count", "max_scc_count", self.max_scc_count.to_string())` and `.with_detail("scc_count", "scc_count", count.to_string())` chained on — both raw values for the web UI to render a specific message, `max_scc_count` for `ReduceSccCountStrategy` (see `repair.md`) to compute how many regions to merge.

### MinRegionSizeCheck

```rust
pub const MIN_REGION_SIZE_DEFAULT: u32 = 20;

pub struct MinRegionSizeCheck {
    pub min_region_size: u32,
    pub region_classes: Vec<RegionClass>,
}
```

Flags SCC regions with fewer tiles than a configured absolute minimum — see GitHub issue #50. Uses `maze.analysis.scc(&maze.graph)` (same cache `SccCountCheck` reads), and flags every component whose `len()` is below `min_region_size`. If no region is undersized, the check is silent. Otherwise fires a single `RegionNeedsExpansionIssue::new_from_check("min_region_size", invalid, invalid_sources)` with `.with_detail("min_region_size", "min_region_size", self.min_region_size.to_string())` chained on — `invalid` holds every undersized component's index into `scc.components`.

`region_classes` restricts the check to SCC regions of the listed `RegionClass`(es) (Path/Alternative/Unreachable/Trap — see `graph-analytics.md`'s "Region Classes" section) — see GitHub issue #54. Empty means no region matches (the check is always silent). All four classes (`ALL_REGION_CLASSES`, the wasm layer's `"all"` dropdown option) means every region is checked, the pre-#54 behavior, and skips computing `RegionClass`es entirely (no `start`/`finish` requirement in that case). For any other non-empty subset, the check additionally needs `maze.analysis.region_classes(&maze.graph, start, finish)` to look up each component's class; if either `maze.meta.start` or `maze.meta.finish` is `None`, the check is silent (classification unavailable — same failure mode `MinRegionCountCheck` has).

### MinRegionRatioCheck

```rust
pub const MIN_REGION_RATIO_DEFAULT: u32 = 25;

pub struct MinRegionRatioCheck {
    pub min_region_ratio: u32,
    pub region_classes: Vec<RegionClass>,
}
```

Counterpart to `MinRegionSizeCheck` using a relative threshold instead of an absolute tile count — see GitHub issue #50. Flags every SCC region covering less than `min_region_ratio` percent of the field (`maze.field.cell_count()`): `region.len() * 100 < min_region_ratio * field_cells`. Silently skips (no issue) if the field has zero cells. If no region is undersized, the check is silent. Otherwise fires a single `RegionNeedsExpansionIssue::new_from_check("min_region_ratio", invalid, invalid_sources)` with `.with_detail("min_region_ratio", "min_region_ratio", self.min_region_ratio.to_string())` chained on.

`region_classes` works exactly as for `MinRegionSizeCheck` above — see GitHub issue #54.

Can be active alongside `MinRegionSizeCheck` — both produce `REGION_NEEDS_EXPANSION` and merge into one issue (see `merge_regions_needing_expansion` in `repair.md`'s "Pipeline" section): since both checks read the same `scc()` cache entry within one QC pass, a region's component index is stable across the merge, so unioning `invalid` and `invalid_sources` needs no remap, unlike the cycle-index remap `merge_invalid_loops` must do.

### MaxRegionSizeCheck

```rust
pub const MAX_REGION_SIZE_DEFAULT: u32 = 1_000_000;

pub struct MaxRegionSizeCheck {
    pub max_region_size: u32,
    pub region_classes: Vec<RegionClass>,
}
```

Flags SCC regions with more tiles than a configured absolute maximum — see GitHub issue #177. Symmetric counterpart to `MinRegionSizeCheck`, but flags `REGION_NEEDS_SHRINK` (a distinct issue kind — see that kind's doc comment above for why this isn't a `Comparison`-merged variant of `MinRegionSizeCheck`) instead of `REGION_NEEDS_EXPANSION`. Uses the same `scc()` cache, flags every component whose `len()` is above `max_region_size`. If no region is oversized, the check is silent. Otherwise fires a single `RegionNeedsShrinkIssue::new_from_check("max_region_size", invalid, invalid_sources)` with `.with_detail("max_region_size", "max_region_size", self.max_region_size.to_string())` chained on.

`region_classes` works exactly as for `MinRegionSizeCheck` — see GitHub issue #54.

**No repair strategy is registered for `REGION_NEEDS_SHRINK` yet** — see GitHub issue #181.

### MaxRegionRatioCheck

```rust
pub const MAX_REGION_RATIO_DEFAULT: u32 = 75;

pub struct MaxRegionRatioCheck {
    pub max_region_ratio: u32,
    pub region_classes: Vec<RegionClass>,
}
```

Counterpart to `MaxRegionSizeCheck` using a relative threshold instead of an absolute tile count — see GitHub issue #177, mirrors `MinRegionRatioCheck`'s relationship to `MinRegionSizeCheck`. Flags every SCC region covering more than `max_region_ratio` percent of the field: `region.len() * 100 > max_region_ratio * field_cells`. Silently skips (no issue) if the field has zero cells. Otherwise fires a single `RegionNeedsShrinkIssue::new_from_check("max_region_ratio", invalid, invalid_sources)` with `.with_detail("max_region_ratio", "max_region_ratio", self.max_region_ratio.to_string())` chained on.

`region_classes` works exactly as for `MinRegionSizeCheck` — see GitHub issue #54. Can be active alongside `MaxRegionSizeCheck` — both produce `REGION_NEEDS_SHRINK` and merge into one issue, same rationale as `MinRegionSizeCheck`/`MinRegionRatioCheck`'s merge.

### MinRegionCountCheck

```rust
pub const MIN_REGION_COUNT_DEFAULT: u32 = 0;

pub struct MinRegionCountCheck {
    pub min_counts: HashMap<RegionClass, u32>,
}
```

Flags a region-count shortfall or surplus per `RegionClass` (Path/Alternative/Unreachable/Trap — see `graph-analytics.md`'s "Region Classes" section) — see GitHub issue #55 and issue #59's "Region Balance" data model. Lets a user enforce structural variety (e.g. guarantee at least N trap or alternative-route regions) instead of only constraining individual region size/ratio, and lets `MissingRegionsStrategy` (see `repair.md`) spend any class's surplus above its minimum when fixing a different class's shortfall.

A single instance carries one `min_count` threshold per class (`MIN_REGION_COUNT_DEFAULT = 0` — unset, that class is never checked either way). Unlike before GitHub issue #60 (retired), there is normally exactly **one** active instance: it evaluates all four classes' counts in one pass rather than needing one instance per class.

Uses `maze.analysis.region_classes(&maze.graph, start, finish)` and counts entries per class. Silently skips (no issue) if either `maze.meta.start` or `maze.meta.finish` is `None` — same as `UnreachableFinishCheck`/the loop-distance checks, that failure mode belongs to `MissingEndpointsCheck`, not this check. For each class with a non-zero configured minimum, computes `balance = count as i64 - min_count as i64`; a class at exactly its minimum (`balance == 0`) is omitted from the result entirely — only off-target classes are reported, each as `+N` (surplus) or `-N` (shortfall). If every configured class is at its minimum, the check is silent. Otherwise fires `MissingRegionsIssue::new_from_check("min_region_count", balance_by_class)` with `.with_detail("min_region_count", "region_classes", <comma-joined list of off-target classes>)` chained on.

`MissingRegionsStrategy` (see `repair.md`) is the registered `RepairStrategy` for `MISSING_REGIONS`: it creates/converts regions for every `-N` class, optionally spending `+N` surplus from other classes via cross-region growth or reuse-merge to reach a configured `min_region_size`.

### TeleportDuplicatesConnectionCheck

```rust
pub struct TeleportDuplicatesConnectionCheck {
    pub instance_id: String,
    pub protect_route: bool,
}
```

Flags a teleport edge (`EdgeKind::Teleport`) as invalid when a regular (`EdgeKind::Basic`) connection already exists between the same pair of vertices in the same direction — see GitHub issue #74. A teleport that duplicates a passage the maze already has adds no new connectivity, only visual/navigational noise.

For every `Teleport` edge in `maze.graph`, checks whether a `Basic` edge exists with the same `from`/`to` (direction-specific — a `Basic` edge only in the *reverse* direction does not count as a duplicate). Each direction of a two-way teleport is its own `Teleport` edge and is flagged independently if it has its own matching `Basic` duplicate. If no teleport is flagged, the check is silent. Otherwise fires `InvalidTeleportIssue::new_from_check("teleport_duplicates_connection", invalid)` — `invalid` holds every flagged teleport's `EdgeId` directly.

`protect_route` (GitHub issue #78, default `true`) — see "`protect_route`: route protection for per-teleport checks" below.

### waypoint_distance_core — shared waypoint-distance engine

`quality_control::checks::waypoint_distance_core` (`maze-core/src/quality_control/checks/waypoint_distance_core.rs`). See GitHub issue #616.

```rust
pub enum Waypoint { Start, Finish, Any }

pub struct WaypointDistances { /* opaque */ }

impl WaypointDistances {
    pub fn new<T: Tessellation>(maze: &Maze<T>, waypoint: Waypoint) -> Option<Self>;
    pub fn distance_to(&self, node_id: NodeId) -> Option<usize>;
    pub fn distance_to_with_corridor_fallback(&self, node_id: NodeId) -> Option<usize>;
}

pub fn waypoint_distance_matches(
    distances: impl IntoIterator<Item = Option<usize>>,
    comparison: Comparison,
    threshold: u32,
) -> bool;
```

Shared by `TeleportWaypointDistanceCheck`, `OneWayWaypointDistanceCheck`, and `SplitDistanceFromWaypointCheck` — all three flag a candidate (a teleport edge, a one-way edge, a split tile) whose distance to a waypoint (start/finish) in progression space compares against a threshold, and previously duplicated the same `Waypoint`-shaped enum, the same `need_start`/`need_finish` resolution and early-skip, and the same per-node `waypoint_distance` closure. Each check's own `TeleportWaypoint`/`OneWayWaypoint`/`SplitWaypoint` is now a type alias for the shared `Waypoint` (kept as distinct names per check for call-site readability and because `check_factory.rs`/wire-level code already names them individually).

`WaypointDistances::new` builds the distance map(s) `waypoint` needs (via `MazeAnalysis::distance_from_start`/`distance_from_finish`) and returns `None` when the maze lacks a waypoint this instance needs set (`meta.start` for `Start`/`Any`, `meta.finish` for `Finish`/`Any`) — covered by `MissingEndpointsCheck`; every caller returns early on `None`, same skip behavior as before this engine existed.

`distance_to` resolves a node via `NavGraph::nav_node_for` only (used by the teleport/one-way checks, whose candidates are always genuine nav-nodes). `distance_to_with_corridor_fallback` additionally falls back to `NavGraph::corridor_index` when the node has no `NavNodeId` of its own (used by `SplitDistanceFromWaypointCheck`, whose extra split node very often sits on a plain-corridor tile compressed into some other nav-edge's interior `path` — see GitHub issue #248's original bug report). Both reduce to the **minimum** distance across whichever of `distance_from_start`/`distance_from_finish` the instance's `waypoint` requires, treating an unreachable/absent map entry as no defined distance rather than `0` — the same "unreachable means no defined distance" rule `LoopDistanceFromStartCheck` already follows.

`waypoint_distance_matches` is the shared "reduce this candidate's own per-endpoint distances to their minimum, then compare" step (a teleport's `from`/`to`, a one-way's `from`/`to`, or — for the split check, which folds its own `nodes.iter()` minimum itself before calling `comparison.compare` directly, since its candidate is a variable-length node list rather than a fixed pair).

### TeleportWaypointDistanceCheck

```rust
pub const TELEPORT_WAYPOINT_DISTANCE_DEFAULT: u32 = 0;

pub enum TeleportWaypoint { Start, Finish, Any }
pub enum TeleportEdgeSelector { EntryOnly, EntryOrExit }

pub struct TeleportWaypointDistanceCheck {
    pub instance_id: String,
    pub distance: u32,
    pub comparison: Comparison,
    pub waypoint: TeleportWaypoint,
    pub edge: TeleportEdgeSelector,
    pub protect_route: bool,
}
```

Flags a teleport edge whose distance to a waypoint (start/finish) in progression space compares against a configured threshold — see GitHub issue #74/#177. Multiple instances may be active at once (different `waypoint`/`edge`/`distance`/`comparison` combinations are all legitimate simultaneously, e.g. "entry must be far from start" AND separately "exit must be far from finish") — multiple instances (see "Available checks" below), same rationale as `MinRegionCountCheck`.

`comparison` (GitHub issue #177, default `Lt`) — see the "Comparison operator" section above. `Lt` reproduces the pre-#177 "too close" behavior (flag if closer than `distance`); other operators (e.g. `Gt`, "too far") are new, added for taxonomy completeness even though the issue that introduced `Comparison` didn't name this check explicitly.

Distance is logical (tile count via `maze.analysis.distance_from_start`/`distance_from_finish`, see `graph-analytics.md`'s "Distance Maps" section), never geometric. For each teleport edge, resolves the relevant endpoint(s) (`from` only for `EntryOnly`, both `from` and `to` for `EntryOrExit`) to a `NavNodeId` via `maze.analysis.nav_graph(...).nav_node_for(...)` — always `Some` for a teleport endpoint, since a node touching a `Teleport` edge is never compressed into a passage node (see `nav-graph.md`'s "Passage Node" exemption). Looks up each resolved endpoint's distance in the relevant map(s) (`distance_from_start` for `Start`, `distance_from_finish` for `Finish`, both for `Any`) and takes the **minimum** across every relevant (endpoint, waypoint) combination — a teleport is flagged if `comparison.compare(min_distance, distance)` is true. A combination whose endpoint is absent from the relevant distance map (unreachable from that waypoint) is skipped entirely, not treated as distance `0` — if every relevant combination is unreachable, the teleport is never flagged, symmetric with `LoopDistanceFromStartCheck`'s "cycle has no defined distance" rule.

Silently skips (no issue) if the maze doesn't have the waypoint(s) this instance needs set (`meta.start` for `Start`/`Any`, `meta.finish` for `Finish`/`Any`) — covered by `MissingEndpointsCheck`, same rationale as the loop-distance checks. Default `distance` of `0` never fires on its own under `Lt`, same as `LoopDistanceFromStartCheck`'s `min_distance_from_start`.

If any teleports are flagged, fires `InvalidTeleportIssue::new_from_check("teleport_waypoint_distance", invalid)` with `.with_detail("teleport_waypoint_distance", "distance", self.distance.to_string())` chained on. Can be active alongside `TeleportDuplicatesConnectionCheck` (or another `teleport_waypoint_distance` instance) — all merge into one `INVALID_TELEPORT` issue per the dedup rule in `repair.md`'s "Pipeline" section.

`protect_route` (GitHub issue #78, default `true`) — see "`protect_route`: route protection for per-teleport checks" below.

`RemoveTeleportStrategy` (see `repair.md`) is the registered `RepairStrategy` for `INVALID_TELEPORT` — removes every flagged teleport edge outright.

### Geometric distance (`space::geometric_distance`)

Shared utility the geometric checks build on — see GitHub issue #74 and `Specs/space.md`'s
"Geometry" (GitHub issue #759). Positions are core world coordinates (area-1 cells for every
built-in tessellation, math Y-up, no display orientation): a cell's position is
`space::cell_position(cell)` — its `Tessellation::center` together with its `cell_scale`.

**Folds (GitHub issue #834).** The functions below are planar and ignore topology folds. The distance contract for folded floors (`surface_distance`, `DistanceResult`, `WithinLimit`, per-check policy for `Unknown`/`Unsupported`) is in `Specs/topology.md`, "Distance contract".

**Distances are in `cell_scale` units.** Every geometric distance is the planar world distance
divided by the mean `cell_scale` of the two positions (`space.md`'s "Scale between two
positions"), so a threshold means the same number of
"cell sizes" on any tessellation (for the built-in ones `cell_scale == 1` everywhere, so world
units and cell units coincide). This was an intentional scale change for hex, triangle and Cairo in
#759: before it, distances used each tessellation's own projection (hex center spacing √3,
triangle side 2); now adjacent hex centers are ≈1.075 apart and adjacent triangle centroids
≈0.877.

`space::geometric_distance::<T>(a, b) -> f64` is the distance between two cells' centers. Purely
geometric — unrelated to graph/nav distance (`MazeAnalysis::distance_from_start`/
`distance_from_finish`, used by `TeleportWaypointDistanceCheck` above), which counts tile-hops along
actual edges instead of straight-line distance.

`space::edge_position::<T>(field, from, to) -> ScaledPoint` (`field`: the `Field` of the edge's level; fold-aware since GitHub issue #833) (GitHub issue #199 follow-up) is the position of
the *edge* between two cells: the contact point of the face between them (`contact_point`, where a
passage renders), measured in the mean `cell_scale` of both cells — needed because an edge like a
one-way passage renders visually on the tile border it crosses, not at either endpoint node. Two
cells that share no face and no active fold fall back to the midpoint of their centers.
Edge-to-edge distance is `space::floor_aware_xy_distance` over two `edge_position`s, each resolved
once per edge before any pair is compared (`OneWayGroupGeometricProximityCheck`, cross-element
one-way occurrences) — never once per pair.

**Surface distance on glued fields (GitHub issue #838)**: every geometric-distance check measures through `space::FloorMetrics` (one `SurfaceMetric` per floor, built once per check run) instead of calling `floor_aware_xy_distance` directly. A floor without folds takes the bit-identical planar path, so canonical baselines do not change. On a floor with folds the check compares a distance *bracket*; a pair whose bracket straddles the threshold (`Unknown`) or whose floor has a topological-only fold (`Unsupported`) is neither flagged nor cleared — it is counted in `Maze::distance_diagnostics` and reported once per final pass as `IndeterminateDistance` (see below). The rule-level `approximate_topology` param switches the checks to `DistancePolicy::Approximate`. See `topology.md`, "Floor distance".

**Floor-aware variants (GitHub issue #342, multi-floor mazes)**: `space::floor_aware_distance::<T>(a_level: usize, a: T::CellId, b_level: usize, b: T::CellId, include_height: bool) -> f64` and `space::floor_aware_xy_distance(a_level, a: ScaledPoint, b_level, b: ScaledPoint, include_height: bool) -> f64` (the shared core, over pre-resolved positions) are the multi-floor counterparts of `geometric_distance`. With `include_height: false` they reproduce the plain (non-floor-aware) function exactly, floor indices ignored entirely — the correct behavior for a single-floor maze or when a caller wants x-y distance only. With `include_height: true`, the floor difference (`b_level as f64 - a_level as f64`) is folded in as a third coordinate, one `cell_scale` unit per floor apart, combined with the x-y distance via ordinary 3D Euclidean distance (`sqrt(dx² + dy² + dz²)`). These functions never decide *whether* a cross-floor pair should be evaluated at all — that decision belongs entirely to `GeometricFloorMode` below; a caller wanting "cross-floor pairs never count" skips calling the distance function for a mismatched pair rather than expecting it here.

**`GeometricFloorMode` (`quality_control::geometric_floor_mode`, GitHub issue #342)** — shared cross-floor policy enum used by every geometric-distance check (`TeleportGeometricLengthCheck`, `OneWayGroupGeometricProximityCheck`, `SplitGroupGeometricProximityCheck`), mirroring `Comparison`'s "shared parametrizing enum" shape:

```rust
pub enum GeometricFloorMode {
    Ignore,
    AsCoordinate,
    SameFloorOnly,
}
```

- `Ignore` — floor is ignored entirely; plain x-y distance, same behavior as before floors existed (`include_height() == false`).
- `AsCoordinate` — floor difference becomes a third coordinate, one `cell_scale` unit per floor apart, folded into the same Euclidean distance as x/y via `floor_aware_distance`/`floor_aware_xy_distance` (`include_height() == true`).
- `SameFloorOnly` — a pair spanning different floors never fails the check, regardless of `Comparison`/threshold; each check's own scan skips such a pair *before* computing any distance at all (the distance function is never called for it). Same-floor pairs under this mode still compute a plain x-y distance (`include_height() == false`).

`as_str()`/`from_str()` round-trip through `"ignore"`/`"as_coordinate"`/`"same_floor_only"` for the wasm param boundary. **Default is `SameFloorOnly` for all three checks** (`TELEPORT_GEOMETRIC_LENGTH_DEFAULT_FLOOR_MODE`, `ONE_WAY_GROUP_GEOMETRIC_PROXIMITY_DEFAULT_FLOOR_MODE`, `SPLIT_GROUP_GEOMETRIC_PROXIMITY_DEFAULT_FLOOR_MODE`, all `= GeometricFloorMode::SameFloorOnly`) — this reproduces pre-#342 behavior exactly for a newly-added floor (a cross-floor pair never counted as close, since no cross-floor pair could exist before floors did), so enabling multi-floor mazes doesn't silently change any existing single-floor maze's check results, and doesn't silently start flagging cross-floor pairs a user hasn't opted into comparing.

Repair strategies for these three checks (`TeleportGroupSelectStrategy`, `OneWayGroupSelectStrategy`, `SplitGroupSelectStrategy`, all built on the shared `group_select_apply` — see `repair.md`) need no floor-mode awareness: they operate purely on element/edge ids and membership counts once a group has already been identified by the check, with no coordinate/geometry logic of their own.

**WASM Interface**: cell centers come from the geometry snapshot (`geometry_snapshot`, `Specs/space.md`'s "Geometry snapshot lifecycle"); `maze-web`'s `cartesianCache.ts` serves them synchronously from the cached snapshot.

### TeleportGeometricLengthCheck

```rust
pub const TELEPORT_GEOMETRIC_LENGTH_DEFAULT: f64 = 0.0;

pub struct TeleportGeometricLengthCheck {
    pub instance_id: String,
    pub comparison: Comparison,
    pub length: f64,
    pub protect_route: bool,
    pub floor_mode: GeometricFloorMode,
}
```

Merges the former `TeleportMinGeometricLengthCheck`/`TeleportMaxGeometricLengthCheck` — see GitHub issue #74/#177's "Comparison operator" rule above (`comparison: Lt` reproduces the old "shorter than minimum" behavior, `Gt` reproduces "longer than maximum"). `check_type_id() == "teleport_geometric_length"`. Flags a teleport edge whose geometric (Euclidean, unit tile scale) distance between its entry and exit compares against `length`. A teleport meant to feel like a meaningful "jump" across the maze becomes pointless noise if its endpoints are only a couple of tiles apart in Cartesian space, even when they're topologically far (no direct passage); conversely a maximum keeps teleports from spanning the entire field when a more local "jump" is desired.

Distance is purely geometric — via `space::floor_aware_distance` (cell centers in `cell_scale` units, see the "Geometric distance"/floor-aware-variants section above), resolving each teleport edge's `from`/`to` maze `NodeId` to its tessellation `Point` and level index via `maze.field.cell_of(...)`/`maze.field.level_index_of(...)`. Never logical/graph distance (that's `TeleportWaypointDistanceCheck`'s concern). A teleport endpoint whose point/level can't be resolved (shouldn't happen for a live edge in a well-formed `Maze`) is silently excluded from `invalid`, not treated as distance `0`.

`floor_mode` (GitHub issue #342, default `SameFloorOnly`) governs how a teleport crossing floors is treated — see `GeometricFloorMode` above. Under `SameFloorOnly` a cross-floor teleport is skipped before any distance is computed, so it never fails the check regardless of `comparison`/`length`.

No waypoint/edge-selector parameters — unlike `TeleportWaypointDistanceCheck`, geometric length is a property of the teleport edge alone, not relative to start/finish. Default `length` of `0.0` with `comparison: Lt` never fires on its own (no distance is negative).

If any teleports are flagged, fires `InvalidTeleportIssue::new_from_check("teleport_geometric_length", invalid)` with `.with_detail("teleport_geometric_length", "length", self.length.to_string())` chained on. Can be active alongside any other `INVALID_TELEPORT`-producing check — all merge into one issue per the dedup rule in `repair.md`'s "Pipeline" section. Two active instances with different `comparison`/`length` (e.g. one `Lt` and one `Gt`) reproduce the pre-#177 "both min and max active" configuration.

`protect_route` (GitHub issue #78, default `true`) — see "`protect_route`: route protection for per-teleport checks" below.

### TeleportGraphDistanceCheck

```rust
pub const TELEPORT_GRAPH_DISTANCE_DEFAULT: u32 = 0;

pub struct TeleportGraphDistanceCheck {
    pub instance_id: String,
    pub comparison: Comparison,
    pub distance: u32,
    pub protect_route: bool,
}
```

`check_type_id() == "teleport_graph_distance"` — see GitHub issue #191. Mirrors `TeleportGeometricLengthCheck`'s shape (`comparison` + threshold, `protect_route`), but flags a teleport edge whose logical (graph/tile-hop) distance between its entry and exit compares against `distance`, instead of Euclidean distance. A teleport can be geometrically short (adjacent tiles) yet logically very far apart (or unreachable without it), and vice versa — only the geometric case was previously covered.

Distance is computed via the same nav-graph Dijkstra infrastructure `TeleportWaypointDistanceCheck`/`TeleportGroupProximityCheck` use (`graph::distance_map::compute_distance_map_filtered_bounded`), but as a **single directed forward pass** (entry -> exit) — unlike those two checks, which reduce `min(forward, reverse)` because either direction is equally meaningful for their own questions (a waypoint distance, a proximity relation). Here the question is inherently directional: "can a pedestrian walk from entry to exit without this edge" — a reverse-direction path (exit -> entry) says nothing about that. This matters concretely for a two-way teleport (two independent `EdgeId`s, entry->exit and exit->entry): the opposite-direction edge trivially connects exit -> entry in one hop, but including a reverse pass would let that hop masquerade as evidence of an entry -> exit path, wrongly reporting distance `1` for a teleport pair with no other connection at all. The Dijkstra pass excludes exactly the teleport edge being measured itself — "as if the teleport edge itself were absent" per the issue — **not** every teleport hop in the graph, unlike `TeleportGroupProximityCheck`'s exclusion: this check cares whether *some other* teleport can substitute as a shortcut is irrelevant here, only whether a pedestrian (or other-teleport-assisted) path exists without this specific edge. The exclusion is kind-aware, same rule as `TeleportGroupProximityCheck::is_not_teleport_hop`: a one-hop nav-edge with `path == [from, to]` is only excluded when no `Basic` edge also exists between the pair (`graph.edge_between_kind(from, to, Basic)`) — a `Basic` edge may run parallel to the teleport in the same direction between the same pair (`Graph::add_edge`'s kind-aware dedup builds one one-hop `NavEdge` per physical edge in that case, not one shared `NavEdge`), and matching on `path` alone would wrongly exclude that genuine pedestrian passage too.

An endpoint pair with no defined path between them (absent from the distance map once the teleport edge is excluded) is treated the same way `TeleportWaypointDistanceCheck` treats unreachable nodes — never flagged for that reason alone, regardless of `comparison`.

If any teleports are flagged, fires `InvalidTeleportIssue::new_from_check("teleport_graph_distance", invalid)` with `.with_detail("teleport_graph_distance", "distance", self.distance.to_string())` chained on. Can be active alongside any other `INVALID_TELEPORT`-producing check — all merge into one issue per the dedup rule in `repair.md`'s "Pipeline" section.

`protect_route` (GitHub issue #78, default `true`) — see "`protect_route`: route protection for per-teleport checks" below.

### TeleportSuperHubAvoidanceCheck

```rust
pub const TELEPORT_SUPER_HUB_MAX_CONNECTIONS_DEFAULT: u32 = 1_000;

pub enum TeleportHubEdgeSelector {
    Entry,
    Exit,
    EntryOrExit,
}

pub struct TeleportSuperHubAvoidanceCheck {
    pub instance_id: String,
    pub max_connections: u32,
    pub edge: TeleportHubEdgeSelector,
    pub protect_route: bool,
}
```

Flags a teleport edge whose entry and/or exit vertex already has more than a configured maximum number of outgoing connections (of any `EdgeKind`, not just `Basic`) — see GitHub issue #74. Prevents a teleport from turning an already-busy vertex ("hub") into an even busier one, which would make that vertex a disproportionately convenient shortcut hub.

Outgoing-connection count is computed once per check call (a single pass building a `HashMap<NodeId, u32>` of per-vertex outgoing-edge counts across the whole graph, not per-teleport), then looked up per teleport edge: for `Entry`, the count at the teleport's own `from` vertex (which always includes the teleport itself, since it originates there); for `Exit`, the count at the teleport's `to` vertex, counting edges outgoing *from* `to` — the teleport itself never contributes to this count, since it originates from `from`, not `to`. `EntryOrExit` flags the teleport if *either* end's count exceeds `max_connections` (`over(entry) || over(exit)`, "worst wins", same reduction shape as `TeleportWaypointDistanceCheck`'s `EntryOrExit`, though that one takes the closest/min instead since it flags on being *too small*).

Default `max_connections` of `1_000` is high enough that it never fires in practice, while still being a sane UI slider bound (unlike `u32::MAX`, which the WASM descriptor would otherwise have to clamp down separately — see "WASM Interface" below).

If any teleports are flagged, fires `InvalidTeleportIssue::new_from_check("teleport_super_hub_avoidance", invalid)` with `.with_detail("teleport_super_hub_avoidance", "max_connections", self.max_connections.to_string())` chained on. Can be active alongside any other `INVALID_TELEPORT`-producing check — all merge into one issue per the same dedup rule.

The wire-level (WASM/web) param id for `edge` is `edge_hub`, not `edge` — despite matching `TeleportWaypointDistanceCheck`'s Rust field name, it's a deliberately distinct param id so the two checks don't share i18n text (`edge`'s label/description talk about distance-to-waypoint, which makes no sense for a connection-count check — see GitHub issue #74's follow-up fix).

`protect_route` (GitHub issue #78, default `true`) — see "`protect_route`: route protection for per-teleport checks" below.

### TeleportSplitIntersectionCheck

```rust
pub enum TeleportSplitEdgeSelector {
    Entry,
    Exit,
    EntryOrExit,
}

pub struct TeleportSplitIntersectionCheck {
    pub instance_id: String,
    pub edge: TeleportSplitEdgeSelector,
    pub protect_route: bool,
}
```

Flags a `Teleport` edge (`EdgeKind::Teleport`) as invalid (`INVALID_TELEPORT`) when an end selected by `edge` belongs to a split cell (`Field::nodes_at(point).len() >= 2` — slot-0 counts the same as any other slot, see "Split tiles vs. split nodes" above) — see GitHub issue #257. Mirror check to `SplitTeleportIntersectionCheck` above (that one flags the split cell itself, `INVALID_SPLIT_TILE`; this one flags the teleport edge, `INVALID_TELEPORT`, for the same intersection).

`Entry` tests the teleport's `from` vertex (where a traveler enters the teleport), `Exit` tests its `to` vertex (where a traveler exits into — "leads into a split cell" per the issue title), `EntryOrExit` fires if either end sits in a split cell. Same `Entry`/`Exit`/`EntryOrExit` naming and semantics as `TeleportHubEdgeSelector` above.

If any teleports are flagged, fires `InvalidTeleportIssue::new_from_check("teleport_split_intersection", invalid)` — no `.with_detail` call (`edge` is a mode, not a narrated value). Can be active alongside any other `INVALID_TELEPORT`-producing check — all merge into one issue per the same dedup rule.

Repaired by the existing `RemoveTeleportStrategy` (already registered against `INVALID_TELEPORT`) — no new strategy.

The wire-level (WASM/web) param id for `edge` is `edge_split`, not `edge` — same rationale as `edge_hub` above: a deliberately distinct param id so this check doesn't share i18n text with `TeleportWaypointDistanceCheck`'s `edge`.

`protect_route` (GitHub issue #78, default `true`) — see "`protect_route`: route protection for per-teleport checks" below.

### proximity_scan_core — shared pairwise proximity scan engines

`quality_control::checks::proximity_scan_core` (`maze-core/src/quality_control/checks/proximity_scan_core.rs`). See GitHub issue #413 (tracking), #512 (own-hop exclusion generalized to per-candidate), and #196 (bounded traversal).

```rust
pub enum ScanAnchor {
    Single(NodeId),
    Endpoints(NodeId, NodeId),
    Multi(Vec<NodeId>),
}

#[allow(clippy::too_many_arguments)]
pub fn pairwise_graph_proximity_scan<C, K>(
    nav: &NavGraph,
    candidates: &[C],
    max_dist: usize,
    directed: bool,
    own_hop_pairs: impl Fn(&C) -> HashSet<(NodeId, NodeId)>,
    own_hop_kind_guard: impl Fn(&C, &NavEdge) -> bool,
    own_anchor: impl Fn(&C) -> ScanAnchor,
    other_anchor: impl Fn(&C) -> ScanAnchor,
    close_enough: impl FnMut(usize) -> bool,
    pair_excluded: impl FnMut(&C, &C) -> bool,
    on_close: impl FnMut(&C, &C) -> (Vec<K>, u32),
) -> Vec<(Vec<K>, u32)>;

pub fn pairwise_geometric_scan<C, K>(
    candidates: &[C],
    threshold: f64,
    pair_excluded: impl FnMut(&C, &C) -> bool,
    distance: impl FnMut(&C, &C) -> f64,
    on_close: impl FnMut(&C, &C) -> (Vec<K>, u32),
) -> Vec<(Vec<K>, u32)>;
```

Two shared scan engines, one per distance metric, used by every `*_group_*_proximity` check plus `CrossElementGraphProximityCheck`/`CrossElementGeometricProximityCheck`: `pairwise_geometric_scan` (Euclidean-distance checks) and `pairwise_graph_proximity_scan` (topological/tile-hop checks). Both eliminate what used to be near-identical per-check double-loop scan code.

**`pairwise_geometric_scan`** is the simpler of the two: for each `own` candidate, tries every `other` in list order, skipping `pair_excluded` pairs, and stops at the *first* one closer than `threshold` — "first close pair wins", not nearest. This first-match shape is safe for a geometric scan because Euclidean `distance` is symmetric and has no traversal-order dependency the way a directed graph walk does.

**`pairwise_graph_proximity_scan`** is the topological counterpart, with a materially different scan strategy: for each `own` candidate, it finds the single **nearest** accepted `other` candidate (not merely the first one in `candidates` order) via `nearest_candidate_within` (a private helper), one bounded Dijkstra-style traversal per `own` anchor node (two when `directed`, one per direction). A pure first-in-list-order scan can under-report a check's real closest pair purely due to iteration order — e.g. a `VerticalPassage`'s far endpoint could shadow its own near endpoint in the candidates list, hiding a genuinely close pair; nearest-match removes that ordering dependency entirely (this was a regression bug in the pre-shared-engine per-check implementations, fixed as part of this engine's introduction).

Per-parameter behavior:
- **`ScanAnchor`**: `Single(node)` for a one-point candidate (elevator stop, cross-element occurrence); `Endpoints(from, to)` for a two-ended element (a teleport, a one-way edge — both ends tried, closest wins, same "closest combination" reduction `TeleportProximityEdge::EntryOrExit` uses); `Multi(nodes)` for an arbitrary-length node set sharing one physical position (a split tile's every node, slot-0 included). `own_anchor`/`other_anchor` are independently configurable accessors (not one shared accessor) — needed by `TeleportGroupProximityCheck`, whose `own_edge`/`other_edge` roles can differ.
- **`directed`**: when `true`, both a forward and a reverse nav-graph traversal run per `own` anchor node and the closer of the two wins (the "either direction is equally a proximity problem" reduction `TeleportGroupProximityCheck`/`OneWayGroupGraphProximityCheck`/`SplitGroupGraphProximityCheck` need, since the nav graph is directed-only); `false` runs forward-only (every other current caller — elevator stops, vertical passages, cross-element, all of which only need pedestrian-forward closeness).
- **`own_hop_pairs(own) -> HashSet<(NodeId, NodeId)>`**: computed once per `own`, gives the exact directed node-pairs of `own`'s *own* fast-travel hop(s) to exclude from its own traversal (GitHub issue #512) — e.g. a teleport's own two directions, a one-way's own single direction, an elevator stop's own elevator's every hop. A hop through some *other* candidate's fast-travel connection is traversed normally; only `own`'s own connection is excluded, so a multi-ended/multi-stop element never pressures a neighbor merely by being one of several ends of the same physical element. The exclusion only ever matches a single-hop (`path.len() == 2`) `NavEdge`, since a fast-travel edge is never corridor-compressed. A split tile owns no fast-travel hop of its own, so `SplitGroupGraphProximityCheck` passes an always-empty set here.
- **`own_hop_kind_guard(own, edge: &NavEdge) -> bool`**: an additional per-edge filter beyond the node-pair match — most callers pass `|_, _| true`, but a caller whose fast-travel kind can coexist with a plain `Basic` edge on the exact same node pair (GitHub issue #197) must also check `NavEdge::is_teleport`/`is_elevator`/`is_vertical`, so that parallel `Basic` edge still counts as pedestrian proximity instead of being excluded alongside its fast-travel sibling. `TeleportGroupProximityCheck` is the only current caller needing this (`edge.is_teleport`).
- **`max_dist`**: bounds every Dijkstra pass (GitHub issue #196) to the largest raw tile-hop count `close_enough` could ever accept; a caller applying its own offset (`OneWayGroupGraphProximityCheck`'s `+1`) must shrink `max_dist` by that same offset.
- **`close_enough(raw_dist: usize) -> bool`**: a predicate rather than a bare threshold, so a caller's own offset (the `+1` above) stays local to the caller instead of the shared engine growing a parameter per caller's quirk.
- **Corridor-interior candidates**: `nearest_candidate_within` resolves a candidate anchored on a corridor-interior maze node (no `NavNodeId` of its own — e.g. a `Split` occurrence sitting on an otherwise-plain 2-degree tile) to its exact tile-hop offset within the corridor edge's `path`, rather than silently dropping it (a real bug in the pre-engine per-check code this was extracted from, GitHub issue #512 follow-up).

Every caller still owns its own `pair_excluded` (identity, same-type/same-owner exclusion, route protection, ...) and `on_close` (building the check's own group/element type). Fires per `own` candidate only when a nearest `other` both exists within `max_dist` and passes `close_enough` — every result is independent per `own`, so a symmetric pair is typically recorded twice (once from each side), consistent across every caller (see each check's own writeup below for its exact issue/group shape).

Current callers of `pairwise_graph_proximity_scan`: `TeleportGroupProximityCheck`, `OneWayGroupGraphProximityCheck`, `ElevatorStopGroupGraphProximityCheck`, `VerticalPassageGroupGraphProximityCheck`, `CrossElementGraphProximityCheck`, `SplitGroupGraphProximityCheck`. Current callers of `pairwise_geometric_scan`: `CrossElementGeometricProximityCheck` (the other `*_group_geometric_proximity` checks predate this engine's introduction and are not yet migrated onto it).

### TeleportGroupProximityCheck

```rust
pub const TELEPORT_GROUP_PROXIMITY_DISTANCE_DEFAULT: f64 = 0.0;

pub enum TeleportProximityEdge { Entry, Exit, EntryOrExit }

pub struct TeleportGroupProximityCheck {
    pub instance_id: String,
    /// `f64`, not an integer type — a fractional value (e.g. `1.5`) cleanly separates an integer
    /// tile-hop count (`1` fails, `2` passes) without off-by-one ambiguity. Compared as
    /// `(tile_hop_count as f64) < distance`.
    pub distance: f64,
    pub own_edge: TeleportProximityEdge,
    pub other_edge: TeleportProximityEdge,
    pub protect_route: bool,
}
```

Flags a *pair* of teleport edges placed topologically too close to each other — see GitHub issue #75. Every other teleport check (issue #74) evaluates one teleport edge in isolation; this one instead catches problems that only emerge from the relationship between two teleports, which no single-edge check can detect. Produces `TELEPORT_GROUP_PROXIMITY`, a distinct `IssueKind` from `INVALID_TELEPORT` — neither edge in a flagged pair is individually invalid, so reusing `INVALID_TELEPORT`/`InvalidTeleportIssue` (a flat set of "remove this edge" ids) would lose the pair membership `TeleportGroupSelectStrategy`'s `problematic` priority needs.

Distance is topological (tile-hops via the shared nav-graph), measured via `proximity_scan_core::pairwise_graph_proximity_scan` (see its own writeup above) with `directed: true` — `min(forward, reverse)` between the two configured endpoints, since the graph stays directed-only but a pair close in *either* direction is equally a proximity problem, so neither direction is preferred (same "either-direction" rationale as `LoopDistanceFromStartCheck`/`TeleportWaypointDistanceCheck`'s own reductions).

**Only the scanned teleport's own hop is excluded from its own traversal (GitHub issue #512, superseding #190's original blanket "every teleport hop" exclusion)** — passed as `own_hop_pairs = {(own_from, own_to), (own_to, own_from)}` plus `own_hop_kind_guard = |_, edge| edge.is_teleport` (GitHub issue #197's parallel-edge disambiguation, needed since a `Basic` edge may run parallel to a `Teleport` edge between the same node pair). This check measures *pedestrian* topological proximity between teleport endpoints, not reachability via teleporting — without the exclusion, Dijkstra could "cheat" through the very teleport being scanned for a free ride. A hop through some *other*, unrelated teleport is a genuine pedestrian option and is traversed normally (that teleport is itself a candidate this check scans on its own turn) — only the scanned teleport's own physical pair is excluded, not every teleport hop in the graph.

`own_edge`/`other_edge` are two independent selectors — the two ends of the *pair* being compared are independently configurable (e.g. "exit of the scanned teleport vs. entry of the other teleport"), passed to `pairwise_graph_proximity_scan` as the `own_anchor`/`other_anchor` accessors via `anchor_of` (`Entry`/`Exit` → `ScanAnchor::Single`, `EntryOrExit` → `ScanAnchor::Endpoints`). `EntryOrExit` considers both ends of that side of the pair and takes the closest combination — same "min across every relevant combination" reduction `TeleportWaypointDistanceCheck`'s own `EntryOrExit` uses; e.g. `own_edge = EntryOrExit`, `other_edge = Entry` checks both (own entry, other entry) and (own exit, other entry) and keeps the smaller distance. When *both* sides are `EntryOrExit`, all four combinations are checked and the overall minimum wins; this is the same rule applied twice, not a special case.

For each teleport edge, the shared engine finds the single **nearest** other teleport edge whose `other_edge` endpoint(s) are within `distance` of the scanned teleport's `own_edge` endpoint(s) (closest combination, per the `EntryOrExit` rule above) — not merely the first one in list order (see `pairwise_graph_proximity_scan`'s own doc comment on why nearest-, not first-match, matters). Each direction of a two-way teleport is its own independent element of this scan, same as every other per-teleport check from issue #74 — **except** against its own opposite-direction counterpart (`Graph::teleport_reverse(own_id)`, GitHub issue #190), which is excluded from candidacy via `pair_excluded`: both directions belong to the same physical teleport, so they can never form a legitimate "two teleports too close to each other" pair with each other, however close the teleport's own entry/exit happen to sit. Aside from that exclusion, a pair `(a, b)` found while scanning from `a`'s side and the symmetric `(b, a)` found while scanning from `b`'s side are both recorded (not deduplicated within one check call; `merge_issue`'s unordered-pair dedup, see `repair.md`'s "Pipeline" section, only applies across *merged* issues from different check instances).

Default `distance` of `0` never fires on its own, same as every other teleport distance check. If no pair is found, the check is silent. Otherwise fires `InvalidTeleportGroupIssue::new_from_check("teleport_group_proximity", groups)` (each pair expressed as a two-element `groups` entry, `to_remove: 1` — see the `InvalidGroupIssue<K>` writeup above) with `.with_detail("teleport_group_proximity", "distance", self.distance.to_string())` chained on.

Multiple instances may be active at once (multiple instances) — distinct `own_edge`/`other_edge`/`distance` combinations are a legitimate simultaneous configuration, same rationale as `TeleportWaypointDistanceCheck`.

**`protect_route` (GitHub issue #78, default `true`) — different rule than the per-edge checks below.** A close pair is only excluded when *both* teleports are route-critical (`graph::route_protection::is_teleport_route_protected`, checked on `own_id`/`other_id` right when a hit is found): if only one side of the pair sits on the maze's start→finish route, the pair is still recorded, since the non-route side remains a legitimate removal candidate — `TeleportGroupSelectStrategy`'s own `protect_route` (see `repair.md`) is what actually decides *which* side to spare in that mixed case. Excluding a pair for being fully route-protected does **not** end the scan for the teleport being scanned (`own_id`) — a farther, non-protected candidate is still searched for and recorded if found, so a route-critical teleport doesn't silently "use up" its one scan slot on a pair that turns out to be unresolvable.

### Rule-level parameters

A rule-level parameter (GitHub issue #253) is configured once on a `Rule` and shared by every check/strategy in that rule that consumes it, instead of being duplicated as a separate per-instance config value on each one. This is **not** a "recommended default with local override" — a migrated parameter has no local config path at all anymore: it's a plain field on the check/strategy struct (e.g. `protect_route: bool` below), populated from the rule's own resolved value, with no way to set it independently per check/strategy.

`maze-core::quality_control::rule_params` owns the catalog: `RULE_PARAM_DESCRIPTORS: &[RuleParamDescriptor]` (id, `RuleParamKind`, and `applies_to: &[&str]` — the check `type_id`s / strategy `id`s that actually consume it) and the resolved-value struct `RuleParams { pub protect_route: bool, pub vertical_passage_type: VerticalPassageType, pub split_patterns: Vec<SplitPattern>, pub approximate_topology: bool }`. `rule_param_applies_to(param_id, member_id)` answers "does this member consume this parameter" from `applies_to`, the single source of truth both the web UI (relevance filtering, see below) and `maze-runner`'s factory guards read.

`maze-runner`'s `resolve_rule_params(&QcRuleConfig.params) -> Result<RuleParams, String>` parses a rule's raw `params: HashMap<String, String>` once, at `Rule` construction time (`build_rule_for!` in `rule_factory.rs`), before any of the rule's checks/strategy are built — mirrors how `Rule::new` already resolves `StrategyParams` once for the top-level strategy. Every key must match a known descriptor id; an unrecognized key is a hard `Err`, not a silently-ignored override (this project has no external config consumers, so there's no forward-compatibility need to weigh against catching a typo/stale key immediately). The single resolved `RuleParams` is then passed by reference into every `build_*_check`/`build_strategy_erased` call for that rule, so every consumer sees the identical value — a structural guarantee (one `resolve_rule_params` call, one shared `&RuleParams`), not a runtime cross-check.

**A migrated parameter is forbidden, not merely ignored, in its old per-check/per-strategy `params`.** `build_rule_for!` rejects a check instance whose own `params` still contains a key that `rule_param_applies_to` says that check consumes; `build_strategy_erased` does the same for a strategy's `StrategyConfig.params`. Both return a hard `Err` naming the offending key, rather than silently dropping it — a parameter can't be simultaneously "moved to rule level" and "still readable from its old location".

`protect_route` (GitHub issue #78, migrated to rule-level by #253) was the first rule-level parameter, since joined by `vertical_passage_type` and `split_patterns` (below) — the mechanism itself is generic over any number of parameters, not specific to `protect_route`. `protect_route`'s `applies_to` list: checks `teleport_duplicates_connection`, `teleport_waypoint_distance`, `teleport_geometric_length`, `teleport_graph_distance`, `teleport_super_hub_avoidance`, `teleport_split_intersection`, `teleport_group_proximity`, `one_way_waypoint_distance`, `one_way_group_geometric_proximity`, `one_way_group_graph_proximity`, `cross_element_geometric_proximity`, `cross_element_graph_proximity`; strategies `region_shrink_split`, `teleport_group_select`, `one_way_group_select`, `cross_element_group_select`, `cross_element_remove`, `add_split` (see `repair.md` for the strategy side). Every one of these previously declared `protect_route` as its own struct field populated from a per-instance `params`/`StrategyParam` override — the field itself is unchanged, only where its value comes from.

`split_patterns` (GitHub issue #389, `RuleParamKind::PatternList`, default empty) unifies `SplitCountCheck.patterns`, `SplitDensityCheck.patterns`, and `AddSplitStrategy`'s own pattern topology, which previously duplicated the same `Vec<SplitPattern>` independently in three places — see "SplitCountCheck / SplitDensityCheck" above and `repair.md`'s `AddSplitStrategy` section. Unlike `protect_route`/`vertical_passage_type` (scalar kinds with a `const`-expressible default), `PatternList` always defaults to empty — a `Vec`-carrying enum variant can't be a `const`. Its `applies_to` list: checks `split_count`, `split_density`; strategy `add_split`.

Two checks keep an independent, **not** rule-level `protect_route` of their own, out of #253's scope: `MissingOneWaysFromPassageStrategy` (`MISSING_ONE_WAYS`, see `repair.md`) and `SplitNodeConnectionGroupSelectStrategy` (`INVALID_SPLIT_NODE_CONNECTION_GROUP`, see `repair.md`) — each is the sole `protect_route`-carrying member of its own issue kind, so there was no cross-instance duplication to eliminate.

**Web UI**: `maze-wasm`'s `available_rule_params()` exposes the catalog (id/kind/default/`applies_to`) as `RuleParamDescriptorDto`. `RuleParamsSection` (`maze-web`) renders one rule-level params panel per rule card, filtered via `relevantRuleParams` (`storeHelpers.ts`) to only the descriptors whose `applies_to` names one of that rule's own active check `type_id`s or its strategy `id` — a rule with no `protect_route`-consuming member (e.g. `min_region_count`) shows no panel at all. `generateConfigBuilder`'s `ruleToConfig` applies the identical relevance filter when building the wire `QcRuleConfig.params`, so a rule never sends a rule-level param key its own members don't consume.

### `protect_route`: route protection for per-teleport checks

`TeleportDuplicatesConnectionCheck`, `TeleportWaypointDistanceCheck`, `TeleportGeometricLengthCheck`, `TeleportGraphDistanceCheck`, and `TeleportSuperHubAvoidanceCheck` all share the same `protect_route` rule (GitHub issue #78, rule-level since #253 — see "Rule-level parameters" above) — `TeleportGroupProximityCheck`'s own variant is described above, since it works on pairs rather than single edges.

For these six checks: when `protect_route` is `true` (the default), a teleport edge that would otherwise be flagged is excluded from `invalid` if `graph::route_protection::is_teleport_route_protected(maze, edge_id)` reports it lies on the maze's current start→finish route (`maze.analysis.route_info(&maze.graph, &maze.meta)`, reusing that cache rather than recomputing the path). For a two-way teleport (two independent `EdgeId`s in the base `Graph` — no `reverse_edge` link like `NavEdge` has), protection covers both directions: if either direction is itself a route hop, both are excluded, so `protect_route` never silently downgrades a two-way teleport to one-way. Setting `protect_route` to `false` reproduces the pre-#78 behavior exactly (every teleport meeting the check's own criterion is flagged, regardless of route).

Route protection lives entirely on the producing check, never on `RemoveTeleportStrategy` (see `repair.md`) — the strategy stays a pure "remove everything flagged" executor with no route-awareness of its own, since a route-critical teleport is simply never placed in `invalid` to begin with.

`TeleportGroupSelectStrategy` (see `repair.md`) is the registered `RepairStrategy` for `TELEPORT_GROUP_PROXIMITY` — since GitHub issue #209, a thin teleport-specific wrapper around the shared `group_select_apply` mechanics, delegating each candidate's actual removal to a nested `RemoveTeleportStrategy`.

### MinTeleportCountCheck / MinTeleportRatioCheck

```rust
pub const MIN_TELEPORT_COUNT_DEFAULT: u32 = 1;
pub const MIN_TELEPORT_RATIO_DEFAULT: u32 = 10;

pub struct MinTeleportCountCheck {
    pub instance_id: String,
    pub min_teleports: u32,
}

pub struct MinTeleportRatioCheck {
    pub instance_id: String,
    pub min_teleport_ratio: u32,
}
```

Flag a deficit of teleports — see GitHub issue #211. Mirrors `MinOneWayCountCheck`/`MinOneWayRatioCheck`'s role for one-ways: `MinTeleportCountCheck` compares a count against `min_teleports`; `MinTeleportRatioCheck` compares the count per 100 field cells (via `maze.field.cell_count()`) against `min_teleport_ratio`. Both checks count via the shared `count_distinct_teleports` helper (`quality_control::checks::teleport_count_core`) rather than a plain `maze.graph.edges().filter(kind == Teleport).count()`.

**Counting must dedup bidirectional teleport pairs (GitHub issue #211).** Unlike a one-way passage — which is filtered by excluding a `Basic`-kind reverse, since a bidirectional `Basic` pair is genuinely not a one-way — `EdgeKind::Teleport` has no equivalent "reverse cancels it out" rule to filter by: a bidirectional teleport is built as two independent `Teleport`-kind edges (`A->B` plus a parallel `B->A`; see `maze-wasm/src/analytics.rs`'s `build_graph_from_post_edit_edges` doc comment), and both directions are one logical portal, not two. `count_distinct_teleports` dedups by the unordered node pair (`min(from,to), max(from,to)` as the `HashSet` key) so a bidirectional teleport counts once, the same as a one-way teleport.

Same cross-multiplied-comparison rule as `MinOneWayRatioCheck`: `MinTeleportRatioCheck` compares `count * 100` against `min_teleport_ratio * field_cells` directly rather than computing an intermediate `count * 100 / field_cells` ratio first, avoiding the floor-rounding gap where a true ratio just short of the minimum could otherwise silently pass.

Both checks report a numeric deficit via `MissingTeleportsIssue { missing }` (`MISSING_TELEPORTS` `IssueKind`), mirroring `MissingOneWaysIssue`'s shape exactly: `MinTeleportCountCheck`'s `missing = min_teleports.saturating_sub(count)`; `MinTeleportRatioCheck`'s `missing = (min_teleport_ratio * field_cells).div_ceil(100).saturating_sub(count)`. `MissingTeleportsIssue::merge` takes the larger of the two sides' `missing` values, same rationale as `MissingOneWaysIssue::merge`.

**No repair strategy is registered for `MISSING_TELEPORTS` yet** — deliberately out of scope for issue #211 (unlike a one-way edge, which just needs a wall/passage pair to flip, "add a teleport" needs a decision on endpoint placement and direction left for separate follow-up work).

### OneWayWaypointDistanceCheck

```rust
pub const ONE_WAY_WAYPOINT_DISTANCE_DEFAULT: u32 = 0;

pub enum OneWayWaypoint { Start, Finish, Any }

pub struct OneWayWaypointDistanceCheck {
    pub instance_id: String,
    pub distance: u32,
    pub comparison: Comparison,
    pub waypoint: OneWayWaypoint,
    pub protect_route: bool,
}
```

Flags a one-way passage edge (`EdgeKind::Basic`, single direction — the reverse direction between the same node pair does not exist) whose distance to a waypoint (start/finish) in progression space compares against a configured threshold — see GitHub issue #198. Multiple instances may be active at once (multiple instances), same rationale as `TeleportWaypointDistanceCheck`.

Distance is logical (tile count via `maze.analysis.distance_from_start`/`distance_from_finish`, same shared distance maps `TeleportWaypointDistanceCheck` uses). Unlike `TeleportWaypointDistanceCheck`, there is no edge-role selector (`entry`/`exit`): a one-way edge is flagged if *either* of its two endpoints (`from` or `to`) compares against the threshold, taking the closer of the two (`min`) — there is no "entry"/"exit" distinction meaningful for a plain directed passage the way there is for a teleport jump. `waypoint` selects which waypoint(s) to measure against (`Start`/`Finish`/`Any`, `Any` taking the closer of the two waypoints), same shape as `TeleportWaypoint`. An endpoint unreachable from the relevant waypoint (absent from the distance map) is treated as having no defined distance and is never flagged for that waypoint, symmetric with `TeleportWaypointDistanceCheck`'s same rule. Silently skips (no issue) if the maze doesn't have the waypoint(s) this instance needs set — covered by `MissingEndpointsCheck`.

One-way detection filters `maze.graph.edges()` to `EdgeKind::Basic` edges with no `Basic`-kind reverse between the same pair (`graph.edge_between_kind(to, from, &EdgeKind::Basic).is_none()`) — kind-filtered specifically because a `Basic` edge may run parallel to an opposite-direction `Teleport` edge between the same pair (`Graph::add_edge`'s kind-aware dedup permits this); the kind-agnostic `edge_between` would wrongly treat such a Teleport as the Basic edge's own reverse and mask a genuine one-way from detection.

If any one-ways are flagged, fires `InvalidOneWayIssue::new_from_check("one_way_waypoint_distance", invalid)` with `.with_detail("one_way_waypoint_distance", "distance", self.distance.to_string())` chained on.

`protect_route` (GitHub issue #198, default `true`) — a one-way edge lying on the maze's current start→finish route (`graph::route_protection::is_edge_on_route`, the same generic-over-`Tessellation` helper used to protect `Basic` route hops elsewhere) is never included in `invalid`, so the check never proposes repairing the only route through the maze. Unlike the per-teleport checks' `protect_route` (which additionally covers a two-way teleport's opposite direction via `teleport_reverse`), a one-way edge has no reverse by definition, so protection here is the plain single-edge `is_edge_on_route` check.

`OneWayToPassageStrategy`/`OneWayToWallStrategy` (see `repair.md`) are the two registered `RepairStrategy` options for `INVALID_ONE_WAY` — a rule picks one.

### OneWayGroupGeometricProximityCheck / OneWayGroupGraphProximityCheck

```rust
pub const ONE_WAY_GROUP_GEOMETRIC_PROXIMITY_DISTANCE_DEFAULT: f64 = 0.0;
pub const ONE_WAY_GROUP_GRAPH_PROXIMITY_DISTANCE_DEFAULT: f64 = 0.0;

pub struct OneWayGroupGeometricProximityCheck {
    pub instance_id: String,
    pub distance: f64,
    pub protect_route: bool,
    pub floor_mode: GeometricFloorMode,
}

pub struct OneWayGroupGraphProximityCheck {
    pub instance_id: String,
    pub distance: f64,
    pub protect_route: bool,
}
```

Flag a pair of one-way passage edges (`EdgeKind::Basic`, single direction) placed too close to each other — see GitHub issue #199, part of the one-way management epic (#92). Individual one-way checks (issue #198) only ever look at one edge at a time; these instead catch problems that emerge from *pairs* of one-way edges being close to each other, which no single-edge check can detect. Mirror `TeleportGroupProximityCheck`'s role, split into two independently configurable checks for the two metrics that check's `own_edge`/`other_edge`-agnostic one-way equivalent needs: `OneWayGroupGeometricProximityCheck` (Euclidean, unit tile scale) and `OneWayGroupGraphProximityCheck` (topological tile-hops via `proximity_scan_core::pairwise_graph_proximity_scan`, the same shared engine `TeleportGroupProximityCheck` uses — see its own writeup above). Both share identical scan/protection shape; only the distance metric differs.

**`OneWayGroupGeometricProximityCheck` measures edge-to-edge, not node-to-node (GitHub issue #199 follow-up)**: a one-way edge renders visually on the tile *border* it crosses, not at either endpoint node — so distance is `space::floor_aware_xy_distance` over the two edges' `edge_position`s (resolved once per edge), the Euclidean distance between the two edges' `space::edge_position`s (each the contact point of the face the edge crosses) directly, not a `min` over node-endpoint combinations.

`floor_mode` (GitHub issue #342, default `SameFloorOnly`) governs how a pair of one-way edges on different floors is treated — see `GeometricFloorMode` above. Under `SameFloorOnly` a cross-floor pair is skipped before `own_level`/`other_level` are ever compared via distance; a level lookup only needs the edge's `from` endpoint (`EdgeKind::Basic` edges are always same-floor by construction — cross-floor connectivity uses dedicated `EdgeKind::VerticalPassage`/`EdgeKind::Elevator` kinds instead).

`OneWayGroupGraphProximityCheck` has no equivalent edge-position notion (topological distance is measured in tile-hops between nodes, not Cartesian points) — instead, unlike `TeleportGroupProximityCheck`, there is no edge-role selector: both endpoints of each one-way edge are passed as `ScanAnchor::Endpoints(from, to)` for both `own_anchor` and `other_anchor`, so the shared engine's own reduction picks the closest pairing across both endpoints of each edge automatically (`directed: true`, mirroring `TeleportGroupProximityCheck`'s "worst-case/either-direction" reduction), same rationale as `OneWayWaypointDistanceCheck`'s own no-role-selector design.

**`OneWayGroupGraphProximityCheck`'s +1 offset (GitHub issue #199 follow-up)**: the raw tile-hop count the shared engine returns is bumped by one before comparing against `distance` (`close_enough = |d| (d + 1) as f64 < self.distance`; `max_dist` passed to the engine is shrunk by the same offset, per `pairwise_graph_proximity_scan`'s own `max_dist` contract). One-way edges render visually on tile borders, not at nodes — a user perceives two one-ways sharing a `from` node as adjacent (distance 1), not the same place (the raw node-distance, 0), and two one-ways leaving neighboring tiles as distance 2, not the raw 1.

One-way detection is the same single-direction `Basic`-edge filter `OneWayWaypointDistanceCheck` uses (`kind == Basic` with no `Basic`-kind reverse between the pair). Traversal excludes only the scanned edge's own directed hop (`own_hop_pairs = {(own_from, own_to)}`, GitHub issue #512) — every other hop, including through some other element's fast-travel connection, is a genuine pedestrian option; this exclusion is redundant with the endpoint `min` (skipping it never changes a reported pair, since scanning from either endpoint independently already finds the same nearest result) but is kept to skip the always-discarded Dijkstra work of walking straight across the one-way to its own other end.

For each one-way edge, the shared engine finds the single **nearest** other one-way edge within `distance` (not merely the first one in list order — see `pairwise_graph_proximity_scan`'s own doc comment). Because the scan runs independently per edge, a symmetric pair is typically recorded twice within one check call (once as `own=A, other=B`, once as `own=B, other=A`) — both entries land in `InvalidOneWayGroupIssue.groups` as separate 2-element groups, each with `to_remove: 1` (fixing either edge in the pair breaks the pair); `OneWayGroupSelectStrategy` treats this the same way `TeleportGroupSelectStrategy` treats symmetric teleport pairs (resolving one group drops the other automatically once it shares the fixed edge).

`protect_route` (GitHub issue #199, default `true`) — mirrors `TeleportGroupProximityCheck`'s own rule (issue #78): a pair is only excluded from being recorded when *both* one-way edges lie on the maze's current start→finish route (`graph::route_protection::is_edge_on_route`); if only one side sits on the route, the pair is still recorded, since the non-route side remains a legitimate repair candidate. Excluding a pair for being fully route-protected does not end the scan for the edge being scanned — a farther, non-protected candidate is still searched for.

If any pairs are found, fires `InvalidOneWayGroupIssue::new_from_check(instance_id, groups)` (each group paired with `to_remove: 1`, see `OneWayGroup` below) with `.with_detail(instance_id, "distance", self.distance.to_string())` chained on. Multiple instances of either check may be active at once (multiple instances) — distinct `distance` thresholds are a legitimate simultaneous configuration, same rationale as `teleport_group_proximity`'s own multi-instance allowance.

`OneWayGroupSelectStrategy` (see `repair.md`) is the registered `RepairStrategy` for `INVALID_ONE_WAY_GROUP`.

#### InvalidOneWayGroupIssue / OneWayGroup

```rust
pub type OneWayGroup = (Vec<EdgeId>, u32);

pub struct InvalidOneWayGroupIssue {
    pub groups: Vec<OneWayGroup>,
    pub invalid_sources: HashMap<Vec<EdgeId>, Vec<String>>,
    // meta: IssueMeta
}
```

`groups` pairs each flagged group's edge set with a `to_remove: u32` count — see GitHub issue #202 follow-up. A group's edge set is "every one-way edge implicated in this problem" (both edges of a proximity pair, every one-way incident to an over-connected super-hub vertex, or the maze's entire one-way set for a count/ratio excess); `to_remove` is "how many of those edges must actually be fixed before the problem is resolved" — 1 for a proximity pair (fixing either edge breaks the pair), a super-hub vertex's own excess over its configured maximum, or a count/ratio check's own excess over its configured maximum. Earlier revisions assumed every group needed exactly one fix; `to_remove` lets `OneWayGroupSelectStrategy` converge a large excess (e.g. a maze-wide count/ratio group) within one `apply()` call instead of needing one repair iteration per excess edge.

`IssueMerge` dedups by unordered edge-set identity (`canonical_group_key`) same as before; when both sides flag the same edge set with different `to_remove`, the larger value wins (the more demanding requirement must be satisfied for the group to count as resolved) — `invalid_sources` still unions both sides' source checks regardless of which one's `to_remove` won.

### MinOneWayCountCheck / MinOneWayRatioCheck

```rust
pub const MIN_ONE_WAY_COUNT_DEFAULT: u32 = 1;
pub const MIN_ONE_WAY_RATIO_DEFAULT: u32 = 10;

pub struct MinOneWayCountCheck {
    pub instance_id: String,
    pub min_one_ways: u32,
}

pub struct MinOneWayRatioCheck {
    pub instance_id: String,
    pub min_ratio: u32,
}
```

Flag a deficit of one-way passage edges (`EdgeKind::Basic`, single direction) — see GitHub issue #201, part of the one-way management epic (#92). `MinOneWayCountCheck` compares the raw count against `min_one_ways`; `MinOneWayRatioCheck` compares the count per 100 field cells (via `maze.field.cell_count()`) against `min_ratio`. One-way detection is the same single-direction `Basic`-edge filter every other one-way check uses (`kind == Basic` with no `Basic`-kind reverse between the pair) — a bidirectional passage is never mistaken for a one-way even though each direction is itself `EdgeKind::Basic`.

Both checks compare `count * 100` against `min_ratio * field_cells` (or, for `MinOneWayCountCheck`, just `count` against `min_one_ways`) without computing an intermediate `count * 100 / field_cells` ratio first — the intermediate division floors, which can silently pass a ratio that's genuinely short of the minimum (e.g. a true 29.9% floors to 29%, comparing fine against a minimum it doesn't actually meet). Comparing the cross-multiplied products instead is exact, no rounding involved.

Unlike `MaxOneWayCountCheck`/`MaxOneWayRatioCheck` (which report every one-way edge as a single group with an excess `to_remove` count), both checks here report a numeric deficit: `MissingOneWaysIssue { missing }`, produced via `MissingOneWaysIssue::new_from_check(instance_id, missing).with_detail(instance_id, "missing", missing.to_string())`. `MissingOneWaysIssue` carries `MISSING_ONE_WAYS`, a distinct `IssueKind` from `INVALID_ONE_WAY_GROUP` — adding a missing one-way is a different corrective action from removing an excess one, same rationale as `RegionNeedsExpansion`/`RegionNeedsShrink`. For `MinOneWayCountCheck`, `missing = min_one_ways.saturating_sub(count)`. For `MinOneWayRatioCheck`, `missing` is the smallest count such that `(count + missing) * 100 >= min_ratio * field_cells` — computed as `(min_ratio * field_cells).div_ceil(100).saturating_sub(count)`, rounding the required count up (never down) so a genuine shortfall never rounds away to zero.

`MissingOneWaysIssue::merge` takes the larger of the two sides' `missing` values — `min_one_way_count`/`min_one_way_ratio` are independent checks that can both be active in the same rule and legitimately disagree on how many one-ways are missing; a repair strategy must fix at least the largest reported deficit.

`MissingOneWaysFromPassageStrategy`/`MissingOneWaysFromWallStrategy` (see `repair.md`) are the two registered `RepairStrategy` options for `MISSING_ONE_WAYS` — a rule picks one.

### MaxOneWayCountCheck / MaxOneWayRatioCheck

```rust
pub const MAX_ONE_WAY_COUNT_DEFAULT: u32 = 1_000;
pub const MAX_ONE_WAY_RATIO_DEFAULT: u32 = 100;

pub struct MaxOneWayCountCheck {
    pub instance_id: String,
    pub max_one_ways: u32,
}

pub struct MaxOneWayRatioCheck {
    pub instance_id: String,
    pub max_ratio: u32,
}
```

Flag an excess of one-way passage edges (`EdgeKind::Basic`, single direction) — see GitHub issue #202, part of the one-way management epic (#92). Symmetric counterparts to `MinOneWayCountCheck`/`MinOneWayRatioCheck` (issue #201): same counting rule (raw count vs. `MinOneWayCountCheck`; count per 100 field cells via `maze.field.cell_count()` vs. `MinOneWayRatioCheck`), just the excess side of the threshold rather than the deficit side. The excess case gets its own issue kind (`INVALID_ONE_WAY_GROUP`, not `MISSING_ONE_WAYS`) rather than reusing `MissingOneWaysIssue` via a comparison flip — removing an excess one-way is a different corrective action (convert to bidirectional/wall) from adding one, same rationale as `RegionNeedsExpansion`/`RegionNeedsShrink`.

One-way detection is the same single-direction `Basic`-edge filter every other one-way check uses (`kind == Basic` with no `Basic`-kind reverse between the pair).

Unlike `MinOneWayCountCheck`/`MinOneWayRatioCheck` (which report a numeric deficit in `MissingOneWaysIssue`), both checks here report every one-way edge in the maze as a single group in `InvalidOneWayGroupIssue.groups`, paired with the excess count as `to_remove` (GitHub issue #202 follow-up — see `OneWayGroup`'s doc comment above): the strategy, not the check, decides *which* edges within the group are the ones actually fixed, but the check itself says *how many*. For `MaxOneWayCountCheck`, `to_remove = count - max_one_ways`. For `MaxOneWayRatioCheck`, `to_remove = count - target_count`, where `target_count` is `max_ratio * field_cells / 100` **rounded to the nearest integer** (`(max_ratio * field_cells + 50) / 100` in integer arithmetic, `saturating_sub` guarding the rare small-field case where rounding pushes `target_count` above `count`) — round-to-nearest, not floor/ceil, so a fractional target (e.g. 4.3) resolves to the closest whole edge count (4) rather than always truncating down (GitHub issue #202 follow-up review: an earlier floor-based version under-reported `to_remove` by one whenever the fraction rounded up). `OneWayGroupSelectStrategy` (registered against `INVALID_ONE_WAY_GROUP`) already handles groups of any size and already applies its own `protect_route` exclusion when picking a candidate — neither check carries a `protect_route` param of its own, same as `OneWayGroupSuperHubCheck`.

If the count/ratio is above the configured maximum, fires `InvalidOneWayGroupIssue::new_from_check(instance_id, vec![(one_ways, to_remove)])` with `.with_detail(instance_id, "max_one_ways", ...)` / `.with_detail(instance_id, "max_ratio", ...)` chained on. A single group covers every one-way edge visible to the rule's scope.

`OneWayGroupSelectStrategy` (see `repair.md`) is the registered `RepairStrategy` for `INVALID_ONE_WAY_GROUP`.

### SplitDistanceFromWaypointCheck

```rust
pub const SPLIT_DISTANCE_FROM_WAYPOINT_DEFAULT: u32 = 0;
pub const SPLIT_DISTANCE_FROM_WAYPOINT_DEFAULT_COMPARISON: Comparison = Comparison::Lt;

pub enum SplitWaypoint { Start, Finish, Any }

pub struct SplitDistanceFromWaypointCheck {
    pub instance_id: String,
    pub distance: u32,
    pub comparison: Comparison,
    pub waypoint: SplitWaypoint,
}
```

Part of the split-QC epic (#246), GitHub issue #248. Flags an extra split node (`Field::add_node_at`'s minted node — never a point's slot-0 original, `Field::nodes_at(point)[0]`) whose point sits too close to/far from a waypoint (start/finish) in progression space. Mirrors `TeleportWaypointDistanceCheck`'s shape (`SplitWaypoint` is `TeleportWaypoint`'s split-tile counterpart, `Any` uses whichever of start/finish is closer).

A split point's distance to a waypoint is the **minimum** shortest-path distance (in tiles, via the shared distance maps) over *every* node at that point (`Field::nodes_at`, slot-0 included) — a split point is one physical tile, so its progression-space position is shared by all its nodes. A node absent from the relevant distance map (unreachable, or compressed out of the nav graph as an interior corridor node — see `NavGraph::nav_node_for`) contributes no distance for itself; a point where every node is undefined is never flagged. Silently skips if the maze doesn't have the waypoint(s) this instance needs set (covered by `MissingEndpointsCheck`).

Flags the whole tile (`SplitTileNodes` — every node at the point, slot-0 included, GitHub issue #260) once a point's minimum distance trips the threshold; slot-0 itself is still never a removal candidate — that's `remove_node_feasible`'s job, not this check's. Fires `InvalidSplitTileIssue::new_from_check(instance_id, invalid)` with `.with_detail(instance_id, "distance", ...)` chained on, where `invalid` is one `SplitTileNodes` per flagged point.

`RemoveSplitStrategy` (see `repair.md`) is the registered `RepairStrategy` for `INVALID_SPLIT_TILE`.

### SplitTeleportIntersectionCheck

```rust
pub enum SplitTeleportDirection { Incoming, Outgoing, Bidirectional, Any }

pub struct SplitTeleportIntersectionCheck {
    pub instance_id: String,
    pub direction: SplitTeleportDirection,
}
```

GitHub issue #256, part of epic #246. Flags a split cell (`InvalidSplitTile`) as invalid when it has a `Teleport` edge (`EdgeKind::Teleport`) connection matching a shape selected by `direction`, evaluated per node of the cell and per neighbor:

- `Incoming` — a one-way teleport leads into a node of the cell (`Teleport(neighbor -> node)` with no matching reverse `Teleport(node -> neighbor)` to the same neighbor).
- `Outgoing` — a one-way teleport leads out of a node of the cell (the mirror of `Incoming`).
- `Bidirectional` — a node of the cell has a full two-way teleport pair with some neighbor (both `Teleport(neighbor -> node)` and `Teleport(node -> neighbor)` present for the same neighbor).
- `Any` — any of the three shapes above. Default.

Scans `Field::all_cells()` (deduped via a seen-points set, same as `SplitDistanceFromWaypointCheck`), keeps points with `nodes_at(point).len() >= 2`, and flags the whole tile (`SplitTileNodes`) if any of its nodes has a matching connection. Multiple matching connections on the same tile still produce one `SplitTileNodes` entry (a tile is flagged once, not once per connection). Fires `InvalidSplitTileIssue::new_from_check(instance_id, invalid)` — no `.with_detail` call (`direction` is a mode, not a narrated value).

`RemoveSplitStrategy` (see `repair.md`) is the registered `RepairStrategy` for `INVALID_SPLIT_TILE` — no new strategy for this check, it reuses the same one `SplitDistanceFromWaypointCheck` does.

### SplitPatternShapeCheck

```rust
pub struct SplitPatternShapeCheck {
    pub instance_id: String,
    pub patterns: Vec<SplitPattern>,
}
```

GitHub issue #382, part of epic #246. A split tile can be minted matching a configured pattern (by `AddSplitStrategy`, or by generation's own pattern path), then have one of its nodes/connections removed by a later, independent repair strategy in the same pass (e.g. `RemoveSplitNodeStrategy`, `SplitRouteCutStrategy`, `RemoveSplitNodeConnectionStrategy`) — the tile is still nominally valid at that point (`nodes_at(point).len() >= 2`), so no other split check catches the resulting malformed shape, and it lingers in the graph. This check re-validates every split tile's *current* shape against `patterns` each pass, flagging any tile that no longer structurally matches (any allowed transform of the cell's shape template, `quality_control::split_pattern_match::split_tile_matches_any`) — the same matching machinery `SplitCountCheck`/`SplitDensityCheck` use to filter tiles by pattern membership.

`patterns` is this check's **own** `PatternList` param (`params["patterns"]`, parsed by `parse_split_patterns_param`) — unlike `SplitCountCheck.patterns`/`SplitDensityCheck.patterns`, it is *not* sourced from the rule-level `split_patterns` parameter, since this check can be the only split-related member of its rule (no `split_count`/`split_density`/`add_split` alongside it to share a rule-level list with). Empty by default, producing no issues at all in that case — there is no declared shape to validate against.

Scans `Field::all_cells_with_level()` (deduped via a seen-points set, same as `SplitCountCheck`/`SplitDensityCheck`), keeps points with `nodes_at(point).len() >= 2`, and flags the whole tile (`SplitTileNodes`) if it matches none of `patterns`. Fires `InvalidSplitTileIssue::new_from_check(instance_id, invalid)` — no `.with_detail` call. `RemoveSplitStrategy` is the registered `RepairStrategy` for `INVALID_SPLIT_TILE` — no new strategy needed.

### Split tiles vs. split nodes — slot-0 is not special (GitHub epic #246, GitHub issue #281)

**Hard constraint across every strategy in this epic: none of them may remove a point's *last remaining* node.** This replaced the epic's original "never remove slot-0" rule (GitHub issue #281) — slot-0 has no removal-eligibility standing of its own anymore; whichever node happens to be the sole node left at a point is what's protected, regardless of which one that is. `RemoveNode`/`remove_node_feasible` (`generation::node_ops`) enforce this at the field/graph layer; `ReplacePointNodes` has no such restriction at all, since it replaces a point's whole node set atomically rather than shrinking it by one. Outside removal-eligibility, slot-0 is an equal member of a split tile for every purpose — size/volume, connectivity/degree, distance — any metric a check or repair-priority computes over "a split tile's nodes" must include slot-0, not just the extra nodes.

A **split tile** is one `Field` point carrying more than one node (`Field::nodes_at(point).len() >= 2`) — slot-0 plus one or more extra nodes minted by `Field::add_node_at`. Every split-QC check, including `SplitDistanceFromWaypointCheck`/`SplitTeleportIntersectionCheck` above, is *tile*-level: it counts, measures, and flags whole split tiles (`SplitTileNodes`), not individual nodes. `RemoveSplitStrategy` (GitHub issue #281) collapses a whole tile atomically via `ReplacePointNodes`, so it never singles out slot-0 as the survivor — see `repair.md`'s own `RemoveSplitStrategy`/`selection` param write-up for how the one surviving node is actually picked.

### SplitTileNodes / InvalidSplitTileGroupIssue

```rust
pub struct SplitTileNodes(pub Vec<NodeId>);

impl SplitTileNodes {
    pub fn new(mut nodes: Vec<NodeId>) -> Self; // sorts on construction (canonicalized)
}

pub struct SplitGroupKind; // InvalidGroupIssueKind: Element = SplitTileNodes, KIND = INVALID_SPLIT_TILE_GROUP, NESTED_KIND = INVALID_SPLIT_TILE
pub type InvalidSplitTileGroupIssue = InvalidGroupIssue<SplitGroupKind>;
```

`SplitTileNodes` wraps one split tile's *entire* node list (slot-0 included) as a single `InvalidGroupIssueKind::Element` unit — see GitHub issue #249's regression fix. An earlier revision used a flat `Vec<NodeId>` group mixing several tiles' nodes together, which let `group_select_apply`'s per-element candidate pass pick nodes from *different* tiles independently instead of resolving one whole tile at a time; wrapping each tile's nodes in `SplitTileNodes` makes the tile — not any one of its nodes — the candidate unit. Canonicalized (sorted) on construction so two `SplitTileNodes` built from the same node set in different orders compare/hash equal, same rationale `canonical_group_key` uses for a group's own element-level dedup.

`InvalidSplitTileGroupIssue` (`groups: Vec<(Vec<SplitTileNodes>, u32)>`, the generic `InvalidGroupIssue<K>` shape) is produced by any check flagging a *relationship*/*aggregate* condition over the field's split tiles as a whole (excess count, excess density, or a too-close pair of tiles) — distinct from `INVALID_SPLIT_TILE`, which flags a single tile invalid on its own terms. A count/density excess puts every split tile on the field into one group with `to_remove` equal to the excess *tile* count (not node count); a proximity pair puts both tiles into one group with `to_remove: 1` (resolving either side breaks the pair).

### MaxSplitCountCheck / MaxSplitDensityCheck

```rust
pub const MAX_SPLIT_COUNT_DEFAULT: u32 = 20;
pub const MAX_SPLIT_DENSITY_DEFAULT: u32 = 30;

pub struct MaxSplitCountCheck {
    pub instance_id: String,
    pub max_split_count: u32,
}

pub struct MaxSplitDensityCheck {
    pub instance_id: String,
    pub max_density: u32,
}
```

See GitHub issue #249, part of epic #246. Flag a field-wide excess of split *tiles* (not nodes) — mirror `MaxLoopsCountCheck`/`MaxLoopDensityCheck`'s identical rationale: a field-wide/aggregate decision, which tiles to actually collapse is `SplitGroupSelectStrategy`'s job, not the check's. Both scan `Field::all_cells()` (deduped via a seen-points set, since it yields one entry per `NodeId` and a split point has several), keep only points with `nodes_at(point).len() >= 2`, and wrap each surviving point's *entire* node list (slot-0 included) as its own `SplitTileNodes` candidate.

`MaxSplitCountCheck`: fires when the raw tile count exceeds `max_split_count`; `to_remove = count - max_split_count` directly (a tile-count excess, not converted from any node-count notion). `MaxSplitDensityCheck`: fires when `density_per_100(tile_count, field_cells)` exceeds `max_density` (same rounding helper `MaxLoopDensityCheck` uses — round-half-up, not floor); `to_remove` is the fewest tiles that would bring density back to `max_density`, found by scanning `(0..=tile_count).rev()` for the largest count whose density is still at or below the max (density is monotonic increasing in count).

Both fire `InvalidSplitTileGroupIssue::new_from_check(instance_id, vec![(tiles, to_remove)])` with one group covering every split tile visible to the rule's scope, with `.with_detail(instance_id, "max_split_count"/"max_density", ...)` chained on.

### MaxDeadEndCountCheck / MaxDeadEndDensityCheck

`max_dead_end_count` and `max_dead_end_density` emit `InvalidDeadEndGroupIssue`. A dead end is a node with exactly one distinct outgoing neighbor, provided that neighbor has a reverse edge back to the node. Incoming-only connections do not change this classification. The checks highlight every qualifying node in an over-budget scope, rather than selecting a subset for removal. `DeadEndGroupSelectStrategy` selects candidates against each group budget and delegates each to an `InvalidDeadEndIssue` nested repair; `DeadEndToPassageStrategy` and `DeadEndToTeleportStrategy` are supplied single-node repairs. See `repair.md`.

`MaxDeadEndCountCheck` reports `count - max_dead_end_count`. `MaxDeadEndDensityCheck` measures dead ends per 100 field cells; when it exceeds the configured maximum, its excess is the number of nodes above `floor(max_dead_end_density * field_cells / 100)`, ensuring the warning cannot disappear through rounding. Both emit one group covering every dead end visible to the rule's scope.

### NodeShapeLimitsCheck

`node_shape_limits` emits `ViolatedNodeShapeLimitsIssue` when the number of nodes of a shape (dead end, straight, turn by angle, junction by degree) falls outside its configured `min..max` range (GitHub issue #1008). Full description - shape vocabulary per tessellation, the limits structure, the violation payload and counterpart ordering - is in `node-shape-limits.md`. The only param, `limits`, is a `NodeShapeLimits` value carried as a JSON object keyed by cell type (shape template key, e.g. `regular:4`), then by `NodeShape::key()`, with `{"min": u32|null, "max": u32|null}` entries (limits are per cell type and reset when the tessellation changes) (`ParamKindDto::NodeShapeLimits`; parsed by `maze-runner`'s `parse_node_shape_limits_param`, which drops unknown keys and inverted ranges). The web UI offers the shapes the tessellation can produce, from the `tessellation_node_shapes` wasm export (`maze-runner`'s `runner::node_shapes`, a sample field around the tessellation origin). The issue has no repair strategy yet. Its payload is the flat `IssuePayload::ViolatedNodeShapeLimits { violations }` (wire tag `18`); hovering the bubble highlights every node of every violated shape as singleton region cells.

### SplitGroupGeometricProximityCheck / SplitGroupGraphProximityCheck

```rust
pub const SPLIT_GROUP_GEOMETRIC_PROXIMITY_DISTANCE_DEFAULT: f64 = 0.0;
pub const SPLIT_GROUP_GRAPH_PROXIMITY_DISTANCE_DEFAULT: f64 = 0.0;

pub struct SplitGroupGeometricProximityCheck {
    pub instance_id: String,
    pub distance: f64,
    pub floor_mode: GeometricFloorMode,
}

pub struct SplitGroupGraphProximityCheck {
    pub instance_id: String,
    pub distance: f64,
}
```

See GitHub issue #249, part of epic #246. Flag a pair of split tiles placed too close to each other — mirror `OneWayGroupGeometricProximityCheck`/`OneWayGroupGraphProximityCheck`'s role: no single-tile check (`SplitDistanceFromWaypointCheck`) can catch a problem that only emerges from two tiles being close to each other. Same tile-collection shape as `MaxSplitCountCheck` (deduped `all_cells()`, `nodes_at(point).len() >= 2`, full node list including slot-0).

`SplitGroupGeometricProximityCheck` measures Euclidean distance (`space::floor_aware_distance`) between the two tiles' points directly (unlike an edge-position check, a split tile is a whole point, not a border-crossing edge). `SplitGroupGraphProximityCheck` measures the minimum **exact** directed tile-hop distance via `proximity_scan_core::pairwise_graph_proximity_scan` (`directed: true`, same "worst-case/either-direction" `min(forward, reverse)` reduction `TeleportGroupProximityCheck`/`OneWayGroupGraphProximityCheck` use) with each tile's *entire* node set (slot-0 included) passed as `ScanAnchor::Multi` for both `own_anchor`/`other_anchor` — the shared engine tries every combination of the two tiles' own nodes and keeps the closest, resolving a node's exact tile-hop offset even when it's corridor-interior (no `NavNodeId` of its own) rather than snapping it to a nav-node — **not** the coarser `corridor_index`-based nav-node snapping `SplitDistanceFromWaypointCheck` accepts, since this check compares the distance value itself against a threshold (GitHub issue #249's original bug report: the coarse approximation could report two split nodes on the same long corridor as distance ≈0 regardless of their true tile-hop separation). A split tile owns no fast-travel hop of its own, so `own_hop_pairs` is always empty here — every hop, including through the split tile's own nodes, is genuine pedestrian distance.

For each tile, the shared engine finds the single **nearest** other tile within `distance` (not merely the first one in list order — see `pairwise_graph_proximity_scan`'s own doc comment on why nearest-, not first-match, matters). A symmetric pair is typically recorded twice (once per scan direction), each as its own 2-element group with `to_remove: 1` — same shape `OneWayGroupGeometricProximityCheck` produces. If any pairs are found, fires `InvalidSplitTileGroupIssue::new_from_check(instance_id, groups)` with `.with_detail(instance_id, "distance", ...)` chained on. Both allow multiple simultaneous instances (multiple instances) — distinct thresholds are a legitimate simultaneous configuration, same rationale as the one-way/teleport proximity checks.

`SplitGroupGeometricProximityCheck.floor_mode` (GitHub issue #342, default `SameFloorOnly`) governs how a pair of split tiles on different floors is treated — see `GeometricFloorMode` above; `SplitGroupGraphProximityCheck` has no equivalent parameter, since tile-hop distance is already floor-agnostic by construction (a hop count only exists along real graph edges, which never silently cross floors outside dedicated `VerticalPassage`/`Elevator` edge kinds). Level indices for all of a maze's tiles are precomputed once per `repair_check` call (`levels_ordered().enumerate()` into a `HashMap<LevelId, usize>`) rather than looked up per pair, avoiding an O(L) linear scan per point.

`SplitGroupSelectStrategy` (see `repair.md`) is the registered `RepairStrategy` for `INVALID_SPLIT_TILE_GROUP`.

### SplitCountCheck / SplitDensityCheck

```rust
pub const SPLIT_COUNT_DEFAULT: u32 = 1;

pub struct SplitCountCheck {
    pub instance_id: String,
    pub min_count: u32,
    pub patterns: Vec<SplitPattern>,
}

pub const SPLIT_DENSITY_DEFAULT: u32 = 10;

pub struct SplitDensityCheck {
    pub instance_id: String,
    pub min_density: u32,
    pub patterns: Vec<SplitPattern>,
}
```

See GitHub issue #247, part of epic #246. Mirror `MinLoopsCountCheck`/`MinLoopDensityCheck`'s shape exactly, one field-wide deficit check parametrized by an absolute count vs. a field-coverage share, both flagging `MISSING_SPLIT_TILES` — same "two separate check types, no merged mode enum" rationale as the loop pair (see the "Comparison operator" section's merge rule: an absolute count and a density share aren't the same corrective action on the same entity).

**"Split cell" metric — tile count, not node count.** Both checks count split *tiles* (`Field::nodes_at(point).len() >= 2`, deduped via a seen-points scan over `Field::all_cells()`, same collection shape `MaxSplitCountCheck`/`MaxSplitDensityCheck` use), never the number of extra nodes beyond slot-0 — a 3-node split tile counts as one "split cell" the same as a 2-node one. `Field::cell_count()` (a deduplicated count of distinct field points, **not** `Field::node_count()`) is the shared denominator for `SplitDensityCheck`'s density — `node_count()` is inflated by every extra split node already on the field and would silently understate density once any split tile exists (fixed by GitHub issue #267, filed against the pre-existing `MaxSplitDensityCheck`'s use of the same wrong denominator — the bug affected every density-style check/strategy that reached for `node_count()` instead of a field-cell count, not only that one check).

**`patterns` — optional membership filter, now rule-level (GitHub issue #389).** `Vec<SplitPattern>` (`generation::SplitPattern`), populated at construction from the rule-level `split_patterns` parameter (see "Rule-level parameters" above), not from a local check/strategy param: empty (the default) means "count every split tile regardless of shape"; non-empty restricts counting to only those split tiles whose actual topology matches at least one listed pattern, under any allowed transform (`quality_control::split_pattern_match::split_tile_matches_any` — see below). `SplitCountCheck.patterns`, `SplitDensityCheck.patterns`, and `AddSplitStrategy`'s own resolved pattern list (see `repair.md`) all derive from this **same** rule-level list — a check's filter and the strategy that fixes its deficit can no longer disagree on which shapes count, closing the gap #247 originally left open. `SplitPattern` is compared **structurally** (`shape` + `faces` + `node_count`), never by identity/id — it carries none.

`MissingLoopsSplitStrategy`'s own `SplitGenerationConfig.patterns` (see `repair.md`) is a separate, independent list — it shapes a loop-closing bridge, not a `MissingSplitTiles` deficit, and was explicitly left out of #389's unification.

`SplitCountCheck` (`check_type_id() == "split_count"`): `count = count_matching_split_tiles(maze, &self.patterns)`; if below `min_count`, `missing = min_count.saturating_sub(count)`.

`SplitDensityCheck` (`check_type_id() == "split_density"`): `density = density_per_100(count, maze.field.cell_count())` (same round-half-up helper `MinLoopDensityCheck`/`MaxSplitDensityCheck` use); if below `min_density`, `required_cells = round(min_density * field_cells / 100)`, `missing = required_cells.saturating_sub(count)` — a split tile always occupies exactly one field cell, so the coverage deficit maps 1:1 to a split tile count with no estimate/conversion step (unlike `MinLoopDensityCheck`, where a loop can span multiple cells).

Either way, if `missing` is `0`, the check is silent; otherwise fires `MissingSplitTilesIssue::new_from_check(instance_id, missing)`. Repaired by `AddSplitStrategy` (see `repair.md`) — no strategy-side branching on which check produced the issue, same as the loop pair.

### split_pattern_match — reconstructing a split tile's topology outside generation

`quality_control::split_pattern_match` (GitHub issue #247) answers "does this already-built split tile's actual topology match one of these patterns" — needed by `SplitCountCheck`/`SplitDensityCheck`'s `patterns` filter, which has no generation-time frontier/visited/reserve state to reuse `generation::split_logic`'s own pattern-application machinery.

```rust
pub fn reconstruct_tile_faces<T: Tessellation>(graph: &Graph, field: &Field<T>, nodes: &[NodeId]) -> Vec<Vec<SplitFaceRequirement>>;
pub fn split_tile_matches_any<T: Tessellation>(graph: &Graph, field: &Field<T>, nodes: &[NodeId], patterns: &[SplitPattern]) -> bool;
```

`reconstruct_tile_faces` walks each of `nodes`' outgoing/incoming edges via `MultiLevelField::neighbor_via` (fold-aware effective adjacency, `Specs/topology.md`) over `faces_of(point)`, resolving each face index to `Passage`/`OneWay(Forward|Backward)`/`Wall` from what's actually connected — the tile's real topology, independent of how it was built (generation, preset, or a prior repair pass). `split_tile_matches_any` compares this reconstructed shape (indexed by local face) against every pattern declared for the cell's shape template (`SplitPattern::applies_to`), trying every variant of the cell's allowed transform group (`generation::pattern_variants`, the same variant source generation and repair use, GitHub issue #758) — a pattern matches if *any* orientation reproduces the tile's exact face-by-face shape. `nodes.len() < 2` (not actually a split tile) short-circuits to `false`. An empty `patterns` slice is the caller's job to special-case as "match everything" — this function only ever answers "does it match one of these listed patterns", never "no patterns configured".

### SplitNodeConnectionCountCheck

```rust
pub const SPLIT_NODE_CONNECTION_COUNT_DEFAULT: u32 = 2;
pub const SPLIT_NODE_CONNECTION_COUNT_DEFAULT_COMPARISON: Comparison = Comparison::Lt;

pub enum SplitNodeConnectionDirection { Incoming, Outgoing, Bidirectional, Any }

pub struct SplitNodeConnectionCountCheck {
    pub instance_id: String,
    pub count: u32,
    pub comparison: Comparison,
    pub direction: SplitNodeConnectionDirection,
}
```

See GitHub issue #250, part of epic #246. Validates a single split node's connection count against `count`, per `comparison` — the first node-level (not tile-level) split-QC check. Unlike `SplitDistanceFromWaypointCheck` (which always flags the *whole tile*, `SplitTileNodes`), this check flags individual nodes, one `NodeId` per flagged node — no point-level dedup: a split point contributing two flagged nodes fires with both. Iterates `Field::all_cells()`, keeps only points with `nodes_at(point).len() >= 2`, then evaluates every node at that point (slot-0 included — epic #246's "slot-0 is not otherwise special" rule: a check may flag slot-0, only the repair strategy's removal step excludes it).

Every incident edge counts regardless of `EdgeKind` — `Basic` and `Teleport` both contribute.

`direction` restricts which connections count toward `count`:
- `Incoming`/`Outgoing`: raw directed-edge count in that direction (`graph.edges().filter(|e| e.to == node)` / `.filter(|e| e.from == node)`).
- `Bidirectional`: count of distinct neighbors reachable via a full two-direction passage (both `graph.edge_between(node, neighbor)` and `graph.edge_between(neighbor, node)` exist) — one physical connection between two tiles counts as one unit, not two directed edges.
- `Any`: count of distinct neighbors with any edge to or from the node, one-way or bidirectional, each counted once.

Fires `InvalidSplitNodeIssue::new_from_check(instance_id, invalid)` with `.with_detail(instance_id, "count", self.count.to_string())` chained on, where `invalid` is one `NodeId` per flagged node.

`RemoveSplitNodeStrategy` (see `repair.md`) is the registered `RepairStrategy` for `INVALID_SPLIT_NODE`.

### SplitNodeConnectionPerNeighborCheck / SplitNodeConnectionPerFaceCheck

```rust
pub const SPLIT_NODE_CONNECTION_PER_NEIGHBOR_MAX_DEFAULT: u32 = 1;

pub struct SplitNodeConnectionPerNeighborCheck {
    pub instance_id: String,
    pub max: u32,
}

pub const SPLIT_NODE_CONNECTION_PER_FACE_MAX_DEFAULT: u32 = 1;

pub struct SplitNodeConnectionPerFaceCheck {
    pub instance_id: String,
    pub max: u32,
}
```

See GitHub issue #251, part of epic #246. Two separate check types (mirrors
`OneWayGroupGeometricProximityCheck`/`OneWayGroupGraphProximityCheck` staying distinct rather than
one dual-metric check), both producing `INVALID_SPLIT_NODE_CONNECTION_GROUP` when a split tile's
nodes collectively over-connect to the outside — distinct from `INVALID_SPLIT_NODE` (which flags a
single node's own connection count) and from `INVALID_SPLIT_TILE` (which flags excess node
*count*, not excess *connections*).

Both scan `Field::all_cells()` (deduped via a seen-points set), keep only points with
`nodes_at(point).len() >= 2`, then for each split tile scan every edge whose `from` is one of the
tile's own nodes (slot-0 included — epic #246's "slot-0 is not otherwise special" rule). A
connection only counts if it's genuinely **outside**: the target node's own point
(`Field::cell_of(edge.to)`) must differ from the split tile's point — a sibling edge to another
node of the same split is never counted. Only **outgoing** edges count (`edge.from` at the split
point) — mirrors the issue's own wording ("connections ... go out to..."). `EdgeKind` doesn't
matter, `Basic` and `Teleport` both count.

**`SplitNodeConnectionPerNeighborCheck`** buckets each tile's outgoing outside edges by the target
`NodeId` — a bucket with more than `max` edges fires, with `to_remove = bucket.len() - max`.

**`SplitNodeConnectionPerFaceCheck`** buckets by face-direction index instead
(`MultiLevelField::face_index_toward(level, split_point, neighbor_point)`, the position in `faces_of(split_point)`) —
edges toward *different* outside neighbors that happen to share the same face direction land in
the same bucket, so this check's cap is independent of how many distinct neighbors receive the
connections, unlike the per-neighbor check above.

Each over-cap bucket becomes its own group in `InvalidSplitNodeConnectionGroupIssue.groups:
Vec<(Vec<EdgeId>, u32)>` (the generic `InvalidGroupIssue<SplitNodeConnectionGroupKind>` shape —
`Element = EdgeId`, mirroring `OneWayGroupKind`/`TeleportGroupKind`'s flat-`EdgeId` shape). Fires
`InvalidSplitNodeConnectionGroupIssue::new_from_check(instance_id, groups)` with
`.with_detail(instance_id, "max", self.max.to_string())` chained on. Both allow multiple
simultaneous instances (multiple instances) — distinct `max` thresholds are a
legitimate simultaneous configuration, same rationale as the one-way/teleport proximity checks.

`SplitNodeConnectionGroupSelectStrategy` (see `repair.md`) is the registered `RepairStrategy` for
`INVALID_SPLIT_NODE_CONNECTION_GROUP`.

### VerticalPassageType

```rust
pub enum VerticalPassageType {
    Any,
    TwoWay,
    OneWay,
    OneWayDown,
    OneWayUp,
}
```

See GitHub issue #343's follow-up. Used by all 6 vertical-passage checks below (`passage_type` field) — the min/max count/ratio checks and the two proximity checks now share one type-filtering vocabulary instead of the proximity checks' older per-edge `VerticalPassageDirection` (`Up`/`Down`/`All`). `Any` matches every logical passage; `TwoWay`/`OneWay` split by whether the passage has both directed edges or just one; `OneWayDown`/`OneWayUp` further split the one-way case by which direction its single edge actually goes.

### MinVerticalPassageCountCheck / MinVerticalPassageRatioCheck

```rust
pub const MIN_VERTICAL_PASSAGE_COUNT_DEFAULT: u32 = 1;
pub const MIN_VERTICAL_PASSAGE_COUNT_DEFAULT_TYPE: VerticalPassageType = VerticalPassageType::Any;

pub struct MinVerticalPassageCountCheck {
    pub instance_id: String,
    pub min_vertical_passages: u32,
    pub passage_type: VerticalPassageType,
}

pub const MIN_VERTICAL_PASSAGE_RATIO_DEFAULT: f64 = 10.0;
pub const MIN_VERTICAL_PASSAGE_RATIO_DEFAULT_TYPE: VerticalPassageType = VerticalPassageType::Any;

pub struct MinVerticalPassageRatioCheck {
    pub instance_id: String,
    pub min_vertical_passage_ratio: f64,
    pub passage_type: VerticalPassageType,
}
```

See GitHub issue #343 and its follow-up. Two separate check types flagging `MISSING_VERTICAL_PASSAGES`, mirroring `MinLoopsCountCheck`/`MinLoopDensityCheck`'s absolute-count-vs-field-share split above — an absolute count and a per-100-cells share are different metrics, not a `Comparison`-mergeable min/max pair.

Both count via the shared `vertical_passage_count_core::count_logical_vertical_passages`/`logical_vertical_passages_per_floor`, which count **logical passages**, not edges: a two-way `VerticalPassage` is stored as two directed `Edge`s (one each way) but counts as exactly one `LogicalVerticalPassage`, fixing an earlier double-count bug where `All`-direction counting saw both directions of the same passage. `passage_type: VerticalPassageType` (`Any` | `TwoWay` | `OneWay` | `OneWayDown` | `OneWayUp`) selects which logical passages are considered — see `VerticalPassageType`'s own doc comment. Unlike the max checks and the two proximity checks below, `passage_type` here is **not** a per-instance wasm param — `check_factory` sources it from the rule-level `RuleParams::vertical_passage_type` (see `PARAM_VERTICAL_PASSAGE_TYPE`), so every check on the same rule shares one value.

`MinVerticalPassageCountCheck` (`check_type_id() == "min_vertical_passage_count"`) — `missing = min_vertical_passages.saturating_sub(count)`; silent when `missing == 0`.

`MinVerticalPassageRatioCheck` (`check_type_id() == "min_vertical_passage_ratio"`) — mirrors `MinTeleportRatioCheck`: a count expressed per 100 field cells, cross-multiplied (`count * 100 >= min_ratio * field_cells`) to avoid a floor-rounded ratio producing a false negative; `required = round(min_ratio * field_cells / 100)`, `missing = required.saturating_sub(count)`.

Either way, `missing` entries with `0` are dropped; if the resulting list is empty the check is silent. Otherwise fires `MissingVerticalPassagesIssue::new_from_check(instance_id, missing)` with `.with_detail(instance_id, "missing", total.to_string())` chained on (`total` = sum of every area's `missing`) — same detail key regardless of which check type fired. Repaired by `AddVerticalPassageStrategy` (see `repair.md`).

### MaxVerticalPassageCountCheck / MaxVerticalPassageRatioCheck

```rust
pub const MAX_VERTICAL_PASSAGE_COUNT_DEFAULT: u32 = 1_000;
pub const MAX_VERTICAL_PASSAGE_COUNT_DEFAULT_TYPE: VerticalPassageType = VerticalPassageType::Any;

pub struct MaxVerticalPassageCountCheck {
    pub instance_id: String,
    pub max_vertical_passages: u32,
    pub passage_type: VerticalPassageType,
}

pub const MAX_VERTICAL_PASSAGE_RATIO_DEFAULT: f64 = 100.0;
pub const MAX_VERTICAL_PASSAGE_RATIO_DEFAULT_TYPE: VerticalPassageType = VerticalPassageType::Any;

pub struct MaxVerticalPassageRatioCheck {
    pub instance_id: String,
    pub max_ratio: f64,
    pub passage_type: VerticalPassageType,
}
```

See GitHub issue #343 and its follow-up. Mirrors `MaxOneWayCountCheck`/`MaxOneWayRatioCheck`'s shape: the flagged logical passages (each reported by its own canonical `EdgeId` — see `LogicalVerticalPassage`'s doc comment) are reported as a single group paired with the excess count as `to_remove` — the strategy, not the check, decides which passages within the group are actually removed (`VerticalPassageGroupSelectStrategy`). Both flag `INVALID_VERTICAL_PASSAGE_GROUP`, never `INVALID_VERTICAL_PASSAGE` directly — a count/ratio excess is a group-level condition over the whole matching passage set, not any one passage's own fault. Same `passage_type`/`count_incoming` semantics as the Min checks above — both the threshold count and the `to_remove` budget are expressed in logical-passage units, so a two-way passage's canonical edge counts, and can be selected for removal, exactly once.

`MaxVerticalPassageCountCheck` (`check_type_id() == "max_vertical_passage_count"`) — if `count <= max_vertical_passages` the check is silent; otherwise the entire matching passage set becomes one group with `to_remove = count - max_vertical_passages`.

`MaxVerticalPassageRatioCheck` (`check_type_id() == "max_vertical_passage_ratio"`) — mirrors `MaxOneWayRatioCheck`: "passages per 100 field cells", cross-multiplied excess gate (`count * 100 > max_ratio * field_cells`), `target_count = round(max_ratio * field_cells / 100)`, `to_remove = count.saturating_sub(target_count)`. Same single-group shape as the count check above.

Either way, fires `InvalidVerticalPassageGroupIssue::new_from_check(instance_id, groups)` with `.with_detail(instance_id, "max_vertical_passages" | "max_ratio", threshold.to_string())` chained on (detail key matches the check's own threshold field name). Repaired by `VerticalPassageGroupSelectStrategy` (see `repair.md`).

### VerticalPassageGroupGeometricProximityCheck / VerticalPassageGroupGraphProximityCheck

```rust
pub const VERTICAL_PASSAGE_GROUP_GEOMETRIC_PROXIMITY_DISTANCE_DEFAULT: f64 = 0.0;
pub const VERTICAL_PASSAGE_GROUP_GEOMETRIC_PROXIMITY_DEFAULT_TYPE: VerticalPassageType = VerticalPassageType::Any;
pub const VERTICAL_PASSAGE_GROUP_GEOMETRIC_PROXIMITY_DEFAULT_COUNT_INCOMING: bool = true;
pub const VERTICAL_PASSAGE_GROUP_GEOMETRIC_PROXIMITY_DEFAULT_FLOOR_MODE: GeometricFloorMode = GeometricFloorMode::AsCoordinate;

pub struct VerticalPassageGroupGeometricProximityCheck {
    pub instance_id: String,
    pub distance: f64,
    pub passage_type: VerticalPassageType,
    pub same_type_only: bool,
    pub count_incoming: bool,
    pub floor_mode: GeometricFloorMode,
}

pub const VERTICAL_PASSAGE_GROUP_GRAPH_PROXIMITY_DISTANCE_DEFAULT: u32 = 0;
pub const VERTICAL_PASSAGE_GROUP_GRAPH_PROXIMITY_DEFAULT_TYPE: VerticalPassageType = VerticalPassageType::Any;
pub const VERTICAL_PASSAGE_GROUP_GRAPH_PROXIMITY_DEFAULT_COUNT_INCOMING: bool = true;

pub struct VerticalPassageGroupGraphProximityCheck {
    pub instance_id: String,
    pub distance: u32,
    pub passage_type: VerticalPassageType,
    pub same_type_only: bool,
    pub count_incoming: bool,
}
```

See GitHub issue #343 and its follow-up. Two separate check types (mirrors `OneWayGroupGeometricProximityCheck`/`OneWayGroupGraphProximityCheck` staying distinct rather than one dual-metric check), both producing `INVALID_VERTICAL_PASSAGE_GROUP` when a pair of scan-worthy vertical-passage entries sit too close to each other — a proximity pair, `to_remove: 1`, mirrors `TeleportGroupProximityCheck`'s pairwise-scan shape.

Both share `vertical_passage_count_core::vertical_passage_proximity_candidates(maze, passage_type, count_incoming)` for their candidate set: `passage_type` (`Any` | `TwoWay` | `OneWay` | `OneWayDown` | `OneWayUp`) restricts which logical passages enter the scan at all — same filter the min/max count/ratio checks use, see `VerticalPassageType`'s own doc comment. A two-way passage always contributes both its ends as separate candidates (both are genuine entries on their own floor). `same_type_only: bool`, when set, additionally requires both candidates' own passages to share the same concrete type (`TwoWay`/`OneWayDown`/`OneWayUp`) for the pair to be flagged.

**`VerticalPassageGroupGeometricProximityCheck`** (`check_type_id() == "vertical_passage_group_geometric_proximity"`) — Euclidean distance via `space::floor_aware_distance`, measured between each pair's own scan point, folded across floors per `floor_mode: GeometricFloorMode` (`Ignore` | `AsCoordinate` | `SameFloorOnly`, default `AsCoordinate` — see `GeometricFloorMode`'s own doc comment and `TeleportGeometricLengthCheck`/`OneWayGroupGeometricProximityCheck`/`SplitGroupGeometricProximityCheck` for the same shared parameter). `distance` (default `0.0`) is the minimum allowed separation — a pair strictly closer than `distance` is flagged. `count_incoming: bool` (default `true`) decides whether a one-way passage's `to` end joins its `from` end as a second candidate — meaningful here because the two ends sit at different geometric points (possibly on different floors).

**`VerticalPassageGroupGraphProximityCheck`** (`check_type_id() == "vertical_passage_group_graph_proximity"`) — topological (tile-hop) distance via `proximity_scan_core::pairwise_graph_proximity_scan` (see its own writeup above), `directed: false` (forward-only — pedestrian-forward closeness is all that's needed here), `ScanAnchor::Single` per candidate. `own_hop_pairs` excludes only the scanned candidate's *own* canonical passage edge (GitHub issue #512, superseding an earlier blanket "every `VerticalPassage` edge in the maze" exclusion) — a genuinely close pair on the far side of some *other* vertical passage is still reported as close, rather than every vertical-passage hop being a traversal blind spot. `distance` (default `0`) is the minimum allowed tile-hop separation.

**`count_incoming` (GitHub issue #619 regression report, default `true`)** decides whether a one-way passage's `to` end joins its `from` end as a second, independent scan candidate — mirrors the geometric check's own field of the same name and default. Before this field existed, a one-way passage's `to` end was never a candidate at all (hardcoded as if `count_incoming` were always `false`), so two one-way passages whose *exits* sat close together — but whose *entries* did not — were never flagged, regardless of threshold; the field closes that gap. `false` reproduces the old from-end-only behavior. A two-way passage always contributes both ends regardless of `count_incoming` (both are genuine entries on their own floor).

Either way, both candidates of a flagged pair independently scan and can each record the pair from their own side — a symmetric pair may appear as two `(vec![own_id, other_id], 1)` groups, not deduplicated into one. Silent if fewer than two candidates result from `passage_type`/`count_incoming`. Fires `InvalidVerticalPassageGroupIssue::new_from_check(instance_id, groups)` with `.with_detail(instance_id, "distance", self.distance.to_string())` chained on. Repaired by `VerticalPassageGroupSelectStrategy` (see `repair.md`).

### elevator_core — connected-component finder over `Elevator`-kind edges

`quality_control::checks::elevator_core` (`maze-core/src/quality_control/checks/elevator_core.rs`). See GitHub issue #397, part of epic #344.

```rust
pub struct Elevator {
    pub stops: Vec<NodeId>,
    pub edges: Vec<EdgeId>,
}

pub fn elevator_groups<T: Tessellation>(maze: &Maze<T>) -> Vec<Elevator>;
pub fn stop_floors<T: Tessellation>(elevator: &Elevator, maze: &Maze<T>) -> Vec<usize>;
```

`elevator_groups` finds every connected component of `EdgeKind::Elevator` edges in the graph — one `Elevator` per component, `stops` the component's node set, `edges` one canonical `EdgeId` per unordered node pair actually connected by an `Elevator` edge (not the full `n*(n-1)` fan-edge id set; each direction of a pair shares one canonical id in `edges`). Traversal is a manual explicit-stack DFS (not recursion — avoids stack depth concerns on a pathological maze), following only `Elevator`-kind adjacency; `Basic`/`VerticalPassage`/`Teleport` edges never join or split a component. `stop_floors` maps `elevator.stops` to their floor indices (`MultiLevelField::level_index_of`) and dedups, sorted ascending — a defensive dedup against a hypothetical future tessellation with more than one node per point per floor, not a case that occurs today.

Shared by `ElevatorStopCountCheck`, `ElevatorSpanCheck`, `RemoveElevatorStrategy`, and `ReplaceElevatorWithPassagesStrategy` — the single source of truth for "what is one elevator" used by both the checks and the strategies that repair them.

### ElevatorStopCountCheck / ElevatorSpanCheck

```rust
pub const ELEVATOR_STOP_COUNT_DEFAULT: u32 = 2;
pub const ELEVATOR_STOP_COUNT_DEFAULT_COMPARISON: Comparison = Comparison::Lt;

pub struct ElevatorStopCountCheck {
    pub instance_id: String,
    pub comparison: Comparison,
    pub count: u32,
}

pub const ELEVATOR_SPAN_DEFAULT: u32 = 10;
pub const ELEVATOR_SPAN_DEFAULT_COMPARISON: Comparison = Comparison::Lt;

pub struct ElevatorSpanCheck {
    pub instance_id: String,
    pub comparison: Comparison,
    pub span: u32,
}
```

See GitHub issue #397, part of epic #344. Both checks flag a whole elevator (`ElevatorNodes` — every stop, see below) as invalid for a single-entity threshold comparison via the shared `Comparison` operator, mirroring `SplitDistanceFromWaypointCheck`'s single-entity/`Comparison`-parametrized shape rather than a min/max pair.

**`ElevatorStopCountCheck`** (`check_type_id() == "elevator_stop_count"`) compares an elevator's stop count (`stop_floors(elevator, maze).len()`, distinct floors — not raw node count) against `count` via `comparison`. `Lt` (default) flags an elevator with too few stops (e.g. a 2-stop "elevator" that's really just a vertical passage in disguise); `Gt` flags one with implausibly many.

**`ElevatorSpanCheck`** (`check_type_id() == "elevator_span"`) compares an elevator's inter-stop vertical distance — `stop_floors(elevator, maze)`'s last floor index minus its first — against `span` via `comparison`. `Lt` (default, threshold `10`) flags a too-tightly-clustered elevator (e.g. one spanning only adjacent floors, which a plain `VerticalPassage` could serve just as well); `Gt` flags one spanning an implausibly tall stretch of the maze. Span is the topmost-minus-bottommost floor gap, not stop count minus one — an elevator can skip floors between its outermost stops.

Both checks scan every `elevator_groups(maze)` entry independently, collect the flagged ones into `Vec<ElevatorNodes>` (sorted for determinism), and — if non-empty — fire `InvalidElevatorIssue::new_from_check(instance_id, invalid)` with `.with_detail(instance_id, "count"/"span", ...)` chained on. Both allow multiple simultaneous instances (multiple instances) — each instance independently flags whichever elevators cross its own threshold, no shared mutable state to double-count (mirrors `teleport_waypoint_distance`/`teleport_group_proximity`'s own multi-instance rationale).

`RemoveElevatorStrategy` / `ReplaceElevatorWithPassagesStrategy` (see `repair.md`) are the two registered `RepairStrategy` options for `INVALID_ELEVATOR` — a rule picks one.

#### ElevatorNodes / InvalidElevatorIssue

```rust
pub struct ElevatorNodes(pub Vec<NodeId>);

pub struct InvalidElevatorIssue {
    pub invalid: Vec<ElevatorNodes>,
    pub invalid_sources: HashMap<ElevatorNodes, Vec<String>>,
    // meta: IssueMeta
}
```

`ElevatorNodes` wraps one elevator's full stop-node set, sorted on construction so two instances built from the same set in different orders compare/hash equal — mirrors `SplitTileNodes` exactly (GitHub issue #260's "whole entity is the unit" shape). `InvalidElevatorIssue.invalid` holds one `ElevatorNodes` per flagged elevator; `invalid_sources` tracks per-elevator check provenance, keyed by the same canonicalized `ElevatorNodes`. `IssueMerge` dedup-unions by clone (`ElevatorNodes` isn't `Copy`, so this can't reuse `merge_id_sets`) — mirrors `InvalidSplitTileIssue::merge`'s own clone-based-key approach.

### MaxElevatorCountCheck / MaxElevatorDensityCheck

```rust
pub const MAX_ELEVATOR_COUNT_DEFAULT: u32 = 20;

pub struct MaxElevatorCountCheck {
    pub instance_id: String,
    pub max_elevator_count: u32,
}

pub const MAX_ELEVATOR_DENSITY_DEFAULT: f64 = 30.0;

pub struct MaxElevatorDensityCheck {
    pub instance_id: String,
    pub max_density: f64,
}
```

See GitHub issue #398, part of epic #344. Both checks validate the elevator group as a whole rather than any single elevator — **no per-floor model**: an elevator inherently spans several floors, so there is no single "checked floor" to attribute it to. Mirrors `MaxSplitCountCheck`/`MaxSplitDensityCheck`'s identical rationale (a field-wide/aggregate decision — which elevators to actually remove is `ElevatorGroupSelectStrategy`'s job, not the check's), applied to `ElevatorNodes` as the "whole entity is the unit" element (like split tiles) rather than an `EdgeId`-based group (like vertical passages/one-ways/teleports).

**`MaxElevatorCountCheck`** (`check_type_id() == "max_elevator_count"`) — collects every `elevator_groups(maze)` entry; if `count <= max_elevator_count` the check is silent, otherwise all of them become one group with `to_remove = count - max_elevator_count`.

**`MaxElevatorDensityCheck`** (`check_type_id() == "max_elevator_density"`) — "elevators per 100 field cells" via `density_per_100`, `field_cells = maze.field.cell_count()` (total across every floor — an elevator has no single owning floor, so this can't reuse a per-floor cell count the way per-floor checks do). Silent if `field_cells == 0` or the current density is at or below `max_density`; otherwise `target_count = round(max_density * field_cells / 100.0)`, `to_remove = count.saturating_sub(target_count)`, same rounding convention as `MaxSplitDensityCheck::to_remove_for`.

Either way, fires `InvalidElevatorGroupIssue::new_from_check(instance_id, vec![(elevators, to_remove)])` with `.with_detail(instance_id, "max_elevator_count" | "max_elevator_density", threshold.to_string())` chained on (detail key matches the check's own threshold param id). Repaired by `ElevatorGroupSelectStrategy` (see `repair.md`).

#### ElevatorGroupKind / InvalidElevatorGroupIssue

```rust
pub struct ElevatorGroupKind;

impl InvalidGroupIssueKind for ElevatorGroupKind {
    type Element = ElevatorNodes;
    const KIND: IssueKind = INVALID_ELEVATOR_GROUP;
    const NESTED_KIND: IssueKind = INVALID_ELEVATOR;
    const NESTED_SLOT_ID: &'static str = "fix_target";
}

pub type InvalidElevatorGroupIssue = InvalidGroupIssue<ElevatorGroupKind>;
```

`ElevatorGroupKind` selects the `InvalidGroupIssue<K>`/`GroupSelectStrategy<K>` generic-group-issue instantiation (see `InvalidGroupIssueKind`'s own doc section above) for elevator groups — mirrors `SplitGroupKind`'s shape (`Element = ElevatorNodes`, a whole elevator) rather than `VerticalPassageGroupKind`'s (`Element = EdgeId`, a single passage edge), since an elevator — like a split tile — is an indivisible entity that gets wholly removed/converted, never partially. `INVALID_ELEVATOR_GROUP` is distinct from `INVALID_ELEVATOR`: that kind flags a single elevator invalid on its own; this one flags an aggregate condition over the whole-maze elevator group (excess count, excess density), none of which is individually invalid — mirrors `INVALID_VERTICAL_PASSAGE_GROUP`'s split from `INVALID_VERTICAL_PASSAGE`.

### MinElevatorCountCheck / MinElevatorDensityCheck

```rust
pub const MIN_ELEVATOR_COUNT_DEFAULT: u32 = 1;

pub struct MinElevatorCountCheck {
    pub instance_id: String,
    pub min_elevators: u32,
}

pub const MIN_ELEVATOR_DENSITY_DEFAULT: f64 = 5.0;

pub struct MinElevatorDensityCheck {
    pub instance_id: String,
    pub min_density: f64,
}
```

See GitHub issue #401, part of epic #344. Mirror `MaxElevatorCountCheck`/`MaxElevatorDensityCheck`'s no-per-floor rationale exactly (an elevator spans several floors, so there is no single floor to attribute a deficit to), but flag `MISSING_ELEVATORS` for a deficit instead of `INVALID_ELEVATOR_GROUP` for an excess — `MissingElevatorsIssue`'s single `missing: u32` count, not `ElevatorNodes`-based groups, since a deficit has no existing elevators to name, only a count still needed.

**`MinElevatorCountCheck`** (`check_type_id() == "min_elevator_count"`) — `count = elevator_groups(maze).len()`; if `count >= min_elevators` the check is silent, otherwise `missing = min_elevators.saturating_sub(count)`.

**`MinElevatorDensityCheck`** (`check_type_id() == "min_elevator_density"`) — "elevators per 100 field cells", cross-multiplied comparison (`count * 100 >= min_density * field_cells`) to avoid a floor-rounded ratio producing a false negative, mirroring `MinVerticalPassageRatioCheck`/`MinTeleportRatioCheck`. Silent if `field_cells == 0` or the density already clears the minimum; otherwise `required = round(min_density * field_cells / 100.0)`, `missing = required.saturating_sub(count)`.

Either way, `missing == 0` means silent; otherwise fires `MissingElevatorsIssue::new_from_check(instance_id, missing)` with `.with_detail(instance_id, "missing", missing.to_string())` chained on. Repaired by `AddElevatorStrategy` (see `repair.md`).

### MaxElevatorStopsCheck / MaxElevatorStopsPerFloorCheck

```rust
pub struct MaxElevatorStopsCheck {
    pub instance_id: String,
    pub max_elevator_stops: u32,
}

pub struct MaxElevatorStopsPerFloorCheck {
    pub instance_id: String,
    pub max_elevator_stops_per_floor: u32,
    pub count_unit: ElevatorStopsCountUnit, // PerFloor (default) | WholeScope
}
```

See GitHub issue #399, part of epic #344. Both checks validate a **stop-level** granularity, distinct from `MaxElevatorCountCheck`/`MaxElevatorDensityCheck`'s whole-elevator-level: they flag individual stop nodes of an otherwise-fine elevator for removal, shrinking it, rather than removing a whole elevator. `Element = NodeId` (a single stop), not `ElevatorNodes`.

**`MaxElevatorStopsCheck`** (`check_type_id() == "max_elevator_stops"`) — per-elevator scope. Scans every `elevator_groups(maze)` entry independently; an elevator whose own stop count exceeds `max_elevator_stops` becomes its own group (all of its stops, sorted), paired with `to_remove = count - max_elevator_stops`. Several over-budget elevators each contribute their own group to the same issue (sorted by stop-node set for determinism) (one group per over-budget floor), except the unit here is "one elevator", not "one floor".

**`MaxElevatorStopsPerFloorCheck`** (`check_type_id() == "max_elevator_stops_per_floor"`) — counting unit set by the `elevator_stops_count_unit` param (GitHub issue #1080, enum `per_floor` | `whole_scope`, default `per_floor` so existing rules keep their behavior). `whole_scope` counts every stop of the visible scope together: the whole maze, or the rule's zone when the scope mask is raised (`elevator_groups` reads the masked graph), so with an Iteration group each zone is counted separately. It emits a single group of all scope stops (sorted), `to_remove = total - max_elevator_stops_per_floor`. The rest of this paragraph describes `per_floor`. Any elevator stop on a floor counts toward that floor's tally, from any elevator — an elevator contributes at most one stop per floor it touches, by construction (`elevator_core`'s stop set never puts two of the same elevator's stops on one floor). Groups every over-budget floor's stops into its own group (sorted by `LevelId` for determinism), `to_remove = count - max_elevator_stops_per_floor`.

Either way, fires `InvalidElevatorStopGroupIssue::new_from_check(instance_id, groups)` with `.with_detail(instance_id, "max_elevator_stops" | "max_elevator_stops_per_floor", threshold.to_string())` chained on. Repaired by `ElevatorStopGroupSelectStrategy` (see `repair.md`) — which stops within an over-budget group are actually removed is the strategy's job, not either check's.

### ElevatorStopGroupKind / InvalidElevatorStopGroupIssue

```rust
pub struct ElevatorStopGroupKind;

impl InvalidGroupIssueKind for ElevatorStopGroupKind {
    type Element = NodeId;
    const KIND: IssueKind = INVALID_ELEVATOR_STOP_GROUP;
    const NESTED_KIND: IssueKind = INVALID_ELEVATOR_STOP;
    const NESTED_SLOT_ID: &'static str = "fix_target";
}

pub type InvalidElevatorStopGroupIssue = InvalidGroupIssue<ElevatorStopGroupKind>;
```

See GitHub issue #399, part of epic #344. `ElevatorStopGroupKind`'s `Element = NodeId` (a bare stop node), distinct from `ElevatorGroupKind`'s `Element = ElevatorNodes` (a whole elevator) — a fix here always removes one stop from whichever elevator it belongs to, never the whole elevator. `INVALID_ELEVATOR_STOP_GROUP` is distinct from `INVALID_ELEVATOR_STOP`: that kind flags individual stops invalid on their own; this one flags an aggregate condition (excess stops on one elevator, or excess elevator-stop density on one floor), none of which is individually invalid — mirrors `INVALID_ELEVATOR_GROUP`'s split from `INVALID_ELEVATOR`.

`InvalidElevatorStopIssue` (kind `INVALID_ELEVATOR_STOP`) carries `invalid: Vec<NodeId>` — the flagged stop nodes to remove, one per entry — mirroring `InvalidElevatorIssue`'s shape at stop-node rather than whole-elevator granularity. Repaired by `RemoveElevatorStopStrategy` (see `repair.md`).

### ElevatorStopsSkipCheck / ElevatorStopsSpanCheck

```rust
pub struct ElevatorStopsSkipCheck {
    pub instance_id: String,
    pub elevator_stops_skip: u32,
}

pub struct ElevatorStopsSpanCheck {
    pub instance_id: String,
    pub elevator_stops_span: u32,
}
```

See GitHub issue #400, part of epic #344. Both checks validate **pairs of a single elevator's own stops**, distinct from `MaxElevatorStopsCheck`/`MaxElevatorStopsPerFloorCheck`'s stop-count granularity — they flag a specific stop *pair* invalid, not a stop count. Distance between two stops is their floor-index gap (`maze.field.level_index_of`), not a geometric/graph distance — unlike `TeleportGeometricLengthCheck`/`VerticalPassageGroupGeometricProximityCheck`'s Euclidean-distance checks, an elevator's own stops always share the same field point, so only the floor axis is meaningful here. Both reuse `InvalidElevatorStopGroupIssue`/`ElevatorStopGroupKind` (`Element = NodeId`), same as `MaxElevatorStopsCheck` above — a flagged pair is a two-element group with `to_remove: 1` (removing either stop resolves the pair), mirroring `VerticalPassageGroupGeometricProximityCheck`'s pair-group shape rather than `MaxElevatorStopsCheck`'s whole-elevator group shape.

**`ElevatorStopsSkipCheck`** (`check_type_id() == "elevator_stops_skip"`) — for each elevator, sorts its own stops by floor index and checks only *adjacent* pairs (`Vec::windows(2)`); a pair whose gap is strictly below `elevator_stops_skip` is flagged. Non-adjacent pairs are never compared directly, even if their own gap would also be below the minimum — catching the tightest gap in a run of close stops is enough to signal "this elevator has a too-tight consecutive pair somewhere."

**`ElevatorStopsSpanCheck`** (`check_type_id() == "elevator_stops_span"`) — for each elevator, checks *every* pair of stops (not just adjacent ones); a pair whose gap exceeds `elevator_stops_span` is flagged. Scanning all pairs, not just the topmost/bottommost one, means a mid-elevator pair can flag even when the elevator's overall topmost-to-bottommost span does not exceed the maximum on its own — e.g. three stops where only the two extremes are more than `elevator_stops_span` apart still flags just that one pair, but a config with sparse middle stops can produce several flagged pairs from one elevator. Distinct from `ElevatorSpanCheck` (`elevator_span`, GitHub issue #397, above): that check compares only the topmost-minus-bottommost span against a threshold and flags the *whole elevator* (`InvalidElevatorIssue`) when it fails, repaired by removing/replacing the elevator entirely; `ElevatorStopsSpanCheck` flags individual over-limit *pairs* (`InvalidElevatorStopGroupIssue`) and is repaired by removing one stop of each flagged pair, a narrower fix that can resolve the issue without giving up the whole elevator. The two checks' `Gt`-comparison case overlaps in what they can flag (the topmost/bottommost pair, when over-limit, is always among `ElevatorStopsSpanCheck`'s flagged pairs), but are independent, separately-configured checks — a rule can select either, both, or neither.

Both fire `InvalidElevatorStopGroupIssue::new_from_check(instance_id, groups)` with `.with_detail(instance_id, "elevator_stops_skip" | "elevator_stops_span", threshold.to_string())` chained on. Repaired by the same `ElevatorStopGroupSelectStrategy` (see `repair.md`) `MaxElevatorStopsCheck`/`MaxElevatorStopsPerFloorCheck` use — which stop of a flagged pair is actually removed is the strategy's job, not either check's.

**Same-floor stop pairs**: neither check dedups stops by floor the way `stop_floors` does (used by `ElevatorStopCountCheck`/`ElevatorSpanCheck`) — they compare raw stop nodes. Two stops of the same elevator sharing a floor (currently never generated, but not assumed impossible — see `elevator_core::stop_floors`'s doc comment) sort adjacent with gap `0`, which `ElevatorStopsSkipCheck` always flags for any `elevator_stops_skip >= 1`.

### ElevatorStopGroupGeometricProximityCheck / ElevatorStopGroupGraphProximityCheck

```rust
pub struct ElevatorStopGroupGeometricProximityCheck {
    pub instance_id: String,
    pub distance: f64,
    pub floor_mode: GeometricFloorMode,
}

pub struct ElevatorStopGroupGraphProximityCheck {
    pub instance_id: String,
    pub distance: u32,
}
```

See GitHub issue #409, part of epic #344. Both validate proximity between stops of **different** elevators, mirroring `VerticalPassageGroupGeometricProximityCheck`/`VerticalPassageGroupGraphProximityCheck`'s pairwise-scan shape and `InvalidElevatorStopGroupIssue`/`ElevatorStopGroupKind` pair-group shape (`to_remove: 1` per flagged pair — same as `ElevatorStopsSkipCheck`/`ElevatorStopsSpanCheck` above). Unlike those two checks, this pair validates *cross*-elevator geometric/topological closeness, not gap-along-the-floor-axis within a single elevator.

**Same-elevator exclusion**: every stop of every elevator in the maze is a candidate, but a pair of stops belonging to the *same* elevator is never compared in either check — those stops are already connected by an `EdgeKind::Elevator` edge, so their closeness is by design, not a proximity problem (`ElevatorStopsSkipCheck` already covers a same-elevator pair sitting too close together on the floor axis). Only pairs spanning two distinct elevators are scanned.

**`ElevatorStopGroupGeometricProximityCheck`** (`check_type_id() == "elevator_stop_group_geometric_proximity"`) — measures Euclidean distance between each candidate stop's own field point, folded across floors per `floor_mode` (see `GeometricFloorMode`, shared with `TeleportGeometricLengthCheck`/`SplitGroupGeometricProximityCheck`/`OneWayGroupGeometricProximityCheck`/`VerticalPassageGroupGeometricProximityCheck`). Default `floor_mode` is `SameFloorOnly`, same as every other geometric-proximity check's own default.

**`ElevatorStopGroupGraphProximityCheck`** (`check_type_id() == "elevator_stop_group_graph_proximity"`) — measures tile-hop distance via the shared nav-graph distance map (`compute_distance_map_filtered_bounded`), excluding hops through any `EdgeKind::Elevator` edge (own or otherwise) from the traversal — same "measures pedestrian proximity, not by-elevator reachability" rationale `VerticalPassageGroupGraphProximityCheck` uses for vertical-passage hops. Elevators have no type/direction concept (unlike vertical passages' `TwoWay`/`OneWayUp`/`OneWayDown`), so there is no `same_type_only`-equivalent parameter here.

Both fire `InvalidElevatorStopGroupIssue::new_from_check(instance_id, groups)` with `.with_detail(instance_id, "distance", distance.to_string())` chained on. Repaired by `ElevatorStopGroupSelectStrategy` (see `repair.md`), same as `ElevatorStopsSkipCheck`/`ElevatorStopsSpanCheck`.

### CrossElementGeometricProximityCheck / CrossElementGraphProximityCheck

```rust
pub struct CrossElementGeometricProximityCheck {
    pub instance_id: String,
    pub distance: f64,
    pub set: CrossElementSet,
    pub floor_mode: GeometricFloorMode,
}

pub struct CrossElementGraphProximityCheck {
    pub instance_id: String,
    pub distance: u32,
    pub set: CrossElementSet,
}
```

See GitHub issue #376. The only checks comparing **different kinds** of special element (see the
`INVALID_CROSS_ELEMENT_GROUP` note in the check table above for the full multi-type / identity /
occurrence model). `CrossElementSet` is seven `bool` flags (`teleport`, `one_way`,
`vertical_passage`, `elevator_stop`, `split`, `start`, `finish`), one per element type; `set.enabled_count() < 1`
(no type selected) makes the check a silent no-op. A single selected type is a valid same-type scan
(two distinct elements of that type), which subsumes the per-type `*_group_*_proximity` checks.
`elevator_stop` flags an **individual stop** of an elevator, not the
whole elevator — the repair removes just that stop.

Both build the candidate list from `cross_element_occurrences(maze, set)` — one
`CrossElementOccurrence` per physical end / floor stop, each carrying its own `point`,
`level_index`, `nav_node`, and `xy`. The scan reuses `checks/proximity_scan_core.rs`
(`pairwise_geometric_scan` / `pairwise_graph_proximity_scan`) with occurrences as candidates and
`pair_excluded = own.element == other.element` (plus: a pair of two `ElevatorStop`s of the *same*
elevator is excluded — those stops are connected by design, mirroring
`ElevatorStopGroupGeometricProximityCheck`'s own same-elevator exclusion). Occurrence pairs found
under the threshold are aggregated by the canonical unordered `(CrossElement, CrossElement)` key,
keeping the minimum distance — one `groups` entry `(vec![a, b], 1)` per logical pair.

**`CrossElementGeometricProximityCheck`** (`check_type_id() == "cross_element_geometric_proximity"`)
— Euclidean distance between occurrence `xy` positions (`space::floor_aware_xy_distance`, the shared
core `floor_aware_distance` wraps), folded across floors per
`floor_mode` (shared `GeometricFloorMode`, default `SameFloorOnly`). A multi-floor vertical passage
contributes one occurrence per touched floor; each elevator stop is its own single-occurrence
element at that stop's floor; a one-way's two occurrences both carry its edge's own `edge_position`
as `xy` (see `CrossElementOccurrence`'s doc above). The minimum folded distance across occurrence
pairs is taken.

**`CrossElementGraphProximityCheck`** (`check_type_id() == "cross_element_graph_proximity"`) —
tile-hop distance via the shared bounded nav-graph distance map, one `NavNodeId` per occurrence.

Both fire `InvalidCrossElementGroupIssue::new_from_check(instance_id, groups, close_nodes)` with
`.with_detail(instance_id, "distance", distance.to_string())` — the configured threshold, not the
found distance. Repaired by `CrossElementGroupSelectStrategy` (see `repair.md`).

**`protect_route` (rule-level, GitHub issue #376 follow-up, default `true`)** — both checks drop a
pair whose *both* elements are route-protected before it is flagged, mirroring
`OneWayGroupGeometricProximityCheck`'s own "exclude only when both sides are on the route" rule. An
element is route-protected (`cross_element::cross_element_route_protected`) when it is `Start` /
`Finish` (they *are* the route's endpoints) or it owns an edge lying on the current start->finish
route (`graph::route_protection::is_edge_on_route` over `cross_element_edges`); a `Split` owns no
edge and is not an endpoint, so it is never route-protected. A pair with one protected and one free
element is still flagged — the repair strategy then spares the protected side and removes the free
one (see `repair.md`). The per-element check is precomputed once over the distinct elements of the
scan, so `pair_excluded` is a pair of set lookups rather than re-running the route test per pair.

**`CrossElementCellTypeCheck`** (`check_type_id() == "cross_element_cell_type"`, GitHub issue #824)
— flags every element of the selected kinds that sits on a forbidden tessellation cell type. The
element kinds come from the same seven `include_*` booleans (`CrossElementSet`) the proximity
checks use; the forbidden types are one bool param per cell type, `forbid_cell_type_<key>` (default off,
`FORBID_CELL_TYPE_PARAM_PREFIX`; keys from `space.md`, "Cell types"), each shown in the UI only while
the active tessellation provides that type (`EntityVisibility::CellType`). Each occurrence from `cross_element_occurrences` is looked up with
`cell_type_key_of(occurrence.point)`, so an element with several ends (teleport, vertical passage,
elevator stops, split nodes) is checked at every end and one offending end is enough to violate it.
No forbidden type switched on, or an empty element selection, is a silent no-op, and a
single-type tessellation fires only if its one type is listed. Fires one
`InvalidCrossElementIssue` per run, listing every `CrossElementCellViolation { element, node,
cell_type }`, with `.with_detail(instance_id, "cell_types", <forbidden keys joined by ", ">)`.
An unknown key is a config error, not a silent miss: `maze-runner`'s `validate_cell_type_params`
rejects it (naming the known keys) in `run_repair` / `run_check_only`, because the check factory
has no tessellation instance. Repaired by `CrossElementRemoveStrategy` (see `repair.md`).

### CrossElementGroupKind / InvalidCrossElementGroupIssue

```rust
#[derive(Debug, Clone, PartialEq)]
pub struct CrossElementGroupKind;

impl InvalidGroupIssueKind for CrossElementGroupKind {
    type Element = CrossElement;
    const KIND: IssueKind = INVALID_CROSS_ELEMENT_GROUP;
    // Placeholders — CrossElementGroupSelectStrategy runs multi_target_group_select_apply with its
    // own `fix_target` slot and never calls the single-slot group_select_apply path that reads
    // these (audit A fallback: reuse InvalidGroupIssue<K> rather than a parallel issue type).
    const NESTED_KIND: IssueKind = INVALID_TELEPORT;
    const NESTED_SLOT_ID: &'static str = "unused";
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct InvalidCrossElementGroupIssue {
    inner: InvalidGroupIssue<CrossElementGroupKind>,
    pub close_nodes: HashMap<Vec<CrossElement>, HashMap<CrossElement, Vec<NodeId>>>,
}
```

Unlike every other `InvalidGroupIssueKind` (which are plain `type X = InvalidGroupIssue<K>`
aliases), this one is a **wrapper struct**: it delegates `groups()` / `invalid_sources()` / `meta`
/ `merge` to the wrapped `InvalidGroupIssue<CrossElementGroupKind>` and adds `close_nodes`: the
per-element occurrence nodes actually within the proximity threshold (GitHub issue #376's
follow-up; see the `INVALID_CROSS_ELEMENT_GROUP` section above). `merge` unions `close_nodes` per
canonical group key. The repair strategy reads only `groups()` / `invalid_sources()`; `close_nodes`
feeds only the payload resolver's highlight narrowing.

`Element = CrossElement` (a logical multi-type identity), the only `InvalidGroupIssueKind` whose
element is an enum over element kinds rather than a single `EdgeId` / `NodeId` / `SplitTileNodes`.
`CrossElement` derives `Ord` / `Hash` purely for the canonical group key and the repair
reverse-index — not business semantics. `INVALID_CROSS_ELEMENT_GROUP` has no matching
single-element `INVALID_CROSS_ELEMENT` kind: it is only ever an aggregate pair condition.

## Zone scope (GitHub issue #1039)

A rule can be bound to zone scopes (`Rule::with_scopes`, `ScopeCells`, `quality_control/scope.rs`). `None` keeps the
old behaviour: the rule sees the whole map. `Some(scopes)` runs the rule once per scope, in order; `Some([])` runs it
never (it sees nothing). A scope is an id plus field cells `(LevelId, CellId)` (cells, not nodes: a split tile adds and
removes nodes while the cell stays), so the inner nodes are recomputed from the field on every run. Scopes with the same
id are one scope, the first wins. Scopes are independent and may overlap; agreement between them comes from the stage's
own fixpoint, no logic of its own.

**Scope mask (`graph::ScopeMask`, `Graph::build_scope_mask`, `Maze::with_scope`).** Nodes fall in three classes:
*inner* (on a scope cell, split nodes included), *boundary* (outside, but the far end of a visible edge) and
invisible. An edge is visible when at least one end is inner. While a mask is raised, the enumerating accessors
(`nodes`, `node_count`, `edges`, `outgoing_neighbors`, `incoming_neighbors`, `outgoing_edges`, `edge_between`) show only
inner nodes and visible edges. Lookup by id (`edge`) and every mutator ignore it (a mutator under a mask is a bug and
asserts). A boundary node is a leaf: an inner node has its boundary neighbours, the boundary node has none, so no
traversal (reachability, SCC, cycles, regions, distances) passes through it, while a link leaving the scope is still seen.
`Graph::boundary_nodes()` lists them, `Graph::is_inner(node)` is `true` for everything without a mask.

- The mask lives in the `Graph` (interior mutability, not part of its data: a clone starts without one) and is raised
  only around reads: the checks and `strategy.apply`. `apply_commands` runs outside it on the full graph. Raising it does
  not change `Graph::version()`.
- `Graph::cache_key() = (version, mask id)`; `MazeAnalysis` caches (nav graph, regions, reachability, route) key on it,
  so a result computed under one scope is never served to another scope or to the full graph.
- Density and ratio checks normalise per field cell with `Maze::scoped_cell_count()` (the scope's distinct cells; the
  whole field without a mask). Candidate pools a strategy draws from the field instead of the graph filter with
  `Maze::in_scope_cell`.
- **Landmarks lie on the whole maze.** `MazeAnalysis::route_info`, `region_classes`, `distance_from_start/finish` and
  `reachable_from_start/to_finish` lift the mask for their computation (`Graph::unscoped`), so a start or finish outside
  the zone still gives distances and a route. The whole maze's nav graph has its own cache slot, so lifting the mask does
  not evict the scoped one. A check that reads distances while walking loops of the scoped nav graph takes them re-keyed
  (`distance_from_start_in`, `distance_from_finish_in`): a junction of the scoped nav graph is one of the whole maze's too,
  because every edge of an inner node is visible. `WaypointDistances` builds its nav graph unscoped for the same reason.
- `scc_count` stays scopable: it counts the components of the subgraph the scope sees.
- `Maze::scoped_split_cells()` and `Maze::scoped_node_ids()` are the field listings cut to the scope; checks and
  strategies never enumerate split cells or nodes from the field directly.
- `Maze::draft()` drops the mask: a draft is a full copy for what-if mutation. Strategies must not rely on a mask
  surviving into a draft; they only apply commands to it.

**Per-scope run.** `Rule::check_and_repair_typed` loops over the scopes, each inside an event scope `"scope <id>"`.
One round per scope: checks under the mask, strategy under the mask, commands applied outside it with the anchor rule
(`apply_commands_scoped`, `Specs/repair.md`). Every issue found is stamped with its scope id (`IssueMeta::scope`), the
report path carries it to `IssueDto.scope_id`. Outcome folding: no issue anywhere is `NoIssue`; issues but no strategy
is `NoStrategy`; otherwise `Repaired`, with a result of `Failed` only when every dispatched scope failed, so one scope
that could still repair keeps the rule off the stage's blacklist. The QC deadline is checked between scopes.

**Audit of checks and strategies.**

| Class | Meaning | Members |
|---|---|---|
| (a) | works through the mask alone | graph-walking checks: loops, dead ends, teleports, one-ways, split tiles and nodes (enumerated with `Maze::scoped_split_cells`, which cuts `field.split_cells()` to the scope), elevators, vertical passages, proximity |
| (b) | needs `scoped_cell_count` | the 16 density and ratio checks (`max_dead_end_density`, `max_elevator_density`, `max_loop_density`, `max_one_way_ratio`, `max_region_ratio`, `max_split_density`, `max_teleport_density`, `max_vertical_passage_ratio`, `min_elevator_density`, `min_elevator_stops_per_area_density`, `min_loop_density`, `min_one_way_ratio`, `min_region_ratio`, `min_teleport_ratio`, `min_vertical_passage_ratio`, `split_density`) |
| (c) | about the whole maze, a scope cannot narrow it | `missing_endpoints`, `unreachable_finish` and the region checks (`min_region_count`, `min_region_size`, `min_region_ratio`, `max_region_size`, `max_region_ratio`: regions are classified relative to the route). Listed in `ZONE_SCOPE_UNSUPPORTED` (`maze-wasm/src/checks_catalog.rs`), sent to the web as `CheckDescriptor.zone_scope_unsupported`; the UI disables the zone button of a rule holding one. Each is alone in its issue kind, so no rule mixes them with scopable checks |
| (d) | the start or the finish is a landmark | `loop_distance_from_start/finish`, `teleport_waypoint_distance`, `one_way_waypoint_distance`, `split_distance_from_waypoint`, and `protect_route`: the scope filters the candidates, the distances and the route come from the whole maze (below) |

Strategies: the anchor guard in `apply_commands_scoped` is the safety net for all of them. `missing_teleports`,
`missing_loops_teleport` and `add_elevator` draw entry candidates from the field and filter them with `is_inner`;
`add_vertical_passage`, `missing_loops_random`, `missing_loops_vertical` and `missing_one_ways_shared` use
`Maze::scoped_node_ids`. Other candidate pools (neighbours by geometry, the exit of `dead_end_to_teleport`, which may lie
outside because its source is inner) are not audited one by one; a strategy that proposes commands outside its scope is
declined by the guard and ends in `Failed`. Follow-up ticket.

**Known limits.** Two rules (or scopes) that undo each other end by the repair iteration limit with the remaining
issues kept, as for any two rules; a repeated-state detector is a follow-up.

## WASM Interface

The WASM layer exposes check metadata and accepts check configuration from the frontend.

### IssueDto

Serialized to JSON in `MazeSnapshot.issues` (`build_analytics_snapshot`, `maze-wasm/src/analytics.rs`) for every `Issue` the QC pass (or `issues_override`) produced:

```rust
struct IssueDto {
    kind: String,                                       // IssueKind::as_str()
    payload: IssuePayloadDto,                            // tagged payload, see below
    source_checks: Vec<String>,                          // Issue::source_checks() — opaque composite instance ids
    source_check_types: HashMap<String, String>,         // source_checks entry -> check type id
    details: HashMap<String, HashMap<String, String>>,   // Issue::details()
    scope_id: Option<String>,                            // zone scope the issue was found in (GitHub issue #1039); absent for a rule without a scope
}

#[serde(tag = "kind", rename_all = "snake_case")]
enum IssuePayloadDto {
    None,
    InvalidLoop { edges: HashMap<String, Vec<Vec<[u32; 2]>>> }, // invalid_loop only, keyed by source check instance id
    RegionNeedsExpansion { nodes: HashMap<String, Vec<Vec<u32>>> }, // region_needs_expansion only, keyed by source check instance id
    RegionNeedsShrink { nodes: HashMap<String, Vec<Vec<u32>>> }, // region_needs_shrink only, keyed by source check instance id
    InvalidVerticalPassage { groups: HashMap<String, Vec<IssueEdgeGroupPayload>> }, // invalid_vertical_passage only, keyed by source check instance id — see quality-feature.md's "Issue rendering" section for its region-square (not edge-line) highlight treatment
    InvalidElevatorStop { nodes: HashMap<String, Vec<IssueRegionPayload>> }, // invalid_elevator_stop and invalid_elevator_stop_group, keyed by source check instance id — see GitHub issue #399
}
```

`payload` is a discriminated union tagged via `#[serde(tag = "kind")]`, serialized through `serde_wasm_bindgen::Serializer::json_compatible()` into a real TS discriminated union — the web side narrows on `payload.kind` (`"none" | "invalid_loop" | "region_needs_expansion" | "region_needs_shrink"`) to know which field (`edges`/`nodes`) is present, instead of reading two parallel always-mostly-empty maps. `IssueDto.kind` remains the source of truth for UI filtering/labels; `payload.kind` is purely a narrowing discriminant. `payload.kind`'s variant tags mirror `IssueKind::as_str()`'s wire strings by construction — `build_analytics_snapshot` (`maze-wasm/src/analytics.rs`) asserts (debug-only) that they never diverge.

`source_checks` and `details` are the serialized form of `Issue`'s same-named accessors (see
"Issue" above) — the web UI uses them to render one bubble per contributing check, each with a
check-specific label built from that check's own `details` entry (see `quality-feature.md`).
`details` values are raw (numbers as strings, etc.) — the UI owns all wording.

`source_checks` entries are opaque per-**instance** composite ids (`{rule_id}:{local_id}`), not
check type ids — two active instances of the same type (e.g. two `min_region_count`s, see GitHub
issue #60) need distinct entries here. The web UI's per-check-type label lookup (`DETAIL_LABELS`
in `issueRegistry.ts`) keys off the check's **type**, not its instance, so `source_check_types`
maps each `source_checks` entry back to its type id. Built in `build_analytics_snapshot`
(`maze-wasm/src/analytics.rs`) from the same composite-id-to-type-id map `runner.rs` already
builds while constructing the active checks for this pass — invariant: exactly one
`source_check_types` entry per distinct id appearing anywhere in any issue's `source_checks` for
this snapshot, no extras.

`IssuePayloadDto::InvalidLoop.edges` is keyed by source check instance id, not one flat list — a
merged `invalid_loop` issue may carry cycles from several checks at once (e.g. two `loop_length`
instances, one `Lt` and one `Gt`), and each is attributed to its
own check's entry so the UI can highlight only the cycles relevant to the bubble being hovered,
not every contributing check's cycles combined. Built by looking up each invalid cycle's
canonical key (`canonical_cycle_key`) in `InvalidLoopIssue.invalid_sources` to find which
check(s) flagged it — the same attribution map `merge_invalid_loops` (`repair.md`'s "Pipeline"
section) already maintains across merges. `payload` is only `InvalidLoop` when the issue is
`invalid_loop` and at least one check flagged a cycle — otherwise it's `None`.

`IssuePayloadDto::RegionNeedsExpansion.nodes` mirrors `InvalidLoop.edges`'s role for
`region_needs_expansion` issues (currently produced by `MinRegionSizeCheck`/`MinRegionRatioCheck`)
— keyed by source check instance id for the same reason, so hovering one check's bubble
highlights only the regions that check flagged. Each inner `Vec<u32>` is one flagged region's
member maze node ids (not edges — the web client derives the region's perimeter and fill
client-side from this node set, the same way it derives preset boundary walls from a cell set;
see `IssueHighlightOverlay.ts`/`issueHighlightSelectors.ts`). Built from
`RegionNeedsExpansionIssue.invalid` (indices into
`maze.analysis.scc(&maze.graph).components`) and `invalid_sources` (keyed by component index, no
remap needed within one QC pass — see `RegionNeedsExpansionIssue`'s doc comment above).
`payload` is only `RegionNeedsExpansion` when the issue is `region_needs_expansion` and at least
one check flagged a region — otherwise it's `None`.

`IssuePayloadDto::RegionNeedsShrink.nodes` mirrors `RegionNeedsExpansion.nodes`'s shape and build
logic exactly, for `region_needs_shrink` issues (currently produced by
`MaxRegionSizeCheck`/`MaxRegionRatioCheck`) — built from `RegionNeedsShrinkIssue.invalid`/
`invalid_sources` the same way. `payload` is only `RegionNeedsShrink` when the issue is
`region_needs_shrink` and at least one check flagged a region — otherwise it's `None`.

`IssuePayloadDto::InvalidElevatorStop.nodes` reuses `IssueRegionPayload`'s single-node "region"
shape (same struct `RegionNeedsExpansion`/`RegionNeedsShrink` use) for `invalid_elevator_stop` and
`invalid_elevator_stop_group` issues (see GitHub issue #399) — keyed by source check instance id
for the same per-check attribution reason as the other payload kinds. Each entry wraps one flagged
stop as a one-node region (`region: [node_id]`) so it highlights independently, the same
region-square treatment `IssueHighlightOverlay.ts` already gives `RegionNeedsExpansion`/
`RegionNeedsShrink` — a group's stops are emitted as separate single-node entries, not one merged
multi-node region, since stops in a group aren't necessarily spatially adjacent. Built by
`resolve_invalid_elevator_stop_payload`/`resolve_elevator_stop_group_map`
(`maze-core/src/quality_control/issue_payload.rs`) from `InvalidElevatorStopIssue::invalid`/
`InvalidElevatorStopGroupIssue::groups` and their respective `invalid_sources` maps.

`IssuePayloadDto::InvalidCrossElement.elements` (GitHub issue #824) is
`HashMap<String, Vec<CrossElementPayloadEntry>>` — keyed by source check instance id, one
`CrossElementPayloadEntry` per flagged element (same entry shape as below), narrowed to the
offending occurrence nodes. Built by `resolve_cross_element_payload` from
`InvalidCrossElementIssue.violations` / `invalid_sources`. The web highlights those cells as
region squares through the same `invalidCrossElementGroup` highlight target.

`IssuePayloadDto::InvalidCrossElementGroup.groups` (GitHub issue #376) is
`HashMap<String, Vec<Vec<CrossElementPayloadEntry>>>` — keyed by source check instance id, one
inner `Vec<CrossElementPayloadEntry>` per flagged pair (length 2), one `CrossElementPayloadEntry`
per pair member. Each entry is a typed, pre-classified element: `kind` (`"teleport"` / `"one_way"`
/ `"vertical_passage"` / `"elevator_stop"` / `"split"` / `"start"` / `"finish"`), `edges` (underlying
graph edges, resolved live from the post-repair `Graph`; empty for `elevator_stop`), `nodes` (for
`elevator_stop`, the flagged stop cell only), `tile` (split only),
`removable` (`false` for `start` / `finish`), `preset_locked` (per element — for a `start` /
`finish` element it is `true` when a `preset_start` / `preset_finish` marker pins that exact node,
carried on `PresetState.preset_start` / `.preset_finish`; `false` for a generator-chosen
waypoint). Built by
`resolve_cross_element_group_payload` (`issue_payload/resolvers.rs`) from
`InvalidCrossElementGroupIssue.groups()` / `invalid_sources()` / `close_nodes`, re-resolving every
element's current graph state rather than trusting the `CrossElement`'s cached form. Each entry's
geometry is narrowed to just the occurrence(s) `close_nodes` recorded as within the threshold
(GitHub issue #376's follow-up): a two-ended teleport or vertical passage near the other element
by one end reports only that end's node (both its ends run between the same node pair, so the
narrowed entry drops the edge and carries the close node instead). The web renderer
(`IssuesBlock.tsx`) and the debug-view highlight
(`algorithmRegistry.ts` `issueHighlightTarget`) both highlight every member's (already narrowed)
cells as region squares, one flat deduplicated group.

On the binary QC event tape (`event_encode.rs`/`qcCustom.ts`, see `event_log.md`), `IssuePayload`
variants are hand-written wire tags on both sides (`write_issue_payload` writes; `readIssuePayload`
reads) rather than `Schema`-generated — `InvalidElevatorStop` is tag `11`, `InvalidCrossElementGroup`
is tag `14`, `InvalidDeadEnd` is tag `15`, `IndeterminateDistance` is tag `16`,
`InvalidCrossElement` is tag `17`, `ViolatedNodeShapeLimits` is tag `18`. `codegen`'s
`issue_payload_check` module (`codegen/src/issue_payload_check.rs`) text-scans both functions' tag
literals and fails `--check`/plain runs on any mismatch, since a tag added to one side and
forgotten on the other only surfaces as a runtime "unknown tag" crash otherwise.

### CheckDescriptor

Serialized to JSON by `available_checks()`:

```rust
struct CheckDescriptor {
    id: &'static str,
    label: &'static str,
    description: &'static str,
    issue_kinds: Vec<&'static str>,
    params: Vec<ParamDescriptor>,
    visibility: Option<EntityVisibility>,
    // Empty = always available. Tessellation conditions under which the check is offered
    // (GitHub issue #1008): a failing check stays listed but disabled, with a tooltip naming the
    // reason. A pure UI hint; see `quality-feature.md`'s "Check availability" section.
    requires: Vec<TessellationRequirement>,
}
```

Every configured check descriptor may be instantiated multiple times. The store, UI, WASM and
core do not impose a per-type instance limit; each instance keeps its own parameters and local id.

### ParamDescriptor

```rust
struct ParamDescriptor {
    id: &'static str,
    label: &'static str,
    kind: ParamKindDto,
    // `None` = always visible. A pure UI hint (GitHub issue #349) — core/wasm never branch on
    // this; the web client resolves it against live maze state. See `quality-feature.md`'s
    // "Conditional entity visibility" section for the full mechanism and `EntityVisibility`'s own
    // variants.
    visibility: Option<EntityVisibility>,
}

#[serde(tag = "type", rename_all = "snake_case")]
enum ParamKindDto {
    Float    { default: f64, min: f64, max: f64 },
    Integer  { default: i64, min: i64, max: i64 },
    Bool     { default: bool },
    Enum     { options: Vec<&'static str>, default: &'static str },
    Interval { default_min: f64, default_max: f64, min: f64, max: f64 },
    // A split-pattern list (GitHub issue #247) — signals the web UI to render the shared
    // pattern-list dialog (`SplitPatternListEditor`) instead of a plain input. Wire value is a
    // JSON-serialized `Vec<SplitPatternDto>` string carried in the check's own `params` map, same
    // shape `SplitGenerationConfigDto.patterns` uses (parsed by `parse_split_patterns_param`).
    // `with_weights` is always `false` for the one param currently using this kind
    // (`SplitCountCheck`/`SplitDensityCheck`'s own `patterns` filter, a plain membership list, no
    // weights) — `AddSplitStrategy`'s own pattern-selection pool uses `SplitGenerationConfig`
    // below instead, not this variant, since it needs a mode switch and node-count field this
    // shape doesn't carry.
    PatternList { with_weights: bool },
    // A full split-generation config — pattern mode toggle, `max_split_nodes` (unconstrained
    // mode), and a weighted pattern list (pattern mode) — bundled behind one settings button that
    // opens the same dialog (`SplitGenerationSettingsBody`) generation's own split settings use.
    // Wire value is a JSON-serialized `SplitGenerationConfigDto` string, same shape
    // `GenerateConfig.split_generation` uses (parsed by `parse_split_config_param`); see
    // `repair.md`'s `AddSplitStrategy` section, the one param currently using this kind.
    SplitGenerationConfig,
}
```

### GenerateConfig — check fields

```rust
pub struct GenerateConfig {
    pub stages: Vec<StageConfig>, // named, ordered rule groups — see below and GitHub issue #65
    // ...
}
```

Checks exist only inside a stage's `rules` — there is no separate flat check list or global param
dict (removed as part of GitHub issue #60; see `quality-feature.md`'s store-side model for the
matching web-side shape). The runner matches each check instance by its `type_id` string
(`match type_id.as_str()`), not by `IssueKind`. Unknown `type_id` values return an error. Unknown
param keys are silently ignored; missing params fall back to the check's default constant.

### StageConfig

```rust
#[derive(Deserialize)]
pub struct StageConfig {
    pub id: String,               // opaque stage id, unique across every stage in the config
    pub name: String,              // user-facing name, e.g. "Stage 1"
    pub rules: Vec<QcRuleConfig>,  // this stage's own rules
}
```

A named, ordered group of rules — `QualityControlEngine` (`maze-core`, via its owned `Stage`s)
dispatches one stage at a time, in `stages` array order, only rules belonging to the current
stage, until it has no more active issues, then moves to the next stage. See `repair.md`'s "Rule,
Stage, and the unified QualityControlEngine" section for the full dispatch semantics and the
shared `RepairLimits` budget across stages. `maze-wasm/src/runner.rs::build_qc_and_repair`
rejects a config where a rule with a `strategy` doesn't appear in any stage's `rules`
(`"rule {id} not assigned to any stage"`), a duplicate `stage.id` across the config
(`"duplicate stage id: {id}"`), or a duplicate rule `id` across stages
(`"duplicate rule id: {id}"`).

### QcRuleConfig

```rust
#[derive(Deserialize)]
pub struct CheckInstanceConfig {
    pub local_id: String,                  // unique only within this rule's `checks`, not globally
    pub type_id: String,                   // check type id — available_checks()'s CheckDescriptor.id
    pub params: HashMap<String, String>,   // this instance's own param overrides
}

#[derive(Deserialize)]
pub struct QcRuleConfig {
    pub id: String,                        // opaque rule id, assigned by the web client
    pub checks: Vec<CheckInstanceConfig>,  // check instances, must share one IssueKind
    pub strategy: Option<StrategyConfig>,  // None = "no_fix"
    pub zone_scopes: Option<Vec<ZoneScopeDto>>, // GitHub issue #1039, see "Zone scope"
}

pub struct ZoneScopeDto {
    pub id: String,                        // "zone:<id>" (zone, or one zone of an iteration group) or "group:<id>" (union)
    pub cells: Vec<[i32; 3]>,              // [floor, x, y]; cells outside the field or without a node are skipped
}
```

`zone_scopes` is `#[serde(default)]`: `None` (absent) is the whole map, `Some([])` a rule that sees nothing. A scope
left with no cell stays in the list and the rule skips it. `maze_runner::runner::bind_zone_scopes` resolves the wire
cells against the built field and binds them to the rules by id, right after `build_qc_and_repair`.

One user-defined QC rule: a non-empty set of active check **instances** producing the same
`IssueKind`, sharing one repair strategy (or none — `strategy: None`, the rule's issues still
merge for attribution but no `RepairStrategy` is dispatched). Two instances of the same
`type_id` in the same rule (or in different rules) is a normal, fully supported case — see
GitHub issue #60 — not deduplicated anywhere in this pipeline; each `Rule` runs every one of its
own instances independently and completely. `local_id` only needs to be unique within its own
rule's `checks` array — `maze-wasm/src/runner.rs::build_qc_and_repair` rejects a config with a
duplicate `local_id` inside one rule (`"rule {id} has duplicate local_id: {local_id}"`), as a
defense against malformed/hand-edited configs; the web store's own monotonic per-rule counter
already guarantees this never happens via normal UI flow. See `repair.md`'s "Rule, Stage, and the
unified QualityControlEngine" section for how a `QcRuleConfig` is validated and turned into core's
`Rule`.

`GenerateConfig::default()` ships the scenario stage first (`{ id: "scenario_stage", name: "Scenario", rules: [], scenario: true }`) and after it a default stage (`{ id: "stage_1", name: "Stage 1" }`) with one rule: `{ id: "default_unreachable_finish", checks: [{ local_id: "unreachable_finish", type_id: "unreachable_finish", params: {} }], strategy: None }`. The waypoint validation runs after the scenario stage so it sees the placed start and finish. There is no default `missing_endpoints` rule: start and finish are placed by the scenario stage (GitHub issue #1164).

### Available checks

Every `*_density`/`*_ratio` param below (density/ratio checks measured as "per 100 field cells") is `Float`, not `Integer` — the underlying comparison uses the exact fractional value (e.g. `min_density: 30.5`) rather than rounding to a whole percentage first. This is separate from the UI's Integer-kind rounding behavior (see the note on `ParamFields` number inputs), which does not apply to these Float-typed params.

| ID | Issue kind | Params | Default selected |
|----|------------|--------|-----------------|
| `missing_endpoints` | `missing_endpoints` | — | yes |
| `unreachable_finish` | `unreachable_finish` | — | yes |
| `min_loops_count` | `missing_loops` | `min_loops: Integer(default=1, min=1, max=1_000_000)` | no |
| `min_loop_density` | `missing_loops` | `min_density: Float(default=30.0, min=0.0, max=100.0)`, `avg_loop_length_estimate: Integer(default=10, min=1, max=100_000)` | no |
| `loop_length` | `invalid_loop` | `length: Integer(default=10, min=1, max=100_000)`, `comparison: Enum(options=[lt,gt,le,ge,eq], default=lt)` | no |
| `external_escape_diversity` | `invalid_loop` | `min_distinct_exits: Integer(default=3, min=0, max=1_000)` | no |
| `loop_distance_from_start` | `invalid_loop` | `min_distance_from_start: Integer(default=0, min=0, max=100_000)` | no |
| `loop_distance_from_finish` | `invalid_loop` | `min_distance_from_finish: Integer(default=0, min=0, max=100_000)` | no |
| `max_loop_density` | `invalid_loop_group` | `max_density: Float(default=30.0, min=0.0, max=100.0)` | no |
| `max_loops_count` | `invalid_loop_group` | `max_loops_count: Integer(default=20, min=0, max=100_000)` | no |
| `scc_count` | `excessive_scc_count` | `max_scc_count: Integer(default=1, min=1, max=1_000_000)` | no |
| `min_region_size` | `region_needs_expansion` | `min_region_size: Integer(default=20, min=1, max=1_000_000)`, `region_class: Enum(options=[all,path,alternative,unreachable,trap], default=all)` | no |
| `min_region_ratio` | `region_needs_expansion` | `min_region_ratio: Float(default=25.0, min=0.0, max=100.0)`, `region_class: Enum(options=[all,path,alternative,unreachable,trap], default=all)` | no |
| `max_region_size` | `region_needs_shrink` | `max_region_size: Integer(default=1_000_000, min=1, max=1_000_000)`, `region_class: Enum(options=[all,path,alternative,unreachable,trap], default=all)` | no |
| `max_region_ratio` | `region_needs_shrink` | `max_region_ratio: Float(default=75.0, min=0.0, max=100.0)`, `region_class: Enum(options=[all,path,alternative,unreachable,trap], default=all)` | no |
| `min_region_count` | `missing_regions` | `region_class: Enum(options=[path,alternative,unreachable,trap], default=trap)`, `count: Integer(default=1, min=0, max=1_000_000)` | no |
| `teleport_duplicates_connection` | `invalid_teleport` | — (rule-level `protect_route`, see "Rule-level parameters" above) | no |
| `teleport_waypoint_distance` | `invalid_teleport` | `distance: Integer(default=0, min=0, max=100_000)`, `comparison: Enum(options=[lt,gt,le,ge,eq], default=lt)`, `waypoint: Enum(options=[start,finish,any], default=any)`, `edge: Enum(options=[entry_only,entry_or_exit], default=entry_or_exit)` (rule-level `protect_route`) | no |
| `teleport_geometric_length` | `invalid_teleport` | `length: Float(default=0.0, min=0.0, max=1_000_000.0)`, `comparison: Enum(options=[lt,gt,le,ge,eq], default=lt)`, `floor_mode: Enum(options=[ignore,as_coordinate,same_floor_only], default=same_floor_only)` (rule-level `protect_route`) | no |
| `teleport_graph_distance` | `invalid_teleport` | `distance: Integer(default=0, min=0, max=100_000)`, `comparison: Enum(options=[lt,gt,le,ge,eq], default=lt)` (rule-level `protect_route`) | no |
| `teleport_super_hub_avoidance` | `invalid_teleport` | `max_connections: Integer(default=1_000, min=0, max=1_000_000)`, `edge_hub: Enum(options=[entry,exit,entry_or_exit], default=entry_or_exit)` (rule-level `protect_route`) | no |
| `teleport_split_intersection` | `invalid_teleport` | `edge_split: Enum(options=[entry,exit,entry_or_exit], default=entry_or_exit)` (rule-level `protect_route`) | no |
| `teleport_group_proximity` | `teleport_group_proximity` | `distance: Float(default=0.0, min=0.0, max=100_000.0)`, `own_edge: Enum(options=[entry,exit,entry_or_exit], default=entry_or_exit)`, `other_edge: Enum(options=[entry,exit,entry_or_exit], default=entry_or_exit)` (rule-level `protect_route`) | no |
| `min_teleport_count` | `missing_teleports` | `min_teleports: Integer(default=1, min=1, max=1_000_000)` | no |
| `min_teleport_ratio` | `missing_teleports` | `min_teleport_ratio: Float(default=10.0, min=0.0, max=100.0)` | no |
| `one_way_waypoint_distance` | `invalid_one_way` | `distance: Integer(default=0, min=0, max=100_000)`, `comparison: Enum(options=[lt,gt,le,ge,eq], default=lt)`, `waypoint: Enum(options=[start,finish,any], default=any)` (rule-level `protect_route`) | yes |
| `min_one_way_count` | `missing_one_ways` | `min_one_ways: Integer(default=1, min=1, max=1_000_000)` | no |
| `min_one_way_ratio` | `missing_one_ways` | `min_ratio: Float(default=10.0, min=0.0, max=100.0)` | no |
| `one_way_group_geometric_proximity` | `invalid_one_way_group` | `distance: Float(default=0.0, min=0.0, max=100_000.0)`, `floor_mode: Enum(options=[ignore,as_coordinate,same_floor_only], default=same_floor_only)` (rule-level `protect_route`) | yes |
| `one_way_group_graph_proximity` | `invalid_one_way_group` | `distance: Float(default=0.0, min=0.0, max=100_000.0)` (rule-level `protect_route`) | yes |
| `one_way_group_super_hub` | `invalid_one_way_group` | `max_connections: Integer(default=1_000, min=0, max=1_000_000)` | no |
| `max_one_way_count` | `invalid_one_way_group` | `max_one_ways: Integer(default=1_000, min=0, max=1_000_000)` | no |
| `max_one_way_ratio` | `invalid_one_way_group` | `max_ratio: Float(default=100.0, min=0.0, max=100.0)` | no |
| `split_distance_from_waypoint` | `invalid_split_tile` | `distance: Integer(default=0, min=0, max=100_000)`, `comparison: Enum(options=[lt,gt,le,ge,eq], default=lt)`, `waypoint: Enum(options=[start,finish,any], default=any)` | no |
| `split_pattern_shape` | `invalid_split_tile` | `patterns: PatternList(with_weights=false)` (own param, not rule-level `split_patterns`) | no |
| `max_split_count` | `invalid_split_tile_group` | `max_split_count: Integer(default=20, min=0, max=1_000_000)` | no |
| `max_split_density` | `invalid_split_tile_group` | `max_split_density: Float(default=30.0, min=0.0, max=100.0)` | no |
| `max_dead_end_count` | `invalid_dead_end_group` | `max_dead_end_count: Integer(default=20, min=0, max=1_000_000)` | no |
| `max_dead_end_density` | `invalid_dead_end_group` | `max_dead_end_density: Float(default=30.0, min=0.0, max=100.0)` | no |
| `node_shape_limits` | `violated_node_shape_limits` | `limits: NodeShapeLimits(default={})` | no |
| `split_group_geometric_proximity` | `invalid_split_tile_group` | `split_group_geometric_proximity_distance: Float(default=0.0, min=0.0, max=100_000.0)`, `floor_mode: Enum(options=[ignore,as_coordinate,same_floor_only], default=same_floor_only)` | no |
| `split_group_graph_proximity` | `invalid_split_tile_group` | `split_group_graph_proximity_distance: Float(default=0.0, min=0.0, max=100_000.0)` | no |
| `split_count` | `missing_split_tiles` | `split_count: Integer(default=1, min=0, max=1_000_000)`, `patterns: PatternList(with_weights=false)` | no |
| `split_density` | `missing_split_tiles` | `split_density: Float(default=10.0, min=0.0, max=100.0)`, `patterns: PatternList(with_weights=false)` | no |
| `split_node_connection_count` | `invalid_split_node` | `count: Integer(default=2, min=0, max=1_000_000)`, `comparison: Enum(options=[lt,gt,le,ge,eq], default=lt)`, `direction: Enum(options=[incoming,outgoing,bidirectional,any], default=any)` | no |
| `split_node_connection_per_neighbor` | `invalid_split_node_connection_group` | `max: Integer(default=1, min=0, max=1_000_000)` | no |
| `split_node_connection_per_face` | `invalid_split_node_connection_group` | `max: Integer(default=1, min=0, max=1_000_000)` | no |
| `max_split_tile_node_count` | `invalid_split_node_group` | `max: Integer(default=3, min=0, max=1_000_000)` | no |
| `min_vertical_passage_count` | `missing_vertical_passages` | `min_vertical_passages: Integer(default=1, min=1, max=1_000_000)` | no |
| `min_vertical_passage_ratio` | `missing_vertical_passages` | `min_vertical_passage_ratio: Float(default=10.0, min=0.0, max=100.0)` | no |
| `max_vertical_passage_count` | `invalid_vertical_passage_group` | `max_vertical_passages: Integer(default=1_000, min=0, max=1_000_000)`, `passage_type: Enum(options=[any,two_way,one_way,one_way_down,one_way_up], default=any)` | no |
| `max_vertical_passage_ratio` | `invalid_vertical_passage_group` | `max_ratio: Float(default=100.0, min=0.0, max=100.0)`, `passage_type: Enum(options=[any,two_way,one_way,one_way_down,one_way_up], default=any)` | no |
| `vertical_passage_group_geometric_proximity` | `invalid_vertical_passage_group` | `distance: Float(default=0.0, min=0.0, max=100_000.0)`, `passage_type: Enum(options=[any,two_way,one_way,one_way_down,one_way_up], default=any)`, `same_type_only: Bool(default=false)`, `count_incoming: Bool(default=true)`, `floor_mode: Enum(options=[ignore,as_coordinate,same_floor_only], default=same_floor_only)` | no |
| `vertical_passage_group_graph_proximity` | `invalid_vertical_passage_group` | `distance: Integer(default=0, min=0, max=100_000)`, `passage_type: Enum(options=[any,two_way,one_way,one_way_down,one_way_up], default=any)`, `same_type_only: Bool(default=false)`, `count_incoming: Bool(default=true)` | no |
| `elevator_stop_count` | `invalid_elevator` | `count: Integer(default=2, min=0, max=100_000)`, `comparison: Enum(options=[lt,gt,le,ge,eq], default=lt)` | no |
| `elevator_span` | `invalid_elevator` | `span: Integer(default=10, min=0, max=100_000)`, `comparison: Enum(options=[lt,gt,le,ge,eq], default=lt)` | no |
| `elevator_stop_group_geometric_proximity` | `invalid_elevator_stop_group` | `distance: Float(default=0.0, min=0.0, max=100_000.0)`, `floor_mode: Enum(options=[ignore,as_coordinate,same_floor_only], default=same_floor_only)` | no |
| `elevator_stop_group_graph_proximity` | `invalid_elevator_stop_group` | `distance: Integer(default=0, min=0, max=100_000)` | no |
| `cross_element_cell_type` | `invalid_cross_element` | `include_teleport: Bool(default=true)`, `include_one_way: Bool(default=true)`, `include_vertical_passage: Bool(default=true)`, `include_elevator_stop: Bool(default=true)`, `include_split: Bool(default=true)`, `include_start: Bool(default=false)`, `include_finish: Bool(default=false)`, `forbid_cell_type_<key>: Bool(default=false)` for `triangle` / `square` / `hexagon` / `octagon` / `dodecagon` | no |
| `cross_element_geometric_proximity` | `invalid_cross_element_group` | `include_teleport: Bool(default=true)`, `include_one_way: Bool(default=true)`, `include_vertical_passage: Bool(default=true)`, `include_elevator_stop: Bool(default=true)`, `include_split: Bool(default=true)`, `include_start: Bool(default=false)`, `include_finish: Bool(default=false)`, `distance: Float(default=1.0, min=0.0, max=1_000_000.0)`, `floor_mode: Enum(options=[ignore,as_coordinate,same_floor_only], default=same_floor_only)` (rule-level `protect_route`) | yes |
| `cross_element_graph_proximity` | `invalid_cross_element_group` | `include_teleport: Bool(default=true)`, `include_one_way: Bool(default=true)`, `include_vertical_passage: Bool(default=true)`, `include_elevator_stop: Bool(default=true)`, `include_split: Bool(default=true)`, `include_start: Bool(default=false)`, `include_finish: Bool(default=false)`, `distance: Integer(default=1, min=0, max=100_000)` (rule-level `protect_route`) | yes |

### `INVALID_CROSS_ELEMENT_GROUP` — multi-type element proximity (GitHub issue #376)

`cross_element_geometric_proximity` / `cross_element_graph_proximity` are the only checks that
compare **different kinds** of special element against each other. The user picks a set of
element types via the seven `include_*` booleans plus one `distance` threshold; the check flags
any pair of elements drawn from that set — **including a same-type pair** when that type is
selected — that sit closer than the threshold. It is not "strictly cross-type": the semantics are
a complete graph over the selected types.

A single selected type is a valid configuration — it flags two distinct elements of that one type
that sit too close (`pair_excluded` only ever removes an element paired *with itself*, never a
whole type against itself). In that mode these two checks do exactly what the per-type
`one_way_group_*_proximity` / `split_group_*_proximity` / `elevator_stop_group_*_proximity` checks
do (modulo the occurrence-model metric note below), so a rule needing only one type does not have
to reach for the per-type check.

Element types: `teleport`, `one_way`, `vertical_passage`, `elevator_stop`, `split`, `start`,
`finish`. The `include_vertical_passage` and `include_elevator_stop` toggles (like `floor_mode`)
carry `MultiFloorOnly` visibility — both element types only exist on a multi-floor maze, so the
web UI hides those two toggles with 1 floor. `elevator_stop` is a single stop of an elevator, not the whole elevator — a stop flagged
too close to something is repaired by removing just that stop, leaving the rest of the elevator
intact; two stops of the *same* elevator are never a pair (connected by design).
`start` / `finish` are element types (so "start no closer than N from finish" is expressible), but
repair can never remove them — a group whose every member is unremovable makes the repair strategy
`Failed` and the issue survives (see `CrossElementGroupSelectStrategy` in `repair.md`).

Zero selected types, or fewer than two elements on the field, makes the check a silent no-op — it
is still built (so the UI shows it as a valid instance), it just produces no issues. This is
deliberate: returning `None` from the factory would raise a "different issue kinds" error and
break generation.

multiple instances — distinct type-set / threshold combinations are a legitimate
simultaneous configuration, same rationale as the other `*_proximity` checks.

**Identity vs occurrence model.** A multi-location element (a teleport has two portal ends, a
vertical passage touches two floors) cannot be reduced to a single `(point, level)`. The check
separates:

- `CrossElement` — the logical identity used for grouping, equality, the repair reverse-index, and
  the payload key. One stable canonical id per element (`Teleport` = unordered node pair,
  `ElevatorStop` = the stop's own node, `VerticalPassage` = canonical edge, `Split` = sorted tile
  nodes). Each elevator stop is its own `ElevatorStop` element, not a shared "elevator" identity.
- `CrossElementOccurrence` — one or more per element, one per physical end / floor stop, each with
  its own `point`, `level_index`, `nav_node`, and `xy` (the `ScaledPoint` the *geometric*
  metric measures from). `xy` is `space::cell_position(point)` for every occurrence except a one-way's two
  occurrences, which both carry the one-way edge's own `space::edge_position(from, to)` instead (GitHub
  issue #376 follow-up) — a one-way renders on the tile border it crosses, not at either endpoint
  node, so its geometric distance is measured the same way `one_way_group_geometric_proximity`
  measures it, from the edge's own position rather than from either endpoint. Both of a one-way's
  occurrences carrying the identical `xy` is harmless: `close_nodes`/group aggregation already
  collapses duplicate close-pairs back to one group per logical element. `.node`/`.nav_node` stay
  per-endpoint regardless — the *graph* (topological) metric has no use for an edge midpoint, so it
  keeps measuring from each endpoint node as before.

The scan runs over occurrences; a pair is excluded when both occurrences belong to the *same*
`CrossElement`, or when both are `ElevatorStop`s of the same elevator (connected by design).
Occurrence pairs are then aggregated by the canonical unordered
`(CrossElement, CrossElement)` key, keeping the minimum distance found: exactly one issue group
per logical pair, so a two-ended element close to another on both ends still yields one group.

**Problematic-occurrence tracking (GitHub issue #376 follow-up).** Alongside `groups`, the issue
carries `close_nodes`: `HashMap<canonical group key, HashMap<CrossElement, Vec<NodeId>>>`, per
element of each flagged pair the specific occurrence nodes that actually fell within the
threshold. The payload resolver uses it to narrow each `CrossElementPayloadEntry` to just those
occurrences. A teleport or a vertical passage runs both its ends between the same node pair, so an
edge-touches-close filter cannot tell the near end from the far one: a narrowed entry for those
two drops the edge geometry and reports just the close occurrence node(s) as `nodes` (the renderer
fills that cell as a region square). An `elevator_stop` entry reports only the flagged stop cell as
`nodes` with an empty `edges` — the stop's fan edges reach the other floors and would light up
cells there too, so they are used only to compute `preset_locked`, not the highlight. A split keeps only its close
nodes. An element absent from `close_nodes` (or with an empty list; single-location elements such
as a one-way, an elevator stop, a single-node split, start, finish) keeps its full highlight
geometry. `close_nodes` is
unioned per canonical key on `merge`, and both the JSON payload and the QC event tape carry the
already-narrowed entries (no wire-shape change: the entry just holds fewer edges/nodes). The same
narrowed geometry feeds the debug view's issue highlight (`algorithmRegistry.ts`
`issueHighlightTarget`).

Threshold comparison is strict `<`; `distance == 0` disables the check (the default), same as every
other proximity check. `.with_detail(instance_id, "distance", …)` records the configured
**threshold**, not the found distance, identical for every group of the instance.

**Geometric metric divergence (audit G).** This check measures occurrence-to-occurrence via each
occurrence's `xy` (see above), not edge-to-edge or point-to-point the way some same-type checks do.
For a one-way/one-way pair the metric matches `one_way_group_geometric_proximity` exactly (both
measure from the edge's own `edge_position`); for split/split and elevator-stop/elevator-stop it
matches `split_group_geometric_proximity` / `elevator_stop_group_geometric_proximity` (point-to-point
on the tile). For a **vertical passage**, an occurrence is its specific floor-end's own node
position, which is *not* the scan-point convention `vertical_passage_group_geometric_proximity` uses
— and that check also has three extra params (`passage_type`, `same_type_only`, `count_incoming`)
this one does not. So single-type mode of the cross-element check is a drop-in equivalent of the
one-way / split / elevator-stop per-type proximity checks, but **not** of the vertical-passage ones.

Checks without params are auto-selected on `loadRegistry`. Checks with params are not auto-selected — the user must add them explicitly.

`teleport_waypoint_distance` has multiple instances (see "CheckDescriptor" above) — same rationale as `min_region_count`: distinct `waypoint`/`edge`/`distance`/`comparison` combinations are a legitimate simultaneous configuration. `split_group_geometric_proximity`/`split_group_graph_proximity` likewise allow multiple instances — distinct distance thresholds are a legitimate simultaneous configuration, same rationale as `one_way_group_geometric_proximity`/`teleport_group_proximity`. `split_node_connection_count`/`split_node_connection_per_neighbor`/`split_node_connection_per_face` also allow multiple instances — distinct threshold/direction or `max` combinations are a legitimate simultaneous configuration. `min_vertical_passage_count`/`min_vertical_passage_ratio`/`vertical_passage_group_geometric_proximity`/`vertical_passage_group_graph_proximity` (GitHub issue #343) likewise allow multiple instances — same rationale as their teleport/one-way counterparts (distinct `direction`/`distance` combinations are legitimate simultaneous configurations); `max_vertical_passage_count`/`max_vertical_passage_ratio` also permit multiple instances.

## Architectural Contract

Only code that owns the `Maze` may call `&mut self` accessors on `maze.analysis`. QC checks and repair strategies may read `maze.analysis` via shared reference but must not write to it.

`MazeAnalysis` caches derived data lazily. See `analysis.md` for the full contract.

## Adding a New Check / Strategy / Rule Param

See `quality-control-checklist.md` for the step-by-step procedure and the `codegen --check` verification gate.
