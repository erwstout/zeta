import { composeStories } from "@storybook/react-vite";
import type { ComponentType } from "react";
import { render } from "@testing-library/react";
import axe from "axe-core";
import { describe, expect, it } from "vitest";
import preview from "../../.storybook/preview";
import * as atoms from "../stories/Atoms.stories";
import * as molecules from "../stories/Molecules.stories";
import * as organisms from "../stories/Organisms.stories";
import * as tokens from "../stories/Tokens.stories";

// axe smoke test for every story. Color contrast needs real layout (checked in Storybook, not jsdom);
// "region" is a page-level rule that doesn't apply to isolated components.
const groups = { tokens, atoms, molecules, organisms };

describe.each(Object.entries(groups))("%s stories have no axe violations", (_, mod) => {
  const stories = composeStories(mod, preview) as unknown as Record<string, ComponentType>;
  it.each(Object.entries(stories))("%s", async (_name, Story) => {
    const { container } = render(<Story />);
    void container;
    // document.body, not the container, so portaled UI (Sheet, Select) is checked too.
    const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    const summary = result.violations.map(
      (v) =>
        `${v.id}: ${v.nodes
          .map((n) => n.html)
          .slice(0, 2)
          .join(" | ")}`,
    );
    expect(summary).toEqual([]);
  });
});

describe("portaled UI", () => {
  it("an open Sheet has no axe violations", async () => {
    const { Sheet } = await import("../components/organisms/Sheet");
    const { Button } = await import("../components/atoms/Button");
    render(
      <Sheet open onOpenChange={() => {}} title="Log a session" footer={<Button variant="primary">Save</Button>}>
        <p>Body</p>
      </Sheet>,
    );
    const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
    expect(result.violations.map((v) => v.id)).toEqual([]);
  });
});
