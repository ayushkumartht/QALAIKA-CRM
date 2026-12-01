/* ===== Qalaika CRM frontend (vanilla JS) ===== */
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = (n) => '₹' + Math.round(+n || 0).toLocaleString('en-IN');
const fdate = (d) => (d ? new Date(d.length === 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '-');
const fmonth = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
const group = (a, kf, vf) => { const m = {}; a.forEach((x) => { const k = kf(x); if (k != null) m[k] = (m[k] || 0) + vf(x); }); return m; };
const topN = (m, n) => Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n);

const STATUS = { pending: 'Pending', confirmed: 'Confirmed', in_production: 'In production', shipped: 'Shipped', delivered: 'Delivered', returned: 'Returned', cancelled: 'Cancelled' };
const CHANNEL = { instagram_dm: 'Instagram DM', affiliate: 'Affiliate', website: 'Website', popup: 'Pop-up / Fest' };
const PAYMENT = { paid_upi: 'Paid (UPI)', paid_card: 'Paid (Card)', cod: 'COD', pending: 'Pending' };
const STAGES = { fabric_bought: 'Fabric bought', stitching: 'Stitching', embroidery: 'Embroidery', ready: 'Ready', delivered_to_us: 'Delivered to us' };
const DSTATUS = { draft: 'Draft', live: 'Live', sold_out: 'Sold out', archived: 'Archived' };
const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const PAL = ['#8a1c20', '#d08f91', '#5f1215', '#e6cfcb', '#b3363b', '#a89490'];
const tag = (v, label) => `<span class="tag t-${esc(v)}">${esc(label || STATUS[v] || DSTATUS[v] || v)}</span>`;

