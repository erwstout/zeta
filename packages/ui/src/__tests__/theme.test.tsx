import { act, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ThemeProvider, useTheme } from "../theme/ThemeProvider";
import { cssVar, defaultTheme, parseTheme, resolveTheme, themeToCssVars } from "../theme/tokens";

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

describe("ThemeProvider", () => {
  function Swap() {
    const { theme, setTheme } = useTheme();
    return <button onClick={() => setTheme({ color: { accent: "#00ffcc" } })}>{theme.color.accent}</button>;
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
