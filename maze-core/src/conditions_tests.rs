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

const V0: VariableId = VariableId(0);
const V1: VariableId = VariableId(1);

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

fn cmp(var: VariableId, op: CmpOp, value: i32) -> Condition {
    Condition::Compare { var, op, value }
}

fn var(id: VariableId, initial: i32) -> Variable {
    Variable { id, initial }
}

/// Every call gets a fresh id, so specs built from several `effect` calls pass `validate`.
fn effect(var: VariableId, delta: i32, apply: EffectApply) -> VisitEffect {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    VisitEffect {
        id: EffectId(NEXT.fetch_add(1, AtomicOrdering::Relaxed)),
        var,
        delta,
        apply,
    }
}

fn resolve(
    maze: &Maze<SquareTessellation>,
    spec: &ConditionsSpec,
) -> Result<MazeConditions, ConditionConfigError> {
    MazeConditions::resolve(spec, &maze.graph, &maze.field)
}

fn spec_with_condition(nodes: &[NodeId], condition: Condition) -> ConditionsSpec {
    ConditionsSpec {
        variables: vec![var(V0, 0), var(V1, 0)],
        node_effects: vec![],
        edge_conditions: vec![(key(nodes[0], nodes[1]), condition)],
        ..Default::default()
    }
}

/// Resolved model plus a started state, over a one-variable spec.
fn started(
    maze: &Maze<SquareTessellation>,
    nodes: &[NodeId],
    initial: i32,
    node_effects: Vec<(NodeId, Vec<VisitEffect>)>,
) -> (MazeConditions, PlayerState) {
    let spec = ConditionsSpec {
        variables: vec![var(V0, initial)],
        node_effects,
        edge_conditions: vec![],
        ..Default::default()
    };
    let conditions = resolve(maze, &spec).unwrap();
    let state = PlayerState::start(&conditions, nodes[0]).unwrap();
    (conditions, state)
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
    let (conditions, state) = started(&maze, &nodes, 3, vec![]);
    let yes = cmp(V0, CmpOp::Eq, 3);
    let no = cmp(V0, CmpOp::Eq, 4);
    let eval = |c: Condition| state.eval(&conditions, &c).unwrap();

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
    let (conditions, state) = started(&maze, &nodes, 0, vec![]);
    assert_eq!(
        state.eval(&conditions, &cmp(VariableId(9), CmpOp::Eq, 0)),
        Err(ConditionError::UnknownVariable(VariableId(9)))
    );
}

#[test]
fn start_applies_the_start_nodes_effects_on_top_of_initial_values() {
    let (maze, nodes, _) = chain(2);
    let (conditions, state) = started(
        &maze,
        &nodes,
        10,
        vec![(nodes[0], vec![effect(V0, -3, EffectApply::EveryVisit)])],
    );
    assert_eq!(state.value(&conditions, V0), Ok(7));
}

#[test]
fn every_visit_effect_applies_each_time_and_first_visit_only_once() {
    let (maze, nodes, _) = chain(3);
    let (conditions, mut state) = started(
        &maze,
        &nodes,
        0,
        vec![
            (nodes[1], vec![effect(V0, 5, EffectApply::EveryVisit)]),
            (nodes[2], vec![effect(V0, 100, EffectApply::FirstVisit)]),
        ],
    );
    for _ in 0..3 {
        state.enter(&conditions, nodes[1]).unwrap();
    }
    assert_eq!(state.value(&conditions, V0), Ok(15));
    for _ in 0..3 {
        state.enter(&conditions, nodes[2]).unwrap();
    }
    assert_eq!(state.value(&conditions, V0), Ok(115));
}

#[test]
fn all_first_visit_effects_of_a_node_fire_together_and_share_one_bit() {
    let (maze, nodes, _) = chain(2);
    let spec = ConditionsSpec {
        variables: vec![var(V0, 0), var(V1, 0)],
        node_effects: vec![(
            nodes[1],
            vec![
                effect(V0, 1, EffectApply::FirstVisit),
                effect(V1, 2, EffectApply::FirstVisit),
                effect(V0, 10, EffectApply::EveryVisit),
            ],
        )],
        edge_conditions: vec![],
        ..Default::default()
    };
    let conditions = resolve(&maze, &spec).unwrap();
    let mut state = PlayerState::start(&conditions, nodes[0]).unwrap();
    state.enter(&conditions, nodes[1]).unwrap();
    state.enter(&conditions, nodes[1]).unwrap();
    assert_eq!(state.value(&conditions, V0), Ok(21));
    assert_eq!(state.value(&conditions, V1), Ok(2));
}

#[test]
fn effects_of_one_node_apply_in_stored_order_across_merged_entries() {
    let (maze, nodes, _) = chain(2);
    // At `i32::MAX`, `-1` then `+1` fits and `+1` then `-1` overflows: only the order differs.
    let enter_with = |first: i32, second: i32| {
        let spec = ConditionsSpec {
            variables: vec![var(V0, i32::MAX)],
            node_effects: vec![
                (nodes[1], vec![effect(V0, first, EffectApply::EveryVisit)]),
                (nodes[1], vec![effect(V0, second, EffectApply::EveryVisit)]),
            ],
            edge_conditions: vec![],
            ..Default::default()
        };
        let conditions = resolve(&maze, &spec).unwrap();
        let mut state = PlayerState::start(&conditions, nodes[0]).unwrap();
        state.enter(&conditions, nodes[1])
    };
    assert_eq!(enter_with(-1, 1), Ok(()));
    assert_eq!(enter_with(1, -1), Err(ConditionError::Overflow(V0)));
}

#[test]
fn overflow_on_a_later_effect_leaves_values_and_fired_bits_untouched() {
    let (maze, nodes, _) = chain(2);
    let spec = ConditionsSpec {
        variables: vec![var(V0, 0), var(V1, i32::MAX)],
        node_effects: vec![(
            nodes[1],
            vec![
                effect(V0, 5, EffectApply::FirstVisit),
                effect(V1, 1, EffectApply::EveryVisit),
            ],
        )],
        edge_conditions: vec![],
        ..Default::default()
    };
    let conditions = resolve(&maze, &spec).unwrap();
    let mut state = PlayerState::start(&conditions, nodes[0]).unwrap();
    let before = state.clone();
    assert_eq!(
        state.enter(&conditions, nodes[1]),
        Err(ConditionError::Overflow(V1))
    );
    assert_eq!(state, before);
}

#[test]
fn negative_overflow_is_refused_too() {
    let (maze, nodes, _) = chain(2);
    let (conditions, mut state) = started(
        &maze,
        &nodes,
        i32::MIN,
        vec![(nodes[1], vec![effect(V0, -1, EffectApply::EveryVisit)])],
    );
    assert_eq!(
        state.enter(&conditions, nodes[1]),
        Err(ConditionError::Overflow(V0))
    );
}

