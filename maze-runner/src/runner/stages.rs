use super::prepare::Prepared;
use super::{
    bind_zone_scopes, build_qc_and_repair, preset_endpoint_dto_to_core, validate_cell_type_params,
};
use crate::config::{GenerateConfig, ScenarioConfigDto, build_repair_limits, nodes_of_cells};
use crate::scenario_components::{
    PlanContext, ScenarioPlacementDto, ScenarioWarningDto, ScenarioWarningKindDto, build_scenario_plan,
};
use maze_core::{
    GenerationTiming, Maze, MazeScenario,
    event_log::EventLog,
    generation::{
        GenerationConfig, PresetState, StartReassignment, build_preset_state, generate_maze,
        pipeline::{build_maze, now_ms},
    },
    graph::Graph,
    ids::{IdGenerator, NodeId},
    quality_control::{Issue, QcEvent},
    random::MazeRng,
    scenario_placement::{PlacedKind, ScenarioPlan},
    space::{MultiLevelField, Tessellation},
};
use rand::SeedableRng;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

/// The pipeline state right before generation: the field, the graph holding every node plus the
/// preset connections, the resolved presets, and the generation start node. Every later stage
/// (generation, QC, repair) starts from here.
pub struct Seeded<T: Tessellation> {
    pub seed: u64,
    pub field: MultiLevelField<T>,
    pub graph: Graph,
    pub ids: IdGenerator,
    pub preset_state: PresetState,
    pub start_id: NodeId,
    pub gen_config: GenerationConfig,
    pub cell_from_xy: fn(i32, i32) -> T::CellId,
    pub cell_to_xy: fn(T::CellId) -> (i32, i32),
}

/// Validates split patterns, adds every field node to a fresh graph, applies presets and resolves
/// the generation start node.
pub fn seed_graph<T: Tessellation>(
    prepared: Prepared<T>,
    config: &GenerateConfig,
) -> Result<Seeded<T>, String> {
    let Prepared {
        seed,
        mut field,
        mut ids,
        start,
        gen_config,
        cell_from_xy,
        cell_to_xy,
    } = prepared;

    maze_core::generation::validate_split_patterns(
        &gen_config.split_generation.patterns,
        field.tessellation(),
    )?;

    let mut graph = Graph::new();
    for node in field.all_node_ids() {
        graph.add_node(node);
    }

    let mut preset_state = build_preset_state(
        &mut graph,
        &mut field,
        &mut ids,
        &gen_config.preset_connections,
        &gen_config.preset_vertical_passages,
        &gen_config.preset_elevators,
        &gen_config.locked_nodes,
        &gen_config.split_points,
        cell_from_xy,
        None,
        None,
    )?;
    // Endpoint placement is applied during the later MissingEndpoints repair strategy, so carry
    // the already-resolved generation rules alongside the preset state used by that pass.
    preset_state.element_placement_rules = gen_config.element_placement_rules.clone();

    // `start_id` re-resolves the same gen_source marker `resolve_start` already used to pick
    // `start` geometrically, but now against `PresetState` — a slot-addressed gen_source needs
    // the split node `build_preset_state` just created above, which `resolve_start` (geometry
    // only, no `Field`/`NodeId` access) can't have resolved on its own.
    let level = field.single_level_id();
    let start_id = match config.preset_gen_source.as_ref() {
        Some(dto) => {
            preset_state.resolve_endpoint(&field, cell_from_xy, preset_endpoint_dto_to_core(dto))?
        }
        None => field
            .nodes_at(level, start)
            .first()
            .copied()
            .ok_or_else(|| "start node not found".to_string())?,
    };

    Ok(Seeded {
        seed,
        field,
        graph,
        ids,
        preset_state,
        start_id,
        gen_config,
        cell_from_xy,
        cell_to_xy,
    })
}

/// Runs the configured generation algorithm on `seeded` in place. QC experiment mode skips the
/// generation algorithm entirely — mirrors `maze-wasm`'s `run_generate` (see `Specs`'s
/// generation-card "QC experiment" mode): the graph built by `seed_graph` (preset connections
/// only) is fed straight into QC/repair.
pub fn run_generation<T: Tessellation>(
    seeded: &mut Seeded<T>,
    config: &GenerateConfig,
) -> Option<StartReassignment> {
    if config.qc_experiment {
        return None;
    }
    generate_maze(
        &mut seeded.graph,
        &mut seeded.field,
        &mut seeded.ids,
        seeded.seed,
        seeded.start_id,
        seeded.gen_config.clone(),
        &seeded.preset_state,
    )
}

