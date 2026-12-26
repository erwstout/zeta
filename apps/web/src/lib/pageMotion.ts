import type { AnyRouter } from "@tanstack/react-router";
import { reducedMotion } from "@zeta/ui";

/**
 * Moving between pages: they cross-fade, and a game's cover flies between the list it was tapped in and its page
 * (view transitions, styled in styles.css). Browsers without view transition types just change pages, as before.
 */

/** The `view-transition-name` that ties the two covers together. Only one element may have it at a time. */
const COVER = "game-cover";

const isGamePage = (path: string | undefined) => !!path && /^\/(library|games)\/\d+$/.test(path);

/** The big cover on a game's page. */
const heroCover = () => document.querySelector<HTMLElement>("[data-hero-cover] [data-cover]");

const onScreen = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
};

/** The first cover of a game in sight in the page's lists. */
const listCover = (key: string) =>
  [...document.querySelectorAll<HTMLElement>("main [data-cover]")].find((el) => el.dataset.cover === key && !el.closest("[data-hero-cover]") && onScreen(el));

export function createPageMotion() {
  let clicked: Element | null = null;
  let named: HTMLElement | null = null;
  /** The game whose cover is on the move, and whether it goes to a game's page or back to a list. */
  let flight: { key: string; to: "page" | "list" } | null = null;
  /** The browser already animated this one, e.g. Safari's swipe back. */
  let browserDidIt = false;

  const name = (el: HTMLElement | null | undefined) => {
    named?.style.removeProperty("view-transition-name");
    named = el ?? null;
    named?.style.setProperty("view-transition-name", COVER);
  };

  if (typeof window !== "undefined") {
    window.addEventListener("click", (e) => (clicked = e.target instanceof Element ? e.target : null), { capture: true });
    window.addEventListener("popstate", (e) => (browserDidIt = e.hasUAVisualTransition === true));
  }

  type Change = {
    fromLocation?: { pathname: string; state: { __TSR_index?: number } };
    toLocation: { pathname: string; state: { __TSR_index?: number } };
    pathChanged: boolean;
  };

  /** Called right before the old page is captured. False: no animation. */
  const types = ({ fromLocation, toLocation, pathChanged }: Change): string[] | false => {
    const tapped = clicked;
    const skip = browserDidIt || !fromLocation || !pathChanged || reducedMotion();
    clicked = null;
    browserDidIt = false;
    flight = null;
    name(null);
    if (skip) return false;

    const back = (toLocation.state.__TSR_index ?? 0) < (fromLocation.state.__TSR_index ?? 0);
    if (isGamePage(toLocation.pathname) && !back) {
      // The tapped one, not just any cover of that game: Discover can show it twice.
      const cover = tapped?.isConnected ? tapped.closest("li, article")?.querySelector<HTMLElement>("[data-cover]") : null;
      if (cover?.dataset.cover) {
        flight = { key: cover.dataset.cover, to: "page" };
        name(cover);
      }
    } else if (isGamePage(fromLocation.pathname)) {
      const cover = heroCover();
      // Not once it has scrolled away under the bar. Only asked on the way out: a page that just opened still
      // has the list's scroll position for a frame, and looks collapsed.
      if (cover?.dataset.cover && !cover.closest("[data-collapsed]")) {
        flight = { key: cover.dataset.cover, to: "list" };
        name(cover);
      }
    }
    return [];
  };

  /** Called when the new page is in place and scrolled, before it is captured. */
  const onRendered = () => {
    if (!flight) return;
    const { key, to } = flight;
    flight = null;
    const target = to === "page" ? heroCover() : listCover(key);
    name(target?.dataset.cover === key ? target : null);
  };

  const supported = typeof window !== "undefined" && !!window.CSS?.supports?.("selector(:active-view-transition-type(a))");
  return {
    /** For the router's `defaultViewTransition`. */
    viewTransition: supported ? { types } : (false as const),
    follow: (router: AnyRouter) => router.subscribe("onRendered", onRendered),
  };
}
