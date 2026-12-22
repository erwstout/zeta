import { type LibraryEntry, MAX_NOTES_LENGTH } from "@zeta/shared";
import { Banner, Button, Textarea } from "@zeta/ui";
import { useEffect, useRef, useState } from "react";
import { usePatchEntry } from "../../lib/games.ts";
import { Section } from "../Section.tsx";

/** My notes on a game. They stay in the box until saved or discarded. */
export function Notes({ entry }: { entry: LibraryEntry }) {
  const patch = usePatchEntry(entry.id);
  const [text, setText] = useState(entry.notes ?? "");
  // Follow saved changes from elsewhere unless there are unsaved edits.
  const saved = entry.notes ?? "";
  const lastSaved = useRef(saved);
  useEffect(() => {
    const previous = lastSaved.current;
    lastSaved.current = saved;
    setText((t) => (t === previous ? saved : t));
  }, [saved]);
  const dirty = text !== saved;

  return (
    <Section title="Notes">
      <Textarea aria-label="Notes" value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_NOTES_LENGTH} placeholder="Builds, thoughts, where you left off…" />
      {dirty && (
        <div className="flex gap-2">
          <Button size="sm" variant="primary" disabled={patch.isPending} onClick={() => patch.mutate({ notes: text.trim() ? text : null })}>
            Save notes
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setText(saved);
              // A failed save belongs to the text it was for.
              patch.reset();
            }}
          >
            Discard
          </Button>
        </div>
      )}
      {dirty && patch.isError && <Banner tone="warn" title="Couldn't save your notes">{patch.error.message}</Banner>}
    </Section>
  );
}
