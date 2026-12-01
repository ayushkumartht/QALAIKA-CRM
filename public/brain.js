/* ===== Instagram Studio: Brain (live flow map). Loaded before ig.js. ===== */
/* A clean pipeline: what the system SEES (Instagram) -> what it THINKS (rules, AI, safety) -> what it DOES.
   Numbers are real counts from the last 24 hours. A moving dot is a real event happening right now. */

const BR = {
  W: 1040, H: 630, NW: 176, NH: 64,
  nodes: {
    dm:       { x: 110, y: 120, l: 'DMs',             t: 'in',  ic: 'DM',  info: 'Every DM that reaches the Instagram account arrives here through the webhook.' },
    comment:  { x: 110, y: 235, l: 'Comments',        t: 'in',  ic: 'CM',  info: 'Comments on your posts and reels. Comment rules can answer with a private DM.' },
    insights: { x: 110, y: 550, l: 'Insights',        t: 'in',  ic: 'IG',  info: 'Followers, reach, views and posts read from Instagram (daily, and when you press Sync).' },
    rules:    { x: 345, y: 175, l: 'Your rules',      t: 'mid', ic: 'RU',  info: 'Keyword, welcome and comment rules are checked first. A matching rule always wins over the AI.' },
    ai:       { x: 530, y: 385, l: 'AI brain',        t: 'ai',  ic: 'AI',  info: 'When no rule matches, Groq reads the chat and writes a reply from your live catalogue and brand notes.' },
    safety:   { x: 710, y: 385, l: 'Safety check',    t: 'mid', ic: 'OK',  info: 'Stops the AI when it is unsure, the customer is upset, or the daily limits are reached. Those chats go to you.' },
    analyst:  { x: 345, y: 550, l: 'AI analyst',      t: 'ai',  ic: 'AN',  info: 'Studies your numbers and writes the growth report with post ideas and a 7-day plan.' },
    o_rule:   { x: 925, y: 112,  l: 'Rule reply',      t: 'out', ic: '✓',   info: 'A rule matched and the saved reply was sent.' },
    o_comment:{ x: 925, y: 197, l: 'Comment → DM',    t: 'out', ic: '✓',   info: 'A commenter got a private DM from a comment rule.' },
    o_hold:   { x: 925, y: 282, l: 'Held back',       t: 'warn',ic: '–',   info: 'Nothing was sent: paused, no rule matched with AI off, not a text message, or the same rule already answered in the last 6 hours.' },
    o_ai:     { x: 925, y: 372, l: 'AI reply',        t: 'out', ic: '✓',   info: 'The AI answered from your catalogue and notes.' },
    o_human:  { x: 925, y: 462, l: 'Needs you',       t: 'alert',ic: '!',  info: 'The AI stayed silent on purpose (unsure, upset customer, refund, limit). A person must reply. Open the Inbox.' },
    o_report: { x: 925, y: 552, l: 'Stats + report',  t: 'out', ic: '✓',   info: 'Numbers saved and the AI growth report written.' },
  },
  edges: [
    ['dm', 'rules'], ['comment', 'rules'], ['rules', 'o_rule'], ['rules', 'o_comment'], ['rules', 'o_hold'], ['rules', 'ai'], ['ai', 'safety'],
    ['safety', 'o_ai'], ['safety', 'o_human'], ['insights', 'analyst'], ['analyst', 'o_report'],
  ],
  routes: {
    rule_reply: ['dm>rules', 'rules>o_rule'], welcome_reply: ['dm>rules', 'rules>o_rule'],
    rule_skip: ['dm>rules', 'rules>o_hold'], dm_nomatch: ['dm>rules', 'rules>o_hold'], dm_paused: ['dm>rules', 'rules>o_hold'], dm_noinput: ['dm>rules', 'rules>o_hold'],
    ai_reply: ['dm>rules', 'rules>ai', 'ai>safety', 'safety>o_ai'],
    ai_handoff: ['dm>rules', 'rules>ai', 'ai>safety', 'safety>o_human'], ai_cap: ['dm>rules', 'rules>ai', 'ai>safety', 'safety>o_human'], ai_error: ['dm>rules', 'rules>ai', 'ai>safety', 'safety>o_human'],
    comment_dm: ['comment>rules', 'rules>o_comment'], comment_nomatch: ['comment>rules', 'rules>o_hold'], comment_paused: ['comment>rules', 'rules>o_hold'],
    sync: ['insights>analyst', 'analyst>o_report'], report: ['insights>analyst', 'analyst>o_report'],
  },
  label: {
    rule_reply: 'Rule replied', welcome_reply: 'Welcome sent', rule_skip: 'Rule skipped', dm_nomatch: 'No rule matched', dm_paused: 'Paused', dm_noinput: 'Not text',
    ai_reply: 'AI replied', ai_handoff: 'AI handed over', ai_cap: 'Limit reached', ai_error: 'AI problem', comment_dm: 'Comment → DM', comment_nomatch: 'Comment ignored', comment_paused: 'Paused',
    sync: 'Numbers read', report: 'Report written',
  },
  tone: { in: '#8a1c20', mid: '#6f5a56', ai: '#b8791a', out: '#2f7d4f', warn: '#b8791a', alert: '#c0392b' },
  pulse: { ok: '#8a1c20', warn: '#d99a1f', fail: '#c0392b' },
  st: null, pulses: [], raf: 0, sel: null, filter: 'all',
};
const brSum = (c, keys) => keys.reduce((s, k) => s + (c[k] || 0), 0);
const BR_DM = ['rule_reply', 'welcome_reply', 'rule_skip', 'dm_nomatch', 'dm_paused', 'dm_noinput', 'ai_reply', 'ai_handoff', 'ai_cap', 'ai_error'], BR_CM = ['comment_dm', 'comment_nomatch', 'comment_paused'];
const BR_AI = ['ai_reply', 'ai_handoff', 'ai_cap', 'ai_error'], BR_HOLD = ['rule_skip', 'dm_nomatch', 'dm_paused', 'dm_noinput', 'comment_nomatch', 'comment_paused'];
function brNodeCount(id, c) {
  const m = { dm: BR_DM, comment: BR_CM, rules: [...BR_DM, ...BR_CM], ai: BR_AI, safety: BR_AI, o_rule: ['rule_reply', 'welcome_reply'], o_comment: ['comment_dm'], o_ai: ['ai_reply'], o_human: ['ai_handoff', 'ai_cap', 'ai_error'], o_hold: BR_HOLD, insights: ['sync', 'report'], analyst: ['sync', 'report'], o_report: ['sync', 'report'] };
  return brSum(c, m[id] || []);
}
const brEdgeCount = (eid, c) => Object.entries(BR.routes).reduce((s, [r, es]) => s + (es.includes(eid) ? (c[r] || 0) : 0), 0);
function brPath(a, b) {
  const A = BR.nodes[a], B = BR.nodes[b], x1 = A.x + BR.NW / 2, x2 = B.x - BR.NW / 2, dx = Math.max(60, (x2 - x1) * 0.5);
  return `M${x1},${A.y} C${x1 + dx},${A.y} ${x2 - dx},${B.y} ${x2},${B.y}`;
}