/* ---------- api ---------- */
async function api(path, opts = {}) {
  const o = { method: opts.method || 'GET', headers: {}, credentials: 'same-origin' };
  if (opts.body instanceof FormData) o.body = opts.body;
  else if (opts.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
  const r = await fetch('/api' + path, o);
  if (r.status === 401 && path !== '/login') { showLogin(); throw new Error('Please log in'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}
let toastT;
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastT); toastT = setTimeout(() => (t.className = ''), 2800);
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };

/* ---------- charts ---------- */
Chart.defaults.font.family = "'Inter', sans-serif";
Chart.defaults.font.size = 11;
Chart.defaults.color = '#8b7a76';
Chart.defaults.borderColor = '#f1e8e3';
Chart.defaults.animation.duration = 700;
Chart.defaults.animation.easing = 'easeOutQuart';
Object.assign(Chart.defaults.plugins.tooltip, { backgroundColor: '#2b1416', titleColor: '#fff', bodyColor: '#f3e6e2', padding: 12, cornerRadius: 10, boxPadding: 4, usePointStyle: true });

// resize big phone photos in the browser before upload (keeps uploads small and fast)
async function shrink(file) {
  if (file.type === 'image/gif' || (file.size < 700 * 1024 && file.type === 'image/jpeg')) return file;
  try {
    const bmp = await createImageBitmap(file), sc = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch (e) { return file; }
}
const compact = (n, money) => {
  const a = Math.abs(n); let s;
  if (a >= 1e7) s = (n / 1e7).toFixed(1).replace(/\.0$/, '') + 'Cr';
  else if (a >= 1e5) s = (n / 1e5).toFixed(1).replace(/\.0$/, '') + 'L';
  else if (a >= 1e3) s = (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  else s = String(Math.round(n * 10) / 10);
  return (money ? '₹' : '') + s;
};
// value labels at the end of every bar
const valueLabels = {
  id: 'valueLabels',
  afterDatasetsDraw(chart) {
    const o = chart.options.plugins.valueLabels; if (!o || !o.on) return;
    const ctx = chart.ctx, horiz = chart.options.indexAxis === 'y';
    chart.data.datasets.forEach((ds, i) => {
      const meta = chart.getDatasetMeta(i); if (meta.hidden || meta.type !== 'bar') return;
      const money = /₹/.test(ds.label || '');
      meta.data.forEach((el, j) => {
        const v = ds.data[j]; if (v == null || v === 0) return;
        ctx.save(); ctx.fillStyle = '#5b4a47'; ctx.font = "500 11px 'Inter'"; ctx.textBaseline = 'middle';
        if (horiz) { ctx.textAlign = 'left'; ctx.fillText(compact(v, money), el.x + 7, el.y); }
        else { ctx.textAlign = 'center'; ctx.fillText(compact(v, money), el.x, el.y - 10); }
        ctx.restore();
      });
    });
  },
};
// total in the middle of doughnuts
const centerText = {
  id: 'centerText',
  afterDraw(chart) {
    if (chart.config.type !== 'doughnut') return;
    const a = chart.chartArea; if (!a) return;
    const total = (chart.data.datasets[0].data || []).reduce((s, x) => s + (+x || 0), 0);
    const ctx = chart.ctx, x = (a.left + a.right) / 2, y = (a.top + a.bottom) / 2;
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#2b1416'; ctx.font = "400 32px 'Instrument Serif', Georgia, serif";
    ctx.fillText(compact(total, chart.options.plugins.centerText && chart.options.plugins.centerText.money), x, y - 4);
    ctx.fillStyle = '#8b7a76'; ctx.font = "500 10px 'DM Sans'"; ctx.fillText('TOTAL', x, y + 20);
    ctx.restore();
  },
};
Chart.register(valueLabels);

const gradFill = (color) => (c) => {
  const a = c.chart.chartArea; if (!a) return color + '22';
  const g = c.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
  g.addColorStop(0, color + '1f'); g.addColorStop(1, color + '00'); return g;
};
const charts = {};
function mk(id, type, labels, sets, o = {}) {
  const el = document.getElementById(id); if (!el) return;
  if (charts[id]) charts[id].destroy();
  if (!sets.some((d) => (d.data || []).some((v) => v != null && v !== 0))) { el.parentElement.innerHTML = '<div class="empty">No data yet</div>'; return; }
  const circ = type === 'doughnut', horiz = !!o.h;
  const money = sets.some((d) => /₹/.test(d.label || ''));
  const datasets = sets.map((d, i) => {
    const c = PAL[i % PAL.length], dt = d.type || type;
    let base;
    if (circ) base = { backgroundColor: PAL, borderColor: '#fff', borderWidth: 2, hoverOffset: 4 };
    else if (dt === 'line') base = { borderColor: c, backgroundColor: d.fill ? gradFill(c) : c, borderWidth: 2, tension: 0.3, pointRadius: labels.length <= 2 ? 4 : 0, pointHoverRadius: 4, pointBackgroundColor: c, pointBorderColor: '#fff', pointBorderWidth: 2 };
    else base = { backgroundColor: c, borderRadius: 4, borderSkipped: false, maxBarThickness: horiz ? 14 : 28 };
    return { ...base, ...d };
  });
  const valAx = horiz ? 'x' : 'y', catAx = horiz ? 'y' : 'x';
  charts[id] = new Chart(el, {
    type, data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false, indexAxis: horiz ? 'y' : 'x', cutout: circ ? '74%' : undefined,
      layout: { padding: circ ? 4 : { top: 6, right: horiz ? 40 : 4 } },
      interaction: { mode: circ ? 'nearest' : 'index', intersect: false },
      plugins: {
        legend: { display: circ || sets.length > 1, position: 'bottom', labels: { boxWidth: 6, boxHeight: 6, usePointStyle: true, padding: 12, font: { size: 11 } } },
        valueLabels: { on: !circ && horiz && !o.stack && labels.length <= 14 },
        tooltip: { callbacks: { label: (c) => {
          const ds = c.dataset, m = /₹/.test(ds.label || '') || (circ && money);
          const v = circ ? c.parsed : (horiz ? c.parsed.x : c.parsed.y), txt = m ? inr(v) : (Math.round(v * 100) / 100).toLocaleString('en-IN');
          if (circ) { const tot = ds.data.reduce((s, x) => s + (+x || 0), 0); return ` ${c.label}: ${txt} (${tot ? Math.round(v / tot * 100) : 0}%)`; }
          return ` ${ds.label ? ds.label + ': ' : ''}${txt}`;
        } } },
      },
      scales: circ ? {} : {
        [catAx]: { stacked: !!o.stack, grid: { display: false }, border: { display: false }, ticks: { maxRotation: 0, autoSkip: true, callback(v) { const l = this.getLabelForValue(v); return l.length > 16 ? l.slice(0, 15) + '…' : l; } } },
        [valAx]: { display: !horiz, stacked: !!o.stack, beginAtZero: true, border: { display: false }, grid: { color: '#f5eeea' }, ticks: { maxTicksLimit: 4, padding: 6, callback: (v) => compact(v, money) } },
      },
    },
  });
}const cc = (id, t, s) => `<div class="card"><h3>${t}</h3><div class="sub">${s || ''}</div><div class="chart"><canvas id="${id}"></canvas></div></div>`;
const kpi = (l, v, d) => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="d">${d || ''}</div></div>`;
const chg = (cur, prev, inv) => {
  if (!prev) return 'no earlier data';
  const p = ((cur - prev) / prev) * 100, good = inv ? p <= 0 : p >= 0;
  return `<span class="${good ? 'up' : 'down'}">${p >= 0 ? '+' : ''}${p.toFixed(0)}% vs previous</span>`;
};

/* ---------- drawer & forms ---------- */
function drawer(title, body, o = {}) {
  const ov = document.createElement('div'); ov.className = 'overlay';
  ov.innerHTML = `<div class="drawer ${o.wide ? 'wide' : ''}"><div class="dh"><h3>${title}</h3><button class="x" type="button">×</button></div><div class="db">${body}</div>
    <div class="df">${o.extra || ''}<button class="btn ghost" data-c type="button">${o.save === false ? 'Close' : 'Cancel'}</button>${o.save === false ? '' : `<button class="btn brand" data-s type="button">${o.saveLabel || 'Save'}</button>`}</div></div>`;
  const close = () => { ov.remove(); document.removeEventListener('keydown', esc_); o.onClose && o.onClose(); };
  const esc_ = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', esc_);
  ov.addEventListener('mousedown', (e) => e.target === ov && close());
  ov.querySelector('.x').onclick = close; ov.querySelector('[data-c]').onclick = close;
  document.body.appendChild(ov);
  const s = ov.querySelector('[data-s]');
  if (s && o.onSave) s.onclick = guard(async () => { s.disabled = true; try { await o.onSave(ov, close); } finally { s.disabled = false; } });
  return { el: ov, close };
}
function field(f, d) {
  const v = d[f.k] ?? f.def ?? '';
  const cls = f.full ? 'full' : '';
  if (f.t === 'section') return `<div class="sect">${f.label}</div>`;
  if (f.t === 'check') return `<label class="chk ${cls}"><input type="checkbox" name="${f.k}" ${+v ? 'checked' : ''}> ${f.label}</label>`;
  let inp;
  if (f.t === 'select') {
    const opts = Array.isArray(f.opts) ? f.opts : Object.entries(f.opts);
    inp = `<select name="${f.k}">${opts.map((x) => { const [val, lab] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}</select>`;
  } else if (f.t === 'textarea') inp = `<textarea name="${f.k}" placeholder="${esc(f.ph || '')}">${esc(v)}</textarea>`;
  else inp = `<input name="${f.k}" type="${f.t || 'text'}" value="${esc(v)}" placeholder="${esc(f.ph || '')}" ${f.step ? `step="${f.step}"` : ''} ${f.req ? 'required' : ''}>`;
  return `<label class="${cls}">${f.label}${inp}</label>`;
}
const formHTML = (fields, d = {}) => `<div class="form">${fields.map((f) => field(f, d)).join('')}</div>`;
function readForm(root, fields) {
  const o = {};
  for (const f of fields) {
    if (f.t === 'section') continue;
    const el = root.querySelector(`[name="${f.k}"]`); if (!el) continue;
    o[f.k] = f.t === 'check' ? (el.checked ? 1 : 0) : el.value;
  }
  return o;
}
const confirmDo = (msg) => window.confirm(msg);

/* ---------- state ---------- */
let ME = null, current = 'dashboard';
const NAV = [['dashboard', 'Dashboard'], ['orders', 'Orders'], ['designs', 'Designs'], ['affiliates', 'Affiliates'], ['production', 'Production'], ['payouts', 'Payouts'], ['savings', 'Savings'], ['tasks', 'Tasks'], ['leaderboard', 'Leaderboard'], ['targets', 'Targets'], ['settings', 'Settings']];
const TEAM_PAGES = ['tasks', 'leaderboard', 'settings'];
const navFor = () => (ME && ME.role === 'admin' ? NAV : NAV.filter((n) => TEAM_PAGES.includes(n[0])));
const view = () => $('#view');
const setActions = (h) => ($('#actions').innerHTML = h || '');

/* =============================================================
   DASHBOARD
   ============================================================= */
const DF = { days: '90', channel: 'all', group: 'week' };
async function pDashboard() {
  const d = await api(`/dashboard?days=${DF.days}&channel=${DF.channel}&group=${DF.group}`);
  const k = d.kpis, p = d.prev, x = d.extra;
  view().innerHTML = `
  <div class="bar">
    <select id="fd">${[['30', 'Last 30 days'], ['60', 'Last 60 days'], ['90', 'Last 90 days'], ['365', 'Last year'], ['all', 'All time']].map(([v, l]) => `<option value="${v}" ${DF.days === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <select id="fc"><option value="all">All channels</option>${Object.entries(CHANNEL).map(([v, l]) => `<option value="${v}" ${DF.channel === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <select id="fg">${['day', 'week', 'month'].map((v) => `<option value="${v}" ${DF.group === v ? 'selected' : ''}>Revenue by ${v}</option>`).join('')}</select>
  </div>
  <div class="kpis">
    ${kpi('Total orders', k.orders, chg(k.orders, p.orders))}${kpi('Units sold', k.units, chg(k.units, p.units))}
    ${kpi('Revenue', inr(k.revenue), chg(k.revenue, p.revenue))}${kpi('Net revenue', inr(k.net), chg(k.net, p.net))}
    ${kpi('Avg order value', inr(k.aov), chg(k.aov, p.aov))}${kpi('Gross profit', inr(k.profit), chg(k.profit, p.profit))}
    ${kpi('Active affiliates', x.activeAffiliates, 'sold in last 30 days')}${kpi('Total affiliates', x.totalAffiliates, '')}
    ${kpi('Designs live', x.designsLive, x.designsInstagram + ' on Instagram')}${kpi('Return rate', (k.returnRate * 100).toFixed(1) + '%', chg(k.returnRate, p.returnRate, true))}
  </div>
  <div class="grid">
    ${cc('c1', 'Revenue over time', 'Growth at a glance')}${cc('c2', 'Orders by channel', 'Where sales come from')}
    ${cc('c3', 'Top designs', 'Units sold')}${cc('c4', 'Top 10 affiliates', 'Revenue')}
    ${cc('c5', 'Orders by city', '')}${cc('c6', 'Order status funnel', 'Spot stuck orders')}
    ${cc('c7', 'Artform performance', 'Revenue')}${cc('c8', 'Targets vs actual', 'Units per month')}
  </div>`;
  $('#fd').onchange = (e) => { DF.days = e.target.value; render(); };
  $('#fc').onchange = (e) => { DF.channel = e.target.value; render(); };
  $('#fg').onchange = (e) => { DF.group = e.target.value; render(); };
  const L = (a) => a.map((i) => i.label), V = (a) => a.map((i) => i.value);
  mk('c1', 'line', L(d.revenueSeries).map((l) => (DF.group === 'month' ? fmonth(l) : fdate(l))), [{ label: 'Revenue ₹', data: V(d.revenueSeries), fill: true }]);
  mk('c2', 'doughnut', L(d.channels).map((c) => CHANNEL[c] || c), [{ data: V(d.channels) }]);
  mk('c3', 'bar', L(d.topDesigns), [{ label: 'Units', data: V(d.topDesigns) }], { h: 1 });
  mk('c4', 'bar', L(d.topAffiliates), [{ label: 'Revenue ₹', data: V(d.topAffiliates), backgroundColor: '#d08f91' }], { h: 1 });
  mk('c5', 'bar', L(d.cities), [{ label: 'Orders', data: V(d.cities), backgroundColor: '#c9b2ae' }]);
  mk('c6', 'bar', L(d.funnel).map((s) => STATUS[s]), [{ label: 'Orders', data: V(d.funnel) }], { h: 1 });
  mk('c7', 'bar', L(d.artforms), [{ label: 'Revenue ₹', data: V(d.artforms), backgroundColor: '#b3363b' }]);
  mk('c8', 'bar', d.targets.map((t) => fmonth(t.label)), [{ label: 'Actual units', data: d.targets.map((t) => t.actual) }, { label: 'Target units', data: d.targets.map((t) => t.target), type: 'line', borderColor: '#2b1416', backgroundColor: '#2b1416', pointRadius: 3 }]);
}

/* =============================================================
   ORDERS
   ============================================================= */
const OF = { q: '', status: 'all', channel: 'all' };
let ORD = [];
async function pOrders() {
  setActions('<button class="btn brand" id="newOrder">+ New order</button>');
  ORD = await api('/orders');
  view().innerHTML = `
  <div class="bar"><input class="grow" id="oq" placeholder="Search order ID, customer, phone, design" value="${esc(OF.q)}">
    <select id="os"><option value="all">All statuses</option>${Object.entries(STATUS).map(([v, l]) => `<option value="${v}" ${OF.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <select id="oc"><option value="all">All channels</option>${Object.entries(CHANNEL).map(([v, l]) => `<option value="${v}" ${OF.channel === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    <a class="btn ghost" href="/api/orders.csv">Export CSV</a></div>
  <div class="grid">${cc('o1', 'Orders per day', 'Last 30 days')}${cc('o2', 'Status breakdown', '')}${cc('o3', 'COD vs prepaid', '')}</div>
  <div class="tw"><table><thead><tr><th>Order</th><th>Date</th><th>Customer</th><th>Design</th><th>Size</th><th class="num">Qty</th><th class="num">Revenue</th><th>Channel</th><th>Affiliate</th><th class="num">Commission</th><th>Status</th><th>Payment</th></tr></thead><tbody id="ob"></tbody></table></div>`;
  $('#newOrder').onclick = () => orderForm();
  $('#oq').oninput = (e) => { OF.q = e.target.value; drawOrders(); };
  $('#os').onchange = (e) => { OF.status = e.target.value; drawOrders(); };
  $('#oc').onchange = (e) => { OF.channel = e.target.value; drawOrders(); };
  drawOrders();
  const cut = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const byDay = group(ORD.filter((o) => o.order_date >= cut), (o) => o.order_date, () => 1);
  const days = Object.keys(byDay).sort();
  mk('o1', 'bar', days.map(fdate), [{ label: 'Orders', data: days.map((d) => byDay[d]) }]);
  mk('o2', 'doughnut', Object.values(STATUS), [{ data: Object.keys(STATUS).map((s) => ORD.filter((o) => o.status === s).length) }]);
  mk('o3', 'doughnut', ['COD', 'Prepaid', 'Pending'], [{ data: [ORD.filter((o) => o.payment === 'cod').length, ORD.filter((o) => o.payment.startsWith('paid')).length, ORD.filter((o) => o.payment === 'pending').length] }]);
}
function drawOrders() {
  const q = OF.q.toLowerCase();
  const rows = ORD.filter((o) => (OF.status === 'all' || o.status === OF.status) && (OF.channel === 'all' || o.channel === OF.channel)
    && (!q || [o.code, o.customer, o.phone, o.design].join(' ').toLowerCase().includes(q)));
  $('#ob').innerHTML = rows.map((o) => `<tr class="click" data-id="${o.id}"><td><b>${o.code}</b></td><td>${fdate(o.order_date)}</td><td>${esc(o.customer)}</td><td>${esc(o.design)}</td><td>${o.size}</td><td class="num">${o.qty}</td><td class="num">${inr(o.revenue)}</td><td>${CHANNEL[o.channel] || o.channel}</td><td>${esc(o.affiliate || '-')}</td><td class="num">${o.affiliate ? inr(o.commission) : '-'}</td><td>${tag(o.status)}</td><td>${PAYMENT[o.payment] || o.payment}</td></tr>`).join('')
    || '<tr><td colspan="12" class="empty">No orders match.</td></tr>';
  $('#ob').querySelectorAll('tr.click').forEach((tr) => (tr.onclick = guard(() => orderDetail(tr.dataset.id))));
}
async function orderDetail(id) {
  const o = await api('/orders/' + id);
  const F = [
    { k: 'status', label: 'Status', t: 'select', opts: STATUS }, { k: 'payment', label: 'Payment', t: 'select', opts: PAYMENT },
    { k: 'size', label: 'Size', t: 'select', opts: SIZES }, { k: 'discount', label: 'Discount ₹', t: 'number' },
    { k: 'tracking_no', label: 'Tracking no.', full: 1 }, { k: 'notes', label: 'Notes', t: 'textarea', full: 1 },
  ];
  drawer(`${o.code}`, `
    <p style="margin-top:0"><b>${esc(o.customer)}</b> · ${esc(o.phone)} · ${esc(o.city || '')}<br>
    ${esc(o.design)} (${o.design_code}) × ${o.qty}, size ${o.size}<br>
    Price ${inr(o.price)} · Discount ${inr(o.discount)} · <b>Revenue ${inr(o.revenue)}</b><br>
    Channel ${CHANNEL[o.channel]}${o.affiliate ? ` · ${esc(o.affiliate)} gets ${inr(o.commission_flat)} per piece = ${inr(o.commission)}` : ''}<br>
    Net ${inr(o.net_revenue)} · Profit ${inr(o.profit)}</p>
    ${formHTML(F, o)}
    <div class="sect" style="margin-top:20px">History</div>
    <ul class="tl">${o.events.map((e) => `<li>${tag(e.status)} <span class="muted">${new Date(e.at.replace(' ', 'T') + 'Z').toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></li>`).join('')}</ul>`,
    {
      extra: ME.role === 'admin' ? '<button class="btn danger" data-d style="margin-right:auto" type="button">Delete</button>' : '',
      onSave: async (el, close) => { await api('/orders/' + id, { method: 'PUT', body: readForm(el, F) }); close(); toast('Order updated'); render(); },
    });
  const del = $('[data-d]'); if (del) del.onclick = guard(async () => { if (confirmDo('Delete this order permanently?')) { await api('/orders/' + id, { method: 'DELETE' }); document.querySelector('.overlay').remove(); toast('Deleted'); render(); } });
}
async function orderForm() {
  const [designs, affs, custs] = await Promise.all([api('/designs'), api('/affiliates'), api('/customers')]);
  const live = designs.filter((d) => d.status === 'live' || d.status === 'draft');
  const F = [
    { k: 'phone', label: 'Phone *', req: 1, ph: '10 digit number' }, { k: 'customer_name', label: 'Customer name *', req: 1 },
    { k: 'city', label: 'City', def: 'Mumbai' }, { k: 'instagram', label: 'Instagram' },
    { k: 'design_id', label: 'Design *', t: 'select', opts: live.map((d) => [d.id, `${d.name} (${inr(d.price)})`]) },
    { k: 'size', label: 'Size', t: 'select', opts: SIZES, def: 'M' }, { k: 'qty', label: 'Quantity', t: 'number', def: 1 },
    { k: 'order_date', label: 'Order date', t: 'date', def: new Date().toISOString().slice(0, 10) },
    { k: 'channel', label: 'Channel', t: 'select', opts: CHANNEL },
    { k: 'affiliate_id', label: 'Affiliate', t: 'select', opts: [['', 'No affiliate'], ...affs.filter((a) => a.status === 'active').map((a) => [a.id, `${a.name} (${a.city}, ₹${a.commission_flat}/piece)`])] },
    { k: 'discount', label: 'Discount ₹', t: 'number', def: 0 }, { k: 'payment', label: 'Payment', t: 'select', opts: PAYMENT },
    { k: 'status', label: 'Status', t: 'select', opts: STATUS }, { k: 'notes', label: 'Notes', t: 'textarea', full: 1 },
  ];
  const dr = drawer('New order', formHTML(F, {}) + '<div class="total" id="ototal" style="margin-top:12px"></div>', {
    saveLabel: 'Create order',
    onSave: async (el, close) => {
      const b = readForm(el, F); if (!b.phone || b.phone.replace(/\D/g, '').length < 10) throw new Error('Enter a 10 digit phone number');
      await api('/orders', { method: 'POST', body: b }); close(); toast('Order created'); render();
    },
  });
  const el = dr.el, g = (n) => el.querySelector(`[name="${n}"]`);
  const calc = () => {
    const d = designs.find((x) => x.id == g('design_id').value); if (!d) return;
    const qty = Math.max(1, +g('qty').value || 1), disc = +g('discount').value || 0, a = affs.find((x) => x.id == g('affiliate_id').value);
    const rev = d.price * qty - disc, comm = a ? a.commission_flat * qty : 0;
    el.querySelector('#ototal').innerHTML = `<span>Revenue <b>${inr(rev)}</b></span><span>Affiliate commission <b>${inr(comm)}</b></span><span>Net <b>${inr(rev - comm)}</b></span>`;
  };
  const designSel = g('design_id');
  const syncSizes = () => { const d = designs.find((x) => x.id == designSel.value); const sz = (d?.sizes || SIZES.join(',')).split(',').map((s) => s.trim()).filter(Boolean); g('size').innerHTML = sz.map((s) => `<option ${s === 'M' ? 'selected' : ''}>${s}</option>`).join(''); };
  designSel.onchange = () => { syncSizes(); calc(); }; syncSizes();
  ['qty', 'discount', 'affiliate_id'].forEach((n) => (g(n).oninput = g(n).onchange = calc));
  g('affiliate_id').addEventListener('change', () => { if (g('affiliate_id').value) g('channel').value = 'affiliate'; });
  g('phone').addEventListener('input', () => {
    const p = g('phone').value.replace(/\D/g, '').slice(-10), c = custs.find((x) => x.phone === p);
    if (c) { g('customer_name').value = c.name; g('city').value = c.city || ''; g('instagram').value = c.instagram || ''; toast('Existing customer found'); }
  });
  calc();
}

/* =============================================================
   DESIGNS (with drag & drop images)
   ============================================================= */
let DES = [];
async function pDesigns() {
  setActions('<button class="btn brand" id="addD">+ Add design</button>');
  DES = await api('/designs');
  view().innerHTML = `
  <div class="dgrid">${DES.map((d) => `<div class="dcard" data-id="${d.id}">
    <div class="dimg ${d.cover ? '' : 'ph linen'}" ${d.cover ? `style="background-image:url('${d.cover}')"` : ''}>${d.cover ? '' : 'Open this design<br>to add photos'}</div>
    <div class="dbody"><b>${esc(d.name)}</b>
      <span class="muted">${esc([d.artform, d.origin, d.category].filter(Boolean).join(' · ') || 'Add details')}</span>
      <span>${inr(d.price)} <span class="muted">· margin ${inr(d.margin)}</span></span>
      ${d.batch_size ? `<div class="meter"><i style="width:${d.stock_left / d.batch_size * 100}%"></i></div>` : ''}
      <span class="muted">${d.batch_size ? `${d.stock_left} of ${d.batch_size} left · ` : ''}${d.units_sold} sold</span>
      <span>${tag(d.status, DSTATUS[d.status])} ${d.on_instagram ? '<span class="muted">Instagram ✓</span>' : ''}</span></div></div>`).join('') || '<div class="empty">No designs yet. Add your first one.</div>'}</div>
  <div class="grid">${cc('d1', 'Units sold per design', '')}${cc('d2', 'Revenue per design', '')}${cc('d3', 'Revenue by artform', '')}${cc('d4', 'Sales by size', 'Which sizes to stitch more of')}</div>`;
  $('#addD').onclick = () => designForm();
  view().querySelectorAll('.dcard').forEach((c) => (c.onclick = () => designForm(+c.dataset.id)));
  const n = DES.map((d) => d.name);
  mk('d1', 'bar', n, [{ label: 'Units', data: DES.map((d) => d.units_sold) }], { h: 1 });
  mk('d2', 'bar', n, [{ label: 'Revenue ₹', data: DES.map((d) => d.revenue), backgroundColor: '#d08f91' }], { h: 1 });
  const art = group(DES, (d) => d.artform || 'Other', (d) => d.revenue);
  mk('d3', 'doughnut', Object.keys(art), [{ data: Object.values(art) }]);
  const o = await api('/orders'); const sz = group(o.filter((x) => x.counted), (x) => x.size, (x) => x.qty);
  mk('d4', 'bar', SIZES, [{ label: 'Units', data: SIZES.map((s) => sz[s] || 0), backgroundColor: '#c9b2ae' }]);
}
const DFIELDS = [
  { t: 'section', label: 'Basics' },
  { k: 'name', label: 'Design name *', req: 1, full: 1 },
  { k: 'category', label: 'Category', t: 'select', opts: ['Oversized tee', 'Shirt', 'Jacket', 'Co-ord', 'Kurta-shirt', 'Dress', 'Hoodie', 'Other'] },
  { k: 'status', label: 'Status', t: 'select', opts: DSTATUS, def: 'draft' },
  { k: 'artform', label: 'Artform', ph: 'Chikankari, Madhubani, Warli…' }, { k: 'origin', label: 'Artform origin (state)' },
  { k: 'story', label: 'Story line (shown on website)', t: 'textarea', full: 1 },
  { t: 'section', label: 'Details' },
  { k: 'fabric', label: 'Fabric' }, { k: 'colours', label: 'Colours', ph: 'Black, Cream' },
  { k: 'sizes', label: 'Sizes available', def: 'S,M,L,XL', ph: 'S,M,L,XL' }, { k: 'batch_size', label: 'Drop / batch size', t: 'number', def: 0 },
  { k: 'launch_date', label: 'Launch date', t: 'date' }, { k: 'price', label: 'Selling price ₹', t: 'number', def: 0 },
  { k: 'on_instagram', label: 'Posted on Instagram', t: 'check' }, { k: 'instagram_url', label: 'Instagram post link', full: 1 },
  { t: 'section', label: 'Cost per piece ₹' },
  { k: 'cost_fabric', label: 'Fabric', t: 'number', def: 0 }, { k: 'cost_embroidery', label: 'Embroidery / artwork', t: 'number', def: 0 },
  { k: 'cost_tailoring', label: 'Tailoring', t: 'number', def: 0 }, { k: 'cost_packaging', label: 'Labels, trims, packaging', t: 'number', def: 0 },
  { k: 'cost_shipping', label: 'Shipping', t: 'number', def: 0 }, { k: 'cost_buffer', label: 'Returns / COD buffer', t: 'number', def: 0 },
  { k: 'notes', label: 'Internal notes', t: 'textarea', full: 1 },
];
async function designForm(id) {
  let d = id ? await api('/designs/' + id) : {};
  let queue = []; // files waiting for a new design
  const body = `<div class="sect" style="margin-top:0">Images</div>
    <div class="drop" id="drop"><b>Drag and drop images here</b><br>or click to choose. JPG, PNG, WEBP. First image is the cover.</div>
    <input type="file" id="pick" accept="image/*" multiple hidden>
    <div class="thumbs" id="thumbs"></div>
    <div style="height:14px"></div>${formHTML(DFIELDS, d)}
    <div class="total" id="dtotal" style="margin-top:12px"></div>`;
  const dr = drawer(id ? 'Edit design · ' + d.code : 'Add design', body, {
    wide: true, saveLabel: id ? 'Save changes' : 'Create design',
    extra: id ? '<button class="btn danger" data-del style="margin-right:auto" type="button">Delete</button>' : '',
    onSave: async (el, close) => {
      const b = readForm(el, DFIELDS); if (!b.name) throw new Error('Design name is required');
      const saved = await api(id ? '/designs/' + id : '/designs', { method: id ? 'PUT' : 'POST', body: b });
      for (const f of !id ? queue : []) { const fd = new FormData(); fd.append('images', f); await api(`/designs/${saved.id}/images`, { method: 'POST', body: fd }); }
      close(); toast(id ? 'Design saved' : 'Design created'); render();
    },
    onClose: () => queue.forEach((f) => f._u && URL.revokeObjectURL(f._u)),
  });
  const el = dr.el, thumbs = el.querySelector('#thumbs'), drop = el.querySelector('#drop'), pick = el.querySelector('#pick');
  const paint = () => {
    const existing = (d.images || []).map((im, i) => `<div class="th"><img src="${im.url}" alt=""><span class="cv" ${i ? 'hidden' : ''}>Cover</span><button class="rm" data-rm="${im.id}" type="button" title="Remove">×</button>
      <div class="acts"><input data-lab="${im.id}" value="${esc(im.label || '')}" placeholder="Label (front, back…)">${i ? `<button class="btn ghost sm" data-cover="${im.id}" type="button">Cover</button>` : ''}</div></div>`);
    const queued = queue.map((f, i) => { f._u = f._u || URL.createObjectURL(f); return `<div class="th"><img src="${f._u}" alt=""><span class="cv" ${i ? 'hidden' : ''}>Cover</span><button class="rm" data-q="${i}" type="button">×</button><div class="acts muted" style="font-size:11px">Uploads when you save</div></div>`; });
    thumbs.innerHTML = existing.concat(queued).join('');
    thumbs.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = guard(async () => { d = await api('/images/' + b.dataset.rm, { method: 'DELETE' }); paint(); })));
    thumbs.querySelectorAll('[data-cover]').forEach((b) => (b.onclick = guard(async () => { d = await api('/images/' + b.dataset.cover, { method: 'PUT', body: { cover: 1 } }); paint(); })));
    thumbs.querySelectorAll('[data-lab]').forEach((i) => (i.onchange = guard(async () => { await api('/images/' + i.dataset.lab, { method: 'PUT', body: { label: i.value } }); })));
    thumbs.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => { queue.splice(+b.dataset.q, 1); paint(); }));
  };
  const DROP = '<b>Drag and drop images here</b><br>or click to choose. JPG, PNG, WEBP. First image is the cover.';
  const addFiles = guard(async (list) => {
    const files = [...list].filter((f) => f.type.startsWith('image/')); if (!files.length) return toast('Please drop image files', true);
    try {
      const small = [];
      for (let i = 0; i < files.length; i++) { drop.innerHTML = `<b>Preparing image ${i + 1} of ${files.length}…</b>`; small.push(await shrink(files[i])); }
      if (id) {
        for (let i = 0; i < small.length; i++) { drop.innerHTML = `<b>Uploading ${i + 1} of ${small.length}…</b>`; const fd = new FormData(); fd.append('images', small[i]); d = await api(`/designs/${id}/images`, { method: 'POST', body: fd }); paint(); }
        toast(small.length + ' image(s) added');
      } else queue.push(...small);
    } finally { drop.innerHTML = DROP; }
    paint();
  });
  drop.onclick = () => pick.click(); pick.onchange = () => { addFiles(pick.files); pick.value = ''; };
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));
  el.addEventListener('dragover', (e) => e.preventDefault()); el.addEventListener('drop', (e) => { if (!drop.contains(e.target)) e.preventDefault(); });
  paint();
  const total = () => {
    const v = (n) => +el.querySelector(`[name="${n}"]`).value || 0;
    const c = ['cost_fabric', 'cost_embroidery', 'cost_tailoring', 'cost_packaging', 'cost_shipping', 'cost_buffer'].reduce((s, n) => s + v(n), 0), p = v('price');
    el.querySelector('#dtotal').innerHTML = `<span>Total cost <b>${inr(c)}</b></span><span>Margin <b>${inr(p - c)}</b>${p ? ` (${((p - c) / p * 100).toFixed(0)}%)` : ''}</span>${id ? `<span>Sold <b>${d.units_sold}</b> · ${d.stock_left} left</span>` : ''}`;
  };
  el.querySelectorAll('input[type=number]').forEach((i) => (i.oninput = total)); total();
  const del = el.querySelector('[data-del]');
  if (del) del.onclick = guard(async () => { if (confirmDo('Delete this design and its images?')) { await api('/designs/' + id, { method: 'DELETE' }); dr.close(); toast('Design deleted'); render(); } });
}

/* =============================================================
   AFFILIATES
   ============================================================= */
const AFIELDS = [
  { k: 'name', label: 'Name *', req: 1 }, { k: 'instagram', label: 'Instagram handle' }, { k: 'followers', label: 'Followers', t: 'number', def: 0 },
  { k: 'city', label: 'City', def: 'Mumbai' }, { k: 'area', label: 'Area / college' },
  { k: 'type', label: 'Type', t: 'select', opts: ['College ambassador', 'Micro-influencer', 'Reseller', 'Friend referral'] },
  { k: 'referral_code', label: 'Referral code', ph: 'Auto, e.g. RIYA10' }, { k: 'commission_flat', label: 'Commission per piece ₹', t: 'number', def: 200 },
  { k: 'phone', label: 'Phone' }, { k: 'upi_id', label: 'UPI ID' },
  { k: 'status', label: 'Status', t: 'select', opts: { active: 'Active', inactive: 'Inactive', paused: 'Paused' } }, { k: 'joined_on', label: 'Joined on', t: 'date' },
];
async function pAffiliates() {
  setActions('<button class="btn brand" id="addA">+ Add affiliate</button>');
  const A = await api('/affiliates');
  const act = A.filter((a) => a.month_orders > 0).length, byRev = [...A].sort((a, b) => b.revenue - a.revenue);
  view().innerHTML = `
  <div class="kpis">${kpi('Affiliates', A.length, A.filter((a) => a.status === 'active').length + ' active')}${kpi('Sold this month', act, '')}${kpi('Revenue via affiliates', inr(sum(A, (a) => a.revenue)), '')}${kpi('Commission due', inr(sum(A, (a) => a.due)), 'delivered, unpaid')}</div>
  <div class="grid">${cc('a1', 'Leaderboard', 'Top affiliates by revenue')}${cc('a2', 'Active vs inactive', 'Sold this month')}${cc('a3', 'Orders by city', 'Delhi vs Mumbai')}${cc('a4', 'Commission paid vs due', 'Top 8')}${cc('a5', 'Affiliates by city', '')}</div>
  <div class="tw"><table><thead><tr><th>ID</th><th>Name</th><th>Instagram</th><th>Area</th><th>Type</th><th>City</th><th>Code</th><th class="num">Per piece</th><th class="num">Orders</th><th class="num">Revenue</th><th class="num">Earned</th><th class="num">Paid</th><th class="num">Due</th><th>Status</th></tr></thead><tbody>
  ${byRev.map((a) => `<tr class="click" data-id="${a.id}"><td>${a.code}</td><td><b>${esc(a.name)}</b></td><td>${esc(a.instagram || '')}</td><td>${esc(a.area || '')}</td><td>${esc(a.type || '')}</td><td>${esc(a.city || '')}</td><td>${esc(a.referral_code)}</td>
   <td class="num">${inr(a.commission_flat)}</td><td class="num">${a.orders}</td><td class="num">${inr(a.revenue)}</td><td class="num">${inr(a.earned)}</td><td class="num">${inr(a.paid)}</td><td class="num">${inr(a.due)}</td><td>${tag(a.status, a.status[0].toUpperCase() + a.status.slice(1))}</td></tr>`).join('')}</tbody></table></div>`;
  $('#addA').onclick = () => affForm();
  view().querySelectorAll('tr.click').forEach((tr) => (tr.onclick = () => affForm(A.find((x) => x.id == tr.dataset.id))));
  const t = byRev.slice(0, 10);
  mk('a1', 'bar', t.map((a) => a.name), [{ label: 'Revenue ₹', data: t.map((a) => a.revenue), backgroundColor: '#d08f91' }], { h: 1 });
  mk('a2', 'doughnut', ['Sold this month', 'No sale yet'], [{ data: [act, A.length - act] }]);
  const ar = topN(group(A, (a) => a.city || 'Other', (a) => a.orders), 10); mk('a3', 'bar', ar.map((x) => x[0]), [{ label: 'Orders', data: ar.map((x) => x[1]), backgroundColor: '#c9b2ae' }]);
  const t8 = byRev.slice(0, 8); mk('a4', 'bar', t8.map((a) => a.name), [{ label: 'Paid', data: t8.map((a) => a.paid) }, { label: 'Due', data: t8.map((a) => a.due), backgroundColor: '#d08f91' }], { stack: 1 });
  const ty = group(A, (a) => a.city || 'Other', () => 1); mk('a5', 'doughnut', Object.keys(ty), [{ data: Object.values(ty) }]);
}
function affForm(a) {
  drawer(a ? 'Edit ' + a.code : 'Add affiliate', formHTML(AFIELDS, a || {}) + (a ? `<p class="hint" style="margin-top:14px">Referral link: <b>yourbrand.in/?ref=${esc(a.referral_code)}</b><br>Commission: <b>${inr(a.commission_flat)}</b> per piece. Earned ${inr(a.earned)}, paid ${inr(a.paid)}, due ${inr(a.due)}.</p>` : ''), {
    extra: a ? '<button class="btn danger" data-del style="margin-right:auto" type="button">Delete</button>' : '',
    onSave: async (el, close) => { const b = readForm(el, AFIELDS); await api(a ? '/affiliates/' + a.id : '/affiliates', { method: a ? 'PUT' : 'POST', body: b }); close(); toast('Saved'); render(); },
  });
  const del = $('[data-del]'); if (del) del.onclick = guard(async () => { if (confirmDo('Delete this affiliate?')) { await api('/affiliates/' + a.id, { method: 'DELETE' }); document.querySelector('.overlay').remove(); toast('Deleted'); render(); } });
}

/* =============================================================
   CUSTOMERS
   ============================================================= */
async function pCustomers() {
  const C = (await api('/customers')).filter((c) => c.orders > 0 || true);
  const buyers = C.filter((c) => c.orders > 0), rep = buyers.filter((c) => c.orders > 1);
  view().innerHTML = `
  <div class="kpis">${kpi('Customers', C.length, '')}${kpi('Repeat buyers', rep.length, buyers.length ? (rep.length / buyers.length * 100).toFixed(0) + '% of buyers' : '')}${kpi('Avg lifetime value', inr(buyers.length ? sum(buyers, (c) => c.total_spent) / buyers.length : 0), '')}</div>
  <div class="grid">${cc('u1', 'New vs repeat', '')}${cc('u2', 'Customers by city', '')}${cc('u3', 'Top 10 by lifetime value', '')}</div>
  <div class="bar"><input class="grow" id="cq" placeholder="Search name, phone, city"></div>
  <div class="tw"><table><thead><tr><th>ID</th><th>Name</th><th>Phone</th><th>Instagram</th><th>City</th><th>First order</th><th class="num">Orders</th><th class="num">Total spent</th><th>Came via</th></tr></thead><tbody id="cb"></tbody></table></div>`;
  const draw = () => {
    const s = $('#cq').value.toLowerCase();
    $('#cb').innerHTML = C.filter((c) => !s || [c.name, c.phone, c.city].join(' ').toLowerCase().includes(s)).map((c) => `<tr class="click" data-id="${c.id}"><td>${c.code}</td><td><b>${esc(c.name)}</b></td><td>${c.phone}</td><td>${esc(c.instagram || '')}</td><td>${esc(c.city || '')}</td><td>${fdate(c.first_order)}</td><td class="num">${c.orders}</td><td class="num">${inr(c.total_spent)}</td><td>${esc(CHANNEL[c.came_via] || c.came_via || '-')}</td></tr>`).join('');
    $('#cb').querySelectorAll('tr.click').forEach((tr) => (tr.onclick = () => custForm(C.find((x) => x.id == tr.dataset.id))));
  };
  $('#cq').oninput = draw; draw();
  mk('u1', 'doughnut', ['New (1 order)', 'Repeat'], [{ data: [buyers.length - rep.length, rep.length] }]);
  const ct = topN(group(C, (c) => c.city || 'Unknown', () => 1), 8); mk('u2', 'bar', ct.map((x) => x[0]), [{ label: 'Customers', data: ct.map((x) => x[1]), backgroundColor: '#b3363b' }]);
  const t = buyers.slice(0, 10); mk('u3', 'bar', t.map((c) => c.name), [{ label: 'Spent ₹', data: t.map((c) => c.total_spent) }], { h: 1 });
}
function custForm(c) {
  const F = [{ k: 'name', label: 'Name', req: 1 }, { k: 'email', label: 'Email' }, { k: 'instagram', label: 'Instagram' }, { k: 'city', label: 'City' }, { k: 'notes', label: 'Notes', t: 'textarea', full: 1 }];
  drawer(c.name + ' · ' + c.phone, formHTML(F, c), { onSave: async (el, close) => { await api('/customers/' + c.id, { method: 'PUT', body: readForm(el, F) }); close(); toast('Saved'); render(); } });
}

/* =============================================================
   PRODUCTION
   ============================================================= */
async function pProduction() {
  setActions('<button class="btn brand" id="addB">+ New batch</button>');
  const [B, D] = await Promise.all([api('/batches'), api('/designs')]);
  view().innerHTML = `
  <div class="kan">${Object.entries(STAGES).map(([s, l]) => `<div class="col"><h4>${l} (${B.filter((b) => b.status === s).length})</h4>${B.filter((b) => b.status === s).map((b) => `<div class="kc" data-id="${b.id}"><b>${b.code}</b> ${esc(b.design)}<br>${b.pieces_received}/${b.pieces_ordered} pcs · ${esc(b.tailor || '')}</div>`).join('') || '<div class="muted" style="font-size:12px">Empty</div>'}</div>`).join('')}</div>
  <div class="grid">${cc('p1', 'Stock on hand per design', 'Received minus sold')}${cc('p2', 'Cost per batch', 'Fabric ₹')}</div>
  <div class="tw"><table><thead><tr><th>Batch</th><th>Design</th><th class="num">Metres</th><th class="num">Fabric cost</th><th>Tailor</th><th>Embroidery by</th><th class="num">Ordered</th><th class="num">Received</th><th>Start</th><th>Ready</th><th>Stage</th></tr></thead><tbody>
  ${B.map((b) => `<tr class="click" data-id="${b.id}"><td><b>${b.code}</b></td><td>${esc(b.design)}</td><td class="num">${b.fabric_metres}</td><td class="num">${inr(b.fabric_cost)}</td><td>${esc(b.tailor || '')}</td><td>${esc(b.embroidery_by || '')}</td><td class="num">${b.pieces_ordered}</td><td class="num">${b.pieces_received}</td><td>${fdate(b.start_date)}</td><td>${fdate(b.ready_date)}</td><td>${STAGES[b.status] || b.status}</td></tr>`).join('') || '<tr><td colspan="11" class="empty">No batches yet.</td></tr>'}</tbody></table></div>`;
  $('#addB').onclick = () => batchForm(null, D);
  view().querySelectorAll('[data-id]').forEach((e) => (e.onclick = () => batchForm(B.find((b) => b.id == e.dataset.id), D)));
  const recv = group(B, (b) => b.design_id, (b) => b.pieces_received);
  mk('p1', 'bar', D.map((d) => d.name), [{ label: 'In stock', data: D.map((d) => Math.max(0, (recv[d.id] || 0) - d.units_sold)), backgroundColor: '#c9b2ae' }], { h: 1 });
  mk('p2', 'bar', B.map((b) => b.code), [{ label: 'Fabric ₹', data: B.map((b) => b.fabric_cost) }]);
}
function batchForm(b, D) {
  const F = [
    { k: 'design_id', label: 'Design', t: 'select', opts: D.map((d) => [d.id, d.name]) }, { k: 'status', label: 'Stage', t: 'select', opts: STAGES },
    { k: 'fabric_metres', label: 'Fabric bought (m)', t: 'number', def: 0 }, { k: 'fabric_cost', label: 'Fabric cost ₹', t: 'number', def: 0 },
    { k: 'tailor', label: 'Tailor' }, { k: 'embroidery_by', label: 'Embroidery done by' },
    { k: 'pieces_ordered', label: 'Pieces ordered', t: 'number', def: 0 }, { k: 'pieces_received', label: 'Pieces received', t: 'number', def: 0 },
    { k: 'start_date', label: 'Start date', t: 'date' }, { k: 'ready_date', label: 'Ready date', t: 'date' },
  ];
  drawer(b ? 'Edit ' + b.code : 'New batch', formHTML(F, b || {}), {
    extra: b ? '<button class="btn danger" data-del style="margin-right:auto" type="button">Delete</button>' : '',
    onSave: async (el, close) => { await api(b ? '/batches/' + b.id : '/batches', { method: b ? 'PUT' : 'POST', body: readForm(el, F) }); close(); toast('Saved'); render(); },
  });
  const del = $('[data-del]'); if (del) del.onclick = guard(async () => { if (confirmDo('Delete batch?')) { await api('/batches/' + b.id, { method: 'DELETE' }); document.querySelector('.overlay').remove(); render(); } });
}

/* =============================================================
   PAYOUTS
   ============================================================= */
async function pPayouts() {
  const P = await api('/payouts');
  setActions(ME.role === 'admin' ? '<button class="btn brand" id="gen">Generate this month</button>' : '');
  view().innerHTML = `
  <div class="kpis">${kpi('Paid so far', inr(sum(P.filter((p) => p.status === 'paid'), (p) => p.amount)), '')}${kpi('Due now', inr(sum(P.filter((p) => p.status === 'due'), (p) => p.amount)), P.filter((p) => p.status === 'due').length + ' payouts')}</div>
  <div class="grid">${cc('y1', 'Payouts per month', 'Paid vs due')}</div>
  <div class="tw"><table><thead><tr><th>ID</th><th>Affiliate</th><th>UPI</th><th>Period</th><th class="num">Amount</th><th>Paid on</th><th>Method</th><th>Reference</th><th>Status</th><th></th></tr></thead><tbody>
  ${P.map((p) => `<tr><td>${p.code}</td><td><b>${esc(p.affiliate)}</b></td><td>${esc(p.upi_id || '')}</td><td>${fmonth(p.period)}</td><td class="num">${inr(p.amount)}</td><td>${fdate(p.paid_on)}</td><td>${esc(p.method || '-')}</td><td>${esc(p.reference || '-')}</td><td>${tag(p.status, p.status === 'paid' ? 'Paid' : 'Due')}</td><td>${p.status === 'due' && ME.role === 'admin' ? `<button class="btn sm" data-pay="${p.id}">Mark paid</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="10" class="empty">No payouts yet. Click Generate once orders are delivered.</td></tr>'}</tbody></table></div>`;
  const g = $('#gen'); if (g) g.onclick = guard(async () => { const r = await api('/payouts/generate', { method: 'POST', body: {} }); toast(r.created + ' payout(s) created'); render(); });
  view().querySelectorAll('[data-pay]').forEach((b) => (b.onclick = () => {
    const F = [{ k: 'method', label: 'Method', t: 'select', opts: ['UPI', 'Bank transfer'] }, { k: 'reference', label: 'Reference no.' }];
    drawer('Mark as paid', formHTML(F, {}), { saveLabel: 'Mark paid', onSave: async (el, close) => { await api(`/payouts/${b.dataset.pay}/pay`, { method: 'PUT', body: readForm(el, F) }); close(); toast('Marked paid'); render(); } });
  }));
  const months = [...new Set(P.map((p) => p.period))].sort();
  mk('y1', 'bar', months.map(fmonth), [{ label: 'Paid', data: months.map((m) => sum(P.filter((p) => p.period === m && p.status === 'paid'), (p) => p.amount)) }, { label: 'Due', data: months.map((m) => sum(P.filter((p) => p.period === m && p.status === 'due'), (p) => p.amount)), backgroundColor: '#d08f91' }], { stack: 1 });
}

/* =============================================================
   TARGETS
   ============================================================= */
async function pTargets() {
  setActions('<button class="btn ghost" id="addM">+ Add next month</button>');
  const T = await api('/targets'), cur = new Date().toISOString().slice(0, 7);
  const tu = sum(T, (t) => t.target_units), tr = sum(T, (t) => t.target_revenue);
  view().innerHTML = `<p class="hint" style="margin-top:0">These are <b>targets</b>, not real sales. Actuals are calculated from your orders. Edit a target and it saves when you leave the box.</p>
  <div class="kpis">${kpi('Year plan units', tu.toLocaleString('en-IN'), 'target')}${kpi('Year plan revenue', inr(tr), 'target')}</div>
  <div class="grid">${cc('t1', 'Units: target vs actual', '')}${cc('t2', 'Revenue: target vs actual', '')}</div>
  <div class="tw"><table><thead><tr><th>Month</th><th class="num">Target units</th><th class="num">Target revenue ₹</th><th class="num">Actual units</th><th class="num">Actual revenue</th><th class="num">% of target</th></tr></thead><tbody>
  ${T.map((t) => { const past = t.month <= cur, pct = t.target_units ? t.actual_units / t.target_units * 100 : 0; return `<tr><td><b>${fmonth(t.month)}</b></td><td class="num"><input type="number" data-m="${t.month}" data-f="target_units" value="${t.target_units}" style="width:90px;text-align:right"></td><td class="num"><input type="number" data-m="${t.month}" data-f="target_revenue" value="${t.target_revenue}" style="width:120px;text-align:right"></td><td class="num">${past ? t.actual_units : '-'}</td><td class="num">${past ? inr(t.actual_revenue) : '-'}</td><td class="num">${past ? `<span class="${pct >= 100 ? 'up' : 'down'}">${pct.toFixed(0)}% ${pct >= 100 ? 'on track' : 'behind'}</span>` : '-'}</td></tr>`; }).join('')}</tbody></table></div>`;
  view().querySelectorAll('input[data-m]').forEach((i) => (i.onchange = guard(async () => {
    const m = i.dataset.m, row = T.find((t) => t.month === m); row[i.dataset.f] = +i.value;
    await api('/targets/' + m, { method: 'PUT', body: { target_units: row.target_units, target_revenue: row.target_revenue } }); toast('Target saved'); render();
  })));
  $('#addM').onclick = guard(async () => {
    const last = T.length ? T[T.length - 1] : { month: cur, target_units: 100, target_revenue: 179900 }; const d = new Date(last.month + '-01T00:00:00'); d.setMonth(d.getMonth() + 1);
    const m = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); await api('/targets/' + m, { method: 'PUT', body: { target_units: last.target_units, target_revenue: last.target_revenue } }); render();
  });
  const lb = T.map((t) => fmonth(t.month));
  mk('t1', 'bar', lb, [{ label: 'Actual', data: T.map((t) => (t.month <= cur ? t.actual_units : null)) }, { label: 'Target', data: T.map((t) => t.target_units), type: 'line', borderColor: '#2b1416', backgroundColor: '#2b1416', pointRadius: 3 }]);
  mk('t2', 'bar', lb, [{ label: 'Actual ₹', data: T.map((t) => (t.month <= cur ? t.actual_revenue : null)), backgroundColor: '#8a1c20' }, { label: 'Target ₹', data: T.map((t) => t.target_revenue), type: 'line', borderColor: '#d08f91', backgroundColor: '#d08f91', pointRadius: 3 }]);
}

/* =============================================================
   SETTINGS
   ============================================================= */
async function pSettings() {
  const S = await api('/settings'), admin = ME.role === 'admin';
  const users = admin ? await api('/users') : [];
  view().innerHTML = `<div class="grid">
   <div class="card"><h3>Affiliate commission</h3><div class="sub">Flat amount per piece (currently ₹200 for every affiliate). Change it on each affiliate. Commission is earned when an order is Delivered.</div>
     <label class="muted" style="display:grid;gap:4px;font-size:12px;margin:10px 0">Return window (days)<input type="number" id="rw" value="${S.return_window_days}"></label>
     ${admin ? '<button class="btn brand" id="saveS">Save</button>' : '<span class="hint">Only admins can change settings.</span>'}</div>
   <div class="card"><h3>Change my password</h3><div class="sub">Signed in as ${esc(ME.email)}</div>
     <div class="form"><label class="full">Current password<input type="password" id="pc"></label><label class="full">New password (8+ characters, letters and numbers)<input type="password" id="pn"></label></div><br><button class="btn" id="chPw">Update password</button></div>
   ${admin ? `<div class="card"><h3>Team logins</h3><div class="sub">Admins edit everything. Team members cannot change settings, delete orders or pay out.</div>
     <table><tbody>${users.map((u) => `<tr><td>${esc(u.name)}<br><span class="muted">${esc(u.email)}</span></td><td>${tag(u.role === 'admin' ? 'active' : 'draft', u.role)}</td><td><button class="btn ghost sm" data-pw="${u.id}">Reset password</button> ${u.email === ME.email ? '' : `<button class="btn danger sm" data-du="${u.id}">Remove</button>`}</td></tr>`).join('')}</tbody></table><br>
     <div class="form"><label>Name<input id="un"></label><label>Email<input id="ue" type="email"></label><label>Password<input id="up" type="password"></label><label>Role<select id="ur"><option value="team">Team</option><option value="admin">Admin</option></select></label></div><br><button class="btn" id="addU">Add user</button></div>` : ''}
  </div>`;
  const sv = $('#saveS'); if (sv) sv.onclick = guard(async () => {
    await api('/settings', { method: 'PUT', body: { return_window_days: +$('#rw').value } }); toast('Settings saved');
  });
  $('#chPw').onclick = guard(async () => { await api('/password', { method: 'POST', body: { current: $('#pc').value, next: $('#pn').value } }); toast('Password updated'); $('#pc').value = $('#pn').value = ''; });
  const au = $('#addU'); if (au) au.onclick = guard(async () => { await api('/users', { method: 'POST', body: { name: $('#un').value, email: $('#ue').value, password: $('#up').value, role: $('#ur').value } }); toast('User added'); render(); });
  view().querySelectorAll('[data-pw]').forEach((b) => (b.onclick = () => { const u = users.find((x) => x.id == b.dataset.pw); const F = [{ k: 'password', label: 'New password for ' + u.name + ' (8+ characters)', t: 'text', full: 1 }]; drawer('Reset password', formHTML(F, {}), { saveLabel: 'Set password', onSave: async (el, close) => { await api('/users/' + u.id, { method: 'PUT', body: { name: u.name, email: u.email, password: readForm(el, F).password } }); close(); toast('Password changed'); } }); }));
  view().querySelectorAll('[data-du]').forEach((b) => (b.onclick = guard(async () => { if (confirmDo('Remove this user?')) { await api('/users/' + b.dataset.du, { method: 'DELETE' }); render(); } })));
}

/* =============================================================
   TASKS + POINTS
   ============================================================= */
const TSTATUS = { todo: 'To do', in_progress: 'In progress', submitted: 'Waiting for approval', approved: 'Finished' };
const PRIO = { low: 'Low', normal: 'Normal', high: 'High' };
const OUTCOME = { early: 'Early', ontime: 'On time', late: 'Late' };
const toLocalInput = (iso) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : '');
const fdt = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : 'No deadline');
const span = (ms) => { const a = Math.abs(ms), d = Math.floor(a / 864e5), h = Math.floor(a % 864e5 / 36e5), m = Math.floor(a % 36e5 / 6e4); return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`; };
function dueText(t) {
  if (!t.deadline || t.status === 'approved' || t.status === 'submitted') return '';
  const ms = Date.parse(t.deadline) - Date.now();
  return ms < 0 ? `<span class="down">${span(ms)} overdue</span>` : `<span class="${ms < 864e5 ? 'warn' : 'muted'}">due in ${span(ms)}</span>`;
}
// same rule as the server (the server decides the final points)
function scoreTask(t, subIso) {
  const base = +t.base_points || 0, dl = Date.parse(t.deadline), sub = Date.parse(subIso);
  if (!dl) return { points: base, outcome: 'ontime', bonus: 0, penalty: 0, days_late: 0 };
  if (sub <= dl) {
    const start = Date.parse(t.created_at) || sub, frac = Math.min(1, (dl - sub) / Math.max(dl - start, 1)), bonus = Math.round(base * 0.5 * frac);
    return { points: base + bonus, outcome: bonus > 0 ? 'early' : 'ontime', bonus, penalty: 0, days_late: 0 };
  }
  const days = Math.ceil((sub - dl) / 864e5), pen = Math.min(base, Math.ceil(base * 0.25 * days));
  return { points: -pen, outcome: 'late', bonus: 0, penalty: pen, days_late: days };
}
const pts = (n) => `<b class="${n < 0 ? 'down' : 'up'}">${n > 0 ? '+' : ''}${n}</b>`;
const RULES = `<b>How points work.</b> Admin sets the points for a task and a deadline.
  Finish <b>early</b>: base points + up to 50% bonus (the earlier, the bigger). Finish <b>on time</b>: base points.
  Finish <b>late</b>: minus 25% of the base points for every day late (up to minus the full base).
  Points are given only after admin approves.`;

const TF = { who: 'all' };
async function pTasks() {
  const admin = ME.role === 'admin';
  setActions(admin ? '<button class="btn brand" id="addT">+ Add task</button>' : '');
  const [all, M] = await Promise.all([api('/tasks'), api('/team/members')]);
  const T = admin && TF.who !== 'all' ? all.filter((t) => String(t.assignee_id) === TF.who) : all;
  const now = Date.now(), open = T.filter((t) => ['todo', 'in_progress'].includes(t.status)), wait = T.filter((t) => t.status === 'submitted');
  const over = open.filter((t) => t.deadline && Date.parse(t.deadline) < now), done = T.filter((t) => t.status === 'approved');
  const card = (t) => `<div class="kc task ${t.priority === 'high' ? 'hi' : ''}" data-id="${t.id}">
    <b>${esc(t.title)}</b><br>${admin ? `<span class="muted">${esc(t.assignee || '')}</span> · ` : ''}<span class="muted">${t.base_points} pts</span>
    ${t.status === 'approved' ? `<br>${pts(t.awarded_points)} pts <span class="muted">· ${OUTCOME[t.outcome] || ''}</span>` : `<br>${t.deadline ? fdt(t.deadline) + ' · ' + dueText(t) : '<span class="muted">No deadline</span>'}`}
    ${t.status === 'in_progress' && t.admin_note ? `<br><span class="down">Sent back: ${esc(t.admin_note)}</span>` : ''}</div>`;
  const col = (k, list) => `<div class="col"><h4>${TSTATUS[k]} (${list.length})</h4>${list.map(card).join('') || '<div class="muted" style="font-size:12px">Nothing here</div>'}</div>`;
  view().innerHTML = `
  <div class="kpis">${kpi('Open tasks', open.length, '')}${kpi('Waiting for approval', wait.length, admin ? 'needs your review' : 'sent to admin')}${kpi('Overdue', over.length, over.length ? '<span class="down">late points will be cut</span>' : 'all on track')}${kpi('Finished', done.length, '')}</div>
  ${admin && wait.length ? `<div class="card" style="margin-bottom:16px;border-color:var(--crimson)"><h3>Waiting for your approval</h3><div class="sub">Open a task to approve it and give points, or send it back.</div>
    ${wait.map((t) => { const s = scoreTask(t, t.submitted_at); return `<div class="kc task" data-id="${t.id}" style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><span><b>${esc(t.title)}</b> <span class="muted">by ${esc(t.assignee)} · sent ${fdt(t.submitted_at)}</span></span><span>${tag(s.outcome === 'late' ? 'returned' : 'delivered', OUTCOME[s.outcome])} would get ${pts(s.points)} pts</span></div>`; }).join('')}</div>` : ''}
  ${admin ? `<div class="bar"><select id="tw"><option value="all">Everyone</option>${M.map((m) => `<option value="${m.id}" ${TF.who == m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></div>` : ''}
  <div class="kan">${col('todo', T.filter((t) => t.status === 'todo'))}${col('in_progress', T.filter((t) => t.status === 'in_progress'))}${col('submitted', wait)}${col('approved', done.slice(0, 10))}</div>
  <p class="hint">${RULES}</p>`;
  const aT = $('#addT'); if (aT) aT.onclick = () => taskForm(null, M);
  const tw = $('#tw'); if (tw) tw.onchange = (e) => { TF.who = e.target.value; render(); };
  view().querySelectorAll('.task').forEach((c) => (c.onclick = () => taskDrawer(all.find((x) => x.id == c.dataset.id), M)));
}
function taskFields(M) {
  return [
    { k: 'title', label: 'Task *', full: 1, req: 1 }, { k: 'description', label: 'Details', t: 'textarea', full: 1 },
    { k: 'assignee_id', label: 'Give to', t: 'select', opts: M.map((m) => [m.id, m.name]) },
    { k: 'deadline', label: 'Deadline', t: 'datetime-local' },
    { k: 'base_points', label: 'Points for this task', t: 'number', def: 10 }, { k: 'priority', label: 'Priority', t: 'select', opts: PRIO, def: 'normal' },
  ];
}
const readTask = (el, F) => { const b = readForm(el, F); b.deadline = b.deadline ? new Date(b.deadline).toISOString() : null; return b; };
function taskForm(t, M) {
  const F = taskFields(M), d = t ? { ...t, deadline: toLocalInput(t.deadline) } : { deadline: toLocalInput(new Date(Date.now() + 2 * 864e5).toISOString()) };
  drawer(t ? 'Edit task' : 'Add task', formHTML(F, d), { saveLabel: t ? 'Save task' : 'Give task', onSave: async (el, close) => {
    const b = readTask(el, F); if (!b.title) throw new Error('Write the task first');
    await api(t ? '/tasks/' + t.id : '/tasks', { method: t ? 'PUT' : 'POST', body: b }); close(); toast(t ? 'Task saved' : 'Task given'); render();
  } });
}
function taskDrawer(t, M) {
  const admin = ME.role === 'admin', mine = t.assignee_id === ME.id;
  let body = `<p style="margin-top:0"><b style="font:600 17px var(--sans)">${esc(t.title)}</b><br>${t.description ? esc(t.description).replace(/\n/g, '<br>') + '<br>' : ''}
    <span class="muted">For</span> ${esc(t.assignee || '')} · <span class="muted">Deadline</span> ${fdt(t.deadline)} ${dueText(t)} · <span class="muted">Points</span> ${t.base_points} · ${tag(t.status === 'approved' ? 'delivered' : t.status === 'submitted' ? 'confirmed' : 'pending', TSTATUS[t.status])}</p>`;
  let extra = '', bind = () => {};
  if (t.admin_note && t.status !== 'approved') body += `<p class="down">Admin note: ${esc(t.admin_note)}</p>`;
  if (t.status === 'approved') body += `<div class="total"><span>Result <b>${OUTCOME[t.outcome]}</b>${t.outcome === 'late' ? ` (${t.days_late} day${t.days_late > 1 ? 's' : ''} late)` : ''}</span><span>Points ${pts(t.awarded_points)}</span><span class="muted">Approved ${fdt(t.approved_at)}</span></div>${t.admin_note ? `<p class="muted">Admin note: ${esc(t.admin_note)}</p>` : ''}`;
  if (t.submitted_at && t.status !== 'todo') body += `<p class="muted">Marked done ${fdt(t.submitted_at)}${t.submit_note ? ' · note: ' + esc(t.submit_note) : ''}</p>`;
  if (t.status === 'submitted' && admin) {
    const s = scoreTask(t, t.submitted_at);
    body += `<div class="sect">Review</div><div class="total"><span>Result <b>${OUTCOME[s.outcome]}</b>${s.outcome === 'late' ? ` (${s.days_late} day late)` : ''}</span><span>Suggested points ${pts(s.points)}</span></div>
      <div class="form" style="margin-top:12px"><label>Points to give (change if you want)<input type="number" id="pp" value="${s.points}"></label><label class="full">Note to ${esc(t.assignee)}<textarea id="an" placeholder="Good work / what to fix"></textarea></label></div>`;
    extra = '<button class="btn danger" data-rej type="button" style="margin-right:auto">Send back</button><button class="btn brand" data-app type="button">Approve and finish</button>';
    bind = (el, close) => {
      el.querySelector('[data-app]').onclick = guard(async () => { await api(`/tasks/${t.id}/approve`, { method: 'POST', body: { points: $('#pp').value, note: $('#an').value } }); close(); toast('Approved. Points given'); render(); });
      el.querySelector('[data-rej]').onclick = guard(async () => { await api(`/tasks/${t.id}/reject`, { method: 'POST', body: { note: $('#an').value } }); close(); toast('Sent back'); render(); });
    };
  } else if (['todo', 'in_progress'].includes(t.status) && (mine || admin)) {
    body += `<div class="form" style="margin-top:8px"><label class="full">Note for admin (optional)<textarea id="sn" placeholder="What you did, links, etc."></textarea></label></div>`;
    extra = (t.status === 'todo' ? '<button class="btn ghost" data-st type="button">Start</button>' : '') + '<button class="btn brand" data-sub type="button">Mark as done</button>';
    bind = (el, close) => {
      const st = el.querySelector('[data-st]'); if (st) st.onclick = guard(async () => { await api(`/tasks/${t.id}/start`, { method: 'POST' }); close(); toast('Task started'); render(); });
      el.querySelector('[data-sub]').onclick = guard(async () => { await api(`/tasks/${t.id}/submit`, { method: 'POST', body: { note: $('#sn').value } }); close(); toast('Sent to admin for approval'); render(); });
    };
  }
  if (admin) {
    const F = taskFields(M);
    body += `<div class="sect" style="margin-top:22px">Edit task</div>${formHTML(F, { ...t, deadline: toLocalInput(t.deadline) })}`;
    extra += '<button class="btn danger" data-del type="button">Delete</button>';
  }
  const dr = drawer(t.code || 'Task', body, {
    save: admin, saveLabel: 'Save changes', extra,
    onSave: async (el, close) => { const b = readTask(el, taskFields(M)); await api('/tasks/' + t.id, { method: 'PUT', body: b }); close(); toast('Task saved'); render(); },
  });
  bind(dr.el, dr.close);
  const del = dr.el.querySelector('[data-del]'); if (del) del.onclick = guard(async () => { if (confirmDo('Delete this task?')) { await api('/tasks/' + t.id, { method: 'DELETE' }); dr.close(); render(); } });
}

/* ---------- leaderboard ---------- */
async function pLeaderboard() {
  const { members, events } = await api('/team/leaderboard');
  const ms = [...members].sort((a, b) => b.points - a.points || b.approved - a.approved);
  const topP = ms[0];
  view().innerHTML = `
  <div class="kpis">${kpi('Top scorer', topP && topP.approved ? esc(topP.name) : '-', topP && topP.approved ? topP.points + ' points' : 'no approved tasks yet')}${kpi('Tasks finished', sum(ms, (m) => m.approved), '')}${kpi('On time or early', sum(ms, (m) => m.early + m.ontime), '')}${kpi('Late', sum(ms, (m) => m.late), '')}</div>
  <div class="grid">${cc('l1', 'Points by member', 'Total after approval')}${cc('l2', 'Early, on time and late', 'Finished tasks')}${cc('l3', 'Points over time', 'Running total')}</div>
  <div class="tw"><table><thead><tr><th>Rank</th><th>Name</th><th class="num">Points</th><th class="num">Finished</th><th class="num">Early</th><th class="num">On time</th><th class="num">Late</th><th class="num">Open</th><th class="num">Waiting</th><th class="num">Overdue</th></tr></thead><tbody>
  ${ms.map((m, i) => `<tr><td>${i + 1}</td><td><b>${esc(m.name)}</b>${m.id === ME.id ? ' <span class="muted">(you)</span>' : ''}</td><td class="num">${pts(m.points)}</td><td class="num">${m.approved}</td><td class="num">${m.early}</td><td class="num">${m.ontime}</td><td class="num">${m.late}</td><td class="num">${m.open}</td><td class="num">${m.waiting}</td><td class="num">${m.overdue ? `<span class="down">${m.overdue}</span>` : 0}</td></tr>`).join('') || '<tr><td colspan="10" class="empty">No team members yet.</td></tr>'}</tbody></table></div>
  <div class="card" style="margin-top:16px"><h3>Recent points</h3><div class="sub">Latest approved tasks</div>
   ${events.slice(0, 12).map((e) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid var(--line)"><span><b>${esc(e.name)}</b> <span class="muted">${esc(e.title)}</span></span><span>${tag(e.outcome === 'late' ? 'returned' : 'delivered', OUTCOME[e.outcome])} ${pts(e.points)}</span></div>`).join('') || '<div class="muted">Points will show here after you approve a task.</div>'}</div>
  <p class="hint">${RULES}</p>`;
  mk('l1', 'bar', ms.map((m) => m.name), [{ label: 'Points', data: ms.map((m) => m.points) }], { h: 1 });
  mk('l2', 'bar', ms.map((m) => m.name), [{ label: 'Early', data: ms.map((m) => m.early), backgroundColor: '#4f8a67' }, { label: 'On time', data: ms.map((m) => m.ontime), backgroundColor: '#e0b45c' }, { label: 'Late', data: ms.map((m) => m.late), backgroundColor: '#8a1c20' }], { stack: 1 });
  const ev = [...events].sort((a, b) => (a.approved_at < b.approved_at ? -1 : 1)), days = [...new Set(ev.map((e) => e.approved_at.slice(0, 10)))];
  const run = {}; const series = ms.map((m) => { let tot = 0; return { label: m.name, data: days.map((d) => { tot += sum(ev.filter((e) => e.user_id === m.id && e.approved_at.slice(0, 10) === d), (e) => e.points); return tot; }) }; });
  mk('l3', 'line', days.map(fdate), series.map((s) => ({ ...s, spanGaps: true })));
}

/* =============================================================
   SAVINGS (admin only)
   ============================================================= */
const plural = (n) => n + (n === 1 ? ' entry' : ' entries');
const SCATS = ['Business fund', 'Emergency', 'Investment', 'Personal', 'Other'];
async function pSavings() {
  setActions('<button class="btn brand" id="addS">+ Add savings</button>');
  const S = await api('/savings');
  const added = sum(S.filter((s) => s.kind === 'saved'), (s) => s.amount), used = sum(S.filter((s) => s.kind === 'used'), (s) => s.amount);
  const asc = [...S].sort((a, b) => (a.entry_date < b.entry_date ? -1 : a.entry_date > b.entry_date ? 1 : a.id - b.id));
  view().innerHTML = `
  <div class="kpis">${kpi('Total savings', inr(added - used), 'balance now')}${kpi('Total added', inr(added), plural(S.filter((s) => s.kind === 'saved').length))}${kpi('Withdrawn / used', inr(used), plural(S.filter((s) => s.kind === 'used').length))}${kpi('Last added', S.find((s) => s.kind === 'saved') ? inr(S.find((s) => s.kind === 'saved').amount) : '-', S.find((s) => s.kind === 'saved') ? fdate(S.find((s) => s.kind === 'saved').entry_date) : 'nothing yet')}</div>
  <div class="grid">${cc('s1', 'Savings balance over time', 'Running total')}${cc('s2', 'Added vs withdrawn per month', '')}${cc('s3', 'Savings by category', 'Money added')}</div>
  <div class="tw"><table><thead><tr><th>Date</th><th>Type</th><th>Category</th><th>Note</th><th class="num">Amount</th><th></th></tr></thead><tbody>
  ${S.map((s) => `<tr class="click" data-id="${s.id}"><td>${fdate(s.entry_date)}</td><td>${tag(s.kind === 'saved' ? 'paid' : 'due', s.kind === 'saved' ? 'Added' : 'Withdrawn')}</td><td>${esc(s.category || '')}</td><td>${esc(s.note || '')}</td><td class="num">${s.kind === 'used' ? '-' : ''}${inr(s.amount)}</td><td><button class="btn danger sm" data-del="${s.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">No savings added yet. Click + Add savings.</td></tr>'}</tbody></table></div>`;
  $('#addS').onclick = () => savingForm();
  view().querySelectorAll('tr.click').forEach((tr) => (tr.onclick = (e) => { if (e.target.closest('[data-del]')) return; savingForm(S.find((x) => x.id == tr.dataset.id)); }));
  view().querySelectorAll('[data-del]').forEach((b) => (b.onclick = guard(async () => { if (confirmDo('Delete this entry?')) { await api('/savings/' + b.dataset.del, { method: 'DELETE' }); render(); } })));
  let bal = 0; const bal_ = asc.map((s) => (bal += s.kind === 'saved' ? s.amount : -s.amount));
  mk('s1', 'line', asc.map((s) => fdate(s.entry_date)), [{ label: 'Savings ₹', data: bal_, fill: true }]);
  const months = [...new Set(asc.map((s) => s.entry_date.slice(0, 7)))];
  mk('s2', 'bar', months.map(fmonth), [{ label: 'Added ₹', data: months.map((m) => sum(asc.filter((s) => s.entry_date.slice(0, 7) === m && s.kind === 'saved'), (s) => s.amount)), backgroundColor: '#8a1c20' }, { label: 'Withdrawn ₹', data: months.map((m) => sum(asc.filter((s) => s.entry_date.slice(0, 7) === m && s.kind === 'used'), (s) => s.amount)), backgroundColor: '#dcc6c2' }]);
  const cat = group(S.filter((s) => s.kind === 'saved'), (s) => s.category || 'Other', (s) => s.amount);
  mk('s3', 'doughnut', Object.keys(cat), [{ label: 'Savings ₹', data: Object.values(cat) }]);
}
function savingForm(s) {
  const F = [
    { k: 'kind', label: 'Type', t: 'select', opts: { saved: 'Added to savings', used: 'Withdrawn / used' } }, { k: 'amount', label: 'Amount ₹', t: 'number', req: 1 },
    { k: 'entry_date', label: 'Date', t: 'date', def: new Date().toISOString().slice(0, 10) }, { k: 'category', label: 'Category', t: 'select', opts: SCATS },
    { k: 'note', label: 'Note', full: 1, ph: 'e.g. profit from first sale' },
  ];
  drawer(s ? 'Edit savings entry' : 'Add savings', formHTML(F, s || {}), { onSave: async (el, close) => {
    await api(s ? '/savings/' + s.id : '/savings', { method: s ? 'PUT' : 'POST', body: readForm(el, F) }); close(); toast('Saved'); render();
  } });
}

/* ---------- mobile bottom tab bar ---------- */
const TAB_ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  orders: '<path d="M6 7h12l-1 13H7L6 7z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
  designs: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 9"/>',
  tasks: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>',
  leaderboard: '<path d="M5 20V12M12 20V5M19 20v-9"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  more: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
};
function drawTabs() {
  const keys = ME.role === 'admin' ? ['dashboard', 'orders', 'designs', 'tasks'] : ['tasks', 'leaderboard', 'settings'], lab = Object.fromEntries(NAV);
  $('#tabbar').innerHTML = keys.map((k) => `<a data-k="${k}" class="${k === current ? 'on' : ''}"><svg viewBox="0 0 24 24">${TAB_ICONS[k]}</svg><span>${lab[k]}</span></a>`).join('')
    + `<a data-more><svg viewBox="0 0 24 24">${TAB_ICONS.more}</svg><span>More</span></a>`;
  $('#tabbar').querySelectorAll('a[data-k]').forEach((a) => (a.onclick = () => go(a.dataset.k)));
  $('#tabbar').querySelector('[data-more]').onclick = () => $('#side').classList.toggle('open');
}

/* ---------- first login: choose your own password ---------- */
function passwordGate() {
  return new Promise((resolve) => {
    const el = document.createElement('div'); el.className = 'gate';
    el.innerHTML = `<form class="box"><div class="logo" style="font:600 40px var(--logo);color:var(--crimson)">Q.</div><h2>Set your own password</h2>
      <div class="hint">For safety, choose a new password before you continue. Use 8+ characters with letters and numbers.</div>
      <input type="password" id="g0" placeholder="Current (temporary) password" autocomplete="current-password" required>
      <input type="password" id="g1" placeholder="New password" autocomplete="new-password" required>
      <input type="password" id="g2" placeholder="Repeat new password" autocomplete="new-password" required>
      <button class="btn brand" type="submit">Save password</button><a id="gout" class="hint" style="cursor:pointer;text-align:center">Sign out</a></form>`;
    document.body.appendChild(el);
    el.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const [a, b, c] = ['g0', 'g1', 'g2'].map((i) => el.querySelector('#' + i).value);
      if (b !== c) return toast('The two new passwords do not match', true);
      try { await api('/password', { method: 'POST', body: { current: a, next: b } }); el.remove(); toast('Password saved'); resolve(); }
      catch (err) { toast(err.message, true); }
    };
    el.querySelector('#gout').onclick = async () => { await fetch('/api/logout', { method: 'POST' }); location.reload(); };
  });
}
/* =============================================================
   SHELL
   ============================================================= */
const PAGES = { dashboard: pDashboard, orders: pOrders, designs: pDesigns, affiliates: pAffiliates, production: pProduction, payouts: pPayouts, savings: pSavings, tasks: pTasks, leaderboard: pLeaderboard, targets: pTargets, settings: pSettings };
const allowed = (k) => !!PAGES[k] && navFor().some((n) => n[0] === k);
async function render() {
  $('#nav').innerHTML = navFor().map(([k, v]) => `<a data-k="${k}" class="${k === current ? 'on' : ''}">${v}</a>`).join('');
  $('#nav').querySelectorAll('a').forEach((a) => (a.onclick = () => go(a.dataset.k)));
  $('#title').textContent = NAV.find((n) => n[0] === current)[1];
  drawTabs();
  setActions('');
  try { await PAGES[current](); } catch (e) { if (e.message !== 'Please log in') view().innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}
function go(k) { current = k; location.hash = k; $('#side').classList.remove('open'); render(); scrollTo(0, 0); }
function showLogin() { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); ME = null; }
async function boot() {
  try { ME = await api('/me'); } catch { return showLogin(); }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  if (ME.must_change) { await passwordGate(); ME.must_change = false; }
  $('#who').textContent = ME.name + ' · ' + ME.role;
  const h = location.hash.slice(1); current = allowed(h) ? h : (ME.role === 'admin' ? 'dashboard' : 'tasks');
  render();
}
$('#loginForm').onsubmit = async (e) => {
  e.preventDefault();
  try { await api('/login', { method: 'POST', body: { email: $('#lemail').value, password: $('#lpass').value } }); $('#lpass').value = ''; boot(); }
  catch (err) { toast(err.message, true); }
};
$('#logout').onclick = async () => { await fetch('/api/logout', { method: 'POST' }); showLogin(); };
$('#menuBtn').onclick = () => $('#side').classList.toggle('open');
document.querySelector('main').addEventListener('click', () => $('#side').classList.remove('open'));
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (ME && allowed(h) && h !== current) { current = h; render(); } });
boot();

// install as an app + offline-friendly shell
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('#install').classList.remove('hidden'); });
$('#install').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#install').classList.add('hidden'); };
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));