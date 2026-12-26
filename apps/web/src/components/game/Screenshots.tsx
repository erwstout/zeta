import { Icon, IconButton, cn, useThemeStyle } from "@zeta/ui";
import { Dialog } from "radix-ui";
import { type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Section } from "../Section.tsx";

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const glide = (): ScrollBehavior => (reduced() ? "instant" : "smooth");
const shotName = (i: number, count: number) => `Screenshot ${i + 1} of ${count}`;

/** Full screen, over everything. Shared shell of both designs. */
function FullScreen({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const themeStyle = useThemeStyle();
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Content
          style={themeStyle}
          aria-describedby={undefined}
          // Focus the box, not the close button: no ring over the picture on open.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          className="fixed inset-0 z-50 flex h-dvh animate-fade-in flex-col overflow-hidden bg-shade font-body text-on-art outline-none data-[state=closed]:animate-fade-out motion-reduce:animate-none"
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ---------- Design 1: a row on the page, and a viewer to swipe through ---------- */

export function ScreenshotRow({ shots, title }: { shots: string[]; title: string }) {
  const [at, setAt] = useState<number | null>(null);
  const list = useRef<HTMLUListElement>(null);
  if (!shots.length) return null;
  /** Leave the row at the shot I was looking at. */
  const close = (last: number) => {
    const ul = list.current;
    const li = ul?.children[last] as HTMLElement | undefined;
    if (ul && li) ul.scrollTo({ left: li.offsetLeft - ul.offsetLeft - Number.parseFloat(getComputedStyle(ul).paddingLeft), behavior: "instant" });
    setAt(null);
  };
  return (
    <Section title="Screenshots" className="scroll-mt-4">
      <ul ref={list} className="-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-3 overflow-x-auto px-5 pb-1 md:mx-0 md:scroll-px-0 md:px-0">
        {shots.map((src, i) => (
          <li key={src} className={cn("shrink-0 snap-start", shots.length === 1 ? "w-full" : "w-[84%] max-w-[440px]")}>
            <button
              type="button"
              aria-label={shotName(i, shots.length)}
              onClick={() => setAt(i)}
              className="block aspect-video w-full overflow-hidden rounded-xl bg-raised"
            >
              <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
            </button>
          </li>
        ))}
      </ul>
      <Viewer shots={shots} title={title} start={at} onClose={close} />
    </Section>
  );
}

function Viewer({ shots, title, start, onClose }: { shots: string[]; title: string; start: number | null; onClose: (last: number) => void }) {
  const [at, setAt] = useState(0);
  return (
    <FullScreen open={start != null} onClose={() => onClose(at)} title={`${title} screenshots`}>
      <Pager shots={shots} start={start ?? at} at={at} setAt={setAt} onClose={() => onClose(at)} />
    </FullScreen>
  );
}

function Pager({ shots, start, at, setAt, onClose }: { shots: string[]; start: number; at: number; setAt: (i: number) => void; onClose: () => void }) {
  const track = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const count = shots.length;
  const go = (i: number, behavior = glide()) => {
    const el = track.current;
    if (el && i >= 0 && i < count) el.scrollTo({ left: i * el.clientWidth, behavior });
  };

  // Open on the shot that was tapped, and stay on it when the phone turns.
  const current = useRef(start);
  useLayoutEffect(() => {
    const el = track.current!;
    const ro = new ResizeObserver(() => el.scrollTo({ left: current.current * el.clientWidth, behavior: "instant" }));
    ro.observe(el);
    setAt(start);
    return () => ro.disconnect();
  }, []);

  const onScroll = () => {
    const el = track.current!;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== current.current && Math.abs(el.scrollLeft / el.clientWidth - i) < 0.4) {
      current.current = i;
      setAt(i);
    }
  };
  useEffect(() => {
    const s = strip.current;
    const t = s?.children[at] as HTMLElement | undefined;
    if (s && t) s.scrollTo({ left: t.offsetLeft - (s.clientWidth - t.offsetWidth) / 2, behavior: glide() });
  }, [at]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(current.current + 1);
      if (e.key === "ArrowLeft") go(current.current - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pull = usePullDown(track, onClose);
  return (
    <>
      {/* The shot's own colors fill the space above and below it. */}
      <img
        key={at}
        src={shots[at]}
        alt=""
        aria-hidden
        className="absolute inset-0 -z-10 size-full scale-125 animate-fade-in object-cover opacity-45 blur-3xl motion-reduce:animate-none"
      />
      <div className="flex items-center justify-between px-5 pt-[max(20px,env(safe-area-inset-top))] short:absolute short:inset-x-0 short:top-0 short:z-10">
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
          {shots.map((src, i) => (
            <div key={src} className="flex size-full shrink-0 snap-center snap-always items-center justify-center md:px-20 md:short:px-0">
              <img
                src={src}
                alt={shotName(i, count)}
                draggable={false}
                loading={Math.abs(i - at) < 2 ? "eager" : "lazy"}
                className="max-h-full w-full object-contain md:rounded-xl short:h-full"
              />
            </div>
          ))}
        </div>
        {at > 0 && (
          <IconButton
            variant="overlay"
            icon="chevron-left"
            label="Previous"
            onClick={() => go(at - 1)}
            className="absolute left-5 top-1/2 -mt-[22px] hidden pointer-fine:inline-flex"
          />
        )}
        {at < count - 1 && (
          <IconButton
            variant="overlay"
            icon="chevron-right"
            label="Next"
            onClick={() => go(at + 1)}
            className="absolute right-5 top-1/2 -mt-[22px] hidden pointer-fine:inline-flex"
          />
        )}
      </div>
      {count > 1 && (
        <div
          ref={strip}
          className="relative flex gap-2 overflow-x-auto px-5 pb-[max(20px,env(safe-area-inset-bottom))] pt-3 [scrollbar-width:none] md:justify-center short:hidden"
        >
          {shots.map((src, i) => (
            <button
              key={src}
              type="button"
              aria-label={shotName(i, count)}
              aria-current={i === at || undefined}
              onClick={() => go(i)}
              className={cn(
                "h-touch w-[78px] shrink-0 overflow-hidden rounded-md transition-opacity",
                i === at ? "outline-2 outline-offset-2 outline-accent" : "opacity-55",
              )}
            >
              <img src={src} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Pull a picture down to close, like the app's sheets. Sideways stays with the scroller (touch-pan-x). */
function usePullDown(box: React.RefObject<HTMLElement | null>, onClose: () => void) {
  const from = useRef<number | null>(null);
  const move = (y: number) => {
    const el = box.current;
    if (!el) return;
    el.style.transform = y ? `translateY(${y}px)` : "";
    el.style.opacity = y ? String(1 - Math.min(y / 500, 0.6)) : "";
  };
  const end = (e: PointerEvent, cancelled: boolean) => {
    if (from.current == null) return;
    const y = e.clientY - from.current;
    from.current = null;
    if (!cancelled && y > 110) onClose();
    else move(0);
  };
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType !== "mouse") from.current = e.clientY;
    },
    onPointerMove: (e: PointerEvent) => {
      if (from.current != null) move(Math.max(0, e.clientY - from.current));
    },
    onPointerUp: (e: PointerEvent) => end(e, false),
    onPointerCancel: (e: PointerEvent) => end(e, true),
  };
}

/* ---------- Design 2: a button on the hero, and a wall to scroll through ---------- */

export function ScreenshotButton({ shots, title }: { shots: string[]; title: string }) {
  const [open, setOpen] = useState(false);
  if (!shots.length) return null;
  return (
    <>
      <button
        type="button"
        aria-label={`Screenshots, ${shots.length}`}
        onClick={() => setOpen(true)}
        className="flex h-touch items-center gap-2 rounded-full bg-shade/45 px-3 font-semibold tabular-nums text-on-art backdrop-blur-sm transition-[background-color,transform] hover:bg-shade/60 active:scale-95"
      >
        <Icon name="screenshots" />
        <span className="in-data-collapsed:hidden">{shots.length}</span>
      </button>
      <FullScreen open={open} onClose={() => setOpen(false)} title={`${title} screenshots`}>
        <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-[max(20px,env(safe-area-inset-top))] short:absolute short:inset-x-0 short:top-0 short:z-10">
          <div className="min-w-0 short:invisible">
            <div className="truncate font-display text-heading font-extrabold">{title}</div>
            <div className="text-small text-on-art/80">{shots.length === 1 ? "1 screenshot" : `${shots.length} screenshots`}</div>
          </div>
          <IconButton variant="overlay" icon="close" label="Close" onClick={() => setOpen(false)} className="bg-on-art/15" />
        </div>
        {/* Edge to edge, one under the other. Sideways, each shot fills the screen and the scroll stops on it. */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)] short:snap-y short:snap-mandatory">
          <ul className="mx-auto flex max-w-5xl flex-col gap-1.5 md:gap-4 md:px-5 md:pb-5 short:max-w-none short:gap-0 short:p-0">
            {shots.map((src, i) => (
              <li key={src} className="short:h-dvh short:snap-start">
                <img
                  src={src}
                  alt={shotName(i, shots.length)}
                  loading={i < 4 ? "eager" : "lazy"}
                  className="w-full bg-on-art/5 md:rounded-xl short:h-full short:rounded-none short:object-contain"
                />
              </li>
            ))}
          </ul>
        </div>
      </FullScreen>
    </>
  );
}
