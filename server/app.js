const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const { ensure, persist, q, nextCode, getSettings, sessionSecret, hashPw } = require('./db');
const store = require('./storage');

const app = express();

app.disable('x-powered-by');
// Security headers (Vercel adds the same ones for static files, see vercel.json)
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https://*.cdninstagram.com https://*.fbcdn.net; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', CSP);
  if (req.url.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
  next();
});
// Block requests that another website tries to make with the user's cookie (CSRF).
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  if (req.headers['sec-fetch-site'] === 'cross-site') return res.status(403).json({ error: 'Cross-site request blocked' });
  const origin = req.headers.origin, host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && host) { try { if (new URL(origin).host !== host) return res.status(403).json({ error: 'Cross-site request blocked' }); } catch (e) { return res.status(403).json({ error: 'Bad origin' }); } }
  next();
});
app.use(express.json({ limit: '1mb', verify: (req, res, buf) => { req.rawBody = buf; } })); // raw body kept for webhook signatures

// Load the database before each request; save it before answering if the request changed anything.
app.use(async (req, res, next) => {
  try { await ensure(); } catch (e) { console.error(e); return res.status(500).json({ error: 'Database not available. Try again in a moment.' }); }
  const end = res.end.bind(res);
  res.end = (...a) => { persist().catch((e) => console.error('save failed', e)).then(() => end(...a)); return res; };
  next();
});

/* ---------- helpers ---------- */
const COUNTED = ['confirmed', 'in_production', 'shipped', 'delivered'];
const ORDER_STATUSES = ['pending', 'confirmed', 'in_production', 'shipped', 'delivered', 'returned', 'cancelled'];
const ok = (res, data) => res.json(data);
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
// Errors meant for the user are thrown with userError(); anything else is logged and hidden.
const userError = (msg) => Object.assign(new Error(msg), { expose: true });
const wrap = (fn) => (req, res, next) => {
  Promise.resolve().then(() => fn(req, res, next)).catch((e) => {
    if (res.headersSent) return;
    if (e.expose) return bad(res, e.message, 400);
    console.error(e); bad(res, 'Something went wrong. Please try again.', 500);
  });
};
const hash = hashPw;
const verify = (pw, stored) => {
  const [salt, h] = (stored || '').split(':');
  if (!salt || !h) return false;
  const a = Buffer.from(h, 'hex'), b = crypto.scryptSync(pw, salt, 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const today = () => new Date().toISOString().slice(0, 10);
const num = (v, d = 0) => (v === '' || v == null || !Number.isFinite(+v) ? d : +v);
const normPhone = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length > 10 ? d.slice(-10) : d; };
// input checks: only known values and real dates get stored
const oneOf = (v, list, d) => (list.includes(v) ? v : d);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !isNaN(Date.parse(v));
const dateOr = (v, d = null) => (isDate(v) ? v : d);
const isMonth = (v) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ''));
const isoOr = (v, d = null) => (v && !isNaN(Date.parse(v)) ? new Date(v).toISOString() : d);
const text = (v, max = 500) => (v == null || v === '' ? null : String(v).slice(0, max));
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const PAYMENTS = ['paid_upi', 'paid_card', 'cod', 'pending'];
const CHANNELS = ['instagram_dm', 'affiliate', 'website', 'popup'];
const STAGES = ['fabric_bought', 'stitching', 'embroidery', 'ready', 'delivered_to_us'];
const DESIGN_STATUSES = ['draft', 'live', 'sold_out', 'archived'];
const AFF_STATUSES = ['active', 'inactive', 'paused'];
// strong temporary password, e.g. "kP7m-x4Qa-9t"
const TEMP_ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const tempPassword = () => {
  const c = () => TEMP_ALPHABET[crypto.randomInt(TEMP_ALPHABET.length)];
  return Array.from({ length: 4 }, c).join('') + '-' + Array.from({ length: 4 }, c).join('') + '-' + c() + crypto.randomInt(10);
};

