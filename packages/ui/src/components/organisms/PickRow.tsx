import type { ReactNode } from "react";
import { useListMotion } from "../../lib/useListMotion";
import { cn } from "../../lib/utils";
import { SectionHeader } from "../molecules/MetaGrid";
import { PickCard, type PickCardProps, type PickSummary } from "../molecules/PickCard";

export interface PickRowProps extends Omit<PickCardProps, "pick" | "busy" | "width" | "className"> {
  title: string;
  /** Line under the title. */
  hint?: ReactNode;
  /** Between the header and the picks, e.g. chips that change them. */
  controls?: ReactNode;
  picks: PickSummary[];
  /** When this changes, the list is a new one and scrolls back to its start. */
  listKey?: string;
  /** Shown in place of the picks when there are none. */
  empty?: ReactNode;
  /** Picks whose action is running. */
  busyIds?: ReadonlySet<string>;
  className?: string;
}

/** A row of picks (Discover, related games): a header and a side-scrolling list of pick cards. */
export function PickRow({ title, hint, controls, picks, listKey, empty, busyIds, className, ...card }: PickRowProps) {
  const list = useListMotion<HTMLUListElement>();
  return (
    <section aria-label={title} className={cn("flex flex-col gap-3", className)}>
      <SectionHeader title={title} hint={hint} />
      {controls}
      {picks.length === 0 && empty ? (
        <p className="rounded-xl bg-surface p-4 text-muted">{empty}</p>
      ) : (
        <ul key={listKey} ref={list} className="-mx-5 flex gap-3 overflow-x-auto px-5 pb-1 md:mx-0 md:px-0">
          {picks.map((p) => (
            <li key={p.id} className="shrink-0">
              <PickCard pick={p} busy={busyIds?.has(p.id)} {...card} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
