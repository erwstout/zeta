import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { drizzle, type SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { migrate } from "drizzle-orm/sqlite-proxy/migrator";
import * as schema from "./schema.ts";

export type Db = SqliteRemoteDatabase<typeof schema>;

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** The transaction (or savepoint) the current async context runs in. */
interface OpenTransaction {
  /** The lock's owner. */
  id: symbol;
  tx?: Transaction;
  /** Settles when the last nested transaction has ended: SQLite's savepoints are a stack, so siblings take turns. */
  nested: Promise<void>;
}

/** The database, or an open transaction: functions that take this work inside or outside one. */
export type Conn = Pick<Db, "select" | "insert" | "update" | "delete">;

export interface Database {
  db: Db;
  sqlite: DatabaseSync;
  close: () => void;
}

type Method = "run" | "all" | "values" | "get";

const STATEMENT_CACHE_SIZE = 200;

/**
 * Opens the SQLite file with Node's built-in driver (no native build) and
 * wraps it with Drizzle's proxy driver. Pass ":memory:" for tests.
 *
 * There is one connection, so `db.transaction()` holds a lock: while it is
 * open, queries from outside it wait until it ends instead of running inside it.
 * So inside a transaction, never await a promise whose query started outside
 * it (e.g. a shared or cached lookup): that query waits for the lock and the
 * transaction waits for the query, a deadlock. Start such queries inside.
 *
 * `db.transaction()` inside a transaction joins it as a savepoint, so functions
 * that open their own can be combined into one bigger all-or-nothing step.
 * Nested ones started together run one after another. Don't write with the
 * outer transaction while one runs: undoing it would undo that write too.
 */
export function openDatabase(file: string): Database {
  if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });

  const sqlite = new DatabaseSync(file);
  sqlite.exec("PRAGMA journal_mode = WAL;");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec("PRAGMA busy_timeout = 5000;");

  // Small LRU of prepared statements (Map keeps insertion order).
  const statements = new Map<string, StatementSync>();
  const prepare = (query: string) => {
    let stmt = statements.get(query);
    if (stmt) {
      statements.delete(query);
    } else {
      stmt = sqlite.prepare(query);
      if (statements.size >= STATEMENT_CACHE_SIZE) {
        const oldest = statements.keys().next().value;
        if (oldest !== undefined) statements.delete(oldest);
      }
    }
    statements.set(query, stmt);
    return stmt;
  };

  const run = (query: string, params: unknown[], method: Method) => {
    const stmt = prepare(query);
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

  // Transaction lock. The owner's queries (tracked through async context) go
  // straight through; everyone else waits for the transaction to finish.
  const context = new AsyncLocalStorage<OpenTransaction>();
  const isOwner = () => owner !== null && context.getStore()?.id === owner;
  let owner: symbol | null = null;
  let released: Promise<void> = Promise.resolve();
  const waitTurn = async () => {
    while (owner && !isOwner()) await released;
  };
  const withLock = async <T>(fn: (id: symbol) => Promise<T>): Promise<T> => {
    // Inline wait, so taking the lock happens in the same tick as the check.
    while (owner) await released;
    const me = Symbol("transaction");
    let release!: () => void;
    released = new Promise((resolve) => {
      release = resolve;
    });
    owner = me;
    try {
      return await context.run({ id: me, nested: Promise.resolve() }, () => fn(me));
    } finally {
      owner = null;
      release();
    }
  };

  const db = drizzle(
    async (query, params, method) => {
      await waitTurn();
      return run(query, params, method);
    },
    async (batch) => {
      await waitTurn();
      // A savepoint makes the batch atomic, inside or outside a transaction.
      // Everything runs synchronously, so nothing else can interleave.
      sqlite.exec("SAVEPOINT zeta_batch");
      try {
        const results = batch.map((q) => run(q.sql, q.params, q.method));
        sqlite.exec("RELEASE zeta_batch");
        return results;
      } catch (err) {
        sqlite.exec("ROLLBACK TO zeta_batch");
        sqlite.exec("RELEASE zeta_batch");
        throw err;
      }
    },
    { schema },
  );

  const transaction = db.transaction.bind(db);
  /**
   * Starts a transaction and runs `fn` with it in the async context, so a
   * nested db.transaction() finds it. SQLite can roll back by itself (a full
   * disk); Drizzle's own rollback then fails, so `fn`'s error is kept.
   */
  const begin = async <T>(id: symbol, start: Db["transaction"], fn: (tx: Transaction) => Promise<T>, config?: Parameters<Db["transaction"]>[1]) => {
    let failed: { err: unknown } | undefined;
    try {
      return await start(async (tx) => {
        const open: OpenTransaction = { id, tx, nested: Promise.resolve() };
        try {
          return await context.run(open, () => fn(tx));
        } catch (err) {
          failed = { err };
          throw err;
        } finally {
          // Nested ones still queued (Promise.all rejects early) must end first: later they'd run outside any transaction.
          for (let last: Promise<void> | undefined; last !== open.nested; ) {
            last = open.nested;
            await last;
          }
        }
      }, config);
    } catch (err) {
      throw failed ? failed.err : err;
    }
  };
  db.transaction = (fn, config) => {
    const open = isOwner() ? context.getStore() : undefined;
    if (!open?.tx) return withLock((id) => begin(id, transaction, fn, config));
    const { id, tx } = open;
    const result = open.nested.then(() => begin(id, (inner) => tx.transaction(inner), fn));
    open.nested = result.then(
      () => {},
      () => {},
    );
    return result;
  };

  return {
    db,
    sqlite,
    close: () => {
      statements.clear();
      sqlite.close();
    },
  };
}