/* ---------- auth (signed cookie, works across serverless instances) ---------- */
const sign = (d) => crypto.createHmac('sha256', sessionSecret()).update(d).digest('base64url');
// v = fingerprint of the current password hash: changing the password logs out every old session
const pwVersion = (u) => crypto.createHash('sha256').update(String(u.password)).digest('base64url').slice(0, 16);
const makeToken = (u) => { const p = Buffer.from(JSON.stringify({ id: u.id, v: pwVersion(u), exp: Date.now() + 7 * 864e5 })).toString('base64url'); return p + '.' + sign(p); };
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
const setSession = (req, res, u) => res.setHeader('Set-Cookie', `qs=${makeToken(u)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 7}${secureFlag(req)}`);
// Brute-force protection: 5 wrong passwords lock that email + device for 15 minutes.
// The IP comes from Vercel's own header or the socket (never from X-Forwarded-For, which anyone can fake).
const attempts = new Map();
const DUMMY_HASH = hashPw('not-a-real-password');
app.post('/api/login', wrap((req, res) => {
  const { email, password } = req.body || {};
  const mail = String(email || '').toLowerCase().trim().slice(0, 200);
  if (attempts.size > 5000) attempts.clear();
  const key = (req.headers['x-vercel-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '') + '|' + mail;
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
  setSession(req, res, u);
  ok(res, { name: u.name, email: u.email, role: u.role, must_change: !!u.must_change });
}));
// Instagram Studio (webhook is public and checks Instagram's signature; everything else is admin-only)
const insta = require('./instagram')({ q, ok, bad, wrap, userError, text, adminOnly: (req, res, next) => (req.user && req.user.role === 'admin' ? next() : bad(res, 'Admin only', 403)) });
insta.publicRoutes(app);
app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', `qs=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secureFlag(req)}`);
  ok(res, { ok: true });
});
app.use('/api', wrap((req, res, next) => {
  const d = readToken(cookieOf(req, 'qs'));
  const full = d && q.get('SELECT id,name,email,role,must_change,password FROM users WHERE id=?', d.id);
  if (!full || d.v !== pwVersion(full)) return bad(res, 'Please log in', 401);
  const { password, ...u } = full;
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
});
const adminOnly = (req, res, next) => (req.user.role === 'admin' ? next() : bad(res, 'Admin only', 403));
insta.adminRoutes(app);
app.get('/api/me', (req, res) => ok(res, { ...req.user, must_change: !!req.user.must_change }));

/* ---------- uploads (images are kept in storage: local folder or Vercel Blob) ---------- */
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif' };
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif' };
// check the file's first bytes really are an image (the browser-sent type can be faked)
const looksLikeImage = (b) => b && b.length > 12 && (
  (b[0] === 0xff && b[1] === 0xd8) || b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  || b.slice(0, 4).toString() === 'GIF8' || (b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP')
  || b.slice(4, 12).toString().startsWith('ftypavi'));
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024, files: 12 },
  fileFilter: (req, f, cb) => cb(null, !!EXT[f.mimetype]),
});
const saveImages = async (files) => {
  const names = [];
  for (const f of files || []) {
    if (!looksLikeImage(f.buffer)) throw userError('One of the files is not a real image');
    const name = crypto.randomBytes(12).toString('hex') + EXT[f.mimetype]; // never trust the uploaded file name
    await store.putImage(name, f.buffer); names.push(name);
  }
  return names;
};
app.get('/uploads/:file', wrap(async (req, res) => {
  if (!/^[a-f0-9]{20,32}\.(jpg|jpeg|png|webp|gif|avif)$/.test(req.params.file)) return res.status(404).end();
  const buf = await store.getImage(req.params.file);
  if (!buf) return res.status(404).end();
  res.setHeader('Content-Type', MIME[path.extname(req.params.file)]);
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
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
const designVals = (b) => DESIGN_FIELDS.map((f) => {
  if (f === 'on_instagram') return b[f] && b[f] !== '0' ? 1 : 0;
  if (NUMERIC_D.has(f)) return Math.max(0, num(b[f]));
  if (f === 'status') return oneOf(b[f], DESIGN_STATUSES, 'draft');
  if (f === 'launch_date') return dateOr(b[f]);
  if (f === 'instagram_url') return /^https:\/\/[^\s"'<>]+$/i.test(String(b[f] || '')) ? String(b[f]).slice(0, 300) : null;
  return text(b[f], f === 'story' || f === 'notes' ? 2000 : 200);
});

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
  if (req.body.label !== undefined) q.run('UPDATE design_images SET label=? WHERE id=?', String(req.body.label).slice(0, 60), img.id);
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
const affVals = (b) => AFF_F.map((f) => {
  if (f === 'followers') return Math.max(0, Math.round(num(b[f])));
  if (f === 'commission_flat') return Math.max(0, num(b[f], 200));
  if (f === 'status') return oneOf(b[f], AFF_STATUSES, 'active');
  if (f === 'joined_on') return dateOr(b[f], today());
  if (f === 'referral_code') return String(b[f] || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20) || null;
  return text(b[f], 200);
});
app.post('/api/affiliates', wrap((req, res) => {
  const b = req.body || {};
  if (!b.name) return bad(res, 'Name is required');
  b.referral_code = b.referral_code || String(b.name).split(' ')[0] + '10';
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
    q.run(`UPDATE affiliates SET ${AFF_F.map((f) => f + '=?').join(',')} WHERE id=?`, ...affVals(b), req.params.id);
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
  if (!b.name) return bad(res, 'Name is required');
  q.run('UPDATE customers SET name=?, email=?, instagram=?, city=?, notes=? WHERE id=?', text(b.name, 120), text(b.email, 200), text(b.instagram, 100), text(b.city, 100), text(b.notes, 1000), req.params.id);
  ok(res, { ok: true });
}));

/* ---------- orders ---------- */
function upsertCustomer(b) {
  const phone = normPhone(b.phone);
  if (phone.length < 10) throw userError('Enter a valid 10 digit phone number');
  let c = q.get('SELECT * FROM customers WHERE phone=?', phone);
  if (!c) {
    if (!b.customer_name) throw userError('Customer name is required for a new customer');
    const r = q.run('INSERT INTO customers (code,name,phone,email,instagram,city) VALUES (?,?,?,?,?,?)',
      nextCode('customers', 'CUS', 3), text(b.customer_name, 120), phone, text(b.email, 200), text(b.instagram, 100), text(b.city, 100));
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
  let aff = null, pct = 0, channel = oneOf(b.channel, CHANNELS, 'instagram_dm');
  if (b.referral_code && !b.affiliate_id) aff = q.get('SELECT * FROM affiliates WHERE referral_code=?', String(b.referral_code).toUpperCase());
  else if (b.affiliate_id) aff = q.get('SELECT * FROM affiliates WHERE id=?', b.affiliate_id);
  const date = dateOr(b.order_date, today());
  if (aff) { pct = aff.commission_flat ?? 200; channel = 'affiliate'; }
  const unitCost = design.cost_fabric + design.cost_embroidery + design.cost_tailoring + design.cost_packaging + design.cost_shipping + design.cost_buffer;
  const status = oneOf(b.status, ORDER_STATUSES, 'pending');
  const discount = Math.min(Math.max(0, num(b.discount)), design.price * qty);
  const r = q.run(`INSERT INTO orders (code,order_date,customer_id,design_id,size,qty,price,unit_cost,discount,channel,affiliate_id,commission_flat,status,payment,tracking_no,notes,delivered_on)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    nextCode('orders', 'ORD'), date, cust.id, design.id, oneOf(b.size, SIZES, 'M'), qty, design.price, unitCost, discount, channel,
    aff ? aff.id : null, pct, status, oneOf(b.payment, PAYMENTS, 'pending'), text(b.tracking_no, 80), text(b.notes, 1000), status === 'delivered' ? date : null);
  q.run('INSERT INTO order_events (order_id,status) VALUES (?,?)', r.lastInsertRowid, status);
  ok(res, loadOrders('WHERE o.id=?', r.lastInsertRowid)[0]);
}));
app.put('/api/orders/:id', wrap((req, res) => {
  const o = q.get('SELECT * FROM orders WHERE id=?', req.params.id);
  if (!o) return bad(res, 'Not found', 404);
  const b = req.body || {};
  const status = oneOf(b.status, ORDER_STATUSES, o.status);
  q.run('UPDATE orders SET status=?, payment=?, tracking_no=?, notes=?, size=?, discount=?, delivered_on=? WHERE id=?',
    status, oneOf(b.payment, PAYMENTS, o.payment), b.tracking_no === undefined ? o.tracking_no : text(b.tracking_no, 80),
    b.notes === undefined ? o.notes : text(b.notes, 1000), oneOf(b.size, SIZES, o.size), Math.min(Math.max(0, num(b.discount, o.discount)), o.price * o.qty),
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
  // cells starting with = + - @ are prefixed with ' so Excel never runs them as formulas
  const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const line = (o) => [o.code, o.order_date, o.customer, o.phone, o.city, o.design, o.size, o.qty, o.price, o.discount, o.revenue, o.channel, o.affiliate, o.commission_flat, o.commission.toFixed(2), o.net_revenue.toFixed(2), o.status, o.payment, o.tracking_no]
    .map(cell).join(',');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="qalaika-orders.csv"');
  res.send('﻿' + [head.map(cell).join(','), ...rows.map(line)].join('\n'));
}));

/* ---------- production / batches ---------- */
const BATCH_F = ['design_id', 'fabric_metres', 'fabric_cost', 'tailor', 'embroidery_by', 'pieces_ordered', 'pieces_received', 'status', 'start_date', 'ready_date'];
const batchVals = (b) => BATCH_F.map((f) => {
  if (['design_id', 'fabric_metres', 'fabric_cost', 'pieces_ordered', 'pieces_received'].includes(f)) return Math.max(0, num(b[f]));
  if (f === 'status') return oneOf(b[f], STAGES, 'fabric_bought');
  if (f === 'start_date' || f === 'ready_date') return dateOr(b[f]);
  return text(b[f], 120);
});
app.get('/api/batches', wrap((req, res) => ok(res, q.all('SELECT b.*, d.name design, d.code design_code FROM batches b JOIN designs d ON d.id=b.design_id ORDER BY b.id DESC'))));
app.post('/api/batches', wrap((req, res) => {
  if (!q.get('SELECT id FROM designs WHERE id=?', req.body.design_id)) return bad(res, 'Choose a design');
  const r = q.run(`INSERT INTO batches (code,${BATCH_F.join(',')}) VALUES (?,${BATCH_F.map(() => '?').join(',')})`, nextCode('batches', 'BAT', 3), ...batchVals({ status: 'fabric_bought', ...req.body }));
  ok(res, { id: r.lastInsertRowid });
}));
app.put('/api/batches/:id', wrap((req, res) => {
  if (!q.get('SELECT id FROM designs WHERE id=?', req.body.design_id)) return bad(res, 'Choose a design');
  q.run(`UPDATE batches SET ${BATCH_F.map((f) => f + '=?').join(',')} WHERE id=?`, ...batchVals(req.body), req.params.id);
  ok(res, { ok: true });
}));
app.delete('/api/batches/:id', wrap((req, res) => { q.run('DELETE FROM batches WHERE id=?', req.params.id); ok(res, { ok: true }); }));

/* ---------- payouts ---------- */
app.get('/api/payouts', wrap((req, res) => ok(res, q.all('SELECT p.*, a.name affiliate, a.code affiliate_code, a.upi_id FROM payouts p JOIN affiliates a ON a.id=p.affiliate_id ORDER BY p.period DESC, p.id DESC'))));
app.post('/api/payouts/generate', adminOnly, wrap((req, res) => {
  const period = isMonth(req.body.period) ? req.body.period : today().slice(0, 7);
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
  q.run(`UPDATE payouts SET status='paid', paid_on=?, method=?, reference=? WHERE id=?`, today(), oneOf(req.body.method, ['UPI', 'Bank transfer'], 'UPI'), text(req.body.reference, 80), req.params.id);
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
  if (!isMonth(req.params.month)) return bad(res, 'Month must look like 2026-12');
  q.run('INSERT INTO targets (month,target_units,target_revenue) VALUES (?,?,?) ON CONFLICT(month) DO UPDATE SET target_units=excluded.target_units, target_revenue=excluded.target_revenue',
    req.params.month, Math.max(0, Math.round(num(req.body.target_units))), Math.max(0, num(req.body.target_revenue)));
  ok(res, { ok: true });
}));
app.get('/api/settings', wrap((req, res) => ok(res, getSettings())));

/* ---------- team logins ---------- */
const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,}$/i;
app.get('/api/users', adminOnly, wrap((req, res) => ok(res, q.all('SELECT id,name,email,role,must_change FROM users ORDER BY role, name'))));
// Add a member: the server makes a strong temporary password and shows it once.
app.post('/api/users', adminOnly, wrap((req, res) => {
  const b = req.body || {}, email = String(b.email || '').toLowerCase().trim();
  if (!b.name || !String(b.name).trim()) return bad(res, 'Enter a name');
  if (!EMAIL_RE.test(email)) return bad(res, 'Enter a valid email');
  if (q.get('SELECT 1 FROM users WHERE email=?', email)) return bad(res, 'This email already has a login');
  const temp = tempPassword();
  q.run('INSERT INTO users (name,email,password,role,must_change) VALUES (?,?,?,?,1)', text(b.name, 80).trim(), email, hash(temp), b.role === 'admin' ? 'admin' : 'team');
  ok(res, { ok: true, temp_password: temp });
}));
// Reset someone's password: new temporary password, old sessions stop working.
app.post('/api/users/:id/reset', adminOnly, wrap((req, res) => {
  const u = q.get('SELECT id FROM users WHERE id=?', req.params.id);
  if (!u) return bad(res, 'Not found', 404);
  if (u.id === req.user.id) return bad(res, 'Use "Change my password" for your own account');
  const temp = tempPassword();
  q.run('UPDATE users SET password=?, must_change=1 WHERE id=?', hash(temp), u.id);
  ok(res, { ok: true, temp_password: temp });
}));
app.delete('/api/users/:id', adminOnly, wrap((req, res) => {
  if (+req.params.id === req.user.id) return bad(res, 'You cannot remove yourself');
  q.run('UPDATE tasks SET assignee_id=NULL WHERE assignee_id=?', req.params.id);
  q.run('DELETE FROM users WHERE id=?', req.params.id); ok(res, { ok: true });
}));
app.post('/api/password', wrap((req, res) => {
  const u = q.get('SELECT * FROM users WHERE id=?', req.user.id), next = String(req.body.next || '');
  if (!verify(String(req.body.current || ''), u.password)) return bad(res, 'Current password is wrong');
  if (next.length < 8 || next.length > 128) return bad(res, 'New password must be 8 to 128 characters');
  if (!/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) return bad(res, 'Use letters and numbers in the password');
  if (next === String(req.body.current)) return bad(res, 'Choose a different password');
  if (next.toLowerCase().includes(u.email.split('@')[0].toLowerCase()) || /qalaika/i.test(next)) return bad(res, 'Do not use your name or "qalaika" in the password');
  q.run('UPDATE users SET password=?, must_change=0 WHERE id=?', hash(next), u.id);
  setSession(req, res, q.get('SELECT * FROM users WHERE id=?', u.id)); // keep this device signed in, log out the others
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

/* ---------- founder desk: what needs attention today ---------- */
app.get('/api/founder/today', wrap((req, res) => {
  const all = loadOrders(), now = Date.now(), t0 = today(), y0 = new Date(now - 864e5).toISOString().slice(0, 10), mon = t0.slice(0, 7);
  const sale = all.filter((o) => o.counted), sum = (l, f) => l.reduce((s, o) => s + f(o), 0);
  const days = (d) => Math.floor((now - Date.parse(d + 'T00:00:00Z')) / 864e5);
  const alerts = [], add = (level, text, page) => alerts.push({ level, text, page });
  const pending = all.filter((o) => o.status === 'pending'), oldPending = pending.filter((o) => days(o.order_date) >= 1);
  if (oldPending.length) add('high', `${oldPending.length} order${oldPending.length > 1 ? 's are' : ' is'} still Pending since ${days(oldPending[oldPending.length - 1].order_date)}+ day(s). Confirm or cancel ${oldPending.length > 1 ? 'them' : 'it'}.`, 'orders');
  const toShip = all.filter((o) => ['confirmed', 'in_production'].includes(o.status) && days(o.order_date) >= 5);
  if (toShip.length) add('high', `${toShip.length} order${toShip.length > 1 ? 's' : ''} confirmed 5+ days ago and not shipped yet.`, 'orders');
  const noTrack = all.filter((o) => o.status === 'shipped' && !o.tracking_no);
  if (noTrack.length) add('med', `${noTrack.length} shipped order${noTrack.length > 1 ? 's have' : ' has'} no tracking number.`, 'orders');
  const designs = q.all("SELECT * FROM designs WHERE status IN ('live','sold_out')");
  for (const d of designs) {
    if (!d.batch_size) continue;
    const sold = sale.filter((o) => o.design_id === d.id).reduce((s, o) => s + o.qty, 0), left = d.batch_size - sold;
    if (left <= 0 && d.status === 'live') add('high', `${d.name} is sold out but still marked Live.`, 'designs');
    else if (left > 0 && left <= 5) add('med', `${d.name}: only ${left} piece${left > 1 ? 's' : ''} left. Plan the next batch.`, 'production');
  }
  const open = q.all("SELECT * FROM tasks WHERE status IN ('todo','in_progress')"), overdue = open.filter((t) => t.deadline && Date.parse(t.deadline) < now);
  if (overdue.length) add('high', `${overdue.length} team task${overdue.length > 1 ? 's are' : ' is'} overdue.`, 'tasks');
  const waiting = q.get("SELECT COUNT(*) n FROM tasks WHERE status='submitted'").n;
  if (waiting) add('med', `${waiting} finished task${waiting > 1 ? 's are' : ' is'} waiting for your approval.`, 'tasks');
  const due = q.get("SELECT COALESCE(SUM(amount),0) v, COUNT(*) n FROM payouts WHERE status='due'");
  if (due.n) add('med', `Affiliate commission to pay: Rs ${Math.round(due.v).toLocaleString('en-IN')} (${due.n} payout${due.n > 1 ? 's' : ''}).`, 'payouts');
  const needs = q.get('SELECT COUNT(*) n FROM ig_contacts WHERE needs_human=1').n;
  if (needs) add('high', `${needs} Instagram chat${needs > 1 ? 's need' : ' needs'} you (the AI did not answer on purpose).`, 'instagram');
  // month target pace
  const tg = q.get('SELECT * FROM targets WHERE month=?', mon), monthUnits = sum(sale.filter((o) => o.order_date.startsWith(mon)), (o) => o.qty);
  let target = null;
  if (tg && tg.target_units) {
    const dim = new Date(+mon.slice(0, 4), +mon.slice(5, 7), 0).getDate(), day = +t0.slice(8), expected = Math.round(tg.target_units * day / dim);
    target = { units: monthUnits, target: tg.target_units, expected_by_today: expected, pct: Math.round(monthUnits / tg.target_units * 100) };
    if (monthUnits < expected * 0.7) add('med', `Behind the monthly target: ${monthUnits} of ${tg.target_units} pieces (should be near ${expected} by today).`, 'targets');
  }
  const order = { high: 0, med: 1, low: 2 };
  alerts.sort((a, b) => order[a.level] - order[b.level]);
  const monthSale = sale.filter((o) => o.order_date.startsWith(mon)), top = {};
  monthSale.forEach((o) => { top[o.design] = (top[o.design] || 0) + o.qty; });
  const topDesign = Object.entries(top).sort((a, b) => b[1] - a[1])[0];
  ok(res, {
    today: { revenue: sum(sale.filter((o) => o.order_date === t0), (o) => o.revenue), orders: sale.filter((o) => o.order_date === t0).length },
    yesterday: { revenue: sum(sale.filter((o) => o.order_date === y0), (o) => o.revenue) },
    week: { revenue: sum(sale.filter((o) => days(o.order_date) < 7), (o) => o.revenue), orders: sale.filter((o) => days(o.order_date) < 7).length },
    month: { revenue: sum(monthSale, (o) => o.revenue), profit: sum(monthSale, (o) => o.profit), orders: monthSale.length, units: sum(monthSale, (o) => o.qty), top_design: topDesign ? { name: topDesign[0], units: topDesign[1] } : null },
    to_ship: all.filter((o) => ['confirmed', 'in_production'].includes(o.status)).length, pending: pending.length,
    savings: q.get("SELECT COALESCE(SUM(CASE WHEN kind='saved' THEN amount ELSE -amount END),0) v FROM savings").v,
    target, alerts, recent: all.slice(0, 5).map((o) => ({ id: o.id, code: o.code, customer: o.customer, design: o.design, revenue: o.revenue, status: o.status, order_date: o.order_date })),
  });
}));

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
    nextCode('tasks', 'TSK', 3), String(b.title).trim().slice(0, 200), text(b.description, 2000), b.assignee_id, req.user.id, nowIso(), isoOr(b.deadline),
    Math.max(0, Math.round(num(b.base_points, 10))), ['low', 'normal', 'high'].includes(b.priority) ? b.priority : 'normal', 'todo');
  ok(res, taskById(r.lastInsertRowid));
}));
app.put('/api/tasks/:id', adminOnly, wrap((req, res) => {
  const t = taskById(req.params.id); if (!t) return bad(res, 'Not found', 404);
  const b = req.body || {};
  if (b.assignee_id && !q.get('SELECT id FROM users WHERE id=?', b.assignee_id)) return bad(res, 'Choose who the task is for');
  q.run('UPDATE tasks SET title=?, description=?, assignee_id=?, deadline=?, base_points=?, priority=? WHERE id=?',
    String(b.title || t.title).trim().slice(0, 200), b.description === undefined ? t.description : text(b.description, 2000), b.assignee_id || t.assignee_id, b.deadline === undefined ? t.deadline : isoOr(b.deadline),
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
  q.run("UPDATE tasks SET status='submitted', submitted_at=?, submit_note=? WHERE id=?", nowIso(), text(req.body && req.body.note, 1000), t.id);
  ok(res, taskById(t.id));
}));
app.post('/api/tasks/:id/approve', adminOnly, wrap((req, res) => {
  const t = taskById(req.params.id); if (!t) return bad(res, 'Not found', 404);
  if (t.status !== 'submitted') return bad(res, 'Only submitted tasks can be approved');
  const sc = scoreTask(t, t.submitted_at), b = req.body || {};
  const pts = b.points === '' || b.points == null ? sc.points : Math.max(-1000, Math.min(1000, Math.round(num(b.points, sc.points))));
  q.run("UPDATE tasks SET status='approved', approved_at=?, admin_note=?, awarded_points=?, outcome=?, bonus=?, penalty=?, days_late=? WHERE id=?",
    nowIso(), text(b.note, 1000), pts, sc.outcome, sc.bonus, sc.penalty, sc.days_late, t.id);
  ok(res, taskById(t.id));
}));
app.post('/api/tasks/:id/reject', adminOnly, wrap((req, res) => {
  const t = taskById(req.params.id); if (!t) return bad(res, 'Not found', 404);
  if (t.status !== 'submitted') return bad(res, 'Only submitted tasks can be sent back');
  q.run("UPDATE tasks SET status='in_progress', submitted_at=NULL, admin_note=? WHERE id=?", text(req.body && req.body.note, 1000) || 'Please redo.', t.id);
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
const SAVING_CATS = ['Business fund', 'Emergency', 'Investment', 'Personal', 'Other'];
const savingVals = (b) => {
  const amt = num(b.amount);
  if (amt <= 0 || amt > 1e9) throw userError('Enter an amount above 0');
  return [dateOr(b.entry_date, today()), amt, b.kind === 'used' ? 'used' : 'saved', oneOf(b.category, SAVING_CATS, 'Business fund'), text(b.note, 300)];
};
app.get('/api/savings', wrap((req, res) => ok(res, q.all('SELECT * FROM savings ORDER BY entry_date DESC, id DESC'))));
app.post('/api/savings', wrap((req, res) => {
  const r = q.run('INSERT INTO savings (entry_date,amount,kind,category,note,created_by) VALUES (?,?,?,?,?,?)', ...savingVals(req.body || {}), req.user.id);
  ok(res, q.get('SELECT * FROM savings WHERE id=?', r.lastInsertRowid));
}));
app.put('/api/savings/:id', wrap((req, res) => {
  q.run('UPDATE savings SET entry_date=?, amount=?, kind=?, category=?, note=? WHERE id=?', ...savingVals(req.body || {}), req.params.id);
  ok(res, { ok: true });
}));
app.delete('/api/savings/:id', wrap((req, res) => { q.run('DELETE FROM savings WHERE id=?', req.params.id); ok(res, { ok: true }); }));

app.use('/api', (req, res) => bad(res, 'Not found', 404));
// Last stop for errors (bad JSON, too-big uploads...): short message, never a stack trace.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.code === 'LIMIT_FILE_SIZE') return bad(res, 'Image is too big (max 6 MB)', 413);
  if (err.type === 'entity.too.large') return bad(res, 'Request is too big', 413);
  if (err.type === 'entity.parse.failed' || err.status === 400) return bad(res, 'Bad request', 400);
  console.error(err); bad(res, 'Something went wrong. Please try again.', 500);
});

module.exports = app;
module.exports.insta = insta;
