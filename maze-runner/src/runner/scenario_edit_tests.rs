use super::*;
use serde_json::{Value, json};

/// Runs one op on `scenario` the way the wasm export does: JSON in, JSON out. The error side is
/// the parsed JSON of the error string.
fn run(scenario: Value, op: Value) -> Result<Value, Value> {
    let request: ScenarioEditRequest =
        serde_json::from_value(json!({ "scenario": scenario, "op": op })).unwrap();
    match scenario_edit(&request) {
        Ok(result) => Ok(serde_json::to_value(result).unwrap()),
        Err(error) => Err(serde_json::from_str(&error).unwrap()),
    }
}

fn ok(scenario: Value, op: Value) -> Value {
    run(scenario, op).unwrap()
}

fn code(scenario: Value, op: Value) -> Value {
    run(scenario, op).unwrap_err()
}

fn empty() -> Value {
    json!({})
}

fn point(x: i32, y: i32) -> Value {
    json!({ "point": [x, y] })
}

fn compare(var: u32, value: i32) -> Value {
    json!({ "nodes": [{ "type": "compare", "var": var, "op": "ge", "value": value }], "root": 0 })
}

fn set_condition(from: Value, to: Value, condition: Value) -> Value {
    json!({ "type": "set_passage_condition", "from": from, "to": to, "kind": "basic",
            "condition": condition })
}

fn add_event(node: Value, var: u32, delta: i32) -> Value {
    json!({ "type": "add_event", "node": node, "var": var, "delta": delta,
            "apply": "every_visit" })
}

#[test]
fn an_empty_config_gets_a_variable_with_the_first_id_and_a_counter() {
    let result = ok(empty(), json!({ "type": "add_variable", "initial": 5 }));
    assert_eq!(result["variable"], 0);
    assert_eq!(
        result["scenario"]["variables"],
        json!([{ "id": 0, "initial": 5 }])
    );
    assert_eq!(result["scenario"]["next_variable_id"], 1);
    assert_eq!(result["scenario"]["next_event_id"], 0);
    assert!(result.get("event").is_none());
    assert_eq!(result["removed_events"], json!([]));
}

#[test]
fn every_op_chains_on_the_config_the_previous_answer_returned() {
    let mut config =
        ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["scenario"].clone();
    let step = |config: &mut Value, op: Value| -> Value {
        let result = ok(config.clone(), op);
        *config = result["scenario"].clone();
        result
    };

    let added = step(&mut config, add_event(point(1, 0), 0, 2));
    assert_eq!(added["event"], 0);
    assert_eq!(
        config["node_events"],
        json!([{ "node": { "point": [1, 0] },
                 "events": [{ "id": 0, "var": 0, "delta": 2, "apply": "every_visit" }] }])
    );

    step(
        &mut config,
        json!({ "type": "update_event", "id": 0, "delta": -1, "apply": "first_visit" }),
    );
    assert_eq!(
        config["node_events"][0]["events"],
        json!([{ "id": 0, "var": 0, "delta": -1, "apply": "first_visit" }])
    );

    step(
        &mut config,
        set_condition(point(0, 0), point(1, 0), compare(0, 1)),
    );
    assert_eq!(config["passage_conditions"].as_array().unwrap().len(), 1);

    step(
        &mut config,
        json!({ "type": "set_variable_initial", "id": 0, "initial": 7 }),
    );
    assert_eq!(config["variables"], json!([{ "id": 0, "initial": 7 }]));

    step(&mut config, json!({ "type": "remove_event", "id": 0 }));
    assert_eq!(config["node_events"], json!([]));

    step(
        &mut config,
        json!({ "type": "remove_passage_condition", "from": point(0, 0), "to": point(1, 0),
                "kind": "basic" }),
    );
    assert_eq!(config["passage_conditions"], json!([]));
    // Ids stay spent after everything that used them is gone.
    assert_eq!(config["next_event_id"], 1);
}

#[test]
fn removing_a_variable_reports_what_went_with_it() {
    let mut config =
        ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["scenario"].clone();
    for op in [
        json!({ "type": "add_variable", "initial": 0 }),
        add_event(point(1, 0), 1, 1),
        add_event(point(2, 0), 0, 1),
        set_condition(point(0, 0), point(1, 0), compare(1, 3)),
        set_condition(point(1, 0), point(2, 0), compare(0, 3)),
    ] {
        config = ok(config, op)["scenario"].clone();
    }

    let result = ok(config, json!({ "type": "remove_variable", "id": 1 }));

    assert_eq!(result["removed_events"], json!([0]));
    assert_eq!(
        result["removed_passages"],
        json!([{ "from": { "point": [0, 0] }, "to": { "point": [1, 0] }, "kind": "basic" }])
    );
    let left = &result["scenario"];
    assert_eq!(left["variables"], json!([{ "id": 0, "initial": 0 }]));
    // The node that only had the removed variable's event has no entry any more.
    assert_eq!(left["node_events"].as_array().unwrap().len(), 1);
    assert_eq!(left["node_events"][0]["node"], point(2, 0));
    assert_eq!(left["passage_conditions"].as_array().unwrap().len(), 1);
}

