#!/usr/bin/env node
/**
 * generate-icons.mjs — TrackWork app icon generator (zero dependencies).
 *
 * Renders the TrackWork brand mark (rounded dark-ink square + lime kanban
 * column, glassmorphism) entirely in code and writes:
 *
 *   build/icon.png            1024x1024 (Linux / general use)
 *   build/icon.iconset/*.png  macOS iconset (all required sizes)
 *   build/icon.icns           via `iconutil` (macOS only)
 *   build/icon.ico            PNG-compressed ICO frames (16/32/48/256)
 *
 * Usage:  node scripts/generate-icons.mjs
 *
 * How it works: each pixel is evaluated against pure signed-distance-ish
 * shape functions (rounded rects, rounded bars) at 3x supersampling, then
 * box-filtered down for antialiasing. The RGBA buffer is encoded as PNG
 * with Node's built-in zlib (no native deps).
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BUILD = join(ROOT, 'build');

// Brand palette
const INK = [0x0c, 0x0f, 0x0d];        // #0c0f0d dark ink background
const LIME = [0xcc, 0xff, 0x00];       // #ccff00 accent
const GLASS = [0xff, 0xff, 0xff];      // translucent white for glass bars

// ---------------------------------------------------------------------------
// Shape helpers (anti-aliased via supersampling)
// ---------------------------------------------------------------------------

/** Signed distance to a rounded rectangle, centered, half-size hw/hh, radius r. */
function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Coverage of a shape at point (x, y): 1 inside, 0 outside, smooth edge. */
function cover(sd) {
  return Math.min(1, Math.max(0, 0.5 - sd));
}

// ---------------------------------------------------------------------------
// Icon composition — draws into an RGBA buffer of size N x N.
// ---------------------------------------------------------------------------
function renderIcon(N) {
  const buf = Buffer.alloc(N * N * 4);
  const SS = 3; // supersampling factor
  const u = N / 1024; // design units (icon designed on a 1024 canvas)

  // Geometry in 1024-canvas design units.
  const BG = { cx: 512, cy: 512, hw: 512, hh: 512, r: 232 };  // full-bleed rounded square
  // Three kanban bars, slightly glassy, increasing "progress".
  const bars = [
    { cx: 318, hw: 82, fill: 0.98, lime: true  },  // done column: lime
    { cx: 512, hw: 82, fill: 0.55, lime: false },  // in progress
    { cx: 706, hw: 82, fill: 0.28, lime: false },  // backlog
  ];
  const barTop = 238, barBottom = 786; // vertical extent of bars

  const sample = (x, y) => {
    // Accumulate color over SS x SS subsamples.
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const px = (x + (sx + 0.5) / SS) / u;
        const py = (y + (sy + 0.5) / SS) / u;
        // Background rounded square with a subtle vertical ink gradient.
        const bgC = cover(sdRoundRect(px, py, BG.cx, BG.cy, BG.hw, BG.hh, BG.r));
        if (bgC <= 0) continue;
        const t = py / 1024;
        const grad = 1 + 0.10 - 0.20 * t; // brighter top, darker bottom (glass feel)
        let cr = INK[0] * grad, cg = INK[1] * grad, cb = INK[2] * grad, ca = bgC;

        // Faint glass panel behind the bars.
        const panel = cover(sdRoundRect(px, py, 512, 512, 420, 358, 120)) * 0.06;
        cr += (GLASS[0] - cr) * panel; cg += (GLASS[1] - cg) * panel; cb += (GLASS[2] - cb) * panel;

        // Kanban bars.
        for (const bar of bars) {
          const sd = sdRoundRect(px, py, bar.cx, 512, bar.hw, (barBottom - barTop) / 2, 40);
          const body = cover(sd);
          if (body <= 0) continue;
          // Fill level: bar body translucent; filled portion solid.
          const fillY = barBottom - (barBottom - barTop) * bar.fill;
          const fillPart = cover(sdRoundRect(px, py, bar.cx, (barBottom + fillY) / 2, bar.hw, (barBottom - fillY) / 2, 40));
          const baseA = bar.lime ? 0.10 : 0.16; // unfilled track: faint glass
          const col = bar.lime ? LIME : GLASS;
          const trackA = body * baseA;
          const fillA = body * fillPart;
          // Composite: base ink -> track tint -> fill color.
          cr = cr * (1 - trackA) + col[0] * trackA;
          cg = cg * (1 - trackA) + col[1] * trackA;
          cb = cb * (1 - trackA) + col[2] * trackA;
          const fa = bar.lime ? 1.0 : 0.55;
          cr = cr * (1 - fillA) + col[0] * fillA * fa;
          cg = cg * (1 - fillA) + col[1] * fillA * fa;
          cb = cb * (1 - fillA) + col[2] * fillA * fa;
        }
        r += cr * ca; g += cg * ca; b += cb * ca; a += ca;
      }
    }
    const n = SS * SS;
    return [r / n, g / n, b / n, a / n];
  };

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const [r, g, b, a] = sample(x, y);
      const i = (y * N + x) * 4;
      buf[i] = Math.round(Math.min(255, r));
      buf[i + 1] = Math.round(Math.min(255, g));
      buf[i + 2] = Math.round(Math.min(255, b));
      buf[i + 3] = Math.round(Math.min(255, a * 255));
    }
  }
  return buf;
}

