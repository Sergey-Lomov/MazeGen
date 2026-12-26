//! Wire shape of the conditional-passage config (GitHub issue #1156, `Specs/maze-meta.md`) and its
//! conversion to `maze_core::ScenarioSpec` and back.
//!
//! A condition travels as a flat node list instead of a nested tree: `serde_wasm_bindgen` and the
//! TS codegen both stay free of recursive types, and both converters are single iterative passes
//! with no recursion, so a hostile config cannot overflow the stack.
//!
//! The config converts to a `ScenarioSpec<EndpointKey>` (nodes named by their wire point), which
//! is what the editor (`runner::scenario_edit`) works on. `to_spec` maps those keys to `NodeId`
//! for a run.

use crate::config_dto::PresetEndpointDto;
use maze_core::graph::{EdgeKind, Graph};
use maze_core::ids::NodeId;
use maze_core::{
    CmpOp, Condition, ScenarioSpec, EdgeKey, ScenarioEventApply, ScenarioEventId, MazeScenario, ScenarioVar,
    ScenarioVarId, ScenarioEvent,
    scenario::{MAX_CONDITION_DEPTH, MAX_CONDITION_NODES},
};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct ScenarioVarDto {
    pub id: u32,
    pub initial: i32,
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum ScenarioEventApplyDto {
    EveryVisit,
    FirstVisit,
}

/// `delta` is added on entering the node: negative for `-X`, positive for `+X`. `id` is optional on
/// input (a config saved before ids existed has none: they are assigned in input order) and always
/// present on output.
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct ScenarioEventDto {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<u32>,
    pub var: u32,
    pub delta: i32,
    pub apply: ScenarioEventApplyDto,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct NodeEventsDto {
    pub node: PresetEndpointDto,
    pub events: Vec<ScenarioEventDto>,
}

/// The visit events of one directed passage, named by its endpoints and kind like
/// `PassageConditionDto`: taking the passage applies them, before the events of the node it leads
/// to.
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct PassageEventsDto {
    pub from: PresetEndpointDto,
    pub to: PresetEndpointDto,
    pub kind: EdgeKindDto,
    pub events: Vec<ScenarioEventDto>,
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

/// `next_variable_id` / `next_event_id` are the id counters of the editor (see
/// `ScenarioSpec`): optional on input, always present on output.
#[derive(Serialize, Deserialize, Default, Clone, PartialEq, Debug)]
pub struct ScenarioConfigDto {
    #[serde(default)]
    pub variables: Vec<ScenarioVarDto>,
    #[serde(default)]
    pub node_events: Vec<NodeEventsDto>,
    #[serde(default)]
    pub passage_conditions: Vec<PassageConditionDto>,
    #[serde(default)]
    pub passage_events: Vec<PassageEventsDto>,
    #[serde(default)]
    pub next_variable_id: Option<u64>,
    #[serde(default)]
    pub next_event_id: Option<u64>,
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

impl ScenarioConfigDto {
    pub fn is_empty(&self) -> bool {
        self.variables.is_empty()
            && self.node_events.is_empty()
            && self.passage_events.is_empty()
            && self.passage_conditions.is_empty()
    }

    /// Converts to a spec over wire nodes. Entry `i` of `node_events` / `passage_events` /
    /// `passage_conditions` stays entry `i` of the spec (nothing is merged here), so a caller can point at
    /// the entry that failed.
    ///
    /// Events without an `id` get one from the counter, in input order (node events, then passage
    /// events); ids already given are kept and the counter starts past all of them, so an assigned
    /// id never meets a given one. Nothing is validated here beyond what conversion needs:
    /// `ScenarioSpec::validate` is the check.
    pub fn to_key_spec(&self) -> Result<ScenarioSpec<EndpointKey>, String> {
        let variables: Vec<ScenarioVar> = self
            .variables
            .iter()
            .map(|v| ScenarioVar {
                id: ScenarioVarId(v.id),
                initial: v.initial,
            })
            .collect();

        let max_given = self
            .node_events
            .iter()
            .flat_map(|entry| &entry.events)
            .chain(self.passage_events.iter().flat_map(|entry| &entry.events))
            .filter_map(|e| e.id)
            .map(|id| u64::from(id) + 1)
            .max()
            .unwrap_or(0);
        let mut next_event_id = self.next_event_id.unwrap_or(0).max(max_given);
        let mut core_events = |label: &str,
                                i: usize,
                                events: &[ScenarioEventDto]|
         -> Result<Vec<ScenarioEvent>, String> {
            events
                .iter()
                .map(|event| {
                    let id = match event.id {
                        Some(id) => id,
                        None => {
                            let id = u32::try_from(next_event_id).map_err(|_| {
                                format!("scenario.{label}[{i}]: event ids are exhausted")
                            })?;
                            next_event_id += 1;
                            id
                        }
                    };
                    Ok(ScenarioEvent {
                        id: ScenarioEventId(id),
                        var: ScenarioVarId(event.var),
                        delta: event.delta,
                        apply: match event.apply {
                            ScenarioEventApplyDto::EveryVisit => ScenarioEventApply::EveryVisit,
                            ScenarioEventApplyDto::FirstVisit => ScenarioEventApply::FirstVisit,
                        },
                    })
                })
                .collect()
        };

        let mut node_events = Vec::with_capacity(self.node_events.len());
        for (i, entry) in self.node_events.iter().enumerate() {
            let events = core_events("node_events", i, &entry.events)?;
            node_events.push((EndpointKey::from_dto(&entry.node), events));
        }
        let mut edge_events = Vec::with_capacity(self.passage_events.len());
        for (i, entry) in self.passage_events.iter().enumerate() {
            let events = core_events("passage_events", i, &entry.events)?;
            let key = EdgeKey {
                from: EndpointKey::from_dto(&entry.from),
                to: EndpointKey::from_dto(&entry.to),
                kind: edge_kind(entry.kind),
            };
            edge_events.push((key, events));
        }

        let edge_conditions = self
            .passage_conditions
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
                    .map_err(|e| format!("scenario.passage_conditions[{i}]: {e}"))?;
                Ok((key, condition))
            })
            .collect::<Result<_, String>>()?;

        Ok(ScenarioSpec {
            variables,
            node_events,
            edge_events,
            edge_conditions,
            next_variable_id: self.next_variable_id.unwrap_or(0),
            next_event_id,
        })
    }

    /// The wire form of a spec, as it is: entries in storage order, ids and counters always set,
    /// every condition re-encoded. Run `ScenarioSpec::normalize` first for the canonical form.
    pub fn from_spec(spec: &ScenarioSpec<EndpointKey>) -> Self {
        let event_dtos = |events: &[ScenarioEvent]| -> Vec<ScenarioEventDto> {
            events
                .iter()
                .map(|e| ScenarioEventDto {
                    id: Some(e.id.0),
                    var: e.var.0,
                    delta: e.delta,
                    apply: match e.apply {
                        ScenarioEventApply::EveryVisit => ScenarioEventApplyDto::EveryVisit,
                        ScenarioEventApply::FirstVisit => ScenarioEventApplyDto::FirstVisit,
                    },
                })
                .collect()
        };
        Self {
            variables: spec
                .variables
                .iter()
                .map(|v| ScenarioVarDto {
                    id: v.id.0,
                    initial: v.initial,
                })
                .collect(),
            node_events: spec
                .node_events
                .iter()
                .map(|(node, events)| NodeEventsDto {
                    node: node.to_dto(),
                    events: event_dtos(events),
                })
                .collect(),
            passage_events: spec
                .edge_events
                .iter()
                .map(|(key, events)| PassageEventsDto {
                    from: key.from.to_dto(),
                    to: key.to.to_dto(),
                    kind: edge_kind_dto(key.kind),
                    events: event_dtos(events),
                })
                .collect(),
            passage_conditions: spec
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
            next_event_id: Some(spec.next_event_id),
        }
    }

    /// The wire form of what a finished run kept: every variable, event and condition of
    /// `conditions`, nodes named by `endpoint_of` (see `PresetState::node_endpoints`) and the id
    /// counters carried over, so an editor can take over from here. `Err` names a node that has no
    /// endpoint, since leaving it out would silently lose what hangs on it.
    pub fn from_resolved(
        scenario: &MazeScenario,
        graph: &Graph,
        endpoint_of: impl Fn(NodeId) -> Option<PresetEndpointDto>,
    ) -> Result<Self, String> {
        let spec = scenario.to_spec(graph).try_map_nodes(|&node| {
            endpoint_of(node)
                .map(|dto| EndpointKey::from_dto(&dto))
                .ok_or_else(|| format!("scenario: node {node} has no preset endpoint"))
        })?;
        Ok(Self::from_spec(&spec))
    }

    /// Converts to the core input of a run, resolving every endpoint through `resolve_node`.
    pub fn to_spec(
        &self,
        resolve_node: impl Fn(&PresetEndpointDto) -> Result<NodeId, String>,
    ) -> Result<ScenarioSpec, String> {
        let keyed = self.to_key_spec()?;
        let node_events = keyed
            .node_events
            .into_iter()
            .zip(&self.node_events)
            .enumerate()
            .map(|(i, ((_, events), entry))| {
                let node = resolve_node(&entry.node)
                    .map_err(|e| format!("scenario.node_events[{i}]: {e}"))?;
                Ok((node, events))
            })
            .collect::<Result<_, String>>()?;
        let edge_key = |label: &str,
                        i: usize,
                        key: EdgeKey<EndpointKey>,
                        from: &PresetEndpointDto,
                        to: &PresetEndpointDto|
         -> Result<EdgeKey, String> {
            let at = |e: String| format!("scenario.{label}[{i}]: {e}");
            Ok(EdgeKey {
                from: resolve_node(from).map_err(&at)?,
                to: resolve_node(to).map_err(&at)?,
                kind: key.kind,
            })
        };
        let edge_events = keyed
            .edge_events
            .into_iter()
            .zip(&self.passage_events)
            .enumerate()
            .map(|(i, ((key, events), entry))| {
                Ok((
                    edge_key("passage_events", i, key, &entry.from, &entry.to)?,
                    events,
                ))
            })
            .collect::<Result<_, String>>()?;
        let edge_conditions = keyed
            .edge_conditions
            .into_iter()
            .zip(&self.passage_conditions)
            .enumerate()
            .map(|(i, ((key, condition), passage))| {
                Ok((
                    edge_key("passage_conditions", i, key, &passage.from, &passage.to)?,
                    condition,
                ))
            })
            .collect::<Result<_, String>>()?;
        Ok(ScenarioSpec {
            variables: keyed.variables,
            node_events,
            edge_events,
            edge_conditions,
            next_variable_id: keyed.next_variable_id,
            next_event_id: keyed.next_event_id,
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
                        var: ScenarioVarId(*var),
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
#[path = "scenario_dto_tests.rs"]
mod scenario_dto_tests;
