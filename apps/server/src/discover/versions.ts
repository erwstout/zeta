import { errorMessage } from "../errors.ts";
import { log } from "../log.ts";
import { type GameProvider, LookupsOffError, type VersionLinks } from "../providers/types.ts";

/** Which other versions of my games not to suggest: originals, remasters, ports and expanded versions, but not newer remakes. */

/** How many links away from a game to look: a port of a remaster of a remake is 3 from the first game, and one more finds that game's other remakes. */
const MAX_STEPS = 4;

/**
 * Other versions of each of these games, by IGDB id. Remasters, ports, expanded
 * versions and editions count as the same game, whichever of them I have. A
 * remake is a game of its own: it hides what it was made from, and older
 * remakes of that, but a newer remake is never hidden.
 * Null when IGDB couldn't be asked: versions are an extra, so nothing else fails over them.
 */
export async function otherVersions(provider: GameProvider, ids: number[]): Promise<Map<number, number[]> | null> {
  if (!ids.length) return new Map();
  const links = new Map<number, VersionLinks>();
  const asked = new Set<number>();
  let ask = new Set(ids);
  try {
    for (let step = 0; step < MAX_STEPS && ask.size; step++) {
      for (const id of ask) asked.add(id);
      const rows = await provider.versionLinks([...ask]);
      for (const row of rows) links.set(row.id, row);
      const linked = rows.flatMap((row) => [row.id, ...row.sameGame, ...row.remakes, ...(row.editionOf != null ? [row.editionOf] : [])]);
      ask = new Set(linked.filter((id) => !asked.has(id)));
    }
  } catch (err) {
    if (err instanceof LookupsOffError) throw err;
    log.error(`Looking up other versions of games failed: ${errorMessage(err)}`);
    return null;
  }

  /** What each version is a version of, and the versions each game lists. */
  const versionOf = new Map<number, Set<number>>();
  const versionsIn = new Map<number, Set<number>>();
  /** What each remake was made from. */
  const madeFrom = new Map<number, Set<number>>();
  const add = (to: Map<number, Set<number>>, from: number, id: number) => to.set(from, (to.get(from) ?? new Set()).add(id));
  for (const row of links.values()) {
    for (const id of row.sameGame) {
      add(versionOf, id, row.id);
      add(versionsIn, row.id, id);
    }
    if (row.editionOf != null) {
      add(versionOf, row.id, row.editionOf);
      add(versionsIn, row.editionOf, row.id);
    }
    for (const id of row.remakes) add(madeFrom, id, row.id);
  }

  /**
   * Every version of the same game as this one, itself included. First up, to
   * what it is a version of, then down from all of those, and never up again:
   * a collection listed by three games mustn't make them one game.
   * A set grows while it is walked and never repeats, so loops end.
   */
  const versionsOf = (id: number) => {
    const out = new Set([id]);
    for (const member of out) for (const original of versionOf.get(member) ?? []) out.add(original);
    for (const member of out) for (const version of versionsIn.get(member) ?? []) out.add(version);
    return out;
  };
  /** When a game first came out, in any version. Unknown counts as newest. */
  const firstOut = (versions: Set<number>) => Math.min(...[...versions].map((id) => links.get(id)?.releaseDate ?? Number.POSITIVE_INFINITY));

  return new Map(
    ids.map((id) => {
      const mine = versionsOf(id);
      const myDate = firstOut(mine);
      // Up first: all that this game is a version of, or was made from.
      const hide = new Set([id]);
      for (const member of hide) for (const from of [versionOf, madeFrom]) for (const original of from.get(member) ?? []) hide.add(original);
      // Then down from those, and never up again, for the same reason as in versionsOf.
      for (const member of hide) {
        for (const version of versionsIn.get(member) ?? []) hide.add(version);
        // Not of my own game: its remakes are all newer.
        if (mine.has(member)) continue;
        for (const remake of links.get(member)?.remakes ?? []) if (firstOut(versionsOf(remake)) < myDate) hide.add(remake);
      }
      hide.delete(id);
      return [id, [...hide]];
    }),
  );
}
