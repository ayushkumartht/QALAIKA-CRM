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

/* ---------- designs ---------- */
function designRow(d) {
  const cost = d.cost_fabric + d.cost_embroidery + d.cost_tailoring + d.cost_packaging + d.cost_shipping + d.cost_buffer;
  const s = q.get(`SELECT COALESCE(SUM(qty),0) units, COALESCE(SUM(qty*price-discount),0) revenue FROM orders WHERE design_id=? AND status IN ('confirmed','in_production','shipped','delivered')`, d.id);
  const images = q.all('SELECT id, file, label, position FROM design_images WHERE design_id=? ORDER BY position, id', d.id)
    .map((i) => ({ ...i, url: '/uploads/' + i.file }));
  return {
    ...d, unit_cost: cost, margin: d.price - cost, units_sold: s.units, revenue: s.revenue,
    stock_left: Math.max(0, d.batch_size - s.units), images, cover: images[0] ? images[0].url : null,
  };
}
const DESIGN_FIELDS = ['name', 'category', 'artform', 'origin', 'story', 'fabric', 'colours', 'sizes', 'price',
  'cost_fabric', 'cost_embroidery', 'cost_tailoring', 'cost_packaging', 'cost_shipping', 'cost_buffer',
  'batch_size', 'on_instagram', 'instagram_url', 'status', 'launch_date', 'notes'];
const NUMERIC_D = new Set(['price', 'cost_fabric', 'cost_embroidery', 'cost_tailoring', 'cost_packaging', 'cost_shipping', 'cost_buffer', 'batch_size', 'on_instagram']);
const designVals = (b) => DESIGN_FIELDS.map((f) => (NUMERIC_D.has(f) ? num(f === 'on_instagram' ? (b[f] ? 1 : 0) : b[f]) : (b[f] ?? null)));

app.get('/api/designs', wrap((req, res) => ok(res, q.all('SELECT * FROM designs ORDER BY id DESC').map(designRow))));
app.get('/api/designs/:id', wrap((req, res) => {
  const d = q.get('SELECT * FROM designs WHERE id=?', req.params.id);
  d ? ok(res, designRow(d)) : bad(res, 'Not found', 404);
}));
app.post('/api/designs', wrap((req, res) => {
  const b = req.body || {};
  if (!b.name) return bad(res, 'Name is required');
  const code = nextCode('designs', 'DSN', 3);
  const r = q.run(`INSERT INTO designs (code,${DESIGN_FIELDS.join(',')}) VALUES (?,${DESIGN_FIELDS.map(() => '?').join(',')})`, code, ...designVals(b));
  ok(res, designRow(q.get('SELECT * FROM designs WHERE id=?', r.lastInsertRowid)));
}));
app.put('/api/designs/:id', wrap((req, res) => {
  const b = req.body || {};
  if (!q.get('SELECT id FROM designs WHERE id=?', req.params.id)) return bad(res, 'Not found', 404);
  q.run(`UPDATE designs SET ${DESIGN_FIELDS.map((f) => f + '=?').join(',')} WHERE id=?`, ...designVals(b), req.params.id);
  ok(res, designRow(q.get('SELECT * FROM designs WHERE id=?', req.params.id)));
}));
app.delete('/api/designs/:id', wrap(async (req, res) => {
  if (q.get('SELECT 1 FROM orders WHERE design_id=? LIMIT 1', req.params.id)) return bad(res, 'This design has orders. Set its status to Archived instead.');
  for (const i of q.all('SELECT file FROM design_images WHERE design_id=?', req.params.id)) await store.delImage(i.file);
  q.run('DELETE FROM batches WHERE design_id=?', req.params.id);
  q.run('DELETE FROM designs WHERE id=?', req.params.id);
  ok(res, { ok: true });
}));
app.post('/api/designs/:id/images', upload.array('images', 12), wrap(async (req, res) => {
  const id = +req.params.id;
  if (!q.get('SELECT id FROM designs WHERE id=?', id)) return bad(res, 'Design not found', 404);
  let pos = q.get('SELECT COALESCE(MAX(position),-1)+1 p FROM design_images WHERE design_id=?', id).p;
  for (const name of await saveImages(req.files)) q.run('INSERT INTO design_images (design_id,file,label,position) VALUES (?,?,?,?)', id, name, '', pos++);
  ok(res, designRow(q.get('SELECT * FROM designs WHERE id=?', id)));
}));
app.put('/api/images/:id', wrap((req, res) => {
  const img = q.get('SELECT * FROM design_images WHERE id=?', req.params.id);
  if (!img) return bad(res, 'Not found', 404);
  if (req.body.label !== undefined) q.run('UPDATE design_images SET label=? WHERE id=?', String(req.body.label), img.id);
  if (req.body.cover) {
    q.run('UPDATE design_images SET position = position + 1 WHERE design_id=?', img.design_id);
    q.run('UPDATE design_images SET position = 0 WHERE id=?', img.id);
  }
  ok(res, designRow(q.get('SELECT * FROM designs WHERE id=?', img.design_id)));
}));
app.delete('/api/images/:id', wrap(async (req, res) => {
  const img = q.get('SELECT * FROM design_images WHERE id=?', req.params.id);
  if (!img) return bad(res, 'Not found', 404);
  await store.delImage(img.file);
  q.run('DELETE FROM design_images WHERE id=?', img.id);
  ok(res, designRow(q.get('SELECT * FROM designs WHERE id=?', img.design_id)));
}));

