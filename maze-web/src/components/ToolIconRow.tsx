import type React from "react";
import { ToolIconButton, type ShortcutKey } from "./ToolIconButton";
import { ToolGlyph } from "./features/ToolGlyph";
import type { ToolGlyphKey } from "../pixi/renderers/toolGlyphs";
import { spacing } from "../styles/theme";

type ToolDefinition<T extends string> =
  | readonly [T, string, string?]
  | readonly [T, string, string, readonly ShortcutKey[]];

interface Props<T extends string> {
  tools: readonly ToolDefinition<T>[];
  activeTool: T;
  onPick: (tool: T) => void;
  glyphFor?: (tool: T) => ToolGlyphKey;
  isDanger?: (tool: T) => boolean;
  shortcutFor?: (tool: T) => readonly ShortcutKey[] | undefined;
}

/** Generic tool-button row shared by preset and post-edit feature catalogs. */
export function ToolIconRow<T extends string>({ tools, activeTool, onPick, glyphFor, isDanger, shortcutFor }: Props<T>) {
  return (
    <div style={styles.row}>
      {tools.map(([tool, title, description, descriptionShortcut]) => (
        <ToolIconButton
          key={tool}
          selected={activeTool === tool}
          danger={isDanger?.(tool) ?? false}
          title={title}
          description={description}
          descriptionShortcut={descriptionShortcut}
          shortcut={shortcutFor?.(tool)}
          onClick={() => onPick(tool)}
        >
          <ToolGlyph tool={glyphFor?.(tool) ?? tool as ToolGlyphKey} />
        </ToolIconButton>
      ))}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  row: { display: "flex", flexWrap: "wrap", gap: spacing.itemGap },
};
