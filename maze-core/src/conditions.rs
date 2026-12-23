//! Conditional passages (GitHub issue #1156, `Specs/maze-meta.md`): integer variables, per-node
//! visit effects and per-passage conditions on the player's state.
//!
//! Two types carry the data. `ConditionsSpec` is the declarative input (nodes by `NodeId`, passages
//! by `EdgeKey`); `MazeConditions` is its resolved form kept in `MazeMeta`, with passages keyed by
//! `EdgeId`. A condition lives exactly as long as its edge: `MazeConditions::prune_dangling` drops
//! every entry whose node or edge is gone from the graph.

use crate::graph::{EdgeKind, Graph};
use crate::ids::{EdgeId, NodeId};
use crate::space::{MultiLevelField, Tessellation};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt;
use std::hash::Hash;
use std::sync::atomic::{AtomicU64, Ordering};

/// Deepest allowed condition tree (a lone comparison has depth 1).
pub const MAX_CONDITION_DEPTH: usize = 16;
/// Most nodes one condition tree may hold.
pub const MAX_CONDITION_NODES: usize = 256;
pub const MAX_VARIABLES: usize = 64;
/// Most visit effects across all nodes of one `ConditionsSpec`.
pub const MAX_EFFECTS: usize = 1024;
/// Most passage conditions in one `ConditionsSpec`.
pub const MAX_PASSAGES: usize = 4096;
/// Most condition-tree nodes summed over all passages of one `ConditionsSpec`; keeps a config that
/// travels whole through every stateless edit call from growing without bound.
pub const MAX_TOTAL_CONDITION_NODES: usize = 8192;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct VariableId(pub u32);

