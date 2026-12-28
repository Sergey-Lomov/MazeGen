use super::*;
use crate::generation::PresetState;
use crate::graph::EdgeKind;
use crate::repair::MutationCommand;
use crate::repair::command::{SplitNodeEdge, SplitNodeEdgeDirection};
use crate::space::{MultiLevelField, SquareTessellation, square_rect};
use crate::{IdGenerator, Maze};
use std::collections::HashSet;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering as AtomicOrdering};

const V0: ScenarioVarId = ScenarioVarId(0);
const V1: ScenarioVarId = ScenarioVarId(1);

/// `n` nodes in a row, every neighbouring pair joined by a two-way basic passage. Returns the
/// maze, its nodes and the `(forward, backward)` edge ids of each pair.
fn chain(n: usize) -> (Maze<SquareTessellation>, Vec<NodeId>, Vec<(EdgeId, EdgeId)>) {
    let mut ids = IdGenerator::new();
    let field = MultiLevelField::single_level(Arc::default(), square_rect(n, 1), &mut ids).unwrap();
    let level = field.single_level_id();
    let mut graph = Graph::new();
    for node in field.all_node_ids() {
        graph.add_node(node);
    }
    let nodes: Vec<_> = field
        .field_of(level)
        .unwrap()
        .all_cells()
        .map(|p| field.node_at(level, p).unwrap())
        .collect();
    let edges = nodes
        .windows(2)
        .map(|w| graph.build_initial_bidirectional_edge(w[0], w[1], EdgeKind::Basic))
        .collect();
    (Maze::new(field, graph), nodes, edges)
}

fn key(from: NodeId, to: NodeId) -> EdgeKey {
    EdgeKey {
        from,
        to,
        kind: EdgeKind::Basic,
    }
}

fn cmp(var: ScenarioVarId, op: CmpOp, value: i32) -> Condition {
    Condition::Compare { var, op, value }
}

fn var(id: ScenarioVarId, initial: i32) -> ScenarioVar {
    ScenarioVar { id, initial }
}

/// Every call gets a fresh id, so specs built from several `event` calls pass `validate`.
fn event(var: ScenarioVarId, delta: i32, apply: ScenarioEventApply) -> ScenarioEvent {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    ScenarioEvent {
        id: ScenarioEventId(NEXT.fetch_add(1, AtomicOrdering::Relaxed)),
        var,
        delta,
        apply,
    }
}

fn resolve(
    maze: &Maze<SquareTessellation>,
    spec: &ScenarioSpec,
) -> Result<MazeScenario, ScenarioConfigError> {
    MazeScenario::resolve(spec, &maze.graph, &maze.field)
}

fn spec_with_condition(nodes: &[NodeId], condition: Condition) -> ScenarioSpec {
    ScenarioSpec {
        variables: vec![var(V0, 0), var(V1, 0)],
        node_events: vec![],
        edge_conditions: vec![(key(nodes[0], nodes[1]), condition)],
        ..Default::default()
    }
}

/// Resolved model plus a started state, over a one-variable spec.
fn started(
    maze: &Maze<SquareTessellation>,
    nodes: &[NodeId],
    initial: i32,
    node_events: Vec<(NodeId, Vec<ScenarioEvent>)>,
) -> (MazeScenario, PlayerState) {
    let spec = ScenarioSpec {
        variables: vec![var(V0, initial)],
        node_events,
        edge_conditions: vec![],
        ..Default::default()
    };
    let scenario = resolve(maze, &spec).unwrap();
    let state = PlayerState::start(&scenario, nodes[0]).unwrap();
    (scenario, state)
}

#[test]
fn every_cmp_op_compares_both_sides_of_the_threshold() {
    let cases = [
        (CmpOp::Lt, [true, false, false]),
        (CmpOp::Le, [true, true, false]),
        (CmpOp::Gt, [false, false, true]),
        (CmpOp::Ge, [false, true, true]),
        (CmpOp::Eq, [false, true, false]),
        (CmpOp::Ne, [true, false, true]),
    ];
    for (op, expected) in cases {
        let got = [4, 5, 6].map(|value| op.compare(value, 5));
        assert_eq!(got, expected, "{op:?}");
    }
}

#[test]
fn composite_conditions_evaluate_with_empty_all_true_and_empty_any_false() {
    let (maze, nodes, _) = chain(2);
    let (scenario, state) = started(&maze, &nodes, 3, vec![]);
    let yes = cmp(V0, CmpOp::Eq, 3);
    let no = cmp(V0, CmpOp::Eq, 4);
    let eval = |c: Condition| state.eval(&scenario, &c).unwrap();

    assert!(eval(Condition::All(vec![])));
    assert!(!eval(Condition::Any(vec![])));
    assert!(eval(Condition::All(vec![yes.clone(), yes.clone()])));
    assert!(!eval(Condition::All(vec![yes.clone(), no.clone()])));
    assert!(eval(Condition::Any(vec![no.clone(), yes.clone()])));
    assert!(!eval(Condition::Any(vec![no.clone(), no.clone()])));
    assert!(eval(Condition::Not(Box::new(no.clone()))));
    assert!(!eval(Condition::Not(Box::new(yes.clone()))));
    assert!(eval(Condition::All(vec![
        Condition::Any(vec![no.clone(), yes.clone()]),
        Condition::Not(Box::new(Condition::All(vec![yes, no]))),
    ])));
}

#[test]
fn unknown_variable_in_eval_is_an_error() {
    let (maze, nodes, _) = chain(2);
    let (scenario, state) = started(&maze, &nodes, 0, vec![]);
    assert_eq!(
        state.eval(&scenario, &cmp(ScenarioVarId(9), CmpOp::Eq, 0)),
        Err(ScenarioError::UnknownVariable(ScenarioVarId(9)))
    );
}

#[test]
fn start_applies_the_start_nodes_events_on_top_of_initial_values() {
    let (maze, nodes, _) = chain(2);
    let (scenario, state) = started(
        &maze,
        &nodes,
        10,
        vec![(nodes[0], vec![event(V0, -3, ScenarioEventApply::EveryVisit)])],
    );
    assert_eq!(state.value(&scenario, V0), Ok(7));
}

#[test]
fn every_visit_event_applies_each_time_and_first_visit_only_once() {
    let (maze, nodes, _) = chain(3);
    let (scenario, mut state) = started(
        &maze,
        &nodes,
        0,
        vec![
            (nodes[1], vec![event(V0, 5, ScenarioEventApply::EveryVisit)]),
            (nodes[2], vec![event(V0, 100, ScenarioEventApply::FirstVisit)]),
        ],
    );
    for _ in 0..3 {
        state.enter(&scenario, nodes[1]).unwrap();
    }
    assert_eq!(state.value(&scenario, V0), Ok(15));
    for _ in 0..3 {
        state.enter(&scenario, nodes[2]).unwrap();
    }
    assert_eq!(state.value(&scenario, V0), Ok(115));
}

#[test]
fn all_first_visit_events_of_a_node_fire_together_and_share_one_bit() {
    let (maze, nodes, _) = chain(2);
    let spec = ScenarioSpec {
        variables: vec![var(V0, 0), var(V1, 0)],
        node_events: vec![(
            nodes[1],
            vec![
                event(V0, 1, ScenarioEventApply::FirstVisit),
                event(V1, 2, ScenarioEventApply::FirstVisit),
                event(V0, 10, ScenarioEventApply::EveryVisit),
            ],
        )],
        edge_conditions: vec![],
        ..Default::default()
    };
    let scenario = resolve(&maze, &spec).unwrap();
    let mut state = PlayerState::start(&scenario, nodes[0]).unwrap();
    state.enter(&scenario, nodes[1]).unwrap();
    state.enter(&scenario, nodes[1]).unwrap();
    assert_eq!(state.value(&scenario, V0), Ok(21));
    assert_eq!(state.value(&scenario, V1), Ok(2));
}

#[test]
fn events_of_one_node_apply_in_stored_order_across_merged_entries() {
    let (maze, nodes, _) = chain(2);
    // At `i32::MAX`, `-1` then `+1` fits and `+1` then `-1` overflows: only the order differs.
    let enter_with = |first: i32, second: i32| {
        let spec = ScenarioSpec {
            variables: vec![var(V0, i32::MAX)],
            node_events: vec![
                (nodes[1], vec![event(V0, first, ScenarioEventApply::EveryVisit)]),
                (nodes[1], vec![event(V0, second, ScenarioEventApply::EveryVisit)]),
            ],
            edge_conditions: vec![],
            ..Default::default()
        };
        let scenario = resolve(&maze, &spec).unwrap();
        let mut state = PlayerState::start(&scenario, nodes[0]).unwrap();
        state.enter(&scenario, nodes[1])
    };
    assert_eq!(enter_with(-1, 1), Ok(()));
    assert_eq!(enter_with(1, -1), Err(ScenarioError::Overflow(V0)));
}

#[test]
fn overflow_on_a_later_event_leaves_values_and_fired_bits_untouched() {
    let (maze, nodes, _) = chain(2);
    let spec = ScenarioSpec {
        variables: vec![var(V0, 0), var(V1, i32::MAX)],
        node_events: vec![(
            nodes[1],
            vec![
                event(V0, 5, ScenarioEventApply::FirstVisit),
                event(V1, 1, ScenarioEventApply::EveryVisit),
            ],
        )],
        edge_conditions: vec![],
        ..Default::default()
    };
    let scenario = resolve(&maze, &spec).unwrap();
    let mut state = PlayerState::start(&scenario, nodes[0]).unwrap();
    let before = state.clone();
    assert_eq!(
        state.enter(&scenario, nodes[1]),
        Err(ScenarioError::Overflow(V1))
    );
    assert_eq!(state, before);
}

