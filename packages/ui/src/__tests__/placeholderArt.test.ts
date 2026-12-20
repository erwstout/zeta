import { describe, expect, it } from "vitest";
import { placeholderArt, placeholderPatternFor, placeholderPatternNames, placeholderPatterns } from "../lib/placeholderArt";

describe("placeholderArt", () => {
  it("picks the same scene for the same title every time", () => {
    expect(placeholderPatternFor("Hollow Tide")).toBe(placeholderPatternFor("Hollow Tide"));
    expect(placeholderArt("Hollow Tide")).toBe(placeholderPatterns[placeholderPatternFor("Hollow Tide")]);
  });

  it("spreads titles across the scenes", () => {
    const seen = new Set(Array.from({ length: 400 }, (_, i) => placeholderPatternFor(`Game ${i}`)));
    expect(seen.size).toBe(placeholderPatternNames.length);
  });

  it("handles an empty title", () => {
    expect(placeholderPatternNames).toContain(placeholderPatternFor(""));
  });
});
