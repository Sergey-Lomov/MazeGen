//! Conditional passages (GitHub issue #1156, `Specs/maze-meta.md`): integer variables, per-node
//! visit events and per-passage conditions on the player's state.
//!
//! Two types carry the data. `ScenarioSpec` is the declarative input (nodes by `NodeId`, passages
//! by `EdgeKey`); `MazeScenario` is its resolved form kept in `MazeMeta`, with passages keyed by
//! `EdgeId`. A condition lives exactly as long as its edge: `MazeScenario::prune_dangling` drops
//! every entry whose node or edge is gone from the graph.

use crate::graph::{EdgeKind, Graph};
use crate::ids::{EdgeId, NodeId};
use crate::space::{MultiLevelField, Tessellation};
use std::collections::btree_map::Entry;
use std::collections::hash_map::DefaultHasher;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt;
use std::hash::{Hash, Hasher};
use std::sync::atomic::{AtomicU64, Ordering};

/// Deepest allowed condition tree (a lone comparison has depth 1).
pub const MAX_CONDITION_DEPTH: usize = 16;
/// Most nodes one condition tree may hold.
pub const MAX_CONDITION_NODES: usize = 256;
pub const MAX_VARIABLES: usize = 64;
/// Most visit events across all nodes of one `ScenarioSpec`.
pub const MAX_EVENTS: usize = 1024;
/// Most passage conditions in one `ScenarioSpec`.
pub const MAX_PASSAGES: usize = 4096;
/// Most condition-tree nodes summed over all passages of one `ScenarioSpec`; keeps a config that
/// travels whole through every stateless edit call from growing without bound.
pub const MAX_TOTAL_CONDITION_NODES: usize = 8192;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct ScenarioVarId(pub u32);

impl fmt::Display for ScenarioVarId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

/// Comparison of a variable against a constant. Separate from `comparison::Comparison`, which is
/// the QC checks' `u32`/`f64` operator and has no `Ne`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum CmpOp {
    Lt,
    Le,
    Gt,
    Ge,
    Eq,
    Ne,
}

impl CmpOp {
    pub fn compare(self, value: i32, threshold: i32) -> bool {
        match self {
            CmpOp::Lt => value < threshold,
            CmpOp::Le => value <= threshold,
            CmpOp::Gt => value > threshold,
            CmpOp::Ge => value >= threshold,
            CmpOp::Eq => value == threshold,
            CmpOp::Ne => value != threshold,
        }
    }
}

/// A condition on the player's variables. An empty `All` is true, an empty `Any` is false.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Condition {
    Compare {
        var: ScenarioVarId,
        op: CmpOp,
        value: i32,
    },
    All(Vec<Condition>),
    Any(Vec<Condition>),
    Not(Box<Condition>),
}

impl Condition {
    /// Checks the depth and size limits and that every variable is known, without recursion — a
    /// tree built by a caller can be arbitrarily deep, so the walk must not overflow the stack.
    /// Returns the node count.
    fn check(&self, known: &dyn Fn(ScenarioVarId) -> bool) -> Result<usize, ScenarioConfigError> {
        let mut stack = vec![(self, 1usize)];
        let mut count = 0usize;
        while let Some((node, depth)) = stack.pop() {
            count += 1;
            if count > MAX_CONDITION_NODES {
                return Err(ScenarioConfigError::ConditionTooLarge);
            }
            if depth > MAX_CONDITION_DEPTH {
                return Err(ScenarioConfigError::ConditionTooDeep);
            }
            match node {
                Condition::Compare { var, .. } => {
                    if !known(*var) {
                        return Err(ScenarioConfigError::UnknownVariable(*var));
                    }
                }
                Condition::All(children) | Condition::Any(children) => {
                    stack.extend(children.iter().map(|c| (c, depth + 1)));
                }
                Condition::Not(child) => stack.push((child, depth + 1)),
            }
        }
        Ok(count)
    }

    /// Whether `var` occurs anywhere in the tree. Iterative, like `check`.
    pub fn mentions(&self, var: ScenarioVarId) -> bool {
        let mut stack = vec![self];
        while let Some(node) = stack.pop() {
            match node {
                Condition::Compare { var: v, .. } => {
                    if *v == var {
                        return true;
                    }
                }
                Condition::All(children) | Condition::Any(children) => stack.extend(children),
                Condition::Not(child) => stack.push(child),
            }
        }
        false
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScenarioEventApply {
    EveryVisit,
    FirstVisit,
}

/// Identity of one visit event inside a `ScenarioSpec`. Issued by the spec, stable while the
/// event lives, never an index: removing another event does not renumber it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct ScenarioEventId(pub u32);

impl fmt::Display for ScenarioEventId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

/// What entering a node does to one variable: `delta` is added (`+X` / `-X` by its sign).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScenarioEvent {
    pub id: ScenarioEventId,
    pub var: ScenarioVarId,
    pub delta: i32,
    pub apply: ScenarioEventApply,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScenarioVar {
    pub id: ScenarioVarId,
    pub initial: i32,
}

/// Identity of a directed passage as an input names it: its endpoints and kind. The same triple
/// `Graph::add_edge` deduplicates by, so a live edge has exactly one key. `N` names a node, see
/// `ScenarioSpec`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct EdgeKey<N = NodeId> {
    pub from: N,
    pub to: N,
    pub kind: EdgeKind,
}

impl<N: PartialEq> EdgeKey<N> {
    /// Whether both keys name the same passage: the same pair of nodes and kind, in either
    /// direction. A two-way passage is two edges but one passage, so a key of either direction
    /// finds the events and the restriction of the other.
    pub fn same_passage(&self, other: &Self) -> bool {
        self.kind == other.kind
            && ((self.from == other.from && self.to == other.to)
                || (self.from == other.to && self.to == other.from))
    }
}

/// Identity of a passage inside the resolved model: the unordered pair of its nodes and its kind.
/// Nothing in it names a direction or an edge, so a two-way passage is one passage whichever of
/// its two edges is asked about, and a passage keeps its identity when an edge of it is added,
/// removed or turned around. `low` is the smaller `NodeId`, only so that both directions build
/// the same key.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
struct PassageKey {
    low: NodeId,
    high: NodeId,
    kind: EdgeKind,
}

impl PassageKey {
    fn of(from: NodeId, to: NodeId, kind: EdgeKind) -> Self {
        Self {
            low: from.min(to),
            high: from.max(to),
            kind,
        }
    }

