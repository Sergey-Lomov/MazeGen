//! Wire shape of the conditional-passage config (GitHub issue #1156, `Specs/maze-meta.md`) and its
//! conversion to `maze_core::ConditionsSpec` and back.
//!
//! A condition travels as a flat node list instead of a nested tree: `serde_wasm_bindgen` and the
//! TS codegen both stay free of recursive types, and both converters are single iterative passes
//! with no recursion, so a hostile config cannot overflow the stack.
//!
//! The config converts to a `ConditionsSpec<EndpointKey>` (nodes named by their wire point), which
//! is what the editor (`runner::conditions_edit`) works on. `to_spec` maps those keys to `NodeId`
//! for a run.

use crate::config_dto::PresetEndpointDto;
use maze_core::graph::{EdgeKind, Graph};
use maze_core::ids::NodeId;
use maze_core::{
    CmpOp, Condition, ConditionsSpec, EdgeKey, EffectApply, EffectId, MazeConditions, Variable,
    VariableId, VisitEffect,
    conditions::{MAX_CONDITION_DEPTH, MAX_CONDITION_NODES},
};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct VariableDto {
    pub id: u32,
    pub initial: i32,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum EffectApplyDto {
    EveryVisit,
    FirstVisit,
}

/// `delta` is added on entering the node: negative for `-X`, positive for `+X`. `id` is optional on
/// input (a config saved before ids existed has none: they are assigned in input order) and always
/// present on output.
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct VisitEffectDto {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<u32>,
    pub var: u32,
    pub delta: i32,
    pub apply: EffectApplyDto,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct NodeEffectsDto {
    pub node: PresetEndpointDto,
    pub effects: Vec<VisitEffectDto>,
}

/// The visit effects of one directed passage, named by its endpoints and kind like
/// `PassageConditionDto`: taking the passage applies them, before the effects of the node it leads
/// to.
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct PassageEffectsDto {
    pub from: PresetEndpointDto,
    pub to: PresetEndpointDto,
    pub kind: EdgeKindDto,
    pub effects: Vec<VisitEffectDto>,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum EdgeKindDto {
    Basic,
    Teleport,
    VerticalPassage,
    Elevator,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum CmpOpDto {
    Lt,
    Le,
    Gt,
    Ge,
    Eq,
    Ne,
}

/// One node of a flat condition tree. Children are indices into `ConditionDto::nodes`.
#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ConditionNodeDto {
    Compare { var: u32, op: CmpOpDto, value: i32 },
    All { children: Vec<usize> },
    Any { children: Vec<usize> },
    Not { child: usize },
}

/// A condition as a flat tree: every child index is smaller than its parent's, every node but the
/// root is the child of exactly one parent, and the root is the last node.
#[derive(Serialize, Deserialize, Clone, PartialEq, Eq, Debug)]
pub struct ConditionDto {
    pub nodes: Vec<ConditionNodeDto>,
    pub root: usize,
}

/// The condition on one directed passage, named by its endpoints and kind. A two-way passage is two
/// directed edges, so it takes two entries.
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct PassageConditionDto {
    pub from: PresetEndpointDto,
    pub to: PresetEndpointDto,
    pub kind: EdgeKindDto,
    pub condition: ConditionDto,
}

/// `next_variable_id` / `next_effect_id` are the id counters of the editor (see
/// `ConditionsSpec`): optional on input, always present on output.
#[derive(Serialize, Deserialize, Default, Clone, PartialEq, Debug)]
pub struct ConditionsConfigDto {
    #[serde(default)]
    pub variables: Vec<VariableDto>,
    #[serde(default)]
    pub node_effects: Vec<NodeEffectsDto>,
    #[serde(default)]
    pub passages: Vec<PassageConditionDto>,
    #[serde(default)]
    pub passage_effects: Vec<PassageEffectsDto>,
    #[serde(default)]
    pub next_variable_id: Option<u64>,
    #[serde(default)]
    pub next_effect_id: Option<u64>,
}

/// A node as the wire names it, normalized so that equal nodes compare equal: level 0 is the same
/// as no level, while "no slot" (the point's original node) is not the same as slot 0.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct EndpointKey {
    pub level: u32,
    pub point: [i32; 2],
    pub slot: Option<u32>,
}

impl EndpointKey {
    pub fn from_dto(dto: &PresetEndpointDto) -> Self {
        Self {
            level: dto.level.unwrap_or(0),
            point: dto.point,
            slot: dto.slot,
        }
    }

    pub fn to_dto(&self) -> PresetEndpointDto {
        PresetEndpointDto {
            point: self.point,
            slot: self.slot,
            level: (self.level != 0).then_some(self.level),
        }
    }
}

impl ConditionsConfigDto {
    pub fn is_empty(&self) -> bool {
        self.variables.is_empty()
            && self.node_effects.is_empty()
            && self.passage_effects.is_empty()
            && self.passages.is_empty()
    }

    /// Converts to a spec over wire nodes. Entry `i` of `node_effects` / `passage_effects` /
    /// `passages` stays entry `i` of the spec (nothing is merged here), so a caller can point at
    /// the entry that failed.
    ///
    /// Effects without an `id` get one from the counter, in input order (node effects, then passage
    /// effects); ids already given are kept and the counter starts past all of them, so an assigned
    /// id never meets a given one. Nothing is validated here beyond what conversion needs:
    /// `ConditionsSpec::validate` is the check.
    pub fn to_key_spec(&self) -> Result<ConditionsSpec<EndpointKey>, String> {
        let variables: Vec<Variable> = self
            .variables
            .iter()
            .map(|v| Variable {
                id: VariableId(v.id),
                initial: v.initial,
            })
            .collect();

        let max_given = self
            .node_effects
            .iter()
            .flat_map(|entry| &entry.effects)
            .chain(self.passage_effects.iter().flat_map(|entry| &entry.effects))
            .filter_map(|e| e.id)
            .map(|id| u64::from(id) + 1)
            .max()
            .unwrap_or(0);
        let mut next_effect_id = self.next_effect_id.unwrap_or(0).max(max_given);
        let mut core_effects = |label: &str,
                                i: usize,
                                effects: &[VisitEffectDto]|
         -> Result<Vec<VisitEffect>, String> {
            effects
                .iter()
                .map(|effect| {
                    let id = match effect.id {
                        Some(id) => id,
                        None => {
                            let id = u32::try_from(next_effect_id).map_err(|_| {
                                format!("conditions.{label}[{i}]: effect ids are exhausted")
                            })?;
                            next_effect_id += 1;
                            id
                        }
                    };
                    Ok(VisitEffect {
                        id: EffectId(id),
                        var: VariableId(effect.var),
                        delta: effect.delta,
                        apply: match effect.apply {
                            EffectApplyDto::EveryVisit => EffectApply::EveryVisit,
                            EffectApplyDto::FirstVisit => EffectApply::FirstVisit,
                        },
                    })
                })
                .collect()
        };

        let mut node_effects = Vec::with_capacity(self.node_effects.len());
        for (i, entry) in self.node_effects.iter().enumerate() {
            let effects = core_effects("node_effects", i, &entry.effects)?;
            node_effects.push((EndpointKey::from_dto(&entry.node), effects));
        }
        let mut edge_effects = Vec::with_capacity(self.passage_effects.len());
        for (i, entry) in self.passage_effects.iter().enumerate() {
            let effects = core_effects("passage_effects", i, &entry.effects)?;
            let key = EdgeKey {
                from: EndpointKey::from_dto(&entry.from),
                to: EndpointKey::from_dto(&entry.to),
                kind: edge_kind(entry.kind),
            };
            edge_effects.push((key, effects));
        }

        let edge_conditions = self
            .passages
            .iter()
            .enumerate()
            .map(|(i, passage)| {
                let key = EdgeKey {
                    from: EndpointKey::from_dto(&passage.from),
                    to: EndpointKey::from_dto(&passage.to),
                    kind: edge_kind(passage.kind),
                };
                let condition = passage
                    .condition
                    .to_condition()
                    .map_err(|e| format!("conditions.passages[{i}]: {e}"))?;
                Ok((key, condition))
            })
            .collect::<Result<_, String>>()?;

        Ok(ConditionsSpec {
            variables,
            node_effects,
            edge_effects,
            edge_conditions,
            next_variable_id: self.next_variable_id.unwrap_or(0),
            next_effect_id,
        })
    }

    /// The wire form of a spec, as it is: entries in storage order, ids and counters always set,
    /// every condition re-encoded. Run `ConditionsSpec::normalize` first for the canonical form.
    pub fn from_spec(spec: &ConditionsSpec<EndpointKey>) -> Self {
        let effect_dtos = |effects: &[VisitEffect]| -> Vec<VisitEffectDto> {
            effects
                .iter()
                .map(|e| VisitEffectDto {
                    id: Some(e.id.0),
                    var: e.var.0,
                    delta: e.delta,
                    apply: match e.apply {
                        EffectApply::EveryVisit => EffectApplyDto::EveryVisit,
                        EffectApply::FirstVisit => EffectApplyDto::FirstVisit,
                    },
                })
                .collect()
        };
        Self {
            variables: spec
                .variables
                .iter()
                .map(|v| VariableDto {
                    id: v.id.0,
                    initial: v.initial,
                })
                .collect(),
            node_effects: spec
                .node_effects
                .iter()
                .map(|(node, effects)| NodeEffectsDto {
                    node: node.to_dto(),
                    effects: effect_dtos(effects),
                })
                .collect(),
            passage_effects: spec
                .edge_effects
                .iter()
                .map(|(key, effects)| PassageEffectsDto {
                    from: key.from.to_dto(),
                    to: key.to.to_dto(),
                    kind: edge_kind_dto(key.kind),
                    effects: effect_dtos(effects),
                })
                .collect(),
            passages: spec
                .edge_conditions
                .iter()
                .map(|(key, condition)| PassageConditionDto {
                    from: key.from.to_dto(),
                    to: key.to.to_dto(),
                    kind: edge_kind_dto(key.kind),
                    condition: ConditionDto::from_condition(condition),
                })
                .collect(),
            next_variable_id: Some(spec.next_variable_id),
            next_effect_id: Some(spec.next_effect_id),
        }
    }

    /// The wire form of what a finished run kept: every variable, effect and condition of
    /// `conditions`, nodes named by `endpoint_of` (see `PresetState::node_endpoints`) and the id
    /// counters carried over, so an editor can take over from here. `Err` names a node that has no
    /// endpoint, since leaving it out would silently lose what hangs on it.
    pub fn from_resolved(
        conditions: &MazeConditions,
        graph: &Graph,
        endpoint_of: impl Fn(NodeId) -> Option<PresetEndpointDto>,
    ) -> Result<Self, String> {
        let spec = conditions.to_spec(graph).try_map_nodes(|&node| {
            endpoint_of(node)
                .map(|dto| EndpointKey::from_dto(&dto))
                .ok_or_else(|| format!("conditions: node {node} has no preset endpoint"))
        })?;
        Ok(Self::from_spec(&spec))
    }

    /// Converts to the core input of a run, resolving every endpoint through `resolve_node`.
    pub fn to_spec(
        &self,
        resolve_node: impl Fn(&PresetEndpointDto) -> Result<NodeId, String>,
    ) -> Result<ConditionsSpec, String> {
        let keyed = self.to_key_spec()?;
        let node_effects = keyed
            .node_effects
            .into_iter()
            .zip(&self.node_effects)
            .enumerate()
            .map(|(i, ((_, effects), entry))| {
                let node = resolve_node(&entry.node)
                    .map_err(|e| format!("conditions.node_effects[{i}]: {e}"))?;
                Ok((node, effects))
            })
            .collect::<Result<_, String>>()?;
        let edge_key = |label: &str,
                        i: usize,
                        key: EdgeKey<EndpointKey>,
                        from: &PresetEndpointDto,
                        to: &PresetEndpointDto|
         -> Result<EdgeKey, String> {
            let at = |e: String| format!("conditions.{label}[{i}]: {e}");
            Ok(EdgeKey {
                from: resolve_node(from).map_err(&at)?,
                to: resolve_node(to).map_err(&at)?,
                kind: key.kind,
            })
        };
        let edge_effects = keyed
            .edge_effects
            .into_iter()
            .zip(&self.passage_effects)
            .enumerate()
            .map(|(i, ((key, effects), entry))| {
                Ok((
                    edge_key("passage_effects", i, key, &entry.from, &entry.to)?,
                    effects,
                ))
            })
            .collect::<Result<_, String>>()?;
        let edge_conditions = keyed
            .edge_conditions
            .into_iter()
            .zip(&self.passages)
            .enumerate()
            .map(|(i, ((key, condition), passage))| {
                Ok((
                    edge_key("passages", i, key, &passage.from, &passage.to)?,
                    condition,
                ))
            })
            .collect::<Result<_, String>>()?;
        Ok(ConditionsSpec {
            variables: keyed.variables,
            node_effects,
            edge_effects,
            edge_conditions,
            next_variable_id: keyed.next_variable_id,
            next_effect_id: keyed.next_effect_id,
        })
    }
}

pub(crate) fn edge_kind(kind: EdgeKindDto) -> EdgeKind {
    match kind {
        EdgeKindDto::Basic => EdgeKind::Basic,
        EdgeKindDto::Teleport => EdgeKind::Teleport,
        EdgeKindDto::VerticalPassage => EdgeKind::VerticalPassage,
        EdgeKindDto::Elevator => EdgeKind::Elevator,
    }
}

pub(crate) fn edge_kind_dto(kind: EdgeKind) -> EdgeKindDto {
    match kind {
        EdgeKind::Basic => EdgeKindDto::Basic,
        EdgeKind::Teleport => EdgeKindDto::Teleport,
        EdgeKind::VerticalPassage => EdgeKindDto::VerticalPassage,
        EdgeKind::Elevator => EdgeKindDto::Elevator,
    }
}

fn cmp_op(op: CmpOpDto) -> CmpOp {
    match op {
        CmpOpDto::Lt => CmpOp::Lt,
        CmpOpDto::Le => CmpOp::Le,
        CmpOpDto::Gt => CmpOp::Gt,
        CmpOpDto::Ge => CmpOp::Ge,
        CmpOpDto::Eq => CmpOp::Eq,
        CmpOpDto::Ne => CmpOp::Ne,
    }
}

fn cmp_op_dto(op: CmpOp) -> CmpOpDto {
    match op {
        CmpOp::Lt => CmpOpDto::Lt,
        CmpOp::Le => CmpOpDto::Le,
        CmpOp::Gt => CmpOpDto::Gt,
        CmpOp::Ge => CmpOpDto::Ge,
        CmpOp::Eq => CmpOpDto::Eq,
        CmpOp::Ne => CmpOpDto::Ne,
    }
}

impl ConditionDto {
    /// The flat form of `condition`: children before their parent, root last — the shape
    /// `to_condition` accepts. Post-order over an explicit stack, so depth is no concern.
    pub fn from_condition(condition: &Condition) -> Self {
        fn children(condition: &Condition) -> &[Condition] {
            match condition {
                Condition::Compare { .. } => &[],
                Condition::All(children) | Condition::Any(children) => children,
                Condition::Not(child) => std::slice::from_ref(child),
            }
        }

        let mut nodes = Vec::new();
        // Indices of finished subtrees waiting for their parent.
        let mut finished: Vec<usize> = Vec::new();
        let mut stack: Vec<(&Condition, usize)> = vec![(condition, 0)];
        while let Some(top) = stack.last_mut() {
            let (current, next_child) = (top.0, top.1);
            let kids = children(current);
            if next_child < kids.len() {
                top.1 += 1;
                stack.push((&kids[next_child], 0));
                continue;
            }
            stack.pop();
            let indices = finished.split_off(finished.len() - kids.len());
            nodes.push(match current {
                Condition::Compare { var, op, value } => ConditionNodeDto::Compare {
                    var: var.0,
                    op: cmp_op_dto(*op),
                    value: *value,
                },
                Condition::All(_) => ConditionNodeDto::All { children: indices },
                Condition::Any(_) => ConditionNodeDto::Any { children: indices },
                Condition::Not(_) => ConditionNodeDto::Not { child: indices[0] },
            });
            finished.push(nodes.len() - 1);
        }
        Self {
            root: nodes.len() - 1,
            nodes,
        }
    }

    /// Validates the flat tree and builds the `Condition`, bottom-up in one pass. Every limit is
    /// checked before the node it concerns is built, so no tree beyond the limits ever exists.
    pub fn to_condition(&self) -> Result<Condition, String> {
        let len = self.nodes.len();
        if len == 0 {
            return Err("condition has no nodes".to_string());
        }
        if len > MAX_CONDITION_NODES {
            return Err(format!(
                "condition has {len} nodes, more than {MAX_CONDITION_NODES}"
            ));
        }
        if self.root != len - 1 {
            return Err(format!(
                "condition root {} is not the last node ({})",
                self.root,
                len - 1
            ));
        }
        let mut parents = vec![0u8; len];
        for (i, node) in self.nodes.iter().enumerate() {
            for &child in children_of(node) {
                if child >= i {
                    return Err(format!(
                        "condition node {i} refers to child {child}, which is not before it"
                    ));
                }
                parents[child] = parents[child].saturating_add(1);
            }
        }
        if let Some(i) = (0..len - 1).find(|&i| parents[i] == 0) {
            return Err(format!("condition node {i} is not a child of any node"));
        }
        if let Some(i) = (0..len - 1).find(|&i| parents[i] > 1) {
            return Err(format!("condition node {i} is a child of several nodes"));
        }

        let mut built: Vec<Option<(Condition, usize)>> = Vec::with_capacity(len);
        for node in &self.nodes {
            let mut take = |child: usize| built[child].take().expect("child checked above");
            let (condition, depth) = match node {
                ConditionNodeDto::Compare { var, op, value } => (
                    Condition::Compare {
                        var: VariableId(*var),
                        op: cmp_op(*op),
                        value: *value,
                    },
                    1,
                ),
                ConditionNodeDto::All { children } | ConditionNodeDto::Any { children } => {
                    let mut depth = 0;
                    let parts: Vec<Condition> = children
                        .iter()
                        .map(|&c| {
                            let (condition, d) = take(c);
                            depth = depth.max(d);
                            condition
                        })
                        .collect();
                    let depth = depth + 1;
                    let condition = if matches!(node, ConditionNodeDto::All { .. }) {
                        Condition::All(parts)
                    } else {
                        Condition::Any(parts)
                    };
                    (condition, depth)
                }
                ConditionNodeDto::Not { child } => {
                    let (inner, depth) = take(*child);
                    (Condition::Not(Box::new(inner)), depth + 1)
                }
            };
            if depth > MAX_CONDITION_DEPTH {
                return Err(format!(
                    "condition is nested deeper than {MAX_CONDITION_DEPTH}"
                ));
            }
            built.push(Some((condition, depth)));
        }
        Ok(built.pop().flatten().expect("root is the last node").0)
    }
}

fn children_of(node: &ConditionNodeDto) -> &[usize] {
    match node {
        ConditionNodeDto::Compare { .. } => &[],
        ConditionNodeDto::All { children } | ConditionNodeDto::Any { children } => children,
        ConditionNodeDto::Not { child } => std::slice::from_ref(child),
    }
}

#[cfg(test)]
#[path = "conditions_dto_tests.rs"]
mod conditions_dto_tests;
