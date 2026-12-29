import type { ThemeSetting } from "@zeta/shared";
import type { ZetaTheme, ZetaThemeOverrides } from "@zeta/ui";

const KEY = "zeta-theme";
/** Read by public/first-paint.js. */
const PAINT_KEY = "zeta-paint";

/**
 * The theme this browser last showed, for the login screen and the moment before settings
 * load: otherwise a light theme would start with a dark flash. ThemeProvider checks its values.
 */
export function rememberedTheme(): ZetaThemeOverrides {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    // Storage is off, or holds something else.
    return {};
  }
}

export function rememberTheme(theme: ThemeSetting | null) {
  try {
    if (theme) localStorage.setItem(KEY, JSON.stringify(theme));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is off: only the first moment loses its theme.
  }
}

/** What the page looks like before the app runs: see public/first-paint.js. */
export function rememberPaint({ scheme, color }: ZetaTheme) {
  try {
    localStorage.setItem(PAINT_KEY, JSON.stringify({ scheme, bg: color.bg }));
  } catch {
    // Storage is off: the page starts in ZETA Default's color.
  }
}