    /// The passage `edge` belongs to; `None` for an edge `graph` does not have.
    fn of_edge(graph: &Graph, edge: EdgeId) -> Option<Self> {
        graph.edge(edge).map(|e| Self::of(e.from, e.to, e.kind))
    }

    /// Whether `graph` has an edge of this passage, in either direction.
    fn exists_in(&self, graph: &Graph) -> bool {
        self.edge_key_in(graph).is_some()
    }

    /// The key of an edge of this passage that `graph` has, `low` to `high` first; `None` when
    /// it has none.
    fn edge_key_in(&self, graph: &Graph) -> Option<EdgeKey> {
        [(self.low, self.high), (self.high, self.low)]
            .into_iter()
            .find(|(from, to)| graph.edge_between_kind(*from, *to, &self.kind).is_some())
            .map(|(from, to)| EdgeKey {
                from,
                to,
                kind: self.kind,
            })
    }
}

/// An `EdgeKey` that compares and hashes by passage (`same_passage`), for maps keyed by passage.
#[derive(Clone)]
struct PassageId<N>(EdgeKey<N>);

impl<N: PartialEq> PartialEq for PassageId<N> {
    fn eq(&self, other: &Self) -> bool {
        self.0.same_passage(&other.0)
    }
}

impl<N: PartialEq> Eq for PassageId<N> {}

impl<N: Hash> Hash for PassageId<N> {
    fn hash<H: Hasher>(&self, state: &mut H) {
        let end = |node: &N| {
            let mut hasher = DefaultHasher::new();
            node.hash(&mut hasher);
            hasher.finish()
        };
        let (a, b) = (end(&self.0.from), end(&self.0.to));
        self.0.kind.hash(state);
        // Order-free, so both directions hash alike.
        a.min(b).hash(state);
        a.max(b).hash(state);
    }
}

/// Declarative form of the conditions of one maze: the input of `MazeScenario::resolve` and the
/// editable document of `scenario_edit`. `N` names a node: `NodeId` for `resolve`, a wire point
/// for an editor that has no field.
///
/// Events hang on nodes (applied on entering the node) and on passages (applied on taking the
/// passage, before the target node's own); both kinds share one `ScenarioEventId` space.
///
/// Storage order is a contract: `node_events` and `edge_events` list their nodes / passages by
/// first appearance (one entry per key, never empty, events of a key in application order),
/// `edge_conditions` by insertion. The
/// counters hand out `ScenarioVarId`/`ScenarioEventId` values and only ever grow, so an id given out once is
/// not given out again by the same document.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScenarioSpec<N = NodeId> {
    pub variables: Vec<ScenarioVar>,
    pub node_events: Vec<(N, Vec<ScenarioEvent>)>,
    pub edge_events: Vec<(EdgeKey<N>, Vec<ScenarioEvent>)>,
    pub edge_conditions: Vec<(EdgeKey<N>, Condition)>,
    pub next_variable_id: u64,
    pub next_event_id: u64,
}

impl<N> Default for ScenarioSpec<N> {
    fn default() -> Self {
        Self {
            variables: Vec::new(),
            node_events: Vec::new(),
            edge_events: Vec::new(),
            edge_conditions: Vec::new(),
            next_variable_id: 0,
            next_event_id: 0,
        }
    }
}

