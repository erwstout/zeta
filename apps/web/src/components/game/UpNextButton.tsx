import { leavesUpNext, type LibraryEntry } from "@zeta/shared";
import { Button, useToast } from "@zeta/ui";
import { useAddToUpNext, useRemoveFromUpNext } from "../../lib/upNext.ts";

/** Add to Up next, or show its place there with a way to take it off. Not for games being played. */
export function UpNextButton({ entry }: { entry: LibraryEntry }) {
  const toast = useToast();
  const onError = (err: Error) => toast({ text: `Couldn't update Up next: ${err.message}` });
  const add = useAddToUpNext();
  const remove = useRemoveFromUpNext();
  if (entry.upNextPosition == null && leavesUpNext(entry.status)) return null;
  if (entry.upNextPosition != null) {
    return (
      <Button icon="close" disabled={remove.isPending} onClick={() => remove.mutate(entry.id, { onError })}>
        #{entry.upNextPosition} in Up next · Remove
      </Button>
    );
  }
  return (
    <Button icon="queue" disabled={add.isPending} onClick={() => add.mutate({ entryId: entry.id }, { onError })}>
      Add to Up next
    </Button>
  );
}
