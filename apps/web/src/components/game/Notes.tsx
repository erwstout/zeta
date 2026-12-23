import { useQueryClient } from "@tanstack/react-query";
import { type LibraryEntry, MAX_NOTES_LENGTH } from "@zeta/shared";
import { Banner, Button, Textarea } from "@zeta/ui";
import { useEffect, useState } from "react";
import { keys } from "../../lib/api.ts";
import { usePatchEntry } from "../../lib/games.ts";
import { Section } from "../Section.tsx";

/**
 * My notes on a game. What I type stays until saved or discarded, also when I
 * open another page, or have to log in again, before saving.
 */
export function Notes({ entry }: { entry: LibraryEntry }) {
  const qc = useQueryClient();
  const patch = usePatchEntry(entry.id);
  // What I typed, or null while the box just shows the saved notes (which may change elsewhere).
  const saved = entry.notes ?? "";
  const [draft, setDraft] = useState(() => {
    const kept = qc.getQueryData<string>(keys.noteDraft(entry.id));
    return kept === undefined || kept === saved ? null : kept;
  });
  const text = draft ?? saved;
  const dirty = text !== saved;

  // Kept outside this page, which goes away when I leave it.
  useEffect(() => {
    if (dirty) qc.setQueryData(keys.noteDraft(entry.id), text);
    else qc.removeQueries({ queryKey: keys.noteDraft(entry.id) });
  }, [qc, entry.id, dirty, text]);

  const save = () =>
    patch.mutate(
      { notes: text.trim() ? text : null },
      // Typed on while it was saving? Then that stays, unsaved.
      { onSuccess: () => setDraft((d) => (d === text ? null : d)) },
    );

  return (
    <Section title="Notes">
      <Textarea
        aria-label="Notes"
        value={text}
        onChange={(e) => setDraft(e.target.value === saved ? null : e.target.value)}
        maxLength={MAX_NOTES_LENGTH}
        placeholder="Builds, thoughts, where you left off…"
      />
      {dirty && (
        <div className="flex gap-2">
          <Button size="sm" variant="primary" disabled={patch.isPending} onClick={save}>
            Save notes
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setDraft(null);
              // A failed save belongs to the text it was for.
              patch.reset();
            }}
          >
            Discard
          </Button>
        </div>
      )}
      {dirty && patch.isError && (
        <Banner tone="warn" title="Couldn't save your notes">
          {patch.error.message}
        </Banner>
      )}
    </Section>
  );
}
