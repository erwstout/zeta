import { Dialog } from "radix-ui";
import { memo, type ReactNode } from "react";
import { useSheetDrag } from "../../lib/useSheetDrag";
import { cn } from "../../lib/utils";
import { useThemeStyle } from "../../theme/ThemeProvider";
import { IconButton } from "../atoms/IconButton";

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Optional line under the title. */
  description?: ReactNode;
  /** Sticky footer, usually the primary Button. */
  footer?: ReactNode;
  children: ReactNode;
  /** It has finished closing and is gone from the page. */
  onClosed?: () => void;
  className?: string;
}

/**
 * The shell for every quick task: handle, title, scroll, max 90% height. Tap outside or pull the header down to close.
 * Bottom sheet on phone; the same contents open as a centered dialog on desktop (md+).
 * App flows (LogSession, AddGame, Status, Finish, BacklogPicker) go inside as children.
 */
export function Sheet({ open, onOpenChange, title, description, footer, children, onClosed, className }: SheetProps) {
  const themeStyle = useThemeStyle();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay style={themeStyle} className="fixed inset-0 z-50 bg-shade/60 animate-fade-in data-[state=closed]:animate-fade-out" />
        <Dialog.Content
          style={themeStyle}
          // Radix warns about a missing description unless told there is none.
          {...(!description && { "aria-describedby": undefined })}
          onCloseAutoFocus={onClosed}
          className={cn(
            "fixed z-50 flex font-body max-h-[90dvh] flex-col bg-surface text-fg shadow-float outline-none",
            "animate-drawer-in data-[state=closed]:pointer-events-none data-[state=closed]:animate-drawer-out",
            "md:animate-sheet-up md:data-[state=closed]:animate-sheet-down",
            "inset-x-0 bottom-0 rounded-t-2xl pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]",
            "md:inset-auto md:left-1/2 md:top-1/2 md:w-full md:max-w-lg md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-2xl md:px-0 md:pb-0",
            className,
          )}
        >
          <SheetBody open={open} onClose={() => onOpenChange(false)} title={title} description={description} footer={footer}>
            {children}
          </SheetBody>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type SheetBodyProps = Pick<SheetProps, "open" | "title" | "description" | "footer" | "children"> & { onClose: () => void };

/** What's in the sheet. While it slides away it keeps showing what it had: by then its owner may have moved on. */
const SheetBody = memo(
  function SheetBody({ onClose, title, description, footer, children }: SheetBodyProps) {
    const drag = useSheetDrag(onClose);
    return (
      <>
        {/* touch-none on phones: a finger here moves the sheet, not the page. */}
        <div className="touch-none md:touch-auto" {...drag}>
          <div aria-hidden className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-fg/25 md:hidden" />
          <div className="flex items-start gap-3 px-5 pb-2 pt-4">
            <div className="min-w-0 flex-1">
              <Dialog.Title className="font-display text-heading font-extrabold">{title}</Dialog.Title>
              {description && <Dialog.Description className="mt-1 text-small text-muted">{description}</Dialog.Description>}
            </div>
            <Dialog.Close asChild>
              <IconButton icon="close" label="Close" className="-mr-2 -mt-1 bg-transparent" />
            </Dialog.Close>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">{children}</div>
        {footer && <div className="border-t border-line px-5 py-4">{footer}</div>}
      </>
    );
  },
  (_, next) => !next.open,
);
