import { existsSync } from "node:fs";
import { relative } from "node:path";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { serveStatic } from "@hono/node-server/serve-static";
import { sql } from "drizzle-orm";
import type { Health } from "@zeta/shared";
import type { Database } from "./db/client.ts";
import { version } from "./version.ts";

export interface AppOptions {
  database: Database;
  /** Built web app folder. Skipped when missing. */
  webDir?: string;
}

export function createApp({ database, webDir }: AppOptions) {
  const api = new Hono()
    .get("/health", async (c) => {
      let db: Health["db"] = "ok";
      try {
        await database.db.get(sql`select 1`);
      } catch {
        db = "error";
      }
      const body: Health = { status: db === "ok" ? "ok" : "error", version, db };
      return c.json(body, db === "ok" ? 200 : 503);
    })
    // Catch-all so unknown API paths get a JSON 404, never the web app.
    .all("*", (c) => c.json({ error: "Not found" }, 404));

  const app = new Hono();
  app.use(
    secureHeaders({
      // No third-party scripts, fonts or images: everything is served from here.
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
      },
    }),
  );
  app.route("/api", api);

  if (webDir && existsSync(webDir)) {
    // serveStatic resolves root from the working directory.
    const root = relative(process.cwd(), webDir) || ".";
    app.use("*", serveStatic({ root }));
    // SPA fallback: unknown non-API paths get index.html so client routing works.
    app.get("*", serveStatic({ root, path: "index.html" }));
  }

  return app;
}

export type ApiType = ReturnType<typeof createApp>;