/// The node each explicit `preset_start`/`preset_finish` marker resolves to, if any — the user's
/// pinned choice, distinct from a generator-chosen endpoint. `Err` when a marker is unresolvable.
fn pinned_endpoints<T: Tessellation>(
    seeded: &Seeded<T>,
    config: &GenerateConfig,
) -> Result<(Option<NodeId>, Option<NodeId>), String> {
    let resolve = |dto: &Option<crate::config::PresetEndpointDto>| {
        dto.as_ref()
            .map(|dto| {
                seeded.preset_state.resolve_endpoint(
                    &seeded.field,
                    seeded.cell_from_xy,
                    preset_endpoint_dto_to_core(dto),
                )
            })
            .transpose()
    };
    Ok((
        resolve(&config.preset_start)?,
        resolve(&config.preset_finish)?,
    ))
}

/// Resolves `config.conditions` against the graph `build_maze` is about to receive (GitHub issue
/// #1156). `resolve_node` maps a wire endpoint to its node, as for the other preset endpoints.
/// Empty config gives the empty model without touching the graph; anything unresolvable (an
/// endpoint, a duplicate, a limit, a passage the graph does not have) is an `Err`, never skipped.
pub fn resolve_scenario<T: Tessellation>(
    config: &GenerateConfig,
    field: &MultiLevelField<T>,
    graph: &Graph,
    resolve_node: impl Fn(&crate::config::PresetEndpointDto) -> Result<NodeId, String>,
) -> Result<MazeScenario, String> {
    if config.scenario.is_empty() {
        return Ok(MazeScenario::default());
    }
    let spec = config.scenario.to_spec(resolve_node)?;
    MazeScenario::resolve(&spec, graph, field).map_err(|e| format!("scenario: {e}"))
}

/// The plan the scenario stages of `config` place (GitHub issue #1164), `None` when `config` has no
/// scenario stage. Fixed positions are resolved now, against the field as it is before repair; the
/// start and finish go to their `preset_start` / `preset_finish` marker, anywhere without one.
pub fn scenario_plan_for<T: Tessellation>(
    config: &GenerateConfig,
    field: &MultiLevelField<T>,
    preset_state: &PresetState,
    cell_from_xy: fn(i32, i32) -> T::CellId,
    cell_to_xy: fn(T::CellId) -> (i32, i32),
    start: Option<NodeId>,
    finish: Option<NodeId>,
) -> Result<Option<Rc<ScenarioPlan>>, String> {
    if !config.stages.iter().any(|stage| stage.scenario) {
        return Ok(None);
    }
    let resolve_node = |dto: &crate::config::PresetEndpointDto| {
        preset_state.resolve_endpoint(field, cell_from_xy, preset_endpoint_dto_to_core(dto))
    };
    let placeable = preset_state
        .node_endpoints(field, cell_to_xy)
        .into_keys()
        .collect();
    let resolve_cells = |cells: &[[i32; 3]]| -> HashSet<NodeId> {
        nodes_of_cells(cells, field, cell_from_xy).into_iter().collect()
    };
    let used = config
        .scenario
        .node_events
        .iter()
        .flat_map(|entry| &entry.events)
        .chain(config.scenario.passage_events.iter().flat_map(|entry| &entry.events))
        .filter_map(|event| event.id)
        .map(|id| u64::from(id) + 1)
        .max()
        .unwrap_or(0);
    let first_event_id = config.scenario.next_event_id.unwrap_or(0).max(used);
    let plan = build_scenario_plan(
        &config.scenario_components,
        PlanContext {
            resolve_node: &resolve_node,
            resolve_cells: &resolve_cells,
            placeable,
            first_event_id: u32::try_from(first_event_id)
                .map_err(|_| "scenario: event ids are exhausted".to_string())?,
            start,
            finish,
        },
    )?;
    Ok(Some(Rc::new(plan)))
}

/// What the scenario stages skipped, as the wire names it.
pub fn scenario_warnings(plan: &ScenarioPlan) -> Vec<ScenarioWarningDto> {
    plan.warnings()
        .into_iter()
        .map(|warning| ScenarioWarningDto {
            kind: match warning.kind {
                PlacedKind::Start => ScenarioWarningKindDto::Start,
                PlacedKind::Finish => ScenarioWarningKindDto::Finish,
                PlacedKind::NodeEvent => ScenarioWarningKindDto::NodeEvent,
                PlacedKind::PassageEvent => ScenarioWarningKindDto::PassageEvent,
                PlacedKind::PassageCondition => ScenarioWarningKindDto::PassageCondition,
            },
            index: warning.index,
        })
        .collect()
}

