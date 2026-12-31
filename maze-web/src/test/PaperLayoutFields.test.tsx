import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PaperLayoutFields } from "../components/features/PaperLayoutFields";

function renderFields(onCustomWidthChange: (v: string) => void, onMarginHChange: (v: string) => void) {
  render(
    <PaperLayoutFields
      paperSize="custom"
      customWidthMm="210"
      customHeightMm="297"
      orientation="portrait"
      marginHMm="10"
      marginVMm="10"
      onPaperSizeChange={vi.fn()}
      onCustomWidthChange={onCustomWidthChange}
      onCustomHeightChange={vi.fn()}
      onOrientationChange={vi.fn()}
      onMarginHChange={onMarginHChange}
      onMarginVChange={vi.fn()}
      inputNamePrefix="paper"
    />,
  );
}

describe("PaperLayoutFields numeric fields", () => {
  it("report a size or margin only once the field is left, not on every keystroke", () => {
    const onWidth = vi.fn();
    const onMargin = vi.fn();
    renderFields(onWidth, onMargin);
    const width = document.querySelector('input[name="paper-width"]') as HTMLInputElement;
    const margin = document.querySelector('input[name="paper-margin-horizontal"]') as HTMLInputElement;
    fireEvent.focus(width);
    fireEvent.change(width, { target: { value: "2" } });
    fireEvent.change(width, { target: { value: "250" } });
    expect(onWidth).not.toHaveBeenCalled();
    fireEvent.blur(width);
    expect(onWidth).toHaveBeenCalledTimes(1);
    expect(onWidth).toHaveBeenCalledWith("250");

    fireEvent.focus(margin);
    fireEvent.change(margin, { target: { value: "1.5" } });
    expect(onMargin).not.toHaveBeenCalled();
    fireEvent.blur(margin);
    expect(onMargin).toHaveBeenCalledWith("1.5");
  });

  it("does not report an untouched field", () => {
    const onWidth = vi.fn();
    renderFields(onWidth, vi.fn());
    const width = screen.getAllByRole("spinbutton")[0] as HTMLInputElement;
    fireEvent.focus(width);
    fireEvent.blur(width);
    expect(onWidth).not.toHaveBeenCalled();
  });
});
