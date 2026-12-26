import { Dialog } from "radix-ui";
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
  if (!game) return null;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          style={themeStyle}
          onClick={() => onOpenChange(false)}
          className="fixed inset-0 isolate z-50 flex animate-fade-in flex-col items-center overflow-y-auto bg-bg px-5 pb-[max(--spacing(6),env(safe-area-inset-bottom))] pt-[max(--spacing(6),env(safe-area-inset-top))] font-body text-fg outline-none data-[state=closed]:pointer-events-none data-[state=closed]:animate-fade-out"
        >
          <div aria-hidden className="fixed inset-0 -z-10">
            <Art src={game.heroUrl ?? game.coverUrl} title={game.title} seed={game.artSeed} shape="hero" className="size-full" />
            <div className="absolute inset-0 bg-bg/80" />
          </div>
          {/* my-auto, not centering: on a short screen the top stays in reach. */}
          <div className="my-auto flex w-full flex-col items-center gap-7 py-6 text-center">
            <div className="relative w-[170px] squat:w-[100px]">
              {["animate-finish-ring [animation-delay:380ms]", "animate-finish-ring [animation-delay:560ms]"].map((ring) => (
                <span key={ring} aria-hidden className={cn("absolute inset-0 rounded-lg ring-4 ring-accent", ring)} />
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
          <Dialog.Close asChild>
            <Button block className="max-w-sm shrink-0">
              Done
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
