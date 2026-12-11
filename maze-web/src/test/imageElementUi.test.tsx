import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import * as m from "~/paraglide/messages";
import { useMazeStore } from "../store/mazeStore";
import { compositionTransientUi, defaultCompositionState } from "../store/slices/compositionSlice";
import { CompositionsFeature } from "../components/features/CompositionsFeature";
import { ImageFields, ImageWarning } from "../components/features/ImageFields";
import { ImageSourceDialog } from "../components/features/ImageSourceDialog";
import { InfoWarningBubble } from "../components/InfoWarningBubble";
import { elementProblem, imageProblemMessage } from "../composition/elementProblems";
import { elementSummary } from "../composition/elementSummary";
import { defaultImageData, IMAGE_TYPE_ID } from "../composition/imageData";
import { imageNaturalSize, imageStatus, isLocalImageUrl, loadedImage, retryImage } from "../composition/imageSource";

/** A stand-in for the browser's `Image`: it loads nothing, the test settles each request by hand. */
class FakeImage {
  static all: FakeImage[] = [];
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  crossOrigin: string | null = null;
  naturalWidth = 0;
  naturalHeight = 0;
  src = "";
  constructor() {
    FakeImage.all.push(this);
  }
  load(width: number, height: number) {
    this.naturalWidth = width;
    this.naturalHeight = height;
    act(() => this.onload?.());
  }
  fail() {
    act(() => this.onerror?.());
  }
}

const requestFor = (url: string) => FakeImage.all.filter((i) => i.src === url).at(-1)!;

