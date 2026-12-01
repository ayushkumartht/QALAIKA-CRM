// Instagram Studio: connect an Instagram professional account (Instagram Business Login),
// track growth, read and answer DMs, and run auto-replies for DMs and comments.
// Official API: graph.instagram.com, v27.0. Needs these Vercel environment variables:
//   IG_APP_ID, IG_APP_SECRET  (Meta app > Instagram > API setup with Instagram login)
//   IG_VERIFY_TOKEN           (any secret text, also typed into the webhook setup in Meta)
//   PUBLIC_URL (optional)     (e.g. https://your-project.vercel.app, used for the login redirect)
const crypto = require('crypto');

const V = 'v27.0';
const G = 'https://graph.instagram.com';
const SCOPES = ['instagram_business_basic', 'instagram_business_manage_messages', 'instagram_business_manage_comments', 'instagram_business_manage_insights'];
const WEBHOOK_FIELDS = 'messages,comments';
const DAY = 864e5;

module.exports = function instagram({ q, ok, bad, wrap, userError, text, adminOnly }) {
  const env = () => ({ id: process.env.IG_APP_ID || '', secret: process.env.IG_APP_SECRET || '', verify: process.env.IG_VERIFY_TOKEN || '' });
  const configured = () => { const e = env(); return !!(e.id && e.secret && e.verify); };
  const baseUrl = (req) => (process.env.PUBLIC_URL || `${String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0]}://${req.headers['x-forwarded-host'] || req.headers.host}`).replace(/\/$/, '');
  const redirectUri = (req) => baseUrl(req) + '/api/ig/callback';

  /* ---------- small key-value store + encrypted token ---------- */
  const kvGet = (k, d = null) => { const r = q.get('SELECT value FROM ig_kv WHERE key=?', k); try { return r ? JSON.parse(r.value) : d; } catch (e) { return d; } };
  const kvSet = (k, v) => q.run('INSERT INTO ig_kv (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, JSON.stringify(v));
  const ai = require('./ai')({ q, kvGet, kvSet, userError });
  // The token is encrypted with a key made from IG_APP_SECRET, which lives only in Vercel settings, never in the database.
  const tokenKey = () => crypto.createHash('sha256').update('qalaika-ig-token|' + env().secret).digest();
  const enc = (t) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', tokenKey(), iv); const out = Buffer.concat([c.update(t, 'utf8'), c.final()]); return [iv, c.getAuthTag(), out].map((b) => b.toString('base64')).join('.'); };
  const dec = (s) => { const [iv, tag, out] = String(s).split('.').map((b) => Buffer.from(b, 'base64')); const d = crypto.createDecipheriv('aes-256-gcm', tokenKey(), iv); d.setAuthTag(tag); return Buffer.concat([d.update(out), d.final()]).toString('utf8'); };
  const account = () => kvGet('account');
  const token = () => { const a = account(); if (!a) throw userError('Instagram is not connected yet'); try { return dec(a.token); } catch (e) { throw userError('Saved Instagram login cannot be read (app secret changed?). Please connect again.'); } };

  /* ---------- Instagram API helper ---------- */
  async function ig(path, { method = 'GET', params = {}, body, bearer } = {}) {
    const u = new URL(path.startsWith('http') ? path : `${G}/${V}/${path}`);
    for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
    const headers = {};
    if (bearer) headers.Authorization = 'Bearer ' + bearer;
    let b;
    if (body instanceof URLSearchParams) b = body;
    else if (body) { headers['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
    const r = await fetch(u, { method, headers, body: b, signal: AbortSignal.timeout(9000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error || j.error_message) {
      const msg = (j.error && (j.error.error_user_msg || j.error.message)) || j.error_message || `Instagram error ${r.status}`;
      throw userError('Instagram: ' + String(msg).slice(0, 200));
    }
    return j;
  }

  /* ---------- connect / refresh ---------- */
  async function refreshIfNeeded() {
    const a = account(); if (!a) return;
    const age = Date.now() - (a.token_at || 0), left = (a.token_expires || 0) - Date.now();
    if (age < DAY || left > 20 * DAY) return; // Instagram allows refresh after 24h; refresh when < 20 days left
    const r = await ig(`${G}/refresh_access_token`, { params: { grant_type: 'ig_refresh_token', access_token: token() } });
    kvSet('account', { ...a, token: enc(r.access_token), token_at: Date.now(), token_expires: Date.now() + (r.expires_in || 5184000) * 1000 });
  }

  /* ---------- sync: profile + insights + posts (cached) ---------- */
  const ACCOUNT_METRICS = ['reach', 'views', 'accounts_engaged', 'total_interactions', 'likes', 'comments', 'shares', 'saves', 'replies', 'profile_links_taps'];
  async function sync() {
    await refreshIfNeeded();
    const a = account(), tk = token(), errors = [];
    const me = await ig('me', { params: { fields: 'id,user_id,username,name,account_type,profile_picture_url,followers_count,follows_count,media_count', access_token: tk } });
    kvSet('account', { ...account(), username: me.username, name: me.name, picture: me.profile_picture_url, account_type: me.account_type });
    const id = a.ig_user_id, until = Math.floor(Date.now() / 1000), since = until - 28 * 86400;
    const ins = (metric, extra = {}) => ig(`${id}/insights`, { params: { metric, period: 'day', metric_type: 'total_value', since, until, access_token: tk, ...extra } });
    const [totalsR, followsR, reachR, mediaR] = await Promise.all([
      Promise.allSettled(ACCOUNT_METRICS.map((m) => ins(m))),
      ins('follows_and_unfollows', { breakdown: 'follow_type' }).catch((e) => ({ error: e.message })),
      ig(`${id}/insights`, { params: { metric: 'reach', period: 'day', metric_type: 'time_series', since, until, access_token: tk } }).catch((e) => ({ error: e.message })),
      ig(`${id}/media`, { params: { fields: 'id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count', limit: 12, access_token: tk } }).catch((e) => ({ error: e.message })),
    ]);
    const totals = {};
    totalsR.forEach((r, i) => {
      if (r.status === 'fulfilled') { const d = (r.value.data || [])[0]; totals[ACCOUNT_METRICS[i]] = d && d.total_value ? d.total_value.value : null; }
      else { totals[ACCOUNT_METRICS[i]] = null; errors.push(ACCOUNT_METRICS[i] + ': ' + r.reason.message); }
    });
    let follows = null;
    if (!followsR.error) {
      const res = (((followsR.data || [])[0] || {}).total_value || {}).breakdowns;
      const rows = (res && res[0] && res[0].results) || [];
      const pick = (k) => (rows.find((x) => (x.dimension_values || [])[0] === k) || {}).value || 0;
      follows = { follows: pick('FOLLOWER'), unfollows: pick('NON_FOLLOWER') };
    } else errors.push('follows: ' + followsR.error + ' (needs 100+ followers)');
    const reachDaily = reachR.error ? [] : (((reachR.data || [])[0] || {}).values || []).map((v) => ({ date: String(v.end_time).slice(0, 10), value: v.value }));
    if (reachR.error) errors.push('daily reach: ' + reachR.error);
    let media = [];
    if (!mediaR.error) {
      media = (mediaR.data || []).filter((m) => m.media_product_type !== 'STORY');
      const mi = await Promise.allSettled(media.map((m) => ig(`${m.id}/insights`, { params: { metric: 'reach,views,likes,comments,shares,saved,total_interactions', access_token: tk } })));
      media = media.map((m, i) => {
        const s = {};
        if (mi[i].status === 'fulfilled') for (const d of mi[i].value.data || []) s[d.name] = d.values ? (d.values[0] || {}).value : (d.total_value || {}).value;
        return {
          id: m.id, caption: (m.caption || '').slice(0, 300), type: m.media_product_type || m.media_type, permalink: m.permalink, timestamp: m.timestamp,
          image: m.thumbnail_url || (m.media_type === 'VIDEO' ? null : m.media_url),
          likes: s.likes ?? m.like_count ?? 0, comments: s.comments ?? m.comments_count ?? 0,
          reach: s.reach ?? null, views: s.views ?? null, shares: s.shares ?? null, saved: s.saved ?? null, interactions: s.total_interactions ?? null,
        };
      });
    } else errors.push('posts: ' + mediaR.error);
    const today = new Date().toISOString().slice(0, 10);
    q.run('INSERT INTO ig_snapshots (date,followers,follows,media_count) VALUES (?,?,?,?) ON CONFLICT(date) DO UPDATE SET followers=excluded.followers, follows=excluded.follows, media_count=excluded.media_count',
      today, me.followers_count ?? null, me.follows_count ?? null, me.media_count ?? null);
    const cache = { synced_at: new Date().toISOString(), profile: { username: me.username, name: me.name, picture: me.profile_picture_url, followers: me.followers_count, follows: me.follows_count, media_count: me.media_count }, totals, follows, reachDaily, media, errors };
    kvSet('cache', cache);
    trace({ kind: 'insights', route: 'sync', input: `@${me.username}`, detail: `Read ${me.followers_count ?? '?'} followers, reach ${totals.reach ?? '?'}, ${media.length} posts${errors.length ? ` (${errors.length} metric(s) unavailable)` : ''}`, status: errors.length ? 'warn' : 'ok' });
    return cache;
  }

  /* ---------- automations ---------- */
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const kws = (r) => String(r.keywords || '').split(',').map(norm).filter(Boolean);
  const hit = (r, t) => kws(r).some((k) => (r.match_type === 'exact' ? t === k : t.includes(k)));
  function pickRule(trigger, txt, { firstTime = false, mediaId = null } = {}) {
    const rules = q.all('SELECT * FROM ig_rules WHERE enabled=1 ORDER BY id');
    const t = norm(txt);
    if (trigger === 'comment') return rules.find((r) => r.trigger === 'comment_keyword' && (!r.media_id || r.media_id === mediaId) && (!kws(r).length || hit(r, t)));
    return rules.find((r) => r.trigger === 'dm_keyword' && hit(r, t))
      || (firstTime && rules.find((r) => r.trigger === 'dm_welcome'))
      || rules.find((r) => r.trigger === 'dm_any');
  }
  const fill = (tpl, vars) => String(tpl || '').replace(/\{(username)\}/g, (m, k) => vars[k] || 'there');
  const bytesOk = (s) => Buffer.byteLength(s, 'utf8') <= 1000;
  const logMsg = (o) => q.run(`INSERT OR IGNORE INTO ig_messages (ig_mid,contact_id,direction,kind,text,at,rule_id,status,error,media_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    o.mid || null, String(o.contact), o.direction, o.kind || 'dm', text(o.text, 2000), o.at || new Date().toISOString(), o.rule_id || null, o.status || 'ok', o.error || null, o.media_id || null);
  const touchContact = (id, fields) => {
    q.run('INSERT INTO ig_contacts (id, first_seen) VALUES (?,?) ON CONFLICT(id) DO NOTHING', String(id), new Date().toISOString());
    if (fields.username) q.run('UPDATE ig_contacts SET username=? WHERE id=?', fields.username, String(id));
    if (fields.last_in_at) q.run('UPDATE ig_contacts SET last_in_at=? WHERE id=?', fields.last_in_at, String(id));
  };

  async function send(recipient, msg, meta) {
    const a = account();
    try {
      const r = await ig(`${a.ig_user_id}/messages`, { method: 'POST', bearer: token(), body: { recipient, message: { text: msg } } });
      logMsg({ ...meta, mid: r.message_id, contact: meta.contact || r.recipient_id, direction: 'out', text: msg, status: 'ok' });
      return r;
    } catch (e) {
      logMsg({ ...meta, mid: null, direction: 'out', text: msg, status: 'failed', error: e.message });
      throw e;
    }
  }

  // Every decision the system makes is written to ig_trace, so the "Brain" window can show what it saw, thought and did.
  const trace = (o) => {
    q.run('INSERT INTO ig_trace (at,kind,contact_id,input,route,detail,output,ms,status) VALUES (?,?,?,?,?,?,?,?,?)',
      new Date().toISOString(), o.kind, o.contact ? String(o.contact) : null, text(o.input, 400), o.route, text(o.detail, 300), text(o.output, 600), Math.round(o.ms || 0), o.status || 'ok');
    if (Math.random() < 0.05) q.run('DELETE FROM ig_trace WHERE id < (SELECT MAX(id) FROM ig_trace) - 800');
  };
  const flag = (id, reason) => q.run('UPDATE ig_contacts SET needs_human=1, handoff_reason=? WHERE id=?', text(reason, 200), String(id));
  // AI reply: only from your catalogue and notes. Anything unsure, upset or about orders/refunds goes to a person ("Needs you").
  async function aiAnswer(contact, txt) {
    const A = ai.settings(), t0 = Date.now(), T = (route, detail, extra = {}) => trace({ kind: 'dm', contact, input: txt, route, detail, ms: Date.now() - t0, ...extra });
    if (ai.todayCount() >= A.daily_cap) { flag(contact, 'AI daily limit reached'); return T('ai_cap', 'Daily AI limit reached, handed to a person', { status: 'warn' }); }
    if (ai.contactCount(contact) >= 6) { flag(contact, 'Many AI replies to this person today. Please take over.'); return T('ai_cap', 'Already 6 AI replies to this person today', { status: 'warn' }); }
    let out;
    try { out = await ai.dmReply(contact, txt); }
    catch (e) { logMsg({ contact, direction: 'out', kind: 'ai', text: '', status: 'failed', error: e.message }); flag(contact, 'AI problem: ' + e.message); return T('ai_error', e.message, { status: 'fail' }); }
    if (out.handoff || !bytesOk(out.reply)) { flag(contact, out.reason || 'Needs a person'); return T('ai_handoff', out.reason || 'AI was not sure, handed to a person', { status: 'warn' }); }
    q.run('UPDATE ig_contacts SET needs_human=0, handoff_reason=NULL WHERE id=?', contact);
    try { await send({ id: contact }, out.reply, { contact, kind: 'ai' }); T('ai_reply', 'AI answered from catalogue and brand notes', { output: out.reply }); }
    catch (e) { T('ai_reply', 'Instagram refused the send: ' + e.message, { output: out.reply, status: 'fail' }); }
  }

  async function onMessage(a, m) {
    if (!m.message || m.message.is_deleted) return;
    const echo = !!m.message.is_echo, contact = String(echo ? m.recipient.id : m.sender.id);
    if (!echo && contact === String(a.ig_user_id)) return;
    const at = new Date(m.timestamp || Date.now()).toISOString();
    const known = q.get('SELECT 1 FROM ig_messages WHERE contact_id=? AND direction=? LIMIT 1', contact, 'in');
    const r = logMsg({ mid: m.message.mid, contact, direction: echo ? 'out' : 'in', kind: 'dm', text: m.message.text || (m.message.attachments ? '[attachment]' : ''), at, status: echo ? 'phone' : 'ok' });
    if (!r.changes) return; // Instagram sent the same event twice
    touchContact(contact, echo ? {} : { last_in_at: at });
    if (echo) { q.run('UPDATE ig_contacts SET needs_human=0 WHERE id=?', contact); return; } // we (or a person in the Instagram app) already replied
    const input = m.message.text || '[attachment]', T = (route, detail, extra = {}) => trace({ kind: 'dm', contact, input, route, detail, ...extra });
    if (!kvGet('auto_on', true)) return T('dm_paused', 'Automation is paused, left for you', { status: 'warn' });
    if (!m.message.text) return T('dm_noinput', 'Not text (photo/voice/sticker), left for you', { status: 'warn' });
    const useAI = ai.settings().enabled && ai.configured();
    let rule = pickRule('dm', m.message.text, { firstTime: !known && !useAI }); // with AI on, the AI greets, so the welcome rule is skipped
    if (rule && rule.trigger === 'dm_any' && useAI) rule = null; // AI replaces the generic fallback
    if (!rule) { if (useAI) { await aiAnswer(contact, m.message.text); return; } return T('dm_nomatch', 'No rule matched and AI is off, left for you', { status: 'warn' }); }
    // the same rule answers the same person at most once every 6 hours (no reply loops, no spam)
    if (q.get("SELECT 1 FROM ig_messages WHERE contact_id=? AND rule_id=? AND direction='out' AND at > ? LIMIT 1", contact, rule.id, new Date(Date.now() - 6 * 36e5).toISOString())) return T('rule_skip', `Rule "${rule.name}" already answered this person in the last 6 hours`, { status: 'warn' });
    const reply = fill(rule.reply_text, {});
    try { await send({ id: contact }, reply, { contact, kind: 'auto', rule_id: rule.id }); T(rule.trigger === 'dm_welcome' ? 'welcome_reply' : 'rule_reply', `Matched rule "${rule.name}"`, { output: reply }); }
    catch (e) { T('rule_reply', `Rule "${rule.name}" matched but Instagram refused the send: ${e.message}`, { output: reply, status: 'fail' }); }
    q.run('UPDATE ig_rules SET hits=hits+1 WHERE id=?', rule.id);
  }

  async function onComment(a, v) {
    const cid = String(v.id || v.comment_id || ''), from = v.from || {};
    if (!cid || String(from.id) === String(a.ig_user_id) || from.username === a.username) return; // ignore our own comments
    const mediaId = v.media && v.media.id ? String(v.media.id) : null;
    const r = logMsg({ mid: 'c_' + cid, contact: from.id || 'unknown', direction: 'in', kind: 'comment', text: v.text, media_id: mediaId });
    if (!r.changes) return;
    if (from.id) touchContact(from.id, { username: from.username });
    const T = (route, detail, extra = {}) => trace({ kind: 'comment', contact: from.id, input: v.text, route, detail, ...extra });
    if (!kvGet('auto_on', true)) return T('comment_paused', 'Automation is paused', { status: 'warn' });
    const rule = pickRule('comment', v.text, { mediaId });
    if (!rule || !rule.dm_text) return T('comment_nomatch', 'No comment rule matched, nothing sent', { status: 'warn' });
    if (q.get('SELECT 1 FROM ig_comment_replies WHERE comment_id=?', cid)) return T('comment_nomatch', 'This comment was already answered (Instagram allows one DM per comment)', { status: 'warn' });
    q.run('INSERT INTO ig_comment_replies (comment_id, at) VALUES (?,?)', cid, new Date().toISOString());
    const dm = fill(rule.dm_text, { username: from.username });
    try { await send({ comment_id: cid }, dm, { contact: from.id || 'unknown', kind: 'private_reply', rule_id: rule.id, media_id: mediaId }); T('comment_dm', `Comment matched rule "${rule.name}", sent a private DM`, { output: dm }); }
    catch (e) { T('comment_dm', `Rule "${rule.name}" matched but Instagram refused the DM: ${e.message}`, { output: dm, status: 'fail' }); }
    q.run('UPDATE ig_rules SET hits=hits+1 WHERE id=?', rule.id);
  }

  /* ================= routes ================= */
  // Public (no login): Instagram webhook. Register BEFORE the login check.
  function publicRoutes(app) {
    // Vercel Cron calls this once a day with "Authorization: Bearer <CRON_SECRET>"
    app.get('/api/cron/daily', wrap(async (req, res) => {
      const secret = process.env.CRON_SECRET || '', got = String(req.headers.authorization || ''), want = 'Bearer ' + secret;
      if (!secret || got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) return res.status(401).end();
      await daily();
      res.json({ ok: true });
    }));
    app.get('/api/ig/webhook', (req, res) => {
      const e = env();
      if (configured() && req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === e.verify) return res.status(200).send(String(req.query['hub.challenge'] || ''));
      res.status(403).send('Forbidden');
    });
    app.post('/api/ig/webhook', wrap(async (req, res) => {
      if (!configured()) return res.status(404).end();
      const sig = String(req.headers['x-hub-signature-256'] || '').replace(/^sha256=/, '');
      const want = crypto.createHmac('sha256', env().secret).update(req.rawBody || Buffer.alloc(0)).digest('hex');
      if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return res.status(401).end();
      const a = account(), body = req.body || {};
      if (a && body.object === 'instagram') {
        for (const e of body.entry || []) {
          if (![String(a.ig_user_id), String(a.app_scoped_id)].includes(String(e.id))) continue;
          for (const m of e.messaging || []) await onMessage(a, m).catch((err) => console.error('ig dm', err.message));
          for (const c of e.changes || []) if (c.field === 'comments') await onComment(a, c.value || {}).catch((err) => console.error('ig comment', err.message));
        }
      }
      res.status(200).send('EVENT_RECEIVED');
    }));
  }

  // Admin only (registered after the login check; the team guard already blocks non-admins)
  function adminRoutes(app) {
    app.use('/api/ig', adminOnly);
    app.get('/api/ig/status', wrap((req, res) => {
      const a = account(), e = env();
      ok(res, {
        configured: configured(), missing: [!e.id && 'IG_APP_ID', !e.secret && 'IG_APP_SECRET', !e.verify && 'IG_VERIFY_TOKEN'].filter(Boolean),
        connected: !!a, account: a && { username: a.username, name: a.name, picture: a.picture, connected_at: a.connected_at, token_expires: a.token_expires, webhooks: a.webhooks },
        redirect_uri: redirectUri(req), webhook_url: baseUrl(req) + '/api/ig/webhook', auto_on: kvGet('auto_on', true),
      });
    }));
    app.get('/api/ig/connect', wrap((req, res) => {
      if (!configured()) return bad(res, 'Add IG_APP_ID, IG_APP_SECRET and IG_VERIFY_TOKEN in Vercel first');
      const state = crypto.randomBytes(16).toString('hex');
      res.setHeader('Set-Cookie', `igst=${state}; HttpOnly; Path=/api/ig; SameSite=Lax; Max-Age=600${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`);
      const u = new URL('https://www.instagram.com/oauth/authorize');
      u.searchParams.set('client_id', env().id); u.searchParams.set('redirect_uri', redirectUri(req));
      u.searchParams.set('response_type', 'code'); u.searchParams.set('scope', SCOPES.join(',')); u.searchParams.set('state', state);
      res.redirect(u.toString());
    }));
    app.get('/api/ig/callback', wrap(async (req, res) => {
      const back = (msg) => res.redirect('/instagram.html' + (msg ? '?error=' + encodeURIComponent(msg) : '?connected=1'));
      const cookie = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith('igst='));
      if (!cookie || cookie.slice(5) !== String(req.query.state || '')) return back('Login expired or was not started here. Try again.');
      if (req.query.error) return back(String(req.query.error_description || req.query.error).slice(0, 150));
      const code = String(req.query.code || '').replace(/#_$/, '');
      if (!code) return back('No code from Instagram');
      try {
        const e = env();
        const body = new URLSearchParams({ client_id: e.id, client_secret: e.secret, grant_type: 'authorization_code', redirect_uri: redirectUri(req), code });
        const short = await ig('https://api.instagram.com/oauth/access_token', { method: 'POST', body });
        const s = short.data ? short.data[0] : short;
        const long = await ig(`${G}/access_token`, { params: { grant_type: 'ig_exchange_token', client_secret: e.secret, access_token: s.access_token } });
        const me = await ig('me', { params: { fields: 'id,user_id,username,name,profile_picture_url', access_token: long.access_token } });
        kvSet('account', {
          ig_user_id: String(me.user_id || s.user_id), app_scoped_id: String(me.id), username: me.username, name: me.name, picture: me.profile_picture_url,
          token: enc(long.access_token), token_at: Date.now(), token_expires: Date.now() + (long.expires_in || 5184000) * 1000, connected_at: new Date().toISOString(), webhooks: false,
        });
        try { // turn on DM + comment notifications for this account
          await ig(`${me.user_id || 'me'}/subscribed_apps`, { method: 'POST', params: { subscribed_fields: WEBHOOK_FIELDS, access_token: long.access_token } });
          kvSet('account', { ...account(), webhooks: true });
        } catch (err) { console.error('ig subscribe', err.message); }
        await sync().catch((err) => console.error('ig first sync', err.message));
        res.setHeader('Set-Cookie', 'igst=; Path=/api/ig; Max-Age=0');
        back();
      } catch (err) { back(err.expose ? err.message : 'Could not connect Instagram'); }
    }));
    app.post('/api/ig/disconnect', wrap((req, res) => { q.run("DELETE FROM ig_kv WHERE key IN ('account','cache')"); ok(res, { ok: true }); }));
    app.post('/api/ig/subscribe', wrap(async (req, res) => {
      const a = account(); if (!a) return bad(res, 'Connect Instagram first');
      await ig(`${a.ig_user_id}/subscribed_apps`, { method: 'POST', params: { subscribed_fields: WEBHOOK_FIELDS, access_token: token() } });
      kvSet('account', { ...a, webhooks: true }); ok(res, { ok: true });
    }));
    app.post('/api/ig/sync', wrap(async (req, res) => ok(res, await sync())));
    app.get('/api/ig/overview', wrap(async (req, res) => {
      let cache = kvGet('cache');
      if (account() && (!cache || Date.now() - Date.parse(cache.synced_at) > 6 * 36e5)) cache = await sync().catch(() => cache); // auto refresh every 6h
      const since = new Date(Date.now() - 30 * DAY).toISOString();
      const c = (where) => q.get(`SELECT COUNT(*) n FROM ig_messages WHERE at > ? AND ${where}`, since).n;
      ok(res, {
        cache, snapshots: q.all('SELECT * FROM ig_snapshots ORDER BY date'),
        auto: { dms_in: c("direction='in' AND kind='dm'"), comments_in: c("direction='in' AND kind='comment'"), auto_sent: c("direction='out' AND kind IN ('auto','private_reply','ai') AND status='ok'"), ai_sent: c("direction='out' AND kind='ai' AND status='ok'"), needs_you: q.get('SELECT COUNT(*) n FROM ig_contacts WHERE needs_human=1').n, failed: c("direction='out' AND status='failed'"), people: q.get("SELECT COUNT(DISTINCT contact_id) n FROM ig_messages WHERE at > ? AND direction='in'", since).n },
      });
    }));
    // automations
    const TRIGGERS = ['dm_keyword', 'dm_welcome', 'dm_any', 'comment_keyword'];
    const ruleVals = (b) => {
      const trigger = TRIGGERS.includes(b.trigger) ? b.trigger : 'dm_keyword';
      const reply = text(b.reply_text, 1000), dm = text(b.dm_text, 1000);
      if (trigger === 'comment_keyword' ? !dm : !reply) throw userError('Write the reply message');
      if ((reply && !bytesOk(reply)) || (dm && !bytesOk(dm))) throw userError('Reply is too long for Instagram (max 1000 bytes)');
      if (trigger === 'dm_keyword' && !String(b.keywords || '').trim()) throw userError('Add at least one keyword');
      return [text(b.name, 80) || 'Automation', trigger, text(b.keywords, 300), b.match_type === 'exact' ? 'exact' : 'contains', reply, dm, text(b.media_id, 40), b.enabled === 0 || b.enabled === '0' || b.enabled === false ? 0 : 1];
    };
    app.get('/api/ig/rules', wrap((req, res) => ok(res, q.all('SELECT * FROM ig_rules ORDER BY id'))));
    app.post('/api/ig/rules', wrap((req, res) => {
      const r = q.run('INSERT INTO ig_rules (name,trigger,keywords,match_type,reply_text,dm_text,media_id,enabled,hits,created_at) VALUES (?,?,?,?,?,?,?,?,0,?)', ...ruleVals(req.body || {}), new Date().toISOString());
      ok(res, q.get('SELECT * FROM ig_rules WHERE id=?', r.lastInsertRowid));
    }));
    app.put('/api/ig/rules/:id', wrap((req, res) => {
      q.run('UPDATE ig_rules SET name=?,trigger=?,keywords=?,match_type=?,reply_text=?,dm_text=?,media_id=?,enabled=? WHERE id=?', ...ruleVals(req.body || {}), req.params.id);
      ok(res, { ok: true });
    }));
    app.delete('/api/ig/rules/:id', wrap((req, res) => { q.run('DELETE FROM ig_rules WHERE id=?', req.params.id); ok(res, { ok: true }); }));
    app.post('/api/ig/auto', wrap((req, res) => { kvSet('auto_on', !!(req.body && req.body.on)); ok(res, { auto_on: kvGet('auto_on', true) }); }));
    app.post('/api/ig/test', wrap((req, res) => { // "which automation would answer this?" (sends nothing)
      const b = req.body || {}, r = pickRule(b.kind === 'comment' ? 'comment' : 'dm', b.text, { firstTime: !!b.first });
      ok(res, { rule: r ? { id: r.id, name: r.name, reply: r.trigger === 'comment_keyword' ? fill(r.dm_text, { username: 'username' }) : r.reply_text } : null });
    }));
    /* ---------- AI (Groq) ---------- */
    const reportData = () => {
      const c = kvGet('cache');
      if (!c) throw userError('Connect Instagram and press Sync first');
      const since = new Date(Date.now() - 30 * DAY).toISOString(), n = (w) => q.get(`SELECT COUNT(*) n FROM ig_messages WHERE at > ? AND ${w}`, since).n;
      return {
        profile: c.profile, last_28_days: c.totals, follows_28_days: c.follows, daily_reach: c.reachDaily, follower_history: q.all('SELECT date, followers FROM ig_snapshots ORDER BY date DESC LIMIT 30').reverse(),
        posts: (c.media || []).map((m) => ({ type: m.type, posted: String(m.timestamp).slice(0, 10), caption: (m.caption || '').slice(0, 140), reach: m.reach, views: m.views, likes: m.likes, comments: m.comments, shares: m.shares, saved: m.saved })),
        dm_automation_30_days: { dms_received: n("direction='in' AND kind='dm'"), comments_received: n("direction='in' AND kind='comment'"), auto_replies: n("direction='out' AND kind IN ('auto','private_reply','ai') AND status='ok'"), need_a_person: q.get('SELECT COUNT(*) n FROM ig_contacts WHERE needs_human=1').n },
      };
    };
    async function makeReport() {
      const t0 = Date.now(), out = await ai.report(reportData());
      trace({ kind: 'insights', route: 'report', input: 'Instagram numbers', detail: `AI wrote a growth report (score ${out.score ?? '?'}/10)`, output: out.headline, ms: Date.now() - t0 });
      const rep = { at: new Date().toISOString(), model: ai.settings().model, ...out };
      kvSet('ai_report', rep); return rep;
    }
    adminRoutes.weeklyReport = async () => { if (ai.configured() && new Date().getUTCDay() === 1 && kvGet('cache')) await makeReport(); }; // used by the daily job: a fresh report every Monday
    app.get('/api/ig/ai', wrap((req, res) => ok(res, { key_set: ai.configured(), settings: ai.settings(), report: kvGet('ai_report'), used_today: ai.todayCount() })));
    app.put('/api/ig/ai', wrap((req, res) => {
      const b = req.body || {}, cur = ai.settings(), model = String(b.model || cur.model);
      if (!/^[\w.\-\/]{3,80}$/.test(model)) throw userError('Model name looks wrong');
      ai.save({ enabled: !!b.enabled, model, brand: text(b.brand, 3000) || '', daily_cap: Math.min(2000, Math.max(1, Math.round(Number(b.daily_cap) || 300))) });
      ok(res, ai.settings());
    }));
    app.get('/api/ig/ai/models', wrap(async (req, res) => ok(res, { models: await ai.models() })));
    app.post('/api/ig/ai/test', wrap(async (req, res) => {
      const t = String((req.body || {}).text || '').trim().slice(0, 500);
      if (!t) throw userError('Type a customer message to test');
      ok(res, await ai.dmReply('__test__', t));
    }));
    app.post('/api/ig/ai/report', wrap(async (req, res) => ok(res, await makeReport())));
    app.post('/api/ig/inbox/:cid/resolve', wrap((req, res) => { q.run('UPDATE ig_contacts SET needs_human=0 WHERE id=?', req.params.cid); ok(res, { ok: true }); }));

    /* ---------- Reports and exports ---------- */
    // Report for printing / PDF: numbers for the last N days (insights come from the last sync, which covers 28 days)
    app.get('/api/ig/report', wrap((req, res) => {
      const days = [7, 14, 28, 30, 90].includes(+req.query.days) ? +req.query.days : 28, c = kvGet('cache');
      if (!c) throw userError('Connect Instagram and press Sync first');
      const from = new Date(Date.now() - days * DAY), fromIso = from.toISOString(), fromDay = fromIso.slice(0, 10);
      const snaps = q.all('SELECT date, followers FROM ig_snapshots WHERE date >= ? ORDER BY date', fromDay);
      const cnt = (w) => q.get(`SELECT COUNT(*) n FROM ig_messages WHERE at > ? AND ${w}`, fromIso).n;
      const byRoute = Object.fromEntries(q.all('SELECT route, COUNT(*) n FROM ig_trace WHERE at > ? GROUP BY route', fromIso).map((r) => [r.route, r.n]));
      const posts = (c.media || []).filter((m) => m.timestamp >= fromIso).sort((a, b) => (b.reach || 0) - (a.reach || 0));
      const auto = (byRoute.rule_reply || 0) + (byRoute.welcome_reply || 0) + (byRoute.ai_reply || 0) + (byRoute.comment_dm || 0), received = cnt("direction='in' AND kind='dm'") + cnt("direction='in' AND kind='comment'");
      ok(res, {
        days, generated_at: new Date().toISOString(), synced_at: c.synced_at, profile: c.profile, insights_window_days: 28, totals: c.totals, follows: c.follows, daily_reach: (c.reachDaily || []).filter((r) => r.date >= fromDay),
        followers: { start: snaps[0] ? snaps[0].followers : null, end: c.profile.followers, history: snaps }, posts,
        automation: { received, dms: cnt("direction='in' AND kind='dm'"), comments: cnt("direction='in' AND kind='comment'"), auto_replies: auto, ai_replies: byRoute.ai_reply || 0, handed_to_you: (byRoute.ai_handoff || 0) + (byRoute.ai_cap || 0) + (byRoute.ai_error || 0), handled_pct: received ? Math.round(auto / received * 100) : null },
        ai_report: kvGet('ai_report'),
      });
    }));
    const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
    const sendCsv = (res, name, head, rows) => {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`);
      res.send('﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n'));
    };
    app.get('/api/ig/export/posts.csv', wrap((req, res) => {
      const m = (kvGet('cache') || {}).media || [];
      sendCsv(res, 'instagram-posts', ['Date', 'Type', 'Caption', 'Link', 'Reach', 'Views', 'Likes', 'Comments', 'Shares', 'Saves', 'Interactions'], m.map((p) => [String(p.timestamp).slice(0, 10), p.type, p.caption, p.permalink, p.reach, p.views, p.likes, p.comments, p.shares, p.saved, p.interactions]));
    }));
    app.get('/api/ig/export/followers.csv', wrap((req, res) => sendCsv(res, 'instagram-followers', ['Date', 'Followers', 'Following', 'Posts'], q.all('SELECT * FROM ig_snapshots ORDER BY date').map((r) => [r.date, r.followers, r.follows, r.media_count]))));
    app.get('/api/ig/export/messages.csv', wrap((req, res) => sendCsv(res, 'instagram-messages', ['Time', 'Person', 'Direction', 'Type', 'Message', 'Status'],
      q.all('SELECT m.*, c.username FROM ig_messages m LEFT JOIN ig_contacts c ON c.id=m.contact_id ORDER BY m.at DESC LIMIT 5000').map((m) => [m.at, m.username ? '@' + m.username : m.contact_id, m.direction === 'in' ? 'received' : 'sent', m.kind, m.text, m.status]))));
    app.get('/api/ig/export/decisions.csv', wrap((req, res) => sendCsv(res, 'instagram-automation-log', ['Time', 'Kind', 'What it saw', 'Route', 'Why', 'What it sent', 'Ms', 'Status'],
      q.all('SELECT * FROM ig_trace ORDER BY id DESC LIMIT 5000').map((t) => [t.at, t.kind, t.input, t.route, t.detail, t.output, t.ms, t.status]))));
    // AI content tools (captions, reels, stories, hashtags)
    app.post('/api/ig/ai/create', wrap(async (req, res) => {
      const b = req.body || {}, d = b.design_id ? q.get('SELECT * FROM designs WHERE id=?', b.design_id) : null;
      const items = await ai.create({ kind: String(b.kind || ''), design: d, topic: text(b.topic, 500), tone: text(b.tone, 100) });
      ok(res, { items, model: ai.settings().model });
    }));

    /* ---------- Brain: live map of what the system sees, thinks and does ---------- */
    app.get('/api/ig/brain', wrap((req, res) => {
      const since = Math.max(0, parseInt(req.query.since, 10) || 0), day = new Date(Date.now() - DAY).toISOString(), hour = new Date(Date.now() - 36e5).toISOString();
      const by = (from) => Object.fromEntries(q.all('SELECT route, COUNT(*) n FROM ig_trace WHERE at > ? GROUP BY route', from).map((r) => [r.route, r.n]));
      const rows = since
        ? q.all('SELECT t.*, c.username FROM ig_trace t LEFT JOIN ig_contacts c ON c.id=t.contact_id WHERE t.id > ? ORDER BY t.id LIMIT 60', since)
        : q.all('SELECT t.*, c.username FROM ig_trace t LEFT JOIN ig_contacts c ON c.id=t.contact_id ORDER BY t.id DESC LIMIT 40', ).reverse();
      const A = ai.settings(), rules = q.all('SELECT enabled FROM ig_rules');
      ok(res, {
        connected: !!account(), paused: !kvGet('auto_on', true), last_sync: (kvGet('cache') || {}).synced_at || null,
        ai: { key_set: ai.configured(), enabled: A.enabled, model: A.model, used_today: ai.todayCount(), cap: A.daily_cap, avg_ms: Math.round((q.get("SELECT AVG(ms) a FROM ig_trace WHERE route IN ('ai_reply','ai_handoff') AND at > ?", day).a) || 0) },
        rules: { total: rules.length, on: rules.filter((r) => r.enabled).length }, needs_you: q.get('SELECT COUNT(*) n FROM ig_contacts WHERE needs_human=1').n,
        counts24: by(day), counts1h: by(hour), traces: rows, max_id: (q.get('SELECT MAX(id) m FROM ig_trace').m) || 0,
      });
    }));
    // dry run: shows which path a message would take, sends nothing
    app.post('/api/ig/brain/try', wrap(async (req, res) => {
      const b = req.body || {}, txt = String(b.text || '').trim().slice(0, 500);
      if (!txt) throw userError('Type a message to try');
      if (b.kind === 'comment') {
        const r = pickRule('comment', txt, {});
        return ok(res, r && r.dm_text ? { route: 'comment_dm', detail: `Comment matches rule "${r.name}"`, output: fill(r.dm_text, { username: 'username' }) } : { route: 'comment_nomatch', detail: 'No comment rule matches', output: null });
      }
      if (!kvGet('auto_on', true)) return ok(res, { route: 'dm_paused', detail: 'Automation is paused', output: null });
      const useAI = ai.settings().enabled && ai.configured(), first = b.kind === 'dmfirst';
      let rule = pickRule('dm', txt, { firstTime: first && !useAI });
      if (rule && rule.trigger === 'dm_any' && useAI) rule = null;
      if (rule) return ok(res, { route: rule.trigger === 'dm_welcome' ? 'welcome_reply' : 'rule_reply', detail: `Matches rule "${rule.name}"`, output: rule.reply_text });
      if (!useAI) return ok(res, { route: 'dm_nomatch', detail: 'No rule matches and AI is off', output: null });
      if (ai.todayCount() >= ai.settings().daily_cap) return ok(res, { route: 'ai_cap', detail: 'Daily AI limit reached', output: null });
      const t0 = Date.now(), o = await ai.dmReply('__test__', txt);
      ok(res, o.handoff ? { route: 'ai_handoff', detail: o.reason || 'AI is not sure', output: null, ms: Date.now() - t0 } : { route: 'ai_reply', detail: 'AI would answer', output: o.reply, ms: Date.now() - t0 });
    }));

    // inbox
    app.get('/api/ig/inbox', wrap((req, res) => ok(res, q.all(`
      SELECT c.id, c.username, c.last_in_at, c.needs_human, c.handoff_reason, m.text AS last_text, m.at AS last_at, m.direction AS last_dir, m.kind AS last_kind,
        (SELECT COUNT(*) FROM ig_messages x WHERE x.contact_id=c.id AND x.direction='in') AS received
      FROM ig_contacts c JOIN ig_messages m ON m.id = (SELECT id FROM ig_messages WHERE contact_id=c.id ORDER BY at DESC, id DESC LIMIT 1)
      ORDER BY c.needs_human DESC, m.at DESC LIMIT 200`))));
    app.get('/api/ig/inbox/:cid', wrap((req, res) => ok(res, {
      contact: q.get('SELECT * FROM ig_contacts WHERE id=?', req.params.cid),
      messages: q.all('SELECT m.*, r.name AS rule_name FROM ig_messages m LEFT JOIN ig_rules r ON r.id=m.rule_id WHERE m.contact_id=? ORDER BY m.at, m.id LIMIT 500', req.params.cid),
    })));
    app.post('/api/ig/inbox/:cid/reply', wrap(async (req, res) => {
      const c = q.get('SELECT * FROM ig_contacts WHERE id=?', req.params.cid), msg = String((req.body || {}).text || '').trim();
      if (!c) return bad(res, 'Conversation not found', 404);
      if (!msg) return bad(res, 'Write a message');
      if (!bytesOk(msg)) return bad(res, 'Message is too long (max 1000 bytes)');
      if (!c.last_in_at || Date.now() - Date.parse(c.last_in_at) > DAY) return bad(res, 'Instagram only allows replies within 24 hours of their last message. Reply from the Instagram app instead.');
      const r = await send({ id: c.id }, msg, { contact: c.id, kind: 'manual' });
      q.run('UPDATE ig_contacts SET needs_human=0 WHERE id=?', c.id);
      ok(res, { ok: true, message_id: r.message_id });
    }));
  }

  // daily job (Vercel Cron, see vercel.json): keep the token alive and record today's followers
  async function daily() {
    if (!(account() && configured())) return;
    await sync();
    if (adminRoutes.weeklyReport) await adminRoutes.weeklyReport().catch((e) => console.error('weekly ai report', e.message));
  }

  return { publicRoutes, adminRoutes, daily };
};
