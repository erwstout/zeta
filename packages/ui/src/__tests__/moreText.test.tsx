import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MoreText } from "../index";

/** jsdom has no layout: says how tall the whole text is, in a box 80px tall. */
function textHeight(px: number) {
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(px);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(80);
}

describe("MoreText", () => {
  afterEach(() => vi.restoreAllMocks());

  it("cuts long text, and opens and closes it", async () => {
    textHeight(400);
    render(<MoreText>A long story.</MoreText>);
    expect(screen.getByText("A long story.")).toHaveClass("line-clamp-4");
    await userEvent.click(screen.getByRole("button", { name: "Read more" }));
    expect(screen.getByText("A long story.")).not.toHaveClass("line-clamp-4");
    await userEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(screen.getByText("A long story.")).toHaveClass("line-clamp-4");
  });

  it("has no button when the text fits", () => {
    textHeight(80);
    render(<MoreText>Short.</MoreText>);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
