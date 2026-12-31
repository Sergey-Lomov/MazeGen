pub use crate::scenario_dto::{
    CmpOpDto, ConditionDto, ConditionNodeDto, ScenarioConfigDto, EdgeKindDto, ScenarioEventApplyDto,
    NodeEventsDto, PassageConditionDto, ScenarioVarDto, ScenarioEventDto,
};
use crate::config_dto::default_level_fields;
pub use crate::config_dto::{
    CheckInstanceConfig, ElementsConfigDto, GenerationParamsConfig, GenerationSourceModeDto,
    InitialGenerationConfig, LockedNodeDto, NodeLockKindDto, OneWayDirectionDto,
    PresetConnectionDto, PresetConnectionStateDto, PresetElevatorDto, PresetEndpointDto,
    PresetVerticalPassageDto, QcRuleConfig, SplitFaceRequirementDto, SplitGenerationConfigDto,
    SplitPatternDto, SplitPatternFaceDto, StageConfig, StrategyConfig, TessellationConfig,
    TessellationKind, VerticalPassageDirectionDto, ZoneOverrideDto, ZoneOverrideParamsDto,
    ZoneScopeDto,
};
use crate::scenario_components::ScenarioComponentsDto;
use crate::topology_wire::TopologyDto;
use maze_core::{
    RepairLimits,
    generation::{
        ElementsConfig, GenerationAlgorithm, GenerationConfig, GenerationParams,
        GenerationSourceMode, LockedNode, NodeLockKind, ParamOverrides, PresetConnection,
        PresetConnectionState, PresetElevator, PresetEndpoint, PresetVerticalPassage,
        TeleportDirection, VerticalPassageDirection, ZoneOverrideEntry, ZoneOverrideTable,
    },
    ids::NodeId,
    quality_control::ScopeCells,
    quality_control::UNREACHABLE_FINISH,
    space::{MultiLevelField, Tessellation},
};
use serde::Deserialize;
use std::collections::HashMap;

#[derive(Deserialize)]
pub struct GenerateConfig {
    /// Tessellation instance config — maze-wide, shared by every level (GitHub issue #338:
    /// kind is confirmed once, not per floor; see Specs/field-editor.md on the web side).
    #[serde(default)]
    pub tessellation: TessellationConfig,
    /// Each level's own field points (GitHub issue #338 — per-floor field shape). The number of
    /// levels to generate across (GitHub issue #337) is `level_fields.len()` — there is no
    /// separate count field on the wire, so the two can never disagree. `#[serde(default)]` falls
    /// back to a single 10x10 square level so configs/fixtures predating this field still
    /// deserialize.
    #[serde(default = "default_level_fields")]
    pub level_fields: Vec<Vec<[i32; 2]>>,
    /// Each floor's own topology (GitHub issue #836), in `level_fields` order; a missing or `null`
    /// entry means no folds on that floor. At most `level_fields.len()` entries. `#[serde(default)]`
    /// so configs predating this field still deserialize.
    #[serde(default)]
    pub topology: Vec<Option<TopologyDto>>,
    #[serde(default)]
    pub stages: Vec<StageConfig>,
    #[serde(default = "default_repair_max_iterations")]
    pub repair_max_iterations: Option<usize>,
    #[serde(default = "default_repair_time_budget_secs")]
    pub repair_time_budget_secs: Option<f64>,
    #[serde(default)]
    pub initial: InitialGenerationConfig,
    #[serde(default)]
    pub elements: ElementsConfigDto,
    #[serde(default)]
    pub preset_connections: Vec<PresetConnectionDto>,
    /// Preset `VerticalPassage` links (GitHub issue #357). `#[serde(default)]` so configs
    /// predating this field still deserialize.
    #[serde(default)]
    pub preset_vertical_passages: Vec<PresetVerticalPassageDto>,
    /// Preset `Elevator` links (GitHub issue #357). `#[serde(default)]` so configs predating this
    /// field still deserialize.
    #[serde(default)]
    pub preset_elevators: Vec<PresetElevatorDto>,
    #[serde(default)]
    pub locked_nodes: Vec<LockedNodeDto>,
    pub preset_start: Option<PresetEndpointDto>,
    pub preset_finish: Option<PresetEndpointDto>,
    pub preset_gen_source: Option<PresetEndpointDto>,
    /// Geometric fallback mode when `preset_gen_source` is absent (GitHub issue #640) — see
    /// `GenerationSourceModeDto`'s doc comment for the precedence rule and the deserialization
    /// default rationale.
    #[serde(default)]
    pub generation_source_mode: GenerationSourceModeDto,
    /// Extra nodes to create at declared points before any preset above is resolved (GitHub
    /// issue #231) — `((x, y), slot_id, level)` triples; `level` added by GitHub issue #340
    /// (0-based `levels_ordered()` index). `#[serde(default)]` so configs predating this field
    /// still deserialize; a config predating the `level` element within each triple would fail to
    /// deserialize on the tuple arity mismatch, but no such config exists on disk (this field
    /// itself only shipped after #231, and every fixture using it is updated alongside this
    /// change).
    #[serde(default)]
    pub split_points: Vec<((i32, i32), u32, u32)>,
    /// `CustomVertexBased`-only automatic split-point assignment settings (GitHub issue #222).
    #[serde(default)]
    pub split_generation: SplitGenerationConfigDto,
    /// Per-zone parameter overrides (GitHub issue #1038), `CustomVertexBased` only.
    #[serde(default)]
    pub zone_overrides: Vec<ZoneOverrideDto>,
    /// Variables, node visit events and passage conditions (GitHub issue #1156,
    /// `Specs/maze-meta.md`). Resolved against the generated graph right before `build_maze`.
    #[serde(default)]
    pub scenario: ScenarioConfigDto,
    /// The scenario components a scenario stage places (GitHub issue #1164); a component without a
    /// position gets a random one.
    #[serde(default)]
    pub scenario_components: ScenarioComponentsDto,
    // Only consumed by `maze-wasm` (whether to build the narration-level debug event tree — see
    // GitHub issue #124) — `maze-runner`'s own native repro tests never read it.
    #[serde(default)]
    pub debug_events: bool,
    // Only consumed by `maze-wasm` (skips the generation algorithm entirely and runs QC/repair
    // directly on the preset-seeded graph) — `maze-runner`'s own native repro tests never read
    // it, same rationale as `debug_events`.
    #[serde(default)]
    pub qc_experiment: bool,
}

