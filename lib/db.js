/* Database layer for MoneyFlow.
 *
 * - In production (Vercel), set DATABASE_URL (or POSTGRES_URL) to a Postgres
 *   connection string (Neon, Supabase, Vercel Postgres, etc.). Uses `pg`.
 * - Locally, if DATABASE_URL is not set, uses Node's built-in SQLite
 *   (node:sqlite) stored in ./data/moneyflow.db — zero setup.
 *
 * All SQL is written in a dialect-neutral subset (TEXT ids/timestamps,
 * `?` placeholders converted to $1..$n for Postgres).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || '';
const isPg = !!connectionString;

let pool = null;
let sqlite = null;
let readyPromise = null;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL,
    last_login_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    ip TEXT,
    user_agent TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS user_data (
    user_id TEXT PRIMARY KEY,
    state TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    visitor_id TEXT,
    type TEXT NOT NULL,
    path TEXT,
    meta TEXT,
    ip TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS chat_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    question TEXT,
    answer TEXT,
    mode TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS otps (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT 'reset',
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_events_created ON events(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_otps_email ON otps(email)`,
  `CREATE INDEX IF NOT EXISTS idx_events_user ON events(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_events_type ON events(type)`,
  `CREATE INDEX IF NOT EXISTS idx_chat_created ON chat_logs(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`
];

async function init() {
  if (isPg) {
    const { Pool } = require('pg');
    const needsSsl = !/sslmode=/i.test(connectionString) && !/localhost|127\.0\.0\.1/i.test(connectionString);
    pool = new Pool({
      connectionString,
      ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
      max: Number(process.env.PG_POOL_MAX || 5),
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000
    });
    for (const stmt of SCHEMA) await pool.query(stmt);
  } else {
    const { DatabaseSync } = require('node:sqlite');
    const dir = path.join(__dirname, '..', 'data');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    sqlite = new DatabaseSync(path.join(dir, 'moneyflow.db'));
    for (const stmt of SCHEMA) sqlite.exec(stmt);
  }
}

function ready() {
  if (!readyPromise) readyPromise = init().catch(err => { readyPromise = null; throw err; });
  return readyPromise;
}

function toPg(sql) {
  let i = 0;
  return sql.replace(/\?/g, () => '$' + (++i));
}

function clean(params) {
  return (params || []).map(p => (p === undefined ? null : p));
}

async function query(sql, params = []) {
  await ready();
  if (isPg) {
    const r = await pool.query(toPg(sql), clean(params));
    return r.rows || [];
  }
  return sqlite.prepare(sql).all(...clean(params));
}

async function get(sql, params = []) {
  const rows = await query(sql, params);
  return rows && rows.length ? rows[0] : null;
}

async function run(sql, params = []) {
  await ready();
  if (isPg) {
    const r = await pool.query(toPg(sql), clean(params));
    return { changes: r.rowCount || 0 };
  }
  const r = sqlite.prepare(sql).run(...clean(params));
  return { changes: Number(r.changes || 0) };
}

function driver() {
  return isPg ? 'postgres' : 'sqlite';
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
}

function nowIso() {
  return new Date().toISOString();
}

module.exports = { query, get, run, driver, uid, nowIso, isPg };
