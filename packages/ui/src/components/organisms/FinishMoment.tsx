import { Dialog } from "radix-ui";
import { useRef } from "react";
import { SETTLE_MS } from "../../lib/useSettling";
import { cn } from "../../lib/utils";
import { useThemeStyle } from "../../theme/ThemeProvider";
import type { GameSummary } from "../../types/game";
import { Art } from "../atoms/Art";
import { Button } from "../atoms/Button";
import { CountUp } from "../atoms/CountUp";

export interface FinishStat {
  label: string;
  value: number;
  /** Counts up from here. */
  from: number;
  format?: (value: number) => string;
}

export interface FinishMomentProps {
  /** The game just finished. Keep it while this closes. */
  game: GameSummary | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stats: FinishStat[];
}

/** A short full-screen moment for finishing a game. A tap anywhere, Done or Escape closes it. */
export function FinishMoment({ game, open, onOpenChange, stats }: FinishMomentProps) {
  const themeStyle = useThemeStyle();
  const openedAt = useRef(0);
  if (!game) return null;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        {/* The overlay also keeps the page behind from scrolling. */}
        <Dialog.Overlay style={themeStyle} className="fixed inset-0 z-50 animate-fade-in bg-bg data-[state=closed]:animate-fade-out">
          <Art src={game.heroUrl ?? game.coverUrl} title={game.title} seed={game.artSeed} shape="hero" className="size-full" />
          <div className="absolute inset-0 bg-bg/80" />
        </Dialog.Overlay>
        <Dialog.Content
          aria-describedby={undefined}
          style={themeStyle}
          onOpenAutoFocus={() => {
            openedAt.current = performance.now();
          }}
          // It opens under the thumb that just tapped "Log session": the second tap of a double tap must not close it.
          onClick={() => performance.now() - openedAt.current > SETTLE_MS && onOpenChange(false)}
          className="fixed inset-0 z-50 animate-fade-in overflow-y-auto overscroll-contain font-body text-fg outline-none data-[state=closed]:pointer-events-none data-[state=closed]:animate-fade-out"
        >
          <Moment game={game} stats={stats} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Moment({ game, stats }: { game: GameSummary; stats: FinishStat[] }) {
  return (
    <div className="flex min-h-full flex-col items-center px-5 pb-[max(--spacing(6),env(safe-area-inset-bottom))] pt-[max(--spacing(6),env(safe-area-inset-top))]">
      <div className="my-auto flex w-full flex-col items-center gap-7 py-6 text-center">
        <div className="relative w-[170px] squat:w-[100px]">
          {["[animation-delay:380ms]", "[animation-delay:560ms]"].map((delay) => (
            <span key={delay} aria-hidden className={cn("absolute inset-0 animate-finish-ring rounded-lg ring-4 ring-accent", delay)} />
          ))}
          <div className="relative animate-finish-cover">
            <Art src={game.coverUrl} title={game.title} seed={game.artSeed} shape="cover" priority className="w-full shadow-float" />
          </div>
        </div>
        <Dialog.Title className="animate-rise break-words font-display text-display-l font-extrabold uppercase [animation-delay:260ms]">
          {game.title} <span className="block text-accent">Finished</span>
        </Dialog.Title>
        {stats.length > 0 && (
          <dl className="flex animate-rise flex-wrap justify-center gap-x-10 gap-y-4 [animation-delay:400ms]">
            {stats.map((s) => (
              <div key={s.label} className="flex flex-col-reverse gap-1.5">
                <dt className="text-label font-bold uppercase text-muted">{s.label}</dt>
                <dd className="font-display text-number font-extrabold tabular-nums">
                  <CountUp value={s.value} from={s.from} format={s.format} delay={500} />
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      {/* Its click is a tap anywhere. */}
      <Button block className="max-w-sm shrink-0">
        Done
      </Button>
    </div>
  );
}