impl Default for GenerateConfig {
    fn default() -> Self {
        Self {
            tessellation: TessellationConfig::default(),
            level_fields: default_level_fields(),
            topology: vec![],
            stages: vec![
                StageConfig {
                    id: "scenario_stage".to_string(),
                    name: "Scenario".to_string(),
                    rules: vec![],
                    scenario: true,
                },
                StageConfig {
                    id: "stage_1".to_string(),
                    name: "Stage 1".to_string(),
                    rules: vec![QcRuleConfig {
                        zone_scopes: None,
                        id: "default_unreachable_finish".to_string(),
                        checks: vec![CheckInstanceConfig {
                            local_id: UNREACHABLE_FINISH.as_str().to_string(),
                            type_id: UNREACHABLE_FINISH.as_str().to_string(),
                            params: HashMap::new(),
                        }],
                        strategy: None,
                        params: HashMap::new(),
                    }],
                    scenario: false,
                },
            ],
            repair_max_iterations: default_repair_max_iterations(),
            repair_time_budget_secs: default_repair_time_budget_secs(),
            initial: InitialGenerationConfig::default(),
            elements: ElementsConfigDto::default(),
            preset_connections: vec![],
            preset_vertical_passages: vec![],
            preset_elevators: vec![],
            locked_nodes: vec![],
            preset_start: None,
            preset_finish: None,
            preset_gen_source: None,
            generation_source_mode: GenerationSourceModeDto::default(),
            split_points: vec![],
            split_generation: SplitGenerationConfigDto::default(),
            zone_overrides: vec![],
            scenario: ScenarioConfigDto::default(),
            scenario_components: ScenarioComponentsDto::default(),
            debug_events: false,
            qc_experiment: false,
        }
    }
}

/// `serde(default = ...)` for `GenerateConfig::repair_max_iterations` — a config predating this
/// field (e.g. an older browser export) omits the key entirely; falling back to `None` here would
/// silently combine with an omitted `repair_time_budget_secs` into an invalid "no cap at all"
/// `RepairLimits`, rejected by `RepairLimits::new` (see GitHub issue #170). Falls back to
/// `RepairLimits::default()`'s bound instead, matching `Default for GenerateConfig` below.
fn default_repair_max_iterations() -> Option<usize> {
    RepairLimits::default().max_iterations()
}

