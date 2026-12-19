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
  role TEXT NOT NULL CHECK (role IN ('admin','operator','referee','clerk','timekeeper','judge','coach','club','swimmer','parent','academy','store')),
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


// --- Platform (v2.0): academies & pools, programmes, memberships, attendance, store, payments, enquiries, audit ---
db.exec(`
CREATE TABLE IF NOT EXISTS organizations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'academy' CHECK (kind IN ('academy','club','school','federation')),
  tagline TEXT,
  about TEXT,
  city TEXT,
  email TEXT,
  phone TEXT,
  website TEXT,
  founded INTEGER,
  cover_url TEXT,
  logo_url TEXT,
  team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended')),
  featured INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  area TEXT,
  city TEXT,
  address TEXT,
  pool_length REAL DEFAULT 25,
  lanes INTEGER DEFAULT 6,
  indoor INTEGER NOT NULL DEFAULT 1,
  heated INTEGER NOT NULL DEFAULT 0,
  facilities TEXT,
  hours TEXT,
  phone TEXT,
  image_url TEXT,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS programs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'beginner' CHECK (level IN ('toddler','learn','beginner','intermediate','advanced','competitive','adult','fitness')),
  age_min INTEGER, age_max INTEGER,
  description TEXT,
  sessions_per_week INTEGER DEFAULT 3,
  session_minutes INTEGER DEFAULT 45,
  fee INTEGER NOT NULL DEFAULT 0,
  fee_period TEXT NOT NULL DEFAULT 'month' CHECK (fee_period IN ('month','quarter','term','year','once')),
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  coach_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  days TEXT NOT NULL DEFAULT 'Mon,Wed,Fri',
  start_time TEXT, end_time TEXT,
  capacity INTEGER DEFAULT 12,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS memberships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  swimmer_id INTEGER NOT NULL REFERENCES swimmers(id) ON DELETE CASCADE,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,
  end_date TEXT,
  amount INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','expired','cancelled')),
  paid INTEGER NOT NULL DEFAULT 0,
  pay_method TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS attendance (
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  swimmer_id INTEGER NOT NULL REFERENCES swimmers(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('P','A','L')),
  marked_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (batch_id, swimmer_id, date)
);
CREATE TABLE IF NOT EXISTS enquiries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'contact' CHECK (kind IN ('contact','trial','listing','support')),
  name TEXT NOT NULL, email TEXT, phone TEXT,
  org_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
  program_id INTEGER REFERENCES programs(id) ON DELETE SET NULL,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','closed')),
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS product_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, sort INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER REFERENCES product_categories(id) ON DELETE SET NULL,
  name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, brand TEXT,
  description TEXT, details TEXT,
  price INTEGER NOT NULL, mrp INTEGER,
  images TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1, featured INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS product_variants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  label TEXT NOT NULL, sku TEXT, stock INTEGER NOT NULL DEFAULT 0, price INTEGER
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL UNIQUE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL,
  address1 TEXT NOT NULL, address2 TEXT, city TEXT NOT NULL, state TEXT NOT NULL, pincode TEXT NOT NULL,
  subtotal INTEGER NOT NULL, shipping INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'placed' CHECK (status IN ('pending_payment','placed','packed','shipped','delivered','cancelled','return_requested','returned','refunded')),
  pay_method TEXT NOT NULL DEFAULT 'cod' CHECK (pay_method IN ('cod','razorpay')),
  pay_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (pay_status IN ('unpaid','paid','refunded','failed')),
  gateway_order_id TEXT, gateway_payment_id TEXT,
  carrier TEXT, tracking_no TEXT, notes TEXT,
  created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  variant_id INTEGER REFERENCES product_variants(id) ON DELETE SET NULL,
  name TEXT NOT NULL, variant TEXT, price INTEGER NOT NULL, qty INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL, note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','rejected','refunded')),
  refund_amount INTEGER, note TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purpose TEXT NOT NULL CHECK (purpose IN ('order','membership','competition')),
  ref_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  method TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'created' CHECK (status IN ('created','paid','failed','refunded')),
  gateway_order_id TEXT, gateway_payment_id TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL, entity TEXT, entity_id INTEGER, detail TEXT, ip TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE INDEX IF NOT EXISTS idx_orders_email ON orders(email);
CREATE INDEX IF NOT EXISTS idx_entries_event ON entries(event_id);
CREATE INDEX IF NOT EXISTS idx_memberships_swimmer ON memberships(swimmer_id);
`);

// --- Migrations for databases created by earlier versions ---
(function migrate() {
  // Users role list: rebuild the table when a role is missing from its CHECK constraint (v1.2 officials, v1.5 club admin).
  const ROLE_CHECK = "role IN ('admin','operator','referee','clerk','timekeeper','judge','coach','club','swimmer','parent','academy','store')";
  const usersSql = db.prepare(`SELECT sql FROM sqlite_master WHERE name = 'users'`).get().sql;
  if (!usersSql.includes("'store'")) {
    db.exec('PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = ON; BEGIN;');
    db.exec('ALTER TABLE users RENAME TO users_old;');
    db.exec(usersSql.replace(/role IN \([^)]*\)/, ROLE_CHECK));
    db.exec('INSERT INTO users SELECT * FROM users_old; DROP TABLE users_old; COMMIT; PRAGMA legacy_alter_table = OFF; PRAGMA foreign_keys = ON;');
  }
  // Platform (v2.0): academy admins and coaches belong to an organization.
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('org_id')) db.exec('ALTER TABLE users ADD COLUMN org_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL');
  if (!userCols.includes('phone')) db.exec('ALTER TABLE users ADD COLUMN phone TEXT');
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
// Transactions nest: an inner tx() joins the outer one (used by seeding, which calls module helpers).
let depth = 0;
function tx(fn) {
  if (depth > 0) { depth++; try { return fn(); } finally { depth--; } }
  db.exec('BEGIN');
  depth = 1;
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
  finally { depth = 0; }
}

module.exports = { db, all, get, run, tx };
