import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { ScenarioOverridesSection } from "../components/features/ScenarioOverridesSection";
import { LinkContextProvider, type LinkContextValue } from "../components/features/LinkContext";
import { resolveScenarioVariable } from "../store/scenarioNodeEventStyle";
import { DEFAULT_SCENARIO_NODE_EVENT_SETTINGS as D, DEFAULT_VECTOR_BY_WALLS_SETTINGS } from "../store/slices/imageExportDefaults";
import type { ScenarioNodeEventSettings } from "../store/imageExportTypes";
import * as m from "~/paraglide/messages";

const linkContext = {
  links: [],
  registry: {},
  onSetLinkEnabled: vi.fn(),
  onAddLink: vi.fn(),
  activePaths: new Set<string>(),
  gate: () => true,
} as unknown as LinkContextValue<string>;

function renderSection(variableOverrides: ScenarioNodeEventSettings["variableOverrides"], onChange = vi.fn(), signColored: ScenarioNodeEventSettings["value"]["signColored"] = []) {
  const settings: ScenarioNodeEventSettings = { ...D, variableOverrides, value: { ...D.value, signColored } };
  const full = { ...DEFAULT_VECTOR_BY_WALLS_SETTINGS, scenarioNodeEvents: settings };
  render(
    <LinkContextProvider value={linkContext}>
      <ScenarioOverridesSection settings={settings} variableIds={[1, 2]} resolveLook={(variable) => resolveScenarioVariable(full, variable)} onChange={onChange} baseColors={[]} />
    </LinkContextProvider>,
  );
  return onChange;
}

/** The label of an override row: its place in the settings and its own name, on one line. */
const path = (...parts: string[]) => parts.map((part) => (part in messageOf ? messageOf[part]() : part)).join(" → ");
const messageOf: Record<string, () => string> = {
  marker_group: () => m["image_export.scenario.marker_group"](), body_group: () => m["image_export.scenario.body_group"](),
  repeat_group: () => m["image_export.scenario.repeat_group"](), plate_group: () => m["image_export.scenario.plate_group"](),
};

const block = (id: number) => screen.getByText(m["image_export.scenario.variable_section"]({ name: String(id) })).parentElement!.parentElement!;

