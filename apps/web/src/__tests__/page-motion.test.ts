import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPageMotion } from "../lib/pageMotion.ts";

type Rendered = () => void;

/** jsdom has no view transitions: this plays the router, and looks at which cover carries the name. */
function setup() {
  let rendered: Rendered = () => {};
  const motion = createPageMotion();
  motion.follow({ subscribe: (_: string, fn: Rendered) => (rendered = fn) } as unknown as Parameters<typeof motion.follow>[0]);
  if (!motion.viewTransition) throw new Error("Expected view transitions");
  const { types } = motion.viewTransition;
  const at = (pathname: string, index: number) => ({ pathname, state: { __TSR_index: index } });
  const go = (from: [string, number], to: [string, number]) => types({ fromLocation: at(...from), toLocation: at(...to), pathChanged: from[0] !== to[0] });
  return { go, rendered: () => rendered() };
}

const named = () => [...document.querySelectorAll<HTMLElement>("*")].filter((el) => el.style.getPropertyValue("view-transition-name"));
const list = `<main><ul><li><button id="a"><i data-cover="igdb:1" id="a1"></i></button></li><li><button id="b"><i data-cover="igdb:1" id="b1"></i></button></li></ul></main>`;
const page = `<main><section><div><div data-hero-cover><i data-cover="igdb:1" id="hero"></i></div></div></section></main>`;

beforeEach(() => {
  vi.stubGlobal("CSS", { supports: () => true });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 10, 100, 100));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("page motion", () => {
  it("hands the tapped cover to the game's page, and back", () => {
    const { go, rendered } = setup();
    document.body.innerHTML = list;
    document.getElementById("b")!.click();
    expect(go(["/library", 0], ["/library/7", 1])).toEqual([]);
    expect(named().map((el) => el.id)).toEqual(["b1"]);
    // Looks collapsed until its first frame: it opened at the list's scroll position.
    document.body.innerHTML = page.replace("<section>", "<section data-collapsed>");
    rendered();
    expect(named().map((el) => el.id)).toEqual(["hero"]);

    document.body.innerHTML = page;
    expect(go(["/library/7", 1], ["/library", 0])).toEqual([]);
    document.body.innerHTML = list;
    rendered();
    expect(named().map((el) => el.id)).toEqual(["a1"]);
  });

  it("does the same for a game that isn't in the library", () => {
    const { go, rendered } = setup();
    document.body.innerHTML = list;
    document.getElementById("a")!.click();
    go(["/discover", 0], ["/games/1", 1]);
    expect(named().map((el) => el.id)).toEqual(["a1"]);
    document.body.innerHTML = page;
    rendered();
    expect(named().map((el) => el.id)).toEqual(["hero"]);
  });

  it("leaves the cover out on the way back once it has scrolled away", () => {
    const { go } = setup();
    document.body.innerHTML = page.replace("<section>", "<section data-collapsed>");
    expect(go(["/library/7", 1], ["/library", 0])).toEqual([]);
    expect(named()).toEqual([]);
  });

  it("only fades when the page is for another game than the cover", () => {
    const { go, rendered } = setup();
    document.body.innerHTML = list;
    document.getElementById("a")!.click();
    go(["/library", 0], ["/library/7", 1]);
    document.body.innerHTML = page.replace("igdb:1", "igdb:2");
    rendered();
    expect(named()).toEqual([]);
  });

  it("stays out of the way of filters, the first page and swipes the browser animates", () => {
    const { go } = setup();
    expect(go(["/library", 0], ["/library", 0])).toBe(false);
    window.dispatchEvent(Object.assign(new Event("popstate"), { hasUAVisualTransition: true }));
    expect(go(["/library/7", 1], ["/library", 0])).toBe(false);
    expect(go(["/library", 0], ["/stats", 1])).toEqual([]);
  });

  it("does nothing under reduced motion", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    expect(setup().go(["/library", 0], ["/stats", 1])).toBe(false);
  });
});
