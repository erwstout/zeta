import { describe, expect, it } from "vitest";
import { canonicalTimeZone } from "./timeZone.ts";

describe("canonicalTimeZone", () => {
  it("fixes the spelling of a known zone", () => {
    expect(canonicalTimeZone("america/new_york")).toBe("America/New_York");
    expect(canonicalTimeZone("UTC")).toBe("UTC");
  });

  it("refuses unknown names and fixed offsets", () => {
    for (const bad of ["Mars/Olympus", "+05:00", "-0500", "", undefined]) expect(canonicalTimeZone(bad)).toBeNull();
  });
});
