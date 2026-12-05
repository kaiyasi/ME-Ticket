// Single-use records (request nonces, payment tx hashes, verified ME IDs)
// in SQLite (node:sqlite, built in). add() is an atomic insert-if-absent,
// so two concurrent requests can never both consume the same nonce or
// payment, even across several relayer processes on one database file.
// dir = null keeps everything in memory (tests).
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";

const dbs = new Map();
export function openDb(dir) { return open(dir); }
function open(dir) {
  const file = dir ? path.join(dir, "relayer.sqlite") : ":memory:";
  if (dir) mkdirSync(dir, { recursive: true });
  if (file !== ":memory:" && dbs.has(file)) return dbs.get(file);
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  db.exec("CREATE TABLE IF NOT EXISTS used (kind TEXT NOT NULL, k TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (kind, k))");
  db.exec("CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, signer TEXT NOT NULL, wallet TEXT NOT NULL, did TEXT NOT NULL, me_id TEXT NOT NULL, kyc TEXT, expires INTEGER NOT NULL)");
  db.exec("CREATE TABLE IF NOT EXISTS organizer_profiles (address TEXT PRIMARY KEY, json TEXT NOT NULL, updated INTEGER NOT NULL)");
  db.exec("CREATE TABLE IF NOT EXISTS fan_profiles (me_id TEXT PRIMARY KEY, json TEXT NOT NULL, updated INTEGER NOT NULL)");
  db.exec("CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, public_key TEXT NOT NULL, counter INTEGER NOT NULL, transports TEXT, signer TEXT NOT NULL, wallet TEXT NOT NULL, did TEXT NOT NULL, me_id TEXT NOT NULL, kyc TEXT, created INTEGER NOT NULL, last_used INTEGER)");
  db.exec("CREATE TABLE IF NOT EXISTS passkey_challenges (challenge TEXT PRIMARY KEY, kind TEXT NOT NULL, me_id TEXT, expires INTEGER NOT NULL)");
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


/** Bearer sessions for the browser cookie: only the token hash is stored. */
export class SessionStore {
  constructor(dir) {
    const db = open(dir);
    this.db = db;
    this.createStmt = db.prepare("INSERT INTO sessions (token_hash, signer, wallet, did, me_id, kyc, expires) VALUES (?, ?, ?, ?, ?, ?, ?)");
    this.getStmt = db.prepare("SELECT signer, wallet, did, me_id, kyc, expires FROM sessions WHERE token_hash = ?");
    this.delStmt = db.prepare("DELETE FROM sessions WHERE token_hash = ?");
  }
  static hash(token) {
    return createHash("sha256").update(token).digest("hex");
  }
  create(id, ttlSec) {
    const token = randomBytes(32).toString("base64url");
    this.createStmt.run(SessionStore.hash(token), id.signer, id.wallet, id.did, id.meId, id.kycLevel, Date.now() + ttlSec * 1000);
    return token;
  }
  get(token) {
    if (!token) return null;
    const row = this.getStmt.get(SessionStore.hash(token));
    if (!row) return null;
    if (row.expires < Date.now()) { this.delStmt.run(SessionStore.hash(token)); return null; }
    return { signer: row.signer, wallet: row.wallet, did: row.did, meId: row.me_id, kycLevel: row.kyc };
  }
  delete(token) {
    if (token) this.delStmt.run(SessionStore.hash(token));
  }
}


/** Off-chain organizer profile (name, contact, payout address). */
export class ProfileStore {
  constructor(dir) {
    const db = open(dir);
    this.db = db;
    this.getStmt = db.prepare("SELECT json, updated FROM organizer_profiles WHERE address = ?");
    this.putStmt = db.prepare("INSERT INTO organizer_profiles (address, json, updated) VALUES (?, ?, ?) ON CONFLICT(address) DO UPDATE SET json = excluded.json, updated = excluded.updated");
  }
  get(address) {
    const row = this.getStmt.get(address.toLowerCase());
    return row ? { ...JSON.parse(row.json), updated: row.updated } : null;
  }
  set(address, profile) {
    this.putStmt.run(address.toLowerCase(), JSON.stringify(profile), Date.now());
    return { ...profile, updated: Date.now() };
  }
}

/** WebAuthn credentials bound to a verified ME ID, plus one-time challenges. */
export class PasskeyStore {
  constructor(dir) {
    const db = open(dir);
    this.db = db;
    this.insert = db.prepare("INSERT INTO passkeys (id, public_key, counter, transports, signer, wallet, did, me_id, kyc, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    this.byId = db.prepare("SELECT * FROM passkeys WHERE id = ?");
    this.byMe = db.prepare("SELECT id, transports, created, last_used FROM passkeys WHERE me_id = ? ORDER BY created");
    this.bump = db.prepare("UPDATE passkeys SET counter = ?, last_used = ? WHERE id = ?");
    this.del = db.prepare("DELETE FROM passkeys WHERE id = ? AND me_id = ?");
    this.putChallenge = db.prepare("INSERT INTO passkey_challenges (challenge, kind, me_id, expires) VALUES (?, ?, ?, ?)");
    this.takeChallenge = db.prepare("DELETE FROM passkey_challenges WHERE challenge = ? AND kind = ? RETURNING me_id, expires");
    this.sweep = db.prepare("DELETE FROM passkey_challenges WHERE expires < ?");
  }
  add(cred, id) {
    this.insert.run(cred.id, cred.publicKey, cred.counter, JSON.stringify(cred.transports ?? []), id.signer, id.wallet, id.did, id.meId, id.kycLevel ?? null, Date.now());
  }
  get(credId) {
    const r = this.byId.get(credId);
    return r ? { ...r, transports: JSON.parse(r.transports ?? "[]") } : null;
  }
  list(meId) {
    return this.byMe.all(meId).map((r) => ({ ...r, transports: JSON.parse(r.transports ?? "[]") }));
  }
  used(credId, counter) { this.bump.run(counter, Date.now(), credId); }
  remove(credId, meId) { return this.del.run(credId, meId).changes > 0; }
  challenge(challenge, kind, meId, ttlMs = 5 * 60 * 1000) {
    this.sweep.run(Date.now());
    this.putChallenge.run(challenge, kind, meId ?? null, Date.now() + ttlMs);
  }
  /** One-time: returns {meId} if the challenge was issued for this kind and is fresh. */
  consume(challenge, kind) {
    const r = this.takeChallenge.get(challenge, kind);
    if (!r || r.expires < Date.now()) return null;
    return { meId: r.me_id };
  }
}

/** A fan's own profile (display name, avatar, …), keyed by the verified ME ID. */
export class FanProfileStore {
  constructor(dir) {
    const db = open(dir);
    this.getStmt = db.prepare("SELECT json, updated FROM fan_profiles WHERE me_id = ?");
    this.putStmt = db.prepare("INSERT INTO fan_profiles (me_id, json, updated) VALUES (?, ?, ?) ON CONFLICT(me_id) DO UPDATE SET json = excluded.json, updated = excluded.updated");
  }
  get(meId) {
    const row = this.getStmt.get(meId.toLowerCase());
    return row ? { ...JSON.parse(row.json), updated: row.updated } : null;
  }
  set(meId, profile) {
    const now = Date.now();
    this.putStmt.run(meId.toLowerCase(), JSON.stringify(profile), now);
    return { ...profile, updated: now };
  }
}
