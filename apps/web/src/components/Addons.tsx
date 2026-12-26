import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { GameAddon, LibraryEntry } from "@zeta/shared";
import { Button, GameRow, useToast } from "@zeta/ui";
import { useState } from "react";
import { addonsQuery, api, invalidateOwned, read } from "../lib/api.ts";
import { igdbArtSeed, igdbIdOf } from "../lib/games.ts";
import { useLookupsAvailable } from "../lib/lookups.ts";
import { Rows, Section } from "./Section.tsx";

const kindLabel = { expansion: "Expansion", dlc: "DLC" } as const;
const SHOWN = 5;

/**
 * Expansions and DLC of an IGDB game. Search leaves them out to keep results
 * clean; they live here, tied to the base game, and can be added from here.
 * Only while game lookups are on.
 */
export function Addons({ entry }: { entry: LibraryEntry }) {
  const igdbId = igdbIdOf(entry);
  const available = useLookupsAvailable() && !!igdbId;
  const addons = useQuery({ ...addonsQuery(igdbId ?? 0), enabled: available });
  const [all, setAll] = useState(false);

  if (!available || !addons.data?.length) return null;
  const list = all ? addons.data : addons.data.slice(0, SHOWN);
  return (
    <Section title="Expansions and DLC">
      <Rows as="ul">
        {list.map((a) => (
          <li key={a.igdbId}>
            <AddonRow addon={a} />
          </li>
        ))}
      </Rows>
      {addons.data.length > SHOWN && (
        <Button size="sm" className="self-start" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${addons.data.length}`}
        </Button>
      )}
    </Section>
  );
}

function AddonRow({ addon }: { addon: GameAddon }) {
  const qc = useQueryClient();
  const toast = useToast();
  const add = useMutation({
    // Same title as something in the library is fine here: it's a known add-on.
    mutationFn: () => read(api.library.$post({ json: { source: "igdb", igdbId: addon.igdbId, status: "backlog", force: true } })),
    onSuccess: (entry) => {
      void invalidateOwned(qc);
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
          <Link
            to="/library/$entryId"
            params={{ entryId: String(addon.inLibrary) }}
            className="flex min-h-touch items-center text-small font-semibold text-accent"
          >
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