/// See `default_repair_max_iterations` above — same rationale for the time-budget bound.
fn default_repair_time_budget_secs() -> Option<f64> {
    RepairLimits::default().time_budget_secs()
}

pub fn build_repair_limits(config: &GenerateConfig) -> Result<RepairLimits, String> {
    RepairLimits::new(config.repair_max_iterations, config.repair_time_budget_secs)
}

pub fn build_generation_config(config: &GenerateConfig) -> GenerationConfig {
    let algorithm = match &config.initial {
        InitialGenerationConfig::CustomVertexBased(p) => {
            GenerationAlgorithm::CustomVertexBased(build_gen_params(p))
        }
        InitialGenerationConfig::RecursiveBacktracker => GenerationAlgorithm::RecursiveBacktracker,
        InitialGenerationConfig::WilsonAlgorithm => GenerationAlgorithm::WilsonAlgorithm,
        InitialGenerationConfig::KruskalAlgorithm => GenerationAlgorithm::KruskalAlgorithm,
    };
    let elements = build_elements_config(&config.elements);
    let mut preset_connections: Vec<PresetConnection> = config
        .preset_connections
        .iter()
        .map(|dto| PresetConnection {
            from: build_preset_endpoint(&dto.from),
            to: build_preset_endpoint(&dto.to),
            state: match dto.state {
                PresetConnectionStateDto::Wall => PresetConnectionState::Wall,
                PresetConnectionStateDto::Passage => PresetConnectionState::Passage,
                PresetConnectionStateDto::OneWayForward => PresetConnectionState::OneWayForward,
                PresetConnectionStateDto::OneWayBackward => PresetConnectionState::OneWayBackward,
                PresetConnectionStateDto::TeleportForward => {
                    PresetConnectionState::Teleport(TeleportDirection::Forward)
                }
                PresetConnectionStateDto::TeleportBackward => {
                    PresetConnectionState::Teleport(TeleportDirection::Backward)
                }
                PresetConnectionStateDto::TeleportTwoWay => {
                    PresetConnectionState::Teleport(TeleportDirection::TwoWay)
                }
            },
        })
        .collect();
    preset_connections.extend(forced_scenario_passages(config, &preset_connections));
    let preset_vertical_passages = config
        .preset_vertical_passages
        .iter()
        .map(|dto| PresetVerticalPassage {
            from: build_preset_endpoint(&dto.from),
            to: build_preset_endpoint(&dto.to),
            one_way: dto.one_way.as_ref().map(|d| match d {
                VerticalPassageDirectionDto::Forward => VerticalPassageDirection::Forward,
                VerticalPassageDirectionDto::Backward => VerticalPassageDirection::Backward,
            }),
        })
        .collect();
    let preset_elevators = config
        .preset_elevators
        .iter()
        .map(|dto| PresetElevator {
            floors: dto.floors.iter().map(build_preset_endpoint).collect(),
        })
        .collect();
    let locked_nodes = config
        .locked_nodes
        .iter()
        .map(|dto| LockedNode {
            point: build_preset_endpoint(&dto.point),
            kind: match dto.kind {
                NodeLockKindDto::In => NodeLockKind::In,
                NodeLockKindDto::Out => NodeLockKind::Out,
                NodeLockKindDto::Both => NodeLockKind::Both,
            },
        })
        .collect();
    let split_points = config.split_points.clone();
    let split_generation = build_split_generation_config(&config.split_generation);
    GenerationConfig {
        algorithm,
        elements,
        element_placement_rules: None,
        preset_connections,
        preset_vertical_passages,
        preset_elevators,
        locked_nodes,
        split_points,
        split_generation,
        zone_overrides: Default::default(),
    }
}

