import { describe, expect, it, vi } from "vitest";

vi.mock("pixi.js", () => {
  class FakeContainer {
    children: unknown[] = [];
    addChild(...c: unknown[]) { this.children.push(...c); }
    destroy = vi.fn();
  }
  class FakeGraphics {
    blendMode = "normal";
    cleared = 0;
    destroy = vi.fn();
    clear() { this.cleared++; return this; }
  }
  return { Container: FakeContainer, Graphics: FakeGraphics };
});

const marker = vi.hoisted(() => ({
  drawMarkerShape: vi.fn(),
  drawMarkerBorderRing: vi.fn(),
  drawMarkerWithBorder: vi.fn(),
  borderCompensatedRadius: vi.fn(() => 7),
}));
vi.mock("../domain/renderers/markerShapes", () => marker);

import { Container } from "pixi.js";
import { GapGraphics, drawEmptyMarker } from "../pixi/renderers/gapLayers";

type Fake = { blendMode: string; cleared: number; destroy: ReturnType<typeof vi.fn> };

describe("GapGraphics", () => {
  it("without erase keeps one layer for ink and gaps", () => {
    const surface = new GapGraphics(new Container(), false);
    expect(surface.gap()).toBe(surface.ink());
    expect(surface.erases).toBe(false);
  });

  it("with erase starts a new layer whenever the kind changes, in drawing order", () => {
    const surface = new GapGraphics(new Container(), true);
    const first = surface.ink();
    const cut = surface.gap();
    expect(cut).not.toBe(first);
    expect((cut as unknown as Fake).blendMode).toBe("erase");
    expect(surface.gap()).toBe(cut);
    const second = surface.ink();
    expect(second).not.toBe(first);
    expect((second as unknown as Fake).blendMode).toBe("normal");
    expect(surface.ink()).toBe(second);
  });

  it("drawEmptyMarker paints the empty fill in the floor colour without erase", () => {
    const surface = new GapGraphics(new Container(), false);
    drawEmptyMarker(surface, "circle", 1, 2, 10, false, 0xaaaaaa, 0x111111, 2);
    expect(marker.drawMarkerWithBorder).toHaveBeenCalledWith(surface.ink(), "circle", 1, 2, 10, false, 0xaaaaaa, 0x111111, 2);
    expect(marker.drawMarkerBorderRing).not.toHaveBeenCalled();
  });

  it("drawEmptyMarker cuts the fill out and draws only the border ring with erase", () => {
    marker.drawMarkerWithBorder.mockClear();
    const surface = new GapGraphics(new Container(), true);
    const fill = { fill: vi.fn() };
    vi.spyOn(surface, "gap").mockReturnValue(fill as never);
    drawEmptyMarker(surface, "circle", 1, 2, 10, false, 0xaaaaaa, 0x111111, 2);
    expect(marker.drawMarkerWithBorder).not.toHaveBeenCalled();
    expect(marker.drawMarkerShape).toHaveBeenCalledWith(fill, "circle", 1, 2, 7, false);
    expect(fill.fill).toHaveBeenCalledWith(0xffffff);
    expect(marker.drawMarkerBorderRing).toHaveBeenCalledWith(surface.ink(), "circle", 1, 2, 10, false, 0x111111, 2);
  });

  it("clear keeps the first layer and drops the others", () => {
    const surface = new GapGraphics(new Container(), true);
    const first = surface.ink();
    const cut = surface.gap();
    surface.clear();
    expect((first as unknown as Fake).cleared).toBe(1);
    expect((cut as unknown as Fake).destroy).toHaveBeenCalled();
    expect(surface.ink()).toBe(first);
  });
});
