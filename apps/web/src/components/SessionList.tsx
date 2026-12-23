import type { PlaySession } from "@zeta/shared";
import { GameRow } from "@zeta/ui";
import { useAppActions } from "../lib/actions.tsx";
import { formatDate } from "../lib/format.ts";
import { Rows } from "./Section.tsx";

/** Play log sessions as rows; tap one to edit it. `showDate` adds the day to each row (off when grouped by day). */
export function SessionList({ sessions, showDate = false }: { sessions: PlaySession[]; showDate?: boolean }) {
  const actions = useAppActions();
  return (
    <Rows as="ul">
      {sessions.map((s) => (
        <li key={s.id}>
          <GameRow
            variant="session"
            game={{ id: String(s.entryId), title: s.game.title, coverUrl: s.game.coverUrl, status: "playing" }}
            minutes={s.minutes ?? undefined}
            trailing={s.minutes == null ? <span className="text-muted">—</span> : undefined}
            subtitle={
              [showDate && formatDate(s.playedOn), s.fromSteam && "From Steam", s.finished && "Finished", s.note].filter(Boolean).join(" · ") || undefined
            }
            onPress={() => actions.logSession({ session: s })}
          />
        </li>
      ))}
    </Rows>
  );
}
