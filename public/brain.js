/* ===== Instagram Studio: Brain (live neural map). Loaded before ig.js. ===== */
/* Shows what the system SEES (Instagram), what it THINKS (rules, AI, safety) and what it DOES (outputs).
   Bright pulses are real events from the last seconds. Numbers are real counts from the last 24 hours. */

const BR = {
  W: 1100, H: 670, R: 30,
  nodes: {
    dm:       { x: 100, y: 120, l: 'DMs in',        t: 'in',  info: 'Every direct message that reaches the Instagram account arrives here through the webhook.' },
    comment:  { x: 100, y: 250, l: 'Comments in',   t: 'in',  info: 'Comments on your posts and reels. Comment rules can answer them with a private DM.' },
    insights: { x: 100, y: 585, l: 'Insights',      t: 'in',  info: 'Followers, reach, views and posts, read from Instagram (daily, and when you press Sync).' },
    rules:    { x: 320, y: 170, l: 'Rules',         t: 'mid', info: 'Your keyword, welcome and comment rules are checked first. A rule that matches always wins over the AI.' },
    ai:       { x: 520, y: 350, l: 'AI brain',      t: 'ai',  info: 'When no rule matches, Groq reads the chat and writes a reply from your live catalogue and brand notes.' },
    analyst:  { x: 320, y: 585, l: 'AI analyst',    t: 'ai',  info: 'Studies the numbers and writes the growth report with post ideas and a 7-day plan.' },
    safety:   { x: 720, y: 350, l: 'Safety check',  t: 'mid', info: 'Blocks the AI from answering when it is unsure, the customer is upset, or the daily limits are reached. Those chats go to you.' },
    o_rule:   { x: 930, y: 60,  l: 'Rule reply',    t: 'out', info: 'A rule matched, and the saved reply was sent.' },
    o_comment:{ x: 930, y: 165, l: 'Comment → DM',  t: 'out', info: 'A commenter got a private DM from a comment rule.' },
    o_ai:     { x: 930, y: 375, l: 'AI reply',      t: 'out', info: 'The AI answered from your catalogue and notes.' },
    o_human:  { x: 930, y: 480, l: 'Needs you',     t: 'warn',info: 'The AI did not answer on purpose (unsure, upset customer, refund, cap). A person must reply. Open the Inbox.' },
    o_hold:   { x: 930, y: 270, l: 'Held back',     t: 'warn',info: 'Nothing was sent: automation paused, no rule matched with AI off, not a text message, or the same rule already answered in the last 6 hours.' },
    o_report: { x: 930, y: 600, l: 'Report + stats',t: 'out', info: 'Numbers saved and the AI growth report written.' },
  },
  edges: [
    ['dm', 'rules'], ['comment', 'rules'], ['rules', 'o_rule'], ['rules', 'o_comment'], ['rules', 'ai'], ['ai', 'safety'],
    ['safety', 'o_ai'], ['safety', 'o_human'], ['rules', 'o_hold'], ['insights', 'analyst'], ['analyst', 'o_report'],
  ],
  // which edges each kind of event travels along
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
  color: { ok: '#f4b5b8', warn: '#f2c25b', fail: '#ff6b6b' },
  st: null, pulses: [], raf: 0, sel: null,
};
const brEdgeId = (a, b) => a + '>' + b;
const brSum = (c, keys) => keys.reduce((s, k) => s + (c[k] || 0), 0);
function brNodeCount(id, c) {
  const dmR = ['rule_reply', 'welcome_reply', 'rule_skip', 'dm_nomatch', 'dm_paused', 'dm_noinput', 'ai_reply', 'ai_handoff', 'ai_cap', 'ai_error'], comR = ['comment_dm', 'comment_nomatch', 'comment_paused'];
  const map = {
    dm: dmR, comment: comR, rules: [...dmR, ...comR], ai: ['ai_reply', 'ai_handoff', 'ai_cap', 'ai_error'], safety: ['ai_reply', 'ai_handoff', 'ai_cap', 'ai_error'],
    o_rule: ['rule_reply', 'welcome_reply'], o_comment: ['comment_dm'], o_ai: ['ai_reply'], o_human: ['ai_handoff', 'ai_cap', 'ai_error'],
    o_hold: ['rule_skip', 'dm_nomatch', 'dm_paused', 'dm_noinput', 'comment_nomatch', 'comment_paused'], insights: ['sync', 'report'], analyst: ['sync', 'report'], o_report: ['sync', 'report'],
  };
  return brSum(c, map[id] || []);
}
function brEdgeCount(eid, c) { return Object.entries(BR.routes).reduce((s, [r, es]) => s + (es.includes(eid) ? (c[r] || 0) : 0), 0); }
function brPath(a, b) {
  const A = BR.nodes[a], B = BR.nodes[b], x1 = A.x + BR.R, x2 = B.x - BR.R, mx = (x1 + x2) / 2;
  return `M${x1},${A.y} C${mx},${A.y} ${mx},${B.y} ${x2},${B.y}`;
}