/**
 * Applies pending migrations in one transaction.
 *
 * Foreign keys are switched off first: drizzle-kit rebuilds SQLite tables
 * (create new, copy, drop old, rename), and with foreign keys on, the drop
 * would cascade and delete child rows. `PRAGMA foreign_keys` is ignored
 * inside a transaction, so it must be set before BEGIN. Before committing,
 * `foreign_key_check` makes sure the migrated data is still consistent.
 *
 * `beforeUpgrade` runs first when an existing database is about to change (not
 * for a new one, or when nothing is pending), with the number of migrations it
 * already has. If it fails, nothing is migrated.
 */
export async function runMigrations(database: Database, migrationsFolder: string, beforeUpgrade?: (applied: number) => Promise<void>): Promise<void> {
  const { sqlite } = database;
  await migrate(
    database.db,
    async (queries) => {
      if (queries.length === 0) return;
      const applied = Number(sqlite.prepare("SELECT count(*) AS n FROM __drizzle_migrations").get()?.n);
      if (applied > 0) await beforeUpgrade?.(applied);
      sqlite.exec("PRAGMA foreign_keys = OFF");
      try {
        sqlite.exec("BEGIN");
        try {
          for (const q of queries) sqlite.exec(q);
          const broken = sqlite.prepare("PRAGMA foreign_key_check").all();
          if (broken.length > 0) {
            throw new Error(`Migration left ${broken.length} broken foreign key(s): ${JSON.stringify(broken.slice(0, 5))}`);
          }
          sqlite.exec("COMMIT");
        } catch (err) {
          // SQLite may have rolled back already (e.g. a failed COMMIT); a
          // second ROLLBACK would throw and hide the real error.
          if (sqlite.isTransaction) sqlite.exec("ROLLBACK");
          throw err;
        }
      } finally {
        sqlite.exec("PRAGMA foreign_keys = ON");
      }
    },
    { migrationsFolder },
  );
}

/** Whether a newer ZETA upgraded this database: its last migration is one this version doesn't have. Run after runMigrations. */
export function fromNewerVersion({ sqlite }: Database, migrationsFolder: string): boolean {
  const applied = Number(sqlite.prepare("SELECT max(created_at) AS at FROM __drizzle_migrations").get()?.at);
  return applied > Math.max(...readMigrationFiles({ migrationsFolder }).map((m) => m.folderMillis));
}
