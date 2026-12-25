import { Banner, Button, Sheet } from "@zeta/ui";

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

/** Asks before something that can't be undone. */
export function ConfirmSheet({ open, onOpenChange, title, description, action, cancel = "Keep it", onConfirm, pending, error }: ConfirmSheetProps) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      footer={
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => onOpenChange(false)}>
            {cancel}
          </Button>
          <Button variant="primary" className="flex-1" disabled={pending} onClick={onConfirm}>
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
