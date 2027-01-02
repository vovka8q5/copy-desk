'use strict';
// STEP 10 · the app. Plain JS, no framework. Two data modes with the same shapes:
//  A) local API (127.0.0.1, APP_TOKEN in localStorage) - live, can POST (mute, pause, sell now, settings).
//  B) published snapshot d/{DATA_PATH}/*.json (hosting B) - read-only, polled; every control that would POST is disabled and says so.
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const LS = {get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }, del: k => { try { localStorage.removeItem(k); } catch (e) {} }};
for (const [re, key] of [[/[#&]d=([A-Za-z0-9_-]{32,})/, 'dataPath'], [/[#&]t=([A-Za-z0-9_-]{32,})/, 'appToken']]) {
  const m = location.hash.match(re); if (m) { LS.set(key, m[1]); history.replaceState(null, '', location.pathname + location.search + '#/home'); }
}
const D = LS.get('dataPath'), T = LS.get('appToken'), MODE = D ? 'B' : 'A';
const NAMES = {watcher: 'Watcher', vetter: 'Vetter', sizer: 'Sizer', executor: 'Executor', guard: 'Guard'};
const COLORS = {watcher: '#64d2ff', vetter: '#ffd60a', sizer: '#bf5af2', executor: '#00d35a', guard: '#ff6b9a'};
const KINDS = {copied: ['Copied', '#5aaeff', '⎘'], bought: ['Bought', '#00d35a', '＋'], sold: ['Sold', '#00d35a', '－'], stopped: ['Stopped', '#ff6b62', '■'], exited: ['Exited', '#ff9f0a', '↩'], rejected: ['Rejected', '#ff9f0a', '✕'], skipped: ['Skipped', '#8e8e93', '–']};
const kindOf = k => KINDS[k] || [k, '#8e8e93', '•'];
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- formatting ----------
const money = (n, d = 2) => n == null ? '—' : (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d});
const sgn = (n, d = 2) => n == null ? '—' : (n >= 0 ? '+' : '-') + '$' + Math.abs(n).toFixed(d);
const pct = (n, d = 1) => n == null ? '—' : (n >= 0 ? '+' : '') + n.toFixed(d) + '%';
const tms = iso => iso ? Date.parse(iso) : NaN;
const ago = iso => { const s = (Date.now() - tms(iso)) / 1000; if (!(s >= 0)) return ''; return s < 60 ? Math.round(s) + 's ago' : s < 3600 ? Math.round(s / 60) + 'm ago' : s < 86400 ? Math.round(s / 3600) + 'h ago' : Math.round(s / 86400) + 'd ago'; };
const clock = ms => new Date(ms).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
const age = iso => { const s = (Date.now() - tms(iso)) / 1000; return s < 3600 ? Math.max(1, Math.round(s / 60)) + 'm old' : s < 172800 ? Math.round(s / 3600) + 'h old' : Math.round(s / 86400) + 'd old'; };
const price = p => p == null ? '—' : p >= 1 ? '$' + p.toFixed(2) : p >= 0.01 ? '$' + p.toFixed(4) : '$' + p.toPrecision(3);
const disc = (txt, color) => `<span class="avatar" style="${color ? 'background:' + color + '33;color:' + color : ''}" aria-hidden="true">${esc((txt || '?').replace('@', '').slice(0, 2).toUpperCase())}</span>`;
const fomoBtn = (url, label = 'Open on FOMO') => url ? `<a class="chipbtn" href="${esc(url)}" target="_blank" rel="noopener" aria-label="${esc(label)}">${esc(label)}</a>` : '';
function toast(t, ms = 2400) { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, ms); }

// ---------- odometer: changed digits roll 600ms ease-out, 30ms stagger; reduced motion: values swap ----------
function setOdo(el, text) {
  const prev = el._t || ''; if (prev === text) return; el._t = text; el.setAttribute('aria-label', text);
  if (REDUCE || !prev) { el.textContent = text; return; }
  el.textContent = ''; const n = text.length;
  [...text].forEach((ch, i) => {
    const o = prev[prev.length - (n - i)];
    if (o === undefined || o === ch || !/\d/.test(ch + o)) { const s = document.createElement('span'); s.textContent = ch; el.append(s); return; }
    const c = document.createElement('span'); c.className = 'col'; c.innerHTML = `<span class="strip"><i>${esc(o)}</i><i>${esc(ch)}</i></span>`; el.append(c);
    const st = c.firstChild; st.style.transitionDelay = i * 30 + 'ms'; requestAnimationFrame(() => requestAnimationFrame(() => st.style.transform = 'translateY(-1em)'));
  });
  clearTimeout(el._to); el._to = setTimeout(() => { if (el._t === text) { el.textContent = text; } }, 600 + n * 30 + 60);
}

// ---------- data layer ----------
const AUTH = () => T ? {Authorization: 'Bearer ' + T} : {};
async function jget(url, auth) { const r = await fetch(url, {cache: 'no-store', headers: auth ? AUTH() : {}}); if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; } return r.json(); }
async function jpost(url, body) { const r = await fetch(url, {method: 'POST', headers: {...AUTH(), 'Content-Type': 'application/json'}, body: JSON.stringify(body || {})}); let j = {}; try { j = await r.json(); } catch (e) {} if (!r.ok) { const e = new Error(JSON.stringify(j.detail || j)); e.status = r.status; e.body = j; throw e; } return j; }
const Bp = f => `d/${D}/${f}?t=${Date.now()}`;
const api = {
  state: () => MODE === 'B' ? jget(Bp('state.json')) : jget('api/state', 1),
  chart: async r => MODE === 'B' ? (await jget(Bp('chart.json')))[r] : jget('api/chart?range=' + r, 1),
  activity: before => MODE === 'B' ? jget(Bp('activity.json')) : jget('api/activity' + (before ? '?before=' + before : ''), 1),
  whales: () => MODE === 'B' ? jget(Bp('whales.json')) : jget('api/whales', 1),
  whale: h => MODE === 'B' ? jget(Bp(`whale/${encodeURIComponent(h)}.json`)) : jget('api/whales/' + encodeURIComponent(h), 1),
  coin: async m => MODE === 'B' ? jget(Bp(`coin/${m}.json`)) : {coin: await jget('api/coin/' + m, 1), audit: await jget('api/audit/' + m, 1).catch(() => null)},
  orders: () => MODE === 'B' ? jget(Bp('orders.json')) : jget('api/orders', 1),
  order: async id => MODE === 'B' ? ((await jget(Bp('orders.json'))).orders.find(o => o.id == id)) : jget('api/orders/' + id, 1),
  bell: () => MODE === 'B' ? jget(Bp('bell.json')) : jget('api/bell', 1),
  settings: () => MODE === 'B' ? jget(Bp('settings.json')) : jget('api/settings/meta', 1),
  account: () => MODE === 'B' ? jget(Bp('account.json')) : jget('api/account', 1),
  decisions: n => jget(`api/bots/${n}/decisions`, 1),
  search: async q => { if (MODE === 'A') return jget('api/search?q=' + encodeURIComponent(q), 1); const ix = await jget(Bp('search.json')), s = q.toLowerCase().replace(/^@/, '');
    return {q, coins: ix.coins.filter(c => (c.symbol || '').toLowerCase().includes(s) || (c.name || '').toLowerCase().includes(s) || c.mint === q).slice(0, 8), whales: ix.whales.filter(w => w.handle.toLowerCase().includes(s)).slice(0, 8), unknown_mint: null}; },
};
const RO = MODE === 'B' ? 'Read-only on the published page. Use Telegram for this (send it the command).' : null;
const needApi = () => { if (RO) { toast(RO, 3600); return true; } return false; };

