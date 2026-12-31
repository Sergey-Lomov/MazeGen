import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { NumberInput } from "../components/NumberInput";
import * as m from "~/paraglide/messages";

// NumberInput reports the value to commit upward and expects the committed value to flow back in
// via the `value` prop -- this wrapper stands in for that round-trip (same pattern as
// StatefulParamFields).
function Stateful({ initial, min, max, integer, onCommit }: {
  initial: string;
  min?: number;
  max?: number;
  integer?: boolean;
  onCommit?: (v: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <NumberInput
      value={value}
      min={min}
      max={max}
      integer={integer}
      onChange={(v) => { setValue(v); onCommit?.(v); }}
    />
  );
}

// Like `Stateful`, for a test that supplies its own `NumberInput` props: the owner keeps what it is told.
function Owned({ initial, onChange, ...rest }: { initial: string; onChange: (v: string) => void; min?: number; max?: number; integer?: boolean; allowEmpty?: boolean }) {
  const [value, setValue] = useState(initial);
  return <NumberInput {...rest} value={value} onChange={(v) => { setValue(v); onChange(v); }} />;
}

describe("NumberInput", () => {
  it("renders the initial value", () => {
    render(<NumberInput value="7" onChange={vi.fn()} />);
    expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("7");
  });

  it("commits a valid value when the field is left, not while it is typed", () => {
    const onCommit = vi.fn();
    render(<Stateful initial="7" onCommit={onCommit} />);
    const input = screen.getByRole("spinbutton");
    fireEvent.change(input, { target: { value: "12" } });
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledWith("12");
  });

  it("reports every draft keystroke through onDraftChange without committing it", () => {
    const onDraftChange = vi.fn();
    const onChange = vi.fn();
    render(<NumberInput value="7" onChange={onChange} onDraftChange={onDraftChange} />);
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "1" } });
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "15" } });
    expect(onDraftChange).toHaveBeenNthCalledWith(1, "1");
    expect(onDraftChange).toHaveBeenNthCalledWith(2, "15");
    expect(onChange).not.toHaveBeenCalled();
  });

  describe("empty field (GitHub issue #452)", () => {
    it("commits nothing while the field is empty", () => {
      const onCommit = vi.fn();
      render(<Stateful initial="42" onCommit={onCommit} />);
      fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "" } });
      expect(onCommit).not.toHaveBeenCalled();
    });

    it("keeps the field visually empty while the user is mid-edit", () => {
      render(<Stateful initial="42" />);
      const input = screen.getByRole("spinbutton") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "" } });
      expect(input.value).toBe("");
    });

    it("restores the last valid value into the field on blur", () => {
      const onCommit = vi.fn();
      render(<Stateful initial="42" onCommit={onCommit} />);
      const input = screen.getByRole("spinbutton") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "" } });
      fireEvent.blur(input);
      expect(input.value).toBe("42");
      expect(onCommit).not.toHaveBeenCalled();
    });

    it("restores the most recent valid draft, not just the initial value, when emptied after it", () => {
      const onCommit = vi.fn();
      render(<Stateful initial="42" onCommit={onCommit} />);
      const input = screen.getByRole("spinbutton") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "9" } });
      fireEvent.change(input, { target: { value: "" } });
      fireEvent.blur(input);
      expect(input.value).toBe("9");
      expect(onCommit).toHaveBeenCalledTimes(1);
      expect(onCommit).toHaveBeenLastCalledWith("9");
    });

    it("never commits the raw junk of a non-empty unparseable keystroke", () => {
      const onCommit = vi.fn();
      render(<Stateful initial="42" onCommit={onCommit} />);
      const input = screen.getByRole("spinbutton") as HTMLInputElement;
      // A number field lets "-" and "1e" sit in it mid-edit. Downstream must never see them --
      // core would parse them as the (large) default and fire a false analytics error (#452).
      fireEvent.change(input, { target: { value: "-" } });
      fireEvent.blur(input);
      expect(onCommit).not.toHaveBeenCalledWith("-");
      expect(input.value).toBe("42");
    });

    it("restores the last valid value on blur when an unparseable string is still in the field", () => {
      const onCommit = vi.fn();
      render(<Stateful initial="42" onCommit={onCommit} />);
      const input = screen.getByRole("spinbutton") as HTMLInputElement;
      fireEvent.change(input, { target: { value: "1e" } });
      fireEvent.blur(input);
      expect(input.value).toBe("42");
      expect(onCommit).not.toHaveBeenCalled();
    });
  });

  describe("blur normalization", () => {
    it("rounds a fractional value on an integer field", () => {
      const onCommit = vi.fn();
      render(<Stateful initial="5" integer onCommit={onCommit} />);
      const input = screen.getByRole("spinbutton");
      fireEvent.change(input, { target: { value: "7.6" } });
      fireEvent.blur(input);
      expect(onCommit).toHaveBeenLastCalledWith("8");
    });

    it("does not round a float field", () => {
      const onCommit = vi.fn();
      render(<Stateful initial="5" min={0} max={100} onCommit={onCommit} />);
      const input = screen.getByRole("spinbutton");
      fireEvent.change(input, { target: { value: "7.6" } });
      fireEvent.blur(input);
      expect(onCommit).toHaveBeenLastCalledWith("7.6");
    });

    it("clamps above max on blur", () => {
      const onCommit = vi.fn();
      render(<Stateful initial="5" min={0} max={100} onCommit={onCommit} />);
      const input = screen.getByRole("spinbutton");
      fireEvent.change(input, { target: { value: "500" } });
      fireEvent.blur(input);
      expect(onCommit).toHaveBeenLastCalledWith("100");
    });

    it("clamps below min on blur", () => {
      const onCommit = vi.fn();
      render(<Stateful initial="5" min={0} max={100} onCommit={onCommit} />);
      const input = screen.getByRole("spinbutton");
      fireEvent.change(input, { target: { value: "-20" } });
      fireEvent.blur(input);
      expect(onCommit).toHaveBeenLastCalledWith("0");
    });

    it("shows each correction reason only when normalization occurs", () => {
      const { rerender } = render(<Stateful initial="5" min={0} max={10} integer />);
      const input = screen.getByRole("spinbutton");

      fireEvent.change(input, { target: { value: "6" } });
      fireEvent.blur(input);
      expect(screen.queryByTestId("field-hint")).toBeNull();

      fireEvent.change(input, { target: { value: "6.6" } });
      fireEvent.blur(input);
      expect(screen.getByTestId("field-hint")).toHaveTextContent(m["input_hint.rounded"]({ value: "7" }));

      rerender(<Stateful initial="5" min={0} max={10} />);
    });

    it("shows a clamp hint even when the corrected value equals the stored value", () => {
      render(<Stateful initial="10" max={10} />);
      const input = screen.getByRole("spinbutton");
      fireEvent.change(input, { target: { value: "99" } });
      fireEvent.blur(input);
      expect(screen.getByTestId("field-hint")).toHaveTextContent(
        m["input_hint.clamped_max_only"]({ max: "10" }),
      );
    });

    it("shows a restore hint for an empty draft", () => {
      render(<Stateful initial="42" />);
      const input = screen.getByRole("spinbutton");
      fireEvent.change(input, { target: { value: "" } });
      fireEvent.blur(input);
      expect(screen.getByTestId("field-hint")).toHaveTextContent(m["input_hint.restored"]());
    });
  });

  describe("decimal separator guard on integer fields", () => {
    it("keeps a decimal separator visible and explains why it is rejected", () => {
      render(<NumberInput value="5" integer onChange={vi.fn()} />);
      const input = screen.getByRole("spinbutton");
      expect(fireEvent.keyDown(input, { key: "." })).toBe(true);
      expect(screen.getByTestId("field-hint")).toHaveTextContent(m["input_hint.decimal_separator_rejected"]());
      fireEvent.change(input, { target: { value: "5." } });
      expect(input).toHaveValue("5.");
      expect(screen.getByTestId("field-hint")).toHaveTextContent(m["input_hint.decimal_separator_rejected"]());
    });

    it("keeps pasted decimal separators visible and explains why they are rejected", async () => {
      render(<NumberInput value="5" integer onChange={vi.fn()} />);
      const input = screen.getByRole("spinbutton");
      const event = new Event("paste", { bubbles: true, cancelable: true }) as unknown as ClipboardEvent;
      Object.defineProperty(event, "clipboardData", { value: { getData: () => "7.5" } });
      let dispatched = false;
      await act(async () => { dispatched = input.dispatchEvent(event); });
      expect(dispatched).toBe(true);
      fireEvent.change(input, { target: { value: "7.5" } });
      expect(input).toHaveValue("7.5");
      expect(screen.getByTestId("field-hint")).toHaveTextContent(m["input_hint.decimal_separator_rejected"]());
    });

    it("keeps a rejected letter visible and explains why it is not accepted", () => {
      render(<NumberInput value="5" onChange={vi.fn()} />);
      const input = screen.getByRole("spinbutton");
      fireEvent.change(input, { target: { value: "5a" } });
      expect(input).toHaveValue("5a");
      expect(screen.getByTestId("field-hint")).toHaveTextContent(m["input_hint.character_rejected"]());
    });

    it("allows a decimal point on a float field", () => {
      render(<NumberInput value="5" onChange={vi.fn()} />);
      const input = screen.getByRole("spinbutton");
      const event = new KeyboardEvent("keydown", { key: ".", bubbles: true, cancelable: true });
      expect(input.dispatchEvent(event)).toBe(true);
    });
  });

  describe("externalReason", () => {
    it("shows the owner-supplied adjustment as the field hint", () => {
      const { rerender } = render(<NumberInput value="5" onChange={vi.fn()} />);
      expect(screen.queryByText(m["input_hint.raised_above_previous"]({ value: "9" }))).toBeNull();
      rerender(<NumberInput value="9" onChange={vi.fn()} externalReason={{ kind: "raised_above_previous", value: "9" }} />);
      expect(screen.getByText(m["input_hint.raised_above_previous"]({ value: "9" }))).toBeTruthy();
    });
  });

  describe("onBlurCommit", () => {
    it("fires on blur with the normalized value", () => {
      const onBlurCommit = vi.fn();
      render(
        <NumberInput value="5" min={0} max={100} integer onChange={vi.fn()} onBlurCommit={onBlurCommit} />
      );
      const input = screen.getByRole("spinbutton");
      fireEvent.change(input, { target: { value: "7.6" } });
      fireEvent.blur(input);
      expect(onBlurCommit).toHaveBeenCalledWith("8");
    });

    it("fires with the restored last valid value when the field was emptied", () => {
      const onBlurCommit = vi.fn();
      function Wrap() {
        const [value, setValue] = useState("42");
        return <NumberInput value={value} onChange={setValue} onBlurCommit={onBlurCommit} />;
      }
      render(<Wrap />);
      const input = screen.getByRole("spinbutton");
      fireEvent.change(input, { target: { value: "" } });
      fireEvent.blur(input);
      expect(onBlurCommit).toHaveBeenCalledWith("42");
    });

    it("works without onChange: the owner takes the value from onBlurCommit alone", () => {
      const onBlurCommit = vi.fn();
      render(<NumberInput value="5" min={1} onBlurCommit={onBlurCommit} />);
      const input = screen.getByRole("spinbutton");
      fireEvent.change(input, { target: { value: "9" } });
      fireEvent.blur(input);
      expect(onBlurCommit).toHaveBeenCalledWith("9");
      fireEvent.change(input, { target: { value: "" } });
      fireEvent.blur(input);
      expect(onBlurCommit).toHaveBeenLastCalledWith("9");
    });
  });

  it("blurs and normalizes the field on Enter", () => {
    const onCommit = vi.fn();
    render(<Stateful initial="5" integer onCommit={onCommit} />);
    const input = screen.getByRole("spinbutton");
    input.focus();
    fireEvent.change(input, { target: { value: "7.6" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommit).toHaveBeenLastCalledWith("8");
  });

  it("mirrors an external value change into the field when not focused", () => {
    const { rerender } = render(<NumberInput value="1" onChange={vi.fn()} />);
    rerender(<NumberInput value="99" onChange={vi.fn()} />);
    expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe("99");
  });

  it("does not let an external value change overwrite the field mid-edit", () => {
    const { rerender } = render(<NumberInput value="1" onChange={vi.fn()} />);
    const input = screen.getByRole("spinbutton") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "23" } });
    rerender(<NumberInput value="7" onChange={vi.fn()} />);
    expect(input.value).toBe("23");
  });
});

