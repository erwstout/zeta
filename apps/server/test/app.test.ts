import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { healthSchema } from "@zeta/shared";
import { testApp, testDatabase } from "./helpers.ts";

describe("api", () => {
  it("reports health", async () => {
    const { app } = await testApp();
    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    const body = healthSchema.parse(await res.json());
    expect(body).toMatchObject({ status: "ok", db: "ok" });
  });

  it("reports 503 when the database is gone", async () => {
    const database = await testDatabase();
    database.close();
    const res = await (await testApp({ database })).app.request("/api/health");
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: "error", db: "error" });
  });

  it("returns JSON 404s for unknown API routes", async () => {
    const res = await (await testApp()).app.request("/api/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Not found" });
  });

  it("sets a strict content security policy", async () => {
    const res = await (await testApp()).app.request("/api/health");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
  });

  it("leaves HSTS to a reverse proxy: it would cover every port and subdomain of the host", async () => {
    const res = await (await testApp()).app.request("/api/health");
    expect(res.headers.get("strict-transport-security")).toBeNull();
  });

  it("compresses JSON when the browser takes it", async () => {
    const { app } = await testApp();
    const headers = { "Accept-Encoding": "gzip, deflate, br" };
    const res = await app.request("/api/settings", { headers });
    expect(res.headers.get("content-encoding")).toBe("gzip");
    expect(res.headers.get("vary")).toMatch(/accept-encoding/i);
    const text = await new Response(res.body?.pipeThrough(new DecompressionStream("gzip"))).text();
    expect(JSON.parse(text)).toMatchObject({ libraryView: "grid" });
    expect((await app.request("/api/settings")).headers.get("content-encoding")).toBeNull();
  });

  it("answers malformed JSON as JSON", async () => {
    const { app } = await testApp();
    const res = await app.request("/api/library", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{nope" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.stringMatching(/JSON/) });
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
    const { app } = await testApp({ webDir });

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
    const { app } = await testApp({ webDir });
    // The page asks the browser for the phone's model (for Settings' device list); other files don't.
    expect((await app.request("/library")).headers.get("accept-ch")).toBe("Sec-CH-UA-Model");
    expect((await app.request("/")).headers.get("accept-ch")).toBe("Sec-CH-UA-Model");
    expect((await app.request("/assets/app.js")).headers.get("accept-ch")).toBeNull();
    expect((await app.request("/assets/app.js")).headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    for (const path of ["/", "/index.html", "/library/42"]) {
      expect((await app.request(path)).headers.get("cache-control")).toBe("no-cache");
    }
  });

  it("sends the precompressed file the browser accepts, with the same content", async () => {
    const source = "console.log('zeta');".repeat(100);
    const file = join(webDir, "assets", "big.js");
    writeFileSync(file, source);
    writeFileSync(`${file}.br`, brotliCompressSync(source));
    writeFileSync(`${file}.gz`, gzipSync(source));
    const { app } = await testApp({ webDir });
    const get = async (accept?: string) => {
      const res = await app.request("/assets/big.js", { headers: accept ? { "Accept-Encoding": accept } : {} });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toMatch(/javascript/);
      expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect(res.headers.get("vary")).toBe("Accept-Encoding");
      return { encoding: res.headers.get("content-encoding"), body: Buffer.from(await res.arrayBuffer()) };
    };

    const https = await get("gzip, deflate, br, zstd");
    expect(https.encoding).toBe("br");
    expect(brotliDecompressSync(https.body).toString()).toBe(source);

    // Browsers don't offer Brotli over plain HTTP.
    const http = await get("gzip, deflate");
    expect(http.encoding).toBe("gzip");
    expect(gunzipSync(http.body).toString()).toBe(source);

    const plain = await get();
    expect(plain.encoding).toBeNull();
    expect(plain.body.toString()).toBe(source);
  });

  it("404s missing files instead of serving index.html", async () => {
    const { app } = await testApp({ webDir });
    for (const path of ["/assets/old-hash.js", "/favicon.ico"]) {
      expect((await app.request(path)).status).toBe(404);
    }
  });

  it("does not shadow API 404s with index.html", async () => {
    const { app } = await testApp({ webDir });
    const res = await app.request("/api/missing");
    expect(res.status).toBe(404);
  });
});
