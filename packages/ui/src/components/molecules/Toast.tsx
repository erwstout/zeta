import { Toast as ToastPrimitive } from "radix-ui";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

interface ToastMessage {
  id: number;
  text: string;
  action?: { label: string; onClick: () => void };
  /** How long to show it, in ms. Left out: the provider's. */
  duration?: number;
}

const ToastContext = createContext<((t: Omit<ToastMessage, "id">) => void) | null>(null);

/** Wrap the app once. Toasts show 4s, one at a time, with an optional single action (Undo, Add to Up next). */
export function ToastProvider({ children, duration = 4000 }: { children: ReactNode; duration?: number }) {
  const [current, setCurrent] = useState<ToastMessage | null>(null);
  const nextId = useRef(0);
  const show = useCallback((t: Omit<ToastMessage, "id">) => setCurrent({ ...t, id: ++nextId.current }), []);
  return (
    <ToastContext.Provider value={show}>
      <ToastPrimitive.Provider duration={duration} swipeDirection="down">
        {children}
        {current && (
          <Toast key={current.id} text={current.text} action={current.action} duration={current.duration} onOpenChange={(o) => !o && setCurrent(null)} />
        )}
        <ToastPrimitive.Viewport className="fixed inset-x-0 bottom-24 z-[60] mx-auto flex w-full max-w-md flex-col px-5 outline-none md:bottom-6" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}

/** `const toast = useToast(); toast({ text: "Logged 1h 30m", action: { label: "Undo", onClick } })` */
export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

export interface ToastProps {
  text: string;
  action?: { label: string; onClick: () => void };
  duration?: number;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function Toast({ text, action, duration, open, onOpenChange }: ToastProps) {
  return (
    <ToastPrimitive.Root
      duration={duration}
      open={open}
      onOpenChange={onOpenChange}
      className="flex min-h-14 items-center gap-3 rounded-xl bg-fg px-4 py-2 text-bg shadow-float animate-sheet-up"
    >
      <ToastPrimitive.Description className="flex-1 text-body font-semibold">{text}</ToastPrimitive.Description>
      {action && (
        <ToastPrimitive.Action altText={action.label} asChild>
          <button
            type="button"
            onClick={(e) => {
              // Radix keeps focus in the toast area after a press, which pauses the
              // next toast for good. Let go of it for taps and clicks, not the keyboard.
              if (e.detail > 0) e.currentTarget.blur();
              action.onClick();
            }}
            className="min-h-11 px-2 font-bold text-bg underline-offset-4 hover:underline"
          >
            {action.label}
          </button>
        </ToastPrimitive.Action>
      )}
    </ToastPrimitive.Root>
  );
}