impl<N> ScenarioSpec<N> {
    /// The same document with every node reference replaced by `f(node)`, in the same order; the
    /// first `Err` stops it. Turns a spec over `NodeId`s into one over wire points and back.
    pub fn try_map_nodes<M, E>(
        &self,
        mut f: impl FnMut(&N) -> Result<M, E>,
    ) -> Result<ScenarioSpec<M>, E> {
        fn key<N, M, E>(
            f: &mut impl FnMut(&N) -> Result<M, E>,
            key: &EdgeKey<N>,
        ) -> Result<EdgeKey<M>, E> {
            Ok(EdgeKey {
                from: f(&key.from)?,
                to: f(&key.to)?,
                kind: key.kind,
            })
        }
        let mut node_events = Vec::with_capacity(self.node_events.len());
        for (node, events) in &self.node_events {
            node_events.push((f(node)?, events.clone()));
        }
        let mut edge_events = Vec::with_capacity(self.edge_events.len());
        for (edge, events) in &self.edge_events {
            edge_events.push((key(&mut f, edge)?, events.clone()));
        }
        let mut edge_conditions = Vec::with_capacity(self.edge_conditions.len());
        for (edge, condition) in &self.edge_conditions {
            edge_conditions.push((key(&mut f, edge)?, condition.clone()));
        }
        Ok(ScenarioSpec {
            variables: self.variables.clone(),
            node_events,
            edge_events,
            edge_conditions,
            next_variable_id: self.next_variable_id,
            next_event_id: self.next_event_id,
        })
    }
}

impl<N: Clone + Eq + Hash> ScenarioSpec<N> {
    /// Everything that can be checked without a graph: limits, repeated ids and keys, undeclared
    /// variables, condition depth and size (each condition and the sum over all of them). Every
    /// way into `resolve` and every edit runs it, so a hand-built spec cannot skip a rule the wire
    /// layer enforces.
    pub fn validate(&self) -> Result<(), ScenarioConfigError> {
        if self.variables.len() > MAX_VARIABLES {
            return Err(ScenarioConfigError::TooManyVariables);
        }
        let mut seen_vars = HashSet::new();
        for variable in &self.variables {
            if !seen_vars.insert(variable.id) {
                return Err(ScenarioConfigError::DuplicateVariable(variable.id));
            }
        }
        let known = |v: ScenarioVarId| seen_vars.contains(&v);

        let event_total: usize = self.all_events().count();
        if event_total > MAX_EVENTS {
            return Err(ScenarioConfigError::TooManyEvents);
        }
        let mut seen_events = HashSet::new();
        for event in self.all_events() {
            if !known(event.var) {
                return Err(ScenarioConfigError::UnknownVariable(event.var));
            }
            if !seen_events.insert(event.id) {
                return Err(ScenarioConfigError::DuplicateEvent(event.id));
            }
        }

        if self.edge_conditions.len() > MAX_PASSAGES || self.edge_events.len() > MAX_PASSAGES {
            return Err(ScenarioConfigError::TooManyPassages);
        }
        let mut seen_keys = HashSet::new();
        let mut total_nodes = 0usize;
        for (key, condition) in &self.edge_conditions {
            if !seen_keys.insert(key) {
                return Err(ScenarioConfigError::DuplicatePassage);
            }
            total_nodes += condition.check(&known)?;
            if total_nodes > MAX_TOTAL_CONDITION_NODES {
                return Err(ScenarioConfigError::TooManyConditionNodes);
            }
        }
        Ok(())
    }

    /// Every visit event, node events first.
    fn all_events(&self) -> impl Iterator<Item = &ScenarioEvent> {
        let on_nodes = self.node_events.iter().flat_map(|(_, e)| e);
        let on_passages = self.edge_events.iter().flat_map(|(_, e)| e);
        on_nodes.chain(on_passages)
    }

    /// Brings a loaded spec to the storage contract: one `node_events` / `edge_events` entry per
    /// key in order of first appearance, no empty entries, and counters past every id in use (a
    /// counter only ever catches up, never goes back). Edits run it first; wire input goes through
    /// it too.
    pub fn normalize(&mut self) {
        self.node_events = merge_entries(std::mem::take(&mut self.node_events), Clone::clone);
        self.edge_events = merge_entries(std::mem::take(&mut self.edge_events), |key| {
            PassageId(key.clone())
        });

        let next_var = self
            .variables
            .iter()
            .map(|v| u64::from(v.id.0) + 1)
            .max()
            .unwrap_or(0);
        self.next_variable_id = self.next_variable_id.max(next_var);
        let next_event = self
            .all_events()
            .map(|e| u64::from(e.id.0) + 1)
            .max()
            .unwrap_or(0);
        self.next_event_id = self.next_event_id.max(next_event);
    }

    /// Runs `op` on a normalized copy, validates the result and swaps it in. On any error `self`
    /// is untouched, so every edit is all or nothing.
    fn transact<R>(
        &mut self,
        op: impl FnOnce(&mut Self) -> Result<R, ScenarioEditError>,
    ) -> Result<R, ScenarioEditError> {
        let mut work = self.clone();
        work.normalize();
        let out = op(&mut work)?;
        work.validate()?;
        *self = work;
        Ok(out)
    }

    /// Removes every event, on nodes and on passages, that `matches` selects, drops entries that
    /// end up empty, and returns the removed ids in storage order.
    fn remove_events_where(&mut self, matches: impl Fn(&ScenarioEvent) -> bool) -> Vec<ScenarioEventId> {
        let mut removed = Vec::new();
        let mut strip = |events: &mut Vec<ScenarioEvent>| {
            events.retain(|e| {
                let hit = matches(e);
                if hit {
                    removed.push(e.id);
                }
                !hit
            });
        };
        for (_, events) in &mut self.node_events {
            strip(events);
        }
        for (_, events) in &mut self.edge_events {
            strip(events);
        }
        self.node_events.retain(|(_, events)| !events.is_empty());
        self.edge_events.retain(|(_, events)| !events.is_empty());
        removed
    }

