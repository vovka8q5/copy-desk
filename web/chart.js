// Hand-drawn line chart on <canvas>, no libraries.
function drawLine(canvas, values, color) {
  const ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (!values || values.length < 2) { ctx.fillStyle = '#7d8699'; ctx.fillText('no data yet', 10, 20); return; }
  const min = Math.min(...values), max = Math.max(...values), span = (max - min) || 1;
  ctx.strokeStyle = color || '#3ecf8e'; ctx.lineWidth = 2; ctx.beginPath();
  values.forEach((v, i) => {
    const x = (i / (values.length - 1)) * (w - 4) + 2, y = h - 4 - ((v - min) / span) * (h - 8);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  });
  ctx.stroke();
}