describe("ScenarioOverridesSection (GitHub issue #1157)", () => {
  it("each variable has its own block, with no rows until a parameter is added", () => {
    renderSection({});
    expect(screen.getByText(m["image_export.scenario.variable_section"]({ name: "1" }))).toBeTruthy();
    expect(screen.getByText(m["image_export.scenario.variable_section"]({ name: "2" }))).toBeTruthy();
    expect(screen.queryByText(m["image_export.scenario.marker_group"]())).toBeNull();
    expect(screen.queryAllByRole("button", { name: m["image_export.scenario.override_remove"]() })).toHaveLength(0);
  });

  it("the add button opens a dialog with the whole hierarchy, and the picked parameter is added with the variable's current value and closes it", () => {
    const onChange = renderSection({});
    fireEvent.click(within(block(1)).getByRole("button", { name: m["image_export.scenario.override_add"]() }));
    const dialog = within(screen.getByRole("dialog", { name: m["image_export.scenario.override_dialog_title"]({ name: "1" }) }));
    const names = dialog.getAllByRole("group").map((g) => g.getAttribute("aria-label"));
    expect(names).toEqual([
      m["image_export.scenario.marker_group"](), m["image_export.scenario.body_group"](), m["image_export.scenario.icon_group"](),
      m["image_export.scenario.value_group"](), m["image_export.scenario.settings_group"](), m["image_export.scenario.text_group"](), m["image_export.scenario.plate_group"](),
      m["image_export.scenario.repeat_group"](), m["image_export.scenario.text_group"](), m["image_export.scenario.plate_group"](),
    ]);
    const valueText = within(dialog.getAllByRole("group", { name: m["image_export.scenario.text_group"]() })[0]);
    fireEvent.click(valueText.getByRole("option", { name: m["image_export.scenario.text_size"]() }));
    expect(onChange).toHaveBeenCalledWith({ variableOverrides: { "1": { value: { textSize: D.value.textSize } } } });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("an overridden parameter has a row under its headings; the dialog still lists it, grey and not selectable", () => {
    const onChange = renderSection({ "1": { size: 20, repeat: { skew: 5 } } });
    const mine = within(block(1));
    expect(mine.getByText(path("marker_group", "body_group", m["image_export.vector_by_walls.marker_size"]()))).toBeTruthy();
    expect(mine.getByText(path("repeat_group", "plate_group", m["image_export.floors.skew"]()))).toBeTruthy();
    expect(mine.getAllByRole("button", { name: m["image_export.scenario.override_remove"]() })).toHaveLength(2);
    expect(within(block(2)).queryAllByRole("button", { name: m["image_export.scenario.override_remove"]() })).toHaveLength(0);
    fireEvent.click(mine.getByRole("button", { name: m["image_export.scenario.override_add"]() }));
    const dialog = within(screen.getByRole("dialog"));
    const taken = within(dialog.getByRole("group", { name: m["image_export.scenario.body_group"]() })).getByRole("option", { name: m["image_export.vector_by_walls.marker_size"]() });
    expect(taken.getAttribute("aria-disabled")).toBe("true");
    expect(within(dialog.getByRole("group", { name: m["image_export.scenario.body_group"]() })).getByRole("option", { name: m["image_export.vector_by_walls.marker_shape"]() }).getAttribute("aria-disabled")).toBeNull();
    const repeatPlate = within(dialog.getAllByRole("group", { name: m["image_export.scenario.plate_group"]() })[1]);
    expect(repeatPlate.getByRole("option", { name: m["image_export.floors.skew"]() }).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(taken);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("a row names its place in the settings in its own label instead of standing under headings", () => {
    renderSection({ "1": { pictogramColor: 0x123456, value: { textSize: 9 } } });
    const mine = within(block(1));
    expect(mine.getByText(`${m["image_export.scenario.marker_group"]()} → ${m["image_export.scenario.icon_group"]()} → ${m["image_export.scenario.pictogram_color"]()}`)).toBeTruthy();
    expect(mine.getByText(`${m["image_export.scenario.value_group"]()} → ${m["image_export.scenario.text_group"]()} → ${m["image_export.scenario.text_size"]()}`)).toBeTruthy();
    expect(mine.queryByText(m["image_export.scenario.marker_group"]())).toBeNull();
  });

  it("the rows of a variable follow the order of the dialog", () => {
    renderSection({ "1": { pictogramStrokeWidth: 2, shape: "star", repeat: { skew: 9 } } });
    const mine = block(1);
    const order = [m["image_export.vector_by_walls.marker_shape"](), m["image_export.scenario.pictogram_stroke_width"](), m["image_export.floors.skew"]()];
    const positions = order.map((label) => mine.textContent!.indexOf(label));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((x, y) => x - y)).toEqual(positions);
  });

  it("the trash of a row returns the parameter to the common value and drops the variable once nothing is overridden", () => {
    const onChange = renderSection({ "1": { size: 20 }, "2": { shape: "star" } });
    fireEvent.click(within(block(1)).getByRole("button", { name: m["image_export.scenario.override_remove"]() }));
    expect(onChange).toHaveBeenCalledWith({ variableOverrides: { "2": { shape: "star" } } });
  });

  it("a color of a variable can be handed to the sign even where the common color is its own, and shows the note then", () => {
    renderSection({ "1": { fillColor: 0x123456, signColored: { markerFill: true } } });
    expect(within(block(1)).getByText(m["image_export.scenario.by_sign"]())).toBeTruthy();
  });

  it("a color added where the common one is by sign starts by sign, following the common decision", () => {
    renderSection({ "1": { fillColor: 0x123456 } }, vi.fn(), ["markerFill"]);
    expect(within(block(1)).getByText(m["image_export.scenario.by_sign"]())).toBeTruthy();
  });
});