impl fmt::Display for VariableId {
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
        var: VariableId,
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
    fn check(&self, known: &dyn Fn(VariableId) -> bool) -> Result<usize, ConditionConfigError> {
        let mut stack = vec![(self, 1usize)];
        let mut count = 0usize;
        while let Some((node, depth)) = stack.pop() {
            count += 1;
            if count > MAX_CONDITION_NODES {
                return Err(ConditionConfigError::ConditionTooLarge);
            }
            if depth > MAX_CONDITION_DEPTH {
                return Err(ConditionConfigError::ConditionTooDeep);
            }
            match node {
                Condition::Compare { var, .. } => {
                    if !known(*var) {
                        return Err(ConditionConfigError::UnknownVariable(*var));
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
    pub fn mentions(&self, var: VariableId) -> bool {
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
pub enum EffectApply {
    EveryVisit,
    FirstVisit,
}

/// Identity of one visit effect inside a `ConditionsSpec`. Issued by the spec, stable while the
/// effect lives, never an index: removing another effect does not renumber it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct EffectId(pub u32);

impl fmt::Display for EffectId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.0)
    }
}

/// What entering a node does to one variable: `delta` is added (`+X` / `-X` by its sign).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VisitEffect {
    pub id: EffectId,
    pub var: VariableId,
    pub delta: i32,
    pub apply: EffectApply,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Variable {
    pub id: VariableId,
    pub initial: i32,
}

/// Identity of a directed passage as an input names it: its endpoints and kind. The same triple
/// `Graph::add_edge` deduplicates by, so a live edge has exactly one key. `N` names a node, see
/// `ConditionsSpec`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct EdgeKey<N = NodeId> {
    pub from: N,
    pub to: N,
    pub kind: EdgeKind,
}

/// Declarative form of the conditions of one maze: the input of `MazeConditions::resolve` and the
/// editable document of `conditions_edit`. `N` names a node: `NodeId` for `resolve`, a wire point
/// for an editor that has no field.
///
/// Effects hang on nodes (applied on entering the node) and on passages (applied on taking the
/// passage, before the target node's own); both kinds share one `EffectId` space.
///
/// Storage order is a contract: `node_effects` and `edge_effects` list their nodes / passages by
/// first appearance (one entry per key, never empty, effects of a key in application order),
/// `edge_conditions` by insertion. The
/// counters hand out `VariableId`/`EffectId` values and only ever grow, so an id given out once is
/// not given out again by the same document.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConditionsSpec<N = NodeId> {
    pub variables: Vec<Variable>,
    pub node_effects: Vec<(N, Vec<VisitEffect>)>,
    pub edge_effects: Vec<(EdgeKey<N>, Vec<VisitEffect>)>,
    pub edge_conditions: Vec<(EdgeKey<N>, Condition)>,
    pub next_variable_id: u64,
    pub next_effect_id: u64,
}

impl<N> Default for ConditionsSpec<N> {
    fn default() -> Self {
        Self {
            variables: Vec::new(),
            node_effects: Vec::new(),
            edge_effects: Vec::new(),
            edge_conditions: Vec::new(),
            next_variable_id: 0,
            next_effect_id: 0,
        }
    }
}

impl<N> ConditionsSpec<N> {
    /// The same document with every node reference replaced by `f(node)`, in the same order; the
    /// first `Err` stops it. Turns a spec over `NodeId`s into one over wire points and back.
    pub fn try_map_nodes<M, E>(
        &self,
        mut f: impl FnMut(&N) -> Result<M, E>,
    ) -> Result<ConditionsSpec<M>, E> {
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
        let mut node_effects = Vec::with_capacity(self.node_effects.len());
        for (node, effects) in &self.node_effects {
            node_effects.push((f(node)?, effects.clone()));
        }
        let mut edge_effects = Vec::with_capacity(self.edge_effects.len());
        for (edge, effects) in &self.edge_effects {
            edge_effects.push((key(&mut f, edge)?, effects.clone()));
        }
        let mut edge_conditions = Vec::with_capacity(self.edge_conditions.len());
        for (edge, condition) in &self.edge_conditions {
            edge_conditions.push((key(&mut f, edge)?, condition.clone()));
        }
        Ok(ConditionsSpec {
            variables: self.variables.clone(),
            node_effects,
            edge_effects,
            edge_conditions,
            next_variable_id: self.next_variable_id,
            next_effect_id: self.next_effect_id,
        })
    }
}

impl<N: Clone + Eq + Hash> ConditionsSpec<N> {
    /// Everything that can be checked without a graph: limits, repeated ids and keys, undeclared
    /// variables, condition depth and size (each condition and the sum over all of them). Every
    /// way into `resolve` and every edit runs it, so a hand-built spec cannot skip a rule the wire
    /// layer enforces.
    pub fn validate(&self) -> Result<(), ConditionConfigError> {
        if self.variables.len() > MAX_VARIABLES {
            return Err(ConditionConfigError::TooManyVariables);
        }
        let mut seen_vars = HashSet::new();
        for variable in &self.variables {
            if !seen_vars.insert(variable.id) {
                return Err(ConditionConfigError::DuplicateVariable(variable.id));
            }
        }
        let known = |v: VariableId| seen_vars.contains(&v);

        let effect_total: usize = self.all_effects().count();
        if effect_total > MAX_EFFECTS {
            return Err(ConditionConfigError::TooManyEffects);
        }
        let mut seen_effects = HashSet::new();
        for effect in self.all_effects() {
            if !known(effect.var) {
                return Err(ConditionConfigError::UnknownVariable(effect.var));
            }
            if !seen_effects.insert(effect.id) {
                return Err(ConditionConfigError::DuplicateEffect(effect.id));
            }
        }

        if self.edge_conditions.len() > MAX_PASSAGES || self.edge_effects.len() > MAX_PASSAGES {
            return Err(ConditionConfigError::TooManyPassages);
        }
        let mut seen_keys = HashSet::new();
        let mut total_nodes = 0usize;
        for (key, condition) in &self.edge_conditions {
            if !seen_keys.insert(key) {
                return Err(ConditionConfigError::DuplicatePassage);
            }
            total_nodes += condition.check(&known)?;
            if total_nodes > MAX_TOTAL_CONDITION_NODES {
                return Err(ConditionConfigError::TooManyConditionNodes);
            }
        }
        Ok(())
    }

    /// Every visit effect, node effects first.
    fn all_effects(&self) -> impl Iterator<Item = &VisitEffect> {
        let on_nodes = self.node_effects.iter().flat_map(|(_, e)| e);
        let on_passages = self.edge_effects.iter().flat_map(|(_, e)| e);
        on_nodes.chain(on_passages)
    }

    /// Brings a loaded spec to the storage contract: one `node_effects` / `edge_effects` entry per
    /// key in order of first appearance, no empty entries, and counters past every id in use (a
    /// counter only ever catches up, never goes back). Edits run it first; wire input goes through
    /// it too.
    pub fn normalize(&mut self) {
        self.node_effects = merge_entries(std::mem::take(&mut self.node_effects));
        self.edge_effects = merge_entries(std::mem::take(&mut self.edge_effects));

        let next_var = self
            .variables
            .iter()
            .map(|v| u64::from(v.id.0) + 1)
            .max()
            .unwrap_or(0);
        self.next_variable_id = self.next_variable_id.max(next_var);
        let next_effect = self
            .all_effects()
            .map(|e| u64::from(e.id.0) + 1)
            .max()
            .unwrap_or(0);
        self.next_effect_id = self.next_effect_id.max(next_effect);
    }

    /// Runs `op` on a normalized copy, validates the result and swaps it in. On any error `self`
    /// is untouched, so every edit is all or nothing.
    fn transact<R>(
        &mut self,
        op: impl FnOnce(&mut Self) -> Result<R, ConditionsEditError>,
    ) -> Result<R, ConditionsEditError> {
        let mut work = self.clone();
        work.normalize();
        let out = op(&mut work)?;
        work.validate()?;
        *self = work;
        Ok(out)
    }

    /// Removes every effect, on nodes and on passages, that `matches` selects, drops entries that
    /// end up empty, and returns the removed ids in storage order.
    fn remove_effects_where(&mut self, matches: impl Fn(&VisitEffect) -> bool) -> Vec<EffectId> {
        let mut removed = Vec::new();
        let mut strip = |effects: &mut Vec<VisitEffect>| {
            effects.retain(|e| {
                let hit = matches(e);
                if hit {
                    removed.push(e.id);
                }
                !hit
            });
        };
        for (_, effects) in &mut self.node_effects {
            strip(effects);
        }
        for (_, effects) in &mut self.edge_effects {
            strip(effects);
        }
        self.node_effects.retain(|(_, effects)| !effects.is_empty());
        self.edge_effects.retain(|(_, effects)| !effects.is_empty());
        removed
    }

    pub fn add_variable(&mut self, initial: i32) -> Result<VariableId, ConditionsEditError> {
        self.transact(|s| {
            let id = VariableId(issue_id(&mut s.next_variable_id)?);
            s.variables.push(Variable { id, initial });
            Ok(id)
        })
    }

    pub fn set_variable_initial(
        &mut self,
        id: VariableId,
        initial: i32,
    ) -> Result<(), ConditionsEditError> {
        self.transact(|s| {
            let variable = s
                .variables
                .iter_mut()
                .find(|v| v.id == id)
                .ok_or(ConditionConfigError::UnknownVariable(id))?;
            variable.initial = initial;
            Ok(())
        })
    }

    /// Removes the variable together with every effect that changes it and every passage condition
    /// that mentions it anywhere in its tree (the whole condition goes). A passage that loses its
    /// condition is unconditioned afterwards, not closed.
    pub fn remove_variable(
        &mut self,
        id: VariableId,
    ) -> Result<RemovedByCascade<N>, ConditionsEditError> {
        self.transact(|s| {
            let position = s
                .variables
                .iter()
                .position(|v| v.id == id)
                .ok_or(ConditionConfigError::UnknownVariable(id))?;
            s.variables.remove(position);
            let effects = s.remove_effects_where(|e| e.var == id);
            let mut passages = Vec::new();
            s.edge_conditions.retain(|(key, condition)| {
                let hit = condition.mentions(id);
                if hit {
                    passages.push(key.clone());
                }
                !hit
            });
            Ok(RemovedByCascade { effects, passages })
        })
    }

    /// Appends an effect to the end of `node`'s list (application order).
    pub fn add_effect(
        &mut self,
        node: N,
        var: VariableId,
        delta: i32,
        apply: EffectApply,
    ) -> Result<EffectId, ConditionsEditError> {
        self.transact(|s| {
            let id = EffectId(issue_id(&mut s.next_effect_id)?);
            let effect = VisitEffect {
                id,
                var,
                delta,
                apply,
            };
            match s.node_effects.iter_mut().find(|(n, _)| *n == node) {
                Some((_, effects)) => effects.push(effect),
                None => s.node_effects.push((node, vec![effect])),
            }
            Ok(id)
        })
    }

    /// Appends an effect to the end of `passage`'s list: it applies when the passage is taken,
    /// before the effects of the node it leads to.
    pub fn add_passage_effect(
        &mut self,
        passage: EdgeKey<N>,
        var: VariableId,
        delta: i32,
        apply: EffectApply,
    ) -> Result<EffectId, ConditionsEditError> {
        self.transact(|s| {
            let id = EffectId(issue_id(&mut s.next_effect_id)?);
            let effect = VisitEffect {
                id,
                var,
                delta,
                apply,
            };
            match s.edge_effects.iter_mut().find(|(k, _)| *k == passage) {
                Some((_, effects)) => effects.push(effect),
                None => s.edge_effects.push((passage, vec![effect])),
            }
            Ok(id)
        })
    }

    /// Changes `delta` and `apply` in place (of a node effect or a passage effect alike): the id,
    /// the owner, the variable and the position in the owner's list stay. Changing the variable or
    /// the owner is a remove plus an add.
    pub fn update_effect(
        &mut self,
        id: EffectId,
        delta: i32,
        apply: EffectApply,
    ) -> Result<(), ConditionsEditError> {
        self.transact(|s| {
            let on_nodes = s.node_effects.iter_mut().flat_map(|(_, e)| e.iter_mut());
            let on_passages = s.edge_effects.iter_mut().flat_map(|(_, e)| e.iter_mut());
            let effect = on_nodes
                .chain(on_passages)
                .find(|e| e.id == id)
                .ok_or(ConditionsEditError::UnknownEffect(id))?;
            effect.delta = delta;
            effect.apply = apply;
            Ok(())
        })
    }

    pub fn remove_effect(&mut self, id: EffectId) -> Result<(), ConditionsEditError> {
        self.transact(|s| {
            if s.remove_effects_where(|e| e.id == id).is_empty() {
                return Err(ConditionsEditError::UnknownEffect(id));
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
    ) -> Result<(), ConditionsEditError> {
        self.transact(|s| {
            match s.edge_conditions.iter_mut().find(|(k, _)| *k == key) {
                Some((_, existing)) => *existing = condition,
                None => s.edge_conditions.push((key, condition)),
            }
            Ok(())
        })
    }

    pub fn remove_passage_condition(
        &mut self,
        key: &EdgeKey<N>,
    ) -> Result<(), ConditionsEditError> {
        self.transact(|s| {
            let position = s
                .edge_conditions
                .iter()
                .position(|(k, _)| k == key)
                .ok_or(ConditionsEditError::UnknownPassage)?;
            s.edge_conditions.remove(position);
            Ok(())
        })
    }
}

/// Merges the entries of one key into the first one, drops empty entries, keeps first-appearance
/// order.
fn merge_entries<K: Clone + Eq + Hash>(
    entries: Vec<(K, Vec<VisitEffect>)>,
) -> Vec<(K, Vec<VisitEffect>)> {
    let mut merged: Vec<(K, Vec<VisitEffect>)> = Vec::new();
    let mut slot_of: HashMap<K, usize> = HashMap::new();
    for (key, effects) in entries {
        if effects.is_empty() {
            continue;
        }
        match slot_of.get(&key) {
            Some(&slot) => merged[slot].1.extend(effects),
            None => {
                slot_of.insert(key.clone(), merged.len());
                merged.push((key, effects));
            }
        }
    }
    merged
}

/// Hands out the next id of a counter. The counter is wider than the id so that `u32::MAX` being
/// issued leaves a representable "exhausted" state instead of overflowing.
fn issue_id(counter: &mut u64) -> Result<u32, ConditionsEditError> {
    let id = u32::try_from(*counter).map_err(|_| ConditionsEditError::IdsExhausted)?;
    *counter += 1;
    Ok(id)
}

/// What `ConditionsSpec::remove_variable` took along with the variable.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemovedByCascade<N = NodeId> {
    pub effects: Vec<EffectId>,
    pub passages: Vec<EdgeKey<N>>,
}

/// Why an edit of a `ConditionsSpec` was refused; the spec is unchanged in every case.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConditionsEditError {
    /// The edit would leave a spec that `validate` rejects (limit, repeat, undeclared variable,
    /// over-deep or over-large condition), or names a variable that is not declared.
    Invalid(ConditionConfigError),
    UnknownEffect(EffectId),
    UnknownPassage,
    /// The counter handed out every `u32` id.
    IdsExhausted,
}

impl From<ConditionConfigError> for ConditionsEditError {
    fn from(error: ConditionConfigError) -> Self {
        Self::Invalid(error)
    }
}

impl fmt::Display for ConditionsEditError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Invalid(error) => error.fmt(f),
            Self::UnknownEffect(id) => write!(f, "effect {id} does not exist"),
            Self::UnknownPassage => write!(f, "that passage has no condition"),
            Self::IdsExhausted => write!(f, "every id of this kind is in use"),
        }
    }
}