#[test]
fn a_refused_op_names_its_reason_with_a_stable_code() {
    let with_var =
        ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["scenario"].clone();

    assert_eq!(
        code(
            with_var.clone(),
            json!({ "type": "remove_event", "id": 9 })
        ),
        json!({ "code": "unknown_event", "id": 9 })
    );
    assert_eq!(
        code(
            with_var.clone(),
            json!({ "type": "update_event", "id": 9, "delta": 1, "apply": "every_visit" })
        ),
        json!({ "code": "unknown_event", "id": 9 })
    );
    assert_eq!(
        code(
            with_var.clone(),
            json!({ "type": "remove_passage_condition", "from": point(0, 0), "to": point(1, 0),
                    "kind": "basic" })
        ),
        json!({ "code": "unknown_passage" })
    );
    assert_eq!(
        code(
            with_var.clone(),
            json!({ "type": "remove_variable", "id": 4 })
        ),
        json!({ "code": "unknown_variable", "var": 4 })
    );
    assert_eq!(
        code(with_var.clone(), add_event(point(0, 0), 4, 1)),
        json!({ "code": "unknown_variable", "var": 4 })
    );
    assert_eq!(
        code(
            with_var,
            set_condition(point(0, 0), point(1, 0), compare(4, 1))
        ),
        json!({ "code": "unknown_variable", "var": 4 })
    );
}

#[test]
fn limits_and_exhausted_counters_have_their_own_codes() {
    let full: Vec<Value> = (0..64)
        .map(|id| json!({ "id": id, "initial": 0 }))
        .collect();
    assert_eq!(
        code(
            json!({ "variables": full }),
            json!({ "type": "add_variable", "initial": 0 })
        ),
        json!({ "code": "too_many_variables" })
    );

    let exhausted = json!({ "variables": [{ "id": 0, "initial": 0 }],
                            "next_event_id": 4_294_967_296u64 });
    assert_eq!(
        code(exhausted, add_event(point(0, 0), 0, 1)),
        json!({ "code": "ids_exhausted" })
    );
}

#[test]
fn a_malformed_condition_is_invalid_condition_not_a_limit_code() {
    let config = ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["scenario"].clone();
    let mut nodes = vec![json!({ "type": "compare", "var": 0, "op": "eq", "value": 0 })];
    for i in 1..=maze_core::scenario::MAX_CONDITION_DEPTH {
        nodes.push(json!({ "type": "not", "child": i - 1 }));
    }
    let root = nodes.len() - 1;
    let error = code(
        config,
        set_condition(
            point(0, 0),
            point(1, 0),
            json!({ "nodes": nodes, "root": root }),
        ),
    );
    assert_eq!(error["code"], "invalid_condition");
    assert!(error["message"].as_str().unwrap().contains("deeper"));
}

#[test]
fn a_config_that_does_not_convert_or_repeats_an_id_is_refused() {
    let broken = json!({
        "variables": [{ "id": 0, "initial": 0 }],
        "passage_conditions": [{ "from": point(0, 0), "to": point(1, 0), "kind": "basic",
                       "condition": { "nodes": [], "root": 0 } }]
    });
    let error = code(broken, json!({ "type": "add_variable", "initial": 0 }));
    assert_eq!(error["code"], "invalid_config");
    assert!(
        error["message"]
            .as_str()
            .unwrap()
            .starts_with("scenario.passage_conditions[0]:")
    );

    let repeated = json!({
        "variables": [{ "id": 0, "initial": 0 }],
        "node_events": [
            { "node": point(0, 0), "events": [{ "id": 3, "var": 0, "delta": 1, "apply": "every_visit" }] },
            { "node": point(1, 0), "events": [{ "id": 3, "var": 0, "delta": 1, "apply": "every_visit" }] }
        ]
    });
    assert_eq!(
        code(
            repeated,
            json!({ "type": "set_variable_initial", "id": 0, "initial": 1 })
        ),
        json!({ "code": "duplicate_event", "id": 3 })
    );
}

#[test]
fn a_config_saved_without_event_ids_is_given_them_in_input_order() {
    let legacy = json!({
        "variables": [{ "id": 0, "initial": 0 }],
        "node_events": [
            { "node": point(0, 0), "events": [{ "var": 0, "delta": 1, "apply": "every_visit" }] },
            { "node": point(1, 0), "events": [
                { "id": 5, "var": 0, "delta": 2, "apply": "every_visit" },
                { "var": 0, "delta": 3, "apply": "first_visit" }
            ] }
        ]
    });
    let result = ok(
        legacy,
        json!({ "type": "set_variable_initial", "id": 0, "initial": 0 }),
    );
    let ids: Vec<_> = result["scenario"]["node_events"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|n| n["events"].as_array().unwrap())
        .map(|e| e["id"].as_u64().unwrap())
        .collect();
    // The given id is kept; the missing ones start past it, never meeting it.
    assert_eq!(ids, vec![6, 5, 7]);
    assert_eq!(result["scenario"]["next_event_id"], 8);
}

