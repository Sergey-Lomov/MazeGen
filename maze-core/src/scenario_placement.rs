//! The scenario stage of quality control (GitHub issue #1164, `Specs/maze-meta.md`): the module
//! QC hands control to when it reaches a scenario stage. It puts the start, the finish and the
//! scenario components (node events, passage events, passage restrictions) into the maze: a
//! component with a fixed position goes there, one without picks a random node or passage.
//!
//! The plan remembers what it has already placed, so several scenario stages never duplicate each
//! other's work: a stage adds only what no earlier stage did.

use crate::Maze;
use crate::graph::{EdgeKind, Graph};
use crate::ids::NodeId;
use crate::scenario::{
    Condition, EdgeKey, MazeScenario, ScenarioEvent, ScenarioVar,
};
use crate::space::Tessellation;
use rand::{Rng, RngCore};
use std::cell::RefCell;
use std::collections::{HashSet, VecDeque};

/// Where a start or a finish goes. `In` is a random node among a region (GitHub issues #1165,
/// #1172); a region with no placeable node skips the waypoint with a warning.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WaypointRequest {
    At(NodeId),
    Anywhere,
    In(HashSet<NodeId>),
}

/// Events of one node. `at: None` lets the stage choose the node, among `region` when there is one
/// (GitHub issue #1165).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NodeEventsRequest {
    pub at: Option<NodeId>,
    pub region: Option<HashSet<NodeId>>,
    pub events: Vec<ScenarioEvent>,
}

/// Events of one passage. `at: None` lets the stage choose among the existing passages of any of
/// `kinds` that touch `region` when there is one: a passage lies in a region when at least one of
/// its nodes does (GitHub issue #1165). A one-way passage is a candidate only with `one_way`
/// (GitHub issue #1169).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PassageEventsRequest {
    pub at: Option<EdgeKey>,
    pub region: Option<HashSet<NodeId>>,
    pub kinds: Vec<EdgeKind>,
    pub one_way: bool,
    pub events: Vec<ScenarioEvent>,
}

/// A restriction on one passage. `at: None` lets the stage choose among the existing passages of
/// `kinds` that touch `region` when there is one (see `PassageEventsRequest`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PassageConditionRequest {
    pub at: Option<EdgeKey>,
    pub region: Option<HashSet<NodeId>>,
    pub kinds: Vec<EdgeKind>,
    pub one_way: bool,
    pub condition: Condition,
}

/// What a scenario stage is asked to place.
#[derive(Debug, Clone, Default)]
pub struct ScenarioPlanInput {
    pub variables: Vec<ScenarioVar>,
    pub start: Option<WaypointRequest>,
    pub finish: Option<WaypointRequest>,
    pub node_events: Vec<NodeEventsRequest>,
    pub passage_events: Vec<PassageEventsRequest>,
    pub passage_conditions: Vec<PassageConditionRequest>,
    /// The nodes a random choice may pick (and the passages between them). `None` is every node.
    /// The caller narrows it to nodes it can name again on the wire.
    pub placeable: Option<HashSet<NodeId>>,
}

/// The kind of component a warning is about; `index` counts within that kind, in input order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum PlacedKind {
    Start,
    Finish,
    NodeEvent,
    PassageEvent,
    PassageCondition,
}

impl PlacedKind {
    /// Whether the kind is placed through the scenario model (and rolled back with it), unlike a
    /// waypoint.
    pub fn is_scenario_component(self) -> bool {
        !matches!(self, PlacedKind::Start | PlacedKind::Finish)
    }

    /// The wire name of the kind (`ScenarioWarningKindDto`).
    pub fn as_str(self) -> &'static str {
        match self {
            PlacedKind::Start => "start",
            PlacedKind::Finish => "finish",
            PlacedKind::NodeEvent => "node_event",
            PlacedKind::PassageEvent => "passage_event",
            PlacedKind::PassageCondition => "passage_condition",
        }
    }
}

/// The waypoints one run of the stage placed (none for one an earlier stage already placed).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct PlacedWaypoints {
    pub start: Option<NodeId>,
    pub finish: Option<NodeId>,
}

/// A component the stage had to skip: nothing suitable to put it on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct PlacementWarning {
    pub kind: PlacedKind,
    pub index: usize,
}