impl std::error::Error for ConditionsEditError {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConditionConfigError {
    TooManyVariables,
    TooManyEffects,
    TooManyPassages,
    TooManyConditionNodes,
    DuplicateVariable(VariableId),
    DuplicateEffect(EffectId),
    /// Two conditions on one directed passage (same endpoints and kind).
    DuplicatePassage,
    UnknownVariable(VariableId),
    ConditionTooDeep,
    ConditionTooLarge,
    UnknownNode(NodeId),
    MissingEdge(EdgeKey),
}

impl fmt::Display for ConditionConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::TooManyVariables => write!(f, "more than {MAX_VARIABLES} variables"),
            Self::TooManyEffects => write!(f, "more than {MAX_EFFECTS} visit effects"),
            Self::TooManyPassages => write!(f, "more than {MAX_PASSAGES} passage conditions"),
            Self::TooManyConditionNodes => write!(
                f,
                "conditions hold more than {MAX_TOTAL_CONDITION_NODES} nodes in total"
            ),
            Self::DuplicateVariable(v) => write!(f, "variable {v} is declared twice"),
            Self::DuplicateEffect(e) => write!(f, "effect {e} is declared twice"),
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

impl std::error::Error for ConditionConfigError {}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConditionError {
    UnknownVariable(VariableId),
    /// A visit effect would leave `i32`; the state is left unchanged.
    Overflow(VariableId),
    /// The state was made for another `MazeConditions` (or another version of this one).
    StaleState,
}

impl fmt::Display for ConditionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnknownVariable(v) => write!(f, "variable {v} is not declared"),
            Self::Overflow(v) => write!(f, "variable {v} overflowed"),
            Self::StaleState => write!(f, "player state belongs to another conditions version"),
        }
    }
}

