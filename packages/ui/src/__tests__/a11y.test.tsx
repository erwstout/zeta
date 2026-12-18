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

// axe smoke test for every story. Color contrast needs real layout, so it is checked in Storybook, not jsdom.
const groups = { tokens, atoms, molecules, organisms };

describe.each(Object.entries(groups))("%s stories have no axe violations", (_, mod) => {
  const stories = composeStories(mod, preview) as unknown as Record<string, ComponentType>;
  it.each(Object.entries(stories))("%s", async (_name, Story) => {
    const { container } = render(<Story />);
    const result = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    const summary = result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).slice(0, 2).join(" | ")}`);
    expect(summary).toEqual([]);
  });
});
