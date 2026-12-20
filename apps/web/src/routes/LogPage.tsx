import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type PlaySession, z } from "@zeta/shared";
import { idParam } from "../lib/search.ts";
import { Banner, Button, formatMinutes, GameRow, Select } from "@zeta/ui";
import { EmptyState } from "../components/EmptyState.tsx";
import { Page } from "../components/Page.tsx";
import { libraryQuery, timelinePagesQuery } from "../lib/api.ts";
import { useAppActions } from "../lib/actions.tsx";
import { formatDate } from "../lib/games.ts";

const logSearchSchema = z.object({
  /** Library entry id to filter by. */
  game: idParam,
});
export type LogSearch = z.infer<typeof logSearchSchema>;

export const validateLogSearch = (search: Record<string, unknown>): LogSearch => logSearchSchema.parse(search);

const PAGE = 50;
const ALL = "all";

/** The play log: every session, newest first, grouped by day. Filter by game; tap to edit or delete. */
export function LogPage({ search }: { search: LogSearch }) {
  const navigate = useNavigate();
  const actions = useAppActions();
  const library = useQuery(libraryQuery());
  const sessions = useInfiniteQuery(timelinePagesQuery({ entryId: search.game }, PAGE));
  const list = sessions.data?.pages.flat() ?? [];
  const games = [...(library.data ?? [])].sort((a, b) => a.game.title.localeCompare(b.game.title));

  return (
    <Page title="Play log">
      <div className="flex flex-wrap items-center gap-3">
        <Select
          size="sm"
          aria-label="Filter by game"
          value={search.game ? String(search.game) : ALL}
          onValueChange={(v) => {
            void navigate({ to: "/log", search: v === ALL ? {} : { game: Number(v) }, replace: true });
          }}
          options={[{ value: ALL, label: "All games" }, ...games.map((e) => ({ value: String(e.id), label: e.game.title }))]}
        />
        <Button variant="primary" icon="play" className="ml-auto" onClick={() => actions.logSession({ entryId: search.game })}>
          Log session
        </Button>
      </div>

      {sessions.isPending ? (
        <p className="text-muted">Loading…</p>
      ) : sessions.isError ? (
        <Banner tone="warn" title="Couldn't load the play log">
          {sessions.error.message}
        </Banner>
      ) : list.length === 0 ? (
        <EmptyState icon="clock" title="No sessions yet">
          Log a session after you play to build your history.
        </EmptyState>
      ) : (
        <>
          {byDay(list).map(([day, items], i, days) => (
            <section key={day} aria-label={formatDate(day)} className="flex flex-col gap-2">
              <h2 className="flex justify-between text-label font-bold uppercase text-muted">
                <span>{formatDate(day)}</span>
                {/* The last loaded day may go on in the next page: no total until it's all here. */}
                {!(sessions.hasNextPage && i === days.length - 1) && (
                  <span>{formatMinutes(items.reduce((sum, s) => sum + (s.minutes ?? 0), 0))}</span>
                )}
              </h2>
              <ul className="flex flex-col divide-y divide-line rounded-xl bg-surface px-4">
                {items.map((s) => (
                  <li key={s.id}>
                    <GameRow
                      variant="session"
                      game={{ id: String(s.entryId), title: s.game.title, coverUrl: s.game.coverUrl, status: "playing" }}
                      minutes={s.minutes ?? undefined}
                      trailing={s.minutes == null ? <span className="text-muted">—</span> : undefined}
                      subtitle={[s.finished && "Finished", s.note].filter(Boolean).join(" · ") || undefined}
                      onPress={() => actions.logSession({ session: s })}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {sessions.hasNextPage && (
            <Button className="self-center" disabled={sessions.isFetchingNextPage} onClick={() => sessions.fetchNextPage()}>
              {sessions.isFetchingNextPage ? "Loading…" : "Show more"}
            </Button>
          )}
        </>
      )}
    </Page>
  );
}

function byDay(list: PlaySession[]): [string, PlaySession[]][] {
  const days = new Map<string, PlaySession[]>();
  for (const s of list) days.set(s.playedOn, [...(days.get(s.playedOn) ?? []), s]);
  return [...days];
}
