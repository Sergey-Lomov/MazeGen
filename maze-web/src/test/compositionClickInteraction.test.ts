import { describe, expect, it, vi } from "vitest";
import { SceneInteraction } from "../pixi/SceneInteraction";
import { useMazeStore } from "../store/mazeStore";

function setup(prepare: (x: number, y: number) => () => void) {
  const stageHandlers: Record<string, (event?: any) => void> = {};
  const interaction = new SceneInteraction({
    app: {
      stage: { interactive: false, hitArea: null, on: vi.fn((event: string, handler: (event?: any) => void) => { stageHandlers[event] = handler; }) },
      canvas: { addEventListener: vi.fn(), removeEventListener: vi.fn(), getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) },
      screen: { width: 100, height: 100 },
    } as any,
    viewport: { x: 0, y: 0, scale: { x: 1, y: 1 } } as any,
    getFieldEditController: () => ({}) as any,
    fieldEditorOverlay: {} as any,
    getController: () => null,
    getHoverProvider: () => ({ getHoverInfo: () => null }),
    onHoverChanged: vi.fn(),
    onViewportChanged: vi.fn(),
    onResetZoom: vi.fn(),
    prepareCompositionClick: prepare,
  });
  return { stageHandlers, interaction };
}

describe("canvas click on the export composition (GitHub issue #1102)", () => {
  it("applies the selection prepared at the press only when the release is a click, not a drag", () => {
    useMazeStore.setState({ openCard: "image_export" } as never);
    const applied = vi.fn();
    const prepare = vi.fn(() => applied);
    const { stageHandlers, interaction } = setup(prepare);

    stageHandlers.pointerdown({ globalX: 10, globalY: 10, button: 0 });
    stageHandlers.pointerup({ globalX: 12, globalY: 11, button: 0 });
    expect(prepare).toHaveBeenCalledWith(10, 10);
    expect(applied).toHaveBeenCalledTimes(1);

    stageHandlers.pointerdown({ globalX: 10, globalY: 10, button: 0 });
    stageHandlers.pointermove({ globalX: 40, globalY: 40, buttons: 1 });
    stageHandlers.pointerup({ globalX: 40, globalY: 40, button: 0 });
    expect(applied).toHaveBeenCalledTimes(1);
    interaction.destroy();
  });

  it("ignores other buttons and other cards", () => {
    const applied = vi.fn();
    const prepare = vi.fn(() => applied);
    const { stageHandlers, interaction } = setup(prepare);

    useMazeStore.setState({ openCard: "image_export" } as never);
    stageHandlers.pointerdown({ globalX: 10, globalY: 10, button: 2 });
    stageHandlers.pointerup({ globalX: 10, globalY: 10, button: 2 });
    useMazeStore.setState({ openCard: "generation" } as never);
    stageHandlers.pointerdown({ globalX: 10, globalY: 10, button: 0 });
    stageHandlers.pointerup({ globalX: 10, globalY: 10, button: 0 });
    expect(prepare).not.toHaveBeenCalled();
    expect(applied).not.toHaveBeenCalled();
    interaction.destroy();
  });
});
