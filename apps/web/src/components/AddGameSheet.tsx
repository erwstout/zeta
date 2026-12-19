import { Button, Sheet } from "@zeta/ui";

/** Placeholder until search + manual add land (ZETA milestone 3). */
export function AddGameSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Add game"
      footer={<Button block onClick={() => onOpenChange(false)}>Close</Button>}
    >
      <p className="text-muted">Search and manual add are coming soon.</p>
    </Sheet>
  );
}
