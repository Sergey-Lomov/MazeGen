import { describe, it, expect, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { SidePanel } from "../components/SidePanel";
import { openAsChild, useSidePanelOpen } from "../components/sidePanelStack";
import { useMazeStore } from "../store/mazeStore";
import { PANEL_OPENING_ACTIONS } from "../store/sidePanelRaise";

function twoPanels() {
  render(
    <>
      <SidePanel title="Target" stackKey="zone-edit" onClose={vi.fn()}>target content</SidePanel>
      <SidePanel title="Cover" stackKey="cover" onClose={vi.fn()}>cover content</SidePanel>
    </>,
  );
  expect(screen.getByText("target content")).not.toBeVisible();
}

describe("panel-opening store actions raise their panel (GitHub issue #1049)", () => {
  it("names only actions that exist on the store", () => {
    const state = useMazeStore.getState() as unknown as Record<string, unknown>;
    for (const { name } of PANEL_OPENING_ACTIONS) expect(typeof state[name], name).toBe("function");
  });

  it("raises on an open call even when it changes nothing, including a falsy id", () => {
    twoPanels();
    act(() => useMazeStore.getState().setZoneEditId(0));
    expect(screen.getByText("target content")).toBeVisible();
  });

  it("does not raise on a close or clear call", () => {
    twoPanels();
    act(() => useMazeStore.getState().setZoneEditId(null));
    expect(screen.getByText("target content")).not.toBeVisible();
  });
});

describe("replace mode closes every other panel (GitHub issue #1111)", () => {
  it("opening a root panel closes the panels left in the stack, a child keeps them", () => {
    const closeFormat = vi.fn();
    render(
      <>
        <SidePanel title="Format" stackKey="image-export-format" onClose={closeFormat}>format content</SidePanel>
        <SidePanel title="Edit" stackKey="zone-edit" onClose={vi.fn()}>edit content</SidePanel>
      </>,
    );
    act(() => openAsChild(() => useMazeStore.getState().setZoneEditId(0)));
    expect(closeFormat).not.toHaveBeenCalled();
    act(() => useMazeStore.getState().setCompositionPanelOpen(true));
    expect(closeFormat).toHaveBeenCalledTimes(1);
  });

  it("a call made through openAsChild by useSidePanelOpen keeps the other panels", () => {
    const closeOther = vi.fn();
    function Owner() {
      const [, setOpen] = useSidePanelOpen("owned");
      return <button onClick={() => openAsChild(() => setOpen(true))}>open</button>;
    }
    render(
      <>
        <Owner />
        <SidePanel title="Other" stackKey="other" onClose={closeOther}>other content</SidePanel>
      </>,
    );
    fireEvent.click(screen.getByText("open"));
    expect(closeOther).not.toHaveBeenCalled();
  });

  it("a root open keeps the already mounted target and closes panels without a stack key", () => {
    const closeTarget = vi.fn();
    const closeOverlay = vi.fn();
    render(
      <>
        <SidePanel title="Target" stackKey="composition" onClose={closeTarget}>target content</SidePanel>
        <SidePanel title="Picker" overlay onClose={closeOverlay}>picker content</SidePanel>
      </>,
    );
    act(() => useMazeStore.getState().setCompositionPanelOpen(true));
    expect(closeTarget).not.toHaveBeenCalled();
    expect(closeOverlay).toHaveBeenCalledTimes(1);
  });

  it("a replace closes a panel through its onReplace instead of its onClose", () => {
    const onClose = vi.fn();
    const onReplace = vi.fn();
    render(<SidePanel title="Draft" stackKey="topology-glue" onClose={onClose} onReplace={onReplace}>draft content</SidePanel>);
    act(() => useMazeStore.getState().setCompositionPanelOpen(true));
    expect(onReplace).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("a panel that starts open closes the others once on mount", () => {
    const closeOther = vi.fn();
    function Owner() {
      useSidePanelOpen("owned", true);
      return null;
    }
    render(
      <>
        <SidePanel title="Other" stackKey="other" onClose={closeOther}>other content</SidePanel>
        <Owner />
      </>,
    );
    expect(closeOther).toHaveBeenCalledTimes(1);
  });

  it("useSidePanelOpen closes other panels on open", () => {
    const closeOther = vi.fn();
    function Owner() {
      const [, setOpen] = useSidePanelOpen("owned");
      return <button onClick={() => setOpen(true)}>open</button>;
    }
    render(
      <>
        <Owner />
        <SidePanel title="Other" stackKey="other" onClose={closeOther}>other content</SidePanel>
      </>,
    );
    fireEvent.click(screen.getByText("open"));
    expect(closeOther).toHaveBeenCalledTimes(1);
  });
});

describe("useSidePanelOpen", () => {
  function Owner({ late }: { late: boolean }) {
    const [open, setOpen] = useSidePanelOpen("owned");
    return (
      <>
        <button onClick={() => setOpen(true)}>open</button>
        <button onClick={() => setOpen(false)}>close</button>
        {open && <SidePanel title="Owned" stackKey="owned" onClose={() => setOpen(false)}>owned content</SidePanel>}
        {late && <SidePanel title="Late" stackKey="late" onClose={vi.fn()}>late content</SidePanel>}
      </>
    );
  }

  it("opening an already open panel that a later panel covers raises it", () => {
    const { rerender } = render(<Owner late={false} />);
    fireEvent.click(screen.getByText("open"));
    rerender(<Owner late />);
    expect(screen.getByText("owned content")).not.toBeVisible();
    fireEvent.click(screen.getByText("open"));
    expect(screen.getByText("owned content")).toBeVisible();
  });

  it("closing unmounts the panel", () => {
    render(<Owner late={false} />);
    fireEvent.click(screen.getByText("open"));
    fireEvent.click(screen.getByText("close"));
    expect(screen.queryByText("owned content")).not.toBeInTheDocument();
  });
});
