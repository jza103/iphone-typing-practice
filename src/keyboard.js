// On-screen iPhone-style keyboard that reports exact touch coordinates.

import { computeLayout, hitTest, center, METRICS } from './layout.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Hand-drawn stand-ins for the SF Symbols on the iOS keyboard, sized in points
// to match the iPhone 11 screenshot.
const ICONS = {
  shiftOn: '<svg width="20" height="17" viewBox="0 0 20 17"><path d="M10 .9 19.2 9.6h-4.9v5.9a1.1 1.1 0 0 1-1.1 1.1H6.8a1.1 1.1 0 0 1-1.1-1.1V9.6H.8Z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
  shiftOff: '<svg width="20" height="17" viewBox="0 0 20 17"><path d="M10 1.4 18.4 9.3h-4.6v6a.8.8 0 0 1-.8.8H7a.8.8 0 0 1-.8-.8v-6H1.6Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  delete: '<svg width="21" height="17" viewBox="0 0 21 17"><path d="M7 1h10.8A2.4 2.4 0 0 1 20.2 3.4v10.2a2.4 2.4 0 0 1-2.4 2.4H7L.9 8.5Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="m10.4 5.4 6 6m0-6-6 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  return: '<svg width="19.5" height="17" viewBox="0 0 19.5 17"><path d="M10.6 1h7.6v9.8H1M6.1 5.7 1 10.8l5.1 5.1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  emoji: '<svg width="27" height="27" viewBox="0 0 27 27"><circle cx="13.5" cy="13.5" r="13.2" fill="currentColor"/><ellipse cx="9.2" cy="9.6" rx="1.7" ry="2.1" fill="var(--kb-bg)"/><ellipse cx="17.8" cy="9.6" rx="1.7" ry="2.1" fill="var(--kb-bg)"/><path d="M5.4 14.4h16.2a8.1 7.6 0 0 1-16.2 0Z" fill="var(--kb-bg)"/><path d="M6.3 15.6h14.4c-.2.9-.5 1.6-.9 2.2H7.2a7 7 0 0 1-.9-2.2Z" fill="currentColor"/></svg>',
  mic: '<svg width="19" height="28" viewBox="0 0 19 28"><rect x="5" y=".5" width="9" height="17" rx="4.5" fill="currentColor"/><path d="M1.6 11.6a7.9 7.9 0 0 0 15.8 0M9.5 19.6v6.4M4.6 26.6h9.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
};