/// Where the stage put each component of the plan (GitHub issue #1177), by index within its kind, the
/// way `PlacementWarning` names a skipped one. A component skipped or not yet placed is `None`. A
/// passage is the key the stage chose: either direction of the passage may come back.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ComponentPlacements {
    pub start: Option<NodeId>,
    pub finish: Option<NodeId>,
    pub node_events: Vec<Option<NodeId>>,
    pub passage_events: Vec<Option<EdgeKey>>,
    pub passage_conditions: Vec<Option<EdgeKey>>,
}

/// How the position of a component is found (GitHub issue #1178).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Selection {
    /// The request names the position.
    Fixed,
    /// A random position among a region.
    Region,
    /// A random position anywhere.
    Random,
}

impl Selection {
    /// The wire name of the selection (`QcEvent::ScenarioPlacementAttempted`).
    pub fn as_str(self) -> &'static str {
        match self {
            Selection::Fixed => "fixed",
            Selection::Region => "region",
            Selection::Random => "random",
        }
    }

    fn of(fixed: bool, region: bool) -> Self {
        if fixed {
            Selection::Fixed
        } else if region {
            Selection::Region
        } else {
            Selection::Random
        }
    }
}

/// Why a component was skipped (GitHub issue #1178).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SkipReason {
    /// The fixed node or passage is not in the maze.
    PositionMissing,
    /// A random choice found no node or passage to pick.
    NoCandidate,
    /// The scenario model refused the run's placements (a limit, a clash).
    Refused,
}

impl SkipReason {
    /// The wire name of the reason (`QcEvent::ScenarioPlacementSkipped`).
    pub fn as_str(self) -> &'static str {
        match self {
            SkipReason::PositionMissing => "position_missing",
            SkipReason::NoCandidate => "no_candidate",
            SkipReason::Refused => "refused",
        }
    }
}

/// Where a component went.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlacedAt {
    Node(NodeId),
    Passage(EdgeKey),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlacementOutcome {
    Placed(PlacedAt),
    Skipped(SkipReason),
}

/// One attempt of a run: a component the stage tried to place, and what came of it (GitHub issue
/// #1178). A component an earlier stage placed is not tried again and has no record.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlacementRecord {
    pub kind: PlacedKind,
    pub index: usize,
    pub selection: Selection,
    pub outcome: PlacementOutcome,
}

/// What one run of the stage did: the waypoints it placed and every attempt, in order (start,
/// finish, node events, passage events, passage conditions).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PlacementRun {
    pub waypoints: PlacedWaypoints,
    pub records: Vec<PlacementRecord>,
}

/// The wire name of an edge kind (`PresetConnection.kind` on the web).
pub fn edge_kind_wire(kind: EdgeKind) -> &'static str {
    match kind {
        EdgeKind::Basic => "basic",
        EdgeKind::Teleport => "teleport",
        EdgeKind::VerticalPassage => "vertical_passage",
        EdgeKind::Elevator => "elevator",
    }
}

#[derive(Default)]
struct Progress {
    start: bool,
    finish: bool,
    node_events: Vec<bool>,
    passage_events: Vec<bool>,
    passage_conditions: Vec<bool>,
    /// Valid only where the matching flag above is set (a rolled-back run clears the flag, not this).
    placements: ComponentPlacements,
    variables: bool,
    warnings: Vec<PlacementWarning>,
}

/// The requests of a run and what has been placed so far. Shared by every scenario stage of one
/// engine, which is why the state sits behind a `RefCell`.
pub struct ScenarioPlan {
    input: ScenarioPlanInput,
    progress: RefCell<Progress>,
}

impl ScenarioPlan {
    pub fn new(input: ScenarioPlanInput) -> Self {
        let progress = Progress {
            node_events: vec![false; input.node_events.len()],
            passage_events: vec![false; input.passage_events.len()],
            passage_conditions: vec![false; input.passage_conditions.len()],
            placements: ComponentPlacements {
                node_events: vec![None; input.node_events.len()],
                passage_events: vec![None; input.passage_events.len()],
                passage_conditions: vec![None; input.passage_conditions.len()],
                ..ComponentPlacements::default()
            },
            ..Progress::default()
        };
        Self {
            input,
            progress: RefCell::new(progress),
        }
    }

    /// Warnings of every stage that ran so far, one per skipped component.
    pub fn warnings(&self) -> Vec<PlacementWarning> {
        self.progress.borrow().warnings.clone()
    }

