use super::*;
use serde_json::{Value, json};

/// Runs one op on `conditions` the way the wasm export does: JSON in, JSON out. The error side is
/// the parsed JSON of the error string.
fn run(conditions: Value, op: Value) -> Result<Value, Value> {
    let request: ConditionsEditRequest =
        serde_json::from_value(json!({ "conditions": conditions, "op": op })).unwrap();
    match conditions_edit(&request) {
        Ok(result) => Ok(serde_json::to_value(result).unwrap()),
        Err(error) => Err(serde_json::from_str(&error).unwrap()),
    }
}

fn ok(conditions: Value, op: Value) -> Value {
    run(conditions, op).unwrap()
}

fn code(conditions: Value, op: Value) -> Value {
    run(conditions, op).unwrap_err()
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

fn add_effect(node: Value, var: u32, delta: i32) -> Value {
    json!({ "type": "add_effect", "node": node, "var": var, "delta": delta,
            "apply": "every_visit" })
}

#[test]
fn an_empty_config_gets_a_variable_with_the_first_id_and_a_counter() {
    let result = ok(empty(), json!({ "type": "add_variable", "initial": 5 }));
    assert_eq!(result["variable"], 0);
    assert_eq!(
        result["conditions"]["variables"],
        json!([{ "id": 0, "initial": 5 }])
    );
    assert_eq!(result["conditions"]["next_variable_id"], 1);
    assert_eq!(result["conditions"]["next_effect_id"], 0);
    assert!(result.get("effect").is_none());
    assert_eq!(result["removed_effects"], json!([]));
}

#[test]
fn every_op_chains_on_the_config_the_previous_answer_returned() {
    let mut config =
        ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["conditions"].clone();
    let step = |config: &mut Value, op: Value| -> Value {
        let result = ok(config.clone(), op);
        *config = result["conditions"].clone();
        result
    };

    let added = step(&mut config, add_effect(point(1, 0), 0, 2));
    assert_eq!(added["effect"], 0);
    assert_eq!(
        config["node_effects"],
        json!([{ "node": { "point": [1, 0] },
                 "effects": [{ "id": 0, "var": 0, "delta": 2, "apply": "every_visit" }] }])
    );

    step(
        &mut config,
        json!({ "type": "update_effect", "id": 0, "delta": -1, "apply": "first_visit" }),
    );
    assert_eq!(
        config["node_effects"][0]["effects"],
        json!([{ "id": 0, "var": 0, "delta": -1, "apply": "first_visit" }])
    );

    step(
        &mut config,
        set_condition(point(0, 0), point(1, 0), compare(0, 1)),
    );
    assert_eq!(config["passages"].as_array().unwrap().len(), 1);

    step(
        &mut config,
        json!({ "type": "set_variable_initial", "id": 0, "initial": 7 }),
    );
    assert_eq!(config["variables"], json!([{ "id": 0, "initial": 7 }]));

    step(&mut config, json!({ "type": "remove_effect", "id": 0 }));
    assert_eq!(config["node_effects"], json!([]));

    step(
        &mut config,
        json!({ "type": "remove_passage_condition", "from": point(0, 0), "to": point(1, 0),
                "kind": "basic" }),
    );
    assert_eq!(config["passages"], json!([]));
    // Ids stay spent after everything that used them is gone.
    assert_eq!(config["next_effect_id"], 1);
}

#[test]
fn removing_a_variable_reports_what_went_with_it() {
    let mut config =
        ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["conditions"].clone();
    for op in [
        json!({ "type": "add_variable", "initial": 0 }),
        add_effect(point(1, 0), 1, 1),
        add_effect(point(2, 0), 0, 1),
        set_condition(point(0, 0), point(1, 0), compare(1, 3)),
        set_condition(point(1, 0), point(0, 0), compare(0, 3)),
    ] {
        config = ok(config, op)["conditions"].clone();
    }

    let result = ok(config, json!({ "type": "remove_variable", "id": 1 }));

    assert_eq!(result["removed_effects"], json!([0]));
    assert_eq!(
        result["removed_passages"],
        json!([{ "from": { "point": [0, 0] }, "to": { "point": [1, 0] }, "kind": "basic" }])
    );
    let left = &result["conditions"];
    assert_eq!(left["variables"], json!([{ "id": 0, "initial": 0 }]));
    // The node that only had the removed variable's effect has no entry any more.
    assert_eq!(left["node_effects"].as_array().unwrap().len(), 1);
    assert_eq!(left["node_effects"][0]["node"], point(2, 0));
    assert_eq!(left["passages"].as_array().unwrap().len(), 1);
}

#[test]
fn a_refused_op_names_its_reason_with_a_stable_code() {
    let with_var =
        ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["conditions"].clone();

    assert_eq!(
        code(
            with_var.clone(),
            json!({ "type": "remove_effect", "id": 9 })
        ),
        json!({ "code": "unknown_effect", "id": 9 })
    );
    assert_eq!(
        code(
            with_var.clone(),
            json!({ "type": "update_effect", "id": 9, "delta": 1, "apply": "every_visit" })
        ),
        json!({ "code": "unknown_effect", "id": 9 })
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
        code(with_var.clone(), add_effect(point(0, 0), 4, 1)),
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
                            "next_effect_id": 4_294_967_296u64 });
    assert_eq!(
        code(exhausted, add_effect(point(0, 0), 0, 1)),
        json!({ "code": "ids_exhausted" })
    );
}

