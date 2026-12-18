import { useId } from "react";
import { cn } from "../../lib/utils";

export interface StarProps {
  /** 0, 50 or 100 (half stars). */
  fill: 0 | 50 | 100;
  size?: number;
  className?: string;
}

/** Building block for StarRating. Decorative: the rating carries the accessible text. */
export function Star({ fill, size = 28, className }: StarProps) {
  const id = useId();
  const d = "M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className={cn("shrink-0", className)}>
      <defs>
        <clipPath id={id}>
          <rect x="0" y="0" width={(24 * fill) / 100} height="24" />
        </clipPath>
      </defs>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" className="text-muted/60" />
      <path d={d} clipPath={`url(#${id})`} className="fill-star" />
    </svg>
  );
}
