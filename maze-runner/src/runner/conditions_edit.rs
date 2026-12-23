//! Wire layer of conditions authoring (GitHub issue #1156, `Specs/maze-meta.md`, "Editing API"):
//! one stateless, transactional edit of a `ConditionsConfigDto`, which `maze-wasm` exports.
//!
//! The caller sends the whole current config and one op; core does all validation and the result
//! is the whole new config, or an error with a stable code. Nothing here knows the field or the
//! graph, so whether a node or a passage exists is not checked: that stays with the run's
//! `MazeConditions::resolve`. Ops are meant to run one after another, each on the config the
//! previous one returned: two ops sent on the same config both start from it, and the second
//! answer drops the first one's change.

use crate::conditions_dto::{
    ConditionDto, ConditionsConfigDto, EdgeKindDto, EffectApplyDto, EndpointKey, edge_kind,
    edge_kind_dto,
};
use crate::config_dto::PresetEndpointDto;
use maze_core::{
    ConditionConfigError, ConditionsEditError, ConditionsSpec, EdgeKey, EffectApply, EffectId,
    VariableId,
};
use serde::{Deserialize, Serialize};

/// One edit; applied as a whole or not at all.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ConditionsOp {
    AddVariable {
        initial: i32,
    },
    SetVariableInitial {
        id: u32,
        initial: i32,
    },
    /// Takes the variable's effects and every passage condition that mentions it with it.
    RemoveVariable {
        id: u32,
    },
    AddEffect {
        node: PresetEndpointDto,
        var: u32,
        delta: i32,
        apply: EffectApplyDto,
    },
    /// An effect of a passage, applied when the passage is taken, before the target node's effects.
    /// Ids come from the same counter as node effects, and `update_effect` / `remove_effect` take
    /// either kind.
    AddPassageEffect {
        from: PresetEndpointDto,
        to: PresetEndpointDto,
        kind: EdgeKindDto,
        var: u32,
        delta: i32,
        apply: EffectApplyDto,
    },
    UpdateEffect {
        id: u32,
        delta: i32,
        apply: EffectApplyDto,
    },
    RemoveEffect {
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
pub struct ConditionsEditRequest {
    pub conditions: ConditionsConfigDto,
    pub op: ConditionsOp,
}

/// A directed passage as the wire names it.
#[derive(Debug, Clone, Serialize)]
pub struct PassageKeyDto {
    pub from: PresetEndpointDto,
    pub to: PresetEndpointDto,
    pub kind: EdgeKindDto,
}

#[derive(Serialize)]
pub struct ConditionsEditResult {
    /// The whole new config, canonical: take it instead of the one that was sent.
    pub conditions: ConditionsConfigDto,
    /// The variable `add_variable` created.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub variable: Option<u32>,
    /// The effect `add_effect` / `add_passage_effect` created.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub effect: Option<u32>,
    /// What `remove_variable` took along.
    pub removed_effects: Vec<u32>,
    pub removed_passages: Vec<PassageKeyDto>,
}

/// Why an edit was refused, in a form the client can translate. Serialized as JSON into the error
/// string of `conditions_edit`.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum ConditionsErrorDto {
    TooManyVariables,
    TooManyEffects,
    TooManyPassages,
    TooManyConditionNodes,
    DuplicateVariable {
        var: u32,
    },
    DuplicateEffect {
        id: u32,
    },
    DuplicatePassage,
    UnknownVariable {
        var: u32,
    },
    UnknownEffect {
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
    /// The config sent does not convert (a malformed condition inside it, exhausted effect ids).
    InvalidConfig {
        message: String,
    },
}

impl From<ConditionConfigError> for ConditionsErrorDto {
    fn from(error: ConditionConfigError) -> Self {
        use ConditionConfigError as C;
        match error {
            C::TooManyVariables => Self::TooManyVariables,
            C::TooManyEffects => Self::TooManyEffects,
            C::TooManyPassages => Self::TooManyPassages,
            C::TooManyConditionNodes => Self::TooManyConditionNodes,
            C::DuplicateVariable(v) => Self::DuplicateVariable { var: v.0 },
            C::DuplicateEffect(e) => Self::DuplicateEffect { id: e.0 },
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

impl From<ConditionsEditError> for ConditionsErrorDto {
    fn from(error: ConditionsEditError) -> Self {
        match error {
            ConditionsEditError::Invalid(error) => error.into(),
            ConditionsEditError::UnknownEffect(id) => Self::UnknownEffect { id: id.0 },
            ConditionsEditError::UnknownPassage => Self::UnknownPassage,
            ConditionsEditError::IdsExhausted => Self::IdsExhausted,
        }
    }
}

fn apply_of(apply: EffectApplyDto) -> EffectApply {
    match apply {
        EffectApplyDto::EveryVisit => EffectApply::EveryVisit,
        EffectApplyDto::FirstVisit => EffectApply::FirstVisit,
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
/// `ConditionsErrorDto`.
pub fn conditions_edit(request: &ConditionsEditRequest) -> Result<ConditionsEditResult, String> {
    apply(request).map_err(|dto| serde_json::to_string(&dto).expect("an error serializes to JSON"))
}

fn apply(request: &ConditionsEditRequest) -> Result<ConditionsEditResult, ConditionsErrorDto> {
    let mut spec: ConditionsSpec<EndpointKey> = request
        .conditions
        .to_key_spec()
        .map_err(|message| ConditionsErrorDto::InvalidConfig { message })?;
    let mut variable = None;
    let mut effect = None;
    let mut removed_effects = Vec::new();
    let mut removed_passages = Vec::new();

    match &request.op {
        ConditionsOp::AddVariable { initial } => {
            variable = Some(spec.add_variable(*initial)?.0);
        }
        ConditionsOp::SetVariableInitial { id, initial } => {
            spec.set_variable_initial(VariableId(*id), *initial)?;
        }
        ConditionsOp::RemoveVariable { id } => {
            let removed = spec.remove_variable(VariableId(*id))?;
            removed_effects = removed.effects.iter().map(|e| e.0).collect();
            removed_passages = removed.passages.iter().map(key_dto).collect();
        }
        ConditionsOp::AddEffect {
            node,
            var,
            delta,
            apply,
        } => {
            effect = Some(
                spec.add_effect(
                    EndpointKey::from_dto(node),
                    VariableId(*var),
                    *delta,
                    apply_of(*apply),
                )?
                .0,
            );
        }
        ConditionsOp::AddPassageEffect {
            from,
            to,
            kind,
            var,
            delta,
            apply,
        } => {
            effect = Some(
                spec.add_passage_effect(
                    passage_key(from, to, *kind),
                    VariableId(*var),
                    *delta,
                    apply_of(*apply),
                )?
                .0,
            );
        }
        ConditionsOp::UpdateEffect { id, delta, apply } => {
            spec.update_effect(EffectId(*id), *delta, apply_of(*apply))?;
        }
        ConditionsOp::RemoveEffect { id } => spec.remove_effect(EffectId(*id))?,
        ConditionsOp::SetPassageCondition {
            from,
            to,
            kind,
            condition,
        } => {
            let condition = condition
                .to_condition()
                .map_err(|message| ConditionsErrorDto::InvalidCondition { message })?;
            spec.set_passage_condition(passage_key(from, to, *kind), condition)?;
        }
        ConditionsOp::RemovePassageCondition { from, to, kind } => {
            spec.remove_passage_condition(&passage_key(from, to, *kind))?;
        }
    }

    Ok(ConditionsEditResult {
        conditions: ConditionsConfigDto::from_spec(&spec),
        variable,
        effect,
        removed_effects,
        removed_passages,
    })
}

#[cfg(test)]
#[path = "conditions_edit_tests.rs"]
mod conditions_edit_tests;