#[test]
fn start_reports_overflow_of_its_own_effects() {
    let (maze, nodes, _) = chain(2);
    let spec = ConditionsSpec {
        variables: vec![var(V0, i32::MAX)],
        node_effects: vec![(nodes[0], vec![effect(V0, 1, EffectApply::EveryVisit)])],
        edge_conditions: vec![],
        ..Default::default()
    };
    let conditions = resolve(&maze, &spec).unwrap();
    assert_eq!(
        PlayerState::start(&conditions, nodes[0]),
        Err(ConditionError::Overflow(V0))
    );
}

#[test]
fn first_visit_effects_stay_one_time_per_node_past_the_first_64_bits() {
    let (maze, nodes, _) = chain(70);
    let node_effects = nodes
        .iter()
        .rev()
        .map(|&n| (n, vec![effect(V0, 1, EffectApply::FirstVisit)]))
        .collect();
    let (conditions, mut state) = started(&maze, &nodes, 0, node_effects);
    for &node in &nodes {
        state.enter(&conditions, node).unwrap();
        state.enter(&conditions, node).unwrap();
    }
    assert_eq!(state.value(&conditions, V0), Ok(70));
}

#[test]
fn condition_satisfied_checks_only_the_condition_and_defaults_to_true() {
    let (maze, nodes, edges) = chain(2);
    let spec = spec_with_condition(&nodes, cmp(V0, CmpOp::Ge, 1));
    let conditions = resolve(&maze, &spec).unwrap();
    let state = PlayerState::start(&conditions, nodes[0]).unwrap();
    assert_eq!(
        state.condition_satisfied(&conditions, edges[0].0),
        Ok(false)
    );
    // The reverse direction has no condition, an edge that never existed neither.
    assert_eq!(state.condition_satisfied(&conditions, edges[0].1), Ok(true));
    assert_eq!(state.condition_satisfied(&conditions, 9999), Ok(true));
}

#[test]
fn conditions_on_the_two_directions_of_a_passage_are_independent() {
    let (maze, nodes, edges) = chain(2);
    assert_ne!(edges[0].0, edges[0].1);
    let spec = ConditionsSpec {
        variables: vec![var(V0, 0)],
        node_effects: vec![],
        edge_conditions: vec![
            (key(nodes[0], nodes[1]), cmp(V0, CmpOp::Eq, 0)),
            (key(nodes[1], nodes[0]), cmp(V0, CmpOp::Eq, 1)),
        ],
        ..Default::default()
    };
    let conditions = resolve(&maze, &spec).unwrap();
    let state = PlayerState::start(&conditions, nodes[0]).unwrap();
    assert_eq!(state.condition_satisfied(&conditions, edges[0].0), Ok(true));
    assert_eq!(
        state.condition_satisfied(&conditions, edges[0].1),
        Ok(false)
    );
}

#[test]
fn resolve_maps_variable_ids_to_ascending_dense_indices() {
    let (maze, nodes, _) = chain(2);
    let spec = ConditionsSpec {
        variables: vec![var(VariableId(30), 3), var(VariableId(7), 1)],
        node_effects: vec![],
        edge_conditions: vec![],
        ..Default::default()
    };
    let conditions = resolve(&maze, &spec).unwrap();
    let state = PlayerState::start(&conditions, nodes[0]).unwrap();
    assert_eq!(state.values(), &[1, 3]);
    assert_eq!(state.value(&conditions, VariableId(30)), Ok(3));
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
        Err(ConditionConfigError::DuplicateVariable(V0))
    );

    let mut s = base();
    s.edge_conditions
        .push((key(nodes[0], nodes[1]), ok_cond.clone()));
    assert_eq!(
        resolve(&maze, &s),
        Err(ConditionConfigError::DuplicatePassage)
    );

    let s = spec_with_condition(&nodes, cmp(VariableId(5), CmpOp::Eq, 0));
    assert_eq!(
        resolve(&maze, &s),
        Err(ConditionConfigError::UnknownVariable(VariableId(5)))
    );

    let mut s = base();
    s.node_effects.push((
        nodes[0],
        vec![effect(VariableId(5), 1, EffectApply::EveryVisit)],
    ));
    assert_eq!(
        resolve(&maze, &s),
        Err(ConditionConfigError::UnknownVariable(VariableId(5)))
    );

    let mut s = base();
    s.node_effects
        .push((9_999, vec![effect(V0, 1, EffectApply::EveryVisit)]));
    assert_eq!(
        resolve(&maze, &s),
        Err(ConditionConfigError::UnknownNode(9_999))
    );

    // An entry without effects still has to name a node of the field.
    let mut s = base();
    s.node_effects.push((9_999, vec![]));
    assert_eq!(
        resolve(&maze, &s),
        Err(ConditionConfigError::UnknownNode(9_999))
    );

    // No passage between non-neighbours, and none of the wrong kind.
    let mut s = base();
    s.edge_conditions = vec![(key(nodes[0], nodes[2]), ok_cond.clone())];
    assert_eq!(
        resolve(&maze, &s),
        Err(ConditionConfigError::MissingEdge(key(nodes[0], nodes[2])))
    );
    let teleport = EdgeKey {
        kind: EdgeKind::Teleport,
        ..key(nodes[0], nodes[1])
    };
    s.edge_conditions = vec![(teleport, ok_cond)];
    assert_eq!(
        resolve(&maze, &s),
        Err(ConditionConfigError::MissingEdge(teleport))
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
        Err(ConditionConfigError::ConditionTooDeep)
    );

    let leaf = cmp(V0, CmpOp::Eq, 0);
    let wide_ok = Condition::All(vec![leaf.clone(); MAX_CONDITION_NODES - 1]);
    assert!(resolve(&maze, &spec_with_condition(&nodes, wide_ok)).is_ok());
    let too_wide = Condition::All(vec![leaf; MAX_CONDITION_NODES]);
    assert_eq!(
        resolve(&maze, &spec_with_condition(&nodes, too_wide)),
        Err(ConditionConfigError::ConditionTooLarge)
    );
}

#[test]
fn resolve_enforces_variable_and_effect_limits() {
    let (maze, nodes, _) = chain(2);
    let spec = ConditionsSpec {
        variables: (0..=MAX_VARIABLES as u32)
            .map(|i| var(VariableId(i), 0))
            .collect(),
        ..Default::default()
    };
    assert_eq!(
        resolve(&maze, &spec),
        Err(ConditionConfigError::TooManyVariables)
    );

    let spec = ConditionsSpec {
        variables: vec![var(V0, 0)],
        node_effects: vec![(
            nodes[0],
            vec![effect(V0, 0, EffectApply::EveryVisit); MAX_EFFECTS + 1],
        )],
        edge_conditions: vec![],
        ..Default::default()
    };
    assert_eq!(
        resolve(&maze, &spec),
        Err(ConditionConfigError::TooManyEffects)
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
        Err(ConditionConfigError::ConditionTooDeep)
    );
    std::mem::forget(spec);
}

