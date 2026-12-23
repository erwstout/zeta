import { type ReactNode, useLayoutEffect, useRef } from "react";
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

/** Single-select chips; scrolls sideways when long, and opens with the selected one in view. */
export function ChipGroup<V extends string = string>({ options, value, onChange, wrap, className, ...rest }: ChipGroupProps<V>) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = ref.current;
    const chip = row?.querySelector("[data-selected]");
    if (!row || !chip) return;
    // Only the row moves, never the page.
    const past = chip.getBoundingClientRect().right - row.getBoundingClientRect().right;
    if (past > 0) row.scrollLeft += past + 20;
  }, []);
  return (
    <div
      ref={ref}
      role="group"
      aria-label={rest["aria-label"]}
      className={cn(
        "flex gap-2",
        wrap ? "flex-wrap" : "-mx-5 -my-[6px] overflow-x-auto px-5 py-[6px]",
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
