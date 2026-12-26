//! Wire layer of conditions authoring (GitHub issue #1156, `Specs/maze-meta.md`, "Editing API"):
//! one stateless, transactional edit of a `ScenarioConfigDto`, which `maze-wasm` exports.
//!
//! The caller sends the whole current config and one op; core does all validation and the result
//! is the whole new config, or an error with a stable code. Nothing here knows the field or the
//! graph, so whether a node or a passage exists is not checked: that stays with the run's
//! `MazeScenario::resolve`. Ops are meant to run one after another, each on the config the
//! previous one returned: two ops sent on the same config both start from it, and the second
//! answer drops the first one's change.

use crate::scenario_dto::{
    ConditionDto, ScenarioConfigDto, EdgeKindDto, ScenarioEventApplyDto, EndpointKey, edge_kind,
    edge_kind_dto,
};
use crate::config_dto::PresetEndpointDto;
use maze_core::{
    ScenarioConfigError, ScenarioEditError, ScenarioSpec, EdgeKey, ScenarioEventApply, ScenarioEventId,
    ScenarioVarId,
};
use serde::{Deserialize, Serialize};

/// One edit; applied as a whole or not at all.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ScenarioOp {
    AddVariable {
        initial: i32,
    },
    SetVariableInitial {
        id: u32,
        initial: i32,
    },
    /// Takes the variable's events and every passage condition that mentions it with it.
    RemoveVariable {
        id: u32,
    },
    AddEvent {
        node: PresetEndpointDto,
        var: u32,
        delta: i32,
        apply: ScenarioEventApplyDto,
    },
    /// An event of a passage, applied when the passage is taken, before the target node's events.
    /// Ids come from the same counter as node events, and `update_event` / `remove_event` take
    /// either kind.
    AddPassageEvent {
        from: PresetEndpointDto,
        to: PresetEndpointDto,
        kind: EdgeKindDto,
        var: u32,
        delta: i32,
        apply: ScenarioEventApplyDto,
    },
    UpdateEvent {
        id: u32,
        delta: i32,
        apply: ScenarioEventApplyDto,
    },
    RemoveEvent {
        id: u32,
    },
    /// Adds the condition, or replaces the one the passage has.
    SetPassageCondition {
        from: PresetEndpointDto,
        to: PresetEndpointDto,
        kind: EdgeKindDto,
        condition: ConditionDto,
    },
    RemovePassageCondition {
        from: PresetEndpointDto,
        to: PresetEndpointDto,
        kind: EdgeKindDto,
    },
}

#[derive(Debug, Clone, Deserialize)]
pub struct ScenarioEditRequest {
    pub scenario: ScenarioConfigDto,
    pub op: ScenarioOp,
}

/// A directed passage as the wire names it.
#[derive(Debug, Clone, Serialize)]
pub struct PassageKeyDto {
    pub from: PresetEndpointDto,
    pub to: PresetEndpointDto,
    pub kind: EdgeKindDto,
}

#[derive(Serialize)]
pub struct ScenarioEditResult {
    /// The whole new config, canonical: take it instead of the one that was sent.
    pub scenario: ScenarioConfigDto,
    /// The variable `add_variable` created.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub variable: Option<u32>,
    /// The event `add_event` / `add_passage_event` created.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub event: Option<u32>,
    /// What `remove_variable` took along.
    pub removed_events: Vec<u32>,
    pub removed_passages: Vec<PassageKeyDto>,
}

/// Why an edit was refused, in a form the client can translate. Serialized as JSON into the error
/// string of `scenario_edit`.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum ScenarioErrorDto {
    TooManyVariables,
    TooManyEvents,
    TooManyPassages,
    TooManyConditionNodes,
    DuplicateVariable {
        var: u32,
    },
    DuplicateEvent {
        id: u32,
    },
    DuplicatePassage,
    UnknownVariable {
        var: u32,
    },
    UnknownEvent {
        id: u32,
    },
    UnknownPassage,
    ConditionTooDeep,
    ConditionTooLarge,
    IdsExhausted,
    /// The condition sent with the op is not a well-formed flat tree.
    InvalidCondition {
        message: String,
    },
    /// The config sent does not convert (a malformed condition inside it, exhausted event ids).
    InvalidConfig {
        message: String,
    },
}

impl From<ScenarioConfigError> for ScenarioErrorDto {
    fn from(error: ScenarioConfigError) -> Self {
        use ScenarioConfigError as C;
        match error {
            C::TooManyVariables => Self::TooManyVariables,
            C::TooManyEvents => Self::TooManyEvents,
            C::TooManyPassages => Self::TooManyPassages,
            C::TooManyConditionNodes => Self::TooManyConditionNodes,
            C::DuplicateVariable(v) => Self::DuplicateVariable { var: v.0 },
            C::DuplicateEvent(e) => Self::DuplicateEvent { id: e.0 },
            C::DuplicatePassage => Self::DuplicatePassage,
            C::UnknownVariable(v) => Self::UnknownVariable { var: v.0 },
            C::ConditionTooDeep => Self::ConditionTooDeep,
            C::ConditionTooLarge => Self::ConditionTooLarge,
            // Only a graph-bound `resolve` raises these; an edit never does.
            other @ (C::UnknownNode(_) | C::MissingEdge(_)) => Self::InvalidConfig {
                message: other.to_string(),
            },
        }
    }
}

