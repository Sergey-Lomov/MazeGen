import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSettledValue } from "../components/useSettledValue";

describe("useSettledValue (GitHub issue #1140)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("follows the value only once it has stayed unchanged for the delay", () => {
    const { result, rerender } = renderHook(({ v }) => useSettledValue(v, 250), { initialProps: { v: 1 } });
    expect(result.current).toBe(1);
    rerender({ v: 2 });
    act(() => { vi.advanceTimersByTime(200); });
    rerender({ v: 3 });
    act(() => { vi.advanceTimersByTime(200); });
    expect(result.current).toBe(1);
    act(() => { vi.advanceTimersByTime(50); });
    expect(result.current).toBe(3);
  });
});
