/**
 * ZETA design tokens.
 *
 * Themeable: color, status and scrim tokens (users can override these).
 * Fixed: type, spacing, radius, elevation and the wordmark shape.
 * Components never use raw hex; they read the CSS variables below.
 */

import type { SelectOption } from "../components/atoms/Select";

export const colorTokens = ["bg", "surface", "raised", "line", "text", "muted", "accent", "onAccent", "star"] as const;
export type ColorToken = (typeof colorTokens)[number];

export const gameStatuses = ["playing", "backlog", "paused", "completed", "dropped", "wishlist"] as const;
export type GameStatus = (typeof gameStatuses)[number];

export const scrimTokens = ["hero"] as const;
export type ScrimToken = (typeof scrimTokens)[number];

export interface ZetaTheme {
  /** Display name, e.g. "ZETA Default". */
  name: string;
  /** "dark" or "light": sets `color-scheme` so native controls match. */
  scheme: "dark" | "light";
  color: Record<ColorToken, string>;
  status: Record<GameStatus, string>;
  scrim: Record<ScrimToken, string>;
}

/** A user theme: a small JSON of only the token values it changes. */
export interface ZetaThemeOverrides {
  /** The shipped theme it starts from (a `ThemeId`). Left out or unknown = ZETA Default. */
  base?: string;
  name?: string;
  scheme?: "dark" | "light";
  color?: Partial<Record<ColorToken, string>>;
  status?: Partial<Record<GameStatus, string>>;
  scrim?: Partial<Record<ScrimToken, string>>;
}

/** The theme ZETA starts with: the approved prototype look. */
export const defaultTheme: ZetaTheme = {
  name: "ZETA Default",
  scheme: "dark",
  color: {
    bg: "#0D0E12",
    surface: "#17191F",
    raised: "#22252D",
    line: "#2E323C",
    text: "#F3F1EA",
    muted: "#A0A4B0",
    accent: "#C8F560",
    onAccent: "#0D0E12",
    star: "#FFC46B",
  },
  status: {
    playing: "#C8F560",
    backlog: "#8AB4FF",
    paused: "#FFC46B",
    completed: "#7DE2B8",
    dropped: "#FF8A8A",
    wishlist: "#D7A8FF",
  },
  scrim: {
    hero: "linear-gradient(0deg, rgba(0,0,0,0.85) 0%, rgba(0,0,0,0.68) 25%, rgba(0,0,0,0.4) 50%, rgba(0,0,0,0.12) 72%, rgba(0,0,0,0) 88%)",
  },
};

/**
 * The light theme: an old handheld. Warm gray plastic, navy print, berry buttons
 * and pea-green for what's playing.
 */
export const cartridgeTheme: ZetaTheme = {
  name: "Cartridge",
  scheme: "light",
  color: {
    bg: "#E3E2DC",
    surface: "#EFEEE9",
    raised: "#FAF9F5",
    line: "#C6C5BE",
    text: "#1C1F3B",
    muted: "#50536A",
    accent: "#B81D5B",
    onAccent: "#FFFFFF",
    star: "#B86200",
  },
  status: {
    playing: "#465C0C",
    backlog: "#2B4AA8",
    paused: "#7A4800",
    completed: "#085A50",
    dropped: "#9C2618",
    wishlist: "#7238A0",
  },
  // Text over art is white in every theme, so the shade under it stays dark.
  scrim: defaultTheme.scrim,
};

/** The warm dark theme: the room where the game lets you rest. Deep green walls, cream text and one amber lamp. */
export const saveRoomTheme: ZetaTheme = {
  name: "Save Room",
  scheme: "dark",
  color: {
    bg: "#0F211E",
    surface: "#172D29",
    raised: "#203A35",
    line: "#32504A",
    text: "#F6EBD6",
    muted: "#A3BAB0",
    accent: "#FFB454",
    onAccent: "#241503",
    star: "#FFD977",
  },
  status: {
    playing: "#FFB454",
    backlog: "#93CBF5",
    paused: "#DDD0A0",
    completed: "#83E3A9",
    dropped: "#FF9E8F",
    wishlist: "#DDB8F7",
  },
  scrim: defaultTheme.scrim,
};

