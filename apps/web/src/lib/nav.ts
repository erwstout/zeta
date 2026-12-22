import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import { type NavDestination, navItems } from "@zeta/ui";

/** URL for each main nav destination. */
export const navPaths = {
  home: "/",
  library: "/library",
  queue: "/up-next",
  discover: "/discover",
  stats: "/stats",
  settings: "/settings",
} as const satisfies Record<NavDestination, string>;

/** Which destination a URL belongs to (deepest match wins), or null. */
export function destinationFor(pathname: string): NavDestination | null {
  if (pathname === "/") return "home";
  // Imports are reached from Settings.
  if (pathname === "/import" || pathname.startsWith("/import/")) return "settings";
  for (const { id } of navItems) {
    const path = navPaths[id];
    if (path !== "/" && (pathname === path || pathname.startsWith(`${path}/`))) return id;
  }
  return null;
}

/** Opens a game's page, by its library entry id. */
export function useOpenGame() {
  const navigate = useNavigate();
  return useCallback((entryId: number | string) => void navigate({ to: "/library/$entryId", params: { entryId: String(entryId) } }), [navigate]);
}

/** An id from a URL path ("/library/12"), or null when it isn't one. */
export const pathId = (param: string): number | null => (/^[1-9]\d{0,14}$/.test(param) ? Number(param) : null);
