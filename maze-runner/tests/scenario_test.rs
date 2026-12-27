/// GitHub issue #1156: the scenario travels from the JSON config through `build_maze` into
/// `maze.meta.scenario`, and resolving them never changes what generation produces.
use maze_core::graph::EdgeKind;
use maze_core::{Condition, PlayerState, ScenarioVarId};
use maze_runner::config::{ConditionDto, ConditionNodeDto, GenerateConfig, PassageConditionDto};
use maze_runner::run_from_config;

const FIXTURE: &str = "tests/fixtures/issue-1156-scenario.json";

fn fixture() -> GenerateConfig {
    let json = std::fs::read_to_string(FIXTURE).expect("fixture must be readable");
    serde_json::from_str(&json).expect("fixture must parse")
}

fn edge_triples(config: &GenerateConfig, seed: u64) -> Vec<(u64, u64, EdgeKind)> {
    let result = run_from_config(seed, config).expect("generation must succeed");
    let mut edges: Vec<_> = result
        .graph
        .edges()
        .map(|e| (e.from, e.to, e.kind))
        .collect();
    edges.sort();
    edges
}

#[test]
fn scenario_from_the_config_land_in_the_maze_meta() {
    let result = run_from_config(1, &fixture()).expect("generation must succeed");
    let scenario = &result.scenario;

    assert_eq!(scenario.variables().len(), 2);
    let conditioned: Vec<_> = result
        .graph
        .edges()
        .filter(|e| scenario.edge_condition(&result.graph, e.id).is_some())
        .collect();
    // The first passage is two-way, so its one condition covers both of its edges.
    assert_eq!(conditioned.len(), 3, "both conditioned passage_conditions survive");

    // The one-way passage is gated on `v0 >= 1 AND v1 != 0`; entering node (1,0) feeds both.
    let one_way = conditioned
        .iter()
        .find(|e| matches!(scenario.edge_condition(&result.graph, e.id), Some(Condition::All(_))))
        .expect("the composite condition sits on the one-way passage");
    let into_middle = result
        .graph
        .edges()
        .find(|e| e.to == one_way.from && scenario.edge_condition(&result.graph, e.id).is_some())
        .expect("the first passage into the middle node is conditioned too");
    assert_eq!(into_middle.kind, EdgeKind::Basic);

    let mut state = PlayerState::start(scenario, into_middle.from).unwrap();
    assert_eq!(
        state.condition_satisfied(scenario, &result.graph, one_way.id),
        Ok(false),
        "the gate is shut before the middle node was entered"
    );
    state.enter(scenario, one_way.from).unwrap();
    assert_eq!(state.value(scenario, ScenarioVarId(0)), Ok(1));
    assert_eq!(state.value(scenario, ScenarioVarId(1)), Ok(2));
    assert_eq!(state.condition_satisfied(scenario, &result.graph, one_way.id), Ok(true));
}

#[test]
fn resolving_the_scenario_does_not_change_the_generated_graph() {
    let with = fixture();
    let mut without = fixture();
    without.scenario = Default::default();
    for seed in [0, 1, 7] {
        assert_eq!(
            edge_triples(&with, seed),
            edge_triples(&without, seed),
            "seed {seed}"
        );
    }
}

#[test]
fn a_config_without_a_scenario_leaves_the_meta_empty() {
    let mut config = fixture();
    config.scenario = Default::default();
    let result = run_from_config(1, &config).expect("generation must succeed");
    assert!(!result.scenario.has_references());
    assert!(result.scenario.variables().is_empty());
}

