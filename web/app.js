// Polls published JSON (hosting mode B): the app is opened once on {URL}#d={DATA_PATH}; d is kept in localStorage. No SSE.
const $ = id => document.getElementById(id);
const equity = [];
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
let D = null;
const m = location.hash.match(/[#&]d=([A-Za-z0-9_-]{32,})/);
if (m) { try { localStorage.setItem('dataPath', m[1]); } catch (e) {} history.replaceState(null, '', location.pathname + location.search); }
try { D = localStorage.getItem('dataPath'); } catch (e) {}
function li(t) { const e = document.createElement('li'); e.textContent = t; return e; }
async function fetchJson(rel) {
  const url = D ? `d/${D}/${rel}?t=${Date.now()}` : (LOCAL ? `api/${rel.replace('.json', '')}` : null);
  if (!url) throw new Error('open the full link once (…#d=…)');
  const r = await fetch(url, {cache: 'no-store'});
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function tick() {
  try {
    const s = await fetchJson('state.json');
    $('mode').textContent = s.mode;
    $('balance').textContent = s.balance_usd == null ? '—' : '$' + s.balance_usd.toFixed(2);
    if (s.balance_usd != null) { equity.push(s.balance_usd); if (equity.length > 200) equity.shift(); }
    drawLine($('equity'), equity);
    $('whales').replaceChildren(...s.whales.map(x => li(`${x.handle} · win ${(x.win_rate * 100).toFixed(0)}% · ${x.trades_7d} trades/7d`)));
    const age = s.published_at ? ` · published ${s.published_at}` : '';
    $('foot').textContent = `updated ${s.server_time}${age} · heartbeats ${s.heartbeats}`;
  } catch (e) { $('foot').textContent = 'offline: ' + e.message; }
}
tick(); setInterval(tick, 15000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
