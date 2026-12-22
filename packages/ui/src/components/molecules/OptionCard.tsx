import type { KeyboardEvent, ReactNode } from "react";
import { cn } from "../../lib/utils";
import type { GameStatus } from "../../theme/tokens";
import { statusLabels } from "../../theme/tokens";
import { Icon, type IconName } from "../atoms/Icon";
import { statusTone } from "../atoms/StatusPill";

const arrows: Partial<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

/**
 * A single-select list of OptionCard or StatusOption. Arrow keys move between
 * the options, as screen readers announce for radios. They only move focus:
 * picking can save and close a sheet at once, so that takes Enter or Space.
 */
export function OptionGroup({ className, children, ...rest }: { "aria-label": string; className?: string; children: ReactNode }) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = arrows[e.key];
    // Alt+Left is the browser's Back.
    if (!by || e.altKey || e.ctrlKey || e.metaKey) return;
    const options = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')];
    const at = options.findIndex((o) => o.matches(":focus"));
    if (at < 0) return;
    e.preventDefault();
    options[(at + by + options.length) % options.length]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={rest["aria-label"]} onKeyDown={onKeyDown} className={cn("flex flex-col gap-3", className)}>
      {children}
    </div>
  );
}

export interface OptionCardProps {
  title: string;
  description?: ReactNode;
  icon?: IconName;
  selected?: boolean;
  onSelect?: () => void;
  className?: string;
}

/** A big tappable choice, used in setup and import (inside an OptionGroup). */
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

/** One row of the status picker (inside an OptionGroup): colored dot, name, hint. */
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
