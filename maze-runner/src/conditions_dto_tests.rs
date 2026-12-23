use super::*;
use crate::config_dto::PresetEndpointDto;
use maze_core::graph::EdgeKind;
use maze_core::{Condition, EdgeKey, VariableId};

fn compare(var: u32, value: i32) -> ConditionNodeDto {
    ConditionNodeDto::Compare {
        var,
        op: CmpOpDto::Eq,
        value,
    }
}

fn dto(nodes: Vec<ConditionNodeDto>) -> ConditionDto {
    let root = nodes.len().saturating_sub(1);
    ConditionDto { nodes, root }
}

fn err(condition: ConditionDto) -> String {
    condition.to_condition().unwrap_err()
}

#[test]
fn a_lone_comparison_converts() {
    let got = dto(vec![ConditionNodeDto::Compare {
        var: 3,
        op: CmpOpDto::Ne,
        value: -2,
    }])
    .to_condition()
    .unwrap();
    assert_eq!(
        got,
        Condition::Compare {
            var: VariableId(3),
            op: maze_core::CmpOp::Ne,
            value: -2
        }
    );
}

#[test]
fn every_wire_op_and_edge_kind_maps_to_its_core_counterpart() {
    use maze_core::CmpOp;
    let ops = [
        (CmpOpDto::Lt, CmpOp::Lt),
        (CmpOpDto::Le, CmpOp::Le),
        (CmpOpDto::Gt, CmpOp::Gt),
        (CmpOpDto::Ge, CmpOp::Ge),
        (CmpOpDto::Eq, CmpOp::Eq),
        (CmpOpDto::Ne, CmpOp::Ne),
    ];
    for (wire, core) in ops {
        let got = dto(vec![ConditionNodeDto::Compare {
            var: 0,
            op: wire,
            value: 0,
        }])
        .to_condition()
        .unwrap();
        assert_eq!(
            got,
            Condition::Compare {
                var: VariableId(0),
                op: core,
                value: 0
            }
        );
    }
    let kinds = [
        (EdgeKindDto::Basic, EdgeKind::Basic),
        (EdgeKindDto::Teleport, EdgeKind::Teleport),
        (EdgeKindDto::VerticalPassage, EdgeKind::VerticalPassage),
        (EdgeKindDto::Elevator, EdgeKind::Elevator),
    ];
    for (wire, core) in kinds {
        assert_eq!(edge_kind(wire), core);
    }
}

#[test]
fn composite_trees_convert_in_child_order() {
    let got = dto(vec![
        compare(0, 1),
        compare(1, 2),
        ConditionNodeDto::Any {
            children: vec![0, 1],
        },
        compare(2, 3),
        ConditionNodeDto::Not { child: 3 },
        ConditionNodeDto::All {
            children: vec![2, 4],
        },
    ])
    .to_condition()
    .unwrap();
    let leaf = |var, value| Condition::Compare {
        var: VariableId(var),
        op: maze_core::CmpOp::Eq,
        value,
    };
    assert_eq!(
        got,
        Condition::All(vec![
            Condition::Any(vec![leaf(0, 1), leaf(1, 2)]),
            Condition::Not(Box::new(leaf(2, 3))),
        ])
    );
}

#[test]
fn empty_all_and_any_convert() {
    assert_eq!(
        dto(vec![ConditionNodeDto::All { children: vec![] }])
            .to_condition()
            .unwrap(),
        Condition::All(vec![])
    );
    assert_eq!(
        dto(vec![ConditionNodeDto::Any { children: vec![] }])
            .to_condition()
            .unwrap(),
        Condition::Any(vec![])
    );
}

#[test]
fn an_empty_node_list_is_rejected() {
    assert!(
        err(ConditionDto {
            nodes: vec![],
            root: 0
        })
        .contains("no nodes")
    );
}

#[test]
fn a_root_that_is_not_the_last_node_is_rejected() {
    let mut condition = dto(vec![compare(0, 0), compare(0, 1)]);
    condition.root = 0;
    assert!(err(condition).contains("root"));
    let mut condition = dto(vec![compare(0, 0)]);
    condition.root = 5;
    assert!(err(condition).contains("root"));
}

#[test]
fn a_child_index_pointing_at_itself_or_forward_is_rejected() {
    let own = dto(vec![compare(0, 0), ConditionNodeDto::Not { child: 1 }]);
    assert!(err(own).contains("not before"));
    let forward = dto(vec![
        ConditionNodeDto::Not { child: 1 },
        compare(0, 0),
        ConditionNodeDto::All {
            children: vec![0, 1],
        },
    ]);
    assert!(err(forward).contains("not before"));
}

