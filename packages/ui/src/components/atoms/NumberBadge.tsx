import type { HTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export interface NumberBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  value: number;
  /** sm: round badge (queue position on a cover). lg: big display numeral. */
  size?: "sm" | "lg";
}

export function NumberBadge({ value, size = "sm", className, ...props }: NumberBadgeProps) {
  if (size === "lg")
    return (
      <span className={cn("font-display text-[40px] font-extrabold leading-[0.8] text-accent tabular-nums", className)} {...props}>
        {value}
      </span>
    );
  return (
    <span
      className={cn(
        "inline-flex size-[26px] items-center justify-center rounded-full border border-line bg-bg text-small font-extrabold text-accent tabular-nums",
        className,
      )}
      {...props}
    >
      {value}
    </span>
  );
}
