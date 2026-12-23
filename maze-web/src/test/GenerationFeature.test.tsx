import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { GenerationFeature } from "../components/features/GenerationFeature";
import { useMazeStore } from "../store/mazeStore";
import * as m from "~/paraglide/messages";
import { MAX_SEED } from "../domain/seedRange";
import { getTooltipAnchor, getTooltipControl } from "./tooltipTestUtils";

describe("GenerationFeature debug mode toggle", () => {
  it("enables and disables debug mode", () => {
    render(<GenerationFeature canGenerate={true} />);

    const checkbox = screen.getByText(m["generation.debug_mode"]())
      .closest("div")!
      .querySelector("input[type=checkbox]") as HTMLInputElement;

    fireEvent.click(checkbox);
    expect(useMazeStore.getState().debugMode).toBe(true);

    fireEvent.click(checkbox);
    expect(useMazeStore.getState().debugMode).toBe(false);
  });
});

beforeEach(() => {
  useMazeStore.setState({
    seed: 42,
    randomSeed: false,
    lastUsedSeed: null,
    seedHistory: [],
    seedHistoryIndex: 0,
    seedAttachedToHistory: false,
    qcExperiment: false,
    generationStatus: "idle",
    debugMode: false,
    error: null,
    registryError: null,
    initialConfig: { method: "recursive_backtracker" },
    elementsConfig: { one_way_chance: 0.04, teleport_chance: 0, teleport_one_way_chance: 0 },
    postEditDirty: false,
    presetGenSource: null,
    generationSourceMode: "default",
  });
});

describe("GenerationFeature — QC Only toggle", () => {
  it("reflects the store's qcExperiment value", () => {
    useMazeStore.setState({ qcExperiment: true });
    render(<GenerationFeature canGenerate={true} />);

    const checkbox = screen.getByText(m["generation.qc_experiment"]())
      .closest("div")!
      .querySelector("input[type=checkbox]") as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
  });

  it("calls setQcExperiment when toggled", () => {
    const setQcExperiment = vi.fn();
    useMazeStore.setState({ setQcExperiment });
    render(<GenerationFeature canGenerate={true} />);

    const checkbox = screen.getByText(m["generation.qc_experiment"]())
      .closest("div")!
      .querySelector("input[type=checkbox]") as HTMLInputElement;
    fireEvent.click(checkbox);

    expect(setQcExperiment).toHaveBeenCalledWith(true);
  });

  it("starts async generation directly when post-edit is not dirty", async () => {
    const generateAsync = vi.fn(() => Promise.resolve());
    useMazeStore.setState({ generateAsync });
    render(<GenerationFeature canGenerate={true} />);

    await act(async () => { fireEvent.click(screen.getByText(m["generation.generate"]())); });

    expect(generateAsync).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Enter", "Enter"],
    ["Space", " "],
  ])("starts generation from the open card with %s and clears header focus", async (code, key) => {
    const generateAsync = vi.fn(() => Promise.resolve());
    useMazeStore.setState({ generateAsync, openCard: "generation" });
    render(<GenerationFeature canGenerate={true} />);
    const header = document.createElement("button");
    document.body.append(header);
    header.focus();

    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, code, key });
    await act(async () => { header.dispatchEvent(event); });

    expect(generateAsync).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).not.toBe(header);
    header.remove();
  });

  it("shows a confirm modal instead of starting generation from the shortcut when post-edit is dirty", () => {
    const generateAsync = vi.fn(() => Promise.resolve());
    useMazeStore.setState({ generateAsync, postEditDirty: true, openCard: "generation" });
    render(<GenerationFeature canGenerate={true} />);

    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, code: "Enter", key: "Enter" }));
    });

    expect(generateAsync).not.toHaveBeenCalled();
    expect(screen.getByText(m["post_edit.confirm_regenerate"]())).toBeInTheDocument();
  });
});

