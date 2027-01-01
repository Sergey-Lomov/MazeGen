//! Wire shape of the scenario components a scenario stage places (GitHub issue #1164,
//! `Specs/scenario-map.md`), and their conversion to the core `ScenarioPlan`.
//!
//! A component names its position or leaves it out: an absent position is chosen by the stage.
//! Start and finish are not listed here: a config with a scenario stage always asks for both, at the
//! `preset_start` / `preset_finish` marker when there is one and anywhere otherwise.

use crate::config_dto::PresetEndpointDto;
use crate::scenario_dto::{
    ConditionDto, EdgeKindDto, ScenarioEventApplyDto, ScenarioEventDto, edge_kind,
};
use maze_core::{
    EdgeKey, ScenarioEvent, ScenarioEventApply, ScenarioEventId,
    ids::NodeId,
    scenario_placement::{
        NodeEventsRequest, PassageConditionRequest, PassageEventsRequest, ScenarioPlan,
        ScenarioPlanInput, WaypointRequest,
    },
};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Events of one node; `node: None` lets the stage choose the node.
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct NodeEventsRequestDto {
    #[serde(default)]
    pub node: Option<PresetEndpointDto>,
    /// Cells (`[floor, x, y]`) the stage may choose the node among; absent means the whole maze
    /// (GitHub issue #1165). Ignored with a fixed `node`.
    #[serde(default)]
    pub zone_cells: Option<Vec<[i32; 3]>>,
    pub events: Vec<ScenarioEventDto>,
}

/// Events of one passage; `from` / `to` both absent lets the stage choose among the existing
/// passages of `kind`.
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct PassageEventsRequestDto {
    #[serde(default)]
    pub from: Option<PresetEndpointDto>,
    #[serde(default)]
    pub to: Option<PresetEndpointDto>,
    /// Cells the stage may choose the passage among (it lies in them when one of its nodes does).
    #[serde(default)]
    pub zone_cells: Option<Vec<[i32; 3]>>,
    pub kind: EdgeKindDto,
    /// Kinds the stage may choose among; absent means just `kind` (GitHub issue #1169).
    #[serde(default)]
    pub kinds: Option<Vec<EdgeKindDto>>,
    /// Lets the stage choose a one-way passage too; by default only two-way ones.
    #[serde(default)]
    pub one_way: bool,
    pub events: Vec<ScenarioEventDto>,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct PassageConditionRequestDto {
    #[serde(default)]
    pub from: Option<PresetEndpointDto>,
    #[serde(default)]
    pub to: Option<PresetEndpointDto>,
    /// See `PassageEventsRequestDto::zone_cells`.
    #[serde(default)]
    pub zone_cells: Option<Vec<[i32; 3]>>,
    pub kind: EdgeKindDto,
    /// See `PassageEventsRequestDto::kinds`.
    #[serde(default)]
    pub kinds: Option<Vec<EdgeKindDto>>,
    /// See `PassageEventsRequestDto::one_way`.
    #[serde(default)]
    pub one_way: bool,
    pub condition: ConditionDto,
}

/// Where the start or the finish goes (GitHub issue #1172): at a node, among the cells of a zone, or
/// anywhere when both are absent. Absent from `ScenarioComponentsDto` it falls back to the
/// `preset_start` / `preset_finish` marker of the config.
#[derive(Serialize, Deserialize, Default, Clone, PartialEq, Debug)]
pub struct WaypointRequestDto {
    #[serde(default)]
    pub node: Option<PresetEndpointDto>,
    /// Cells (`[floor, x, y]`) the stage may choose the node among. Ignored with a fixed `node`.
    #[serde(default)]
    pub zone_cells: Option<Vec<[i32; 3]>>,
}

/// The scenario components of a generation, in map order. The index of an entry within its list
/// is how a placement warning names it (`ScenarioWarningDto`).
#[derive(Serialize, Deserialize, Default, Clone, PartialEq, Debug)]
pub struct ScenarioComponentsDto {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start: Option<WaypointRequestDto>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub finish: Option<WaypointRequestDto>,
    #[serde(default)]
    pub node_events: Vec<NodeEventsRequestDto>,
    #[serde(default)]
    pub passage_events: Vec<PassageEventsRequestDto>,
    #[serde(default)]
    pub passage_conditions: Vec<PassageConditionRequestDto>,
}

/// Which component a placement warning is about.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum ScenarioWarningKindDto {
    Start,
    Finish,
    NodeEvent,
    PassageEvent,
    PassageCondition,
}

/// A component the scenario stage skipped: nothing suitable to put it on. `index` counts within
/// its kind (always 0 for start and finish).
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub struct ScenarioWarningDto {
    pub kind: ScenarioWarningKindDto,
    pub index: usize,
}

/// Where the scenario stage put one component (GitHub issue #1177): `index` counts within its kind
/// exactly like `ScenarioWarningDto`. A node event, start and finish carry `node`; a passage event or
/// restriction carries `from` / `to` / `kind` of the passage the stage chose (either direction).
/// A component the stage skipped has no entry.
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct ScenarioPlacementDto {
    pub kind: ScenarioWarningKindDto,
    pub index: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub node: Option<PresetEndpointDto>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from: Option<PresetEndpointDto>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to: Option<PresetEndpointDto>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub passage_kind: Option<EdgeKindDto>,
}

impl ScenarioComponentsDto {
    pub fn is_empty(&self) -> bool {
        self.start.is_none()
            && self.finish.is_none()
            && self.node_events.is_empty()
            && self.passage_events.is_empty()
            && self.passage_conditions.is_empty()
    }
}

