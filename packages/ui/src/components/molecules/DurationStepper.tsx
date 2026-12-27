import { formatMinutes } from "../../lib/format";
import { cn } from "../../lib/utils";
import { Chip } from "../atoms/Chip";
import { IconButton } from "../atoms/IconButton";

export interface DurationStepperProps {
  minutes: number;
  onChange: (minutes: number) => void;
  /** The most it goes up to. Default: no limit. */
  max?: number;
  /** Step size. Default 15. */
  step?: number;
  /** Quick presets shown below. */
  presets?: number[];
  className?: string;
}

/** ±15 min steps, presets below. */
export function DurationStepper({
  minutes,
  onChange,
  max = Number.POSITIVE_INFINITY,
  step = 15,
  presets = [30, 60, 90, 120],
  className,
}: DurationStepperProps) {
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex items-center justify-between gap-3 rounded-xl bg-surface p-2">
        <IconButton icon="minus" label={`Less time (${step} min)`} onClick={() => onChange(Math.max(0, minutes - step))} disabled={minutes <= 0} />
        <output aria-live="polite" className="font-display text-display-l font-extrabold tabular-nums">
          <span key={minutes} className="block animate-tick">
            {formatMinutes(minutes)}
          </span>
        </output>
        <IconButton icon="plus" label={`More time (${step} min)`} onClick={() => onChange(Math.min(max, minutes + step))} disabled={minutes >= max} />
      </div>
      {presets.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {presets.map((p) => (
            <Chip key={p} selected={minutes === p} onClick={() => onChange(p)}>
              {formatMinutes(p)}
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}