#[test]
fn a_child_shared_by_two_parents_is_rejected() {
    let shared = dto(vec![
        compare(0, 0),
        ConditionNodeDto::Not { child: 0 },
        ConditionNodeDto::All {
            children: vec![0, 1],
        },
    ]);
    assert!(err(shared).contains("several"));
    let twice = dto(vec![
        compare(0, 0),
        ConditionNodeDto::All {
            children: vec![0, 0],
        },
    ]);
    assert!(err(twice).contains("several"));
}

#[test]
fn an_orphan_node_is_rejected() {
    let orphan = dto(vec![compare(0, 0), compare(1, 1), compare(2, 2)]);
    assert!(err(orphan).contains("not a child"));
}

#[test]
fn nodes_beyond_the_size_limit_are_rejected_before_anything_is_built() {
    let nodes = (0..=MAX_CONDITION_NODES).map(|_| compare(0, 0)).collect();
    assert!(err(dto(nodes)).contains("more than"));
}

#[test]
fn nesting_beyond_the_depth_limit_is_rejected() {
    let chain = |depth: usize| {
        let mut nodes = vec![compare(0, 0)];
        for i in 1..depth {
            nodes.push(ConditionNodeDto::Not { child: i - 1 });
        }
        dto(nodes)
    };
    assert!(chain(MAX_CONDITION_DEPTH).to_condition().is_ok());
    assert!(err(chain(MAX_CONDITION_DEPTH + 1)).contains("deeper"));
    // Far over the limit but under the size cap would still stop at the depth check.
    assert!(err(chain(MAX_CONDITION_NODES)).contains("deeper"));
}

#[test]
fn wire_json_deserializes_with_tagged_nodes() {
    let json = r#"{
        "variables": [{"id": 0, "initial": 2}],
        "node_effects": [
            {"node": {"point": [1, 0]}, "effects": [{"var": 0, "delta": -1, "apply": "first_visit"}]}
        ],
        "passages": [{
            "from": {"point": [0, 0]}, "to": {"point": [1, 0]}, "kind": "basic",
            "condition": {"nodes": [
                {"type": "compare", "var": 0, "op": "ge", "value": 1},
                {"type": "not", "child": 0}
            ], "root": 1}
        }]
    }"#;
    let config: ConditionsConfigDto = serde_json::from_str(json).unwrap();
    assert!(!config.is_empty());
    let spec = config
        .to_spec(|dto| Ok(u64::from(dto.point[0] as u32)))
        .unwrap();
    assert_eq!(spec.variables.len(), 1);
    assert_eq!(spec.node_effects[0].0, 1);
    assert_eq!(spec.node_effects[0].1[0].delta, -1);
    let (key, condition) = &spec.edge_conditions[0];
    assert_eq!(
        *key,
        EdgeKey {
            from: 0,
            to: 1,
            kind: maze_core::graph::EdgeKind::Basic
        }
    );
    assert!(matches!(condition, Condition::Not(_)));
}

#[test]
fn an_empty_config_is_empty_and_an_unresolvable_endpoint_names_its_entry() {
    assert!(ConditionsConfigDto::default().is_empty());
    let config: ConditionsConfigDto =
        serde_json::from_str(r#"{"node_effects": [{"node": {"point": [9, 9]}, "effects": []}]}"#)
            .unwrap();
    let error = config
        .to_spec(|_| Err("no such node".to_string()))
        .unwrap_err();
    assert_eq!(error, "conditions.node_effects[0]: no such node");
}

#[test]
fn an_invalid_condition_names_its_passage() {
    let config: ConditionsConfigDto = serde_json::from_str(
        r#"{"passages": [{
            "from": {"point": [0, 0]}, "to": {"point": [1, 0]}, "kind": "teleport",
            "condition": {"nodes": [], "root": 0}
        }]}"#,
    )
    .unwrap();
    let error = config.to_spec(|_| Ok(0)).unwrap_err();
    assert!(error.starts_with("conditions.passages[0]:"), "{error}");
}

// --- Round trips and ids -------------------------------------------------------------------

fn leaf(var: u32, value: i32) -> Condition {
    Condition::Compare {
        var: VariableId(var),
        op: maze_core::CmpOp::Ge,
        value,
    }
}

#[test]
fn from_condition_is_the_inverse_of_to_condition() {
    let conditions = [
        leaf(0, 1),
        Condition::All(vec![]),
        Condition::Any(vec![]),
        Condition::Not(Box::new(leaf(2, -3))),
        Condition::All(vec![
            Condition::Any(vec![leaf(0, 1), Condition::Not(Box::new(leaf(1, 2)))]),
            Condition::All(vec![]),
            leaf(3, 4),
            Condition::Not(Box::new(Condition::All(vec![leaf(5, 6)]))),
        ]),
    ];
    for condition in conditions {
        let flat = ConditionDto::from_condition(&condition);
        assert_eq!(flat.root, flat.nodes.len() - 1);
        assert_eq!(flat.to_condition().unwrap(), condition, "{flat:?}");
    }
}