#[test]
fn negative_overflow_is_refused_too() {
    let (maze, nodes, _) = chain(2);
    let (scenario, mut state) = started(
        &maze,
        &nodes,
        i32::MIN,
        vec![(nodes[1], vec![event(V0, -1, ScenarioEventApply::EveryVisit)])],
    );
    assert_eq!(
        state.enter(&scenario, nodes[1]),
        Err(ScenarioError::Overflow(V0))
    );
}

#[test]
fn start_reports_overflow_of_its_own_events() {
    let (maze, nodes, _) = chain(2);
    let spec = ScenarioSpec {
        variables: vec![var(V0, i32::MAX)],
        node_events: vec![(nodes[0], vec![event(V0, 1, ScenarioEventApply::EveryVisit)])],
        edge_conditions: vec![],
        ..Default::default()
    };
    let scenario = resolve(&maze, &spec).unwrap();
    assert_eq!(
        PlayerState::start(&scenario, nodes[0]),
        Err(ScenarioError::Overflow(V0))
    );
}

#[test]
fn first_visit_events_stay_one_time_per_node_past_the_first_64_bits() {
    let (maze, nodes, _) = chain(70);
    let node_events = nodes
        .iter()
        .rev()
        .map(|&n| (n, vec![event(V0, 1, ScenarioEventApply::FirstVisit)]))
        .collect();
    let (scenario, mut state) = started(&maze, &nodes, 0, node_events);
    for &node in &nodes {
        state.enter(&scenario, node).unwrap();
        state.enter(&scenario, node).unwrap();
    }
    assert_eq!(state.value(&scenario, V0), Ok(70));
}

#[test]
fn condition_satisfied_checks_only_the_condition_and_defaults_to_true() {
    let (maze, nodes, edges) = chain(2);
    let spec = spec_with_condition(&nodes, cmp(V0, CmpOp::Ge, 1));
    let scenario = resolve(&maze, &spec).unwrap();
    let state = PlayerState::start(&scenario, nodes[0]).unwrap();
    assert_eq!(
        state.condition_satisfied(&scenario, &maze.graph, edges[0].0),
        Ok(false)
    );
    // An edge that never existed has no condition.
    assert_eq!(state.condition_satisfied(&scenario, &maze.graph, 9999), Ok(true));
}

#[test]
fn conditions_on_the_two_directions_of_a_two_way_passage_are_one_required_together() {
    let (maze, nodes, edges) = chain(2);
    assert_ne!(edges[0].0, edges[0].1);
    let spec = ScenarioSpec {
        variables: vec![var(V0, 0)],
        node_events: vec![],
        edge_conditions: vec![
            (key(nodes[0], nodes[1]), cmp(V0, CmpOp::Eq, 0)),
            (key(nodes[1], nodes[0]), cmp(V0, CmpOp::Eq, 1)),
        ],
        ..Default::default()
    };
    let scenario = resolve(&maze, &spec).unwrap();
    let state = PlayerState::start(&scenario, nodes[0]).unwrap();
    // One passage: both restrictions apply to both directions (V0 is 0, the second wants 1).
    assert_eq!(state.condition_satisfied(&scenario, &maze.graph, edges[0].0), Ok(false));
    assert_eq!(state.condition_satisfied(&scenario, &maze.graph, edges[0].1), Ok(false));
}

#[test]
fn a_condition_on_a_two_way_passage_holds_in_both_directions() {
    let (maze, nodes, edges) = chain(2);
    let spec = spec_with_condition(&nodes, cmp(V0, CmpOp::Ge, 1));
    let scenario = resolve(&maze, &spec).unwrap();
    let state = PlayerState::start(&scenario, nodes[0]).unwrap();
    assert_eq!(state.condition_satisfied(&scenario, &maze.graph, edges[0].0), Ok(false));
    assert_eq!(state.condition_satisfied(&scenario, &maze.graph, edges[0].1), Ok(false));
}

#[test]
fn resolve_maps_variable_ids_to_ascending_dense_indices() {
    let (maze, nodes, _) = chain(2);
    let spec = ScenarioSpec {
        variables: vec![var(ScenarioVarId(30), 3), var(ScenarioVarId(7), 1)],
        node_events: vec![],
        edge_conditions: vec![],
        ..Default::default()
    };
    let scenario = resolve(&maze, &spec).unwrap();
    let state = PlayerState::start(&scenario, nodes[0]).unwrap();
    assert_eq!(state.values(), &[1, 3]);
    assert_eq!(state.value(&scenario, ScenarioVarId(30)), Ok(3));
}

#[test]
fn resolve_rejects_duplicates_unknowns_and_missing_references() {
    let (maze, nodes, _) = chain(3);
    let ok_cond = cmp(V0, CmpOp::Eq, 0);
    let base = || spec_with_condition(&nodes, ok_cond.clone());

    let mut s = base();
    s.variables.push(var(V0, 1));
    assert_eq!(
        resolve(&maze, &s),
        Err(ScenarioConfigError::DuplicateVariable(V0))
    );

    let mut s = base();
    s.edge_conditions
        .push((key(nodes[0], nodes[1]), ok_cond.clone()));
    assert_eq!(
        resolve(&maze, &s),
        Err(ScenarioConfigError::DuplicatePassage)
    );

    let s = spec_with_condition(&nodes, cmp(ScenarioVarId(5), CmpOp::Eq, 0));
    assert_eq!(
        resolve(&maze, &s),
        Err(ScenarioConfigError::UnknownVariable(ScenarioVarId(5)))
    );

    let mut s = base();
    s.node_events.push((
        nodes[0],
        vec![event(ScenarioVarId(5), 1, ScenarioEventApply::EveryVisit)],
    ));
    assert_eq!(
        resolve(&maze, &s),
        Err(ScenarioConfigError::UnknownVariable(ScenarioVarId(5)))
    );

    let mut s = base();
    s.node_events
        .push((9_999, vec![event(V0, 1, ScenarioEventApply::EveryVisit)]));
    assert_eq!(
        resolve(&maze, &s),
        Err(ScenarioConfigError::UnknownNode(9_999))
    );

    // An entry without events still has to name a node of the field.
    let mut s = base();
    s.node_events.push((9_999, vec![]));
    assert_eq!(
        resolve(&maze, &s),
        Err(ScenarioConfigError::UnknownNode(9_999))
    );

    // No passage between non-neighbours, and none of the wrong kind.
    let mut s = base();
    s.edge_conditions = vec![(key(nodes[0], nodes[2]), ok_cond.clone())];
    assert_eq!(
        resolve(&maze, &s),
        Err(ScenarioConfigError::MissingEdge(key(nodes[0], nodes[2])))
    );
    let teleport = EdgeKey {
        kind: EdgeKind::Teleport,
        ..key(nodes[0], nodes[1])
    };
    s.edge_conditions = vec![(teleport, ok_cond)];
    assert_eq!(
        resolve(&maze, &s),
        Err(ScenarioConfigError::MissingEdge(teleport))
    );
}

#[test]
fn resolve_enforces_condition_depth_and_size_limits() {
    let (maze, nodes, _) = chain(2);
    let mut deep = cmp(V0, CmpOp::Eq, 0);
    for _ in 0..MAX_CONDITION_DEPTH - 1 {
        deep = Condition::Not(Box::new(deep));
    }
    assert!(resolve(&maze, &spec_with_condition(&nodes, deep.clone())).is_ok());
    let too_deep = Condition::Not(Box::new(deep));
    assert_eq!(
        resolve(&maze, &spec_with_condition(&nodes, too_deep)),
        Err(ScenarioConfigError::ConditionTooDeep)
    );

    let leaf = cmp(V0, CmpOp::Eq, 0);
    let wide_ok = Condition::All(vec![leaf.clone(); MAX_CONDITION_NODES - 1]);
    assert!(resolve(&maze, &spec_with_condition(&nodes, wide_ok)).is_ok());
    let too_wide = Condition::All(vec![leaf; MAX_CONDITION_NODES]);
    assert_eq!(
        resolve(&maze, &spec_with_condition(&nodes, too_wide)),
        Err(ScenarioConfigError::ConditionTooLarge)
    );
}

#[test]
fn resolve_enforces_variable_and_event_limits() {
    let (maze, nodes, _) = chain(2);
    let spec = ScenarioSpec {
        variables: (0..=MAX_VARIABLES as u32)
            .map(|i| var(ScenarioVarId(i), 0))
            .collect(),
        ..Default::default()
    };
    assert_eq!(
        resolve(&maze, &spec),
        Err(ScenarioConfigError::TooManyVariables)
    );

    let spec = ScenarioSpec {
        variables: vec![var(V0, 0)],
        node_events: vec![(
            nodes[0],
            vec![event(V0, 0, ScenarioEventApply::EveryVisit); MAX_EVENTS + 1],
        )],
        edge_conditions: vec![],
        ..Default::default()
    };
    assert_eq!(
        resolve(&maze, &spec),
        Err(ScenarioConfigError::TooManyEvents)
    );
}

#[test]
fn a_very_deep_condition_is_rejected_without_overflowing_the_stack() {
    let (maze, nodes, _) = chain(2);
    // Built iteratively and leaked: dropping a tree this deep would itself recurse.
    let mut deep = cmp(V0, CmpOp::Eq, 0);
    for _ in 0..50_000 {
        deep = Condition::Not(Box::new(deep));
    }
    let spec = spec_with_condition(&nodes, deep);
    assert_eq!(
        resolve(&maze, &spec),
        Err(ScenarioConfigError::ConditionTooDeep)
    );
    std::mem::forget(spec);
}