#[test]
fn a_condition_on_a_passage_the_graph_lacks_is_a_config_error() {
    let mut config = fixture();
    let first = config.scenario.passage_conditions.remove(0);
    // (0,0) and (2,0) are not neighbours, so no passage joins them.
    config.scenario.passage_conditions.push(PassageConditionDto {
        from: serde_json::from_str(r#"{"point": [0, 0]}"#).unwrap(),
        to: serde_json::from_str(r#"{"point": [2, 0]}"#).unwrap(),
        ..first
    });
    let Err(error) = run_from_config(1, &config) else {
        panic!("a missing passage must fail the run");
    };
    assert!(error.starts_with("scenario:"), "{error}");
}

#[test]
fn an_endpoint_outside_the_field_is_a_config_error() {
    let mut config = fixture();
    config.scenario.node_events[0].node =
        serde_json::from_str(r#"{"point": [500, 500]}"#).unwrap();
    let Err(error) = run_from_config(1, &config) else {
        panic!("an unresolvable endpoint must fail the run");
    };
    assert!(error.contains("scenario.node_events[0]"), "{error}");
}

#[test]
fn a_malformed_flat_condition_is_a_config_error() {
    let mut config = fixture();
    config.scenario.passage_conditions[0].condition = ConditionDto {
        nodes: vec![ConditionNodeDto::Not { child: 0 }],
        root: 0,
    };
    let Err(error) = run_from_config(1, &config) else {
        panic!("a self-referencing node must fail the run");
    };
    assert!(error.contains("scenario.passage_conditions[0]"), "{error}");
}

// --- Conditions output (what the finished run hands back) ------------------------------------

fn output_json(result: &maze_runner::MazeRunResult) -> serde_json::Value {
    serde_json::to_value(&result.scenario_config).expect("output must serialize")
}

fn sorted(mut items: Vec<serde_json::Value>) -> Vec<String> {
    let mut texts: Vec<_> = items.drain(..).map(|v| v.to_string()).collect();
    texts.sort();
    texts
}

#[test]
fn the_output_holds_what_the_config_declared_with_ids_and_counters_filled_in() {
    let config = fixture();
    let result = run_from_config(1, &config).expect("generation must succeed");
    let out = output_json(&result);

    assert_eq!(out["variables"].as_array().unwrap().len(), 2);
    let node_events = out["node_events"].as_array().unwrap();
    assert_eq!(node_events.len(), 1);
    assert_eq!(node_events[0]["node"]["point"], serde_json::json!([1, 0]));
    let ids: Vec<_> = node_events[0]["events"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["id"].as_u64().unwrap())
        .collect();
    assert_eq!(ids, [0, 1]);
    assert_eq!(out["passage_conditions"].as_array().unwrap().len(), 2);
    assert_eq!(out["next_variable_id"], 2);
    assert_eq!(out["next_event_id"], 2);
    assert!(!result.scenario_config.is_empty());
}

/// The output is a config the next run (or an editor) can take as is: loading it back reproduces it.
#[test]
fn feeding_the_output_back_reproduces_it() {
    let first = run_from_config(1, &fixture()).expect("generation must succeed");
    let mut config = fixture();
    config.scenario = first.scenario_config.clone();
    let second = run_from_config(1, &config).expect("the output must be a valid config");

    let (a, b) = (output_json(&first), output_json(&second));
    assert_eq!(a["variables"], b["variables"]);
    assert_eq!(a["node_events"], b["node_events"]);
    assert_eq!(a["next_variable_id"], b["next_variable_id"]);
    assert_eq!(a["next_event_id"], b["next_event_id"]);
    assert_eq!(
        sorted(a["passage_conditions"].as_array().unwrap().clone()),
        sorted(b["passage_conditions"].as_array().unwrap().clone())
    );
}

/// A node split off by `split_points` is named by its declared slot, the original node of the
/// same point by none.
#[test]
fn a_split_node_is_reported_with_its_declared_slot() {
    let mut config = fixture();
    config.split_points = vec![((1, 0), 5, 0)];
    config.preset_connections.push(
        serde_json::from_str(
            r#"{ "from": { "point": [1, 0], "slot": 5 }, "to": { "point": [2, 0] }, "state": "passage" }"#,
        )
        .unwrap(),
    );
    let mut split_events = config.scenario.node_events[0].clone();
    split_events.node = serde_json::from_str(r#"{"point": [1, 0], "slot": 5}"#).unwrap();
    for event in &mut split_events.events {
        event.id = None;
    }
    config.scenario.node_events.push(split_events);

    let result = run_from_config(1, &config).expect("generation must succeed");
    let out = output_json(&result);
    let mut slots: Vec<_> = out["node_events"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["node"]["slot"].as_u64())
        .collect();
    slots.sort();
    assert_eq!(slots, [None, Some(5)]);
}

#[test]
fn a_run_without_a_scenario_reports_none() {
    let mut config = fixture();
    config.scenario = Default::default();
    let result = run_from_config(1, &config).expect("generation must succeed");
    assert!(result.scenario_config.is_empty());
}

#[test]
fn passage_events_come_back_named_by_their_endpoints() {
    let mut config = fixture();
    config.scenario.passage_events.push(
        serde_json::from_str(
            r#"{
                "from": { "point": [0, 0] }, "to": { "point": [1, 0] }, "kind": "basic",
                "events": [{ "var": 1, "delta": 2, "apply": "first_visit" }]
            }"#,
        )
        .unwrap(),
    );
    let result = run_from_config(1, &config).expect("generation must succeed");
    let out = output_json(&result);

    let passage_events = out["passage_events"].as_array().unwrap();
    assert_eq!(passage_events.len(), 1);
    assert_eq!(passage_events[0]["from"]["point"], serde_json::json!([0, 0]));
    assert_eq!(passage_events[0]["to"]["point"], serde_json::json!([1, 0]));
    // Ids run on from the node events (0, 1), and the counter follows.
    assert_eq!(passage_events[0]["events"][0]["id"], 2);
    assert_eq!(out["next_event_id"], 3);
}

/// A node with no endpoint cannot be named; the output refuses instead of dropping what hangs on it.
#[test]
fn the_output_names_a_node_that_has_no_endpoint() {
    let result = run_from_config(1, &fixture()).expect("generation must succeed");
    let error = maze_runner::config::ScenarioConfigDto::from_resolved(
        &result.scenario,
        &result.graph,
        |_| None,
    )
    .unwrap_err();
    assert!(error.contains("has no preset endpoint"), "{error}");
}
