import { type RefObject, useLayoutEffect } from "react";

const reduceMotion = "(prefers-reduced-motion: reduce)";

/**
 * Drives a collapsing hero. The hero is sticky at the top of the page; as the page scrolls, the sheet right after
 * it (its next sibling, e.g. a HeroSheet) slides up over the art until only the hero's top bar is left.
 *
 * Writes, on the hero and on the sheet only (so a scroll frame restyles just those two):
 * - `--hero-d`: how far the sheet has slid up, in px, 0 to the full collapse distance.
 * - `--hero-p`: the same as a 0–1 fraction.
 * - `--hero-motion`: 0 under prefers-reduced-motion, else 1. Multiply movement by it; fades need not.
 * Once only the bar is left, sets `data-collapsed` on the hero and clips the hero to the bar.
 * While enabled, pads the page's scroll by the bar's height, so focus and anchor scrolls land below the bar.
 */
export function useHeroCollapse(hero: RefObject<HTMLElement | null>, bar: RefObject<HTMLElement | null>, enabled: boolean) {
  useLayoutEffect(() => {
    const el = hero.current;
    const barEl = bar.current;
    if (!enabled || !el || !barEl) return;
    const root = document.documentElement;
    const scrollPadding = root.style.scrollPaddingTop;
    const motion = typeof window.matchMedia === "function" ? window.matchMedia(reduceMotion) : undefined;

    // Sizes change only on resize (or font load), not per scroll frame: measured by the ResizeObserver.
    let height = 0;
    let barHeight = 0;
    let overlap = 0;
    // Read each frame (no layout cost), so a sheet swapped by a conditional render is followed.
    let sheet: HTMLElement | null = null;
    const measure = () => {
      height = el.offsetHeight;
      barHeight = barEl.offsetHeight;
      overlap = Number.parseFloat(getComputedStyle(el).getPropertyValue("--spacing-sheet-overlap")) || 0;
      root.style.scrollPaddingTop = `${barHeight}px`;
    };
    const setMotion = () => el.style.setProperty("--hero-motion", motion?.matches ? "0" : "1");

    let frame = 0;
    const update = () => {
      frame = 0;
      const next = el.nextElementSibling instanceof HTMLElement ? el.nextElementSibling : null;
      if (next !== sheet) {
        sheet?.style.removeProperty("--hero-d");
        sheet?.style.removeProperty("--hero-p");
        sheet = next;
      }
      // Where the sheet would sit, relative to the hero, if it hadn't slid up: the hero's height minus the overlap.
      const rest = height - overlap;
      const range = Math.max(0, rest - barHeight);
      const sheetTop = sheet ? sheet.getBoundingClientRect().top - el.getBoundingClientRect().top : rest;
      const d = Math.min(range, Math.max(0, rest - sheetTop));
      const p = range ? d / range : 0;
      const collapsed = range > 0 && d >= range;
      for (const target of [el, sheet]) {
        target?.style.setProperty("--hero-d", `${d}px`);
        target?.style.setProperty("--hero-p", p.toFixed(4));
      }
      el.toggleAttribute("data-collapsed", collapsed);
      el.style.clipPath = collapsed ? `inset(0 0 ${height - barHeight}px 0)` : "";
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    measure();
    setMotion();
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    motion?.addEventListener("change", setMotion);
    const resize =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => {
            measure();
            schedule();
          });
    resize?.observe(el);
    resize?.observe(barEl);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      motion?.removeEventListener("change", setMotion);
      resize?.disconnect();
      root.style.scrollPaddingTop = scrollPadding;
      for (const target of [el, sheet]) {
        target?.style.removeProperty("--hero-d");
        target?.style.removeProperty("--hero-p");
      }
      el.style.removeProperty("--hero-motion");
      el.style.clipPath = "";
      el.removeAttribute("data-collapsed");
    };
  }, [hero, bar, enabled]);
}
