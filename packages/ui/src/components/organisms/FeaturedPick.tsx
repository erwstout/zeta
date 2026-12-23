import { cn } from "../../lib/utils";
import { Art } from "../atoms/Art";
import { Button } from "../atoms/Button";
import type { IconName } from "../atoms/Icon";
import { IconButton } from "../atoms/IconButton";

export interface FeaturedPickProps {
  title: string;
  coverUrl?: string | null;
  /** Picks the placeholder scene when there is no art (see GameSummary.artSeed). */
  artSeed?: string;
  /** Wide art. Without it the cover, blurred and enlarged, fills the back. */
  heroUrl?: string | null;
  /** Tag over the title, e.g. "Best match". */
  tag?: string;
  /** e.g. "2025 · Role-playing · Fantasy". */
  meta?: string;
  /** Why this pick. */
  why: string;
  summary?: string | null;
  actionLabel: string;
  actionIcon?: IconName;
  onAction: () => void;
  onOpen: () => void;
  onHide: () => void;
  busy?: boolean;
  className?: string;
}

/** The top pick of a filtered Discover: big art, big title, why, and its actions. */
export function FeaturedPick({
  title,
  coverUrl,
  artSeed,
  heroUrl,
  tag = "Best match",
  meta,
  why,
  summary,
  actionLabel,
  actionIcon = "plus",
  onAction,
  onOpen,
  onHide,
  busy,
  className,
}: FeaturedPickProps) {
  return (
    <article
      aria-label={`${tag}: ${title}`}
      className={cn("relative isolate flex min-h-[420px] items-end overflow-hidden rounded-2xl bg-raised md:min-h-[440px]", className)}
    >
      {heroUrl ? (
        <Art src={heroUrl} title={title} seed={artSeed} shape="hero" className="absolute inset-0 -z-20 size-full" />
      ) : (
        <Art src={coverUrl} title={title} seed={artSeed} shape="hero" className="absolute inset-0 -z-20 size-full scale-125 blur-2xl" />
      )}
      {/* Readable text on any art: dark from the bottom, and from the left on wide screens. */}
      <div aria-hidden className="scrim-hero absolute inset-0 -z-10" />
      <div aria-hidden className="absolute inset-0 -z-10 hidden bg-linear-to-r from-shade/85 via-shade/45 to-transparent md:block" />

      <span aria-hidden className="absolute right-10 bottom-10 hidden w-44 overflow-hidden rounded-lg shadow-float lg:block">
        <Art src={coverUrl} title={title} seed={artSeed} shape="cover" showTitle className="w-full" />
      </span>

      <div className="flex w-full flex-col gap-3 p-5 text-on-art md:p-10 lg:pr-72 [&>*]:max-w-2xl">
        <span className="self-start rounded-full bg-accent px-3 py-1 text-label font-extrabold uppercase text-on-accent">{tag}</span>
        <h2 className="font-display text-display-l font-extrabold md:text-display-xl">
          <button type="button" onClick={onOpen} className="text-left">
            {title}
          </button>
        </h2>
        {meta && <p className="text-small font-semibold text-on-art/80">{meta}</p>}
        <p className="text-body font-semibold">{why}</p>
        {summary && <p className="line-clamp-2 text-small text-on-art/70 md:line-clamp-3">{summary}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Button variant="primary" icon={actionIcon} disabled={busy} onClick={onAction}>
            {actionLabel}
          </Button>
          <Button onClick={onOpen} className="bg-on-art/15 text-on-art hover:bg-on-art/25">
            Details
          </Button>
          <IconButton icon="hide" label={`Hide ${title}`} onClick={onHide} className="bg-on-art/15 text-on-art hover:bg-on-art/25" />
        </div>
      </div>
    </article>
  );
}