#[test]
fn empty_models_share_version_zero_and_resolved_ones_get_fresh_versions() {
    let (maze, nodes, _) = chain(2);
    assert_eq!(
        MazeScenario::default().version(),
        ScenarioVersion::EMPTY
    );
    let empty = resolve(&maze, &ScenarioSpec::default()).unwrap();
    assert_eq!(empty.version(), ScenarioVersion::EMPTY);
    let spec = spec_with_condition(&nodes, cmp(V0, CmpOp::Eq, 0));
    let a = resolve(&maze, &spec).unwrap();
    let b = resolve(&maze, &spec).unwrap();
    assert_ne!(a.version(), ScenarioVersion::EMPTY);
    assert_ne!(a.version(), b.version());
}

#[test]
fn state_of_another_model_is_stale() {
    let (maze, nodes, edges) = chain(2);
    let spec = spec_with_condition(&nodes, cmp(V0, CmpOp::Eq, 0));
    let a = resolve(&maze, &spec).unwrap();
    let b = resolve(&maze, &spec).unwrap();
    let mut state = PlayerState::start(&a, nodes[0]).unwrap();
    assert_eq!(state.enter(&b, nodes[1]), Err(ScenarioError::StaleState));
    assert_eq!(
        state.condition_satisfied(&b, &maze.graph, edges[0].0),
        Err(ScenarioError::StaleState)
    );
    assert_eq!(
        state.eval(&b, &cmp(V0, CmpOp::Eq, 0)),
        Err(ScenarioError::StaleState)
    );
    assert_eq!(state.value(&b, V0), Err(ScenarioError::StaleState));
}

#[test]
fn clone_keeps_the_version_so_a_draft_accepts_states_of_its_origin() {
    let (mut maze, nodes, _) = chain(2);
    maze.meta.scenario =
        resolve(&maze, &spec_with_condition(&nodes, cmp(V0, CmpOp::Eq, 0))).unwrap();
    let draft = maze.draft();
    assert_eq!(
        draft.meta.scenario.version(),
        maze.meta.scenario.version()
    );
    let state = PlayerState::start(&maze.meta.scenario, nodes[0]).unwrap();
    assert!(state.value(&draft.meta.scenario, V0).is_ok());
}

#[test]
fn independently_pruned_drafts_get_different_versions_and_reject_each_others_states() {
    let (mut maze, nodes, edges) = chain(3);
    let spec = ScenarioSpec {
        variables: vec![var(V0, 0)],
        node_events: vec![],
        edge_conditions: vec![
            (key(nodes[0], nodes[1]), cmp(V0, CmpOp::Eq, 0)),
            (key(nodes[1], nodes[2]), cmp(V0, CmpOp::Eq, 0)),
        ],
        ..Default::default()
    };
    maze.meta.scenario = resolve(&maze, &spec).unwrap();
    let mut left = maze.draft();
    let mut right = maze.draft();
    for edge in [edges[0].0, edges[0].1] {
        left.graph.remove_edge(edge);
    }
    for edge in [edges[1].0, edges[1].1] {
        right.graph.remove_edge(edge);
    }
    // One mutation each: a plain counter would give both the same value.
    assert_eq!(left.meta.scenario.prune_dangling(&left.graph), 1);
    assert_eq!(right.meta.scenario.prune_dangling(&right.graph), 1);
    assert_ne!(
        left.meta.scenario.version(),
        right.meta.scenario.version()
    );

    let left_state = PlayerState::start(&left.meta.scenario, nodes[0]).unwrap();
    assert_eq!(
        left_state.value(&right.meta.scenario, V0),
        Err(ScenarioError::StaleState)
    );
    assert_eq!(
        left_state.value(&maze.meta.scenario, V0),
        Err(ScenarioError::StaleState)
    );
}

#[test]
fn player_state_is_comparable_and_hashable_by_values_and_fired_bits() {
    let (maze, nodes, _) = chain(3);
    let (scenario, mut a) = started(
        &maze,
        &nodes,
        0,
        vec![(nodes[1], vec![event(V0, 1, ScenarioEventApply::FirstVisit)])],
    );
    let b = a.clone();
    let mut seen = HashSet::new();
    seen.insert(a.clone());
    assert!(seen.contains(&b));
    a.enter(&scenario, nodes[1]).unwrap();
    assert_ne!(a, b);
    assert!(!seen.contains(&a));
    // Same values again after the one-time event fired: a distinct state from a fresh one.
    let mut c = PlayerState::start(&scenario, nodes[0]).unwrap();
    c.enter(&scenario, nodes[1]).unwrap();
    assert_eq!(a, c);
}

#[test]
fn prune_dangling_is_a_no_op_for_an_empty_model_and_for_live_references() {
    let (maze, nodes, _) = chain(2);
    let mut empty = MazeScenario::default();
    assert_eq!(empty.prune_dangling(&maze.graph), 0);
    assert_eq!(empty.version(), ScenarioVersion::EMPTY);

    let spec = ScenarioSpec {
        variables: vec![var(V0, 0)],
        node_events: vec![(nodes[0], vec![event(V0, 1, ScenarioEventApply::EveryVisit)])],
        edge_conditions: vec![(key(nodes[0], nodes[1]), cmp(V0, CmpOp::Eq, 0))],
        ..Default::default()
    };
    let mut scenario = resolve(&maze, &spec).unwrap();
    let version = scenario.version();
    assert_eq!(scenario.prune_dangling(&maze.graph), 0);
    assert_eq!(scenario.version(), version);
}

#[test]
fn unrelated_removals_keep_the_remaining_conditions() {
    let (mut maze, nodes, edges) = chain(3);
    let spec = ScenarioSpec {
        variables: vec![var(V0, 0)],
        node_events: vec![],
        edge_conditions: vec![(key(nodes[0], nodes[1]), cmp(V0, CmpOp::Eq, 0))],
        ..Default::default()
    };
    maze.meta.scenario = resolve(&maze, &spec).unwrap();
    maze.graph.remove_edge(edges[1].0);
    assert_eq!(maze.meta.scenario.prune_dangling(&maze.graph), 0);
    assert!(maze.meta.scenario.edge_condition(&maze.graph, edges[0].0).is_some());
}

/// A condition on the first passage, an event on the second node, a condition on the second
/// passage. Both passages are two-way, so each condition covers both of its edges.
fn conditioned_chain() -> (Maze<SquareTessellation>, Vec<NodeId>, Vec<(EdgeId, EdgeId)>) {
    let (mut maze, nodes, edges) = chain(3);
    let spec = ScenarioSpec {
        variables: vec![var(V0, 0)],
        node_events: vec![(nodes[1], vec![event(V0, 1, ScenarioEventApply::EveryVisit)])],
        edge_conditions: vec![
            (key(nodes[0], nodes[1]), cmp(V0, CmpOp::Eq, 0)),
            (key(nodes[1], nodes[2]), cmp(V0, CmpOp::Ge, 1)),
        ],
        ..Default::default()
    };
    maze.meta.scenario = resolve(&maze, &spec).unwrap();
    (maze, nodes, edges)
}

/// Gives `node`'s cell a second node, so `node` itself can be removed (a cell keeps one).
fn add_sibling(maze: &mut Maze<SquareTessellation>, node: NodeId) {
    let level = maze.field.single_level_id();
    let cell = maze.field.cell_of(node).unwrap();
    maze.add_node_at_on_level(level, cell);
}

fn run(maze: &mut Maze<SquareTessellation>, commands: Vec<MutationCommand>) -> usize {
    crate::quality_control::apply_commands(maze, &PresetState::empty(), commands, None, None)
        .applied
}

fn has_condition(maze: &Maze<SquareTessellation>, edge: EdgeId) -> bool {
    maze.meta.scenario.edge_condition(&maze.graph, edge).is_some()
}

#[test]
fn remove_edge_keeps_the_condition_while_the_other_direction_remains() {
    let (mut maze, _, edges) = conditioned_chain();
    let before = maze.meta.scenario.version();
    assert_eq!(
        run(
            &mut maze,
            vec![MutationCommand::RemoveEdge { id: edges[0].0 }]
        ),
        1
    );
    assert!(has_condition(&maze, edges[0].1));
    assert!(has_condition(&maze, edges[1].0));
    assert_eq!(maze.meta.scenario.version(), before);
}

#[test]
fn removing_both_directions_drops_the_passage_condition() {
    let (mut maze, nodes, edges) = conditioned_chain();
    let before = maze.meta.scenario.version();
    run(
        &mut maze,
        vec![
            MutationCommand::RemoveEdge { id: edges[0].0 },
            MutationCommand::RemoveEdge { id: edges[0].1 },
        ],
    );
    assert!(has_condition(&maze, edges[1].0));
    assert_ne!(maze.meta.scenario.version(), before);
    let id = maze.graph.add_edge(nodes[0], nodes[1], EdgeKind::Basic);
    assert!(!has_condition(&maze, id));
}

#[test]
fn remove_edge_between_drops_its_condition() {
    let (mut maze, nodes, edges) = conditioned_chain();
    let command = MutationCommand::RemoveEdgeBetween {
        from: nodes[1],
        to: nodes[2],
    };
    assert_eq!(run(&mut maze, vec![command]), 1);
    assert!(!has_condition(&maze, edges[1].0));
    assert!(has_condition(&maze, edges[0].0));
}