/// Where the scenario stages put each component, as the wire names it (GitHub issue #1177). A node
/// with no wire endpoint (it cannot be named again) leaves its component out, like a skipped one.
pub fn scenario_placements(
    plan: &ScenarioPlan,
    endpoints: &HashMap<NodeId, crate::config::PresetEndpointDto>,
) -> Vec<ScenarioPlacementDto> {
    let placed = plan.placements();
    let node = |id: NodeId| endpoints.get(&id).cloned();
    let at_node = |kind, index, id: NodeId| {
        node(id).map(|endpoint| ScenarioPlacementDto {
            kind,
            index,
            node: Some(endpoint),
            from: None,
            to: None,
            passage_kind: None,
        })
    };
    let at_passage = |kind, index, key: maze_core::EdgeKey| {
        let (from, to) = (node(key.from)?, node(key.to)?);
        Some(ScenarioPlacementDto {
            kind,
            index,
            node: None,
            from: Some(from),
            to: Some(to),
            passage_kind: Some(crate::scenario_dto::edge_kind_dto(key.kind)),
        })
    };
    let mut out = Vec::new();
    out.extend(placed.start.and_then(|id| at_node(ScenarioWarningKindDto::Start, 0, id)));
    out.extend(placed.finish.and_then(|id| at_node(ScenarioWarningKindDto::Finish, 0, id)));
    for (i, id) in placed.node_events.iter().enumerate() {
        out.extend(id.and_then(|id| at_node(ScenarioWarningKindDto::NodeEvent, i, id)));
    }
    for (i, key) in placed.passage_events.iter().enumerate() {
        out.extend(key.and_then(|key| at_passage(ScenarioWarningKindDto::PassageEvent, i, key)));
    }
    for (i, key) in placed.passage_conditions.iter().enumerate() {
        out.extend(key.and_then(|key| at_passage(ScenarioWarningKindDto::PassageCondition, i, key)));
    }
    out
}

/// The wire endpoint of every node a condition may name, taken from `field` as it is before repair
/// touches it (see `PresetState::node_endpoints`). Empty, and free, when `conditions` references
/// nothing.
pub fn scenario_endpoints<T: Tessellation>(
    scenario: &MazeScenario,
    plan_present: bool,
    preset_state: &PresetState,
    field: &MultiLevelField<T>,
    cell_to_xy: impl Fn(T::CellId) -> (i32, i32),
) -> HashMap<NodeId, crate::config::PresetEndpointDto> {
    if !scenario.has_references() && !plan_present {
        return HashMap::new();
    }
    preset_state
        .node_endpoints(field, cell_to_xy)
        .into_iter()
        .map(|(node, endpoint)| {
            let dto = crate::config::PresetEndpointDto {
                point: [endpoint.point.0, endpoint.point.1],
                slot: endpoint.slot,
                level: endpoint.level,
            };
            (node, dto)
        })
        .collect()
}

/// What `run_repair` returns as the conditions of the finished maze (GitHub issue #1156): the
/// config form of `maze.meta.conditions`, so a client sees what survived repair, whoever created it.
pub fn scenario_output(
    scenario: &MazeScenario,
    graph: &Graph,
    endpoints: &HashMap<NodeId, crate::config::PresetEndpointDto>,
) -> Result<ScenarioConfigDto, String> {
    ScenarioConfigDto::from_resolved(scenario, graph, |node| endpoints.get(&node).cloned())
}

/// Output of `run_repair`: the repaired maze, the issues still open after repair, the QC timing
/// tree, and the preset state repair ran against (needed to resolve issue payloads).
pub struct Repaired<T: Tessellation> {
    pub maze: Maze<T>,
    pub remaining_issues: Vec<Box<dyn Issue>>,
    pub timing: GenerationTiming,
    pub preset_state: PresetState,
    /// `maze.meta.conditions` as a config (see `scenario_output`).
    pub scenario_config: ScenarioConfigDto,
    /// Components the scenario stages skipped (GitHub issue #1164).
    pub scenario_warnings: Vec<ScenarioWarningDto>,
    /// Where the scenario stages put each component (GitHub issue #1177).
    pub scenario_placements: Vec<ScenarioPlacementDto>,
}