describe("GenerationFeature — seed history navigation tooltips", () => {
  it("names the destination seeds when navigating within history", () => {
    useMazeStore.setState({ seed: 20, seedHistory: [10, 20, 30], seedHistoryIndex: 1 });
    render(<GenerationFeature canGenerate={true} />);

    expect(screen.getByRole("button", { name: m["generation.seed_history_prev_tooltip"]() })).toBeEnabled();
    expect(screen.getByRole("button", { name: m["generation.seed_history_next_tooltip"]() })).toBeEnabled();
    expect(getTooltipControl(m["generation.seed_history_seed"]({ seed: 10 }))).toBeEnabled();
    expect(getTooltipControl(m["generation.seed_history_seed"]({ seed: 30 }))).toBeEnabled();
  });

  it("explains unavailable navigation at history boundaries", () => {
    useMazeStore.setState({ seed: 10, seedHistory: [10, 20], seedHistoryIndex: 0 });
    render(<GenerationFeature canGenerate={true} />);

    expect(getTooltipControl(m["generation.seed_history_prev_unavailable_tooltip"]())).toBeDisabled();
    expect(getTooltipControl(m["generation.seed_history_seed"]({ seed: 20 }))).toBeEnabled();
  });

  it("explains unavailable forward navigation at the end of history", () => {
    useMazeStore.setState({ seed: 20, seedHistory: [10, 20], seedHistoryIndex: 1 });
    render(<GenerationFeature canGenerate={true} />);

    expect(getTooltipControl(m["generation.seed_history_seed"]({ seed: 10 }))).toBeEnabled();
    expect(getTooltipControl(m["generation.seed_history_next_unavailable_tooltip"]())).toBeDisabled();
  });
});

describe("GenerationFeature — random generation source toggle", () => {
  function toggle() {
    return screen.getByText(m["generation.random_source"]())
      .closest("div")!
      .querySelector("input[type=checkbox]") as HTMLInputElement;
  }

  it("reflects the store's generationSourceMode value", () => {
    useMazeStore.setState({ generationSourceMode: "random" });
    render(<GenerationFeature canGenerate={true} />);
    expect(toggle().checked).toBe(true);
  });

  it("calls setGenerationSourceMode when toggled", () => {
    const setGenerationSourceMode = vi.fn();
    useMazeStore.setState({ setGenerationSourceMode });
    render(<GenerationFeature canGenerate={true} />);
    fireEvent.click(toggle());
    expect(setGenerationSourceMode).toHaveBeenCalledWith("random");
  });

  it("is disabled when a preset generation-source pin is set", () => {
    useMazeStore.setState({ presetGenSource: { point: [1, 1] } });
    render(<GenerationFeature canGenerate={true} />);
    expect(toggle().disabled).toBe(true);
  });

  it("explains the source mode and separately explains why a pinned source disables it", () => {
    useMazeStore.setState({ presetGenSource: { point: [1, 1] } });
    render(<GenerationFeature canGenerate={true} />);
    const anchor = getTooltipAnchor(m["generation.random_source_tooltip"]());
    const description = document.getElementById(anchor.getAttribute("aria-describedby")!);
    expect(description?.textContent).toContain(m["generation.random_source_tooltip"]());
    expect(description?.textContent).toContain(m["generation.random_source_disabled_tooltip"]());
  });

  it("keeps showing the real generationSourceMode (not forced checked) while disabled by a pin (GitHub issue #640 regression)", () => {
    useMazeStore.setState({
      presetGenSource: { point: [1, 1] },
      generationSourceMode: "default",
    });
    render(<GenerationFeature canGenerate={true} />);
    const checkbox = toggle();
    expect(checkbox.disabled).toBe(true);
    expect(checkbox.checked).toBe(false);
  });
});

describe("GenerationFeature — vertex-based settings panel", () => {
  it("shows the gear icon only for custom_vertex_based and opens the settings panel on click", () => {
    useMazeStore.setState({ initialConfig: { method: "custom_vertex_based", depth_first: 0.9, corridor_chance: 0.7, branching: 0.5, directionality: 0.0, cyclicity: 0.0 } });
    render(<GenerationFeature canGenerate={true} />);

    expect(screen.queryByText(m["generation.vertex_settings_title"]())).not.toBeInTheDocument();
    fireEvent.click(getTooltipControl(m["generation.vertex_settings"]()));
    expect(screen.getByText(m["generation.vertex_settings_title"]())).toBeInTheDocument();
  });

  it("does not show the gear icon for a non-vertex-based algorithm", () => {
    render(<GenerationFeature canGenerate={true} />);
    expect(() => getTooltipControl(m["generation.vertex_settings"]())).toThrow();
  });

  it("closes the settings panel when the algorithm switches away from custom_vertex_based", () => {
    useMazeStore.setState({ initialConfig: { method: "custom_vertex_based", depth_first: 0.9, corridor_chance: 0.7, branching: 0.5, directionality: 0.0, cyclicity: 0.0 } });
    render(<GenerationFeature canGenerate={true} />);

    fireEvent.click(getTooltipControl(m["generation.vertex_settings"]()));
    expect(screen.getByText(m["generation.vertex_settings_title"]())).toBeInTheDocument();

    act(() => { useMazeStore.setState({ initialConfig: { method: "recursive_backtracker" } }); });
    expect(screen.queryByText(m["generation.vertex_settings_title"]())).not.toBeInTheDocument();
  });
});

