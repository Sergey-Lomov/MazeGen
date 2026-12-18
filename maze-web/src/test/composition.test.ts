import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMazeStore } from "../store/mazeStore";
import { defaultCompositionState, compositionTransientUi } from "../store/slices/compositionSlice";
import { parseAndValidate, serializeProject } from "../store/projectExport";
import { Container, Graphics } from "pixi.js";
import { ELEMENT_TYPES, TEXT_TYPE, compositionShowsMaze, floorPictureShown } from "../composition/elementTypes";
import { CompositionLayer } from "../pixi/imageExport/CompositionLayer";
import { makeState } from "./projectExportKit";
import { MAZE_AREA_TYPE_ID } from "../composition/mazeAreaData";
import * as m from "~/paraglide/messages";
import { panelEntry } from "./panelKit";

const store = () => useMazeStore.getState();
const elements = () => store().compositions.find((c) => c.id === store().activeCompositionId)!.elements;
const PLACEHOLDER = TEXT_TYPE.id;
const MAZE_TYPE_ID = "test_maze";
const noMargin = () => ({ left: 0, right: 0, top: 0, bottom: 0 });

// The real display needs an installed MSDF font; the layer's ordering is what is under test here.
vi.mock("../pixi/imageExport/compositionElementDisplays", async () => {
  const { Container: PixiContainer } = await import("pixi.js");
  const display = (data: unknown) => Object.assign(new PixiContainer(), { label: (data as { text: string }).text });
  return { COMPOSITION_ELEMENT_DISPLAYS: { text: display } };
});

describe("composition slice (GitHub issue #1099)", () => {
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
  });

  it("starts with one empty composition", () => {
    expect(store().compositions).toHaveLength(1);
    expect(elements()).toEqual([]);
  });

  it("adds elements on top with unique ids and selects the new one", () => {
    store().addCompositionElement(PLACEHOLDER);
    store().addCompositionElement(PLACEHOLDER);
    const list = elements();
    expect(list.map((e) => e.id)).toEqual(["element_1", "element_2"]);
    expect(new Set(list.map((e) => e.name)).size).toBe(2);
    expect(store().selectedCompositionElementId).toBe("element_2");
  });

  it("adds a type that needs its data only with it, named as given, and refuses bad data", () => {
    const data = { floorId: "floor_1", area: null, offset: { x: 5, y: 6 } };
    store().addCompositionElement(MAZE_AREA_TYPE_ID);
    expect(elements()).toEqual([]);
    store().addCompositionElement(MAZE_AREA_TYPE_ID, { data: { ...data, area: -1 } });
    expect(elements()).toEqual([]);
    store().addCompositionElement(MAZE_AREA_TYPE_ID, { data, name: "  Floor 1  " });
    store().addCompositionElement(MAZE_AREA_TYPE_ID, { data });
    expect(elements().map((e) => e.data)).toEqual([data, data]);
    expect(elements()[0].name).toBe("Floor 1");
    expect(elements()[1].name).toBe(m["composition.element.default_name.maze_area"]({ number: 2 }));
  });

  it("ignores an unregistered element type", () => {
    store().addCompositionElement("nope");
    expect(elements()).toEqual([]);
  });

  it("reorders within the z-order and clamps", () => {
    for (let i = 0; i < 3; i++) store().addCompositionElement(PLACEHOLDER);
    store().moveCompositionElement("element_1", 2);
    expect(elements().map((e) => e.id)).toEqual(["element_2", "element_3", "element_1"]);
    store().moveCompositionElement("element_1", 99);
    expect(elements().map((e) => e.id)).toEqual(["element_2", "element_3", "element_1"]);
    store().moveCompositionElement("element_1", -5);
    expect(elements().map((e) => e.id)).toEqual(["element_1", "element_2", "element_3"]);
  });

  it("renames with trimming and rejects a blank name", () => {
    store().addCompositionElement(PLACEHOLDER);
    store().renameCompositionElement("element_1", "  Title  ");
    expect(elements()[0].name).toBe("Title");
    store().renameCompositionElement("element_1", "   ");
    expect(elements()[0].name).toBe("Title");
  });

  it("keeps the composition object when a patch changes nothing", () => {
    store().addCompositionElement(PLACEHOLDER);
    const before = store().compositions;
    store().setCompositionElementVisible("element_1", true);
    store().setCompositionElementLocked("element_1", false);
    store().setCompositionElementVisible("missing", false);
    expect(store().compositions).toBe(before);
  });

  it("toggles visibility and lock", () => {
    store().addCompositionElement(PLACEHOLDER);
    store().setCompositionElementVisible("element_1", false);
    store().setCompositionElementLocked("element_1", true);
    expect(elements()[0]).toMatchObject({ visible: false, locked: true });
  });

  it("protects a locked element from removal, rename and moving", () => {
    for (let i = 0; i < 2; i++) store().addCompositionElement(PLACEHOLDER);
    store().setCompositionElementLocked("element_1", true);
    store().removeCompositionElement("element_1");
    store().renameCompositionElement("element_1", "X");
    store().moveCompositionElement("element_1", 1);
    expect(elements().map((e) => e.id)).toEqual(["element_1", "element_2"]);
    expect(elements()[0].name).not.toBe("X");
  });

  it("removes an element, clears its selection and never reuses its id", () => {
    store().addCompositionElement(PLACEHOLDER);
    store().removeCompositionElement("element_1");
    expect(elements()).toEqual([]);
    expect(store().selectedCompositionElementId).toBeNull();
    store().addCompositionElement(PLACEHOLDER);
    expect(elements()[0].id).toBe("element_2");
  });
});