impl std::error::Error for ConditionError {}

/// Source of `ConditionsVersion` values. Only tells models apart, so the values never reach any
/// output.
static NEXT_VERSION: AtomicU64 = AtomicU64::new(1);

/// Identity of one state of a `MazeConditions`: fresh when the model is built, replaced whenever
/// it changes, kept by `Clone`. A `PlayerState` made for another value is rejected, so two copies
/// changed independently never accept each other's states.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ConditionsVersion(u64);

impl ConditionsVersion {
    /// The version of every model that holds nothing.
    pub const EMPTY: Self = Self(0);

    fn fresh() -> Self {
        Self(NEXT_VERSION.fetch_add(1, Ordering::Relaxed))
    }
}

impl Default for ConditionsVersion {
    fn default() -> Self {
        Self::EMPTY
    }
}

/// The conditions of one maze, resolved against its graph. Built only by `resolve`. Equality
/// includes `version`, so two separate `resolve` calls on one spec are not equal.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MazeConditions {
    /// Ascending by id; a variable's position here is its index in `PlayerState::values`.
    variables: Vec<Variable>,
    var_index: HashMap<VariableId, usize>,
    node_effects: BTreeMap<NodeId, Vec<VisitEffect>>,
    edge_effects: BTreeMap<EdgeId, Vec<VisitEffect>>,
    edge_conditions: BTreeMap<EdgeId, Condition>,
    /// Nodes with at least one `FirstVisit` effect, ascending; the position is the node's bit in
    /// `PlayerState::fired`.
    first_visit_slots: Vec<NodeId>,
    /// Passages with at least one `FirstVisit` effect, ascending; the bit of entry `i` in
    /// `PlayerState::fired` is `first_visit_slots.len() + i`.
    first_visit_edge_slots: Vec<EdgeId>,
    /// Id counters of the spec this was resolved from, caught up with the ids in use: what an
    /// editor needs to carry on from this state without reusing an id (`to_spec`).
    next_variable_id: u64,
    next_effect_id: u64,
    version: ConditionsVersion,
}

