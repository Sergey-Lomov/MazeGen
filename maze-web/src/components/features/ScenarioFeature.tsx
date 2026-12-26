import { useEffect, type ReactNode } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { ToolIconButton } from "../ToolIconButton";
import { ToggleRow } from "../ToggleRow";
import { Button } from "../Button";
import { PanelHost } from "../PanelHost";
import { ConfirmModal } from "../ConfirmModal";
import { WarningsSection } from "../WarningsSection";
import { useScenarioWarnings } from "./useScenarioWarnings";
import { Stack } from "../Layout";
import { ToolGlyph } from "./ToolGlyph";
import type { ScenarioTool } from "../../store/scenarioTypes";
import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import { canAddComponent } from "../../scenario/scenarioModel";
import { scenarioMapOf } from "../../store/slices/scenarioSlice";
import { scenarioToolForShortcut, scenarioToolShortcut } from "../../scenario/scenarioShortcuts";
import { hasOpenModal } from "../Modal";
import { claimEscape, escapePriority } from "../../keyboard/escapeResponder";
import { claimHotkeys } from "../../keyboard/hotkeyClaims";
import { blurActiveElement } from "../../pixi/toolShortcuts";
import { spacing } from "../../styles/theme";
import * as m from "~/paraglide/messages";

type Tool = NonNullable<ScenarioTool>;

/** Pictograms drawn from the maze render style like the preset editor's (`toolGlyphs.ts`); the route constraint tool is the arrow of a map route constraint. */
const TOOL_ICON: Record<Tool, ReactNode> = {
  start: <ToolGlyph tool="scenario_start" />,
  finish: <ToolGlyph tool="scenario_finish" />,
  node_event: <ToolGlyph tool="scenario_node_event" />,
  passage_event: <ToolGlyph tool="scenario_passage_event" />,
  passage_condition: <ToolGlyph tool="scenario_passage_condition" />,
  route_constraint: <ToolGlyph tool="scenario_route_constraint" />,
};

const TOOLS: readonly Tool[] = ["start", "finish", "node_event", "passage_event", "passage_condition", "route_constraint"];

/** Body of the Scenario map card (GitHub issue #1158): the toolset of the map drawn on the main canvas by `ScenarioCanvas`. A component tool
 *  stays picked and places one component per click on the map; Escape cancels the route constraint being drawn, then drops the tool, and the hotkeys pick or drop it. */
export function ScenarioFeature() {
  const tool = useMazeStore((s) => s.scenarioTool);
  const setTool = useMazeStore((s) => s.setScenarioTool);
  // One start and one finish are supported for now: their tools are off while the map has one.
  const blockedKinds = useMazeStore((s) => (["start", "finish"] as const).filter((kind) => !canAddComponent(scenarioMapOf(s), kind)).join(","));
  const components = useMazeStore((s) => s.scenarioComponents);
  const removalId = useMazeStore((s) => s.scenarioRemovalRequest);
  const confirmRemoval = useMazeStore((s) => s.confirmRemoveScenarioComponent);
  const cancelRemoval = useMazeStore((s) => s.cancelRemoveScenarioComponent);
  const scenarioEditConfirmation = useMazeStore((s) => s.scenarioEditConfirmation);
  const confirmScenarioEdit = useMazeStore((s) => s.confirmScenarioEdit);
  const cancelScenarioEdit = useMazeStore((s) => s.cancelScenarioEdit);
  const constraintRemovalId = useMazeStore((s) => s.scenarioRouteConstraintRemovalRequest);
  const confirmConstraintRemoval = useMazeStore((s) => s.confirmRemoveScenarioRouteConstraint);
  const cancelConstraintRemoval = useMazeStore((s) => s.cancelRemoveScenarioRouteConstraint);
  const snap = useMazeStore((s) => s.scenarioSnap);
  const setSnap = useMazeStore((s) => s.setScenarioSnap);
  const replacePanels = useMazeStore((s) => s.replacePanels);

  const componentById = new Map(components.map((c) => [c.id, c]));
  const warnings = useScenarioWarnings();

  // A tool picked does not outlive the card.
  useEffect(() => () => setTool(null), [setTool]);

  useEffect(() => {
    if (tool === null) return;
    return claimEscape(() => {
      // A route constraint being drawn is cancelled first; the tool goes with the next press.
      if (useMazeStore.getState().scenarioRouteConstraintSource !== null) setTool(tool);
      else setTool(null);
      blurActiveElement();
      return true;
    }, escapePriority.transient);
  }, [tool, setTool]);

  useEffect(() => claimHotkeys({
    onDown: (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || hasOpenModal()) return false;
      const picked = scenarioToolForShortcut(e);
      if (picked === undefined) return false;
      if (picked !== "route_constraint" && !canAddComponent(scenarioMapOf(useMazeStore.getState()), picked)) return false;
      setTool(useMazeStore.getState().scenarioTool === picked ? null : picked);
      return true;
    },
  }), [setTool]);

  return (
    <Stack gap="groupGap">
      <WarningsSection warnings={warnings} testId="scenario-warnings" />
      <div style={{ display: "flex", flexWrap: "wrap", gap: spacing.itemGap }}>
        {TOOLS.map((t) => (
          <ToolIconButton
            key={t}
            selected={tool === t}
            title={t === "route_constraint" ? m["scenario_map.route_constraint_tool"]() : SCENARIO_KIND_UI[t].addLabel()}
            description={t === "route_constraint" ? m["scenario_map.route_constraint_tool_description"]() : m["scenario_map.place_description"]()}
            shortcut={scenarioToolShortcut(t)}
            disabled={blockedKinds.split(",").includes(t)}
            disabledReason={m["scenario_map.single_waypoint_hint"]()}
            onClick={() => setTool(tool === t ? null : t)}
          >
            {TOOL_ICON[t]}
          </ToolIconButton>
        ))}
      </div>
      <ToggleRow label={m["scenario_map.snap"]()} checked={snap} onChange={setSnap} />
      <Button variant="secondary" layoutStyle={{ width: "100%" }} onClick={() => replacePanels("scenario-variables", {})}>{m["scenario_map.variables"]()}</Button>
      <PanelHost feature="scenario_map" />
      {removalId !== null && (
        <ConfirmModal
          message={m["scenario_map.confirm_remove"]({ name: componentById.get(removalId)?.name ?? removalId })}
          onConfirm={confirmRemoval}
          onCancel={cancelRemoval}
        />
      )}
      {scenarioEditConfirmation !== null && (
        <ConfirmModal message={m["scenario_map.reset_generation_warning"]()} onConfirm={confirmScenarioEdit} onCancel={cancelScenarioEdit} />
      )}
      {constraintRemovalId !== null && (
        <ConfirmModal message={m["scenario_map.confirm_remove_route_constraint"]()} onConfirm={confirmConstraintRemoval} onCancel={cancelConstraintRemoval} />
      )}
    </Stack>
  );
}