#[test]
fn a_malformed_condition_is_invalid_condition_not_a_limit_code() {
    let config = ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["conditions"].clone();
    let mut nodes = vec![json!({ "type": "compare", "var": 0, "op": "eq", "value": 0 })];
    for i in 1..=maze_core::conditions::MAX_CONDITION_DEPTH {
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
        "passages": [{ "from": point(0, 0), "to": point(1, 0), "kind": "basic",
                       "condition": { "nodes": [], "root": 0 } }]
    });
    let error = code(broken, json!({ "type": "add_variable", "initial": 0 }));
    assert_eq!(error["code"], "invalid_config");
    assert!(
        error["message"]
            .as_str()
            .unwrap()
            .starts_with("conditions.passages[0]:")
    );

    let repeated = json!({
        "variables": [{ "id": 0, "initial": 0 }],
        "node_effects": [
            { "node": point(0, 0), "effects": [{ "id": 3, "var": 0, "delta": 1, "apply": "every_visit" }] },
            { "node": point(1, 0), "effects": [{ "id": 3, "var": 0, "delta": 1, "apply": "every_visit" }] }
        ]
    });
    assert_eq!(
        code(
            repeated,
            json!({ "type": "set_variable_initial", "id": 0, "initial": 1 })
        ),
        json!({ "code": "duplicate_effect", "id": 3 })
    );
}

#[test]
fn a_config_saved_without_effect_ids_is_given_them_in_input_order() {
    let legacy = json!({
        "variables": [{ "id": 0, "initial": 0 }],
        "node_effects": [
            { "node": point(0, 0), "effects": [{ "var": 0, "delta": 1, "apply": "every_visit" }] },
            { "node": point(1, 0), "effects": [
                { "id": 5, "var": 0, "delta": 2, "apply": "every_visit" },
                { "var": 0, "delta": 3, "apply": "first_visit" }
            ] }
        ]
    });
    let result = ok(
        legacy,
        json!({ "type": "set_variable_initial", "id": 0, "initial": 0 }),
    );
    let ids: Vec<_> = result["conditions"]["node_effects"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|n| n["effects"].as_array().unwrap())
        .map(|e| e["id"].as_u64().unwrap())
        .collect();
    // The given id is kept; the missing ones start past it, never meeting it.
    assert_eq!(ids, vec![6, 5, 7]);
    assert_eq!(result["conditions"]["next_effect_id"], 8);
}

#[test]
fn the_same_node_named_two_ways_is_one_node_and_the_output_is_canonical() {
    let mut config =
        ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["conditions"].clone();
    config = ok(config, add_effect(point(1, 0), 0, 1))["conditions"].clone();
    // `level: 0` is the same node as no level.
    let explicit = json!({ "point": [1, 0], "level": 0 });
    config = ok(config, add_effect(explicit, 0, 2))["conditions"].clone();
    let entries = config["node_effects"].as_array().unwrap();
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0]["effects"].as_array().unwrap().len(), 2);
    assert!(entries[0]["node"].get("level").is_none());

    // `slot: 0` is another node than the point's original one.
    config = ok(
        config,
        add_effect(json!({ "point": [1, 0], "slot": 0 }), 0, 1),
    )["conditions"]
        .clone();
    assert_eq!(config["node_effects"].as_array().unwrap().len(), 2);
}

