import { beforeEach, describe, expect, it, vi } from "vitest";

const displays: { destroy: ReturnType<typeof vi.fn> }[] = [];
const imageDisplay = vi.fn((_: unknown) => {
  const display = { destroy: vi.fn() };
  displays.push(display);
  return display;
});

vi.mock("pixi.js", () => {
  class FakeContainer {
    children: unknown[] = [];
    addChild(...c: unknown[]) { this.children.push(...c); }
    removeChildren() { return this.children.splice(0); }
    destroy = vi.fn();
  }
  return { Container: FakeContainer };
});
vi.mock("../pixi/imageExport/imageDisplay", () => ({ imageDisplay: (args: unknown) => imageDisplay(args) }));

import { BackdropImageLayer } from "../pixi/imageExport/backdropImage";
import { IMAGE_LOADED_EVENT } from "../composition/imageSource";

const settings = { backdropUrl: "a.png", backdropFit: "fit" as const };
const onLoaded = vi.fn();
const frame = { minX: 10, minY: 20, maxX: 110, maxY: 70 };

describe("BackdropImageLayer", () => {
  beforeEach(() => {
    displays.length = 0;
    imageDisplay.mockClear();
    onLoaded.mockClear();
  });

  it("draws the picture over the frame with the chosen fit", () => {
    const layer = new BackdropImageLayer(onLoaded);
    layer.render(settings, frame);
    expect(imageDisplay).toHaveBeenCalledWith({ x: 10, y: 20, width: 100, height: 50, url: "a.png", fit: "fit" });
    expect(layer.container.children).toHaveLength(1);
  });

  it.each([
    ["without a url", { ...settings, backdropUrl: "" }, frame],
    ["without a frame", settings, null],
    ["an empty frame", settings, { minX: 0, minY: 0, maxX: 0, maxY: 5 }],
    ["a non-finite frame", settings, { minX: 0, minY: 0, maxX: Infinity, maxY: 5 }],
  ])("draws nothing when %s", (_name, s, f) => {
    const layer = new BackdropImageLayer(onLoaded);
    layer.render(s, f);
    expect(layer.container.children).toHaveLength(0);
  });

  it("replaces the previous picture on every render and destroys it", () => {
    const layer = new BackdropImageLayer(onLoaded);
    layer.render(settings, frame);
    layer.render(settings, frame);
    expect(layer.container.children).toHaveLength(1);
    expect(displays[0].destroy).toHaveBeenCalledWith({ children: true });
  });

  it("clears the picture when the backdrop is removed", () => {
    const layer = new BackdropImageLayer(onLoaded);
    layer.render(settings, frame);
    layer.render({ ...settings, backdropUrl: "" }, frame);
    expect(layer.container.children).toHaveLength(0);
  });

  it("calls onLoaded when its own picture loads, only while a backdrop is set and the layer is alive", () => {
    const own = vi.fn(); // layers of the other tests stay subscribed
    const layer = new BackdropImageLayer(own);
    const loaded = (url: string) => window.dispatchEvent(new CustomEvent(IMAGE_LOADED_EVENT, { detail: { url } }));
    loaded("a.png");
    expect(own).not.toHaveBeenCalled();
    layer.render(settings, frame);
    loaded("other.png");
    expect(own).not.toHaveBeenCalled();
    loaded("a.png");
    expect(own).toHaveBeenCalledTimes(1);
    layer.destroy();
    loaded("a.png");
    expect(own).toHaveBeenCalledTimes(1);
  });
});
