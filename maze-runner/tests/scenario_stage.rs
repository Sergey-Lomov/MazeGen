/// GitHub issue #1164: the scenario stage places the start, the finish and the scenario components,
/// at fixed positions or at random ones, deterministically per seed.
use maze_runner::config::{GenerateConfig, StageConfig};
use maze_runner::run_from_config;
use maze_runner::scenario_components::{
    NodeEventsRequestDto, PassageConditionRequestDto, PassageEventsRequestDto,
    ScenarioWarningDto, ScenarioWarningKindDto,
};
use maze_runner::scenario_dto::{
    CmpOpDto, ConditionDto, ConditionNodeDto, EdgeKindDto, ScenarioEventApplyDto,
    ScenarioEventDto, ScenarioVarDto,
};

fn base_config() -> GenerateConfig {
    let mut config = GenerateConfig::default();
    config.scenario.variables = vec![ScenarioVarDto { id: 0, initial: 0 }];
    config
}

fn event() -> ScenarioEventDto {
    ScenarioEventDto {
        id: None,
        var: 0,
        delta: 1,
        apply: ScenarioEventApplyDto::FirstVisit,
    }
}

fn node_events(count: usize) -> Vec<NodeEventsRequestDto> {
    (0..count)
        .map(|_| NodeEventsRequestDto {
            node: None,
            events: vec![event()],
        })
        .collect()
}

#[test]
fn the_default_scenario_stage_places_start_and_finish() {
    let result = run_from_config(3, &base_config()).expect("generation must succeed");
    let start = result.start.expect("start is placed");
    let finish = result.finish.expect("finish is placed");
    assert_ne!(start, finish);
    assert!(result.scenario_warnings.is_empty());
}

#[test]
fn a_config_without_a_scenario_stage_places_nothing() {
    let mut config = base_config();
    config.stages.retain(|stage| !stage.scenario);
    let result = run_from_config(3, &config).expect("generation must succeed");
    assert_eq!(result.start, None);
    assert_eq!(result.finish, None);
}

#[test]
fn components_without_a_position_get_random_ones_deterministically() {
    let mut config = base_config();
    config.scenario_components.node_events = node_events(3);
    config.scenario_components.passage_events = vec![PassageEventsRequestDto {
        from: None,
        to: None,
        kind: EdgeKindDto::Basic,
        events: vec![event()],
    }];
    config.scenario_components.passage_conditions = vec![PassageConditionRequestDto {
        from: None,
        to: None,
        kind: EdgeKindDto::Basic,
        condition: ConditionDto {
            nodes: vec![ConditionNodeDto::Compare {
                var: 0,
                op: CmpOpDto::Ge,
                value: 0,
            }],
            root: 0,
        },
    }];

    let first = run_from_config(11, &config).expect("generation must succeed");
    let second = run_from_config(11, &config).expect("generation must succeed");
    assert_eq!(first.start, second.start);
    assert_eq!(first.finish, second.finish);
    assert_eq!(first.scenario_config, second.scenario_config);

    let placed = &first.scenario_config;
    assert!(first.scenario_warnings.is_empty());
    assert!(!placed.node_events.is_empty() && placed.node_events.len() <= 3);
    assert_eq!(placed.passage_events.len(), 1);
    assert_eq!(placed.passage_conditions.len(), 1);
}

#[test]
fn a_second_scenario_stage_does_not_duplicate_the_first_ones_work() {
    let mut once = base_config();
    once.scenario_components.node_events = node_events(2);
    let mut twice = once_clone(&once);
    twice.stages.push(StageConfig {
        id: "scenario_stage_2".to_string(),
        name: "Scenario 2".to_string(),
        rules: vec![],
        scenario: true,
    });

    let one = run_from_config(5, &once).expect("generation must succeed");
    let two = run_from_config(5, &twice).expect("generation must succeed");
    let events = |r: &maze_runner::MazeRunResult| {
        r.scenario_config
            .node_events
            .iter()
            .map(|entry| entry.events.len())
            .sum::<usize>()
    };
    assert_eq!(events(&one), 2);
    assert_eq!(events(&two), 2);
    assert_eq!(one.start, two.start);
}

fn once_clone(config: &GenerateConfig) -> GenerateConfig {
    let mut copy = base_config();
    copy.scenario_components.node_events = config.scenario_components.node_events.clone();
    copy
}

#[test]
fn a_passage_component_with_no_passage_of_its_kind_is_skipped_with_a_warning() {
    let mut config = base_config();
    config.scenario_components.passage_events = vec![PassageEventsRequestDto {
        from: None,
        to: None,
        kind: EdgeKindDto::Elevator,
        events: vec![event()],
    }];
    let result = run_from_config(2, &config).expect("generation must succeed");
    assert_eq!(
        result.scenario_warnings,
        vec![ScenarioWarningDto {
            kind: ScenarioWarningKindDto::PassageEvent,
            index: 0,
        }]
    );
    assert!(result.scenario_config.passage_events.is_empty());
}

#[test]
fn a_random_event_on_a_two_way_passage_is_shared_by_both_directions() {
    let mut config = base_config();
    config.scenario_components.passage_events = vec![PassageEventsRequestDto {
        from: None,
        to: None,
        kind: EdgeKindDto::Basic,
        events: vec![event()],
    }];
    for seed in [1, 2, 3] {
        let result = run_from_config(seed, &config).expect("generation must succeed");
        assert!(result.scenario_warnings.is_empty());
        let scenario = &result.scenario;
        let holding: Vec<_> = result
            .graph
            .edges()
            .filter(|e| !scenario.edge_events(&result.graph, e.id).is_empty())
            .collect();
        assert!(!holding.is_empty(), "seed {seed}: the event is placed");
        // Every edge holding the event has its reverse holding it too, or has no reverse.
        for edge in &holding {
            let reverse = result
                .graph
                .edges()
                .find(|other| other.from == edge.to && other.to == edge.from && other.kind == edge.kind);
            if let Some(reverse) = reverse {
                assert_eq!(
                    scenario.edge_events(&result.graph, reverse.id),
                    scenario.edge_events(&result.graph, edge.id),
                    "seed {seed}"
                );
            }
        }
    }
}
