import { describe, expect, it } from "vitest";
import { gameStatusSchema, ratingSchema } from "./game.ts";

describe("game schemas", () => {
  it("accepts known statuses only", () => {
    expect(gameStatusSchema.parse("backlog")).toBe("backlog");
    expect(gameStatusSchema.safeParse("beaten").success).toBe(false);
  });

  it("keeps ratings to half stars between 1 and 10", () => {
    expect(ratingSchema.safeParse(7).success).toBe(true);
    expect(ratingSchema.safeParse(0).success).toBe(false);
    expect(ratingSchema.safeParse(11).success).toBe(false);
    expect(ratingSchema.safeParse(3.5).success).toBe(false);
  });
});
