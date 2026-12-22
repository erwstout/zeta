/** The device asks for less motion (read once, when something is about to move). */
export const reducedMotion = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
