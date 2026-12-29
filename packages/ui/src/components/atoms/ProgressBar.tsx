import { cn } from "../../lib/utils";

export interface ProgressBarProps {
  /** 0–100 */
  value: number;
  label?: string;
  /** On game art, which stays dark whatever the theme. */
  onArt?: boolean;
  className?: string;
}

/** Thin and quiet. */
export function ProgressBar({ value, label, onArt, className }: ProgressBarProps) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(v)}
      aria-label={label}
      className={cn("h-1.5 w-full overflow-hidden rounded-full", onArt ? "bg-on-art/20" : "bg-fg/18", className)}
    >
      <div className={cn("h-full rounded-full transition-[width]", onArt ? "bg-on-art-accent" : "bg-accent")} style={{ width: `${v}%` }} />
    </div>
  );
}

export interface PageDotsProps {
  count: number;
  active: number;
  /** On game art, which stays dark whatever the theme. */
  onArt?: boolean;
  className?: string;
}

/** Page indicator. The active dot stretches to 22px. */
export function PageDots({ count, active, onArt, className }: PageDotsProps) {
  return (
    <div role="img" aria-label={`Page ${active + 1} of ${count}`} className={cn("flex items-center gap-1.5", className)}>
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className={cn(
            "h-1.5 rounded-full transition-[width]",
            i === active ? ["w-[22px]", onArt ? "bg-on-art-accent" : "bg-accent"] : ["w-1.5", onArt ? "bg-on-art/35" : "bg-fg/35"],
          )}
        />
      ))}
    </div>
  );
}
