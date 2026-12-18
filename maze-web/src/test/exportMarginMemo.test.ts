import { describe, it, expect } from "vitest";
import { ExportMarginMemo } from "../pixi/imageExport/exportMarginMemo";

describe("ExportMarginMemo", () => {
  const margin = { left: 1, right: 2, top: 3, bottom: 4 };

  it("is empty until a margin is set", () => {
    expect(new ExportMarginMemo().get([])).toBeNull();
  });

  it("returns the margin for the same references and misses when one differs", () => {
    const memo = new ExportMarginMemo();
    const nodes = [1];
    const edges = [2];
    memo.set([nodes, edges], margin);
    expect(memo.get([nodes, edges])).toBe(margin);
    expect(memo.get([nodes, [2]])).toBeNull();
    expect(memo.get([nodes])).toBeNull();
  });

  it("forgets the margin when cleared", () => {
    const memo = new ExportMarginMemo();
    memo.set([1], margin);
    memo.clear();
    expect(memo.get([1])).toBeNull();
  });
});