// ---------- store / error bar / polling ----------
let S = {state: null, lastOk: null, fails: 0, retryAt: 0}, view = null, cur = null;
try { const c = JSON.parse(LS.get('lastState') || 'null'); if (c) { S.state = c.s; S.lastOk = c.t; } } catch (e) {}
function errbar() {
  const b = $('#errbar'); let t = '';
  if (!navigator.onLine) t = `Offline · last update ${S.lastOk ? clock(S.lastOk) : '—'}`;
  else if (S.fails) t = `Desk offline · retrying in ${Math.max(0, Math.ceil((S.retryAt - Date.now()) / 1000))}s · last update ${S.lastOk ? clock(S.lastOk) : '—'}`;
  b.hidden = !t; b.textContent = t;
}
setInterval(errbar, 1000); addEventListener('online', () => poll(true)); addEventListener('offline', errbar);
const POLL_MS = MODE === 'B' ? 15000 : 3000;
async function poll(now) {
  clearTimeout(poll.t);
  if (!MODE || (MODE === 'A' && !T && !['localhost', '127.0.0.1'].includes(location.hostname))) { S.fails = 1; }
  try {
    if (MODE === 'A' && !T) throw new Error('no token');
    const s = await api.state(); S.state = s; S.lastOk = Date.now(); S.fails = 0; LS.set('lastState', JSON.stringify({s: slim(s), t: S.lastOk}));
    if (cur && cur.update) cur.update(s);
  } catch (e) { S.fails = Math.min(S.fails + 1, 6); S.retryAt = Date.now() + Math.min(60, 3 * 2 ** S.fails) * 1000; if (cur && cur.update && S.state) cur.update(S.state); }
  errbar(); poll.t = setTimeout(poll, S.fails ? Math.max(1500, S.retryAt - Date.now()) : POLL_MS);
}
const slim = s => ({...s, activity: (s.activity || []).slice(0, 8)});
document.addEventListener('visibilitychange', () => { if (!document.hidden) { poll(true); frameTick(true); } });

// ---------- router ----------
const TABS = ['home', 'whales', 'bots', 'activity', 'account'];
function route() {
  const h = (location.hash || '#/home').replace(/^#\//, '').split('/'), name = h[0] || 'home', arg = decodeURIComponent(h[1] || '');
  if (cur && cur.destroy) cur.destroy();
  $('#sheet').hidden = true; $('#full').hidden = true; clearTimeout(frameTick.t); liveEl = null;
  const tab = TABS.includes(name) ? name : ({whale: 'whales', coin: 'activity', audit: 'activity', search: 'home', bell: 'home', settings: 'account'}[name] || 'home');
  $$('#tabs a').forEach(a => a.getAttribute('data-tab') === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const f = SCREENS[name] || SCREENS.home; view = $('#view'); view.innerHTML = ''; window.scrollTo(0, 0);
  cur = f(view, arg) || {}; if (cur.update && S.state) cur.update(S.state); document.title = 'Copy Desk';
}
addEventListener('hashchange', route);
const back = (label = 'Back') => `<button class="ib" data-back aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>`;
document.addEventListener('click', e => { if (e.target.closest('[data-back]')) { history.length > 1 ? history.back() : location.hash = '#/home'; } });
const sk = (h = 60, n = 1) => Array.from({length: n}, () => `<div class="sk" style="height:${h}px;margin:12px 0"></div>`).join('');
async function load(el, fn, render) {                       // loading = #1c1c1e blocks in the final layout; error keeps the screen, never blank
  try { const d = await fn(); if (el.isConnected) render(d); return d; } catch (e) { if (el.isConnected && !el._ok) el.innerHTML = `<div class="emptyst">${e.status === 404 ? 'Nothing here yet' : 'Could not load · ' + esc(e.message)}</div>`; }
}
const pullRefresh = fn => { let y0 = null; addEventListener('touchstart', e => { y0 = scrollY <= 0 ? e.touches[0].clientY : null; }, {passive: true}); addEventListener('touchend', e => { if (y0 != null && e.changedTouches[0].clientY - y0 > 80) { toast('Refreshing…', 900); fn(); } y0 = null; }, {passive: true}); };

// ---------- shared pieces ----------
function activityRow(r) {
  const [lab, col, ic] = kindOf(r.kind), tap = r.mint ? (r.kind === 'rejected' || r.kind === 'skipped' ? `#/audit/${r.mint}` : `#/coin/${r.mint}`) : null;
  return `<div class="row" ${tap ? `data-go="${tap}" role="link" tabindex="0"` : ''}><span class="kind" style="color:${col}" aria-hidden="true">${ic}</span><div class="grow"><div class="t">${esc(r.title)}</div><div class="s">${esc(r.subtitle)}</div></div>
    <div class="v ${/^\+/.test(r.value || '') ? 'green' : /^-/.test(r.value || '') ? 'red' : 'sec'}">${esc(r.value || '')}${r.link ? `<div>${fomoBtn(r.link)}</div>` : ''}</div></div>`;
}
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g && !e.target.closest('a')) location.hash = g.getAttribute('data-go'); });
document.addEventListener('keydown', e => { if (e.key === 'Enter') { const g = e.target.closest?.('[data-go]'); if (g) location.hash = g.getAttribute('data-go'); } });
const emptyAct = `<div class="emptyst">Nothing yet tonight</div>`;
function botCard(n, st, ui, wide) {
  const c = COLORS[n], u = ui[n] || {}; let body = '';
  if (n === 'watcher') body = `<div class="head">${esc(u.headline || '')}</div><div class="line">${u.feed ? `${esc(u.feed.text)} · ${Math.round(u.feed.ago_s)}s ago` : 'Waiting for a whale fill'}</div>`;
  else if (n === 'vetter') body = `<div class="head">${esc(u.headline || '')}</div><div class="layers" aria-label="8 layers">${(u.layers && u.layers.length ? u.layers : Array.from({length: 8}, (_, i) => ({n: i + 1, ok: null}))).map(l => `<b class="${l.ok === true ? 'ok' : l.ok === false ? 'no' : ''}">${l.n}${l.ok === true ? ' ok' : l.ok === false ? ' no' : ''}</b>`).join('')}</div>
      <div class="line">${u.score != null ? `Score ${u.score}${u.coin ? ' · ' + esc(u.coin) : ''}` : 'No coin taken apart yet'} ${u.social != null ? `· Social ${u.social >= 0 ? '+' : ''}${u.social}` : ''}</div>`;
  else if (n === 'sizer') body = `<div class="head">${esc(u.headline || '')}</div><div class="line">${u.line ? esc(u.line) : 'Waiting for a vetted coin'}</div><div class="line">${esc(u.sub || '')}</div>`;
  else if (n === 'executor') body = `<div class="head">${esc(u.headline || '')}</div><div class="bar"><i style="width:${/Clicking/.test(u.bar || '') ? 70 : /Bought/.test(u.bar || '') ? 100 : /Waiting/.test(u.bar || '') ? 35 : 0}%"></i></div><div class="line">${esc(u.bar || 'Idle')}</div>`;
  else body = `<div class="head">${esc(u.headline || 'Guarding')}</div><div>${(u.pills || []).map(p => `<span class="pill ${p.tone}">${esc(p.text)}</span>`).join(' ')}</div>`;
  const dot = st.paused ? '#8e8e93' : (S.state && S.state.bots_on ? c : '#8e8e93');
  return `<article class="bcard ${wide ? 'wide' : ''}" style="${wide ? '' : ''}" aria-label="${NAMES[n]}"><div class="name" style="color:${c}"><span style="color:${dot}" aria-hidden="true">●</span> ${NAMES[n]}${st.paused ? ' · paused' : ''}</div>${body}</article>`;
}
function ordersSheet(id) {
  const sh = $('#sheet'); sh.hidden = false; sh.innerHTML = `<div class="panel" role="dialog" aria-label="Order">${sk(120, 2)}</div>`;
  sh.onclick = e => { if (e.target === sh) sh.hidden = true; };
  api.order(id).then(o => {
    if (!o) throw new Error('missing'); const ck = (k, lab) => `<div class="row"><span class="chk ${o.checks[k] === true ? 'ok' : o.checks[k] === false ? 'no' : ''}">${lab} · ${o.checks[k] === true ? 'ok' : o.checks[k] === false ? 'no' : 'n/a'}</span><div class="grow s">${esc(o.checks_read[k] || '')}</div></div>`;
    sh.innerHTML = `<div class="panel" role="dialog" aria-label="Order ${o.id}"><div class="nav"><h2 class="title grow">${o.side === 'buy' ? 'Buy' : 'Sell'} ${esc(o.symbol)} · ${esc(o.status)}</h2><button class="ib" aria-label="Close" data-close>✕</button></div>
      <div class="row"><div class="grow">Asked</div><div class="v">${money(o.usd)}${o.pct != null && o.side === 'sell' ? ' · ' + o.pct + '%' : ''}</div></div>
      <div class="row"><div class="grow">Filled</div><div class="v">${o.fill_usd != null ? money(o.fill_usd) : '—'}</div></div>
      <div class="row"><div class="grow">Quote</div><div class="s" style="white-space:normal;max-width:70%;text-align:right">${esc(o.quote_text || '—')}</div></div>
      <div class="row"><div class="grow">Fee</div><div class="v">${esc(o.fee_text || '—')}</div></div>
      <div class="row"><div class="grow">Price impact</div><div class="v">${esc(o.price_impact)}</div></div>
      ${ck('screen', 'Screen')}${ck('api', 'API')}${ck('chain', 'Chain')}
      <div class="row"><div class="grow">Time per step</div><div class="s mono" style="white-space:normal;text-align:right">${(o.steps || []).length ? (o.steps || []).map(s => `${esc(s.step)} ${s.ms == null ? esc(s.abort || 'x') : s.ms + 'ms'}`).join(' · ') : (o.bot || '') + ' · PAPER: no click, no steps'}</div></div>
      ${o.error ? `<div class="row"><div class="grow">Note</div><div class="s" style="white-space:normal;text-align:right">${esc(o.error)}</div></div>` : ''}
      ${o.has_shot && MODE === 'A' ? `<div class="hint">Failure screenshot</div><img alt="Failure screenshot" style="width:100%;border-radius:14px" data-shot="${o.id}">` : o.has_shot ? '<div class="hint">A failure screenshot exists on the desk computer.</div>' : ''}
      <div style="margin-top:14px">${fomoBtn(o.link)}</div></div>`;
    sh.querySelector('[data-close]').onclick = () => sh.hidden = true;
    const im = sh.querySelector('[data-shot]'); if (im) fetch(`api/orders/${o.id}/shot.png`, {headers: AUTH()}).then(r => r.ok ? r.blob() : null).then(b => { if (b) im.src = URL.createObjectURL(b); });
  }).catch(() => { sh.innerHTML = `<div class="panel"><div class="emptyst">Could not load this order</div></div>`; });
}
document.addEventListener('click', e => { const o = e.target.closest('[data-order]'); if (o) ordersSheet(o.getAttribute('data-order')); });

