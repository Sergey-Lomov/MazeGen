import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const retryImage = vi.fn();
const notifyBackdropGapsHint = vi.fn();
vi.mock("../composition/imageSource", () => ({ retryImage: (url: string) => retryImage(url) }));
vi.mock("../notifications/imageExportNotifications", () => ({ notifyBackdropGapsHint: () => notifyBackdropGapsHint() }));
vi.mock("../components/features/ImageFields", () => ({ ImageWarning: ({ url }: { url: string }) => <div data-testid="image-warning">{url}</div> }));
vi.mock("../components/features/ImageSourceDialog", () => ({
  ImageSourceDialog: ({ onConfirm }: { onConfirm: (url: string) => void }) => <button onClick={() => onConfirm("picked.png")}>confirm-image</button>,
}));

import { BackdropSubsection } from "../components/features/BackdropSubsection";
import * as m from "~/paraglide/messages";

function setup(over: { backdropUrl?: string; simulateGaps?: boolean } = {}) {
  const props = {
    settings: { backdropUrl: over.backdropUrl ?? "", backdropFit: "fit" as const },
    simulateGaps: over.simulateGaps ?? false,
    setUrl: vi.fn(),
    setFit: vi.fn(),
    expanded: true,
    onToggle: vi.fn(),
  };
  render(<BackdropSubsection {...props} />);
  return props;
}

describe("BackdropSubsection", () => {
  beforeEach(() => {
    retryImage.mockClear();
    notifyBackdropGapsHint.mockClear();
  });

  it("shows no warning and a disabled remove button while no backdrop is chosen", () => {
    setup();
    expect(screen.queryByTestId("image-warning")).toBeNull();
    expect((screen.getByText(m["image_export.vector_by_walls.backdrop_remove"]()) as HTMLButtonElement).disabled).toBe(true);
  });

  it("clears the url with the remove button", () => {
    const props = setup({ backdropUrl: "a.png" });
    expect(screen.getByTestId("image-warning").textContent).toBe("a.png");
    fireEvent.click(screen.getByText(m["image_export.vector_by_walls.backdrop_remove"]()));
    expect(props.setUrl).toHaveBeenCalledWith("");
  });

  it("sets the picked url and hints at the gap simulation only while it is on", () => {
    const off = setup({ simulateGaps: false });
    fireEvent.click(screen.getByText(m["image_export.vector_by_walls.backdrop_choose"]()));
    fireEvent.click(screen.getByText("confirm-image"));
    expect(off.setUrl).toHaveBeenCalledWith("picked.png");
    expect(retryImage).toHaveBeenCalledWith("picked.png");
    expect(notifyBackdropGapsHint).not.toHaveBeenCalled();
  });

  it("hints at the gap simulation when a backdrop is picked while it is on", () => {
    setup({ simulateGaps: true });
    fireEvent.click(screen.getByText(m["image_export.vector_by_walls.backdrop_choose"]()));
    fireEvent.click(screen.getByText("confirm-image"));
    expect(notifyBackdropGapsHint).toHaveBeenCalledTimes(1);
  });

  it("renders nothing below the header while collapsed", () => {
    const props = { settings: { backdropUrl: "", backdropFit: "fit" as const }, simulateGaps: false, setUrl: vi.fn(), setFit: vi.fn(), expanded: false, onToggle: vi.fn() };
    render(<BackdropSubsection {...props} />);
    expect(screen.queryByText(m["image_export.vector_by_walls.backdrop_choose"]())).toBeNull();
  });
});
