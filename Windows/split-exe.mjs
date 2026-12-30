import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = path.dirname(fileURLToPath(import.meta.url));
const releaseDir = path.join(desktopDir, 'release');
const partsDir = path.join(releaseDir, 'exe-parts');
const PART_SIZE = 20 * 1024 * 1024; // 20 MB per chunk

const candidates = fs
  .readdirSync(releaseDir)
  .filter((f) => f.toLowerCase().endsWith('.exe'))
  .map((f) => ({ name: f, full: path.join(releaseDir, f), size: fs.statSync(path.join(releaseDir, f)).size }))
  .sort((a, b) => b.size - a.size);

if (candidates.length === 0) {
  throw new Error('No .exe file found in desktop/release/ to split.');
}

const source = candidates[0];
console.log(`Splitting ${source.name} (${(source.size / (1024 * 1024)).toFixed(1)} MB)...`);

fs.rmSync(partsDir, { recursive: true, force: true });
fs.mkdirSync(partsDir, { recursive: true });

const hash = crypto.createHash('sha256');
const parts = [];
const fd = fs.openSync(source.full, 'r');
let offset = 0;
let index = 0;

try {
  while (offset < source.size) {
    const toRead = Math.min(PART_SIZE, source.size - offset);
    const buf = Buffer.allocUnsafe(toRead);
    let read = 0;
    while (read < toRead) {
      const n = fs.readSync(fd, buf, read, toRead - read, offset + read);
      if (n <= 0) break;
      read += n;
    }
    const slice = read === buf.length ? buf : buf.subarray(0, read);
    hash.update(slice);
    const partName = `part-${String(index).padStart(3, '0')}.bin`;
    fs.writeFileSync(path.join(partsDir, partName), slice);
    parts.push(partName);
    offset += read;
    index += 1;
  }
} finally {
  fs.closeSync(fd);
}

const manifest = {
  fileName: source.name,
  sizeBytes: offset,
  partSize: PART_SIZE,
  parts,
  sha256: hash.digest('hex'),
};

fs.writeFileSync(path.join(partsDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`Created ${parts.length} chunks in desktop/release/exe-parts/ (sha256=${manifest.sha256.slice(0, 12)}...)`);
