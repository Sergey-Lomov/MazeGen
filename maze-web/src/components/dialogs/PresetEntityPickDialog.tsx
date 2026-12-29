import { useMemo } from "react";
import { useMazeStore } from "../../store/mazeStore";
import { EntityChoiceDialog } from "./EntityChoiceDialog";
import { formatTargetLabel } from "../../domain/targetLabel";
import { presetEntitiesForPurpose } from "../../domain/entityToolKinds";
import { presetSideEntities } from "../../domain/presetSideEntities";
import { presetEntityChoiceRows, presetEntityRowKey, usePresetPointEntities } from "./usePresetPointEntities";
import * as m from "~/paraglide/messages";

interface Props {
  onClose: () => void;
}

/** Element picker of the preset move and settings tools (GitHub issue #748), shown when a cell holds
 *  more than one element the tool can act on. A split tile lists the elements of all its nodes. */
export function PresetEntityPickDialog({ onClose }: Props) {
  const prompt = useMazeStore((s) => s.presetEntityPickPrompt);
  const choose = useMazeStore((s) => s.choosePresetEntityPick);
  const floorCount = useMazeStore((s) => s.floors.length);
  const target = useMemo(
    () => (prompt && !prompt.side ? { point: prompt.point, level: prompt.level, scope: { kind: "point_all" as const } } : null),
    [prompt],
  );
  const allEntities = usePresetPointEntities(target);
  const scenarioComponents = useMazeStore((s) => s.scenarioComponents);
  const presetConnections = useMazeStore((s) => s.presetConnections);
  const presetActiveSplitNode = useMazeStore((s) => s.presetActiveSplitNode);

  if (!prompt) return null;
  // A side holds passage components and a one-way edge: both are always movable and configurable (GitHub issue #1176).
  const entities = prompt.side
    ? presetSideEntities({ scenarioComponents, presetConnections, presetActiveSplitNode }, { key: "", from: prompt.point, to: prompt.side }, prompt.level)
    : presetEntitiesForPurpose(prompt.purpose, allEntities);
  if (entities.length === 0) {
    onClose();
    return null;
  }
  const coordsOf = (point: [number, number]) => formatTargetLabel(point, prompt.level ?? 0, floorCount > 1, undefined);
  const coords = prompt.side ? `${coordsOf(prompt.point)} / ${coordsOf(prompt.side)}` : coordsOf(prompt.point);
  const isMove = prompt.purpose === "move";
  return <EntityChoiceDialog
    title={isMove ? m["tools.pick_move_title"]({ coords }) : m["tools.pick_settings_title"]({ coords })}
    hint={isMove ? m["tools.pick_move_hint"]() : m["tools.pick_settings_hint"]()}
    rows={presetEntityChoiceRows(entities)}
    onSelect={(row) => {
      const entity = entities.find((e) => presetEntityRowKey(e) === row.key);
      if (entity) choose(entity);
    }}
    onClose={onClose}
    compact
  />;
}