#[test]
fn remove_edge_with_reverse_drops_both_directions() {
    let (mut maze, _, edges) = conditioned_chain();
    let command = MutationCommand::RemoveEdgeWithReverse { id: edges[0].0 };
    assert_eq!(run(&mut maze, vec![command]), 1);
    assert!(!has_condition(&maze, edges[0].0));
    assert!(!has_condition(&maze, edges[0].1));
    assert!(has_condition(&maze, edges[1].0));
}

#[test]
fn remove_teleport_and_vertical_passage_with_reverse_drop_both_directions() {
    let (mut maze, nodes, _) = chain(2);
    let (tp_ab, tp_ba) =
        maze.graph
            .build_initial_bidirectional_edge(nodes[0], nodes[1], EdgeKind::Teleport);
    let (vp_ab, vp_ba) =
        maze.graph
            .build_initial_bidirectional_edge(nodes[0], nodes[1], EdgeKind::VerticalPassage);
    let on = |kind, from, to| (EdgeKey { from, to, kind }, cmp(V0, CmpOp::Eq, 0));
    let spec = ScenarioSpec {
        variables: vec![var(V0, 0)],
        node_events: vec![],
        edge_conditions: vec![
            on(EdgeKind::Teleport, nodes[0], nodes[1]),
            on(EdgeKind::Teleport, nodes[1], nodes[0]),
            on(EdgeKind::VerticalPassage, nodes[0], nodes[1]),
            on(EdgeKind::VerticalPassage, nodes[1], nodes[0]),
        ],
        ..Default::default()
    };
    maze.meta.scenario = resolve(&maze, &spec).unwrap();

    run(
        &mut maze,
        vec![MutationCommand::RemoveTeleportWithReverse { id: tp_ab }],
    );
    assert!(!has_condition(&maze, tp_ab) && !has_condition(&maze, tp_ba));
    assert!(has_condition(&maze, vp_ab) && has_condition(&maze, vp_ba));

    run(
        &mut maze,
        vec![MutationCommand::RemoveVerticalPassageWithReverse { id: vp_ab }],
    );
    assert!(!has_condition(&maze, vp_ab) && !has_condition(&maze, vp_ba));
}

#[test]
fn remove_node_drops_its_events_and_every_condition_on_its_edges() {
    let (mut maze, nodes, edges) = conditioned_chain();
    add_sibling(&mut maze, nodes[1]);
    assert_eq!(
        run(
            &mut maze,
            vec![MutationCommand::RemoveNode { node: nodes[1] }]
        ),
        1
    );
    assert!(maze.meta.scenario.node_events(nodes[1]).is_empty());
    for (ab, ba) in edges {
        assert!(!has_condition(&maze, ab) && !has_condition(&maze, ba));
    }
    assert!(!maze.meta.scenario.has_references());
}

#[test]
fn replace_point_nodes_drops_the_old_nodes_conditions_and_new_nodes_do_not_inherit() {
    let (mut maze, nodes, edges) = conditioned_chain();
    let command = MutationCommand::ReplacePointNodes {
        at: nodes[1],
        nodes: vec![vec![SplitNodeEdge {
            target: nodes[0],
            direction: SplitNodeEdgeDirection::Passage,
            kind: EdgeKind::Basic,
        }]],
    };
    assert_eq!(run(&mut maze, vec![command]), 1);
    assert!(maze.meta.scenario.node_events(nodes[1]).is_empty());
    for (ab, ba) in edges {
        assert!(!has_condition(&maze, ab) && !has_condition(&maze, ba));
    }
    assert!(!maze.meta.scenario.has_references());
}

#[test]
fn a_declined_removal_leaves_conditions_and_version_alone() {
    let (mut maze, nodes, edges) = conditioned_chain();
    let before = maze.meta.scenario.clone();
    let mut preset = PresetState::empty();
    preset.preset_edges.insert((nodes[0], nodes[1]));
    let outcome = crate::quality_control::apply_commands(
        &mut maze,
        &preset,
        vec![
            MutationCommand::RemoveEdge { id: edges[0].0 },
            MutationCommand::RemoveEdge { id: 9_999 },
        ],
        None,
        None,
    );
    assert_eq!(outcome.applied, 0);
    assert_eq!(maze.meta.scenario, before);
}

#[test]
fn removing_and_re_adding_an_edge_does_not_bring_its_condition_back() {
    let (mut maze, nodes, edges) = conditioned_chain();
    run(
        &mut maze,
        vec![
            MutationCommand::RemoveEdge { id: edges[0].0 },
            MutationCommand::RemoveEdge { id: edges[0].1 },
            MutationCommand::AddDirectedEdge {
                from: nodes[0],
                to: nodes[1],
            },
        ],
    );
    let new_id = maze
        .graph
        .edge_between_kind(nodes[0], nodes[1], &EdgeKind::Basic)
        .unwrap();
    assert_ne!(new_id, edges[0].0);
    assert!(!has_condition(&maze, new_id));
}

#[test]
fn adding_edges_and_setting_endpoints_never_prune() {
    let (mut maze, nodes, edges) = conditioned_chain();
    let before = maze.meta.scenario.version();
    run(
        &mut maze,
        vec![
            MutationCommand::AddDirectedTeleport {
                from: nodes[0],
                to: nodes[2],
            },
            MutationCommand::SetStart(nodes[0]),
            MutationCommand::SetFinish(nodes[2]),
        ],
    );
    assert_eq!(maze.meta.scenario.version(), before);
    assert!(has_condition(&maze, edges[0].0));
}

#[test]
fn atomic_group_prunes_when_it_commits_and_leaves_conditions_when_it_is_declined() {
    let (mut maze, _, edges) = conditioned_chain();
    let committed = MutationCommand::Atomic {
        commands: vec![
            MutationCommand::RemoveEdge { id: edges[0].0 },
            MutationCommand::RemoveEdge { id: edges[1].0 },
        ],
    };
    assert_eq!(run(&mut maze, vec![committed]), 1);
    assert!(!has_condition(&maze, edges[0].0));
    assert!(!has_condition(&maze, edges[1].0));
    assert!(has_condition(&maze, edges[0].1));

    let (mut maze, _, edges) = conditioned_chain();
    let before = maze.meta.scenario.clone();
    let declined = MutationCommand::Atomic {
        commands: vec![
            MutationCommand::RemoveEdge { id: edges[0].0 },
            MutationCommand::RemoveEdge { id: 9_999 },
        ],
    };
    assert_eq!(run(&mut maze, vec![declined]), 0);
    assert_eq!(maze.meta.scenario, before);
    assert!(maze.graph.edge(edges[0].0).is_some());
}

#[test]
fn remove_node_at_prunes_the_nodes_conditions() {
    let (mut maze, nodes, edges) = conditioned_chain();
    add_sibling(&mut maze, nodes[1]);
    maze.remove_node_at(nodes[1]);
    assert!(maze.meta.scenario.node_events(nodes[1]).is_empty());
    assert!(!has_condition(&maze, edges[0].0));
    assert!(!maze.meta.scenario.has_references());
}

#[test]
fn removals_on_a_maze_without_conditions_are_untouched() {
    let (mut maze, nodes, edges) = chain(3);
    assert_eq!(
        run(
            &mut maze,
            vec![MutationCommand::RemoveEdge { id: edges[0].0 }]
        ),
        1
    );
    assert_eq!(maze.meta.scenario.version(), ScenarioVersion::EMPTY);
    add_sibling(&mut maze, nodes[2]);
    maze.remove_node_at(nodes[2]);
    assert_eq!(maze.meta.scenario, MazeScenario::default());
}

// --- Editing a spec -------------------------------------------------------------------------

/// A spec over plain `u8` node names: the editor needs no field or graph.
type Doc = ScenarioSpec<u8>;

fn pkey(from: u8, to: u8) -> EdgeKey<u8> {
    EdgeKey {
        from,
        to,
        kind: EdgeKind::Basic,
    }
}

/// Distinct passages, no two of them one passage in opposite directions: `from` stays below 128
/// and `to` at 128 or above, 128 x 128 pairs in all, enough for `MAX_PASSAGES`.
fn pkey_nth(n: usize) -> EdgeKey<u8> {
    pkey((n / 128) as u8, 128 + (n % 128) as u8)
}

/// A condition of exactly `nodes` tree nodes (a root `All` over `nodes - 1` comparisons).
fn wide_condition(nodes: usize) -> Condition {
    Condition::All(vec![cmp(V0, CmpOp::Eq, 0); nodes - 1])
}

fn eff(id: u32, var: ScenarioVarId) -> ScenarioEvent {
    ScenarioEvent {
        id: ScenarioEventId(id),
        var,
        delta: 1,
        apply: ScenarioEventApply::EveryVisit,
    }
}

#[test]
fn ids_are_issued_from_the_spec_and_never_handed_out_again() {
    let mut doc = Doc::default();
    let a = doc.add_variable(1).unwrap();
    let b = doc.add_variable(2).unwrap();
    assert_eq!((a, b), (ScenarioVarId(0), ScenarioVarId(1)));
    doc.remove_variable(b).unwrap();
    // The highest id is gone, yet its number is not recycled.
    assert_eq!(doc.add_variable(3).unwrap(), ScenarioVarId(2));

    let e0 = doc.add_event(1, a, 1, ScenarioEventApply::EveryVisit).unwrap();
    doc.remove_event(e0).unwrap();
    let e1 = doc.add_event(1, a, 1, ScenarioEventApply::EveryVisit).unwrap();
    assert_eq!((e0, e1), (ScenarioEventId(0), ScenarioEventId(1)));
}

