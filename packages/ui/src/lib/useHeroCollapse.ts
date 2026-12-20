import { type RefObject, useLayoutEffect } from "react";

/**
 * Drives a collapsing hero. The hero is sticky at the top of the page; as the page scrolls, the sheet under it
 * slides up over the art until only the hero's top bar is left. Writes, on the hero's parent (so a following
 * HeroSheet can read them too):
 * - `--hero-d`: how far the sheet has slid up, in px, 0 to the full collapse distance.
 * - `--hero-p`: the same as a 0–1 fraction.
 * and sets `data-collapsed` on the hero once only the bar is left.
 *
 * `after` must be an empty element right after the hero, in normal flow: it marks where the hero ends.
 */
export function useHeroCollapse(
  hero: RefObject<HTMLElement | null>,
  bar: RefObject<HTMLElement | null>,
  after: RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  useLayoutEffect(() => {
    const el = hero.current;
    const parent = el?.parentElement;
    if (!enabled || !el || !parent || !bar.current || !after.current) return;

    let frame = 0;
    const update = () => {
      frame = 0;
      const height = el.offsetHeight;
      const barHeight = bar.current?.offsetHeight ?? 0;
      const overlap = Number.parseFloat(getComputedStyle(el).getPropertyValue("--spacing-sheet-overlap")) || 0;
      // Where the sheet's top would be, relative to the hero, if it hadn't slid up: the hero's height minus the overlap.
      const range = Math.max(0, height - overlap - barHeight);
      const heroTop = el.getBoundingClientRect().top;
      const sheetTop = (after.current?.getBoundingClientRect().top ?? heroTop + height) - heroTop - overlap;
      const d = Math.min(range, Math.max(0, height - overlap - sheetTop));
      const p = range ? d / range : 0;
      parent.style.setProperty("--hero-d", `${d}px`);
      parent.style.setProperty("--hero-p", p.toFixed(4));
      el.style.setProperty("--hero-bar", `${barHeight}px`);
      el.toggleAttribute("data-collapsed", range > 0 && d >= range);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const resize = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(schedule);
    resize?.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      resize?.disconnect();
      parent.style.removeProperty("--hero-d");
      parent.style.removeProperty("--hero-p");
      el.removeAttribute("data-collapsed");
    };
  }, [hero, bar, after, enabled]);
}