describe("composition layer on the main canvas", () => {
  const colorsOf = (layer: Container) => layer.children[0].children.map((c) => (c as Container).children[0].label);

  it("shows visible elements of the active composition in z-order and follows the store", () => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, openCard: "image_export" });
    const parent = new Container();
    const layer = new CompositionLayer(parent, noMargin);
    for (let i = 0; i < 3; i++) store().addCompositionElement(TEXT_TYPE.id);
    store().setCompositionElementVisible("element_2", false);
    expect(colorsOf(parent)).toEqual(["Text 1", "Text 3"]);
    store().moveCompositionElement("element_1", 2);
    expect(colorsOf(parent)).toEqual(["Text 3", "Text 1"]);
    store().removeCompositionElement("element_3");
    expect(colorsOf(parent)).toEqual(["Text 1"]);
    layer.destroy();
  });

  it("outlines the frame of the selected element in the focus blue, and nothing for a hidden or no selection", () => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, openCard: "compositions" });
    const parent = new Container();
    const layer = new CompositionLayer(parent, noMargin);
    // The grid lines are a Graphics too, under the selection: the selection is the last one.
    const selection = () => parent.children.filter((c) => c instanceof Graphics).at(-1) as Graphics;
    const outlined = () => selection().context.instructions.length > 0;
    expect(outlined()).toBe(false);
    store().addCompositionElement(TEXT_TYPE.id);
    expect(outlined()).toBe(true);
    expect(selection().bounds.maxX - selection().bounds.minX).toBeGreaterThan(0);
    const stroke = selection().context.instructions.find((i) => i.action === "stroke") as { data: { style: { color: number } } };
    expect(stroke.data.style.color).toBe(0x4a9eff);
    store().selectCompositionElement(null);
    expect(outlined()).toBe(false);
    store().selectCompositionElement("element_1");
    expect(outlined()).toBe(true);
    store().setCompositionElementVisible("element_1", false);
    expect(outlined()).toBe(false);
    store().selectCompositionElement("element_1");
    store().setCompositionElementVisible("element_1", true);
    expect(outlined()).toBe(true);
    // A picked element tool keeps the current element outlined: a press that misses it starts the next one.
    store().setCompositionTool("text");
    expect(outlined()).toBe(true);
    store().setCompositionTool(null);
    expect(outlined()).toBe(true);
    layer.destroy();
  });

  it("reuses an element's display across a rename, a lock and a reorder, and rebuilds it when its data changes", () => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, openCard: "image_export" });
    const parent = new Container();
    const layer = new CompositionLayer(parent, noMargin);
    for (let i = 0; i < 2; i++) store().addCompositionElement(PLACEHOLDER);
    const displays = () => [...parent.children[0].children];
    const [bottom, top] = displays();

    store().renameCompositionElement("element_1", "Renamed");
    store().setCompositionElementLocked("element_2", true);
    expect(displays()).toEqual([bottom, top]);

    store().moveCompositionElement("element_1", 1);
    expect(displays()).toEqual([top, bottom]);
    expect(bottom.destroyed).toBe(false);

    const element = store().compositions[0].elements.find((e) => e.id === "element_1")!;
    useMazeStore.setState({
      compositions: [{ ...store().compositions[0], elements: store().compositions[0].elements.map((e) => (e === element ? { ...e, data: { ...(e.data as object) } } : e)) }],
    });
    expect(bottom.destroyed).toBe(true);
    expect(top.destroyed).toBe(false);
    layer.destroy();
  });

  it("destroys the display of a hidden element and rebuilds it when shown again", () => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, openCard: "image_export" });
    const parent = new Container();
    const layer = new CompositionLayer(parent, noMargin);
    store().addCompositionElement(PLACEHOLDER);
    const [first] = parent.children[0].children;
    store().setCompositionElementVisible("element_1", false);
    expect(first.destroyed).toBe(true);
    store().setCompositionElementVisible("element_1", true);
    expect(parent.children[0].children).toHaveLength(1);
    layer.destroy();
  });

  it("belongs to the Image Export feature: nothing is built with another card open, and it appears when export opens", () => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, openCard: "generation" });
    store().addCompositionElement(PLACEHOLDER);
    const parent = new Container();
    const layer = new CompositionLayer(parent, noMargin);
    expect(colorsOf(parent)).toEqual([]);
    useMazeStore.setState({ openCard: "image_export" });
    expect(colorsOf(parent)).toHaveLength(1);
    useMazeStore.setState({ openCard: "compositions" });
    expect(colorsOf(parent)).toHaveLength(1);
    useMazeStore.setState({ openCard: "post_edit" });
    expect(colorsOf(parent)).toEqual([]);
    layer.destroy();
  });

  it("stops following the store once destroyed", () => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
    const parent = new Container();
    const layer = new CompositionLayer(parent, noMargin);
    layer.destroy();
    expect(() => store().addCompositionElement(TEXT_TYPE.id)).not.toThrow();
  });

  it("has a display factory and a unique id for every registered element type", async () => {
    const { COMPOSITION_ELEMENT_DISPLAYS } = await vi.importActual<typeof import("../pixi/imageExport/compositionElementDisplays")>("../pixi/imageExport/compositionElementDisplays");
    const ids = ELEMENT_TYPES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(COMPOSITION_ELEMENT_DISPLAYS[id]).toBeTypeOf("function");
  });
});