#[test]
fn from_condition_lists_children_before_their_parent() {
    let flat = ConditionDto::from_condition(&Condition::Not(Box::new(leaf(0, 1))));
    assert_eq!(flat.nodes.len(), 2);
    assert!(matches!(flat.nodes[0], ConditionNodeDto::Compare { .. }));
    assert_eq!(flat.nodes[1], ConditionNodeDto::Not { child: 0 });
}

#[test]
fn an_endpoint_key_treats_level_zero_as_no_level_but_no_slot_as_not_slot_zero() {
    let dto = |level, slot| PresetEndpointDto {
        point: [1, 2],
        slot,
        level,
    };
    assert_eq!(
        EndpointKey::from_dto(&dto(None, None)),
        EndpointKey::from_dto(&dto(Some(0), None))
    );
    assert_ne!(
        EndpointKey::from_dto(&dto(None, None)),
        EndpointKey::from_dto(&dto(None, Some(0)))
    );
    assert_ne!(
        EndpointKey::from_dto(&dto(None, None)),
        EndpointKey::from_dto(&dto(Some(1), None))
    );
    assert_eq!(
        EndpointKey::from_dto(&dto(Some(0), None)).to_dto(),
        dto(None, None)
    );
    assert_eq!(
        EndpointKey::from_dto(&dto(Some(2), Some(3))).to_dto(),
        dto(Some(2), Some(3))
    );
}

fn full_config() -> ConditionsConfigDto {
    serde_json::from_str(
        r#"{
        "variables": [{"id": 4, "initial": 2}, {"id": 1, "initial": 0}],
        "node_effects": [
            {"node": {"point": [1, 0]}, "effects": [
                {"id": 2, "var": 4, "delta": -1, "apply": "first_visit"},
                {"id": 0, "var": 1, "delta": 3, "apply": "every_visit"}]},
            {"node": {"point": [2, 0], "level": 1, "slot": 3}, "effects": [
                {"id": 1, "var": 1, "delta": 1, "apply": "every_visit"}]}
        ],
        "passages": [
            {"from": {"point": [0, 0]}, "to": {"point": [1, 0]}, "kind": "teleport",
             "condition": {"nodes": [
                {"type": "compare", "var": 4, "op": "le", "value": 1},
                {"type": "compare", "var": 1, "op": "ne", "value": 2},
                {"type": "any", "children": [0, 1]}], "root": 2}}
        ],
        "next_variable_id": 5,
        "next_effect_id": 3
    }"#,
    )
    .unwrap()
}

#[test]
fn a_config_survives_the_trip_through_the_spec_unchanged() {
    let config = full_config();
    let spec = config.to_key_spec().unwrap();
    assert_eq!(spec.validate(), Ok(()));
    assert_eq!(ConditionsConfigDto::from_spec(&spec), config);
}

#[test]
fn effects_without_an_id_are_numbered_past_every_given_id_and_the_counter() {
    let mut config = full_config();
    for entry in &mut config.node_effects {
        for effect in &mut entry.effects {
            effect.id = None;
        }
    }
    config.node_effects[0].effects[1].id = Some(10);
    config.next_effect_id = Some(4);
    let spec = config.to_key_spec().unwrap();
    let ids: Vec<u32> = spec
        .node_effects
        .iter()
        .flat_map(|(_, effects)| effects.iter().map(|e| e.id.0))
        .collect();
    assert_eq!(ids, vec![11, 10, 12]);
    assert_eq!(spec.next_effect_id, 13);
    assert_eq!(spec.validate(), Ok(()));
}

#[test]
fn a_config_without_counters_starts_them_from_zero_and_the_editor_catches_up() {
    let mut config = full_config();
    config.next_variable_id = None;
    config.next_effect_id = None;
    let mut spec = config.to_key_spec().unwrap();
    spec.normalize();
    assert_eq!((spec.next_variable_id, spec.next_effect_id), (5, 3));
}

#[test]
fn to_spec_keeps_each_entry_in_place_and_leaves_repeated_keys_to_validate() {
    let config = full_config();
    // Two distinct wire points that resolve to one node.
    let spec = config.to_spec(|_| Ok(7)).unwrap();
    assert_eq!(spec.node_effects.len(), 2);
    assert_eq!(spec.node_effects[0].1.len(), 2);
    assert_eq!((spec.next_variable_id, spec.next_effect_id), (5, 3));

    let mut twice = full_config();
    twice.passages.push(twice.passages[0].clone());
    let spec = twice.to_spec(|_| Ok(7)).unwrap();
    assert_eq!(
        spec.validate(),
        Err(maze_core::ConditionConfigError::DuplicatePassage)
    );
}

