import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cn } from "../../lib/utils";
import { Icon, type IconName } from "./Icon";

export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  /** Small count after the label, e.g. number of games. */
  count?: number;
  icon?: IconName;
  /** Custom leading content (e.g. a game avatar). Wins over `icon`. */
  leading?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/** Filters, tabs, presets and quick actions. */
export function Chip({ selected, count, icon, leading, className, children, type, ...props }: ChipProps) {
  return (
    <button
      type={type ?? "button"}
      aria-pressed={selected}
      data-selected={selected || undefined}
      className={cn(
        "relative inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-small font-semibold transition-colors",
        // A 44px-tall hit area around a slimmer chip. Rows that scroll need 6px of padding to fit it (see ChipGroup).
        "before:absolute before:inset-x-0 before:-inset-y-[6px] before:content-['']",
        selected ? "bg-fg text-bg" : "bg-fg/10 text-fg hover:bg-fg/16",
        className,
      )}
      {...props}
    >
      {leading ?? (icon && <Icon name={icon} size={16} />)}
      {children}
      {count !== undefined && <span className={cn("tabular-nums", selected ? "opacity-70" : "text-muted")}>{count}</span>}
    </button>
  );
}
