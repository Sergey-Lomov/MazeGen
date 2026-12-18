import { describe, it, expect, beforeEach } from "vitest";
import { screen, fireEvent, act, within } from "@testing-library/react";
import { ZoneEditPanel } from "../components/features/ZoneEditPanel";
import { renderPanelView } from "./panelRender";
import { useMazeStore } from "../store/mazeStore";
import { zonesInitialState } from "../store/slices/zonesSlice";
import { autoZoneIdOf } from "../domain/autoZones";
import { zoneDisplayName } from "../domain/selectors/zoneSelectors";
import type { Zone } from "../wasm/mazeService";
import * as m from "~/paraglide/messages";

const zones: Zone[] = [
  { id: 1, name: "Hall", kind: "manual", cells: [[0, 0, 0], [0, 1, 0]] },
  { id: 2, name: "", kind: "manual", cells: [[0, 1, 0]] },
  { id: 3, name: "Far", kind: "manual", cells: [[0, 5, 5]] },
];

function setup(editId: number) {
  useMazeStore.setState({ ...zonesInitialState, openCard: "zones", zones, nextZoneId: 4, zoneEditDraft: zones.find((z) => z.id === editId) ?? null, activeFloorId: useMazeStore.getState().floors[0].id });
  renderPanelView(ZoneEditPanel, "zones", "zone-edit", {});
}

/** Whether the zone editor entry is still in the Zones stack. */
const editorOpen = () => (useMazeStore.getState().panelStacks.zones ?? []).some((e) => e.kind === "zone-edit");

describe("ZoneEditPanel", () => {
  beforeEach(() => useMazeStore.setState({ ...zonesInitialState }));

  it("shows the size and lists the zones it intersects with as bubbles", () => {
    setup(1);
    expect(screen.getByText(m["zones.size_plural"]({ count: 2 }))).toBeInTheDocument();
    expect(screen.getByText(m["zones.intersections_title"]())).toBeInTheDocument();
    expect(screen.getByText(m["zones.default_name"]({ id: 2 }))).toBeInTheDocument();
  });

  it("Clear asks for confirmation, then empties the draft", () => {
    setup(1);
    fireEvent.click(screen.getByText(m["zones.clear"]()));
    expect(useMazeStore.getState().zoneEditDraft?.cells).toHaveLength(2);
    fireEvent.click(screen.getByText(m["common.cancel"]()));
    expect(useMazeStore.getState().zoneEditDraft?.cells).toHaveLength(2);
    fireEvent.click(screen.getByText(m["zones.clear"]()));
    fireEvent.click(screen.getByText(m["common.ok"]()));
    expect(useMazeStore.getState().zoneEditDraft?.cells).toEqual([]);
  });

  it("keeps the Intersections section, with its switch, when nothing intersects", () => {
    setup(3);
    expect(screen.getByText(m["zones.intersections_title"]())).toBeInTheDocument();
    expect(screen.getByLabelText(m["zones.intersections_show_auto"]())).not.toBeChecked();
  });

  it("lists intersections with automatic zones only while the switch is on", () => {
    const auto: Zone = { id: autoZoneIdOf("maze")!, name: "", kind: "auto", cells: [[0, 0, 0]] };
    useMazeStore.setState({ ...zonesInitialState, openCard: "zones", zones: [...zones, auto], nextZoneId: 4, zoneEditDraft: zones[0], activeFloorId: useMazeStore.getState().floors[0].id });
    renderPanelView(ZoneEditPanel, "zones", "zone-edit", {});
    const autoName = zoneDisplayName(auto, useMazeStore.getState().floors);
    expect(screen.queryByText(autoName)).toBeNull();
    fireEvent.click(screen.getByLabelText(m["zones.intersections_show_auto"]()));
    expect(screen.getByText(autoName)).toBeInTheDocument();
  });

  it("hovering an intersection bubble highlights that zone instead of the edited one", () => {
    setup(1);
    fireEvent.mouseEnter(screen.getByText(m["zones.default_name"]({ id: 2 })));
    expect(useMazeStore.getState().hoveredZoneId).toBe(2);
    fireEvent.mouseLeave(screen.getByText(m["zones.default_name"]({ id: 2 })));
    expect(useMazeStore.getState().hoveredZoneId).toBeNull();
  });

  it("fills the name field with the default name of an unnamed zone", () => {
    setup(2);
    expect(screen.getByDisplayValue(m["zones.default_name"]({ id: 2 }))).toBeInTheDocument();
  });

  it("disables the colour reset while the colour is automatic and resets an explicit one", () => {
    setup(1);
    const reset = screen.getByRole("button", { name: m["zones.color_reset"]() });
    expect(reset).toBeDisabled();
    act(() => useMazeStore.getState().setZoneColor(0x123456));
    expect(screen.getByRole("button", { name: m["zones.color_reset"]() })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: m["zones.color_reset"]() }));
    expect(useMazeStore.getState().zoneEditDraftColor).toBeNull();
  });

  it("the close cross asks before discarding the draft", () => {
    setup(1);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByText(m["zones.cancel_confirm"]())).toBeInTheDocument();
    expect(editorOpen()).toBe(true);
    fireEvent.click(screen.getByText(m["common.cancel"]()));
    expect(editorOpen()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByText(m["common.ok"]()));
    expect(editorOpen()).toBe(false);
    expect(useMazeStore.getState().zoneEditDraft).toBeNull();
  });

  it("a root panel opened elsewhere discards the draft without asking (GitHub issue #1111)", () => {
    setup(1);
    act(() => useMazeStore.getState().replacePanels("zones", {}));
    expect(editorOpen()).toBe(false);
    expect(useMazeStore.getState().zoneEditDraft).toBeNull();
    expect(screen.queryByText(m["zones.cancel_confirm"]())).toBeNull();
  });

  it("Done commits the draft and closes the editor", () => {
    setup(1);
    fireEvent.click(screen.getByText(m["zones.edit_done"]()));
    expect(editorOpen()).toBe(false);
    expect(useMazeStore.getState().zoneEditDraft).toBeNull();
  });

  it("renames the zone from the name field", () => {
    setup(1);
    fireEvent.change(screen.getByDisplayValue("Hall"), { target: { value: "Lobby" } });
    expect(useMazeStore.getState().zoneEditDraft?.name).toBe("Lobby");
    expect(useMazeStore.getState().zones[0].name).toBe("Hall");
  });
});

