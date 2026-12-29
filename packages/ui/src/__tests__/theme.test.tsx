import { act, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { Sheet } from "../components/organisms/Sheet";
import { applyTheme, ThemeProvider, useTheme } from "../theme/ThemeProvider";
import {
  ACCENT_ON_ART_VAR,
  ART_GROUND_VAR,
  cartridgeTheme,
  cssVar,
  defaultTheme,
  gameStatuses,
  isSafeColor,
  isSafeScrim,
  parseTheme,
  parseThemeOverrides,
  resolveTheme,
  shippedThemeId,
  themes,
  themeToCssVars,
} from "../theme/tokens";

describe("tokens", () => {
  it("tokens.css matches defaultTheme", () => {
    const css = readFileSync(resolve(__dirname, "../styles/tokens.css"), "utf8");
    for (const [name, value] of Object.entries(themeToCssVars(defaultTheme))) {
      if (name === "color-scheme") continue;
      const m = css.match(new RegExp(`${name}:\\s*([^;]+);`));
      expect(m?.[1]?.replace(/\s/g, "").toLowerCase(), name).toBe(value.replace(/\s/g, "").toLowerCase());
    }
  });

  it("names variables in kebab case", () => {
    expect(cssVar("color", "onAccent")).toBe("--zeta-color-on-accent");
  });

  it("fills partial themes from the default", () => {
    const t = resolveTheme({ color: { accent: "#ff00aa" } });
    expect(t.color.accent).toBe("#ff00aa");
    expect(t.color.bg).toBe(defaultTheme.color.bg);
    expect(t.status).toEqual(defaultTheme.status);
  });

  it("drops unknown keys and unsafe values from user JSON", () => {
    const t = parseTheme(
      JSON.stringify({
        name: "Mine",
        color: { accent: "red; background: url(https://evil.example)", bg: "#101010", nope: "#fff" },
        status: { playing: "url(x)" },
      }),
    );
    expect(t.name).toBe("Mine");
    expect(t.color.accent).toBe(defaultTheme.color.accent);
    expect(t.color.bg).toBe("#101010");
    expect(t.status.playing).toBe(defaultTheme.status.playing);
    expect("nope" in t.color).toBe(false);
  });

  it("rejects non-object JSON", () => {
    expect(() => parseTheme("42")).toThrow();
  });
});

/** WCAG contrast of two #RRGGBB colors. */
const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const luminance = (c: number[]) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number[], b: number[]) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
/** `top` drawn at this strength over `under`. */
const over = (top: number[], under: number[], alpha: number) => top.map((v, i) => v * alpha + under[i]! * (1 - alpha));

describe("shipped themes", () => {
  it.each(Object.values(themes))("$name reads well everywhere its colors go", ({ color, status, scrim }) => {
    for (const ground of [color.bg, color.surface, color.raised].map(rgb)) {
      for (const text of ["text", "muted", "accent"] as const) expect(contrast(rgb(color[text]), ground), text).toBeGreaterThanOrEqual(4.5);
      expect(contrast(rgb(color.star), ground), "star").toBeGreaterThanOrEqual(3);
      // Pills: the color as text on a 16% fill of itself.
      for (const s of gameStatuses) expect(contrast(rgb(status[s]), over(rgb(status[s]), ground, 0.16)), s).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(rgb(color.onAccent), rgb(color.accent)), "onAccent").toBeGreaterThanOrEqual(4.5);
    expect(isSafeScrim(scrim.hero)).toBe(true);
  });

  it("draws the accent on dark game art only when the theme is dark", () => {
    expect(themeToCssVars(defaultTheme)[ACCENT_ON_ART_VAR]).toBe(defaultTheme.color.accent);
    expect(themeToCssVars(cartridgeTheme)[ACCENT_ON_ART_VAR]).toBe("#ffffff");
  });

  it("starts a user theme from the shipped one it names", () => {
    expect(resolveTheme({ base: "cartridge" })).toEqual(cartridgeTheme);
    const mine = parseTheme(JSON.stringify({ base: "cartridge", name: "Mine", color: { accent: "#004488" } }));
    expect(mine).toEqual({ ...cartridgeTheme, name: "Mine", color: { ...cartridgeTheme.color, accent: "#004488" } });
    for (const base of ["nope", "toString", "__proto__"]) expect(resolveTheme({ base })).toEqual(defaultTheme);
  });

  it("reads a user theme down to what it changes", () => {
    const { base: _, ...full } = { base: "cartridge", ...cartridgeTheme };
    expect(parseThemeOverrides(JSON.stringify({ ...full, base: "cartridge", name: "Mine", status: { ...full.status, playing: "#004488" } }))).toEqual({
      base: "cartridge",
      name: "Mine",
      status: { playing: "#004488" },
    });
    expect(parseThemeOverrides('{"base":"nope","color":{"accent":"url(x)"},"scrim":7}')).toEqual({ base: "zeta" });
  });

  it("gives a hero without art a ground its white text reads on", () => {
    for (const theme of Object.values(themes)) expect(contrast([255, 255, 255], rgb(themeToCssVars(theme)[ART_GROUND_VAR]!)), theme.name).toBeGreaterThan(7);
  });

  it("tells a shipped theme from a changed one", () => {
    expect(shippedThemeId(null)).toBe("zeta");
    expect(shippedThemeId({ base: "cartridge" })).toBe("cartridge");
    expect(shippedThemeId({ base: "cartridge", name: "Mine" })).toBe("cartridge");
    expect(shippedThemeId({ base: "gone" })).toBe("zeta");
    expect(shippedThemeId({ base: "cartridge", color: { accent: "#004488" } })).toBeNull();
  });
});