    /// Where every component placed so far went (GitHub issue #1177); `None` for the ones no stage placed.
    pub fn placements(&self) -> ComponentPlacements {
        let progress = self.progress.borrow();
        fn kept<K: Copy>(placed: &[Option<K>], flags: &[bool]) -> Vec<Option<K>> {
            placed.iter().zip(flags).map(|(p, &f)| if f { *p } else { None }).collect()
        }
        ComponentPlacements {
            start: if progress.start { progress.placements.start } else { None },
            finish: if progress.finish { progress.placements.finish } else { None },
            node_events: kept(&progress.placements.node_events, &progress.node_events),
            passage_events: kept(&progress.placements.passage_events, &progress.passage_events),
            passage_conditions: kept(&progress.placements.passage_conditions, &progress.passage_conditions),
        }
    }

    /// Places everything no earlier stage has placed. Deterministic for one graph and one `rng`.
    pub fn run<T: Tessellation>(&self, maze: &mut Maze<T>, rng: &mut dyn RngCore) -> PlacementRun {
        let mut progress = self.progress.borrow_mut();
        let progress = &mut *progress;
        // A warning from an earlier stage is dropped: this stage retries the component.
        progress.warnings.clear();
        let mut records = Vec::new();

        let placed = self.place_waypoints(maze, rng, progress, &mut records);

        let before = Flags::of(progress);
        let graph = &maze.graph;
        let mut spec = maze.meta.scenario.to_spec(graph);
        let mut changed = false;
        if !progress.variables {
            for variable in &self.input.variables {
                if !spec.variables.iter().any(|v| v.id == variable.id) {
                    spec.variables.push(*variable);
                    changed = true;
                }
            }
            progress.variables = true;
        }

        for (i, request) in self.input.node_events.iter().enumerate() {
            if progress.node_events[i] {
                continue;
            }
            let selection = Selection::of(request.at.is_some(), request.region.is_some());
            let node = match request.at {
                Some(node) => graph.contains_node(node).then_some(node),
                None => self.random_node(graph, request.region.as_ref(), rng),
            };
            match node {
                Some(node) => {
                    spec.node_events.push((node, request.events.clone()));
                    progress.placements.node_events[i] = Some(node);
                    progress.node_events[i] = true;
                    changed = true;
                    records.push(placed_record(PlacedKind::NodeEvent, i, selection, PlacedAt::Node(node)));
                }
                None => {
                    progress.warnings.push(PlacementWarning {
                        kind: PlacedKind::NodeEvent,
                        index: i,
                    });
                    records.push(skipped_record(PlacedKind::NodeEvent, i, selection));
                }
            }
        }

        for (i, request) in self.input.passage_events.iter().enumerate() {
            if progress.passage_events[i] {
                continue;
            }
            let selection = Selection::of(request.at.is_some(), request.region.is_some());
            match self.passage_for(graph, request.at, &request.kinds, request.one_way, request.region.as_ref(), rng) {
                Some(key) => {
                    progress.placements.passage_events[i] = Some(key);
                    spec.edge_events.push((key, request.events.clone()));
                    progress.passage_events[i] = true;
                    changed = true;
                    records.push(placed_record(PlacedKind::PassageEvent, i, selection, PlacedAt::Passage(key)));
                }
                None => {
                    progress.warnings.push(PlacementWarning {
                        kind: PlacedKind::PassageEvent,
                        index: i,
                    });
                    records.push(skipped_record(PlacedKind::PassageEvent, i, selection));
                }
            }
        }

        for (i, request) in self.input.passage_conditions.iter().enumerate() {
            if progress.passage_conditions[i] {
                continue;
            }
            let selection = Selection::of(request.at.is_some(), request.region.is_some());
            match self.passage_for(graph, request.at, &request.kinds, request.one_way, request.region.as_ref(), rng) {
                Some(key) => {
                    // One restriction per passage: an earlier one stays, and the newcomer joins it
                    // (every restriction on a passage is required).
                    let joined = match spec
                        .edge_conditions
                        .iter_mut()
                        .find(|(k, _)| k.same_passage(&key))
                    {
                        Some((_, existing)) => {
                            let both = vec![existing.clone(), request.condition.clone()];
                            *existing = Condition::All(both);
                            true
                        }
                        None => false,
                    };
                    if !joined {
                        spec.edge_conditions.push((key, request.condition.clone()));
                    }
                    progress.placements.passage_conditions[i] = Some(key);
                    progress.passage_conditions[i] = true;
                    changed = true;
                    records.push(placed_record(PlacedKind::PassageCondition, i, selection, PlacedAt::Passage(key)));
                }
                None => {
                    progress.warnings.push(PlacementWarning {
                        kind: PlacedKind::PassageCondition,
                        index: i,
                    });
                    records.push(skipped_record(PlacedKind::PassageCondition, i, selection));
                }
            }
        }

        if changed {
            spec.normalize();
            if MazeScenario::resolve(&spec, &maze.graph, &maze.field)
                .map(|scenario| maze.meta.scenario = scenario)
                .is_err()
            {
                // The model refused the extended spec (a limit, a clash): nothing of this run
                // counts as placed, and each component of it gets a warning.
                before.warn_unplaced(progress);
                before.restore(progress);
                for record in &mut records {
                    if matches!(record.outcome, PlacementOutcome::Placed(_)) && record.kind.is_scenario_component() {
                        record.outcome = PlacementOutcome::Skipped(SkipReason::Refused);
                    }
                }
            }
        }
        PlacementRun {
            waypoints: placed,
            records,
        }
    }

