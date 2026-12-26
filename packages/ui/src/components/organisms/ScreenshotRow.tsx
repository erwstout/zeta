import { Dialog } from "radix-ui";
import { type PointerEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { reducedMotion } from "../../lib/reducedMotion";
import { cn } from "../../lib/utils";
import { useThemeStyle } from "../../theme/ThemeProvider";
import { IconButton } from "../atoms/IconButton";
import { SectionHeader } from "../molecules/MetaGrid";

export interface ScreenshotImage {
  /** Good enough for the row and the small previews. */
  url: string;
  /** The largest size: replaces the other one in the viewer, once it's there. */
  fullUrl: string;
}

export interface ScreenshotRowProps {
  shots: ScreenshotImage[];
  /** The game's title: names the viewer for screen readers. */
  title: string;
  className?: string;
}

const nameOf = (i: number, count: number) => `Screenshot ${i + 1} of ${count}`;
const glide = (): ScrollBehavior => (reducedMotion() ? "instant" : "smooth");

/** One picture's size on the row: the next one peeks in, so it reads as a row. */
const cardWidth = "w-[84%] max-w-[440px]";

/** Holds the row's place while it loads, so what's below doesn't jump. */
export function ScreenshotRowPlaceholder() {
  return (
    <div aria-hidden className="flex flex-col gap-3">
      <SectionHeader title={"\u00a0"} />
      <div className={cn("mb-1 aspect-video rounded-xl bg-surface", cardWidth)} />
    </div>
  );
}

/** A game's screenshots: a row to swipe, and a tap opens them full screen. */
export function ScreenshotRow({ shots, title, className }: ScreenshotRowProps) {
  const [open, setOpen] = useState(false);
  /** The picture the viewer is on. Kept while it closes. */
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const count = shots.length;
  if (!count) return null;

  /** Back on the page, the row is at the picture I was looking at, and so is the focus. */
  const landOn = (i: number) => {
    const item = list.current?.children[i];
    if (!list.current || !(item instanceof HTMLElement)) return;
    const first = list.current.children[0] as HTMLElement;
    list.current.scrollTo?.({ left: item.offsetLeft - first.offsetLeft, behavior: "instant" });
    item.querySelector("button")?.focus({ preventScroll: true });
  };

  return (
    <section aria-label="Screenshots" className={cn("flex min-w-0 flex-col gap-3", className)}>
      <SectionHeader title="Screenshots" />
      <ul ref={list} className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 md:mx-0 md:scroll-px-0 md:px-0">
        {shots.map((shot, i) => (
          <li key={shot.url} className={cn("shrink-0 snap-start", count === 1 ? "w-full max-w-[640px]" : cardWidth)}>
            <button
              type="button"
              aria-label={nameOf(i, count)}
              onClick={() => {
                setAt(i);
                setOpen(true);
              }}
              className="block aspect-video w-full overflow-hidden rounded-xl bg-raised"
            >
              <img src={shot.url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
            </button>
          </li>
        ))}
      </ul>
      <Viewer shots={shots} title={title} open={open} at={at} onAt={setAt} onClose={() => setOpen(false)} onClosed={() => landOn(at)} />
    </section>
  );
}

interface ViewerProps {
  shots: ScreenshotImage[];
  title: string;
  open: boolean;
  at: number;
  onAt: (i: number) => void;
  onClose: () => void;
  onClosed: () => void;
}

/** Full screen, over everything. */
function Viewer({ open, title, onClose, onClosed, ...pager }: ViewerProps) {
  const themeStyle = useThemeStyle();
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Content
          style={themeStyle}
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => {
            // The viewer itself, not its first button: no ring drawn over the picture.
            e.preventDefault();
            if (e.currentTarget instanceof HTMLElement) e.currentTarget.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            onClosed();
          }}
          className="fixed inset-0 isolate z-50 flex h-dvh animate-fade-in flex-col overflow-hidden bg-shade font-body text-on-art outline-none data-[state=closed]:pointer-events-none data-[state=closed]:animate-fade-out"
        >
          <Dialog.Title className="sr-only">{title} screenshots</Dialog.Title>
          <Pager {...pager} onClose={onClose} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Pager({ shots, at, onAt, onClose }: Pick<ViewerProps, "shots" | "at" | "onAt" | "onClose">) {
  const track = useRef<HTMLDivElement>(null);
  const previews = useRef<HTMLDivElement>(null);
  /** `at`, for handlers that outlive a render. */
  const current = useRef(at);
  current.current = at;
  const count = shots.length;
  const pull = usePullDown(track, onClose);

  const go = (i: number) => {
    if (i < 0 || i >= count) return;
    track.current?.scrollTo?.({ left: i * track.current.clientWidth, behavior: glide() });
    // Without layout (or with nothing to scroll) no scroll event says so.
    if (!track.current?.clientWidth) onAt(i);
  };

  // Opens on the picture I tapped, and stays on the same one when the phone turns.
  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    const stay = () => el.scrollTo?.({ left: current.current * el.clientWidth, behavior: "instant" });
    stay();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(stay);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onScroll = () => {
    const el = track.current;
    if (!el?.clientWidth) return;
    const i = Math.min(count - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)));
    if (i !== current.current) onAt(i);
  };

  useEffect(() => {
    const strip = previews.current;
    const preview = strip?.children[at];
    if (strip && preview instanceof HTMLElement) {
      strip.scrollTo?.({ left: preview.offsetLeft - (strip.clientWidth - preview.offsetWidth) / 2, behavior: glide() });
    }
  }, [at]);

  // Anywhere in the viewer: opened, the focus is on the viewer itself, not on a button.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(current.current + 1);
      else if (e.key === "ArrowLeft") go(current.current - 1);
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  return (
    <>
      {/* The picture's own colors fill the room above and below it. */}
      <img
        key={at}
        src={shots[at]?.url}
        alt=""
        className="absolute inset-0 -z-10 size-full scale-125 animate-fade-in object-cover opacity-45 blur-3xl motion-reduce:animate-none"
      />
      <div className="flex items-center justify-between px-5 pt-[max(20px,env(safe-area-inset-top))] squat:absolute squat:inset-x-0 squat:top-0 squat:z-10">
        <span aria-live="polite" className="rounded-full bg-shade/45 px-3 py-1.5 text-small font-semibold tabular-nums">
          {at + 1} of {count}
        </span>
        <IconButton variant="overlay" icon="close" label="Close" onClick={onClose} />
      </div>
      <div className="relative min-h-0 flex-1">
        <div
          ref={track}
          onScroll={onScroll}
          {...pull}
          className="flex size-full touch-pan-x snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none]"
        >
          {shots.map((shot, i) => (
            <div key={shot.url} className="flex size-full shrink-0 snap-center snap-always items-center justify-center md:px-20 squat:px-0">
              <Picture shot={shot} name={nameOf(i, count)} near={Math.abs(i - at) <= 1} />
            </div>
          ))}
        </div>
        {/* For a mouse. A finger swipes. */}
        {at > 0 && (
          <IconButton
            variant="overlay"
            icon="chevron-left"
            label="Previous screenshot"
            onClick={() => go(at - 1)}
            className="absolute left-5 top-1/2 hidden -translate-y-1/2 pointer-fine:inline-flex"
          />
        )}
        {at < count - 1 && (
          <IconButton
            variant="overlay"
            icon="chevron-right"
            label="Next screenshot"
            onClick={() => go(at + 1)}
            className="absolute right-5 top-1/2 hidden -translate-y-1/2 pointer-fine:inline-flex"
          />
        )}
      </div>
      {count > 1 && (
        <div
          ref={previews}
          className="relative flex justify-center-safe gap-2 overflow-x-auto px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-3 [scrollbar-width:none] squat:hidden"
        >
          {shots.map((shot, i) => (
            <button
              key={shot.url}
              type="button"
              aria-label={nameOf(i, count)}
              aria-current={i === at || undefined}
              onClick={() => go(i)}
              className={cn(
                "h-touch w-[78px] shrink-0 overflow-hidden rounded-md transition-opacity",
                i === at ? "outline-2 outline-offset-2 outline-accent" : "opacity-55 hover:opacity-80",
              )}
            >
              <img src={shot.url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Shows the row's picture at once, and the largest one when it has loaded. Only for the picture in view and its neighbors. */
function Picture({ shot, name, near }: { shot: ScreenshotImage; name: string; near: boolean }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!near || full) return;
    const img = new Image();
    img.onload = () => setFull(true);
    img.src = shot.fullUrl;
    return () => {
      img.onload = null;
    };
  }, [near, full, shot.fullUrl]);
  return (
    <img
      src={full ? shot.fullUrl : shot.url}
      alt={name}
      draggable={false}
      loading={near ? "eager" : "lazy"}
      className="max-h-full w-full object-contain squat:h-full"
    />
  );
}

/** Let go past this many px and the viewer closes. */
const PULL_FAR = 110;

/** Pull the picture down to close, like a Sheet. Sideways stays with the scroller (touch-pan-x), which then cancels the pointer. */
function usePullDown(box: RefObject<HTMLElement | null>, onClose: () => void) {
  const from = useRef<{ id: number; y: number } | null>(null);
  const place = (y: number) => {
    const el = box.current;
    if (!el) return;
    el.style.transform = y ? `translateY(${y}px)` : "";
    el.style.opacity = y ? String(1 - Math.min(y / 500, 0.6)) : "";
  };
  const end = (e: PointerEvent, canClose: boolean) => {
    const start = from.current;
    if (start?.id !== e.pointerId) return;
    from.current = null;
    // Closing, it fades out from where the finger left it.
    if (canClose && e.clientY - start.y > PULL_FAR) onClose();
    else place(0);
  };
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      // A second finger is a pinch, not a pull.
      if (!e.isPrimary) {
        from.current = null;
        place(0);
      } else from.current = { id: e.pointerId, y: e.clientY };
    },
    onPointerMove: (e: PointerEvent) => {
      if (from.current?.id === e.pointerId) place(Math.max(0, e.clientY - from.current.y));
    },
    onPointerUp: (e: PointerEvent) => end(e, true),
    onPointerCancel: (e: PointerEvent) => end(e, false),
  };
}
