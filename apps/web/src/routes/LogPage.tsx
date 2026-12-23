import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type PlaySession, z } from "@zeta/shared";
import { Banner, Button, formatMinutes, NativeSelect } from "@zeta/ui";
import { EmptyState } from "../components/EmptyState.tsx";
import { QueryView } from "../components/QueryView.tsx";
import { SessionList } from "../components/SessionList.tsx";
import { Page } from "../components/Page.tsx";
import { libraryQuery, timelinePagesQuery } from "../lib/api.ts";
import { useAppActions } from "../lib/actions.tsx";
import { formatDate } from "../lib/format.ts";
import { byTitle } from "../lib/games.ts";
import { idParam } from "../lib/search.ts";
import { sessionsMinutes } from "../lib/sessions.ts";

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
  const options = [...(library.data ?? [])].sort(byTitle).map((e) => ({ value: String(e.id), label: e.game.title }));
  const picked = search.game ? String(search.game) : ALL;
  // Still loading, or a game that's gone: the filter is on all the same, so don't let it read "All games".
  if (picked !== ALL && !options.some((o) => o.value === picked)) options.unshift({ value: picked, label: library.isPending ? "Loading…" : "Unknown game" });

  return (
    <Page title="Play log">
      <div className="flex flex-wrap items-center gap-3">
        <NativeSelect
          size="sm"
          aria-label="Filter by game"
          value={picked}
          onValueChange={(v) => {
            void navigate({ to: "/log", search: v === ALL ? {} : { game: Number(v) }, replace: true });
          }}
          options={[{ value: ALL, label: "All games" }, ...options]}
          className="min-w-0 max-w-60 flex-1 basis-28"
        />
        <Button variant="primary" icon="play" className="ml-auto" onClick={() => actions.logSession({ entryId: search.game })}>
          Log session
        </Button>
      </div>

      <QueryView query={sessions} failed="Couldn't load the play log">
        {({ pages }) => {
          const days = byDay(pages.flat());
          if (!days.length) {
            return (
              <EmptyState icon="clock" title="No sessions yet">
                Log a session after you play to build your history.
              </EmptyState>
            );
          }
          return (
            <>
              {days.map(([day, items], i) => (
                <section key={day} aria-label={formatDate(day)} className="flex flex-col gap-2">
                  <h2 className="flex justify-between text-label font-bold uppercase text-muted">
                    <span>{formatDate(day)}</span>
                    {/* The last loaded day may go on in the next page: no total until it's all here. */}
                    {!(sessions.hasNextPage && i === days.length - 1) && <span>{formatMinutes(sessionsMinutes(items))}</span>}
                  </h2>
                  <SessionList sessions={items} />
                </section>
              ))}
              {sessions.isFetchNextPageError && (
                <Banner tone="warn" title="Couldn't load more">
                  {sessions.error.message}
                </Banner>
              )}
              {sessions.hasNextPage && (
                <Button className="self-center" disabled={sessions.isFetchingNextPage} onClick={() => sessions.fetchNextPage()}>
                  {sessions.isFetchingNextPage ? "Loading…" : "Show more"}
                </Button>
              )}
            </>
          );
        }}
      </QueryView>
    </Page>
  );
}

function byDay(list: PlaySession[]): [string, PlaySession[]][] {
  const days = new Map<string, PlaySession[]>();
  // A session added since the first page moves the rest down one: the last one shown comes again on the next page.
  for (const s of new Map(list.map((x) => [x.id, x])).values()) days.set(s.playedOn, [...(days.get(s.playedOn) ?? []), s]);
  return [...days];
}