    pub fn add_variable(&mut self, initial: i32) -> Result<ScenarioVarId, ScenarioEditError> {
        self.transact(|s| {
            let id = ScenarioVarId(issue_id(&mut s.next_variable_id)?);
            s.variables.push(ScenarioVar { id, initial });
            Ok(id)
        })
    }

    pub fn set_variable_initial(
        &mut self,
        id: ScenarioVarId,
        initial: i32,
    ) -> Result<(), ScenarioEditError> {
        self.transact(|s| {
            let variable = s
                .variables
                .iter_mut()
                .find(|v| v.id == id)
                .ok_or(ScenarioConfigError::UnknownVariable(id))?;
            variable.initial = initial;
            Ok(())
        })
    }

    /// Removes the variable together with every event that changes it and every passage condition
    /// that mentions it anywhere in its tree (the whole condition goes). A passage that loses its
    /// condition is unconditioned afterwards, not closed.
    pub fn remove_variable(
        &mut self,
        id: ScenarioVarId,
    ) -> Result<RemovedByCascade<N>, ScenarioEditError> {
        self.transact(|s| {
            let position = s
                .variables
                .iter()
                .position(|v| v.id == id)
                .ok_or(ScenarioConfigError::UnknownVariable(id))?;
            s.variables.remove(position);
            let events = s.remove_events_where(|e| e.var == id);
            let mut passages = Vec::new();
            s.edge_conditions.retain(|(key, condition)| {
                let hit = condition.mentions(id);
                if hit {
                    passages.push(key.clone());
                }
                !hit
            });
            Ok(RemovedByCascade { events, passages })
        })
    }

    /// Appends an event to the end of `node`'s list (application order).
    pub fn add_event(
        &mut self,
        node: N,
        var: ScenarioVarId,
        delta: i32,
        apply: ScenarioEventApply,
    ) -> Result<ScenarioEventId, ScenarioEditError> {
        self.transact(|s| {
            let id = ScenarioEventId(issue_id(&mut s.next_event_id)?);
            let event = ScenarioEvent {
                id,
                var,
                delta,
                apply,
            };
            match s.node_events.iter_mut().find(|(n, _)| *n == node) {
                Some((_, events)) => events.push(event),
                None => s.node_events.push((node, vec![event])),
            }
            Ok(id)
        })
    }

    /// Appends an event to the end of `passage`'s list: it applies when the passage is taken,
    /// before the events of the node it leads to.
    pub fn add_passage_event(
        &mut self,
        passage: EdgeKey<N>,
        var: ScenarioVarId,
        delta: i32,
        apply: ScenarioEventApply,
    ) -> Result<ScenarioEventId, ScenarioEditError> {
        self.transact(|s| {
            let id = ScenarioEventId(issue_id(&mut s.next_event_id)?);
            let event = ScenarioEvent {
                id,
                var,
                delta,
                apply,
            };
            match s
                .edge_events
                .iter_mut()
                .find(|(k, _)| k.same_passage(&passage))
            {
                Some((_, events)) => events.push(event),
                None => s.edge_events.push((passage, vec![event])),
            }
            Ok(id)
        })
    }

    /// Changes `delta` and `apply` in place (of a node event or a passage event alike): the id,
    /// the owner, the variable and the position in the owner's list stay. Changing the variable or
    /// the owner is a remove plus an add.
    pub fn update_event(
        &mut self,
        id: ScenarioEventId,
        delta: i32,
        apply: ScenarioEventApply,
    ) -> Result<(), ScenarioEditError> {
        self.transact(|s| {
            let on_nodes = s.node_events.iter_mut().flat_map(|(_, e)| e.iter_mut());
            let on_passages = s.edge_events.iter_mut().flat_map(|(_, e)| e.iter_mut());
            let event = on_nodes
                .chain(on_passages)
                .find(|e| e.id == id)
                .ok_or(ScenarioEditError::UnknownEvent(id))?;
            event.delta = delta;
            event.apply = apply;
            Ok(())
        })
    }

    pub fn remove_event(&mut self, id: ScenarioEventId) -> Result<(), ScenarioEditError> {
        self.transact(|s| {
            if s.remove_events_where(|e| e.id == id).is_empty() {
                return Err(ScenarioEditError::UnknownEvent(id));
            }
            Ok(())
        })
    }

    /// Puts `condition` on the passage `key`, replacing the one it has (in place, so the order of
    /// passages is kept).
    pub fn set_passage_condition(
        &mut self,
        key: EdgeKey<N>,
        condition: Condition,
    ) -> Result<(), ScenarioEditError> {
        self.transact(|s| {
            match s
                .edge_conditions
                .iter_mut()
                .find(|(k, _)| k.same_passage(&key))
            {
                Some((_, existing)) => *existing = condition,
                None => s.edge_conditions.push((key, condition)),
            }
            Ok(())
        })
    }

    pub fn remove_passage_condition(
        &mut self,
        key: &EdgeKey<N>,
    ) -> Result<(), ScenarioEditError> {
        self.transact(|s| {
            let position = s
                .edge_conditions
                .iter()
                .position(|(k, _)| k.same_passage(key))
                .ok_or(ScenarioEditError::UnknownPassage)?;
            s.edge_conditions.remove(position);
            Ok(())
        })
    }
}

