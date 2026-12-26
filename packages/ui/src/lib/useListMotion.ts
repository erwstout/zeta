import { useAutoAnimate } from "@formkit/auto-animate/react";

/**
 * Items slide to their new places when one joins or leaves. Put the ref on the list; its children need keys.
 * It watches every item, so not for lists of hundreds. Does nothing when the device asks for less motion.
 */
export function useListMotion<T extends HTMLElement>() {
  const [ref] = useAutoAnimate<T>({ duration: 260, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
  // The library needs matchMedia, which some test setups lack.
  return typeof window.matchMedia === "function" ? ref : undefined;
}
