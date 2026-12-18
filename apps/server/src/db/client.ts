import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { drizzle, type SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";
import { migrate } from "drizzle-orm/sqlite-proxy/migrator";
import * as schema from "./schema.ts";

export type Db = SqliteRemoteDatabase<typeof schema>;

export interface Database {
  db: Db;
  sqlite: DatabaseSync;
  close: () => void;
}

/**
 * Opens the SQLite file with Node's built-in driver (no native build) and
 * wraps it with Drizzle's proxy driver. Pass ":memory:" for tests.
 */
export function openDatabase(file: string): Database {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });

  const sqlite = new DatabaseSync(file);
  sqlite.exec("PRAGMA journal_mode = WAL;");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec("PRAGMA busy_timeout = 5000;");

  const run = (query: string, params: unknown[], method: "run" | "all" | "values" | "get") => {
    const stmt = sqlite.prepare(query);
    const args = params as Parameters<typeof stmt.run>;
    if (method === "run") {
      stmt.run(...args);
      return { rows: [] };
    }
    // Drizzle's proxy driver maps columns by position, so return arrays.
    stmt.setReturnArrays(true);
    if (method === "get") {
      // No row must stay undefined: Drizzle treats any array as the row.
      return { rows: stmt.get(...args) as unknown as unknown[] };
    }
    return { rows: stmt.all(...args) as unknown[] };
  };

  const db = drizzle(
    async (query, params, method) => run(query, params, method),
    async (batch) => batch.map((q) => run(q.sql, q.params, q.method)),
    { schema },
  );

  return { db, sqlite, close: () => sqlite.close() };
}

/** Applies pending migrations from the given folder, each in a transaction. */
export async function runMigrations(database: Database, migrationsFolder: string): Promise<void> {
  await migrate(
    database.db,
    async (queries) => {
      database.sqlite.exec("BEGIN");
      try {
        for (const q of queries) database.sqlite.exec(q);
        database.sqlite.exec("COMMIT");
      } catch (err) {
        database.sqlite.exec("ROLLBACK");
        throw err;
      }
    },
    { migrationsFolder },
  );
}
