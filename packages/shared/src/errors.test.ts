import { describe, expect, it } from "vitest";
import { apiErrorBodySchema, errorMessage } from "./errors.ts";

describe("apiErrorBodySchema", () => {
  it("reads a 409 duplicate answer", () => {
    const body = { error: "“Hades” is already in your library", duplicate: { id: 3, game: { title: "Hades" } }, exact: true };
    expect(apiErrorBodySchema.parse(body)).toEqual(body);
  });

  it("drops fields that don't fit, keeping the rest", () => {
    expect(apiErrorBodySchema.parse({ error: 500, duplicate: "x", exact: "yes", extra: 1 })).toEqual({});
    expect(apiErrorBodySchema.parse({ error: "Bad gateway", duplicate: { id: 3 } })).toEqual({ error: "Bad gateway" });
  });

  it("answers {} for a body that isn't an object", () => {
    for (const body of [null, "<html>502</html>", 42, [1, 2]]) expect(apiErrorBodySchema.parse(body)).toEqual({});
  });
});

describe("errorMessage", () => {
  it("reads an Error's message, or stringifies anything else", () => {
    expect(errorMessage(new Error("boom"))).toBe("boom");
    expect(errorMessage("plain")).toBe("plain");
  });
});
