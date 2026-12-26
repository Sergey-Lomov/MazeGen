import { describe, it, expect, vi } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import { RgbModelEditor } from "../components/RgbModelEditor";

const channelInput = (name: string) => document.querySelector(`input[name="${name}"]`) as HTMLInputElement;

describe("color channel number fields", () => {
  it("recolor only once the field is left, with the value clamped to the channel range", () => {
    const onChange = vi.fn();
    render(<RgbModelEditor color={0x102030} onChange={onChange} />);
    const red = channelInput("rgb-r");
    expect(red.value).toBe("16");
    fireEvent.focus(red);
    fireEvent.change(red, { target: { value: "3" } });
    fireEvent.change(red, { target: { value: "300" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(red);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(0xff2030);
  });

  it("restores an emptied channel without recoloring", () => {
    const onChange = vi.fn();
    render(<RgbModelEditor color={0x102030} onChange={onChange} />);
    const green = channelInput("rgb-g");
    fireEvent.focus(green);
    fireEvent.change(green, { target: { value: "" } });
    fireEvent.blur(green);
    expect(onChange).not.toHaveBeenCalled();
    expect(green.value).toBe("32");
  });
});