/// Merges the entries of one key into the first one, drops empty entries, keeps first-appearance
/// order.
fn merge_entries<K, Q: Eq + Hash>(
    entries: Vec<(K, Vec<ScenarioEvent>)>,
    identity: impl Fn(&K) -> Q,
) -> Vec<(K, Vec<ScenarioEvent>)> {
    let mut merged: Vec<(K, Vec<ScenarioEvent>)> = Vec::new();
    let mut slot_of: HashMap<Q, usize> = HashMap::new();
    for (key, events) in entries {
        if events.is_empty() {
            continue;
        }
        let id = identity(&key);
        match slot_of.get(&id) {
            Some(&slot) => merged[slot].1.extend(events),
            None => {
                slot_of.insert(id, merged.len());
                merged.push((key, events));
            }
        }
    }
    merged
}

/// Hands out the next id of a counter. The counter is wider than the id so that `u32::MAX` being
/// issued leaves a representable "exhausted" state instead of overflowing.
fn issue_id(counter: &mut u64) -> Result<u32, ScenarioEditError> {
    let id = u32::try_from(*counter).map_err(|_| ScenarioEditError::IdsExhausted)?;
    *counter += 1;
    Ok(id)
}

/// What `ScenarioSpec::remove_variable` took along with the variable.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemovedByCascade<N = NodeId> {
    pub events: Vec<ScenarioEventId>,
    pub passages: Vec<EdgeKey<N>>,
}

/// Why an edit of a `ScenarioSpec` was refused; the spec is unchanged in every case.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ScenarioEditError {
    /// The edit would leave a spec that `validate` rejects (limit, repeat, undeclared variable,
    /// over-deep or over-large condition), or names a variable that is not declared.
    Invalid(ScenarioConfigError),
    UnknownEvent(ScenarioEventId),
    UnknownPassage,
    /// The counter handed out every `u32` id.
    IdsExhausted,
}

impl From<ScenarioConfigError> for ScenarioEditError {
    fn from(error: ScenarioConfigError) -> Self {
        Self::Invalid(error)
    }
}

impl fmt::Display for ScenarioEditError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Invalid(error) => error.fmt(f),
            Self::UnknownEvent(id) => write!(f, "event {id} does not exist"),
            Self::UnknownPassage => write!(f, "that passage has no condition"),
            Self::IdsExhausted => write!(f, "every id of this kind is in use"),
        }
    }
}

impl std::error::Error for ScenarioEditError {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ScenarioConfigError {
    TooManyVariables,
    TooManyEvents,
    TooManyPassages,
    TooManyConditionNodes,
    DuplicateVariable(ScenarioVarId),
    DuplicateEvent(ScenarioEventId),
    /// Two conditions on one directed passage (same endpoints and kind).
    DuplicatePassage,
    UnknownVariable(ScenarioVarId),
    ConditionTooDeep,
    ConditionTooLarge,
    UnknownNode(NodeId),
    MissingEdge(EdgeKey),
}

impl fmt::Display for ScenarioConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::TooManyVariables => write!(f, "more than {MAX_VARIABLES} variables"),
            Self::TooManyEvents => write!(f, "more than {MAX_EVENTS} scenario events"),
            Self::TooManyPassages => write!(f, "more than {MAX_PASSAGES} passage conditions"),
            Self::TooManyConditionNodes => write!(
                f,
                "passage conditions hold more than {MAX_TOTAL_CONDITION_NODES} nodes in total"
            ),
            Self::DuplicateVariable(v) => write!(f, "variable {v} is declared twice"),
            Self::DuplicateEvent(e) => write!(f, "event {e} is declared twice"),
            Self::DuplicatePassage => write!(f, "two conditions on one passage"),
            Self::UnknownVariable(v) => write!(f, "variable {v} is not declared"),
            Self::ConditionTooDeep => {
                write!(f, "condition nested deeper than {MAX_CONDITION_DEPTH}")
            }
            Self::ConditionTooLarge => {
                write!(f, "condition has more than {MAX_CONDITION_NODES} nodes")
            }
            Self::UnknownNode(n) => write!(f, "node {n} is not in the field"),
            Self::MissingEdge(k) => write!(
                f,
                "no passage {} -> {} ({:?}) to put a condition on",
                k.from, k.to, k.kind
            ),
        }
    }
}

impl std::error::Error for ScenarioConfigError {}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScenarioError {
    UnknownVariable(ScenarioVarId),
    /// A visit event would leave `i32`; the state is left unchanged.
    Overflow(ScenarioVarId),
    /// The state was made for another `MazeScenario` (or another version of this one).
    StaleState,
}

impl fmt::Display for ScenarioError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnknownVariable(v) => write!(f, "variable {v} is not declared"),
            Self::Overflow(v) => write!(f, "variable {v} overflowed"),
            Self::StaleState => write!(f, "player state belongs to another scenario version"),
        }
    }
}

impl std::error::Error for ScenarioError {}

/// Source of `ScenarioVersion` values. Only tells models apart, so the values never reach any
/// output.
static NEXT_VERSION: AtomicU64 = AtomicU64::new(1);

