/* ===== Qalaika Instagram Studio (separate window). Needs core.js. ===== */
const view = () => $('#view');
const setActions = (h) => ($('#actions').innerHTML = h || '');
function showLogin() { location.href = '/'; } // used by core.js api() when signed out
const n = (v) => (v == null ? '–' : Number(v).toLocaleString('en-IN'));
const ago = (iso) => { if (!iso) return ''; const s = (Date.now() - Date.parse(iso)) / 1000; if (s < 60) return 'now'; if (s < 3600) return Math.floor(s / 60) + 'm'; if (s < 86400) return Math.floor(s / 3600) + 'h'; return Math.floor(s / 86400) + 'd'; };
const who = (c) => (c.username ? '@' + c.username : 'Instagram user …' + String(c.id).slice(-4));
const bytes = (s) => new TextEncoder().encode(s || '').length;

let ST = null, tab = 'growth', timer = null;
const TABS = [['growth', 'Growth'], ['posts', 'Posts'], ['inbox', 'Inbox'], ['auto', 'Automations'], ['setup', 'Setup']];
const TRIG = { dm_keyword: 'DM contains a keyword', dm_welcome: 'First DM from a new person', dm_any: 'Any other DM (fallback)', comment_keyword: 'Comment on a post → send DM' };

async function loadStatus() {
  ST = await api('/ig/status');
  $('#acct').innerHTML = ST.connected
    ? `${ST.account.picture ? `<img src="${esc(ST.account.picture)}" alt="">` : ''}<span>@${esc(ST.account.username || '')}</span>`
    : '<span class="muted-w">Not connected</span>';
}
function render() {
  clearInterval(timer);
  $('#tabs').innerHTML = TABS.map(([k, l]) => `<a data-k="${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('');
  $('#tabs').querySelectorAll('a').forEach((a) => (a.onclick = () => { tab = a.dataset.k; location.hash = tab; render(); }));
  $('#title').textContent = TABS.find((t) => t[0] === tab)[1];
  setActions('');
  const pages = { growth: pGrowth, posts: pPosts, inbox: pInbox, auto: pAuto, setup: pSetup };
  view().innerHTML = '<div class="empty">Loading…</div>';
  pages[tab]().catch((e) => { view().innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
}
function needConnect() {
  view().innerHTML = `<div class="card" style="max-width:560px"><h3>Connect Instagram first</h3><div class="sub">Link the Qalaika Instagram account to see growth, posts and DMs here.</div>
    <button class="btn brand" id="goSetup">Open setup</button></div>`;
  $('#goSetup').onclick = () => { tab = 'setup'; render(); };
}

/* ---------- Growth ---------- */
async function pGrowth() {
  if (!ST.connected) return needConnect();
  setActions('<button class="btn ghost" id="sync">Sync now</button>');
  $('#sync').onclick = guard(async () => { $('#sync').disabled = true; $('#sync').textContent = 'Syncing…'; await api('/ig/sync', { method: 'POST' }); toast('Updated from Instagram'); render(); });
  const d = await api('/ig/overview'), c = d.cache || {}, t = c.totals || {}, p = c.profile || {}, A = d.auto;
  const snaps = d.snapshots, last = snaps[snaps.length - 1];
  const back = (days) => { const cut = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10); return [...snaps].reverse().find((s) => s.date <= cut); };
  const diff = (days) => { const b = back(days); if (!b || !last || b.followers == null) return 'history builds daily'; const v = last.followers - b.followers; return `<span class="${v >= 0 ? 'up' : 'down'}">${v >= 0 ? '+' : ''}${v}</span> in ${days} days`; };
  const er = t.reach ? ((t.total_interactions || 0) / t.reach * 100).toFixed(1) + '%' : '–';
  view().innerHTML = `
  <div class="kpis">
    ${kpi('Followers', n(p.followers), diff(7))}${kpi('Reach', n(t.reach), 'people, last 28 days')}${kpi('Views', n(t.views), 'last 28 days')}
    ${kpi('Accounts engaged', n(t.accounts_engaged), 'last 28 days')}${kpi('Interactions', n(t.total_interactions), 'engagement rate ' + er)}
    ${kpi('Link taps', n(t.profile_links_taps), 'bio / buttons')}${kpi('New follows', c.follows ? n(c.follows.follows) : '–', c.follows ? n(c.follows.unfollows) + ' unfollows' : 'needs 100+ followers')}${kpi('Posts', n(p.media_count), '@' + esc(p.username || ''))}
  </div>
  <div class="grid">${cc('g1', 'Followers over time', 'Saved every day by the CRM')}${cc('g2', 'Daily reach', 'Last 28 days')}${cc('g3', 'What people do', 'Interactions, last 28 days')}${cc('g4', 'Top posts by reach', 'Latest 12 posts')}</div>
  <div class="card" style="margin-bottom:16px"><h3>DM automation, last 30 days</h3><div class="sub">Counted from messages received since Instagram was connected.</div>
    <div class="kpis" style="margin:0">${kpi('DMs received', A.dms_in, A.people + ' people')}${kpi('Comments seen', A.comments_in, '')}${kpi('Auto replies sent', A.auto_sent, '')}${kpi('Failed sends', A.failed, A.failed ? '<span class="down">check Inbox</span>' : 'all good')}</div></div>
  <p class="hint">Last synced ${c.synced_at ? new Date(c.synced_at).toLocaleString('en-IN') : 'never'}. Instagram data can be up to 48 hours behind.
   ${c.errors && c.errors.length ? `<details><summary>${c.errors.length} metric(s) not available yet</summary>${c.errors.map(esc).join('<br>')}</details>` : ''}</p>`;
  mk('g1', 'line', snaps.map((s) => fdate(s.date)), [{ label: 'Followers', data: snaps.map((s) => s.followers), fill: true }]);
  mk('g2', 'line', (c.reachDaily || []).map((r) => fdate(r.date)), [{ label: 'Reach', data: (c.reachDaily || []).map((r) => r.value), fill: true }]);
  const mix = [['Likes', t.likes], ['Comments', t.comments], ['Shares', t.shares], ['Saves', t.saves], ['Replies', t.replies]].filter((x) => x[1]);
  mk('g3', 'doughnut', mix.map((x) => x[0]), [{ data: mix.map((x) => x[1]) }]);
  const top = [...(c.media || [])].filter((m) => m.reach != null).sort((a, b) => b.reach - a.reach).slice(0, 6);
  mk('g4', 'bar', top.map((m) => (m.caption || m.type || 'Post').slice(0, 18)), [{ label: 'Reach', data: top.map((m) => m.reach) }], { h: 1 });
}

/* ---------- Posts ---------- */
const PS = { sort: 'latest' };
async function pPosts() {
  if (!ST.connected) return needConnect();
  const d = await api('/ig/overview'), M = [...((d.cache || {}).media || [])];
  const key = { latest: (m) => -Date.parse(m.timestamp), reach: (m) => -(m.reach || 0), interactions: (m) => -(m.interactions ?? (m.likes + m.comments)), views: (m) => -(m.views || 0) }[PS.sort];
  M.sort((a, b) => key(a) - key(b));
  setActions(`<select id="ps">${[['latest', 'Latest first'], ['reach', 'Most reach'], ['interactions', 'Most interactions'], ['views', 'Most views']].map(([v, l]) => `<option value="${v}" ${PS.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`);
  $('#ps').onchange = (e) => { PS.sort = e.target.value; render(); };
  view().innerHTML = M.length ? `<div class="posts">${M.map((m) => {
    const inter = m.interactions ?? (m.likes + m.comments), rate = m.reach ? (inter / m.reach * 100).toFixed(1) + '%' : '–';
    return `<div class="post"><a href="${esc(m.permalink)}" target="_blank" rel="noopener noreferrer" class="pimg linen" ${m.image ? `style="background-image:url('${esc(m.image)}')"` : ''}>${m.image ? '' : esc(m.type || 'Post')}</a>
      <div class="pbody"><div class="muted" style="font-size:12px">${esc(m.type || '')} · ${fdate(m.timestamp)}</div>
      <div class="pcap">${esc(m.caption || 'No caption')}</div>
      <div class="pstats"><span><b>${n(m.reach)}</b>reach</span><span><b>${n(m.views)}</b>views</span><span><b>${n(m.likes)}</b>likes</span><span><b>${n(m.comments)}</b>comments</span><span><b>${n(m.shares)}</b>shares</span><span><b>${n(m.saved)}</b>saves</span></div>
      <div class="muted" style="font-size:12px">Engagement ${rate}</div></div></div>`;
  }).join('')}</div>` : '<div class="empty">No posts found yet. Click Sync on the Growth tab.</div>';
}

/* ---------- Inbox ---------- */
let OPEN = null;
async function pInbox() {
  if (!ST.connected) return needConnect();
  const L = await api('/ig/inbox');
  view().innerHTML = `<div class="inbox ${OPEN ? 'has-open' : ''}"><div class="ilist">${L.map((c) => `<a class="ic ${OPEN === c.id ? 'on' : ''}" data-id="${esc(c.id)}">
      <b>${esc(who(c))}</b><span class="muted">${ago(c.last_at)}</span>
      <div class="itext">${c.last_kind === 'comment' ? 'Commented: ' : c.last_dir === 'out' ? 'You: ' : ''}${esc(c.last_text || '')}</div>
      ${c.last_dir === 'in' && c.last_kind === 'dm' ? '<i class="dot" title="Waiting for reply"></i>' : ''}</a>`).join('') || '<div class="empty">No messages yet. New DMs and comments show up here once webhooks are on (Setup tab).</div>'}</div>
    <div class="ithread" id="thread">${OPEN ? '' : '<div class="empty">Choose a conversation</div>'}</div></div>`;
  view().querySelectorAll('.ic').forEach((a) => (a.onclick = () => { OPEN = a.dataset.id; pInbox(); }));
  if (OPEN) await drawThread();
  timer = setInterval(() => { if (tab === 'inbox' && !document.hidden && !($('#rtext') && $('#rtext').value)) pInbox().catch(() => {}); }, 20000);
}
async function drawThread() {
  const d = await api('/ig/inbox/' + encodeURIComponent(OPEN)), c = d.contact || { id: OPEN };
  const left = c.last_in_at ? 864e5 - (Date.now() - Date.parse(c.last_in_at)) : -1, open = left > 0;
  $('#thread').innerHTML = `<div class="th-head"><button class="btn ghost sm back" id="back">←</button><b>${esc(who(c))}</b>
      <span class="muted">${open ? `can reply for ${Math.floor(left / 36e5)}h ${Math.floor(left % 36e5 / 6e4)}m` : 'reply window closed'}</span></div>
    <div class="bubbles" id="bub">${d.messages.map((m) => `<div class="bub ${m.direction} ${m.status === 'failed' ? 'fail' : ''}">
      ${m.kind === 'comment' ? '<small>Comment on a post</small>' : ''}${esc(m.text || '')}
      <small>${new Date(m.at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })}${m.rule_name ? ' · auto: ' + esc(m.rule_name) : m.kind === 'private_reply' ? ' · auto DM' : m.kind === 'manual' ? ' · from CRM' : m.status === 'phone' ? ' · from Instagram app' : ''}${m.status === 'failed' ? ' · FAILED: ' + esc(m.error || '') : ''}</small></div>`).join('')}</div>
    <form class="reply" id="rform"><textarea id="rtext" rows="2" placeholder="${open ? 'Write a reply…' : 'Instagram allows replies only within 24 hours of their last message'}" ${open ? '' : 'disabled'}></textarea>
      <button class="btn brand" ${open ? '' : 'disabled'}>Send</button></form>`;
  const b = $('#bub'); b.scrollTop = b.scrollHeight;
  $('#back').onclick = () => { OPEN = null; pInbox(); };
  $('#rform').onsubmit = guard(async (e) => {
    e.preventDefault(); const t = $('#rtext').value.trim(); if (!t) return;
    if (bytes(t) > 1000) return toast('Too long for Instagram (max 1000 bytes)', true);
    await api(`/ig/inbox/${encodeURIComponent(OPEN)}/reply`, { method: 'POST', body: { text: t } }); $('#rtext').value = ''; toast('Sent'); pInbox();
  });
}

/* ---------- Automations ---------- */
const TEMPLATES = [
  { name: 'Price enquiry', trigger: 'dm_keyword', keywords: 'price, kitna, cost, rate', reply_text: 'Hi! Thanks for asking 💛 Our pieces start at ₹1,299. Tell us which design you like and your size, and we will share the details.' },
  { name: 'Shipping', trigger: 'dm_keyword', keywords: 'shipping, delivery, cod, ship', reply_text: 'We ship all over India in 5-7 days. Prepaid and COD both available. Share your pin code and we will confirm.' },
  { name: 'Welcome', trigger: 'dm_welcome', keywords: '', reply_text: 'Hey, welcome to Qalaika! Every thread narrates a story ✨ Tell us what you are looking for and we will help you right away.' },
  { name: 'Comment LINK → DM', trigger: 'comment_keyword', keywords: 'link, price, details', dm_text: 'Hi {username}! Here are the details you asked for 💌 Reply here with your size and we will reserve a piece for you.' },
];
async function pAuto() {
  setActions('<button class="btn brand" id="addR">+ New automation</button>');
  const [R, ov] = await Promise.all([api('/ig/rules'), ST.connected ? api('/ig/overview').catch(() => ({})) : {}]);
  const media = ((ov.cache || {}).media || []);
  view().innerHTML = `
  <div class="card autobar"><div><h3>Auto replies are ${ST.auto_on ? '<span class="up">ON</span>' : '<span class="down">OFF</span>'}</h3>
    <div class="sub">Rules are checked top to bottom: keyword rules first, then the welcome message (first DM only), then the fallback. The same rule answers a person at most once every 6 hours. Comment replies are sent once per comment (Instagram's rule).</div></div>
    <button class="btn ${ST.auto_on ? 'ghost' : 'brand'}" id="tog">${ST.auto_on ? 'Pause all' : 'Turn on'}</button></div>
  <div class="rules">${R.map((r) => `<div class="rule ${r.enabled ? '' : 'off'}" data-id="${r.id}">
      <div class="rhead"><b>${esc(r.name)}</b>${r.enabled ? tag('active', 'On') : tag('archived', 'Off')}</div>
      <div class="muted" style="font-size:12px">${TRIG[r.trigger] || esc(r.trigger)}${r.media_id ? ' · one post only' : ''} · used ${r.hits} times</div>
      ${r.keywords ? `<div class="chips">${r.keywords.split(',').filter((k) => k.trim()).map((k) => `<span>${esc(k.trim())}</span>`).join('')}</div>` : ''}
      <div class="rtext">${esc(r.trigger === 'comment_keyword' ? r.dm_text : r.reply_text)}</div></div>`).join('') || '<div class="empty">No automations yet. Start from a template below.</div>'}</div>
  <div class="card" style="margin-top:16px"><h3>Quick templates</h3><div class="sub">Click one, edit the text, save.</div>
    <div class="chips big">${TEMPLATES.map((t, i) => `<button class="btn ghost sm" data-t="${i}">${esc(t.name)}</button>`).join('')}</div></div>
  <div class="card" style="margin-top:16px"><h3>Test a message</h3><div class="sub">See which automation would answer. Nothing is sent.</div>
    <div class="bar" style="margin:0"><select id="tk"><option value="dm">DM</option><option value="dmfirst">First DM from someone new</option><option value="comment">Comment</option></select>
    <input class="grow" id="tt" placeholder="e.g. what is the price?"><button class="btn" id="tgo">Test</button></div><div id="tres" class="hint" style="margin-top:10px"></div></div>`;
  $('#tog').onclick = guard(async () => { const r = await api('/ig/auto', { method: 'POST', body: { on: !ST.auto_on } }); ST.auto_on = r.auto_on; render(); });
  $('#addR').onclick = () => ruleForm(null, media);
  view().querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => ruleForm({ ...TEMPLATES[b.dataset.t], enabled: 1 }, media, true)));
  view().querySelectorAll('.rule').forEach((el) => (el.onclick = () => ruleForm(R.find((r) => r.id == el.dataset.id), media)));
  $('#tgo').onclick = guard(async () => {
    const k = $('#tk').value, r = await api('/ig/test', { method: 'POST', body: { kind: k === 'comment' ? 'comment' : 'dm', first: k === 'dmfirst', text: $('#tt').value } });
    $('#tres').innerHTML = r.rule ? `Answered by <b>${esc(r.rule.name)}</b>: “${esc(r.rule.reply)}”` : 'No automation would answer this. It stays in the Inbox for you.';
  });
}
function ruleForm(r, media, isNew) {
  const F = [
    { k: 'name', label: 'Name', full: 1 },
    { k: 'trigger', label: 'When', t: 'select', opts: TRIG, full: 1 },
    { k: 'keywords', label: 'Keywords (comma separated)', full: 1, ph: 'price, kitna, cost' },
    { k: 'match_type', label: 'Match', t: 'select', opts: { contains: 'Message contains the word', exact: 'Message is exactly the word' } },
    { k: 'media_id', label: 'Post (comments only)', t: 'select', opts: [['', 'Any post'], ...media.map((m) => [m.id, (m.caption || m.type || 'Post').slice(0, 40)])] },
    { k: 'reply_text', label: 'Reply message', t: 'textarea', full: 1 },
    { k: 'dm_text', label: 'DM sent to the person who commented ({username} = their name)', t: 'textarea', full: 1 },
    { k: 'enabled', label: 'Automation is on', t: 'check' },
  ];
  const editing = r && r.id && !isNew;
  const dr = drawer(editing ? 'Edit automation' : 'New automation', formHTML(F, r || { trigger: 'dm_keyword', enabled: 1 }) + '<div class="hint" id="cnt" style="margin-top:8px"></div>', {
    extra: editing ? '<button class="btn danger" data-del type="button" style="margin-right:auto">Delete</button>' : '',
    onSave: async (el, close) => {
      const b = readForm(el, F);
      await api(editing ? '/ig/rules/' + r.id : '/ig/rules', { method: editing ? 'PUT' : 'POST', body: b }); close(); toast('Automation saved'); render();
    },
  });
  const el = dr.el, g = (k) => el.querySelector(`[name="${k}"]`).closest('label');
  const sync = () => {
    const t = el.querySelector('[name=trigger]').value, com = t === 'comment_keyword';
    g('keywords').style.display = g('match_type').style.display = (t === 'dm_keyword' || com) ? '' : 'none';
    g('media_id').style.display = com ? '' : 'none'; g('dm_text').style.display = com ? '' : 'none'; g('reply_text').style.display = com ? 'none' : '';
    const txt = el.querySelector(com ? '[name=dm_text]' : '[name=reply_text]').value;
    el.querySelector('#cnt').innerHTML = `${bytes(txt)} / 1000 bytes${com ? ' · leave keywords empty to answer every comment on the chosen post' : ''}`;
  };
  el.querySelectorAll('select,textarea,input').forEach((i) => i.addEventListener('input', sync)); sync();
  const del = el.querySelector('[data-del]');
  if (del) del.onclick = guard(async () => { if (confirmDo('Delete this automation?')) { await api('/ig/rules/' + r.id, { method: 'DELETE' }); dr.close(); render(); } });
}

