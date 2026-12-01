const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const { ensure, persist, q, nextCode, getSettings, sessionSecret, hashPw } = require('./db');
const store = require('./storage');

const app = express();

// On Netlify the function path is prefixed; strip it so routes match.
const FN_PREFIX = '/.netlify/functions/api';
app.use((req, res, next) => { if (req.url.startsWith(FN_PREFIX)) req.url = req.url.slice(FN_PREFIX.length) || '/'; next(); });
app.use(express.json({ limit: '2mb' }));

// Load the database before each request; save it before answering if the request changed anything.
app.use(async (req, res, next) => {
  try { await ensure(); } catch (e) { console.error(e); return res.status(500).json({ error: 'Database not available: ' + e.message }); }
  const end = res.end.bind(res);
  res.end = (...a) => { persist().catch((e) => console.error('save failed', e)).then(() => end(...a)); return res; };
  next();
});

/* ---------- helpers ---------- */
const COUNTED = ['confirmed', 'in_production', 'shipped', 'delivered'];
const ORDER_STATUSES = ['pending', 'confirmed', 'in_production', 'shipped', 'delivered', 'returned', 'cancelled'];
const ok = (res, data) => res.json(data);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const wrap = (fn) => (req, res, next) => {
  Promise.resolve().then(() => fn(req, res, next)).catch((e) => { console.error(e); if (!res.headersSent) bad(res, e.message || 'Server error', 500); });
};
const hash = hashPw;
const verify = (pw, stored) => {
  const [salt, h] = (stored || '').split(':');
  if (!salt || !h) return false;
  const a = Buffer.from(h, 'hex'), b = crypto.scryptSync(pw, salt, 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const today = () => new Date().toISOString().slice(0, 10);
const num = (v, d = 0) => (v === '' || v == null || isNaN(+v) ? d : +v);
const normPhone = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length > 10 ? d.slice(-10) : d; };

/* ---------- auth (signed cookie, works across serverless instances) ---------- */
const sign = (d) => crypto.createHmac('sha256', sessionSecret()).update(d).digest('base64url');
const makeToken = (id) => { const p = Buffer.from(JSON.stringify({ id, exp: Date.now() + 7 * 864e5 })).toString('base64url'); return p + '.' + sign(p); };
const readToken = (t) => {
  if (!t) return null;
  const [p, s] = t.split('.');
  if (!p || !s) return null;
  const e = sign(p);
  if (e.length !== s.length || !crypto.timingSafeEqual(Buffer.from(e), Buffer.from(s))) return null;
  try { const d = JSON.parse(Buffer.from(p, 'base64url').toString()); return d.exp > Date.now() ? d : null; } catch (err) { return null; }
};
const cookieOf = (req, name) => {
  const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.split('=')[1]) : null;
};
const secureFlag = (req) => (req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');
app.post('/api/login', wrap((req, res) => {
  const { email, password } = req.body || {};
  const u = q.get('SELECT * FROM users WHERE email = ?', String(email || '').toLowerCase().trim());
  if (!u || !verify(String(password || ''), u.password)) return bad(res, 'Wrong email or password', 401);
  res.setHeader('Set-Cookie', `qs=${makeToken(u.id)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 7}${secureFlag(req)}`);
  ok(res, { name: u.name, email: u.email, role: u.role });
}));
app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'qs=; Path=/; Max-Age=0');
  ok(res, { ok: true });
});
app.use('/api', wrap((req, res, next) => {
  const d = readToken(cookieOf(req, 'qs'));
  const u = d && q.get('SELECT id,name,email,role FROM users WHERE id=?', d.id);
  if (!u) return bad(res, 'Please log in', 401);
  req.user = u;
  next();
}));
// Team members only get tasks, the leaderboard, their password and read-only settings.
const TEAM_OK = [/^\/api\/me$/, /^\/api\/password$/, /^\/api\/tasks/, /^\/api\/team/, /^\/api\/settings$/];
app.use('/api', (req, res, next) => {
  if (req.user.role === 'admin') return next();
  const p = req.originalUrl.split('?')[0];
  if (TEAM_OK.some((r) => r.test(p)) && (p !== '/api/settings' || req.method === 'GET')) return next();
  bad(res, 'Not allowed for your role', 403);
});const adminOnly = (req, res, next) => (req.user.role === 'admin' ? next() : bad(res, 'Admin only', 403));
app.get('/api/me', (req, res) => ok(res, req.user));

/* ---------- uploads (images are kept in storage: local folder or Netlify Blobs) ---------- */
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif' };
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024, files: 12 },
  fileFilter: (req, f, cb) => cb(null, /^image\/(jpeg|png|webp|gif|avif)$/.test(f.mimetype)),
});
const saveImages = async (files) => {
  const names = [];
  for (const f of files || []) {
    const name = crypto.randomBytes(10).toString('hex') + (path.extname(f.originalname).toLowerCase() || '.jpg');
    await store.putImage(name, f.buffer); names.push(name);
  }
  return names;
};
app.get('/uploads/:file', wrap(async (req, res) => {
  const buf = await store.getImage(req.params.file);
  if (!buf) return res.status(404).end();
  res.setHeader('Content-Type', MIME[path.extname(req.params.file).toLowerCase()] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
  res.end(buf);
}));

/* ---------- order queries ---------- */
const REV = '(o.qty*o.price - o.discount)';
const ORDER_SELECT = `
  SELECT o.*, c.name AS customer, c.phone, c.city, c.code AS customer_code,
         d.name AS design, d.code AS design_code, d.artform,
         a.name AS affiliate, a.code AS affiliate_code,
         ${REV} AS revenue,
         o.qty * o.commission_flat AS commission,
         ${REV} - o.qty * o.commission_flat AS net_revenue,
         o.qty*(o.price - o.unit_cost) - o.discount - o.qty * o.commission_flat AS profit
  FROM orders o
  JOIN customers c ON c.id = o.customer_id
  JOIN designs d ON d.id = o.design_id
  LEFT JOIN affiliates a ON a.id = o.affiliate_id`;
const loadOrders = (where = '', ...p) =>
  q.all(`${ORDER_SELECT} ${where} ORDER BY o.order_date DESC, o.id DESC`, ...p).map((r) => ({ ...r, counted: COUNTED.includes(r.status) ? 1 : 0 }));