/// Identity of one state of a `MazeScenario`: fresh when the model is built, replaced whenever
/// it changes, kept by `Clone`. A `PlayerState` made for another value is rejected, so two copies
/// changed independently never accept each other's states.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ScenarioVersion(u64);

impl ScenarioVersion {
    /// The version of every model that holds nothing.
    pub const EMPTY: Self = Self(0);

    fn fresh() -> Self {
        Self(NEXT_VERSION.fetch_add(1, Ordering::Relaxed))
    }
}

impl Default for ScenarioVersion {
    fn default() -> Self {
        Self::EMPTY
    }
}

/// The conditions of one maze, resolved against its graph. Built only by `resolve`. Equality
/// includes `version`, so two separate `resolve` calls on one spec are not equal.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MazeScenario {
    /// Ascending by id; a variable's position here is its index in `PlayerState::values`.
    variables: Vec<ScenarioVar>,
    var_index: HashMap<ScenarioVarId, usize>,
    node_events: BTreeMap<NodeId, Vec<ScenarioEvent>>,
    edge_events: BTreeMap<PassageKey, Vec<ScenarioEvent>>,
    edge_conditions: BTreeMap<PassageKey, Condition>,
    /// Nodes with at least one `FirstVisit` event, ascending; the position is the node's bit in
    /// `PlayerState::fired`.
    first_visit_slots: Vec<NodeId>,
    /// Passages with at least one `FirstVisit` event, ascending; the bit of entry `i` in
    /// `PlayerState::fired` is `first_visit_slots.len() + i`.
    first_visit_edge_slots: Vec<PassageKey>,
    /// Id counters of the spec this was resolved from, caught up with the ids in use: what an
    /// editor needs to carry on from this state without reusing an id (`to_spec`).
    next_variable_id: u64,
    next_event_id: u64,
    version: ScenarioVersion,
}

impl MazeScenario {
    /// Validates `spec` and binds it to `graph`/`field`. Fails on anything that cannot be kept
    /// faithfully: an undeclared variable, a repeated key, an over-limit condition, a node outside
    /// the field, or a passage that does not exist in `graph`.
    pub fn resolve<T: Tessellation>(
        spec: &ScenarioSpec,
        graph: &Graph,
        field: &MultiLevelField<T>,
    ) -> Result<Self, ScenarioConfigError> {
        spec.validate()?;
        let mut variables = spec.variables.clone();
        variables.sort_by_key(|v| v.id);
        let var_index: HashMap<ScenarioVarId, usize> = variables
            .iter()
            .enumerate()
            .map(|(i, v)| (v.id, i))
            .collect();

        let mut node_events: BTreeMap<NodeId, Vec<ScenarioEvent>> = BTreeMap::new();
        for (node, events) in &spec.node_events {
            if field.cell_of(*node).is_none() {
                return Err(ScenarioConfigError::UnknownNode(*node));
            }
            if !events.is_empty() {
                node_events
                    .entry(*node)
                    .or_default()
                    .extend(events.iter().copied());
            }
        }

        // The passage a key names: it exists when the graph has an edge of its kind between the
        // nodes in either direction, so a key survives its passage being turned around.
        let edge_of = |key: &EdgeKey| -> Result<PassageKey, ScenarioConfigError> {
            for node in [key.from, key.to] {
                if field.cell_of(node).is_none() {
                    return Err(ScenarioConfigError::UnknownNode(node));
                }
            }
            let passage = PassageKey::of(key.from, key.to, key.kind);
            if passage.exists_in(graph) {
                Ok(passage)
            } else {
                Err(ScenarioConfigError::MissingEdge(*key))
            }
        };

        let mut edge_events: BTreeMap<PassageKey, Vec<ScenarioEvent>> = BTreeMap::new();
        for (key, events) in &spec.edge_events {
            let passage = edge_of(key)?;
            if !events.is_empty() {
                edge_events
                    .entry(passage)
                    .or_default()
                    .extend(events.iter().copied());
            }
        }

        let mut edge_conditions: BTreeMap<PassageKey, Condition> = BTreeMap::new();
        for (key, condition) in &spec.edge_conditions {
            // Both directions of a two-way passage named: every restriction is required.
            match edge_conditions.entry(edge_of(key)?) {
                Entry::Occupied(mut slot) => {
                    let both = vec![slot.get().clone(), condition.clone()];
                    slot.insert(Condition::All(both));
                }
                Entry::Vacant(slot) => {
                    slot.insert(condition.clone());
                }
            }
        }

        let first_visit_slots = first_visit_slots_of(&node_events);
        let first_visit_edge_slots = first_visit_slots_of(&edge_events);
        let next_variable_id = spec.next_variable_id.max(
            variables
                .iter()
                .map(|v| u64::from(v.id.0) + 1)
                .max()
                .unwrap_or(0),
        );
        let next_event_id = spec.next_event_id.max(
            spec.all_events()
                .map(|e| u64::from(e.id.0) + 1)
                .max()
                .unwrap_or(0),
        );
        let holds_nothing = variables.is_empty()
            && node_events.is_empty()
            && edge_events.is_empty()
            && edge_conditions.is_empty();
        Ok(Self {
            variables,
            var_index,
            node_events,
            edge_events,
            edge_conditions,
            first_visit_slots,
            first_visit_edge_slots,
            next_variable_id,
            next_event_id,
            version: if holds_nothing {
                ScenarioVersion::EMPTY
            } else {
                ScenarioVersion::fresh()
            },
        })
    }