/* ---------- drawing ---------- */
function brBuildSVG() {
  const bands = [[12, 208, 'SEES', 'Instagram'], [240, 810, 'THINKS', 'rules, AI and safety'], [830, 1030, 'DOES', 'what went out']].map(([x1, x2, t, s]) =>
    `<rect class="brband" x="${x1}" y="18" width="${x2 - x1}" height="${BR.H - 36}" rx="18"/><text class="brbandt" x="${(x1 + x2) / 2}" y="46" text-anchor="middle">${t}</text><text class="brbands" x="${(x1 + x2) / 2}" y="62" text-anchor="middle">${s}</text>`).join('');
  const edges = BR.edges.map(([a, b]) => `<path id="e-${a}-${b}" class="bredge" d="${brPath(a, b)}" marker-end="url(#brarrow)"/>`).join('');
  const nodes = Object.entries(BR.nodes).map(([id, n]) => `<g class="brnode" id="n-${id}" data-id="${id}" transform="translate(${n.x - BR.NW / 2} ${n.y - BR.NH / 2})" tabindex="0" style="--tone:${BR.tone[n.t]}">
      <rect class="brbox" width="${BR.NW}" height="${BR.NH}" rx="14"/><rect class="braccent" x="0" y="12" width="4" height="${BR.NH - 24}" rx="2"/>
      <circle class="bricon" cx="30" cy="${BR.NH / 2}" r="16"/><text class="bricot" x="30" y="${BR.NH / 2 + 4}" text-anchor="middle">${n.ic}</text>
      <text class="brname" x="54" y="${BR.NH / 2 - 3}">${n.l}</text><text class="brsub" x="54" y="${BR.NH / 2 + 14}"></text>
      <g class="brbadge" transform="translate(${BR.NW - 6} 6)"><circle r="13"/><text y="4" text-anchor="middle">0</text></g></g>`).join('');
  return `<svg id="brsvg" viewBox="0 0 ${BR.W} ${BR.H}" role="img" aria-label="Live flow of what the Instagram automation sees, thinks and does">
    <defs><marker id="brarrow" viewBox="0 0 10 10" refX="8" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto"><path d="M0 1 L9 5 L0 9z" class="brarr"/></marker>
    <filter id="brglow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    ${bands}${edges}<g id="brpulses"></g>${nodes}</svg>`;
}
function brPaint() {
  const s = BR.st; if (!s) return;
  const c = s.counts24, max = Math.max(1, ...BR.edges.map(([a, b]) => brEdgeCount(a + '>' + b, c)));
  BR.edges.forEach(([a, b]) => {
    const n = brEdgeCount(a + '>' + b, c), e = $(`#e-${a}-${b}`);
    e.style.strokeWidth = (1.6 + (n ? 0.8 + 3.4 * Math.sqrt(n / max) : 0)).toFixed(2); e.classList.toggle('on', n > 0);
  });
  const aiOn = s.ai.enabled && s.ai.key_set;
  const sub = {
    dm: s.connected ? 'listening' : 'not connected', comment: s.connected ? 'listening' : 'not connected', insights: s.last_sync ? 'synced ' + ago(s.last_sync) : 'no data yet',
    rules: s.paused ? 'PAUSED' : `${s.rules.on} of ${s.rules.total} on`, ai: aiOn ? (s.ai.avg_ms ? `~${(s.ai.avg_ms / 1000).toFixed(1)}s per reply` : 'on') : (s.ai.key_set ? 'switched off' : 'no key'),
    analyst: s.ai.key_set ? 'ready' : 'no key', safety: `${s.ai.used_today} of ${s.ai.cap} today`, o_human: s.needs_you ? `${s.needs_you} waiting for you` : 'nothing waiting',
  };
  Object.keys(BR.nodes).forEach((id) => {
    const g = $('#n-' + id), n = brNodeCount(id, c);
    const off = ((id === 'ai' || id === 'safety') && !aiOn) || (id === 'analyst' && !s.ai.key_set) || ((id === 'dm' || id === 'comment') && !s.connected);
    g.querySelector('.brbadge text').textContent = n > 99 ? '99+' : n; g.querySelector('.brsub').textContent = sub[id] || '';
    g.classList.toggle('off', !!off); g.classList.toggle('alert', id === 'o_human' && s.needs_you > 0); g.classList.toggle('sel', BR.sel === id); g.classList.toggle('active', n > 0);
  });
  const total = brSum(c, [...BR_DM, ...BR_CM]), auto = brSum(c, ['rule_reply', 'welcome_reply', 'ai_reply', 'comment_dm']);
  const set = (id, v, sub2) => { const el = $('#' + id); if (el) { el.querySelector('.v').textContent = v; el.querySelector('.d').textContent = sub2; } };
  set('bk1', total, 'DMs and comments, last 24h'); set('bk2', total ? Math.round(auto / total * 100) + '%' : '–', `${auto} answered by the system`);
  set('bk3', s.needs_you, s.needs_you ? 'open the Inbox' : 'all clear'); set('bk4', s.ai.avg_ms ? (s.ai.avg_ms / 1000).toFixed(1) + 's' : '–', 'AI time per reply');
  const nr = $('#brnote'); if (nr) { nr.hidden = !(!s.connected || s.paused); nr.innerHTML = !s.connected ? 'Instagram is not connected yet. Connect it in <b>Setup</b> and this map comes alive.' : '<b>Automation is paused.</b> Nothing is sent until you turn it back on in Automations.'; }
}

