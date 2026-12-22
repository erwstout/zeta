import type { Ref, SelectHTMLAttributes } from "react";
import { cn } from "../../lib/utils";
import { Icon } from "./Icon";
import type { SelectOption } from "./Select";
import { fieldShell } from "./TextInput";

export interface NativeSelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "children" | "onChange" | "value" | "multiple"> {
  groups: readonly { label: string; options: readonly SelectOption[] }[];
  value: string;
  onValueChange: (value: string) => void;
  ref?: Ref<HTMLSelectElement>;
}

/** The browser's own picker, for very long grouped lists: phones show it full size and typing jumps to a match. Use Select for short lists. */
export function NativeSelect({ groups, value, onValueChange, className, ...props }: NativeSelectProps) {
  return (
    <div className={cn("relative w-full", className)}>
      <select value={value} onChange={(e) => onValueChange(e.target.value)} className={cn(fieldShell, "appearance-none truncate pr-10")} {...props}>
        {groups.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.options.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </optgroup>
        ))}
      </select>
      <Icon name="chevron-down" size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted" />
    </div>
  );
}
