import type { InputHTMLAttributes } from "react";
import { cn } from "../../lib/utils";
import { Icon } from "../atoms/Icon";
import { fieldShell } from "../atoms/TextInput";

export interface SearchFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "type"> {
  value: string;
  onChange: (value: string) => void;
}

export function SearchField({ value, onChange, placeholder = "Search your games", className, ...props }: SearchFieldProps) {
  return (
    <div className={cn("relative", className)}>
      <Icon name="search" size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={props["aria-label"] ?? placeholder}
        className={cn(fieldShell, "pl-10 pr-11 [&::-webkit-search-cancel-button]:hidden")}
        {...props}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
          className="absolute right-1 top-1/2 flex size-touch -translate-y-1/2 items-center justify-center text-muted hover:text-fg"
        >
          <Icon name="close" size={18} />
        </button>
      )}
    </div>
  );
}
