import { reducedMotion } from "../../lib/reducedMotion";
import { cn } from "../../lib/utils";
import { Star } from "../atoms/Star";

export interface StarRatingProps {
  /** 0–5 in half steps. */
  value: number;
  /** Leave out for read-only. */
  onChange?: (value: number) => void;
  size?: number;
  label?: string;
  className?: string;
}

const fillFor = (value: number, i: number): 0 | 50 | 100 => (value >= i + 1 ? 100 : value >= i + 0.5 ? 50 : 0);

/** The stars up to the tapped one pop, one after another. */
function pop(tapped: Element, upTo: number) {
  if (reducedMotion()) return;
  const stars = tapped.parentElement?.querySelectorAll("svg") ?? [];
  for (const [i, star] of [...stars].slice(0, Math.ceil(upTo)).entries()) {
    star.animate?.([{ transform: "scale(0.5)" }, { transform: "scale(1.3)", offset: 0.5 }, { transform: "none" }], {
      duration: 320,
      delay: i * 45,
      easing: "ease-out",
    });
  }
}

/** Five stars, half steps. Tap once = full, again = half. Arrow keys step by half. */
export function StarRating({ value, onChange, size = 28, label = "Rating", className }: StarRatingProps) {
  const text = `${value} out of 5 stars`;
  if (!onChange)
    return (
      <span role="img" aria-label={`${label}: ${text}`} className={cn("inline-flex gap-0.5", className)}>
        {[0, 1, 2, 3, 4].map((i) => (
          <Star key={i} fill={fillFor(value, i)} size={size} />
        ))}
      </span>
    );

  const tap = (i: number, star: Element) => {
    const full = i + 1;
    const next = value === full ? i + 0.5 : value === i + 0.5 ? 0 : full;
    onChange(next);
    pop(star, next);
  };
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={5}
      aria-valuenow={value}
      aria-valuetext={text}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowUp") onChange(Math.min(5, value + 0.5));
        else if (e.key === "ArrowLeft" || e.key === "ArrowDown") onChange(Math.max(0, value - 0.5));
        else return;
        e.preventDefault();
      }}
      className={cn("inline-flex rounded-md", className)}
    >
      {[0, 1, 2, 3, 4].map((i) => (
        // Pointer targets only: keyboard users use the slider's arrow keys, so no nested buttons.
        <span
          key={i}
          data-star={i + 1}
          aria-hidden
          onClick={(e) => tap(i, e.currentTarget)}
          className="flex min-h-touch min-w-touch cursor-pointer items-center justify-center"
        >
          <Star fill={fillFor(value, i)} size={size} />
        </span>
      ))}
    </div>
  );
}
