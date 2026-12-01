// SQLite (sql.js, pure WASM so it runs on Vercel too). The database lives in memory and
// is saved to storage (file locally, Upstash Redis on Vercel) after every change.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const initSqlJs = require('sql.js');
const store = require('./storage');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT, email TEXT UNIQUE, password TEXT, role TEXT DEFAULT 'team'
);
CREATE TABLE IF NOT EXISTS designs (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE, name TEXT NOT NULL, category TEXT, artform TEXT, origin TEXT,
  story TEXT, fabric TEXT, colours TEXT, sizes TEXT DEFAULT 'S,M,L,XL', price REAL NOT NULL DEFAULT 0,
  cost_fabric REAL DEFAULT 0, cost_embroidery REAL DEFAULT 0, cost_tailoring REAL DEFAULT 0,
  cost_packaging REAL DEFAULT 0, cost_shipping REAL DEFAULT 0, cost_buffer REAL DEFAULT 0,
  batch_size INTEGER DEFAULT 0, on_instagram INTEGER DEFAULT 0, instagram_url TEXT,
  status TEXT DEFAULT 'draft', launch_date TEXT, notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS design_images (
  id INTEGER PRIMARY KEY, design_id INTEGER REFERENCES designs(id) ON DELETE CASCADE,
  file TEXT NOT NULL, label TEXT, position INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS affiliates (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE, name TEXT NOT NULL, instagram TEXT, followers INTEGER DEFAULT 0,
  city TEXT DEFAULT 'Mumbai', area TEXT, type TEXT, referral_code TEXT UNIQUE, commission_pct REAL DEFAULT 10,
  commission_flat REAL DEFAULT 200,
  phone TEXT, upi_id TEXT, status TEXT DEFAULT 'active', joined_on TEXT DEFAULT CURRENT_DATE
);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE, name TEXT NOT NULL, phone TEXT UNIQUE NOT NULL, email TEXT,
  instagram TEXT, city TEXT, notes TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE, order_date TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id), design_id INTEGER REFERENCES designs(id),
  size TEXT, qty INTEGER DEFAULT 1, price REAL, unit_cost REAL, discount REAL DEFAULT 0,
  channel TEXT DEFAULT 'instagram_dm', affiliate_id INTEGER REFERENCES affiliates(id), commission_pct REAL DEFAULT 0,
  commission_flat REAL DEFAULT 0,
  status TEXT DEFAULT 'pending', payment TEXT DEFAULT 'pending', tracking_no TEXT, notes TEXT, delivered_on TEXT
);
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE, status TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE, design_id INTEGER REFERENCES designs(id),
  fabric_metres REAL, fabric_cost REAL, tailor TEXT, embroidery_by TEXT,
  pieces_ordered INTEGER DEFAULT 0, pieces_received INTEGER DEFAULT 0,
  status TEXT DEFAULT 'fabric_bought', start_date TEXT, ready_date TEXT
);
CREATE TABLE IF NOT EXISTS payouts (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE, affiliate_id INTEGER REFERENCES affiliates(id),
  period TEXT, amount REAL, paid_on TEXT, method TEXT, reference TEXT, status TEXT DEFAULT 'due'
);
CREATE TABLE IF NOT EXISTS targets (
  month TEXT PRIMARY KEY, target_units INTEGER DEFAULT 0, target_revenue REAL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE, title TEXT NOT NULL, description TEXT,
  assignee_id INTEGER REFERENCES users(id), created_by INTEGER, created_at TEXT, deadline TEXT,
  base_points INTEGER DEFAULT 10, priority TEXT DEFAULT 'normal', status TEXT DEFAULT 'todo',
  started_at TEXT, submitted_at TEXT, submit_note TEXT, approved_at TEXT, admin_note TEXT,
  awarded_points INTEGER, outcome TEXT, bonus INTEGER DEFAULT 0, penalty INTEGER DEFAULT 0, days_late INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS savings (
  id INTEGER PRIMARY KEY, entry_date TEXT NOT NULL, amount REAL NOT NULL, kind TEXT DEFAULT 'saved',
  category TEXT, note TEXT, created_by INTEGER
);
CREATE INDEX IF NOT EXISTS ix_tasks_assignee ON tasks(assignee_id);CREATE TABLE IF NOT EXISTS ig_kv (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS ig_snapshots (date TEXT PRIMARY KEY, followers INTEGER, follows INTEGER, media_count INTEGER);
CREATE TABLE IF NOT EXISTS ig_rules (
  id INTEGER PRIMARY KEY, name TEXT, trigger TEXT, keywords TEXT, match_type TEXT DEFAULT 'contains',
  reply_text TEXT, dm_text TEXT, media_id TEXT, enabled INTEGER DEFAULT 1, hits INTEGER DEFAULT 0, created_at TEXT
);
CREATE TABLE IF NOT EXISTS ig_contacts (id TEXT PRIMARY KEY, username TEXT, first_seen TEXT, last_in_at TEXT);
CREATE TABLE IF NOT EXISTS ig_messages (
  id INTEGER PRIMARY KEY, ig_mid TEXT UNIQUE, contact_id TEXT, direction TEXT, kind TEXT, text TEXT, at TEXT,
  rule_id INTEGER, status TEXT, error TEXT, media_id TEXT
);
CREATE INDEX IF NOT EXISTS ix_igm_contact ON ig_messages(contact_id, at);
CREATE TABLE IF NOT EXISTS ig_comment_replies (comment_id TEXT PRIMARY KEY, at TEXT);
CREATE TABLE IF NOT EXISTS ig_trace (id INTEGER PRIMARY KEY, at TEXT, kind TEXT, contact_id TEXT, input TEXT, route TEXT, detail TEXT, output TEXT, ms INTEGER DEFAULT 0, status TEXT DEFAULT 'ok');
CREATE INDEX IF NOT EXISTS ix_igt_at ON ig_trace(at);CREATE INDEX IF NOT EXISTS ix_orders_date ON orders(order_date);
CREATE INDEX IF NOT EXISTS ix_orders_aff ON orders(affiliate_id);
CREATE INDEX IF NOT EXISTS ix_orders_design ON orders(design_id);
`;
const MIGRATIONS = [
  'ALTER TABLE affiliates ADD COLUMN commission_flat REAL DEFAULT 200',
  'ALTER TABLE orders ADD COLUMN commission_flat REAL DEFAULT 0',
  'ALTER TABLE ig_contacts ADD COLUMN needs_human INTEGER DEFAULT 0',
  'ALTER TABLE ig_contacts ADD COLUMN handoff_reason TEXT',
];

// where the function bundle keeps included files (Vercel copies them relative to the project root)
const ROOT = process.env.LAMBDA_TASK_ROOT || path.join(__dirname, '..');
const firstExisting = (list) => list.find((f) => fs.existsSync(f)) || null;

let SQL = null, db = null, version = null, dirty = false, opening = null;

const hashPw = (pw, salt = crypto.randomBytes(16).toString('hex')) => salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');

function prepareDb() {
  db.run('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);
  for (const m of MIGRATIONS) { try { db.exec(m); } catch (e) { /* column exists */ } }
  // everyone must pick their own password on first login (runs once, when the column is added)
  try { db.exec('ALTER TABLE users ADD COLUMN must_change INTEGER DEFAULT 0'); db.exec('UPDATE users SET must_change = 1'); dirty = true; } catch (e) { /* column exists */ }
}

async function openFresh() {
  if (!SQL) {
    let wasm; try { wasm = require.resolve('sql.js/dist/sql-wasm.wasm'); } catch (e) { wasm = firstExisting([path.join(ROOT, 'node_modules/sql.js/dist/sql-wasm.wasm')]); }
    SQL = await initSqlJs({ locateFile: () => wasm });
  }
  const snap = await store.loadDb();
  if (snap) { db = new SQL.Database(snap.bytes); version = snap.version; prepareDb(); }
  else {
    const starter = firstExisting([path.join(__dirname, 'starter.sqlite'), path.join(ROOT, 'server/starter.sqlite'), path.join(process.cwd(), 'server/starter.sqlite')]);
    db = starter ? new SQL.Database(new Uint8Array(fs.readFileSync(starter))) : new SQL.Database();
    prepareDb();
    if (!q.get('SELECT id FROM users LIMIT 1')) q.run('INSERT INTO users (name,email,password,role,must_change) VALUES (?,?,?,?,1)', 'Qalaika Admin', 'admin@qalaika.com', hashPw('qalaika123'), 'admin');
    dirty = true;
    await persist();
  }
}

// Call before handling a request: loads the database, or reloads it if another instance saved a newer copy.
async function ensure() {
  if (db) {
    if (store.kind === 'vercel') { const v = await store.version(); if (v && v !== version) { db.close(); db = null; } }
    if (db) return;
  }
  if (!opening) opening = openFresh().finally(() => { opening = null; });
  await opening;
}

async function persist() {
  if (!dirty || !db) return;
  dirty = false;
  version = await store.saveDb(db.export());
  prepareDb(); // db.export() resets PRAGMAs in some sql.js builds
}

const clean = (p) => p.map((v) => (v === undefined ? null : v));
const q = {
  all(sql, ...p) {
    const st = db.prepare(sql);
    try { st.bind(clean(p)); const rows = []; while (st.step()) rows.push(st.getAsObject()); return rows; } finally { st.free(); }
  },
  get(sql, ...p) { return q.all(sql, ...p)[0]; },
  run(sql, ...p) {
    db.run(sql, clean(p)); dirty = true;
    return { lastInsertRowid: db.exec('SELECT last_insert_rowid()')[0].values[0][0], changes: db.getRowsModified() };
  },
  exec(sql) { db.exec(sql); dirty = true; },
};

function nextCode(table, prefix, width = 4) {
  const r = q.get(`SELECT COALESCE(MAX(CAST(SUBSTR(code, ?) AS INTEGER)), 0) + 1 AS n FROM ${table}`, prefix.length + 2);
  return prefix + '-' + String(r.n).padStart(width, '0');
}

function getSettings() {
  const out = { return_window_days: 7, brand: 'Qalaika' };
  for (const r of q.all("SELECT key, value FROM settings WHERE key <> 'session_secret'")) { try { out[r.key] = JSON.parse(r.value); } catch (e) { /* ignore */ } }
  return out;
}

// Secret used to sign login cookies. Best: set SESSION_SECRET in Vercel (Project settings > Environment Variables).
// Otherwise a random one is created once per deployment and kept in the live database (never in the repo).
function sessionSecret() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) return process.env.SESSION_SECRET;
  const r = q.get("SELECT value FROM settings WHERE key='session_secret'");
  if (r) return JSON.parse(r.value);
  const s = crypto.randomBytes(32).toString('hex');
  q.run("INSERT INTO settings (key,value) VALUES ('session_secret', ?)", JSON.stringify(s));
  return s;
}

module.exports = { ensure, persist, q, nextCode, getSettings, sessionSecret, hashPw, isDirty: () => dirty };