#[test]
fn empty_models_share_version_zero_and_resolved_ones_get_fresh_versions() {
    let (maze, nodes, _) = chain(2);
    assert_eq!(
        MazeConditions::default().version(),
        ConditionsVersion::EMPTY
    );
    let empty = resolve(&maze, &ConditionsSpec::default()).unwrap();
    assert_eq!(empty.version(), ConditionsVersion::EMPTY);
    let spec = spec_with_condition(&nodes, cmp(V0, CmpOp::Eq, 0));
    let a = resolve(&maze, &spec).unwrap();
    let b = resolve(&maze, &spec).unwrap();
    assert_ne!(a.version(), ConditionsVersion::EMPTY);
    assert_ne!(a.version(), b.version());
}

#[test]
fn state_of_another_model_is_stale() {
    let (maze, nodes, edges) = chain(2);
    let spec = spec_with_condition(&nodes, cmp(V0, CmpOp::Eq, 0));
    let a = resolve(&maze, &spec).unwrap();
    let b = resolve(&maze, &spec).unwrap();
    let mut state = PlayerState::start(&a, nodes[0]).unwrap();
    assert_eq!(state.enter(&b, nodes[1]), Err(ConditionError::StaleState));
    assert_eq!(
        state.condition_satisfied(&b, edges[0].0),
        Err(ConditionError::StaleState)
    );
    assert_eq!(
        state.eval(&b, &cmp(V0, CmpOp::Eq, 0)),
        Err(ConditionError::StaleState)
    );
    assert_eq!(state.value(&b, V0), Err(ConditionError::StaleState));
}

#[test]
fn clone_keeps_the_version_so_a_draft_accepts_states_of_its_origin() {
    let (mut maze, nodes, _) = chain(2);
    maze.meta.conditions =
        resolve(&maze, &spec_with_condition(&nodes, cmp(V0, CmpOp::Eq, 0))).unwrap();
    let draft = maze.draft();
    assert_eq!(
        draft.meta.conditions.version(),
        maze.meta.conditions.version()
    );
    let state = PlayerState::start(&maze.meta.conditions, nodes[0]).unwrap();
    assert!(state.value(&draft.meta.conditions, V0).is_ok());
}

#[test]
fn independently_pruned_drafts_get_different_versions_and_reject_each_others_states() {
    let (mut maze, nodes, edges) = chain(3);
    let spec = ConditionsSpec {
        variables: vec![var(V0, 0)],
        node_effects: vec![],
        edge_conditions: vec![
            (key(nodes[0], nodes[1]), cmp(V0, CmpOp::Eq, 0)),
            (key(nodes[1], nodes[2]), cmp(V0, CmpOp::Eq, 0)),
        ],
        ..Default::default()
    };
    maze.meta.conditions = resolve(&maze, &spec).unwrap();
    let mut left = maze.draft();
    let mut right = maze.draft();
    left.graph.remove_edge(edges[0].0);
    right.graph.remove_edge(edges[1].0);
    // One mutation each: a plain counter would give both the same value.
    assert_eq!(left.meta.conditions.prune_dangling(&left.graph), 1);
    assert_eq!(right.meta.conditions.prune_dangling(&right.graph), 1);
    assert_ne!(
        left.meta.conditions.version(),
        right.meta.conditions.version()
    );

    let left_state = PlayerState::start(&left.meta.conditions, nodes[0]).unwrap();
    assert_eq!(
        left_state.value(&right.meta.conditions, V0),
        Err(ConditionError::StaleState)
    );
    assert_eq!(
        left_state.value(&maze.meta.conditions, V0),
        Err(ConditionError::StaleState)
    );
}

#[test]
fn player_state_is_comparable_and_hashable_by_values_and_fired_bits() {
    let (maze, nodes, _) = chain(3);
    let (conditions, mut a) = started(
        &maze,
        &nodes,
        0,
        vec![(nodes[1], vec![effect(V0, 1, EffectApply::FirstVisit)])],
    );
    let b = a.clone();
    let mut seen = HashSet::new();
    seen.insert(a.clone());
    assert!(seen.contains(&b));
    a.enter(&conditions, nodes[1]).unwrap();
    assert_ne!(a, b);
    assert!(!seen.contains(&a));
    // Same values again after the one-time effect fired: a distinct state from a fresh one.
    let mut c = PlayerState::start(&conditions, nodes[0]).unwrap();
    c.enter(&conditions, nodes[1]).unwrap();
    assert_eq!(a, c);
}

#[test]
fn prune_dangling_is_a_no_op_for_an_empty_model_and_for_live_references() {
    let (maze, nodes, _) = chain(2);
    let mut empty = MazeConditions::default();
    assert_eq!(empty.prune_dangling(&maze.graph), 0);
    assert_eq!(empty.version(), ConditionsVersion::EMPTY);

    let spec = ConditionsSpec {
        variables: vec![var(V0, 0)],
        node_effects: vec![(nodes[0], vec![effect(V0, 1, EffectApply::EveryVisit)])],
        edge_conditions: vec![(key(nodes[0], nodes[1]), cmp(V0, CmpOp::Eq, 0))],
        ..Default::default()
    };
    let mut conditions = resolve(&maze, &spec).unwrap();
    let version = conditions.version();
    assert_eq!(conditions.prune_dangling(&maze.graph), 0);
    assert_eq!(conditions.version(), version);
}

#[test]
fn unrelated_removals_keep_the_remaining_conditions() {
    let (mut maze, nodes, edges) = chain(3);
    let spec = ConditionsSpec {
        variables: vec![var(V0, 0)],
        node_effects: vec![],
        edge_conditions: vec![(key(nodes[0], nodes[1]), cmp(V0, CmpOp::Eq, 0))],
        ..Default::default()
    };
    maze.meta.conditions = resolve(&maze, &spec).unwrap();
    maze.graph.remove_edge(edges[1].0);
    assert_eq!(maze.meta.conditions.prune_dangling(&maze.graph), 0);
    assert!(maze.meta.conditions.edge_condition(edges[0].0).is_some());
}

/// Conditions on both directions of the first passage, an effect on the second node, a condition
/// on the second passage's forward leg.
fn conditioned_chain() -> (Maze<SquareTessellation>, Vec<NodeId>, Vec<(EdgeId, EdgeId)>) {
    let (mut maze, nodes, edges) = chain(3);
    let spec = ConditionsSpec {
        variables: vec![var(V0, 0)],
        node_effects: vec![(nodes[1], vec![effect(V0, 1, EffectApply::EveryVisit)])],
        edge_conditions: vec![
            (key(nodes[0], nodes[1]), cmp(V0, CmpOp::Eq, 0)),
            (key(nodes[1], nodes[0]), cmp(V0, CmpOp::Eq, 1)),
            (key(nodes[1], nodes[2]), cmp(V0, CmpOp::Ge, 1)),
        ],
        ..Default::default()
    };
    maze.meta.conditions = resolve(&maze, &spec).unwrap();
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
    maze.meta.conditions.edge_condition(edge).is_some()
}

