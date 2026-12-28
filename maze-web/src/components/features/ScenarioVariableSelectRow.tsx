import { useMazeStore } from "../../store/mazeStore";
import { SelectRow } from "../SelectRow";
import * as m from "~/paraglide/messages";

/** Select of one of the variables the scenario defines (GitHub issue #1160). A variable not chosen yet shows a placeholder, so a new event
 *  makes the user pick one. */
export function ScenarioVariableSelectRow({ value, onChange }: { value: number; onChange: (variable: number) => void }) {
  const variables = useMazeStore((s) => s.scenarioVariables);
  const known = variables.some((v) => v.id === value);
  return (
    <SelectRow
      label={m["scenario_map.variable"]()}
      value={String(value)}
      options={[
        ...(known ? [] : [{ value: String(value), label: m["scenario_map.variable_choose"](), disabled: true }]),
        ...variables.map((v) => ({ value: String(v.id), label: v.name })),
      ]}
      onChange={(next) => onChange(Number(next))}
    />
  );
}