/* ---------- affiliates ---------- */
function affiliateRows() {
  const settings = getSettings();
  const month = today().slice(0, 7);
  return q.all('SELECT * FROM affiliates ORDER BY id').map((a) => {
    const c = q.get(`SELECT COUNT(*) orders, COALESCE(SUM(qty),0) units, COALESCE(SUM(qty*price-discount),0) revenue FROM orders WHERE affiliate_id=? AND status IN ('confirmed','in_production','shipped','delivered')`, a.id);
    const earned = q.get(`SELECT COALESCE(SUM(qty*commission_flat),0) v FROM orders WHERE affiliate_id=? AND status='delivered'`, a.id).v;
    const paid = q.get(`SELECT COALESCE(SUM(amount),0) v FROM payouts WHERE affiliate_id=? AND status='paid'`, a.id).v;
    const mo = q.get(`SELECT COUNT(*) n FROM orders WHERE affiliate_id=? AND substr(order_date,1,7)=? AND status IN ('confirmed','in_production','shipped','delivered')`, a.id, month).n;
    return { ...a, ...c, earned, paid, due: Math.max(0, earned - paid), month_orders: mo };
  });
}
app.get('/api/affiliates', wrap((req, res) => ok(res, affiliateRows())));
const AFF_F = ['name', 'instagram', 'followers', 'city', 'area', 'type', 'referral_code', 'commission_flat', 'phone', 'upi_id', 'status', 'joined_on'];
const affVals = (b) => AFF_F.map((f) => (['followers', 'commission_flat'].includes(f) ? num(b[f], f === 'commission_flat' ? 200 : 0) : (b[f] || null)));
app.post('/api/affiliates', wrap((req, res) => {
  const b = req.body || {};
  if (!b.name) return bad(res, 'Name is required');
  b.referral_code = (b.referral_code || b.name.split(' ')[0].toUpperCase() + '10').toUpperCase();
  b.joined_on = b.joined_on || today();
  b.city = b.city || 'Mumbai'; b.status = b.status || 'active';
  try {
    const r = q.run(`INSERT INTO affiliates (code,${AFF_F.join(',')}) VALUES (?,${AFF_F.map(() => '?').join(',')})`, nextCode('affiliates', 'AFF', 3), ...affVals(b));
    ok(res, affiliateRows().find((x) => x.id === r.lastInsertRowid));
  } catch (e) { bad(res, 'Referral code already used'); }
}));
app.put('/api/affiliates/:id', wrap((req, res) => {
  const b = req.body || {};
  try {
    q.run(`UPDATE affiliates SET ${AFF_F.map((f) => f + '=?').join(',')} WHERE id=?`, ...affVals({ ...b, referral_code: (b.referral_code || '').toUpperCase() }), req.params.id);
    ok(res, affiliateRows().find((x) => x.id === +req.params.id));
  } catch (e) { bad(res, 'Referral code already used'); }
}));
app.delete('/api/affiliates/:id', wrap((req, res) => {
  if (q.get('SELECT 1 FROM orders WHERE affiliate_id=? LIMIT 1', req.params.id)) return bad(res, 'Affiliate has orders. Set status to Inactive instead.');
  q.run('DELETE FROM payouts WHERE affiliate_id=?', req.params.id);
  q.run('DELETE FROM affiliates WHERE id=?', req.params.id);
  ok(res, { ok: true });
}));

