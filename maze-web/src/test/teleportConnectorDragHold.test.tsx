import { describe, it, expect, beforeEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useMazeStore } from "../store/mazeStore";
import { baseStoreState } from "./storeTestHelpers";
import { useMazeStoreHeldWhileConnectorDrag } from "../components/features/useHeldWhileConnectorDrag";

beforeEach(() => {
  useMazeStore.setState({ ...baseStoreState(), teleportConnectorDragging: false, teleportConnectorEdit: null });
});

describe("teleport connector drag flag (GitHub issue #1149)", () => {
  it("is set and cleared by the action, and cleared when the edit finishes", () => {
    const st = useMazeStore.getState();
    st.setTeleportConnectorEditDragging(true);
    expect(useMazeStore.getState().teleportConnectorDragging).toBe(true);
    st.finishTeleportConnectorEdit();
    expect(useMazeStore.getState().teleportConnectorDragging).toBe(false);
    st.setTeleportConnectorEditDragging(false);
    expect(useMazeStore.getState().teleportConnectorDragging).toBe(false);
  });

  it("holds the selected value while dragging and catches up on release", () => {
    const { result } = renderHook(() => useMazeStoreHeldWhileConnectorDrag((s) => s.vectorByWallsSettings));
    const before = result.current;
    act(() => useMazeStore.getState().setTeleportConnectorEditDragging(true));
    act(() => useMazeStore.setState({ vectorByWallsSettings: { ...before } }));
    expect(result.current).toBe(before);
    act(() => useMazeStore.getState().setTeleportConnectorEditDragging(false));
    expect(result.current).toBe(useMazeStore.getState().vectorByWallsSettings);
    expect(result.current).not.toBe(before);
  });
});
