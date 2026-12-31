import { describe, it, expect, vi, beforeEach } from "vitest";

// A grid element draws the mode's backdrop through `ModeBackdrop`, the same layer a maze area uses (GitHub issue #1126).

const log: string[] = [];
const viewports: number[][] = [];

vi.mock("pixi.js", () => {
  class Container {
    position = { x: 0, y: 0, set(x: number, y: number) { this.x = x; this.y = y; } };
    addChild() {}
    destroy() {}
  }
  return { Container };
});

vi.mock("../pixi/imageExport/modeRendererFactory", () => ({
  createModeRenderer: (mode: string) => {
    log.push(`create:${mode}`);
    return {
      setRenderPass: (pass: string) => { log.push(`pass:${pass}`); },
      prepareForExport: () => { log.push("prepareForExport"); },
      onViewportChanged: (...v: number[]) => { viewports.push(v); },
      destroy: () => { log.push("destroy"); },
    };
  },
}));

const { useMazeStore } = await import("../store/mazeStore");
const { gridDisplay } = await import("../pixi/imageExport/gridDisplay");

beforeEach(() => {
  log.length = 0;
  viewports.length = 0;
});

describe("grid element backdrop", () => {
  it("makes the mode's renderer draw at once only when prepared for the export, also when it is built later", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls" } as never);
    const live = gridDisplay({ offset: { x: 0, y: 0 } } as never);
    live.onViewportChanged!(0, 0, 400, 300, 1);
    expect(log).not.toContain("prepareForExport");

    log.length = 0;
    const exported = gridDisplay({ offset: { x: 0, y: 0 } } as never);
    exported.prepareForExport!();
    exported.onViewportChanged!(0, 0, 400, 300, 1);
    expect(log).toEqual(["create:vector_by_walls", "pass:backdrop", "prepareForExport"]);

    // A renderer that already exists is switched too.
    log.length = 0;
    const late = gridDisplay({ offset: { x: 0, y: 0 } } as never);
    late.onViewportChanged!(0, 0, 400, 300, 1);
    late.prepareForExport!();
    expect(log).toEqual(["create:vector_by_walls", "pass:backdrop", "prepareForExport"]);
  });

  it("draws the mode's backdrop pass, once per mode, under the viewport shifted by its offset", () => {
    useMazeStore.setState({ activeRenderMode: "vector_by_walls" } as never);
    const display = gridDisplay({ offset: { x: 10, y: 20 } } as never);
    display.onViewportChanged!(-100, -50, 400, 300, 2);
    display.onViewportChanged!(-100, -50, 400, 300, 2);
    expect(log).toEqual(["create:vector_by_walls", "pass:backdrop"]);
    expect(viewports.at(-1)).toEqual([-80, -10, 400, 300, 2]);
    expect(display.position).toMatchObject({ x: 10, y: 20 });

    useMazeStore.setState({ activeRenderMode: "vector_by_corridors" } as never);
    display.onViewportChanged!(-100, -50, 400, 300, 2);
    expect(log.slice(2)).toEqual(["destroy", "create:vector_by_corridors", "pass:backdrop"]);

    useMazeStore.setState({ activeRenderMode: null } as never);
    display.onViewportChanged!(-100, -50, 400, 300, 2);
    expect(log.at(-1)).toBe("destroy");
  });
});