describe("NumberInput allowEmpty", () => {
  it("commits an emptied field as an empty string once on blur and keeps it empty", () => {
    const onChange = vi.fn();
    render(<Owned initial="5" onChange={onChange} allowEmpty integer min={0} />);
    const input = screen.getByRole("spinbutton") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith("");
    expect(input.value).toBe("");
  });
});

describe("NumberInput commit timing", () => {
  const renderBlur = (onChange: (v: string) => void, props: { value?: string; min?: number; max?: number; allowEmpty?: boolean } = {}) =>
    render(<Owned initial={props.value ?? "5"} onChange={onChange} min={props.min} max={props.max} allowEmpty={props.allowEmpty} />);

  it("reports nothing while typing and the normalized value once on Enter, then not again on the blur it causes", () => {
    const onChange = vi.fn();
    renderBlur(onChange, { max: 20 });
    const input = screen.getByRole("spinbutton") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "1" } });
    fireEvent.change(input, { target: { value: "12" } });
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.change(input, { target: { value: "99" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("20");
    expect(input.value).toBe("20");
  });

  it("does not report a value that equals the one the owner already has", () => {
    const onChange = vi.fn();
    renderBlur(onChange, { value: "5", max: 5 });
    const input = screen.getByRole("spinbutton") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "5.0" } });
    fireEvent.blur(input);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "50" } });
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("5");
  });

  it("restores an emptied field without reporting, or reports an empty value when empty is allowed", () => {
    const onChange = vi.fn();
    const { unmount } = renderBlur(onChange);
    let input = screen.getByRole("spinbutton") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    expect(input.value).toBe("5");
    unmount();

    renderBlur(onChange, { allowEmpty: true });
    input = screen.getByRole("spinbutton") as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("");
  });
});

describe("NumberInput readOnly", () => {
  it("shows the value but does not take edits", () => {
    const onChange = vi.fn();
    render(<NumberInput value="7" onChange={onChange} readOnly />);
    const input = screen.getByRole("spinbutton") as HTMLInputElement;
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe("7");
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
  });
});
