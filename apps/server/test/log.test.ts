import { describe, expect, it } from "vitest";
import { parseLogLevel } from "../src/log.ts";

describe("parseLogLevel", () => {
  it("reads pino levels, any case", () => {
    expect(parseLogLevel("debug")).toBe("debug");
    expect(parseLogLevel(" WARN ")).toBe("warn");
    expect(parseLogLevel("silent")).toBe("silent");
  });
  it("defaults to info", () => {
    expect(parseLogLevel(undefined)).toBe("info");
    expect(parseLogLevel("loud")).toBe("info");
    expect(parseLogLevel("toString")).toBe("info");
  });
});
