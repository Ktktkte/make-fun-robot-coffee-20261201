// Tiny Robot Coffee Buddy — draws one 1024x1024 PNG at runtime.
// Pure TypeScript: small SDF software rasterizer + hand-rolled PNG encoder.
// No external assets, no network, fully deterministic.
// Writes ONLY to $MAKEFUN_OUTPUT_DIR/entry.png (never into this directory).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
void HERE; // entry files resolve relative to this script, never process.cwd()

const W = 1024;
const H = 1024;
const img = new Uint8ClampedArray(W * H * 4);

type RGB = [number, number, number];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
function smooth(d: number): number {
  // antialiased coverage from a signed distance (negative = inside)
  return clamp(0.5 - d, 0, 1);
}
function blend(x: number, y: number, c: RGB, a: number): void {
  if (a <= 0 || x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  const ia = 1 - a;
  img[i] = Math.round(img[i] * ia + c[0] * a);
  img[i + 1] = Math.round(img[i + 1] * ia + c[1] * a);
  img[i + 2] = Math.round(img[i + 2] * ia + c[2] * a);
  img[i + 3] = 255;
}
function loop(x0: number, y0: number, x1: number, y1: number, fn: (x: number, y: number) => void): void {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, Math.ceil(y1)); y++)
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(W, Math.ceil(x1)); x++) fn(x, y);
}

// ---- signed distances ----
function sdCircle(px: number, py: number, cx: number, cy: number, r: number): number {
  return Math.hypot(px - cx, py - cy) - r;
}
function sdEllipse(px: number, py: number, cx: number, cy: number, rx: number, ry: number): number {
  const dx = (px - cx) / rx, dy = (py - cy) / ry;
  return (Math.hypot(dx, dy) - 1) * Math.min(rx, ry);
}
function sdRoundRect(px: number, py: number, x: number, y: number, w: number, h: number, r: number): number {
  const cx = x + w / 2, cy = y + h / 2;
  const qx = Math.abs(px - cx) - (w / 2 - r);
  const qy = Math.abs(py - cy) - (h / 2 - r);
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}
function sdSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// ---- painters ----
function circle(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  loop(cx - r - 1, cy - r - 1, cx + r + 1, cy + r + 1, (x, y) =>
    blend(x, y, c, a * smooth(sdCircle(x + 0.5, y + 0.5, cx, cy, r))));
}
function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1): void {
  loop(cx - rx - 1, cy - ry - 1, cx + rx + 1, cy + ry + 1, (x, y) =>
    blend(x, y, c, a * smooth(sdEllipse(x + 0.5, y + 0.5, cx, cy, rx, ry))));
}
function roundRect(x: number, y: number, w: number, h: number, r: number, c: RGB, a = 1): void {
  loop(x - 1, y - 1, x + w + 1, y + h + 1, (px, py) =>
    blend(px, py, c, a * smooth(sdRoundRect(px + 0.5, py + 0.5, x, y, w, h, r))));
}
function capsule(ax: number, ay: number, bx: number, by: number, r: number, c: RGB, a = 1): void {
  const x0 = Math.min(ax, bx) - r - 1, x1 = Math.max(ax, bx) + r + 1;
  const y0 = Math.min(ay, by) - r - 1, y1 = Math.max(ay, by) + r + 1;
  loop(x0, y0, x1, y1, (x, y) =>
    blend(x, y, c, a * smooth(sdSegment(x + 0.5, y + 0.5, ax, ay, bx, by) - r)));
}
function arcStroke(cx: number, cy: number, r: number, a0: number, a1: number, w: number, c: RGB, a = 1): void {
  loop(cx - r - w, cy - r - w, cx + r + w, cy + r + w, (x, y) => {
    const px = x + 0.5 - cx, py = y + 0.5 - cy;
    let ang = Math.atan2(py, px);
    if (ang < a0) ang += Math.PI * 2;
    if (ang < a0 || ang > a1) return;
    const d = Math.abs(Math.hypot(px, py) - r) - w / 2;
    blend(x, y, c, a * smooth(d));
  });
}
function polygon(pts: [number, number][], c: RGB, a = 1): void {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  loop(x0, y0, x1, y1, (x, y) => {
    const px = x + 0.5, py = y + 0.5;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) blend(x, y, c, a);
  });
}
function heart(cx: number, cy: number, s: number, c: RGB, a = 1): void {
  circle(cx - s * 0.45, cy - s * 0.25, s * 0.55, c, a);
  circle(cx + s * 0.45, cy - s * 0.25, s * 0.55, c, a);
  polygon([[cx - s, cy - s * 0.1], [cx + s, cy - s * 0.1], [cx, cy + s * 1.05]], c, a);
}
function sparkle(cx: number, cy: number, s: number, c: RGB, a = 1): void {
  polygon([[cx, cy - s], [cx + s * 0.28, cy - s * 0.28], [cx + s, cy], [cx + s * 0.28, cy + s * 0.28], [cx, cy + s], [cx - s * 0.28, cy + s * 0.28], [cx - s, cy], [cx - s * 0.28, cy - s * 0.28]], c, a);
}

// ---- palette ----
const CREAM: RGB = [255, 248, 236];
const BODY: RGB = [255, 251, 242];
const MINT: RGB = [178, 224, 205];
const TEAL: RGB = [94, 158, 141];
const DARK: RGB = [64, 48, 40];
const TERRA: RGB = [214, 106, 59];
const TERRA_D: RGB = [186, 84, 44];
const AMBER: RGB = [245, 178, 74];
const COFFEE: RGB = [91, 58, 41];
const BLUSH: RGB = [244, 150, 148];
const WHITE: RGB = [255, 255, 255];

