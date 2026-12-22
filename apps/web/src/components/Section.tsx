import { cn, SectionHeader } from "@zeta/ui";
import type { ReactNode } from "react";

export interface SectionProps {
  title: string;
  /** Optional link on the right of the title, e.g. "See all". */
  action?: { label: string; onClick: () => void };
  className?: string;
  children: ReactNode;
}

/** A titled part of a page. Named, so screen readers can jump between sections. */
export function Section({ title, action, className, children }: SectionProps) {
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col gap-3", className)}>
      <SectionHeader title={title} action={action} />
      {children}
    </section>
  );
}

/** A card of rows with lines between them: settings (div) or a list (ul). */
export function Rows({ as: As = "div", children }: { as?: "div" | "ul"; children: ReactNode }) {
  return <As className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">{children}</As>;
}
