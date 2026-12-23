import type { ReactNode } from "react";
import { cn } from "../../lib/utils";
import { Button } from "../atoms/Button";
import { IconButton } from "../atoms/IconButton";
import { PageDots } from "../atoms/ProgressBar";
import { Wordmark } from "../atoms/Wordmark";

export interface SetupStepProps {
  /** 0-based step index. */
  step: number;
  total: number;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  nextLabel?: string;
  nextDisabled?: boolean;
  onNext: () => void;
  onBack?: () => void;
  onSkip?: () => void;
  className?: string;
}

/** One page of the first-run and import flow. */
export function SetupStep({
  step,
  total,
  title,
  description,
  children,
  nextLabel = "Continue",
  nextDisabled,
  onNext,
  onBack,
  onSkip,
  className,
}: SetupStepProps) {
  return (
    <section className={cn("mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-5 py-6", className)}>
      <div className="flex min-h-touch items-center justify-between">
        {onBack && step > 0 ? <IconButton icon="chevron-left" label="Back" onClick={onBack} className="-ml-2 bg-transparent" /> : <Wordmark />}
        {onSkip && (
          <Button size="sm" onClick={onSkip} className="bg-transparent text-muted">
            Skip
          </Button>
        )}
      </div>
      <div>
        {/* Focusable, so the app can move focus here when the step changes. */}
        <h1 tabIndex={-1} className="font-display text-display-l font-extrabold outline-none">
          {title}
        </h1>
        {description && <p className="mt-2 text-muted">{description}</p>}
      </div>
      <div className="flex-1">{children}</div>
      <div className="flex flex-col items-center gap-5">
        <PageDots count={total} active={step} />
        <Button variant="primary" block onClick={onNext} disabled={nextDisabled}>
          {nextLabel}
        </Button>
      </div>
    </section>
  );
}
