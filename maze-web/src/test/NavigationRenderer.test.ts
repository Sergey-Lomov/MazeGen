import { describe, it, expect } from "vitest";
import { Container, Graphics } from "pixi.js";
import { NavigationRenderer } from "../pixi/renderers/NavigationRenderer";
import { DEFAULT_NAVIGATION_SETTINGS } from "../store/slices/imageExportDefaults";
import type { NavigationSettings } from "../store/imageExportTypes";
import type { NavigationLabel } from "../domain/selectors/mazeSelectors/navigationMarkers";

const label: NavigationLabel = { nodeId: 1, level: 0, anchor: [50, 50], pos: [50, 50], index: 0, text: "", color: 0xff0000, shape: "circle" };
const style = (patch: Partial<NavigationSettings>): NavigationSettings => ({ ...DEFAULT_NAVIGATION_SETTINGS, mode: "node", ...patch });

function draw(patch: Partial<NavigationSettings>, labelPatch: Partial<NavigationLabel> = {}): Container {
  const body = new Container();
  new NavigationRenderer(body).render({ labels: [{ ...label, ...labelPatch }], style: style(patch), floorColor: 0xffffff });
  return body.children[0] as Container;
}

const path = (g: Graphics): string => JSON.stringify(g.context.instructions.map((i) => (i.data as { path?: { shapePath: { shapePrimitives: { shape: unknown }[] } } }).path?.shapePath.shapePrimitives.map((p) => p.shape)));
const graphics = (layer: Container): Graphics[] => layer.children.filter((c): c is Graphics => c instanceof Graphics);

describe("NavigationRenderer", () => {
  it("draws the text plate in the shape picked, and no plate for none", () => {
    const rect = graphics(draw({ marking: "decimal", backgroundShape: "rectangle" }, { text: "1" }))[0];
    const none = graphics(draw({ marking: "decimal", backgroundShape: "none" }, { text: "1" })).length;
    const capsule = graphics(draw({ marking: "decimal", backgroundShape: "capsule" }, { text: "1" }))[0];
    const para = graphics(draw({ marking: "decimal", backgroundShape: "parallelogram" }, { text: "1" }))[0];
    expect(none).toBe(0);
    expect(new Set([path(rect), path(capsule), path(para)]).size).toBe(3);
  });

  it("draws the gap ring with the body, so it covers the markers under it", () => {
    const fills = (gap: number) => {
      const g = graphics(draw({ indexing: "minimal", marking: "color", gap }));
      expect(g.length).toBe(1);
      return g[0].context.instructions.length;
    };
    expect(fills(3)).toBe(fills(0) + 1);
  });

  it("reuses one shapes Graphics across renders and keeps it through clear (GitHub issue #1149)", () => {
    const body = new Container();
    const renderer = new NavigationRenderer(body);
    const data = { labels: [label], style: style({ marking: "color" }), floorColor: 0xffffff };
    renderer.render(data);
    const first = graphics(body.children[0] as Container)[0];
    renderer.render(data);
    const second = graphics(body.children[0] as Container)[0];
    expect(second).toBe(first);
    expect(first.destroyed).toBe(false);
    renderer.clear();
    expect(first.destroyed).toBe(false);
    expect(first.context.instructions.length).toBe(0);
    renderer.destroy();
    expect(first.destroyed).toBe(true);
  });
});