// ---- background: warm vertical gradient + radial glow + vignette ----
for (let y = 0; y < H; y++) {
  const t = y / (H - 1);
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const gx = (x - 512) / 512, gy = (y - 470) / 470;
    const glow = Math.max(0, 1 - Math.hypot(gx, gy) * 0.85);
    const r = 255 - 6 * t + 14 * glow;
    const g = 240 - 22 * t + 8 * glow;
    const b = 222 - 46 * t + 2 * glow;
    const vig = 1 - 0.06 * Math.hypot(gx, gy) ** 2;
    img[i] = Math.round(clamp(r, 0, 255) * vig);
    img[i + 1] = Math.round(clamp(g, 0, 255) * vig);
    img[i + 2] = Math.round(clamp(b, 0, 255) * vig);
    img[i + 3] = 255;
  }
}
// faint polka dots
for (const [dx, dy, dr] of [[150, 180, 10], [880, 170, 12], [120, 480, 8], [910, 500, 10], [200, 860, 9], [840, 870, 11], [700, 130, 8], [320, 120, 7]] as const)
  circle(dx, dy, dr, [240, 200, 150], 0.25);

// ---- floor shadow + feet ----
ellipse(512, 872, 305, 44, [120, 80, 50], 0.16);
// ---- feet (peeking out at the sides, clear of the saucer) ----
roundRect(348, 786, 110, 56, 26, [120, 138, 130]);
roundRect(566, 786, 110, 56, 26, [120, 138, 130]);
roundRect(358, 794, 90, 38, 20, [143, 160, 152]);

// ---- ears ----
circle(296, 520, 28, TEAL);
circle(296, 520, 16, CREAM);
circle(728, 520, 28, TEAL);
circle(728, 520, 16, CREAM);

// ---- antenna ----
capsule(512, 322, 512, 246, 8, TEAL);
circle(512, 222, 52, AMBER, 0.22);
circle(512, 222, 32, AMBER);
circle(503, 213, 10, [255, 224, 160]);

// ---- body (with a soft warm outline so the silhouette reads at icon size) ----
roundRect(294, 312, 436, 502, 124, [228, 200, 164]);
roundRect(302, 320, 420, 486, 118, BODY);
// soft bottom shading inside body
roundRect(302, 700, 420, 106, 60, [238, 226, 205], 0.55);
// belly panel
roundRect(372, 585, 280, 190, 58, MINT, 0.85);
roundRect(372, 585, 280, 190, 58, [255, 255, 255], 0.12);

// ---- arms (sage-tinted so they read against the cream body, reaching to the cup) ----
capsule(352, 648, 448, 706, 21, [168, 196, 186]);
capsule(672, 648, 576, 706, 21, [168, 196, 186]);

// ---- coffee cup ----
roundRect(420, 640, 184, 172, 30, TERRA);
roundRect(420, 640, 184, 172, 30, [255, 255, 255], 0.08);
ellipse(512, 654, 84, 20, COFFEE);
ellipse(512, 652, 72, 15, [122, 82, 56]);
// cream band + latte heart
roundRect(420, 712, 184, 52, 14, CREAM, 0.95);
heart(512, 738, 17, TERRA);
// handle
arcStroke(612, 726, 36, -Math.PI * 0.42, Math.PI * 0.42, 17, TERRA);
// saucer
ellipse(512, 824, 132, 24, TERRA_D);
ellipse(512, 820, 118, 20, CREAM);

// ---- hands gripping the cup ----
circle(430, 716, 24, BODY);
circle(594, 716, 24, BODY);
circle(424, 710, 8, [238, 226, 205]);
circle(600, 710, 8, [238, 226, 205]);

// ---- face ----
ellipse(392, 548, 36, 22, BLUSH, 0.6);
ellipse(632, 548, 36, 22, BLUSH, 0.6);
circle(430, 470, 44, DARK);
circle(594, 470, 44, DARK);
circle(416, 454, 15, WHITE);
circle(580, 454, 15, WHITE);
circle(444, 484, 7, WHITE, 0.9);
circle(608, 484, 7, WHITE, 0.9);
// happy open smile
arcStroke(512, 516, 58, Math.PI * 0.12, Math.PI * 0.88, 13, DARK);
polygon([[468, 556], [556, 556], [512, 578]], [196, 90, 84]);

// ---- steam curls ----
// Short curls hugging the cup rim and drifting outward, so they never
// cross the robot's face or smile.
function steam(x0: number, yTop: number, yBot: number, phase: number, dir: number): void {
  const steps = 18;
  let px = x0, py = yBot;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const y = yBot - (yBot - yTop) * t;
    const x = x0 + dir * Math.abs(Math.sin(t * Math.PI * 1.4 + phase)) * 14 * t
      + Math.sin(t * Math.PI * 2 + phase) * 4;
    capsule(px, py, x, y, 7 - 3 * t, WHITE, 0.45);
    px = x; py = y;
  }
}
steam(452, 592, 648, 0.4, -1);
steam(572, 592, 648, 2.1, 1);

// ---- sparkles ----
sparkle(168, 210, 26, AMBER);
sparkle(862, 260, 20, AMBER);
sparkle(884, 700, 24, [240, 170, 90]);
sparkle(140, 720, 18, [240, 170, 90]);
sparkle(700, 150, 14, AMBER, 0.9);

// ---- PNG encoder (filter 0, zlib) ----
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function encodePNG(): Buffer {
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0;
    Buffer.from(img.buffer, y * W * 4, W * 4).copy(raw, y * (1 + W * 4) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const outDir = process.env.MAKEFUN_OUTPUT_DIR;
if (!outDir) throw new Error("MAKEFUN_OUTPUT_DIR is not set");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "entry.png"), encodePNG());
console.log("wrote entry.png");