    pub fn version(&self) -> ScenarioVersion {
        self.version
    }

    /// What is left, as a declarative spec over `graph`: variables by id, events by node and by
    /// passage, conditions by passage (ascending node / edge id), and the id counters. A passage
    /// that `graph` no longer has is skipped, which cannot happen right after `prune_dangling`.
    /// Feeding the result to `resolve` on the same graph gives an equal model, version aside.
    pub fn to_spec(&self, graph: &Graph) -> ScenarioSpec {
        let key_of = |passage: &PassageKey| passage.edge_key_in(graph);
        ScenarioSpec {
            variables: self.variables.clone(),
            node_events: self
                .node_events
                .iter()
                .map(|(node, events)| (*node, events.clone()))
                .collect(),
            edge_events: self
                .edge_events
                .iter()
                .filter_map(|(passage, events)| Some((key_of(passage)?, events.clone())))
                .collect(),
            edge_conditions: self
                .edge_conditions
                .iter()
                .filter_map(|(passage, condition)| Some((key_of(passage)?, condition.clone())))
                .collect(),
            next_variable_id: self.next_variable_id,
            next_event_id: self.next_event_id,
        }
    }

    pub fn variables(&self) -> &[ScenarioVar] {
        &self.variables
    }

    /// Visit events of `node`, in application order; empty for a node without any.
    pub fn node_events(&self, node: NodeId) -> &[ScenarioEvent] {
        self.node_events.get(&node).map_or(&[], Vec::as_slice)
    }

    /// Visit events of the passage `edge` belongs to, in application order; empty for a passage
    /// without any. Either edge of a two-way passage gives the events of the passage.
    pub fn edge_events(&self, graph: &Graph, edge: EdgeId) -> &[ScenarioEvent] {
        PassageKey::of_edge(graph, edge)
            .and_then(|passage| self.edge_events.get(&passage))
            .map_or(&[], Vec::as_slice)
    }

    /// The condition on the passage `edge` belongs to, if it has one. Either edge of a two-way
    /// passage gives the condition of the passage.
    pub fn edge_condition(&self, graph: &Graph, edge: EdgeId) -> Option<&Condition> {
        let passage = PassageKey::of_edge(graph, edge)?;
        self.edge_conditions.get(&passage)
    }

    /// Whether any node or passage is referenced (declared variables alone do not count).
    pub fn has_references(&self) -> bool {
        !self.node_events.is_empty()
            || !self.edge_events.is_empty()
            || !self.edge_conditions.is_empty()
    }

    fn index_of(&self, var: ScenarioVarId) -> Result<usize, ScenarioError> {
        self.var_index
            .get(&var)
            .copied()
            .ok_or(ScenarioError::UnknownVariable(var))
    }

    /// Drops every event of a node that is no longer in `graph` and every event and condition of
    /// a passage that has no edge left in either direction, returning how many entries went. A
    /// passage that lost one of its two edges keeps what it held. A passage that lost every edge
    /// takes it with it for good: one added between the same nodes later starts empty, provided
    /// this ran in between. Replaces `version` when anything was dropped.
    pub fn prune_dangling(&mut self, graph: &Graph) -> usize {
        if !self.has_references() {
            return 0;
        }
        let nodes_before = self.node_events.len();
        self.node_events
            .retain(|node, _| graph.contains_node(*node));
        let edges_before = self.edge_conditions.len();
        self.edge_conditions
            .retain(|passage, _| passage.exists_in(graph));
        let edge_events_before = self.edge_events.len();
        self.edge_events
            .retain(|passage, _| passage.exists_in(graph));
        let dropped = (nodes_before - self.node_events.len())
            + (edges_before - self.edge_conditions.len())
            + (edge_events_before - self.edge_events.len());
        if dropped > 0 {
            self.first_visit_slots = first_visit_slots_of(&self.node_events);
            self.first_visit_edge_slots = first_visit_slots_of(&self.edge_events);
            self.version = ScenarioVersion::fresh();
        }
        dropped
    }
}

/// The owners (nodes or passages) with at least one `FirstVisit` event, ascending.
fn first_visit_slots_of<K: Copy>(events_by_owner: &BTreeMap<K, Vec<ScenarioEvent>>) -> Vec<K> {
    events_by_owner
        .iter()
        .filter(|(_, events)| events.iter().any(|e| e.apply == ScenarioEventApply::FirstVisit))
        .map(|(owner, _)| *owner)
        .collect()
}

/// One player's variables and which one-time events already fired. Compact and hashable, so a
/// solver can keep it in a visited set.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct PlayerState {
    values: Vec<i32>,
    /// One bit per `MazeScenario::first_visit_slots` entry, then one per
    /// `first_visit_edge_slots` entry.
    fired: Vec<u64>,
    version: ScenarioVersion,
}