/* ---------- Setup ---------- */
async function pSetup() {
  await loadStatus();
  const copy = (id, v) => `<div class="temp"><code id="${id}">${esc(v)}</code><button class="btn ghost sm" data-copy="${id}" type="button">Copy</button></div>`;
  const step = (done, title, body) => `<div class="step ${done ? 'done' : ''}"><div class="snum">${done ? '✓' : ''}</div><div><h3>${title}</h3>${body}</div></div>`;
  view().innerHTML = `<div class="steps">
   ${step(ST.connected, 'Use a professional Instagram account', '<p class="hint">The Qalaika Instagram must be a <b>Business</b> or <b>Creator</b> account (Instagram app: Settings > Account type). Follower numbers need 100+ followers.</p>')}
   ${step(false, 'Create the Meta app (one time)', `<p class="hint">Go to <a href="https://developers.facebook.com/apps" target="_blank" rel="noopener">developers.facebook.com/apps</a> > Create app > choose <b>Other</b> > type <b>Business</b> > add the <b>Instagram</b> product > <b>API setup with Instagram login</b>.
     In App roles, add the Qalaika Instagram account as an <b>Instagram tester</b> and accept the invite in the Instagram app (Settings > Website permissions > Apps and websites > Tester invites).</p>`)}
   ${step(!ST.missing.length, 'Add the keys in Netlify', `<p class="hint">Netlify > Site configuration > Environment variables. Then redeploy.</p>
     <table class="kv"><tr><td><code>IG_APP_ID</code></td><td>Instagram app ID (from API setup with Instagram login)</td></tr>
     <tr><td><code>IG_APP_SECRET</code></td><td>Instagram app secret (same page)</td></tr>
     <tr><td><code>IG_VERIFY_TOKEN</code></td><td>Any long secret text you invent (used in step 4)</td></tr>
     <tr><td><code>PUBLIC_URL</code></td><td>Optional: your site address, e.g. https://qalaika.netlify.app</td></tr></table>
     ${ST.missing.length ? `<p class="down">Missing: ${ST.missing.join(', ')}</p>` : '<p class="up">All keys found.</p>'}`)}
   ${step(ST.connected && ST.account.webhooks, 'Paste these two URLs in the Meta app', `<p class="hint">In <b>API setup with Instagram login</b>: under <b>Set up Instagram business login</b> add the redirect URL. Under <b>Configure webhooks</b> paste the callback URL and your IG_VERIFY_TOKEN, click Verify and save, then subscribe to <b>messages</b> and <b>comments</b>.</p>
     <div class="hint">Redirect URL</div>${copy('ru', ST.redirect_uri)}<div class="hint">Webhook callback URL</div>${copy('wu', ST.webhook_url)}`)}
   ${step(ST.connected, 'Connect Instagram', ST.connected
      ? `<p>Connected as <b>@${esc(ST.account.username)}</b> since ${fdate(ST.account.connected_at)}. Login renews itself (valid till ${fdate(new Date(ST.account.token_expires).toISOString())}). DM/comment notifications: ${ST.account.webhooks ? '<span class="up">on</span>' : '<span class="down">off</span>'}</p>
         <div class="bar"><button class="btn ghost" id="resub">Turn on DM notifications again</button><button class="btn danger" id="disc">Disconnect</button></div>`
      : `<p class="hint">Opens Instagram, you approve, and you come back here.</p><button class="btn brand" id="conn" ${ST.configured ? '' : 'disabled'}>Connect Instagram</button>`)}
   ${step(false, 'Before other people can DM the bot', '<p class="hint">While the Meta app is in <b>Development</b> mode only app testers get auto replies. To answer everyone, switch the app to <b>Live</b> and request <b>Advanced Access</b> for instagram_business_manage_messages and instagram_business_manage_comments (Meta App Review). Your own account and testers work right away.</p>')}
  </div>`;
  view().querySelectorAll('[data-copy]').forEach((b) => (b.onclick = () => navigator.clipboard.writeText($('#' + b.dataset.copy).textContent).then(() => toast('Copied'))));
  const c = $('#conn'); if (c) c.onclick = () => { location.href = '/api/ig/connect'; };
  const d = $('#disc'); if (d) d.onclick = guard(async () => { if (confirmDo('Disconnect Instagram? Automations stop until you connect again.')) { await api('/ig/disconnect', { method: 'POST' }); await loadStatus(); render(); } });
  const rs = $('#resub'); if (rs) rs.onclick = guard(async () => { await api('/ig/subscribe', { method: 'POST' }); toast('DM notifications on'); await loadStatus(); render(); });
}

/* ---------- start ---------- */
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (ST && TABS.some((t) => t[0] === h) && h !== tab) { tab = h; render(); } });
(async () => {
  let me;
  try { me = await api('/me'); } catch (e) { return; }
  if (me.must_change || me.role !== 'admin') { view().innerHTML = '<div class="empty">Instagram Studio is for the admin. <a href="/">Back to the CRM</a></div>'; return; }
  const p = new URLSearchParams(location.search);
  if (p.get('error')) toast(p.get('error'), true);
  if (p.get('connected')) toast('Instagram connected');
  if (p.has('error') || p.has('connected')) history.replaceState(null, '', '/instagram.html');
  await loadStatus();
  const h = location.hash.slice(1);
  tab = TABS.some((t) => t[0] === h) ? h : (ST.connected ? 'growth' : 'setup');
  render();
})();
