import { type KeyboardEvent, useRef, useState } from "react";
import { cn } from "../../lib/utils";

export interface Bar {
  /** Under the bar, short: "J", "2026". */
  label: string;
  /** In full, for the readout and screen readers: "January". */
  name: string;
  value: number;
}

export interface BarChartProps {
  /** What the bars measure; names the chart. */
  title: string;
  bars: Bar[];
  format: (value: number) => string;
  className?: string;
}

/** Index of the tallest bar (the first, when tied). */
const peak = (bars: Bar[]) => bars.reduce((best, b, i) => (b.value > (bars[best]?.value ?? 0) ? i : best), 0);

/**
 * One series of bars with a readout on top instead of an axis: it starts on the
 * tallest bar and follows the pointer, a tap, or the arrow keys. Key it by its
 * data's period so a new period starts on its own tallest bar. Give it flex-1 to
 * fill a taller card.
 */
export function BarChart({ title, bars, format, className }: BarChartProps) {
  const [picked, setPicked] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const max = Math.max(...bars.map((b) => b.value), 0);
  const selected = Math.min(picked ?? peak(bars), bars.length - 1);
  const shown = Math.min(hovered ?? selected, bars.length - 1);
  const bar = bars[shown];
  if (!bar) return null;

  const onKeyDown = (e: KeyboardEvent) => {
    const to = { ArrowLeft: selected - 1, ArrowRight: selected + 1, Home: 0, End: bars.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(bars.length - 1, to));
    setPicked(next);
    refs.current[next]?.focus();
  };

  return (
    <div className={cn("flex flex-col gap-5", className)}>
      {/* The buttons carry the same words, so this is for the eyes only. */}
      <div aria-hidden className="flex items-baseline justify-between gap-3">
        <span className="font-semibold text-muted">{bar.name}</span>
        <span className="font-display text-number font-extrabold tabular-nums">{format(bar.value)}</span>
      </div>
      <div role="group" aria-label={title} onKeyDown={onKeyDown} onPointerLeave={() => setHovered(null)} className="flex flex-1">
        {bars.map((b, i) => (
          <button
            key={b.name}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            tabIndex={i === selected ? 0 : -1}
            aria-pressed={i === selected}
            aria-label={`${b.name}: ${format(b.value)}`}
            onClick={() => setPicked(i)}
            onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(i)}
            className="flex min-w-0 flex-1 flex-col items-center gap-2 rounded-sm"
          >
            <span className="relative min-h-36 w-full flex-1 border-b border-line md:min-h-44">
              {b.value > 0 && (
                <span
                  data-bar
                  className={cn("absolute inset-x-[3px] bottom-0 mx-auto rounded-t-[4px] bg-accent transition-opacity", bars.length > 6 ? "max-w-7" : "max-w-14", i !== shown && "opacity-35")}
                  // Never under 3px: a short session still shows.
                  style={{ height: `max(3px, ${(b.value / max) * 100}%)` }}
                />
              )}
            </span>
            <span className={cn("text-label font-bold tabular-nums", i === shown ? "text-fg" : "text-muted")}>{b.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
