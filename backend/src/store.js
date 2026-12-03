// Single-use records (request nonces, payment tx hashes, verified ME IDs)
// in SQLite (node:sqlite, built in). add() is an atomic insert-if-absent,
// so two concurrent requests can never both consume the same nonce or
// payment, even across several relayer processes on one database file.
// dir = null keeps everything in memory (tests).
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";

const dbs = new Map();
function open(dir) {
  const file = dir ? path.join(dir, "relayer.sqlite") : ":memory:";
  if (dir) mkdirSync(dir, { recursive: true });
  if (file !== ":memory:" && dbs.has(file)) return dbs.get(file);
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  db.exec("CREATE TABLE IF NOT EXISTS used (kind TEXT NOT NULL, k TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (kind, k))");
  if (file !== ":memory:") dbs.set(file, db);
  return db;
}

export class PersistentSet {
  constructor(dir, kind) {
    const db = open(dir);
    this.kind = kind;
    this.hasStmt = db.prepare("SELECT 1 FROM used WHERE kind = ? AND k = ?");
    this.addStmt = db.prepare("INSERT OR IGNORE INTO used (kind, k, at) VALUES (?, ?, ?)");
  }
  has(k) { return this.hasStmt.get(this.kind, k) !== undefined; }
  /** @returns {boolean} true if k was new (now consumed), false if already present */
  add(k) { return this.addStmt.run(this.kind, k, Date.now()).changes === 1; }
}
