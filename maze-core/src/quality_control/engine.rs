use super::event::QcEvent;
use super::issue::Issue;
use super::stage::{RuleTimingAcc, Stage, StageOutcome, stage_node};
use crate::Maze;
use crate::event_log::EventLog;
use crate::generation::PresetState;
use crate::generation::pipeline::{GenerationTiming, RepairLimits};
use crate::scenario_placement::{
    PlacedAt, PlacedKind, PlacementOutcome, PlacementRecord, ScenarioPlan, edge_kind_wire,
};
use crate::quality_control::issue_kinds::{
    IndeterminateDistanceIssue, RepairLimitKind, RepairLimitReachedIssue, ScenarioPlacementSkippedIssue,
};
use crate::space::Tessellation;
use rand::RngCore;
use std::collections::HashMap;
use std::rc::Rc;

/// `run_repair_stages`'s result: the exhausted repair budget, per-rule/per-check timing
/// accumulators, and per-rule iteration counts.
type RepairStagesResult = (
    RepairBudget,
    HashMap<String, HashMap<String, RuleTimingAcc>>,
    HashMap<String, u32>,
);

/// The event for what became of one scenario component (GitHub issue #1178): the start and the
/// finish keep `StartSet` / `FinishSet`, a skip is a trace event with its reason.
fn scenario_outcome_event(record: &PlacementRecord) -> QcEvent {
    let index = record.index as u32;
    match record.outcome {
        PlacementOutcome::Skipped(reason) => QcEvent::ScenarioPlacementSkipped {
            component: record.kind.as_str(),
            index,
            reason: reason.as_str(),
        },
        PlacementOutcome::Placed(PlacedAt::Node(node)) => match record.kind {
            PlacedKind::Start => QcEvent::StartSet(node),
            PlacedKind::Finish => QcEvent::FinishSet(node),
            _ => QcEvent::ScenarioNodeEventsPlaced { index, node },
        },
        PlacementOutcome::Placed(PlacedAt::Passage(key)) => {
            let (from, to, edge_kind) = (key.from, key.to, edge_kind_wire(key.kind));
            if record.kind == PlacedKind::PassageCondition {
                QcEvent::ScenarioPassageConditionPlaced { index, from, to, edge_kind }
            } else {
                QcEvent::ScenarioPassageEventsPlaced { index, from, to, edge_kind }
            }
        }
    }
}

/// Shared repair budget across every stage in one `QualityControlEngine::run_full` call —
/// `iterations_done`/`start_ms` are NOT reset per stage (see `Specs/repair.md`'s "Stages and the
/// repair budget"). `limit_reached` is written by `run_repair_stages`, not by `Stage::run_repair`
/// itself — a `Stage` reports what happened in its own loop via `StageOutcome`, but deciding
/// whether that should stop the whole stage sequence is the engine's call, not the stage's.
pub(crate) struct RepairBudget {
    limits: RepairLimits,
    pub(crate) iterations_done: usize,
    start_ms: f64,
    pub(crate) limit_reached: Option<RepairLimitKind>,
}

impl RepairBudget {
    fn new(limits: RepairLimits, now_ms: &impl Fn() -> f64) -> Self {
        Self {
            limits,
            iterations_done: 0,
            start_ms: now_ms(),
            limit_reached: None,
        }
    }

    /// Absolute deadline on the `clock::now_ms` clock derived from `time_budget_secs` — what
    /// `deadline::install` needs so long-running checks/strategies can stop inside one iteration.
    fn deadline_ms(&self) -> Option<f64> {
        self.limits
            .time_budget_secs()
            .map(|secs| crate::clock::now_ms() + secs * 1000.0)
    }

    /// `Some(kind)` for the first bound that has already been exhausted (max_iterations checked
    /// before time_budget, matching the pre-#106 flat pipeline's check order), `None` if neither
    /// bound is configured or both still have room.
    pub(crate) fn exhausted(
        &self,
        now_ms: &(impl Fn() -> f64 + ?Sized),
    ) -> Option<RepairLimitKind> {
        if let Some(max) = self.limits.max_iterations()
            && self.iterations_done >= max
        {
            return Some(RepairLimitKind::MaxIterations);
        }
        // `deadline::expired()` is the same bound on the real clock, latched by a check/strategy
        // that already bailed out on it — consulted too so a lagging injected `now_ms` can never
        // leave `Stage::run_repair` spinning after the deadline fired (GitHub issue #976).
        if let Some(budget_secs) = self.limits.time_budget_secs()
            && (now_ms() - self.start_ms >= budget_secs * 1000.0 || crate::deadline::expired())
        {
            return Some(RepairLimitKind::TimeBudget);
        }
        None
    }
}

