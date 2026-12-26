import { useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import type { DiscoverPick } from "@zeta/shared";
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
  // Games that aren't in the library: Discover is where they are found.
  if (pathname.startsWith("/games/")) return "discover";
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

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** The card a game's page was opened from: its art and title show while IGDB's details load. */
    pick?: DiscoverPick;
    /** It was Discover's pick: the page says why, and can hide it. */
    suggested?: boolean;
  }
}

/** Opens the page of a game from a card: mine, or one that isn't in the library. `suggested`: the card is Discover's. */
export function useOpenPick({ suggested = false } = {}) {
  const navigate = useNavigate();
  const openGame = useOpenGame();
  return useCallback(
    (pick: DiscoverPick) => {
      if (pick.entryId != null) openGame(pick.entryId);
      else if (pick.igdbId != null) void navigate({ to: "/games/$igdbId", params: { igdbId: String(pick.igdbId) }, state: { pick, suggested } });
    },
    [navigate, openGame, suggested],
  );
}

/** Back to the page before, or to `fallback` when this one was opened first (a link, a new tab). */
export function useGoBack(fallback: "/library" | "/discover") {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  return () => (canGoBack ? router.history.back() : void router.navigate({ to: fallback }));
}

/** An id from a URL path ("/library/12"), or null when it isn't one. */
export const pathId = (param: string): number | null => (/^[1-9]\d{0,14}$/.test(param) ? Number(param) : null);
