import type { LibraryEntry } from "@zeta/shared";
import { Fragment } from "react";
import { formatDate } from "../../lib/format.ts";
import { Section } from "../Section.tsx";

type AboutGame = Pick<LibraryEntry["game"], "summary" | "studios" | "releasedOn" | "releaseYear" | "gameModes" | "genres">;

export interface AboutProps {
  game: AboutGame;
  /** Where the game can be played. Left out for my own games: My details has the platforms I have it on. */
  platforms?: string[];
  fromIgdb: boolean;
}

/** What the game is: summary, then who made it, when it came out and how it's played. */
export function About({ game, platforms = [], fromIgdb }: AboutProps) {
  const facts = [
    { label: game.studios.length > 1 ? "Studios" : "Studio", value: game.studios.join(", ") },
    // Only a year when the exact day isn't known.
    { label: "Release date", value: game.releasedOn ? formatDate(game.releasedOn) : game.releaseYear },
    { label: "Platforms", value: platforms.join(", ") },
    { label: "Game modes", value: game.gameModes.join(", ") },
    { label: "Genres", value: game.genres.join(", ") },
  ].filter((f) => f.value);
  if (!game.summary && !facts.length) return null;
  return (
    <Section title="About">
      <div className="flex flex-col gap-4 rounded-xl bg-surface p-4">
        {game.summary && <p className="whitespace-pre-line">{game.summary}</p>}
        {facts.length > 0 && (
          <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2">
            {facts.map((f) => (
              <Fragment key={f.label}>
                <dt className="text-label font-bold uppercase text-muted">{f.label}</dt>
                <dd className="min-w-0 break-words font-semibold">{f.value}</dd>
              </Fragment>
            ))}
          </dl>
        )}
        {fromIgdb && <p className="text-small text-muted">Data from IGDB</p>}
      </div>
    </Section>
  );
}