/// The single orchestrator for the whole check+repair process — or check-only, when no repair is
/// requested (see GitHub issue #106). Owns an ordered list of `Stage`s; each `Stage` drives its
/// own `Rule`s; each `Rule` drives its own checks plus its one strategy. Control mirrors storage:
/// `QualityControlEngine` calls into `Stage`, `Stage` calls into `Rule`, rather than a flat loop
/// reaching into all three levels at once.
///
/// Repair is not a separate orchestrator (there is no more `RepairEngine`) — in this model repair
/// is never an independent operation over an arbitrary issue set, it always happens in the
/// context of one `Rule`, which already owns both what to check and how to fix it. The split
/// existed only because checks and strategy-bearing rules used to be two independent flat lists
/// pipeline.rs re-matched every iteration; once a `Rule` owns both, that matching is no longer a
/// separate concern. `QualityControlEngine`'s name still fits: it is
/// entirely about quality — detection and repair — never about generation, which runs before it
/// and is out of its scope.
pub struct QualityControlEngine<T: Tessellation> {
    stages: Vec<Stage<T>>,
    /// What the scenario stages place (GitHub issue #1164); without one they do nothing.
    scenario_plan: Option<Rc<ScenarioPlan>>,
}

impl<T: Tessellation> QualityControlEngine<T> {
    pub fn new(stages: Vec<Stage<T>>) -> Self {
        Self {
            stages,
            scenario_plan: None,
        }
    }

    pub fn with_scenario_plan(mut self, plan: Rc<ScenarioPlan>) -> Self {
        self.scenario_plan = Some(plan);
        self
    }

    pub fn scenario_plan(&self) -> Option<&ScenarioPlan> {
        self.scenario_plan.as_deref()
    }

    /// Whether any stage is a scenario stage: the start and finish then come from it.
    pub fn has_scenario_stage(&self) -> bool {
        self.stages.iter().any(Stage::is_scenario)
    }

    pub fn stages_mut(&mut self) -> &mut [Stage<T>] {
        &mut self.stages
    }

    pub fn stages(&self) -> &[Stage<T>] {
        &self.stages
    }

    /// Runs the full check+repair process: a fixpoint repair loop per stage (in order, sharing
    /// one `RepairBudget`), then an unconditional final report pass over every stage. Replaces
    /// both `QualityControlEngine`+`RepairEngine`'s combined role in the pre-#106 `build_maze`.
    #[allow(clippy::too_many_arguments)]
    pub fn run_full(
        &self,
        maze: &mut Maze<T>,
        rng: &mut dyn RngCore,
        preset_state: &PresetState,
        limits: RepairLimits,
        now_ms: impl Fn() -> f64,
        event_log: Option<&mut EventLog<QcEvent>>,
        debug_state: Option<&mut crate::generation::DebugGenerationState<T>>,
    ) -> (Vec<Box<dyn Issue>>, GenerationTiming) {
        let mut timing = GenerationTiming::default();
        let (budget, mut repair_timing, iterations) = self.run_repair_stages(
            maze,
            rng,
            preset_state,
            limits,
            &now_ms,
            event_log,
            debug_state,
        );

        let mut remaining = self.collect_final_report(maze, rng, &mut repair_timing, &now_ms);
        if let Some(limit) = budget.limit_reached {
            remaining.push(Box::new(RepairLimitReachedIssue::new(limit)));
        }
        // A component the scenario stage could not place is an issue of the maze as well (GitHub issue #1169).
        if let Some(plan) = &self.scenario_plan {
            let skipped = plan.warnings();
            if !skipped.is_empty() {
                remaining.push(Box::new(ScenarioPlacementSkippedIssue::new(
                    skipped.iter().map(|w| (w.kind, w.index)),
                )));
            }
        }
        timing.qc = self
            .stages
            .iter()
            .filter_map(|stage| {
                let rules = repair_timing.remove(&stage.id)?;
                stage_node(
                    &stage.id,
                    rules,
                    iterations.get(&stage.id).copied().unwrap_or(0),
                )
            })
            .collect();
        (remaining, timing)
    }

    /// Check-only mode — no repair, `report_check` semantics everywhere (one `Issue` per flagged
    /// problem instance). Replaces both the pre-#106 final-report pass inside `build_maze`
    /// (`run_report_timed`) and `build_analytics_snapshot`'s plain `run` call — issue #106
    /// unifies these into one code path with one semantics.
    pub fn run_check_only(
        &self,
        maze: &Maze<T>,
        rng: &mut dyn RngCore,
        now_ms: impl Fn() -> f64,
    ) -> Vec<Box<dyn Issue>> {
        let mut timing_out = HashMap::new();
        self.collect_final_report(maze, rng, &mut timing_out, &now_ms)
    }

