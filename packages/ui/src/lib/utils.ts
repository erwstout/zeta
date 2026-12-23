import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const twMerge = extendTailwindMerge({
  extend: {
    theme: { spacing: ["touch", "sheet-overlap"] },
    classGroups: {
      "font-size": [{ text: ["display-xl", "display-l", "number", "heading", "body", "small", "label"] }],
    },
  },
});

/** Merge class names, letting later Tailwind classes win. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