#[test]
fn remove_edge_drops_only_that_directions_condition() {
    let (mut maze, _, edges) = conditioned_chain();
    let before = maze.meta.conditions.version();
    assert_eq!(
        run(
            &mut maze,
            vec![MutationCommand::RemoveEdge { id: edges[0].0 }]
        ),
        1
    );
    assert!(!has_condition(&maze, edges[0].0));
    assert!(has_condition(&maze, edges[0].1));
    assert!(has_condition(&maze, edges[1].0));
    assert_ne!(maze.meta.conditions.version(), before);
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
    let spec = ConditionsSpec {
        variables: vec![var(V0, 0)],
        node_effects: vec![],
        edge_conditions: vec![
            on(EdgeKind::Teleport, nodes[0], nodes[1]),
            on(EdgeKind::Teleport, nodes[1], nodes[0]),
            on(EdgeKind::VerticalPassage, nodes[0], nodes[1]),
            on(EdgeKind::VerticalPassage, nodes[1], nodes[0]),
        ],
        ..Default::default()
    };
    maze.meta.conditions = resolve(&maze, &spec).unwrap();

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
fn remove_node_drops_its_effects_and_every_condition_on_its_edges() {
    let (mut maze, nodes, edges) = conditioned_chain();
    add_sibling(&mut maze, nodes[1]);
    assert_eq!(
        run(
            &mut maze,
            vec![MutationCommand::RemoveNode { node: nodes[1] }]
        ),
        1
    );
    assert!(maze.meta.conditions.node_effects(nodes[1]).is_empty());
    for (ab, ba) in edges {
        assert!(!has_condition(&maze, ab) && !has_condition(&maze, ba));
    }
    assert!(!maze.meta.conditions.has_references());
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
    assert!(maze.meta.conditions.node_effects(nodes[1]).is_empty());
    for (ab, ba) in edges {
        assert!(!has_condition(&maze, ab) && !has_condition(&maze, ba));
    }
    assert!(!maze.meta.conditions.has_references());
}

#[test]
fn a_declined_removal_leaves_conditions_and_version_alone() {
    let (mut maze, nodes, edges) = conditioned_chain();
    let before = maze.meta.conditions.clone();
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
    assert_eq!(maze.meta.conditions, before);
}

#[test]
fn removing_and_re_adding_an_edge_does_not_bring_its_condition_back() {
    let (mut maze, nodes, edges) = conditioned_chain();
    run(
        &mut maze,
        vec![
            MutationCommand::RemoveEdge { id: edges[0].0 },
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
    let before = maze.meta.conditions.version();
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
    assert_eq!(maze.meta.conditions.version(), before);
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
    let before = maze.meta.conditions.clone();
    let declined = MutationCommand::Atomic {
        commands: vec![
            MutationCommand::RemoveEdge { id: edges[0].0 },
            MutationCommand::RemoveEdge { id: 9_999 },
        ],
    };
    assert_eq!(run(&mut maze, vec![declined]), 0);
    assert_eq!(maze.meta.conditions, before);
    assert!(maze.graph.edge(edges[0].0).is_some());
}

#[test]
fn remove_node_at_prunes_the_nodes_conditions() {
    let (mut maze, nodes, edges) = conditioned_chain();
    add_sibling(&mut maze, nodes[1]);
    maze.remove_node_at(nodes[1]);
    assert!(maze.meta.conditions.node_effects(nodes[1]).is_empty());
    assert!(!has_condition(&maze, edges[0].0));
    assert!(!maze.meta.conditions.has_references());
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
    assert_eq!(maze.meta.conditions.version(), ConditionsVersion::EMPTY);
    add_sibling(&mut maze, nodes[2]);
    maze.remove_node_at(nodes[2]);
    assert_eq!(maze.meta.conditions, MazeConditions::default());
}

// --- Editing a spec -------------------------------------------------------------------------

/// A spec over plain `u8` node names: the editor needs no field or graph.
type Doc = ConditionsSpec<u8>;

fn pkey(from: u8, to: u8) -> EdgeKey<u8> {
    EdgeKey {
        from,
        to,
        kind: EdgeKind::Basic,
    }
}

/// `u8` nodes give 256 x 256 distinct endpoint pairs, enough for `MAX_PASSAGES`.
fn pkey_nth(n: usize) -> EdgeKey<u8> {
    pkey((n / 256) as u8, (n % 256) as u8)
}

/// A condition of exactly `nodes` tree nodes (a root `All` over `nodes - 1` comparisons).
fn wide_condition(nodes: usize) -> Condition {
    Condition::All(vec![cmp(V0, CmpOp::Eq, 0); nodes - 1])
}

fn eff(id: u32, var: VariableId) -> VisitEffect {
    VisitEffect {
        id: EffectId(id),
        var,
        delta: 1,
        apply: EffectApply::EveryVisit,
    }
}

#[test]
fn ids_are_issued_from_the_spec_and_never_handed_out_again() {
    let mut doc = Doc::default();
    let a = doc.add_variable(1).unwrap();
    let b = doc.add_variable(2).unwrap();
    assert_eq!((a, b), (VariableId(0), VariableId(1)));
    doc.remove_variable(b).unwrap();
    // The highest id is gone, yet its number is not recycled.
    assert_eq!(doc.add_variable(3).unwrap(), VariableId(2));

    let e0 = doc.add_effect(1, a, 1, EffectApply::EveryVisit).unwrap();
    doc.remove_effect(e0).unwrap();
    let e1 = doc.add_effect(1, a, 1, EffectApply::EveryVisit).unwrap();
    assert_eq!((e0, e1), (EffectId(0), EffectId(1)));
}

#[test]
fn a_lagging_counter_catches_up_with_the_ids_in_use() {
    let mut doc = Doc {
        variables: vec![var(VariableId(7), 0)],
        node_effects: vec![(1, vec![eff(4, VariableId(7))])],
        ..Default::default()
    };
    assert_eq!(doc.add_variable(0).unwrap(), VariableId(8));
    let id = doc
        .add_effect(2, VariableId(7), 1, EffectApply::EveryVisit)
        .unwrap();
    assert_eq!(id, EffectId(5));
    assert_eq!((doc.next_variable_id, doc.next_effect_id), (9, 6));
}

#[test]
fn an_exhausted_counter_is_an_error_not_a_panic_and_changes_nothing() {
    let mut doc = Doc {
        variables: vec![var(VariableId(u32::MAX), 0)],
        ..Default::default()
    };
    let before = doc.clone();
    assert_eq!(doc.add_variable(0), Err(ConditionsEditError::IdsExhausted));
    assert_eq!(doc, before);

    let mut doc = Doc {
        variables: vec![var(V0, 0)],
        next_effect_id: u64::from(u32::MAX),
        ..Default::default()
    };
    // The last representable id is still issued, the next one is refused.
    assert_eq!(
        doc.add_effect(1, V0, 1, EffectApply::EveryVisit).unwrap(),
        EffectId(u32::MAX)
    );
    assert_eq!(
        doc.add_effect(1, V0, 1, EffectApply::EveryVisit),
        Err(ConditionsEditError::IdsExhausted)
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
        doc.set_variable_initial(VariableId(5), 0),
        Err(ConditionsEditError::Invalid(
            ConditionConfigError::UnknownVariable(VariableId(5))
        ))
    );
}

#[test]
fn effects_keep_application_order_and_update_in_place() {
    let mut doc = Doc::default();
    let v = doc.add_variable(0).unwrap();
    let first = doc.add_effect(1, v, 1, EffectApply::EveryVisit).unwrap();
    let other_node = doc.add_effect(2, v, 5, EffectApply::EveryVisit).unwrap();
    let second = doc.add_effect(1, v, 2, EffectApply::EveryVisit).unwrap();

    doc.update_effect(first, -4, EffectApply::FirstVisit)
        .unwrap();

    let ids = |doc: &Doc, node: u8| -> Vec<EffectId> {
        let (_, effects) = doc.node_effects.iter().find(|(n, _)| *n == node).unwrap();
        effects.iter().map(|e| e.id).collect()
    };
    assert_eq!(ids(&doc, 1), vec![first, second]);
    assert_eq!(ids(&doc, 2), vec![other_node]);
    let updated = &doc.node_effects[0].1[0];
    assert_eq!(
        (updated.delta, updated.apply),
        (-4, EffectApply::FirstVisit)
    );
    assert_eq!(updated.var, v);
    assert_eq!(
        doc.update_effect(EffectId(99), 0, EffectApply::EveryVisit),
        Err(ConditionsEditError::UnknownEffect(EffectId(99)))
    );
}

#[test]
fn removing_the_last_effect_of_a_node_drops_its_entry() {
    let mut doc = Doc::default();
    let v = doc.add_variable(0).unwrap();
    let a = doc.add_effect(1, v, 1, EffectApply::EveryVisit).unwrap();
    let b = doc.add_effect(2, v, 1, EffectApply::EveryVisit).unwrap();
    doc.remove_effect(a).unwrap();
    assert_eq!(doc.node_effects.len(), 1);
    assert_eq!(doc.node_effects[0].0, 2);
    assert_eq!(
        doc.remove_effect(a),
        Err(ConditionsEditError::UnknownEffect(a))
    );
    doc.remove_effect(b).unwrap();
    assert!(doc.node_effects.is_empty());
}

#[test]
fn removing_a_variable_takes_its_effects_and_every_condition_that_mentions_it() {
    let mut doc = Doc::default();
    let keep = doc.add_variable(0).unwrap();
    let gone = doc.add_variable(0).unwrap();
    let on_gone_1 = doc.add_effect(1, gone, 1, EffectApply::EveryVisit).unwrap();
    let on_keep = doc.add_effect(1, keep, 1, EffectApply::EveryVisit).unwrap();
    let on_gone_2 = doc.add_effect(2, gone, 1, EffectApply::EveryVisit).unwrap();
    // `gone` is buried two levels deep: the whole condition still goes.
    let deep = Condition::All(vec![
        cmp(keep, CmpOp::Ge, 0),
        Condition::Not(Box::new(Condition::Any(vec![cmp(gone, CmpOp::Eq, 1)]))),
    ]);
    doc.set_passage_condition(pkey(1, 2), deep).unwrap();
    doc.set_passage_condition(pkey(2, 1), cmp(keep, CmpOp::Lt, 3))
        .unwrap();
    doc.set_passage_condition(pkey(1, 3), cmp(gone, CmpOp::Ne, 0))
        .unwrap();

    let removed = doc.remove_variable(gone).unwrap();

    assert_eq!(removed.effects, vec![on_gone_1, on_gone_2]);
    assert_eq!(removed.passages, vec![pkey(1, 2), pkey(1, 3)]);
    assert_eq!(doc.variables, vec![var(keep, 0)]);
    // Node 2 held only a `gone` effect, so its entry went with it.
    assert_eq!(doc.node_effects.len(), 1);
    let left: Vec<_> = doc.node_effects[0].1.iter().map(|e| e.id).collect();
    assert_eq!(left, vec![on_keep]);
    assert_eq!(
        doc.edge_conditions,
        vec![(pkey(2, 1), cmp(keep, CmpOp::Lt, 3))]
    );
    assert_eq!(doc.validate(), Ok(()));
    assert_eq!(
        doc.remove_variable(gone),
        Err(ConditionsEditError::Invalid(
            ConditionConfigError::UnknownVariable(gone)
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
    // The reverse direction is another passage.
    assert_eq!(
        doc.remove_passage_condition(&pkey(2, 1)),
        Err(ConditionsEditError::UnknownPassage)
    );
    doc.remove_passage_condition(&pkey(1, 2)).unwrap();
    assert_eq!(doc.edge_conditions.len(), 1);
}

#[test]
fn a_refused_edit_leaves_the_spec_untouched() {
    let mut doc = Doc::default();
    let v = doc.add_variable(0).unwrap();
    doc.add_effect(1, v, 1, EffectApply::EveryVisit).unwrap();
    doc.set_passage_condition(pkey(1, 2), cmp(v, CmpOp::Eq, 1))
        .unwrap();
    let before = doc.clone();

    let unknown = VariableId(40);
    assert!(
        doc.add_effect(1, unknown, 1, EffectApply::EveryVisit)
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
        Err(ConditionsEditError::Invalid(
            ConditionConfigError::ConditionTooDeep
        ))
    );
    assert_eq!(
        doc.set_passage_condition(pkey(3, 4), wide_condition(MAX_CONDITION_NODES + 1)),
        Err(ConditionsEditError::Invalid(
            ConditionConfigError::ConditionTooLarge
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
        Err(ConditionsEditError::Invalid(
            ConditionConfigError::TooManyVariables
        ))
    );

    for n in 0..MAX_EFFECTS {
        doc.add_effect((n % 200) as u8, V0, 1, EffectApply::EveryVisit)
            .unwrap();
    }
    assert_eq!(
        doc.add_effect(0, V0, 1, EffectApply::EveryVisit),
        Err(ConditionsEditError::Invalid(
            ConditionConfigError::TooManyEffects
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
        Err(ConditionsEditError::Invalid(
            ConditionConfigError::TooManyConditionNodes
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
        Err(ConditionsEditError::Invalid(
            ConditionConfigError::TooManyPassages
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
    doc.node_effects = vec![(1, vec![eff(3, V0)]), (2, vec![eff(3, V0)])];
    assert_eq!(
        doc.validate(),
        Err(ConditionConfigError::DuplicateEffect(EffectId(3)))
    );

    let mut doc = base();
    doc.node_effects = vec![(1, vec![eff(0, V1)])];
    assert_eq!(
        doc.validate(),
        Err(ConditionConfigError::UnknownVariable(V1))
    );

    let mut doc = base();
    doc.variables.push(var(V0, 5));
    assert_eq!(
        doc.validate(),
        Err(ConditionConfigError::DuplicateVariable(V0))
    );

    let mut doc = base();
    doc.edge_conditions = vec![
        (pkey(1, 2), cmp(V0, CmpOp::Eq, 0)),
        (pkey(1, 2), cmp(V0, CmpOp::Eq, 1)),
    ];
    assert_eq!(doc.validate(), Err(ConditionConfigError::DuplicatePassage));

    let mut doc = base();
    doc.edge_conditions = vec![(pkey(1, 2), cmp(V1, CmpOp::Eq, 0))];
    assert_eq!(
        doc.validate(),
        Err(ConditionConfigError::UnknownVariable(V1))
    );
}

#[test]
fn normalize_merges_repeated_nodes_drops_empty_entries_and_keeps_first_appearance_order() {
    let mut doc = Doc {
        variables: vec![var(V0, 0)],
        node_effects: vec![
            (5, vec![eff(0, V0)]),
            (3, vec![]),
            (7, vec![eff(1, V0)]),
            (5, vec![eff(2, V0)]),
        ],
        ..Default::default()
    };
    doc.normalize();
    assert_eq!(
        doc.node_effects,
        vec![(5, vec![eff(0, V0), eff(2, V0)]), (7, vec![eff(1, V0)])]
    );
    assert_eq!((doc.next_variable_id, doc.next_effect_id), (1, 3));
}

#[test]
fn resolve_runs_the_same_validation_as_the_editor() {
    let (maze, nodes, _) = chain(3);
    let spec = ConditionsSpec {
        variables: vec![var(V0, 0)],
        node_effects: vec![(nodes[0], vec![eff(1, V0)]), (nodes[1], vec![eff(1, V0)])],
        ..Default::default()
    };
    assert_eq!(
        resolve(&maze, &spec),
        Err(ConditionConfigError::DuplicateEffect(EffectId(1)))
    );
}

#[test]
fn the_editor_works_on_the_resolved_node_type_too() {
    let (maze, nodes, _) = chain(2);
    let mut spec = ConditionsSpec::<NodeId>::default();
    let v = spec.add_variable(0).unwrap();
    spec.add_effect(nodes[1], v, 1, EffectApply::EveryVisit)
        .unwrap();
    spec.set_passage_condition(key(nodes[0], nodes[1]), cmp(v, CmpOp::Ge, 1))
        .unwrap();
    assert!(resolve(&maze, &spec).is_ok());
}

// --- Passage effects ------------------------------------------------------------------------

/// Spec over the first two nodes of a chain: a passage effect on `0 -> 1`, a node effect on `1`.
fn passage_effect_spec(
    nodes: &[NodeId],
    on_edge: Vec<VisitEffect>,
    on_node: Vec<VisitEffect>,
) -> ConditionsSpec {
    ConditionsSpec {
        variables: vec![var(V0, 0)],
        node_effects: vec![(nodes[1], on_node)],
        edge_effects: vec![(key(nodes[0], nodes[1]), on_edge)],
        ..Default::default()
    }
}

#[test]
fn traverse_applies_the_passage_effects_and_then_the_target_nodes() {
    let (maze, nodes, edges) = chain(2);
    let spec = passage_effect_spec(
        &nodes,
        vec![effect(V0, 10, EffectApply::EveryVisit)],
        vec![effect(V0, 1, EffectApply::EveryVisit)],
    );
    let conditions = resolve(&maze, &spec).unwrap();
    assert_eq!(conditions.edge_effects(edges[0].0).len(), 1);
    assert!(conditions.edge_effects(edges[0].1).is_empty());

    let mut state = PlayerState::start(&conditions, nodes[0]).unwrap();
    state.traverse(&conditions, edges[0].0, nodes[1]).unwrap();
    assert_eq!(state.value(&conditions, V0).unwrap(), 11);
    // The way back carries no effect of its own; the node's still applies.
    state.traverse(&conditions, edges[0].1, nodes[0]).unwrap();
    assert_eq!(state.value(&conditions, V0).unwrap(), 11);
    state.traverse(&conditions, edges[0].0, nodes[1]).unwrap();
    assert_eq!(state.value(&conditions, V0).unwrap(), 22);
}

#[test]
fn enter_ignores_passage_effects() {
    let (maze, nodes, _) = chain(2);
    let spec = passage_effect_spec(
        &nodes,
        vec![effect(V0, 10, EffectApply::EveryVisit)],
        vec![effect(V0, 1, EffectApply::EveryVisit)],
    );
    let conditions = resolve(&maze, &spec).unwrap();
    let mut state = PlayerState::start(&conditions, nodes[0]).unwrap();
    state.enter(&conditions, nodes[1]).unwrap();
    assert_eq!(state.value(&conditions, V0).unwrap(), 1);
}

#[test]
fn a_first_visit_passage_effect_fires_once_per_passage_independent_of_the_node() {
    let (maze, nodes, edges) = chain(3);
    let spec = ConditionsSpec {
        variables: vec![var(V0, 0)],
        node_effects: vec![(nodes[1], vec![effect(V0, 1, EffectApply::FirstVisit)])],
        edge_effects: vec![
            (
                key(nodes[0], nodes[1]),
                vec![effect(V0, 100, EffectApply::FirstVisit)],
            ),
            (
                key(nodes[2], nodes[1]),
                vec![effect(V0, 1000, EffectApply::FirstVisit)],
            ),
        ],
        ..Default::default()
    };
    let conditions = resolve(&maze, &spec).unwrap();
    let mut state = PlayerState::start(&conditions, nodes[0]).unwrap();
    let value = |s: &PlayerState| s.value(&conditions, V0).unwrap();

    state.traverse(&conditions, edges[0].0, nodes[1]).unwrap();
    assert_eq!(value(&state), 101);
    // Same passage again: nothing is left to fire, the node's bit is spent as well.
    state.traverse(&conditions, edges[0].0, nodes[1]).unwrap();
    assert_eq!(value(&state), 101);
    // The other passage into the same node has its own bit; the node's is spent.
    state.traverse(&conditions, edges[1].1, nodes[1]).unwrap();
    assert_eq!(value(&state), 1101);
    state.traverse(&conditions, edges[1].1, nodes[1]).unwrap();
    assert_eq!(value(&state), 1101);
}

#[test]
fn a_passage_with_only_every_visit_effects_takes_no_bit() {
    let (maze, nodes, edges) = chain(2);
    let spec = passage_effect_spec(&nodes, vec![effect(V0, 5, EffectApply::EveryVisit)], vec![]);
    let conditions = resolve(&maze, &spec).unwrap();
    let fresh = PlayerState::start(&conditions, nodes[0]).unwrap();
    let mut state = fresh.clone();
    state.traverse(&conditions, edges[0].0, nodes[1]).unwrap();
    assert_eq!(state.fired, fresh.fired);
}

#[test]
fn an_overflow_in_the_node_effects_undoes_the_passage_effects_too() {
    let (maze, nodes, edges) = chain(2);
    let spec = ConditionsSpec {
        variables: vec![var(V0, i32::MAX - 5), var(V1, 0)],
        node_effects: vec![(nodes[1], vec![effect(V0, 10, EffectApply::EveryVisit)])],
        edge_effects: vec![(
            key(nodes[0], nodes[1]),
            vec![
                effect(V1, 7, EffectApply::FirstVisit),
                effect(V0, 1, EffectApply::EveryVisit),
            ],
        )],
        ..Default::default()
    };
    let conditions = resolve(&maze, &spec).unwrap();
    let mut state = PlayerState::start(&conditions, nodes[0]).unwrap();
    let before = state.clone();
    assert_eq!(
        state.traverse(&conditions, edges[0].0, nodes[1]),
        Err(ConditionError::Overflow(V0))
    );
    assert_eq!(state, before);
}

#[test]
fn resolve_rejects_passage_effects_on_unknown_nodes_and_missing_passages() {
    let (maze, nodes, _) = chain(3);
    let missing = key(nodes[0], nodes[2]);
    let spec = ConditionsSpec {
        variables: vec![var(V0, 0)],
        edge_effects: vec![(missing, vec![effect(V0, 1, EffectApply::EveryVisit)])],
        ..Default::default()
    };
    assert_eq!(
        resolve(&maze, &spec).unwrap_err(),
        ConditionConfigError::MissingEdge(missing)
    );

    let stranger: NodeId = u64::MAX;
    let spec = ConditionsSpec {
        variables: vec![var(V0, 0)],
        edge_effects: vec![(
            key(nodes[0], stranger),
            vec![effect(V0, 1, EffectApply::EveryVisit)],
        )],
        ..Default::default()
    };
    assert_eq!(
        resolve(&maze, &spec).unwrap_err(),
        ConditionConfigError::UnknownNode(stranger)
    );
}

#[test]
fn a_passage_effect_alone_makes_the_model_reference_something() {
    let (maze, nodes, _) = chain(2);
    let spec = passage_effect_spec(&nodes, vec![effect(V0, 1, EffectApply::EveryVisit)], vec![]);
    let spec = ConditionsSpec {
        node_effects: vec![],
        ..spec
    };
    assert!(resolve(&maze, &spec).unwrap().has_references());
}

#[test]
fn removing_a_passage_drops_its_effects_and_recomputes_the_first_visit_bits() {
    let (mut maze, nodes, edges) = chain(3);
    let spec = ConditionsSpec {
        variables: vec![var(V0, 0)],
        edge_effects: vec![
            (
                key(nodes[0], nodes[1]),
                vec![effect(V0, 1, EffectApply::FirstVisit)],
            ),
            (
                key(nodes[1], nodes[2]),
                vec![effect(V0, 10, EffectApply::FirstVisit)],
            ),
        ],
        ..Default::default()
    };
    maze.meta.conditions = resolve(&maze, &spec).unwrap();
    let before = maze.meta.conditions.version();

    maze.graph.remove_edge(edges[0].0);
    assert_eq!(maze.meta.conditions.prune_dangling(&maze.graph), 1);
    assert_ne!(maze.meta.conditions.version(), before);
    assert!(maze.meta.conditions.edge_effects(edges[0].0).is_empty());
    assert_eq!(maze.meta.conditions.edge_effects(edges[1].0).len(), 1);

    // The surviving passage still fires exactly once under the shifted bit.
    let conditions = &maze.meta.conditions;
    let mut state = PlayerState::start(conditions, nodes[0]).unwrap();
    state.traverse(conditions, edges[1].0, nodes[2]).unwrap();
    state.traverse(conditions, edges[1].0, nodes[2]).unwrap();
    assert_eq!(state.value(conditions, V0).unwrap(), 10);
}

#[test]
fn passage_effects_share_the_id_space_with_node_effects() {
    let mut doc = Doc::default();
    let v = doc.add_variable(0).unwrap();
    let on_node = doc.add_effect(1, v, 1, EffectApply::EveryVisit).unwrap();
    let on_edge = doc
        .add_passage_effect(pkey(1, 2), v, 2, EffectApply::FirstVisit)
        .unwrap();
    let again = doc
        .add_passage_effect(pkey(1, 2), v, 3, EffectApply::EveryVisit)
        .unwrap();
    assert_eq!(
        (on_node, on_edge, again),
        (EffectId(0), EffectId(1), EffectId(2))
    );
    assert_eq!(doc.edge_effects.len(), 1);
    // Application order within the passage is the order they were added in.
    let deltas: Vec<_> = doc.edge_effects[0].1.iter().map(|e| e.delta).collect();
    assert_eq!(deltas, [2, 3]);
}

#[test]
fn update_and_remove_work_on_passage_effects_and_empty_entries_vanish() {
    let mut doc = Doc::default();
    let v = doc.add_variable(0).unwrap();
    let first = doc
        .add_passage_effect(pkey(1, 2), v, 2, EffectApply::EveryVisit)
        .unwrap();
    let second = doc
        .add_passage_effect(pkey(1, 2), v, 3, EffectApply::EveryVisit)
        .unwrap();
    doc.update_effect(first, -4, EffectApply::FirstVisit)
        .unwrap();
    assert_eq!(doc.edge_effects[0].1[0].delta, -4);
    assert_eq!(doc.edge_effects[0].1[0].apply, EffectApply::FirstVisit);

    doc.remove_effect(first).unwrap();
    assert_eq!(doc.edge_effects[0].1.len(), 1);
    doc.remove_effect(second).unwrap();
    assert!(doc.edge_effects.is_empty());
    assert_eq!(
        doc.remove_effect(second),
        Err(ConditionsEditError::UnknownEffect(second))
    );
}

#[test]
fn removing_a_variable_takes_its_passage_effects_too() {
    let mut doc = Doc::default();
    let a = doc.add_variable(0).unwrap();
    let b = doc.add_variable(0).unwrap();
    let on_a = doc
        .add_passage_effect(pkey(1, 2), a, 1, EffectApply::EveryVisit)
        .unwrap();
    let on_b = doc
        .add_passage_effect(pkey(1, 2), b, 1, EffectApply::EveryVisit)
        .unwrap();
    let lone = doc
        .add_passage_effect(pkey(2, 3), a, 1, EffectApply::EveryVisit)
        .unwrap();
    let node = doc.add_effect(1, a, 1, EffectApply::EveryVisit).unwrap();

    let removed = doc.remove_variable(a).unwrap();
    let mut ids = removed.effects.clone();
    ids.sort();
    assert_eq!(ids, [on_a, lone, node]);
    // The passage that held only `a` lost its entry, the other kept `b`'s effect.
    assert_eq!(doc.edge_effects.len(), 1);
    assert_eq!(doc.edge_effects[0].1[0].id, on_b);
    assert!(doc.node_effects.is_empty());
}

#[test]
fn passage_effects_are_validated_with_the_node_effects() {
    let v = VariableId(0);
    let shared_id = Doc {
        variables: vec![var(v, 0)],
        node_effects: vec![(1, vec![eff(3, v)])],
        edge_effects: vec![(pkey(1, 2), vec![eff(3, v)])],
        ..Default::default()
    };
    assert_eq!(
        shared_id.validate(),
        Err(ConditionConfigError::DuplicateEffect(EffectId(3)))
    );

    let unknown_var = Doc {
        edge_effects: vec![(pkey(1, 2), vec![eff(0, v)])],
        ..Default::default()
    };
    assert_eq!(
        unknown_var.validate(),
        Err(ConditionConfigError::UnknownVariable(v))
    );

    // The effect cap counts both kinds together.
    let mut doc = Doc::default();
    let v = doc.add_variable(0).unwrap();
    for n in 0..MAX_EFFECTS / 2 {
        doc.add_effect((n % 256) as u8, v, 1, EffectApply::EveryVisit)
            .unwrap();
        doc.add_passage_effect(pkey_nth(n), v, 1, EffectApply::EveryVisit)
            .unwrap();
    }
    assert_eq!(
        doc.add_passage_effect(pkey_nth(MAX_EFFECTS), v, 1, EffectApply::EveryVisit),
        Err(ConditionsEditError::Invalid(
            ConditionConfigError::TooManyEffects
        ))
    );
}

#[test]
fn normalize_merges_repeated_passages_and_drops_empty_entries() {
    let v = VariableId(0);
    let mut doc = Doc {
        variables: vec![var(v, 0)],
        edge_effects: vec![
            (pkey(1, 2), vec![eff(0, v)]),
            (pkey(2, 3), vec![]),
            (pkey(1, 2), vec![eff(1, v)]),
        ],
        ..Default::default()
    };
    doc.normalize();
    assert_eq!(doc.edge_effects.len(), 1);
    let ids: Vec<_> = doc.edge_effects[0].1.iter().map(|e| e.id).collect();
    assert_eq!(ids, [EffectId(0), EffectId(1)]);
    assert_eq!(doc.next_effect_id, 2);
}

// --- Reading the conditions back -----------------------------------------------------------

fn spec_with_everything(nodes: &[NodeId]) -> ConditionsSpec {
    ConditionsSpec {
        variables: vec![var(V1, 4), var(V0, 1)],
        node_effects: vec![(nodes[1], vec![effect(V0, 1, EffectApply::EveryVisit)])],
        edge_effects: vec![(
            key(nodes[0], nodes[1]),
            vec![effect(V1, 2, EffectApply::FirstVisit)],
        )],
        edge_conditions: vec![(key(nodes[1], nodes[2]), cmp(V0, CmpOp::Ge, 1))],
        // Behind the ids in use on purpose.
        next_variable_id: 0,
        next_effect_id: 1,
    }
}

#[test]
fn to_spec_gives_back_what_resolve_took_with_the_counters_caught_up() {
    let (maze, nodes, _) = chain(3);
    let spec = spec_with_everything(&nodes);
    let conditions = resolve(&maze, &spec).unwrap();

    let back = conditions.to_spec(&maze.graph);
    assert_eq!(back.node_effects, spec.node_effects);
    assert_eq!(back.edge_effects, spec.edge_effects);
    assert_eq!(back.edge_conditions, spec.edge_conditions);
    // Variables come back by ascending id, as the model keeps them.
    assert_eq!(back.variables, vec![var(V0, 1), var(V1, 4)]);
    assert_eq!(back.next_variable_id, 2);
    assert!(back.next_effect_id >= 2, "{}", back.next_effect_id);
    // Resolving the answer again keeps everything, so it is a faithful copy.
    let again = resolve(&maze, &back).unwrap();
    assert_eq!(again.to_spec(&maze.graph), back);
}

#[test]
fn to_spec_lists_only_what_survived_pruning_and_keeps_every_variable() {
    let (mut maze, nodes, edges) = chain(3);
    maze.meta.conditions = resolve(&maze, &spec_with_everything(&nodes)).unwrap();
    maze.graph.remove_edge(edges[0].0);
    maze.graph.remove_edge(edges[1].0);
    assert_eq!(maze.meta.conditions.prune_dangling(&maze.graph), 2);

    let spec = maze.meta.conditions.to_spec(&maze.graph);
    assert!(spec.edge_effects.is_empty());
    assert!(spec.edge_conditions.is_empty());
    assert_eq!(spec.node_effects.len(), 1);
    assert_eq!(spec.variables.len(), 2);
}

#[test]
fn an_empty_model_gives_an_empty_spec() {
    let (maze, _, _) = chain(2);
    assert_eq!(
        MazeConditions::default().to_spec(&maze.graph),
        ConditionsSpec::default()
    );
}

#[test]
fn try_map_nodes_renames_every_reference_and_stops_at_the_first_error() {
    let (_, nodes, _) = chain(3);
    let spec = spec_with_everything(&nodes);
    let named = spec
        .try_map_nodes(|&n| Ok::<_, ()>(format!("n{n}")))
        .unwrap();
    assert_eq!(named.node_effects[0].0, format!("n{}", nodes[1]));
    assert_eq!(named.edge_effects[0].0.to, format!("n{}", nodes[1]));
    assert_eq!(named.edge_conditions[0].0.from, format!("n{}", nodes[1]));
    assert_eq!(named.edge_conditions[0].1, spec.edge_conditions[0].1);
    assert_eq!(named.next_effect_id, spec.next_effect_id);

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
    let spec = ConditionsSpec {
        next_variable_id: 40,
        next_effect_id: 1_000_000,
        ..spec_with_everything(&nodes)
    };
    let back = resolve(&maze, &spec).unwrap().to_spec(&maze.graph);
    assert_eq!((back.next_variable_id, back.next_effect_id), (40, 1_000_000));
}
