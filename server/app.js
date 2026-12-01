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
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.url.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use(express.json({ limit: '1mb' }));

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
// Brute-force protection: 5 wrong passwords lock that email + device for 15 minutes.
const attempts = new Map();
const DUMMY_HASH = hashPw('not-a-real-password');
app.post('/api/login', wrap((req, res) => {
  const { email, password } = req.body || {};
  const mail = String(email || '').toLowerCase().trim();
  const key = (req.headers['x-nf-client-connection-ip'] || req.headers['x-forwarded-for'] || req.ip || '') + '|' + mail;
  const a = attempts.get(key);
  if (a && a.until > Date.now()) return bad(res, 'Too many wrong attempts. Try again in 15 minutes.', 429);
  const u = q.get('SELECT * FROM users WHERE email = ?', mail);
  const good = verify(String(password || ''), u ? u.password : DUMMY_HASH);
  if (!u || !good) {
    const n = (a && !(a.until && a.until <= Date.now()) ? a.n : 0) + 1;
    attempts.set(key, n >= 5 ? { n: 0, until: Date.now() + 15 * 60 * 1000 } : { n, until: 0 });
    return bad(res, 'Wrong email or password', 401);
  }
  attempts.delete(key);
  res.setHeader('Set-Cookie', `qs=${makeToken(u.id)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 7}${secureFlag(req)}`);
  ok(res, { name: u.name, email: u.email, role: u.role, must_change: !!u.must_change });
}));app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'qs=; Path=/; Max-Age=0');
  ok(res, { ok: true });
});
app.use('/api', wrap((req, res, next) => {
  const d = readToken(cookieOf(req, 'qs'));
  const u = d && q.get('SELECT id,name,email,role,must_change FROM users WHERE id=?', d.id);
  if (!u) return bad(res, 'Please log in', 401);
  req.user = u;
  const p = req.originalUrl.split('?')[0];
  if (u.must_change && p !== '/api/me' && p !== '/api/password') return res.status(403).json({ error: 'Please set a new password first', must_change: true });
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
app.get('/api/me', (req, res) => ok(res, { ...req.user, must_change: !!req.user.must_change }));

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

/* ---------- customers ---------- */
app.get('/api/customers', wrap((req, res) => ok(res, q.all(`
  SELECT c.*, COUNT(o.id) orders, COALESCE(SUM(o.qty*o.price-o.discount),0) total_spent, MIN(o.order_date) first_order,
    (SELECT COALESCE(a.name, o2.channel) FROM orders o2 LEFT JOIN affiliates a ON a.id=o2.affiliate_id WHERE o2.customer_id=c.id ORDER BY o2.order_date LIMIT 1) came_via
  FROM customers c LEFT JOIN orders o ON o.customer_id=c.id AND o.status IN ('confirmed','in_production','shipped','delivered')
  GROUP BY c.id ORDER BY total_spent DESC`))));
app.put('/api/customers/:id', wrap((req, res) => {
  const b = req.body || {};
  q.run('UPDATE customers SET name=?, email=?, instagram=?, city=?, notes=? WHERE id=?', b.name, b.email || null, b.instagram || null, b.city || null, b.notes || null, req.params.id);
  ok(res, { ok: true });
}));

/* ---------- orders ---------- */
function upsertCustomer(b) {
  const phone = normPhone(b.phone);
  if (phone.length < 10) throw new Error('Enter a valid 10 digit phone number');
  let c = q.get('SELECT * FROM customers WHERE phone=?', phone);
  if (!c) {
    if (!b.customer_name) throw new Error('Customer name is required for a new customer');
    const r = q.run('INSERT INTO customers (code,name,phone,email,instagram,city) VALUES (?,?,?,?,?,?)',
      nextCode('customers', 'CUS', 3), b.customer_name, phone, b.email || null, b.instagram || null, b.city || null);
    c = q.get('SELECT * FROM customers WHERE id=?', r.lastInsertRowid);
  }
  return c;
}
app.get('/api/orders', wrap((req, res) => ok(res, loadOrders())));
app.get('/api/orders/:id', wrap((req, res) => {
  const o = loadOrders('WHERE o.id=?', req.params.id)[0];
  if (!o) return bad(res, 'Not found', 404);
  o.events = q.all('SELECT status, at FROM order_events WHERE order_id=? ORDER BY id', o.id);
  ok(res, o);
}));
app.post('/api/orders', wrap((req, res) => {
  const b = req.body || {};
  const design = q.get('SELECT * FROM designs WHERE id=?', b.design_id);
  if (!design) return bad(res, 'Choose a design');
  const qty = Math.max(1, Math.floor(num(b.qty, 1)));
  const cust = upsertCustomer(b);
  let aff = null, pct = 0, channel = b.channel || 'instagram_dm';
  if (b.referral_code && !b.affiliate_id) aff = q.get('SELECT * FROM affiliates WHERE referral_code=?', String(b.referral_code).toUpperCase());
  else if (b.affiliate_id) aff = q.get('SELECT * FROM affiliates WHERE id=?', b.affiliate_id);
  const date = b.order_date || today();
  if (aff) { pct = aff.commission_flat ?? 200; channel = 'affiliate'; }
  const unitCost = design.cost_fabric + design.cost_embroidery + design.cost_tailoring + design.cost_packaging + design.cost_shipping + design.cost_buffer;
  const status = ORDER_STATUSES.includes(b.status) ? b.status : 'pending';
  const r = q.run(`INSERT INTO orders (code,order_date,customer_id,design_id,size,qty,price,unit_cost,discount,channel,affiliate_id,commission_flat,status,payment,tracking_no,notes,delivered_on)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    nextCode('orders', 'ORD'), date, cust.id, design.id, b.size || 'M', qty, design.price, unitCost, num(b.discount), channel,
    aff ? aff.id : null, pct, status, b.payment || 'pending', b.tracking_no || null, b.notes || null, status === 'delivered' ? date : null);
  q.run('INSERT INTO order_events (order_id,status) VALUES (?,?)', r.lastInsertRowid, status);
  ok(res, loadOrders('WHERE o.id=?', r.lastInsertRowid)[0]);
}));
app.put('/api/orders/:id', wrap((req, res) => {
  const o = q.get('SELECT * FROM orders WHERE id=?', req.params.id);
  if (!o) return bad(res, 'Not found', 404);
  const b = req.body || {};
  const status = ORDER_STATUSES.includes(b.status) ? b.status : o.status;
  q.run('UPDATE orders SET status=?, payment=?, tracking_no=?, notes=?, size=?, discount=?, delivered_on=? WHERE id=?',
    status, b.payment ?? o.payment, b.tracking_no ?? o.tracking_no, b.notes ?? o.notes, b.size ?? o.size, num(b.discount, o.discount),
    status === 'delivered' ? (o.delivered_on || today()) : (status === 'returned' ? o.delivered_on : null), o.id);
  if (status !== o.status) q.run('INSERT INTO order_events (order_id,status) VALUES (?,?)', o.id, status);
  ok(res, loadOrders('WHERE o.id=?', o.id)[0]);
}));
app.delete('/api/orders/:id', adminOnly, wrap((req, res) => {
  q.run('DELETE FROM orders WHERE id=?', req.params.id);
  ok(res, { ok: true });
}));
app.get('/api/orders.csv', wrap((req, res) => {
  const rows = loadOrders();
  const head = ['Order ID', 'Date', 'Customer', 'Phone', 'City', 'Design', 'Size', 'Qty', 'Price', 'Discount', 'Revenue', 'Channel', 'Affiliate', 'Commission per piece', 'Commission', 'Net revenue', 'Status', 'Payment', 'Tracking'];
  const line = (o) => [o.code, o.order_date, o.customer, o.phone, o.city, o.design, o.size, o.qty, o.price, o.discount, o.revenue, o.channel, o.affiliate, o.commission_flat, o.commission.toFixed(2), o.net_revenue.toFixed(2), o.status, o.payment, o.tracking_no]
    .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="qalaika-orders.csv"');
  res.send('Ã¯Â»Â¿' + [head.map((h) => `"${h}"`).join(','), ...rows.map(line)].join('\n'));
}));

/* ---------- production / batches ---------- */
const BATCH_F = ['design_id', 'fabric_metres', 'fabric_cost', 'tailor', 'embroidery_by', 'pieces_ordered', 'pieces_received', 'status', 'start_date', 'ready_date'];
const batchVals = (b) => BATCH_F.map((f) => (['design_id', 'fabric_metres', 'fabric_cost', 'pieces_ordered', 'pieces_received'].includes(f) ? num(b[f]) : (b[f] || null)));
app.get('/api/batches', wrap((req, res) => ok(res, q.all('SELECT b.*, d.name design, d.code design_code FROM batches b JOIN designs d ON d.id=b.design_id ORDER BY b.id DESC'))));
app.post('/api/batches', wrap((req, res) => {
  if (!q.get('SELECT id FROM designs WHERE id=?', req.body.design_id)) return bad(res, 'Choose a design');
  const r = q.run(`INSERT INTO batches (code,${BATCH_F.join(',')}) VALUES (?,${BATCH_F.map(() => '?').join(',')})`, nextCode('batches', 'BAT', 3), ...batchVals({ status: 'fabric_bought', ...req.body }));
  ok(res, { id: r.lastInsertRowid });
}));
app.put('/api/batches/:id', wrap((req, res) => {
  q.run(`UPDATE batches SET ${BATCH_F.map((f) => f + '=?').join(',')} WHERE id=?`, ...batchVals(req.body), req.params.id);
  ok(res, { ok: true });
}));
app.delete('/api/batches/:id', wrap((req, res) => { q.run('DELETE FROM batches WHERE id=?', req.params.id); ok(res, { ok: true }); }));

/* ---------- payouts ---------- */
app.get('/api/payouts', wrap((req, res) => ok(res, q.all('SELECT p.*, a.name affiliate, a.code affiliate_code, a.upi_id FROM payouts p JOIN affiliates a ON a.id=p.affiliate_id ORDER BY p.period DESC, p.id DESC'))));
app.post('/api/payouts/generate', adminOnly, wrap((req, res) => {
  const period = req.body.period || today().slice(0, 7);
  let created = 0;
  for (const a of q.all('SELECT id FROM affiliates')) {
    if (q.get('SELECT 1 FROM payouts WHERE affiliate_id=? AND period=?', a.id, period)) continue;
    const amt = q.get(`SELECT COALESCE(SUM(qty*commission_flat),0) v FROM orders WHERE affiliate_id=? AND status='delivered' AND substr(order_date,1,7)=?`, a.id, period).v;
    if (amt > 0) {
      q.run('INSERT INTO payouts (code,affiliate_id,period,amount,status) VALUES (?,?,?,?,?)', nextCode('payouts', 'PAY', 3), a.id, period, Math.round(amt * 100) / 100, 'due');
      created++;
    }
  }
  ok(res, { created, period });
}));
app.put('/api/payouts/:id/pay', adminOnly, wrap((req, res) => {
  q.run(`UPDATE payouts SET status='paid', paid_on=?, method=?, reference=? WHERE id=?`, today(), req.body.method || 'UPI', req.body.reference || null, req.params.id);
  ok(res, { ok: true });
}));

/* ---------- targets & settings & users ---------- */
app.get('/api/targets', wrap((req, res) => {
  const t = q.all('SELECT * FROM targets ORDER BY month');
  const act = q.all(`SELECT substr(order_date,1,7) month, SUM(qty) units, SUM(qty*price-discount) revenue FROM orders WHERE status IN ('confirmed','in_production','shipped','delivered') GROUP BY 1`);
  const m = Object.fromEntries(act.map((a) => [a.month, a]));
  ok(res, t.map((r) => ({ ...r, actual_units: m[r.month]?.units || 0, actual_revenue: m[r.month]?.revenue || 0 })));
}));
app.put('/api/targets/:month', wrap((req, res) => {
  q.run('INSERT INTO targets (month,target_units,target_revenue) VALUES (?,?,?) ON CONFLICT(month) DO UPDATE SET target_units=excluded.target_units, target_revenue=excluded.target_revenue',
    req.params.month, num(req.body.target_units), num(req.body.target_revenue));
  ok(res, { ok: true });
}));
app.get('/api/settings', wrap((req, res) => ok(res, getSettings())));
app.put('/api/settings', adminOnly, wrap((req, res) => {
  for (const k of ['tiers', 'return_window_days', 'brand']) if (req.body[k] !== undefined)
    q.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, JSON.stringify(req.body[k]));
  ok(res, getSettings());
}));
app.get('/api/users', adminOnly, wrap((req, res) => ok(res, q.all('SELECT id,name,email,role FROM users'))));
app.post('/api/users', adminOnly, wrap((req, res) => {
  const { name, email, password, role } = req.body || {};
  if (!name || !email || !password || password.length < 8) return bad(res, 'Name, email and a password of 8+ characters are required');
  try { q.run('INSERT INTO users (name,email,password,role,must_change) VALUES (?,?,?,?,1)', name, email.toLowerCase().trim(), hash(password), role === 'admin' ? 'admin' : 'team'); ok(res, { ok: true }); }
  catch (e) { bad(res, 'Email already exists'); }
}));
app.delete('/api/users/:id', adminOnly, wrap((req, res) => {
  if (+req.params.id === req.user.id) return bad(res, 'You cannot delete yourself');
  q.run('DELETE FROM users WHERE id=?', req.params.id); ok(res, { ok: true });
}));
app.post('/api/password', wrap((req, res) => {
  const u = q.get('SELECT * FROM users WHERE id=?', req.user.id), next = String(req.body.next || '');
  if (!verify(String(req.body.current || ''), u.password)) return bad(res, 'Current password is wrong');
  if (next.length < 8) return bad(res, 'New password must be 8+ characters');
  if (!/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) return bad(res, 'Use letters and numbers in the password');
  if (next === String(req.body.current)) return bad(res, 'Choose a different password');
  q.run('UPDATE users SET password=?, must_change=0 WHERE id=?', hash(next), u.id);
  ok(res, { ok: true });
}));
/* ---------- dashboard analytics ---------- */
function rangeOrders(all, from, to, channel) {
  return all.filter((o) => o.order_date >= from && o.order_date <= to && (channel === 'all' || o.channel === channel));
}
function kpis(list) {
  const c = list.filter((o) => o.counted);
  const rev = c.reduce((s, o) => s + o.revenue, 0), comm = c.reduce((s, o) => s + o.commission, 0);
  const done = list.filter((o) => o.status === 'delivered' || o.status === 'returned');
  return {
    orders: c.length, units: c.reduce((s, o) => s + o.qty, 0), revenue: rev, net: rev - comm, commission: comm,
    aov: c.length ? rev / c.length : 0, profit: c.reduce((s, o) => s + o.profit, 0),
    returnRate: done.length ? list.filter((o) => o.status === 'returned').length / done.length : 0,
  };
}
const sumBy = (arr, kf, vf) => { const m = {}; arr.forEach((x) => { const k = kf(x); if (k != null) m[k] = (m[k] || 0) + vf(x); }); return m; };
const toList = (m, n) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n).map(([label, value]) => ({ label, value }));

app.get('/api/dashboard', wrap((req, res) => {
  const days = req.query.days === 'all' ? 3650 : Math.max(1, +req.query.days || 90);
  const channel = req.query.channel || 'all';
  const group = ['day', 'week', 'month'].includes(req.query.group) ? req.query.group : 'week';
  const all = loadOrders();
  const iso = (offset) => new Date(Date.now() - offset * 864e5).toISOString().slice(0, 10);
  const cur = rangeOrders(all, iso(days), iso(0), channel);
  const prev = rangeOrders(all, iso(days * 2), iso(days + 1), channel);
  const c = cur.filter((o) => o.counted);

  const key = (d) => {
    if (group === 'day') return d;
    if (group === 'month') return d.slice(0, 7);
    const dt = new Date(d + 'T00:00:00Z'); const day = (dt.getUTCDay() + 6) % 7; dt.setUTCDate(dt.getUTCDate() - day);
    return dt.toISOString().slice(0, 10);
  };
  const series = sumBy(c, (o) => key(o.order_date), (o) => o.revenue);
  const month = today().slice(0, 7);
  const activeAff = new Set(all.filter((o) => o.affiliate_id && o.counted && o.order_date >= iso(30)).map((o) => o.affiliate_id)).size;
  const monthTargets = q.all('SELECT * FROM targets ORDER BY month').slice(0, 6);
  const actualByMonth = sumBy(all.filter((o) => o.counted), (o) => o.order_date.slice(0, 7), (o) => o.qty);

  ok(res, {
    kpis: kpis(cur), prev: kpis(prev),
    extra: {
      activeAffiliates: activeAff,
      totalAffiliates: q.get('SELECT COUNT(*) n FROM affiliates').n,
      designsLive: q.get(`SELECT COUNT(*) n FROM designs WHERE status='live'`).n,
      designsInstagram: q.get('SELECT COUNT(*) n FROM designs WHERE on_instagram=1').n,
      thisMonth: month,
    },
    revenueSeries: Object.entries(series).sort().map(([label, value]) => ({ label, value })),
    channels: toList(sumBy(cur, (o) => o.channel, () => 1), 10),
    topDesigns: toList(sumBy(c, (o) => o.design, (o) => o.qty), 6),
    topAffiliates: toList(sumBy(c.filter((o) => o.affiliate), (o) => o.affiliate, (o) => o.revenue), 10),
    cities: toList(sumBy(c, (o) => o.city || 'Unknown', () => 1), 8),
    funnel: ['pending', 'confirmed', 'in_production', 'shipped', 'delivered'].map((s) => ({ label: s, value: cur.filter((o) => o.status === s).length })),
    artforms: toList(sumBy(c, (o) => o.artform || 'Other', (o) => o.revenue), 8),
    sizes: toList(sumBy(c, (o) => o.size, (o) => o.qty), 8),
    targets: monthTargets.map((t) => ({ label: t.month, target: t.target_units, actual: actualByMonth[t.month] || 0 })),
  });
}));

/* ---------- team: tasks + points ---------- */
const nowIso = () => new Date().toISOString();
// Points: finish early = base + up to 50% bonus (more the earlier). On time = base.
// Late = minus 25% of base for every (started) day late, down to minus base.
function scoreTask(t, subIso) {
  const base = +t.base_points || 0, dl = Date.parse(t.deadline), sub = Date.parse(subIso);
  if (!dl) return { points: base, outcome: 'ontime', bonus: 0, penalty: 0, days_late: 0 };
  if (sub <= dl) {
    const start = Date.parse(t.created_at) || sub, frac = Math.min(1, (dl - sub) / Math.max(dl - start, 1));
    const bonus = Math.round(base * 0.5 * frac);
    return { points: base + bonus, outcome: bonus > 0 ? 'early' : 'ontime', bonus, penalty: 0, days_late: 0 };
  }
  const days = Math.ceil((sub - dl) / 864e5), pen = Math.min(base, Math.ceil(base * 0.25 * days));
  return { points: -pen, outcome: 'late', bonus: 0, penalty: pen, days_late: days };
}
const TASK_SELECT = 'SELECT t.*, u.name AS assignee FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id';
const taskById = (id) => q.get(TASK_SELECT + ' WHERE t.id=?', id);
const canSee = (req, t) => req.user.role === 'admin' || t.assignee_id === req.user.id;

app.get('/api/team/members', wrap((req, res) => ok(res, q.all('SELECT id, name, role FROM users ORDER BY role, name'))));
app.get('/api/tasks', wrap((req, res) => {
  const rows = req.user.role === 'admin' ? q.all(TASK_SELECT + ' ORDER BY t.id DESC') : q.all(TASK_SELECT + ' WHERE t.assignee_id=? ORDER BY t.id DESC', req.user.id);
  ok(res, rows);
}));
app.post('/api/tasks', adminOnly, wrap((req, res) => {
  const b = req.body || {};
  if (!b.title || !String(b.title).trim()) return bad(res, 'Task title is required');
  if (!q.get('SELECT id FROM users WHERE id=?', b.assignee_id)) return bad(res, 'Choose who the task is for');
  const r = q.run(`INSERT INTO tasks (code,title,description,assignee_id,created_by,created_at,deadline,base_points,priority,status) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    nextCode('tasks', 'TSK', 3), String(b.title).trim(), b.description || null, b.assignee_id, req.user.id, nowIso(), b.deadline || null,
    Math.max(0, Math.round(num(b.base_points, 10))), ['low', 'normal', 'high'].includes(b.priority) ? b.priority : 'normal', 'todo');
  ok(res, taskById(r.lastInsertRowid));
}));
app.put('/api/tasks/:id', adminOnly, wrap((req, res) => {
  const t = taskById(req.params.id); if (!t) return bad(res, 'Not found', 404);
  const b = req.body || {};
  q.run('UPDATE tasks SET title=?, description=?, assignee_id=?, deadline=?, base_points=?, priority=? WHERE id=?',
    String(b.title || t.title).trim(), b.description ?? t.description, b.assignee_id || t.assignee_id, b.deadline === undefined ? t.deadline : (b.deadline || null),
    Math.max(0, Math.round(num(b.base_points, t.base_points))), ['low', 'normal', 'high'].includes(b.priority) ? b.priority : t.priority, t.id);
  ok(res, taskById(t.id));
}));
app.post('/api/tasks/:id/start', wrap((req, res) => {
  const t = taskById(req.params.id); if (!t || !canSee(req, t)) return bad(res, 'Not found', 404);
  if (t.status !== 'todo') return bad(res, 'Task already started');
  q.run("UPDATE tasks SET status='in_progress', started_at=? WHERE id=?", nowIso(), t.id);
  ok(res, taskById(t.id));
}));
app.post('/api/tasks/:id/submit', wrap((req, res) => {
  const t = taskById(req.params.id); if (!t || !canSee(req, t)) return bad(res, 'Not found', 404);
  if (!['todo', 'in_progress'].includes(t.status)) return bad(res, 'This task is not open');
  q.run("UPDATE tasks SET status='submitted', submitted_at=?, submit_note=? WHERE id=?", nowIso(), (req.body && req.body.note) || null, t.id);
  ok(res, taskById(t.id));
}));
app.post('/api/tasks/:id/approve', adminOnly, wrap((req, res) => {
  const t = taskById(req.params.id); if (!t) return bad(res, 'Not found', 404);
  if (t.status !== 'submitted') return bad(res, 'Only submitted tasks can be approved');
  const sc = scoreTask(t, t.submitted_at), b = req.body || {};
  const pts = b.points === '' || b.points == null ? sc.points : Math.round(num(b.points, sc.points));
  q.run("UPDATE tasks SET status='approved', approved_at=?, admin_note=?, awarded_points=?, outcome=?, bonus=?, penalty=?, days_late=? WHERE id=?",
    nowIso(), b.note || null, pts, sc.outcome, sc.bonus, sc.penalty, sc.days_late, t.id);
  ok(res, taskById(t.id));
}));
app.post('/api/tasks/:id/reject', adminOnly, wrap((req, res) => {
  const t = taskById(req.params.id); if (!t) return bad(res, 'Not found', 404);
  if (t.status !== 'submitted') return bad(res, 'Only submitted tasks can be sent back');
  q.run("UPDATE tasks SET status='in_progress', submitted_at=NULL, admin_note=? WHERE id=?", (req.body && req.body.note) || 'Please redo.', t.id);
  ok(res, taskById(t.id));
}));
app.delete('/api/tasks/:id', adminOnly, wrap((req, res) => { q.run('DELETE FROM tasks WHERE id=?', req.params.id); ok(res, { ok: true }); }));

app.get('/api/team/leaderboard', wrap((req, res) => {
  const users = q.all("SELECT id, name, role FROM users ORDER BY name"), tasks = q.all(TASK_SELECT), now = Date.now();
  const members = users.map((u) => {
    const mine = tasks.filter((t) => t.assignee_id === u.id), ap = mine.filter((t) => t.status === 'approved');
    const open = mine.filter((t) => ['todo', 'in_progress'].includes(t.status));
    return {
      id: u.id, name: u.name, role: u.role, points: ap.reduce((s, t) => s + (t.awarded_points || 0), 0), approved: ap.length,
      early: ap.filter((t) => t.outcome === 'early').length, ontime: ap.filter((t) => t.outcome === 'ontime').length, late: ap.filter((t) => t.outcome === 'late').length,
      open: open.length, waiting: mine.filter((t) => t.status === 'submitted').length,
      overdue: open.filter((t) => t.deadline && Date.parse(t.deadline) < now).length,
    };
  }).filter((m) => m.role !== 'admin' || m.approved > 0 || tasks.some((t) => t.assignee_id === m.id));
  const events = tasks.filter((t) => t.status === 'approved').sort((a, b) => (a.approved_at < b.approved_at ? 1 : -1))
    .map((t) => ({ id: t.id, user_id: t.assignee_id, name: t.assignee, title: t.title, points: t.awarded_points, outcome: t.outcome, days_late: t.days_late, approved_at: t.approved_at }));
  ok(res, { members, events });
}));

/* ---------- savings (admin only, enforced by the team guard) ---------- */
app.get('/api/savings', wrap((req, res) => ok(res, q.all('SELECT * FROM savings ORDER BY entry_date DESC, id DESC'))));
app.post('/api/savings', wrap((req, res) => {
  const b = req.body || {}, amt = num(b.amount);
  if (amt <= 0) return bad(res, 'Enter an amount above 0');
  const r = q.run('INSERT INTO savings (entry_date,amount,kind,category,note,created_by) VALUES (?,?,?,?,?,?)',
    b.entry_date || today(), amt, b.kind === 'used' ? 'used' : 'saved', b.category || 'Business fund', b.note || null, req.user.id);
  ok(res, q.get('SELECT * FROM savings WHERE id=?', r.lastInsertRowid));
}));
app.put('/api/savings/:id', wrap((req, res) => {
  const b = req.body || {}, amt = num(b.amount);
  if (amt <= 0) return bad(res, 'Enter an amount above 0');
  q.run('UPDATE savings SET entry_date=?, amount=?, kind=?, category=?, note=? WHERE id=?', b.entry_date || today(), amt, b.kind === 'used' ? 'used' : 'saved', b.category || 'Business fund', b.note || null, req.params.id);
  ok(res, { ok: true });
}));
app.delete('/api/savings/:id', wrap((req, res) => { q.run('DELETE FROM savings WHERE id=?', req.params.id); ok(res, { ok: true }); }));

// admin: reset a team member's password / edit name+email
app.put('/api/users/:id', adminOnly, wrap((req, res) => {
  const b = req.body || {}, u = q.get('SELECT * FROM users WHERE id=?', req.params.id);
  if (!u) return bad(res, 'Not found', 404);
  try {
    q.run('UPDATE users SET name=?, email=? WHERE id=?', b.name || u.name, (b.email || u.email).toLowerCase().trim(), u.id);
    if (b.password) { if (String(b.password).length < 8) return bad(res, 'Password must be 8+ characters'); q.run('UPDATE users SET password=?, must_change=1 WHERE id=?', hash(b.password), u.id); }
    ok(res, { ok: true });
  } catch (e) { bad(res, 'Email already exists'); }
}));
app.use('/api', (req, res) => bad(res, 'Not found', 404));

module.exports = app;