export class Keyboard {
  /**
   * @param {HTMLElement} root  element to render into
   * @param {(tap) => void} onTap  called once per committed key press with
   *   { key, x, y, downX, downY, layout } (coordinates relative to the keyboard)
   */
  constructor(root, onTap) {
    this.root = root;
    this.onTap = onTap;
    this.active = new Map(); // pointerId -> { downX, downY, x, y }
    this.showTaps = false;
    this.layout = null;

    root.classList.add('kb');
    this.keysEl = document.createElement('div');
    this.keysEl.className = 'kb-keys';
    this.overlay = document.createElementNS(SVG_NS, 'svg');
    this.overlay.classList.add('kb-overlay');
    this.callout = document.createElement('div');
    this.callout.className = 'kb-callout';
    this.callout.hidden = true;
    root.append(this.keysEl, this.overlay, this.callout);

    root.addEventListener('pointerdown', (e) => this.down(e));
    root.addEventListener('pointermove', (e) => this.move(e));
    root.addEventListener('pointerup', (e) => this.up(e));
    root.addEventListener('pointercancel', (e) => this.cancel(e));
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  render(width, opts = {}) {
    this.layout = computeLayout(width, opts);
    const { height, keys } = this.layout;
    this.root.style.width = `${width}px`;
    this.root.style.height = `${height}px`;
    this.overlay.setAttribute('width', width);
    this.overlay.setAttribute('height', height);
    this.overlay.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.root.style.setProperty('--key-radius', `${METRICS.radius}px`);
    this.keysEl.replaceChildren(
      ...keys.map((k) => {
        const el = document.createElement('div');
        el.className = `key key-${k.kind}`;
        el.dataset.id = k.id;
        if (k.kind === 'bar') {
          el.innerHTML = '<span></span><i></i><span></span><i></i><span></span>';
        } else if (ICONS[k.id]) {
          el.innerHTML = ICONS[k.id];
        } else {
          el.textContent = k.label;
        }
        Object.assign(el.style, { left: `${k.x}px`, top: `${k.y}px`, width: `${k.w}px`, height: `${k.h}px` });
        return el;
      }),
    );
    this.setShift(this.shift ?? false);
    this.setSuggestions(this.suggestions ?? ['', '', '']);
  }

  /** Shift on shows capitals and a filled arrow, like iOS auto-capitalization. */
  setShift(on) {
    this.shift = on;
    this.root.classList.toggle('shifted', on);
    const el = this.keysEl.querySelector('[data-id="shift"]');
    if (el) el.innerHTML = on ? ICONS.shiftOn : ICONS.shiftOff;
  }

  /** Text for the three predictive-bar slots (purely visual). */
  setSuggestions(words) {
    this.suggestions = words;
    const spans = this.keysEl.querySelectorAll('.key-bar span');
    spans.forEach((s, i) => (s.textContent = words[i] ?? ''));
  }

  point(e) {
    const r = this.root.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  down(e) {
    e.preventDefault();
    // iOS commits a held key as soon as the next finger lands (rollover).
    for (const id of [...this.active.keys()]) this.commit(id);
    const p = this.point(e);
    this.active.set(e.pointerId, { downX: p.x, downY: p.y, x: p.x, y: p.y });
    try {
      this.root.setPointerCapture(e.pointerId);
    } catch {
      /* not supported */
    }
    this.press(p);
  }

  move(e) {
    const a = this.active.get(e.pointerId);
    if (!a) return;
    const p = this.point(e);
    a.x = p.x;
    a.y = p.y;
    this.press(p);
  }

  up(e) {
    if (!this.active.has(e.pointerId)) return;
    const a = this.active.get(e.pointerId);
    const p = this.point(e);
    a.x = p.x;
    a.y = p.y;
    this.commit(e.pointerId);
  }

  cancel(e) {
    this.active.delete(e.pointerId);
    this.release();
  }

  // Like iOS, the key registers on release, at the release position.
  commit(pointerId) {
    const a = this.active.get(pointerId);
    this.active.delete(pointerId);
    if (!a || !this.layout) return;
    const key = hitTest(this.layout, a.x, a.y);
    if (!this.active.size) this.release();
    this.onTap({ key, x: a.x, y: a.y, downX: a.downX, downY: a.downY, layout: this.layout });
  }

  press(p) {
    const key = hitTest(this.layout, p.x, p.y);
    this.keysEl.querySelectorAll('.pressed').forEach((el) => el.classList.remove('pressed'));
    const el = this.keysEl.querySelector(`[data-id="${CSS.escape(key.id)}"]`);
    el?.classList.add('pressed');
    if (key.kind === 'letter') {
      this.callout.hidden = false;
      this.callout.textContent = this.shift ? key.label.toUpperCase() : key.label;
      const c = center(key);
      Object.assign(this.callout.style, { left: `${c.x}px`, top: `${key.y}px` });
    } else {
      this.callout.hidden = true;
    }
  }

  release() {
    this.keysEl.querySelectorAll('.pressed').forEach((el) => el.classList.remove('pressed'));
    this.callout.hidden = true;
  }

  /** Flash where a touch landed. `intendedKey` is outlined on a miss. */
  flashTap({ x, y, downX, downY, ok, slip = false, intendedKey }) {
    if (!this.showTaps) return;
    const g = document.createElementNS(SVG_NS, 'g');
    g.classList.add('flash', ok ? 'hit' : slip ? 'slip' : 'miss');
    if (!ok && intendedKey) {
      const r = document.createElementNS(SVG_NS, 'rect');
      for (const [k, v] of Object.entries({ x: intendedKey.x, y: intendedKey.y, width: intendedKey.w, height: intendedKey.h })) {
        r.setAttribute(k, v);
      }
      r.setAttribute('rx', METRICS.radius);
      r.classList.add('intended');
      g.append(r);
    }
    if (Math.hypot(x - downX, y - downY) > 3) {
      const l = document.createElementNS(SVG_NS, 'line');
      for (const [k, v] of Object.entries({ x1: downX, y1: downY, x2: x, y2: y })) l.setAttribute(k, v);
      l.classList.add('drag');
      g.append(l);
    }
    for (const [r, cls] of [[9, 'ring'], [3, 'dot']]) {
      const c = document.createElementNS(SVG_NS, 'circle');
      c.setAttribute('cx', x);
      c.setAttribute('cy', y);
      c.setAttribute('r', r);
      c.classList.add(cls);
      g.append(c);
    }
    this.overlay.append(g);
    setTimeout(() => g.remove(), 1600);
  }
}
