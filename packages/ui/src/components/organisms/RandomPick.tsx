import { type ReactNode, useRef, useState } from "react";
import type { ReelGame, ReelRun } from "../../lib/reel";
import { reducedMotion } from "../../lib/reducedMotion";
import { SETTLE_MS } from "../../lib/useSettling";
import { cn } from "../../lib/utils";
import { Art } from "../atoms/Art";
import { Button } from "../atoms/Button";
import { CoverReel } from "../molecules/CoverReel";

export interface RandomPickResult extends ReelGame {
  heroUrl?: string | null;
  /** e.g. "Backlog · PlayStation 5 · ~25h to beat". */
  meta?: string;
  /** e.g. "Waiting since Mar 4, 2024". */
  note?: string;
}

export interface RandomPickProps {
  run: ReelRun;
  /** How many games could come up. */
  count: number;
  /** The game the reel landed on. Null before the first spin and while spinning. */
  result: RandomPickResult | null;
  onSpin: () => void;
  onLanded: () => void;
  onOpen: (result: RandomPickResult) => void;
  /** What to do with the pick: small buttons, on dark art, next to Spin again. */
  actions?: ReactNode;
  className?: string;
}

/**
 * Can't decide what to play? Spin a reel of my covers and it picks one. Built
 * for a phone: flick or tap the reel, or use the button, and it all fits between
 * a phone's bars. A spin scrolls it into view (set scroll margins to clear
 * sticky bars).
 */
export function RandomPick({ run, count, result, onSpin, onLanded, onOpen, actions, className }: RandomPickProps) {
  const root = useRef<HTMLDivElement>(null);
  const landedAt = useRef(Number.NEGATIVE_INFINITY);
  /** Just after landing, taps don't count: a late tap on Spin would hit the button that took its place. */
  const settling = () => performance.now() - landedAt.current < SETTLE_MS;
  const spinning = run.start !== run.end;
  const [passing, setPassing] = useState<{ run: ReelRun; index: number } | null>(null);
  const showing = run.covers[passing?.run === run ? passing.index : run.start];
  // Behind the reel: the pick's wide art, or the center cover blurred.
  const back = result ?? run.covers[run.start];
  const spin = () => {
    if (spinning || count === 0) return;
    // jsdom has no scrollIntoView.
    root.current?.scrollIntoView?.({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
    onSpin();
  };

  return (
    // Always on dark art, whatever the theme, so text here is on-art.
    <div
      ref={root}
      className={cn("relative isolate overflow-clip rounded-2xl bg-shade text-on-art", className)}
      onClickCapture={(e) => {
        if (settling()) e.stopPropagation();
      }}
    >
      {back && (
        <div
          key={`${back.id}-${!!result}`}
          aria-hidden
          className={cn("absolute inset-0 -z-10 animate-fade-in transition-opacity duration-500", spinning && "opacity-40")}
        >
          {result?.heroUrl ? (
            <Art src={result.heroUrl} title={result.title} seed={result.artSeed} shape="hero" className="size-full" />
          ) : (
            <Art src={back.coverUrl} title={back.title} seed={back.artSeed} shape="hero" className="size-full scale-125 blur-2xl" />
          )}
          <div className="absolute inset-0 bg-shade/35" />
          <div className="scrim-hero absolute inset-0" />
        </div>
      )}

      <CoverReel
        run={run}
        landed={!!result}
        onLanded={() => {
          landedAt.current = performance.now();
          onLanded();
        }}
        onPass={(index) => setPassing({ run, index })}
        onFlick={() => !settling() && spin()}
        onTap={() => !settling() && (result ? onOpen(result) : spin())}
        className="mt-2"
      />

      <div className="mx-auto flex w-full max-w-lg flex-col gap-2 px-4 pb-4 text-center">
        {/* One height for every state, so the buttons never move. */}
        <div className="flex h-[92px] flex-col items-center justify-center gap-0.5">
          {result ? (
            <>
              <h3 className="max-w-full font-display text-heading font-extrabold">
                <button type="button" onClick={() => onOpen(result)} className="line-clamp-2 text-balance">
                  {result.title}
                </button>
              </h3>
              {result.meta && <p className="max-w-full shrink-0 truncate text-small font-semibold text-on-art/85">{result.meta}</p>}
              {result.note && <p className="max-w-full shrink-0 truncate text-small text-on-art/75">{result.note}</p>}
            </>
          ) : spinning ? (
            <p aria-hidden className="line-clamp-2 font-display text-heading font-extrabold text-on-art/70">
              {showing?.title}
            </p>
          ) : (
            <>
              <h3 className="font-display text-heading font-extrabold">What should I play?</h3>
              <p className="text-small font-semibold text-on-art/80">Flick the covers to spin.</p>
            </>
          )}
        </div>
        <div className="flex gap-2 *:flex-1 *:px-3">
          {result && actions}
          <Button
            key="spin"
            size="sm"
            variant={result ? "ghost" : "primary"}
            icon="dice"
            // Not `disabled` while spinning: that would drop keyboard focus.
            aria-disabled={spinning || undefined}
            aria-label={result ? "Spin again" : undefined}
            disabled={count === 0}
            onClick={spin}
            className={cn(result && "bg-on-art/15 text-on-art hover:bg-on-art/25", spinning && "opacity-60")}
          >
            {spinning ? "Spinning…" : result ? "Again" : `Spin ${count} game${count === 1 ? "" : "s"}`}
          </Button>
        </div>
        <p role="status" className="sr-only">
          {result ? `Picked ${result.title}` : ""}
        </p>
      </div>
    </div>
  );
}
