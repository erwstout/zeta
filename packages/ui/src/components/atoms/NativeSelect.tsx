import type { Ref, SelectHTMLAttributes } from "react";
import { cn } from "../../lib/utils";
import { Icon } from "./Icon";
import { selectPill, type SelectOption } from "./Select";
import { fieldShell } from "./TextInput";

export interface NativeSelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "children" | "onChange" | "value" | "multiple" | "size"> {
  /** Choices before the groups, with no heading of their own. */
  options?: readonly SelectOption[];
  groups?: readonly { label: string; options: readonly SelectOption[] }[];
  /** Empty shows the placeholder. */
  value: string;
  onValueChange: (value: string) => void;
  /** Shown while nothing is picked. It can't be picked itself. */
  placeholder?: string;
  /** sm: compact pill for toolbars (44px). md: full form field (48px). */
  size?: "sm" | "md";
  ref?: Ref<HTMLSelectElement>;
}

/** The browser's own picker, for long lists (time zones, every game): phones show it full size and typing jumps to a match. Use Select for short lists. */
export function NativeSelect({ options = [], groups = [], value, onValueChange, placeholder, size = "md", className, ...props }: NativeSelectProps) {
  const sm = size === "sm";
  return (
    <div className={cn("relative", !sm && "w-full", className)}>
      <select
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        className={cn(sm ? cn(selectPill, "w-full pr-9") : cn(fieldShell, "pr-10"), "appearance-none truncate", !value && "text-muted")}
        {...props}
      >
        {placeholder !== undefined && (
          <option value="" disabled hidden>
            {placeholder}
          </option>
        )}
        {options.map(option)}
        {groups.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.options.map(option)}
          </optgroup>
        ))}
      </select>
      <Icon name="chevron-down" size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted" />
    </div>
  );
}

const option = (o: SelectOption) => (
  <option key={o.value} value={o.value} className="bg-raised text-fg">
    {o.label}
  </option>
);
