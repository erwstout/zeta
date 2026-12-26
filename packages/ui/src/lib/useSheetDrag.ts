import { type PointerEvent, useRef } from "react";

/** Let go while moving down faster than this (px per ms) and the sheet closes, however far it got. */
const FLICK = 0.5;
/** Or let go past this share of its height. */
const FAR = 0.35;
/** A finger that rested this long (ms) before letting go wasn't flicking. */
const RESTED = 90;
/** From here (Tailwind's md) the sheet is a centered dialog, which doesn't drag. */
const centered = "(min-width: 48rem)";

interface Drag {
  id: number;
  from: number;
  y: number;
  /** The last move, and the speed so far in px per ms. */
  lastY: number;
  lastAt: number;
  speed: number;
}

/**
 * Pull a bottom sheet down by its header to close it. It follows the finger, and springs back when let go early,
 * or when whoever owns the sheet keeps it open. Spread the result on the header.
 */
export function useSheetDrag(onClose: () => void) {
  const drag = useRef<Drag | null>(null);

  const parts = (header: HTMLElement) => {
    const sheet = header.closest<HTMLElement>("[role=dialog]");
    const overlay = sheet?.previousElementSibling;
    return sheet && { sheet, overlay: overlay instanceof HTMLElement ? overlay : null };
  };

  const place = (header: HTMLElement, y: number) => {
    const p = parts(header);
    if (!p) return;
    // --sheet-y is also where the closing animation starts from.
    p.sheet.style.setProperty("--sheet-y", `${y}px`);
    p.sheet.style.transform = y ? `translateY(${y}px)` : "";
    if (p.overlay) p.overlay.style.opacity = y > 0 ? String(Math.max(0, 1 - y / p.sheet.offsetHeight)) : "";
  };

  const settle = (header: HTMLElement) => {
    const p = parts(header);
    if (!p) return;
    p.sheet.style.transition = "transform 320ms cubic-bezier(0.3, 1.3, 0.5, 1)";
    if (p.overlay) p.overlay.style.transition = "opacity 200ms";
    place(header, 0);
  };

  const release = (e: PointerEvent<HTMLElement>, canClose: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const header = e.currentTarget;
    const height = parts(header)?.sheet.offsetHeight ?? 0;
    const flicked = d.speed > FLICK && e.timeStamp - d.lastAt < RESTED;
    if (!canClose || d.y <= 0 || !(flicked || d.y > height * FAR)) return settle(header);
    onClose();
    // Whoever owns the sheet can refuse, e.g. while a delete is running.
    requestAnimationFrame(() => {
      if (parts(header)?.sheet.dataset.state === "open") settle(header);
    });
  };

  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !e.isPrimary || window.matchMedia?.(centered).matches) return;
      if (e.target instanceof Element && e.target.closest("button")) return;
      const p = parts(e.currentTarget);
      if (!p || p.sheet.dataset.state === "closed") return;
      p.sheet.style.transition = "";
      if (p.overlay) p.overlay.style.transition = "";
      e.currentTarget.setPointerCapture?.(e.pointerId);
      drag.current = { id: e.pointerId, from: e.clientY, y: 0, lastY: e.clientY, lastAt: e.timeStamp, speed: 0 };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      const ms = e.timeStamp - d.lastAt;
      if (ms > 0) {
        d.speed = 0.6 * ((e.clientY - d.lastY) / ms) + 0.4 * d.speed;
        d.lastY = e.clientY;
        d.lastAt = e.timeStamp;
      }
      // It has nowhere to go but down.
      d.y = Math.max(0, e.clientY - d.from);
      place(e.currentTarget, d.y);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => release(e, true),
    onPointerCancel: (e: PointerEvent<HTMLElement>) => release(e, false),
  };
}
