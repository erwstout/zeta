import { expect, it } from "vitest";
import { parseImportStatus } from "./imports.ts";

it("reads the status words trackers use, and nothing else", () => {
  expect(parseImportStatus("On hold")).toBe("paused");
  expect(parseImportStatus("Completed")).toBe("completed");
  expect(parseImportStatus("Played")).toBe("dropped");
  expect(parseImportStatus("Played", "playnite")).toBe("backlog");
  expect(parseImportStatus("")).toBeUndefined();
  expect(parseImportStatus("constructor")).toBeUndefined();
});
