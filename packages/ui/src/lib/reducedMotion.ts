/** The device asks for less motion. For following changes; `reducedMotion` reads it once. */
export const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/** The device asks for less motion (read once, when something is about to move). */
export const reducedMotion = () => typeof window.matchMedia === "function" && window.matchMedia(REDUCED_MOTION).matches;