describe("ThemeProvider", () => {
  function Swap() {
    const { theme, setTheme } = useTheme();
    return (
      <button type="button" onClick={() => setTheme({ color: { accent: "#00ffcc" } })}>
        {theme.color.accent}
      </button>
    );
  }

  it("sets CSS variables and can switch theme at runtime", () => {
    const { container } = render(
      <ThemeProvider>
        <Swap />
      </ThemeProvider>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.getPropertyValue("--zeta-color-accent")).toBe("#C8F560");
    act(() => screen.getByRole("button").click());
    expect(root.style.getPropertyValue("--zeta-color-accent")).toBe("#00ffcc");
    expect(screen.getByRole("button")).toHaveTextContent("#00ffcc");
  });
});

describe("theme value allowlist", () => {
  it.each([
    'image-set("https://evil.example/a.png" 1x)',
    "\\75rl(https://evil.example)",
    "url(https://evil.example)",
    "red; background: url(x)",
    "var(--x)",
    "attr(data-x)",
    "rgb(0 0 0) (x)",
    "",
  ])("rejects %s", (v) => {
    expect(isSafeColor(v)).toBe(false);
    expect(isSafeScrim(v)).toBe(false);
  });

  it.each(["#C8F560", "#fff", "rebeccapurple", "rgb(10 20 30 / 50%)", "oklch(0.8 0.2 130)", "color-mix(in oklab, #fff 20%, transparent)"])(
    "accepts color %s",
    (v) => expect(isSafeColor(v)).toBe(true),
  );

  it("accepts gradients and none for the scrim, but not plain colors", () => {
    expect(isSafeScrim(defaultTheme.scrim.hero)).toBe(true);
    expect(isSafeScrim("radial-gradient(circle at 50% 0%, transparent, rgba(0,0,0,.8))")).toBe(true);
    expect(isSafeScrim("none")).toBe(true);
    expect(isSafeScrim("#000")).toBe(false);
    expect(isSafeScrim('linear-gradient(red, blue), image-set("https://x")')).toBe(false);
  });

  it("parseTheme drops the known bypasses", () => {
    const t = parseTheme(JSON.stringify({ color: { accent: 'image-set("https://x.example" 1x)', bg: "\\75rl(https://x.example)" } }));
    expect(t.color.accent).toBe(defaultTheme.color.accent);
    expect(t.color.bg).toBe(defaultTheme.color.bg);
  });
});

describe("ThemeProvider behaviour", () => {
  it("applies controlled theme changes after mount", () => {
    const { container, rerender } = render(
      <ThemeProvider theme={{ color: { accent: "#111111" } }}>
        <p>x</p>
      </ThemeProvider>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.style.getPropertyValue("--zeta-color-accent")).toBe("#111111");
    rerender(
      <ThemeProvider theme={{ color: { accent: "#222222" } }}>
        <p>x</p>
      </ThemeProvider>,
    );
    expect(root.style.getPropertyValue("--zeta-color-accent")).toBe("#222222");
  });

  it("sets colorScheme without a React style warning", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(
      <ThemeProvider defaultTheme={{ scheme: "light" }}>
        <p>x</p>
      </ThemeProvider>,
    );
    expect((container.firstElementChild as HTMLElement).style.colorScheme).toBe("light");
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it("portals outside a provider don't reset an applyTheme() theme", () => {
    applyTheme({ color: { accent: "#123456" } });
    render(
      <Sheet open onOpenChange={() => {}} title="T">
        <p>x</p>
      </Sheet>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.style.getPropertyValue("--zeta-color-accent")).toBe("");
    expect(dialog.className).not.toContain("zeta-root");
    expect(document.documentElement.style.getPropertyValue("--zeta-color-accent")).toBe("#123456");
  });
});

describe("follow-ups", () => {
  it("rejects CSS-wide keywords as colors", () => {
    for (const v of ["inherit", "initial", "unset", "currentColor"]) expect(isSafeColor(v)).toBe(false);
  });

  it("resolveTheme validates scheme and name for the controlled prop path", () => {
    const t = resolveTheme({ scheme: "neon" as never, name: 42 as never });
    expect(t.scheme).toBe(defaultTheme.scheme);
    expect(t.name).toBe(defaultTheme.name);
  });
});
