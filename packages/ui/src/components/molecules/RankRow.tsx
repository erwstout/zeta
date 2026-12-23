import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export interface RankRowProps {
  title: string;
  /** Right-side value, e.g. "41h". */
  value: ReactNode;
  /** Bar length against the top of the list, 0–1. */
  fraction: number;
  /** Small second line. */
  subtitle?: ReactNode;
  /** Art or an icon on the left. */
  leading?: ReactNode;
  onPress?: () => void;
  className?: string;
}

/** One line of a ranked list: name, value and a thin bar to compare by. */
export function RankRow({ title, value, fraction, subtitle, leading, onPress, className }: RankRowProps) {
  const content = (
    <>
      {leading}
      <span className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 truncate font-semibold text-fg">
            {title}
            {subtitle && <span className="ml-2 text-small font-normal text-muted">{subtitle}</span>}
          </span>
          <span className="shrink-0 font-display font-extrabold tabular-nums text-fg">{value}</span>
        </span>
        <span aria-hidden className="h-1 w-full">
          <span className="block h-full min-w-1 rounded-full bg-accent" style={{ width: `${Math.max(0, Math.min(1, fraction)) * 100}%` }} />
        </span>
      </span>
    </>
  );
  const cls = cn("flex min-h-13 w-full items-center gap-3 py-2 text-left", className);
  return onPress ? (
    <button type="button" onClick={onPress} className={cn(cls, "rounded-lg hover:bg-fg/5")}>
      {content}
    </button>
  ) : (
    <div className={cls}>{content}</div>
  );
}