    /// Drives every stage's own fixpoint repair loop in order, sharing one `RepairBudget` across
    /// all of them. A stage reporting `Done` simply advances to the next; `LimitReached`/
    /// `NoProgress` stops the whole sequence (mirrors the pre-#106 `break 'stages'` — no-progress
    /// or a spent budget in one stage means later stages never get a chance to run against a
    /// maze whose current stage never reached a clean state). No `'stages` label is needed here:
    /// the inner fixpoint loop lives entirely inside `Stage::run_repair`, which simply returns a
    /// `StageOutcome` instead of breaking out through a label — this function sees only one loop
    /// level.
    #[allow(clippy::too_many_arguments)]
    fn run_repair_stages(
        &self,
        maze: &mut Maze<T>,
        rng: &mut dyn RngCore,
        preset_state: &PresetState,
        limits: RepairLimits,
        now_ms: &impl Fn() -> f64,
        mut event_log: Option<&mut EventLog<QcEvent>>,
        mut debug_state: Option<&mut crate::generation::DebugGenerationState<T>>,
    ) -> RepairStagesResult {
        let mut budget = RepairBudget::new(limits, now_ms);
        // Dropped when this function returns, so the final report pass runs without the latch.
        let _deadline = crate::deadline::install(budget.deadline_ms());
        let mut timing: HashMap<String, HashMap<String, RuleTimingAcc>> = HashMap::new();
        let mut iterations: HashMap<String, u32> = HashMap::new();
        for stage in &self.stages {
            if stage.is_scenario() {
                if let Some(plan) = &self.scenario_plan {
                    let mut scope = event_log
                        .as_deref_mut()
                        .map(|log| log.enter(format!("stage {}", stage.id)));
                    let run = plan.run(maze, rng);
                    if let Some(scope) = scope.as_mut() {
                        for record in &run.records {
                            scope.emit(QcEvent::ScenarioPlacementAttempted {
                                component: record.kind.as_str(),
                                index: record.index as u32,
                                selection: record.selection.as_str(),
                            });
                            scope.emit(scenario_outcome_event(record));
                        }
                    }
                }
                continue;
            }
            let stage_timing = timing.entry(stage.id.clone()).or_default();
            let outcome = {
                let mut stage_scope = event_log
                    .as_deref_mut()
                    .map(|log| log.enter(format!("stage {}", stage.id)));
                stage.run_repair(
                    maze,
                    rng,
                    preset_state,
                    &mut budget,
                    stage_timing,
                    now_ms,
                    stage_scope.as_mut(),
                    debug_state.as_deref_mut(),
                )
            };
            match outcome {
                StageOutcome::Done { iterations: n } => {
                    iterations.insert(stage.id.clone(), n);
                    continue;
                }
                StageOutcome::LimitReached {
                    kind,
                    iterations: n,
                } => {
                    iterations.insert(stage.id.clone(), n);
                    budget.limit_reached = Some(kind);
                    break;
                }
            }
        }
        (budget, timing, iterations)
    }

    /// Unconditional report pass over every stage's every rule (`report_check` semantics) —
    /// not a flat pass over all checks like the pre-#106 code, but the same effective check set,
    /// now reached by walking the same stage/rule hierarchy as the repair loop. `timing` is the
    /// same per-stage/per-rule accumulator map `run_repair_stages` built — a final-report check
    /// call folds straight into the same rule entry the repair loop already timed, so one rule's
    /// `TimingNode` reflects its total time across both passes.
    fn collect_final_report(
        &self,
        maze: &Maze<T>,
        rng: &mut dyn RngCore,
        timing: &mut HashMap<String, HashMap<String, RuleTimingAcc>>,
        now_ms: &impl Fn() -> f64,
    ) -> Vec<Box<dyn Issue>> {
        // Pairs recorded during repair belong to intermediate states; only this pass counts.
        maze.distance_diagnostics.clear();
        let mut issues: Vec<Box<dyn Issue>> = Vec::new();
        for stage in &self.stages {
            if stage.is_scenario() {
                continue;
            }
            let stage_timing = timing.entry(stage.id.clone()).or_default();
            issues.append(&mut stage.run_report(maze, rng, stage_timing, now_ms));
        }
        let undecided = maze.distance_diagnostics.take();
        if !undecided.is_empty() {
            issues.push(Box::new(IndeterminateDistanceIssue::new(undecided)));
        }
        issues
    }
}