/// Runs the configured QC stages with repair on `seeded`'s graph (`build_maze`).
pub fn run_repair<T: Tessellation + 'static>(
    mut seeded: Seeded<T>,
    config: &GenerateConfig,
    start_reassignment: Option<StartReassignment>,
    qc_log: Option<&mut EventLog<QcEvent>>,
) -> Result<Repaired<T>, String> {
    validate_cell_type_params(config, seeded.field.tessellation())?;
    let mut qc_engine = build_qc_and_repair::<T>(config)?;
    bind_zone_scopes(&mut qc_engine, config, &seeded.field, |x, y| {
        Some((seeded.cell_from_xy)(x, y))
    });
    let limits = build_repair_limits(config)?;
    // Recorded on `PresetState` so the issue-payload resolver can flag a pinned `start`/`finish`
    // element `preset_locked` (GitHub issue #376 follow-up).
    let (pinned_start, pinned_finish) = pinned_endpoints(&seeded, config)?;
    seeded.preset_state.preset_start = pinned_start;
    seeded.preset_state.preset_finish = pinned_finish;

    // A split hit on the traversal-seed node reassigns `start_id` mid-run (GitHub issue #222) —
    // only honored when there's no explicit `preset_start` pinning a human's fixed choice.
    let mut preset_start = pinned_start.or_else(|| start_reassignment.map(|r| r.reassigned_to));
    let mut preset_finish = pinned_finish;
    // With a scenario stage the start and finish are placed by it, not before QC.
    let plan = scenario_plan_for(
        config,
        &seeded.field,
        &seeded.preset_state,
        seeded.cell_from_xy,
        seeded.cell_to_xy,
        pinned_start,
        pinned_finish,
    )?;
    if plan.is_some() {
        preset_start = None;
        preset_finish = None;
    }
    if let Some(plan) = &plan {
        qc_engine = qc_engine.with_scenario_plan(Rc::clone(plan));
    }
    let scenario = resolve_scenario(config, &seeded.field, &seeded.graph, |dto| {
        seeded.preset_state.resolve_endpoint(
            &seeded.field,
            seeded.cell_from_xy,
            preset_endpoint_dto_to_core(dto),
        )
    })?;
    let endpoints = scenario_endpoints(
        &scenario,
        plan.is_some(),
        &seeded.preset_state,
        &seeded.field,
        seeded.cell_to_xy,
    );
    let preset_state = seeded.preset_state.for_repair(config.qc_experiment);
    let (maze, remaining_issues, timing) = build_maze(
        seeded.field,
        seeded.graph,
        seeded.seed,
        qc_engine,
        &preset_state,
        limits,
        preset_start,
        preset_finish,
        scenario,
        qc_log,
        None,
    );
    let scenario_config = scenario_output(&maze.meta.scenario, &maze.graph, &endpoints)?;
    let scenario_placements = plan
        .as_deref()
        .map(|plan| scenario_placements(plan, &endpoints))
        .unwrap_or_default();
    Ok(Repaired {
        maze,
        remaining_issues,
        timing,
        preset_state,
        scenario_config,
        scenario_warnings: plan.as_deref().map(scenario_warnings).unwrap_or_default(),
        scenario_placements,
    })
}

/// Output of `run_check_only`: the unchanged maze the checks ran on and every issue they report.
pub struct Checked<T: Tessellation> {
    pub maze: Maze<T>,
    pub issues: Vec<Box<dyn Issue>>,
}

/// Runs every configured check once on a copy of `seeded`'s graph, without repair — the QC half
/// of the pipeline in isolation.
pub fn run_check_only<T: Tessellation + 'static>(
    seeded: &Seeded<T>,
    config: &GenerateConfig,
) -> Result<Checked<T>, String> {
    validate_cell_type_params(config, seeded.field.tessellation())?;
    let mut qc_engine = build_qc_and_repair::<T>(config)?;
    bind_zone_scopes(&mut qc_engine, config, &seeded.field, |x, y| {
        Some((seeded.cell_from_xy)(x, y))
    });
    let (pinned_start, pinned_finish) = pinned_endpoints(seeded, config)?;
    let mut maze = Maze::new(seeded.field.clone(), seeded.graph.clone());
    maze.meta.start = pinned_start;
    maze.meta.finish = pinned_finish;
    let mut rng = MazeRng::seed_from_u64(seeded.seed);
    let issues = qc_engine.run_check_only(&maze, &mut rng, now_ms);
    Ok(Checked { maze, issues })
}
