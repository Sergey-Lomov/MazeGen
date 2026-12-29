import { describe, expect, it } from "vitest";
import { fitPrototypeToBackgrounds, randomColorAt, separatedHueFractions } from "../domain/renderers/randomColor";

const hueOf = (color: number): number => {
  const [r, g, b] = [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff].map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

describe("randomColorAt (GitHub issue #1171)", () => {
  const palette = { prototype: 0xef8080, hueMin: 100, hueMax: 200 };

  it("reads the saturation and lightness of a green- or blue-dominant prototype too", () => {
    for (const prototype of [0x80ef80, 0x8080ef]) {
      const color = randomColorAt({ prototype, hueMin: 0, hueMax: 0 }, 0);
      expect(hueOf(color)).toBeCloseTo(0, 0);
      expect(Math.max(color >> 16 & 0xff, color >> 8 & 0xff, color & 0xff)).toBeGreaterThan(200);
    }
  });

  it("keeps the hue inside the range", () => {
    for (const fraction of [0, 0.25, 0.5, 1]) {
      const hue = hueOf(randomColorAt(palette, fraction));
      expect(hue).toBeGreaterThanOrEqual(99);
      expect(hue).toBeLessThanOrEqual(201);
    }
  });

  it("takes saturation and lightness from the prototype", () => {
    const grey = randomColorAt({ prototype: 0x808080, hueMin: 0, hueMax: 360 }, 0.5);
    expect(grey & 0xff).toBe((grey >> 8) & 0xff);
    expect((grey >> 8) & 0xff).toBe((grey >> 16) & 0xff);
  });

  it("wraps through 0 when the minimum is above the maximum", () => {
    const hues = [0, 0.5, 1].map((fraction) => hueOf(randomColorAt({ ...palette, hueMin: 300, hueMax: 60 }, fraction)));
    expect(hues.every((hue) => hue >= 299 || hue <= 61)).toBe(true);
  });

  it("uses one hue for an empty range", () => {
    expect(randomColorAt({ ...palette, hueMin: 120, hueMax: 120 }, 0)).toBe(randomColorAt({ ...palette, hueMin: 120, hueMax: 120 }, 0.9));
  });
});

describe("separatedHueFractions (GitHub issue #1171)", () => {
  it("is deterministic and stays in [0, 1]", () => {
    const units = Array.from({ length: 40 }, (_, i) => [`p${i}`, `p${i + 1}`]);
    const first = separatedHueFractions(units);
    expect(separatedHueFractions(units)).toEqual(first);
    expect(first.every((value) => value >= 0 && value <= 1)).toBe(true);
  });

  it("uses many different hues in a long chain", () => {
    const chain = Array.from({ length: 200 }, (_, i) => [`p${i}`, `p${i + 1}`]);
    expect(new Set(separatedHueFractions(chain).map((f) => Math.round(f * 40))).size).toBeGreaterThan(30);
  });

  it("keeps units that share a point apart, even in a dense grid", () => {
    const size = 12;
    const unit = (x: number, y: number) => [`v${x},${y}`, `v${x + 1},${y}`, `v${x},${y + 1}`, `v${x + 1},${y + 1}`];
    const units = Array.from({ length: size * size }, (_, i) => unit(i % size, Math.floor(i / size)));
    const fractions = separatedHueFractions(units);
    const circular = (a: number, b: number) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));
    for (let y = 0; y < size; y++) for (let x = 0; x + 1 < size; x++) expect(circular(fractions[y * size + x], fractions[y * size + x + 1])).toBeGreaterThan(0.05);
  });

  it("still places every unit of a crowded hub, keeping it as far from the others as it can", () => {
    const fractions = separatedHueFractions(Array.from({ length: 10 }, () => ["hub"]));
    expect(fractions).toHaveLength(10);
    expect(fractions.every((value) => value >= 0 && value < 1)).toBe(true);
    expect(new Set(fractions.map((f) => f.toFixed(3))).size).toBeGreaterThanOrEqual(8);
  });

  it("separates the arms of a fork", () => {
    const fractions = separatedHueFractions([["hub", "a"], ["hub", "b"], ["hub", "c"]]);
    expect(new Set(fractions).size).toBe(3);
    const gap = (a: number, b: number) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));
    expect(Math.min(gap(fractions[0], fractions[1]), gap(fractions[1], fractions[2]), gap(fractions[0], fractions[2]))).toBeGreaterThanOrEqual(0.14);
  });
});

describe("fitPrototypeToBackgrounds (GitHub issue #1171)", () => {
  const lightness = (color: number) => (Math.max(color >> 16 & 0xff, color >> 8 & 0xff, color & 0xff) + Math.min(color >> 16 & 0xff, color >> 8 & 0xff, color & 0xff)) / 510;

  it("lightens the prototype on a dark background and darkens it on a light one, keeping its hue", () => {
    const onDark = fitPrototypeToBackgrounds(0xe31c1c, [0x101010]);
    const onLight = fitPrototypeToBackgrounds(0xe31c1c, [0xf0f0f0]);
    expect(lightness(onDark)).toBeGreaterThan(0.65);
    expect(lightness(onLight)).toBeLessThan(0.35);
    expect(hueOf(onDark)).toBeCloseTo(0, 0);
  });
});
