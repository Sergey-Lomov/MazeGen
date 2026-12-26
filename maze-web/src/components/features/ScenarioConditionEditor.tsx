import type React from "react";
import { Button } from "../Button";
import { IconActionButton } from "../IconActionButton";
import { IntegerRow } from "../IntegerRow";
import { SelectRow } from "../SelectRow";
import { Stack } from "../Layout";
import { ScenarioVariableSelectRow } from "./ScenarioVariableSelectRow";
import { SCENARIO_COMPARE_OPS, defaultScenarioCondition, type ScenarioCompareOp, type ScenarioCondition } from "../../scenario/scenarioModel";
import { indent, spacing, ui } from "../../styles/theme";
import * as m from "~/paraglide/messages";

type ConditionType = ScenarioCondition["type"];

const TYPES: readonly ConditionType[] = ["compare", "all", "any", "not"];

const OP_SYMBOL: Record<ScenarioCompareOp, string> = { lt: "<", le: "<=", gt: ">", ge: ">=", eq: "=", ne: "!=" };

function typeLabel(type: ConditionType): string {
  return { compare: m["scenario_map.cond_compare"], all: m["scenario_map.cond_all"], any: m["scenario_map.cond_any"], not: m["scenario_map.cond_not"] }[type]();
}

/** Switches a node to another type, keeping what carries over: the children of an `all` / `any`, the child of a `not`. */
function withType(node: ScenarioCondition, type: ConditionType): ScenarioCondition {
  if (node.type === type) return node;
  const children = node.type === "all" || node.type === "any" ? node.children : node.type === "not" ? [node.child] : [];
  switch (type) {
    case "compare": return defaultScenarioCondition();
    case "not": return { type: "not", child: children[0] ?? defaultScenarioCondition() };
    default: return { type, children };
  }
}

/** The tree editor of a passage restriction (GitHub issue #1160): a comparison of a variable with a number, or all / any / not over nested conditions. */
export function ScenarioConditionEditor({ node, onChange, onRemove }: {
  node: ScenarioCondition;
  onChange: (node: ScenarioCondition) => void;
  /** Removes this node from its parent; absent for the root. */
  onRemove?: () => void;
}) {
  return (
    <Stack gap="itemGap">
      <SelectRow
        label={m["scenario_map.cond_type"]()}
        value={node.type}
        options={TYPES.map((type) => ({ value: type, label: typeLabel(type) }))}
        onChange={(type) => onChange(withType(node, type))}
        resetButton={onRemove && <IconActionButton action="delete" title={m["scenario_map.cond_remove"]()} onClick={onRemove} />}
      />
      {node.type === "compare" && (
        <div style={styles.nested}>
          <ScenarioVariableSelectRow value={node.variable} onChange={(variable) => onChange({ ...node, variable })} />
          <SelectRow
            label={m["scenario_map.cond_op"]()}
            value={node.op}
            options={SCENARIO_COMPARE_OPS.map((op) => ({ value: op, label: OP_SYMBOL[op] }))}
            onChange={(op) => onChange({ ...node, op })}
          />
          <IntegerRow label={m["scenario_map.cond_value"]()} value={node.value} onChange={(value) => onChange({ ...node, value })} />
        </div>
      )}
      {node.type === "not" && (
        <div style={styles.nested}>
          <ScenarioConditionEditor node={node.child} onChange={(child) => onChange({ ...node, child })} />
        </div>
      )}
      {(node.type === "all" || node.type === "any") && (
        <div style={styles.nested}>
          {node.children.map((child, i) => (
            <div key={i} style={styles.child}>
              <ScenarioConditionEditor
                node={child}
                onChange={(next) => onChange({ ...node, children: node.children.map((c, j) => (j === i ? next : c)) })}
                onRemove={() => onChange({ ...node, children: node.children.filter((_, j) => j !== i) })}
              />
            </div>
          ))}
          <Button variant="secondary" onClick={() => onChange({ ...node, children: [...node.children, defaultScenarioCondition()] })}>
            {m["scenario_map.cond_add"]()}
          </Button>
        </div>
      )}
    </Stack>
  );
}

const styles: Record<string, React.CSSProperties> = {
  nested: { display: "flex", flexDirection: "column", gap: spacing.itemGap, paddingLeft: indent.tree },
  child: { borderLeft: `1px solid ${ui.border.default}`, paddingLeft: spacing.itemGap },
};