impl PlayerState {
    /// The state at the start of the run: initial values, then `start` entered like any node, so
    /// its events apply.
    pub fn start(scenario: &MazeScenario, start: NodeId) -> Result<Self, ScenarioError> {
        let mut state = Self {
            values: scenario.variables.iter().map(|v| v.initial).collect(),
            fired: vec![
                0;
                (scenario.first_visit_slots.len()
                    + scenario.first_visit_edge_slots.len())
                .div_ceil(64)
            ],
            version: scenario.version,
        };
        state.enter(scenario, start)?;
        Ok(state)
    }

    pub fn values(&self) -> &[i32] {
        &self.values
    }

    pub fn value(
        &self,
        scenario: &MazeScenario,
        var: ScenarioVarId,
    ) -> Result<i32, ScenarioError> {
        self.check_version(scenario)?;
        Ok(self.values[scenario.index_of(var)?])
    }

    /// Enters `node`: applies its events in order, skipping the one-time ones that already fired.
    /// All or nothing — on `Overflow` neither the values nor the fired bits change.
    pub fn enter(
        &mut self,
        scenario: &MazeScenario,
        node: NodeId,
    ) -> Result<(), ScenarioError> {
        self.step(scenario, None, node)
    }

    /// Takes the passage `edge` into `target`: the passage's events apply first, then those of
    /// `target`, as one step. Either edge of a two-way passage is the same passage, with the same
    /// events and the same one-time bit. All or nothing, like `enter`. Neither the passage's
    /// condition (see `condition_satisfied`) nor whether `edge` leads to `target` is looked at.
    /// An `edge` that `graph` does not have carries no events.
    pub fn traverse(
        &mut self,
        scenario: &MazeScenario,
        graph: &Graph,
        edge: EdgeId,
        target: NodeId,
    ) -> Result<(), ScenarioError> {
        self.step(scenario, PassageKey::of_edge(graph, edge), target)
    }

    fn step(
        &mut self,
        scenario: &MazeScenario,
        passage: Option<PassageKey>,
        node: NodeId,
    ) -> Result<(), ScenarioError> {
        self.check_version(scenario)?;
        let on_edge = passage.and_then(|passage| {
            let events = scenario.edge_events.get(&passage)?;
            let slot = scenario
                .first_visit_edge_slots
                .binary_search(&passage)
                .ok()
                .map(|i| scenario.first_visit_slots.len() + i);
            Some((events.as_slice(), slot))
        });
        let on_node = scenario.node_events.get(&node).map(|events| {
            let slot = scenario.first_visit_slots.binary_search(&node).ok();
            (events.as_slice(), slot)
        });
        if on_edge.is_none() && on_node.is_none() {
            return Ok(());
        }
        let mut values = self.values.clone();
        let mut fired = self.fired.clone();
        for (events, slot) in [on_edge, on_node].into_iter().flatten() {
            let already_fired = slot.is_some_and(|s| fired[s / 64] & (1 << (s % 64)) != 0);
            let mut applied = false;
            for event in events
                .iter()
                .filter(|e| !(already_fired && e.apply == ScenarioEventApply::FirstVisit))
            {
                let index = scenario.index_of(event.var)?;
                values[index] = values[index]
                    .checked_add(event.delta)
                    .ok_or(ScenarioError::Overflow(event.var))?;
                applied = true;
            }
            if let Some(slot) = slot.filter(|_| applied) {
                fired[slot / 64] |= 1 << (slot % 64);
            }
        }
        self.values = values;
        self.fired = fired;
        Ok(())
    }

    /// Whether `condition` holds for this state. Recursive: `condition` must respect
    /// `MAX_CONDITION_DEPTH`, as every condition kept by `MazeScenario::resolve` does.
    pub fn eval(
        &self,
        scenario: &MazeScenario,
        condition: &Condition,
    ) -> Result<bool, ScenarioError> {
        self.check_version(scenario)?;
        self.eval_inner(scenario, condition)
    }

    /// Whether the condition on passage `edge` holds. Checks the condition only: a passage with
    /// none is satisfied, and whether `edge` exists in the graph is not looked at.
    pub fn condition_satisfied(
        &self,
        scenario: &MazeScenario,
        graph: &Graph,
        edge: EdgeId,
    ) -> Result<bool, ScenarioError> {
        self.check_version(scenario)?;
        match scenario.edge_condition(graph, edge) {
            Some(condition) => self.eval_inner(scenario, condition),
            None => Ok(true),
        }
    }

    fn check_version(&self, scenario: &MazeScenario) -> Result<(), ScenarioError> {
        if self.version == scenario.version {
            Ok(())
        } else {
            Err(ScenarioError::StaleState)
        }
    }

    fn eval_inner(
        &self,
        scenario: &MazeScenario,
        condition: &Condition,
    ) -> Result<bool, ScenarioError> {
        match condition {
            Condition::Compare { var, op, value } => {
                Ok(op.compare(self.values[scenario.index_of(*var)?], *value))
            }
            Condition::All(children) => {
                for child in children {
                    if !self.eval_inner(scenario, child)? {
                        return Ok(false);
                    }
                }
                Ok(true)
            }
            Condition::Any(children) => {
                for child in children {
                    if self.eval_inner(scenario, child)? {
                        return Ok(true);
                    }
                }
                Ok(false)
            }
            Condition::Not(child) => Ok(!self.eval_inner(scenario, child)?),
        }
    }
}

#[cfg(test)]
#[path = "scenario_tests.rs"]
mod scenario_tests;
