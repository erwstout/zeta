import { type ReactNode, useEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";
import { Chip } from "../atoms/Chip";
import { IconButton } from "../atoms/IconButton";

export interface HoursInputProps {
  /** The value in minutes. 0 shows an empty field. */
  minutes: number;
  onChange: (minutes: number) => void;
  /** Names the field for screen readers. */
  label: string;
  /** Largest value, in minutes. */
  max?: number;
  /** Quick presets in minutes, shown as chips below. */
  presets?: number[];
  /** More chips after the presets, e.g. "Use Steam's 112h". */
  extra?: ReactNode;
  className?: string;
}

/** Hours as text: whole hours plain, parts of an hour to two places ("1.5"). */
const hoursText = (minutes: number) => (minutes > 0 ? String(+(minutes / 60).toFixed(2)) : "");

/**
 * Big hours entry for long totals (dozens or hundreds of hours), where a
 * 15-minute stepper is too slow: type the hours, or step by one, or tap a
 * preset. Parts of an hour are fine ("1.5"). Typed text that isn't valid
 * (or is over `max`) shows red and reports 0 minutes.
 */
export function HoursInput({ minutes, onChange, label, max = Number.POSITIVE_INFINITY, presets = [600, 1500, 3000, 6000], extra, className }: HoursInputProps) {
  const [text, setText] = useState(hoursText(minutes));
  // Follow changes from outside (presets, a reset) unless they came from typing here.
  const typed = useRef(minutes);
  useEffect(() => {
    if (minutes !== typed.current) setText(hoursText(minutes));
    typed.current = minutes;
  }, [minutes]);
  const set = (m: number) => onChange(Math.min(max, Math.max(0, m)));
  // To the next whole hour that way: 1.5h steps to 2h or 1h.
  const step = (by: 1 | -1) => set((by > 0 ? Math.floor(minutes / 60) + 1 : Math.ceil(minutes / 60) - 1) * 60);
  const parsed = Number(text.replace(",", "."));
  const invalid = text.trim() !== "" && (!Number.isFinite(parsed) || parsed < 0 || parsed * 60 > max);

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex items-center justify-between gap-3 rounded-xl bg-surface p-2">
        <IconButton icon="minus" label="One hour less" onClick={() => step(-1)} disabled={minutes <= 60} />
        <label className="flex min-w-0 items-baseline justify-center gap-1">
          <input
            aria-label={label}
            inputMode="decimal"
            value={text}
            placeholder="0"
            aria-invalid={invalid || undefined}
            onChange={(e) => {
              setText(e.target.value);
              // Anything that isn't a usable number of hours, too many included, is 0: never a silently capped value.
              const n = Number(e.target.value.replace(",", "."));
              const m = Number.isFinite(n) && n > 0 ? Math.round(n * 60) : 0;
              typed.current = m <= max ? m : 0;
              onChange(typed.current);
            }}
            className="w-[5ch] min-w-0 bg-transparent text-right font-display text-display-l font-extrabold tabular-nums text-fg outline-none placeholder:text-muted aria-[invalid=true]:text-status-dropped"
          />
          <span aria-hidden className="font-display text-heading font-extrabold text-muted">h</span>
        </label>
        <IconButton icon="plus" label="One hour more" onClick={() => step(1)} disabled={minutes + 60 > max} />
      </div>
      {(presets.length > 0 || extra) && (
        <div className="flex flex-wrap gap-2">
          {presets.map((p) => (
            <Chip key={p} selected={minutes === p} onClick={() => set(p)}>
              {hoursText(p)}h
            </Chip>
          ))}
          {extra}
        </div>
      )}
    </div>
  );
}
