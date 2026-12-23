import type { LibraryEntry } from "@zeta/shared";
import { useDeleteEntry } from "../../lib/games.ts";
import { ConfirmSheet } from "../ConfirmSheet.tsx";

export interface DeleteSheetProps {
  entry: LibraryEntry;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}

/** Asks before deleting a game. */
export function DeleteSheet({ entry, open, onOpenChange, onDeleted }: DeleteSheetProps) {
  const del = useDeleteEntry(entry.id);
  return (
    <ConfirmSheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete ${entry.game.title}?`}
      description="Removes it from your library with its notes and play log. This can't be undone."
      action="Delete"
      onConfirm={() => del.mutate(undefined, { onSuccess: onDeleted })}
      pending={del.isPending}
      error={del.error}
    />
  );
}