/// The plain passages the scenario stage needs for the basic passages its components name by both
/// ends (GitHub issue #1176): a passage event or restriction on a side the user left undefined
/// makes that side a passage. A side the user decided already is never overridden: a wall stays
/// (the stage then reports the component as unplaced), a one-way passage keeps its direction and
/// takes the event or restriction as it is.
fn forced_scenario_passages(
    config: &GenerateConfig,
    user: &[PresetConnection],
) -> Vec<PresetConnection> {
    if !config.stages.iter().any(|stage| stage.scenario) {
        return Vec::new();
    }
    let components = &config.scenario_components;
    let ends = components
        .passage_events
        .iter()
        .map(|c| (&c.from, &c.to, c.kind))
        .chain(components.passage_conditions.iter().map(|c| (&c.from, &c.to, c.kind)));
    let same_pair = |a: &PresetEndpoint, b: &PresetEndpoint, c: &PresetConnection| {
        (c.from == *a && c.to == *b) || (c.from == *b && c.to == *a)
    };
    let mut forced: Vec<PresetConnection> = Vec::new();
    for (from, to, kind) in ends {
        let (Some(from), Some(to), EdgeKindDto::Basic) = (from, to, kind) else {
            continue;
        };
        let (from, to) = (build_preset_endpoint(from), build_preset_endpoint(to));
        if user.iter().chain(&forced).any(|c| same_pair(&from, &to, c)) {
            continue;
        }
        forced.push(PresetConnection {
            from,
            to,
            state: PresetConnectionState::Passage,
        });
    }
    forced
}

/// Resolves the wire zone overrides against the built field (GitHub issue #1038): every node of
/// every listed cell gets the zone's parameters, merged per node by `ZoneOverrideTable`. Cells
/// that are not cells of the tessellation or have no node, and floors out of range, are skipped.
pub fn build_zone_overrides<T: Tessellation>(
    dtos: &[ZoneOverrideDto],
    field: &MultiLevelField<T>,
    from_xy: fn(i32, i32) -> T::CellId,
) -> ZoneOverrideTable {
    let entries = dtos
        .iter()
        .map(|dto| {
            let nodes = nodes_of_cells(&dto.cells, field, from_xy);
            ZoneOverrideEntry {
                zone_id: dto.zone_id,
                overrides: build_param_overrides(&dto.params),
                nodes,
            }
        })
        .collect();
    ZoneOverrideTable::from_entries(entries)
}

/// The nodes of the wire cells (`[floor, x, y]`), in cell order. A cell that is not a cell of the
/// tessellation or has no node, and a floor out of range, are skipped.
pub fn nodes_of_cells<T: Tessellation>(
    cells: &[[i32; 3]],
    field: &MultiLevelField<T>,
    from_xy: fn(i32, i32) -> T::CellId,
) -> Vec<NodeId> {
    let levels: Vec<_> = field.levels_ordered().collect();
    let mut nodes = Vec::new();
    for &[floor, x, y] in cells {
        let Some(&level) = usize::try_from(floor).ok().and_then(|f| levels.get(f)) else {
            continue;
        };
        let cell = from_xy(x, y);
        if field.tessellation().is_valid_cell(cell) {
            nodes.extend_from_slice(field.nodes_at(level, cell));
        }
    }
    nodes
}

/// Resolves the wire zone scopes of one QC rule against the built field (GitHub issue #1039): each
/// scope keeps the cells that are cells of the tessellation with a node on a floor in range, the
/// rest are skipped. A scope left with no cell stays in the list (the rule skips it).
pub fn build_zone_scopes<T: Tessellation>(
    dtos: &[ZoneScopeDto],
    field: &MultiLevelField<T>,
    from_xy: impl Fn(i32, i32) -> Option<T::CellId>,
) -> Vec<ScopeCells<T>> {
    let levels: Vec<_> = field.levels_ordered().collect();
    dtos.iter()
        .map(|dto| {
            let cells = dto.cells.iter().filter_map(|&[floor, x, y]| {
                let &level = usize::try_from(floor).ok().and_then(|f| levels.get(f))?;
                let cell = from_xy(x, y)?;
                (field.tessellation().is_valid_cell(cell)
                    && !field.nodes_at(level, cell).is_empty())
                .then_some((level, cell))
            });
            ScopeCells::new(dto.id.clone(), cells)
        })
        .collect()
}

