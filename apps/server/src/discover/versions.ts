import { errorMessage } from "../errors.ts";
import { log } from "../log.ts";
import { type GameProvider, LookupsOffError, type VersionLinks } from "../providers/types.ts";

/** Which other versions of my games not to suggest: the original, remasters, ports and expanded versions, but not remakes. */

/** How far up to look for originals: a port of a remaster of a remake is 3 steps from the first game. */
const MAX_STEPS = 3;

/**
 * Other versions of each of these games, by IGDB id: every game it was made
 * from, and the remasters, ports and expanded versions of it and of those.
 * A remake is left out (it is often a new game), unless this game was made from it.
 * Null when IGDB couldn't be asked: versions are an extra, so nothing else fails over them.
 */
export async function otherVersions(provider: GameProvider, ids: number[]): Promise<Map<number, number[]> | null> {
  const links = new Map<number, VersionLinks>();
  /** What each game was made from. */
  const madeFrom = new Map<number, Set<number>>();
  const addParent = (id: number, parent: number) => madeFrom.set(id, (madeFrom.get(id) ?? new Set()).add(parent));

  const asked = new Set<number>();
  let ask = [...new Set(ids)];
  try {
    for (let step = 0; step < MAX_STEPS && ask.length; step++) {
      for (const id of ask) asked.add(id);
      for (const row of await provider.versionLinks(ask)) {
        links.set(row.id, row);
        for (const id of [...row.sameGame, ...row.remakes]) addParent(id, row.id);
        if (row.editionOf != null) addParent(row.id, row.editionOf);
      }
      ask = [...new Set(ask.flatMap((id) => [...(madeFrom.get(id) ?? [])]))].filter((id) => !asked.has(id));
    }
  } catch (err) {
    if (err instanceof LookupsOffError) throw err;
    log.error(`Looking up other versions of games failed: ${errorMessage(err)}`);
    return null;
  }

  return new Map(
    ids.map((id) => {
      // A set grows while it is walked, and never holds a game twice: loops in IGDB's links end.
      const family = new Set([id]);
      for (const member of family) for (const parent of madeFrom.get(member) ?? []) family.add(parent);
      const versions = new Set([...family].flatMap((member) => [member, ...(links.get(member)?.sameGame ?? [])]));
      versions.delete(id);
      return [id, [...versions]];
    }),
  );
}
