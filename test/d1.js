// A small stand-in for Cloudflare D1 over node:sqlite, with every migration applied, so tests can
// run the worker against a real SQLite database without wrangler.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

const MIGRATIONS = new URL("../migrations/", import.meta.url);
const plain = v => (v && typeof v === "object" ? { ...v } : v);

class Statement {
  constructor(db, sql, params = []) { this.db = db; this.sql = sql; this.params = params; }
  bind(...params) { return new Statement(this.db, this.sql, params); }
  async first(col) { const r = plain(this.db.prepare(this.sql).get(...this.params)) ?? null; return col && r ? r[col] : r; }
  async all() { return { success: true, results: this.db.prepare(this.sql).all(...this.params).map(plain), meta: {} }; }
  async run() { const r = this.db.prepare(this.sql).run(...this.params); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }
}

// before: { "0029_dedupe.sql": db => … } runs that function just before that migration
export function d1(before = {}) {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync(MIGRATIONS).filter(f => f.endsWith(".sql")).sort()) {
    before[f]?.(db);
    db.exec(readFileSync(new URL(f, MIGRATIONS), "utf8"));
  }
  return {
    sqlite: db,
    prepare: sql => new Statement(db, sql),
    async batch(stmts) {
      db.exec("BEGIN");
      try { const out = []; for (const s of stmts) out.push(await s.run()); db.exec("COMMIT"); return out; } catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}