fn build_param_overrides(dto: &ZoneOverrideParamsDto) -> ParamOverrides {
    let unit = |v: Option<f64>| v.map(|v| v.clamp(0.0, 1.0));
    ParamOverrides {
        corridor_chance: unit(dto.corridor_chance),
        branching: unit(dto.branching),
        directionality: unit(dto.directionality),
        cyclicity: unit(dto.cyclicity),
        one_way_chance: unit(dto.one_way_chance),
        teleport_chance: unit(dto.teleport_chance),
        teleport_one_way_chance: unit(dto.teleport_one_way_chance),
        split_chance: unit(dto.split_chance),
        cross_floor_teleport_balance: unit(dto.cross_floor_teleport_balance),
        vertical_chance: unit(dto.vertical_chance),
        vertical_passage_elevator_balance: unit(dto.vertical_passage_elevator_balance),
        one_way_vertical_passage_chance: unit(dto.one_way_vertical_passage_chance),
        vertical_up_down_balance: unit(dto.vertical_up_down_balance),
        elevator_span_min: dto.elevator_span_min.map(|v| v.max(1)),
        elevator_span_max: dto.elevator_span_max.map(|v| v.max(1)),
        elevator_branching: unit(dto.elevator_branching),
        allow_non_consecutive_elevator_floors: dto.allow_non_consecutive_elevator_floors,
    }
}

/// Builds `SplitGenerationConfig` from the wire DTO. `max_split_nodes` is clamped to `.max(1)` —
/// only `0` is rejected; `1` is a valid, deliberate no-op (see
/// `maze_core::generation::SplitGenerationConfig`'s doc comment). `shape`/`face_index` are passed
/// through unvalidated here — this layer isn't generic over a concrete `T: Tessellation`, so the
/// check happens later, once `T` is known (`validate_split_patterns`).
pub(crate) fn build_split_generation_config(
    dto: &SplitGenerationConfigDto,
) -> maze_core::generation::SplitGenerationConfig {
    let max_split_nodes = dto.max_split_nodes.unwrap_or(2).max(1);
    let patterns = build_split_patterns(&dto.patterns);
    maze_core::generation::SplitGenerationConfig {
        pattern_mode: dto.pattern_mode,
        max_split_nodes,
        patterns,
    }
}

/// Converts a slice of wire-shape `SplitPatternDto` into `maze_core::generation::SplitPattern` —
/// shared by generation's own `split_generation` field and, via `parse_split_patterns_param`
/// (GitHub issue #247), any check/strategy param carrying its own independent pattern list
/// (`SplitCountCheck`/`SplitDensityCheck`/`AddSplitStrategy`).
pub(crate) fn build_split_patterns(
    dtos: &[SplitPatternDto],
) -> Vec<maze_core::generation::SplitPattern> {
    use maze_core::generation::{
        OneWayDirection, SplitFaceRequirement, SplitPattern, SplitPatternFace,
    };
    dtos.iter()
        .map(|p| SplitPattern {
            shape: p.shape.clone(),
            node_count: p.node_count,
            faces: p
                .faces
                .iter()
                .map(|node_faces| {
                    node_faces
                        .iter()
                        .map(|f| SplitPatternFace {
                            face_index: f.face_index,
                            requirement: match &f.requirement {
                                SplitFaceRequirementDto::Passage => SplitFaceRequirement::Passage,
                                SplitFaceRequirementDto::OneWay { direction } => {
                                    SplitFaceRequirement::OneWay(match direction {
                                        OneWayDirectionDto::Forward => OneWayDirection::Forward,
                                        OneWayDirectionDto::Backward => OneWayDirection::Backward,
                                    })
                                }
                                SplitFaceRequirementDto::Wall => SplitFaceRequirement::Wall,
                                SplitFaceRequirementDto::Unspecified => {
                                    SplitFaceRequirement::Unspecified
                                }
                            },
                            sibling_target: f.sibling_target,
                        })
                        .collect()
                })
                .collect(),
            weight: p.weight.max(0.0),
        })
        .collect()
}

/// Parses a `params["split_patterns"]`-style value (GitHub issue #389) — a JSON array of
/// `SplitPatternDto`, the same wire shape `SplitGenerationConfigDto.patterns` uses, serialized to
/// a string since `CheckInstanceConfig`/`StrategyConfig.params` is a flat `HashMap<String,
/// String>`, not structured JSON. Missing key or malformed JSON both fall back to an empty list
/// (the check's own "no filter"/the strategy's own "unconstrained" default) rather than erroring
/// the whole config — same "invalid falls back to documented default" contract every other
/// `params` value in this factory follows.
pub(crate) fn parse_split_patterns_param(
    param: Option<&String>,
) -> Vec<maze_core::generation::SplitPattern> {
    let Some(raw) = param else {
        return Vec::new();
    };
    let Ok(dtos) = serde_json::from_str::<Vec<SplitPatternDto>>(raw) else {
        return Vec::new();
    };
    build_split_patterns(&dtos)
}

