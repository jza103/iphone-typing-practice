// Tap map: draws every logged tap on a keyboard diagram, relative to the key
// you meant to hit, plus the average offset per key.

import { computeLayout, keyById, center, METRICS } from './layout.js';
import { summarizeByKey } from './stats.js';

export const KEY_SYMBOLS = { space: '␣', delete: '⌫', shift: '⇧', return: '⏎', numbers: '123', emoji: '☺', mic: '🎙', suggest: 'suggestions' };
export const keyLabel = (id) => KEY_SYMBOLS[id] ?? id;

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(name, attrs = {}, cls) {
  const n = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (cls) n.setAttribute('class', cls);
  return n;
}

/**
 * Where to draw a tap on a layout of (possibly) different width than the one
 * it was recorded on: intended key center + offset, with x scaled by width.
 */
export function projectTap(layout, tap) {
  const key = keyById(layout, tap.intended);
  if (!key) return null;
  const c = center(key);
  const sx = layout.width / (tap.kbW || layout.width);
  return { x: c.x + tap.dx * sx, y: c.y + tap.dy };
}

/**
 * @param {SVGSVGElement} svg
 * @param {object[]} taps
 * @param {{ width:number, focus?:string|null, missesOnly?:boolean, onKey?:(id)=>void }} opts
 */
export function drawTapMap(svg, taps, { width, focus = null, only = null, missesOnly = false, onKey, bar = true } = {}) {
  // Show the misses-only average when looking at misses or zoomed in on a key.
  const showMissMean = missesOnly || !!focus;
  const layout = computeLayout(width, { bar });
  svg.replaceChildren();
  svg.setAttribute('viewBox', `0 0 ${width} ${layout.height}`);
  svg.setAttribute('width', width);
  svg.setAttribute('height', layout.height);

  const summary = summarizeByKey(taps);
  const keysG = el('g', {}, 'map-keys');
  for (const k of layout.keys) {
    const s = summary.get(k.id);
    // `only` (a Set of key ids) dims every other key, e.g. the letters of a drill.
    const dim = (focus && focus !== k.id) || (!focus && only && !only.has(k.id));
    const g = el('g', {}, `map-key${focus === k.id ? ' focus' : ''}${dim ? ' dim' : ''}`);
    g.append(el('rect', { x: k.x, y: k.y, width: k.w, height: k.h, rx: METRICS.radius }, `map-key-bg kind-${k.kind}`));
    // Tint by miss rate so trouble keys stand out.
    if (s && s.misses) {
      g.append(el('rect', { x: k.x, y: k.y, width: k.w, height: k.h, rx: METRICS.radius, 'fill-opacity': Math.min(0.55, s.missRate * 1.2) }, 'map-key-heat'));
    }
    const label = el('text', { x: k.x + k.w / 2, y: k.y + k.h / 2 + 1 }, 'map-key-label');
    label.textContent = keyLabel(k.id);
    g.append(label);
    g.addEventListener('click', () => onKey?.(k.id));
    keysG.append(g);
  }
  svg.append(keysG);

  const dotsG = el('g', {}, 'map-dots');
  for (const t of taps) {
    if (focus && t.intended !== focus) continue;
    const miss = t.registered !== t.intended;
    if (missesOnly && !miss) continue;
    const p = projectTap(layout, t);
    if (!p) continue;
    dotsG.append(el('circle', { cx: p.x, cy: p.y, r: focus ? 3 : 2.2 }, miss ? 'tap miss' : 'tap hit'));
  }
  svg.append(dotsG);

  // Average landing point per key: a line from key center to the mean.
  const biasG = el('g', {}, 'map-bias');
  for (const [id, s] of summary) {
    if (focus && id !== focus) continue;
    if (s.count < 3 && !(showMissMean && s.misses)) continue;
    const key = keyById(layout, id);
    if (!key) continue;
    const c = center(key);
    const sx = layout.width / (medianWidth(taps, id) || layout.width);
    const m = { x: c.x + s.meanDx * sx, y: c.y + s.meanDy };
    biasG.append(el('line', { x1: c.x, y1: c.y, x2: m.x, y2: m.y }, 'bias-line'));
    biasG.append(el('circle', { cx: c.x, cy: c.y, r: 1.5 }, 'bias-center'));
    biasG.append(el('circle', { cx: m.x, cy: m.y, r: 3.5 }, 'bias-mean'));
    if (showMissMean && s.misses >= 1) {
      const mm = { x: c.x + s.missMeanDx * sx, y: c.y + s.missMeanDy };
      biasG.append(el('line', { x1: c.x, y1: c.y, x2: mm.x, y2: mm.y }, 'miss-line'));
      biasG.append(el('rect', { x: mm.x - 3.5, y: mm.y - 3.5, width: 7, height: 7, transform: `rotate(45 ${mm.x} ${mm.y})` }, 'miss-mean'));
    }
  }
  svg.append(biasG);
  return layout;
}

function medianWidth(taps, id) {
  const ws = taps.filter((t) => t.intended === id).map((t) => t.kbW).sort((a, b) => a - b);
  return ws.length ? ws[Math.floor(ws.length / 2)] : 0;
}
