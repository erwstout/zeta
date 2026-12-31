import { Dialog } from "radix-ui";
import { type PointerEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBrokenPicture } from "../../lib/brokenPictures";
import { reducedMotion } from "../../lib/reducedMotion";
import { cn } from "../../lib/utils";
import { useThemeStyle } from "../../theme/ThemeProvider";
import { Icon } from "../atoms/Icon";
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
    <div aria-hidden data-testid="screenshots-loading" className="flex flex-col gap-3">
      <SectionHeader title={"\u00a0"} />
      <div className={cn("mb-1 aspect-video rounded-xl bg-surface", cardWidth)} />
    </div>
  );
}

/** A picture that fills its box, or a plain tile when it doesn't load. The button around it has the name. */
function Thumb({ src }: { src: string }) {
  const [broken, onBroken] = useBrokenPicture(src);
  if (broken) {
    return (
      <span className="grid size-full place-items-center bg-raised text-muted">
        <Icon name="offline" />
      </span>
    );
  }
  return <img src={src} alt="" loading="lazy" decoding="async" onError={onBroken} className="size-full object-cover" />;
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
              <Thumb src={shot.url} />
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
        {/* Covered by the viewer, but it keeps the page behind from scrolling. */}
        <Dialog.Overlay className="fixed inset-0 z-50" />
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
  /** `at`, for handlers that outlive a render. A press moves it at once, so quick presses add up. */
  const current = useRef(at);
  current.current = at;
  const count = shots.length;
  /** Scrolling to `at` after a press: the pictures passed on the way don't count. */
  const gliding = useRef(false);
  const zoomed = usePageZoom(track);
  const pull = usePullDown(track, onClose);

  const go = (i: number) => {
    if (i < 0 || i >= count) return;
    const el = track.current;
    gliding.current = !!el && Math.abs(el.scrollLeft - i * el.clientWidth) > 1;
    current.current = i;
    onAt(i);
    el?.scrollTo?.({ left: i * el.clientWidth, behavior: glide() });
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
    if (gliding.current) {
      if (Math.abs(el.scrollLeft - current.current * el.clientWidth) <= 1) gliding.current = false;
      return;
    }
    const i = Math.min(count - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)));
    if (i !== current.current) onAt(i);
  };

  /** A finger or the wheel took over, or the scroll stopped short: where it is now counts again. */
  const takeOver = () => {
    gliding.current = false;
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
      // Alt or Cmd and an arrow is the browser's Back.
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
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
      <div className="flex items-center justify-between pl-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))] pt-[max(20px,env(safe-area-inset-top))] squat:absolute squat:inset-x-0 squat:top-0 squat:z-10">
        <span aria-live="polite" className="rounded-full bg-shade/45 px-3 py-1.5 text-small font-semibold tabular-nums">
          {at + 1} of {count}
        </span>
        <IconButton variant="overlay" icon="close" label="Close" onClick={onClose} />
      </div>
      <div className="relative min-h-0 flex-1">
        <div
          ref={track}
          onScroll={onScroll}
          onScrollEnd={() => {
            takeOver();
            onScroll();
          }}
          onWheel={takeOver}
          onTouchStart={takeOver}
          {...pull}
          className={cn(
            "flex size-full snap-x snap-mandatory overscroll-x-contain [scrollbar-width:none]",
            // Zoomed in, a finger moves around the picture instead.
            zoomed ? "touch-auto overflow-hidden" : "touch-pan-x touch-pinch-zoom overflow-x-auto overflow-y-hidden",
          )}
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
          className="relative flex justify-center-safe gap-2 overflow-x-auto pb-[max(20px,env(safe-area-inset-bottom))] pl-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))] pt-3 [scrollbar-width:none] squat:hidden"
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
              <Thumb src={shot.url} />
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
  const [broken, onBroken] = useBrokenPicture(shot.url);
  useEffect(() => {
    if (!near || full) return;
    const img = new Image();
    img.onload = () => setFull(true);
    img.src = shot.fullUrl;
    return () => {
      img.onload = null;
    };
  }, [near, full, shot.fullUrl]);
  if (broken && !full) {
    return (
      <p className="flex flex-col items-center gap-2 text-on-art/80">
        <Icon name="offline" size={28} />
        Couldn't load this screenshot
      </p>
    );
  }
  return (
    <img
      onError={onBroken}
      src={full ? shot.fullUrl : shot.url}
      alt={name}
      draggable={false}
      loading={near ? "eager" : "lazy"}
      className="max-h-full w-full object-contain squat:h-full"
    />
  );
}

/** Zoomed in with a pinch. */
const isZoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;

/** Whether the page is zoomed in. Meanwhile one finger may move it around: the lock on the page's scroll would stop that. */
function usePageZoom(box: RefObject<HTMLElement | null>) {
  const [zoomed, setZoomed] = useState(isZoomed);
  useEffect(() => {
    const viewport = window.visualViewport;
    const el = box.current;
    const update = () => setZoomed(isZoomed());
    const letMove = (e: TouchEvent) => {
      if (isZoomed()) e.stopPropagation();
    };
    viewport?.addEventListener("resize", update);
    el?.addEventListener("touchmove", letMove, { passive: true });
    return () => {
      viewport?.removeEventListener("resize", update);
      el?.removeEventListener("touchmove", letMove);
    };
  }, [box]);
  return zoomed;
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
      if (e.pointerType === "mouse" || isZoomed()) return;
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
