import { cn } from "../../lib/utils";
import { Icon, type IconName } from "./Icon";

export interface FilterPillProps {
  /** What the filter is, e.g. "Released". */
  label: string;
  /** The chosen value. Leave out (or null) when nothing is chosen. */
  value?: string | null;
  /** Shown when nothing is chosen, e.g. "Any time". */
  placeholder: string;
  icon?: IconName;
  /** Opens the picker. */
  onOpen: () => void;
  /** Clears the filter. Shown only while a value is chosen. */
  onClear?: () => void;
  className?: string;
}

/**
 * A filter's button: "Released · Any time ▾". Once set it turns accent and
 * gains a clear button. Two real buttons side by side, never nested.
 */
export function FilterPill({ label, value, placeholder, icon, onOpen, onClear, className }: FilterPillProps) {
  const set = value != null && value !== "";
  return (
    <span
      className={cn(
        "inline-flex min-h-touch shrink-0 items-center rounded-full text-small font-bold transition-colors",
        set ? "bg-accent text-on-accent" : "bg-fg/10 text-fg hover:bg-fg/16",
        className,
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-haspopup="dialog"
        className={cn("inline-flex min-h-touch items-center gap-2 rounded-full pl-4", set && onClear ? "pr-1.5" : "pr-3.5")}
      >
        {icon && <Icon name={icon} size={16} />}
        <span className={set ? "opacity-70" : "text-muted"}>{label}</span>
        <span className="max-w-[14rem] truncate">{set ? value : placeholder}</span>
        {!(set && onClear) && <Icon name="chevron-down" size={16} className={set ? "" : "text-muted"} />}
      </button>
      {set && onClear && (
        <button
          type="button"
          onClick={onClear}
          aria-label={`Clear ${label.toLowerCase()}`}
          className="relative mr-1.5 inline-flex size-8 items-center justify-center rounded-full bg-shade/12 before:absolute before:-inset-[7px] before:content-[''] hover:bg-shade/20"
        >
          <Icon name="close" size={14} />
        </button>
      )}
    </span>
  );
}
