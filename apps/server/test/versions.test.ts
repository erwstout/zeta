import { describe, expect, it } from "vitest";
import { otherVersions } from "../src/discover/versions.ts";
import type { GameProvider, VersionLinks } from "../src/providers/types.ts";

const link = (id: number, over: Partial<VersionLinks> = {}): VersionLinks => ({ id, releaseDate: null, sameGame: [], remakes: [], editionOf: null, ...over });

/** Answers like IGDB: the games asked about, and those that list one of them. */
function provider(all: VersionLinks[]) {
  const versionLinks = async (ids: number[]) => all.filter((g) => [g.id, ...g.sameGame, ...g.remakes].some((id) => ids.includes(id)));
  return { versionLinks } as Partial<GameProvider> as GameProvider;
}

const versionsOf = async (all: VersionLinks[], id: number) => (await otherVersions(provider(all), [id]))?.get(id)?.sort((a, b) => a - b);

describe("other versions of a game", () => {
  // The Last of Us: 1 the original, 2 Remastered, 3 Part I (a remake), 4 a port of Part I, 5 a special edition of Remastered.
  const lastOfUs = [link(1, { sameGame: [2], remakes: [3] }), link(2), link(3, { sameGame: [4] }), link(4), link(5, { editionOf: 2 })];

  it("hides the original of a remaster, but not the remake", async () => {
    expect(await versionsOf(lastOfUs, 2)).toEqual([1]);
  });

  it("hides the remaster of an original, but not the remake", async () => {
    expect(await versionsOf(lastOfUs, 1)).toEqual([2]);
  });

  it("hides everything older than a remake", async () => {
    expect(await versionsOf(lastOfUs, 3)).toEqual([1, 2, 4]);
  });

  it("follows several steps up: a port of a remake, an edition of a remaster", async () => {
    expect(await versionsOf(lastOfUs, 4)).toEqual([1, 2, 3]);
    expect(await versionsOf(lastOfUs, 5)).toEqual([1, 2]);
  });

  it("works both ways along nested links: a port of a remaster of the original", async () => {
    const all = [link(1, { sameGame: [2] }), link(2, { sameGame: [3] }), link(3)];
    expect(await versionsOf(all, 1)).toEqual([2, 3]);
    expect(await versionsOf(all, 3)).toEqual([1, 2]);
  });

  it("doesn't take games for one game because they share a collection", async () => {
    const all = [link(1, { sameGame: [10] }), link(2, { sameGame: [10] }), link(3, { sameGame: [10] }), link(10)];
    expect(await versionsOf(all, 1)).toEqual([10]);
    expect(await versionsOf(all, 10)).toEqual([1, 2, 3]);
  });

  it("doesn't take games for one game because they share a collection of remakes", async () => {
    // 4 is a later remake of 1 alone.
    const all = [
      link(1, { releaseDate: 100, remakes: [10, 4] }),
      link(2, { releaseDate: 110, remakes: [10] }),
      link(3, { releaseDate: 120, remakes: [10] }),
      link(10, { releaseDate: 200 }),
      link(4, { releaseDate: 300 }),
    ];
    expect(await versionsOf(all, 4)).toEqual([1, 10]);
    expect(await versionsOf(all, 10)).toEqual([1, 2, 3]);
  });

  it("hides an older remake and its remaster when I have a newer one, but not the other way around", async () => {
    // 1 the original, 2 the first remake, 3 its remaster (out after the newest remake), 4 the newest remake, 5 one without a date.
    const all = [
      link(1, { releaseDate: 100, remakes: [2, 4, 5] }),
      link(2, { releaseDate: 200, sameGame: [3] }),
      link(3, { releaseDate: 500 }),
      link(4, { releaseDate: 400 }),
      link(5),
    ];
    expect(await versionsOf(all, 4)).toEqual([1, 2, 3]);
    expect(await versionsOf(all, 3)).toEqual([1, 2]);
    expect(await versionsOf(all, 1)).toEqual([]);
  });

  it("ends when links go in a circle, and has nothing for a game without versions", async () => {
    expect(await versionsOf([link(1, { sameGame: [2] }), link(2, { sameGame: [1] })], 1)).toEqual([2]);
    expect(await versionsOf([link(1)], 1)).toEqual([]);
  });
});
