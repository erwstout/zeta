import type { HTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export interface WordmarkProps extends HTMLAttributes<HTMLSpanElement> {
  /** Font size in px. Default 18. */
  size?: number;
}

/** LOCKED: "ZETA", Bricolage Grotesque 800, uppercase, tracking 0.14em. Takes color.text. */
export function Wordmark({ size = 18, className, style, ...props }: WordmarkProps) {
  return (
    <span
      role="img"
      aria-label="ZETA"
      className={cn("font-display font-extrabold uppercase leading-none text-fg", className)}
      style={{ fontSize: size, letterSpacing: "0.14em", ...style }}
      {...props}
    >
      ZETA
    </span>
  );
}
