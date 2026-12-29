import { type ColorToken, parseThemeOverrides, type ThemeId, themes, type ZetaThemeOverrides } from "@zeta/ui/theme";

type Rgb = [number, number, number];

const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** `share` of `b` mixed into `a`. Both are #rrggbb, like the values of a color input. */
function mix(a: string, b: string, share: number) {
  const to = rgb(b);
  return `#${rgb(a)
    .map((v, i) => Math.round(v + ((to[i] ?? 0) - v) * share))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`;
}

function luminance(hex: string) {
  const [r, g, b] = rgb(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const moreReadable = (on: string, a: string, b: string) => (contrast(on, a) >= contrast(on, b) ? a : b);

/** The tokens that follow from a background: cards, lines and text that stays readable on all of them. */
function ground(bg: string) {
  const ink = moreReadable(bg, "#ffffff", "#0d0e12");
  const light = ink !== "#ffffff";
  // Cards step away from the text color, so they never cost contrast. On near black there's only up to go.
  const step = light || luminance(bg) < 0.03 ? "#ffffff" : "#000000";
  const [surface, raised] = light ? [mix(bg, step, 0.4), mix(bg, step, 0.75)] : [mix(bg, step, 0.05), mix(bg, step, 0.1)];
  const soft = mix(ink, bg, 0.06);
  const text = contrast(soft, bg) >= 7 ? soft : ink;
  let muted = text;
  // As quiet as it can be while it still reads (4.5:1) on the background and on cards.
  for (let share = 0.4; share > 0; share -= 0.05) {
    const quiet = mix(ink, bg, share);
    if ([bg, surface, raised].every((on) => contrast(quiet, on) >= 4.5)) {
      muted = quiet;
      break;
    }
  }
  return { light, color: { bg, surface, raised, line: mix(bg, ink, 0.2), text, muted } satisfies Partial<Record<ColorToken, string>> };
}

/**
 * A theme from the two colors a visitor picks, on top of the theme they started from.
 * It comes out as the app would save it, so it can be pasted in Settings → Display.
 */
export function customTheme(from: ThemeId, bg: string, accent: string): ZetaThemeOverrides {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const color: Partial<Record<ColorToken, string>> = {};
  let base = from;
  if (!same(bg, themes[from].color.bg)) {
    const made = ground(bg);
    // The status colors come from the base, and are made for a dark or a light background.
    if (made.light !== (themes[from].scheme === "light")) base = made.light ? "cartridge" : "zeta";
    Object.assign(color, made.color);
  }
  if (!same(accent, themes[base].color.accent)) Object.assign(color, { accent, onAccent: moreReadable(accent, "#ffffff", "#0d0e12") });
  return parseThemeOverrides(JSON.stringify({ base, name: "My theme", color }));
}
