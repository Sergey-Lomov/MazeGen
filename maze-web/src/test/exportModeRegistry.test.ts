import { describe, it, expect } from "vitest";
import { EXPORT_MODES, resolveExportMode } from "../components/features/exportModeRegistry";

describe("exportModeRegistry", () => {
  it("lists the digital image first, then print, each with its own settings panel", () => {
    expect(EXPORT_MODES.map((mode) => mode.id)).toEqual(["digital", "print"]);
    expect(new Set(EXPORT_MODES.map((mode) => mode.SettingsPanel)).size).toBe(EXPORT_MODES.length);
  });

  it("resolves a known mode id to its descriptor", () => {
    expect(resolveExportMode("print")?.id).toBe("print");
  });

  it("returns null for an unknown mode id instead of throwing", () => {
    expect(resolveExportMode("not_a_mode" as never)).toBeNull();
  });

  it("every registered mode has a non-empty label", () => {
    for (const mode of EXPORT_MODES) expect(mode.label()).toBeTruthy();
  });
});
