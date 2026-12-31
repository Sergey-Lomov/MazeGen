import { describe, expect, it } from "vitest";
import type { PrintExportSettings } from "../store/storeTypes";
import { paperLayoutWorldGeometry } from "../pixi/PaperLayoutRenderer";
import { compositionPaperLayoutOn, shownPaperLayoutBox } from "../pixi/paperLayoutGeometry";
import { fieldOf } from "./fieldConfigFixtures";

const settings: PrintExportSettings = {
  density: "print_300",
  paperSize: "a4",
  customWidthMm: 210,
  customHeightMm: 297,
  orientation: "portrait",
  marginHMm: 10,
  sizeMode: "min_side",
  marginVMm: 12,
  scale: 1,
  scaleAutoFit: false,
  anchor: "center",
  offsetXMm: 0,
  offsetYMm: 0,
  mirror: false,
};

describe("paperLayoutWorldGeometry", () => {
  it("uses the shared paper dimensions and margins", () => {
    const geometry = paperLayoutWorldGeometry(fieldOf("square", { shape: "rect", cols: 1, rows: 1 }), settings);
    expect(geometry).not.toBeNull();
    expect(geometry?.cellSizeMm).toBeCloseTo(40 * Math.SQRT2 * 25.4 / 300);
    expect(geometry?.marginHorizontal).toBeCloseTo(10 * 40 * Math.SQRT2 / geometry!.cellSizeMm);
    expect(geometry?.marginVertical).toBeCloseTo(12 * 40 * Math.SQRT2 / geometry!.cellSizeMm);
  });

  it("ignores the legacy auto-fit flag", () => {
    expect(paperLayoutWorldGeometry(fieldOf("square", { shape: "rect", cols: 1, rows: 1 }), { ...settings, scaleAutoFit: true })?.cellSizeMm).toBeCloseTo(40 * Math.SQRT2 * 25.4 / 300);
  });

  it("rejects invalid margins", () => {
    expect(paperLayoutWorldGeometry(fieldOf("square", { shape: "rect", cols: 1, rows: 1 }), { ...settings, marginHMm: -1 })).toBeNull();
  });
});

describe("shownPaperLayoutBox", () => {
  const fieldConfig = fieldOf("square", { shape: "rect", cols: 1, rows: 1 });
  const base = {
    showPaperLayout: true,
    showCompositionPaperLayout: true,
    autoCompositions: false,
    openCard: "compositions",
    activeFloorId: "f",
    activeFieldConfig: fieldConfig,
    floorFields: { f: { fieldConfig, fieldEditMode: "custom" } },
    pngExportSettings: { print: settings },
  };

  it("is the sheet centred on the origin on the Compositions card", () => {
    const box = shownPaperLayoutBox(base)!;
    const geometry = paperLayoutWorldGeometry(fieldConfig, settings)!;
    expect(box.maxX).toBeCloseTo(geometry.sheetWidth / 2);
    expect(box.minY).toBeCloseTo(-geometry.sheetHeight / 2);
  });

  it("is shown in the custom field editor only", () => {
    expect(shownPaperLayoutBox({ ...base, openCard: "field_setup" })).not.toBeNull();
    expect(shownPaperLayoutBox({ ...base, openCard: "field_setup", floorFields: { f: { fieldConfig, fieldEditMode: "preset" } } })).toBeNull();
  });

  it("is null while switched off or on another card", () => {
    expect(shownPaperLayoutBox({ ...base, showCompositionPaperLayout: false })).toBeNull();
    expect(shownPaperLayoutBox({ ...base, autoCompositions: true })).toBeNull();
    expect(shownPaperLayoutBox({ ...base, openCard: "field_setup", showPaperLayout: false })).toBeNull();
    expect(shownPaperLayoutBox({ ...base, openCard: "generation" })).toBeNull();
  });
});

describe("compositionPaperLayoutOn", () => {
  const on = { openCard: "compositions", showCompositionPaperLayout: true, autoCompositions: false };

  it("needs the card, its own switch and auto compositions off", () => {
    expect(compositionPaperLayoutOn(on)).toBe(true);
    expect(compositionPaperLayoutOn({ ...on, openCard: "image_export" })).toBe(false);
    expect(compositionPaperLayoutOn({ ...on, showCompositionPaperLayout: false })).toBe(false);
    expect(compositionPaperLayoutOn({ ...on, autoCompositions: true })).toBe(false);
  });
});
