import type { PlaySession } from "@zeta/shared";
import { GameRow } from "@zeta/ui";
import { useAppActions } from "../lib/actions.tsx";
import { formatDate } from "../lib/games.ts";

/** Play log sessions as rows; tap one to edit it. `showDate` adds the day to each row (off when grouped by day). */
export function SessionList({ sessions, showDate = false }: { sessions: PlaySession[]; showDate?: boolean }) {
  const actions = useAppActions();
  return (
    <ul className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
      {sessions.map((s) => (
        <li key={s.id}>
          <GameRow
            variant="session"
            game={{ id: String(s.entryId), title: s.game.title, coverUrl: s.game.coverUrl, status: "playing" }}
            minutes={s.minutes ?? undefined}
            trailing={s.minutes == null ? <span className="text-muted">—</span> : undefined}
            subtitle={[showDate && formatDate(s.playedOn), s.finished && "Finished", s.note].filter(Boolean).join(" · ") || undefined}
            onPress={() => actions.logSession({ session: s })}
          />
        </li>
      ))}
    </ul>
  );
}
