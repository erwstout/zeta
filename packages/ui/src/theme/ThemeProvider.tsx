import { createContext, useContext, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "../lib/utils";
import { defaultTheme, resolveTheme, themeToCssVars, type ZetaTheme, type ZetaThemeOverrides } from "./tokens";

interface ThemeContextValue {
  theme: ZetaTheme;
  setTheme: (theme: ZetaThemeOverrides) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  /** Initial theme. Partial: anything left out uses ZETA Default. */
  theme?: ZetaThemeOverrides;
  /** Called when `setTheme` changes the theme, e.g. to save it. */
  onThemeChange?: (theme: ZetaTheme) => void;
  className?: string;
  children: ReactNode;
}

/**
 * Sets ZETA's CSS variables on a wrapper element. Everything inside reads them,
 * so swapping the theme recolors the whole app with no component changes.
 */
export function ThemeProvider({ theme: initial, onThemeChange, className, children }: ThemeProviderProps) {
  const [theme, setState] = useState(() => resolveTheme(initial));
  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      setTheme: (next) => {
        const resolved = resolveTheme(next);
        setState(resolved);
        onThemeChange?.(resolved);
      },
    }),
    [theme, onThemeChange],
  );
  return (
    <ThemeContext.Provider value={value}>
      <div
        data-zeta-theme={theme.name}
        className={cn("zeta-root bg-bg text-fg font-body", className)}
        style={themeToCssVars(theme) as CSSProperties}
      >
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

/** Read or change the current theme. Outside a provider it returns ZETA Default. */
export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext) ?? { theme: defaultTheme, setTheme: () => {} };
}

/**
 * CSS variables for the current theme. Radix portals (Select menus, Sheets) render outside the
 * provider's wrapper, so they apply these to stay on the user's theme.
 */
export function useThemeStyle(): CSSProperties {
  const { theme } = useTheme();
  return useMemo(() => themeToCssVars(theme) as CSSProperties, [theme]);
}

/** Apply a theme straight to an element (default: <html>), for apps that skip the provider. */
export function applyTheme(theme: ZetaThemeOverrides, el: HTMLElement = document.documentElement) {
  const vars = themeToCssVars(resolveTheme(theme));
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
}