/// What `build_scenario_plan` needs from the pipeline around it.
pub struct PlanContext<'a> {
    /// Maps a wire endpoint to its node (`PresetState::resolve_endpoint`).
    pub resolve_node: &'a dyn Fn(&PresetEndpointDto) -> Result<NodeId, String>,
    /// Maps wire cells (`[floor, x, y]`) to their nodes; a cell with none is skipped.
    pub resolve_cells: &'a dyn Fn(&[[i32; 3]]) -> HashSet<NodeId>,
    /// The nodes a random choice may pick: the ones that have a wire endpoint.
    pub placeable: HashSet<NodeId>,
    /// First event id free of the events the config already holds.
    pub first_event_id: u32,
    pub start: Option<NodeId>,
    pub finish: Option<NodeId>,
}

fn kinds_of(kind: EdgeKindDto, kinds: &Option<Vec<EdgeKindDto>>) -> Vec<maze_core::graph::EdgeKind> {
    kinds
        .as_deref()
        .map_or_else(|| vec![edge_kind(kind)], |k| k.iter().copied().map(edge_kind).collect())
}

/// Builds the plan the scenario stages of a run place. Fixed positions are resolved to nodes now
/// (before repair), exactly like any other preset endpoint.
pub fn build_scenario_plan(
    components: &ScenarioComponentsDto,
    ctx: PlanContext<'_>,
) -> Result<ScenarioPlan, String> {
    let mut next_id = ctx.first_event_id;
    let mut events_of = |label: &str, dtos: &[ScenarioEventDto]| -> Result<Vec<ScenarioEvent>, String> {
        dtos.iter()
            .map(|dto| {
                let id = match dto.id {
                    Some(id) => id,
                    None => {
                        let id = next_id;
                        next_id = next_id
                            .checked_add(1)
                            .ok_or_else(|| format!("{label}: event ids are exhausted"))?;
                        id
                    }
                };
                Ok(ScenarioEvent {
                    id: ScenarioEventId(id),
                    var: maze_core::ScenarioVarId(dto.var),
                    delta: dto.delta,
                    apply: match dto.apply {
                        ScenarioEventApplyDto::EveryVisit => ScenarioEventApply::EveryVisit,
                        ScenarioEventApplyDto::FirstVisit => ScenarioEventApply::FirstVisit,
                    },
                })
            })
            .collect()
    };
    let resolve = |label: String, dto: &PresetEndpointDto| {
        (ctx.resolve_node)(dto).map_err(|e| format!("{label}: {e}"))
    };
    let passage_at = |label: &str,
                      i: usize,
                      from: &Option<PresetEndpointDto>,
                      to: &Option<PresetEndpointDto>,
                      kind: EdgeKindDto|
     -> Result<Option<EdgeKey>, String> {
        match (from, to) {
            (Some(from), Some(to)) => Ok(Some(EdgeKey {
                from: resolve(format!("scenario_components.{label}[{i}]"), from)?,
                to: resolve(format!("scenario_components.{label}[{i}]"), to)?,
                kind: edge_kind(kind),
            })),
            _ => Ok(None),
        }
    };

    let region_of = |cells: &Option<Vec<[i32; 3]>>| cells.as_deref().map(|c| (ctx.resolve_cells)(c));

    let waypoint = |label: &str,
                    request: &Option<WaypointRequestDto>,
                    marker: Option<NodeId>|
     -> Result<WaypointRequest, String> {
        let Some(request) = request else {
            return Ok(marker.map_or(WaypointRequest::Anywhere, WaypointRequest::At));
        };
        match (&request.node, &request.zone_cells) {
            (Some(dto), _) => Ok(WaypointRequest::At(resolve(
                format!("scenario_components.{label}"),
                dto,
            )?)),
            (None, Some(cells)) => Ok(WaypointRequest::In((ctx.resolve_cells)(cells))),
            (None, None) => Ok(WaypointRequest::Anywhere),
        }
    };

    let mut input = ScenarioPlanInput {
        start: Some(waypoint("start", &components.start, ctx.start)?),
        finish: Some(waypoint("finish", &components.finish, ctx.finish)?),
        placeable: Some(ctx.placeable),
        ..ScenarioPlanInput::default()
    };
    for (i, entry) in components.node_events.iter().enumerate() {
        let at = match &entry.node {
            Some(dto) => Some(resolve(format!("scenario_components.node_events[{i}]"), dto)?),
            None => None,
        };
        input.node_events.push(NodeEventsRequest {
            at,
            region: region_of(&entry.zone_cells),
            events: events_of("node_events", &entry.events)?,
        });
    }
    for (i, entry) in components.passage_events.iter().enumerate() {
        input.passage_events.push(PassageEventsRequest {
            at: passage_at("passage_events", i, &entry.from, &entry.to, entry.kind)?,
            region: region_of(&entry.zone_cells),
            kinds: kinds_of(entry.kind, &entry.kinds),
            one_way: entry.one_way,
            events: events_of("passage_events", &entry.events)?,
        });
    }
    for (i, entry) in components.passage_conditions.iter().enumerate() {
        input.passage_conditions.push(PassageConditionRequest {
            at: passage_at("passage_conditions", i, &entry.from, &entry.to, entry.kind)?,
            region: region_of(&entry.zone_cells),
            kinds: kinds_of(entry.kind, &entry.kinds),
            one_way: entry.one_way,
            condition: entry
                .condition
                .to_condition()
                .map_err(|e| format!("scenario_components.passage_conditions[{i}]: {e}"))?,
        });
    }
    Ok(ScenarioPlan::new(input))
}