describe("GenerationFeature — registry load failure", () => {
  it("disables the generation button when the registry failed", () => {
    const generateAsync = vi.fn(() => Promise.resolve());
    useMazeStore.setState({ registryError: "wasm load failed", generateAsync });
    render(<GenerationFeature canGenerate={true} />);

    expect(screen.queryByRole("button", { name: m["generation.retry_registry_load"]() })).toBeNull();
    const button = screen.getByRole("button", { name: m["generation.generate"]() });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(generateAsync).not.toHaveBeenCalled();
  });

  it("keeps Generate enabled without a registry error", () => {
    render(<GenerationFeature canGenerate={true} />);

    expect(screen.queryByRole("button", { name: m["generation.retry_registry_load"]() })).toBeNull();
    expect(screen.getByRole("button", { name: m["generation.generate"]() })).toBeEnabled();
  });
});

describe("GenerationFeature: zone override warnings (GitHub issue #1034)", () => {
  const hollow = { id: 1, name: "Hollow", kind: "manual" as const, cells: [] };
  const override = { id: 1, zoneIds: [1], groupIds: [], params: { corridor_chance: 0.5 } };
  const initial = useMazeStore.getState();
  const zonesState = { zones: [hollow], nextZoneId: 2, zoneOverrides: [override], nextZoneOverrideId: 2 };
  afterEach(() => useMazeStore.setState({ zones: initial.zones, zoneGroups: initial.zoneGroups, zoneOverrides: initial.zoneOverrides }));

  it("has no Warnings section for a method without zone overrides", () => {
    useMazeStore.setState({ ...zonesState });
    render(<GenerationFeature canGenerate={true} />);
    expect(screen.queryByTestId("generation-warnings")).not.toBeInTheDocument();
  });

  it("names a parameter set on an empty zone, in quotes, with the zone as a bubble; the count is the number of bubbles", () => {
    useMazeStore.setState({ ...zonesState, initialConfig: { method: "custom_vertex_based" } });
    render(<GenerationFeature canGenerate={true} />);
    expect(screen.getByText(m["common.warnings"]({ count: "1" }))).toBeInTheDocument();
    expect(screen.queryByTestId("zone-problem-chip")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText(m["common.warnings"]({ count: "1" })));
    expect(screen.getByText(m["generation.zone_override_empty_warning"]({ param: m["generation.corridor_chance"]() }))).toBeInTheDocument();
    expect(screen.getByTestId("zone-problem-chip").textContent).toBe("Hollow");
  });

  it("tells a deleted zone from an empty one through its own bubble", () => {
    useMazeStore.setState({ ...zonesState, zones: [], initialConfig: { method: "custom_vertex_based" } });
    render(<GenerationFeature canGenerate={true} />);
    fireEvent.click(screen.getByText(m["common.warnings"]({ count: "1" })));
    expect(screen.getByText(m["generation.zone_override_no_zones_warning"]())).toBeInTheDocument();
    expect(screen.queryByTestId("zone-problem-chip")).not.toBeInTheDocument();
  });
});

describe("GenerationFeature — seed field", () => {
  const seedInput = () => document.querySelector('input[name="generation-seed"]') as HTMLInputElement;

  it("sets the seed once the field is left, clamped to the range random seeds are drawn from", () => {
    useMazeStore.setState({ seed: 42, randomSeed: false });
    render(<GenerationFeature canGenerate={true} />);
    const input = seedInput();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "7" } });
    expect(useMazeStore.getState().seed).toBe(42);
    fireEvent.change(input, { target: { value: "5000000" } });
    fireEvent.blur(input);
    expect(useMazeStore.getState().seed).toBe(MAX_SEED);
  });

  it("is read-only while the seed is random", () => {
    useMazeStore.setState({ seed: 42, randomSeed: true });
    render(<GenerationFeature canGenerate={true} />);
    expect(seedInput().readOnly).toBe(true);
    expect(seedInput().value).toBe("42");
  });
});
