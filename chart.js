// Hand-drawn charts on <canvas> (no libraries), devicePixelRatio aware.
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
function fit(c) { const r = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); } const x = c.getContext('2d'); x.setTransform(r, 0, 0, r, 0, 0); return {x, w, h}; }
const tsn = s => Date.parse(s);
// Balance line: #00d35a, gradient under the line, dashed start line, chips above the line ("Copied X" blue, "+$N" green, "-25% · -$N" red); a later chip moves up a row, never overlaps.
function drawLine(c, pts, chips, o = {}) {
  const {x, w, h} = fit(c); x.clearRect(0, 0, w, h);
  if (!pts || pts.length < 2) { x.fillStyle = 'rgba(235,235,245,.6)'; x.font = '14px system-ui'; x.fillText('Waiting for the first points', 8, h / 2); c._hit = []; return; }
  const T = pts.map(p => tsn(p.ts)), V = pts.map(p => p.value), t0 = T[0], t1 = T[T.length - 1] || t0 + 1;
  const start = o.start != null ? o.start : V[0], lo = Math.min(...V, start), hi = Math.max(...V, start), pad = (hi - lo) * .15 || Math.max(1, hi * .02);
  const top = 44, bot = 14, X = t => 4 + (t - t0) / ((t1 - t0) || 1) * (w - 8), Y = v => top + (1 - (v - (lo - pad)) / ((hi + pad) - (lo - pad))) * (h - top - bot);
  const prog = o.progress == null ? 1 : o.progress, last = V.length - 1;
  const py = o.prevLast != null && prog < 1 ? o.prevLast + (V[last] - o.prevLast) * prog : V[last];
  const P = V.map((v, i) => [X(T[i]), Y(i === last ? py : v)]);
  x.strokeStyle = 'rgba(235,235,245,.3)'; x.setLineDash([4, 4]); x.lineWidth = 1; x.beginPath(); x.moveTo(0, Y(start)); x.lineTo(w, Y(start)); x.stroke(); x.setLineDash([]);
  const g = x.createLinearGradient(0, top, 0, h); g.addColorStop(0, 'rgba(0,211,90,.28)'); g.addColorStop(1, 'rgba(0,211,90,0)');
  x.beginPath(); P.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.lineTo(P[last][0], h); x.lineTo(P[0][0], h); x.closePath(); x.fillStyle = g; x.fill();
  x.beginPath(); P.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.strokeStyle = '#00d35a'; x.lineWidth = 2.5; x.lineJoin = 'round'; x.stroke();
  x.fillStyle = '#00d35a'; x.beginPath(); x.arc(P[last][0], P[last][1], 4, 0, 7); x.fill();
  const rows = [], hit = []; x.font = '600 11px system-ui';
  (chips || []).forEach(m => {
    const t = Math.min(Math.max(tsn(m.ts), t0), t1), tw = x.measureText(m.text).width + 14, cx = Math.min(Math.max(X(t), tw / 2), w - tw / 2), l = cx - tw / 2, r = cx + tw / 2;
    let row = 0; while ((rows[row] || []).some(([a, b]) => l < b + 3 && r > a - 3)) row++;
    (rows[row] = rows[row] || []).push([l, r]); const yy = 2 + row * 18; if (yy > top - 18) return;
    const col = m.kind === 'copied' ? '#5aaeff' : m.kind === 'win' ? '#00d35a' : '#ff453a';
    x.fillStyle = 'rgba(28,28,30,1)'; x.beginPath(); x.roundRect(l, yy, tw, 16, 8); x.fill(); x.fillStyle = col; x.fillText(m.text, l + 7, yy + 12);
    x.strokeStyle = col; x.globalAlpha = .5; x.beginPath(); x.moveTo(cx, yy + 16); x.lineTo(cx, Y(V[Math.min(last, T.findIndex(q => q >= t) < 0 ? last : T.findIndex(q => q >= t))])); x.stroke(); x.globalAlpha = 1;
    hit.push({l, r, t: yy, b: yy + 16, mint: m.mint});
  });
  c._hit = hit;
  return `Balance $${V[last].toFixed(2)}, ${V[last] >= start ? 'up' : 'down'} ${Math.abs((V[last] / start - 1) * 100).toFixed(1)}% since the start of the range`;
}
// 1-minute candles, orange dashed exit line, whale entry dots on the candles.
function drawCandles(c, cs, o = {}) {
  const {x, w, h} = fit(c); x.clearRect(0, 0, w, h);
  if (!cs || cs.length < 2) { x.fillStyle = 'rgba(235,235,245,.6)'; x.font = '14px system-ui'; x.fillText('Not enough price history yet', 8, h / 2); return 'No candles yet'; }
  const lo = Math.min(...cs.map(k => k.l), o.exit || Infinity), hi = Math.max(...cs.map(k => k.h), o.exit || 0), sp = (hi - lo) || hi * .01 || 1, top = 8, bot = 8;
  const Y = v => top + (1 - (v - lo) / sp) * (h - top - bot), cw = Math.max(2, (w - 8) / cs.length), X = i => 4 + (i + .5) * cw;
  cs.forEach((k, i) => { const up = k.c >= k.o, col = up ? '#00d35a' : '#ff453a'; x.strokeStyle = x.fillStyle = col; x.lineWidth = 1; x.beginPath(); x.moveTo(X(i), Y(k.h)); x.lineTo(X(i), Y(k.l)); x.stroke();
    const y1 = Y(Math.max(k.o, k.c)), y2 = Y(Math.min(k.o, k.c)); x.fillRect(X(i) - cw * .35, y1, cw * .7, Math.max(1.5, y2 - y1)); });
  if (o.entry) { x.strokeStyle = 'rgba(235,235,245,.3)'; x.setLineDash([2, 4]); x.beginPath(); x.moveTo(0, Y(o.entry)); x.lineTo(w, Y(o.entry)); x.stroke(); x.setLineDash([]); }
  if (o.exit) { x.strokeStyle = '#ff9f0a'; x.setLineDash([6, 4]); x.lineWidth = 1.5; x.beginPath(); x.moveTo(0, Y(o.exit)); x.lineTo(w, Y(o.exit)); x.stroke(); x.setLineDash([]); }
  (o.dots || []).forEach(d => { let bi = 0, bd = 1e18; cs.forEach((k, i) => { const dd = Math.abs(k.t * 1000 - d); if (dd < bd) { bd = dd; bi = i; } }); x.fillStyle = '#64d2ff'; x.strokeStyle = '#000'; x.lineWidth = 2; x.beginPath(); x.arc(X(bi), Y(cs[bi].c), 5, 0, 7); x.fill(); x.stroke(); });
  const l = cs[cs.length - 1]; return `1-minute candles, last price ${l.c}`;
}
