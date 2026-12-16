/**
 * Draws public/og-default.png, the 1200 x 630 picture Messenger and Facebook show when a
 * memorial link is shared: the islands at dusk with fireflies and one glowing capiz
 * lantern. Plain pixels and zlib, so it needs no image libraries. Run: node scripts/og-image.ts
 */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const W = 1200;
const H = 630;
const SS = 2; // supersampling for smooth edges
const w = W * SS;
const h = H * SS;
const px = new Float32Array(w * h * 3);

type RGB = [number, number, number];
const hex = (value: string): RGB => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255) as RGB;
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function blend(x: number, y: number, color: RGB, alpha: number, add = false): void {
  if (x < 0 || y < 0 || x >= w || y >= h || alpha <= 0) return;
  const i = (y * w + x) * 3;
  for (let c = 0; c < 3; c++) {
    px[i + c] = add ? Math.min(1, px[i + c]! + color[c]! * alpha) : px[i + c]! * (1 - alpha) + color[c]! * alpha;
  }
}

function gradient(stops: [number, string][], y0: number, y1: number): void {
  for (let y = Math.floor(y0 * SS); y < Math.ceil(y1 * SS); y++) {
    const t = (y / SS - y0) / (y1 - y0);
    let k = 0;
    while (k < stops.length - 2 && t > stops[k + 1]![0]) k++;
    const [ta, ca] = stops[k]!;
    const [tb, cb] = stops[k + 1]!;
    const color = mix(hex(ca), hex(cb), Math.max(0, Math.min(1, (t - ta) / (tb - ta))));
    for (let x = 0; x < w; x++) blend(x, y, color, 1);
  }
}

function polygon(points: [number, number][], color: string, alpha = 1): void {
  const pts = points.map(([x, y]) => [x * SS, y * SS] as const);
  const ys = pts.map((p) => p[1]);
  const rgb = hex(color);
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(h - 1, Math.ceil(Math.max(...ys))); y++) {
    const cy = y + 0.5;
    const xs: number[] = [];
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i]!;
      const [xj, yj] = pts[j]!;
      if (yi > cy !== yj > cy) xs.push(xi + ((cy - yi) / (yj - yi)) * (xj - xi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.ceil(xs[k]! - 0.5)); x <= Math.min(w - 1, Math.floor(xs[k + 1]! - 0.5)); x++) blend(x, y, rgb, alpha);
    }
  }
}

function glow(cx: number, cy: number, radius: number, color: string, strength: number): void {
  const rgb = hex(color);
  const r = radius * SS;
  for (let y = Math.floor(cy * SS - r); y <= Math.ceil(cy * SS + r); y++) {
    for (let x = Math.floor(cx * SS - r); x <= Math.ceil(cx * SS + r); x++) {
      const d = Math.hypot(x - cx * SS, y - cy * SS) / r;
      if (d < 1) blend(x, y, rgb, strength * (1 - d) ** 2, true);
    }
  }
}

function disc(cx: number, cy: number, radius: number, color: string, alpha = 1): void {
  const rgb = hex(color);
  const r = radius * SS;
  for (let y = Math.floor(cy * SS - r - 1); y <= Math.ceil(cy * SS + r + 1); y++) {
    for (let x = Math.floor(cx * SS - r - 1); x <= Math.ceil(cx * SS + r + 1); x++) {
      const d = Math.hypot(x + 0.5 - cx * SS, y + 0.5 - cy * SS);
      blend(x, y, rgb, alpha * Math.max(0, Math.min(1, r - d + 0.5)));
    }
  }
}

function roundedRect(x0: number, y0: number, x1: number, y1: number, radius: number, color: string, alpha = 1): void {
  const rgb = hex(color);
  for (let y = Math.floor(y0 * SS); y < Math.ceil(y1 * SS); y++) {
    for (let x = Math.floor(x0 * SS); x < Math.ceil(x1 * SS); x++) {
      const qx = Math.max(x0 * SS + radius * SS - (x + 0.5), 0, x + 0.5 - (x1 * SS - radius * SS));
      const qy = Math.max(y0 * SS + radius * SS - (y + 0.5), 0, y + 0.5 - (y1 * SS - radius * SS));
      const d = Math.hypot(qx, qy) - radius * SS;
      blend(x, y, rgb, alpha * Math.max(0, Math.min(1, 0.5 - d)));
    }
  }
}