/** The blue theme: everyone's least favorite level. Deep sea ground, foam-white text, and coral for what to press. */
export const waterLevelTheme: ZetaTheme = {
  name: "Water Level",
  scheme: "dark",
  color: {
    bg: "#08213F",
    surface: "#0E2D52",
    raised: "#163B67",
    line: "#285282",
    text: "#E9F6FA",
    muted: "#A0BDD6",
    accent: "#FF8B78",
    onAccent: "#2B0A08",
    star: "#FFDB70",
  },
  status: {
    playing: "#FFA999",
    backlog: "#8FD0FF",
    paused: "#F5D880",
    completed: "#79EBC6",
    dropped: "#FFABC8",
    wishlist: "#CFC0FF",
  },
  scrim: defaultTheme.scrim,
};

/** Every theme ZETA ships with. Settings store the id, so a saved choice follows changes to the theme. */
export const themes = {
  zeta: defaultTheme,
  cartridge: cartridgeTheme,
  saveRoom: saveRoomTheme,
  waterLevel: waterLevelTheme,
} satisfies Record<string, ZetaTheme>;
export type ThemeId = keyof typeof themes;
export const themeIds = Object.keys(themes) as ThemeId[];

const isThemeId = (id: unknown): id is ThemeId => typeof id === "string" && Object.hasOwn(themes, id);

/** Which shipped theme a saved one is, or null when it changes how anything looks (a name alone doesn't). Nothing saved = ZETA Default. */
export function shippedThemeId(saved: ZetaThemeOverrides | null | undefined): ThemeId | null {
  if (!saved) return "zeta";
  const { base, name: _, ...changes } = saved;
  if (Object.values(changes).some((v) => v !== undefined)) return null;
  return isThemeId(base) ? base : "zeta";
}

export const statusLabels: Record<GameStatus, string> = {
  playing: "Playing",
  backlog: "Backlog",
  paused: "Paused",
  completed: "Completed",
  dropped: "Dropped",
  wishlist: "Wishlist",
};

/** Every status as a Select option, in display order. */
export const statusOptions: readonly SelectOption<GameStatus>[] = gameStatuses.map((s) => ({ value: s, label: statusLabels[s] }));

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/** CSS variable name for a token, e.g. `cssVar("color", "onAccent")` → `--zeta-color-on-accent`. */
export function cssVar(group: "color" | "status" | "scrim", token: string) {
  return `--zeta-${group}-${kebab(token)}`;
}

/** Fill in a partial user theme from the shipped theme it starts from. */
export function resolveTheme(overrides: ZetaThemeOverrides = {}): ZetaTheme {
  const base = isThemeId(overrides.base) ? themes[overrides.base] : defaultTheme;
  return {
    name: typeof overrides.name === "string" ? overrides.name.slice(0, 80) : base.name,
    scheme: overrides.scheme === "light" || overrides.scheme === "dark" ? overrides.scheme : base.scheme,
    color: { ...base.color, ...pickKnown(overrides.color, colorTokens, isSafeColor) },
    status: { ...base.status, ...pickKnown(overrides.status, gameStatuses, isSafeColor) },
    scrim: { ...base.scrim, ...pickKnown(overrides.scrim, scrimTokens, isSafeScrim) },
  };
}

/** The accent on game art, which is dark in every theme. A light theme's accent is too dark for that: white instead. */
export const ACCENT_ON_ART_VAR = "--zeta-on-art-accent";

/** The ground of a hero with no art. Its text is made for dark art, so a light theme lends its (dark) text color. */
export const ART_GROUND_VAR = "--zeta-art-ground";

/** Turn a theme into a map of CSS custom properties (color-scheme is set separately from `theme.scheme`). */
export function themeToCssVars(theme: ZetaTheme): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const t of colorTokens) vars[cssVar("color", t)] = theme.color[t];
  vars[ACCENT_ON_ART_VAR] = theme.scheme === "light" ? "#ffffff" : theme.color.accent;
  vars[ART_GROUND_VAR] = theme.scheme === "light" ? theme.color.text : theme.color.raised;
  for (const t of gameStatuses) vars[cssVar("status", t)] = theme.status[t];
  for (const t of scrimTokens) vars[cssVar("scrim", t)] = theme.scrim[t];
  return vars;
}

/** Keep only known keys whose values pass the validator (user themes are untrusted JSON). */
function pickKnown<K extends string>(obj: Partial<Record<K, string>> | undefined, keys: readonly K[], valid: (v: string) => boolean) {
  const out: Partial<Record<K, string>> = {};
  if (!obj) return out;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && valid(v)) out[k] = v;
  }
  return out;
}

