import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { healthSchema } from "@zeta/shared";
import { createApp } from "../src/app.ts";
import { testDatabase } from "./helpers.ts";

describe("api", () => {
  it("reports health", async () => {
    const app = createApp({ database: await testDatabase() });
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    const body = healthSchema.parse(await res.json());
    expect(body).toMatchObject({ status: "ok", db: "ok" });
  });

  it("reports 503 when the database is gone", async () => {
    const database = await testDatabase();
    database.close();
    const res = await createApp({ database }).request("/api/health");
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: "error", db: "error" });
  });

  it("returns JSON 404s for unknown API routes", async () => {
    const res = await createApp({ database: await testDatabase() }).request("/api/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });

  it("sets a strict content security policy", async () => {
    const res = await createApp({ database: await testDatabase() }).request("/api/health");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
  });
});

describe("web app", () => {
  let webDir: string;
  beforeAll(() => {
    webDir = mkdtempSync(join(tmpdir(), "zeta-web-"));
    writeFileSync(join(webDir, "index.html"), "<!doctype html><title>ZETA</title>");
    mkdirSync(join(webDir, "assets"));
    writeFileSync(join(webDir, "assets", "app.js"), "console.log('zeta')");
  });
  afterAll(() => rmSync(webDir, { recursive: true, force: true }));

  it("serves built files and falls back to index.html for app routes", async () => {
    const app = createApp({ database: await testDatabase(), webDir });

    const asset = await app.request("/assets/app.js");
    expect(asset.status).toBe(200);
    expect(await asset.text()).toContain("zeta");

    for (const path of ["/", "/library/42", "/game/foo.2"]) {
      const res = await app.request(path);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain("<title>ZETA</title>");
    }
  });

  it("caches hashed assets forever and makes the app shell revalidate", async () => {
    const app = createApp({ database: await testDatabase(), webDir });
    expect((await app.request("/assets/app.js")).headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    for (const path of ["/", "/index.html", "/library/42"]) {
      expect((await app.request(path)).headers.get("cache-control")).toBe("no-cache");
    }
  });

  it("404s missing files instead of serving index.html", async () => {
    const app = createApp({ database: await testDatabase(), webDir });
    for (const path of ["/assets/old-hash.js", "/favicon.ico"]) {
      expect((await app.request(path)).status).toBe(404);
    }
  });

  it("does not shadow API 404s with index.html", async () => {
    const app = createApp({ database: await testDatabase(), webDir });
    const res = await app.request("/api/missing");
    expect(res.status).toBe(404);
  });
});
