import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useThrottledChange } from "../components/useThrottledChange";

describe("useThrottledChange (GitHub issue #1140)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("forwards the first change at once and coalesces a burst into one trailing latest value", () => {
    const onChange = vi.fn();
    const { result } = renderHook(() => useThrottledChange(0, onChange, { intervalMs: 150 }));
    act(() => result.current.change(1));
    expect(onChange.mock.calls).toEqual([[1]]);
    act(() => { result.current.change(2); result.current.change(3); result.current.change(4); });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(result.current.shown).toBe(4);
    act(() => { vi.advanceTimersByTime(150); });
    expect(onChange.mock.calls).toEqual([[1], [4]]);
  });

  it("flush delivers the pending value immediately and only once", () => {
    const onChange = vi.fn();
    const { result } = renderHook(() => useThrottledChange(0, onChange, { intervalMs: 150 }));
    act(() => { result.current.change(1); result.current.change(7); });
    act(() => result.current.flush());
    expect(onChange.mock.calls).toEqual([[1], [7]]);
    act(() => { result.current.flush(); vi.advanceTimersByTime(500); });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("shows the prop again once the delivered value settled", () => {
    const { result, rerender } = renderHook(({ v }) => useThrottledChange(v, () => {}, { intervalMs: 150 }), { initialProps: { v: 0 } });
    act(() => { result.current.change(5); result.current.change(6); });
    expect(result.current.shown).toBe(6);
    act(() => { vi.advanceTimersByTime(150); });
    rerender({ v: 3 });
    expect(result.current.shown).toBe(3);
  });

  it("reports every change to onPreview at once and settles onChange after the burst", () => {
    const onChange = vi.fn();
    const onPreview = vi.fn();
    const { result } = renderHook(() => useThrottledChange(0, onChange, { onPreview }));
    act(() => { result.current.change(1); result.current.change(2); result.current.change(3); });
    expect(onPreview.mock.calls).toEqual([[1], [2], [3]]);
    expect(onChange).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(250); });
    expect(onChange.mock.calls).toEqual([[3]]);
  });

  it("commits a previewed value on flush", () => {
    const onChange = vi.fn();
    const { result } = renderHook(() => useThrottledChange(0, onChange, { onPreview: () => {} }));
    act(() => { result.current.change(4); result.current.flush(); });
    expect(onChange.mock.calls).toEqual([[4]]);
    act(() => { vi.advanceTimersByTime(500); });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("delivers a pending value on unmount", () => {
    const onChange = vi.fn();
    const { result, unmount } = renderHook(() => useThrottledChange(0, onChange, { intervalMs: 150 }));
    act(() => { result.current.change(1); result.current.change(2); });
    unmount();
    expect(onChange.mock.calls).toEqual([[1], [2]]);
  });
});
