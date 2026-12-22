import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { LibraryEntry } from "@zeta/shared";
import { Button, formatMinutes, Icon } from "@zeta/ui";
import { useAppActions } from "../../lib/actions.tsx";
import { timelineQuery } from "../../lib/api.ts";
import { countedSteamMinutes } from "../../lib/games.ts";
import { formatDate } from "../../lib/format.ts";
import { PartFailed } from "../QueryView.tsx";
import { Section } from "../Section.tsx";

/** Sessions shown on the game page; the rest are on the Log page. */
const RECENT_SESSIONS = 10;

/** A game's latest sessions, and the hours from before ZETA. */
export function PlayLog({ entry, onEarlier }: { entry: LibraryEntry; onEarlier: () => void }) {
  const { id, earlier } = entry;
  // One more than shown, to know whether older sessions exist.
  const sessions = useQuery(timelineQuery({ entryId: id, limit: RECENT_SESSIONS + 1 }));
  const shown = sessions.data?.slice(0, RECENT_SESSIONS);
  const actions = useAppActions();
  const navigate = useNavigate();
  const hasSessions = !!shown?.length;
  const seeAll = () => navigate({ to: "/log", search: { game: id } });
  // Only the latest sessions show: say so before "Before ZETA", so the history doesn't seem to start there.
  const more = (sessions.data?.length ?? 0) > RECENT_SESSIONS;
  return (
    <Section title="Play log" action={hasSessions ? { label: "See all", onClick: seeAll } : undefined}>
      {/* Only when there is nothing older to show: a failed reload keeps the list. */}
      {sessions.isLoadingError ? (
        <PartFailed title="Couldn't load the play log" error={sessions.error} onRetry={() => void sessions.refetch()} />
      ) : hasSessions || earlier ? (
        <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-xl bg-surface px-4">
          {shown?.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                aria-label={`Edit session on ${formatDate(s.playedOn)}`}
                onClick={() => actions.logSession({ session: s })}
                className="flex min-h-14 w-full items-center gap-3 py-2 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{formatDate(s.playedOn)}{s.finished && " · Finished"}</span>
                  {(s.fromSteam || s.note) && (
                    <span className="block truncate text-small text-muted">{[s.fromSteam && "From Steam", s.note].filter(Boolean).join(" · ")}</span>
                  )}
                </span>
                {s.minutes != null && <span className="font-display text-heading font-extrabold tabular-nums">{formatMinutes(s.minutes)}</span>}
              </button>
            </li>
          ))}
          {more && earlier && (
            <li>
              <button type="button" onClick={seeAll} className="flex min-h-11 w-full items-center gap-1 py-2 text-left text-small font-semibold text-muted">
                Older sessions
                <Icon name="chevron-right" size={16} />
              </button>
            </li>
          )}
          {/* Where the history starts: earlier playtime, set apart from real sessions. */}
          {earlier && (
            <li className="-mx-4 border-dashed bg-[repeating-linear-gradient(135deg,transparent_0_8px,var(--color-line)_8px_9px)] px-4">
              <button
                type="button"
                aria-label="Edit earlier playtime"
                onClick={onEarlier}
                className="flex min-h-14 w-full items-center gap-3 py-2 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">Before ZETA</span>
                  <span className="block truncate text-small text-muted">Up to {formatDate(earlier.until)}{entry.startedOn && entry.startedOn <= earlier.until && ` · since ${formatDate(entry.startedOn)}`}</span>
                </span>
                <span className="font-display text-heading font-extrabold tabular-nums text-muted">{formatMinutes(earlier.minutes)}</span>
              </button>
            </li>
          )}
        </ul>
      ) : (
        <p className="rounded-xl bg-surface p-4 text-muted">{sessions.isPending ? "Loading…" : "No sessions logged yet."}</p>
      )}
      {!earlier && entry.status !== "wishlist" && !sessions.isPending && (
        <Button size="sm" variant="ghost" icon="plus" className="self-start" onClick={onEarlier}>
          {/* Steam's hours already hold the time played there. */}
          {countedSteamMinutes(entry) > 0 ? "Played elsewhere?" : "Played before ZETA?"} Add earlier hours
        </Button>
      )}
    </Section>
  );
}
