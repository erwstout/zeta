import { useMutation, useQueryClient } from "@tanstack/react-query";
import { errorMessage, type NewGame } from "@zeta/shared";
import { Banner, Button, useToast } from "@zeta/ui";
import { api, ApiError, invalidateOwned, keys, read, uploadArt } from "../../lib/api.ts";
import { useOpenGame } from "../../lib/nav.ts";
import { useLateError } from "../../lib/useLateError.ts";

/**
 * Adds a game, with its cover if one was picked. A duplicate comes back as the
 * error (see AddError). Close the form from mutate()'s own onSuccess: that is
 * skipped once the form is gone, so a slow add can't close a sheet opened since.
 */
export function useAddGame() {
  const qc = useQueryClient();
  const toast = useToast();
  const openGame = useOpenGame();
  const onError = useLateError("Couldn't add the game");
  return useMutation({
    mutationFn: async ({ game, cover }: { game: NewGame; cover?: File | null }) => {
      const entry = await read(api.library.$post({ json: game }));
      if (!cover) return { entry };
      try {
        return { entry: await uploadArt(entry.id, "cover", cover) };
      } catch (err) {
        return { entry, coverError: errorMessage(err) };
      }
    },
    onSuccess: ({ entry, coverError }) => {
      qc.setQueryData(keys.entry(entry.id), entry);
      void invalidateOwned(qc);
      toast({
        text: coverError ? `Added ${entry.game.title}, but not its cover: ${coverError}` : `Added ${entry.game.title}`,
        action: { label: "View", onClick: () => openGame(entry.id) },
      });
    },
    onError,
  });
}

/** Why the game wasn't added. For a possible duplicate: open that one, or add it anyway. */
export function AddError({ error, onForce, onDone }: { error: Error | null; onForce: () => void; onDone: () => void }) {
  const openGame = useOpenGame();
  if (!error) return null;
  const { duplicate, exact } = error instanceof ApiError ? error.body : {};
  if (!duplicate)
    return (
      <Banner tone="warn" title="Couldn't add the game">
        {error.message}
      </Banner>
    );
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
        {!exact && (
          <Button size="sm" onClick={onForce}>
            Add anyway
          </Button>
        )}
      </span>
    </Banner>
  );
}
