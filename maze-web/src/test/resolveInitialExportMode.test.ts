import { describe, it, expect } from "vitest";
import { resolveInitialExportMode, DEFAULT_PNG_EXPORT_SETTINGS } from "../store/slices/imageExportDefaults";
import { floorScale } from "../components/features/ExportScaleRow";

const { print: defaultPrint } = DEFAULT_PNG_EXPORT_SETTINGS;

describe("resolveInitialExportMode", () => {
  it("keeps the saved mode while print is untouched", () => {
    expect(resolveInitialExportMode({ outputMode: "digital", print: defaultPrint }, false)).toBe("digital");
    expect(resolveInitialExportMode({ outputMode: "print", print: defaultPrint }, false)).toBe("print");
  });

  it("picks print once any print setting differs from the default", () => {
    expect(resolveInitialExportMode({ outputMode: "digital", print: { ...defaultPrint, marginHMm: 12 } }, false)).toBe("print");
    expect(resolveInitialExportMode({ outputMode: "digital", print: { ...defaultPrint, anchor: "custom" } }, false)).toBe("print");
  });

  it("picks print while the sheet layout is shown on the field", () => {
    expect(resolveInitialExportMode({ outputMode: "digital", print: defaultPrint }, true)).toBe("print");
  });

  it("does not depend on the key order of the print settings", () => {
    const reordered = Object.fromEntries(Object.entries(defaultPrint).reverse()) as typeof defaultPrint;
    expect(resolveInitialExportMode({ outputMode: "digital", print: reordered }, false)).toBe("digital");
  });
});

describe("floorScale", () => {
  it("rounds down to 2 decimals", () => {
    expect(floorScale(1.239)).toBe(1.23);
    expect(floorScale(2)).toBe(2);
  });
});