    fn place_waypoints<T: Tessellation>(
        &self,
        maze: &mut Maze<T>,
        rng: &mut dyn RngCore,
        progress: &mut Progress,
        records: &mut Vec<PlacementRecord>,
    ) -> PlacedWaypoints {
        let mut placed = PlacedWaypoints::default();
        if let (Some(request), false) = (&self.input.start, progress.start) {
            let selection = waypoint_selection(request);
            let node = match request {
                WaypointRequest::At(node) => {
                    maze.graph.contains_node(*node).then_some(*node)
                }
                WaypointRequest::Anywhere => self.random_node(&maze.graph, None, rng),
                WaypointRequest::In(region) => self.random_node(&maze.graph, Some(region), rng),
            };
            match node {
                Some(node) => {
                    maze.meta.start = Some(node);
                    placed.start = Some(node);
                    progress.placements.start = Some(node);
                    progress.start = true;
                    records.push(placed_record(PlacedKind::Start, 0, selection, PlacedAt::Node(node)));
                }
                None => {
                    progress.warnings.push(PlacementWarning {
                        kind: PlacedKind::Start,
                        index: 0,
                    });
                    records.push(skipped_record(PlacedKind::Start, 0, selection));
                }
            }
        }
        if let (Some(request), false) = (&self.input.finish, progress.finish) {
            let selection = waypoint_selection(request);
            let node = match request {
                WaypointRequest::At(node) => {
                    maze.graph.contains_node(*node).then_some(*node)
                }
                WaypointRequest::Anywhere => {
                    self.random_finish(&maze.graph, maze.meta.start, None, rng)
                }
                WaypointRequest::In(region) => {
                    self.random_finish(&maze.graph, maze.meta.start, Some(region), rng)
                }
            };
            match node {
                Some(node) => {
                    maze.meta.finish = Some(node);
                    placed.finish = Some(node);
                    progress.placements.finish = Some(node);
                    progress.finish = true;
                    records.push(placed_record(PlacedKind::Finish, 0, selection, PlacedAt::Node(node)));
                }
                None => {
                    progress.warnings.push(PlacementWarning {
                        kind: PlacedKind::Finish,
                        index: 0,
                    });
                    records.push(skipped_record(PlacedKind::Finish, 0, selection));
                }
            }
        }
        placed
    }

    fn is_placeable(&self, node: NodeId) -> bool {
        self.input
            .placeable
            .as_ref()
            .is_none_or(|allowed| allowed.contains(&node))
    }

    fn random_node(
        &self,
        graph: &Graph,
        region: Option<&HashSet<NodeId>>,
        rng: &mut dyn RngCore,
    ) -> Option<NodeId> {
        let nodes: Vec<NodeId> = graph
            .nodes()
            .map(|n| n.id)
            .filter(|&n| self.is_placeable(n) && region.is_none_or(|r| r.contains(&n)))
            .collect();
        pick(&nodes, rng)
    }

