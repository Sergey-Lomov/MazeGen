import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SliderRow } from "../components/SliderRow";
import { InlineRowLabels } from "../components/InlineRowLabels";
import * as m from "~/paraglide/messages";

describe("SliderRow", () => {
  afterEach(() => vi.useRealTimers());

  it("scrubbing forwards the first value at once, coalesces the burst and delivers the released value (GitHub issue #1140)", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(<SliderRow label="Size" value={0} min={0} max={100} step={1} onChange={onChange} format={String} />);
    const slider = screen.getByRole("slider");
    fireEvent.change(slider, { target: { value: "10" } });
    fireEvent.change(slider, { target: { value: "20" } });
    fireEvent.change(slider, { target: { value: "30" } });
    expect(onChange.mock.calls).toEqual([[10]]);
    expect(slider).toHaveValue("30");
    fireEvent.pointerUp(slider);
    expect(onChange.mock.calls).toEqual([[10], [30]]);
  });

  it("with onPreview every value is previewed and onChange settles once after the scrubbing stops (GitHub issue #1140)", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const onPreview = vi.fn();
    render(<SliderRow label="Size" value={0} min={0} max={100} step={1} onChange={onChange} onPreview={onPreview} format={String} />);
    const slider = screen.getByRole("slider");
    fireEvent.change(slider, { target: { value: "10" } });
    fireEvent.change(slider, { target: { value: "20" } });
    expect(onPreview.mock.calls).toEqual([[10], [20]]);
    expect(onChange).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(250); });
    expect(onChange.mock.calls).toEqual([[20]]);
  });
  it("replaces the displayed value with an exact unbounded numeric input", () => {
    const onChange = vi.fn();
    render(<SliderRow label="Size" value={40} min={0} max={40} onChange={onChange} format={String} />);

    const value = screen.getByRole("button", { name: m["common.exact_input"]() });
    expect(value).toHaveTextContent("40");
    expect(value).toHaveStyle({ height: "22px" });
    fireEvent.click(value);

    const input = screen.getByRole("spinbutton", { name: "Size value" });
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute("min", "0");
    expect(input).toHaveStyle({ height: "22px" });
    fireEvent.change(input, { target: { value: "72.5" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith(72.5);
  });

  it("maps probability controls to a 0.0% through 100.0% UI range", () => {
    const onChange = vi.fn();
    render(<SliderRow label="Chance" value={0.123} onChange={onChange} percent />);

    const slider = screen.getByRole("slider");
    expect(slider).toHaveAttribute("min", "0");
    expect(slider).toHaveAttribute("max", "100");
    expect(slider).toHaveAttribute("step", "0.1");
    expect(slider).toHaveValue("12.3");
    const value = screen.getByRole("button", { name: m["common.exact_input"]() });
    expect(value).toHaveTextContent("12.3%");
    expect(value).toHaveStyle({ width: "48px" });

    fireEvent.change(slider, { target: { value: "45.6" } });
    expect(onChange).toHaveBeenLastCalledWith(0.456);

    fireEvent.click(value);
    const input = screen.getByRole("spinbutton", { name: "Chance value" });
    expect(input).toHaveAttribute("min", "0");
    expect(input).toHaveAttribute("max", "100");
    fireEvent.change(input, { target: { value: "150" } });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenLastCalledWith(1);
  });

  it("maps a probability exact-input maximum from the stored scale", () => {
    render(<SliderRow label="Chance" value={0.1} onChange={() => {}} percent preciseMax={0.5} />);

    fireEvent.click(screen.getByRole("button", { name: m["common.exact_input"]() }));
    expect(screen.getByRole("spinbutton", { name: "Chance value" })).toHaveAttribute("max", "50");
  });

  describe("under InlineRowLabels", () => {
    afterEach(() => vi.unstubAllGlobals());

    /** A ResizeObserver that reports `width` for the track as soon as it observes it. */
    const trackWidth = (width: number) => vi.stubGlobal("ResizeObserver", class {
      constructor(private callback: (entries: { contentRect: { width: number } }[]) => void) {}
      observe() { this.callback([{ contentRect: { width } }]); }
      unobserve() {}
      disconnect() {}
    });

    it("keeps the slider while the track has room", () => {
      trackWidth(200);
      render(<InlineRowLabels value><SliderRow label="Value → Size" value={5} min={0} max={10} step={1} onChange={vi.fn()} format={String} /></InlineRowLabels>);
      expect(screen.getByRole("slider")).toBeTruthy();
      expect(screen.queryByRole("spinbutton")).toBeNull();
    });

    it("drops the slider for the exact input alone when too little room is left, and the input still commits the value", () => {
      trackWidth(40);
      const onChange = vi.fn();
      render(<InlineRowLabels value><SliderRow label="Value → Text → Size" value={5} min={0} max={10} step={1} onChange={onChange} format={String} /></InlineRowLabels>);
      expect(screen.queryByRole("slider")).toBeNull();
      const input = screen.getByRole("spinbutton", { name: "Value → Text → Size value" });
      fireEvent.change(input, { target: { value: "7" } });
      fireEvent.blur(input);
      expect(onChange).toHaveBeenCalledWith(7);
    });

    it("cuts a long label from its start: right-to-left label box, text isolated left-to-right, full text in the tooltip", () => {
      trackWidth(200);
      render(<InlineRowLabels value><SliderRow label="Value → Text → Size" value={5} min={0} max={10} step={1} onChange={vi.fn()} format={String} /></InlineRowLabels>);
      const text = screen.getByText("Value → Text → Size");
      expect(text.tagName).toBe("BDI");
      expect(text.getAttribute("dir")).toBe("ltr");
      const box = text.parentElement as HTMLElement;
      expect(box.style.direction).toBe("rtl");
      expect(box.style.textOverflow).toBe("ellipsis");
      expect(box.getAttribute("title")).toBe("Value → Text → Size");
    });

    it("brings the slider back when the row leaves InlineRowLabels", () => {
      trackWidth(40);
      const row = <SliderRow label="Size" value={5} min={0} max={10} step={1} onChange={vi.fn()} format={String} />;
      const { rerender } = render(<InlineRowLabels value>{row}</InlineRowLabels>);
      expect(screen.queryByRole("slider")).toBeNull();
      rerender(<InlineRowLabels value={false}>{row}</InlineRowLabels>);
      expect(screen.getByRole("slider")).toBeTruthy();
    });

    it("a row outside InlineRowLabels always has its slider", () => {
      trackWidth(10);
      render(<SliderRow label="Size" value={5} min={0} max={10} step={1} onChange={vi.fn()} format={String} />);
      expect(screen.getByRole("slider")).toBeTruthy();
    });
  });
});