/*
 * Theme values are allowlisted, not denylisted: a shared theme must never be able to
 * load anything remote (url(), image-set(), CSS escapes...). Only plain characters,
 * and only these functions, are allowed.
 */
const SAFE_CHARS = /^[#0-9a-zA-Z.,%\s/+()-]+$/;
/** Keywords that aren't colors: a theme must give a real value. */
const CSS_WIDE_KEYWORDS = new Set(["inherit", "initial", "unset", "revert", "revert-layer", "currentcolor"]);
const COLOR_FUNCTIONS = new Set(["rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color-mix"]);
const GRADIENT_FUNCTIONS = new Set(["linear-gradient", "radial-gradient", "repeating-linear-gradient", "repeating-radial-gradient"]);

function functionsAllowed(value: string, allowed: ReadonlySet<string>) {
  for (const m of value.matchAll(/([a-zA-Z-]+)\s*\(/g)) {
    if (!allowed.has(m[1]!.toLowerCase())) return false;
  }
  // Every "(" must belong to a named, allowed function.
  return (value.match(/\(/g)?.length ?? 0) === [...value.matchAll(/[a-zA-Z-]+\s*\(/g)].length;
}

// Extra check only. The regexes above are the security boundary: CSS.supports is missing in
// some environments (e.g. jsdom), and it says nothing about whether a value loads remote content.
function cssSupports(prop: string, value: string) {
  return typeof CSS === "undefined" || typeof CSS.supports !== "function" || CSS.supports(prop, value);
}

/** A safe color: hex, a named color, or rgb()/hsl()/oklch()/oklab()/color-mix()… with no quotes, escapes or urls. */
export function isSafeColor(value: string) {
  const v = value.trim();
  if (CSS_WIDE_KEYWORDS.has(v.toLowerCase())) return false;
  return v.length > 0 && v.length <= 200 && SAFE_CHARS.test(v) && functionsAllowed(v, COLOR_FUNCTIONS) && cssSupports("color", v);
}

/** A safe scrim: "none" or a linear/radial gradient built only from colors, lengths, angles and keywords. */
export function isSafeScrim(value: string) {
  const v = value.trim();
  if (v === "none") return true;
  return (
    v.length <= 512 &&
    SAFE_CHARS.test(v) &&
    /^(repeating-)?(linear|radial)-gradient\(/i.test(v) &&
    functionsAllowed(v, new Set([...GRADIENT_FUNCTIONS, ...COLOR_FUNCTIONS])) &&
    cssSupports("background-image", v)
  );
}

/**
 * Read a user theme from JSON text, down to what it changes: unknown keys, unsafe values and
 * values its base already has are dropped. Save this, so it keeps following its base.
 */
export function parseThemeOverrides(json: string): ZetaThemeOverrides {
  const raw: unknown = JSON.parse(json);
  if (!raw || typeof raw !== "object") throw new Error("Theme must be a JSON object");
  // Narrowed field by field below: every value is still unknown here.
  const o = raw as Record<string, unknown>;
  const base = isThemeId(o.base) ? o.base : "zeta";
  const from = themes[base];
  const changes = <K extends string>(v: unknown, keys: readonly K[], valid: (v: string) => boolean, same: Record<K, string>) => {
    const given: Partial<Record<K, string>> = v && typeof v === "object" ? pickKnown(v as Partial<Record<K, string>>, keys, valid) : {};
    const changed = keys.filter((k) => given[k] !== undefined && given[k] !== same[k]);
    return changed.length > 0 ? (Object.fromEntries(changed.map((k) => [k, given[k]])) as Partial<Record<K, string>>) : undefined;
  };
  const out: ZetaThemeOverrides = {
    base,
    name: typeof o.name === "string" ? o.name.slice(0, 80) : undefined,
    scheme: (o.scheme === "light" || o.scheme === "dark") && o.scheme !== from.scheme ? o.scheme : undefined,
    color: changes(o.color, colorTokens, isSafeColor, from.color),
    status: changes(o.status, gameStatuses, isSafeColor, from.status),
    scrim: changes(o.scrim, scrimTokens, isSafeScrim, from.scrim),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

/** Parse a user theme from JSON text, filled in from its base. */
export const parseTheme = (json: string): ZetaTheme => resolveTheme(parseThemeOverrides(json));
