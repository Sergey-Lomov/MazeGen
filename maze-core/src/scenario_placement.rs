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
use std::collections::{HashMap, HashSet, VecDeque};

/// Where a start or a finish goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WaypointRequest {
    At(NodeId),
    Anywhere,
}

/// Events of one node. `at: None` lets the stage choose the node.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NodeEventsRequest {
    pub at: Option<NodeId>,
    pub events: Vec<ScenarioEvent>,
}

/// Events of one passage. `at: None` lets the stage choose among the existing passages of `kind`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PassageEventsRequest {
    pub at: Option<EdgeKey>,
    pub kind: EdgeKind,
    pub events: Vec<ScenarioEvent>,
}

/// A restriction on one passage. `at: None` lets the stage choose among the existing passages of
/// `kind`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PassageConditionRequest {
    pub at: Option<EdgeKey>,
    pub kind: EdgeKind,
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

#[derive(Default)]
struct Progress {
    start: bool,
    finish: bool,
    node_events: Vec<bool>,
    passage_events: Vec<bool>,
    passage_conditions: Vec<bool>,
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

    /// Places everything no earlier stage has placed. Deterministic for one graph and one `rng`.
    pub fn run<T: Tessellation>(&self, maze: &mut Maze<T>, rng: &mut dyn RngCore) -> PlacedWaypoints {
        let mut progress = self.progress.borrow_mut();
        let progress = &mut *progress;
        // A warning from an earlier stage is dropped: this stage retries the component.
        progress.warnings.clear();

        let placed = self.place_waypoints(maze, rng, progress);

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
            let node = match request.at {
                Some(node) => graph.contains_node(node).then_some(node),
                None => self.random_node(graph, rng),
            };
            match node {
                Some(node) => {
                    spec.node_events.push((node, request.events.clone()));
                    progress.node_events[i] = true;
                    changed = true;
                }
                None => progress.warnings.push(PlacementWarning {
                    kind: PlacedKind::NodeEvent,
                    index: i,
                }),
            }
        }

        for (i, request) in self.input.passage_events.iter().enumerate() {
            if progress.passage_events[i] {
                continue;
            }
            match self.passage_for(graph, request.at, request.kind, rng) {
                Some(key) => {
                    spec.edge_events.push((key, request.events.clone()));
                    progress.passage_events[i] = true;
                    changed = true;
                }
                None => progress.warnings.push(PlacementWarning {
                    kind: PlacedKind::PassageEvent,
                    index: i,
                }),
            }
        }

        for (i, request) in self.input.passage_conditions.iter().enumerate() {
            if progress.passage_conditions[i] {
                continue;
            }
            match self.passage_for(graph, request.at, request.kind, rng) {
                Some(key) => {
                    // One restriction per passage: an earlier one stays, and the newcomer joins it
                    // (every restriction on a passage is required).
                    let joined = match spec.edge_conditions.iter_mut().find(|(k, _)| *k == key) {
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
                    progress.passage_conditions[i] = true;
                    changed = true;
                }
                None => progress.warnings.push(PlacementWarning {
                    kind: PlacedKind::PassageCondition,
                    index: i,
                }),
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
            }
        }
        placed
    }

