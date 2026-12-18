import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import type { GameStatus } from "../../theme/tokens";
import { statusLabels } from "../../theme/tokens";
import { Icon, type IconName } from "../atoms/Icon";
import { statusTone } from "../atoms/StatusPill";

export interface OptionCardProps {
  title: string;
  description?: ReactNode;
  icon?: IconName;
  selected?: boolean;
  onSelect?: () => void;
  className?: string;
}

/** A big tappable choice, used in setup and import (single-select: use inside a role="radiogroup"). */
export function OptionCard({ title, description, icon, selected, onSelect, className }: OptionCardProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={!!selected}
      onClick={onSelect}
      className={cn(
        "flex w-full items-start gap-3 rounded-xl border-2 p-4 text-left transition-colors",
        selected ? "border-accent bg-accent/8" : "border-transparent bg-surface hover:bg-raised",
        className,
      )}
    >
      {icon && <Icon name={icon} className={selected ? "text-accent" : "text-muted"} />}
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-fg">{title}</span>
        {description && <span className="mt-0.5 block text-small text-muted">{description}</span>}
      </span>
      <span
        aria-hidden
        className={cn("mt-0.5 size-5 shrink-0 rounded-full border-2", selected ? "border-[6px] border-accent" : "border-muted/60")}
      />
    </button>
  );
}

export interface StatusOptionProps {
  status: GameStatus;
  hint?: string;
  selected?: boolean;
  onSelect?: () => void;
  className?: string;
}

/** One row of the status picker: colored dot, name, hint. */
export function StatusOption({ status, hint, selected, onSelect, className }: StatusOptionProps) {
  const tone = statusTone[status];
  return (
    <button
      type="button"
      role="radio"
      aria-checked={!!selected}
      onClick={onSelect}
      className={cn(
        "flex min-h-14 w-full items-center gap-3 rounded-lg px-4 text-left transition-colors",
        selected ? cn(tone.fill, tone.text) : "text-fg hover:bg-fg/6",
        className,
      )}
    >
      <span aria-hidden className={cn("size-2.5 rounded-full", tone.dot)} />
      <span className="flex-1">
        <span className="block font-semibold">{statusLabels[status]}</span>
        {hint && <span className="block text-small text-muted">{hint}</span>}
      </span>
      {selected && <Icon name="check" size={18} />}
    </button>
  );
}