/// Parses a `node_shape_limits` check's `limits` param (GitHub issue #1008): a JSON object keyed by
/// cell type (a shape template key such as `regular:4`) holding an object keyed by
/// `NodeShape::key()` with `{"min": u32|null, "max": u32|null}` values. Unknown shape keys,
/// inverted ranges and malformed JSON are dropped (an empty result means "no limits"), the same
/// "invalid falls back to the documented default" contract `parse_split_patterns_param` follows.
pub(crate) fn parse_node_shape_limits_param(
    param: Option<&String>,
) -> maze_core::graph::node_shape::NodeShapeLimits {
    use maze_core::graph::node_shape::{CountRange, NodeShape, NodeShapeLimits};
    let mut limits = NodeShapeLimits::new();
    let Some(raw) = param else {
        return limits;
    };
    let Ok(by_cell_type) = serde_json::from_str::<
        std::collections::BTreeMap<String, std::collections::BTreeMap<String, NodeShapeLimitDto>>,
    >(raw) else {
        return limits;
    };
    for (cell_type, shapes) in by_cell_type {
        for (key, dto) in shapes {
            let Some(shape) = NodeShape::from_key(&key) else {
                continue;
            };
            let Some(range) = CountRange::new(dto.min, dto.max) else {
                continue;
            };
            limits = limits.with(cell_type.clone(), shape, range);
        }
    }
    limits
}

#[derive(Debug, Clone, Copy, serde::Deserialize)]
struct NodeShapeLimitDto {
    #[serde(default)]
    min: Option<u32>,
    #[serde(default)]
    max: Option<u32>,
}

/// Parses a `params["split_config"]`-style value (`AddSplitStrategy`'s own pattern-selection
/// config, GitHub issue #247) — the exact same wire shape `GenerateConfig.split_generation` uses
/// (`SplitGenerationConfigDto`), reused as-is rather than a bespoke parallel shape, since
/// `AddSplitStrategy::config` is itself a plain `generation::SplitGenerationConfig`. Missing key
/// or malformed JSON both fall back to the type's own `Default` (unconstrained mode,
/// `max_split_nodes: 2`, no patterns) — same "invalid falls back to documented default" contract
/// `parse_split_patterns_param` follows.
pub(crate) fn parse_split_config_param(
    param: Option<&String>,
) -> maze_core::generation::SplitGenerationConfig {
    let Some(raw) = param else {
        return Default::default();
    };
    let Ok(dto) = serde_json::from_str::<SplitGenerationConfigDto>(raw) else {
        return Default::default();
    };
    build_split_generation_config(&dto)
}

/// Parses `AddSplitStrategy`'s single `params["split_config"]` value (GitHub issue #389,
/// `ParamKindDto::AddSplitConfig`) — the wire shape depends on whether the owning rule's
/// `split_patterns` is non-empty: a plain integer string (`max_split_nodes`, non-pattern mode) or
/// a JSON `Vec<f64>` (`pattern_weights`, pattern mode). Tries the integer shape first since it's
/// the simpler/cheaper parse; malformed or missing input yields `(0, vec![])` — each half is read
/// only by the mode that's actually active, so the unused half's fallback never matters.
pub(crate) fn parse_add_split_config_param(param: Option<&String>) -> (u32, Vec<f64>) {
    let Some(raw) = param else {
        return (0, Vec::new());
    };
    if let Ok(n) = raw.trim().parse::<u32>() {
        return (n, Vec::new());
    }
    (0, serde_json::from_str::<Vec<f64>>(raw).unwrap_or_default())
}

fn build_preset_endpoint(dto: &PresetEndpointDto) -> PresetEndpoint {
    PresetEndpoint {
        point: (dto.point[0], dto.point[1]),
        slot: dto.slot,
        level: dto.level,
    }
}

pub fn build_generation_source_mode(dto: &GenerationSourceModeDto) -> GenerationSourceMode {
    match dto {
        GenerationSourceModeDto::Default => GenerationSourceMode::Default,
        GenerationSourceModeDto::Random => GenerationSourceMode::Random,
    }
}

