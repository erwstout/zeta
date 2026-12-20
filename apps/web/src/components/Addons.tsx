import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { GameAddon, LibraryEntry } from "@zeta/shared";
import { Button, GameRow, SectionHeader, useToast } from "@zeta/ui";
import { useState } from "react";
import { addonsQuery, api, keys, lookupsQuery, read } from "../lib/api.ts";
import { igdbArtSeed } from "../lib/games.ts";

const kindLabel = { expansion: "Expansion", dlc: "DLC" } as const;
const SHOWN = 5;

/**
 * Expansions and DLC of an IGDB game. Search leaves them out to keep results
 * clean; they live here, tied to the base game, and can be added from here.
 */
export function Addons({ entry }: { entry: LibraryEntry }) {
  const igdbId = entry.game.source === "igdb" ? Number(entry.game.sourceId) : null;
  const lookups = useQuery(lookupsQuery());
  const addons = useQuery({ ...addonsQuery(igdbId ?? 0), enabled: !!igdbId && !!lookups.data?.available });
  const [all, setAll] = useState(false);

  if (!igdbId || !addons.data?.length) return null;
  const list = all ? addons.data : addons.data.slice(0, SHOWN);
  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title="Expansions and DLC" />
      <ul className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
        {list.map((a) => (
          <li key={a.igdbId}>
            <AddonRow addon={a} baseId={igdbId} />
          </li>
        ))}
      </ul>
      {addons.data.length > SHOWN && (
        <Button size="sm" className="self-start" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${addons.data.length}`}
        </Button>
      )}
    </section>
  );
}

function AddonRow({ addon, baseId }: { addon: GameAddon; baseId: number }) {
  const qc = useQueryClient();
  const toast = useToast();
  const add = useMutation({
    // Same title as something in the library is fine here: it's a known add-on.
    mutationFn: () => read(api.library.$post({ json: { source: "igdb", igdbId: addon.igdbId, status: "backlog", force: true } })),
    onSuccess: (entry) => {
      void qc.invalidateQueries({ queryKey: keys.addons(baseId) });
      void qc.invalidateQueries({ queryKey: keys.library });
      toast({ text: `Added ${entry.game.title} to your backlog` });
    },
    onError: (err) => toast({ text: `Couldn't add: ${err.message}` }),
  });
  return (
    <GameRow
      variant="picker"
      game={{ id: String(addon.igdbId), title: addon.title, status: "backlog", coverUrl: addon.coverUrl, artSeed: igdbArtSeed(addon.igdbId) }}
      subtitle={[kindLabel[addon.kind], addon.releaseYear].filter(Boolean).join(" · ")}
      trailing={
        addon.inLibrary ? (
          <Link to="/library/$entryId" params={{ entryId: String(addon.inLibrary) }} className="flex min-h-11 items-center text-small font-semibold text-accent">
            In library
          </Link>
        ) : (
          <Button size="sm" icon="plus" disabled={add.isPending} onClick={() => add.mutate()} aria-label={`Add ${addon.title}`}>
            Add
          </Button>
        )
      }
    />
  );
}
