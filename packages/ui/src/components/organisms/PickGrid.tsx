import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { SectionHeader } from "../molecules/MetaGrid";
import { PickCard, type PickCardProps, type PickSummary } from "../molecules/PickCard";

export interface PickGridProps extends Omit<PickCardProps, "pick" | "busy" | "width" | "className"> {
  title: string;
  hint?: ReactNode;
  picks: PickSummary[];
  busyIds?: ReadonlySet<string>;
  /** Under the grid, e.g. a "Show more" button. */
  footer?: ReactNode;
  className?: string;
}

/** Discover picks as a cover grid: as many columns as fit, two on a phone. */
export function PickGrid({ title, hint, picks, busyIds, footer, className, ...card }: PickGridProps) {
  return (
    <section aria-label={title} className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-col gap-0.5">
        <SectionHeader title={title} />
        {hint && <p className="text-small text-muted">{hint}</p>}
      </div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] md:gap-x-4">
        {picks.map((p) => (
          <li key={p.id} className="flex min-w-0">
            <PickCard pick={p} busy={busyIds?.has(p.id)} width="fill" {...card} />
          </li>
        ))}
      </ul>
      {footer}
    </section>
  );
}
