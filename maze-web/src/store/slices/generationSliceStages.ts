import type { StateCreator } from "zustand";
import { QC_PROBLEM_CATEGORY } from "../storeTypes";
import type { MazeStore, GenerationActions } from "../storeTypes";
import { debugStaleOf } from "../storeHelpers";
import { newStage, newScenarioStage, nextStageIndex, withoutProblems, resolvedByEdit } from "./generationSliceHelpers";

type StagesSliceKeys =
  | "addStage" | "addScenarioStage" | "renameStage" | "removeStage" | "moveStage" | "reorderStage" | "toggleStageDisabled" | "toggleStageCollapsed"
  | "setStrategyParam" | "setRuleParam";

export const createGenerationStagesSlice: StateCreator<MazeStore, [], [], Pick<GenerationActions, StagesSliceKeys>> = (set) => ({
  // Default name index is the highest "Stage N" suffix seen among current stages, not
  // `stages.length` — using length alone can reproduce an already-used name after a stage in
  // the middle was removed (e.g. remove "Stage 2" out of ["Waypoints", "Stage 2", "Stage 3"],
  // then Add stage would otherwise mint another "Stage 3").
  addStage: () => set((state) => {
    return { stages: [...state.stages, newStage(nextStageIndex(state.stages))] };
  }),

  addScenarioStage: () => set((state) => ({
    stages: [...state.stages, newScenarioStage(state.stages)],
    debugStale: debugStaleOf(state),
  })),

  renameStage: (stageId, name) => set((state) => {
    const trimmed = name.trim();
    if (trimmed === "") return {};
    return { stages: state.stages.map((s) => s.id === stageId ? { ...s, name: trimmed } : s) };
  }),

  // Removes the stage and every rule it holds (cascading delete) — same "explicit, confirmed
  // destructive action" pattern as `removeRule` (RulesColumn gates this behind a ConfirmModal,
  // whose message calls out that member rules are removed too when the stage isn't empty). No
  // "last remaining stage" restriction — `stages` can legitimately be empty (see
  // `appendRuleToStage`, which creates a fresh one on demand if a rule needs a home and none
  // exists).
  removeStage: (stageId) => set((state) => {
    const stage = state.stages.find((s) => s.id === stageId);
    if (!stage) return {};
    const removedRuleIds = new Set(stage.ruleIds);
    return {
      stages: state.stages.filter((s) => s.id !== stageId),
      rules: state.rules.filter((r) => !removedRuleIds.has(r.id)),
      debugStale: debugStaleOf(state),
    };
  }),

  moveStage: (stageId, direction) => set((state) => {
    const idx = state.stages.findIndex((s) => s.id === stageId);
    const swapWith = direction === "up" ? idx - 1 : idx + 1;
    if (idx === -1 || swapWith < 0 || swapWith >= state.stages.length) return {};
    const stages = [...state.stages];
    [stages[idx], stages[swapWith]] = [stages[swapWith], stages[idx]];
    return { stages, debugStale: debugStaleOf(state) };
  }),

  // Drag-and-drop placement (GitHub issue #39): moves the whole stage (rules intact) to `index`
  // in `stages` order, clamped; never creates a stage.
  reorderStage: (stageId, index) => set((state) => {
    const from = state.stages.findIndex((s) => s.id === stageId);
    if (from === -1) return {};
    const stages = [...state.stages];
    const [moved] = stages.splice(from, 1);
    stages.splice(Math.max(0, Math.min(index, stages.length)), 0, moved);
    return { stages, debugStale: debugStaleOf(state) };
  }),

  toggleStageDisabled: (stageId) => set((state) => ({
    stages: state.stages.map((s) => s.id === stageId ? { ...s, disabled: !s.disabled } : s),
    debugStale: debugStaleOf(state),
  })),

  toggleStageCollapsed: (stageId) => set((state) => ({
    stages: state.stages.map((s) => s.id === stageId ? { ...s, collapsed: !s.collapsed } : s),
  })),

  setStrategyParam: (ruleId, paramId, value) => set((state) => ({
    rules: state.rules.map((r) => r.id === ruleId ? withoutProblems({ ...r, strategyParams: { ...r.strategyParams, [paramId]: value } }, resolvedByEdit("strategy", paramId)) : r),
    debugStale: debugStaleOf(state),
  })),

  setRuleParam: (ruleId, paramId, value) => set((state) => ({
    rules: state.rules.map((r) => r.id === ruleId
      ? withoutProblems({ ...r, params: { ...r.params, [paramId]: value } }, (p) => p.paramId === paramId && QC_PROBLEM_CATEGORY[p.code] === "needs_reconfiguration")
      : r),
    debugStale: debugStaleOf(state),
  })),
});
