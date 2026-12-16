// Draws the app icon (a little checklist at dusk) as PNGs, no image tools needed.
// Colors are Delightfully Cozy tokens: plum ground, corn checks, cream lines,
// and a stepped dusk mesa along the bottom.
// `npm run icons` writes the phone/web icons into public/.

import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';

const PLUM = [106, 74, 124];
const DUSK = [59, 42, 72];
const CORN = [220, 174, 74];
const CREAM = [255, 250, 242];

// Shapes in a 512×512 design space, drawn in order.
const shapes = [
  // The mesa: three soft-cornered steps rising from the bottom edge.
  { color: DUSK, d: (x, y) => box(x, y, 256, 492, 300, 40, 10) },
  { color: DUSK, d: (x, y) => box(x, y, 256, 440, 124, 22, 10) },
  { color: DUSK, d: (x, y) => box(x, y, 256, 404, 60, 22, 10) },
];
const rows = [146, 222, 298];
rows.forEach((y, i) => {
  const checked = i < 2;
  if (checked) {
    shapes.push({ color: CORN, d: (x, yy) => Math.hypot(x - 168, yy - y) - 32 });
    shapes.push({ color: DUSK, d: (x, yy) => Math.min(segment(x, yy, 153, y + 1, 164, y + 12), segment(x, yy, 164, y + 12, 185, y - 11)) - 6 });
  } else {
    shapes.push({ color: CREAM, d: (x, yy) => Math.abs(Math.hypot(x - 168, yy - y) - 28) - 6 });
  }
  shapes.push({ color: CREAM, alpha: checked ? 0.55 : 1, d: (x, yy) => segment(x, yy, 232, y, 372, y) - 13 });
});

/** Distance to a rounded box centered at (cx, cy) with half-size (hw, hh) and corner radius r. */
function box(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function segment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function render(size) {
  const scale = 512 / size;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const px = (x + 0.5) * scale;
      const py = (y + 0.5) * scale;
      let [r, g, b] = PLUM;
      for (const shape of shapes) {
        const coverage = Math.max(0, Math.min(1, 0.5 - shape.d(px, py) / scale)) * (shape.alpha ?? 1);
        if (coverage > 0) {
          r += (shape.color[0] - r) * coverage;
          g += (shape.color[1] - g) * coverage;
          b += (shape.color[2] - b) * coverage;
        }
      }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = Math.round(r);
      raw[o + 1] = Math.round(g);
      raw[o + 2] = Math.round(b);
      raw[o + 3] = 255;
    }
  }
  return png(size, size, raw);
}

function png(width, height, raw) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function crc32(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

const out = join(import.meta.dirname, '..', 'public');
for (const [name, size] of [['icon-512.png', 512], ['icon-192.png', 192], ['apple-touch-icon.png', 180]]) {
  writeFileSync(join(out, name), render(size));
  console.log(`wrote public/${name}`);
}