impl MazeConditions {
    /// Validates `spec` and binds it to `graph`/`field`. Fails on anything that cannot be kept
    /// faithfully: an undeclared variable, a repeated key, an over-limit condition, a node outside
    /// the field, or a passage that does not exist in `graph`.
    pub fn resolve<T: Tessellation>(
        spec: &ConditionsSpec,
        graph: &Graph,
        field: &MultiLevelField<T>,
    ) -> Result<Self, ConditionConfigError> {
        spec.validate()?;
        let mut variables = spec.variables.clone();
        variables.sort_by_key(|v| v.id);
        let var_index: HashMap<VariableId, usize> = variables
            .iter()
            .enumerate()
            .map(|(i, v)| (v.id, i))
            .collect();

        let mut node_effects: BTreeMap<NodeId, Vec<VisitEffect>> = BTreeMap::new();
        for (node, effects) in &spec.node_effects {
            if field.cell_of(*node).is_none() {
                return Err(ConditionConfigError::UnknownNode(*node));
            }
            if !effects.is_empty() {
                node_effects
                    .entry(*node)
                    .or_default()
                    .extend(effects.iter().copied());
            }
        }

        let edge_of = |key: &EdgeKey| -> Result<EdgeId, ConditionConfigError> {
            for node in [key.from, key.to] {
                if field.cell_of(node).is_none() {
                    return Err(ConditionConfigError::UnknownNode(node));
                }
            }
            graph
                .edge_between_kind(key.from, key.to, &key.kind)
                .ok_or(ConditionConfigError::MissingEdge(*key))
        };

        let mut edge_effects: BTreeMap<EdgeId, Vec<VisitEffect>> = BTreeMap::new();
        for (key, effects) in &spec.edge_effects {
            let id = edge_of(key)?;
            if !effects.is_empty() {
                edge_effects
                    .entry(id)
                    .or_default()
                    .extend(effects.iter().copied());
            }
        }

        let mut edge_conditions: BTreeMap<EdgeId, Condition> = BTreeMap::new();
        for (key, condition) in &spec.edge_conditions {
            edge_conditions.insert(edge_of(key)?, condition.clone());
        }

        let first_visit_slots = first_visit_slots_of(&node_effects);
        let first_visit_edge_slots = first_visit_slots_of(&edge_effects);
        let next_variable_id = spec.next_variable_id.max(
            variables
                .iter()
                .map(|v| u64::from(v.id.0) + 1)
                .max()
                .unwrap_or(0),
        );
        let next_effect_id = spec.next_effect_id.max(
            spec.all_effects()
                .map(|e| u64::from(e.id.0) + 1)
                .max()
                .unwrap_or(0),
        );
        let holds_nothing = variables.is_empty()
            && node_effects.is_empty()
            && edge_effects.is_empty()
            && edge_conditions.is_empty();
        Ok(Self {
            variables,
            var_index,
            node_effects,
            edge_effects,
            edge_conditions,
            first_visit_slots,
            first_visit_edge_slots,
            next_variable_id,
            next_effect_id,
            version: if holds_nothing {
                ConditionsVersion::EMPTY
            } else {
                ConditionsVersion::fresh()
            },
        })
    }