/* ---------- drawing ---------- */
function brBuildSVG() {
  const defs = `<defs>
    <radialGradient id="brbg" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="#3a0d13"/><stop offset="1" stop-color="#12050a"/></radialGradient>
    <filter id="brglow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    <linearGradient id="bredge" x1="0" x2="1"><stop offset="0" stop-color="#e8837f"/><stop offset="1" stop-color="#f2c25b"/></linearGradient></defs>`;
  const dots = Array.from({ length: 34 }, (_, i) => { const x = (i * 337) % BR.W, y = (i * 211) % BR.H; return `<circle class="brdot" cx="${x}" cy="${y}" r="${1 + (i % 3) * 0.6}" style="animation-delay:${(i % 9) * -1.3}s"/>`; }).join('');
  const heads = [['in', 100, 'SEES'], ['mid', 520, 'THINKS'], ['out', 930, 'DOES']].map(([, x, t]) => `<text class="brhead" x="${x}" y="24" text-anchor="middle">${t}</text>`).join('');
  const edges = BR.edges.map(([a, b]) => `<path id="e-${a}-${b}" class="bredge" d="${brPath(a, b)}"/><path id="f-${a}-${b}" class="brflow" d="${brPath(a, b)}"/>`).join('');
  const nodes = Object.entries(BR.nodes).map(([id, n]) => `<g class="brnode t-${n.t}" id="n-${id}" data-id="${id}" transform="translate(${n.x} ${n.y})" tabindex="0">
      <circle class="brhalo" r="${BR.R + 12}"/><circle class="brring" r="${BR.R}"/><circle class="brcore" r="${BR.R - 9}"/>
      <text class="brcount" y="5" text-anchor="middle">0</text>
      <text class="brname" y="${BR.R + 22}" text-anchor="middle">${n.l}</text><text class="brsub" y="${BR.R + 38}" text-anchor="middle"></text></g>`).join('');
  return `<svg id="brsvg" viewBox="0 0 ${BR.W} ${BR.H}" role="img" aria-label="Live map of what the Instagram automation sees, thinks and does">${defs}<rect width="${BR.W}" height="${BR.H}" fill="url(#brbg)" rx="18"/>${dots}${heads}${edges}<g id="brpulses"></g>${nodes}</svg>`;
}
function brPaint() {
  const s = BR.st; if (!s) return;
  const c = s.counts24, max = Math.max(1, ...BR.edges.map(([a, b]) => brEdgeCount(brEdgeId(a, b), c)));
  BR.edges.forEach(([a, b]) => {
    const n = brEdgeCount(brEdgeId(a, b), c), e = $(`#e-${a}-${b}`), f = $(`#f-${a}-${b}`);
    e.style.strokeWidth = (1.4 + (n ? 1 + 5 * Math.sqrt(n / max) : 0)).toFixed(2); e.classList.toggle('on', n > 0); f.classList.toggle('on', n > 0);
  });
  const sub = {
    dm: s.connected ? 'listening' : 'not connected', comment: s.connected ? 'listening' : 'not connected', insights: s.last_sync ? 'synced ' + ago(s.last_sync) : 'no data yet',
    rules: s.paused ? 'PAUSED' : `${s.rules.on}/${s.rules.total} on`, ai: s.ai.enabled && s.ai.key_set ? (s.ai.avg_ms ? `${(s.ai.avg_ms / 1000).toFixed(1)}s avg` : 'on') : (s.ai.key_set ? 'off' : 'no key'),
    analyst: s.ai.key_set ? 'ready' : 'no key', safety: `${s.ai.used_today}/${s.ai.cap} today`, o_human: s.needs_you ? `${s.needs_you} waiting` : 'none waiting',
  };
  Object.keys(BR.nodes).forEach((id) => {
    const g = $('#n-' + id), n = brNodeCount(id, c), off = (id === 'ai' || id === 'safety') && !(s.ai.enabled && s.ai.key_set) || (id === 'analyst' && !s.ai.key_set) || ((id === 'dm' || id === 'comment') && !s.connected);
    g.querySelector('.brcount').textContent = n > 999 ? '999+' : n; g.querySelector('.brsub').textContent = sub[id] || '';
    g.classList.toggle('off', !!off); g.classList.toggle('alert', id === 'o_human' && s.needs_you > 0); g.classList.toggle('sel', BR.sel === id);
  });
  const nr = $('#brnote'); if (nr) nr.innerHTML = !s.connected ? 'Instagram is not connected yet. Connect it in <b>Setup</b> and this map comes alive.' : s.paused ? '<b>Automation is paused.</b> Nothing will be sent until you turn it back on in Automations.' : '';
}