fn build_gen_params(cfg: &GenerationParamsConfig) -> GenerationParams {
    let mut p = GenerationParams::default();
    if let Some(v) = cfg.depth_first {
        p.depth_first = v.clamp(0.0, 1.0);
    }
    if let Some(v) = cfg.corridor_chance {
        p.corridor_chance = v.clamp(0.0, 1.0);
    }
    if let Some(v) = cfg.branching {
        p.branching = v.clamp(0.0, 1.0);
    }
    if let Some(v) = cfg.directionality {
        p.directionality = v.clamp(0.0, 1.0);
    }
    if let Some(v) = cfg.cyclicity {
        p.cyclicity = v.clamp(0.0, 1.0);
    }
    p
}

fn build_elements_config(dto: &ElementsConfigDto) -> ElementsConfig {
    let mut e = ElementsConfig::default();
    if let Some(v) = dto.one_way_chance {
        e.one_way_chance = v.clamp(0.0, 1.0);
    }
    if let Some(v) = dto.teleport_chance {
        e.teleport_chance = v.clamp(0.0, 1.0);
    }
    if let Some(v) = dto.teleport_one_way_chance {
        e.teleport_one_way_chance = v.clamp(0.0, 1.0);
    }
    if let Some(v) = dto.split_chance {
        e.split_chance = v.clamp(0.0, 1.0);
    }
    if let Some(v) = dto.cross_floor_teleport_balance {
        e.cross_floor_teleport_balance = v.clamp(0.0, 1.0);
    }
    if let Some(v) = dto.vertical_chance {
        e.vertical_chance = v.clamp(0.0, 1.0);
    }
    if let Some(v) = dto.vertical_passage_elevator_balance {
        e.vertical_passage_elevator_balance = v.clamp(0.0, 1.0);
    }
    if let Some(v) = dto.one_way_vertical_passage_chance {
        e.one_way_vertical_passage_chance = v.clamp(0.0, 1.0);
    }
    if let Some(v) = dto.vertical_up_down_balance {
        e.vertical_up_down_balance = v.clamp(0.0, 1.0);
    }
    if let Some(v) = dto.elevator_span_min {
        e.elevator_span_min = v.max(1);
    }
    if let Some(v) = dto.elevator_span_max {
        e.elevator_span_max = v.max(1);
    }
    if let Some(v) = dto.elevator_branching {
        e.elevator_branching = v.clamp(0.0, 1.0);
    }
    if let Some(v) = dto.allow_non_consecutive_elevator_floors {
        e.allow_non_consecutive_elevator_floors = v;
    }
    if e.elevator_span_max < e.elevator_span_min {
        e.elevator_span_max = e.elevator_span_min;
    }
    e
}

#[cfg(test)]
mod node_shape_limits_param_tests {
    use super::parse_node_shape_limits_param;
    use maze_core::graph::node_shape::{CountRange, NodeShape, TypedShape};

    #[test]
    fn parses_ranges_and_drops_invalid_entries() {
        let raw = r#"{
            "regular:4": {
                "turn_90": {"min": 2, "max": 5},
                "dead_end": {"max": 3},
                "straight": {"min": 4, "max": 1},
                "not_a_shape": {"min": 1}
            },
            "regular:8": {"turn_135": {"min": 1}}
        }"#
        .to_string();
        let limits = parse_node_shape_limits_param(Some(&raw));
        assert_eq!(
            limits.get(&TypedShape::new("regular:4", NodeShape::Turn(90))),
            CountRange::new(Some(2), Some(5)).unwrap()
        );
        assert_eq!(
            limits.get(&TypedShape::new("regular:4", NodeShape::DeadEnd)),
            CountRange::new(None, Some(3)).unwrap()
        );
        assert_eq!(
            limits.get(&TypedShape::new("regular:8", NodeShape::Turn(135))),
            CountRange::new(Some(1), None).unwrap()
        );
        assert_eq!(
            limits.get(&TypedShape::new("regular:8", NodeShape::Turn(90))),
            CountRange::default(),
            "the same shape of another cell type is a different limit"
        );
        assert_eq!(
            limits.iter().count(),
            3,
            "inverted range and unknown key dropped"
        );
    }

    #[test]
    fn missing_or_malformed_param_means_no_limits() {
        assert!(parse_node_shape_limits_param(None).is_empty());
        assert!(parse_node_shape_limits_param(Some(&"[1]".to_string())).is_empty());
    }
}