// ---------------------------------------------------------------------------
// PNG encoding (raw, zlib + CRC32)
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePNG(rgba, w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  // Filter type 0 per scanline
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// ICO encoding (PNG-compressed frames — supported since Windows Vista)
// ---------------------------------------------------------------------------
function encodeICO(frames) {
  // frames: [{ size, png }]
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2);
  header.writeUInt16LE(frames.length, 4);
  const entries = [];
  let offset = 6 + frames.length * 16;
  for (const f of frames) {
    const e = Buffer.alloc(16);
    e[0] = f.size >= 256 ? 0 : f.size;          // width
    e[1] = f.size >= 256 ? 0 : f.size;          // height
    e[2] = 0; e[3] = 0;                          // palette
    e.writeUInt16LE(1, 4);                       // planes
    e.writeUInt16LE(32, 6);                      // bpp
    e.writeUInt32LE(f.png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += f.png.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...frames.map((f) => f.png)]);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
mkdirSync(BUILD, { recursive: true });

const icon1024 = renderIcon(1024);
writeFileSync(join(BUILD, 'icon.png'), encodePNG(icon1024, 1024, 1024));
console.log('build/icon.png (1024x1024)');

// macOS iconset (iconutil requires exactly these names)
const ICONSET_SIZES = [16, 32, 64, 128, 256, 512, 1024];
const iconset = join(BUILD, 'icon.iconset');
rmSync(iconset, { recursive: true, force: true });
mkdirSync(iconset, { recursive: true });
const frames = [];
for (const s of ICONSET_SIZES) {
  const png = encodePNG(renderIcon(s), s, s);
  frames.push({ size: s, png });
  for (const name of [`icon_${s}x${s}.png`, `icon_${s}x${s}@2x.png`]) {
    // @2x entries duplicate sizes; only write those whose pixel size <= 1024
    const pixel = parseInt(name.match(/icon_(\d+)x/)[1], 10) * (name.includes('@2x') ? 2 : 1);
    if (pixel > 1024) continue;
    writeFileSync(join(iconset, name), pixel === s ? png : encodePNG(renderIcon(pixel), pixel, pixel));
  }
}
console.log('build/icon.iconset/*.png');

if (process.platform === 'darwin') {
  execSync(`iconutil -c icns "${iconset}" -o "${join(BUILD, 'icon.icns')}"`);
  console.log('build/icon.icns');
}

const icoFrames = [16, 32, 48, 256].map((s) => ({
  size: s,
  png: s === 16 || s === 32 || s === 256
    ? frames.find((f) => f.size === s).png
    : encodePNG(renderIcon(s), s, s),
}));
writeFileSync(join(BUILD, 'icon.ico'), encodeICO(icoFrames));
console.log('build/icon.ico (16/32/48/256)');