describe("maze picture on the composition canvas", () => {
  it("is shown only with a visible element of a maze-rendering type", () => {
    const element = (type: string, visible = true) => ({ id: "e", type, name: "E", visible, locked: false, rotation: 0, data: {} });
    const stateWith = (...elements: ReturnType<typeof element>[]) => ({
      compositions: [{ id: "c", name: "C", elements }],
      activeCompositionId: "c",
    });
    expect(compositionShowsMaze(stateWith())).toBe(false);
    expect(compositionShowsMaze(stateWith(element(PLACEHOLDER)))).toBe(false);
    expect(compositionShowsMaze(stateWith(element(MAZE_TYPE_ID)))).toBe(false);
    const mazeType = { ...TEXT_TYPE, id: MAZE_TYPE_ID, rendersMaze: true };
    const resolve = (id: string) => (id === MAZE_TYPE_ID ? mazeType : null);
    expect(compositionShowsMaze(stateWith(element(MAZE_TYPE_ID)), resolve)).toBe(true);
    expect(compositionShowsMaze(stateWith(element(MAZE_TYPE_ID, false)), resolve)).toBe(false);
  });
});

describe("floor picture outside the export feature", () => {
  it("is always shown with another card open, and in export only while the composition shows it", () => {
    const composition = { compositions: [{ id: "c", name: "C", elements: [] }], activeCompositionId: "c" };
    expect(floorPictureShown({ ...composition, openCard: "generation" })).toBe(true);
    expect(floorPictureShown({ ...composition, openCard: "image_export" })).toBe(false);
  });
});