/* ---------- pulses (real events) ---------- */
function brFire(route, status, test) {
  const edges = BR.routes[route]; if (!edges) return;
  BR.pulses.push({ edges: edges.map((e) => e.replace('>', '-')), t0: performance.now(), per: 520, color: test ? '#ffffff' : (BR.color[status] || BR.color.ok), test: !!test, route });
  if (!BR.raf) BR.raf = requestAnimationFrame(brTick);
}
function brTick(now) {
  const g = $('#brpulses'); if (!g) { BR.raf = 0; BR.pulses = []; return; }
  BR.pulses = BR.pulses.filter((p) => {
    const total = p.edges.length * p.per, t = now - p.t0;
    if (t > total + 450) { if (p.el) p.el.remove(); return false; }
    if (!p.el) { p.el = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); p.el.setAttribute('r', p.test ? 6 : 7); p.el.setAttribute('fill', p.color); p.el.setAttribute('filter', 'url(#brglow)'); g.appendChild(p.el); }
    const i = Math.min(p.edges.length - 1, Math.floor(t / p.per)), path = $('#e-' + p.edges[i]);
    if (!path) return false;
    const L = path.getTotalLength(), f = Math.min(1, (t - i * p.per) / p.per), pt = path.getPointAtLength(L * (f < 0 ? 0 : f));
    p.el.setAttribute('cx', pt.x); p.el.setAttribute('cy', pt.y); p.el.setAttribute('opacity', t > total ? Math.max(0, 1 - (t - total) / 450) : 1);
    if (t >= total && !p.flashed) { p.flashed = true; const dest = p.edges[p.edges.length - 1].split('-')[1], n = $('#n-' + dest); if (n) { n.classList.add('flash'); setTimeout(() => n.classList.remove('flash'), 900); } }
    return true;
  });
  BR.raf = BR.pulses.length ? requestAnimationFrame(brTick) : 0;
}