impl From<ScenarioEditError> for ScenarioErrorDto {
    fn from(error: ScenarioEditError) -> Self {
        match error {
            ScenarioEditError::Invalid(error) => error.into(),
            ScenarioEditError::UnknownEvent(id) => Self::UnknownEvent { id: id.0 },
            ScenarioEditError::UnknownPassage => Self::UnknownPassage,
            ScenarioEditError::IdsExhausted => Self::IdsExhausted,
        }
    }
}

fn apply_of(apply: ScenarioEventApplyDto) -> ScenarioEventApply {
    match apply {
        ScenarioEventApplyDto::EveryVisit => ScenarioEventApply::EveryVisit,
        ScenarioEventApplyDto::FirstVisit => ScenarioEventApply::FirstVisit,
    }
}

fn passage_key(
    from: &PresetEndpointDto,
    to: &PresetEndpointDto,
    kind: EdgeKindDto,
) -> EdgeKey<EndpointKey> {
    EdgeKey {
        from: EndpointKey::from_dto(from),
        to: EndpointKey::from_dto(to),
        kind: edge_kind(kind),
    }
}

fn key_dto(key: &EdgeKey<EndpointKey>) -> PassageKeyDto {
    PassageKeyDto {
        from: key.from.to_dto(),
        to: key.to.to_dto(),
        kind: edge_kind_dto(key.kind),
    }
}

/// Applies one edit and returns the resulting config. The error is the JSON of a
/// `ScenarioErrorDto`.
pub fn scenario_edit(request: &ScenarioEditRequest) -> Result<ScenarioEditResult, String> {
    apply(request).map_err(|dto| serde_json::to_string(&dto).expect("an error serializes to JSON"))
}

fn apply(request: &ScenarioEditRequest) -> Result<ScenarioEditResult, ScenarioErrorDto> {
    let mut spec: ScenarioSpec<EndpointKey> = request
        .scenario
        .to_key_spec()
        .map_err(|message| ScenarioErrorDto::InvalidConfig { message })?;
    let mut variable = None;
    let mut event = None;
    let mut removed_events = Vec::new();
    let mut removed_passages = Vec::new();

    match &request.op {
        ScenarioOp::AddVariable { initial } => {
            variable = Some(spec.add_variable(*initial)?.0);
        }
        ScenarioOp::SetVariableInitial { id, initial } => {
            spec.set_variable_initial(ScenarioVarId(*id), *initial)?;
        }
        ScenarioOp::RemoveVariable { id } => {
            let removed = spec.remove_variable(ScenarioVarId(*id))?;
            removed_events = removed.events.iter().map(|e| e.0).collect();
            removed_passages = removed.passages.iter().map(key_dto).collect();
        }
        ScenarioOp::AddEvent {
            node,
            var,
            delta,
            apply,
        } => {
            event = Some(
                spec.add_event(
                    EndpointKey::from_dto(node),
                    ScenarioVarId(*var),
                    *delta,
                    apply_of(*apply),
                )?
                .0,
            );
        }
        ScenarioOp::AddPassageEvent {
            from,
            to,
            kind,
            var,
            delta,
            apply,
        } => {
            event = Some(
                spec.add_passage_event(
                    passage_key(from, to, *kind),
                    ScenarioVarId(*var),
                    *delta,
                    apply_of(*apply),
                )?
                .0,
            );
        }
        ScenarioOp::UpdateEvent { id, delta, apply } => {
            spec.update_event(ScenarioEventId(*id), *delta, apply_of(*apply))?;
        }
        ScenarioOp::RemoveEvent { id } => spec.remove_event(ScenarioEventId(*id))?,
        ScenarioOp::SetPassageCondition {
            from,
            to,
            kind,
            condition,
        } => {
            let condition = condition
                .to_condition()
                .map_err(|message| ScenarioErrorDto::InvalidCondition { message })?;
            spec.set_passage_condition(passage_key(from, to, *kind), condition)?;
        }
        ScenarioOp::RemovePassageCondition { from, to, kind } => {
            spec.remove_passage_condition(&passage_key(from, to, *kind))?;
        }
    }

    Ok(ScenarioEditResult {
        scenario: ScenarioConfigDto::from_spec(&spec),
        variable,
        event,
        removed_events,
        removed_passages,
    })
}

#[cfg(test)]
#[path = "scenario_edit_tests.rs"]
mod scenario_edit_tests;
