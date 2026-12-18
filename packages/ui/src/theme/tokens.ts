/**
 * ZETA design tokens.
 *
 * Themeable: color, status and scrim tokens (users can override these).
 * Fixed: type, spacing, radius, elevation and the wordmark shape.
 * Components never use raw hex; they read the CSS variables below.
 */

export const colorTokens = [
  "bg",
  "surface",
  "raised",
  "line",
  "text",
  "muted",
  "accent",
  "onAccent",
  "star",
] as const;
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
  name?: string;
  scheme?: "dark" | "light";
  color?: Partial<Record<ColorToken, string>>;
  status?: Partial<Record<GameStatus, string>>;
  scrim?: Partial<Record<ScrimToken, string>>;
}

/** The one theme ZETA ships with: the approved prototype look. */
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
    hero: "linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,0.78) 100%)",
  },
};

export const statusLabels: Record<GameStatus, string> = {
  playing: "Playing",
  backlog: "Backlog",
  paused: "Paused",
  completed: "Completed",
  dropped: "Dropped",
  wishlist: "Wishlist",
};

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/** CSS variable name for a token, e.g. `cssVar("color", "onAccent")` → `--zeta-color-on-accent`. */
export function cssVar(group: "color" | "status" | "scrim", token: string) {
  return `--zeta-${group}-${kebab(token)}`;
}

/** Fill in a partial user theme with default values. */
export function resolveTheme(overrides: ZetaThemeOverrides = {}, base: ZetaTheme = defaultTheme): ZetaTheme {
  return {
    name: overrides.name ?? base.name,
    scheme: overrides.scheme ?? base.scheme,
    color: { ...base.color, ...pickKnown(overrides.color, colorTokens) },
    status: { ...base.status, ...pickKnown(overrides.status, gameStatuses) },
    scrim: { ...base.scrim, ...pickKnown(overrides.scrim, scrimTokens) },
  };
}

/** Turn a theme into a map of CSS custom properties. */
export function themeToCssVars(theme: ZetaTheme): Record<string, string> {
  const vars: Record<string, string> = { "color-scheme": theme.scheme };
  for (const t of colorTokens) vars[cssVar("color", t)] = theme.color[t];
  for (const t of gameStatuses) vars[cssVar("status", t)] = theme.status[t];
  for (const t of scrimTokens) vars[cssVar("scrim", t)] = theme.scrim[t];
  return vars;
}

/** Keep only known keys whose values are safe CSS values (user themes are untrusted JSON). */
function pickKnown<K extends string>(obj: Partial<Record<K, string>> | undefined, keys: readonly K[]) {
  const out: Partial<Record<K, string>> = {};
  if (!obj) return out;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && isSafeCssValue(v)) out[k] = v;
  }
  return out;
}

/** Rejects values that could break out of a declaration or load remote content. */
export function isSafeCssValue(value: string) {
  return value.length <= 512 && !/[;{}<>]|url\s*\(|expression\s*\(|@import/i.test(value);
}

/** Parse a user theme from JSON text. Unknown keys and unsafe values are dropped. */
export function parseTheme(json: string): ZetaTheme {
  const raw: unknown = JSON.parse(json);
  if (!raw || typeof raw !== "object") throw new Error("Theme must be a JSON object");
  const o = raw as Record<string, unknown>;
  const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, string>) : undefined);
  return resolveTheme({
    name: typeof o.name === "string" ? o.name.slice(0, 80) : undefined,
    scheme: o.scheme === "light" || o.scheme === "dark" ? o.scheme : undefined,
    color: obj(o.color),
    status: obj(o.status),
    scrim: obj(o.scrim),
  });
}
