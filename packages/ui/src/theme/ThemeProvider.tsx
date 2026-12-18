import {
  createContext, useContext, useMemo, useRef, useState, type CSSProperties, type ReactNode,
} from "react";
import { cn } from "../lib/utils";
import { defaultTheme, resolveTheme, themeToCssVars, type ZetaTheme, type ZetaThemeOverrides } from "./tokens";

interface ThemeContextValue {
  theme: ZetaTheme;
  setTheme: (theme: ZetaThemeOverrides) => void;
  /** Inline style (CSS variables + color-scheme) for this theme. */
  style: CSSProperties;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  /** Controlled theme. Partial: anything left out uses ZETA Default. Changes apply live. */
  theme?: ZetaThemeOverrides;
  /** Initial theme when uncontrolled. */
  defaultTheme?: ZetaThemeOverrides;
  /** Called when `setTheme` runs, e.g. to save the theme (and to update `theme` when controlled). */
  onThemeChange?: (theme: ZetaTheme) => void;
  className?: string;
  children: ReactNode;
}

function themeStyle(theme: ZetaTheme): CSSProperties {
  return { ...themeToCssVars(theme), colorScheme: theme.scheme } as CSSProperties;
}

/**
 * Sets ZETA's CSS variables on a wrapper element. Everything inside reads them,
 * so swapping the theme recolors the whole app with no component changes.
 * Portaled UI (Sheet, Select) picks the same values up through `useThemeStyle()`.
 */
export function ThemeProvider({ theme: controlled, defaultTheme: initial, onThemeChange, className, children }: ThemeProviderProps) {
  const [own, setOwn] = useState(() => resolveTheme(initial));
  const controlledKey = controlled ? JSON.stringify(controlled) : null;
  const theme = useMemo(() => (controlledKey ? resolveTheme(JSON.parse(controlledKey)) : own), [controlledKey, own]);

  const onChange = useRef(onThemeChange);
  onChange.current = onThemeChange;
  const isControlled = controlled !== undefined;

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      style: themeStyle(theme),
      setTheme: (next) => {
        const resolved = resolveTheme(next);
        if (!isControlled) setOwn(resolved);
        onChange.current?.(resolved);
      },
    }),
    [theme, isControlled],
  );

  return (
    <ThemeContext.Provider value={value}>
      <div data-zeta-theme={theme.name} className={cn("zeta-root bg-bg text-fg font-body", className)} style={value.style}>
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

const fallback: ThemeContextValue = { theme: defaultTheme, setTheme: () => {}, style: {} };

/** Read or change the current theme. Outside a provider it returns ZETA Default (and setTheme does nothing). */
export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext) ?? fallback;
}

/**
 * Style for portaled content (Select menus, Sheets), which renders outside the provider's wrapper.
 * Outside a provider it is empty, so the portal inherits whatever `applyTheme()` set on <html>.
 */
export function useThemeStyle(): CSSProperties {
  return useTheme().style;
}

/** Apply a theme straight to an element (default: <html>), for apps that skip the provider. */
export function applyTheme(theme: ZetaThemeOverrides, el: HTMLElement = document.documentElement) {
  const resolved = resolveTheme(theme);
  for (const [k, v] of Object.entries(themeToCssVars(resolved))) el.style.setProperty(k, v);
  el.style.colorScheme = resolved.scheme;
}