#[test]
fn two_entries_for_one_node_are_merged_on_any_edit() {
    let split = json!({
        "variables": [{ "id": 0, "initial": 0 }],
        "node_effects": [
            { "node": point(1, 0), "effects": [{ "id": 0, "var": 0, "delta": 1, "apply": "every_visit" }] },
            { "node": point(2, 0), "effects": [] },
            { "node": point(1, 0), "effects": [{ "id": 1, "var": 0, "delta": 2, "apply": "every_visit" }] }
        ]
    });
    let result = ok(
        split,
        json!({ "type": "set_variable_initial", "id": 0, "initial": 0 }),
    );
    let entries = result["conditions"]["node_effects"].as_array().unwrap();
    assert_eq!(entries.len(), 1);
    let ids: Vec<_> = entries[0]["effects"]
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
        serde_json::from_value::<ConditionsOp>(json!({ "type": "remove_effect", "id": 1 })).is_ok()
    );
    assert!(serde_json::from_value::<ConditionsOp>(json!({ "type": "explode" })).is_err());
}

fn add_passage_effect(from: Value, to: Value, var: u32, delta: i32, apply: &str) -> Value {
    json!({ "type": "add_passage_effect", "from": from, "to": to, "kind": "basic",
            "var": var, "delta": delta, "apply": apply })
}

#[test]
fn passage_effects_are_added_updated_and_removed_by_the_same_ids_as_node_effects() {
    let mut config =
        ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["conditions"].clone();
    let step = |config: &mut Value, op: Value| -> Value {
        let result = ok(config.clone(), op);
        *config = result["conditions"].clone();
        result
    };

    let on_node = step(&mut config, add_effect(point(1, 0), 0, 2));
    let on_edge = step(
        &mut config,
        add_passage_effect(point(0, 0), point(1, 0), 0, 7, "first_visit"),
    );
    assert_eq!(
        (on_node["effect"].clone(), on_edge["effect"].clone()),
        (json!(0), json!(1))
    );
    assert_eq!(
        config["passage_effects"],
        json!([{ "from": { "point": [0, 0] }, "to": { "point": [1, 0] }, "kind": "basic",
                 "effects": [{ "id": 1, "var": 0, "delta": 7, "apply": "first_visit" }] }])
    );
    assert_eq!(config["next_effect_id"], 2);

    step(
        &mut config,
        json!({ "type": "update_effect", "id": 1, "delta": -3, "apply": "every_visit" }),
    );
    assert_eq!(config["passage_effects"][0]["effects"][0]["delta"], -3);

    step(&mut config, json!({ "type": "remove_effect", "id": 1 }));
    assert_eq!(config["passage_effects"], json!([]));
    assert_eq!(config["node_effects"][0]["effects"][0]["id"], 0);
}

#[test]
fn removing_a_variable_reports_its_passage_effects_among_the_removed_effects() {
    let mut config =
        ok(empty(), json!({ "type": "add_variable", "initial": 0 }))["conditions"].clone();
    for op in [
        add_effect(point(1, 0), 0, 1),
        add_passage_effect(point(0, 0), point(1, 0), 0, 1, "every_visit"),
    ] {
        config = ok(config, op)["conditions"].clone();
    }
    let result = ok(config, json!({ "type": "remove_variable", "id": 0 }));
    assert_eq!(result["removed_effects"], json!([0, 1]));
    assert_eq!(result["conditions"]["passage_effects"], json!([]));
    assert_eq!(result["conditions"]["node_effects"], json!([]));
}

#[test]
fn a_passage_effect_on_an_undeclared_variable_is_refused() {
    let error = code(
        empty(),
        add_passage_effect(point(0, 0), point(1, 0), 4, 1, "every_visit"),
    );
    assert_eq!(error, json!({ "code": "unknown_variable", "var": 4 }));
}
