// Geometry of the iOS portrait English keyboard, measured from a 2x screenshot
// of an iPhone 11 (414pt wide, dark mode, predictive bar on). All values are in
// CSS px, which equal iOS points. At 414px wide the key rectangles match the
// screenshot to within half a point; at other widths the letter keys stretch
// and everything else keeps its size, the way iOS does on other phones.

export const ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

export const METRICS = {
  sideMargin: 6.5, // screen edge to Q / P
  gapX: 6, // between keys in a row
  gapY: 11, // between rows
  barH: 52, // predictive bar, top of keyboard to top of Q row
  noBarTop: 10, // top of keyboard to top of Q row with the prediction bar hidden (approximate)
  keyH: 45,
  modW: 47, // shift and delete
  bottomH: 80, // area under the space bar holding the emoji and mic buttons
  iconY: 40, // center of emoji / mic, measured from the top of that area
  iconHit: 44, // emoji / mic hit box size
  radius: 8, // key corner radius
};

/**
 * Build the list of key rectangles for a keyboard `width` px wide.
 * Each key: { id, label, char, x, y, w, h, kind } where (x, y) is the top-left
 * corner relative to the keyboard's top-left corner.
 */
export function computeLayout(width, { bar = true } = {}) {
  const { sideMargin, gapX, gapY, keyH, modW, bottomH, iconY, iconHit } = METRICS;
  const barH = bar ? METRICS.barH : METRICS.noBarTop;
  const keyW = (width - 2 * sideMargin - 9 * gapX) / 10;
  const pitch = keyW + gapX;
  const keys = [];
  const rowY = (i) => barH + i * (keyH + gapY);
  const half = gapY / 2;

  // Predictive bar. Touches that land here pick a suggestion on iOS, not a key.
  if (bar) keys.push({ id: 'suggest', label: '', char: null, kind: 'bar', x: 0, y: 0, w: width, h: barH - half });

  // Row 1: ten letters edge to edge.
  ROWS[0].forEach((c, i) => keys.push(letter(c, sideMargin + i * pitch, rowY(0), keyW, keyH)));

  // Row 2: nine letters, inset by half a key.
  ROWS[1].forEach((c, i) => keys.push(letter(c, sideMargin + pitch / 2 + i * pitch, rowY(1), keyW, keyH)));

  // Row 3: shift, seven letters under S..K, delete.
  keys.push({ id: 'shift', label: '', char: null, kind: 'mod', x: sideMargin, y: rowY(2), w: modW, h: keyH });
  ROWS[2].forEach((c, i) => keys.push(letter(c, sideMargin + pitch * 1.5 + i * pitch, rowY(2), keyW, keyH)));
  keys.push({ id: 'delete', label: '', char: null, kind: 'mod', x: width - sideMargin - modW, y: rowY(2), w: modW, h: keyH });

  // Row 4: "123" ends under S, space runs from D to J, return from K to the edge.
  const y4 = rowY(3);
  const rowStart2 = sideMargin + pitch / 2;
  const numW = rowStart2 + 2 * pitch - gapX - sideMargin;
  const spaceX = rowStart2 + 2 * pitch;
  const returnX = rowStart2 + 7 * pitch;
  keys.push({ id: 'numbers', label: '123', char: null, kind: 'mod', x: sideMargin, y: y4, w: numW, h: keyH });
  keys.push({ id: 'space', label: '', char: ' ', kind: 'space', x: spaceX, y: y4, w: returnX - gapX - spaceX, h: keyH });
  keys.push({ id: 'return', label: '', char: null, kind: 'mod', x: returnX, y: y4, w: width - sideMargin - returnX, h: keyH });

  // Emoji and dictation buttons below the keyboard.
  const iy = y4 + keyH + iconY - iconHit / 2;
  keys.push({ id: 'emoji', label: '', char: null, kind: 'icon', x: 45 - iconHit / 2, y: iy, w: iconHit, h: iconHit });
  keys.push({ id: 'mic', label: '', char: null, kind: 'icon', x: width - 45.5 - iconHit / 2, y: iy, w: iconHit, h: iconHit });

  return { width, height: y4 + keyH + bottomH, keyW, keys, bar };
}

function letter(c, x, y, w, h) {
  return { id: c, label: c, char: c, kind: 'letter', x, y, w, h };
}

/** Distance from a point to a rectangle (0 when inside). */
export function distanceToKey(key, x, y) {
  const dx = Math.max(key.x - x, 0, x - (key.x + key.w));
  const dy = Math.max(key.y - y, 0, y - (key.y + key.h));
  return Math.hypot(dx, dy);
}

/**
 * Which key a touch at (x, y) registers as. Like iOS, the gaps between keys
 * are not dead zones: a touch belongs to the closest key. (Real iOS also
 * resizes hit areas on the fly based on predicted next letters; this trainer
 * deliberately uses fixed geometry so your raw aim is what gets measured.)
 */
export function hitTest(layout, x, y) {
  let best = null;
  let bestD = Infinity;
  for (const key of layout.keys) {
    const d = distanceToKey(key, x, y);
    if (d < bestD) {
      bestD = d;
      best = key;
    }
  }
  return best;
}

/**
 * Was a wrong tap an aim miss (finger slipped onto a neighbor) or a spelling
 * slip (you meant to hit that other key)? If the touch landed within one key
 * width of the key you needed, it was close enough to be aim; if it landed
 * further away, e.g. on "m" when the word needed "o", you were aiming
 * somewhere else on purpose.
 */
export const SLIP_DISTANCE = 1; // in key widths from the intended key's edge

export function classifyMiss(layout, intendedKey, x, y) {
  return distanceToKey(intendedKey, x, y) <= layout.keyW * SLIP_DISTANCE ? 'aim' : 'slip';
}

/**
 * The same test on a logged tap, from its offset to the intended key's center.
 * Taps logged before slips were classified have no `slip` field, so this lets
 * old data be judged the same way as new.
 */
export function isSlipTap(t) {
  if (t.slip) return true;
  if (t.slip === 0 || t.registered === t.intended || !t.keyW) return false;
  const ex = Math.max(Math.abs(t.dx) - t.keyW / 2, 0);
  const ey = Math.max(Math.abs(t.dy) - (t.keyH || t.keyW) / 2, 0);
  return Math.hypot(ex, ey) > t.keyW * SLIP_DISTANCE;
}

export function keyById(layout, id) {
  return layout.keys.find((k) => k.id === id) || null;
}

export function keyForChar(layout, ch) {
  return layout.keys.find((k) => k.char === ch) || null;
}

export function center(key) {
  return { x: key.x + key.w / 2, y: key.y + key.h / 2 };
}
