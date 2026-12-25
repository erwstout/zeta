import type { GameSearchResult } from "@zeta/shared";
import { GameRow, Select } from "@zeta/ui";
import { useState } from "react";
import { igdbArtSeed } from "../../lib/games.ts";
import { Field } from "../Field.tsx";
import { useOwnedPlatforms } from "../Owned.tsx";
import { AddButtons, EarlierHoursField, StatusFields, StoreField, useAddDetails } from "./details.tsx";
import { AddError, useAddGame } from "./useAddGame.tsx";

/** Add a game found on IGDB: only my own details are left to fill in. */
export function ConfirmStep({ hit, onBack, onDone }: { hit: GameSearchResult; onBack: () => void; onDone: () => void }) {
  const owned = useOwnedPlatforms();
  const details = useAddDetails();
  // Platforms I own first; preselect when only one fits.
  const mine = hit.platforms.filter((p) => owned.includes(p));
  const platforms = [...mine, ...hit.platforms.filter((p) => !owned.includes(p))];
  const only = hit.platforms.length === 1 ? hit.platforms : mine;
  const [platform, setPlatform] = useState(only.length === 1 ? only[0] : undefined);
  const add = useAddGame();
  const submit = (force = false) => {
    if (details.valid) add.mutate({ game: { source: "igdb", igdbId: hit.igdbId, platform, ...details.fields, force } }, { onSuccess: onDone });
  };

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <GameRow
        variant="picker"
        game={{ id: String(hit.igdbId), title: hit.title, status: details.status, coverUrl: hit.coverUrl, artSeed: igdbArtSeed(hit.igdbId) }}
        subtitle={hit.releaseYear ?? undefined}
      />
      <StatusFields details={details} />
      {platforms.length > 0 && (
        <Field label="Platform" group>
          <Select
            aria-label="Platform"
            placeholder="Pick a platform"
            value={platform}
            onValueChange={setPlatform}
            options={platforms.map((p) => ({ value: p, label: p }))}
          />
        </Field>
      )}
      <StoreField details={details} />
      <EarlierHoursField details={details} />
      <AddError error={add.error} onForce={() => submit(true)} onDone={onDone} />
      <AddButtons onBack={onBack} adding={add.isPending} disabled={!details.valid} />
    </form>
  );
}
