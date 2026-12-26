import { describe, it, expect, vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import { SplitGenerationSettingsBody } from "../components/dialogs/SplitGenerationSettingsBody";

const value = { pattern_mode: false, max_split_nodes: 3, patterns: [] };

describe("SplitGenerationSettingsBody max split nodes", () => {
  const input = (container: HTMLElement) => container.querySelector('input[name="split-max-nodes"]') as HTMLInputElement;

  it("reports the whole value once the field is left, rounded and clamped to at least 1", () => {
    const onChange = vi.fn();
    const { container } = render(<SplitGenerationSettingsBody value={value} onChange={onChange} />);
    fireEvent.change(input(container), { target: { value: "7" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(input(container));
    expect(onChange).toHaveBeenLastCalledWith({ ...value, max_split_nodes: 7 });

    fireEvent.change(input(container), { target: { value: "0" } });
    fireEvent.blur(input(container));
    expect(onChange).toHaveBeenLastCalledWith({ ...value, max_split_nodes: 1 });
  });

  it("hides the field in pattern mode", () => {
    const { container } = render(<SplitGenerationSettingsBody value={{ ...value, pattern_mode: true }} onChange={vi.fn()} />);
    expect(input(container)).toBeNull();
  });
});