describe("composition in the project file", () => {
  it("round-trips compositions, their order and counters", () => {
    let state = makeState();
    useMazeStore.setState({ ...defaultCompositionState() });
    store().addCompositionElement(PLACEHOLDER);
    store().addCompositionElement(PLACEHOLDER);
    store().setCompositionElementVisible("element_1", false);
    store().moveCompositionElement("element_1", 1);
    const { compositions, activeCompositionId, nextCompositionNumber, nextElementNumber, autoCompositions } = store();
    state = makeState({ compositions, activeCompositionId, nextCompositionNumber, nextElementNumber, autoCompositions });
    const file = parseAndValidate(JSON.parse(JSON.stringify(serializeProject(state))));
    expect(file.compositions).toEqual({ compositions, activeCompositionId, nextCompositionNumber, nextElementNumber, autoCompositions });
  });

  it("reads the optional auto compositions flag and refuses a non-boolean one", () => {
    const json = savedSection();
    delete json.compositions.autoCompositions;
    expect(parseAndValidate(structuredClone(json)).compositions.autoCompositions).toBeUndefined();
    json.compositions.autoCompositions = "yes";
    expect(() => parseAndValidate(json)).toThrow(/autoCompositions/);
  });

  function savedSection() {
    return JSON.parse(JSON.stringify(serializeProject(makeState())));
  }

  it("round-trips maze areas, including the same area added twice, and rejects bad area data", () => {
    useMazeStore.setState({ ...defaultCompositionState() });
    const data = { floorId: "floor_1", area: 3, offset: { x: 10, y: -4 } };
    store().addCompositionElement(MAZE_AREA_TYPE_ID, { data });
    store().addCompositionElement(MAZE_AREA_TYPE_ID, { data: { ...data, offset: { x: 90, y: -4 } } });
    const { compositions, activeCompositionId, nextCompositionNumber, nextElementNumber } = store();
    const json = JSON.parse(JSON.stringify(serializeProject(makeState({ compositions, activeCompositionId, nextCompositionNumber, nextElementNumber }))));
    expect(parseAndValidate(structuredClone(json)).compositions.compositions).toEqual(compositions);
    json.compositions.compositions[0].elements[0].data.area = "x";
    expect(() => parseAndValidate(json)).toThrow(/area/);
  });

  it("rejects a file without the compositions section", () => {
    const json = savedSection();
    delete json.compositions;
    expect(() => parseAndValidate(json)).toThrow(/compositions/);
  });

  it("rejects a file saved before the section existed", () => {
    const json = savedSection();
    json.version = 6;
    expect(() => parseAndValidate(json)).toThrow(/No migration for version 6/);
  });

  it("rejects no compositions, an unknown active id, an unknown element type and duplicate ids", () => {
    const withMutation = (mutate: (section: any) => void) => {
      const json = savedSection();
      mutate(json.compositions);
      return () => parseAndValidate(json);
    };
    expect(withMutation((s) => { s.compositions = []; })).toThrow(/at least one composition/);
    expect(withMutation((s) => { s.activeCompositionId = "missing"; })).toThrow(/activeCompositionId/);
    const element = { id: "e", type: PLACEHOLDER, name: "E", visible: true, locked: false, rotation: 0, data: { x: 0, y: 0, width: 50, height: 20, text: "T", font: { family: "", weight: 400 }, fontSize: 10, color: "#000000", align: "top_left", textMargin: 1, backgroundShape: "none", cornerRadius: 3, skew: 20, gap: 0, borderWidth: 0, fillColor: 0, borderColor: 0 } };
    expect(withMutation((s) => { s.compositions[0].elements = [{ ...element, type: "mystery" }]; })).toThrow(/unknown composition element type "mystery"/);
    expect(withMutation((s) => { s.compositions[0].elements = [element, element]; })).toThrow(/Duplicate composition element id/);
    expect(withMutation((s) => { s.compositions[0].elements = [{ ...element, data: "not an object" }]; })).toThrow(/data/);
    // A bad field in the data is read leniently (the text data takes its default), not rejected.
    expect(withMutation((s) => { s.compositions[0].elements = [{ ...element, data: { ...element.data, color: "red" } }]; })).not.toThrow();
  });

  it("loads the saved compositions and resets the transient selection and the panels", async () => {
    useMazeStore.setState({ ...defaultCompositionState() });
    store().addCompositionElement(PLACEHOLDER);
    const saved = serializeProject(makeState({ ...store() }));
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi, panelStacks: { compositions: [panelEntry("composition", {})] }, selectedCompositionElementId: "stale" });
    await store().loadProject(parseAndValidate(JSON.parse(JSON.stringify(saved))));
    expect(elements().map((e) => e.id)).toEqual(["element_1"]);
    expect(store().panelStacks).toEqual({});
    expect(store().selectedCompositionElementId).toBeNull();
  });
});
