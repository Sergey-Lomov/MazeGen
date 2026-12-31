import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { InlineRenameInput, useInlineRename } from "../components/InlineRenameInput";

const EMPTY_HINT = "Name cannot be empty";

function Harness({ onCommit, onParentKeyDown, onParentClick }: { onCommit: (id: string, name: string) => void; onParentKeyDown?: () => void; onParentClick?: () => void }) {
  const rename = useInlineRename({ onCommit, emptyMessage: () => EMPTY_HINT });
  return (
    <div onKeyDown={onParentKeyDown} onClick={onParentClick}>
      {rename.isRenaming("a")
        ? <InlineRenameInput rename={rename} id="a" name="rename" style={{}} />
        : <span ref={rename.anchorFor("a")}>Alpha</span>}
      <button onClick={() => rename.start("a", "Alpha")}>edit</button>
      {rename.hint}
    </div>
  );
}

function open() {
  fireEvent.click(screen.getByText("edit"));
  return screen.getByRole("textbox") as HTMLInputElement;
}

describe("useInlineRename", () => {
  it("commits the trimmed name on Enter, once, even when a blur follows", () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} />);
    const input = open();
    fireEvent.change(input, { target: { value: "  Beta  " } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith("a", "Beta");
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("commits on blur", () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} />);
    const input = open();
    fireEvent.change(input, { target: { value: "Beta" } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledWith("a", "Beta");
  });

  it("does not commit an unchanged name", () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} />);
    const input = open();
    fireEvent.change(input, { target: { value: " Alpha " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.queryByText(EMPTY_HINT)).toBeNull();
  });

  it("reverts an empty name without committing and explains it", () => {
    const onCommit = vi.fn();
    render(<Harness onCommit={onCommit} />);
    const input = open();
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText(EMPTY_HINT)).toBeInTheDocument();
  });

  it("cancels on Escape without committing and keeps the key from reaching the panel around it", () => {
    const onCommit = vi.fn();
    const onParentKeyDown = vi.fn();
    render(<Harness onCommit={onCommit} onParentKeyDown={onParentKeyDown} />);
    const input = open();
    fireEvent.change(input, { target: { value: "Beta" } });
    const notPrevented = fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.blur(input);
    expect(notPrevented).toBe(false);
    expect(onParentKeyDown).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("keeps a click in the field from reaching the entry around it", () => {
    const onParentClick = vi.fn();
    render(<Harness onCommit={vi.fn()} onParentClick={onParentClick} />);
    const input = open();
    onParentClick.mockClear();
    fireEvent.click(input);
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it("drops the empty-name hint when the next rename starts", () => {
    render(<Harness onCommit={vi.fn()} />);
    const input = open();
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByText(EMPTY_HINT)).toBeInTheDocument();
    open();
    expect(screen.queryByText(EMPTY_HINT)).toBeNull();
  });
});
