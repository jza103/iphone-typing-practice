// Small, dependency-free SVG line charts for the Progress tab.
// One y-axis per chart, 2px lines, >=8px point markers, recessive grid, a
// legend + end labels when there are two series, and a tap/hover readout.

const NS = 'http://www.w3.org/2000/svg';

function el(name, attrs = {}, cls) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (cls) n.setAttribute('class', cls);
  return n;
}

/** Round "nice" upper bound for an axis. */
export function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/**
 * @param {HTMLElement} box   container (chart fills its width)
 * @param {object} o
 *   labels: string[]                x-axis labels per point
 *   series: [{ name, values: (number|null)[], cls }]   cls picks the CSS color
 *   format: (v) => string           value formatter
 *   yMin, yMax                      optional fixed axis range
 */
export function lineChart(box, { labels, series, format = (v) => v.toFixed(0), yMin = 0, yMax = null }) {
  box.replaceChildren();
  const W = Math.max(box.clientWidth, 260);
  const H = 150;
  const pad = { l: 34, r: series.length > 1 ? 58 : 12, t: 10, b: 22 };
  const all = series.flatMap((s) => s.values).filter((v) => v != null);
  const hi = yMax ?? niceMax(Math.max(...all, yMin + 1));
  const lo = yMin;
  const n = labels.length;
  const x = (i) => pad.l + (n === 1 ? (W - pad.l - pad.r) / 2 : (i * (W - pad.l - pad.r)) / (n - 1));
  const y = (v) => pad.t + (1 - (v - lo) / (hi - lo || 1)) * (H - pad.t - pad.b);

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img' }, 'chart');
  // Grid + y labels.
  for (let k = 0; k <= 2; k++) {
    const v = lo + ((hi - lo) * k) / 2;
    svg.append(el('line', { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v) }, 'grid'));
    const t = el('text', { x: pad.l - 6, y: y(v) + 4 }, 'ylab');
    t.textContent = format(v);
    svg.append(t);
  }
  // X labels: first and last only, to avoid collisions.
  for (const i of n > 1 ? [0, n - 1] : [0]) {
    const t = el('text', { x: x(i), y: H - 6 }, `xlab${i === 0 && n > 1 ? ' start' : i === n - 1 && n > 1 ? ' end' : ''}`);
    t.textContent = labels[i];
    svg.append(t);
  }
  // Lines and points.
  const endLabels = [];
  for (const s of series) {
    const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v)]));
    let d = '';
    let pen = false;
    for (const p of pts) {
      if (!p) {
        pen = false;
        continue;
      }
      d += `${pen ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`;
      pen = true;
    }
    svg.append(el('path', { d }, `line ${s.cls}`));
    for (const p of pts) if (p) svg.append(el('circle', { cx: p[0], cy: p[1], r: n > 30 ? 2.5 : 4 }, `pt ${s.cls}`));
    // Direct end label when there are several series.
    if (series.length > 1) {
      const last = pts.filter((p) => p).pop();
      if (last) endLabels.push({ x: last[0] + 7, y: last[1] + 4, name: s.name });
    }
  }
  // Keep end labels from overlapping when the lines finish close together.
  endLabels.sort((p, q) => p.y - q.y);
  for (let i = 1; i < endLabels.length; i++) {
    const gap = endLabels[i].y - endLabels[i - 1].y;
    if (gap < 12) {
      endLabels[i - 1].y -= (12 - gap) / 2;
      endLabels[i].y += (12 - gap) / 2;
    }
  }
  for (const l of endLabels) {
    const t = el('text', { x: l.x, y: l.y }, 'endlab');
    t.textContent = l.name;
    svg.append(t);
  }
  // Hover / tap readout.
  const cross = el('line', { y1: pad.t, y2: H - pad.b }, 'cross');
  cross.style.display = 'none';
  svg.append(cross);
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  const show = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    let i = Math.round(((px - pad.l) / (W - pad.l - pad.r || 1)) * (n - 1));
    i = Math.max(0, Math.min(n - 1, n === 1 ? 0 : i));
    cross.setAttribute('x1', x(i));
    cross.setAttribute('x2', x(i));
    cross.style.display = '';
    tip.hidden = false;
    tip.innerHTML = `<b>${labels[i]}</b>${series
      .map((s) => `<div><i class="sw ${s.cls}"></i>${s.name}: ${s.values[i] == null ? '–' : format(s.values[i])}</div>`)
      .join('')}`;
    const left = (x(i) / W) * r.width;
    tip.style.left = `${Math.min(Math.max(left, 70), r.width - 70)}px`;
  };
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointerleave', () => {
    cross.style.display = 'none';
    tip.hidden = true;
  });
  box.append(svg, tip);
}