    fn place_waypoints<T: Tessellation>(
        &self,
        maze: &mut Maze<T>,
        rng: &mut dyn RngCore,
        progress: &mut Progress,
    ) -> PlacedWaypoints {
        let mut placed = PlacedWaypoints::default();
        if let (Some(request), false) = (self.input.start, progress.start) {
            let node = match request {
                WaypointRequest::At(node) => maze.graph.contains_node(node).then_some(node),
                WaypointRequest::Anywhere => self.random_node(&maze.graph, rng),
            };
            match node {
                Some(node) => {
                    maze.meta.start = Some(node);
                    placed.start = Some(node);
                    progress.start = true;
                }
                None => progress.warnings.push(PlacementWarning {
                    kind: PlacedKind::Start,
                    index: 0,
                }),
            }
        }
        if let (Some(request), false) = (self.input.finish, progress.finish) {
            let node = match request {
                WaypointRequest::At(node) => maze.graph.contains_node(node).then_some(node),
                WaypointRequest::Anywhere => self.random_finish(&maze.graph, maze.meta.start, rng),
            };
            match node {
                Some(node) => {
                    maze.meta.finish = Some(node);
                    placed.finish = Some(node);
                    progress.finish = true;
                }
                None => progress.warnings.push(PlacementWarning {
                    kind: PlacedKind::Finish,
                    index: 0,
                }),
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

    fn random_node(&self, graph: &Graph, rng: &mut dyn RngCore) -> Option<NodeId> {
        let nodes: Vec<NodeId> = graph
            .nodes()
            .map(|n| n.id)
            .filter(|&n| self.is_placeable(n))
            .collect();
        pick(&nodes, rng)
    }

    /// A node the player can reach from `start` when there is one, any other node otherwise.
    fn random_finish(
        &self,
        graph: &Graph,
        start: Option<NodeId>,
        rng: &mut dyn RngCore,
    ) -> Option<NodeId> {
        let all: Vec<NodeId> = graph
            .nodes()
            .map(|n| n.id)
            .filter(|&n| self.is_placeable(n) && Some(n) != start)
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

    /// The fixed passage when it exists, else (for `None`) a random passage of `kind`.
    fn passage_for(
        &self,
        graph: &Graph,
        at: Option<EdgeKey>,
        kind: EdgeKind,
        rng: &mut dyn RngCore,
    ) -> Option<EdgeKey> {
        if let Some(key) = at {
            return graph
                .edge_between_kind(key.from, key.to, &key.kind)
                .map(|_| key);
        }
        let keys: Vec<EdgeKey> = graph
            .edges()
            .filter(|e| e.kind == kind && self.is_placeable(e.from) && self.is_placeable(e.to))
            .map(|e| EdgeKey {
                from: e.from,
                to: e.to,
                kind: e.kind,
            })
            .collect();
        // A passage is picked first, then one of its directions: a two-way passage is two edges
        // and must not weigh double against a one-way one.
        let groups = group_by_passage(keys);
        let group = &groups[pick_index(groups.len(), rng)?];
        group.get(pick_index(group.len(), rng)?).cloned()
    }
}

/// The edges grouped by the passage they belong to (the same pair of nodes in either direction),
/// in order of first appearance.
fn group_by_passage(keys: Vec<EdgeKey>) -> Vec<Vec<EdgeKey>> {
    let mut groups: Vec<Vec<EdgeKey>> = Vec::new();
    let mut index: HashMap<(NodeId, NodeId), usize> = HashMap::new();
    for key in keys {
        let pair = (key.from.min(key.to), key.from.max(key.to));
        let at = *index.entry(pair).or_insert_with(|| {
            groups.push(Vec::new());
            groups.len() - 1
        });
        groups[at].push(key);
    }
    groups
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
    fn both_directions_of_a_passage_form_one_group() {
        let groups = group_by_passage(vec![key(1, 2), key(3, 4), key(2, 1), key(4, 3), key(5, 6)]);
        let sizes: Vec<usize> = groups.iter().map(Vec::len).collect();
        assert_eq!(sizes, vec![2, 2, 1]);
        assert_eq!(groups[0], vec![key(1, 2), key(2, 1)]);
    }

    #[test]
    fn a_random_passage_weighs_two_way_and_one_way_alike() {
        use rand::SeedableRng;
        let groups = group_by_passage(vec![key(1, 2), key(2, 1), key(3, 4)]);
        let mut rng = rand::rngs::StdRng::seed_from_u64(7);
        let mut two_way = 0;
        for _ in 0..2000 {
            let group = &groups[pick_index(groups.len(), &mut rng).unwrap()];
            if group.len() == 2 {
                two_way += 1;
            }
        }
        assert!((850..1150).contains(&two_way), "two-way share: {two_way} of 2000");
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