/* ---------- live thoughts feed ---------- */
function brCard(t, fresh) {
  const icon = { dm: 'DM', comment: 'CMT', insights: 'IG' }[t.kind] || '•', who = t.kind === 'insights' ? '' : (t.username ? '@' + esc(t.username) : 'someone');
  return `<div class="brcard ${esc(t.status)} ${fresh ? 'new' : ''}" data-id="${t.id}">
    <div class="brtop"><span class="brtag">${icon}</span><b>${esc(BR.label[t.route] || t.route)}</b><span class="muted">${ago(t.at)}${t.ms ? ' · ' + (t.ms / 1000).toFixed(1) + 's' : ''}</span></div>
    <div class="brline"><i>SAW</i><span>${who ? who + ': ' : ''}${esc(t.input || '')}</span></div>
    <div class="brline"><i>THOUGHT</i><span>${esc(t.detail || '')}</span></div>
    ${t.output ? `<div class="brline"><i>DID</i><span class="brout">${esc(t.output)}</span></div>` : ''}</div>`;
}
function brAddTraces(list, fresh) {
  const box = $('#brfeed'); if (!box || !list.length) return;
  const empty = box.querySelector('.empty'); if (empty) empty.remove();
  list.forEach((t) => { if (box.querySelector(`[data-id="${t.id}"]`)) return; box.insertAdjacentHTML('afterbegin', brCard(t, fresh)); if (fresh) brFire(t.route, t.status); });
  while (box.children.length > 60) box.lastChild.remove();
}

/* ---------- page ---------- */
async function pBrain() {
  BR.sel = null; BR.pulses = []; BR.raf = 0;
  view().innerHTML = `<div class="brwrap"><div id="brnote" class="hint" style="margin-bottom:8px"></div>
    <div class="brswipe">Swipe the map sideways to see everything →</div><div class="brscroll"><div class="brcanvas">${brBuildSVG()}</div></div>
    <div class="brlegend"><span><i style="background:${BR.color.ok}"></i>event handled</span><span><i style="background:${BR.color.warn}"></i>held back / needs you</span><span><i style="background:${BR.color.fail}"></i>failed</span><span><i style="background:#fff"></i>your test</span>
      <span class="muted">Numbers inside circles = last 24 hours. Thicker lines = busier paths. Bright dots = events happening now.</span></div>
    <div id="brinfo" class="brinfo hidden"></div>
    <div class="brcols"><div><h3 class="brh">Live thinking</h3><div id="brfeed" class="brfeed"><div class="empty">Waiting for the first DM, comment or sync…</div></div></div>
      <div class="card"><h3>Try a message</h3><div class="sub">See which path it would take. The light travels along the map. Nothing is sent to Instagram.</div>
        <div class="form"><label class="full">What would a person send?<textarea id="brtxt" rows="2" placeholder="e.g. price kitna hai Design 2 ka?"></textarea></label>
        <label class="full">Type<select id="brkind"><option value="dm">A DM</option><option value="dmfirst">A DM from a new person</option><option value="comment">A comment</option></select></label></div>
        <button class="btn brand" id="brgo" style="margin-top:12px">Run through the brain</button><div id="brres" style="margin-top:12px"></div></div></div></div>`;
  view().querySelectorAll('.brnode').forEach((g) => (g.onclick = () => { BR.sel = BR.sel === g.dataset.id ? null : g.dataset.id; brInfo(); brPaint(); }));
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
    if (!since) { brAddTraces([...d.traces].reverse(), false); } else if (d.traces.length) brAddTraces(d.traces, true);
    BR.max = d.max_id;
  };
  await load(0);
  timer = setInterval(() => { if (tab === 'brain' && !document.hidden) load(BR.max || 0).catch(() => {}); }, 3000);
}
function brInfo() {
  const el = $('#brinfo'), id = BR.sel; if (!id) return el.classList.add('hidden');
  const n = BR.nodes[id], c = BR.st ? BR.st.counts24 : {}, h = BR.st ? BR.st.counts1h : {};
  el.classList.remove('hidden'); el.innerHTML = `<b>${n.l}</b> · ${brNodeCount(id, c)} in the last 24 hours, ${brNodeCount(id, h)} in the last hour<br><span class="muted">${n.info}</span>`;
}