/* ---------- moving dots (real events) ---------- */
function brFire(route, status, test) {
  const edges = BR.routes[route]; if (!edges) return;
  BR.pulses.push({ edges: edges.map((e) => e.replace('>', '-')), t0: performance.now(), per: 560, color: test ? '#1d6fb8' : (BR.pulse[status] || BR.pulse.ok), test: !!test });
  if (!BR.raf) BR.raf = requestAnimationFrame(brTick);
}
function brTick(now) {
  const g = $('#brpulses'); if (!g) { BR.raf = 0; BR.pulses = []; return; }
  BR.pulses = BR.pulses.filter((p) => {
    const total = p.edges.length * p.per, t = now - p.t0;
    if (t > total + 400) { if (p.el) p.el.remove(); return false; }
    const i = Math.min(p.edges.length - 1, Math.floor(t / p.per)), path = $('#e-' + p.edges[i]); if (!path) { if (p.el) p.el.remove(); return false; }
    if (!p.el) { p.el = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); p.el.setAttribute('r', 6.5); p.el.setAttribute('fill', p.color); p.el.setAttribute('filter', 'url(#brglow)'); p.el.setAttribute('opacity', 0); g.appendChild(p.el); }
    const f = Math.min(1, (t - i * p.per) / p.per), pt = path.getPointAtLength(path.getTotalLength() * f);
    p.el.setAttribute('cx', pt.x); p.el.setAttribute('cy', pt.y); p.el.setAttribute('opacity', t > total ? Math.max(0, 1 - (t - total) / 400) : 1);
    if (t >= total && !p.flashed) { p.flashed = true; const n = $('#n-' + p.edges[p.edges.length - 1].split('-')[1]); if (n) { n.classList.add('flash'); setTimeout(() => n.classList.remove('flash'), 800); } }
    return true;
  });
  BR.raf = BR.pulses.length ? requestAnimationFrame(brTick) : 0;
}

