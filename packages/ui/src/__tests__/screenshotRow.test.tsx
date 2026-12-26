import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import { ScreenshotRow } from "../components/organisms/ScreenshotRow";

const shots = ["a", "b", "c"].map((id) => ({ url: `/s/${id}`, fullUrl: `/full/${id}` }));
const open = async (n: number) => {
  render(<ScreenshotRow title="Hades" shots={shots} />);
  await userEvent.click(screen.getByRole("button", { name: `Screenshot ${n} of 3` }));
  return screen.findByRole("dialog", { name: "Hades screenshots" });
};
const point = (type: "down" | "move" | "up" | "cancel", on: Element, clientY: number) =>
  fireEvent(on, new PointerEvent(`pointer${type}`, { clientY, pointerId: 1, isPrimary: true, pointerType: "touch", bubbles: true }));

describe("ScreenshotRow", () => {
  it("shows nothing without screenshots", () => {
    const { container } = render(<ScreenshotRow title="Hades" shots={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("opens the tapped picture, and moves with the previews, buttons and arrow keys", async () => {
    const viewer = await open(2);
    expect(within(viewer).getByText("2 of 3")).toBeInTheDocument();
    await userEvent.click(within(viewer).getByRole("button", { name: "Screenshot 1 of 3" }));
    expect(within(viewer).getByText("1 of 3")).toBeInTheDocument();
    expect(within(viewer).queryByRole("button", { name: "Previous screenshot" })).not.toBeInTheDocument();
    await userEvent.click(within(viewer).getByRole("button", { name: "Next screenshot" }));
    await userEvent.keyboard("{ArrowRight}");
    expect(within(viewer).getByText("3 of 3")).toBeInTheDocument();
    // The last one: nowhere further to go.
    await userEvent.keyboard("{ArrowRight}");
    expect(within(viewer).getByText("3 of 3")).toBeInTheDocument();
  });

  it("leaves the browser's Back shortcut alone", async () => {
    const viewer = await open(2);
    await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
    expect(within(viewer).getByText("2 of 3")).toBeInTheDocument();
  });

  it("says so when a picture doesn't load", async () => {
    const viewer = await open(1);
    fireEvent.error(within(viewer).getByRole("img", { name: "Screenshot 1 of 3" }));
    expect(within(viewer).getByText("Couldn't load this screenshot")).toBeInTheDocument();
  });

  it("closes with the focus on the picture I was looking at", async () => {
    await open(1);
    await userEvent.keyboard("{ArrowRight}{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Screenshot 2 of 3" })).toHaveFocus();
  });

  it("closes when the picture is pulled down far enough, not on a short pull or a swipe", async () => {
    const viewer = await open(1);
    const picture = within(viewer).getByRole("img", { name: "Screenshot 1 of 3" });
    point("down", picture, 100);
    point("move", picture, 160);
    point("up", picture, 160);
    point("down", picture, 100);
    // The browser took over: it was a sideways swipe.
    point("cancel", picture, 400);
    expect(viewer).toHaveAttribute("data-state", "open");
    point("down", picture, 100);
    point("move", picture, 300);
    point("up", picture, 300);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("has no axe violations in the viewer", async () => {
    await open(1);
    const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    expect(result.violations.map((v) => v.id)).toEqual([]);
  });
});