// ---------- live screen ----------
let liveEl = null;
function liveHtml() { return `<div class="live" id="live" role="button" tabindex="0" aria-label="Live screen of the bot's computer. Tap for full screen"><img alt="" id="fa"><img alt="" id="fb"><div class="empty" id="fe">Waiting for the first frame</div>
  <div class="tl"><span class="dotl grey" id="fdot"></span><span id="ftxt">Last frame —</span></div><div class="tr" id="flane">Idle</div></div><div class="lastorder" id="lo"></div>`; }
function mountLive() {
  liveEl = $('#live'); if (!liveEl) return; liveEl._front = 'fa';
  liveEl.onclick = openFull; liveEl.onkeydown = e => { if (e.key === 'Enter') openFull(); }; frameTick(true);
}
async function frameTick(now) {
  clearTimeout(frameTick.t); if (!liveEl || !liveEl.isConnected) return;
  const next = () => { frameTick.t = setTimeout(frameTick, MODE === 'B' ? 15000 : 1000); };
  if (document.hidden) return next();
  try {
    const r = await fetch(MODE === 'B' ? `d/${D}/screen.jpg?t=${Date.now()}` : `api/screen.jpg?_=${Date.now()}`, {cache: 'no-store', headers: MODE === 'A' ? AUTH() : {}});
    if (r.status === 423) { setFrame({paused: true}); }
    else if (!r.ok) { setFrame({none: true}); }
    else { const lm = r.headers.get('last-modified'), blob = await r.blob(), ts = lm ? Date.parse(lm) : (S.state && S.state.frame && S.state.frame.ts ? S.state.frame.ts * 1000 : Date.now()); setFrame({url: URL.createObjectURL(blob), ts}); }
  } catch (e) { setFrame({none: true}); }
  next();
}
function setFrame(f) {
  const fe = $('#fe'), dot = $('#fdot'), txt = $('#ftxt'); if (!fe) return;
  if (f.paused) { fe.hidden = false; fe.textContent = 'Paused · private'; dot.className = 'dotl grey'; txt.textContent = 'Paused · private'; return; }
  if (f.none) { if (!liveEl._has) { fe.hidden = false; fe.textContent = MODE === 'B' ? 'No frame published yet' : 'Waiting for the first frame'; } return; }
  const a = $('#fa'), b = $('#fb'), front = liveEl._front === 'fa' ? b : a, old = front === a ? b : a;       // double buffered: the new frame loads off screen, then swaps
  front.onload = () => { front.classList.add('on'); old.classList.remove('on'); if (!liveEl) return; liveEl._front = front.id; liveEl._has = true; fe.hidden = true; const ou = liveEl._url; if (ou && ou !== f.url) setTimeout(() => URL.revokeObjectURL(ou), 2000); liveEl._url = f.url; };
  front.src = f.url; liveEl._ts = f.ts; liveAge();
}
function liveAge() {
  if (!liveEl || !liveEl._ts) return; const young = (Date.now() - liveEl._ts) < 5000;
  $('#fdot').className = 'dotl' + (young ? '' : ' grey'); $('#ftxt').textContent = young ? "Live · Bot's computer" : `Last frame ${clock(liveEl._ts)}`;
}
setInterval(liveAge, 1000);
function openFull() {
  const f = $('#full'), src = liveEl && liveEl._url; const lo = S.state && S.state.last_order; f.hidden = false;
  f.innerHTML = `<div class="bar2"><button class="ib" aria-label="Close full screen" data-fc>✕</button><span class="grow sec" style="flex:1">Pinch to zoom</span>${lo ? fomoBtn(lo.link) : ''}</div>${src ? `<img alt="Live screen of the bot's computer, full screen" src="${src}">` : '<div class="emptyst" style="padding-top:120px">No frame yet</div>'}`;
  f.querySelector('[data-fc]').onclick = () => f.hidden = true;
  try { screen.orientation && screen.orientation.unlock && screen.orientation.unlock(); } catch (e) {}
  f._t = setInterval(() => { if (f.hidden) return clearInterval(f._t); const im = f.querySelector('img'); if (im && liveEl && liveEl._url) im.src = liveEl._url; }, 1000);
}