    /// A node the player can reach from `start` when there is one, any other node otherwise;
    /// limited to `region` when there is one.
    fn random_finish(
        &self,
        graph: &Graph,
        start: Option<NodeId>,
        region: Option<&HashSet<NodeId>>,
        rng: &mut dyn RngCore,
    ) -> Option<NodeId> {
        let all: Vec<NodeId> = graph
            .nodes()
            .map(|n| n.id)
            .filter(|&n| {
                self.is_placeable(n)
                    && Some(n) != start
                    && region.is_none_or(|r| r.contains(&n))
            })
            .collect();
        let Some(start) = start else {
            return pick(&all, rng);
        };
        let reachable = reachable_from(graph, start);
        let candidates: Vec<NodeId> = all
            .iter()
            .copied()
            .filter(|n| reachable.contains(n))
            .collect();
        pick(if candidates.is_empty() { &all } else { &candidates }, rng)
    }

    /// The fixed passage when it exists, else (for `None`) a random passage of one of `kinds`; a
    /// one-way passage only counts with `one_way`.
    fn passage_for(
        &self,
        graph: &Graph,
        at: Option<EdgeKey>,
        kinds: &[EdgeKind],
        one_way: bool,
        region: Option<&HashSet<NodeId>>,
        rng: &mut dyn RngCore,
    ) -> Option<EdgeKey> {
        if let Some(key) = at {
            return existing_direction(graph, key);
        }
        let keys: Vec<EdgeKey> = graph
            .edges()
            .filter(|e| {
                kinds.contains(&e.kind)
                    && (one_way || graph.edge_between_kind(e.to, e.from, &e.kind).is_some())
                    && self.is_placeable(e.from)
                    && self.is_placeable(e.to)
                    && region.is_none_or(|r| r.contains(&e.from) || r.contains(&e.to))
            })
            .map(|e| EdgeKey {
                from: e.from,
                to: e.to,
                kind: e.kind,
            })
            .collect();
        // One pick per passage: a two-way passage is two edges but one passage, shared by both
        // directions, so it must not weigh double against a one-way one and its direction is moot.
        let passages = one_key_per_passage(keys);
        passages.get(pick_index(passages.len(), rng)?).cloned()
    }
}

fn waypoint_selection(request: &WaypointRequest) -> Selection {
    match request {
        WaypointRequest::At(_) => Selection::Fixed,
        WaypointRequest::Anywhere => Selection::Random,
        WaypointRequest::In(_) => Selection::Region,
    }
}

fn placed_record(kind: PlacedKind, index: usize, selection: Selection, at: PlacedAt) -> PlacementRecord {
    PlacementRecord {
        kind,
        index,
        selection,
        outcome: PlacementOutcome::Placed(at),
    }
}

/// A fixed position that is not there is `PositionMissing`; a random pick with nothing to pick
/// from is `NoCandidate`.
fn skipped_record(kind: PlacedKind, index: usize, selection: Selection) -> PlacementRecord {
    let reason = if selection == Selection::Fixed {
        SkipReason::PositionMissing
    } else {
        SkipReason::NoCandidate
    };
    PlacementRecord {
        kind,
        index,
        selection,
        outcome: PlacementOutcome::Skipped(reason),
    }
}

/// `key` or its reverse, whichever the graph has an edge for: a passage has no direction here, so
/// a key holds while an edge of the passage exists in either, and a passage turned around is
/// still found.
fn existing_direction(graph: &Graph, key: EdgeKey) -> Option<EdgeKey> {
    let reverse = EdgeKey {
        from: key.to,
        to: key.from,
        kind: key.kind,
    };
    [key, reverse]
        .into_iter()
        .find(|k| graph.edge_between_kind(k.from, k.to, &k.kind).is_some())
}

