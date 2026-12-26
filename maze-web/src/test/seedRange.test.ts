import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_SEED, MIN_SEED, randomSeedValue } from "../domain/seedRange";

describe("randomSeedValue", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("draws the lowest and the highest seed at the ends of the random source", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    expect(randomSeedValue()).toBe(MIN_SEED);
    vi.spyOn(Math, "random").mockReturnValue(0.9999999999);
    expect(randomSeedValue()).toBe(MAX_SEED);
  });

  it("stays inside the range the seed field accepts", () => {
    for (let i = 0; i < 200; i++) {
      const seed = randomSeedValue();
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(MIN_SEED);
      expect(seed).toBeLessThanOrEqual(MAX_SEED);
    }
  });
});
