import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { Icon } from "../atoms/Icon";

export interface MetaItem {
  label: string;
  value: ReactNode;
}

/** Label/value pairs on the game page (platform, store, hours, dates…). */
export function MetaGrid({ items, className }: { items: MetaItem[]; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-x-4 gap-y-4 rounded-xl bg-surface p-4", className)}>
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <dt className="text-label font-bold uppercase text-muted">{it.label}</dt>
          <dd className="mt-1 truncate font-semibold text-fg">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface SectionHeaderProps {
  title: string;
  /** Optional link on the right, e.g. "See all". */
  action?: { label: string; onClick: () => void };
  /** A line under the title. */
  hint?: ReactNode;
  className?: string;
}

export function SectionHeader({ title, action, hint, className }: SectionHeaderProps) {
  if (hint) {
    return (
      <div className={cn("flex flex-col gap-0.5", className)}>
        <SectionHeader title={title} action={action} />
        <p className="text-small text-muted">{hint}</p>
      </div>
    );
  }
  return (
    <div className={cn("flex items-center justify-between gap-3", className)}>
      <h2 className="text-label font-bold uppercase text-muted">{title}</h2>
      {action && (
        <button type="button" onClick={action.onClick} className="-my-3 flex min-h-touch items-center gap-0.5 text-small font-semibold text-accent">
          {action.label}
          <Icon name="chevron-right" size={16} />
        </button>
      )}
    </div>
  );
}

export interface ScreenHeaderProps {
  title: string;
  /** Small label above the title. */
  eyebrow?: string;
  /** Back button. */
  onBack?: () => void;
  /** Icon buttons or a Button on the right. */
  actions?: ReactNode;
  className?: string;
}

export function ScreenHeader({ title, eyebrow, onBack, actions, className }: ScreenHeaderProps) {
  return (
    <header className={cn("flex items-end gap-3", className)}>
      {onBack && (
        <button
          type="button"
          aria-label="Back"
          onClick={onBack}
          className="-ml-2 mb-0.5 flex size-touch shrink-0 items-center justify-center rounded-full text-fg hover:bg-fg/10"
        >
          <Icon name="chevron-left" size={24} />
        </button>
      )}
      <div className="min-w-0 flex-1">
        {eyebrow && <div className="mb-1 text-label font-bold uppercase text-accent">{eyebrow}</div>}
        <h1 className="truncate font-display text-display-l font-extrabold">{title}</h1>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}