#[cfg(test)]
mod repair_budget_tests {
    use super::*;

    fn clock_at(ms: f64) -> impl Fn() -> f64 {
        move || ms
    }

    #[test]
    fn max_iterations_not_yet_reached_is_not_exhausted() {
        let limits = RepairLimits::new(Some(3), None).unwrap();
        let mut budget = RepairBudget::new(limits, &clock_at(0.0));
        budget.iterations_done = 2;
        assert_eq!(budget.exhausted(&clock_at(0.0)), None);
    }

    #[test]
    fn max_iterations_reached_is_exhausted() {
        let limits = RepairLimits::new(Some(3), None).unwrap();
        let mut budget = RepairBudget::new(limits, &clock_at(0.0));
        budget.iterations_done = 3;
        assert_eq!(
            budget.exhausted(&clock_at(0.0)),
            Some(RepairLimitKind::MaxIterations)
        );
    }

    #[test]
    fn time_budget_not_yet_elapsed_is_not_exhausted() {
        let limits = RepairLimits::new(None, Some(1.0)).unwrap();
        let budget = RepairBudget::new(limits, &clock_at(0.0));
        assert_eq!(budget.exhausted(&clock_at(500.0)), None);
    }

    #[test]
    fn time_budget_elapsed_is_exhausted() {
        let limits = RepairLimits::new(None, Some(1.0)).unwrap();
        let budget = RepairBudget::new(limits, &clock_at(0.0));
        assert_eq!(
            budget.exhausted(&clock_at(1000.0)),
            Some(RepairLimitKind::TimeBudget)
        );
    }

    #[test]
    fn max_iterations_checked_before_time_budget_when_both_configured() {
        // Both bounds already exhausted at once — max_iterations must win (matches the
        // pre-#106 flat pipeline's check order).
        let limits = RepairLimits::new(Some(1), Some(1.0)).unwrap();
        let mut budget = RepairBudget::new(limits, &clock_at(0.0));
        budget.iterations_done = 1;
        assert_eq!(
            budget.exhausted(&clock_at(2000.0)),
            Some(RepairLimitKind::MaxIterations)
        );
    }

    #[test]
    fn time_budget_fires_when_only_it_is_exhausted_and_both_are_configured() {
        // Both bounds configured, but only time_budget has actually run out this time —
        // max_iterations being checked first (see test above) must not mask a genuine
        // TimeBudget result when max_iterations itself still has room.
        let limits = RepairLimits::new(Some(100), Some(1.0)).unwrap();
        let mut budget = RepairBudget::new(limits, &clock_at(0.0));
        budget.iterations_done = 1;
        assert_eq!(
            budget.exhausted(&clock_at(2000.0)),
            Some(RepairLimitKind::TimeBudget)
        );
    }

    #[test]
    fn time_budget_is_exhausted_by_an_expired_qc_deadline_even_when_the_injected_clock_lags() {
        let limits = RepairLimits::new(None, Some(1000.0)).unwrap();
        let budget = RepairBudget::new(limits, &clock_at(0.0));
        let _deadline = crate::deadline::install(Some(crate::clock::now_ms() - 1.0));
        assert_eq!(
            budget.exhausted(&clock_at(0.0)),
            Some(RepairLimitKind::TimeBudget)
        );
    }

    #[test]
    fn expired_qc_deadline_is_ignored_without_a_time_budget() {
        let limits = RepairLimits::new(Some(3), None).unwrap();
        let budget = RepairBudget::new(limits, &clock_at(0.0));
        let _deadline = crate::deadline::install(Some(crate::clock::now_ms() - 1.0));
        assert_eq!(budget.exhausted(&clock_at(0.0)), None);
    }

    #[test]
    fn deadline_is_derived_from_the_time_budget_only() {
        let now = crate::clock::now_ms();
        let timed = RepairBudget::new(RepairLimits::new(None, Some(2.0)).unwrap(), &clock_at(0.0));
        let deadline = timed.deadline_ms().expect("time budget configured");
        assert!(deadline >= now + 2000.0 && deadline < now + 2000.0 + 5000.0);
        let untimed = RepairBudget::new(RepairLimits::new(Some(3), None).unwrap(), &clock_at(0.0));
        assert_eq!(untimed.deadline_ms(), None);
    }

    #[test]
    fn new_rejects_both_bounds_none() {
        assert!(RepairLimits::new(None, None).is_err());
    }
}
