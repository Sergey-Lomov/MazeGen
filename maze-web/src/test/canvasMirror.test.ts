import { describe, it, expect, afterEach } from "vitest";
import { CanvasMirror, isCanvasMirrored, mirrorRegionColumns } from "../pixi/imageExport/CanvasMirror";
import { isPrintMirrorOn } from "../pixi/imageExport/mirrorCanvas";
import { DEFAULT_PNG_EXPORT_SETTINGS } from "../store/slices/imageExportDefaults";
import { useMazeStore } from "../store/mazeStore";
import type { PngExportSettings } from "../store/storeTypes";

function settings(outputMode: PngExportSettings["outputMode"], mirror: boolean): PngExportSettings {
  return { ...DEFAULT_PNG_EXPORT_SETTINGS, outputMode, print: { ...DEFAULT_PNG_EXPORT_SETTINGS.print, mirror } };
}

describe("mirror switch (GitHub issue #1112)", () => {
  it("applies only to the print sheet", () => {
    expect(isPrintMirrorOn(settings("print", true))).toBe(true);
    expect(isPrintMirrorOn(settings("print", false))).toBe(false);
    expect(isPrintMirrorOn(settings("digital", true))).toBe(false);
  });

  it("flips the canvas only on the export card", () => {
    const on = settings("print", true);
    expect(isCanvasMirrored({ openCard: "image_export", pngExportSettings: on } as Parameters<typeof isCanvasMirrored>[0])).toBe(true);
    expect(isCanvasMirrored({ openCard: "field_setup", pngExportSettings: on } as Parameters<typeof isCanvasMirrored>[0])).toBe(false);
  });

  it("setPrintMirror writes the print setting only", () => {
    const before = useMazeStore.getState().pngExportSettings;
    useMazeStore.getState().setPrintMirror(true);
    const after = useMazeStore.getState().pngExportSettings;
    expect(after.print.mirror).toBe(true);
    expect({ ...after.print, mirror: false }).toEqual({ ...before.print, mirror: false });
    useMazeStore.getState().setPrintMirror(before.print.mirror);
  });
});

describe("mirrorRegionColumns", () => {
  it("reverses columns of each row and moves the centre", () => {
    // 3x1 region: pixels A B C, centre on A (x = 0).
    const pixels = new Uint8ClampedArray([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
    const out = mirrorRegionColumns({ pixels, width: 3, height: 1, centerX: 0, centerY: 0 });
    expect(Array.from(out.pixels)).toEqual([3, 3, 3, 3, 2, 2, 2, 2, 1, 1, 1, 1]);
    expect(out.centerX).toBe(2);
  });
});

describe("CanvasMirror", () => {
  const original = useMazeStore.getState();
  let mirror: CanvasMirror | null = null;
  afterEach(() => {
    mirror?.destroy();
    mirror = null;
    useMazeStore.setState({ openCard: original.openCard, pngExportSettings: original.pngExportSettings });
  });

  function fakeApp() {
    const events = { mapPositionToPoint: (p: { x: number; y: number }, x: number, y: number) => { p.x = x; p.y = y; } };
    const canvas = { style: { transform: "" }, getBoundingClientRect: () => ({ left: 100, right: 500 }) };
    return { app: { renderer: { events }, screen: { width: 400 }, canvas } as never, events, canvas };
  }

  it("flips the element, the pointer mapping and clientX while mirrored, and restores them after", () => {
    const { app, events, canvas } = fakeApp();
    mirror = new CanvasMirror(app);
    expect(mirror.isMirrored()).toBe(false);
    expect(mirror.mirrorClientX(150)).toBe(150);

    useMazeStore.setState({ openCard: "image_export", pngExportSettings: settings("print", true) });
    expect(mirror.isMirrored()).toBe(true);
    expect(canvas.style.transform).toBe("scaleX(-1)");
    expect(mirror.mirrorClientX(150)).toBe(450);
    const point = { x: 0, y: 0 };
    events.mapPositionToPoint(point, 50, 7);
    expect(point).toEqual({ x: 350, y: 7 });

    useMazeStore.setState({ pngExportSettings: settings("print", false) });
    expect(canvas.style.transform).toBe("");
    events.mapPositionToPoint(point, 50, 7);
    expect(point.x).toBe(50);
  });
});
