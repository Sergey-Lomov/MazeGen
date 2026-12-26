import { useEffect, type ReactNode } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { ToolIconButton } from "../ToolIconButton";
import { ToggleRow } from "../ToggleRow";
import { Button } from "../Button";
import { PanelHost } from "../PanelHost";
import { Stack } from "../Layout";
import { ToolGlyph } from "./ToolGlyph";
import type { ScenarioTool } from "../../store/scenarioTypes";
import { SCENARIO_KIND_UI } from "../../scenario/scenarioKindUi";
import { scenarioToolForShortcut, scenarioToolShortcut } from "../../scenario/scenarioShortcuts";
import { hasOpenModal } from "../Modal";
import { claimEscape, escapePriority } from "../../keyboard/escapeResponder";
import { claimHotkeys } from "../../keyboard/hotkeyClaims";
import { blurActiveElement } from "../../pixi/toolShortcuts";
import { spacing } from "../../styles/theme";
import * as m from "~/paraglide/messages";

type Tool = NonNullable<ScenarioTool>;

/** Pictograms drawn from the maze render style like the preset editor's (`toolGlyphs.ts`); the link tool is the arrow of a map link. */
const TOOL_ICON: Record<Tool, ReactNode> = {
  start: <ToolGlyph tool="scenario_start" />,
  finish: <ToolGlyph tool="scenario_finish" />,
  node_event: <ToolGlyph tool="scenario_node_event" />,
  passage_event: <ToolGlyph tool="scenario_passage_event" />,
  passage_condition: <ToolGlyph tool="scenario_passage_condition" />,
  link: <ToolGlyph tool="scenario_link" />,
};

const TOOLS: readonly Tool[] = ["start", "finish", "node_event", "passage_event", "passage_condition", "link"];

/** Body of the Scenario map card (GitHub issue #1158): the toolset of the map drawn on the main canvas by `ScenarioCanvas`. A component tool
 *  stays picked and places one component per click on the map; Escape drops the tool, and the hotkeys pick or drop it. */
export function ScenarioFeature() {
  const tool = useMazeStore((s) => s.scenarioTool);
  const setTool = useMazeStore((s) => s.setScenarioTool);
  const snap = useMazeStore((s) => s.scenarioSnap);
  const setSnap = useMazeStore((s) => s.setScenarioSnap);
  const replacePanels = useMazeStore((s) => s.replacePanels);

  // A tool picked does not outlive the card.
  useEffect(() => () => setTool(null), [setTool]);

  useEffect(() => {
    if (tool === null) return;
    return claimEscape(() => {
      setTool(null);
      blurActiveElement();
      return true;
    }, escapePriority.transient);
  }, [tool, setTool]);

  useEffect(() => claimHotkeys({
    onDown: (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat || hasOpenModal()) return false;
      const picked = scenarioToolForShortcut(e);
      if (picked === undefined) return false;
      setTool(useMazeStore.getState().scenarioTool === picked ? null : picked);
      return true;
    },
  }), [setTool]);

  return (
    <Stack gap="groupGap">
      <div style={{ display: "flex", flexWrap: "wrap", gap: spacing.itemGap }}>
        {TOOLS.map((t) => (
          <ToolIconButton
            key={t}
            selected={tool === t}
            title={t === "link" ? m["scenario_map.link_tool"]() : SCENARIO_KIND_UI[t].addLabel()}
            description={t === "link" ? m["scenario_map.link_tool_description"]() : m["scenario_map.place_description"]()}
            shortcut={scenarioToolShortcut(t)}
            onClick={() => setTool(tool === t ? null : t)}
          >
            {TOOL_ICON[t]}
          </ToolIconButton>
        ))}
      </div>
      <ToggleRow label={m["scenario_map.snap"]()} checked={snap} onChange={setSnap} />
      <Button variant="secondary" layoutStyle={{ width: "100%" }} onClick={() => replacePanels("scenario-variables", {})}>{m["scenario_map.variables"]()}</Button>
      <PanelHost feature="scenario_map" />
    </Stack>
  );
}