/// The first key of every passage (the same pair of nodes in either direction), in order of
/// first appearance.
fn one_key_per_passage(keys: Vec<EdgeKey>) -> Vec<EdgeKey> {
    let mut seen: HashSet<(NodeId, NodeId)> = HashSet::new();
    keys.into_iter()
        .filter(|key| seen.insert((key.from.min(key.to), key.from.max(key.to))))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(from: NodeId, to: NodeId) -> EdgeKey {
        EdgeKey {
            from,
            to,
            kind: EdgeKind::Basic,
        }
    }

    #[test]
    fn both_directions_of_a_passage_give_one_key() {
        let keys = one_key_per_passage(vec![key(1, 2), key(3, 4), key(2, 1), key(4, 3), key(5, 6)]);
        assert_eq!(keys, vec![key(1, 2), key(3, 4), key(5, 6)]);
    }

    #[test]
    fn a_random_passage_weighs_two_way_and_one_way_alike() {
        use rand::SeedableRng;
        let passages = one_key_per_passage(vec![key(1, 2), key(2, 1), key(3, 4)]);
        let mut rng = rand::rngs::StdRng::seed_from_u64(7);
        let mut two_way = 0;
        for _ in 0..2000 {
            if passages[pick_index(passages.len(), &mut rng).unwrap()].from == 1 {
                two_way += 1;
            }
        }
        assert!((850..1150).contains(&two_way), "two-way share: {two_way} of 2000");
    }

    #[test]
    fn a_fixed_key_is_found_in_the_direction_the_graph_has() {
        let mut graph = Graph::new();
        for node in [1, 2, 3] {
            graph.add_node(node);
        }
        graph.add_edge(2, 1, EdgeKind::Basic);
        assert_eq!(existing_direction(&graph, key(1, 2)), Some(key(2, 1)));
        assert_eq!(existing_direction(&graph, key(2, 1)), Some(key(2, 1)));
        assert_eq!(existing_direction(&graph, key(1, 3)), None);
    }

    /// GitHub issue #1172: a waypoint asked for in a region lands in it, the finish apart from the start.
    #[test]
    fn a_waypoint_region_limits_the_random_start_and_finish() {
        use rand::SeedableRng;
        let mut graph = Graph::new();
        for node in 1..=6 {
            graph.add_node(node);
        }
        graph.add_edge(1, 2, EdgeKind::Basic);
        graph.add_edge(2, 1, EdgeKind::Basic);
        let plan = ScenarioPlan::new(ScenarioPlanInput::default());
        let region: HashSet<NodeId> = [2, 3].into_iter().collect();
        let mut rng = rand::rngs::StdRng::seed_from_u64(3);
        for _ in 0..50 {
            let start = plan.random_node(&graph, Some(&region), &mut rng).unwrap();
            assert!(region.contains(&start));
            let finish = plan.random_finish(&graph, Some(start), Some(&region), &mut rng).unwrap();
            assert!(region.contains(&finish));
            assert_ne!(start, finish);
        }
        let empty: HashSet<NodeId> = HashSet::new();
        assert_eq!(plan.random_node(&graph, Some(&empty), &mut rng), None);
    }
}

fn pick<K: Copy>(items: &[K], rng: &mut dyn RngCore) -> Option<K> {
    Some(items[pick_index(items.len(), rng)?])
}

fn pick_index(len: usize, rng: &mut dyn RngCore) -> Option<usize> {
    if len == 0 {
        return None;
    }
    Some(rng.random_range(0..len))
}

fn reachable_from(graph: &Graph, start: NodeId) -> HashSet<NodeId> {
    let mut seen = HashSet::from([start]);
    let mut queue = VecDeque::from([start]);
    while let Some(node) = queue.pop_front() {
        for next in graph.outgoing_neighbors(node) {
            if seen.insert(next) {
                queue.push_back(next);
            }
        }
    }
    seen
}

/// The placed flags of one run's start, for rolling a refused run back.
struct Flags {
    variables: bool,
    node_events: Vec<bool>,
    passage_events: Vec<bool>,
    passage_conditions: Vec<bool>,
}

impl Flags {
    fn of(progress: &Progress) -> Self {
        Self {
            variables: progress.variables,
            node_events: progress.node_events.clone(),
            passage_events: progress.passage_events.clone(),
            passage_conditions: progress.passage_conditions.clone(),
        }
    }

    fn restore(self, progress: &mut Progress) {
        progress.variables = self.variables;
        progress.node_events = self.node_events;
        progress.passage_events = self.passage_events;
        progress.passage_conditions = self.passage_conditions;
    }

    /// A warning for every component this run marked placed (it is about to be rolled back).
    fn warn_unplaced(&self, progress: &mut Progress) {
        let groups = [
            (PlacedKind::NodeEvent, &self.node_events, &progress.node_events),
            (PlacedKind::PassageEvent, &self.passage_events, &progress.passage_events),
            (
                PlacedKind::PassageCondition,
                &self.passage_conditions,
                &progress.passage_conditions,
            ),
        ];
        let mut warnings = Vec::new();
        for (kind, was, now) in groups {
            for (index, (&was, &now)) in was.iter().zip(now).enumerate() {
                if now && !was {
                    warnings.push(PlacementWarning { kind, index });
                }
            }
        }
        progress.warnings.extend(warnings);
    }
}