#[test]
fn the_same_node_named_two_ways_is_one_node_and_the_output_is_canonical() {
    let mut config =
        ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["scenario"].clone();
    config = ok(config, add_event(point(1, 0), 0, 1))["scenario"].clone();
    // `level: 0` is the same node as no level.
    let explicit = json!({ "point": [1, 0], "level": 0 });
    config = ok(config, add_event(explicit, 0, 2))["scenario"].clone();
    let entries = config["node_events"].as_array().unwrap();
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0]["events"].as_array().unwrap().len(), 2);
    assert!(entries[0]["node"].get("level").is_none());

    // `slot: 0` is another node than the point's original one.
    config = ok(
        config,
        add_event(json!({ "point": [1, 0], "slot": 0 }), 0, 1),
    )["scenario"]
        .clone();
    assert_eq!(config["node_events"].as_array().unwrap().len(), 2);
}

#[test]
fn two_entries_for_one_node_are_merged_on_any_edit() {
    let split = json!({
        "variables": [{ "id": 0, "initial": 0 }],
        "node_events": [
            { "node": point(1, 0), "events": [{ "id": 0, "var": 0, "delta": 1, "apply": "every_visit" }] },
            { "node": point(2, 0), "events": [] },
            { "node": point(1, 0), "events": [{ "id": 1, "var": 0, "delta": 2, "apply": "every_visit" }] }
        ]
    });
    let result = ok(
        split,
        json!({ "type": "set_variable_initial", "id": 0, "initial": 0 }),
    );
    let entries = result["scenario"]["node_events"].as_array().unwrap();
    assert_eq!(entries.len(), 1);
    let ids: Vec<_> = entries[0]["events"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["id"].as_u64().unwrap())
        .collect();
    assert_eq!(ids, vec![0, 1]);
}

#[test]
fn an_op_is_decoded_from_its_type_tag_and_a_bad_one_is_not_an_op() {
    assert!(
        serde_json::from_value::<ScenarioOp>(json!({ "type": "remove_event", "id": 1 })).is_ok()
    );
    assert!(serde_json::from_value::<ScenarioOp>(json!({ "type": "explode" })).is_err());
}

fn add_passage_event(from: Value, to: Value, var: u32, delta: i32, apply: &str) -> Value {
    json!({ "type": "add_passage_event", "from": from, "to": to, "kind": "basic",
            "var": var, "delta": delta, "apply": apply })
}

#[test]
fn passage_events_are_added_updated_and_removed_by_the_same_ids_as_node_events() {
    let mut config =
        ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["scenario"].clone();
    let step = |config: &mut Value, op: Value| -> Value {
        let result = ok(config.clone(), op);
        *config = result["scenario"].clone();
        result
    };

    let on_node = step(&mut config, add_event(point(1, 0), 0, 2));
    let on_edge = step(
        &mut config,
        add_passage_event(point(0, 0), point(1, 0), 0, 7, "first_visit"),
    );
    assert_eq!(
        (on_node["event"].clone(), on_edge["event"].clone()),
        (json!(0), json!(1))
    );
    assert_eq!(
        config["passage_events"],
        json!([{ "from": { "point": [0, 0] }, "to": { "point": [1, 0] }, "kind": "basic",
                 "events": [{ "id": 1, "var": 0, "delta": 7, "apply": "first_visit" }] }])
    );
    assert_eq!(config["next_event_id"], 2);

    step(
        &mut config,
        json!({ "type": "update_event", "id": 1, "delta": -3, "apply": "every_visit" }),
    );
    assert_eq!(config["passage_events"][0]["events"][0]["delta"], -3);

    step(&mut config, json!({ "type": "remove_event", "id": 1 }));
    assert_eq!(config["passage_events"], json!([]));
    assert_eq!(config["node_events"][0]["events"][0]["id"], 0);
}

#[test]
fn removing_a_variable_reports_its_passage_events_among_the_removed_events() {
    let mut config =
        ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["scenario"].clone();
    for op in [
        add_event(point(1, 0), 0, 1),
        add_passage_event(point(0, 0), point(1, 0), 0, 1, "every_visit"),
    ] {
        config = ok(config, op)["scenario"].clone();
    }
    let result = ok(config, json!({ "type": "remove_variable", "id": 0 }));
    assert_eq!(result["removed_events"], json!([0, 1]));
    assert_eq!(result["scenario"]["passage_events"], json!([]));
    assert_eq!(result["scenario"]["node_events"], json!([]));
}

#[test]
fn a_passage_effect_on_an_undeclared_variable_is_refused() {
    let error = code(
        empty(),
        add_passage_event(point(0, 0), point(1, 0), 4, 1, "every_visit"),
    );
    assert_eq!(error, json!({ "code": "unknown_variable", "var": 4 }));
}