    pub fn version(&self) -> ConditionsVersion {
        self.version
    }

    /// What is left, as a declarative spec over `graph`: variables by id, effects by node and by
    /// passage, conditions by passage (ascending node / edge id), and the id counters. A passage
    /// that `graph` no longer has is skipped, which cannot happen right after `prune_dangling`.
    /// Feeding the result to `resolve` on the same graph gives an equal model, version aside.
    pub fn to_spec(&self, graph: &Graph) -> ConditionsSpec {
        let key_of = |edge: EdgeId| {
            graph.edge(edge).map(|e| EdgeKey {
                from: e.from,
                to: e.to,
                kind: e.kind,
            })
        };
        ConditionsSpec {
            variables: self.variables.clone(),
            node_effects: self
                .node_effects
                .iter()
                .map(|(node, effects)| (*node, effects.clone()))
                .collect(),
            edge_effects: self
                .edge_effects
                .iter()
                .filter_map(|(edge, effects)| Some((key_of(*edge)?, effects.clone())))
                .collect(),
            edge_conditions: self
                .edge_conditions
                .iter()
                .filter_map(|(edge, condition)| Some((key_of(*edge)?, condition.clone())))
                .collect(),
            next_variable_id: self.next_variable_id,
            next_effect_id: self.next_effect_id,
        }
    }

