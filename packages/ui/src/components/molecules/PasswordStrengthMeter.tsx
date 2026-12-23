import { cn } from "../../lib/utils";

export type PasswordMeterScore = 0 | 1 | 2 | 3 | 4;

export interface PasswordStrengthMeterProps {
  /** 0 (very weak) to 4 (strong). */
  score: PasswordMeterScore;
  /** The word for the score, e.g. "Good". */
  label: string;
  /** A short line under the bars: what's wrong, or how long it would take to crack. */
  hint?: string;
  className?: string;
}

/** Bar color for each score: red, red, amber, green, accent. */
const tone: Record<PasswordMeterScore, string> = {
  0: "bg-status-dropped",
  1: "bg-status-dropped",
  2: "bg-status-paused",
  3: "bg-status-completed",
  4: "bg-accent",
};

/** Four bars that fill as a password gets stronger. Even "very weak" lights one, so typing always shows something. */
export function PasswordStrengthMeter({ score, label, hint, className }: PasswordStrengthMeterProps) {
  const lit = Math.max(1, score);
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div
        role="meter"
        aria-label="Password strength"
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={score}
        aria-valuetext={label}
        className="grid grid-cols-4 gap-1.5"
      >
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={cn("h-1.5 rounded-full transition-colors", i <= lit ? tone[score] : "bg-fg/18")} />
        ))}
      </div>
      <p className="flex flex-wrap items-baseline gap-x-2 text-small">
        {/* Only the score word is live, so screen readers speak when it changes, not on every keystroke. */}
        <span className="font-bold text-fg" aria-live="polite">
          {label}
        </span>
        {hint && <span className="text-muted">{hint}</span>}
      </p>
    </div>
  );
}
