import { Banner, Button, Sheet, useSettling } from "@zeta/ui";

export interface ConfirmSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** What goes away, and that it can't be undone. */
  description: string;
  /** The button that does it, e.g. "Delete". */
  action: string;
  /** The button that backs out. */
  cancel?: string;
  onConfirm: () => void;
  pending: boolean;
  /** Why it didn't work. */
  error: Error | null;
}

/** Asks before something that can't be undone. Once confirmed it stays open until that is done or has failed. */
export function ConfirmSheet({ open, onOpenChange, title, description, action, cancel = "Keep it", onConfirm, pending, error }: ConfirmSheetProps) {
  // It can open right over the button that opened it: the second tap of a double tap must not confirm.
  const settling = useSettling(open);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => (next || !pending) && onOpenChange(next)}
      title={title}
      description={description}
      footer={
        <div className="flex gap-2">
          <Button className="flex-1" disabled={pending} onClick={() => onOpenChange(false)}>
            {cancel}
          </Button>
          <Button variant="primary" className="flex-1" disabled={pending} onClick={() => !settling() && onConfirm()}>
            {action}
          </Button>
        </div>
      }
    >
      {error && (
        <Banner tone="warn" title="That didn't work">
          {error.message}
        </Banner>
      )}
    </Sheet>
  );
}
