import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CONFIG } from "./config";

// This app's very first version ran on a local SQLite file — later moved to Postgres for the
// multi-recruiter deployment, then back to SQLite here for a simple, fully-local, single-file
// copy (no separate database server to install/run/point at; the whole thing lives in one file
// on disk, "localhost" in the most literal sense there is). DATABASE_URL doubles as a file path
// for that reason — a bare relative/absolute path, not a network connection string.
const dbPath = CONFIG.DATABASE_URL || path.join(CONFIG.PATHS.data, "app.db");
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const sqlite = new DatabaseSync(dbPath);

// WAL mode: readers don't block writers and vice versa — matters here since this app's own
// request handlers can overlap (e.g. a background re-score running while someone edits a
// position). Also just faster for this app's read-heavy pattern.
sqlite.exec("PRAGMA journal_mode = WAL");
sqlite.exec("PRAGMA foreign_keys = ON");

// Every created_at/updated_at column across both schemas defaults to this — matches the exact
// "YYYY-MM-DD HH:MM:SS" (UTC, no offset, no fractional seconds) shape the app has always used,
// regardless of which database was actually storing it. Registered once, here, so every
// `now_utc_text()` call already written into db.ts/tracker-db.ts's SQL keeps working unchanged.
sqlite.function("now_utc_text", () => new Date().toISOString().slice(0, 19).replace("T", " "));

type Params = unknown[] | Record<string, unknown> | undefined;

/** Single positional/named argument if that's what was passed, undefined for a bare call, or the
 *  full arguments array for variadic positional calls like `.get(a, b, c)`. node:sqlite accepts
 *  `?` positional and `@name`/`:name`/`$name` named parameters natively — no rewriting needed. */
function normalizeArgs(args: unknown[]): Params {
  if (args.length === 0) return undefined;
  if (args.length === 1 && args[0] !== null && typeof args[0] === "object" && !Array.isArray(args[0])) {
    return args[0] as Record<string, unknown>;
  }
  return args;
}

// node:sqlite only accepts null/number/bigint/string/ArrayBufferView as bind values — a raw JS
// `undefined` (a value never has a node:sqlite equivalent, unlike an explicit `null`) gets
// normalized here so a caller that forgot a `?? null` fallback fails loudly with a real SQLite
// error instead of a cryptic TypeScript-only complaint.
function bindArgs(params: Params): any[] {
  const values = params === undefined ? [] : Array.isArray(params) ? params : [params];
  return values.map((v) => (v === undefined ? null : v));
}

type Row = Record<string, unknown>;

export type RunResult = { changes: number; lastInsertRowid: number };

/**
 * The same `db.prepare(sql).get/.all/.run(...)` shape every caller in db.ts/tracker-db.ts already
 * uses — kept `async` (wrapping node:sqlite's actually-synchronous calls) purely so no call site
 * needs to change; every one of them already does `await db.prepare(...).get(...)`, a holdover
 * from this app's Postgres era. The underlying work is synchronous and effectively instant either
 * way for a local file.
 */
function prepare(sql: string) {
  const stmt = sqlite.prepare(sql);
  return {
    async get<T = Row>(...args: unknown[]): Promise<T | undefined> {
      const row = stmt.get(...bindArgs(normalizeArgs(args)));
      return row as T | undefined;
    },
    async all<T = Row>(...args: unknown[]): Promise<T[]> {
      return stmt.all(...bindArgs(normalizeArgs(args))) as T[];
    },
    async run(...args: unknown[]): Promise<RunResult> {
      const info = stmt.run(...bindArgs(normalizeArgs(args)));
      return { changes: Number(info.changes), lastInsertRowid: Number(info.lastInsertRowid) };
    },
  };
}

export const db = {
  prepare,
  async exec(sql: string): Promise<void> {
    sqlite.exec(sql);
  },
};