#[test]
fn a_lagging_counter_catches_up_with_the_ids_in_use() {
    let mut doc = Doc {
        variables: vec![var(ScenarioVarId(7), 0)],
        node_events: vec![(1, vec![eff(4, ScenarioVarId(7))])],
        ..Default::default()
    };
    assert_eq!(doc.add_variable(0).unwrap(), ScenarioVarId(8));
    let id = doc
        .add_event(2, ScenarioVarId(7), 1, ScenarioEventApply::EveryVisit)
        .unwrap();
    assert_eq!(id, ScenarioEventId(5));
    assert_eq!((doc.next_variable_id, doc.next_event_id), (9, 6));
}

#[test]
fn an_exhausted_counter_is_an_error_not_a_panic_and_changes_nothing() {
    let mut doc = Doc {
        variables: vec![var(ScenarioVarId(u32::MAX), 0)],
        ..Default::default()
    };
    let before = doc.clone();
    assert_eq!(doc.add_variable(0), Err(ScenarioEditError::IdsExhausted));
    assert_eq!(doc, before);

    let mut doc = Doc {
        variables: vec![var(V0, 0)],
        next_event_id: u64::from(u32::MAX),
        ..Default::default()
    };
    // The last representable id is still issued, the next one is refused.
    assert_eq!(
        doc.add_event(1, V0, 1, ScenarioEventApply::EveryVisit).unwrap(),
        ScenarioEventId(u32::MAX)
    );
    assert_eq!(
        doc.add_event(1, V0, 1, ScenarioEventApply::EveryVisit),
        Err(ScenarioEditError::IdsExhausted)
    );
}

#[test]
fn set_variable_initial_changes_only_that_variable() {
    let mut doc = Doc::default();
    let a = doc.add_variable(1).unwrap();
    let b = doc.add_variable(2).unwrap();
    doc.set_variable_initial(a, 9).unwrap();
    assert_eq!(doc.variables, vec![var(a, 9), var(b, 2)]);
    assert_eq!(
        doc.set_variable_initial(ScenarioVarId(5), 0),
        Err(ScenarioEditError::Invalid(
            ScenarioConfigError::UnknownVariable(ScenarioVarId(5))
        ))
    );
}

#[test]
fn events_keep_application_order_and_update_in_place() {
    let mut doc = Doc::default();
    let v = doc.add_variable(0).unwrap();
    let first = doc.add_event(1, v, 1, ScenarioEventApply::EveryVisit).unwrap();
    let other_node = doc.add_event(2, v, 5, ScenarioEventApply::EveryVisit).unwrap();
    let second = doc.add_event(1, v, 2, ScenarioEventApply::EveryVisit).unwrap();

    doc.update_event(first, -4, ScenarioEventApply::FirstVisit)
        .unwrap();

    let ids = |doc: &Doc, node: u8| -> Vec<ScenarioEventId> {
        let (_, events) = doc.node_events.iter().find(|(n, _)| *n == node).unwrap();
        events.iter().map(|e| e.id).collect()
    };
    assert_eq!(ids(&doc, 1), vec![first, second]);
    assert_eq!(ids(&doc, 2), vec![other_node]);
    let updated = &doc.node_events[0].1[0];
    assert_eq!(
        (updated.delta, updated.apply),
        (-4, ScenarioEventApply::FirstVisit)
    );
    assert_eq!(updated.var, v);
    assert_eq!(
        doc.update_event(ScenarioEventId(99), 0, ScenarioEventApply::EveryVisit),
        Err(ScenarioEditError::UnknownEvent(ScenarioEventId(99)))
    );
}

#[test]
fn removing_the_last_event_of_a_node_drops_its_entry() {
    let mut doc = Doc::default();
    let v = doc.add_variable(0).unwrap();
    let a = doc.add_event(1, v, 1, ScenarioEventApply::EveryVisit).unwrap();
    let b = doc.add_event(2, v, 1, ScenarioEventApply::EveryVisit).unwrap();
    doc.remove_event(a).unwrap();
    assert_eq!(doc.node_events.len(), 1);
    assert_eq!(doc.node_events[0].0, 2);
    assert_eq!(
        doc.remove_event(a),
        Err(ScenarioEditError::UnknownEvent(a))
    );
    doc.remove_event(b).unwrap();
    assert!(doc.node_events.is_empty());
}

#[test]
fn removing_a_variable_takes_its_events_and_every_condition_that_mentions_it() {
    let mut doc = Doc::default();
    let keep = doc.add_variable(0).unwrap();
    let gone = doc.add_variable(0).unwrap();
    let on_gone_1 = doc.add_event(1, gone, 1, ScenarioEventApply::EveryVisit).unwrap();
    let on_keep = doc.add_event(1, keep, 1, ScenarioEventApply::EveryVisit).unwrap();
    let on_gone_2 = doc.add_event(2, gone, 1, ScenarioEventApply::EveryVisit).unwrap();
    // `gone` is buried two levels deep: the whole condition still goes.
    let deep = Condition::All(vec![
        cmp(keep, CmpOp::Ge, 0),
        Condition::Not(Box::new(Condition::Any(vec![cmp(gone, CmpOp::Eq, 1)]))),
    ]);
    doc.set_passage_condition(pkey(1, 2), deep).unwrap();
    doc.set_passage_condition(pkey(2, 3), cmp(keep, CmpOp::Lt, 3))
        .unwrap();
    doc.set_passage_condition(pkey(1, 3), cmp(gone, CmpOp::Ne, 0))
        .unwrap();

    let removed = doc.remove_variable(gone).unwrap();

    assert_eq!(removed.events, vec![on_gone_1, on_gone_2]);
    assert_eq!(removed.passages, vec![pkey(1, 2), pkey(1, 3)]);
    assert_eq!(doc.variables, vec![var(keep, 0)]);
    // Node 2 held only a `gone` event, so its entry went with it.
    assert_eq!(doc.node_events.len(), 1);
    let left: Vec<_> = doc.node_events[0].1.iter().map(|e| e.id).collect();
    assert_eq!(left, vec![on_keep]);
    assert_eq!(
        doc.edge_conditions,
        vec![(pkey(2, 3), cmp(keep, CmpOp::Lt, 3))]
    );
    assert_eq!(doc.validate(), Ok(()));
    assert_eq!(
        doc.remove_variable(gone),
        Err(ScenarioEditError::Invalid(
            ScenarioConfigError::UnknownVariable(gone)
        ))
    );
}

#[test]
fn a_passage_condition_is_replaced_in_place_and_removed_by_key() {
    let mut doc = Doc::default();
    let v = doc.add_variable(0).unwrap();
    doc.set_passage_condition(pkey(1, 2), cmp(v, CmpOp::Eq, 1))
        .unwrap();
    doc.set_passage_condition(pkey(2, 3), cmp(v, CmpOp::Eq, 2))
        .unwrap();
    doc.set_passage_condition(pkey(1, 2), cmp(v, CmpOp::Eq, 7))
        .unwrap();
    assert_eq!(
        doc.edge_conditions,
        vec![
            (pkey(1, 2), cmp(v, CmpOp::Eq, 7)),
            (pkey(2, 3), cmp(v, CmpOp::Eq, 2))
        ]
    );
    // The reverse direction names the same passage.
    doc.remove_passage_condition(&pkey(2, 1)).unwrap();
    assert_eq!(doc.edge_conditions.len(), 1);
    assert_eq!(
        doc.remove_passage_condition(&pkey(1, 2)),
        Err(ScenarioEditError::UnknownPassage)
    );
}

#[test]
fn a_refused_edit_leaves_the_spec_untouched() {
    let mut doc = Doc::default();
    let v = doc.add_variable(0).unwrap();
    doc.add_event(1, v, 1, ScenarioEventApply::EveryVisit).unwrap();
    doc.set_passage_condition(pkey(1, 2), cmp(v, CmpOp::Eq, 1))
        .unwrap();
    let before = doc.clone();

    let unknown = ScenarioVarId(40);
    assert!(
        doc.add_event(1, unknown, 1, ScenarioEventApply::EveryVisit)
            .is_err()
    );
    assert!(
        doc.set_passage_condition(pkey(3, 4), cmp(unknown, CmpOp::Eq, 0))
            .is_err()
    );
    let mut chain = cmp(v, CmpOp::Eq, 0);
    for _ in 0..MAX_CONDITION_DEPTH {
        chain = Condition::Not(Box::new(chain));
    }
    assert_eq!(
        doc.set_passage_condition(pkey(3, 4), chain),
        Err(ScenarioEditError::Invalid(
            ScenarioConfigError::ConditionTooDeep
        ))
    );
    assert_eq!(
        doc.set_passage_condition(pkey(3, 4), wide_condition(MAX_CONDITION_NODES + 1)),
        Err(ScenarioEditError::Invalid(
            ScenarioConfigError::ConditionTooLarge
        ))
    );
    assert_eq!(doc, before);
}

#[test]
fn the_count_limits_stop_an_edit_that_would_cross_them() {
    let mut doc = Doc::default();
    for _ in 0..MAX_VARIABLES {
        doc.add_variable(0).unwrap();
    }
    assert_eq!(
        doc.add_variable(0),
        Err(ScenarioEditError::Invalid(
            ScenarioConfigError::TooManyVariables
        ))
    );

    for n in 0..MAX_EVENTS {
        doc.add_event((n % 200) as u8, V0, 1, ScenarioEventApply::EveryVisit)
            .unwrap();
    }
    assert_eq!(
        doc.add_event(0, V0, 1, ScenarioEventApply::EveryVisit),
        Err(ScenarioEditError::Invalid(
            ScenarioConfigError::TooManyEvents
        ))
    );
}

