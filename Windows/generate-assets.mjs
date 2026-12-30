import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buildDir = path.join(__dirname, 'build');
fs.mkdirSync(buildDir, { recursive: true });

// CRC32 helper for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}
function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, lo = 0, hi = 255) {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const t = c1 / c2;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function renderAetherIconRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const pad = size * 0.06;
  const half = size / 2;
  const boxHalf = half - pad;
  const cornerR = size * 0.22;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;

      // Signed distance to rounded square
      const qx = Math.abs(px - half) - (boxHalf - cornerR);
      const qy = Math.abs(py - half) - (boxHalf - cornerR);
      const sdf =
        Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - cornerR;

      const edgeAlpha = Math.max(0, Math.min(1, 0.5 - sdf));
      if (edgeAlpha <= 0) continue;

      // Normalized coords [-1, 1] inside icon
      const nx = (px - half) / boxHalf;
      const ny = (py - half) / boxHalf;

      // Obsidian base + rising silver-white bottom spotlight glow
      const spotDist = Math.hypot(nx * 0.85, (ny - 0.92) * 0.95);
      const spot = Math.max(0, 1 - spotDist * 0.95);
      const spotGlow = Math.pow(spot, 2.1) * 145;

      // Subtle rim highlight along rounded border
      const rim = Math.exp(-Math.pow((sdf + 1.2) / (size * 0.025 + 0.8), 2)) * 68;

      let r = clamp(8 + spotGlow + rim);
      let g = clamp(9 + spotGlow + rim);
      let b = clamp(12 + spotGlow * 1.04 + rim);

      // Luminous horizontal spotlight bar + minimal Aether prism chevron above it
      const strokeW = Math.max(1.1, size * 0.062);

      // Radiant horizontal bar near bottom of glyph (representing the light bar)
      const dBar = distToSegment(px, py, size * 0.29, size * 0.68, size * 0.71, size * 0.68);
      // Clean geometric chevron / A-prism legs
      const dLeft = distToSegment(px, py, size * 0.5, size * 0.24, size * 0.30, size * 0.60);
      const dRight = distToSegment(px, py, size * 0.5, size * 0.24, size * 0.70, size * 0.60);
      const glyphDist = Math.min(dBar, dLeft, dRight);

      const glyphCore = Math.max(0, Math.min(1, 1 - (glyphDist - strokeW * 0.5) / 1.3));
      const glyphHalo = Math.exp(-(glyphDist * glyphDist) / (size * size * 0.012)) * 0.42;

      r = clamp(r + glyphHalo * 220);
      g = clamp(g + glyphHalo * 225);
      b = clamp(b + glyphHalo * 235);

      r = clamp(r * (1 - glyphCore) + 250 * glyphCore);
      g = clamp(g * (1 - glyphCore) + 252 * glyphCore);
      b = clamp(b * (1 - glyphCore) + 255 * glyphCore);

      const idx = (y * size + x) * 4;
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = clamp(edgeAlpha * 255);
    }
  }
  return buf;
}

function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Icon type
  header.writeUInt16LE(entries.length, 4);

  let offset = 6 + entries.length * 16;
  const dirs = [];
  const bodies = [];

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirs.push(dir);
    bodies.push(png);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirs, ...bodies]);
}

const sizes = [16, 32, 48, 64, 256];
const entries = sizes.map((size) => ({
  size,
  png: encodePng(size, size, renderAetherIconRgba(size)),
}));

fs.writeFileSync(path.join(buildDir, 'icon.ico'), buildIco(entries));
fs.writeFileSync(path.join(buildDir, 'icon.png'), entries[entries.length - 1].png);
fs.writeFileSync(path.join(__dirname, 'tray-icon.png'), entries[1].png);

console.log('Generated desktop/build/icon.ico, desktop/build/icon.png, and desktop/tray-icon.png');