describe("image sources (#1113)", () => {
  const original = globalThis.Image;
  beforeAll(() => {
    globalThis.Image = FakeImage as unknown as typeof Image;
  });
  afterAll(() => {
    globalThis.Image = original;
  });
  afterEach(() => {
    FakeImage.all = [];
  });
  beforeEach(() => {
    useMazeStore.setState({ ...defaultCompositionState(), ...compositionTransientUi });
  });
  it("tells local URLs from remote ones", () => {
    for (const url of ["blob:http://x/1", "data:image/png;base64,AA", "file:///a.png", " BLOB:x"]) expect(isLocalImageUrl(url)).toBe(true);
    for (const url of ["https://a.b/c.png", "http://a.b/c.png", ""]) expect(isLocalImageUrl(url)).toBe(false);
  });

  it("goes loading, then ready with the natural size, requested with CORS", () => {
    const url = "https://t.test/ready.png";
    expect(imageStatus(url)).toBe("loading");
    expect(loadedImage(url)).toBeNull();
    const request = requestFor(url);
    expect(request.crossOrigin).toBe("anonymous");
    request.load(30, 20);
    expect(imageStatus(url)).toBe("ready");
    expect(imageNaturalSize(url)).toEqual({ width: 30, height: 20 });
    expect(FakeImage.all.filter((i) => i.src === url)).toHaveLength(1);
  });

  it("fails on an error, on an empty picture and on an empty URL, and a failure is tried again only after `retryImage`", () => {
    const broken = "https://t.test/broken.png";
    imageStatus(broken);
    requestFor(broken).fail();
    expect(imageStatus(broken)).toBe("failed");
    expect(imageNaturalSize(broken)).toBeNull();
    imageStatus(broken);
    expect(FakeImage.all.filter((i) => i.src === broken)).toHaveLength(1);
    retryImage(broken);
    expect(imageStatus(broken)).toBe("loading");
    expect(FakeImage.all.filter((i) => i.src === broken)).toHaveLength(2);

    const empty = "https://t.test/empty.png";
    imageStatus(empty);
    requestFor(empty).load(0, 0);
    expect(imageStatus(empty)).toBe("failed");
    expect(imageStatus("")).toBe("failed");
  });

  it("explains a failed image by where it comes from, and says nothing while it loads or is fine", () => {
    const remote = "https://t.test/remote-bad.png";
    const local = "blob:http://t.test/bad";
    expect(imageProblemMessage(remote)).toBeNull();
    imageStatus(local);
    requestFor(remote).fail();
    requestFor(local).fail();
    expect(imageProblemMessage(remote)).toBe(m["composition.image.problem.url"]());
    expect(imageProblemMessage(local)).toBe(m["composition.image.problem.local"]());
    const element = { id: "e", type: IMAGE_TYPE_ID, name: "Image", visible: true, locked: false, rotation: 0, data: defaultImageData(1, remote) };
    expect(elementProblem(element, useMazeStore.getState())).toBe(m["composition.image.problem.url"]());
    expect(elementSummary(element, useMazeStore.getState())).toBe(m["composition.type.image"]());
  });

  it("the warning of a remote URL opens its explanation, a local file's has none", () => {
    const remote = "https://t.test/remote-warn.png";
    const local = "blob:http://t.test/warn";
    imageStatus(remote);
    imageStatus(local);
    requestFor(remote).fail();
    requestFor(local).fail();
    const { unmount } = render(<ImageWarning url={remote} />);
    expect(screen.queryByText(m["composition.image.problem.details"]())).toBeNull();
    fireEvent.click(screen.getByText(m["composition.image.problem.url"]()));
    expect(screen.getByText(m["composition.image.problem.details"]())).toBeInTheDocument();
    expect(screen.getByText(m["composition.image.problem.details_title"]())).toBeInTheDocument();
    unmount();
    render(<ImageWarning url={local} />);
    fireEvent.click(screen.getByText(m["composition.image.problem.local"]()));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the source dialog hands over the natural size only once the picture has settled", () => {
    const createObjectURL = vi.fn(() => "blob:http://t.test/picked");
    URL.createObjectURL = createObjectURL;
    const onConfirm = vi.fn();
    render(<ImageSourceDialog onConfirm={onConfirm} onClose={() => {}} />);
    fireEvent.change(screen.getByTestId("composition-image-file"), { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
    expect(onConfirm).not.toHaveBeenCalled();
    requestFor("blob:http://t.test/picked").load(30, 20);
    expect(onConfirm).toHaveBeenCalledWith("blob:http://t.test/picked", { width: 30, height: 20 });
  });

  it("the source dialog still confirms a picture that fails, without a size", () => {
    URL.createObjectURL = () => "blob:http://t.test/missing";
    const onConfirm = vi.fn();
    render(<ImageSourceDialog onConfirm={onConfirm} onClose={() => {}} />);
    fireEvent.change(screen.getByTestId("composition-image-file"), { target: { files: [new File(["x"], "a.png")] } });
    requestFor("blob:http://t.test/missing").fail();
    expect(onConfirm).toHaveBeenCalledWith("blob:http://t.test/missing", null);
  });

  it("shows the URL as a line (not an input) with a button that copies it", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const url = "https://t.test/a-very-long-path/picture.png";
    render(<ImageFields data={defaultImageData(1, url)} onChange={() => {}} />);
    expect(screen.getByText(url)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: m["notifications.copy"]() })); });
    expect(writeText).toHaveBeenCalledWith(url);
  });

  it("the info bubble shows the message, and opens its description under the given title on click", () => {
    render(<InfoWarningBubble message="Short" description="Long text" title="Heading" />);
    expect(screen.queryByText("Long text")).toBeNull();
    fireEvent.click(screen.getByText("Short"));
    expect(screen.getByText("Long text")).toBeInTheDocument();
    expect(screen.getByText("Heading")).toBeInTheDocument();
  });

  describe("Delete in the composition list", () => {
    const names = () => useMazeStore.getState().compositions[0].elements.map((e) => e.name);

    it("asks before removing the selected element, and removes it on confirm", () => {
      useMazeStore.getState().addCompositionElement("text");
      const [{ name }] = useMazeStore.getState().compositions[0].elements;
      render(<CompositionsFeature />);
      fireEvent.keyDown(window, { code: "Delete" });
      expect(screen.getByText(m["composition.confirm_remove"]({ name }))).toBeInTheDocument();
      expect(names()).toEqual([name]);
      fireEvent.click(screen.getByRole("button", { name: m["common.ok"]() }));
      expect(names()).toEqual([]);
    });

    it("keeps the element when the confirmation is cancelled", () => {
      useMazeStore.getState().addCompositionElement("text");
      render(<CompositionsFeature />);
      fireEvent.keyDown(window, { code: "Delete" });
      fireEvent.click(screen.getByRole("button", { name: m["common.cancel"]() }));
      expect(names()).toHaveLength(1);
    });

    it("does nothing for a locked element, with no selection, or while typing in a field", () => {
      useMazeStore.getState().addCompositionElement("text");
      const [{ id }] = useMazeStore.getState().compositions[0].elements;
      render(<CompositionsFeature />);
      const input = document.body.appendChild(document.createElement("input"));
      fireEvent.keyDown(input, { code: "Delete" });
      expect(screen.queryByRole("button", { name: m["common.ok"]() })).toBeNull();
      input.remove();
      act(() => useMazeStore.getState().setCompositionElementLocked(id, true));
      fireEvent.keyDown(window, { code: "Delete" });
      expect(screen.queryByRole("button", { name: m["common.ok"]() })).toBeNull();
      act(() => {
        useMazeStore.getState().setCompositionElementLocked(id, false);
        useMazeStore.getState().selectCompositionElement(null);
      });
      fireEvent.keyDown(window, { code: "Delete" });
      expect(screen.queryByRole("button", { name: m["common.ok"]() })).toBeNull();
    });
  });
});