#[test]
fn a_config_with_ids_and_counters_deserializes_and_reserializes_with_them() {
    let config = full_config();
    let value = serde_json::to_value(&config).unwrap();
    assert_eq!(value["next_variable_id"], 5);
    assert_eq!(value["node_effects"][0]["effects"][0]["id"], 2);
    // `None` endpoint fields are left out, set ones are kept.
    assert_eq!(
        value["node_effects"][0]["node"],
        serde_json::json!({ "point": [1, 0] })
    );
    assert_eq!(
        value["node_effects"][1]["node"],
        serde_json::json!({ "point": [2, 0], "level": 1, "slot": 3 })
    );
}

// --- Passage effects ------------------------------------------------------------------------

fn passage_effects_config() -> ConditionsConfigDto {
    serde_json::from_str(
        r#"{
        "variables": [{"id": 0, "initial": 0}],
        "node_effects": [
            {"node": {"point": [1, 0]}, "effects": [
                {"id": 1, "var": 0, "delta": 1, "apply": "every_visit"}]}
        ],
        "passage_effects": [
            {"from": {"point": [0, 0]}, "to": {"point": [1, 0]}, "kind": "basic", "effects": [
                {"id": 0, "var": 0, "delta": 5, "apply": "first_visit"},
                {"id": 2, "var": 0, "delta": -1, "apply": "every_visit"}]}
        ],
        "next_variable_id": 1,
        "next_effect_id": 3
    }"#,
    )
    .unwrap()
}

#[test]
fn passage_effects_survive_the_trip_through_the_spec_unchanged() {
    let config = passage_effects_config();
    assert!(!config.is_empty());
    let spec = config.to_key_spec().unwrap();
    assert_eq!(spec.validate(), Ok(()));
    assert_eq!(spec.edge_effects.len(), 1);
    assert_eq!(ConditionsConfigDto::from_spec(&spec), config);
}

#[test]
fn a_config_with_only_passage_effects_is_not_empty_and_one_without_the_field_loads() {
    let only: ConditionsConfigDto = serde_json::from_str(
        r#"{"passage_effects": [{"from": {"point": [0, 0]}, "to": {"point": [1, 0]},
            "kind": "basic", "effects": []}]}"#,
    )
    .unwrap();
    assert!(!only.is_empty());
    assert!(full_config().passage_effects.is_empty());
    let value = serde_json::to_value(ConditionsConfigDto::from_spec(
        &full_config().to_key_spec().unwrap(),
    ))
    .unwrap();
    assert_eq!(value["passage_effects"], serde_json::json!([]));
}

#[test]
fn ids_missing_from_node_and_passage_effects_come_from_one_counter() {
    let mut config = passage_effects_config();
    config.node_effects[0].effects[0].id = None;
    config.passage_effects[0].effects[0].id = None;
    config.next_effect_id = None;
    let spec = config.to_key_spec().unwrap();
    // The one given id (2) is kept; the others are numbered past it, node effects first.
    assert_eq!(spec.node_effects[0].1[0].id.0, 3);
    let on_edge: Vec<u32> = spec.edge_effects[0].1.iter().map(|e| e.id.0).collect();
    assert_eq!(on_edge, vec![4, 2]);
    assert_eq!(spec.next_effect_id, 5);
    assert_eq!(spec.validate(), Ok(()));
}

#[test]
fn a_passage_effect_endpoint_error_names_its_entry() {
    let config = passage_effects_config();
    let error = config
        .to_spec(|endpoint| {
            if endpoint.point == [1, 0] {
                Err("no such node".to_string())
            } else {
                Ok(0)
            }
        })
        .unwrap_err();
    assert_eq!(error, "conditions.node_effects[0]: no such node");

    let mut only_edges = passage_effects_config();
    only_edges.node_effects.clear();
    let error = only_edges
        .to_spec(|endpoint| {
            if endpoint.point == [1, 0] {
                Err("no such node".to_string())
            } else {
                Ok(0)
            }
        })
        .unwrap_err();
    assert_eq!(error, "conditions.passage_effects[0]: no such node");
}

#[test]
fn a_repeated_passage_effect_id_is_caught_by_validate() {
    let mut config = passage_effects_config();
    config.passage_effects[0].effects[1].id = Some(1);
    let spec = config.to_spec(|_| Ok(7)).unwrap();
    assert_eq!(
        spec.validate(),
        Err(maze_core::ConditionConfigError::DuplicateEffect(
            maze_core::EffectId(1)
        ))
    );
}