#[test]
fn the_total_condition_size_is_capped_across_passages() {
    let mut doc = Doc::default();
    doc.add_variable(0).unwrap();
    let fits = MAX_TOTAL_CONDITION_NODES / MAX_CONDITION_NODES;
    for n in 0..fits {
        doc.set_passage_condition(pkey_nth(n), wide_condition(MAX_CONDITION_NODES))
            .unwrap();
    }
    assert_eq!(
        doc.set_passage_condition(pkey_nth(fits), wide_condition(MAX_CONDITION_NODES)),
        Err(ScenarioEditError::Invalid(
            ScenarioConfigError::TooManyConditionNodes
        ))
    );
}

#[test]
fn the_passage_count_is_capped() {
    let mut doc = Doc::default();
    doc.add_variable(0).unwrap();
    doc.edge_conditions = (0..MAX_PASSAGES)
        .map(|n| (pkey_nth(n), cmp(V0, CmpOp::Eq, 0)))
        .collect();
    assert_eq!(doc.validate(), Ok(()));
    assert_eq!(
        doc.set_passage_condition(pkey_nth(MAX_PASSAGES), cmp(V0, CmpOp::Eq, 0)),
        Err(ScenarioEditError::Invalid(
            ScenarioConfigError::TooManyPassages
        ))
    );
}

#[test]
fn validate_rejects_a_spec_built_by_hand_around_the_edit_api() {
    let base = || Doc {
        variables: vec![var(V0, 0)],
        ..Default::default()
    };

    let mut doc = base();
    doc.node_events = vec![(1, vec![eff(3, V0)]), (2, vec![eff(3, V0)])];
    assert_eq!(
        doc.validate(),
        Err(ScenarioConfigError::DuplicateEvent(ScenarioEventId(3)))
    );

    let mut doc = base();
    doc.node_events = vec![(1, vec![eff(0, V1)])];
    assert_eq!(
        doc.validate(),
        Err(ScenarioConfigError::UnknownVariable(V1))
    );

    let mut doc = base();
    doc.variables.push(var(V0, 5));
    assert_eq!(
        doc.validate(),
        Err(ScenarioConfigError::DuplicateVariable(V0))
    );

    let mut doc = base();
    doc.edge_conditions = vec![
        (pkey(1, 2), cmp(V0, CmpOp::Eq, 0)),
        (pkey(1, 2), cmp(V0, CmpOp::Eq, 1)),
    ];
    assert_eq!(doc.validate(), Err(ScenarioConfigError::DuplicatePassage));

    let mut doc = base();
    doc.edge_conditions = vec![(pkey(1, 2), cmp(V1, CmpOp::Eq, 0))];
    assert_eq!(
        doc.validate(),
        Err(ScenarioConfigError::UnknownVariable(V1))
    );
}

#[test]
fn normalize_merges_repeated_nodes_drops_empty_entries_and_keeps_first_appearance_order() {
    let mut doc = Doc {
        variables: vec![var(V0, 0)],
        node_events: vec![
            (5, vec![eff(0, V0)]),
            (3, vec![]),
            (7, vec![eff(1, V0)]),
            (5, vec![eff(2, V0)]),
        ],
        ..Default::default()
    };
    doc.normalize();
    assert_eq!(
        doc.node_events,
        vec![(5, vec![eff(0, V0), eff(2, V0)]), (7, vec![eff(1, V0)])]
    );
    assert_eq!((doc.next_variable_id, doc.next_event_id), (1, 3));
}

#[test]
fn resolve_runs_the_same_validation_as_the_editor() {
    let (maze, nodes, _) = chain(3);
    let spec = ScenarioSpec {
        variables: vec![var(V0, 0)],
        node_events: vec![(nodes[0], vec![eff(1, V0)]), (nodes[1], vec![eff(1, V0)])],
        ..Default::default()
    };
    assert_eq!(
        resolve(&maze, &spec),
        Err(ScenarioConfigError::DuplicateEvent(ScenarioEventId(1)))
    );
}

#[test]
fn the_editor_works_on_the_resolved_node_type_too() {
    let (maze, nodes, _) = chain(2);
    let mut spec = ScenarioSpec::<NodeId>::default();
    let v = spec.add_variable(0).unwrap();
    spec.add_event(nodes[1], v, 1, ScenarioEventApply::EveryVisit)
        .unwrap();
    spec.set_passage_condition(key(nodes[0], nodes[1]), cmp(v, CmpOp::Ge, 1))
        .unwrap();
    assert!(resolve(&maze, &spec).is_ok());
}

// --- Passage events ------------------------------------------------------------------------

/// Spec over the first two nodes of a chain: a passage event on `0 -> 1`, a node event on `1`.
fn passage_event_spec(
    nodes: &[NodeId],
    on_edge: Vec<ScenarioEvent>,
    on_node: Vec<ScenarioEvent>,
) -> ScenarioSpec {
    ScenarioSpec {
        variables: vec![var(V0, 0)],
        node_events: vec![(nodes[1], on_node)],
        edge_events: vec![(key(nodes[0], nodes[1]), on_edge)],
        ..Default::default()
    }
}

#[test]
fn traverse_applies_the_passage_events_and_then_the_target_nodes() {
    let (maze, nodes, edges) = chain(2);
    let spec = passage_event_spec(
        &nodes,
        vec![event(V0, 10, ScenarioEventApply::EveryVisit)],
        vec![event(V0, 1, ScenarioEventApply::EveryVisit)],
    );
    let scenario = resolve(&maze, &spec).unwrap();
    assert_eq!(scenario.edge_events(&maze.graph, edges[0].0).len(), 1);
    // The passage is two-way: the way back is the same passage and carries the same event.
    assert_eq!(scenario.edge_events(&maze.graph, edges[0].1).len(), 1);

    let mut state = PlayerState::start(&scenario, nodes[0]).unwrap();
    state.traverse(&scenario, &maze.graph, edges[0].0, nodes[1]).unwrap();
    assert_eq!(state.value(&scenario, V0).unwrap(), 11);
    // Back to node 0, which has no event of its own: only the passage's applies.
    state.traverse(&scenario, &maze.graph, edges[0].1, nodes[0]).unwrap();
    assert_eq!(state.value(&scenario, V0).unwrap(), 21);
    state.traverse(&scenario, &maze.graph, edges[0].0, nodes[1]).unwrap();
    assert_eq!(state.value(&scenario, V0).unwrap(), 32);
}

#[test]
fn a_two_way_passage_event_is_shared_whichever_direction_names_it() {
    let (maze, nodes, edges) = chain(2);
    let on_forward = ScenarioSpec {
        variables: vec![var(V0, 0)],
        edge_events: vec![(
            key(nodes[0], nodes[1]),
            vec![event(V0, 7, ScenarioEventApply::EveryVisit)],
        )],
        ..Default::default()
    };
    let on_backward = ScenarioSpec {
        edge_events: vec![(
            key(nodes[1], nodes[0]),
            vec![event(V0, 7, ScenarioEventApply::EveryVisit)],
        )],
        ..on_forward.clone()
    };
    for spec in [on_forward, on_backward] {
        let scenario = resolve(&maze, &spec).unwrap();
        assert_eq!(scenario.edge_events(&maze.graph, edges[0].0).len(), 1);
        assert_eq!(scenario.edge_events(&maze.graph, edges[0].1).len(), 1);
        // Feeding the spec back gives an equal model, version aside.
        let again = resolve(&maze, &scenario.to_spec(&maze.graph)).unwrap();
        assert_eq!(again.edge_events(&maze.graph, edges[0].1), scenario.edge_events(&maze.graph, edges[0].1));
    }
}

#[test]
fn a_two_way_first_visit_passage_event_fires_once_in_total() {
    let (maze, nodes, edges) = chain(2);
    let spec = passage_event_spec(
        &nodes,
        vec![event(V0, 5, ScenarioEventApply::FirstVisit)],
        vec![],
    );
    let scenario = resolve(&maze, &spec).unwrap();
    let mut state = PlayerState::start(&scenario, nodes[0]).unwrap();
    state.traverse(&scenario, &maze.graph, edges[0].1, nodes[0]).unwrap();
    assert_eq!(state.value(&scenario, V0).unwrap(), 5);
    state.traverse(&scenario, &maze.graph, edges[0].0, nodes[1]).unwrap();
    state.traverse(&scenario, &maze.graph, edges[0].1, nodes[0]).unwrap();
    assert_eq!(state.value(&scenario, V0).unwrap(), 5);
}

#[test]
fn a_two_way_passage_that_loses_a_direction_keeps_its_event_on_the_other() {
    let (mut maze, nodes, edges) = chain(2);
    let spec = passage_event_spec(
        &nodes,
        vec![event(V0, 5, ScenarioEventApply::FirstVisit)],
        vec![],
    );
    maze.meta.scenario = resolve(&maze, &spec).unwrap();
    // The lower edge goes: the event moves to the one left.
    maze.graph.remove_edge(edges[0].0);
    maze.meta.scenario.prune_dangling(&maze.graph);
    assert_eq!(maze.meta.scenario.edge_events(&maze.graph, edges[0].1).len(), 1);
    let scenario = &maze.meta.scenario;
    let mut state = PlayerState::start(scenario, nodes[1]).unwrap();
    state.traverse(scenario, &maze.graph, edges[0].1, nodes[0]).unwrap();
    state.traverse(scenario, &maze.graph, edges[0].1, nodes[0]).unwrap();
    assert_eq!(state.value(scenario, V0).unwrap(), 5);
}