/* ---------- live feed ---------- */
function brCard(t, fresh) {
  const icon = { dm: 'DM', comment: 'CMT', insights: 'IG' }[t.kind] || '•', who = t.kind === 'insights' ? '' : (t.username ? '@' + esc(t.username) : 'someone');
  return `<div class="brcard ${esc(t.status)} ${fresh ? 'new' : ''}" data-id="${t.id}" data-status="${esc(t.status)}" data-route="${esc(t.route)}">
    <div class="brtop"><span class="brtag">${icon}</span><b>${esc(BR.label[t.route] || t.route)}</b><span class="muted">${ago(t.at)}${t.ms ? ' · ' + (t.ms / 1000).toFixed(1) + 's' : ''}</span></div>
    <div class="brline"><i>SAW</i><span>${who ? '<b>' + who + '</b> ' : ''}${esc(t.input || '')}</span></div>
    <div class="brline"><i>THOUGHT</i><span>${esc(t.detail || '')}</span></div>
    ${t.output ? `<div class="brline"><i>DID</i><span class="brout">${esc(t.output)}</span></div>` : ''}</div>`;
}
function brApplyFilter() {
  const box = $('#brfeed'); if (!box) return;
  box.querySelectorAll('.brcard').forEach((c) => { c.hidden = BR.filter === 'attention' ? c.dataset.status === 'ok' : false; });
  document.querySelectorAll('.brfil').forEach((b) => b.classList.toggle('on', b.dataset.f === BR.filter));
}
function brAddTraces(list, fresh) {
  const box = $('#brfeed'); if (!box || !list.length) return;
  const empty = box.querySelector('.empty'); if (empty) empty.remove();
  list.forEach((t) => { if (box.querySelector(`[data-id="${t.id}"]`)) return; box.insertAdjacentHTML('afterbegin', brCard(t, fresh)); if (fresh) brFire(t.route, t.status); });
  while (box.children.length > 60) box.lastChild.remove();
  brApplyFilter();
}

