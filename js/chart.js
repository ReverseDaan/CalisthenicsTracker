// Kleine SVG-lijngrafiek zonder dependencies (werkt offline).
// Eén reeks per grafiek, tijd-as op datum, optionele richtwaarde-lijn.

const W = 320, H = 170;
const PAD = { l: 30, r: 12, t: 12, b: 24 };
const SW = 300, SH = 44; // sparkline

const dayMs = 86400000;
const t = (iso) => new Date(iso + 'T12:00:00').getTime();
const short = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });

function niceMax(v) {
  if (v <= 5) return 5;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function scales(data, key, w, h, pad, target) {
  const ts = data.map((d) => t(d.date));
  let t0 = Math.min(...ts), t1 = Math.max(...ts);
  if (t1 - t0 < dayMs) { t0 -= 3 * dayMs; t1 += 3 * dayMs; }
  const yMax = niceMax(Math.max(1, ...data.map((d) => d[key]), target || 0));
  const x = (iso) => pad.l + ((t(iso) - t0) / (t1 - t0)) * (w - pad.l - pad.r);
  const y = (v) => pad.t + (1 - v / yMax) * (h - pad.t - pad.b);
  return { x, y, yMax };
}

export function lineChart(data, key, opts = {}) {
  if (!data.length) return '';
  if (opts.spark) {
    const pad = { l: 4, r: 6, t: 6, b: 6 };
    const { x, y } = scales(data, key, SW, SH, pad);
    const pts = data.map((d) => `${x(d.date).toFixed(1)},${y(d[key]).toFixed(1)}`).join(' ');
    const last = data[data.length - 1];
    return `<svg viewBox="0 0 ${SW} ${SH}" class="spark-svg" role="img" aria-label="Verloop beste set">
      <polyline points="${pts}" class="line" fill="none"/>
      <circle cx="${x(last.date)}" cy="${y(last[key])}" r="4" class="dot"/></svg>`;
  }
  const { x, y, yMax } = scales(data, key, W, H, PAD, opts.target);
  const ticks = [0, yMax / 2, yMax];
  const grid = ticks.map((v) => `<line class="grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(v)}" y2="${y(v)}"/>
    <text class="axis" x="${PAD.l - 6}" y="${y(v) + 4}" text-anchor="end">${+v.toFixed(1)}${opts.unit || ''}</text>`).join('');
  const first = data[0].date, last = data[data.length - 1].date;
  const xl = `<text class="axis" x="${PAD.l}" y="${H - 6}">${short(first)}</text>` +
    (first !== last ? `<text class="axis" x="${W - PAD.r}" y="${H - 6}" text-anchor="end">${short(last)}</text>` : '');
  const target = opts.target ? `<line class="target-line" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(opts.target)}" y2="${y(opts.target)}"/>
    <text class="axis halo" x="${W - PAD.r}" y="${y(opts.target) - 4}" text-anchor="end">richtwaarde</text>` : '';
  const style = opts.style || (typeof document !== 'undefined' && { paper: 'bar', pulse: 'area' }[document.body.dataset.v]) || 'line';
  let P = data.map((d) => [x(d.date), y(d[key])]);
  if (style === 'bar') {
    // Staven niet over de assen laten vallen: x-bereik iets naar binnen schuiven.
    const inset = 12, l = PAD.l, r = W - PAD.r;
    P = P.map(([a, b]) => [l + inset + ((a - l) / (r - l)) * (r - l - 2 * inset), b]);
  }
  const pts = P.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(' ');
  const base = y(0);
  let marks;
  if (style === 'bar') {
    // Staafjes: dunne staven vanaf de nullijn, breedte op basis van de kleinste afstand.
    const gaps = P.slice(1).map((p, i) => p[0] - P[i][0]).filter((g) => g > 0);
    const bw = Math.max(3, Math.min(14, (gaps.length ? Math.min(...gaps) : 40) * 0.6));
    marks = P.map(([a, b], i) => `<rect class="barmark dot" data-i="${i}" x="${(a - bw / 2).toFixed(1)}" y="${Math.min(b, base - 1).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, base - b).toFixed(1)}" cx="${a}" cy="${b}"/>`).join('');
  } else if (style === 'area') {
    // Vloeiende lijn (Catmull-Rom → Bézier) met gevuld vlak eronder.
    let d = `M${P[0][0]},${P[0][1]}`;
    for (let i = 0; i < P.length - 1; i++) {
      const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    const gid = `g${Math.random().toString(36).slice(2, 8)}`;
    const area = P.length > 1 ? `<path d="${d} L${P[P.length - 1][0]},${base} L${P[0][0]},${base} Z" fill="url(#${gid})"/>` : '';
    marks = `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="area-top"/><stop offset="1" class="area-bot"/></linearGradient></defs>
      ${area}<path d="${d}" class="line area-line" fill="none"/>
      ${P.map(([a, b], i) => `<circle class="dot" data-i="${i}" cx="${a}" cy="${b}" r="${i === P.length - 1 ? 5 : 3}"/>`).join('')}`;
  } else {
    marks = `<polyline points="${pts}" class="line" fill="none"/>` + P.map(([a, b], i) => `<circle class="dot" data-i="${i}" cx="${a}" cy="${b}" r="4"/>`).join('');
  }
  return `<svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Grafiek">
    ${grid}${xl}
    <line class="crosshair" y1="${PAD.t}" y2="${H - PAD.b}" x1="0" x2="0" visibility="hidden"/>
    ${marks}${target}</svg>`;
}

// Tekent de grafiek in el en voegt een tik/hover-tooltip toe.
export function attachChart(el, data, key, unit, tipHtml, target) {
  el.innerHTML = lineChart(data, key, { unit, target }) + '<div class="tooltip" hidden></div>';
  const svg = el.querySelector('svg');
  const tip = el.querySelector('.tooltip');
  const cross = svg.querySelector('.crosshair');
  const dots = [...svg.querySelectorAll('.dot')];
  const show = (clientX) => {
    const r = svg.getBoundingClientRect();
    const sx = ((clientX - r.left) / r.width) * W;
    let bi = 0, bd = Infinity;
    dots.forEach((d, i) => { const dd = Math.abs(+d.getAttribute('cx') - sx); if (dd < bd) { bd = dd; bi = i; } });
    const d = dots[bi];
    const cx = +d.getAttribute('cx'), cy = +d.getAttribute('cy');
    dots.forEach((x) => x.classList.toggle('active', x === d));
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    tip.innerHTML = `<div class="tip-val">${data[bi][key]}${unit}</div>${tipHtml(data[bi])}`;
    tip.hidden = false;
    const px = (cx / W) * r.width, py = (cy / H) * r.height;
    const tw = tip.offsetWidth;
    tip.style.left = Math.min(Math.max(0, px - tw / 2), r.width - tw) + 'px';
    tip.style.top = Math.max(0, py - tip.offsetHeight - 12) + 'px';
  };
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dots.forEach((x) => x.classList.remove('active')); };
  svg.addEventListener('pointermove', (e) => show(e.clientX));
  svg.addEventListener('pointerdown', (e) => show(e.clientX));
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
  document.addEventListener('pointerdown', (e) => { if (!el.contains(e.target)) hide(); }, { passive: true });
}
