// Database layer: SQLite via Node's built-in node:sqlite (no native build step needed).
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'swimmeet.db');
if (DB_FILE !== ':memory:') fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  code TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','operator','referee','clerk','timekeeper','judge','coach','club','swimmer','parent')),
  team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS swimmers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  dob TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('M','F')),
  team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  parent_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  coach_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','inactive')),
  phone TEXT,
  medical_notes TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS progress (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  swimmer_id INTEGER NOT NULL REFERENCES swimmers(id) ON DELETE CASCADE,
  coach_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  stroke TEXT,
  distance INTEGER,
  time_ms INTEGER,
  rating INTEGER,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS competitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('inhouse','club','state','invitation')),
  venue TEXT,
  start_date TEXT,
  end_date TEXT,
  pool_length REAL NOT NULL DEFAULT 25,
  pool_unit TEXT NOT NULL DEFAULT 'm' CHECK (pool_unit IN ('m','yd')),
  pool_width REAL,
  pool_depth REAL,
  lanes INTEGER NOT NULL DEFAULT 8,
  age_ref_date TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','entries_open','entries_closed','running','finished')),
  entry_open TEXT,
  entry_close TEXT,
  rules TEXT NOT NULL DEFAULT '{}',
  points TEXT NOT NULL DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS age_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  competition_id INTEGER NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  min_age INTEGER NOT NULL,
  max_age INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  competition_id INTEGER NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  distance INTEGER NOT NULL,
  stroke TEXT NOT NULL,
  gender TEXT NOT NULL CHECK (gender IN ('M','F','X')),
  age_group_id INTEGER REFERENCES age_groups(id) ON DELETE SET NULL,
  is_relay INTEGER NOT NULL DEFAULT 0,
  session_day INTEGER NOT NULL DEFAULT 1,
  qualifying_time_ms INTEGER,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','seeded','in_progress','official'))
);

CREATE TABLE IF NOT EXISTS entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  swimmer_id INTEGER REFERENCES swimmers(id) ON DELETE CASCADE,
  team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  relay_name TEXT,
  seed_time_ms INTEGER,
  heat INTEGER,
  lane INTEGER,
  result_ms INTEGER,
  result_status TEXT CHECK (result_status IN ('OK','DQ','DNS','DNF')),
  place INTEGER,
  points REAL DEFAULT 0,
  timed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  timed_at TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (event_id, swimmer_id)
);

CREATE TABLE IF NOT EXISTS certificate_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  design TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
`);

// --- Officials: lane assignments, stroke judge DQ reports, and an audit log of every time change ---
db.exec(`
CREATE TABLE IF NOT EXISTS lane_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  competition_id INTEGER NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lane INTEGER NOT NULL,
  UNIQUE (competition_id, user_id)
);
CREATE TABLE IF NOT EXISTS dq_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  judge_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  code TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  referee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  referee_note TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  decided_at TEXT
);
CREATE TABLE IF NOT EXISTS relay_legs (
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  leg INTEGER NOT NULL,
  swimmer_id INTEGER NOT NULL REFERENCES swimmers(id) ON DELETE CASCADE,
  PRIMARY KEY (entry_id, leg)
);
CREATE TABLE IF NOT EXISTS result_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  reason TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
`);

// --- Migrations for databases created by earlier versions ---
(function migrate() {
  // Users role list: rebuild the table when a role is missing from its CHECK constraint (v1.2 officials, v1.5 club admin).
  const ROLE_CHECK = "role IN ('admin','operator','referee','clerk','timekeeper','judge','coach','club','swimmer','parent')";
  const usersSql = db.prepare(`SELECT sql FROM sqlite_master WHERE name = 'users'`).get().sql;
  if (!usersSql.includes("'club'")) {
    db.exec('PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = ON; BEGIN;');
    db.exec('ALTER TABLE users RENAME TO users_old;');
    db.exec(usersSql.replace(/role IN \([^)]*\)/, ROLE_CHECK));
    db.exec('INSERT INTO users SELECT * FROM users_old; DROP TABLE users_old; COMMIT; PRAGMA legacy_alter_table = OFF; PRAGMA foreign_keys = ON;');
  }
  const cols = db.prepare('PRAGMA table_info(entries)').all().map((c) => c.name);
  if (!cols.includes('scratched')) db.exec('ALTER TABLE entries ADD COLUMN scratched INTEGER NOT NULL DEFAULT 0');
  if (!cols.includes('timed_by')) db.exec('ALTER TABLE entries ADD COLUMN timed_by INTEGER REFERENCES users(id) ON DELETE SET NULL; ALTER TABLE entries ADD COLUMN timed_at TEXT;');
  // Clubs (v1.5): self-registered clubs wait for the Meet Director's approval.
  const teamCols = db.prepare('PRAGMA table_info(teams)').all().map((c) => c.name);
  const addTeam = (col, def) => { if (!teamCols.includes(col)) db.exec(`ALTER TABLE teams ADD COLUMN ${col} ${def}`); };
  addTeam('status', "TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','rejected'))");
  addTeam('contact_name', 'TEXT');
  addTeam('email', 'TEXT');
  addTeam('phone', 'TEXT');
  addTeam('city', 'TEXT');
  addTeam('created_at', 'TEXT');
})();

function all(sql, ...p) { return db.prepare(sql).all(...p); }
function get(sql, ...p) { return db.prepare(sql).get(...p); }
function run(sql, ...p) { return db.prepare(sql).run(...p); }
function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

module.exports = { db, all, get, run, tx };
