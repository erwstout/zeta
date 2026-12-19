import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { SectionHeader } from "../molecules/MetaGrid";
import { PickCard, type PickCardProps, type PickSummary } from "../molecules/PickCard";

export interface PickRowProps extends Omit<PickCardProps, "pick" | "busy" | "width" | "className"> {
  title: string;
  /** Line under the title. */
  hint?: ReactNode;
  picks: PickSummary[];
  /** Picks whose action is running. */
  busyIds?: ReadonlySet<string>;
  className?: string;
}

/** A Discover row: a header and a side-scrolling list of pick cards. */
export function PickRow({ title, hint, picks, busyIds, className, ...card }: PickRowProps) {
  return (
    <section aria-label={title} className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-col gap-0.5">
        <SectionHeader title={title} />
        {hint && <p className="text-small text-muted">{hint}</p>}
      </div>
      <ul className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-1 [scrollbar-width:thin] md:mx-0 md:px-0">
        {picks.map((p) => (
          <li key={p.id} className="shrink-0">
            <PickCard pick={p} busy={busyIds?.has(p.id)} {...card} />
          </li>
        ))}
      </ul>
    </section>
  );
}