describe("zone editor groups", () => {
  beforeEach(() => useMazeStore.setState({
    ...zonesInitialState, openCard: "zones", activeFloorId: useMazeStore.getState().floors[0].id, zones, nextZoneId: 4, zoneEditDraft: zones[1], zoneEditDraftGroupIds: [1],
    zoneGroups: [{ id: 1, name: "Has", zoneIds: [2] }, { id: 2, name: "Free", zoneIds: [] }], nextZoneGroupId: 3,
  }));

  it("lists the zone's groups and removes it from one with the trash", () => {
    renderPanelView(ZoneEditPanel, "zones", "zone-edit", {});
    const rows = screen.getAllByTestId("zone-group-row");
    expect(rows).toHaveLength(1);
    fireEvent.click(within(rows[0]).getByRole("button", { name: m["zone_groups.remove_zone"]() }));
    expect(useMazeStore.getState().zoneEditDraftGroupIds).toEqual([]);
    // Only the draft changed: the group keeps the zone until Done.
    expect(useMazeStore.getState().zoneGroups[0].zoneIds).toEqual([2]);
    expect(screen.getByText(m["zones.no_groups"]())).toBeInTheDocument();
  });

  it("New group queues a group to create on Done; its trash takes it back, and no group exists meanwhile", () => {
    renderPanelView(ZoneEditPanel, "zones", "zone-edit", {});
    fireEvent.click(screen.getByRole("button", { name: m["zone_groups.add_to_group"]() }));
    fireEvent.click(screen.getByText(m["zone_groups.new"]()));
    fireEvent.change(screen.getAllByRole("textbox").at(-1)!, { target: { value: "Fresh" } });
    fireEvent.click(screen.getByText(m["common.ok"]()));
    expect(useMazeStore.getState().zoneEditDraftNewGroups).toEqual(["Fresh"]);
    expect(useMazeStore.getState().zoneGroups).toHaveLength(2);
    const row = screen.getAllByTestId("zone-group-row").find((r) => r.textContent?.includes("Fresh"))!;
    fireEvent.click(within(row).getByRole("button", { name: m["zone_groups.remove_zone"]() }));
    expect(useMazeStore.getState().zoneEditDraftNewGroups).toEqual([]);
  });

  it("the plus opens the picker; a click adds the zone and closes it", () => {
    renderPanelView(ZoneEditPanel, "zones", "zone-edit", {});
    fireEvent.click(screen.getByRole("button", { name: m["zone_groups.add_to_group"]() }));
    // Only the group without the zone is offered.
    const cells = screen.getAllByTestId("zone-group-cell");
    expect(cells).toHaveLength(1);
    fireEvent.click(within(cells[0]).getByText("Free"));
    expect(useMazeStore.getState().zoneEditDraftGroupIds).toEqual([1, 2]);
    expect(useMazeStore.getState().zoneGroups[1].zoneIds).toEqual([]);
    expect(screen.queryByTestId("zone-group-cell")).toBeNull();
  });
});

