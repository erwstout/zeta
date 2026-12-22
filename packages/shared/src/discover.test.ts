import { describe, expect, it } from "vitest";
import { entryKey, igdbKey, parsePickKey, pickKeySchema } from "./discover.ts";

describe("pick keys", () => {
  it("round-trip through their parts", () => {
    expect(parsePickKey(igdbKey(42))).toEqual({ kind: "igdb", id: 42 });
    expect(parsePickKey(entryKey(7))).toEqual({ kind: "entry", id: 7 });
  });

  it("refuse anything else", () => {
    expect(pickKeySchema.safeParse("igdb:42").success).toBe(true);
    for (const bad of ["igdb:0", "igdb:1.5", "game:1", "entry:", 5, null]) expect(pickKeySchema.safeParse(bad).success).toBe(false);
  });
});
