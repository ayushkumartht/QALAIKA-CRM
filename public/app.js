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

