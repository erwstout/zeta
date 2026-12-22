import type { LibraryEntry } from "@zeta/shared";
import { Banner, Button, Sheet } from "@zeta/ui";
import { useDeleteEntry } from "../../lib/games.ts";

export interface DeleteSheetProps {
  entry: LibraryEntry;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}

/** Asks before deleting a game: it can't be undone. */
export function DeleteSheet({ entry, open, onOpenChange, onDeleted }: DeleteSheetProps) {
  const del = useDeleteEntry(entry.id);
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete ${entry.game.title}?`}
      description="Removes it from your library with its notes and play log. This can't be undone."
      footer={
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => onOpenChange(false)}>Keep it</Button>
          <Button variant="primary" className="flex-1" disabled={del.isPending} onClick={() => del.mutate(undefined, { onSuccess: onDeleted })}>
            Delete
          </Button>
        </div>
      }
    >
      {del.isError ? <Banner tone="warn" title="Couldn't delete">{del.error.message}</Banner> : <span />}
    </Sheet>
  );
}