    pub fn variables(&self) -> &[Variable] {
        &self.variables
    }

    /// Visit effects of `node`, in application order; empty for a node without any.
    pub fn node_effects(&self, node: NodeId) -> &[VisitEffect] {
        self.node_effects.get(&node).map_or(&[], Vec::as_slice)
    }

    /// Visit effects of the passage `edge`, in application order; empty for a passage without any.
    pub fn edge_effects(&self, edge: EdgeId) -> &[VisitEffect] {
        self.edge_effects.get(&edge).map_or(&[], Vec::as_slice)
    }

    /// The condition on the passage `edge`, if it has one.
    pub fn edge_condition(&self, edge: EdgeId) -> Option<&Condition> {
        self.edge_conditions.get(&edge)
    }

    /// Whether any node or passage is referenced (declared variables alone do not count).
    pub fn has_references(&self) -> bool {
        !self.node_effects.is_empty()
            || !self.edge_effects.is_empty()
            || !self.edge_conditions.is_empty()
    }

    fn index_of(&self, var: VariableId) -> Result<usize, ConditionError> {
        self.var_index
            .get(&var)
            .copied()
            .ok_or(ConditionError::UnknownVariable(var))
    }

    /// Drops every effect of a node that is no longer in `graph` and every condition on an edge
    /// that no longer exists, returning how many entries went. A removed passage takes its
    /// condition with it for good: a passage later re-added between the same nodes is a new edge
    /// with a new id and starts unconditioned. Replaces `version` when anything was dropped.
    pub fn prune_dangling(&mut self, graph: &Graph) -> usize {
        if !self.has_references() {
            return 0;
        }
        let nodes_before = self.node_effects.len();
        self.node_effects
            .retain(|node, _| graph.contains_node(*node));
        let edges_before = self.edge_conditions.len();
        self.edge_conditions
            .retain(|edge, _| graph.edge(*edge).is_some());
        let edge_effects_before = self.edge_effects.len();
        self.edge_effects
            .retain(|edge, _| graph.edge(*edge).is_some());
        let dropped = (nodes_before - self.node_effects.len())
            + (edges_before - self.edge_conditions.len())
            + (edge_effects_before - self.edge_effects.len());
        if dropped > 0 {
            self.first_visit_slots = first_visit_slots_of(&self.node_effects);
            self.first_visit_edge_slots = first_visit_slots_of(&self.edge_effects);
            self.version = ConditionsVersion::fresh();
        }
        dropped
    }
}

/// The owners (nodes or passages) with at least one `FirstVisit` effect, ascending.
fn first_visit_slots_of<K: Copy>(effects_by_owner: &BTreeMap<K, Vec<VisitEffect>>) -> Vec<K> {
    effects_by_owner
        .iter()
        .filter(|(_, effects)| effects.iter().any(|e| e.apply == EffectApply::FirstVisit))
        .map(|(owner, _)| *owner)
        .collect()
}

/// One player's variables and which one-time effects already fired. Compact and hashable, so a
/// solver can keep it in a visited set.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct PlayerState {
    values: Vec<i32>,
    /// One bit per `MazeConditions::first_visit_slots` entry, then one per
    /// `first_visit_edge_slots` entry.
    fired: Vec<u64>,
    version: ConditionsVersion,
}

impl PlayerState {
    /// The state at the start of the run: initial values, then `start` entered like any node, so
    /// its effects apply.
    pub fn start(conditions: &MazeConditions, start: NodeId) -> Result<Self, ConditionError> {
        let mut state = Self {
            values: conditions.variables.iter().map(|v| v.initial).collect(),
            fired: vec![
                0;
                (conditions.first_visit_slots.len()
                    + conditions.first_visit_edge_slots.len())
                .div_ceil(64)
            ],
            version: conditions.version,
        };
        state.enter(conditions, start)?;
        Ok(state)
    }

    pub fn values(&self) -> &[i32] {
        &self.values
    }

