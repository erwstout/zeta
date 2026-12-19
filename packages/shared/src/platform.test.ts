import { describe, expect, it } from "vitest";
import { newManualGameSchema } from "./library.ts";
import { normalizePlatform, normalizePlatforms } from "./platform.ts";

describe("platform names", () => {
  it("maps aliases to one name", () => {
    expect(normalizePlatform("PS5")).toBe("PlayStation 5");
    expect(normalizePlatform(" playstation 5 ")).toBe("PlayStation 5");
    expect(normalizePlatform("PC (Microsoft Windows)")).toBe("PC");
    expect(normalizePlatform("switch")).toBe("Nintendo Switch");
    expect(normalizePlatform("Xbox Series X")).toBe("Xbox Series X|S");
  });

  it("keeps unknown names as typed", () => {
    expect(normalizePlatform("  Playdate ")).toBe("Playdate");
  });

  it("dedupes after mapping", () => {
    expect(normalizePlatforms(["PS5", "PlayStation 5", "PC"])).toEqual(["PlayStation 5", "PC"]);
  });

  it("is applied when a game is added", () => {
    expect(newManualGameSchema.parse({ source: "manual", title: "X", platform: "ps4" }).platform).toBe("PlayStation 4");
  });
});
