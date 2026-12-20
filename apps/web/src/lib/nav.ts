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