    pub fn value(
        &self,
        conditions: &MazeConditions,
        var: VariableId,
    ) -> Result<i32, ConditionError> {
        self.check_version(conditions)?;
        Ok(self.values[conditions.index_of(var)?])
    }

    /// Enters `node`: applies its effects in order, skipping the one-time ones that already fired.
    /// All or nothing — on `Overflow` neither the values nor the fired bits change.
    pub fn enter(
        &mut self,
        conditions: &MazeConditions,
        node: NodeId,
    ) -> Result<(), ConditionError> {
        self.step(conditions, None, node)
    }

    /// Takes the passage `edge` into `target`: the passage's effects apply first, then those of
    /// `target`, as one step. All or nothing, like `enter`. Neither the passage's condition (see
    /// `condition_satisfied`) nor whether `edge` leads to `target` is looked at.
    pub fn traverse(
        &mut self,
        conditions: &MazeConditions,
        edge: EdgeId,
        target: NodeId,
    ) -> Result<(), ConditionError> {
        self.step(conditions, Some(edge), target)
    }

    fn step(
        &mut self,
        conditions: &MazeConditions,
        edge: Option<EdgeId>,
        node: NodeId,
    ) -> Result<(), ConditionError> {
        self.check_version(conditions)?;
        let on_edge = edge.and_then(|e| {
            let effects = conditions.edge_effects.get(&e)?;
            let slot = conditions
                .first_visit_edge_slots
                .binary_search(&e)
                .ok()
                .map(|i| conditions.first_visit_slots.len() + i);
            Some((effects.as_slice(), slot))
        });
        let on_node = conditions.node_effects.get(&node).map(|effects| {
            let slot = conditions.first_visit_slots.binary_search(&node).ok();
            (effects.as_slice(), slot)
        });
        if on_edge.is_none() && on_node.is_none() {
            return Ok(());
        }
        let mut values = self.values.clone();
        let mut fired = self.fired.clone();
        for (effects, slot) in [on_edge, on_node].into_iter().flatten() {
            let already_fired = slot.is_some_and(|s| fired[s / 64] & (1 << (s % 64)) != 0);
            let mut applied = false;
            for effect in effects
                .iter()
                .filter(|e| !(already_fired && e.apply == EffectApply::FirstVisit))
            {
                let index = conditions.index_of(effect.var)?;
                values[index] = values[index]
                    .checked_add(effect.delta)
                    .ok_or(ConditionError::Overflow(effect.var))?;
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
    /// `MAX_CONDITION_DEPTH`, as every condition kept by `MazeConditions::resolve` does.
    pub fn eval(
        &self,
        conditions: &MazeConditions,
        condition: &Condition,
    ) -> Result<bool, ConditionError> {
        self.check_version(conditions)?;
        self.eval_inner(conditions, condition)
    }

    /// Whether the condition on passage `edge` holds. Checks the condition only: a passage with
    /// none is satisfied, and whether `edge` exists in the graph is not looked at.
    pub fn condition_satisfied(
        &self,
        conditions: &MazeConditions,
        edge: EdgeId,
    ) -> Result<bool, ConditionError> {
        self.check_version(conditions)?;
        match conditions.edge_conditions.get(&edge) {
            Some(condition) => self.eval_inner(conditions, condition),
            None => Ok(true),
        }
    }

    fn check_version(&self, conditions: &MazeConditions) -> Result<(), ConditionError> {
        if self.version == conditions.version {
            Ok(())
        } else {
            Err(ConditionError::StaleState)
        }
    }

    fn eval_inner(
        &self,
        conditions: &MazeConditions,
        condition: &Condition,
    ) -> Result<bool, ConditionError> {
        match condition {
            Condition::Compare { var, op, value } => {
                Ok(op.compare(self.values[conditions.index_of(*var)?], *value))
            }
            Condition::All(children) => {
                for child in children {
                    if !self.eval_inner(conditions, child)? {
                        return Ok(false);
                    }
                }
                Ok(true)
            }
            Condition::Any(children) => {
                for child in children {
                    if self.eval_inner(conditions, child)? {
                        return Ok(true);
                    }
                }
                Ok(false)
            }
            Condition::Not(child) => Ok(!self.eval_inner(conditions, child)?),
        }
    }
}

#[cfg(test)]
#[path = "conditions_tests.rs"]
mod conditions_tests;
