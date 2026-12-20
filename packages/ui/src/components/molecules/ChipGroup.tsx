import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { Chip } from "../atoms/Chip";
import type { IconName } from "../atoms/Icon";

export interface ChipOption<V extends string = string> {
  value: V;
  label: string;
  count?: number;
  icon?: IconName;
  leading?: ReactNode;
}

export interface ChipGroupProps<V extends string = string> {
  options: readonly ChipOption<V>[];
  value: V | null;
  onChange: (value: V) => void;
  "aria-label": string;
  /** Wrap onto several lines instead of scrolling sideways. */
  wrap?: boolean;
  className?: string;
}

/** Single-select chips; scrolls sideways when long. */
export function ChipGroup<V extends string = string>({ options, value, onChange, wrap, className, ...rest }: ChipGroupProps<V>) {
  return (
    <div
      role="group"
      aria-label={rest["aria-label"]}
      className={cn(
        "flex gap-2",
        wrap ? "flex-wrap" : "-mx-5 overflow-x-auto px-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {options.map((o) => (
        <Chip key={o.value} selected={o.value === value} count={o.count} icon={o.icon} leading={o.leading} onClick={() => onChange(o.value)}>
          {o.label}
        </Chip>
      ))}
    </div>
  );
}
