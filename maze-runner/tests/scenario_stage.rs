/// GitHub issue #1164: the scenario stage places the start, the finish and the scenario components,
/// at fixed positions or at random ones, deterministically per seed.
use maze_runner::config::{GenerateConfig, PresetConnectionDto, PresetConnectionStateDto, StageConfig};
use maze_runner::run_from_config;
use maze_runner::config::PresetEndpointDto;
use maze_runner::scenario_components::{
    NodeEventsRequestDto, PassageConditionRequestDto, PassageEventsRequestDto,
    ScenarioWarningDto, ScenarioWarningKindDto, WaypointRequestDto,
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
            zone_cells: None,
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
        zone_cells: None,
        kind: EdgeKindDto::Basic,
        kinds: None,
        one_way: false,
        events: vec![event()],
    }];
    config.scenario_components.passage_conditions = vec![PassageConditionRequestDto {
        from: None,
        to: None,
        zone_cells: None,
        kind: EdgeKindDto::Basic,
        kinds: None,
        one_way: false,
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
        zone_cells: None,
        kind: EdgeKindDto::Elevator,
        kinds: None,
        one_way: false,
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
        zone_cells: None,
        kind: EdgeKindDto::Basic,
        kinds: None,
        one_way: false,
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

/// GitHub issue #1165: a component with zone cells is placed only in them.
#[test]
fn a_node_event_with_zone_cells_lands_in_them() {
    let zone = vec![[0, 0, 0], [0, 1, 0], [0, 2, 0]];
    let mut config = base_config();
    config.scenario_components.node_events = vec![NodeEventsRequestDto {
        node: None,
        zone_cells: Some(zone.clone()),
        events: vec![event()],
    }];
    for seed in [1, 2, 3, 4] {
        let result = run_from_config(seed, &config).expect("generation must succeed");
        assert!(result.scenario_warnings.is_empty(), "seed {seed}");
        let [entry] = &result.scenario_config.node_events[..] else {
            panic!("seed {seed}: one entry expected");
        };
        let [x, y] = entry.node.point;
        assert!(zone.contains(&[0, x, y]), "seed {seed}: {x}:{y} is outside the zone");
    }
}

#[test]
fn a_zone_with_no_cells_skips_the_component_with_a_warning() {
    let mut config = base_config();
    config.scenario_components.node_events = vec![NodeEventsRequestDto {
        node: None,
        zone_cells: Some(vec![]),
        events: vec![event()],
    }];
    let result = run_from_config(1, &config).expect("generation must succeed");
    assert_eq!(
        result.scenario_warnings,
        vec![ScenarioWarningDto {
            kind: ScenarioWarningKindDto::NodeEvent,
            index: 0,
        }]
    );
    assert!(result.scenario_config.node_events.is_empty());
}

#[test]
fn a_passage_lies_in_a_zone_when_one_of_its_cells_does() {
    let zone = vec![[0, 0, 0]];
    let mut config = base_config();
    config.scenario_components.passage_events = vec![PassageEventsRequestDto {
        from: None,
        to: None,
        zone_cells: Some(zone.clone()),
        kind: EdgeKindDto::Basic,
        kinds: None,
        one_way: false,
        events: vec![event()],
    }];
    for seed in [1, 2, 3] {
        let result = run_from_config(seed, &config).expect("generation must succeed");
        assert!(result.scenario_warnings.is_empty(), "seed {seed}");
        let [entry] = &result.scenario_config.passage_events[..] else {
            panic!("seed {seed}: one entry expected");
        };
        let touches = [entry.from.point, entry.to.point].iter().any(|p| zone.contains(&[0, p[0], p[1]]));
        assert!(touches, "seed {seed}: the passage does not touch the zone");
    }
}

/// GitHub issue #1172: the start and the finish are requested like any other component, at a node or in a zone.
fn waypoint_at(point: [i32; 2]) -> WaypointRequestDto {
    WaypointRequestDto {
        node: Some(PresetEndpointDto {
            point,
            slot: None,
            level: None,
        }),
        zone_cells: None,
    }
}

fn waypoint_in(cells: Vec<[i32; 3]>) -> WaypointRequestDto {
    WaypointRequestDto {
        node: None,
        zone_cells: Some(cells),
    }
}

#[test]
fn a_waypoint_request_with_a_node_places_it_there() {
    let mut config = base_config();
    config.scenario_components.start = Some(waypoint_at([1, 1]));
    config.scenario_components.finish = Some(waypoint_at([2, 2]));
    let fixed = run_from_config(1, &config).expect("generation must succeed");
    let (start, finish) = (fixed.start.expect("start"), fixed.finish.expect("finish"));
    assert_ne!(start, finish);
    // The same cells asked for as one-cell zones resolve to the same nodes, whatever the seed.
    config.scenario_components.start = Some(waypoint_in(vec![[0, 1, 1]]));
    config.scenario_components.finish = Some(waypoint_in(vec![[0, 2, 2]]));
    for seed in [1, 2, 3] {
        let zoned = run_from_config(seed, &config).expect("generation must succeed");
        assert_eq!(zoned.start, Some(start), "seed {seed}");
        assert_eq!(zoned.finish, Some(finish), "seed {seed}");
        assert!(zoned.scenario_warnings.is_empty(), "seed {seed}");
    }
}

#[test]
fn a_waypoint_zone_with_several_cells_keeps_the_start_and_the_finish_apart() {
    let mut config = base_config();
    let zone = vec![[0, 0, 0], [0, 1, 0]];
    config.scenario_components.start = Some(waypoint_in(zone.clone()));
    config.scenario_components.finish = Some(waypoint_in(zone));
    for seed in [1, 2, 3, 4] {
        let result = run_from_config(seed, &config).expect("generation must succeed");
        let (start, finish) = (result.start.expect("start"), result.finish.expect("finish"));
        assert_ne!(start, finish, "seed {seed}");
    }
}

#[test]
fn a_waypoint_without_a_request_still_follows_the_legacy_preset_marker() {
    let mut config = base_config();
    config.preset_start = Some(PresetEndpointDto {
        point: [1, 1],
        slot: None,
        level: None,
    });
    let legacy = run_from_config(1, &config).expect("generation must succeed");
    config.preset_start = None;
    config.scenario_components.start = Some(waypoint_at([1, 1]));
    let requested = run_from_config(1, &config).expect("generation must succeed");
    assert_eq!(legacy.start, requested.start);
}

/// GitHub issue #1169: a random passage may be of any of the allowed kinds.
#[test]
fn a_random_passage_is_chosen_among_all_allowed_kinds() {
    let mut config = base_config();
    config.scenario_components.passage_events = vec![PassageEventsRequestDto {
        from: None,
        to: None,
        zone_cells: None,
        kind: EdgeKindDto::Elevator,
        kinds: Some(vec![EdgeKindDto::Elevator, EdgeKindDto::Basic]),
        one_way: false,
        events: vec![event()],
    }];
    let result = run_from_config(2, &config).expect("generation must succeed");
    assert!(result.scenario_warnings.is_empty());
    assert_eq!(result.scenario_config.passage_events.len(), 1);
}

/// GitHub issue #1169: with no kind allowed there is no passage to choose.
#[test]
fn no_allowed_kind_leaves_the_component_unplaced() {
    let mut config = base_config();
    config.scenario_components.passage_events = vec![PassageEventsRequestDto {
        from: None,
        to: None,
        zone_cells: None,
        kind: EdgeKindDto::Basic,
        kinds: Some(vec![]),
        one_way: true,
        events: vec![event()],
    }];
    let result = run_from_config(2, &config).expect("generation must succeed");
    assert_eq!(result.scenario_warnings.len(), 1);
}

fn one_way_teleport_config(one_way: bool) -> GenerateConfig {
    use maze_runner::config::{PresetConnectionDto, PresetConnectionStateDto};
    let mut config = base_config();
    config.preset_connections = vec![PresetConnectionDto {
        from: PresetEndpointDto { point: [0, 0], slot: None, level: None },
        to: PresetEndpointDto { point: [2, 2], slot: None, level: None },
        state: PresetConnectionStateDto::TeleportForward,
    }];
    config.scenario_components.passage_events = vec![PassageEventsRequestDto {
        from: None,
        to: None,
        zone_cells: None,
        kind: EdgeKindDto::Teleport,
        kinds: Some(vec![EdgeKindDto::Teleport]),
        one_way,
        events: vec![event()],
    }];
    config
}

/// GitHub issue #1169: a one-way teleport is no candidate while one-way passages are not allowed, and the skip is reported.
#[test]
fn a_one_way_passage_is_skipped_with_a_warning_unless_allowed() {
    let blocked = run_from_config(2, &one_way_teleport_config(false)).expect("generation must succeed");
    assert_eq!(blocked.scenario_warnings.len(), 1, "{:?}", blocked.scenario_warnings);
    assert!(blocked.scenario_config.passage_events.is_empty());
    // The skip is also an issue of the maze, so the analytics lists it (GitHub issue #1169).
    let skipped = |r: &maze_runner::MazeRunResult| r.remaining_issues.iter().filter(|i| i.kind().as_str() == "scenario_placement_skipped").count();
    assert_eq!(skipped(&blocked), 1);
    let allowed = run_from_config(2, &one_way_teleport_config(true)).expect("generation must succeed");
    assert!(allowed.scenario_warnings.is_empty());
    assert_eq!(skipped(&allowed), 0);
    assert_eq!(allowed.scenario_config.passage_events.len(), 1);
}

fn at(point: [i32; 2]) -> PresetEndpointDto {
    PresetEndpointDto { point, slot: None, level: None }
}

/// A fixed event on the basic passage between the cells (0, 0) and (1, 0), with `user` as the preset of that side.
fn fixed_passage_config(user: Option<PresetConnectionStateDto>) -> GenerateConfig {
    let mut config = base_config();
    if let Some(state) = user {
        config.preset_connections = vec![PresetConnectionDto { from: at([0, 0]), to: at([1, 0]), state }];
    }
    config.scenario_components.passage_events = vec![PassageEventsRequestDto {
        from: Some(at([0, 0])),
        to: Some(at([1, 0])),
        zone_cells: None,
        kind: EdgeKindDto::Basic,
        kinds: None,
        one_way: false,
        events: vec![event()],
    }];
    config
}

/// GitHub issue #1176: a fixed passage on a side the user left undefined makes it a passage.
#[test]
fn a_fixed_passage_on_an_undefined_side_is_a_passage() {
    for seed in [1, 2, 3] {
        let result = run_from_config(seed, &fixed_passage_config(None)).expect("generation must succeed");
        assert!(result.scenario_warnings.is_empty(), "seed {seed}");
        assert_eq!(result.scenario_config.passage_events.len(), 1, "seed {seed}");
    }
}

/// GitHub issue #1176: the scenario never overrides a wall of the preset; the component is reported unplaced.
#[test]
fn a_fixed_passage_on_a_user_wall_is_skipped_with_a_warning() {
    let result = run_from_config(2, &fixed_passage_config(Some(PresetConnectionStateDto::Wall))).expect("generation must succeed");
    assert_eq!(
        result.scenario_warnings,
        vec![ScenarioWarningDto { kind: ScenarioWarningKindDto::PassageEvent, index: 0 }]
    );
    assert!(result.scenario_config.passage_events.is_empty());
}

/// GitHub issue #1176: a one-way side keeps its direction and takes the event as it is.
#[test]
fn a_fixed_passage_on_a_one_way_side_keeps_the_direction() {
    let result = run_from_config(2, &fixed_passage_config(Some(PresetConnectionStateDto::OneWayForward))).expect("generation must succeed");
    assert!(result.scenario_warnings.is_empty());
    assert_eq!(result.scenario_config.passage_events.len(), 1);
    let scenario = &result.scenario;
    let holding = result
        .graph
        .edges()
        .filter(|e| !scenario.edge_events(&result.graph, e.id).is_empty())
        .count();
    assert_eq!(holding, 1, "one edge holds the event: the passage stays one-way");
}

/// GitHub issue #1177: the stage reports where it put every component, by kind and index.
#[test]
fn placements_name_the_position_of_every_placed_component() {
    use maze_runner::scenario_components::ScenarioWarningKindDto as Kind;
    let mut config = base_config();
    config.scenario_components.node_events = node_events(2);
    config.scenario_components.node_events[0].node = Some(at([1, 1]));
    let result = run_from_config(11, &config).expect("generation must succeed");
    let placed = &result.scenario_placements;
    let node_event = |i: usize| placed.iter().find(|p| p.kind == Kind::NodeEvent && p.index == i);
    assert_eq!(node_event(0).and_then(|p| p.node.clone()), Some(at([1, 1])));
    assert!(node_event(1).is_some_and(|p| p.node.is_some()));
    let start = placed.iter().find(|p| p.kind == Kind::Start).expect("start is placed");
    assert!(start.node.is_some());
    let again = run_from_config(11, &config).expect("generation must succeed");
    assert_eq!(placed, &again.scenario_placements);
}

/// GitHub issue #1178: the stage narrates every attempt and every outcome.
mod debug_events {
    use super::*;
    use maze_core::event_log::DebugEvent;
    use maze_core::quality_control::QcEvent;

    fn scenario_events(mut config: GenerateConfig, seed: u64) -> (maze_runner::MazeRunResult, Vec<QcEvent>) {
        config.debug_events = true;
        let mut result = run_from_config(seed, &config).expect("generation must succeed");
        let tape = result.qc_tape.take().expect("debug_events must produce a QC tape");
        let events = tape
            .iter()
            .filter(|e| {
                matches!(
                    e,
                    QcEvent::ScenarioPlacementAttempted { .. }
                        | QcEvent::ScenarioPlacementSkipped { .. }
                        | QcEvent::ScenarioNodeEventsPlaced { .. }
                        | QcEvent::ScenarioPassageEventsPlaced { .. }
                        | QcEvent::ScenarioPassageConditionPlaced { .. }
                        | QcEvent::StartSet(_)
                        | QcEvent::FinishSet(_)
                )
            })
            .cloned()
            .collect();
        (result, events)
    }

    /// The one exact-sequence test: no components, so the stage tries just the start and the finish.
    #[test]
    fn the_default_stage_narrates_the_start_and_the_finish() {
        let (result, events) = scenario_events(base_config(), 3);
        let (start, finish) = (result.start.unwrap() as u64, result.finish.unwrap() as u64);
        assert_eq!(
            events,
            vec![
                QcEvent::ScenarioPlacementAttempted { component: "start", index: 0, selection: "random" },
                QcEvent::StartSet(start as _),
                QcEvent::ScenarioPlacementAttempted { component: "finish", index: 0, selection: "random" },
                QcEvent::FinishSet(finish as _),
            ]
        );
    }

    /// Every attempt is followed by exactly one outcome of the same component.
    #[test]
    fn every_attempt_is_followed_by_its_outcome() {
        let mut config = base_config();
        config.scenario_components.node_events = node_events(3);
        config.scenario_components.passage_events = vec![
            PassageEventsRequestDto {
                from: None,
                to: None,
                zone_cells: None,
                kind: EdgeKindDto::Basic,
                kinds: None,
                one_way: false,
                events: vec![event()],
            },
            PassageEventsRequestDto {
                from: None,
                to: None,
                zone_cells: None,
                kind: EdgeKindDto::Elevator,
                kinds: None,
                one_way: false,
                events: vec![event()],
            },
        ];
        let (result, events) = scenario_events(config, 11);
        let mut attempts = 0;
        let mut iter = events.iter();
        while let Some(event) = iter.next() {
            let QcEvent::ScenarioPlacementAttempted { component, index, .. } = event else {
                panic!("an outcome without an attempt: {event:?}");
            };
            attempts += 1;
            let outcome = iter.next().expect("an attempt has an outcome");
            assert!(
                matches!(
                    (component, outcome),
                    (&"start", QcEvent::StartSet(_))
                        | (&"finish", QcEvent::FinishSet(_))
                        | (&"node_event", QcEvent::ScenarioNodeEventsPlaced { .. })
                        | (&"passage_event", QcEvent::ScenarioPassageEventsPlaced { .. })
                        | (_, QcEvent::ScenarioPlacementSkipped { .. })
                ),
                "{component} #{index}: {outcome:?}"
            );
            if let QcEvent::ScenarioNodeEventsPlaced { index: placed, .. }
            | QcEvent::ScenarioPassageEventsPlaced { index: placed, .. }
            | QcEvent::ScenarioPlacementSkipped { index: placed, .. } = outcome
            {
                assert_eq!(placed, index);
            }
        }
        // start + finish + 3 node events + 2 passage events.
        assert_eq!(attempts, 7);
        assert_eq!(result.scenario_warnings.len(), 1, "the elevator passage event is skipped");
        let skipped: Vec<_> = events
            .iter()
            .filter_map(|e| match e {
                QcEvent::ScenarioPlacementSkipped { component, index, reason } => Some((*component, *index, *reason)),
                _ => None,
            })
            .collect();
        assert_eq!(skipped, vec![("passage_event", 1, "no_candidate")]);
    }

    /// A fixed position that is not in the maze is `position_missing`, a fixed passage on a wall too.
    #[test]
    fn a_skipped_fixed_passage_says_its_position_is_missing() {
        let (_, events) = scenario_events(fixed_passage_config(Some(PresetConnectionStateDto::Wall)), 2);
        assert!(events.contains(&QcEvent::ScenarioPlacementAttempted {
            component: "passage_event",
            index: 0,
            selection: "fixed"
        }));
        assert!(events.contains(&QcEvent::ScenarioPlacementSkipped {
            component: "passage_event",
            index: 0,
            reason: "position_missing"
        }));
    }

    /// Placed events match what the final scenario holds; only the scenario events and the
    /// start / finish are mutating among the stage's events.
    #[test]
    fn placed_events_match_the_final_scenario() {
        let mut config = base_config();
        config.scenario_components.node_events = node_events(2);
        config.scenario_components.passage_conditions = vec![PassageConditionRequestDto {
            from: None,
            to: None,
            zone_cells: None,
            kind: EdgeKindDto::Basic,
            kinds: None,
            one_way: false,
            condition: ConditionDto {
                nodes: vec![ConditionNodeDto::Compare { var: 0, op: CmpOpDto::Ge, value: 0 }],
                root: 0,
            },
        }];
        let (result, events) = scenario_events(config, 11);
        let node_events_placed = events
            .iter()
            .filter(|e| matches!(e, QcEvent::ScenarioNodeEventsPlaced { .. }))
            .count();
        let conditions_placed = events
            .iter()
            .filter(|e| matches!(e, QcEvent::ScenarioPassageConditionPlaced { .. }))
            .count();
        let event_count: usize = result.scenario_config.node_events.iter().map(|n| n.events.len()).sum();
        assert_eq!(node_events_placed, 2);
        assert_eq!(event_count, 2);
        assert_eq!(conditions_placed, result.scenario_config.passage_conditions.len());
        for event in &events {
            let mutating = event.is_mutating();
            let expected = !matches!(
                event,
                QcEvent::ScenarioPlacementAttempted { .. } | QcEvent::ScenarioPlacementSkipped { .. }
            );
            assert_eq!(mutating, expected, "{event:?}");
        }
    }
}