#[test]
fn a_one_way_passage_keeps_its_own_direction() {
    let (mut maze, nodes, edges) = chain(2);
    maze.graph.remove_edge(edges[0].1);
    let spec = passage_event_spec(
        &nodes,
        vec![event(V0, 5, ScenarioEventApply::EveryVisit)],
        vec![],
    );
    let scenario = resolve(&maze, &spec).unwrap();
    assert_eq!(scenario.edge_events(&maze.graph, edges[0].0).len(), 1);
    assert!(scenario.edge_events(&maze.graph, edges[0].1).is_empty());
}

#[test]
fn a_reverse_edge_added_later_joins_the_passage_event() {
    let (mut maze, nodes, edges) = chain(2);
    maze.graph.remove_edge(edges[0].1);
    let spec = passage_event_spec(
        &nodes,
        vec![event(V0, 5, ScenarioEventApply::EveryVisit)],
        vec![],
    );
    maze.meta.scenario = resolve(&maze, &spec).unwrap();
    let reverse = maze.graph.add_edge(nodes[1], nodes[0], EdgeKind::Basic);
    assert_eq!(maze.meta.scenario.edge_events(&maze.graph, reverse).len(), 1);
}

#[test]
fn a_turned_around_one_way_passage_keeps_its_event() {
    let (mut maze, nodes, edges) = chain(2);
    maze.graph.remove_edge(edges[0].1);
    let spec = passage_event_spec(
        &nodes,
        vec![event(V0, 5, ScenarioEventApply::EveryVisit)],
        vec![],
    );
    maze.meta.scenario = resolve(&maze, &spec).unwrap();
    maze.graph.remove_edge(edges[0].0);
    let turned = maze.graph.add_edge(nodes[1], nodes[0], EdgeKind::Basic);
    maze.meta.scenario.prune_dangling(&maze.graph);
    assert_eq!(maze.meta.scenario.edge_events(&maze.graph, turned).len(), 1);
    // A spec naming the old direction still resolves against the turned passage.
    assert!(resolve(&maze, &spec).is_ok());
}

#[test]
fn edits_find_a_two_way_passage_by_either_direction() {
    let mut doc: ScenarioSpec = ScenarioSpec::default();
    let v = doc.add_variable(0).unwrap();
    doc.add_passage_event(key(1, 2), v, 1, ScenarioEventApply::EveryVisit)
        .unwrap();
    doc.add_passage_event(key(2, 1), v, 2, ScenarioEventApply::EveryVisit)
        .unwrap();
    assert_eq!(doc.edge_events.len(), 1);
    assert_eq!(doc.edge_events[0].1.len(), 2);

    doc.set_passage_condition(key(1, 2), cmp(V0, CmpOp::Eq, 0)).unwrap();
    doc.set_passage_condition(key(2, 1), cmp(V0, CmpOp::Eq, 1)).unwrap();
    assert_eq!(doc.edge_conditions.len(), 1);
    doc.remove_passage_condition(&key(2, 1)).unwrap();
    assert!(doc.edge_conditions.is_empty());

}

#[test]
fn enter_ignores_passage_events() {
    let (maze, nodes, _) = chain(2);
    let spec = passage_event_spec(
        &nodes,
        vec![event(V0, 10, ScenarioEventApply::EveryVisit)],
        vec![event(V0, 1, ScenarioEventApply::EveryVisit)],
    );
    let scenario = resolve(&maze, &spec).unwrap();
    let mut state = PlayerState::start(&scenario, nodes[0]).unwrap();
    state.enter(&scenario, nodes[1]).unwrap();
    assert_eq!(state.value(&scenario, V0).unwrap(), 1);
}

#[test]
fn a_first_visit_passage_event_fires_once_per_passage_independent_of_the_node() {
    let (maze, nodes, edges) = chain(3);
    let spec = ScenarioSpec {
        variables: vec![var(V0, 0)],
        node_events: vec![(nodes[1], vec![event(V0, 1, ScenarioEventApply::FirstVisit)])],
        edge_events: vec![
            (
                key(nodes[0], nodes[1]),
                vec![event(V0, 100, ScenarioEventApply::FirstVisit)],
            ),
            (
                key(nodes[2], nodes[1]),
                vec![event(V0, 1000, ScenarioEventApply::FirstVisit)],
            ),
        ],
        ..Default::default()
    };
    let scenario = resolve(&maze, &spec).unwrap();
    let mut state = PlayerState::start(&scenario, nodes[0]).unwrap();
    let value = |s: &PlayerState| s.value(&scenario, V0).unwrap();

    state.traverse(&scenario, &maze.graph, edges[0].0, nodes[1]).unwrap();
    assert_eq!(value(&state), 101);
    // Same passage again: nothing is left to fire, the node's bit is spent as well.
    state.traverse(&scenario, &maze.graph, edges[0].0, nodes[1]).unwrap();
    assert_eq!(value(&state), 101);
    // The other passage into the same node has its own bit; the node's is spent.
    state.traverse(&scenario, &maze.graph, edges[1].1, nodes[1]).unwrap();
    assert_eq!(value(&state), 1101);
    state.traverse(&scenario, &maze.graph, edges[1].1, nodes[1]).unwrap();
    assert_eq!(value(&state), 1101);
}

#[test]
fn a_passage_with_only_every_visit_events_takes_no_bit() {
    let (maze, nodes, edges) = chain(2);
    let spec = passage_event_spec(&nodes, vec![event(V0, 5, ScenarioEventApply::EveryVisit)], vec![]);
    let scenario = resolve(&maze, &spec).unwrap();
    let fresh = PlayerState::start(&scenario, nodes[0]).unwrap();
    let mut state = fresh.clone();
    state.traverse(&scenario, &maze.graph, edges[0].0, nodes[1]).unwrap();
    assert_eq!(state.fired, fresh.fired);
}

#[test]
fn an_overflow_in_the_node_events_undoes_the_passage_events_too() {
    let (maze, nodes, edges) = chain(2);
    let spec = ScenarioSpec {
        variables: vec![var(V0, i32::MAX - 5), var(V1, 0)],
        node_events: vec![(nodes[1], vec![event(V0, 10, ScenarioEventApply::EveryVisit)])],
        edge_events: vec![(
            key(nodes[0], nodes[1]),
            vec![
                event(V1, 7, ScenarioEventApply::FirstVisit),
                event(V0, 1, ScenarioEventApply::EveryVisit),
            ],
        )],
        ..Default::default()
    };
    let scenario = resolve(&maze, &spec).unwrap();
    let mut state = PlayerState::start(&scenario, nodes[0]).unwrap();
    let before = state.clone();
    assert_eq!(
        state.traverse(&scenario, &maze.graph, edges[0].0, nodes[1]),
        Err(ScenarioError::Overflow(V0))
    );
    assert_eq!(state, before);
}

#[test]
fn resolve_rejects_passage_events_on_unknown_nodes_and_missing_passages() {
    let (maze, nodes, _) = chain(3);
    let missing = key(nodes[0], nodes[2]);
    let spec = ScenarioSpec {
        variables: vec![var(V0, 0)],
        edge_events: vec![(missing, vec![event(V0, 1, ScenarioEventApply::EveryVisit)])],
        ..Default::default()
    };
    assert_eq!(
        resolve(&maze, &spec).unwrap_err(),
        ScenarioConfigError::MissingEdge(missing)
    );

    let stranger: NodeId = u64::MAX;
    let spec = ScenarioSpec {
        variables: vec![var(V0, 0)],
        edge_events: vec![(
            key(nodes[0], stranger),
            vec![event(V0, 1, ScenarioEventApply::EveryVisit)],
        )],
        ..Default::default()
    };
    assert_eq!(
        resolve(&maze, &spec).unwrap_err(),
        ScenarioConfigError::UnknownNode(stranger)
    );
}

#[test]
fn a_passage_event_alone_makes_the_model_reference_something() {
    let (maze, nodes, _) = chain(2);
    let spec = passage_event_spec(&nodes, vec![event(V0, 1, ScenarioEventApply::EveryVisit)], vec![]);
    let spec = ScenarioSpec {
        node_events: vec![],
        ..spec
    };
    assert!(resolve(&maze, &spec).unwrap().has_references());
}

#[test]
fn removing_a_passage_drops_its_events_and_recomputes_the_first_visit_bits() {
    let (mut maze, nodes, edges) = chain(3);
    let spec = ScenarioSpec {
        variables: vec![var(V0, 0)],
        edge_events: vec![
            (
                key(nodes[0], nodes[1]),
                vec![event(V0, 1, ScenarioEventApply::FirstVisit)],
            ),
            (
                key(nodes[1], nodes[2]),
                vec![event(V0, 10, ScenarioEventApply::FirstVisit)],
            ),
        ],
        ..Default::default()
    };
    maze.meta.scenario = resolve(&maze, &spec).unwrap();
    let before = maze.meta.scenario.version();

    maze.graph.remove_edge(edges[0].0);
    maze.graph.remove_edge(edges[0].1);
    assert_eq!(maze.meta.scenario.prune_dangling(&maze.graph), 1);
    assert_ne!(maze.meta.scenario.version(), before);
    assert!(maze.meta.scenario.edge_events(&maze.graph, edges[0].0).is_empty());
    assert_eq!(maze.meta.scenario.edge_events(&maze.graph, edges[1].0).len(), 1);

    // The surviving passage still fires exactly once under the shifted bit.
    let scenario = &maze.meta.scenario;
    let mut state = PlayerState::start(scenario, nodes[0]).unwrap();
    state.traverse(scenario, &maze.graph, edges[1].0, nodes[2]).unwrap();
    state.traverse(scenario, &maze.graph, edges[1].0, nodes[2]).unwrap();
    assert_eq!(state.value(scenario, V0).unwrap(), 10);
}