// ---------- screens ----------
const SCREENS = {};
SCREENS.home = (el) => {
  const rangeKey = 'range', R0 = LS.get(rangeKey) || '1D'; let rg = R0, chartData = null, prevLast = null, sparkAnim = 0;
  el.innerHTML = `<div class="nav"><a class="avatar" href="#/account" aria-label="Account" id="hav">·</a><button class="title" data-go="#/bots" aria-label="Grok Bot, open the bots">Grok Bot ›</button><span class="grow"></span>
    <a class="ib" href="#/search" aria-label="Search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></a>
    <a class="ib" href="#/bell" aria-label="Notifications" id="hbell"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15zM10 21h4"/></svg><span class="dot" id="hdot" hidden></span></a></div>
    <div class="balwrap"><span class="big" id="odo" role="text" aria-label="Balance">$—</span><span class="pill paper" id="hpaper" hidden>PAPER</span><span class="pill mult" id="hmult" hidden></span></div>
    <div class="today" id="today" aria-live="polite"></div>
    <div class="s sec" id="nline" style="text-align:center;margin-top:4px"></div>
    <canvas class="chart" id="chart" role="img" aria-label="Balance chart"></canvas><p class="hint" id="chartsum" style="margin:0">Waiting for the first points</p>
    <div class="ranges" role="group" aria-label="Chart range">${['LIVE', '1H', '4H', '1D', '1W', 'ALL'].map(r => `<button data-r="${r}" aria-pressed="${r === rg}">${r}</button>`).join('')}</div>
    ${liveHtml()}
    <div class="sectionhead"><h2 id="bh">Bots</h2></div><div class="carousel" id="car">${sk(150)}</div>
    <div class="sectionhead"><h2>Activity</h2><a href="#/activity" aria-label="See all activity">See all</a></div><div class="card" id="act">${sk(56, 3)}</div>`;
  mountLive();
  const cv = $('#chart', el);
  async function drawChart() {
    try { chartData = await api.chart(rg); } catch (e) { return; }
    const pts = chartData.points || [], last = pts.length ? pts[pts.length - 1].value : null;
    const start = S.state && S.state.night_start_usd != null && rg !== 'ALL' ? S.state.night_start_usd : null;
    const run = p => { const sum = drawLine(cv, pts, chartData.chips, {start, progress: p, prevLast}); if (sum) $('#chartsum', el).textContent = sum; };
    if (prevLast != null && last != null && prevLast !== last && !REDUCE) { const t0 = performance.now(); cancelAnimationFrame(sparkAnim); const step = t => { const p = Math.min(1, (t - t0) / 250); run(p); if (p < 1) sparkAnim = requestAnimationFrame(step); }; sparkAnim = requestAnimationFrame(step); } else run(1);
    prevLast = last; cv.setAttribute('aria-label', $('#chartsum', el).textContent);
  }
  $$('.ranges button', el).forEach(b => b.onclick = () => { rg = b.dataset.r; LS.set(rangeKey, rg); $$('.ranges button', el).forEach(x => x.setAttribute('aria-pressed', x === b)); prevLast = null; drawChart(); });
  cv.onclick = e => { const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, h = (cv._hit || []).find(h => x >= h.l && x <= h.r && y >= h.t && y <= h.b); if (h && h.mint) location.hash = '#/coin/' + h.mint; };
  let chartT = setInterval(drawChart, MODE === 'B' ? 30000 : 6000); drawChart(); addEventListener('resize', drawChart);
  pullRefresh(() => { poll(true); drawChart(); });
  const bellCheck = async () => { try { const b = await api.bell(), seen = +LS.get('bellSeen') || 0; $('#hdot', el).hidden = !(b.pushes || []).some(p => p.id > seen); } catch (e) {} };
  bellCheck(); const bellT = setInterval(bellCheck, 15000);
  return {
    update(s) {
      const u = s.handle || '?'; $('#hav', el).textContent = u.slice(0, 1).toUpperCase();
      setOdo($('#odo', el), money(s.balance_usd)); $('#hpaper', el).hidden = s.mode !== 'PAPER';
      const mu = s.night_multiplier != null ? s.night_multiplier : s.multiplier; const m = $('#hmult', el); m.hidden = mu == null; m.textContent = mu == null ? '' : mu.toFixed(2) + '×'; m.setAttribute('aria-label', 'Balance is ' + (mu || 0).toFixed(2) + ' times the night start');
      const t = $('#today', el); t.className = 'today ' + ((s.today_pct || 0) >= 0 ? 'green' : 'red'); t.textContent = `${(s.today_pct || 0) >= 0 ? '▲' : '▼'} ${pct(s.today_pct, 2)} today`;
      const nl = $('#nline', el); if (nl) nl.textContent = (s.night_line && s.night_line.text) || '';
      const n = Object.values(s.bot_cards || {}).filter(c => !c.paused).length; $('#bh', el).textContent = s.bots_on ? `Bots · ${n} running` : `Bots · ${n} waiting for the night`;
      const car = $('#car', el), sl = car.scrollLeft; car.innerHTML = Object.keys(NAMES).map(k => botCard(k, (s.bot_cards || {})[k] || {}, s.bot_ui || {})).join(''); car.scrollLeft = sl;
      $('#act', el).innerHTML = (s.activity || []).slice(0, 5).map(activityRow).join('') || `<div class="emptyst">Waiting for the first copy</div>`;
      const l = s.lane || {}, fl = $('#flane'); if (fl) { fl.innerHTML = l.holder ? `<span style="color:${COLORS[l.holder]}">●</span> ${NAMES[l.holder]} · ${l.doing}` : 'Idle'; fl.style.color = l.holder ? COLORS[l.holder] : ''; }
      const lo = s.last_order, e2 = $('#lo'); if (e2) e2.innerHTML = lo ? `<span class="t" data-order="${lo.id}" role="button" tabindex="0" style="cursor:pointer">${esc(lo.text)}</span><span class="checks">${['screen', 'api', 'chain'].map(k => `<span class="chk ${lo.checks[k] === true ? 'ok' : lo.checks[k] === false ? 'no' : ''}">${k} · ${lo.checks[k] === true ? 'ok' : lo.checks[k] === false ? 'no' : 'n/a'}</span>`).join('')}</span>` : `<span class="sec">No order yet</span>`;
      if (s.frame && s.frame.paused && liveEl) setFrame({paused: true});
    },
    destroy() { clearInterval(chartT); clearInterval(bellT); removeEventListener('resize', drawChart); }
  };
};
SCREENS.whales = el => {
  el.innerHTML = `<div class="nav"><h1 class="title grow" style="font:600 28px var(--disp)">Whales</h1><a class="ib" href="#/search" aria-label="Search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></a></div><div id="wl">${sk(64, 5)}</div>`;
  const draw = d => { el._ok = 1; const ws = d.whales || []; $('#wl').innerHTML = ws.length ? `<div class="card">${ws.map(w => `<div class="row" data-go="#/whale/${encodeURIComponent(w.handle)}" role="link" tabindex="0">${disc(w.handle)}<div class="grow"><div class="t">#${w.rank} <a href="${esc(w.link)}" target="_blank" rel="noopener" aria-label="@${esc(w.handle)} on FOMO">@${esc(w.handle)}</a></div>
      <div class="s">${w.last_fill ? `bought ${esc(w.last_fill.symbol)} · ${ago(w.last_fill.ts).replace(' ago', '')}` : 'no fill yet'} · win ${(w.win_rate * (w.win_rate <= 1 ? 100 : 1)).toFixed(0)}%</div></div>
      <div class="v ${w.pnl_7d >= 0 ? 'green' : 'red'}">${sgn(w.pnl_7d, 0)}<div class="s">7d</div></div>
      <button class="switch" role="switch" aria-checked="${!w.muted}" aria-label="${w.muted ? 'Unmute' : 'Mute'} @${esc(w.handle)}" data-mute="${esc(w.id || '')}" ${RO || !w.id ? 'disabled' : ''}></button></div>`).join('')}</div><p class="hint">Mute stops copying a whale; Guard still watches their exits on coins I hold.${RO ? ' Mute switches work on the live app; this page is read-only.' : ''}</p>` : `<div class="emptyst">List builds at night start</div>`; };
  const go = () => load(el, api.whales, draw); go();
  el.onclick = async e => { const b = e.target.closest('[data-mute]'); if (!b || !b.dataset.mute) return; e.stopPropagation(); const on = b.getAttribute('aria-checked') === 'true';
    try { await jpost(`api/whales/${b.dataset.mute}/${on ? 'mute' : 'unmute'}`); toast(on ? 'Muted' : 'Unmuted'); go(); } catch (er) { toast('Could not change: ' + er.message); } };
  pullRefresh(go); return {};
};
SCREENS.whale = (el, h) => {
  el.innerHTML = `<div class="nav">${back()}<h1 class="title grow">@${esc(h)}</h1></div>${sk(120, 3)}`;
  load(el, () => api.whale(h), w => { el._ok = 1; const st = f => f.status === 'copied' ? '<span class="green">copied</span>' : f.status === 'refused' ? `<span class="sec">refused: ${esc(f.reason)}</span>` : f.status === 'dropped' ? `<span class="sec">dropped: ${esc(f.reason)}</span>` : `<span class="sec">${esc(f.reason || f.status)}</span>`;
    const cm = w.chain_match; el.innerHTML = `<div class="nav">${back()}<h1 class="title grow">@${esc(w.handle)}</h1>${fomoBtn(w.link, 'Open on FOMO')}</div>
    <div class="row" style="border:0">${disc(w.handle)}<div class="grow"><div class="t">Rank tonight #${w.rank}</div><div class="s">${w.muted ? 'Muted' : 'Copied tonight'}</div></div>
    ${MODE === 'A' && w.id ? `<button class="switch" role="switch" aria-checked="${!w.muted}" aria-label="${w.muted ? 'Unmute' : 'Mute'} whale" id="wm"></button>` : ''}</div>
    <div class="card"><div class="row"><div class="grow">7d pnl</div><div class="v ${w.pnl_7d >= 0 ? 'green' : 'red'}">${sgn(w.pnl_7d, 0)}</div></div><div class="row"><div class="grow">Win rate</div><div class="v">${(w.win_rate * (w.win_rate <= 1 ? 100 : 1)).toFixed(0)}%</div></div>
    <div class="row"><div class="grow">Trades 7d</div><div class="v">${w.trades_7d}</div></div><div class="row"><div class="grow">Median hold</div><div class="v">${w.median_hold_min != null ? Math.round(w.median_hold_min) + ' min' : '—'}</div></div>
    <div class="row"><div class="grow">Top coin share</div><div class="v">${w.top_coin_share != null ? Math.round(w.top_coin_share * (w.top_coin_share <= 1 ? 100 : 1)) + '%' : '—'}</div></div>
    <div class="row"><div class="grow">Chain match rate</div><div class="v">${cm.rate != null ? Math.round(cm.rate * 100) + '% (' + cm.matched + '/' + cm.checked + ')' : 'not checked yet'}</div></div></div>
    <div class="card"><div class="row"><div class="grow">My pnl from their copies · tonight</div><div class="v ${w.my_pnl.tonight_usd >= 0 ? 'green' : 'red'}">${sgn(w.my_pnl.tonight_usd)}</div></div><div class="row"><div class="grow">My pnl from their copies · all time</div><div class="v ${w.my_pnl.all_time_usd >= 0 ? 'green' : 'red'}">${sgn(w.my_pnl.all_time_usd)}</div></div></div>
    <div class="sectionhead"><h2>Last 20 fills</h2></div><div class="card">${(w.fills || []).map(f => `<div class="row" data-go="#/coin/${f.mint}" role="link" tabindex="0"><div class="grow"><div class="t">${f.side === 'buy' ? 'Bought' : 'Sold'} ${esc(f.symbol)} · ${money(f.usd, 0)}</div><div class="s">${ago(f.ts)} · ${st(f)}</div></div>${fomoBtn(f.link)}</div>`).join('') || '<div class="emptyst">No fills yet</div>'}</div>`;
    const m = $('#wm', el); if (m) m.onclick = async () => { const on = m.getAttribute('aria-checked') === 'true'; try { await jpost(`api/whales/${w.id}/${on ? 'mute' : 'unmute'}`); m.setAttribute('aria-checked', String(!on)); toast(on ? 'Muted' : 'Unmuted'); } catch (e) { toast('Could not change'); } };
  }); return {};
};
SCREENS.bots = el => {
  el.innerHTML = `<div class="nav"><h1 class="title grow" style="font:600 28px var(--disp)">Bots</h1><a class="chipbtn" href="#/settings" aria-label="Settings">Settings</a></div><div id="bl">${sk(150, 3)}</div>`;
  const decs = {};
  const dline = (n, d) => { const mint = d.mint, sy = d.symbol || (mint ? mint.slice(0, 6) : ''), when = ago(d.ts);
    const t = n === 'watcher' ? `@${d.handle || '?'} bought ${sy} · $${(d.usd || 0).toFixed(0)}` : n === 'vetter' ? `${sy} · score ${d.score ?? '—'} · ${d.pass ? 'passed' : 'rejected: ' + (d.reason || '')}` : n === 'sizer' ? `${d.symbol || sy} · $${(d.sizeUsd || 0).toFixed(2)} · ${d.pctOfCash || 0}% of cash` : `${d.side || ''} ${sy} · ${d.reason || d.status || ''} · ${d.usd != null ? '$' + d.usd.toFixed(2) : ''}`;
    return `<div class="row" ${mint ? `data-go="#/coin/${mint}" role="link" tabindex="0"` : ''}><div class="grow"><div class="t">${esc(t)}</div><div class="s">${when}</div></div>${d.link ? fomoBtn(d.link) : ''}</div>`; };
  const draw = s => { const open = $$('details[open]', el).map(d => d.dataset.b); $('#bl').innerHTML = Object.keys(NAMES).map(n => { const c = (s.bot_cards || {})[n] || {}, locked = n === 'guard' && (s.positions || []).length > 0, cnt = (s.bot_ui || {})[n] || {};
    return `<div class="card" style="padding:0"><div style="padding:14px 16px 0">${botCard(n, c, s.bot_ui || {}, true).replace('class="bcard wide"', 'class="bcard wide" style="background:none;padding:0;min-height:0"')}
      <div class="row" style="border-top:0"><div class="grow s">${n === 'guard' && locked ? 'Locked while a position is open' : c.paused ? 'Paused: no new work' : 'Running'} · today: ${esc((cnt.headline || '').toString())}</div>
      <button class="switch" role="switch" aria-checked="${!c.paused}" aria-label="${c.paused ? 'Resume' : 'Pause'} ${NAMES[n]}" data-pause="${n}" ${RO || (n === 'guard') ? 'disabled' : ''}></button></div></div>
      <details data-b="${n}" ${open.includes(n) ? 'open' : ''} style="padding:0 16px 10px"><summary class="s" style="min-height:44px;display:flex;align-items:center;cursor:pointer">Last 20 decisions</summary><div id="d_${n}">${decs[n] ? decs[n] : '<div class="s">Open to load</div>'}</div></details></div>`; }).join('') + (RO ? `<p class="hint">${RO}</p>` : '');
    $$('details', el).forEach(d => d.ontoggle = async () => { if (!d.open || RO) { if (d.open && RO) $(`#d_${d.dataset.b}`, el).innerHTML = '<div class="s">Decisions load on the live app.</div>'; return; } const n = d.dataset.b; try { const r = await api.decisions(n); decs[n] = (r.decisions || []).map(x => dline(n, x)).join('') || '<div class="s">Nothing yet tonight</div>'; $(`#d_${n}`, el).innerHTML = decs[n]; } catch (e) { $(`#d_${n}`, el).innerHTML = '<div class="s">Could not load</div>'; } }); };
  el.onclick = async e => { const b = e.target.closest('[data-pause]'); if (!b || b.disabled) return; const n = b.dataset.pause, on = b.getAttribute('aria-checked') === 'true';
    try { await jpost(`api/bots/${n}/${on ? 'pause' : 'resume'}`); toast(`${NAMES[n]} ${on ? 'paused' : 'resumed'}`); poll(true); } catch (er) { toast(er.status === 409 ? 'Guard is never paused' : 'Could not change'); } };
  pullRefresh(() => poll(true)); return {update: s => { el._ok = 1; draw(s); }};
};
SCREENS.activity = el => {
  el.innerHTML = `<div class="nav"><h1 class="title grow" style="font:600 28px var(--disp)">Activity</h1></div><div class="card" id="al">${sk(56, 5)}</div><div id="more"></div>`;
  let rows = [], next = null;
  const draw = () => { el._ok = 1; $('#al').innerHTML = rows.map(activityRow).join('') || emptyAct; $('#more').innerHTML = next && MODE === 'A' ? '<button class="btn sec2" id="mb">Load more</button>' : ''; const mb = $('#mb'); if (mb) mb.onclick = async () => { const d = await api.activity(next); rows = rows.concat(d.rows); next = d.next_before; draw(); }; };
  const go = () => load(el, () => api.activity(), d => { rows = d.rows || []; next = d.next_before; draw(); }); go(); pullRefresh(go); return {};
};
SCREENS.coin = (el, mint) => {
  el.innerHTML = `<div class="nav">${back()}<h1 class="title grow">Coin</h1></div>${sk(80, 4)}`;
  load(el, () => api.coin(mint), ({coin: c, audit: a}) => {
    el._ok = 1; const p = c.position, x = p && p.x != null ? (p.x - 1) * 100 : null, sc = c.audit_score || (a && a.layers ? {passed: a.layers.filter(l => l.pass).length, total: 8} : null);
    const entry = p ? p.entry_price : null, mk = c.market || {};
    el.innerHTML = `<div class="nav">${back()}<div class="grow"><h1 class="title">${esc(c.name || c.symbol)} <span class="pill paper" ${S.state && S.state.mode !== 'PAPER' ? 'hidden' : ''}>PAPER</span></h1></div>${fomoBtn(c.link)}</div>
      <div class="sec">${esc(c.symbol)} · ${esc(c.chain || 'Solana')}${c.created_at ? ' · ' + age(c.created_at) : ''} ${sc ? `<span class="shield ${sc.passed === sc.total ? 'green' : 'red'} pill" aria-label="Audit ${sc.passed} of ${sc.total}"><span aria-hidden="true">🛡</span> ${sc.passed}/${sc.total} ${sc.passed === sc.total ? 'ok' : 'checks'}</span>` : ''}</div>
      <div class="balwrap"><span class="big" style="font-size:clamp(48px,14vw,72px)">${price(c.price)}</span></div>
      <div class="today ${x == null ? 'sec' : x >= 0 ? 'green' : 'red'}">${x == null ? 'No position' : (x >= 0 ? '▲ ' : '▼ ') + Math.abs(x).toFixed(1) + '% since entry'}</div>
      <canvas class="candles" id="cd" role="img" aria-label="Candles"></canvas>
      <div class="card"><div class="row"><div class="grow">Market cap</div><div class="v">${mk.mcap ? '$' + Math.round(mk.mcap).toLocaleString() : '—'}</div></div><div class="row"><div class="grow">Liquidity</div><div class="v">${mk.liq ? '$' + Math.round(mk.liq).toLocaleString() : '—'}</div></div><div class="row"><div class="grow">Holders</div><div class="v">${c.holders_count != null ? Number(c.holders_count).toLocaleString() : '—'}</div></div></div>
      ${c.whale_result && c.whale_result.text ? `<div class="card" id="wres"><div class="row"><div class="grow"><div class="t">The whale's own result</div><div class="s" style="white-space:normal">${esc(c.whale_result.text)}</div></div></div></div>` : ''}
      ${p ? `<div class="card"><div class="row"><div class="grow"><div class="t">Your position · ${money(p.size_usd)} in</div><div class="s">${esc(NAMES.executor)} · ${p.pnl_unrealized_usd != null ? sgn(p.pnl_unrealized_usd) + ' unrealized' : ''}</div></div></div></div>` : ''}
      <div style="display:grid;gap:10px;margin-top:8px">${fomoBtn(c.link).replace('chipbtn', 'btn sec2')}${p && !c.position_closed ? `<button class="btn danger" id="sn">Sell now</button>` : ''}<a class="btn sec2" href="#/audit/${mint}">Audit · 8 layers</a></div>`;
    const sum = drawCandles($('#cd', el), c.candles, {entry, exit: c.exit && c.exit.price, dots: (c.whales || []).map(w => tms(w.first_buy))}); $('#cd', el).setAttribute('aria-label', sum + (c.whales && c.whales.length ? `, ${c.whales.length} whale entries marked` : ''));
    const sn = $('#sn', el); if (sn) sn.onclick = () => sellSheet(c);
  }); return {};
};
function sellSheet(c) {
  const sh = $('#sheet'); sh.hidden = false; sh.onclick = e => { if (e.target === sh) sh.hidden = true; }; let pick = 100;
  sh.innerHTML = `<div class="panel" role="dialog" aria-label="Sell now"><div class="nav"><h2 class="title grow">Sell ${esc(c.symbol)} now</h2><button class="ib" aria-label="Close" data-close>✕</button></div>
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${[25, 50, 100].map(v => `<button class="btn sec2" data-p="${v}" aria-pressed="${v === 100}" ${v !== 100 ? 'disabled' : ''}>${v}%</button>`).join('')}</div>
    <p class="hint">PAPER: a manual sell is 100% only. The Executor clicks it through the bot's computer; the exit fills at the last DexScreener price, minus fees.</p>
    <button class="btn danger" id="cs" ${RO ? 'disabled' : ''}>Confirm sell</button>${RO ? `<p class="hint">${RO}</p>` : ''}</div>`;
  sh.querySelector('[data-close]').onclick = () => sh.hidden = true;
  sh.querySelector('#cs').onclick = async () => { try { await jpost('api/sell/' + c.mint, {pct: pick, confirm: true}); toast('Sell queued'); sh.hidden = true; setTimeout(() => route(), 2500); } catch (e) { toast('Could not sell: ' + (e.status === 404 ? 'no open position' : e.message), 4000); } };
}
SCREENS.audit = (el, mint) => {
  el.innerHTML = `<div class="nav">${back()}<h1 class="title grow">Audit</h1></div>${sk(110, 3)}`;
  load(el, () => api.coin(mint).catch(async e => { if (MODE === 'A') return {coin: null, audit: await jget('api/audit/' + mint, 1)}; throw e; }), ({coin: c, audit: a}) => {
    el._ok = 1; const sy = (c && c.symbol) || (a && a.symbol) || mint.slice(0, 6), ls = (a && a.layers) || [], ws = (c && c.whales) || [], sc = a && a.score;
    el.innerHTML = `<div class="nav">${back()}<h1 class="title grow">${esc(sy)} · 8 layers</h1>${fomoBtn((c && c.link) || (a && a.link))}</div>
      <div class="beam" id="beam">${Array.from({length: 8}, (_, i) => { const l = ls.find(x => x.layer === i + 1) || {}; return `<div class="disc" data-l="${i + 1}" data-ok="${l.pass == null ? '' : l.pass ? 1 : 0}"><b>${esc(l.name || 'Layer ' + (i + 1))}</b><span class="sec">${esc(l.value || '—')}</span><span class="mk"></span></div>`; }).join('')}</div>
      <div class="card"><div class="row"><div class="grow">${ws.length ? `Whales: ${ws.map(w => '@' + esc(w.handle)).join(' ')} · first in ${esc(ws.length ? ago(ws.map(w => w.first_buy).sort()[0]).replace(' ago', '') : '')} ago` : 'Whales: none recorded'}</div></div>
      <div class="row"><div class="grow">${sc && sc.social != null ? `Social ${sc.social_pts >= 0 ? '+' : ''}${sc.social_pts ?? 0} · ${esc(sc.social)}` : 'Social: off'}</div></div>${sc ? `<div class="row"><div class="grow">Score</div><div class="v ${sc.pass ? 'green' : 'red'}">${sc.score}${sc.pass ? ' · passed' : ' · ' + esc(sc.reason || 'rejected')}</div></div>` : ''}</div>
      ${ls.length ? '' : `<div class="emptyst">No audit for this coin yet</div>`}${MODE === 'A' && !ls.length ? `<button class="btn" id="an">Audit it now</button>` : ''}`;
    const discs = $$('.disc', el); let i = 0; const step = () => { if (i > 0) { const p = discs[i - 1]; p.classList.remove('on'); const ok = p.dataset.ok; if (ok === '1' || ok === '0') p.classList.add(ok === '1' ? 'ok' : 'no'); p.querySelector('.mk').textContent = ok === '1' ? '✓' : ok === '0' ? '✕' : ''; p.querySelector('.mk').style.color = ok === '1' ? 'var(--green)' : 'var(--red)'; p.setAttribute('aria-label', `${p.querySelector('b').textContent}: ${ok === '1' ? 'ok' : ok === '0' ? 'no' : 'not checked'}, ${p.querySelector('.sec').textContent}`); }
      if (i < discs.length) { discs[i].classList.add('on'); i++; setTimeout(step, REDUCE ? 0 : 280); } }; el._beam = 1; step();
    const an = $('#an', el); if (an) an.onclick = async () => { try { const r = await jpost('api/audit/' + mint); toast(r.note, 4500); } catch (e) { toast('Could not queue'); } };
  }); return {};
};
const recents = () => { try { return JSON.parse(LS.get('recents') || '[]'); } catch (e) { return []; } };
SCREENS.search = el => {
  const stt = c => c.state ? (c.state.startsWith('rejected') ? `<span class="red">${esc(c.state)}</span>` : c.state === 'held' ? '<span class="green">held</span>' : esc(c.state)) : 'seen';
  const draw = rs => { $('#sr').innerHTML = `${(rs.coins || []).map(c => `<div class="row" data-go="#/${c.state && c.state.startsWith('rejected') ? 'audit' : 'coin'}/${c.mint}" data-rec="${esc(c.symbol)}" role="link" tabindex="0">${disc(c.symbol)}<div class="grow"><div class="t">${esc(c.name || c.symbol)} · ${esc(c.symbol)}</div><div class="s">${stt(c)}</div></div>${fomoBtn(c.link)}</div>`).join('')}
    ${(rs.whales || []).map(w => `<div class="row" data-go="#/whale/${encodeURIComponent(w.handle)}" data-rec="${esc(w.handle)}" role="link" tabindex="0">${disc(w.handle)}<div class="grow"><div class="t">@${esc(w.handle)}</div><div class="s">Whale · rank ${w.rank}</div></div></div>`).join('')}
    ${rs.unknown_mint ? `<div class="row"><div class="grow"><div class="t">A mint the desk has never seen</div><div class="s mono">${esc(rs.unknown_mint.slice(0, 8))}…${esc(rs.unknown_mint.slice(-4))}</div></div><button class="chipbtn" id="au" ${RO ? 'disabled' : ''}>Audit it now</button></div>` : ''}
    ${!(rs.coins || []).length && !(rs.whales || []).length && !rs.unknown_mint ? '<div class="emptyst">No coin or whale matches</div>' : ''}`;
    const au = $('#au'); if (au) au.onclick = async () => { try { const r = await jpost('api/audit/' + rs.unknown_mint); toast(r.note, 4500); } catch (e) { toast('Could not queue'); } }; };
  const rec = () => { const r = recents(); $('#sr').innerHTML = r.length ? `<div class="sectionhead"><h2>Recent</h2><button id="clr" aria-label="Clear recent searches">Clear</button></div><div class="recent">${r.map(x => `<button class="chipbtn" data-q="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : '<div class="emptyst">Search a name, symbol, mint or whale</div>'; const c = $('#clr'); if (c) c.onclick = () => { LS.del('recents'); rec(); }; $$('[data-q]').forEach(b => b.onclick = () => { $('#q').value = b.dataset.q; $('#q').dispatchEvent(new Event('input')); }); };
  el.innerHTML = `<div class="nav">${back()}<input id="q" type="search" placeholder="Name, symbol, mint or whale" aria-label="Search" autocomplete="off" autocapitalize="off" spellcheck="false"></div><div id="sr"></div>`; rec();
  let t; $('#q').oninput = e => { clearTimeout(t); const q = e.target.value.trim(); if (!q) return rec(); t = setTimeout(async () => { try { draw(await api.search(q)); } catch (er) { $('#sr').innerHTML = `<div class="emptyst">Search failed · ${esc(er.message)}</div>`; } }, 250); };
  el.addEventListener('click', e => { const r = e.target.closest('[data-rec]'); if (r) { const l = [r.dataset.rec, ...recents().filter(x => x !== r.dataset.rec)].slice(0, 8); LS.set('recents', JSON.stringify(l)); } });
  setTimeout(() => $('#q').focus(), 50); return {};
};
SCREENS.bell = el => {
  el.innerHTML = `<div class="nav">${back()}<h1 class="title grow">Notifications</h1><button class="chipbtn" id="mr">Mark all read</button></div><div id="bl">${sk(64, 4)}</div>`;
  load(el, api.bell, b => { el._ok = 1; const seen = +LS.get('bellSeen') || 0, ps = b.pushes || [];
    $('#bl').innerHTML = ps.length ? `<div class="card">${ps.map(p => `<div class="row" data-go="${p.mint ? '#/coin/' + p.mint : p.screen === 'account' ? '#/account' : p.screen === 'home' ? '#/home' : '#/bots'}" role="link" tabindex="0">${p.id > seen ? '<span class="red" aria-label="unread">●</span>' : '<span style="width:12px"></span>'}<div class="grow"><div class="t" style="white-space:normal">${esc(p.text)}</div><div class="s">${esc(NAMES[p.bot] || p.bot)} · ${ago(p.ts)}</div></div>${p.url ? fomoBtn(p.url) : ''}</div>`).join('')}</div>` : '<div class="emptyst">No pushes tonight</div>';
    $('#mr').onclick = () => { LS.set('bellSeen', String(ps.length ? ps[0].id : Date.now() * 1000)); route(); }; }); return {};
};
SCREENS.account = el => {
  el.innerHTML = `<div class="nav"><h1 class="title grow" style="font:600 28px var(--disp)">Account</h1></div><div id="ac">${sk(100, 4)}</div>`;
  load(el, async () => ({acc: await api.account(), set: await api.settings().catch(() => null)}), ({acc: a, set}) => {
    el._ok = 1; const paper = a.mode === 'PAPER', picks = set && set.picks, subs = a.push_subs, tg = a.telegram || {};
    $('#ac').innerHTML = `<div class="card"><div class="row"><div class="grow t">Mode</div><div class="s">${paper ? 'PAPER' : 'LIVE'}</div></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:8px 0"><button class="btn ${paper ? '' : 'sec2'}" data-mode="PAPER" aria-pressed="${paper}">PAPER</button><button class="btn sec2" data-mode="LIVE" aria-pressed="${!paper}">LIVE</button></div>
      <p class="hint">LIVE: type LIVE to confirm. This desk is PAPER only for now.</p>
      <div class="row"><div class="grow t">PAPER cash</div><div class="v">${money(a.paper ? a.paper.start_cash_usd : null)}</div></div>
      <div style="display:flex;gap:8px;align-items:center"><input id="cash" type="number" min="1" inputmode="decimal" aria-label="PAPER cash" value="${a.paper ? a.paper.start_cash_usd : ''}" style="flex:1" ${RO || a.readonly ? 'disabled' : ''}><button class="chipbtn" id="cs" ${RO || a.readonly ? 'disabled' : ''}>Save</button></div></div>
      <div class="card"><div class="row"><div class="grow"><div class="t">Your FOMO profile</div><div class="s">@${esc(a.handle || '')}</div></div>${fomoBtn(a.profile_link, 'Open profile')}</div>
      <div class="row"><div class="grow"><div class="t">Invite a friend</div><div class="s">Share FOMO's signup link</div></div><button class="chipbtn" id="inv">Share</button></div></div>
      <div class="card"><div class="row"><div class="grow"><div class="t">Settings</div><div class="s">Every setting, grouped per bot</div></div><a class="chipbtn" href="#/settings">Open</a></div>
      <div class="row"><div class="grow"><div class="t">Copy picks</div><div class="s">Today's picks to my chat</div></div></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px"><select id="pe" aria-label="Copy picks schedule" ${RO ? 'disabled' : ''}>${((picks && picks.every.options) || ['off']).map(o => `<option ${picks && o === picks.every.value ? 'selected' : ''}>${o}</option>`).join('')}</select><input id="pt" type="time" aria-label="Copy picks time" value="${esc(picks ? picks.time.value : '08:00')}" ${RO ? 'disabled' : ''}></div></div>
      <div class="card"><div class="row"><div class="grow"><div class="t">Pushes</div><div class="s">Telegram: ${tg.connected ? 'connected' + (tg.username ? ' @' + esc(tg.username) : '') : tg.token ? 'waiting for you to press Start' : 'not connected'} · Web push: ${subs ? 'connected' : 'not connected' + (tg.connected ? ' (Telegram only)' : '')}</div></div></div>
      <div style="display:grid;gap:8px"><button class="btn sec2" id="tp" ${RO ? 'disabled' : ''}>Send test push</button><button class="btn sec2" id="en" ${RO ? 'disabled' : ''}>Enable notifications</button><p class="hint">Android: notifications work in Chrome and in the installed app once you allow them.</p><a class="btn sec2" href="#/home" id="wg">Watch in Grok Bot</a></div></div>${RO ? `<p class="hint">${RO}</p>` : ''}`;
    $$('[data-mode]').forEach(b => b.onclick = async () => { if (needApi()) return; const m = b.dataset.mode; if (m === 'PAPER') { try { await jpost('api/mode', {mode: 'PAPER'}); toast('PAPER'); } catch (e) { toast('Could not change'); } return; }
      const t = prompt('Type LIVE to confirm'); if (t !== 'LIVE') return toast('Not confirmed'); try { await jpost('api/mode', {mode: 'LIVE', confirm: 'LIVE'}); } catch (e) { toast('LIVE is not available: this desk is PAPER only', 4500); } });
    $('#cs').onclick = async () => { if (needApi()) return; const v = +$('#cash').value; try { await jpost('api/settings', {changes: {paper_start_cash: v}}); toast('Saved'); route(); } catch (e) { toast('Out of range'); } };
    $('#inv').onclick = async () => { const url = a.signup_url; if (!url) return toast('No invite link'); try { if (navigator.share) { await navigator.share({title: 'FOMO', url}); return; } } catch (e) { if (e.name === 'AbortError') return; } try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch (e) { toast('Link: ' + url, 5000); } };
    const sp = async () => { if (needApi()) return; try { await jpost('api/settings', {changes: {picks_every: $('#pe').value, picks_time: $('#pt').value}}); toast('Saved'); } catch (e) { toast('Could not save'); } }; if (set) { $('#pe').onchange = sp; $('#pt').onchange = sp; }
    $('#tp').onclick = async () => { if (needApi()) return; try { const r = await jpost('api/push/test'); toast('Test push is in the bell · web push ' + r.web_push_subscriptions + ' · ' + r.telegram, 4000); } catch (e) { toast('Could not send'); } };
    $('#en').disabled = false;
    $('#en').onclick = async () => { try { if (!('serviceWorker' in navigator) || !('PushManager' in window)) return toast('This browser has no web push'); const perm = await Notification.requestPermission(); if (perm !== 'granted') return toast('Notifications not allowed');
      const {key} = MODE === 'B' ? await jget(Bp('pushkey.json')) : await jget('api/push/key', 1), reg = await navigator.serviceWorker.ready, pad = '='.repeat((4 - key.length % 4) % 4), raw = atob((key + pad).replace(/-/g, '+').replace(/_/g, '/'));
      const sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, c => c.charCodeAt(0))});
      if (MODE === 'A') { await jpost('api/push', sub.toJSON()); toast('Notifications on'); route(); return; }
      const code = btoa(JSON.stringify(sub.toJSON())).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), msg = 'pair ' + code, sh = $('#sheet'); sh.hidden = false; sh.onclick = e => { if (e.target === sh) sh.hidden = true; };
      sh.innerHTML = `<div class="panel" role="dialog" aria-label="Connect web push"><div class="nav"><h2 class="title grow">Connect notifications</h2><button class="ib" aria-label="Close" data-close>✕</button></div><p class="hint">This page is read-only, so Telegram carries the connection. Tap Copy, open the desk bot in Telegram and send it as a message.</p><textarea readonly rows="3" aria-label="Pairing message" style="width:100%">${esc(msg)}</textarea><button class="btn" id="cp">Copy message</button></div>`;
      $('#cp').onclick = async () => { try { await navigator.clipboard.writeText(msg); toast('Copied · now send it to the desk bot'); } catch (e) { $('#sheet textarea').select(); toast('Select and copy the text'); } };
    } catch (e) { toast('Could not enable: ' + e.message, 4000); } };
    $('#wg').onclick = e => { e.preventDefault(); location.hash = '#/home'; setTimeout(() => $('#live') && $('#live').click(), 400); };
  }); return {};
};
SCREENS.settings = el => {
  el.innerHTML = `<div class="nav">${back()}<h1 class="title grow">Settings</h1></div><div id="st">${sk(90, 4)}</div>`;
  load(el, api.settings, m => { el._ok = 1; const vals = {}, bad = {};
    $('#st').innerHTML = `<p class="hint" style="margin-top:0">${esc(m.note)}${RO ? ' ' + RO : ''}</p>` + m.groups.map(g => `<section class="sgroup"><h3 style="color:${g.color || 'var(--fg)'}">${esc(g.title)}</h3>` + g.settings.map(s => {
      const id = g.group + '_' + s.key; vals[id] = s.value;
      if (s.kind === 'choice') return `<div class="setting"><div>${esc(s.label)}</div><div class="k">${esc(s.key)}</div><div class="ctl"><select data-id="${id}" data-key="${s.key}" data-kind="choice" aria-label="${esc(s.label)}" ${RO ? 'disabled' : ''}>${s.options.map(o => `<option value="${esc(o)}" ${o === s.value ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div><div class="err" data-e="${id}" hidden></div></div>`;
      if (s.kind === 'toggle') return `<div class="setting"><div>${esc(s.label)}</div><div class="k">${esc(s.key)}</div><div class="ctl"><label><input type="checkbox" data-id="${id}" data-key="${s.key}" data-kind="toggle" ${s.value ? 'checked' : ''} aria-label="${esc(s.label)}" ${RO ? 'disabled' : ''}> ${s.value ? 'on' : 'off'}</label></div></div>`;
      if (s.kind === 'text' || s.kind === 'secret') return `<div class="setting"><div>${esc(s.label)}</div><div class="k">${esc(s.key)}</div><div class="ctl"><input type="text" data-id="${id}" data-key="${s.key}" data-kind="text" ${s.kind === 'secret' ? 'data-secret="1" autocomplete="off" placeholder="' + (s.value ? 'set ' + esc(s.value) + ' · type a new one to replace' : 'not set') + '"' : 'value="' + esc(s.value || '') + '"'} aria-label="${esc(s.label)}" ${RO ? 'disabled' : ''}></div><div class="err" data-e="${id}" hidden></div></div>`;
      if (s.kind === 'time') return `<div class="setting"><div>${esc(s.label)}</div><div class="k">${esc(s.key)}</div><div class="ctl"><input type="time" data-id="${id}" data-key="${s.key}" data-kind="time" value="${esc(s.value || '')}" aria-label="${esc(s.label)}" ${RO ? 'disabled' : ''}></div><div class="err" data-e="${id}" hidden></div></div>`;
      return `<div class="setting"><div>${esc(s.label)}</div><div class="k">${esc(s.key)}</div><div class="ctl"><input type="range" data-r="${id}" min="${s.min}" max="${s.max}" step="${s.step}" value="${s.value}" aria-label="${esc(s.label)} slider" ${RO ? 'disabled' : ''}>
        <input type="number" data-id="${id}" data-key="${s.key}" data-min="${s.min}" data-max="${s.max}" data-int="${s.int ? 1 : 0}" min="${s.min}" max="${s.max}" step="${s.step}" value="${s.value}" aria-label="${esc(s.label)} exact value" ${RO ? 'disabled' : ''}></div>
        <div class="mm"><span>${s.min}</span><button class="def" data-def="${id}" data-v="${s.default}" ${RO ? 'disabled' : ''}>default ${s.default}</button><span>${s.max}</span></div><div class="err" data-e="${id}" hidden></div></div>`; }).join('') + '</section>').join('')
      + `<div style="position:sticky;bottom:calc(70px + var(--sab));padding:10px 0 8px;background:linear-gradient(rgba(0,0,0,0),#000 28%)"><button class="btn" id="sv" disabled>Save</button></div>`;
    const dirty = new Set(), upd = () => { $('#sv').disabled = RO || !dirty.size || Object.values(bad).some(Boolean); };
    const check = inp => { const id = inp.dataset.id; if (inp.dataset.kind) { bad[id] = ''; inp.classList.remove('bad'); const e0 = $(`[data-e="${id}"]`); if (e0) e0.hidden = true; return; } const v = inp.value === '' ? NaN : +inp.value, lo = +inp.dataset.min, hi = +inp.dataset.max, int = inp.dataset.int === '1'; const e = $(`[data-e="${id}"]`);
      const b = !(v >= lo && v <= hi) ? `Must be between ${lo} and ${hi}` : (int && v !== Math.round(v) ? 'Whole number' : ''); bad[id] = b; inp.classList.toggle('bad', !!b); e.hidden = !b; e.textContent = b; };
    const mirror = (src, v) => { const key = src.dataset.key; $$(`input[data-key="${key}"]:not([data-kind])`).forEach(o => { if (o === src) return; o.value = v; const r2 = $(`[data-r="${o.dataset.id}"]`); if (r2) r2.value = v; check(o); dirty.add(o.dataset.id); }); };      // stop_pct: 1 value shown in 2 places
    el.oninput = e => { const t = e.target; if (t.dataset.r) { const n = $(`input[data-id="${t.dataset.r}"]`); n.value = t.value; check(n); dirty.add(t.dataset.r); mirror(n, t.value); upd(); } else if (t.dataset.id) { const r = $(`[data-r="${t.dataset.id}"]`); if (r && t.value !== '') r.value = t.value; check(t); dirty.add(t.dataset.id); if (!t.dataset.kind) mirror(t, t.value); if (t.dataset.kind === 'toggle') t.parentElement.lastChild.textContent = t.checked ? ' on' : ' off'; upd(); } };
    el.onclick = e => { const d = e.target.closest('[data-def]'); if (d) { const n = $(`input[data-id="${d.dataset.def}"]`); n.value = d.dataset.v; n.dispatchEvent(new Event('input', {bubbles: true})); } };
    const readv = i => i.dataset.kind === 'toggle' ? i.checked : (i.dataset.kind === 'time' || i.dataset.kind === 'choice' || i.dataset.kind === 'text') ? i.value : +i.value;
    const showErr = d => Object.entries(d).forEach(([k, v]) => { $$(`input[data-key="${k}"],select[data-key="${k}"]`).forEach(i => { bad[i.dataset.id] = v; i.classList.add('bad'); const e2 = $(`[data-e="${i.dataset.id}"]`); if (e2) { e2.hidden = false; e2.textContent = v; } }); });
    $('#sv').onclick = async () => { const ch = {}; dirty.forEach(id => { const i = $(`[data-id="${id}"]`); if (i.dataset.secret && !i.value) return; ch[i.dataset.key] = readv(i); }); if (!Object.keys(ch).length) return;
      try { let r; try { r = await jpost('api/settings', {changes: ch}); } catch (er) { let d = {}; try { d = JSON.parse(er.message); } catch (x) {} if (er.status === 409 && d.question) { if (!confirm(d.question)) return toast('Not changed'); r = await jpost('api/settings', {changes: ch, confirm: true}); } else throw er; }
        const back = await api.settings(); dirty.clear(); back.groups.forEach(g => g.settings.forEach(s => { $$(`[data-key="${s.key}"]`).forEach(i => { if (i.dataset.secret) { i.value = ''; i.placeholder = s.value ? 'set ' + s.value + ' · type a new one to replace' : 'not set'; } else if (i.dataset.kind === 'toggle') i.checked = !!s.value; else i.value = s.value ?? ''; }); $$(`input[data-r="${g.group}_${s.key}"]`).forEach(i => i.value = s.value); })); Object.keys(bad).forEach(k => bad[k] = ''); $$('.bad').forEach(i => i.classList.remove('bad')); $$('.err').forEach(e => e.hidden = true); upd(); toast('Saved · showing the server\'s values'); }
      catch (er) { let d = {}; try { d = JSON.parse(er.message).details || {}; } catch (x) {} showErr(d); toast('Not saved: ' + Object.values(d).slice(0, 2).join(' · ').slice(0, 160), 5000); upd(); } };
  }); return {};
};
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
route(); poll(true);