/* ---------- page ---------- */
async function pBrain() {
  BR.sel = null; BR.pulses = []; BR.raf = 0; BR.filter = 'all';
  const kp = (id, l) => `<div class="kpi" id="${id}"><div class="l">${l}</div><div class="v">–</div><div class="d"></div></div>`;
  view().innerHTML = `<div class="brwrap">
    <div id="brnote" class="needbar" style="border-radius:12px;margin-bottom:12px" hidden></div>
    <div class="kpis brkpis">${kp('bk1', 'Messages today')}${kp('bk2', 'Handled automatically')}${kp('bk3', 'Waiting for you')}${kp('bk4', 'AI speed')}</div>
    <div class="brcard0"><div class="brtitle"><div><h3>How your Instagram runs itself</h3><div class="sub">Left to right: what comes in, how it is decided, what goes out. Numbers are the last 24 hours. A moving dot is a real event happening now.</div></div>
      <div class="brlegend"><span><i style="background:${BR.pulse.ok}"></i>handled</span><span><i style="background:${BR.pulse.warn}"></i>held back / needs you</span><span><i style="background:${BR.pulse.fail}"></i>failed</span><span><i style="background:#1d6fb8"></i>your test</span></div></div>
      <div class="brswipe">Swipe the map sideways →</div><div class="brscroll"><div class="brcanvas">${brBuildSVG()}</div></div>
      <div id="brinfo" class="brinfo" hidden></div></div>
    <div class="brcols"><div><div class="brfhead"><h3 class="brh">Live thinking</h3><div class="brfilters"><button class="brfil on" data-f="all" type="button">Everything</button><button class="brfil" data-f="attention" type="button">Needs attention</button></div></div>
      <div id="brfeed" class="brfeed"><div class="empty">Waiting for the first DM, comment or sync…</div></div></div>
      <div class="card"><h3>Try a message</h3><div class="sub">Pretend a customer wrote this. Watch the path it takes and the reply it would get. Nothing is sent and it is not counted.</div>
        <div class="form"><label class="full">Message<textarea id="brtxt" rows="2" placeholder="e.g. price kitna hai Design 2 ka?"></textarea></label>
        <label class="full">From<select id="brkind"><option value="dm">A person sending a DM</option><option value="dmfirst">A new person sending a DM</option><option value="comment">Someone commenting on a post</option></select></label></div>
        <button class="btn brand" id="brgo" style="margin-top:12px">Run it</button><div id="brres" style="margin-top:12px"></div></div></div></div>`;
  view().querySelectorAll('.brnode').forEach((g) => (g.onclick = () => { BR.sel = BR.sel === g.dataset.id ? null : g.dataset.id; brInfo(); brPaint(); }));
  view().querySelectorAll('.brfil').forEach((b) => (b.onclick = () => { BR.filter = b.dataset.f; brApplyFilter(); }));
  $('#brgo').onclick = guard(async () => {
    const t = $('#brtxt').value.trim(); if (!t) return toast('Type a message first', true);
    $('#brgo').disabled = true; $('#brres').innerHTML = '<span class="muted">Thinking…</span>';
    try {
      const r = await api('/ig/brain/try', { method: 'POST', body: { text: t, kind: $('#brkind').value } });
      brFire(r.route, 'ok', true);
      $('#brres').innerHTML = `<div class="brcard ok"><div class="brtop"><b>${esc(BR.label[r.route] || r.route)}</b>${r.ms ? `<span class="muted">${(r.ms / 1000).toFixed(1)}s</span>` : ''}</div><div class="brline"><i>THOUGHT</i><span>${esc(r.detail || '')}</span></div>${r.output ? `<div class="brline"><i>WOULD SEND</i><span class="brout">${esc(r.output)}</span></div>` : ''}</div>`;
    } finally { $('#brgo').disabled = false; }
  });
  const load = async (since) => {
    const d = await api('/ig/brain' + (since ? '?since=' + since : ''));
    BR.st = d; brPaint();
    if (!since) brAddTraces([...d.traces].reverse(), false); else if (d.traces.length) brAddTraces(d.traces, true);
    BR.max = d.max_id;
  };
  await load(0);
  timer = setInterval(() => { if (tab === 'brain' && !document.hidden) load(BR.max || 0).catch(() => {}); }, 3000);
}
function brInfo() {
  const el = $('#brinfo'), id = BR.sel; if (!id) { el.hidden = true; return; }
  const n = BR.nodes[id], c = BR.st ? BR.st.counts24 : {}, h = BR.st ? BR.st.counts1h : {};
  el.hidden = false; el.innerHTML = `<b>${n.l}</b> · ${brNodeCount(id, c)} in the last 24 hours, ${brNodeCount(id, h)} in the last hour<br><span class="muted">${n.info}</span>`;
}
