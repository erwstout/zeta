import { type ColorToken, gameStatuses, parseThemeOverrides, type ThemeId, themes, type ZetaThemeOverrides } from "@zeta/ui/theme";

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

const inks = { light: "#ffffff", dark: "#000000" };

/** `color`, moved toward the ink until `reads` says so. The ink itself when nothing before it does. */
function toward(ink: string, color: string, reads: (c: string) => boolean) {
  for (let share = 0; share < 1; share += 0.05) {
    const c = share === 0 ? color : mix(color, ink, share);
    if (reads(c)) return c;
  }
  return ink;
}

/** The colors that follow from a background: cards, lines, and text, stars and statuses that stay readable on it. */
function ground(bg: string, from: ThemeId) {
  const ink = moreReadable(bg, inks.light, inks.dark);
  const light = ink === inks.dark;
  // The status colors come from the base, and are made for a dark or a light background.
  const base = light === (themes[from].scheme === "light") ? from : light ? "cartridge" : "zeta";
  // Cards step away from the text color, so they don't cost contrast. On near white or near black that's no step at all.
  const atEdge = light ? luminance(bg) > 0.8 : luminance(bg) < 0.03;
  const step = atEdge ? ink : light ? inks.light : inks.dark;
  const [surface, raised] = atEdge || !light ? [mix(bg, step, 0.05), mix(bg, step, 0.1)] : [mix(bg, step, 0.4), mix(bg, step, 0.75)];
  const grounds = [bg, surface, raised];
  const text = toward(ink, mix(ink, bg, 0.06), (c) => grounds.every((on) => contrast(c, on) >= 7));
  const color: Partial<Record<ColorToken, string>> = {
    bg,
    surface,
    raised,
    line: mix(bg, ink, 0.2),
    text,
    // As quiet as it can be while it still reads.
    muted: toward(ink, mix(ink, bg, 0.4), (c) => grounds.every((on) => contrast(c, on) >= 4.5)),
    star: toward(ink, themes[base].color.star, (c) => grounds.every((on) => contrast(c, on) >= 3)),
  };
  // Pills: the color as text on the background, and on a 16% fill of itself.
  const reads = (c: string) => grounds.every((on) => contrast(c, on) >= 4.5 && contrast(c, mix(on, c, 0.16)) >= 4.5);
  const status = Object.fromEntries(gameStatuses.map((s) => [s, toward(ink, themes[base].status[s], reads)]));
  return { base, color, status };
}

/**
 * A theme from the two colors a visitor picks, on top of the theme they started from.
 * It comes out as the app would save it, so it can be pasted in Settings → Display.
 */
export function customTheme(from: ThemeId, bg: string, accent: string): ZetaThemeOverrides {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const { base, color, status } = same(bg, themes[from].color.bg) ? { base: from, color: {}, status: {} } : ground(bg, from);
  if (!same(accent, themes[base].color.accent)) Object.assign(color, { accent, onAccent: moreReadable(accent, inks.light, inks.dark) });
  return parseThemeOverrides(JSON.stringify({ base, name: "My theme", color, status }));
}
