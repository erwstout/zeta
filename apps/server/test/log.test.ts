import { describe, expect, it } from "vitest";
import { parseLogLevel } from "../src/log.ts";

describe("parseLogLevel", () => {
  it("reads known levels, any case", () => {
    expect(parseLogLevel("debug")).toBe("debug");
    expect(parseLogLevel(" WARN ")).toBe("warn");
  });
  it("defaults to info", () => {
    expect(parseLogLevel(undefined)).toBe("info");
    expect(parseLogLevel("loud")).toBe("info");
  });
});
