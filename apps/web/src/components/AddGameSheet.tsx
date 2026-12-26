import { useQuery } from "@tanstack/react-query";
import type { GameSearchResult } from "@zeta/shared";
import { Sheet } from "@zeta/ui";
import { useState } from "react";
import { lookupsQuery } from "../lib/api.ts";
import { ConfirmStep } from "./addGame/ConfirmStep.tsx";
import { ManualStep } from "./addGame/ManualStep.tsx";
import { SearchStep } from "./addGame/SearchStep.tsx";
import { Loading } from "./QueryView.tsx";

type Step = { kind: "search" } | { kind: "manual" } | { kind: "confirm"; hit: GameSearchResult };

const start: Step = { kind: "search" };

/**
 * Add a game: search IGDB (through the server) when lookups are on, or add
 * by hand with an optional cover. Manual add always works, even offline.
 */
export function AddGameSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const lookups = useQuery({ ...lookupsQuery(), enabled: open });
  const [step, setStep] = useState<Step>(start);
  // Kept here, so Back from a result finds the search as it was.
  const [q, setQ] = useState("");
  const setOpen = (next: boolean) => {
    // Start over next time.
    if (!next) {
      setStep(start);
      setQ("");
    }
    onOpenChange(next);
  };
  const close = () => setOpen(false);

  const available = lookups.data?.available ?? false;
  // No search, and no adding what it found, unless lookups are known to be on: straight to adding by hand.
  // From the data: a failed recheck keeps the last answer, but not isSuccess.
  // Set, not just shown: when lookups come on later, the form and what I typed stay, with a way back to search.
  if (open && !lookups.isPending && !available && step.kind !== "manual") setStep({ kind: "manual" });
  const note = !lookups.data
    ? "Couldn't check whether game lookups are on, so search is unavailable."
    : lookups.data.configured
      ? "Game lookups are off, so search is unavailable."
      : "Add an IGDB key in Settings to search for games.";

  return (
    <Sheet open={open} onOpenChange={setOpen} title={step.kind === "manual" && !lookups.isPending ? "Add game by hand" : "Add game"}>
      {lookups.isPending ? (
        <Loading />
      ) : step.kind === "search" ? (
        <SearchStep
          q={q}
          onQueryChange={setQ}
          onPick={(hit) => setStep({ kind: "confirm", hit })}
          onManual={() => setStep({ kind: "manual" })}
          onClose={close}
        />
      ) : step.kind === "confirm" ? (
        <ConfirmStep hit={step.hit} onBack={() => setStep(start)} onDone={close} />
      ) : (
        <ManualStep startTitle={q.trim()} onBack={available ? () => setStep(start) : undefined} note={!available ? note : undefined} onDone={close} />
      )}
    </Sheet>
  );
}
