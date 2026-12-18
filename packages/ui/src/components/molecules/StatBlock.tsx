import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

export interface StatBlockProps {
  value: ReactNode;
  label: string;
  /** accent: highlights the headline stat. */
  tone?: "default" | "accent";
  className?: string;
}

export function StatBlock({ value, label, tone = "default", className }: StatBlockProps) {
  return (
    <div className={cn("rounded-xl bg-surface p-4", className)}>
      <div className={cn("font-display text-number font-extrabold tabular-nums", tone === "accent" ? "text-accent" : "text-fg")}>
        {value}
      </div>
      <div className="mt-1.5 text-label font-bold uppercase text-muted">{label}</div>
    </div>
  );
}