#[test]
fn passage_events_share_the_id_space_with_node_events() {
    let mut doc = Doc::default();
    let v = doc.add_variable(0).unwrap();
    let on_node = doc.add_event(1, v, 1, ScenarioEventApply::EveryVisit).unwrap();
    let on_edge = doc
        .add_passage_event(pkey(1, 2), v, 2, ScenarioEventApply::FirstVisit)
        .unwrap();
    let again = doc
        .add_passage_event(pkey(1, 2), v, 3, ScenarioEventApply::EveryVisit)
        .unwrap();
    assert_eq!(
        (on_node, on_edge, again),
        (ScenarioEventId(0), ScenarioEventId(1), ScenarioEventId(2))
    );
    assert_eq!(doc.edge_events.len(), 1);
    // Application order within the passage is the order they were added in.
    let deltas: Vec<_> = doc.edge_events[0].1.iter().map(|e| e.delta).collect();
    assert_eq!(deltas, [2, 3]);
}

#[test]
fn update_and_remove_work_on_passage_events_and_empty_entries_vanish() {
    let mut doc = Doc::default();
    let v = doc.add_variable(0).unwrap();
    let first = doc
        .add_passage_event(pkey(1, 2), v, 2, ScenarioEventApply::EveryVisit)
        .unwrap();
    let second = doc
        .add_passage_event(pkey(1, 2), v, 3, ScenarioEventApply::EveryVisit)
        .unwrap();
    doc.update_event(first, -4, ScenarioEventApply::FirstVisit)
        .unwrap();
    assert_eq!(doc.edge_events[0].1[0].delta, -4);
    assert_eq!(doc.edge_events[0].1[0].apply, ScenarioEventApply::FirstVisit);

    doc.remove_event(first).unwrap();
    assert_eq!(doc.edge_events[0].1.len(), 1);
    doc.remove_event(second).unwrap();
    assert!(doc.edge_events.is_empty());
    assert_eq!(
        doc.remove_event(second),
        Err(ScenarioEditError::UnknownEvent(second))
    );
}

#[test]
fn removing_a_variable_takes_its_passage_events_too() {
    let mut doc = Doc::default();
    let a = doc.add_variable(0).unwrap();
    let b = doc.add_variable(0).unwrap();
    let on_a = doc
        .add_passage_event(pkey(1, 2), a, 1, ScenarioEventApply::EveryVisit)
        .unwrap();
    let on_b = doc
        .add_passage_event(pkey(1, 2), b, 1, ScenarioEventApply::EveryVisit)
        .unwrap();
    let lone = doc
        .add_passage_event(pkey(2, 3), a, 1, ScenarioEventApply::EveryVisit)
        .unwrap();
    let node = doc.add_event(1, a, 1, ScenarioEventApply::EveryVisit).unwrap();

    let removed = doc.remove_variable(a).unwrap();
    let mut ids = removed.events.clone();
    ids.sort();
    assert_eq!(ids, [on_a, lone, node]);
    // The passage that held only `a` lost its entry, the other kept `b`'s event.
    assert_eq!(doc.edge_events.len(), 1);
    assert_eq!(doc.edge_events[0].1[0].id, on_b);
    assert!(doc.node_events.is_empty());
}

#[test]
fn passage_events_are_validated_with_the_node_events() {
    let v = ScenarioVarId(0);
    let shared_id = Doc {
        variables: vec![var(v, 0)],
        node_events: vec![(1, vec![eff(3, v)])],
        edge_events: vec![(pkey(1, 2), vec![eff(3, v)])],
        ..Default::default()
    };
    assert_eq!(
        shared_id.validate(),
        Err(ScenarioConfigError::DuplicateEvent(ScenarioEventId(3)))
    );

    let unknown_var = Doc {
        edge_events: vec![(pkey(1, 2), vec![eff(0, v)])],
        ..Default::default()
    };
    assert_eq!(
        unknown_var.validate(),
        Err(ScenarioConfigError::UnknownVariable(v))
    );

    // The event cap counts both kinds together.
    let mut doc = Doc::default();
    let v = doc.add_variable(0).unwrap();
    for n in 0..MAX_EVENTS / 2 {
        doc.add_event((n % 256) as u8, v, 1, ScenarioEventApply::EveryVisit)
            .unwrap();
        doc.add_passage_event(pkey_nth(n), v, 1, ScenarioEventApply::EveryVisit)
            .unwrap();
    }
    assert_eq!(
        doc.add_passage_event(pkey_nth(MAX_EVENTS), v, 1, ScenarioEventApply::EveryVisit),
        Err(ScenarioEditError::Invalid(
            ScenarioConfigError::TooManyEvents
        ))
    );
}

#[test]
fn normalize_merges_repeated_passages_and_drops_empty_entries() {
    let v = ScenarioVarId(0);
    let mut doc = Doc {
        variables: vec![var(v, 0)],
        edge_events: vec![
            (pkey(1, 2), vec![eff(0, v)]),
            (pkey(2, 3), vec![]),
            (pkey(1, 2), vec![eff(1, v)]),
        ],
        ..Default::default()
    };
    doc.normalize();
    assert_eq!(doc.edge_events.len(), 1);
    let ids: Vec<_> = doc.edge_events[0].1.iter().map(|e| e.id).collect();
    assert_eq!(ids, [ScenarioEventId(0), ScenarioEventId(1)]);
    assert_eq!(doc.next_event_id, 2);
}

// --- Reading the conditions back -----------------------------------------------------------

fn spec_with_everything(nodes: &[NodeId]) -> ScenarioSpec {
    ScenarioSpec {
        variables: vec![var(V1, 4), var(V0, 1)],
        node_events: vec![(nodes[1], vec![event(V0, 1, ScenarioEventApply::EveryVisit)])],
        edge_events: vec![(
            key(nodes[0], nodes[1]),
            vec![event(V1, 2, ScenarioEventApply::FirstVisit)],
        )],
        edge_conditions: vec![(key(nodes[1], nodes[2]), cmp(V0, CmpOp::Ge, 1))],
        // Behind the ids in use on purpose.
        next_variable_id: 0,
        next_event_id: 1,
    }
}

#[test]
fn to_spec_gives_back_what_resolve_took_with_the_counters_caught_up() {
    let (maze, nodes, _) = chain(3);
    let spec = spec_with_everything(&nodes);
    let scenario = resolve(&maze, &spec).unwrap();

    let back = scenario.to_spec(&maze.graph);
    assert_eq!(back.node_events, spec.node_events);
    assert_eq!(back.edge_events, spec.edge_events);
    assert_eq!(back.edge_conditions, spec.edge_conditions);
    // Variables come back by ascending id, as the model keeps them.
    assert_eq!(back.variables, vec![var(V0, 1), var(V1, 4)]);
    assert_eq!(back.next_variable_id, 2);
    assert!(back.next_event_id >= 2, "{}", back.next_event_id);
    // Resolving the answer again keeps everything, so it is a faithful copy.
    let again = resolve(&maze, &back).unwrap();
    assert_eq!(again.to_spec(&maze.graph), back);
}

#[test]
fn to_spec_lists_only_what_survived_pruning_and_keeps_every_variable() {
    let (mut maze, nodes, edges) = chain(3);
    maze.meta.scenario = resolve(&maze, &spec_with_everything(&nodes)).unwrap();
    for edge in [edges[0].0, edges[0].1, edges[1].0, edges[1].1] {
        maze.graph.remove_edge(edge);
    }
    assert_eq!(maze.meta.scenario.prune_dangling(&maze.graph), 2);

    let spec = maze.meta.scenario.to_spec(&maze.graph);
    assert!(spec.edge_events.is_empty());
    assert!(spec.edge_conditions.is_empty());
    assert_eq!(spec.node_events.len(), 1);
    assert_eq!(spec.variables.len(), 2);
}

#[test]
fn an_empty_model_gives_an_empty_spec() {
    let (maze, _, _) = chain(2);
    assert_eq!(
        MazeScenario::default().to_spec(&maze.graph),
        ScenarioSpec::default()
    );
}

#[test]
fn try_map_nodes_renames_every_reference_and_stops_at_the_first_error() {
    let (_, nodes, _) = chain(3);
    let spec = spec_with_everything(&nodes);
    let named = spec
        .try_map_nodes(|&n| Ok::<_, ()>(format!("n{n}")))
        .unwrap();
    assert_eq!(named.node_events[0].0, format!("n{}", nodes[1]));
    assert_eq!(named.edge_events[0].0.to, format!("n{}", nodes[1]));
    assert_eq!(named.edge_conditions[0].0.from, format!("n{}", nodes[1]));
    assert_eq!(named.edge_conditions[0].1, spec.edge_conditions[0].1);
    assert_eq!(named.next_event_id, spec.next_event_id);

    let mut seen = 0;
    let failed = spec.try_map_nodes(|_| {
        seen += 1;
        if seen == 2 { Err("stop") } else { Ok(0u8) }
    });
    assert_eq!(failed, Err("stop"));
    assert_eq!(seen, 2);
}

#[test]
fn to_spec_keeps_counters_that_are_ahead_of_the_ids_in_use() {
    let (maze, nodes, _) = chain(3);
    let spec = ScenarioSpec {
        next_variable_id: 40,
        next_event_id: 1_000_000,
        ..spec_with_everything(&nodes)
    };
    let back = resolve(&maze, &spec).unwrap().to_spec(&maze.graph);
    assert_eq!((back.next_variable_id, back.next_event_id), (40, 1_000_000));
}
