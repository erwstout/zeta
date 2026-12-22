import { useMutation, useQueryClient } from "@tanstack/react-query";
import { errorMessage, type NewGame } from "@zeta/shared";
import { Banner, Button, useToast } from "@zeta/ui";
import { api, ApiError, invalidateOwned, keys, read, uploadArt } from "../../lib/api.ts";
import { useOpenGame } from "../../lib/nav.ts";

/** Adds a game, with its cover if one was picked. A duplicate comes back as the error (see AddError). */
export function useAddGame(onDone: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  const openGame = useOpenGame();
  return useMutation({
    mutationFn: async ({ game, cover }: { game: NewGame; cover?: File | null }) => {
      let entry = await read(api.library.$post({ json: game }));
      if (cover) {
        try {
          entry = await uploadArt(entry.id, "cover", cover);
        } catch (err) {
          toast({ text: `Added, but the cover failed: ${errorMessage(err)}` });
        }
      }
      return entry;
    },
    onSuccess: (entry) => {
      qc.setQueryData(keys.entry(entry.id), entry);
      void invalidateOwned(qc);
      toast({
        text: `Added ${entry.game.title}`,
        action: { label: "View", onClick: () => openGame(entry.id) },
      });
      onDone();
    },
  });
}

/** Why the game wasn't added. For a possible duplicate: open that one, or add it anyway. */
export function AddError({ error, onForce, onDone }: { error: Error | null; onForce: () => void; onDone: () => void }) {
  const openGame = useOpenGame();
  if (!error) return null;
  const { duplicate, exact } = error instanceof ApiError ? error.body : {};
  if (!duplicate) return <Banner tone="warn" title="Couldn't add the game">{error.message}</Banner>;
  return (
    <Banner tone="warn" title="Possible duplicate">
      <span className="block">{error.message}.</span>
      <span className="mt-3 flex gap-2">
        <Button
          size="sm"
          onClick={() => {
            onDone();
            openGame(duplicate.id);
          }}
        >
          View it
        </Button>
        {!exact && <Button size="sm" onClick={onForce}>Add anyway</Button>}
      </span>
    </Banner>
  );
}