// Sky and sea, as on the home page.
gradient([[0, '#0F3345'], [0.72, '#2A5866'], [0.9, '#C98A5A'], [1, '#EFB26E']], 0, 360);
gradient([[0, '#2C5F6B'], [1, '#0F3242']], 358, 630);
for (const [x, y, r] of [[80, 50, 1.6], [240, 120, 1.2], [420, 40, 1.8], [610, 90, 1.2], [790, 30, 1.6], [960, 70, 1.3], [1120, 45, 1.7], [1010, 150, 1.1], [330, 170, 1.1]] as const) {
  disc(x, y, r, '#FFF3C4', 0.75);
}
for (const [x0, x1, y] of [[90, 330, 330], [700, 980, 312], [460, 620, 345]] as const) {
  polygon([[x0, y], [x1, y], [x1 - 20, y + 7], [x0 - 10, y + 7]], '#E9A866', 0.35);
}

// The islands from the home page drawing, placed on the right.
const ISLANDS = [
  '178,248 194,242 206,254 208,276 218,292 213,310 222,325 243,334 260,347 254,355 233,349 215,340 203,328 193,311 184,297 179,276 170,262',
  '150,372 167,366 174,381 162,392 148,387',
  '126,398 135,403 104,468 78,512 69,507 95,460',
  '178,420 201,414 208,431 190,446 173,439',
  '215,436 226,431 231,461 222,485 211,481 216,458',
  '240,430 247,428 254,462 247,480 240,463',
  '256,468 273,463 278,476 262,483',
  '265,392 287,383 298,402 285,419 277,448 266,444 270,420 261,407',
  '230,510 262,494 300,497 330,509 344,534 338,558 312,572 300,594 274,589 260,570 236,565 242,546 222,538 218,522',
];
const place = (x: number, y: number): [number, number] => [560 + x * 1.18, -150 + y * 1.18];
const shapes = ISLANDS.map((points) => points.split(' ').map((pair) => place(...(pair.split(',').map(Number) as [number, number]))));
for (const shape of shapes) polygon(shape.map(([x, y]) => [x, y + 6] as [number, number]), '#5A3F2E');
for (const shape of shapes) polygon(shape, '#5E8C61');
const FIREFLIES: [number, number][] = [[186, 250], [204, 270], [192, 284], [214, 306], [232, 334], [246, 340], [158, 370], [124, 404], [100, 456], [196, 416], [218, 436], [222, 452], [244, 434], [246, 466], [270, 472], [284, 390], [280, 410], [262, 498], [300, 502], [326, 548], [296, 580], [262, 560], [236, 528], [288, 532]];
for (const [x, y] of FIREFLIES) {
  const [gx, gy] = place(x, y);
  glow(gx, gy, 16, '#F4C95D', 0.55);
  disc(gx, gy, 2.2, '#FFF3C4');
}

// One capiz lantern on the left, glowing.
const lx = 250;
const ly = 300;
glow(lx, ly, 260, '#F4C95D', 0.42);
glow(lx, ly, 120, '#FFE08A', 0.35);
polygon([[lx - 2, 60], [lx + 2, 60], [lx + 2, ly - 112], [lx - 2, ly - 112]], '#E9D9B5', 0.8);
roundedRect(lx - 36, ly - 122, lx + 36, ly - 100, 6, '#7A5536');
roundedRect(lx - 105, ly - 104, lx + 105, ly + 116, 22, '#F3EDE2');
for (let i = 1; i < 6; i++) {
  polygon([[lx - 105 + i * 35 - 1, ly - 100], [lx - 105 + i * 35 + 1, ly - 100], [lx - 105 + i * 35 + 1, ly + 112], [lx - 105 + i * 35 - 1, ly + 112]], '#E2D6C3');
  polygon([[lx - 101, ly - 104 + i * 36.7 - 1], [lx + 101, ly - 104 + i * 36.7 - 1], [lx + 101, ly - 104 + i * 36.7 + 1], [lx - 101, ly - 104 + i * 36.7 + 1]], '#E2D6C3');
}
glow(lx, ly + 6, 70, '#FFE08A', 0.35);
roundedRect(lx - 40, ly + 116, lx + 40, ly + 134, 6, '#7A5536');

// Encode as PNG: average the supersamples, then filter-0 scanlines through zlib.
const raw = Buffer.alloc((W * 3 + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (W * 3 + 1)] = 0;
  for (let x = 0; x < W; x++) {
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) sum += px[((y * SS + sy) * w + x * SS + sx) * 3 + c]!;
      const linear = sum / (SS * SS);
      raw[y * (W * 3 + 1) + 1 + x * 3 + c] = Math.round(Math.max(0, Math.min(1, linear)) * 255);
    }
  }
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
const header = Buffer.alloc(13);
header.writeUInt32BE(W, 0);
header.writeUInt32BE(H, 4);
header[8] = 8; // bit depth
header[9] = 2; // truecolour RGB
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
writeFileSync(new URL('../public/og-default.png', import.meta.url), png);
console.log(`Wrote public/og-default.png (${W}x${H}, ${Math.round(png.length / 1024)} KB)`);
