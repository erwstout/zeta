import { gameStatuses, resolveTheme, themeIds, themes, type ZetaTheme } from "@zeta/ui/theme";
import { describe, expect, it } from "vitest";
import { contrast, customTheme } from "./customTheme.ts";

const steps = ["00", "24", "49", "6d", "92", "b6", "db", "ff"];
const grid = steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => `#${r}${g}${b}`)));

/** Every background from every starting theme. The accent is the same color, which is the hardest case for the text on it. */
const made = themeIds.flatMap((from) => grid.map((bg) => ({ from, bg, theme: resolveTheme(customTheme(from, bg, bg)) })));

/** The worst case of a check: the lowest value, and where it is. */
const worst = (check: (theme: ZetaTheme) => number) =>
  made.map(({ from, bg, theme }) => ({ from, bg, value: check(theme) })).reduce((a, b) => (b.value < a.value ? b : a));

describe("customTheme", () => {
  it("keeps text readable on any background", () => {
    for (const token of ["text", "muted"] as const) {
      const low = worst(({ color }) => Math.min(...[color.bg, color.surface, color.raised].map((on) => contrast(color[token], on))));
      expect(low.value, `${token} on ${low.bg} from ${low.from}`).toBeGreaterThanOrEqual(4.5);
    }
    const low = worst(({ color }) => contrast(color.onAccent, color.accent));
    expect(low.value, `on accent ${low.bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps every status readable on any background", () => {
    for (const s of gameStatuses) {
      const low = worst(({ color, status }) => Math.min(...[color.bg, color.surface, color.raised].map((on) => contrast(status[s], on))));
      expect(low.value, `${s} on ${low.bg} from ${low.from}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps cards visible on any background", () => {
    const low = worst(({ color }) => contrast(color.raised, color.bg));
    expect(low.value, `raised on ${low.bg}`).toBeGreaterThan(1.05);
  });

  it("changes only what was picked", () => {
    const { bg, accent } = themes.cartridge.color;
    expect(customTheme("cartridge", bg.toLowerCase(), accent.toLowerCase())).toEqual({ base: "cartridge", name: "My theme" });
    expect(customTheme("cartridge", bg, "#004488")).toEqual({ base: "cartridge", name: "My theme", color: { accent: "#004488", onAccent: "#ffffff" } });
  });

  it("moves to a base made for the background", () => {
    expect(customTheme("zeta", "#ffffff", "#004488").base).toBe("cartridge");
    expect(customTheme("cartridge", "#101010", "#ffcc00").base).toBe("zeta");
  });
});
